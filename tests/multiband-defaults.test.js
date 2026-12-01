/* Multiband defaults for built-in examples (index.html, efhwgen.js).
 * Run from the repository root:  node --test tests/
 * 1. Which examples carry band frequencies (model.bands, MHz), and that each one is defensible: inside an IARU
 *    Region 1 amateur band and stated in the example itself (or the midpoint of a range it states).
 *    Only the listed RF.Guru presets carry bands.
 * 2. Engine values at those frequencies, so the band list and the example's own claims stay in step.
 * 3. The UI flow: one full calculation also solves the other bands; edits clear them; late results are dropped.
 * 4. The pattern view: saved views open with horizontal + vertical polarization on the same cuts. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const ROOT = path.join(__dirname, '..');
require(path.join(ROOT, 'engine.js'));
require(path.join(ROOT, 'structgen.js'));
require(path.join(ROOT, 'efhwgen.js'));
const MM = globalThis.MM;
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
function section(start, end) {
  const i = html.indexOf(start), j = html.indexOf(end, i);
  assert.ok(i >= 0 && j > i, 'section ' + start);
  return html.slice(i, j);
}

// the app's own example table, normalize() and numericModel(), run in a sandbox
const app = vm.createContext({ MM, WMStruct: globalThis.WMStruct, rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL, rfGuruEfoc29: globalThis.rfGuruEfoc29, clone: o => JSON.parse(JSON.stringify(o)) });
vm.runInContext(section('const NF_MODES', '/* ---------------- worker') + section('/* amateur HF bands per IARU region', '/* Naming of the high-angle window') +
  section('const VU_BANDS', 'const hfBands'), app);
const EXAMPLES = vm.runInContext('EXAMPLES', app);
const HAM1 = vm.runInContext('HAM_BANDS[1].concat(VU_BANDS[1])', app);
const appModel = i => vm.runInContext('S.model = normalize(clone(EXAMPLES[' + i + '])); numericModel()', app);
const plain = v => JSON.parse(JSON.stringify(v)); // vm arrays have another realm's prototype
const byName = n => {
  const exact = EXAMPLES.findIndex(e => e.name === n);
  if (exact >= 0) return exact;
  const i = EXAMPLES.findIndex(e => e.name.startsWith(n)); assert.ok(i >= 0, n); return i;
};

// examples with explicit operating frequencies
const EFOC_NAME = 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, ';
const CENTRE_STUB = 'RF.Guru EFOC8040 sloper, 80/40 m, 4:1, centre stub';
const EFOC30 = 'RF.Guru EFOC30 end-fed off-centre, 30 m, 4:1, flat top';
const EFOC1712 = 'RF.Guru EFOC1712 end-fed off-centre, 17/12 m, 4:1, flat top, 2.5 m stub';
const EFOC1712_SLOPER = 'RF.Guru EFOC1712 end-fed off-centre, 17/12 m, 4:1, sloper, 2.62 m stub';
const EFOC29_BANDS = [3.6, 7.1, 10.125, 14.175, 18.118, 21.225, 24.94, 28.5];
const EFOC17_LAYOUT_BANDS = [7.1, 10.125, 14.175, 18.118, 21.225, 24.94, 28.5];
const TERMILOOP_BANDS = [1.85, 3.6, 5.36, 7.1, 10.125, 14.175, 18.118, 21.225, 24.94, 28.5, 50.15];
const DX_COMMANDER_BANDS = [7.1, 10.125, 14.175, 18.118, 21.225, 24.94, 28.5];
// RF.Guru VertX A, B and C (tests/vertx.test.js): the supplied links' bands; they open at the links' 14.175 MHz, not
// at their first band, and store no pattern view, so opening one keeps the view on screen as the links do. VertX D
// (tests/vertx-d.test.js) does the same with its five bands, 20 to 10 m.
const VERTX = ['RF.Guru VertX A, original layout', 'RF.Guru VertX B, 10 m wire sloped out', 'RF.Guru VertX C, no 40/80 m wires, 15 and 10 m wires sloped out', 'RF.Guru VertX D, 20–10 m'];
const VERTX_BANDS = [3.65, 7.1, 10.125, 14.175, 18.118, 21.225, 24.94, 28.5];
const EXPECTED = {
  'RF.Guru EFHW16080': [1.85, 3.65],
  'RF.Guru EFHW8040': [3.65, 7.1],
  [EFOC_NAME + 'flat top']: EFOC29_BANDS,
  [EFOC_NAME + 'sloper']: EFOC29_BANDS,
  [EFOC_NAME + 'inverted U']: EFOC29_BANDS,
  [EFOC_NAME + 'inverted L']: EFOC29_BANDS,
  'RF.Guru EFOC17 end-fed off-centre, 40/20/17/15/10 m, 4:1, flat top': [7.1, 14.175, 18.118, 21.225, 28.5],
  'RF.Guru EFOC17 end-fed off-center, 40/20/15/10 m, 4:1, sloper': EFOC17_LAYOUT_BANDS,
  'RF.Guru EFOC17 end-fed off-center, 40/20/15/10 m, 4:1, inverted L': EFOC17_LAYOUT_BANDS,
  'RF.Guru EFOC8 end-fed off-centre, 20/10 m, 4:1, flat top': [14.175, 28.5],
  [CENTRE_STUB]: [3.6, 7.1],
  [EFOC30]: [10.125],
  [EFOC1712]: [18.118, 24.94],
  [EFOC1712_SLOPER]: [18.118, 24.94],
  'RF.Guru EFHW16080 monoband inverted-L, 160 m, 68:1': [1.932],
  'RF.Guru EFHW8040 monoband inverted-L, 80 m, 70:1': [3.681],
  'RF.Guru EFHW8040 monoband inverted-L, 40 m, 70:1': [7.102],
  'RF.Guru EFHW4020 flat top, 40/20 m, 49:1': [7.1, 14.248],
  'RF.Guru EFHW20 flat top, 20 m, 49:1': [14.169],
  'RF.Guru TermiLoop far end terminated, allband, flat top loop': TERMILOOP_BANDS,
  'RF.Guru TermiLoop cold side terminated, allband, flat top loop': TERMILOOP_BANDS,
  // DX Commander catalogue (tests/dx-commander.test.js): the bands each guide tunes, at the band centres used above
  'DX Commander Classic, 40–10 m': DX_COMMANDER_BANDS,
  'DX Commander Signature 9, 40–10 m': DX_COMMANDER_BANDS,
  'DX Commander Expedition, 40–10 m': DX_COMMANDER_BANDS,
  'DX Commander Expedition speed build, 40/20/15/10 m': [7.1, 14.175, 21.225, 28.5],
  'DX Commander Rapide, 30–10 m': [10.125, 14.175, 18.118, 21.225, 24.94, 28.5],
  'DX Commander Nebula 18 m, 80–17 m': [3.6, 5.36, 7.1, 10.125, 14.175, 18.118, 21.225],
  [VERTX[0]]: VERTX_BANDS,
  [VERTX[1]]: VERTX_BANDS,
  [VERTX[2]]: VERTX_BANDS.slice(2),
  [VERTX[3]]: VERTX_BANDS.slice(3)
};

test('band frequencies only on the examples that state them', () => {
  const got = {};
  EXAMPLES.forEach(e => {
    if (e.bands) {
      const name = Object.keys(EXPECTED).find(k => e.name === k || e.name.startsWith(k + ' inverted-L,'));
      got[name || e.name] = e.bands;
    }
  });
  assert.deepEqual(plain(got), EXPECTED);
});

for (const [name, bands] of Object.entries(EXPECTED)) {
  test(name + ': bands are amateur frequencies stated by the example and include its start frequency', () => {
    const ex = EXAMPLES[byName(name)];
    assert.equal(ex.freq, name.startsWith('RF.Guru TermiLoop ') ? 7.1 : VERTX.includes(name) ? 14.175 : bands[0], 'preset start frequency');
    for (const f of bands) {
      assert.ok(HAM1.some(([lo, hi]) => f >= lo && f <= hi), f + ' MHz inside an IARU Region 1 band');
      const ranges = [...ex.comment.matchAll(/(\d+\.\d+)-(\d+\.\d+) MHz|(\d+\.\d+)-(\d+\.\d+)(?=,| and)/g)].map(m => [+(m[1] || m[3]), +(m[2] || m[4])]);
      const stated = new RegExp('\\b' + String(f).replace('.', '\\.') + '0?\\b').test(ex.comment) || ranges.some(([a, b]) => Math.abs((a + b) / 2 - f) < 1e-9);
      assert.ok(stated, f + ' MHz is stated in the comment (or is the midpoint of a stated range)');
    }
  });
}

test('normalize keeps valid band lists and gives every other model an empty one', () => {
  const norm = m => vm.runInContext('normalize(' + JSON.stringify(m) + ').bands', app);
  assert.deepEqual(plain(norm({ bands: [3.65, '7.1', -1, 'x'] })), [3.65, 7.1]);
  assert.deepEqual(plain(norm({})), []);
});

// EFHW8040: horizontal trimmed for the minimax SWR at 3.65 and 7.1 MHz (vertical 12.5 m, feed 1 m, bend 13.5 m, 4 m shield to 1 m,
// 70:1, soil εr 5, 1 mS/m)
test('EFHW8040 horizontal trim minimises the larger SWR at 3.65 and 7.1 MHz', () => {
  const d = globalThis.RFGURU_EFHW['8040'];
  assert.equal(d.total, 41, 'sourced wire length kept as the reference');
  assert.equal(d.horiz, 28.36, 'chosen horizontal length');
  assert.deepEqual([d.feed, d.bend, d.choke, d.chokeZ, d.eps, d.sigma], [1, 13.5, 4, 1, 5, 0.001], 'feedpoint, bend, shield and soil');
  const m = globalThis.rfGuruEfhwInvL('8040');
  assert.deepEqual(m.bands, [3.65, 7.1]);
  assert.match(m.comment, /28\.36 m/); assert.match(m.comment, /41 m/);
  const n = appModel(byName('RF.Guru EFHW8040'));
  assert.equal(n.wires[0].z1, 1); assert.equal(n.wires[0].z2 - n.wires[0].z1, 12.5); assert.equal(n.sources[0].ratio, 70);
  assert.ok(Math.abs(n.wires[1].x2 - n.wires[1].x1 - 28.36) < 1e-9);
  const s80 = MM.analyze(n, 3.65).swr, s40 = MM.analyze(n, 7.1).swr;
  assert.ok(Math.max(s80, s40) < 2.5 && Math.abs(s80 - s40) < 0.05, 'SWR ' + s80.toFixed(3) + ' / ' + s40.toFixed(3));
  // minimax at 1 cm: 1 cm shorter or longer raises the larger of the two SWRs
  const worst = h => { d.horiz = h; const v = vm.runInContext('S.model = normalize(clone(' + JSON.stringify(globalThis.rfGuruEfhwInvL('8040')) + ')); numericModel()', app);
    return Math.max(MM.analyze(v, 3.65).swr, MM.analyze(v, 7.1).swr); };
  try { assert.ok(worst(28.35) > Math.max(s80, s40) && worst(28.37) > Math.max(s80, s40), 'minimax at 28.36 m'); } finally { d.horiz = 28.36; }
  // local SWR minima: below 3.65 on 80 m and above 7.1 on 40 m (length alone cannot align both)
  const dip = (a, b) => { let best = [0, Infinity]; for (let f = a; f <= b + 1e-9; f += 0.01) { const s = MM.analyze(n, f).swr; if (s < best[1]) best = [f, s]; } return best; };
  const d80 = dip(3.45, 3.6), d40 = dip(7.2, 7.35);
  assert.ok(d80[1] < 1.15 && d80[0] > 3.50 && d80[0] < 3.55, '80 m dip ' + d80.map(v => v.toFixed(3)));
  assert.ok(d40[1] < 1.55 && d40[0] > 7.23 && d40[0] < 7.29, '40 m dip ' + d40.map(v => v.toFixed(3)));
});

test('EFHW16080 uses the user-selected 26 m mast and keeps its 82 m radiator and both bands', () => {
  const d = globalThis.RFGURU_EFHW['16080'];
  const m = globalThis.rfGuruEfhwInvL('16080');
  assert.deepEqual(m.bands, [1.85, 3.65]);
  assert.equal(d.horiz, undefined);
  assert.deepEqual([d.total, d.feed, d.bend, d.choke, d.chokeZ, d.ratio, d.eps, d.sigma], [82, 3.7, 26, 8, 0.5, 68, 5, 0.001]);
  assert.match(m.comment, /user-selected 26\.00 m mast/);
  const n = appModel(byName('RF.Guru EFHW16080'));
  assert.deepEqual(plain(n.wires.map(w => [w.x1, w.y1, w.z1, w.x2, w.y2, w.z2])), [
    [0, 0, 3.7, 0, 0, 26], [0, 0, 26, 59.7, 0, 26], [0, 0, 3.7, 0, -7.3321, 0.5]
  ]);
  assert.deepEqual(plain(n.sources), [{ pos: 'w1b', phase: 0, mag: 1, ratio: 68 }]);
  const s160 = MM.analyze(n, 1.85).swr, s80 = MM.analyze(n, 3.65).swr;
  assert.equal(s160.toFixed(4), '3.8682');
  assert.equal(s80.toFixed(4), '1.4679');
  assert.match(m.comment, new RegExp('SWR ' + s160.toFixed(2).replace('.', '\\.') + ' at 1\\.85 MHz and ' + s80.toFixed(2).replace('.', '\\.') + ' at 3\\.65 MHz'));
});

/* ---------- UI flow ---------- */
function ui(bands, calcFreq = bands[0] || 3.65) {
  const nodes = {}, jobs = [];
  const $ = id => nodes[id] ||= { contains: () => false, innerHTML: '', hidden: false, value: '', checked: false };
  const S = { model: { name: 'm', v: 1, bands }, calcFreq, history: [], dirty: true };
  const ctx = { $, $$: () => [], S, fmt: (x, d = 2) => x.toFixed(d), swrClass: () => 'good',
    numericModel: () => ({ v: S.model.v }), invalidateSweep() {}, validateCells() {}, drawView() {}, renderVars() {}, setStatus() {},
    renderResults() {}, renderReadout() {}, drawPatterns() {}, drawSmith() {}, drawEdPolar() {}, setSweepDefaults() {},
    performance: { now: () => 0 }, setTimeout: () => 0, clearTimeout() {}, document: {},
    job: msg => new Promise(resolve => jobs.push({ msg, resolve })) };
  vm.runInNewContext(section('let calcTimer', "document.addEventListener('input'") + section('async function calculate', 'const GNAME'), ctx);
  const answer = (i, extra) => jobs[i].resolve(Object.assign({ f: jobs[i].msg.f, R: 50 + jobs[i].msg.f, X: 1, swr: 1 + jobs[i].msg.f / 10, z0: 50, warnings: [], sources: [] }, extra));
  return { ctx, S, $, jobs, answer, flush: () => new Promise(setImmediate) };
}

