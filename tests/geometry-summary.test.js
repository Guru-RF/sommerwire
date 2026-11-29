/* Geometry summary (engine.js: geometrySummary; index.html: geomHtml, the box under the readout).
 * Run from the repository root:  node --test tests/
 * 1. The engine on hand-built models with known answers: per-wire 3D lengths, the total of the modelled wires, unique
 *    longest / shortest, lengths each side of a feed point along unbranched wires (centre, offset and bent feeds), and
 *    every case where no side lengths are claimed (end feed, three wires at the feed, a wire to the ground, a branch,
 *    a closed loop). A sloping return wire is measured, never assumed.
 * 2. Ports and lines: positions of sources and line ends from the solved mesh, port spacing (plan and 3D) only between
 *    ports a line or the sources name, line lengths from the line entries (given, or the straight distance the solver
 *    uses for an empty Length), and no array claim from disjoint wires without ports.
 * 3. The page: the box sits right after the readout, comes from the same numeric model the calculation solved, and
 *    prints what the summary holds (nothing about roles it cannot know). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const ROOT = path.join(__dirname, '..');
require(path.join(ROOT, 'engine.js'));
require(path.join(ROOT, 'structgen.js'));
require(path.join(ROOT, 'hexgen.js'));
require(path.join(ROOT, 'efhwgen.js'));
const MM = globalThis.MM;
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
function section(start, end) {
  const i = html.indexOf(start), j = html.indexOf(end, i);
  assert.ok(i >= 0 && j > i, 'section ' + start);
  return html.slice(i, j);
}
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ' got ' + a + ', expected ' + b + ' ± ' + tol);
const W = (x1, y1, z1, x2, y2, z2) => ({ x1, y1, z1, x2, y2, z2, r: 0.001, seg: 0 });
const M = (wires, sources, tls = [], ground = { type: 2, height: 0, eps: 13, sigma: 0.005 }) => ({ freq: 7.1, wires, sources: sources.map(p => (typeof p === 'string' ? { pos: p, phase: 0, mag: 1, ratio: 1 } : Object.assign({ phase: 0, mag: 1, ratio: 1 }, p))), loads: [], tls: tls.map(t => Object.assign({ z0: 50, vf: 1, len: '', rev: false, loss: 0, lossF: 0 }, t)),
  seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 }, ground, material: 1, z0: 50 });
const G = (m, f = 7.1, n) => MM.geometrySummary(m, f, { userWires: n == null ? m.wires.length : n });
const lens = g => g.wires.map(w => [w.id, +w.len.toFixed(6)]);

/* ---------- wires ---------- */
test('every wire: physical 3D length in metres with its ID; the total is of all modelled wires', () => {
  const g = G(M([W(0, 0, 10, 3, 4, 10), W(3, 4, 10, 3, 4, 22), W(3, 4, 22, 5, 5, 24)], ['w1c']));
  assert.deepEqual(lens(g), [['w1', 5], ['w2', 12], ['w3', 3]]);
  near(g.total, 20, 1e-9, 'total');
  assert.equal(g.count, 3);
  assert.deepEqual([g.longest.id, g.shortest.id], ['w2', 'w3']);
});

test('longest / shortest only when unique and there are two or more wires', () => {
  assert.equal(G(M([W(0, -5, 10, 0, 5, 10)], ['w1c'])).longest, null, 'one wire');
  const tie = G(M([W(0, -5, 10, 0, 5, 10), W(2, -5, 10, 2, 5, 10), W(4, -4, 10, 4, 4, 10)], ['w1c']));
  assert.equal(tie.longest, null, 'two wires share the longest length');
  assert.equal(tie.shortest.id, 'w3');
});

test('house wires appended by the numeric model are left out of the wires and the total, and counted apart', () => {
  const m = M([W(0, -5, 10, 0, 5, 10), W(20, 0, 0, 20, 0, 6)], ['w1c']);
  const g = G(m, 7.1, 1);
  assert.deepEqual(lens(g), [['w1', 10]]); near(g.total, 10, 1e-9); assert.equal(g.houseWires, 1);
});

