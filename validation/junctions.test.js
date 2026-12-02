// Junction report: which wire ends and mesh nodes the solver joined, read from the mesh it solved (MM.junctions),
// the worker's packed result that carries it, and the closed box on the Calculate tab that shows it.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
require('../engine.js');
require('../structgen.js');

const W = (x1, y1, z1, x2, y2, z2, seg = -1, r = 0.001) => ({ x1, y1, z1, x2, y2, z2, r, seg });
const model = (wires, extra = {}) => Object.assign({ wires, sources: [{ pos: 'w1c' }], loads: [], ground: { type: 0 } }, extra);
function report(m, f = 14.15) {
  const res = MM.solve(m, f);
  return { res, j: MM.junctions(res.mesh, m) };
}
const joints = j => j.joints.map(x => [x.kind, x.ends.join('+'), x.on.join('+')]);
const codes = j => j.notes.map(n => n.code);

test('chained straight wires: joined at their ends, open at the two outer ends, nothing to check', () => {
  const { j } = report(model([W(0, -6, 10, 0, -2, 10), W(0, -2, 10, 0, 2, 10), W(0, 2, 10, 0, 6, 10)], { sources: [{ pos: 'w2c' }] }));
  assert.deepEqual(joints(j), [['ends', 'w1e+w2b', ''], ['ends', 'w2e+w3b', '']]);
  assert.deepEqual(j.joints.map(x => [x.n, x.at]), [[2, [0, -2, 10]], [2, [0, 2, 10]]]);
  assert.deepEqual(j.open, ['w1b', 'w3e']);
  assert.deepEqual(j.notes, []);
  assert.deepEqual(j.skipped, []);
  assert.equal(j.counts.joints, 2);
  assert.equal(j.counts.open, 2);
  assert.equal(j.f, 14.15);
  assert.equal(j.ground, false);
});

test('a T at a quarter span: joined by a mesh node at 8 segments, open at 6, and the solve changes with it', () => {
  const tee = seg => model([W(0, -5, 10, 0, 5, 10, seg), W(0, -2.5, 10, 0, -2.5, 8, 4)]);
  const a = report(tee(8)), b = report(tee(6));
  assert.deepEqual(joints(a.j), [['mesh', 'w2b', 'w1']]);
  assert.deepEqual(a.j.joints[0].at, [0, -2.5, 10]);
  assert.deepEqual(a.j.open, ['w1b', 'w1e', 'w2e']);
  assert.deepEqual(codes(a.j), ['mesh']);
  assert.equal(a.j.notes[0].text, 'w2b is joined to w1 at x 0, y -2.5, z 10 only through a mesh node inside w1 (w1: 8 segments at 14.15 MHz). ' +
    'Another segment count or frequency can leave it open. To keep the junction at every segmentation, split w1 at that point.');
  assert.deepEqual(joints(b.j), []);
  assert.deepEqual(b.j.open, ['w1b', 'w1e', 'w2b', 'w2e']);
  assert.deepEqual(codes(b.j), ['unjoined']);
  assert.equal(b.j.notes[0].text, 'w2b lies on w1 at x 0, y -2.5, z 10, 2.5 m from w1b, but is not joined: w1 has no mesh node there at this segmentation ' +
    '(w1: 6 segments at 14.15 MHz). Split w1 at that point to join them; if they should not touch, move w2b off w1.');
  // two different antennas, not a reporting detail
  assert.ok(a.res.N > b.res.N);
  assert.ok(Math.abs(a.res.sources[0].X - b.res.sources[0].X) > 10);
});

test('a T on the centre node of a centre-fed wire is joined at every segment count', () => {
  for (const seg of [7, 8, 9, 0, -1]) {
    const { j } = report(model([W(0, -5, 10, 0, 5, 10, seg), W(0, 0, 10, 0, 0, 8, 4)]));
    assert.deepEqual(joints(j), [['centre', 'w2b', 'w1']], 'Seg ' + seg);
    assert.deepEqual(j.notes, [], 'Seg ' + seg);
  }
});

