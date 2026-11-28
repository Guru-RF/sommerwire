/* Regression test for the RF.Guru EFOC29 inverted-L with the vertical at the FEED end (rfGuruEfoc29.feedEndL in
 * efhwgen.js). Run: node --test tests/
 * A separate example beside the flat top (the default), the sloper, the far-end inverted L and the inverted U; it
 * replaces none of them. The geometry is the user-confirmed linked model, with its literal endpoints: the 8 m vertical
 * rises from the feedpoint, (0,0,4) to (0,0,12), then the 21 m horizontal runs (0,0,12) to (21,0,12): 29 m radiator,
 * 1 mm; the coax-shield return runs (0,0,4) to (0,-12.65,1), 3.6 mm (about 13.0 m, as linked, not the 12 m of the other
 * presets). Source w1b (4 m up, the radiator/return junction), 4:1, real Sommerfeld soil εr 5, 1 mS/m, H + V view and the
 * flat top's eight bands. Model assumptions, not measurements; the SWRs are the model's figures from the actual solve. */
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
const { rfGuruEfoc29, RFGURU_EFOC29, RFGURU_EFOC29_SLOPER, RFGURU_EFOC29_FAR_END_L, RFGURU_EFOC29_INV_U, RFGURU_EFOC29_FEED_END_L } = globalThis;
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
function section(start, end) {
  const i = html.indexOf(start), j = html.indexOf(end, i);
  assert.ok(i >= 0 && j > i, 'section ' + start);
  return html.slice(i, j);
}
const app = vm.createContext({ MM, WMStruct: globalThis.WMStruct, rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL, rfGuruEfoc29, clone: o => JSON.parse(JSON.stringify(o)) });
vm.runInContext(section('const NF_MODES', '/* ---------------- worker'), app);
const EXAMPLES = vm.runInContext('EXAMPLES', app);
const NAME = 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, inverted L, feed-end vertical';
const at = name => EXAMPLES.findIndex(e => e.name === name);
const idx = at(NAME), flat = at(RFGURU_EFOC29.name);
const appModel = i => vm.runInContext('S.model = normalize(clone(EXAMPLES[' + i + '])); numericModel()', app);
const len = w => Math.hypot(w.x2 - w.x1, w.y2 - w.y1, w.z2 - w.z1);
const j = o => JSON.parse(JSON.stringify(o));
const BANDS = [3.6, 7.1, 10.125, 14.175, 18.118, 21.225, 24.94, 28.5];
// modelled SWR (50 Ω side of the ideal 4:1) of the linked feed-end inverted-L geometry, from the actual solve; model
// figures, not measurements
const SWR = { 3.6: 3.145, 7.1: 1.540, 10.125: 25.696, 14.175: 1.652, 18.118: 1.441, 21.225: 6.301, 24.94: 2.500, 28.5: 1.367 };

// the 34 examples before this one, by name, in their existing order: appending keeps every existing index
const BEFORE = 34;

test('feed-end L: one new example appended at the end; existing indices, the far-end L and the inverted U unchanged', () => {
  assert.equal(RFGURU_EFOC29_FEED_END_L && RFGURU_EFOC29_FEED_END_L.name, NAME);
  assert.equal(EXAMPLES.length, BEFORE + 1);
  assert.equal(idx, BEFORE, 'appended, so no existing option value moves');
  assert.equal(EXAMPLES.filter(e => e.name === NAME).length, 1);
  assert.notEqual(NAME, RFGURU_EFOC29_FAR_END_L.name); assert.notEqual(NAME, RFGURU_EFOC29_INV_U.name);
  for (const n of [RFGURU_EFOC29.name, RFGURU_EFOC29_SLOPER.name, RFGURU_EFOC29_FAR_END_L.name, RFGURU_EFOC29_INV_U.name]) assert.equal(EXAMPLES.filter(e => e.name === n).length, 1, n);
  assert.deepEqual(j(rfGuruEfoc29.farEndL().wires.map(w => [w.z1, w.z2])), [['10', '10'], ['10', '3'], ['10', '2']], 'far-end L untouched');
  assert.equal(EXAMPLES.findIndex(ex => ex.name.startsWith('RF.Guru EFOC29') && ex.name.endsWith('flat top')), flat, 'the default rule picks the flat top');
  assert.match(html, /Object\.assign\(rfGuruEfoc29\.feedEndL\(\), \{ pol: 'hv' \}\)/);
  assert.match(html, /const DEFAULT_EXAMPLE = EXAMPLES\.findIndex\(ex => ex\.name\.startsWith\('RF\.Guru EFOC29'\) && ex\.name\.endsWith\('flat top'\)\);/);
});

