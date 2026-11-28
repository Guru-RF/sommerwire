/* Regression test for the RF.Guru EFOC29 inverted-U example (rfGuruEfoc29.invertedU in efhwgen.js). Run: node --test tests/
 * A separate example beside the flat top (the default), the sloper and the far-end inverted L. RF.Guru's installation
 * guide gives the inverted U as a 25-28 m radiator, about 6-10 m on each vertical side, 10-16 m across the top and the
 * feedpoint about 5-7 m up. Explicit starting model, not optimized: (0,0,6) -> (0,0,12) -> (14,0,12) -> (14,0,6), 6 + 14 + 6
 * = 26 m, 1 mm; fed at the bottom of the first leg, with a 12 m coax-shield return perpendicular to the span from (0,0,6)
 * down to the ideal choke boundary at 2 m, (0,-sqrt(12^2-4^2),2) = (0,-11.313708,2), 3.6 mm; 4:1, soil, H + V view and
 * eight bands. The SWRs are the model's figures, not measurements. */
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
const { rfGuruEfoc29, RFGURU_EFOC29, RFGURU_EFOC29_FAR_END_L, RFGURU_EFOC29_INV_U } = globalThis;
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
function section(start, end) {
  const i = html.indexOf(start), j = html.indexOf(end, i);
  assert.ok(i >= 0 && j > i, 'section ' + start);
  return html.slice(i, j);
}
const app = vm.createContext({ MM, WMStruct: globalThis.WMStruct, rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL, rfGuruEfoc29, clone: o => JSON.parse(JSON.stringify(o)) });
vm.runInContext(section('const NF_MODES', '/* ---------------- worker'), app);
const EXAMPLES = vm.runInContext('EXAMPLES', app);
const NAME = 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, inverted U';
const at = name => EXAMPLES.findIndex(e => e.name === name);
const idx = at(NAME), flat = at(RFGURU_EFOC29.name), farL = at(RFGURU_EFOC29_FAR_END_L.name);
const appModel = i => vm.runInContext('S.model = normalize(clone(EXAMPLES[' + i + '])); numericModel()', app);
const len = w => Math.hypot(w.x2 - w.x1, w.y2 - w.y1, w.z2 - w.z1);
const BANDS = [3.6, 7.1, 10.125, 14.175, 18.118, 21.225, 24.94, 28.5];
// modelled SWR (50 Ω side of the ideal 4:1) for the assumed inverted-U geometry; model figures, not measurements
const SWR = { 3.6: 6.604, 7.1: 9.872, 10.125: 17.707, 14.175: 12.294, 18.118: 8.553, 21.225: 4.594, 24.94: 10.137, 28.5: 3.409 };

test('inverted U: one new example after the far-end L; the flat top stays the default', () => {
  assert.equal(RFGURU_EFOC29_INV_U && RFGURU_EFOC29_INV_U.name, NAME);
  assert.equal(EXAMPLES.length, 35, 'the 32 before the far-end L, the far-end L, this inverted U and the feed-end L appended after them');
  assert.ok(flat >= 0 && farL >= 0 && idx === farL + 1, [flat, farL, idx].join());
  assert.equal(EXAMPLES.filter(e => e.name === NAME).length, 1);
  assert.equal(EXAMPLES.findIndex(ex => ex.name.startsWith('RF.Guru EFOC29') && ex.name.endsWith('flat top')), flat, 'the default rule picks the flat top');
  assert.match(html, /Object\.assign\(rfGuruEfoc29\.invertedU\(\), \{ pol: 'hv' \}\)/);
});

test('inverted U: literal endpoints, 6 + 14 + 6 m from 6 m to 12 m and back, 12 m return to 2 m', () => {
  const m = rfGuruEfoc29.invertedU();
  assert.deepEqual(m.wires, [
    { x1: '0', y1: '0', z1: '6', x2: '0', y2: '0', z2: '12', r: '1', seg: '-1' },
    { x1: '0', y1: '0', z1: '12', x2: '14', y2: '0', z2: '12', r: '1', seg: '-1' },
    { x1: '14', y1: '0', z1: '12', x2: '14', y2: '0', z2: '6', r: '1', seg: '-1' },
    { x1: '0', y1: '0', z1: '6', x2: '0', y2: '-11.313708', z2: '2', r: '3.6', seg: '-1' }]);
  const [a, b, c, sh] = appModel(idx).wires;
  assert.deepEqual([len(a), len(b), len(c)], [6, 14, 6]);
  assert.equal(len(a) + len(b) + len(c), 26, '26 m radiator, inside the guide\'s 25-28 m');
  assert.ok(Math.abs(sh.y2 + Math.sqrt(12 ** 2 - 4 ** 2)) < 1e-6, 'shield run ' + sh.y2);
  assert.ok(Math.abs(len(sh) - 12) < 1e-6, 'shield ' + len(sh));
  assert.equal(sh.x2, 0, 'perpendicular to the span (-Y)');
  assert.deepEqual([a.r, b.r, c.r, sh.r], [0.001, 0.001, 0.001, 0.0036]);
});

test('inverted U: the source is at the bottom of the first leg (6 m), the radiator/return junction', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(rfGuruEfoc29.invertedU().sources)), [{ pos: 'w1b', phase: 0, mag: 1, ratio: 4 }]);
  const n = appModel(idx), res = MM.solve(n, 14.175), p = MM.portPoint(res.mesh, res.sources[0].spec);
  assert.ok(p && p[0] === 0 && Math.abs(p[1]) < 1e-9 && Math.abs(p[2] - 6) < 0.5, 'port at ' + p);
});

test('inverted U: the same 4:1, source, soil, view and bands as the flat top', () => {
  const s = EXAMPLES[idx], f = EXAMPLES[flat], j = o => JSON.parse(JSON.stringify(o));
  for (const k of ['sources', 'loads', 'ground', 'material', 'z0', 'bands', 'freq', 'pol']) assert.deepEqual(j(s[k]), j(f[k]), k);
  assert.deepEqual(j(s.bands), BANDS);
});

test('inverted U: documented as a starting model, not optimized or measured installation guidance', () => {
  const c = rfGuruEfoc29.invertedU().comment;
  assert.match(c, /https:\/\/shop\.rf\.guru\/pages\/efoc29-antenna-installation-guide/);
  assert.match(c, /25-28 m radiator, about 6-10 m on each vertical side, 10-16 m across the top and the feedpoint about 5-7 m up/);
  assert.match(c, /fed at the bottom of the first leg/);
  assert.match(c, /not optimized and not measured installation guidance/);
  assert.match(c, /No measured SWR or match is implied/);
});

for (const f of BANDS) {
  test('inverted U at ' + f + ' MHz: Sommerfeld (no fallback), ideal 4:1, SWR ' + SWR[f], () => {
    const n = appModel(idx), res = MM.solve(n, f), s = res.sources[0];
    assert.equal(res.mirrorMix, false);
    assert.ok(!res.warnings.some(w => /touching the ground|below ground/i.test(w)));
    assert.ok(Math.abs(s.Rant / s.R - 4) < 1e-9);
    const a = MM.analyze(n, f);
    assert.equal(a.approx, false);
    assert.ok(Math.abs(a.swr - SWR[f]) < 0.01, 'SWR ' + a.swr.toFixed(4));
  });
}