/* ---------- each side of a feed point ---------- */
test('centre-fed dipole: two 5 m sides of w1c', () => {
  const g = G(M([W(0, -5, 10, 0, 5, 10)], ['w1c']));
  assert.equal(g.sides.length, 1);
  const s = g.sides[0];
  assert.equal(s.port, 'w1c'); near(s.a.len, 5, 1e-9); near(s.b.len, 5, 1e-9);
  assert.deepEqual([s.a.wires, s.b.wires], [['w1'], ['w1']]);
  assert.deepEqual(g.ports.map(p => p.spec), ['w1c']); assert.equal(g.layout, null, 'one port: no layout'); assert.deepEqual(g.lines, []);
});

test('a feed where two wires meet at their ends: lengths listed, no sides (either may be a modelled feedline exterior)', () => {
  // the shape of the EFOC29 flat top: 29.7 m and the 12 m coax exterior meeting at the feed w1b
  const g = G(M([W(0, 0, 8, 29.7, 0, 8), W(0, 0, 8, -12, 0, 8)], ['w1b']));
  assert.deepEqual(lens(g), [['w1', 29.7], ['w2', 12]]);
  assert.deepEqual(g.sides, []);
  assert.match(g.noSides[0].why, /where w1 and w2 meet at their ends/);
});

test('the app\'s OCF example: 13.9 m and 27.8 m each side of w2c, through the short centre wire', () => {
  const m = M([W(-13.9, 0, 10, -0.1, 0, 10), W(-0.1, 0, 10, 0.1, 0, 10), W(0.1, 0, 10, 27.8, 0, 10)], ['w2c']);
  const s = G(m).sides[0];
  near(s.a.len, 13.9, 1e-9); near(s.b.len, 27.8, 1e-9);
  assert.deepEqual([s.a.wires, s.b.wires], [['w2', 'w1'], ['w2', 'w3']]);
});

test('bent model: sides follow the connected bends from a short centre wire (inverted V with dropped tips)', () => {
  const m = M([W(0, -0.1, 10, 0, 0.1, 10), W(0, 0.1, 10, 0, 6, 7), W(0, 6, 7, 0, 6, 2), W(0, -0.1, 10, 0, -6, 7), W(0, -6, 7, 0, -6, 2)], ['w1c']);
  const s = G(m).sides[0], arm = 0.1 + Math.hypot(5.9, 3) + 5;
  near(s.a.len, arm, 1e-9); near(s.b.len, arm, 1e-9);
  assert.deepEqual([s.a.wires, s.b.wires], [['w1', 'w4', 'w5'], ['w1', 'w2', 'w3']]);
});

test('4 m feed with a separate sloping return: 8 m and 21 m radiator wires, the return measured, no sides claimed', () => {
  // the feed at 4 m: w1 up to 12 m (8 m), w2 21 m along x, w3 from the feed down to the soil 3 m away (5 m)
  const g = G(M([W(0, 0, 4, 0, 0, 12), W(0, 0, 4, 21, 0, 4), W(0, 0, 4, -3, 0, 0)], ['w1b']));
  assert.deepEqual(lens(g), [['w1', 8], ['w2', 21], ['w3', 5]]);
  near(g.total, 34, 1e-9);
  assert.deepEqual(g.sides, []);
  assert.match(g.noSides[0].why, /3 wires meet at the feed point/);
  assert.ok(!g.wires.some(w => Math.abs(w.len - 13) < 1e-6), 'nothing is 13 m');
  // the return is a separate wire: its length is its own, and it is not added to either radiator wire
  assert.deepEqual([g.longest.id, g.shortest.id], ['w2', 'w3']);
});

