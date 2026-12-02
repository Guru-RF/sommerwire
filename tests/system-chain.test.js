/* The radio side of the antenna: a real unun or balun at the first source, a feed line per source, a tuner at the radio
 * or at the antenna (MM.systemChain), and where the power goes from the radio to the sky (MM.power.system). Ported from
 * Koen's upstream Sommerwire at eb1df17 (feed line, ferrite and tuner models, function for function); this edition keeps
 * each reference plane apart, takes a mismatch once, at the radio, and keeps the antenna's remainder as the solver
 * leaves it (ground and unresolved over real ground, unresolved otherwise).
 * Run from the repository root:  node --test tests/system-chain.test.js
 * Fixture validation: tests/fixtures/upstream-eb1df17/reference.json holds the numbers upstream's engine gives for the
 * same building blocks and for its EFOC29 file with a Guanella 4:1, an L tuner at the antenna and 25 m of RG-58.
 * Simulated, not measured. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const ROOT = path.join(__dirname, '..');
for (const f of ['engine.js', 'hexgen.js', 'structgen.js', 'efhwgen.js', 'share.js', 'topology.js']) require(path.join(ROOT, f));
const { MM } = globalThis;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const html = read('index.html');
const plain = v => JSON.parse(JSON.stringify(v));
const REF = JSON.parse(read('tests/fixtures/upstream-eb1df17/reference.json'));
const close = (a, b, rel, what) => assert.ok(Math.abs(a - b) <= rel * Math.max(1, Math.abs(b)), what + ': ' + a + ' against ' + b);

function appSandbox() {
  const section = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); assert.ok(i >= 0 && j > i, 'section ' + a); return html.slice(i, j); };
  const nodes = {}, makeElement = () => ({ children: [], appendChild(c) { this.children.push(c); } });
  const ctx = vm.createContext({ MM, SWTopology: globalThis.SWTopology, WMStruct: globalThis.WMStruct, hexbeamFromTable: globalThis.hexbeamFromTable,
    rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL, rfGuruEfoc29: globalThis.rfGuruEfoc29, clone: plain, $: q => (nodes[q] = nodes[q] || { value: 'tot' }),
    loadModel() {}, drawPatterns() {}, document: { createElement: makeElement } });
  nodes['#exampleSel'] = makeElement();
  vm.runInContext(section('const NF_MODES', '/* ---------------- worker') + section('// G3TXQ dimension table', "$('#exampleSel').onchange") +
    section('const RETIRED_EXAMPLE_ID', '// G3TXQ dimension table') + section('function maaFile()', 'function downloadMaa'), ctx);
  const run = c => vm.runInContext(c, ctx);
  const numeric = m => { ctx.__m = plain(m); return plain(run('S.model = normalize(__m); numericModel()')); };
  const open = text => { ctx.__t = text; return plain(run('modelFromMAA(__t)')); };
  const saveMaa = m => { ctx.__m = plain(m); return run('S.model = normalize(__m); maaFile()').text; };
  return { run, numeric, open, saveMaa, ctx };
}
const APP = appSandbox();
const upstreamFile = name => read('tests/fixtures/upstream-eb1df17/' + name).replace(/\n/g, '\r\n');

// a solved source as solve() gives it, without solving: what the chain reads is the source's impedance and power
const fakeRes = (f, R, X, ratio = 1, P = 1) => ({ f, Pin: P, warnings: [], sources: [{ spec: 'w1c', R: R / ratio, X: X / ratio, Rant: R, Xant: X, ratio, P, Ir: 1, Ii: 0 }] });
const lossless = len => ({ cable: 'Lossless test line', custom: true, len, z0: 50, vf: 1, k1: 0, k2: 0 });
const LAMBDA10 = MM.C0 / 10;   // metres at 10 MHz

/* ---------- the building blocks are upstream's ---------- */
test('feed line, tuner, unun and core figures: the doubles upstream\'s engine gives for the same inputs', () => {
  const B = REF.blocks;
  for (const x of B.feedLine) assert.deepEqual(plain(MM.feedLine(Object.assign({ len: 30 }, MM.CABLES.find(c => c.id === x.id)), x.f, x.ZL)), x.out, 'feedLine ' + x.id + ' ' + x.f);
  for (const x of B.tuner) assert.deepEqual(plain(MM.tunerMatch({ type: x.type, qL: 100, qC: 1000, cmax: x.type === 'T' ? 250 : 2000, lmax: x.type === 'T' ? 30 : 25 }, x.f, x.ZL, 50)), x.out, 'tuner ' + x.type + ' ' + x.f + ' ' + x.ZL);
  for (const x of B.xfmr) assert.deepEqual(plain(MM.xfmrAnalyze(MM.XFMR_PRESETS[x.preset], x.f * 1e6, x.ZL)), x.out, 'xfmr ' + x.preset + ' ' + x.f);
  for (const x of B.cableLoss) assert.deepEqual(MM.CABLES.find(c => c.id === x.id) && [1.8, 3.6, 14, 28, 50, 145].map(f => MM.cableLoss(MM.CABLES.find(c => c.id === x.id), f)), x.at, x.id);
  for (const x of B.coreLimit) { const t = MM.toroid(x.s, x.m, x.n); assert.deepEqual([t.surface, MM.coreLimit(t.surface, MM.CURIE[t.mix], x.amb), MM.coreRise(10, t.surface)], [x.surface, x.limit, x.rise10]); }
});