test('crossing wires: joined only when both have a node at the crossing, otherwise a crossing without a junction', () => {
  const cross = s2 => model([W(-5, 0, 10, 5, 0, 10, 10), W(0, -5, 10, 0, 5, 10, s2)]);
  const a = report(cross(10)).j, b = report(cross(9)).j;
  assert.deepEqual(joints(a), [['mesh', '', 'w1+w2']]);
  assert.deepEqual(codes(a), ['mesh']);
  assert.equal(a.notes[0].text, 'w1 and w2 cross at x 0, y 0, z 10 and are joined only through a mesh node inside w2 (w2: 10 segments at 14.15 MHz). ' +
    'Another segment count or frequency can leave them apart. To keep the junction at every segmentation, split w2 at that point; if they should not touch, move one of them.');
  assert.deepEqual(joints(b), []);
  assert.deepEqual(codes(b), ['unjoined']);
  assert.equal(b.notes[0].text, 'w1 and w2 cross at x 0, y 0, z 10 without a junction: they have no common mesh node there at this segmentation ' +
    '(w1: 10, w2: 9 segments at 14.15 MHz). Split both at the crossing to join them; an insulated crossing needs no change.');
});

test('wire ends micrometres apart join only inside one 10 µm grid cell, as the solver does', () => {
  const pair = (ya, yb) => report(model([W(0, -5, 10, 0, ya, 10, 10), W(0, yb, 10, 0, 5, 10, 10)])).j;
  const same = pair(0.000011, 0.000014), apart = pair(0.000004, 0.000012);
  assert.deepEqual(joints(same), [['ends', 'w1e+w2b', '']]);
  assert.deepEqual(same.notes, []);
  assert.deepEqual(joints(apart), []);
  assert.deepEqual(codes(apart), ['near']);
  assert.equal(apart.notes[0].text, 'w1e and w2b are 0.008 mm apart and not joined: the solver joins points only where their coordinates round to the same 0.01 mm. ' +
    'If they should connect, give them the same coordinates; an intended gap needs no change.');
});

test('near misses closer than the two radii together (at least 1 mm): ends, an end beside a wire, two wires passing', () => {
  const ends = report(model([W(0, -5, 10, 0, -0.0004, 10), W(0, 0.0004, 10, 0, 5, 10)])).j;
  assert.deepEqual(codes(ends), ['near']);
  assert.equal(ends.notes[0].short, 'w1e – w2b, 0.80 mm apart');
  const beside = report(model([W(0, -5, 10, 0, 5, 10, 8), W(0.0005, -2.5, 10, 2, -2.5, 10, 4)])).j;
  assert.deepEqual(codes(beside), ['near']);
  assert.equal(beside.notes[0].text, 'w2b is 0.50 mm from w1 (at x 0.0005, y -2.5, z 10, 2.5 m from w1b) and not joined. ' +
    'If it should connect, move it onto w1 and split w1 there; an intended gap needs no change.');
  const pass = report(model([W(-5, 0, 10, 5, 0, 10, 10), W(0, -5, 10.0004, 0, 5, 10.0004, 10)])).j;
  assert.deepEqual(codes(pass), ['near']);
  assert.equal(pass.notes[0].text, 'w1 and w2 pass 0.40 mm apart at x 0, y 0, z 10.0002 without a junction. ' +
    'If they should connect, let them cross exactly and split both there; an intended gap needs no change.');
  // wider than the radii together: taken as meant, nothing to check
  assert.deepEqual(report(model([W(0, -5, 10, 0, -0.0025, 10), W(0, 0.0025, 10, 0, 5, 10)])).j.notes, []);
  // thin wires still flag a slip of less than a millimetre, but not more
  const thin = gap => report(model([W(0, -5, 10, 0, -gap / 2, 10, -1, 0.0001), W(0, gap / 2, 10, 0, 5, 10, -1, 0.0001)])).j;
  assert.deepEqual(codes(thin(0.0008)), ['near']);
  assert.deepEqual(codes(thin(0.0015)), []);
});

