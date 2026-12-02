// Standalone diagnostic for two parallel, centre-fed wires in free space.
'use strict';
const assert = require('node:assert/strict');
require('../engine.js');

const y = { A: 0, B: 0.05 };
const frozen = { A: [0.7183757535339199, -0.007880532496986769], B: [-0.695610648238033, 0] };
const eta = 376.730313668; // free-space wave impedance in engine.js, ohms

// Nodes and weights on the positive half of the 8-point Gauss-Legendre rule.
const gauss = [
  [0.1834346424956498, 0.3626837833783620], [0.5255324099163290, 0.3137066458778873],
  [0.7966664774136267, 0.2223810344533745], [0.9602898564975363, 0.1012285362903763]
];

function radiatedPower(result, panels, azimuths) {
  const moments = result.mesh.halves.map((half, i) => {
    assert.deepEqual(half.seg.dir, [1, 0, 0], 'field integral assumes wires along +x');
    const [x, y, z] = half.mid;
    assert.equal(z, 0);
    return { x, y, re: half.len * result.halfRe[i], im: half.len * result.halfIm[i] };
  });

  // Polar axis along x. With u = cos(theta), dOmega = du dphi and the
  // squared transverse moment is (1 - u^2) |sum I dl exp(+jk rhat.r)|^2.
  let integral = 0;
  for (let panel = 0; panel < panels; panel++) {
    for (const [node, weight] of gauss) {
      for (const sign of [-1, 1]) {
        const u = -1 + (2 * panel + 1 + sign * node) / panels;
        const sin2 = 1 - u * u;
        for (let j = 0; j < azimuths; j++) {
          const uy = Math.sqrt(sin2) * Math.cos(2 * Math.PI * j / azimuths);
          let re = 0, im = 0;
          for (const moment of moments) {
            const phase = result.k * (u * moment.x + uy * moment.y);
            const c = Math.cos(phase), s = Math.sin(phase);
            re += moment.re * c - moment.im * s;
            im += moment.re * s + moment.im * c;
          }
          integral += weight / panels * sin2 * (re * re + im * im);
        }
      }
    }
  }
  return eta * result.k ** 2 / (32 * Math.PI ** 2) * (2 * Math.PI / azimuths) * integral;
}

const micro = watts => (watts * 1e6).toFixed(10);

function run(order, counts, volts) {
  const wires = order.map(id => ({
    x1: -5, y1: y[id], z1: 0, x2: 5, y2: y[id], z2: 0, r: 0.001, seg: counts[id]
  }));
  const sources = order.map((id, i) => {
    const [re, im] = volts[id];
    return { pos: 'w' + (i + 1) + 'c', mag: Math.hypot(re, im), phase: Math.atan2(im, re) * 180 / Math.PI };
  });
  const result = MM.solve({ wires, sources, ground: { type: 0, height: 0 }, material: 0, loads: [], tls: [] }, 14.175);
  const mesh = order.map((id, i) => {
    const n = result.mesh.wireSegs[i].length;
    assert.equal(n, counts[id], 'effective segment count on ' + id);
    return id + '=' + n;
  });

  let accepted = 0;
  for (const [i, id] of order.entries()) {
    const port = result.sources.find(port => port.spec === sources[i].pos);
    assert.ok(port, 'missing centre port on ' + id);
    const [vr, vi] = volts[id];
    accepted += 0.5 * (vr * port.Ir + vi * port.Ii);
  }
  const coarse = radiatedPower(result, 2, 32), fine = radiatedPower(result, 4, 64);
  assert.ok([accepted, result.Pin, coarse, fine].every(Number.isFinite), 'non-finite power');
  assert.ok(fine > 0, 'expected outgoing radiation');
  assert.ok(Math.abs(coarse - fine) <= 1e-10 * fine, 'sphere grids disagree');
  assert.ok(Math.abs(accepted - result.Pin) <= 1e-10 * fine, 'port work disagrees with Pin');
  const powers = [accepted, result.Pin, coarse, fine].map(micro);
  console.log([mesh.join(' '), result.N, ...powers].join('\t'));
  return { accepted, fine };
}

console.log('Effective segments\tUnknowns\tTerminal µW\tPin µW\tFlux 16×32 µW\tFlux 32×64 µW');
const unequal = { A: 20, B: 80 };
const forward = run(['A', 'B'], unequal, frozen);
const reverse = run(['B', 'A'], unequal, frozen);
const equal = run(['A', 'B'], { A: 20, B: 20 }, frozen);
const dipole = run(['A'], { A: 20 }, { A: [1, 0] });
assert.ok(Math.abs(forward.accepted - reverse.accepted) <= 1e-8 * forward.fine, 'wire order changed terminal work');
assert.ok(Math.abs(forward.fine - reverse.fine) <= 1e-8 * forward.fine, 'wire order changed flux');
assert.ok(equal.accepted > 0, 'equal-mesh control requires positive total work');
assert.ok(Math.abs(dipole.accepted - dipole.fine) <= 0.002 * dipole.fine, 'dipole power balance exceeds 0.2%');
console.log(forward.accepted < 0 && reverse.accepted < 0
  ? 'Observed negative total terminal work with positive radiation in both wire orders.'
  : 'Negative total terminal work was not observed in both wire orders.');