test('UI: one full calculation also solves the other bands of a multiband model', async () => {
  const { ctx, S, $, jobs, answer, flush } = ui([3.65, 7.1]);
  const run = ctx.calculate();
  answer(0); await flush();
  assert.equal(jobs.length, 2, 'main solve reused for the first band, one more for the second');
  assert.equal(jobs[1].msg.f, 7.1);
  answer(1); await run; await flush();
  assert.deepEqual(plain(S.bandRes.rows.map(r => r.f)), [3.65, 7.1]);
  assert.equal(S.history.length, 1, 'band solves do not flood the results list');
  const box = $('#bandRes');
  assert.equal(box.hidden, false);
  assert.match(box.innerHTML, /3\.65 MHz/); assert.match(box.innerHTML, /7\.1 MHz/); assert.match(box.innerHTML, /1\.71/);
});

test('UI: single-band model: no extra solves and no band strip', async () => {
  const { ctx, S, $, jobs, answer, flush } = ui([], 14.1);
  const run = ctx.calculate(); answer(0); await run; await flush();
  assert.equal(jobs.length, 1);
  assert.equal(S.bandRes, null);
  assert.equal($('#bandRes').hidden, true);
});

test('UI: a model edit clears the band numbers and drops a late band result', async () => {
  const { ctx, S, $, jobs, answer, flush } = ui([3.65, 7.1]);
  const run = ctx.calculate(); answer(0); await flush();
  S.model.v = 2; ctx.changed();
  assert.equal(S.bandRes, null);
  answer(1); await run; await flush();
  assert.equal(S.bandRes, null, 'the 7.1 MHz result belonged to the old model');
  assert.doesNotMatch($('#bandRes').innerHTML, /SWR/);
  const again = ctx.calculate(); await flush();
  answer(2); await flush(); answer(3); await again; await flush();
  assert.deepEqual(plain(S.bandRes.rows.map(r => r.f)), [3.65, 7.1]);
});