test('a near miss at a junction names every wire end joined there, once', () => {
  // three ends joined at a hub and a fourth end 0.05 mm above it, the shape of a base hub with one element slipped
  const hub = report(model([W(-5, 0, 10, 0, 0, 10), W(0, 0, 10, 0, 5, 10), W(0, 0, 10, 5, 0, 10), W(0, 0, 10.00005, 0, 0, 12.5)])).j;
  assert.deepEqual(joints(hub), [['ends', 'w1e+w2b+w3b', '']]);
  assert.deepEqual(hub.open, ['w1b', 'w2e', 'w3e', 'w4b', 'w4e']);
  assert.deepEqual(codes(hub), ['near']);
  assert.equal(hub.notes[0].text, 'w1e+w2b+w3b and w4b are 0.050 mm apart and not joined: the solver joins points only where their coordinates round to the same 0.01 mm. ' +
    'If they should connect, give them the same coordinates; an intended gap needs no change.');
  assert.equal(hub.notes[0].short, 'w1e+w2b+w3b – w4b, 0.050 mm apart');
  // two ends joined beside a wire, and two ends joined on a wire without a node there
  const two = (seg, x) => report(model([W(0, -5, 10, 0, 5, 10, seg), W(x, -2.5, 10, 2, -2.5, 10, 4), W(x, -2.5, 10, x, -2.5, 12, 4)])).j;
  const beside = two(8, 0.0005), on = two(6, 0);
  assert.deepEqual(codes(beside), ['near']);
  assert.equal(beside.notes[0].text, 'w2b+w3b are 0.50 mm from w1 (at x 0.0005, y -2.5, z 10, 2.5 m from w1b) and not joined. ' +
    'If they should connect, move them onto w1 and split w1 there; an intended gap needs no change.');
  assert.equal(beside.notes[0].short, 'w2b+w3b – w1, 0.50 mm apart');
  assert.deepEqual(codes(on), ['unjoined']);
  assert.equal(on.notes[0].text, 'w2b+w3b lie on w1 at x 0, y -2.5, z 10, 2.5 m from w1b, but are not joined: w1 has no mesh node there at this segmentation (w1: 6 segments at 14.15 MHz). ' +
    'Split w1 at that point to join them; if they should not touch, move them off w1.');
  assert.equal(on.notes[0].short, 'w2b+w3b on w1, not joined');
});

test('an end is named only where it is the closest point: a wire that runs on past another crosses or passes it', () => {
  // a thick boom (20 mm radius) running 15 mm past an element crosses it; its end is not on the element
  const boom = dy => report(model([W(0, 0, 9, 0, 0, 11, -1, 0.004), W(0.015, dy, 10, -3, dy, 10, -1, 0.02)])).j;
  const cross = boom(0), pass = boom(0.005);
  assert.deepEqual(codes(cross), ['unjoined']);
  assert.match(cross.notes[0].text, /^w1 and w2 cross at x 0, y 0, z 10 without a junction: they have no common mesh node there at this segmentation \(w1: \d+, w2: \d+ segments at 14\.15 MHz\)\. /);
  assert.equal(cross.notes[0].short, 'w1 × w2, not joined');
  assert.deepEqual(codes(pass), ['near']);
  assert.equal(pass.notes[0].short, 'w1 – w2, 5.00 mm apart');
  // an end 0.3 mm past a wire and 0.4 mm above it: the distance given is that of the end itself
  const over = report(model([W(0, -5, 10, 0, 5, 10, 8), W(2, -2.5, 10.0004, -0.0003, -2.5, 10.0004, 4)])).j;
  assert.deepEqual(codes(over), ['near']);
  assert.equal(over.notes[0].text, 'w2e is 0.50 mm from w1 (at x -0.0003, y -2.5, z 10.0004, 2.5 m from w1b) and not joined. ' +
    'If it should connect, move it onto w1 and split w1 there; an intended gap needs no change.');
});

test('notes on pairs of wires come in the order of the wire numbers, not the order they were found in', () => {
  // a boom along x crossing four elements, numbered out of order along it; seg 7 puts no boom node on them
  const els = [3, 0, 2, 1].map(x => W(x, 0, 9.5, x, 0, 10.5));
  const j = report(model(els.concat([W(-1, 0, 10, 4, 0, 10, 7)]))).j;
  assert.deepEqual(j.notes.map(n => n.short), ['w1 × w5, not joined', 'w2 × w5, not joined', 'w3 × w5, not joined', 'w4 × w5, not joined']);
  assert.deepEqual(Object.keys(j.notes[0]), ['code', 'text', 'short']);
});