/* ---------- planes and analytic cases ---------- */
test('nothing on the radio side: no chain, and the feed point is the source after its ideal ratio, as before', () => {
  assert.equal(MM.systemChain(fakeRes(7, 200, -80, 4), { z0: 50, sources: [{ ratio: 4 }] }), null);
  const fp = MM.feedpoint(fakeRes(7, 200, -80, 4), { z0: 50 });
  assert.deepEqual([fp.R, fp.X, fp.plane], [50, -20, 'ideal ratio']);
  assert.equal(MM.feedpoint(fakeRes(7, 60, 5), { z0: 50 }).plane, 'source');
});

test('lossless analytic: a half-wave line gives the feed impedance back, a quarter-wave line Z0²/Z, an ideal tuner exactly Z0', () => {
  const half = MM.systemChain(fakeRes(10, 120, -40), { z0: 50, feed: lossless(LAMBDA10 / 2) });
  close(half.radio.R, 120, 1e-9, 'half-wave R'); close(half.radio.X, -40, 1e-9, 'half-wave X');
  close(half.feedline.eta, 1, 1e-12, 'lossless line'); close(half.k, 1, 1e-12, 'k'); assert.equal(half.ref, 'delivered');
  assert.equal(half.mismatch, null, 'no radio described: no mismatch is taken');
  const quarter = MM.systemChain(fakeRes(10, 120, -40), { z0: 50, feed: lossless(LAMBDA10 / 4) });
  close(quarter.radio.R, 18.75, 1e-9, 'quarter-wave R'); close(quarter.radio.X, 6.25, 1e-9, 'quarter-wave X');
  const ideal = MM.systemChain(fakeRes(10, 120, -40), { z0: 50, feed: lossless(LAMBDA10 / 4), tuner: { type: 'ideal', at: 'radio' } });
  assert.deepEqual([ideal.radio.R, ideal.radio.X, ideal.radio.swr, ideal.mismatch.eta], [50, 0, 1, 1]); close(ideal.k, 1, 1e-12, 'k');
  close(ideal.lineEnd.R, 18.75, 1e-9, 'the tuner sees the line end');
  // a 50 ohm radio straight into 150 ohm: |G| = 0.5, a quarter of the available power is reflected, taken once
  const none = MM.systemChain(fakeRes(10, 150, 0), { z0: 50, tuner: { type: 'none', at: 'antenna' } });
  assert.equal(none.ref, 'available'); close(none.k, 0.75, 1e-12, 'k');
  assert.deepEqual(none.stages.map(s => s.key), ['mismatch']);
  assert.equal(none.tuner.at, 'radio', 'no tuner is at the radio, wherever it was set');
});

test('lossy fixtures: an L network from 200 to 50 Ω loses Q_net/Q_coil; RG-213 loses 0.75 dB matched and 1.13 dB at SWR 3 (14 MHz, 30 m)', () => {
  const L = MM.systemChain(fakeRes(14, 200, 0), { z0: 50, tuner: { type: 'L', at: 'radio', qL: 100, qC: 1e9, cmax: 2000, lmax: 25 } });
  assert.ok(L.tuner.ok);
  const lossL = 1 - L.tuner.eta;
  assert.ok(Math.abs(lossL / (Math.sqrt(3) / 100) - 1) < 0.05, 'L network loss ' + lossL + ', Q_net/Q_coil = ' + Math.sqrt(3) / 100);
  close(L.radio.R, 50, 1e-6, 'matched'); close(L.radio.X, 0, 1e-6, 'matched');
  const coax = len => ({ cable: 'RG-213', len });
  const m50 = MM.systemChain(fakeRes(14, 50, 0), { z0: 50, feed: coax(30) }), m150 = MM.systemChain(fakeRes(14, 150, 0), { z0: 50, feed: coax(30) });
  close(-10 * Math.log10(m50.feedline.eta), 0.75, 0.02, 'matched loss dB'); close(-10 * Math.log10(m150.feedline.eta), 1.13, 0.02, 'loss at SWR 3 dB');
  assert.ok(m150.radio.swr < 3, 'the line makes the SWR look better at the radio');
});