test('UI: a band result for an older model is dropped even when the edit comes during the main solve', async () => {
  const { ctx, S, jobs, answer, flush } = ui([3.65, 7.1]);
  const run = ctx.calculate();
  S.model.v = 2; ctx.changed();
  answer(0); await run; await flush();
  assert.equal(jobs.length, 1, 'no band solves for a result that is already out of date');
  assert.equal(S.bandRes, null);
});

test('UI: changing only the calculation frequency keeps the band results without re-solving them', async () => {
  const { ctx, S, $, jobs, answer, flush } = ui([3.65, 7.1]);
  let run = ctx.calculate(); answer(0); await flush(); answer(1); await run; await flush();
  S.calcFreq = 7.1; ctx.changed(false, false);
  assert.ok(S.bandRes, 'still valid');
  const band71 = S.bandRes.rows[1];
  run = ctx.calculate(); await run; await flush();
  assert.equal(jobs.length, 2, 'the 7.1 MHz band was already solved for this model: reused, no new solve');
  assert.equal(S.last, band71, 'the band result becomes the latest result');
  assert.equal(S.history[0], band71);
  assert.match($('#bandRes').innerHTML, /class="on"[^>]*data-band="7.1"|data-band="7.1"[^>]*class="on"/);
  // a frequency that is not a band still gets its own solve
  S.calcFreq = 7.15; ctx.changed(false, false);
  run = ctx.calculate(); answer(2); await run; await flush();
  assert.equal(jobs.length, 3, 'only the main solve');
  assert.equal(jobs[2].msg.f, 7.15);
});