test('no sides claimed: end feed, a side that reaches the ground, a branch, a closed loop', () => {
  const why = m => { const g = G(m); assert.deepEqual(g.sides, []); return g.noSides[0].why; };
  assert.match(why(M([W(0, 0, 10, 20, 0, 10)], ['w1b'])), /free wire end/);
  assert.match(why(M([W(0, 0, 0, 0, 0, 10)], ['w1c'])), /reaches the ground/);
  assert.match(why(M([W(0, -5, 10, 0, 5, 10), W(0, 5, 10, 3, 5, 10), W(0, 5, 10, 0, 5, 6)], ['w1c'])), /branches/);
  assert.match(why(M([W(0, 0, 10, 4, 0, 10), W(4, 0, 10, 4, 4, 10), W(4, 4, 10, 0, 4, 10), W(0, 4, 10, 0, 0, 10)], ['w1c'])), /closed loop/);
  // free space: a wire at z = 0 is not on the ground
  assert.equal(G(M([W(0, -5, 0, 0, 5, 0)], ['w1c'], [], { type: 0, height: 0 })).sides.length, 1);
});

/* ---------- ports, lines and layout ---------- */
test('array with a known line and asymmetric element positions: ports, line length from its entry, port spacing', () => {
  // two dipoles: w1 at x = 0, 10 m; w2 at x = 6.2, y = 1.5, 12 m; a 7.5 m line from w1c to w2c; source on w1c
  const m = M([W(0, -5, 10, 0, 5, 10), W(6.2, -3.5, 12, 6.2, 6.5, 12)], ['w1c'], [{ p1: 'w1c', p2: 'w2c', len: '7.5' }]);
  const g = G(m);
  assert.deepEqual(g.ports.map(p => [p.spec, p.roles]), [['w1c', ['source 1', 'TL1 end 1']], ['w2c', ['TL1 end 2']]]);
  const [a, b] = g.ports;
  assert.deepEqual(a.pt.map(v => +v.toFixed(6)), [0, 0, 10]); assert.deepEqual(b.pt.map(v => +v.toFixed(6)), [6.2, 1.5, 12]);
  assert.equal(a.height, 10); assert.equal(b.height, 12);
  assert.equal(g.lines.length, 1);
  const L = g.lines[0];
  assert.deepEqual([L.id, L.p1, L.p2, L.given, L.omitted], ['TL1', 'w1c', 'w2c', true, false]); near(L.len, 7.5, 1e-12, 'line length is the entry');
  assert.ok(g.layout, 'ports on two separate wire groups');
  assert.equal(g.layout.groups, 2);
  const sp = g.layout.spacing;
  assert.equal(sp.length, 1);
  assert.deepEqual([sp[0].a, sp[0].b, sp[0].via], ['w1c', 'w2c', 'TL1']);
  near(sp[0].plan, Math.hypot(6.2, 1.5), 1e-9, 'plan'); near(sp[0].d3, Math.hypot(6.2, 1.5, 2), 1e-9, '3D');
  // the side lengths of both elements, each from its own port
  assert.deepEqual(g.sides.map(s => s.port), ['w1c', 'w2c']);
  near(g.sides[1].a.len, 5, 1e-9); near(g.sides[1].b.len, 5, 1e-9);
});

test('a line with an empty Length: the straight distance between its ports, the length the solver uses, marked as such', () => {
  const m = M([W(0, -5, 10, 0, 5, 10), W(0, -0.05, 1, 0, 0.05, 1)], ['w2c'], [{ p1: 'w1c', p2: 'w2c', len: '' }]);
  const L = G(m).lines[0];
  assert.equal(L.given, false); near(L.len, 9, 1e-9);
});

test('ground height offset: heights include it, plan positions do not move; free space reports z, not a height', () => {
  const m = M([W(0, -5, 10, 0, 5, 10)], ['w1c'], [], { type: 2, height: 1.5, eps: 13, sigma: 0.005 });
  const p = G(m).ports[0];
  near(p.height, 11.5, 1e-9); assert.deepEqual([p.pt[0], p.pt[1]], [0, 0]);
  assert.equal(G(M([W(0, -5, 10, 0, 5, 10)], ['w1c'], [], { type: 0, height: 0 })).ports[0].height, null);
});

