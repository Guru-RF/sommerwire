/* The radio side through the page's own flows, and the figures that depend on them:
 *   - a ferrite choke edited in the load table (turns, cores stacked, Cs) is saved as Calculate solves it and opens again;
 *   - a load switched from a choke to a measured Z(f) table and back is shared as the load it now is;
 *   - the transmit power is kept by Save .maa with or without a feed line, 0 W included, and the heat follows it;
 *   - with several sources each one has its own line, and a source that takes power from the array sends it back down
 *     its line: the power at both ends is signed, checked against a passive ABCD control of the solved currents, and no
 *     line loss in dB is made up for such a line;
 *   - the optimizer (both objective paths), Find resonance and Calculate use the one feed point Calculate shows;
 *   - the sweep on the page itself (no worker) gives what the worker gives; the tuner's None names the radio's impedance.
 * Run from the repository root:  node --test tests/radio-side-flows.test.js   (the Chromium parts with SW_REQUIRE_CHROMIUM=1)
 * Simulated, not measured. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const ROOT = path.join(__dirname, '..');
for (const f of ['engine.js', 'hexgen.js', 'structgen.js', 'efhwgen.js', 'share.js', 'topology.js']) require(path.join(ROOT, f));
const { MM, SWShare } = globalThis;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const html = read('index.html');
const plain = v => JSON.parse(JSON.stringify(v));
const upstreamFile = name => read('tests/fixtures/upstream-eb1df17/' + name).replace(/\n/g, '\r\n');
const close = (a, b, rel, what) => assert.ok(Math.abs(a - b) <= rel * Math.max(1, Math.abs(b)), what + ': ' + a + ' against ' + b);

// the page's own model helpers (normalize, numericModel, modelFromMAA, maaFile, the examples) and its worker code (the
// result payload, Find resonance, a sweep point), loaded the way the tool server loads them
function appSandbox() {
  const section = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); assert.ok(i >= 0 && j > i, 'section ' + a); return html.slice(i, j); };
  const nodes = {}, makeElement = () => ({ children: [], appendChild(c) { this.children.push(c); } });
  const ctx = vm.createContext({ MM, SWTopology: globalThis.SWTopology, WMStruct: globalThis.WMStruct, hexbeamFromTable: globalThis.hexbeamFromTable,
    rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL, rfGuruEfoc29: globalThis.rfGuruEfoc29, clone: plain, $: q => (nodes[q] = nodes[q] || { value: 'tot' }),
    loadModel() {}, drawPatterns() {}, document: { createElement: makeElement } });
  nodes['#exampleSel'] = makeElement();
  vm.runInContext(section('const NF_MODES', '/* ---------------- worker') + section('// G3TXQ dimension table', "$('#exampleSel').onchange") +
    section('const RETIRED_EXAMPLE_ID', '// G3TXQ dimension table') + section('function maaFile()', 'function downloadMaa') +
    section('const WORKER_SRC = `', '`;\nlet worker') + '`;\n', ctx);
  vm.runInContext("var PAY = new Function('self', 'MM', WORKER_SRC + '; return { packZ, finish, resonance: typeof resonance === \"function\" ? resonance : null, sweepPoint: typeof sweepPoint === \"function\" ? sweepPoint : null };')({ postMessage() {} }, MM);", ctx);
  const run = c => vm.runInContext(c, ctx);
  const numeric = m => { ctx.__m = plain(m); return plain(run('S.model = normalize(__m); numericModel()')); };
  const open = text => { ctx.__t = text; return plain(run('modelFromMAA(__t)')); };
  const saveMaa = m => { ctx.__m = plain(m); return run('S.model = normalize(__m); maaFile()').text; };
  // an example as the page loads it (loadExample)
  const example = id => { ctx.__id = id; return plain(run('(ex => (ex.build === "hextable" ? hexTableModel(ex.centre, ex.tuned) : ex.maa ? modelFromMAA(ex.maa) : clone(ex)))(EXAMPLES[EXAMPLE_INDEX_BY_ID.get(__id)])')); };
  // the whole result payload of one calculation, as the page and the tool server build it
  const result = (num, f) => { const res = MM.solve(num, f); return ctx.PAY.finish(ctx.PAY.packZ(res, num, f), res, num, {}); };
  return { run, numeric, open, saveMaa, example, result, PAY: ctx.PAY, ctx };
}
const APP = appSandbox();

const CHOKE_FILE = upstreamFile('choke-160m-1.8366.maa');
const rowOf = text => { const l = text.split('\r\n'); return l[l.indexOf('*** Load ***') + 2]; };

/* ---------- a choke edited in the load table: Save writes what Calculate solves ---------- */
test('a ferrite choke edited in the load table (turns, cores stacked, Cs, kept as typed text): Save .maa writes the row Calculate solves, and the file opens again', () => {
  const base = APP.open(CHOKE_FILE), got = [], want = [];
  for (const [k, v] of [['N', '16'], ['stack', '2'], ['Cs', '12'], ['N', '7.5']]) {
    const m = plain(base); m.freq = 1.8366; m.loads[0][k] = v;   // the load table's input event keeps what was typed
    const solved = APP.numeric(m).loads[0];                      // what Calculate solves
    assert.equal(typeof solved[k], 'number', k + ': Calculate takes a number');
    const z = MM.chokeZ(solved, 1.8366e6).map(x => +x.toFixed(3)), text = APP.saveMaa(m);
    assert.match(text, new RegExp('\\r\\nSommerwire CHOKE: 1, FT240, 43, ' + solved.stack + ', ' + solved.N + ', ' + solved.Cs + '\\r\\n'));
    let back; try { const b = MM.parseMAA(text).loads[0]; back = [b.type, b.core, b.mix, b.stack, b.N, b.Cs]; } catch (e) { back = e.message; }
    // the row is the choke Calculate solves, at 1.8366 MHz, and the file opens with that choke
    got.push([k + ' = ' + v, rowOf(text), back]);
    want.push([k + ' = ' + v, 'w2c,\t1,\t' + z.join(',\t'), [4, 'FT240', '43', solved.stack, solved.N, solved.Cs]]);
  }
  assert.deepEqual(got, want);
  // the independent review's case: 16 turns at 1.8366 MHz is 27511.070 + j9788.488 ohm
  const m = plain(base); m.freq = 1.8366; m.loads[0].N = '16';
  assert.equal(rowOf(APP.saveMaa(m)), 'w2c,\t1,\t27511.07,\t9788.488');
});