test('UI: live calculations while dragging skip the band solves', async () => {
  const { ctx, S, jobs, answer, flush } = ui([3.65, 7.1]);
  const run = ctx.calculate({ live: true }); answer(0); await run; await flush();
  assert.equal(jobs.length, 1);
  assert.equal(S.bandRes, undefined);
});

test('UI: clicking a band makes it the calculation frequency', () => {
  const { ctx, S, $ } = ui([3.65, 7.1]);
  ctx.renderBands();
  $('#bandRes').onclick({ target: { closest: () => ({ dataset: { band: '7.1' } }) } });
  assert.equal(S.calcFreq, 7.1);
  assert.equal($('#cFreq').value, 7.1);
});

test('index.html has the band strip under the readout', () => {
  assert.match(html, /<div class="bandres" id="bandRes"[^>]*hidden/);
});

/* ---------- H + V pattern view ---------- */
test('pattern menu offers Horizontal + vertical and keeps the other modes', () => {
  const sel = html.match(/<select id="polSel"[^>]*>([\s\S]*?)<\/select>/)[1];
  assert.deepEqual([...sel.matchAll(/value="(\w+)"/g)].map(m => m[1]), ['tot', 'h', 'v', 'hv', 'all']);
});

test('RF.Guru examples apply their saved view or keep the current view', () => {
  const currentView = new Set([CENTRE_STUB, EFOC30, EFOC1712, EFOC1712_SLOPER, ...VERTX]);
  for (const ex of EXAMPLES) {
    const view = ex.name.startsWith('RF.Guru ') && !currentView.has(ex.name) ? 'hv' : undefined;
    assert.equal(ex.pol, view, ex.name);
  }
  assert.match(section('// open an example exactly as the Examples menu does', "$('#openBtn')"), /if \(ex\.pol\) \$\('#polSel'\)\.value = ex\.pol/);
});