test('a mismatch is taken once, at the radio: a tuner at the antenna that cannot match is bypassed, as with no tuner at all', () => {
  const feed = { cable: 'RG-58', len: 25 }, at = 3.6, Z = [900, -1400];
  const failed = MM.systemChain(fakeRes(at, Z[0], Z[1]), { z0: 50, feed, tuner: { type: 'L', at: 'antenna', qL: 100, qC: 1000, cmax: 1, lmax: 0.01 } });
  const none = MM.systemChain(fakeRes(at, Z[0], Z[1]), { z0: 50, feed, tuner: { type: 'none', at: 'radio' } });
  assert.equal(failed.tuner.ok, false); assert.equal(failed.tuner.bypassed, true);
  assert.deepEqual(failed.stages.map(s => s.key), ['mismatch', 'feedline'], 'no loss at the antenna for a tuner that is not in circuit');
  close(failed.k, none.k, 1e-12, 'the same as a radio without a tuner');
  const g = (R, X) => Math.hypot(R - 50, X) / Math.hypot(R + 50, X), gr = g(failed.lineEnd.R, failed.lineEnd.X), ga = g(Z[0], Z[1]);
  close(failed.k, (1 - gr * gr) * failed.feedline.eta, 1e-12, 'k = (1 - |G_radio|²) · line');
  assert.ok(Math.abs(failed.k - (1 - ga * ga) * failed.feedline.eta) > 0.01, 'not the antenna-plane |G|² on top of the mismatched line (a second count)');
});

/* ---------- upstream's EFOC29 file, solved here ---------- */
test('upstream\'s EFOC29 with a Guanella 4:1, an L tuner at the antenna and 25 m of RG-58: the same unun, tuner and feed-line numbers', () => {
  const num = APP.numeric(APP.open(upstreamFile('system-chain.maa')));
  assert.equal(num.loads.length, 0);
  for (const s of REF.files['system-chain.maa'].solves) {
    const res = MM.solve(num, s.f), sys = MM.systemChain(res, num), fp = MM.feedpoint(res, num), what = s.f + ' MHz';
    for (const k of ['R', 'X', 'eta', 'core', 'cu', 'line', 'B1', 'V1', 'surface', 'curie']) close(sys.xfmr[k], s.xfmr[k], 1e-9, what + ' unun ' + k);
    for (const k of ['inR', 'inX', 'swrIn', 'R', 'X', 'eta']) close(sys.tuner[k], s.tuner[k], 1e-9, what + ' tuner ' + k);
    for (const k of ['R', 'X', 'swr', 'eta', 'lossDb', 'matchedDb']) close(sys.feedline[k], s.feed[k], 1e-9, what + ' feed line ' + k);
    close(fp.R, s.R, 1e-9, what + ' feed point R'); close(fp.X, s.X, 1e-9, what + ' feed point X'); close(fp.swr, s.swr, 1e-9, what + ' SWR');
    assert.equal(fp.plane, 'transformer input');
    // upstream leaves out what the radio reflects of the line's own small mismatch (SWR about 1.01 here); it is taken here, once
    const g = Math.hypot(s.feed.R - 50, s.feed.X) / Math.hypot(s.feed.R + 50, s.feed.X);
    close(sys.k, (1 - g * g) * s.feed.eta * s.tuner.eta * s.xfmr.eta, 1e-12, what + ' chain');
    assert.deepEqual(sys.stages.map(x => x.key), ['mismatch', 'feedline', 'tuner', 'xfmr']);
  }
});

/* ---------- several sources ---------- */
test('several sources: the unun and the tuner are left out with a warning; every source gets its own line', () => {
  const res = { f: 7, Pin: 2, warnings: [], sources: [{ spec: 'w1c', R: 60, X: 10, Rant: 60, Xant: 10, ratio: 1, P: 1.2 }, { spec: 'w2c', R: 30, X: -20, Rant: 30, Xant: -20, ratio: 1, P: 0.8 }] };
  const sys = MM.systemChain(res, { z0: 50, feed: { cable: 'RG-213', len: 20 }, xfmr: Object.assign({}, MM.XFMR_PRESETS[9]), tuner: { type: 'T', at: 'radio', qL: 100, qC: 1000, cmax: 250, lmax: 30 } });
  assert.equal(sys.xfmr, null); assert.equal(sys.tuner, null);
  assert.equal(sys.warnings.length, 2);
  assert.match(sys.warnings.join(' '), /unun or balun is left out.*2 sources/); assert.match(sys.warnings.join(' '), /tuner is left out.*2 sources/);
  assert.equal(sys.feedline.n, 2);
  const lines = sys.feedline.lines, Pa = lines.reduce((a, l) => a + l.Pa, 0), Pr = lines.reduce((a, l) => a + l.Pr, 0);
  close(sys.feedline.eta, Pa / Pr, 1e-12, 'the share of all lines together');
});

