/* The junction opt-in (engine.js buildMesh: model.junctions === 'explicit'; topology.js reports it as mode 'explicit').
 * Run from the repository root:  node --test tests/
 * Legacy rule (the default, unchanged): mesh nodes in the same 10 µm cell are one node, whoever they belong to.
 * Explicit rule: only wire ends share nodes. A mesh node inside a wire never joins another wire.
 * 1. Closed: a T made of three wire ends is joined under both rules, and solved to the last bit the same.
 * 2. Open: a gap, however small, stays open; the T on an unbroken wire is open at every segment count.
 * 3. No auto-weld: crossing wires with coinciding mesh nodes are not joined.
 * 4. Refinement: the graph and its signature do not change with the segment count or the frequency.
 * 5. The opt-in only ever removes mesh-made joints: every model without one has the very same mesh under both rules.
 * 6. MM.solvedMesh(model, f) is the mesh solve() uses (boom correction and coarser long wires included). */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const ROOT = path.join(__dirname, '..');
require(path.join(ROOT, 'engine.js'));
require(path.join(ROOT, 'topology.js'));
const { MM, SWTopology: T } = globalThis;

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ' got ' + a + ', expected ' + b + ' ± ' + tol);
const w = (x1, y1, z1, x2, y2, z2, seg = 0, r = 0.001) => ({ x1, y1, z1, x2, y2, z2, r, seg });
const FREE = { type: 0, height: 0 };
const M = (wires, sources = ['w1c'], extra = {}) => Object.assign({ wires, ground: FREE, sources: sources.map(pos => ({ pos, phase: 0, mag: 1, ratio: 1 })), loads: [], tls: [], material: 0,
  seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 } }, extra);
const EX = { junctions: 'explicit' };
const tee = (n, extra) => M([w(-7, 0, 0, -5, 0, 0, 4), w(-5, 0, 0, 5, 0, 0, n), w(0, 0, 0, 1, 2, 3, 12)], ['w1c'], extra);
const teeSplit = (n, extra) => M([w(-7, 0, 0, -5, 0, 0, 4), w(-5, 0, 0, 0, 0, 0, n), w(0, 0, 0, 1, 2, 3, 12), w(0, 0, 0, 5, 0, 0, n)], ['w1c'], extra);
const cross = (n1, n2, extra) => M([w(-5, 0, 0, 5, 0, 0, n1), w(0, -4, 0, 0, 4, 0, n2)], ['w2c'], extra);
const F = 14.175;
const shape = mesh => ({ nodes: mesh.nodes.map(n => [n.p, n.inc, n.ground]), segs: mesh.segs.map(s => [s.n0, s.n1, s.len, s.dir, s.a, s.wire]), bases: mesh.bases, wireSegs: mesh.wireSegs });
const maxDegree = mesh => Math.max(...mesh.nodes.map(n => n.inc.length));
const Z = (m, f = F) => { const s = MM.solve(m, f).sources[0]; return [s.R, s.X]; };

/* ---------- 1. closed ---------- */
test('closed: a T of three wire ends is joined under both rules and solved bit for bit the same', () => {
  for (const n of [10, 11, 21]) {
    const a = MM.buildMesh(teeSplit(n), F), b = MM.buildMesh(teeSplit(n, EX), F);
    assert.deepEqual(shape(b), shape(a), n + ' segments');
    assert.equal(b.nodes.filter(nd => nd.inc.length === 3).length, 1);
    assert.deepEqual(Z(teeSplit(n, EX)), Z(teeSplit(n)), n + ' segments: R, X');
    const rep = T.analyze(teeSplit(n, EX), F);
    assert.equal(rep.mode, 'explicit');
    assert.deepEqual(rep.warnings, []); assert.deepEqual(rep.advisories, []);
    assert.deepEqual(rep.junctions.map(j => [j.id, j.degree, j.kind]), [['w1e+w2b', 2, 'ends'], ['w2e+w3b+w4b', 3, 'ends']]);
    assert.equal(rep.signature, T.signature(teeSplit(n), F), 'the same graph under both rules');
  }
  near(Z(teeSplit(10, EX))[0], 708.8276, 1e-3); near(Z(teeSplit(10, EX))[1], -2563.1546, 1e-3);
});