test('ends joined through a short wire between them, such as a feed gap, are not a near miss', () => {
  const gap = report(model([W(0, -5, 10, 0, -0.0005, 10), W(0, -0.0005, 10, 0, 0.0005, 10), W(0, 0.0005, 10, 0, 5, 10)], { sources: [{ pos: 'w2c' }] })).j;
  assert.deepEqual(joints(gap), [['ends', 'w1e+w2b', ''], ['ends', 'w2e+w3b', '']]);
  assert.deepEqual(gap.notes, []);
  // the same for an end joined to a wire through a short wire
  const tee = report(model([W(0, -5, 10, 0, 5, 10, 8), W(0, -2.5, 10, 0.0008, -2.5, 10), W(0.0008, -2.5, 10, 2, -2.5, 10, 4)])).j;
  assert.deepEqual(joints(tee), [['mesh', 'w2b', 'w1'], ['ends', 'w2e+w3b', '']]);
  assert.deepEqual(codes(tee), ['mesh']);
});

test('ground: earthed wire ends are ground contacts, an end just above the ground is not earthed', () => {
  const wires = dz => [W(0, 0, dz, 0, 0, 5 + dz), W(0, 0, dz, 3, 0, 2 + dz), W(1, 1, 0.0005 + dz, 1, 1, 5 + dz)];
  for (const [type, height] of [[1, 0], [2, 0], [1, 2]]) {
    const m = model(wires(-height), { sources: [{ pos: 'w1b' }], ground: { type, height, eps: 13, sigma: 0.005 } });
    const { res, j } = report(m);
    assert.equal(j.ground, true);
    assert.deepEqual(joints(j), [['ground', 'w1b+w2b', '']], 'ground ' + type + ', height ' + height);
    assert.deepEqual(j.joints[0].at, [0, 0, 0 - height]);
    assert.deepEqual(j.open, ['w1e', 'w2e', 'w3b', 'w3e']);
    assert.deepEqual(codes(j), ['ground']);
    assert.equal(j.notes[0].text, 'w3b is 0.50 mm above the ground and not earthed: a wire end is earthed within 0.1 mm of the ground. ' +
      'Put it on the ground (z ' + -height + ') if it should be earthed; if it should be insulated, no change is needed.');
    assert.equal(j.counts.ground, 1);
    // the solver's own ground warning is untouched
    assert.equal(res.warnings.some(w => w.startsWith('Wires touching the ground (w1, w2)')), type === 2);
  }
  // free space: the same two ends meet, nothing is earthed and nothing is near a ground
  const free = report(model(wires(0), { sources: [{ pos: 'w1b' }] })).j;
  assert.equal(free.ground, false);
  assert.deepEqual(joints(free), [['ends', 'w1b+w2b', '']]);
  assert.deepEqual(free.notes, []);
});

test('wires left out of the mesh and ports on them or on open ends are listed with the reason', () => {
  const m = model([W(0, -5, 10, 0, 5, 10), W(1, 1, 1, 1, 1, 1), W(0, 5, 10, 0, 6, 10, -1, 0), W(2, 0, 10, 2, 3, 10)],
    { loads: [{ pos: 'w3e', type: 1, R: 50 }, { pos: 'w4e', type: 1, R: 50 }, { pos: 'w4c', type: 1, R: 50 }, { pos: 'x9', type: 1, R: 5 }],
      sources: [{ pos: 'w1c' }, { pos: 'w2c' }] });
  const { res, j } = report(m);
  assert.deepEqual(j.skipped, [{ wire: 'w2', why: 'zero length' }, { wire: 'w3', why: 'zero radius' }]);
  assert.deepEqual(codes(j), ['port', 'port', 'port', 'port']);
  assert.deepEqual(j.notes.map(n => n.text), [
    'Source 2 (w2c) is on w2, which is not in the mesh (zero length), and is left out.',
    'Load 1 (w3e) is on w3, which is not in the mesh (zero radius), and is left out.',
    'Load 2 (w4e) is on an open wire end: no current flows there, so it has no effect.',
    'Load 4 (x9) names no wire of the model and is left out.']);
  assert.deepEqual(res.warnings, ['Wire 2 has zero length.']);
});