/* ---------- where the power goes ---------- */
function solvedShares(model, f) {
  const res = MM.solve(model, f), a = MM.analyzeSolved(res, model), bud = MM.power.budget(res, model, { pat: a.pat });
  return { res, bud, sys: MM.systemChain(res, model), shares: MM.power.system(MM.systemChain(res, model), bud) };
}
test('from the radio to the sky: radiated, every loss, the reflected power and the remainder add up to the reference power', () => {
  const base = APP.numeric(APP.open(upstreamFile('system-chain.maa')));
  const variants = [
    ['as upstream wrote it', m => m],
    ['no tuner', m => Object.assign(m, { tuner: { type: 'none', at: 'radio' } })],
    ['T tuner at the radio', m => Object.assign(m, { tuner: { type: 'T', at: 'radio', qL: 100, qC: 1000, cmax: 250, lmax: 30 } })],
    ['the ideal ratio, a line only', m => Object.assign(m, { xfmr: undefined, tuner: undefined })],
    ['free space', m => Object.assign(m, { ground: Object.assign(m.ground, { type: 0 }) })]
  ];
  for (const [what, edit] of variants) {
    const m = JSON.parse(JSON.stringify(edit(plain(base)))), { shares } = solvedShares(m, 3.6);
    close(shares.rows.reduce((a, r) => a + r.share, 0), 1, 1e-9, what + ': the shares add up');
    assert.ok(shares.rows.every(r => typeof r.key === 'string' && typeof r.label === 'string' && Number.isFinite(r.share)), what);
    const rem = shares.rows.find(r => r.key === 'remainder');
    assert.equal(rem.label, m.ground.type === 2 ? 'Ground and unresolved' : 'Unresolved', what + ': the remainder keeps its name');
    const fl = shares.rows.find(r => r.key === 'feedline');
    assert.match(fl.label, /inside of the coax/i, what + ': the feed line is the coax\'s inside, not a drawn shield wire');
  }
});

/* ---------- links and the tool server's model: the radio side as it is, or refused ---------- */
test('links: the radio side comes back as it was sent; a model without one keeps its payload; a malformed part is refused by name', async () => {
  const { SWShare } = globalThis;
  const m = APP.open(upstreamFile('system-chain.maa'));
  const hash = await SWShare.encode({ model: m, calcFreq: 3.6 }), back = (await SWShare.decode(hash)).model;
  for (const k of ['feed', 'xfmr', 'tuner']) assert.deepEqual(plain(back[k]), m[k], k);
  assert.equal(APP.saveMaa(back), upstreamFile('system-chain.maa'), 'the link opens to the same file, byte for byte');
  const bare = plain(m); delete bare.feed; delete bare.xfmr; delete bare.tuner;
  const s = plain(SWShare.sanitize({ model: bare, calcFreq: 3.6 }).model);
  for (const k of ['feed', 'xfmr', 'tuner']) assert.equal(k in s, false, 'no ' + k + ' made up');
  const bad = async (edit, re) => {
    const x = plain(m); edit(x);
    assert.throws(() => SWShare.sanitize({ model: x, calcFreq: 3.6 }), err => err instanceof SWShare.ShareError && re.test(err.message));
  };
  await bad(x => { x.feed.len = -1; }, /feed line.*length/);
  await bad(x => { x.feed = 'RG-58'; }, /feed line must be an object/);
  await bad(x => { x.feed.custom = true; delete x.feed.vf; }, /feed line.*velocity factor/);
  await bad(x => { x.feed.duty = 0; }, /feed line.*duty/);
  await bad(x => { x.xfmr.topo = 'balun'; }, /unun or balun.*winding/);
  await bad(x => { x.xfmr.mix = 31; }, /unun or balun.*material/);
  await bad(x => { x.xfmr.stack = 0; }, /unun or balun.*stacked/);
  await bad(x => { x.xfmr.extra = 1; }, /unun or balun has a field this version does not know \(extra\)/);
  await bad(x => { x.tuner.type = 'pi'; }, /tuner.*type/);
  await bad(x => { x.tuner.at = 'mast'; }, /tuner.*at the radio or at the antenna/);
  await bad(x => { x.tuner.qL = 0; }, /tuner.*Q/);
});

test('.maa: the radio side is read as written, once, or refused with its line named', () => {
  const text = upstreamFile('system-chain.maa');
  const swap = (from, to) => { assert.ok(text.includes(from), from); return text.replace(from, to); };
  const no = (t, re) => assert.throws(() => MM.parseMAA(t), re);
  no(swap('Sommerwire TUNER: L, antenna, 120, 1000, 2000, 25', 'Sommerwire TUNER: L, antenna, 120, 1000, 2000, 25\r\nSommerwire TUNER: T, radio, 100, 500, 500, 30'), /more than one Sommerwire TUNER line/);
  no(swap('Sommerwire TUNER: L, antenna, 120, 1000, 2000, 25', 'Sommerwire TUNER: L, antenna, 120, 1000, 2000'), /TUNER line of the \.maa file has 5 fields; it has 6/);
  no(swap('Sommerwire TUNER: L, antenna, 120, 1000, 2000, 25', 'Sommerwire TUNER: L, antenna, x, 1000, 2000, 25'), /TUNER line.*Q of its coil/);
  no(swap('Sommerwire FEED: RG-58, 25, 50, 0.66, 1.3138, 0.02874, lib, 100', 'Sommerwire FEED: RG-58, 25, 50, 0.66, 1.3138, 0.02874, maybe, 100'), /FEED line.*custom or lib/);
  no(swap('Sommerwire FEED: RG-58, 25, 50, 0.66, 1.3138, 0.02874, lib, 100', 'Sommerwire FEED: RG-58, -3, 50, 0.66, 1.3138, 0.02874, lib, 100'), /FEED line.*length/);
  no(swap('Sommerwire DUTY: 0.44, 40', 'Sommerwire DUTY: 2, 40'), /DUTY line.*duty cycle/);
  no(swap('Sommerwire XFMR: guanella, FT240, 31,', 'Sommerwire XFMR: guanella, FT37, 31,'), /XFMR line.*core FT37/);
  // a custom cable keeps its own numbers; a library cable named custom too
  const custom = MM.parseMAA(swap('Sommerwire FEED: RG-58, 25, 50, 0.66, 1.3138, 0.02874, lib, 100', 'Sommerwire FEED: My coax, 12.5, 75, 0.8, 0.5, 0.01, custom, 50'));
  assert.deepEqual(plain(custom.feed), { cable: 'My coax', len: 12.5, z0: 75, vf: 0.8, k1: 0.5, k2: 0.01, custom: true, pw: 50, duty: 0.44, amb: 40 });
  assert.match(MM.toMAA(custom), /\r\nSommerwire FEED: My coax, 12\.5, 75, 0\.8, 0\.5, 0\.01, custom, 50\r\n/);
});