/* ---------- 2. open ---------- */
test('open: the T on an unbroken wire is open at every segment count, where the legacy rule flips', () => {
  const legacy = [20, 21, 22, 40, 41].map(n => maxDegree(MM.buildMesh(tee(n), F)));
  assert.deepEqual(legacy, [3, 2, 3, 3, 2], 'legacy: joined for even counts');
  for (const n of [20, 21, 22, 40, 41]) {
    const mesh = MM.buildMesh(tee(n, EX), F);
    assert.equal(maxDegree(mesh), 2, n + ' segments: no node joins three segments');
    // the branch foot and the mesh node of the main wire under it are two nodes at one point
    const at0 = mesh.nodes.filter(nd => nd.p.every(v => Math.abs(v) < 1e-9));
    assert.deepEqual(at0.map(nd => nd.inc.length).sort(), n % 2 ? [1] : [1, 2], n + ' segments');
    const rep = T.ofMesh(tee(n, EX), mesh);
    assert.equal(rep.mode, 'explicit');
    assert.deepEqual(rep.warnings, [], 'open by the rule the model asked for: an advisory, not a warning');
    assert.deepEqual(rep.advisories.map(x => [x.code, x.ends, x.wires]), [['open-tee', ['w3b'], ['w2', 'w3']]]);
    assert.equal(rep.advisories[0].text, 'w3b lies on w2, 5 m from w2b, and is not connected: junctions are at wire ends only. Split w2 at that point to connect it.');
    assert.ok(rep.openEnds.some(o => o.end === 'w3b'));
    assert.ok(rep.junctions.every(j => j.kind === 'ends'));
  }
  // with 21 segments neither rule has a mesh node there: the very same mesh, the very same answer
  assert.deepEqual(shape(MM.buildMesh(tee(21, EX), F)), shape(MM.buildMesh(tee(21), F)));
  assert.deepEqual(Z(tee(21, EX)), Z(tee(21)));
  // and no parity flip: 20, 21 and 22 segments agree within the normal drift of a finer mesh (legacy: 45 Ω apart)
  const x = [20, 21, 22].map(n => Z(tee(n, EX))[1]), xl = [20, 21, 22].map(n => Z(tee(n))[1]);
  assert.ok(Math.max(...x) - Math.min(...x) < 1.5, 'explicit X: ' + x.map(v => v.toFixed(2)).join(', '));
  assert.ok(Math.max(...xl) - Math.min(...xl) > 40, 'legacy X: ' + xl.map(v => v.toFixed(2)).join(', '));
  near(x[1], -2517.79, 0.01);
});

test('open: an intentional gap stays open under both rules, and a 50 µm slip between wire ends is still a warning', () => {
  const gap = (g, extra) => M([w(-5, 0, 0, 0, 0, 0), w(g, 0, 0, 5, 0, 0)], ['w1c'], extra);
  for (const g of [5e-5, 0.001, 0.02]) for (const extra of [{}, EX]) {
    const mesh = MM.buildMesh(gap(g, extra), F);
    assert.equal(maxDegree(mesh), 2, g + ' m: never joined');
    assert.deepEqual(T.ofMesh(gap(g, extra), mesh).openEnds.map(o => o.end), ['w1b', 'w1e', 'w2b', 'w2e']);
    assert.deepEqual(shape(mesh), shape(MM.buildMesh(gap(g), F)), 'the same mesh under both rules');
  }
  assert.deepEqual(T.analyze(gap(5e-5, EX), F).warnings.map(x => x.code), ['near-miss']);
  assert.deepEqual(T.analyze(gap(0.02, EX), F).warnings.concat(T.analyze(gap(0.02, EX), F).advisories), []);
  // wire ends within the 10 µm grid are one node under both rules
  for (const extra of [{}, EX]) assert.deepEqual(T.analyze(gap(4e-6, extra), F).junctions.map(j => j.id), ['w1e+w2b']);
});

