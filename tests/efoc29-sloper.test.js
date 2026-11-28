/* Regression test for the RF.Guru EFOC29 sloper example (rfGuruEfoc29.sloper in efhwgen.js). Run: node --test tests/
 * A separate example beside the default flat top: the same 29.7 m modelled radiator (1 mm), 4:1, soil, H + V view and
 * eight bands; feedpoint 10 m, far end 4 m (horizontal projection sqrt(29.7^2 - 6^2)); the 12 m coax-shield return as in
 * the flat top, perpendicular (-Y) from the feedpoint down to an ideal choke boundary at 2 m, 3.6 mm. Modelling
 * assumptions, not an installation prescription. The SWRs are the model's figures, not measurements. */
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
const { rfGuruEfoc29, RFGURU_EFOC29, RFGURU_EFOC29_SLOPER } = globalThis;
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
function section(start, end) {
  const i = html.indexOf(start), j = html.indexOf(end, i);
  assert.ok(i >= 0 && j > i, 'section ' + start);
  return html.slice(i, j);
}
const app = vm.createContext({ MM, WMStruct: globalThis.WMStruct, rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL, rfGuruEfoc29, clone: o => JSON.parse(JSON.stringify(o)) });
vm.runInContext(section('const NF_MODES', '/* ---------------- worker'), app);
const EXAMPLES = vm.runInContext('EXAMPLES', app);
const at = name => EXAMPLES.findIndex(e => e.name === name);
const idx = at(RFGURU_EFOC29_SLOPER.name), flat = at(RFGURU_EFOC29.name);
const appModel = i => vm.runInContext('S.model = normalize(clone(EXAMPLES[' + i + '])); numericModel()', app);
const len = w => Math.hypot(w.x2 - w.x1, w.y2 - w.y1, w.z2 - w.z1);
const BANDS = [3.6, 7.1, 10.125, 14.175, 18.118, 21.225, 24.94, 28.5];
// modelled SWR (50 Ω side of the ideal 4:1) for the assumed sloper geometry
const SWR = { 3.6: 2.798, 7.1: 2.602, 10.125: 14.199, 14.175: 3.014, 18.118: 1.604, 21.225: 2.667, 24.94: 13.669, 28.5: 1.232 };

test('sloper: a separate example after the flat top; the flat top stays the default', () => {
  assert.ok(idx >= 0 && flat >= 0 && idx === flat + 1);
  assert.equal(EXAMPLES.findIndex(ex => ex.name.startsWith('RF.Guru EFOC29') && ex.name.endsWith('flat top')), flat, 'the default rule picks the flat top');
  assert.match(html, /Object\.assign\(rfGuruEfoc29\.sloper\(\), \{ pol: 'hv' \}\)/);
  assert.match(html, /const DEFAULT_EXAMPLE = EXAMPLES\.findIndex\(ex => ex\.name\.startsWith\('RF\.Guru EFOC29'\) && ex\.name\.endsWith\('flat top'\)\);/);
});

test('sloper: literal endpoints, 29.7 m radiator from 10 m to 4 m, 12 m return to 2 m', () => {
  const m = rfGuruEfoc29.sloper();
  assert.deepEqual(m.wires, [
    { x1: '0', y1: '0', z1: '10', x2: '29.087626', y2: '0', z2: '4', r: '1', seg: '-1' },
    { x1: '0', y1: '0', z1: '10', x2: '0', y2: '-8.944272', z2: '2', r: '3.6', seg: '-1' }]);
  const [rad, sh] = appModel(idx).wires;
  assert.ok(Math.abs(len(rad) - 29.7) < 1e-6, 'radiator ' + len(rad));
  assert.ok(Math.abs(rad.x2 - Math.sqrt(29.7 ** 2 - 6 ** 2)) < 1e-6, 'horizontal projection');
  assert.ok(Math.abs(len(sh) - 12) < 1e-6, 'shield ' + len(sh));
  assert.equal(sh.x2, 0, 'perpendicular to the radiator (-Y)');
  assert.deepEqual([rad.r, sh.r], [0.001, 0.0036]);
});

test('sloper: the same 4:1, source, soil, view and bands as the flat top', () => {
  const s = EXAMPLES[idx], f = EXAMPLES[flat], j = o => JSON.parse(JSON.stringify(o));
  for (const k of ['sources', 'loads', 'ground', 'material', 'z0', 'bands', 'freq', 'pol']) assert.deepEqual(j(s[k]), j(f[k]), k);
  assert.deepEqual(j(s.bands), BANDS);
});

test('sloper: documented as modelling assumptions, not an installation prescription', () => {
  const c = rfGuruEfoc29.sloper().comment;
  assert.match(c, /Modelling assumptions, not an installation prescription/);
  assert.match(c, /29\.7 m modelled radiator \(not the nominal figure\)/);
  assert.match(c, /No measured SWR or match is implied/);
  assert.match(c, /https:\/\/shop\.rf\.guru\/products\/efoc29/);
});

for (const f of BANDS) {
  test('sloper at ' + f + ' MHz: Sommerfeld (no fallback), ideal 4:1, SWR ' + SWR[f], () => {
    const n = appModel(idx), res = MM.solve(n, f), s = res.sources[0];
    assert.equal(res.mirrorMix, false);
    assert.ok(!res.warnings.some(w => /touching the ground|below ground/i.test(w)));
    assert.ok(Math.abs(s.Rant / s.R - 4) < 1e-9);
    const a = MM.analyze(n, f);
    assert.equal(a.approx, false);
    assert.ok(Math.abs(a.swr - SWR[f]) < 0.01, 'SWR ' + a.swr.toFixed(4));
  });
}