/* ---------- the transmit power, with and without a feed line ---------- */
const SYSTEM_FILE = upstreamFile('system-chain.maa');
const withoutCable = m => { const x = plain(m); for (const k of ['cable', 'len', 'z0', 'vf', 'k1', 'k2', 'custom']) delete x.feed[k]; return x; };
const withPower = (m, pw) => { const x = plain(m); x.feed.pw = pw; return x; };
test('the transmit power is kept by Save .maa with or without a feed line, 0 W included; the heat and the watts follow it', () => {
  const coax = APP.open(SYSTEM_FILE), none = withoutCable(coax);
  const cases = [['no feed line, 1000 W', withPower(none, 1000)], ['no feed line, 0 W', withPower(none, 0)], ['no feed line, 100 W', withPower(none, 100)],
    ['RG-58, 1000 W', withPower(coax, 1000)], ['RG-58, 0 W', withPower(coax, 0)]];
  for (const [what, m] of cases) {
    const text = APP.saveMaa(m), back = APP.open(text);
    assert.equal(back.feed.pw, m.feed.pw, what + ': the power opens again as it was');
    const before = APP.result(APP.numeric(m), 3.6), after = APP.result(APP.numeric(back), 3.6);
    assert.equal(before.heat.pw, m.feed.pw, what + ': the heat is at the power asked for');
    assert.equal(before.system.pw, m.feed.pw, what + ': the watts of where the power goes are at that power');
    assert.deepEqual(plain(after.heat), plain(before.heat), what + ': the same heat after Save and Open');
  }
  // the independent review's case: no cable, its Guanella and its tuner at the antenna, 1000 W, CW (0.44), 40 °C
  const h = APP.result(APP.numeric(withPower(none, 1000)), 3.6).heat;
  assert.deepEqual([h.pw, h.duty, h.amb, h.rows[0].what, +h.rows[0].temp.toFixed(2), h.rows[0].status], [1000, 0.44, 40, 'xfmr', 177.56, 'hot']);
  // 0 W: nothing heats, every core is at the air temperature, and no watts are made up
  const z = APP.result(APP.numeric(withPower(coax, 0)), 3.6);
  assert.deepEqual([z.heat.pw, z.heat.rows[0].watts, z.heat.rows[0].temp, z.heat.rows[0].status, z.heat.worst], [0, 0, 40, 'ok', 'ok']);
  // the file says it where upstream reads it: with a feed line in its FEED line; without one as a third field of the DUTY
  // line, which upstream's reader passes over (it reads duty and air temperature only)
  assert.match(APP.saveMaa(withPower(coax, 0)), /\r\nSommerwire FEED: RG-58, 25, 50, 0\.66, 1\.3138, 0\.02874, lib, 0\r\n/);
  assert.match(APP.saveMaa(withPower(none, 1000)), /\r\nSommerwire DUTY: 0\.44, 40, 1000\r\n/);
  assert.doesNotMatch(APP.saveMaa(withPower(none, 1000)), /Sommerwire FEED/);
  assert.equal(APP.saveMaa(coax), SYSTEM_FILE, 'upstream\'s file is still written as upstream writes it');
});

test('.maa: a transmit power in the DUTY line is read as one; given twice (FEED and DUTY) or out of range, the file is refused', () => {
  const swap = (from, to) => { assert.ok(SYSTEM_FILE.includes(from), from); return SYSTEM_FILE.replace(from, to); };
  const noFeed = swap('Sommerwire FEED: RG-58, 25, 50, 0.66, 1.3138, 0.02874, lib, 100\r\n', '');
  assert.equal(MM.parseMAA(noFeed.replace('Sommerwire DUTY: 0.44, 40', 'Sommerwire DUTY: 0.44, 40, 750')).feed.pw, 750);
  assert.equal(MM.parseMAA(noFeed.replace('Sommerwire DUTY: 0.44, 40', 'Sommerwire DUTY: 0.44, 40, 0')).feed.pw, 0);
  assert.throws(() => MM.parseMAA(swap('Sommerwire DUTY: 0.44, 40', 'Sommerwire DUTY: 0.44, 40, 750')), /transmit power.*FEED line.*DUTY line/);
  assert.throws(() => MM.parseMAA(noFeed.replace('Sommerwire DUTY: 0.44, 40', 'Sommerwire DUTY: 0.44, 40, -5')), /DUTY line.*transmit power must be from 0/);
  assert.throws(() => MM.parseMAA(noFeed.replace('Sommerwire DUTY: 0.44, 40', 'Sommerwire DUTY: 0.44, 40, 750, 3')), /DUTY line of the \.maa file has 4 fields; it has 1 to 3/);
});

/* ---------- several sources: signed power at both ends of every line ---------- */
// two parallel 10 m dipoles in free space at 14.1 MHz, 1.5 m apart, fed 1 V at 0° and 0.5 V at 90°: the second source
// takes power from the array
const dipole = x => ({ x1: x, y1: -5, z1: 10, x2: x, y2: 5, z2: 10, r: 1, seg: 21 });
const coupled = feed => ({ name: 'Two coupled dipoles', freq: 14.1, wires: [dipole(0), dipole(1.5)], sources: [{ pos: 'w1c', phase: 0, mag: 1 }, { pos: 'w2c', phase: 90, mag: 0.5 }], ground: { type: 0 }, feed });
const RG58 = { cable: 'RG-58', len: 10 }, LOSSLESS = { cable: 'Lossless line', custom: true, len: 10, z0: 50, vf: 0.66, k1: 0, k2: 0 };
// the control: each line as its own two-port (telegrapher's equations, written out here), driven at its antenna end by the
// solved complex voltage and current of its source; power is 1/2 Re(V I*) at each end, signed
function abcdControl(num, res) {
  const C = { add: (a, b) => [a[0] + b[0], a[1] + b[1]], mul: (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]],
    div: (a, b) => { const d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; },
    sqrt: a => { const r = Math.hypot(a[0], a[1]); return [Math.sqrt((r + a[0]) / 2), (a[1] < 0 ? -1 : 1) * Math.sqrt((r - a[0]) / 2)]; },
    exp: a => [Math.exp(a[0]) * Math.cos(a[1]), Math.exp(a[0]) * Math.sin(a[1])] };
  const fd = num.feed, cab = fd.custom ? fd : Object.assign({}, MM.CABLES.find(c => c.id === fd.cable), { len: fd.len }), f = res.f;
  const w = 2 * Math.PI * f * 1e6, v = MM.C0 * 1e6 * cab.vf, np = Math.log(10) / 20 / 100;
  const Zs = [2 * cab.z0 * cab.k1 * Math.sqrt(f) * np, w * cab.z0 / v], Yp = [2 * cab.k2 * f * np / cab.z0, w / (cab.z0 * v)];
  const g = C.sqrt(C.mul(Zs, Yp)), Zc = C.sqrt(C.div(Zs, Yp)), ep = C.exp([g[0] * fd.len, g[1] * fd.len]), em = C.exp([-g[0] * fd.len, -g[1] * fd.len]);
  const ch = [(ep[0] + em[0]) / 2, (ep[1] + em[1]) / 2], sh = [(ep[0] - em[0]) / 2, (ep[1] - em[1]) / 2];
  const P = (V, I) => 0.5 * (V[0] * I[0] + V[1] * I[1]);
  return res.sources.map((s, i) => {
    const src = num.sources[i], ph = src.phase * Math.PI / 180, k = Math.sqrt(s.ratio);
    const V = [src.mag * Math.cos(ph) / k, src.mag * Math.sin(ph) / k], I = [s.Ir * k, s.Ii * k];
    const V1 = C.add(C.mul(ch, V), C.mul(C.mul(Zc, sh), I)), I1 = C.add(C.mul(C.div(sh, Zc), V), C.mul(ch, I));
    return { Pa: P(V, I), Pr: P(V1, I1) };
  });
}
test('several sources, one taking power from the array: each line\'s power is signed at both ends as a passive ABCD control gives it; the line loss is taken in the direction the power flows, never made up', () => {
  for (const [what, feed, eta] of [['10 m of RG-58 per source', RG58, 0.6571451958], ['10 m of a lossless line per source', LOSSLESS, 1]]) {
    const num = APP.numeric(coupled(feed)), res = MM.solve(num, 14.1), sys = MM.systemChain(res, num), ctl = abcdControl(num, res);
    ctl.forEach((c, i) => close(c.Pa, res.sources[i].P, 1e-9, what + ': the control starts from the solved source ' + (i + 1)));
    assert.ok(res.sources[1].P < 0, what + ': the second source takes power from the array');
    const L = sys.feedline.lines;
    ctl.forEach((c, i) => {
      close(L[i].Pa, c.Pa, 1e-9, what + ': line ' + (i + 1) + ', antenna end');
      close(L[i].Pr, c.Pr, 1e-9, what + ': line ' + (i + 1) + ', radio end (signed)');
      close(L[i].lost, c.Pr - c.Pa, 1e-9, what + ': line ' + (i + 1) + ' dissipates the difference');
      assert.ok(L[i].lost >= -1e-15, what + ': a passive line dissipates, line ' + (i + 1));
    });
    const sa = ctl.reduce((a, c) => a + c.Pa, 0), sr = ctl.reduce((a, c) => a + c.Pr, 0);
    close(sys.feedline.eta, sa / sr, 1e-9, what + ': all lines together pass on what reaches the antennas over what the radios put in');
    close(sys.feedline.eta, eta, 1e-9, what + ': the lines together');
    // the first line carries power to its antenna: its efficiency and loss as before; the second carries power from its
    // antenna to its radio: its efficiency is the share it passes on in that direction, its loss in dB that share
    assert.equal(L[0].flow, 'to the antenna'); close(L[0].eta, L[0].Pa / L[0].Pr, 1e-9, what + ': line 1 efficiency');
    assert.equal(L[1].flow, 'to the radio', what);
    close(L[1].eta, ctl[1].Pr / ctl[1].Pa, 1e-9, what + ': line 2 passes on to its radio this share of what its antenna gives it');
    close(L[1].lossDb, -10 * Math.log10(ctl[1].Pr / ctl[1].Pa), 1e-9, what + ': line 2 loss in dB, towards the radio');
    if (feed === LOSSLESS) assert.ok(Math.abs(L[1].lossDb) < 1e-9 && Math.abs(L[0].lossDb) < 1e-9, what + ': a lossless line loses nothing either way');
    // where the power goes, from the radios: the shares still add up, and the feed line's share is its own loss
    const bud = MM.power.budget(res, num, { pat: MM.analyzeSolved(res, num).pat }), sh = MM.power.system(sys, bud);
    close(sh.rows.reduce((a, r) => a + r.share, 0), 1, 1e-9, what + ': the shares add up');
    close(sh.rows.find(r => r.key === 'feedline').share, 1 - eta, 1e-9, what + ': the feed line\'s share');
    assert.ok(bud.flags.includes('source-absorbs') && bud.passive, what + ': the antenna account says the same');
  }
  // the independent review's figures for this model: 65.7145 % for the lines together, -1.22565 mW at the second radio end
  // (of -1.43179 mW at its antenna end), where the line loss of 300 dB was made up before
  const num = APP.numeric(coupled(RG58)), sys = MM.systemChain(MM.solve(num, 14.1), num), L2 = sys.feedline.lines[1];
  assert.deepEqual([+(100 * sys.feedline.eta).toFixed(4), +(1e3 * L2.Pa).toFixed(5), +(1e3 * L2.Pr).toFixed(5)], [65.7145, -1.43179, -1.22565]);
  assert.ok(L2.lossDb > 0.53 && L2.lossDb < 1, 'about the matched loss of 10 m of RG-58 at 14.1 MHz (0.53 dB) and a little mismatch loss: ' + L2.lossDb);
});

