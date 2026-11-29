/* Regression test for the RF.Guru EFOC29 inverted U from the supplied share model. Run: node --test tests/ */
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
const { rfGuruEfoc29, RFGURU_EFOC29, RFGURU_EFOC29_INV_U } = globalThis;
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
const idx = at(NAME), flat = at(RFGURU_EFOC29.name);
const appModel = i => vm.runInContext('S.model = normalize(clone(EXAMPLES[' + i + '])); numericModel()', app);
const len = w => Math.hypot(w.x2 - w.x1, w.y2 - w.y1, w.z2 - w.z1);
const BANDS = [3.6, 7.1, 14.175, 18.118, 21.225, 24.94, 28.5];
// modelled SWR (50 Ω side of the ideal 4:1) for the assumed inverted-U geometry; model figures, not measurements
const SWR = { 3.6: 3.439, 7.1: 2.119, 10.125: 32.831, 14.175: 1.850, 18.118: 1.111, 21.225: 6.375, 24.94: 2.882, 28.5: 1.479 };

test('inverted U: a separate example; the flat top stays the default', () => {
  assert.equal(RFGURU_EFOC29_INV_U && RFGURU_EFOC29_INV_U.name, NAME);
  assert.equal(EXAMPLES.filter(e => e.name === NAME).length, 1);
  assert.equal(EXAMPLES.findIndex(ex => ex.name.startsWith('RF.Guru EFOC29') && ex.name.endsWith('flat top')), flat, 'the default rule picks the flat top');
  assert.match(html, /Object\.assign\(rfGuruEfoc29\.invertedU\(\), \{ pol: 'hv' \}\)/);
});

test('inverted U: literal endpoints, 6 + 16 + 7 m radiator and 13 m counterpoise to a 1 m choke', () => {
  const m = rfGuruEfoc29.invertedU();
  assert.deepEqual(m.wires, [
    { x1: '0', y1: '0', z1: '6', x2: '0', y2: '0', z2: '12', r: '1', seg: '-1' },
    { x1: '0', y1: '0', z1: '12', x2: '16', y2: '0', z2: '12', r: '1', seg: '-1' },
    { x1: '16', y1: '0', z1: '12', x2: '16', y2: '0', z2: '5', r: '1', seg: '-1' },
    { x1: '0', y1: '0', z1: '6', x2: '0', y2: '-12', z2: '1', r: '3.6', seg: '-1' }]);
  const n = appModel(idx);
  const lengths = n.wires.map(len);
  assert.deepEqual(Array.from(lengths), [6, 16, 7, 13]);
  assert.equal(lengths[0] + lengths[1] + lengths[2], 29);
  assert.equal(lengths.reduce((a, b) => a + b), 42);
  assert.deepEqual(Array.from(n.wires, w => w.r), [0.001, 0.001, 0.001, 0.0036]);
});

test('inverted U: the source is at the bottom of the first leg (6 m), the radiator/return junction', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(rfGuruEfoc29.invertedU().sources)), [{ pos: 'w1b', phase: 0, mag: 1, ratio: 4 }]);
  const n = appModel(idx), res = MM.solve(n, 14.175), p = MM.portPoint(res.mesh, res.sources[0].spec);
  assert.ok(p && p[0] === 0 && Math.abs(p[1]) < 1e-9 && Math.abs(p[2] - 6) < 0.5, 'port at ' + p);
});

test('inverted U: material, ground, empty loads/lines/objects, and opening frequency, view and bands', () => {
  const s = EXAMPLES[idx];
  assert.deepEqual(s.ground, { type: 2, height: 0, eps: 5, sigma: 0.001, nf: 'sommerfeld' });
  assert.equal(s.material, 1);
  assert.equal(s.z0, 50);
  assert.equal(s.freq, 3.6);
  assert.equal(s.pol, 'hv');
  assert.deepEqual(s.bands, BANDS);
  for (const key of ['loads', 'tls', 'objects']) assert.deepEqual(s[key], [], key);
});

test('inverted U: the comment records the supplied share geometry and labels the simulation', () => {
  const c = rfGuruEfoc29.invertedU().comment;
  assert.match(c, /supplied Sommerwire share model/);
  assert.match(c, /13 m of coax shield as the counterpoise/);
  assert.match(c, /ideal choke boundary at 1 m/);
  assert.match(c, /No measured SWR or match is implied/);
});

for (const f of Object.keys(SWR).map(Number)) {
  test('inverted U at ' + f + ' MHz: Sommerfeld (no fallback), ideal 4:1, SWR ' + SWR[f], () => {
    const n = appModel(idx), res = MM.solve(n, f), s = res.sources[0];
    assert.equal(res.mirrorMix, false);
    assert.deepEqual(res.warnings, []);
    assert.ok(Math.abs(s.Rant / s.R - 4) < 1e-9);
    const a = MM.analyze(n, f);
    assert.equal(a.approx, false);
    assert.ok(Math.abs(a.swr - SWR[f]) < 0.0005, 'SWR ' + a.swr.toFixed(4));
  });
}