test('feed-end L: the linked literal endpoints, 8 m vertical at the feed end, 21 m horizontal at 12 m, the linked shield', () => {
  const m = rfGuruEfoc29.feedEndL();
  assert.deepEqual(m.wires, [
    { x1: '0', y1: '0', z1: '4', x2: '0', y2: '0', z2: '12', r: '1', seg: '-1' },
    { x1: '0', y1: '0', z1: '12', x2: '21', y2: '0', z2: '12', r: '1', seg: '-1' },
    { x1: '0', y1: '0', z1: '4', x2: '0', y2: '-12.65', z2: '1', r: '3.6', seg: '-1' }]);
  const [v, h, sh] = appModel(idx).wires;
  assert.equal(len(v), 8); assert.equal(v.x1, v.x2); assert.equal(v.z1, 4); assert.equal(v.z2, 12);
  assert.equal(len(h), 21); assert.equal(h.z1, 12); assert.equal(h.z2, 12);
  assert.equal(len(v) + len(h), 29, '29 m radiator');
  assert.ok(Math.abs(len(sh) - Math.hypot(12.65, 3)) < 1e-9, 'shield ' + len(sh));
  assert.deepEqual([v.r, h.r, sh.r], [0.001, 0.001, 0.0036]);
});

test('feed-end L: source at the 4 m feedpoint (bottom of the vertical); the model tops out at 12 m', () => {
  const m = rfGuruEfoc29.feedEndL();
  assert.deepEqual(j(m.sources), [{ pos: 'w1b', phase: 0, mag: 1, ratio: 4 }]);
  const n = appModel(idx), res = MM.solve(n, 14.175);
  const p = MM.portPoint(res.mesh, res.sources[0].spec);
  assert.ok(p && p[0] === 0 && Math.abs(p[1]) < 1e-9 && Math.abs(p[2] - 4) < 1e-9, 'port at ' + p);
  const workerSrc = section('const WORKER_SRC = `', '`;\nlet worker').replace('const WORKER_SRC = `', '');
  const { packZ } = new Function('self', 'MM', workerSrc + '; return { packZ };')({ postMessage() {} }, MM);
  const z = packZ(res, n, 14.175);
  assert.ok(Math.abs(z.feed.h - 4) < 1e-9, 'Feed height ' + z.feed.h);
  assert.ok(Math.abs(z.top.h - 12) < 1e-9, 'Top height ' + z.top.h);
});

test('feed-end L: the linked model settings, matching the flat top: 4:1, real Sommerfeld soil, copper, 50 Ω, H + V, eight bands', () => {
  const s = EXAMPLES[idx], f = EXAMPLES[flat];
  assert.deepEqual(j(s.ground), { type: 2, height: 0, eps: 5, sigma: 0.001 });
  assert.equal(s.material, 1); assert.equal(s.z0, 50); assert.equal(s.freq, 3.6); assert.equal(s.pol, 'hv');
  assert.deepEqual(j(s.loads), []);
  for (const k of ['tls', 'houses', 'objects', 'ins', 'boom']) assert.ok(s[k] == null || (Array.isArray(s[k]) && !s[k].length), k);
  for (const k of ['sources', 'loads', 'ground', 'material', 'z0', 'bands', 'freq', 'pol']) assert.deepEqual(j(s[k]), j(f[k]), k);
  assert.deepEqual(j(s.bands), BANDS);
});

test('feed-end L: documented as the linked model, a model assumption, not a measurement', () => {
  const c = rfGuruEfoc29.feedEndL().comment;
  assert.match(c, /https:\/\/shop\.rf\.guru\/pages\/efoc29-antenna-installation-guide/);
  assert.match(c, /vertical section at the feed end/);
  assert.match(c, /\(0,0,4\) to \(0,0,12\)/); assert.match(c, /\(0,0,12\) to \(21,0,12\)/); assert.match(c, /\(0,0,4\) to \(0,-12\.65,1\)/);
  assert.match(c, /not measured/);
  assert.match(c, /No measured SWR or match is implied/);
});

test('feed-end L: one pinned SWR per band, from the actual solve', () => {
  assert.deepEqual(Object.keys(SWR).map(Number), BANDS);
  for (const f of BANDS) assert.ok(Number.isFinite(SWR[f]) && SWR[f] >= 1, f + ' MHz pinned');
});

for (const f of BANDS) {
  test('feed-end L at ' + f + ' MHz: Sommerfeld (no fallback), ideal 4:1, SWR as solved', () => {
    const n = appModel(idx), res = MM.solve(n, f), s = res.sources[0];
    assert.equal(res.mirrorMix, false);
    assert.ok(!res.warnings.some(w => /touching the ground|below ground/i.test(w)));
    assert.ok(Math.abs(s.Rant / s.R - 4) < 1e-9);
    const a = MM.analyze(n, f);
    assert.equal(a.approx, false);
    assert.ok(Math.abs(a.swr - SWR[f]) < 0.01, 'SWR ' + a.swr.toFixed(4) + ' vs ' + SWR[f]);
  });
}
