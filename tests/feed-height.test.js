/* Regression test for the Feed height tile of the readout. Run from the repository root:  node --test tests/
 * The height comes from packZ (the worker's first result payload): the first source the solve used, the one the impedance
 * and SWR belong to, placed on its wire where the solver puts the gap (MM.portPoint on the solved mesh), plus the ground
 * height offset. It is never inferred from the first wire end, the highest point of the model or a preset's nominal
 * height, and an absent or invalid source gives n/a, never 0. */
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
const app = vm.createContext({ MM, WMStruct: globalThis.WMStruct, rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL, rfGuruEfoc29: globalThis.rfGuruEfoc29, clone: o => JSON.parse(JSON.stringify(o)) });
vm.runInContext(section('const NF_MODES', '/* ---------------- worker'), app);
const EXAMPLES = vm.runInContext('EXAMPLES', app);
const appModel = pred => { const i = EXAMPLES.findIndex(pred); assert.ok(i >= 0); return vm.runInContext('S.model = normalize(clone(EXAMPLES[' + i + '])); numericModel()', app); };
const workerSrc = section('const WORKER_SRC = `', '`;\nlet worker').replace('const WORKER_SRC = `', '');
const { packZ, feedOf } = new Function('self', 'MM', workerSrc + '; return { packZ, feedOf };')({ postMessage() {} }, MM);
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ': ' + a + ' vs ' + b);