// VHF: an 20 m mast with Seg 2600 is over the limit, so the solver cuts it to lambda/20 (194 segments). The T at 5 m
// sits on node 650 of 2600 and between two nodes of 194: a junction the solved mesh lost, shown, not guessed.
const mast = (zT, extra = {}) => model([W(0, 0, 0, 0, 0, 20, 2600, 0.02), W(1, -0.5, 10, 1, 0.5, 10), W(0, 0, zT, 0.5, 0, zT, 4)], Object.assign({ sources: [{ pos: 'w2c' }] }, extra));
test('passive coarsening: a junction of the mesh as set that the solved mesh lost is a demonstrated change', () => {
  const { res, j } = report(mast(5), 145);
  assert.ok(res.mesh.asSet && res.mesh.asSet.bases.length > 2500 && res.N <= 2500);
  assert.equal(res.mesh.wireSegs[0].length, 194);
  assert.deepEqual(j.coarse, ['w1']);
  assert.deepEqual(joints(j), []);
  assert.deepEqual(codes(j), ['coarse']);
  assert.equal(j.notes[0].text, 'At the segment counts as set, w3b was joined to w1 at x 0, y 0, z 5 by a mesh node inside w1. ' +
    'In the mesh that was solved, with w1 cut coarser to stay within 2500 unknowns, that node is gone, so it is open there. ' +
    'Split w1 at that point to keep the junction in every mesh.');
  // at the mast centre both meshes have a node: no change, only the usual note on a mesh-made joint
  const mid = report(mast(10), 145).j;
  assert.deepEqual(joints(mid), [['mesh', 'w3b', 'w1']]);
  assert.deepEqual(codes(mid), ['mesh']);
  assert.match(mid.notes[0].text, /^w3b is joined to w1 at x 0, y 0, z 10 only through a mesh node inside w1 \(w1: 194 segments at 145 MHz\)/);
  // a model that fits is not compared with anything
  const fit = report(model([W(0, -5, 10, 0, 5, 10, 8), W(0, -2.5, 10, 0, -2.5, 8, 4)])).res;
  assert.equal(fit.mesh.asSet, undefined);
});