test('several sources on separate wires: layout with phases; spacing only between the named ports', () => {
  const m = M([W(0, -5, 10, 0, 5, 10), W(5, -5, 10, 5, 5, 10), W(30, -5, 10, 30, 5, 10)], [{ pos: 'w1c', phase: 0 }, { pos: 'w2c', phase: -90 }]);
  const g = G(m);
  assert.equal(g.layout.groups, 2, 'the parasitic w3 is not an element of any layout');
  assert.deepEqual(g.layout.spacing.map(s => [s.a, s.b, s.via, +s.plan.toFixed(6)]), [['w1c', 'w2c', 'sources 1–2', 5]]);
  assert.deepEqual(g.ports.map(p => p.phase), [0, -90]);
});

test('one source and a disjoint parasitic wire (a Yagi): no layout and no spacing inferred', () => {
  const g = G(M([W(0, -5, 10, 0, 5, 10), W(3, -5.3, 10, 3, 5.3, 10)], ['w1c']));
  assert.equal(g.layout, null); assert.equal(g.ports.length, 1);
});

test('a line the solver leaves out (both ends at the same gap) is marked, with no length', () => {
  const L = G(M([W(0, -5, 10, 0, 5, 10)], ['w1c'], [{ p1: 'w1c', p2: 'w1c', len: '3' }])).lines[0];
  assert.deepEqual([L.omitted, L.len], [true, null]);
});

test('no sources, no lines: wires only; a source on a missing wire is not placed', () => {
  const g = G(M([W(0, -5, 10, 0, 5, 10)], []));
  assert.deepEqual([g.ports.length, g.sides.length, g.lines.length, g.layout], [0, 0, 0, null]);
  const h = G(M([W(0, -5, 10, 0, 5, 10)], ['w4c']));
  assert.equal(h.ports[0].pt, null);
});

/* ---------- examples ---------- */
const app = vm.createContext({ MM, WMStruct: globalThis.WMStruct, rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL, rfGuruEfoc29: globalThis.rfGuruEfoc29, hexbeamFromTable: globalThis.hexbeamFromTable, clone: o => JSON.parse(JSON.stringify(o)), $: () => ({ appendChild() {} }), document: { createElement: () => ({}) } });
vm.runInContext(section('const NF_MODES', '/* ---------------- worker') + section('// G3TXQ dimension table', "$('#exampleSel').onchange"), app);
const EXAMPLES = vm.runInContext('EXAMPLES', app);
const exModel = n => { const i = EXAMPLES.findIndex(e => e.name.startsWith(n)); assert.ok(i >= 0, n); return vm.runInContext('S.model = normalize((ex => ex.build === "hextable" ? hexTableModel(ex.centre, ex.tuned) : ex.maa ? modelFromMAA(ex.maa) : clone(ex))(EXAMPLES[' + i + '])); [numericModel(), S.model.wires.length]', app); };

test('G5RV example: the 9.8 m ladder line from its entry, 31.1 m flat top in two 15.55 m sides of w1c', () => {
  const [m, n] = exModel('G5RV'), g = G(m, m.freq, n);
  near(g.lines[0].len, 9.8, 1e-12); assert.equal(g.lines[0].given, true);
  const s = g.sides.find(x => x.port === 'w1c'); near(s.a.len, 15.55, 1e-9); near(s.b.len, 15.55, 1e-9);
});

test('every example gives a summary without throwing; totals are the sums of the listed wires', () => {
  for (const ex of EXAMPLES) {
    const [m, n] = exModel(ex.name), g = G(m, m.freq, n);
    assert.equal(g.wires.length, n, ex.name);
    near(g.total, g.wires.reduce((a, w) => a + w.len, 0), 1e-9, ex.name);
    for (const s of g.sides) assert.ok(s.a.len > 0 && s.b.len > 0, ex.name);
  }
});

