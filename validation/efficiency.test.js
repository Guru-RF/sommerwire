// Antenna efficiency: the power the solver loses in wires, loads and lines, plus what the pattern radiates,
// must add up to the input power.
const assert = require('node:assert/strict');
const test = require('node:test');
require('../engine.js');

const dipole = (extra = {}) => Object.assign({
  wires: [{ x1: 0, y1: -5.17, z1: 0, x2: 0, y2: 5.17, z2: 0, r: 0.0008, seg: 21 }],
  sources: [{ pos: 'w1c', mag: 1, phase: 0 }], loads: [], material: 1,
  ground: { type: 0, height: 10, eps: 13, sigma: 0.005 }
}, extra);

const run = (m, f = 14.05) => {
  const res = MM.solve(m, f), pat = MM.makePattern(res, m);
  return { res, pat, eff: MM.efficiency(res, pat, m) };
};
const sum = e => e.rad + e.wire + e.ins + e.load + e.line + e.ground;

test('free space: copper dipole radiates input minus conductor loss, and the pattern agrees', () => {
  const { pat, eff } = run(dipole());
  assert.ok(Math.abs(sum(eff) - 1) < 1e-9);
  assert.ok(eff.wire > 0.001 && eff.wire < 0.02, 'conductor loss ' + eff.wire);
  assert.ok(Math.abs(pat.powerRatio() - eff.rad) < 0.003, 'integrated ' + pat.powerRatio() + ' vs ' + eff.rad);
});

test('lossless wire in free space is 100 % efficient', () => {
  const { eff } = run(dipole({ material: 0 }));
  assert.ok(Math.abs(eff.rad - 1) < 1e-9);
});

test('loading coils: their loss is |I|^2 R / 2 and shows up as load loss', () => {
  const m = dipole({ wires: [{ x1: 0, y1: -7, z1: 0, x2: 0, y2: 7, z2: 0, r: 0.001, seg: 41 }], material: 0,
    loads: [{ pos: 'w1c', type: 0, L: 10, Q: 100, C: 0, R: 0, X: 0 }] });
  const { res, eff } = run(m, 7.1);
  const s = res.sources[0], I2 = s.Ir * s.Ir + s.Ii * s.Ii, R = 2 * Math.PI * 7.1e6 * 10e-6 / 100;
  assert.ok(Math.abs(eff.load * res.Pin - 0.5 * R * I2) / (0.5 * R * I2) < 1e-9);
  assert.ok(Math.abs(sum(eff) - 1) < 1e-9);
});

test('real ground: ground loss is positive, and close to zero over a near-perfect conductor', () => {
  const avg = run(dipole({ ground: { type: 2, height: 10, eps: 13, sigma: 0.005 } })).eff;
  assert.ok(avg.realGround && avg.ground > 0.05 && avg.ground < 0.6, 'average ground loss ' + avg.ground);
  assert.ok(Math.abs(sum(avg) - 1) < 1e-9);
  const pec = run(dipole({ ground: { type: 2, height: 10, eps: 13, sigma: 1e7 } })).eff;
  assert.ok(pec.ground < 0.005, 'near-perfect ground loss ' + pec.ground);
});

test('lossy transmission line: the line loss is accounted for', () => {
  const m = dipole({ material: 0, wires: [
    { x1: 0, y1: -5.17, z1: 0, x2: 0, y2: 5.17, z2: 0, r: 0.0008, seg: 21 },
    { x1: 0, y1: -0.05, z1: -5, x2: 0, y2: 0.05, z2: -5, r: 0.0008, seg: 1 }],
    sources: [{ pos: 'w2c', mag: 1, phase: 0 }],
    tls: [{ p1: 'w1c', p2: 'w2c', z0: 50, vf: 0.66, len: 20, loss: 5, lossF: 14.05 }] });
  const { eff } = run(m);
  assert.ok(eff.line > 0.1 && eff.line < 0.4, 'line loss ' + eff.line);
  assert.ok(Math.abs(sum(eff) - 1) < 1e-6);
});

test('whole-pattern polarization: share of radiated power with a horizontal field', () => {
  const horiz = MM.analyze(dipole(), 14.05, { eff: true, hv: true }).eff.hShare;
  assert.ok(horiz > 0.85 && horiz < 1, 'a horizontal dipole in free space is mostly horizontal: ' + horiz);
  const vert = { wires: [{ x1: 0, y1: 0, z1: 0, x2: 0, y2: 0, z2: 5.2, r: 0.001, seg: 21 }], sources: [{ pos: 'w1b', mag: 1, phase: 0 }],
    loads: [], material: 0, ground: { type: 1 } };
  const v = MM.analyze(vert, 14.05, { eff: true, hv: true }).eff.hShare;
  assert.ok(v < 0.3, 'a vertical over perfect ground is mostly vertical: ' + v);
  // only asked for: a sweep point does not pay for the sky integral in free space
  assert.equal(MM.analyze(dipole(), 14.05, { eff: true }).eff.hShare, null);
});
