/* Regression test for the RF.Guru EFOC29 inverted-L with the vertical drop at the far end (rfGuruEfoc29.farEndL in
 * efhwgen.js). Run: node --test tests/
 * A separate example beside the flat top (the default) and the sloper: feedpoint and horizontal wire at 10 m, 20 m
 * horizontal (0,0,10) to (20,0,10), then the 7 m vertical at the FAR end down to (20,0,3): 27 m radiator, inside RF.Guru's
 * installation-guide inverted-L range (26-28 m radiator, about 7-12 m vertical, 15-20 m horizontal, bottom about 3-5 m),
 * 1 mm; the sloper's 12 m coax-shield return (0,0,10) to (0,-8.944272,2), 3.6 mm; 4:1, soil, H + V view and eight bands.
 * The source is at the feedpoint (the radiator/return junction), not at the bend. Modelling assumptions, not optimized and
 * not measured installation guidance; the SWRs are the model's figures, not measurements. */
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
const { rfGuruEfoc29, RFGURU_EFOC29, RFGURU_EFOC29_SLOPER, RFGURU_EFOC29_FAR_END_L } = globalThis;
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
function section(start, end) {
  const i = html.indexOf(start), j = html.indexOf(end, i);
  assert.ok(i >= 0 && j > i, 'section ' + start);
  return html.slice(i, j);
}
const app = vm.createContext({ MM, WMStruct: globalThis.WMStruct, rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL, rfGuruEfoc29, clone: o => JSON.parse(JSON.stringify(o)) });
vm.runInContext(section('const NF_MODES', '/* ---------------- worker'), app);
const EXAMPLES = vm.runInContext('EXAMPLES', app);
const NAME = 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, inverted L, far-end drop';
const at = name => EXAMPLES.findIndex(e => e.name === name);
const idx = at(NAME), flat = at(RFGURU_EFOC29.name), sloper = at(RFGURU_EFOC29_SLOPER.name);
const appModel = i => vm.runInContext('S.model = normalize(clone(EXAMPLES[' + i + '])); numericModel()', app);
const len = w => Math.hypot(w.x2 - w.x1, w.y2 - w.y1, w.z2 - w.z1);
const BANDS = [3.6, 7.1, 10.125, 14.175, 18.118, 21.225, 24.94, 28.5];
// modelled SWR (50 Ω side of the ideal 4:1) for the assumed far-end inverted-L geometry; model figures, not measurements
const SWR = { 3.6: 3.657, 7.1: 9.471, 10.125: 22.941, 14.175: 7.369, 18.118: 5.807, 21.225: 7.472, 24.94: 8.058, 28.5: 8.079 };

test('far-end L: one new example after the sloper; the flat top stays the default', () => {
  assert.equal(RFGURU_EFOC29_FAR_END_L && RFGURU_EFOC29_FAR_END_L.name, NAME);
  assert.equal(EXAMPLES.length, 35, 'the 32 before it, this far-end L, the inverted U and the feed-end L appended after them');
  assert.ok(flat >= 0 && sloper === flat + 1 && idx === sloper + 1, [flat, sloper, idx].join());
  assert.equal(EXAMPLES.filter(e => e.name === NAME).length, 1);
  assert.equal(EXAMPLES.findIndex(ex => ex.name.startsWith('RF.Guru EFOC29') && ex.name.endsWith('flat top')), flat, 'the default rule picks the flat top');
  assert.match(html, /Object\.assign\(rfGuruEfoc29\.farEndL\(\), \{ pol: 'hv' \}\)/);
  assert.match(html, /const DEFAULT_EXAMPLE = EXAMPLES\.findIndex\(ex => ex\.name\.startsWith\('RF\.Guru EFOC29'\) && ex\.name\.endsWith\('flat top'\)\);/);
});

test('far-end L: literal endpoints, 20 m horizontal at 10 m, 7 m vertical at the far end, 12 m return to 2 m', () => {
  const m = rfGuruEfoc29.farEndL();
  assert.deepEqual(m.wires, [
    { x1: '0', y1: '0', z1: '10', x2: '20', y2: '0', z2: '10', r: '1', seg: '-1' },
    { x1: '20', y1: '0', z1: '10', x2: '20', y2: '0', z2: '3', r: '1', seg: '-1' },
    { x1: '0', y1: '0', z1: '10', x2: '0', y2: '-8.944272', z2: '2', r: '3.6', seg: '-1' }]);
  const [h, v, sh] = appModel(idx).wires;
  assert.equal(len(h), 20); assert.equal(h.z1, 10); assert.equal(h.z2, 10);
  assert.equal(len(v), 7); assert.equal(v.x1, v.x2); assert.equal(v.z2, 3);
  assert.equal(len(h) + len(v), 27, '27 m radiator, inside the guide\'s 26-28 m');
  assert.ok(Math.abs(len(sh) - 12) < 1e-6, 'shield ' + len(sh));
  assert.deepEqual([h.r, v.r, sh.r], [0.001, 0.001, 0.0036]);
  // the shield return is the sloper's, unchanged
  assert.deepEqual(m.wires[2], rfGuruEfoc29.sloper().wires[1]);
});

test('far-end L: the source is at the feedpoint (radiator/return junction, 10 m), not at the bend', () => {
  const m = rfGuruEfoc29.farEndL();
  assert.deepEqual(JSON.parse(JSON.stringify(m.sources)), [{ pos: 'w1b', phase: 0, mag: 1, ratio: 4 }]);
  const n = appModel(idx), res = MM.solve(n, 14.175);
  const p = MM.portPoint(res.mesh, res.sources[0].spec);
  assert.ok(p && p[0] === 0 && Math.abs(p[1]) < 1e-9 && Math.abs(p[2] - 10) < 1e-9, 'port at ' + p);
});

test('far-end L: the same 4:1, source, soil, view and bands as the flat top and sloper', () => {
  const s = EXAMPLES[idx], f = EXAMPLES[flat], j = o => JSON.parse(JSON.stringify(o));
  for (const k of ['sources', 'loads', 'ground', 'material', 'z0', 'bands', 'freq', 'pol']) assert.deepEqual(j(s[k]), j(f[k]), k);
  assert.deepEqual(j(s.bands), BANDS);
});

test('far-end L: documented as a model, not optimized or measured installation guidance', () => {
  const c = rfGuruEfoc29.farEndL().comment;
  assert.match(c, /https:\/\/shop\.rf\.guru\/pages\/efoc29-antenna-installation-guide/);
  assert.match(c, /26-28 m radiator, about 7-12 m vertical and 15-20 m horizontal, the bottom about 3-5 m/);
  assert.match(c, /vertical section at the far end, not at the feed end/);
  assert.match(c, /source at the feedpoint \(the radiator\/return junction\), not at the bend/);
  assert.match(c, /not optimized and not measured installation guidance/);
  assert.match(c, /No measured SWR or match is implied/);
});

for (const f of BANDS) {
  test('far-end L at ' + f + ' MHz: Sommerfeld (no fallback), ideal 4:1, SWR ' + SWR[f], () => {
    const n = appModel(idx), res = MM.solve(n, f), s = res.sources[0];
    assert.equal(res.mirrorMix, false);
    assert.ok(!res.warnings.some(w => /touching the ground|below ground/i.test(w)));
    assert.ok(Math.abs(s.Rant / s.R - 4) < 1e-9);
    const a = MM.analyze(n, f);
    assert.equal(a.approx, false);
    assert.ok(Math.abs(a.swr - SWR[f]) < 0.01, 'SWR ' + a.swr.toFixed(4));
  });
}