/* ---------- the page ---------- */
const geomHtml = g => { const ctx = { fmt: (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : '–') }; vm.runInNewContext(html.match(/^const esc = .*;$/m)[0] + '\n' + section('function geomHtml', 'function renderReadout'), ctx); return ctx.geomHtml(g); };

test('unrecognized line endpoint text is not rendered as markup', () => {
  const g = G(M([W(0, -5, 10, 0, 5, 10)], ['w1c'], [{ p1: '<wire-label>', p2: 'w1c', len: 4 }]));
  assert.doesNotMatch(geomHtml(g), /<wire-label>/);
  assert.match(geomHtml(g), /&lt;wire-label/);
});
const text = h => h.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

const preset = globalThis.rfGuruEfoc29.feedEndL;
function presetGeometry(edit = () => {}) {
  const model = preset();
  edit(model);
  app.model = model;
  return vm.runInContext('S.model = normalize(model); geometryOf(numericModel(), S.model.freq, S.model.wires.length)', app);
}

test('feed-end L uses preset roles and sums only the solved radiator wires for radiator length', () => {
  const g = presetGeometry(m => {
    m.name = 'Renamed model'; m.comment = 'Wire 3 is the radiator';
    [m.wires[0].r, m.wires[2].r] = [m.wires[2].r, m.wires[0].r];
  });
  assert.deepEqual(Array.from(g.wires, w => w.role), preset.ROLES);
  assert.equal(g.radiatorLength, 29);
  near(g.total, 29 + Math.hypot(12.48, 3), 1e-9);
  const t = text(geomHtml(g));
  assert.match(t, /w1 8\.00 m Vertical radiator/);
  assert.match(t, /w2 21\.00 m Horizontal radiator/);
  assert.match(t, /w3 12\.84 m Counterpoise \(modeled coax shield return\)/);
  assert.match(t, /Modeled radiator length 29\.00 m/);
  assert.match(t, /Total of 3 modelled wires 41\.84 m/);
});

test('wire roles follow matching endpoints through row reordering when the source is remapped', () => {
  const g = presetGeometry(m => {
    m.wires.unshift(m.wires.pop());
    m.sources[0].pos = 'w2b';
  });
  assert.deepEqual(Array.from(g.wires, w => [w.id, w.role, w.orientation]), [
    ['w1', 'return', undefined], ['w2', 'radiator', 'vertical'], ['w3', 'radiator', 'horizontal']
  ]);
  assert.equal(g.radiatorLength, 29);
});

test('preset text and similar lengths do not identify a changed geometry or feed', () => {
  for (const edit of [
    m => { m.wires[2].y2 = '12.48'; m.roles = preset.ROLES; }, // same length, different endpoint
    m => { m.wires[2].y2 = '-12.65'; m.wires[2].r = '3.6'; }, // previous shared geometry
    m => m.wires.unshift(m.wires.pop()), // original source ID now points to the return
    m => { m.sources[0].pos = 'w1e'; },
    m => { m.sources[0].ratio = 1; }
  ]) {
    const g = presetGeometry(edit);
    assert.equal(g.radiatorLength, undefined);
    assert.ok(g.wires.every(w => w.role === undefined));
    assert.doesNotMatch(text(geomHtml(g)), /radiator|counterpoise|shield/i);
  }
});

test('page: the box text for the 4 m feed model lists 8.00, 21.00 and the 5.00 m return by ID, a labelled total, and no sides', () => {
  const t = text(geomHtml(G(M([W(0, 0, 4, 0, 0, 12), W(0, 0, 4, 21, 0, 4), W(0, 0, 4, -3, 0, 0)], ['w1b']))));
  assert.match(t, /w1 8\.00/); assert.match(t, /w2 21\.00/); assert.match(t, /w3 5\.00/);
  assert.match(t, /Total of 3 modelled wires 34\.00 m/);
  assert.match(t, /Longest wire w2 21\.00 m/); assert.match(t, /Shortest wire w3 5\.00 m/);
  assert.match(t, /3 wires meet at the feed point/);
  assert.doesNotMatch(t, /13\.00|arm|radiator|return|shield|antenna total/i);
});