// a source as the solver gives it: its current I (real here) into R + jX, and P = 1/2 R |I|^2
const record = (spec, R, X, I) => ({ spec, R, X, Rant: R, Xant: X, ratio: 1, Ir: I, Ii: 0, V: Math.hypot(R, X) * I, P: 0.5 * R * I * I });
test('a single source keeps its line figures exactly as before (the forward efficiency); a line fed from both ends has no efficiency', { timeout: 60000 }, () => {
  const res = { f: 7, Pin: 1, warnings: [], sources: [record('w1c', 60, 10, Math.sqrt(1 / 30))] };
  const m = { z0: 50, feed: { cable: 'RG-213', len: 20 } }, sys = MM.systemChain(res, m), fl = MM.feedLine(MM.feedOf(m), 7, [60, 10]);
  assert.deepEqual([sys.feedline.eta, sys.feedline.lossDb, sys.feedline.lines[0].eta, sys.feedline.lines[0].lossDb, sys.feedline.lines[0].flow], [fl.eta, -10 * Math.log10(fl.eta), fl.eta, -10 * Math.log10(fl.eta), 'to the antenna']);
  // the power at the radio end, now from the line's current, is what it was (the source's power over that efficiency)
  close(sys.feedline.lines[0].Pr, res.sources[0].P / fl.eta, 1e-12, 'the radio end of a line to the antenna');
  // a long lossy line where the second source returns less than the line burns: power goes into the line at both ends
  const two = { f: 14, Pin: 1, warnings: [], sources: [record('w1c', 50, 0, Math.sqrt(2 * 1.001 / 50)), record('w2c', -0.05, 300, 0.2)] };
  const s2 = MM.systemChain(two, { z0: 50, feed: { cable: 'RG-58', len: 100 } }), L = s2.feedline.lines[1];
  assert.ok(L.Pa < 0 && L.Pr > 0, 'both ends feed the line: ' + L.Pa + ', ' + L.Pr);
  assert.deepEqual([L.flow, L.eta, L.lossDb], ['into the line from both ends', null, null]);
  // a record that carries only its power and impedance (no solved current) gets the current from them, P = R |I|^2 / 2;
  // with no resistance that is not possible, so that line is not available rather than made up, and the lines together
  // keep the first line's forward efficiency at its load, as one source does
  const bare = ({ Ir, Ii, ...r }) => r, b = MM.systemChain({ f: 7, Pin: 1, warnings: [], sources: res.sources.map(bare) }, m), b0 = b.feedline.lines[0], l0 = sys.feedline.lines[0];
  const zm = { z0: 50, feed: { cable: 'RG-58', len: 10 } }, z = MM.systemChain({ f: 14, Pin: 1, warnings: [], sources: [bare(record('w1c', 50, 0, 0.2)), bare(record('w2c', 0, -300, 0.05))] }, zm);
  assert.deepEqual([b.feedline.eta, b0.eta, b0.flow, b0.Pa, Math.abs(b0.Pr / l0.Pr - 1) <= 1e-12, Math.abs(b0.lost / l0.lost - 1) <= 1e-12,
    z.feedline.lines[0].flow, z.feedline.lines[1].flow, z.feedline.lines[1].Pr, z.feedline.lines[1].lost, z.feedline.eta],
  [fl.eta, fl.eta, 'to the antenna', l0.Pa, true, true, 'to the antenna', 'not available', null, null, MM.feedLine(MM.feedOf(zm), 14, [50, 0]).eta]);
});