/* ---------- browser: the radio side on the page ---------- */
const { launch, skip } = require('./chromium.js');
let browser;
test.before(async () => { if (!skip()) browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });
const READY = `(() => document.querySelectorAll('#exampleSel option').length > 1 && !!document.querySelector('#mName').value && !!document.querySelector('#w0x1'))()`;
const CALCULATED = `(() => /Calculated/.test(document.querySelector('#status').textContent))()`;
const DONE = `(() => /Calculated/.test(document.querySelector('#status').textContent) && !/…/.test(document.querySelector('#roG').textContent))()`;
const pick = id => `(() => { const s = document.querySelector('#exampleSel'); s.value = '${id}'; s.dispatchEvent(new Event('change')); return true; })()`;
const STATE = `(() => ({ zk: document.querySelector('#roZK').textContent, z: document.querySelector('#roZ').textContent, radioHidden: document.querySelector('#roRadioBox').hidden,
  radio: document.querySelector('#roRadio').textContent, radioS: document.querySelector('#roRadioS').textContent, sysHidden: document.querySelector('#systemSum').hidden,
  sys: document.querySelector('#systemSum').textContent, over: document.documentElement.scrollWidth - innerWidth }))()`;
const thrown = p => p.events().filter(e => e.method === 'Runtime.exceptionThrown').map(e => e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text);
const zTxt = (R, X) => (+R).toFixed(1) + (X >= 0 ? ' + j' : ' − j') + Math.abs(X).toFixed(1);

