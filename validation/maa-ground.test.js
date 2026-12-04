const assert = require('node:assert/strict');
const test = require('node:test');
require('../engine.js');

const base = {
  name: 'Ground settings', freq: 7.1, z0: 50, seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 }, comment: 'Keep this note.',
  wires: [{ x1: 0, y1: -10, z1: 8, x2: 0, y2: 10, z2: 8, r: 0.001, seg: 21 }],
  sources: [{ pos: 'w1c', phase: 0, mag: 1 }], loads: []
};

test('real ground keeps its εr, conductivity and method through a save', () => {
  for (const ground of [
    { type: 2, height: 0, eps: 81, sigma: 5, nf: 'complex' },
    { type: 2, height: 1.5, eps: 5, sigma: 0.001, nf: 'perfect' },
    { type: 2, height: 0, eps: 13, sigma: 0, nf: 'sommerfeld' }
  ]) {
    const file = MM.toMAA({ ...base, ground });
    assert.match(file, /Sommerwire GND: /);
    const back = MM.parseMAA(file);
    assert.deepEqual(back.ground, ground);
    assert.equal(back.comment, base.comment);
  }
});

test('free space and perfect ground write no GND line', () => {
  for (const type of [0, 1]) assert.doesNotMatch(MM.toMAA({ ...base, ground: { type, height: 0, eps: 81, sigma: 5 } }), /Sommerwire GND/);
});

test('a file without GND, or with a damaged one, falls back to average ground and Sommerfeld', () => {
  const plain = MM.toMAA({ ...base, ground: { type: 0, height: 0 } }).replace('0,\t0.00,', '2,\t0.00,');
  const g = MM.parseMAA(plain).ground;
  assert.equal(g.type, 2); assert.equal(g.eps, 13); assert.equal(g.sigma, 0.005);
  const bad = MM.parseMAA(plain + 'Sommerwire GND: -4, x, swamp\r\n').ground;
  assert.equal(bad.eps, 13); assert.equal(bad.sigma, 0.005); assert.equal(bad.nf, 'sommerfeld');
});