/* ---------- a line whose source has no or little real power of its own (the re-review's P1) ---------- */
// the same two dipoles with only the second source changed: 0 V (a short across its feed point; the array still drives a
// current through it), or a tiny voltage on either side of zero real power (90°: the source takes power, -90°: it gives)
const coupledAt = (feed, mag, phase = 90) => { const m = coupled(feed); m.sources[1] = { pos: 'w2c', phase, mag }; return m; };
const RG58_SHORT = { cable: 'RG-58', len: 0.1 };
const scaleOf = ctl => Math.max(...ctl.map(c => Math.abs(c.Pr)));   // W: the powers are checked to 1e-9 of the largest
test('a 0 V source with current induced by the array: its line dissipates what its radio puts in, as the passive ABCD control gives it; no loss is hidden or made up', { timeout: 120000 }, () => {
  const got = [], want = [];
  for (const [what, feed] of [['10 m of RG-58', RG58], ['0.1 m of RG-58', RG58_SHORT], ['10 m of a lossless line', LOSSLESS]]) {
    const num = APP.numeric(coupledAt(feed, 0)), res = MM.solve(num, 14.1), sys = MM.systemChain(res, num), ctl = abcdControl(num, res), L = sys.feedline.lines, tol = 1e-9 * scaleOf(ctl);
    const s2 = res.sources[1], sa = ctl.reduce((a, c) => a + c.Pa, 0), sr = ctl.reduce((a, c) => a + c.Pr, 0);
    const bud = MM.power.budget(res, num, { pat: MM.analyzeSolved(res, num).pat }), sh = MM.power.system(sys, bud), lossless = feed === LOSSLESS;
    got.push([what, res.warnings.length + sys.warnings.length, s2.P === 0, Math.hypot(s2.Ir, s2.Ii) > 1e-3,
      // each line against the control, at both ends and what it dissipates (to 1e-9 of the largest power)
      ...ctl.map((c, i) => [Math.abs(L[i].Pa - c.Pa) <= tol, Math.abs(L[i].Pr - c.Pr) <= tol, Math.abs(L[i].lost - (c.Pr - c.Pa)) <= tol, L[i].lost >= 0]),
      Math.abs(sys.feedline.eta - sa / sr) <= 1e-9, Math.abs(sh.rows.find(r => r.key === 'feedline').share - (1 - sa / sr)) <= 1e-9, Math.abs(sh.rows.reduce((a, r) => a + r.share, 0) - 1) <= 1e-9,
      L[0].flow, L[1].Pa === 0, lossless ? L[1].Pr === 0 && L[1].lost === 0 : L[1].Pr > 0, L[1].flow, L[1].eta, L[1].lossDb]);
    // the radio puts power into the line and none of it reaches the antenna: share 0, a loss in dB without bound (null);
    // no real power at either end of a lossless line: nothing flows, nothing is lost, no share is made up
    want.push([what, 0, true, true, ...ctl.map(() => [true, true, true, true]), true, true, true,
      'to the antenna', true, true, lossless ? 'none' : 'to the antenna', lossless ? null : 0, null]);
  }
  // the re-review's figures: its independent propagation of the solved V and I gives +0.109455 mW at the second radio end,
  // all of it dissipated in 10 m of RG-58, +2.830569 mW at the first, 65.714520 % for the lines together (68.255635 % before)
  // and 1.934 uW in 0.1 m; the second port's current is 3.07890 - j7.65918 mA; lossless lines pass everything on
  const sys = feed => { const num = APP.numeric(coupledAt(feed, 0)), res = MM.solve(num, 14.1); return Object.assign(MM.systemChain(res, num), { res }); };
  const a = sys(RG58), l2 = a.feedline.lines[1];
  got.push([+(100 * a.feedline.eta).toFixed(6), +(1e3 * l2.Pr).toFixed(6), +(1e3 * l2.lost).toFixed(6), +(1e3 * a.feedline.lines[0].Pr).toFixed(6),
    +(1e3 * a.res.sources[1].Ir).toFixed(5), +(1e3 * a.res.sources[1].Ii).toFixed(5), +(1e6 * sys(RG58_SHORT).feedline.lines[1].lost).toFixed(3), Math.abs(sys(LOSSLESS).feedline.eta - 1) < 1e-12]);
  want.push([65.71452, 0.109455, 0.109455, 2.830569, 3.0789, -7.65918, 1.934, true]);
  assert.deepEqual(got, want);
});

test('the line loss is continuous through zero real power, on both sides: tiny voltages give the 0 V loss, never capped at 300 dB or hidden by a floored efficiency', { timeout: 180000 }, () => {
  // the 0 V control: what the line dissipates with the second feed point shorted
  const at0 = (() => { const num = APP.numeric(coupledAt(RG58, 0)), c = abcdControl(num, MM.solve(num, 14.1))[1]; return c.Pr - c.Pa; })();
  const got = [], want = [];
  for (const [mag, phase] of [[1e-9, 90], [1e-20, 90], [1e-300, 90], [1e-9, -90], [1e-20, -90], [1e-300, -90]]) {
    const num = APP.numeric(coupledAt(RG58, mag, phase)), res = MM.solve(num, 14.1), sys = MM.systemChain(res, num), ctl = abcdControl(num, res), L = sys.feedline.lines;
    const what = mag + ' V at ' + phase + '°', P2 = res.sources[1].P, sa = ctl.reduce((a, c) => a + c.Pa, 0), sr = ctl.reduce((a, c) => a + c.Pr, 0);
    // a source that gives a little power: what reaches its antenna over what its radio puts in, in dB however large (not
    // capped at 300); one that takes a little: its line is fed at both ends
    const dB = phase < 0 ? Math.abs(L[1].lossDb / (-10 * Math.log10(ctl[1].Pa / ctl[1].Pr)) - 1) <= 1e-9 : L[1].eta === null && L[1].lossDb === null;
    got.push([what, phase > 0 ? P2 < 0 : P2 > 0, +(1e3 * L[1].Pr).toFixed(9), +(1e3 * L[1].lost).toFixed(9), Math.abs(L[1].lost - at0) <= 1e-6 * at0, +(100 * sys.feedline.eta).toFixed(6), L[1].flow, dB]);
    want.push([what, true, +(1e3 * ctl[1].Pr).toFixed(9), +(1e3 * (ctl[1].Pr - ctl[1].Pa)).toFixed(9), true, +(100 * sa / sr).toFixed(6), phase > 0 ? 'into the line from both ends' : 'to the antenna', true]);
  }
  assert.deepEqual(got, want);
});

// a line of real Z0 (k2 = k1 / sqrt(f): its conductor and dielectric loss equal, the distortionless line) with a current I
// into R + jX at its antenna end has, whatever its length in wavelengths (alpha in Np/m, l its length):
//   Pa = |I|^2 / 2 R,   Pr = |I|^2 / 2 [R cosh(2 alpha l) + (Z0 + (R^2 + X^2) / Z0) sinh(2 alpha l) / 2]
// so 0 V (a short) dissipates |I|^2 Z0 sinh(2 alpha l) / 4, a matched load passes on exp(-2 alpha l) either way, and a
// lossless line passes everything on
const AF = 14.1, DLESS = { cable: 'Distortionless test line', custom: true, len: 10, z0: 50, vf: 0.66, k1: 5, k2: 5 / Math.sqrt(AF) };
const LOSSLESS_T = { cable: 'Lossless test line', custom: true, len: 10, z0: 50, vf: 0.66, k1: 0, k2: 0 };
function analytic(line, R, X, I) {
  const a2 = 2 * (line.k1 * Math.sqrt(AF) + line.k2 * AF) * Math.LN10 / 20 / 100 * line.len, k = I * I / 2;
  return { Pa: k * R, Pr: k * (R * Math.cosh(a2) + (line.z0 + (R * R + X * X) / line.z0) * Math.sinh(a2) / 2), fwd: Math.exp(-a2) };
}
test('analytic controls, a line whose source gives power, takes it, a tiny amount either way, none (0 V, a reactive load), none and no current, both ends, and lossless: the closed form, its flow and its share', { timeout: 60000 }, () => {
  const CASES = [
    ['positive, matched', 50, 0, 0.1, 'to the antenna'], ['positive, reactive', 20, 150, 0.1, 'to the antenna'],
    ['negative, matched the other way', -50, 0, 0.1, 'to the radio'], ['tiny positive', 1e-20, 300, 0.05, 'to the antenna'],
    ['tiny negative', -1e-20, 300, 0.05, 'into the line from both ends'], ['zero, 0 V (a short)', 0, 0, 0.05, 'to the antenna'],
    ['zero, a reactive load', 0, -300, 0.05, 'to the antenna'], ['both ends', -0.05, 300, 0.2, 'into the line from both ends'], ['no current', 0, 0, 0, 'none']];
  const got = [], want = [];
  for (const line of [DLESS, LOSSLESS_T]) for (const [what, R, X, I, flow] of CASES) {
    // the first source gives 1 W into a matched line, so the lines together always have power to pass on
    const first = record('w1c', 50, 0, 0.2), res = { f: AF, Pin: 1, warnings: [], sources: [first, record('w2c', R, X, I)] };
    const sys = MM.systemChain(res, { z0: 50, feed: line }), L = sys.feedline.lines, a = analytic(line, R, X, I), a1 = analytic(line, 50, 0, 0.2), tol = 1e-12;
    const lossless = line === LOSSLESS_T, w = (lossless ? 'lossless, ' : '') + what;
    const fl = lossless ? (a.Pa > 0 ? 'to the antenna' : a.Pa < 0 ? 'to the radio' : 'none') : flow;
    // the share passed on in the direction of flow: towards the antenna Pa / Pr (none reaches it: 0, its dB without
    // bound: null), towards the radio Pr / Pa; none for a line fed at both ends or with no real power
    const eta = fl === 'to the antenna' ? a.Pa / a.Pr : fl === 'to the radio' ? a.Pr / a.Pa : null, near = (x, y) => x !== null && Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(y));
    const share = eta === null ? L[1].eta === null && L[1].lossDb === null : near(L[1].eta, eta) && (eta > 0 ? near(L[1].lossDb, -10 * Math.log10(eta)) : L[1].lossDb === null);
    const matched = what.endsWith('matched') || what.endsWith('other way') ? near(L[1].eta, lossless ? 1 : a.fwd) : null;
    got.push([w, Math.abs(L[1].Pa - a.Pa) <= tol, Math.abs(L[1].Pr - a.Pr) <= tol * Math.max(1, Math.abs(a.Pr)), Math.abs(L[1].lost - (a.Pr - a.Pa)) <= tol, L[1].lost >= 0, L[1].flow, share, matched,
      near(sys.feedline.eta, (a1.Pa + a.Pa) / (a1.Pr + a.Pr))]);
    want.push([w, true, true, true, true, fl, true, matched === null ? null : true, true]);
  }
  // no current anywhere (every source at 0 V, one or two of them): nothing flows, nothing is lost, and the lines together
  // lose nothing either (before, the chain put all of nothing down to the feed line: eta 0, 300 dB)
  for (const line of [DLESS, LOSSLESS_T]) for (const n of [1, 2]) {
    const sys = MM.systemChain({ f: AF, Pin: 0, warnings: [], sources: [record('w1c', 0, 0, 0), record('w2c', 0, 0, 0)].slice(0, n) }, { z0: 50, feed: line });
    got.push([line.cable, n, sys.feedline.lines.map(l => [l.flow, l.Pa, l.Pr, l.lost, l.eta, l.lossDb]), sys.feedline.eta, sys.feedline.lossDb === 0, sys.stages.find(x => x.key === 'feedline').lost]);
    want.push([line.cable, n, Array(n).fill(['none', 0, 0, 0, null, null]), 1, true, 0]);
  }
  assert.deepEqual(got, want);
});