// numeric models as numericModel() makes them
const wire = (x1, y1, z1, x2, y2, z2) => ({ x1, y1, z1, x2, y2, z2, r: 0.001, seg: -1 });
const model = (wires, sources, ground) => ({ name: 't', freq: 14.15, wires, sources, loads: [], tls: [], boom: null, ins: null,
  seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 }, ground: Object.assign({ type: 2, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' }, ground || {}), material: 1, z0: 50 });
const src = pos => ({ pos, phase: 0, mag: 1, ratio: 1 });
const feed = (m, f) => packZ(MM.solve(m, f || m.freq), m, f || m.freq).feed;

// the readout, run as the page runs it
const nodeSet = () => { const nodes = {}; const $ = id => nodes[id] ||= { textContent: '', innerHTML: '', title: '', className: '', classList: { toggle() {} } }; return { nodes, $ }; };
function readout(last) {
  const { nodes, $ } = nodeSet(), ctx = { $, $$: () => [], S: { last, dirty: false }, fmt: (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : '–') };
  vm.runInNewContext(section('function patSummaryHtml', "$('#polSel').onchange") + section('function setStatus', '/* ---------------- tables'), ctx);
  ctx.renderReadout(); return nodes;
}
const Z = feed => ({ stage: 'z', f: 14, R: 50, X: 0, swr: 1, z0: 50, feed });

test('the tile sits beside Frequency, in metres, and is explained as the first source', () => {
  const tiles = [...section('<section class="readout"', '</section>').matchAll(/<div class="ro[^"]*"><div class="k"([^>]*)>([^<]*)</g)];
  assert.deepEqual(tiles.slice(0, 2).map(m => m[2]), ['Frequency', 'Feed height']);
  assert.match(tiles[1][1], /first source the solve used/);
  assert.match(html, /id="roFH"/); assert.match(html, /id="roFHS"/);
});

test('default RF.Guru EFOC29 flat top: 8 m from the solved source w1b, already at the impedance stage', () => {
  const m = appModel(e => e.name.startsWith('RF.Guru EFOC29') && e.name.endsWith('flat top'));
  for (const f of [3.6, 28.5]) {
    const fd = feed(m, f);
    assert.equal(fd.spec, 'w1b'); assert.equal(fd.index, 0); assert.equal(fd.n, 1); assert.equal(fd.ground, true);
    near(fd.h, 8, 1e-9, f + ' MHz');
  }
  const n = readout(Object.assign(Z(feed(m, 3.6)), { f: 3.6 }));
  assert.equal(n['#roFH'].innerHTML, '8.00 <small>m</small>'); assert.equal(n['#roFHS'].textContent, 'w1b');
  assert.match(n['#roFH'].title, /8\.000 m above the ground/);
  assert.equal(n['#roG'].innerHTML, '…', 'far-field tiles still pending: the early impedance rendering is unchanged');
});

test('sloper: the source at the high end, 10 m, not the 4 m far end', () => {
  const m = appModel(e => e.name.startsWith('RF.Guru EFOC29') && e.name.endsWith('sloper'));
  near(feed(m, 7.1).h, 10, 1e-9);
});

test('sloping wire, centre source: the height at the solver\'s centre node, not an endpoint or the top of the model', () => {
  // 2 m to 12 m over 10 m horizontal; a second, higher wire elsewhere is the model's highest point
  const m = model([wire(0, 0, 2, 10, 0, 12), wire(0, 5, 20, 10, 5, 20)], [src('w1c')]);
  const fd = feed(m);
  assert.equal(fd.spec, 'w1c');
  near(fd.h, 7, 1e-9, 'midpoint of 2..12 m');
  near(fd.h, MM.portPoint(MM.buildMesh(m, m.freq), 'w1c')[2], 1e-12, 'the point the solver feeds');
  near(feed(model([m.wires[0], wire(10, 0, 12, 15, 0, 12)], [src('w1e')])).h, 12, 1e-9, 'end of the same wire');
  // a wire drawn from its high end: begin is the high end, not the first-listed coordinate of another wire
  near(feed(model([wire(-4, 0, 1.5, 6, 0, 1.5), wire(3, 0, 11, -4, 0, 1.5), wire(3, 0, 11, 8, 0, 11)], [src('w2b')])).h, 11, 1e-9);
});

test('ground height offset is part of the height; free space has no height', () => {
  const w = [wire(-5, 0, 0.5, 5, 0, 0.5)];
  near(feed(model(w, [src('w1c')], { height: 6 })).h, 6.5, 1e-9);
  const fs0 = feed(model(w, [src('w1c')], { type: 0 }));
  assert.equal(fs0.ground, false);
  const n = readout(Z(fs0));
  assert.equal(n['#roFH'].innerHTML, 'n/a'); assert.match(n['#roFHS'].textContent, /free space/);
});

test('several sources: the first one the solve used, named as such; an invalid first source is skipped as the solver skips it', () => {
  const ws = [wire(0, 0, 3, 0, 0, 9), wire(0, 0, 3, 4, 0, 3), wire(5, 0, 4, 5, 0, 14)];
  const fd = feed(model(ws, [src('w3c'), src('w1b')]));
  assert.equal(fd.spec, 'w3c'); near(fd.h, 9, 1e-9);
  const n = readout(Z(fd));
  assert.equal(n['#roFHS'].textContent, 'source 1 of 2 · w3c');
  assert.match(n['#roFH'].title, /first of 2 sources/);
  // w9b names no wire: the solver drops it and the impedance is w1b's, and so is the height
  const sk = feed(model(ws, [src('w9b'), src('w1b')]));
  assert.equal(sk.spec, 'w1b'); assert.equal(sk.index, 1); near(sk.h, 3, 1e-9);
  assert.equal(readout(Z(sk))['#roFHS'].textContent, 'source 2 of 2 · w1b');
});

test('missing or invalid source: n/a, never a guessed 0', () => {
  const m = model([wire(0, 0, 5, 1, 0, 5)], []);
  const none = feedOf({ sources: [], mesh: MM.buildMesh(m, 14) }, m);
  assert.equal(none.spec, null); assert.equal(none.h, null);
  const lost = feedOf({ sources: [{ spec: 'w7c' }], mesh: MM.buildMesh(m, 14) }, m);
  assert.equal(lost.spec, 'w7c'); assert.equal(lost.h, null, 'a source the mesh cannot place');
  for (const fd of [none, lost, undefined, { spec: 'w1b', n: 1, index: 0, h: NaN, ground: true }]) {
    const n = readout(Z(fd));
    assert.equal(n['#roFH'].innerHTML, 'n/a');
  }
  assert.equal(readout(null)['#roFH'].innerHTML, '–', 'no result: the dash, like the other tiles');
  assert.throws(() => MM.solve(model([wire(0, 0, 5, 1, 0, 5)], [src('w4c')]), 14), /No valid source/, 'no solve, so no height');
});

test('edits follow: the height is recomputed from the model of each solve', () => {
  const a = model([wire(0, 0, 4, 10, 0, 4), wire(0, 0, 4, 0, -5, 4)], [src('w1b')]), b = JSON.parse(JSON.stringify(a));
  b.wires[0].z1 = b.wires[1].z1 = b.wires[1].z2 = 6.25;
  near(feed(a).h, 4, 1e-9); near(feed(b).h, 6.25, 1e-9);
  b.sources[0].pos = 'w1c'; near(feed(b).h, (6.25 + 4) / 2, 1e-9, 'source moved to the centre of the now sloping wire');
});

test('phone layout: frequency and SWR lead, the impedance under them, no half-empty row', () => {
  const css = html.slice(0, html.indexOf('</style>'));
  assert.match(css, /html:not\(\.embed\) \.ro:nth-child\(1\) \{ order: -3; \}/);
  assert.match(css, /html:not\(\.embed\) \.ro:nth-child\(4\) \{ order: -2; \}/);
  assert.match(css, /html:not\(\.embed\) \.ro:nth-child\(3\) \{ order: -1; \}/);
});