/* ---------- 3. no auto-weld ---------- */
test('no auto-weld: crossing wires with a mesh node of each on the crossing are joined by the legacy rule only', () => {
  const legacy = MM.buildMesh(cross(10, 8), F), explicit = MM.buildMesh(cross(10, 8, EX), F);
  assert.equal(maxDegree(legacy), 4); assert.equal(maxDegree(explicit), 2);
  assert.equal(explicit.nodes.length, legacy.nodes.length + 1, 'one more node: the crossing is two nodes');
  assert.equal(explicit.bases.length, legacy.bases.length - 1);
  const rep = T.ofMesh(cross(10, 8, EX), explicit);
  assert.deepEqual(rep.warnings, []);
  assert.deepEqual(rep.advisories.map(x => [x.code, x.wires]), [['open-crossing', ['w1', 'w2']]]);
  assert.equal(rep.advisories[0].text, 'w1 and w2 cross at x 0, y 0, z 0 and are not connected: junctions are at wire ends only. To connect them, split both wires at the crossing.');
  assert.ok(rep.junctions.length === 0 && rep.openEnds.length === 4);
  // the explicit graph is the legacy graph of a segmentation without the weld
  assert.equal(rep.signature, T.signature(cross(11, 8), F));
  assert.notEqual(rep.signature, T.signature(cross(10, 8), F));
  assert.deepEqual(Z(cross(11, 8, EX)), Z(cross(11, 8)), 'no weld to remove: the same answer');
  const zl = Z(cross(10, 8)), ze = Z(cross(10, 8, EX));
  assert.ok(Math.hypot(zl[0] - ze[0], zl[1] - ze[1]) > 1, 'joined and open are different antennas: ' + zl + ' / ' + ze);
});

test('no auto-weld: a wire end is not joined to a mesh node inside another wire, whichever wire comes first', () => {
  for (const order of [[0, 1, 2], [2, 0, 1], [1, 2, 0]]) {
    const base = tee(20), wires = order.map(i => base.wires[i]), src = 'w' + (order.indexOf(0) + 1) + 'c';
    assert.equal(maxDegree(MM.buildMesh(M(wires, [src]), F)), 3, 'legacy joins it');
    assert.equal(maxDegree(MM.buildMesh(M(wires, [src], EX), F)), 2, 'explicit does not, wire order ' + order);
  }
});

/* ---------- 4. refinement ---------- */
test('refinement: under the explicit rule the signature is one value from 4 to 80 segments and from 3.5 to 50 MHz', () => {
  for (const model of [n => tee(n, EX), n => cross(n, 8, EX), n => teeSplit(n, EX)]) {
    const sigs = new Set();
    for (const n of [4, 5, 10, 11, 20, 21, 22, 40, 41, 80, 0, -1]) sigs.add(T.signature(model(n), F));
    for (const f of [3.5, 7.1, 21.2, 28.5, 50.2]) sigs.add(T.signature(model(0), f));
    assert.equal(sigs.size, 1);
    assert.equal(T.across(model(0), [3.5, 7.1, 14.175, 21.2, 28.5, 50.2]).same, true);
  }
  // the legacy rule on the same models: more than one graph
  const legacy = new Set([4, 5, 10, 11, 20, 21].map(n => T.signature(tee(n), F)));
  assert.equal(legacy.size, 2);
  // impedance under refinement: the ordinary drift of a finer mesh and no parity jump. Neighbouring counts agree
  // within 1.5 Ω from 20 segments on (5 Ω at 10/11), on a 2.5 kΩ reactance; the legacy rule jumps 39 to 46 Ω at each step.
  const X = extra => Object.fromEntries([10, 11, 20, 21, 22, 40, 41].map(n => [n, Z(tee(n, extra))[1]]));
  const x = X(EX), xl = X(), show = o => Object.entries(o).map(([n, v]) => n + ': ' + v.toFixed(2)).join(', ');
  for (const [a, b, tol] of [[10, 11, 5], [20, 21, 1.5], [21, 22, 1.5], [40, 41, 1.5]]) {
    assert.ok(Math.abs(x[a] - x[b]) < tol, 'explicit ' + show(x));
    assert.ok(Math.abs(xl[a] - xl[b]) > 35, 'legacy ' + show(xl));
  }
  assert.ok(Math.max(...Object.values(x)) - Math.min(...Object.values(x)) < 12, 'explicit spread ' + show(x));
});

