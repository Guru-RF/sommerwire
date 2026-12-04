// Junctions the geometry suggests but the mesh may not have (after Joeri Van Dooren, PR #24): points join only where
// they round to the same 0.01 mm, and a point inside a wire is a node only at some segment counts.
const assert = require('node:assert/strict');
const test = require('node:test');
require('../engine.js');

// fed on a separate dipole 20 m away, so the source adds no node where the wires under test meet
const model = (wires, extra = {}) => Object.assign({ wires: wires.concat([{ x1: 20, y1: -5, z1: 10, x2: 20, y2: 5, z2: 10, r: 0.001, seg: 11 }]),
  sources: [{ pos: 'w' + (wires.length + 1) + 'c', mag: 1, phase: 0 }], loads: [], material: 0, ground: { type: 0 } }, extra);
const W = (x1, y1, z1, x2, y2, z2, seg, more) => Object.assign({ x1, y1, z1, x2, y2, z2, r: 0.001, seg }, more);
const warns = (m, f = 14) => MM.solve(m, f).warnings;
const has = (m, re) => warns(m).some(w => re.test(w));

test('a wire end on another wire: open without a node there, by chance with automatic segmentation', () => {
  const t = seg => model([W(0, -5, 10, 0, 5, 10, seg), W(0, 0, 10, 0, 0, 5, 11)], { sources: [{ pos: 'w2c', mag: 1, phase: 0 }] });
  assert.ok(has(t(21), /^Not joined: w2b on w1 \(at 0, 0, 10\)/), 'odd count: no node at the middle');
  assert.ok(!warns(t(20)).some(w => /joined|together|crossing/.test(w)), 'even fixed count: joined, and it stays joined');
  assert.ok(has(t(-1), /^Joined only by chance of the segmentation: w2b on w1/));
  // a source at the centre of w1 keeps a node there at every segmentation
  const fed = model([W(0, -5, 10, 0, 5, 10, -1), W(0, 0, 10, 0, 0, 5, 11)], { sources: [{ pos: 'w1c', mag: 1, phase: 0 }] });
  assert.ok(!has(fed, /Joined only by chance/));
});

test('wire ends close together but not at the same point', () => {
  const gap = d => model([W(0, -5, 10, 0, 0, 10, 11), W(0, d, 10, 0, 5, 10, 11)]);
  assert.ok(has(gap(0.00005), /^Wire ends close together but not joined: w1e and w2b \(0\.050 mm\)/));
  assert.ok(!has(gap(0), /close together/), 'the same point is joined');
  assert.ok(!has(gap(0.05), /close together/), 'a 5 cm gap is a gap');
  // a short wire across a feed gap joins them: not a miss
  const feed = model([W(0, -5, 10, 0, -0.0004, 10, 11), W(0, -0.0004, 10, 0, 0.0004, 10, 1), W(0, 0.0004, 10, 0, 5, 10, 11)], { sources: [{ pos: 'w2c', mag: 1, phase: 0 }] });
  assert.ok(!has(feed, /close together/));
});

test('wires crossing without a common node, and not checked among wires of the same house', () => {
  const x = (seg, more) => model([W(0, -5, 10, 0, 5, 10, seg, more), W(-5, 0, 10, 5, 0, 10, seg, more)]);
  assert.ok(has(x(21), /^Wires crossing without a junction: w1 × w2 \(at 0, 0, 10\)/));
  assert.ok(!has(x(20), /crossing|Joined only/), 'both with a fixed node at the crossing');
  assert.ok(has(x(-1), /Joined only by chance of the segmentation: w1 × w2/));
  assert.ok(!has(x(21, { obj: 0 }), /crossing/), 'a roof grid is generated: not checked against itself');
});