test('behind a real unun or balun or a tuner at the antenna (one source): its line as before while the antenna takes power; with none, not made up but not available', { timeout: 120000 }, () => {
  // the dipole on the 4:1 Guanella with 10 m of RG-58: the network's input power is the source's over its efficiency
  const num = APP.numeric({ name: 'Dipole on a 4:1 Guanella', freq: 14.1, wires: [dipole(0)], sources: [{ pos: 'w1c', phase: 0, mag: 1, ratio: 4 }], ground: { type: 0 }, xfmr: Object.assign({}, MM.XFMR_PRESETS[11]), feed: RG58 });
  const res = MM.solve(num, 14.1), sys = MM.systemChain(res, num), l0 = sys.feedline.lines[0], fl = MM.feedLine(MM.feedOf(num), 14.1, [sys.xfmr.R, sys.xfmr.X]);
  const got = [['the 4:1 Guanella', sys.feedline.eta, l0.eta, l0.flow, l0.Pa, Math.abs(l0.Pr / (l0.Pa / fl.eta) - 1) <= 1e-12]];
  const want = [['the 4:1 Guanella', fl.eta, fl.eta, 'to the antenna', res.sources[0].P / sys.xfmr.eta, true]];
  // the same with an ideal tuner at the antenna (lossless, 50 ohm at its input)
  const t = Object.assign({}, num, { tuner: { type: 'ideal', at: 'antenna' } }); delete t.xfmr;
  const rt = MM.solve(t, 14.1), st = MM.systemChain(rt, t), lt = st.feedline.lines[0], ft = MM.feedLine(MM.feedOf(t), 14.1, [50, 0]);
  got.push(['the ideal tuner at the antenna', st.tuner.eta, st.feedline.eta, lt.eta, lt.Pa, Math.abs(lt.Pr / (lt.Pa / ft.eta) - 1) <= 1e-12]);
  want.push(['the ideal tuner at the antenna', 1, ft.eta, ft.eta, rt.sources[0].P, true]);
  // the network is modelled by its forward efficiency: with no real power into the antenna (0, or below: not a passive
  // single source) its input power is not known, so the line's powers are not given; the chain keeps the line's own
  // forward efficiency at that load
  const one = extra => Object.assign({ z0: 50, sources: [{ pos: 'w1c', ratio: 4 }], feed: RG58 }, extra);
  for (const [what, R, model] of [['a reactive antenna on the unun', 0, one({ xfmr: Object.assign({}, MM.XFMR_PRESETS[11]) })],
    ['an antenna that gives power, on the unun', -5, one({ xfmr: Object.assign({}, MM.XFMR_PRESETS[11]) })],
    ['a reactive antenna behind the ideal tuner', 0, one({ tuner: { type: 'ideal', at: 'antenna' } })]]) {
    const r = { f: 14.1, Pin: 0, warnings: [], sources: [record('w1c', R, 120, 0.05)] }, s = MM.systemChain(r, model), l = s.feedline.lines[0];
    const Zf = s.xfmr ? [s.xfmr.R, s.xfmr.X] : [s.tuner.R, s.tuner.X];
    got.push([what, l.flow, l.Pa, l.Pr, l.lost, l.eta, l.lossDb, s.feedline.eta]);
    want.push([what, 'not available', null, null, null, null, null, MM.feedLine(MM.feedOf(model), 14.1, Zf).eta]);
  }
  assert.deepEqual(got, want);
});