test('H + V draws the H and V columns of the same cuts against the total-field maximum, labelled', () => {
  const calls = [], nodes = {};
  const node = id => nodes[id] ||= { offsetParent: {}, textContent: '', innerHTML: '', value: '' };
  const r = { gain: 3, el: 30, az: 0, fb: 0, f: 3.65, ground: 2,
    cutAz: [[0, 3, 1, 2], [90, 0, -5, -1]], cutEl: [[0, -40, -60, -40], [30, 3, 1, 2], [60, 1, 0.5, -3], [150, 2, -1, 1.5]] };
  const ctx = { S: { last: r, held: null }, css: v => v, prep() {}, drawFF3D() {}, fmt: (x, d = 2) => x.toFixed(d),
    $: id => (id === '#polSel' ? { value: 'hv' } : node(id)), drawPolar: (cv, series, half, ref) => calls.push({ cv, series, half, ref }) };
  vm.runInNewContext(section('function drawPatterns', "$('#polSel').onchange"), ctx);
  ctx.drawPatterns();
  assert.equal(calls.length, 2, 'azimuth and elevation');
  const el = calls[1];
  assert.equal(el.half, true);
  assert.equal(el.ref, 3, 'common 0 dB = the total-field maximum');
  assert.deepEqual(plain(el.series.map(s => s.color)), ['--trace2', '--trace3']);
  assert.deepEqual(plain(el.series[0].pts), r.cutEl.map(p => [p[0], p[2]]), 'H column of the elevation cut');
  assert.deepEqual(plain(el.series[1].pts), r.cutEl.map(p => [p[0], p[3]]), 'V column of the same cut');
  assert.match(node('#elTitle').textContent, /H and V polarization · H max 1\.00 dBi at 30°, V max 2\.00 dBi at 30°/);
  assert.match(node('#patLegend').innerHTML, /Horizontal polarization \(H\)[\s\S]*Vertical polarization \(V\)[\s\S]*0 dB = 3\.00 dBi, the total-field maximum \(common to H and V\)/);
});