test('refinement, at random: 400 lattice models with tees, crossings and wires on the ground keep one graph on three bands under the explicit rule', () => {
  // a fixed sequence, so the same models every run; points on a coarse lattice, so ends, tees and crossings are common
  let seed = 12345;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296, pick = a => a[Math.floor(rnd() * a.length)];
  const P = () => [pick([-2, -1, 0, 1, 2]), pick([-1, 0, 1]), pick([0, 0, 1, 2, 3])];
  const freqs = [7.1, 14.2, 21.3];
  let reports = 0, legacyChanges = 0, legacyMeshJoints = 0;
  for (let it = 0; it < 400; it++) {
    const wires = [], nw = 2 + Math.floor(rnd() * 5);
    while (wires.length < nw) { const a = P(), b = P(); if (a.join() !== b.join()) wires.push(w(a[0], a[1], a[2], b[0], b[1], b[2], pick([0, 0, -1, 4, 6, 7, 10]), pick([0.0005, 0.001, 0.01]))); }
    const model = M(wires, ['w1c'], { ground: pick([FREE, { type: 1, height: 0 }, { type: 2, height: pick([0, 0.5]), eps: 13, sigma: 0.005 }]) });
    const at = ' ' + JSON.stringify(wires) + ' ' + JSON.stringify(model.ground);
    const legacy = T.analyze(model, freqs[0], { freqs }), ex = T.analyze(Object.assign({}, model, EX), freqs[0], { freqs });
    reports++;
    // explicit: one graph on every band, nothing made by a mesh node, no mesh warning
    assert.equal(ex.stable, true, 'explicit' + at);
    assert.equal(new Set(ex.frequencies.map(x => x.signature)).size, 1, 'explicit' + at);
    assert.ok(ex.junctions.every(j => j.kind === 'ends' || j.kind === 'ground'), 'explicit' + at);
    assert.ok(!ex.warnings.some(x => /^mesh-|^frequency-/.test(x.code)), 'explicit' + at);
    // the explicit graph never has a joint the legacy graph lacks: its joined wire-end groups are parts of legacy's
    const groups = rep => rep.canonical.split('\n').slice(1).map(l => l.split('|')[1].split('+').filter(t => !t.endsWith('*')));
    const lg = groups(legacy);
    for (const g of groups(ex)) assert.ok(g.length < 2 || lg.some(l => g.every(t => l.includes(t))), 'explicit joins ' + g.join('+') + at);
    // legacy: every joint made by the mesh is named in a warning, and a graph that changes with the band is said
    if (!legacy.stable) { legacyChanges++; assert.equal(legacy.warnings[0].code, 'frequency-dependent', 'legacy' + at); }
    for (const j of legacy.junctions) if (j.kind === 'mesh') { legacyMeshJoints++; assert.ok(legacy.warnings.some(x => /^mesh-/.test(x.code) && x.connected), 'legacy ' + j.id + at); }
    assert.equal(legacy.signature, T.hash(legacy.canonical));
  }
  assert.equal(reports, 400);
  assert.ok(legacyChanges >= 5 && legacyMeshJoints >= 10, 'the sample holds mesh-dependent models: ' + legacyChanges + ' change with the band, ' + legacyMeshJoints + ' mesh-made joints');
});

/* ---------- 5. the opt-in only removes mesh-made joints ---------- */
test('any other value of junctions is the legacy rule, and a model without mesh-made joints has one mesh under both rules', () => {
  for (const v of [undefined, null, '', 'legacy', 'EXPLICIT', true, 1]) {
    assert.deepEqual(shape(MM.buildMesh(tee(20, { junctions: v }), F)), shape(MM.buildMesh(tee(20), F)), String(v));
    assert.equal(T.analyze(tee(20, { junctions: v }), F).mode, 'legacy');
  }
  // a small ground-mounted model with junctions of wire ends, a ground contact and a wire on the ground
  const g = { type: 2, height: 0, eps: 13, sigma: 0.005 };
  const m = extra => M([w(0, 0, 0, 0, 0, 5), w(0, 0, 5, 4, 0, 5), w(0, 0, 5, 0, 4, 5), w(0, 4, 5, 0, 8, 6), w(0, 0, 0, 6, 0, 0)], ['w1b'], Object.assign({ ground: g }, extra));
  assert.deepEqual(shape(MM.buildMesh(m(EX), 7.1)), shape(MM.buildMesh(m(), 7.1)));
  assert.equal(T.analyze(m(EX), 7.1).canonical, T.analyze(m(), 7.1).canonical);
});

