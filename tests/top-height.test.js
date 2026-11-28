/* Regression test for the Top height tile of the readout, beside Feed height. Run from the repository root:  node --test tests/
 * Top height is the highest point of the modelled wires: the largest endpoint z over every straight wire, read from the
 * solved mesh of the result on show (packZ's topOf), so it includes the ground height offset exactly as Feed height does.
 * It is not the feed height, a preset's nominal height or a chart elevation. Free space, a missing mesh or a non-finite
 * point give n/a; no result gives the dash. */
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
const efoc = end => appModel(e => e.name.startsWith('RF.Guru EFOC29') && e.name.endsWith(end));
const workerSrc = section('const WORKER_SRC = `', '`;\nlet worker').replace('const WORKER_SRC = `', '');
const { packZ, topOf } = new Function('self', 'MM', workerSrc + '; return { packZ, topOf };')({ postMessage() {} }, MM);
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ': ' + a + ' vs ' + b);

const wire = (x1, y1, z1, x2, y2, z2) => ({ x1, y1, z1, x2, y2, z2, r: 0.001, seg: -1 });
const model = (wires, sources, ground) => ({ name: 't', freq: 14.15, wires, sources, loads: [], tls: [], boom: null, ins: null,
  seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 }, ground: Object.assign({ type: 2, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' }, ground || {}), material: 1, z0: 50 });
const src = pos => ({ pos, phase: 0, mag: 1, ratio: 1 });
const payload = (m, f) => packZ(MM.solve(m, f || m.freq), m, f || m.freq);

const nodeSet = () => { const nodes = {}; const $ = id => nodes[id] ||= { textContent: '', innerHTML: '', title: '', className: '', classList: { toggle() {} } }; return { nodes, $ }; };
function readout(last) {
  const { nodes, $ } = nodeSet(), ctx = { $, $$: () => [], S: { last, dirty: false }, fmt: (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : '–') };
  vm.runInNewContext(section('function patSummaryHtml', "$('#polSel').onchange") + section('function setStatus', '/* ---------------- tables'), ctx);
  ctx.renderReadout(); return nodes;
}
const Z = (top, feed) => ({ stage: 'z', f: 14, R: 50, X: 0, swr: 1, z0: 50, feed, top });

test('the tile sits right after Feed height, in metres, and says what it measures', () => {
  const tiles = [...section('<section class="readout"', '</section>').matchAll(/<div class="ro[^"]*"><div class="k"([^>]*)>([^<]*)</g)];
  assert.deepEqual(tiles.slice(0, 4).map(m => m[2]), ['Frequency', 'Feed height', 'Top height', 'Impedance (Ω)']);
  assert.match(tiles[2][1], /highest point of the modelled wires/);
  assert.match(tiles[2][1], /not the feed height/);
  assert.match(html, /id="roTH"/); assert.match(html, /id="roTHS"/);
});

test('feed below the top: a vertical fed at its 1 m base reaches 11 m', () => {
  const p = payload(model([wire(0, 0, 1, 0, 0, 11), wire(0, 0, 1, 3, 0, 1)], [src('w1b')]));
  near(p.feed.h, 1, 1e-9, 'feed'); near(p.top.h, 11, 1e-12, 'top');
  assert.equal(p.top.wire, 0); assert.equal(p.top.ground, true);
  const n = readout(Z(p.top, p.feed));
  assert.equal(n['#roTH'].innerHTML, '11.00 <small>m</small>'); assert.equal(n['#roTHS'].textContent, 'w1');
  assert.match(n['#roTH'].title, /11\.000 m above the ground/);
  assert.equal(n['#roFH'].innerHTML, '1.00 <small>m</small>', 'Feed height unchanged beside it');
});

test('RF.Guru EFOC29 presets: flat top 8 m, sloper 10 m (its high end), far-end L 10 m, inverted U 12 m with the feed at 6 m, feed-end L 12 m with the feed at 4 m', () => {
  for (const [end, top, feed, w] of [['flat top', 8, 8, 0], ['sloper', 10, 10, 0], ['far-end drop', 10, 10, 0], ['inverted U', 12, 6, 0], ['feed-end vertical', 12, 4, 0]]) {
    const p = payload(efoc(end), 7.1);
    near(p.top.h, top, 1e-9, end + ' top'); near(p.feed.h, feed, 1e-9, end + ' feed'); assert.equal(p.top.wire, w, end);
  }
});

test('edited geometry: the top follows each solve, also a wire drawn from its high end', () => {
  const a = model([wire(0, 0, 4, 10, 0, 4), wire(0, 0, 4, 0, -5, 2)], [src('w1b')]), b = JSON.parse(JSON.stringify(a));
  near(payload(a).top.h, 4, 1e-12);
  b.wires[1].z2 = 9.5;
  const pb = payload(b);
  near(pb.top.h, 9.5, 1e-12); assert.equal(pb.top.wire, 1);
  const c = model([wire(3, 0, 13.25, 0, 0, 2), wire(0, 0, 2, 2, 0, 2)], [src('w1e')]);
  near(payload(c).top.h, 13.25, 1e-12, 'begin is the high end');
});

test('ground height offset is part of the top, as for the feed; free space has no height', () => {
  const w = [wire(0, 0, 0.5, 0, 0, 4.5)];
  const p = payload(model(w, [src('w1c')], { height: 6 }));
  near(p.top.h, 10.5, 1e-12); near(p.feed.h, 8.5, 1e-9);
  const fsp = payload(model(w, [src('w1c')], { type: 0 }));
  assert.equal(fsp.top.ground, false);
  const n = readout(Z(fsp.top, fsp.feed));
  assert.equal(n['#roTH'].innerHTML, 'n/a'); assert.match(n['#roTHS'].textContent, /free space/);
});

test('no result or an invalid one: the dash or n/a, never a guessed 0', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(topOf(null))), { h: null, wire: null, ground: false });
  assert.deepEqual(JSON.parse(JSON.stringify(topOf({}))), { h: null, wire: null, ground: false });
  for (const t of [undefined, topOf({}), { h: NaN, wire: 0, ground: true }, { h: Infinity, wire: 0, ground: true }]) {
    assert.equal(readout(Z(t))['#roTH'].innerHTML, 'n/a');
  }
  const none = readout(null);
  assert.equal(none['#roTH'].innerHTML, '–'); assert.equal(none['#roTHS'].textContent, '');
});

test('phone layout: frequency and SWR lead, the impedance under them, Feed and Top height pair, no half-empty row', () => {
  const css = html.slice(0, html.indexOf('</style>'));
  assert.match(css, /html:not\(\.embed\) \.ro:nth-child\(1\) \{ order: -3; \}/);
  assert.match(css, /html:not\(\.embed\) \.ro:nth-child\(5\) \{ order: -2; \}/);
  assert.match(css, /html:not\(\.embed\) \.ro:nth-child\(4\) \{ order: -1; \}/);
  assert.match(css, /html:not\(\.embed\) \.ro:nth-child\(10\) \{ grid-column: span 2; \}/);
});