test('the unun or balun\'s winding line loss is dB per metre at 10 MHz (0.05 = 5 dB/100 m), as the solver reads it; files and links carry the value as it is', { timeout: 60000 }, () => {
  // the re-review's figures: the 4:1 Guanella preset with a 1 m winding, 200 ohm, 10 MHz
  const g = Object.assign({}, MM.XFMR_PRESETS[11], { len: 1 }), eta = lo => +(100 * MM.xfmrAnalyze(Object.assign({}, g, { lineLoss: lo }), 10e6, [200, 0]).eta).toFixed(2);
  const refusal = (() => { try { MM.checkXfmr(Object.assign({}, g, { lineLoss: 101 })); return ''; } catch (e) { return e.message; } })();
  const row = read('mcp/README.md').split('\n').find(l => l.startsWith('| `xfmr` |'));
  // no value is migrated: upstream's file has 0.05, and it is read and written as 0.05
  const m = APP.open(SYSTEM_FILE), xline = SYSTEM_FILE.split('\r\n').find(l => l.startsWith('Sommerwire XFMR:'));
  assert.deepEqual([MM.XFMR_PRESETS[11].lineLoss, eta(0.05), eta(5), /dB per metre at 10 MHz/.test(refusal) && !/dB\/100 m/.test(refusal),
    /`lineLoss` \(matched loss in dB per metre at 10 MHz/.test(row) && !/`lineLoss` \(dB\/100 m\)/.test(row), m.xfmr.lineLoss, APP.saveMaa(m).split('\r\n').includes(xline)],
  [0.05, 97.68, 31.41, true, true, 0.05, true], refusal + ' | ' + row);
});

/* ---------- one feed point for Calculate, the optimizer and Find resonance ---------- */
const GOALS = gain => ({ swr: { w: 1, target: 1 }, jx: { w: 0 }, gain: { w: gain }, fb: { w: 0, cap: 20 }, el: { w: 0, target: 10 } });
test('the optimizer\'s SWR-only and gain objectives, Find resonance and Calculate use the feed point Calculate shows (a real unun or balun: its input)', () => {
  // ID 50 (EFHW20, 49:1) with the first 49:1 design at 14.169 MHz
  const m = APP.numeric(Object.assign(APP.example(50), { xfmr: Object.assign({}, MM.XFMR_PRESETS[0]) })), a = MM.analyze(m, 14.169);
  const fp = MM.feedpoint(MM.solve(m, 14.169), m);
  assert.equal(fp.plane, 'transformer input');
  for (const g of [0, 1]) {
    const r = MM.evalGoals(m, [14.169], GOALS(g)).per[0];
    assert.deepEqual([r.R, r.X, r.swr], [a.R, a.X, a.swr], (g ? 'with a gain goal' : 'SWR only') + ': the feed point Calculate shows');
  }
  assert.equal(+a.swr.toFixed(6), 1.462444, 'the independent review\'s figure at the unun input');
  // the jX goal is the reactance of that same feed point
  const jx = MM.evalGoals(m, [14.169], { swr: { w: 0, target: 1 }, jx: { w: 1 }, gain: { w: 0 }, fb: { w: 0, cap: 20 }, el: { w: 0, target: 10 } });
  close(jx.cost, Math.abs(a.X) / 50, 1e-12, 'jX goal');
  // without a real unun or balun nothing changes: the source after its ideal ratio, as before
  const plainEfhw = APP.numeric(APP.example(50)), b = MM.analyze(plainEfhw, 14.169), r0 = MM.evalGoals(plainEfhw, [14.169], GOALS(0)).per[0];
  assert.deepEqual([r0.R, r0.X, r0.swr], [b.R, b.X, b.swr]);
  // Find resonance (the page's own search, in its worker and on the page): jX = 0 where Calculate shows the feed point
  assert.equal(typeof APP.PAY.resonance, 'function', 'one resonance search for the worker and the page');
  const one = APP.numeric({ name: 'Dipole on a 4:1 Guanella', freq: 14.1, wires: [dipole(0)], sources: [{ pos: 'w1c', phase: 0, mag: 1, ratio: 4 }], ground: { type: 0 }, xfmr: Object.assign({}, MM.XFMR_PRESETS[11]) });
  const hit = APP.PAY.resonance(one, 14.1), at = MM.feedpoint(MM.solve(one, hit.f), one);
  assert.ok(Math.abs(hit.X) <= 0.01, 'converged: ' + hit.X);
  assert.equal(at.X, hit.X, 'the reactance searched is the feed point\'s');
  assert.equal(at.plane, 'transformer input');
});

test('a sweep point is the same in the worker and on the page: with a radio side, the radio end and where the power goes', () => {
  assert.equal(typeof APP.PAY.sweepPoint, 'function', 'one sweep point for the worker and the page');
  const m = APP.numeric(Object.assign(APP.example(66), { tuner: { type: 'ideal', at: 'radio' } })), pt = APP.PAY.sweepPoint(m, 3.6);
  const a = MM.analyze(m, 3.6), sys = MM.systemChain(a.res, m);
  assert.deepEqual([pt.f, pt.R, pt.X, pt.swr, pt.gain], [3.6, a.R, a.X, a.swr, a.gain]);
  assert.deepEqual(plain(pt.radio), { R: sys.lineEnd.R, X: sys.lineEnd.X, swr: sys.radio.swr, lineSwr: sys.lineEnd.swr });
  assert.equal(+pt.radio.lineSwr.toFixed(5), 3.05014, 'the independent review\'s line-end SWR');
  assert.ok(Number.isFinite(pt.eff) && pt.acct && pt.acct.ref === 'available');
  const bare = APP.numeric(APP.example(0)), q = APP.PAY.sweepPoint(bare, 14.1);
  assert.deepEqual(Object.keys(q), ['f', 'R', 'X', 'swr', 'gain', 'fb', 'el', 'approx'], 'without a radio side, the fields it always had');
});

/* ---------- browser: the page's own controls ---------- */
const { launch, skip } = require('./chromium.js');
let browser;
test.before(async () => { if (!skip()) browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });
const READY = `(() => document.querySelectorAll('#exampleSel option').length > 1 && !!document.querySelector('#mName').value && !!document.querySelector('#w0x1'))()`;
const DONE = `(() => /Calculated/.test(document.querySelector('#status').textContent) && !/…/.test(document.querySelector('#roG').textContent))()`;
const MSG = `(document.querySelector('#status span:last-child') || { textContent: '' }).textContent`;
const thrown = p => p.events().filter(e => e.method === 'Runtime.exceptionThrown').map(e => e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text);
const NO_WORKER = async send => { await send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.Worker = undefined;' }); };
const js = JSON.stringify;
const set = (p, sel, v, ev = 'input') => p.evaluate(`(() => { const e = document.querySelector(${js(sel)}); e.value = ${js(v)}; e.dispatchEvent(new Event(${js(ev)}, { bubbles: true })); return true; })()`);
// Open .maa with this text; '' when it opened, else the page's message
async function tryOpen(p, text, name) {
  await p.evaluate(`(() => { document.querySelector('#mName').value = 'before'; document.querySelector('#status').textContent = '';
    const dt = new DataTransfer(); dt.items.add(new File([${js(text)}], 'model.maa', { type: 'text/plain' }));
    const i = document.querySelector('#fileIn'); i.files = dt.files; i.dispatchEvent(new Event('change')); return true; })()`);
  await p.until(`document.querySelector('#mName').value === ${js(name)} || /Could not read/.test(${MSG})`, 30000);
  const msg = await p.evaluate(MSG);
  return /Could not read/.test(msg) ? msg : '';
}
async function openText(p, text, name) { assert.equal(await tryOpen(p, text, name), '', 'opened ' + name); }
async function saveText(p) {
  await p.evaluate(`(() => { window.__saved = null; window.showSaveFilePicker = async () => ({ createWritable: async () => ({ write: async t => { window.__saved = String(t); }, close: async () => {} }) });
    document.querySelector('#saveBtn').click(); return true; })()`);
  await p.until(`typeof window.__saved === 'string'`, 30000);
  return p.evaluate('window.__saved');
}
async function calc(p) {
  await p.evaluate(`(document.querySelector('#status').innerHTML = '', document.querySelector('#calcBtn').click(), true)`);
  await p.until(DONE, 120000);
}
async function share(p) {
  await p.evaluate(`(document.querySelector('#shareLink').value = '', document.querySelector('#shareMsg').textContent = '', document.querySelector('#shareBtn').click(), true)`);
  await p.until(`!!document.querySelector('#shareLink').value || /Save \\.maa/.test(document.querySelector('#shareMsg').textContent)`, 30000);
  const r = await p.evaluate(`({ link: document.querySelector('#shareLink').value, msg: document.querySelector('#shareMsg').textContent })`);
  await p.evaluate(`(document.querySelector('#shareDlg').open && document.querySelector('#shareDlg').close(), true)`);
  assert.ok(r.link, 'the link is made: ' + r.msg);
  return (await SWShare.decode(r.link.slice(r.link.indexOf('#')))).model;
}
const CHOKE_CELLS = `['#l0type', '#l0core', '#l0mix', '#l0stack', '#l0N', '#l0Cs'].map(id => document.querySelector(id).value)`;

// a fresh page with the default calculated and recalculation on edit switched off
async function page(setup) {
  const p = await browser.page({ width: 1280, height: 900, fresh: true, setup });
  await p.until(READY, 60000); await p.until(DONE, 120000);
  await p.evaluate(`(document.querySelector('#autoCalc').checked = false, true)`);
  return p;
}
test('Chromium: a choke edited in the load table (turns, cores stacked, Cs) is saved as calculated and the file opens again with it', { skip: skip(), timeout: 300000 }, async () => {
  const p = await page();
  try {
    const got = [], want = [];
    for (const [k, v, cells] of [['N', '16', ['4', 'FT240', '43', '3', '16', '10']], ['stack', '2', ['4', 'FT240', '43', '2', '15', '10']], ['Cs', '12', ['4', 'FT240', '43', '3', '15', '12']]]) {
      await openText(p, CHOKE_FILE, 'Rounding');
      await set(p, '#mFreq', '1.8366');
      await set(p, '#l0' + k, v);   // typed into the load table
      const ch = { core: 'FT240', mix: '43', stack: +cells[3], N: +cells[4], Cs: +cells[5] }, z = MM.chokeZ(ch, 1.8366e6).map(x => +x.toFixed(3));
      const saved = await saveText(p), refused = await tryOpen(p, saved, 'Rounding');
      got.push([k + ' = ' + v, rowOf(saved), refused || await p.evaluate(CHOKE_CELLS)]);
      want.push([k + ' = ' + v, 'w2c,\t1,\t' + z.join(',\t'), cells]);
    }
    // each edit: the row of the choke as calculated at 1.8366 MHz, and the saved file opens with the edited choke
    assert.deepEqual(got, want);
    assert.equal(want[0][1], 'w2c,\t1,\t27511.07,\t9788.488', 'the review\'s 16 turns');
    assert.deepEqual(thrown(p), []);
  } finally { await p.close(); }
});

// a choke made a measured table on the page: the type chosen, the table pasted and used
async function chokeToTable(p) {
  await set(p, '#l0type', '3');
  await p.until(`document.querySelector('#zfDlg').open`, 10000);
  await set(p, '#zfTxt', 'MHz,R,X\n1.8,150,0\n1.9,150,0');
  assert.equal(await p.evaluate(`document.querySelector('#zfUse').disabled`), false, await p.evaluate(`document.querySelector('#zfMsg').textContent`));
  await p.evaluate(`(document.querySelector('#zfUse').click(), true)`);
  assert.equal(await p.evaluate(`document.querySelector('#l0type').value`), '3');
}
test('Chromium: a choke switched to a measured table is linked and saved as the measured load', { skip: skip(), timeout: 300000 }, async () => {
  const p = await page();
  try {
    await openText(p, CHOKE_FILE, 'Rounding');
    await chokeToTable(p);
    const l = (await share(p)).loads[0];
    assert.deepEqual([l.pos, l.type, l.zf], ['w2c', 3, [[1.8, 150, 0], [1.9, 150, 0]]], 'the link holds the measured load');
    assert.deepEqual(MM.CHOKE_KEYS.filter(k => k in l), [], 'and no choke fields');
    const saved = await saveText(p);
    assert.match(saved, /\r\nSommerwire ZF: 1, 1\.8, 150, 0\r\nSommerwire ZF: 1, 1\.9, 150, 0/); assert.doesNotMatch(saved, /Sommerwire CHOKE/);
    await openText(p, saved, 'Rounding');
    assert.equal(await p.evaluate(`document.querySelector('#l0type').value`), '3');
    assert.deepEqual(thrown(p), []);
  } finally { await p.close(); }
});

// the 160 m choke's antenna with a measured table in place of the choke, as a file
const TABLE_FILE = (() => { const m = APP.open(CHOKE_FILE); m.loads[0] = { pos: 'w2c', type: 3, zf: [[1.8, 150, 0], [1.9, 150, 0]] }; return APP.saveMaa(m); })();
for (const [from, file, prep] of [['a measured table from a file', TABLE_FILE, null], ['a choke made a measured table on the page', CHOKE_FILE, chokeToTable]]) {
  test('Chromium: ' + from + ', switched to a choke, is linked and saved as the choke the table shows', { skip: skip(), timeout: 300000 }, async () => {
    const p = await page();
    try {
      await openText(p, file, 'Rounding');
      if (prep) await prep(p);
      assert.equal(await p.evaluate(`document.querySelector('#l0type').value`), '3');
      await set(p, '#l0type', '4');
      const shown = await p.evaluate(CHOKE_CELLS);
      assert.equal(shown[0], '4');
      const l = (await share(p)).loads[0];
      assert.deepEqual([l.type, l.core, l.mix, l.stack, l.N, l.Cs].map(String), shown, 'the link holds the choke the table shows');
      assert.equal('zf' in l || 'plane' in l, false, 'and no measured table');
      const saved = await saveText(p);
      assert.doesNotMatch(saved, /Sommerwire ZF/); assert.match(saved, /\r\nSommerwire CHOKE: 1, /);
      await openText(p, saved, 'Rounding');
      assert.deepEqual(await p.evaluate(CHOKE_CELLS), shown);
      assert.deepEqual(thrown(p), []);
    } finally { await p.close(); }
  });
}

// the heat block and the watts column of the radio side, as shown (the page keeps its state to itself)
const HEAT = `(() => { const box = document.querySelector('#systemSum'), t = box.textContent;
  return { head: (t.match(/Heat in the ferrite · at [^,]*, \\d+ °C around the cores/) || [''])[0], col: (t.match(/At [\\d.]+ W/) || [''])[0],
    rows: [...box.querySelectorAll('tr[class^="h-"]')].map(tr => [tr.className, ...[...tr.cells].map(td => td.textContent)]) }; })()`;
test('Chromium: the transmit power without a feed line survives Save and Open with its heat; 0 W is 0 W; None names the radio\'s impedance', { skip: skip(), timeout: 300000 }, async () => {
  const p = await browser.page({ width: 1280, height: 900, fresh: true });
  try {
    await p.until(READY, 60000); await p.until(DONE, 120000);
    await p.evaluate(`(document.querySelector('#autoCalc').checked = false, true)`);
    const name = 'EFOC29 system chain, upstream';
    await openText(p, SYSTEM_FILE, name);
    await set(p, '#fCab', '', 'change');     // the cable: None
    await set(p, '#fPw', '1000');
    await calc(p);
    const hot = await p.evaluate(HEAT);
    assert.equal(hot.head, 'Heat in the ferrite · at 1000 W in this mode, 40 °C around the cores');
    assert.equal(hot.col, 'At 1000 W', 'where the power goes, in watts at that power');
    assert.deepEqual([hot.rows.length, hot.rows[0][0], hot.rows[0][2], hot.rows[0][3]], [1, 'h-hot', 'Too hot', '178'], 'the review\'s 177.56 °C: ' + hot.rows[0].join(' | '));
    const saved = await saveText(p);
    assert.match(saved, /\r\nSommerwire DUTY: 0\.44, 40, 1000\r\n/); assert.doesNotMatch(saved, /Sommerwire FEED/);
    await openText(p, saved, name);
    assert.equal(await p.evaluate(`document.querySelector('#fPw').value`), '1000');
    await calc(p);
    assert.deepEqual(await p.evaluate(HEAT), hot, 'opened again: the same power and heat');
    // 0 W, without and with the feed line
    for (const file of [saved, SYSTEM_FILE]) {
      await openText(p, file, name);
      await set(p, '#fPw', '0');
      await calc(p);
      const z = await p.evaluate(HEAT);
      assert.equal(z.head, 'Heat in the ferrite · at 0.0 W in this mode, 40 °C around the cores');
      assert.equal(z.col, 'At 0.0 W');
      assert.deepEqual([z.rows.length, z.rows[0][0], z.rows[0][2], z.rows[0][3]], [1, 'h-ok', 'OK', '40'], '0 W: the core at the air temperature: ' + z.rows[0].join(' | '));
      const again = await saveText(p);
      await openText(p, again, name);
      assert.equal(await p.evaluate(`document.querySelector('#fPw').value`), '0', '0 W is saved as 0 W');
    }
    // the tuner's None is a radio of the reference impedance the model uses for its mismatch
    const none = `document.querySelector('#tType option[value="none"]').textContent`;
    assert.match(await p.evaluate(none), /\b50 Ω radio/);
    await set(p, '#cZ0', '75');
    assert.match(await p.evaluate(none), /\b75 Ω radio/, 'None follows the SWR reference');
    assert.deepEqual(thrown(p), []);
  } finally { await p.close(); }
});

test('Chromium: two coupled dipoles with 10 m of RG-58 each: the results table gives each line\'s signed power at the radio end and its loss in the direction the power flows', { skip: skip(), timeout: 300000 }, async () => {
  const p = await browser.page({ width: 1280, height: 900, fresh: true });
  try {
    await p.until(READY, 60000); await p.until(DONE, 120000);
    await p.evaluate(`(document.querySelector('#autoCalc').checked = false, true)`);
    const num = APP.numeric(coupled(RG58)), L = MM.systemChain(MM.solve(num, 14.1), num).feedline.lines;
    await openText(p, MM.toMAA(num), 'Two coupled dipoles');
    await calc(p);
    const t = await p.evaluate(`[...document.querySelectorAll('#srcRes tr')].map(tr => [...tr.cells].map(c => [c.textContent, c.title]))`);
    const head = t[0].map(c => c[0]), col = k => head.indexOf(k);
    assert.deepEqual(head.slice(-4), ['Radio end Ω', 'SWR radio', 'Radio end W', 'Line loss dB'], head.join(' | '));
    L.forEach((l, i) => {
      const row = t[i + 1];
      assert.equal(row[col('Radio end W')][0], l.Pr.toFixed(4), 'line ' + (i + 1) + ': the signed power at its radio end');
      assert.equal(row[col('Line loss dB')][0], l.lossDb.toFixed(2), 'line ' + (i + 1) + ': its loss in the direction of flow');
    });
    assert.ok(t[2][col('Power W')][0].startsWith('-') && t[2][col('Radio end W')][0].startsWith('-'), 'source 2 takes power from the array and its line carries it back to the radio');
    assert.match(t[2][col('Line loss dB')][1], /back to the radio/);
    assert.equal(t[1][col('Line loss dB')][1], '');
    assert.deepEqual(thrown(p), []);
  } finally { await p.close(); }
});

test('Chromium: the second dipole at 0 V (its feed point shorted, its current induced): its line dissipates what its radio puts in; the results table and the feed line\'s share give the passive ABCD control\'s figures', { skip: skip(), timeout: 300000 }, async () => {
  const p = await page();
  try {
    // the control: the solved V and I of each source through its own 10 m of RG-58, written out in this file
    const num = APP.numeric(coupledAt(RG58, 0)), ctl = abcdControl(num, MM.solve(num, 14.1));
    const sa = ctl.reduce((a, c) => a + c.Pa, 0), sr = ctl.reduce((a, c) => a + c.Pr, 0);
    await openText(p, MM.toMAA(num), 'Two coupled dipoles');
    await calc(p);
    const t = await p.evaluate(`[...document.querySelectorAll('#srcRes tr')].map(tr => [...tr.cells].map(c => [c.textContent, c.title]))`);
    const head = t[0].map(c => c[0]), col = k => head.indexOf(k);
    const share = await p.evaluate(`(() => { const r = [...document.querySelectorAll('#systemSum tr')].find(tr => /^Feed line/.test(tr.cells[0].textContent)); return r ? r.cells[1].textContent : null; })()`);
    const loss2 = t[2][col('Line loss dB')];
    assert.deepEqual([t[2][col('Power W')][0], t[1][col('Radio end W')][0], t[2][col('Radio end W')][0], loss2[0], /none of it reaches the antenna/.test(loss2[1]), share],
      ['0.0000', ctl[0].Pr.toFixed(4), ctl[1].Pr.toFixed(4), '–', true, (100 * (1 - sa / sr)).toFixed(1) + ' %'], loss2[1]);
    assert.deepEqual(thrown(p), []);
  } finally { await p.close(); }
});

// the single dipole on a 4:1 Guanella, as a file the page opens
const GUANELLA_FILE = (() => {
  const m = APP.numeric({ name: 'Dipole on a 4:1 Guanella', freq: 14.1, wires: [dipole(0)], sources: [{ pos: 'w1c', phase: 0, mag: 1, ratio: 4 }], ground: { type: 0 }, xfmr: Object.assign({}, MM.XFMR_PRESETS[11]) });
  return MM.toMAA(m);
})();
// what the sweep page shows: the charts' legends, whether the power chart is there, and the band table
const SWEEP = `(() => ({ eff: !document.querySelector('#chEffBox').hidden, lgSwr: document.querySelector('#lgSwr').hidden ? null : [...document.querySelectorAll('#lgSwr span')].map(s => s.textContent),
  lgEff: [...document.querySelectorAll('#lgEff span')].map(s => s.textContent), bands: [...document.querySelectorAll('#swBands tr')].map(tr => [...tr.cells].map(c => c.textContent)) }))()`;
let workerSweep = null;
for (const [mode, setup] of [['in its worker', null], ['on the page (no Worker)', NO_WORKER]]) {
  test('Chromium, ' + mode + ': Find resonance sets jX = 0 at the feed point Calculate shows (the unun input)', { skip: skip(), timeout: 300000 }, async () => {
    const p = await browser.page({ width: 1280, height: 900, fresh: true, setup });
    try {
      await p.until(READY, 60000); await p.until(DONE, 120000);
      await p.evaluate(`(document.querySelector('#autoCalc').checked = false, true)`);
      await openText(p, GUANELLA_FILE, 'Dipole on a 4:1 Guanella');
      const from = +(await p.evaluate(`document.querySelector('#cFreq').value`));
      await p.evaluate(`(document.querySelector('#swStatus').textContent = '', document.querySelector('#status').innerHTML = '', document.querySelector('#resBtn').click(), true)`);
      await p.until(`/Resonant at|No resonance/.test(document.querySelector('#swStatus').textContent)`, 120000);
      assert.match(await p.evaluate(`document.querySelector('#swStatus').textContent`), /Resonant at/);
      await p.until(DONE, 120000);
      const r = await p.evaluate(`({ f: document.querySelector('#cFreq').value, zk: document.querySelector('#roZK').textContent, z: document.querySelector('#roZ').textContent, sys: document.querySelector('#systemSum').textContent })`);
      assert.equal(r.zk, 'Feed point (Ω)');
      assert.match(r.z, /^[\d.]+ [+−] j0\.0$/, 'jX = 0 where Calculate shows the feed point, at ' + r.f + ' MHz: ' + r.z);
      assert.match(r.sys, /Feed point at the unun or balun input [\d.]+ [+−] j0\.0 Ω/);
      // the engine's own search on the model the page holds (the file it opened), from the same calculation frequency
      assert.equal(typeof APP.PAY.resonance, 'function', 'one resonance search for the worker and the page');
      const want = APP.PAY.resonance(APP.numeric(APP.open(GUANELLA_FILE)), from);
      assert.equal(+r.f, +want.f.toFixed(4), 'the same search as the engine\'s');
      assert.deepEqual(thrown(p), []);
    } finally { await p.close(); }
  });
  test('Chromium, ' + mode + ': a sweep with a radio side shows the SWR at the radio end of the line and where the power goes', { skip: skip(), timeout: 300000 }, async () => {
    const p = await browser.page({ width: 1280, height: 900, fresh: true, setup });
    try {
      await p.until(READY, 60000); await p.until(DONE, 120000);
      // ID 66 with an ideal tuner at the radio, swept: the SWR at the radio end of the line and where the power goes
      await p.evaluate(`(document.querySelector('nav.tabs [data-tab="sweep"]').click(), true)`);
      await p.evaluate(`(() => { const s = document.querySelector('#exampleSel'); s.value = '66'; s.dispatchEvent(new Event('change')); return true; })()`);
      await p.until(`document.querySelector('#mName').value.startsWith('EFOC29 end-fed, flat top at 8 m')`, 30000);
      for (const [id, v] of [['#tType', 'ideal'], ['#swMode', 'custom'], ['#swFrom', '3.5'], ['#swTo', '3.7'], ['#swN', '3']])
        await p.evaluate(`(() => { const e = document.querySelector(${js(id)}); e.value = ${js(v)}; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
      await p.evaluate(`(document.querySelector('#swStatus').textContent = '', document.querySelector('#swRun').click(), true)`);
      await p.until(`/^3 points in /.test(document.querySelector('#swStatus').textContent)`, 240000);
      const sw = await p.evaluate(SWEEP);
      assert.equal(sw.eff, true, 'where the power goes');
      assert.deepEqual(sw.lgSwr, ['At the feed point', 'At the radio end of the feed line']);
      assert.ok(sw.bands[0].includes('Best SWR at radio') && sw.bands[0].includes('System %'), sw.bands[0].join(' | '));
      if (!setup) workerSweep = sw;
      else assert.deepEqual(sw, workerSweep, 'the page shows what the worker gives');
      assert.deepEqual(thrown(p), []);
    } finally { await p.close(); }
  });
}