/* ---------- 6. the mesh of a solve, without the solve ---------- */
test('MM.solvedMesh is the mesh solve() uses: boom correction and coarser long passive wires included', () => {
  assert.equal(typeof MM.solvedMesh, 'function');
  // three-element Yagi on 2 m with a bonded boom: the elements are solved shorter than drawn
  const yagi = M([w(0, -0.51, 0, 0, 0.51, 0), w(0.4, -0.49, 0, 0.4, 0.49, 0), w(0.8, -0.46, 0, 0.8, 0.46, 0)], ['w2c'], { boom: { d: 25, mount: 'bonded', axis: 'x' } });
  const solved = MM.solve(yagi, 144.3).mesh, mesh = MM.solvedMesh(yagi, 144.3);
  assert.deepEqual(shape(mesh), shape(solved));
  assert.notDeepEqual(shape(mesh).nodes, shape(MM.buildMesh(yagi, 144.3)).nodes, 'not the uncorrected mesh');
  assert.deepEqual(T.analyze(yagi, 144.3), T.ofMesh(yagi, solved));
  // over 2500 unknowns: the long passive wire is cut coarser, as in the solve
  const big = M([w(0, -2.6, 10, 0, 2.6, 10), w(5, 0, 0.5, 5, 800, 0.5)], ['w1c']);
  assert.ok(MM.buildMesh(big, 28.5).bases.length > 2500);
  const fit = MM.solvedMesh(big, 28.5);
  assert.ok(fit.bases.length <= 2500 && fit.wireSegs[1].length < MM.buildMesh(big, 28.5).wireSegs[1].length);
  assert.ok(fit.warnings.some(x => /To stay within 2500 unknowns/.test(x)));
  assert.equal(T.analyze(big, 28.5).signature, T.ofMesh(big, fit).signature);
});

/* The solver cuts long passive wires coarser when a model has more than 2500 unknowns, rebuilding the mesh once per
 * wire it tries. The report repeats that only within a bound on the extra mesh work (it runs on the page's main thread
 * and in the hosted validation): beyond it, the report is for the mesh before that cut, and says so. */
test('the mesh of an over-size model is fitted within a work bound; beyond it the report is marked approximate', () => {
  const big = M([w(0, -2.6, 10, 0, 2.6, 10), w(5, 0, 0.5, 5, 800, 0.5)], ['w1c']);
  const plain = MM.buildMesh(big, 28.5), fitted = MM.solvedMesh(big, 28.5);
  assert.ok(plain.bases.length > 2500 && fitted.bases.length <= 2500);
  assert.ok(!('unfitted' in fitted));
  // no allowance: the mesh as first built, flagged
  const none = { left: 0 }, raw = MM.solvedMesh(big, 28.5, none);
  assert.equal(raw.unfitted, true); assert.deepEqual(shape(raw), shape(plain));
  // an allowance: used up by the extra mesh, counted in segments
  const some = { left: 50000 }, ok = MM.solvedMesh(big, 28.5, some);
  assert.deepEqual(shape(ok), shape(fitted)); assert.ok(!('unfitted' in ok));
  assert.equal(some.left, 50000 - plain.segs.length, 'one extra mesh, charged at the size of the one before it');
  // solve() itself has no bound: the very same mesh as before
  assert.deepEqual(shape(MM.solve(M([w(0, -2.6, 10, 0, 2.6, 10), w(5, 0, 0.5, 5, 800, 0.5)], ['w1c']), 28.5).mesh), shape(fitted));

  const rep = T.analyze(big, 28.5);
  assert.equal(rep.approximate, false); assert.equal(rep.signature, T.ofMesh(big, fitted).signature);
  const cut = T.analyze(big, 28.5, { fitWork: 0 });
  assert.equal(cut.approximate, true);
  assert.equal(cut.signature, rep.signature, 'wire ends are joined the same way before and after the cut');
  assert.match(T.APPROXIMATE, /more than 2500 unknowns/);
  assert.equal(T.analyze(tee(20), F).approximate, false);
  // many long passive wires: the default bound stops the search after a few extra meshes instead of one per wire
  const many = M([w(0, -2.6, 10, 0, 2.6, 10)].concat(Array.from({ length: 60 }, (_, i) => w(5 + i, 0, 0.5, 5 + i, 300, 0.5))), ['w1c']);
  const budget = { left: T.FIT_WORK }, t0 = process.hrtime.bigint();
  const m = MM.solvedMesh(many, 28.5, budget), ms = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.equal(m.unfitted, true); assert.ok(budget.left <= 0);
  assert.ok(ms < 1500, 'bounded: ' + ms.toFixed(0) + ' ms');
  const r = T.analyze(many, 28.5);
  assert.equal(r.approximate, true); assert.equal(r.counts.junctions, 0); assert.equal(r.counts.openEnds, 122);
});