test('page: sides, ports, lines and spacing are labelled with their basis and reference points', () => {
  const m = M([W(0, -5, 10, 0, 5, 10), W(6.2, -3.5, 12, 6.2, 6.5, 12)], ['w1c'], [{ p1: 'w1c', p2: 'w2c', len: '7.5' }]);
  const t = text(geomHtml(G(m)));
  assert.match(t, /Each side of w1c, along the wire 5\.00 \(w1\) · 5\.00 \(w1\) m/);
  assert.match(t, /Each side of w2c, along the wire 5\.00 \(w2\) · 5\.00 \(w2\) m/);
  assert.match(t, /w1c source 1, TL1 end 1 x 0\.00 y 0\.00 h 10\.00/);
  assert.match(t, /w2c TL1 end 2 x 6\.20 y 1\.50 h 12\.00/);
  assert.match(t, /TL1 w1c–w2c 7\.50 m \(Length\)/);
  assert.match(t, /w1c–w2c plan 6\.38 · 3D 6\.69 m/);
  assert.match(t, /between feed points/i);
  const e = text(geomHtml(G(M([W(0, -5, 10, 0, 5, 10), W(0, -0.05, 1, 0, 0.05, 1)], ['w2c'], [{ p1: 'w1c', p2: 'w2c', len: '' }]))));
  assert.match(e, /TL1 w1c–w2c 9\.00 m \(straight between its ports, Length empty\)/);
  assert.doesNotMatch(e, /°|degrees|VF/);
});

test('page: no summary prints the empty state; free space prints z, not h; house wires are named as left out', () => {
  assert.match(text(geomHtml(null)), /Calculate to see the geometry/);
  const f = text(geomHtml(G(M([W(0, -5, 10, 0, 5, 10)], ['w1c'], [], { type: 0, height: 0 }))));
  assert.match(f, /w1c source 1 x 0\.00 y 0\.00 z 10\.00/);
  const h = text(geomHtml(G(M([W(0, -5, 10, 0, 5, 10), W(20, 0, 0, 20, 0, 6)], ['w1c']), 7.1, 1)));
  assert.match(h, /1 house wire not included/);
});

test('page: the box sits right after the readout, is hidden in the embed, and is built from the solved numeric model', () => {
  assert.match(html, /<\/section>\n  <section class="geomsum" id="geomSum" aria-label="Geometry of the calculated model">/);
  const calc = section('async function calculate(', 'function showWarnings');
  assert.match(calc, /geom = geometryOf\(model, f, source\.wires\.length\);/);
  assert.match(calc, /z\.geom = geom;/); assert.match(calc, /r\.geom = geom;/);
  assert.match(section('function geometryOf', '\n}\n'), /MM\.geometrySummary\(model, f, \{ userWires \}\)/);
  // stale with the readout; drawn by renderReadout from S.last
  assert.match(section('function setStatus', 'function swrClass'), /#geomSum/);
  assert.match(section('function renderReadout', '/* ---------------- tables'), /\$\('#geomSum'\)\.innerHTML = geomHtml\(r && r\.geom\)/);
});

test('page: several feed points without sides are grouped by reason on one line', () => {
  const v = x => W(x, 0, 0, x, 0, 10), m = M([v(0), v(10), v(20)], [{ pos: 'w1b', phase: 0 }, { pos: 'w2b', phase: -90 }, { pos: 'w3b', phase: -180 }]);
  const g = G(m), t = text(geomHtml(g));
  assert.deepEqual(g.noSides.map(s => s.short), ['feed point on the ground', 'feed point on the ground', 'feed point on the ground']);
  assert.match(t, /No side lengths for w1b, w2b, w3b \(feed point on the ground\)\./);
  assert.match(t, /w2b source 2 x 10\.00 y 0\.00 h 0\.00 · phase -90°/);
  assert.equal((t.match(/No side lengths/g) || []).length, 1);
});