// a house beside a dipole, with a wire from the dipole's centre down to the ridge: the generated wires keep their house
function houseModel(grid = 1) {
  const exp = WMStruct.expandObjects([{ type: 'house', x: 0, y: 20, len: 10, wid: 8, eave: 5, ridge: 8, rot: 0, roof: 'metal', grid, gutters: 'metal', pipes: 2, rEarth: 50 }]);
  const wires = [W(0, 15, 12, 0, 25, 12), W(0, 20, 12, 0, 20, 8)];
  const base = wires.length;
  exp.wires.forEach(w => wires.push({ x1: w.x1, y1: w.y1, z1: w.z1, x2: w.x2, y2: w.y2, z2: w.z2, r: w.r, seg: w.seg, obj: w.obj }));
  const loads = exp.earth.map(e => ({ pos: 'w' + (base + e.index + 1) + 'b', type: 1, R: e.R }));
  return model(wires, { loads, ground: { type: 2, eps: 13, sigma: 0.005 } });
}
test('house wires keep their identity: labelled, their joints among themselves only counted, never searched', () => {
  const m = houseModel(), mesh = MM.buildMesh(m, 7.1), j = MM.junctions(mesh, m);
  const nh = m.wires.length - 2;
  assert.equal(j.house, nh);
  assert.equal(j.wires, nh + 2);
  // w2 meets the ridge where roof wires end
  const ridge = j.joints.find(x => x.ends.includes('w2e'));
  assert.equal(ridge.kind, 'ends');
  assert.ok(ridge.ends.length > 2 && ridge.ends.slice(1).every(t => / \(house 1\)$/.test(t)), ridge.ends.join(' '));
  assert.ok(j.joints.every(x => x.ends.concat(x.on).some(t => !/house/.test(t))), 'house-only joints are not listed');
  assert.ok(j.counts.houseJoints > 50, String(j.counts.houseJoints));
  assert.ok(j.counts.joints >= j.counts.houseJoints + 2);
  assert.ok(j.open.every(t => !/house/.test(t)));
  assert.ok(j.notes.every(n => (n.text.match(/\(house/g) || []).length < 2), 'house wires are not searched against each other');
});

test('long ordinary and generated lists stay bounded in size and time', () => {
  // 1500 wires end to end in a zigzag: every junction counted, a bounded list
  const zig = Array.from({ length: 1500 }, (_, i) => W(i * 0.4, (i % 2) * 0.3, 10, (i + 1) * 0.4, ((i + 1) % 2) * 0.3, 10, 1));
  const zm = model(zig), zmesh = MM.buildMesh(zm, 14.15);
  let t = Date.now();
  const z = MM.junctions(zmesh, zm);
  assert.ok(Date.now() - t < 2000, 'zigzag ' + (Date.now() - t) + ' ms');
  assert.equal(z.counts.joints, 1499);
  assert.equal(z.joints.length, 100);
  assert.equal(z.counts.open, 2);
  assert.ok(JSON.stringify(z).length < 20000, String(JSON.stringify(z).length));
  // a fine roof grid: hundreds of generated wires, none of them listed
  const hm = houseModel(0.25), hmesh = MM.buildMesh(hm, 3.6);
  t = Date.now();
  const h = MM.junctions(hmesh, hm);
  assert.ok(Date.now() - t < 2000, 'house ' + (Date.now() - t) + ' ms');
  assert.ok(h.house > 700, String(h.house));
  assert.ok(h.joints.length < 10);
  assert.ok(JSON.stringify(h).length < 20000);
  // 2100 wires from one point: one junction of 2100 wire ends, and a search that stops at its bound
  const star = Array.from({ length: 2100 }, (_, i) => { const a = 2 * Math.PI * i / 2100; return W(0, 0, 10, 10 * Math.cos(a), 10 * Math.sin(a), 10, 1); });
  const sm = model(star, { sources: [] }), smesh = MM.buildMesh(sm, 14.15);
  t = Date.now();
  const s = MM.junctions(smesh, sm);
  assert.ok(Date.now() - t < 4000, 'star ' + (Date.now() - t) + ' ms');
  assert.equal(s.counts.joints, 1);
  assert.equal(s.joints[0].n, 2100);
  assert.ok(s.joints[0].ends.length <= 20 && s.joints[0].more === 2100 - s.joints[0].ends.length);
  assert.equal(s.partial, true);
  assert.ok(JSON.stringify(s).length < 20000);
});

test('no wires: an empty mesh gives an empty report, and the solver still refuses the model', () => {
  const m = model([], { sources: [] }), j = MM.junctions(MM.buildMesh(m, 14.15), m);
  assert.deepEqual([j.joints, j.open, j.notes, j.skipped, j.counts.joints], [[], [], [], [], 0]);
  assert.throws(() => MM.solve(m, 14.15), /No wires defined/);
});

/* ---------- the worker's packed result ---------- */
const html = readFileSync(require.resolve('../index.html'), 'utf8');
const WORKER_SRC = new Function(html.slice(html.indexOf('const WORKER_SRC ='), html.indexOf('let worker =')) + '\nreturn WORKER_SRC;')();
function calc(m, f, engine = MM) {
  const calls = { solve: 0, analyze: 0, junctions: 0, buildMesh: 0 }, meshes = [];
  const eng = Object.assign({}, engine);
  for (const k of ['solve', 'analyze', 'solveFeed', 'buildMesh']) if (engine[k]) eng[k] = (...a) => { calls[k] = (calls[k] || 0) + 1; const v = engine[k](...a); if (v && v.res) meshes.push(v.res.mesh); return v; };
  eng.junctions = (mesh, mm) => { calls.junctions++; meshes.push(mesh); return engine.junctions(mesh, mm); };
  const sent = [], self = { postMessage: msg => sent.push(msg) };
  new Function('self', 'MM', WORKER_SRC)(self, eng);
  self.onmessage({ data: { id: 1, kind: 'calc', model: m, f } });
  const done = sent.find(x => x.ok !== undefined);
  assert.equal(done.ok, true, done.error);
  return { r: done.data, calls, meshes };
}
const LEGACY = ['grid', 'f', 'R', 'X', 'swr', 'z0', 'approx', 'capDb', 'gain', 'gainH', 'gainV', 'fb', 'el', 'az', 'pol', 'N', 'nseg', 'sources', 'Pin', 'eff', 'feed', 'xfmr', 'tuner', 'segs', 'cutAz', 'cutEl', 'warnings', 'earthed', 'ground', 'height'];
test('Calculate solves once; the report is read from the mesh of that solve and travels with the result', () => {
  const m = model([W(0, -5, 10, 0, 5, 10, 8), W(0, -2.5, 10, 0, -2.5, 8, 4)], { ground: { type: 2, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' } });
  const { r, calls, meshes } = calc(m, 14.15);
  assert.equal(calls.solve + (calls.solveFeed || 0) + calls.analyze, 1, JSON.stringify(calls));
  assert.equal(calls.buildMesh, 0);
  assert.equal(calls.junctions, 1);
  assert.equal(meshes[0], meshes[meshes.length - 1], 'the solved mesh itself');
  for (const k of LEGACY) assert.ok(k in r, k);
  assert.deepEqual(joints(r.junctions), [['mesh', 'w2b', 'w1']]);
  assert.doesNotThrow(() => structuredClone(r.junctions));
  assert.equal(r.junctions.f, r.f);
});

test('a failure in the report never fails Calculate: the result arrives with the reason instead', () => {
  const eng = Object.assign({}, MM, { junctions() { throw new Error('boom'); } });
  const { r } = calc(model([W(0, -5, 10, 0, 5, 10)]), 14.15, eng);
  assert.deepEqual(r.junctions, { error: 'boom' });
  for (const k of LEGACY) assert.ok(k in r, k);
});

test('the over-size model is still solved once: the mesh as set comes from the same solve', () => {
  const { r, calls } = calc(mast(5), 145);
  assert.equal(calls.solve + (calls.solveFeed || 0) + calls.analyze, 1);
  assert.equal(calls.buildMesh, 0);
  assert.deepEqual(codes(r.junctions), ['coarse']);
  assert.ok(r.warnings.some(w => w.startsWith('To stay within 2500 unknowns, the long passive wire w1')));
});

/* ---------- the Calculate tab ---------- */
function section(start, end) {
  const i = html.indexOf(start), k = html.indexOf(end, i);
  assert.ok(i >= 0 && k > i, start);
  return html.slice(i, k);
}
function page() {
  const els = {};
  const $ = sel => els[sel] || (els[sel] = { hidden: sel === '#jnRep' || sel === '#jnOld', open: false, textContent: '', innerHTML: '', className: '', title: '', contains: () => false });
  const S = { last: null, dirty: true, model: { wires: [], sources: [], loads: [] } };
  const ctx = { $, $$: () => [], S, document: {}, fmt: (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : '–'), chainOf: () => ({ st: [], k: 1 }), effPct: x => String(x),
    renderChainNotes() {}, invalidateSweep() {}, validateCells() {}, drawView() {}, renderVars() {}, setTimeout, clearTimeout, calculate() {} };
  $('#autoCalc').checked = false;
  const src = section('/* ---------------- status / readout', '/* ---------------- tables') + section('let calcTimer', "document.addEventListener('input'") +
    section('/* ---------------- junction report', 'function renderResults()') + section('const esc = s =>', '\n') + ';this.renderReadout = renderReadout; this.setStatus = setStatus; this.changed = changed;';
  // other page helpers these sections call (now or after other changes to them) do nothing here; whatever the
  // sections define themselves takes the place of the stub
  for (const [, name] of src.matchAll(/(?<![.\w$]|new\s)([A-Za-z_$][\w$]*)\s*\(/g))
    if (!/^(if|for|while|switch|catch|function|return|typeof|void|await)$/.test(name) && !(name in ctx) && !(name in globalThis)) ctx[name] = () => {};
  vm.runInNewContext(src, ctx);
  return { $, S, ctx };
}
const result = (m, f = 14.15) => calc(m, f).r;
test('the box: hidden without a result, closed with one, labelled with the calculation it belongs to', () => {
  const { $, S, ctx } = page();
  ctx.renderReadout();
  assert.equal($('#jnRep').hidden, true);
  S.last = result(model([W(0, -5, 10, 0, 5, 10, 8), W(0, -2.5, 10, 0, -2.5, 8, 4)])); S.dirty = false;
  ctx.renderReadout(); ctx.setStatus('ok', '');
  assert.equal($('#jnRep').hidden, false);
  assert.equal($('#jnRep').open, false);
  assert.equal($('#jnSum').innerHTML, ' · 14.15 MHz · 1 junction · 3 open ends · <span class="warn">1 to check</span>');
  assert.equal($('#jnOld').hidden, true);
  const body = $('#jnBody').innerHTML;
  assert.match(body, /<b>Mesh node:<\/b> w2b is joined to w1 at x 0, y -2\.5, z 10 only through a mesh node inside w1/);
  assert.match(body, /<b>Junctions<\/b> \(1\): w2b on w1 \(mesh node\)/);
  assert.match(body, /<b>Open ends<\/b> \(3\): w1b, w1e, w2e/);
  assert.match(body, /From the mesh solved at 14\.15 MHz\./);
  // rendering the same result again does no work
  $('#jnBody').innerHTML = 'kept';
  ctx.renderReadout();
  assert.equal($('#jnBody').innerHTML, 'kept');
});

test('across edits: marked as changed until the next result, kept on an error, gone for an empty model', () => {
  const { $, S, ctx } = page();
  const a = result(model([W(0, -5, 10, 0, 5, 10, 8), W(0, -2.5, 10, 0, -2.5, 8, 4)]));
  S.last = a; S.dirty = false; ctx.renderReadout(); ctx.setStatus('ok', '');
  const before = $('#jnBody').innerHTML;
  // an edit: the same report, marked, with the wire numbers of the model it was calculated for
  ctx.changed();
  assert.equal($('#jnOld').hidden, false);
  assert.equal($('#jnBody').innerHTML, before);
  // the edited model fails: still the last good report, still marked
  ctx.setStatus('err', 'Wire 2 has a value that is not a number or valid expression.');
  assert.equal($('#jnOld').hidden, false);
  assert.equal($('#jnBody').innerHTML, before);
  // a file that cannot be read changes nothing in the model: the report stays current
  S.dirty = false; ctx.setStatus('ok', ''); ctx.setStatus('err', 'Could not read x.maa: bad');
  assert.equal($('#jnOld').hidden, true);
  // the next result replaces it
  S.last = result(model([W(0, -5, 10, 0, 5, 10, 6), W(0, -2.5, 10, 0, -2.5, 8, 4)])); S.dirty = false;
  ctx.renderReadout(); ctx.setStatus('ok', '');
  assert.equal($('#jnOld').hidden, true);
  assert.match($('#jnBody').innerHTML, /<b>Not joined:<\/b> w2b lies on w1/);
  assert.doesNotMatch($('#jnBody').innerHTML, /Mesh node:/);
  // a new, empty design
  S.last = null; ctx.renderReadout();
  assert.equal($('#jnRep').hidden, true);
  assert.equal($('#jnBody').innerHTML, '');
});

test('the box escapes what it repeats from the model and caps long lists', () => {
  const { $, S, ctx } = page();
  const m = model([W(0, -5, 10, 0, 5, 10), W(2, 0, 10, 2, 3, 10)], { loads: [{ pos: 'w2e<b>', type: 1, R: 5 }] });
  S.last = result(m); S.dirty = false; ctx.renderReadout();
  assert.match($('#jnBody').innerHTML, /Load 1 \(w2e&lt;b>\) is on an open wire end/);
  const zig = Array.from({ length: 300 }, (_, i) => W(i * 0.4, (i % 2) * 0.3, 10, (i + 1) * 0.4, ((i + 1) % 2) * 0.3, 10, 1));
  S.last = result(model(zig, { sources: [{ pos: 'w150b' }] }), 14.15); ctx.renderReadout();
  const body = $('#jnBody').innerHTML;
  assert.match(body, /<b>Junctions<\/b> \(299\): w1e\+w2b, /);
  assert.match(body, /… and 259 more\./);
  assert.ok(body.length < 6000, String(body.length));
});

test('a report that failed says so and the result is otherwise normal', () => {
  const { $, S, ctx } = page();
  S.last = Object.assign(result(model([W(0, -5, 10, 0, 5, 10)])), { junctions: { error: 'boom' } }); ctx.renderReadout();
  assert.equal($('#jnRep').hidden, false);
  assert.equal($('#jnSum').innerHTML, ' · not available');
  assert.equal($('#jnBody').innerHTML, '<p>The junction report could not be made: boom</p>');
});
