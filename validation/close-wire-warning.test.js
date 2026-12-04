// Close parallel wires with misaligned segment ends get a warning (see validation/close-wire-passivity.md).
const assert = require('node:assert/strict');
const test = require('node:test');
require('../engine.js');

const pair = (a, b, gap) => ({ wires: [{ x1: -5, y1: 0, z1: 0, x2: 5, y2: 0, z2: 0, r: 0.001, seg: a }, { x1: -5, y1: gap, z1: 0, x2: 5, y2: gap, z2: 0, r: 0.001, seg: b }],
  sources: [{ pos: 'w1c', mag: 1, phase: 0 }], loads: [], material: 0, z0: 50, ground: { type: 0 } });
const warned = m => MM.buildMesh(m, 14.175).warnings.some(w => /Parallel wires w1 and w2/.test(w));

test('unequal meshes 5 cm apart are warned about; equal meshes and wider spacing are not', () => {
  assert.ok(warned(pair(20, 80, 0.05)));
  assert.ok(warned(pair(40, 80, 0.05)));
  assert.ok(!warned(pair(80, 80, 0.05)));
  assert.ok(!warned(pair(-1, -1, 0.05)));
  assert.ok(!warned(pair(20, 80, 0.5)));
});

test('the power balance closes with equal meshes', () => {
  const m = pair(80, 80, 0.05);
  m.sources = [{ pos: 'w1c', mag: 0.7184, phase: -0.63 }, { pos: 'w2c', mag: 0.6956, phase: 180 }];
  const res = MM.solve(m, 14.175), pat = MM.makePattern(res, m);
  let sum = 0; const r = Math.PI / 180;
  for (let e = -89.5; e < 90; e += 1) { let ring = 0; for (let az = 1; az < 360; az += 2) ring += pat.gain(e, az).tot; sum += ring * Math.cos(e * r) * r * 2 * r; }
  const rad = sum / (4 * Math.PI) * res.Pin;
  assert.ok(res.Pin > 0 && Math.abs(rad / res.Pin - 1) < 0.05, rad + ' vs ' + res.Pin);
});