test('Chromium 1280 px: an older model shows what it showed; the EFOC29 with RG-58 gets the radio end, the planes and where the power goes; an edit is never shown on an old result', { skip: skip(), timeout: 240000 }, async () => {
  const p = await browser.page({ width: 1280, height: 900, fresh: true });
  try {
    await p.until(READY, 60000); await p.until(DONE, 120000);
    let st = await p.evaluate(STATE);
    assert.deepEqual([st.zk, st.radioHidden, st.sysHidden], ['Impedance (Ω)', true, true], 'the default EFOC29 flat top: no radio side, as before');
    // ID 66, solved in the page: the same planes as the engine gives for the same model here
    APP.ctx.__id = 66;
    const num = plain(APP.run('S.model = normalize(clone(EXAMPLES[EXAMPLE_INDEX_BY_ID.get(__id)])); numericModel()'));
    const sys = MM.systemChain(MM.solve(num, 3.6), num);
    await p.evaluate(pick(66));
    await p.until(`document.querySelector('#mName').value.startsWith('EFOC29 end-fed, flat top at 8 m')`);
    await p.evaluate(`(() => { const c = document.querySelector('#cFreq'); c.value = '3.6'; c.dispatchEvent(new Event('input', { bubbles: true })); c.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await p.evaluate(`(document.querySelector('#calcBtn').click(), true)`);
    await p.until(`${DONE} && !document.querySelector('#roRadioBox').hidden && /From the radio/.test(document.querySelector('#systemSum').textContent)`, 120000);
    st = await p.evaluate(STATE);
    assert.equal(st.zk, 'Feed point (Ω)');
    assert.equal(st.z, zTxt(sys.feedpoint.R, sys.feedpoint.X), 'the feed point is the coax side, after the ideal 4:1');
    assert.equal(st.radio, zTxt(sys.lineEnd.R, sys.lineEnd.X), 'the radio end of 25 m of RG-58');
    assert.match(st.radioS, /^SWR 3\.0\d · 25 m RG-58$/);
    assert.match(st.sys, /Feed line \(25 m of RG-58\): inside of the coax/);
    assert.match(st.sys, /Ground and unresolved/);
    assert.ok(!/Reflected/.test(st.sys), 'no tuner set: no mismatch taken');
    // the results table shows its two radio-side columns once a row has one: the same SWR as the tile, the same radiated share as the box
    const cols = await p.evaluate(`(() => { const t = document.querySelector('#resTbl'), c = t.querySelectorAll('tbody tr.latest td.sys');
      const rad = [...document.querySelectorAll('#systemSum tbody tr')].find(tr => /^Radiated/.test(tr.cells[0].textContent));
      return { nosys: t.classList.contains('nosys'), shown: getComputedStyle(c[0]).display !== 'none', swr: c[0].textContent, sys: c[1].textContent, box: rad && rad.cells[1].textContent }; })()`);
    assert.deepEqual([cols.nosys, cols.shown, 'SWR ' + cols.swr], [false, true, st.radioS.split(' · ')[0]]);
    assert.equal(cols.sys + ' %', cols.box, 'System % is the radiated row of the box');
    // the Radio side card shows the model's parts; a tuner set there makes the old result stale until it is solved again
    assert.deepEqual(await p.evaluate(`[document.querySelector('#fCab').value, document.querySelector('#fLen').value, document.querySelector('#tType').value, document.querySelector('#xPre').value]`), ['RG-58', '25', '', '']);
    // [14c059f] the card is drawn as the chain from the antenna side to the radio: each part with its symbol on one vertical line
    assert.deepEqual(await p.evaluate(`[...document.querySelectorAll('#sysCard .syschain > .stage')].map(s => [s.querySelector('h3').firstChild.textContent.trim(), s.getAttribute('aria-labelledby') === s.querySelector('h3').id,
      !!s.querySelector('.stage-icon svg'), getComputedStyle(s.querySelector('.stage-icon'), '::before').borderLeftWidth])`),
      [['Unun or balun', true, true, '2px'], ['Feed line', true, true, '2px'], ['Tuner', true, true, '2px'], ['Radio', true, true, '2px']]);
    await p.evaluate(`(() => { document.querySelector('#autoCalc').checked = false; const t = document.querySelector('#tType'); t.value = 'none'; t.dispatchEvent(new Event('change')); return true; })()`);
    await p.until(`/Model changed/.test(document.querySelector('#status').textContent)`);
    assert.ok(!/Reflected/.test(await p.evaluate(`document.querySelector('#systemSum').textContent`)), 'the old result is not redrawn as the new one');
    assert.deepEqual(await p.evaluate(`['#systemSum', '.readout'].map(s => document.querySelector(s).classList.contains('stale'))`), [true, true], 'dimmed with the readout until solved again');
    await p.evaluate(`(document.querySelector('#calcBtn').click(), true)`);
    await p.until(`${DONE} && /Reflected at the radio \\(no tuner\\)/.test(document.querySelector('#systemSum').textContent)`, 120000);
    assert.match(await p.evaluate(`document.querySelector('#roRadioS').textContent`), /% reflected/);
    assert.equal(await p.evaluate(`document.querySelector('#systemSum').classList.contains('stale')`), false);
    // a load made a ferrite choke gets its five cells with Koen's defaults; made R + jX again, they are gone
    const type = v => `(() => { const s = document.querySelector('#l0type'); s.value = '${v}'; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`;
    await p.evaluate(`(document.querySelector('#addLoad').click(), true)`);
    await p.evaluate(type(4));
    await p.until(`!!document.querySelector('#l0core')`);
    assert.deepEqual(await p.evaluate(`['#l0type', '#l0core', '#l0mix', '#l0stack', '#l0N', '#l0Cs'].map(id => document.querySelector(id).value)`), ['4', 'FT240', '31', '1', '12', '3']);
    await p.evaluate(type(1));
    await p.until(`!document.querySelector('#l0core') && document.querySelector('#l0type').value === '1'`);
    // [7093e02] the unun designs are listed by impedance ratio, lowest first; a design far from the source's Balun ratio (4:1 in
    // this example) is flagged in the card at once, and the flag follows the Balun ratio on the Sources table
    const ratioOf = x => Math.round(MM.xfmrRatio(x));
    const groups = [...new Set(MM.XFMR_PRESETS.map(ratioOf))].sort((a, b) => a - b).map(r => r + ':1 ' + MM.XFMR_PRESETS.filter(x => ratioOf(x) === r).map(x => x.id).join(' | '));
    assert.deepEqual(groups.map(g => g.split(' ')[0]), ['4:1', '9:1', '49:1', '64:1']);
    assert.deepEqual(await p.evaluate(`[...document.querySelectorAll('#xPre optgroup')].map(g => g.label + ' ' + [...g.children].map(o => o.textContent).join(' | '))`), groups);
    assert.deepEqual(await p.evaluate(`[...document.querySelector('#xPre').children].filter(o => o.tagName === 'OPTION').map(o => o.value)`), [''], 'None first, outside the groups');
    const sel = (id, v, ev = 'change') => `(() => { const s = document.querySelector('${id}'); s.value = '${v}'; s.dispatchEvent(new Event('${ev}', { bubbles: true })); return true; })()`;
    const xWarn = `(() => { const w = document.querySelector('#xWarn'); return w.hidden ? '' : w.textContent; })()`;
    assert.equal(await p.evaluate(xWarn), '', 'no unun chosen: nothing to flag');
    await p.evaluate(sel('#xPre', '0'));
    assert.match(await p.evaluate(xWarn), /^This is a 49:1 design, but the source is set up for a 4:1 balun \(Balun ratio on the Sources table\)\. .*divided by 49 instead of 4/);
    assert.equal(await p.evaluate(`document.querySelector('#xPre').selectedOptions[0].parentElement.label`), '49:1', 'the chosen design shows in its group');
    await p.evaluate(sel('#xPre', '11'));
    assert.equal(await p.evaluate(xWarn), '', 'a 4:1 Guanella fits the 4:1 source');
    await p.evaluate(sel('#xPre', '0'));
    await p.evaluate(sel('#s0ratio', '49', 'input'));
    assert.equal(await p.evaluate(xWarn), '', 'the Balun ratio set to 49: the 49:1 design fits');
    await p.evaluate(sel('#s0ratio', '4', 'input'));
    assert.match(await p.evaluate(xWarn), /^This is a 49:1 design/);
    await p.evaluate(sel('#xNs', '4', 'input'));
    assert.equal(await p.evaluate(xWarn), '', 'own design wound 2:4, so 4:1: it fits, while typing');
    await p.evaluate(sel('#xPre', ''));
    assert.equal(await p.evaluate(xWarn), '', 'back to the ideal ratio');
    assert.deepEqual(thrown(p), []);
  } finally { await p.close(); }
});

test('Chromium sweep: with a radio side the SWR chart adds the radio end (dashed) and a chart shows where the radio\'s power goes, each with its legend; without one, nothing new', { skip: skip(), timeout: 300000 }, async () => {
  const p = await browser.page({ width: 1280, height: 900, fresh: true });
  const set = (id, v) => `(() => { const e = document.querySelector('${id}'); e.value = '${v}'; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`;
  const SWEEP = `(() => ({ eff: !document.querySelector('#chEffBox').hidden, lgSwr: document.querySelector('#lgSwr').hidden ? null : [...document.querySelectorAll('#lgSwr span')].map(s => s.textContent),
    lgEff: [...document.querySelectorAll('#lgEff span')].map(s => s.textContent), title: document.querySelector('#effTitle').textContent,
    heads: [...document.querySelectorAll('#swBands thead th')].map(t => t.textContent) }))()`;
  const run = async (from, to) => {
    await p.evaluate(`(document.querySelector('nav.tabs [data-tab="sweep"]').click(), true)`);
    await p.evaluate(set('#swMode', 'custom')); await p.evaluate(set('#swFrom', from)); await p.evaluate(set('#swTo', to)); await p.evaluate(set('#swN', '5'));
    await p.evaluate(`(document.querySelector('#swRun').click(), true)`);
    await p.until(`/^5 points in /.test(document.querySelector('#swStatus').textContent)`, 240000);
  };
  try {
    await p.until(READY, 60000); await p.until(DONE, 120000);
    // the default EFOC29 flat top: the sweep page as before
    await run('3.5', '3.8');
    let s = await p.evaluate(SWEEP);
    assert.deepEqual([s.eff, s.lgSwr], [false, null]);
    assert.ok(!s.heads.includes('Best SWR at radio') && !s.heads.includes('System %'), s.heads.join(' | '));
    // ID 66 with an L tuner at the radio: the radio end, and the radio's power kind by kind
    await p.evaluate(`(document.querySelector('nav.tabs [data-tab="calc"]')?.click(), true)`);
    await p.evaluate(pick(66));
    await p.until(`document.querySelector('#mName').value.startsWith('EFOC29 end-fed, flat top at 8 m') && ${DONE}`, 120000);
    await p.evaluate(set('#tType', 'L'));
    await run('3.5', '3.8');
    s = await p.evaluate(SWEEP);
    assert.equal(s.eff, true);
    assert.deepEqual(s.lgSwr, ['At the feed point', 'At the radio end of the feed line']);
    assert.deepEqual(s.lgEff.slice(0, 4), ['Radiated', 'Ground and unresolved', 'Wires, loads and lines of the antenna', 'Feed line (inside of the coax)']);
    assert.match(s.lgEff[s.lgEff.length - 1], /^Tuner/);
    assert.equal(s.title, "Where the radio's power goes (%)");
    assert.ok(s.heads.includes('Best SWR at radio') && s.heads.includes('System %'), s.heads.join(' | '));
    assert.deepEqual(thrown(p), []);
  } finally { await p.close(); }
});

test('Chromium 390 px and the 247 px embed: the radio side fits; the embed of the default model is unchanged', { skip: skip(), timeout: 240000 }, async () => {
  const p = await browser.page({ width: 390, height: 844, mobile: true, fresh: true });
  try {
    await p.until(READY, 60000); await p.until(DONE, 120000);
    await p.evaluate(pick(66));
    await p.until(`${DONE} && !document.querySelector('#roRadioBox').hidden`, 120000);
    const st = await p.evaluate(STATE);
    assert.ok(st.over <= 0, 'no sideways scroll at 390 px: ' + st.over);
    assert.equal(await p.evaluate(`(() => { const b = document.querySelector('#roRadioBox').getBoundingClientRect(); return b.width > 0 && b.right <= innerWidth + 0.5; })()`), true);
    assert.deepEqual(thrown(p), []);
  } finally { await p.close(); }
  const e = await browser.page({ width: 247, height: 600, url: 'index.html?embed=1', fresh: true });
  try {
    await e.until(`!!document.querySelector('#mName') && document.documentElement.classList.contains('embed')`, 60000);
    await new Promise(r => setTimeout(r, 1500));
    const st = await e.evaluate(`(() => ({ over: document.documentElement.scrollWidth - innerWidth, sysShown: !!document.querySelector('#systemSum') && document.querySelector('#systemSum').offsetParent !== null && !document.querySelector('#systemSum').hidden }))()`);
    assert.ok(st.over <= 0, 'no sideways scroll at 247 px: ' + st.over);
    assert.equal(st.sysShown, false, 'the default model has no radio side in the embed');
    assert.deepEqual(thrown(e), []);
  } finally { await e.close(); }
});

// The .maa round trip on the page itself (Open .maa, design frequency 1.8366 MHz, Save .maa through a stubbed save dialog,
// Open .maa of what the page saved), with upstream's file for the same choke; then two files that must be refused
test('Chromium: Open .maa takes the 160 m choke at 1.8366 MHz (header 1.837) from upstream and from the page\'s own Save .maa; another load\'s row and an unknown row type are refused with the load named', { skip: skip(), timeout: 240000 }, async () => {
  const p = await browser.page({ width: 1280, height: 900, fresh: true });
  const up = upstreamFile('choke-160m-1.8366.maa'), row = 'w2c,\t1,\t16790.654,\t13246.231';
  const open = text => p.evaluate(`(() => { const m = document.querySelector('#mName'); m.value = 'before'; m.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#status').textContent = '';
    const dt = new DataTransfer(); dt.items.add(new File([${JSON.stringify(text)}], 'choke.maa', { type: 'text/plain' }));
    const i = document.querySelector('#fileIn'); i.files = dt.files; i.dispatchEvent(new Event('change')); return true; })()`);
  const CHOKE = `['#l0type', '#l0core', '#l0mix', '#l0stack', '#l0N', '#l0Cs'].map(id => document.querySelector(id).value)`;
  const MSG = `(document.querySelector('#status span:last-child') || { textContent: '' }).textContent`;
  try {
    await p.until(READY, 60000); await p.until(DONE, 120000);
    await p.evaluate(`(document.querySelector('#autoCalc').checked = false, true)`);   // no calculation to overwrite what Open says
    await open(up);
    await p.until(`document.querySelector('#mName').value === 'Rounding'`, 30000);
    assert.deepEqual(await p.evaluate(CHOKE), ['4', 'FT240', '43', '3', '15', '10'], 'upstream\'s file: the choke, type 4');
    assert.equal(await p.evaluate(`document.querySelector('#mFreq').value`), '1.837');
    assert.doesNotMatch(await p.evaluate(MSG), /Could not read/);
    // the design frequency to 1.8366 MHz, then the page's own Save .maa
    await p.evaluate(`(() => { const f = document.querySelector('#mFreq'); f.value = '1.8366'; f.dispatchEvent(new Event('input', { bubbles: true }));
      window.__saved = null; window.showSaveFilePicker = async () => ({ createWritable: async () => ({ write: async t => { window.__saved = String(t); }, close: async () => {} }) });
      document.querySelector('#saveBtn').click(); return true; })()`);
    await p.until(`typeof window.__saved === 'string'`, 30000);
    const saved = await p.evaluate(`window.__saved`), lines = saved.split('\r\n');
    assert.deepEqual([lines[2], lines[lines.indexOf('*** Load ***') + 2]], ['1.837', row], 'saved: the header to three decimals, the row at 1.8366 MHz');
    await open(saved);
    await p.until(`document.querySelector('#mName').value === 'Rounding'`, 30000);
    assert.deepEqual(await p.evaluate(CHOKE), ['4', 'FT240', '43', '3', '15', '10'], 'the page\'s own file opens again with its choke');
    assert.doesNotMatch(await p.evaluate(MSG), /Could not read/);
    // refused with the load named, and nothing is loaded
    for (const [text, re] of [[up.replace(row, 'w2c,\t1,\t2658,\t-3726.852'), /^Could not read choke\.maa: Load 1 \(w2c\): its Sommerwire CHOKE line does not match/],
      [up.replace(row, 'w2c,\t3,\t16790.654,\t13246.231'), /^Could not read choke\.maa: Load 1 \(w2c\) in the \.maa file has type "3"\. A load row holds type 0/]]) {
      await open(text);
      await p.until(`/Could not read/.test(${MSG})`, 30000);
      assert.match(await p.evaluate(MSG), re);
      assert.equal(await p.evaluate(`document.querySelector('#mName').value`), 'before', 'nothing was loaded');
    }
    assert.deepEqual(thrown(p), []);
  } finally { await p.close(); }
});
