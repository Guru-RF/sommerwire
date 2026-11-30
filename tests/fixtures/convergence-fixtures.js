// Numeric solver models for the convergence tests (tests/convergence-*.test.js and validation/convergence/).
// The tee and the close pair are the controlled cases of the model-accuracy study; the DX Commander is the
// repository's own models/DX Commander 16 radials.maa, converted the way the page converts a .maa file.
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');

const SEG = { dm1: 400, dm2: 40, sc: 2, ec: 1 };
const wire = (x1, y1, z1, x2, y2, z2, seg, r = 0.001) => ({ x1, y1, z1, x2, y2, z2, r, seg });
const freeSpace = (wires, sources) => ({ wires, sources, loads: [], tls: [], ground: { type: 0, height: 0 }, material: 0, seg: Object.assign({}, SEG), z0: 50 });

// A 2 m feed wire, an unbroken 10 m wire and a branch that starts at the middle of the 10 m wire (x = 0).
// The branch is connected only when the 10 m wire happens to have a mesh node there.
function tee({ main = 20, feed = 4, branch = 12 } = {}) {
  return freeSpace([wire(-7, 0, 0, -5, 0, 0, feed), wire(-5, 0, 0, 5, 0, 0, main), wire(0, 0, 0, 1, 2, 3, branch)], [{ pos: 'w1c', phase: 0, mag: 1 }]);
}
// The same tee with the 10 m wire entered as two wires that end at the branch point: always connected.
function teeSplit({ seg = -1 } = {}) {
  return freeSpace([wire(-7, 0, 0, -5, 0, 0, seg), wire(-5, 0, 0, 0, 0, 0, seg), wire(0, 0, 0, 5, 0, 0, seg), wire(0, 0, 0, 1, 2, 3, seg)], [{ pos: 'w1c', phase: 0, mag: 1 }]);
}
// Two parallel 10 m wires, d apart, with n1 and n2 segments.
function closePair({ d = 0.05, n1 = 20, n2 = 80, sources } = {}) {
  return freeSpace([wire(-5, 0, 0, 5, 0, 0, n1), wire(-5, d, 0, 5, d, 0, n2)], sources || [{ pos: 'w1c', phase: 0, mag: 1 }]);
}
// The excitation of the weakly radiating (transmission-line) mode of the pair, from the study's close-pair case.
const WEAK_MODE = [{ pos: 'w1c', mag: 0.718419, phase: -0.6285 }, { pos: 'w2c', mag: 0.695611, phase: 180 }];

// A loop of n straight sides, d across, fed at the centre of its first side. With seg 0 ("even segments") and
// sides shorter than the longest segment, every side is one segment whatever the density: it cannot be refined.
function ring({ n = 16, d = 1, seg = 0, r = 0.005 } = {}) {
  const at = k => [d / 2 * Math.cos(2 * Math.PI * k / n), d / 2 * Math.sin(2 * Math.PI * k / n), 0];
  const wires = []; for (let k = 0; k < n; k++) { const a = at(k), b = at(k + 1); wires.push(wire(a[0], a[1], a[2], b[0], b[1], b[2], seg, r)); }
  return freeSpace(wires, [{ pos: 'w1c', phase: 0, mag: 1 }]);
}

let dx = null;
function dxCommander() {
  if (!dx) {
    const MM = globalThis.MM, m = MM.parseMAA(fs.readFileSync(path.join(ROOT, 'models', 'DX Commander 16 radials.maa'), 'utf8'));
    dx = { name: m.name, freq: m.freq, wires: m.wires.map(w => ({ x1: +w.x1, y1: +w.y1, z1: +w.z1, x2: +w.x2, y2: +w.y2, z2: +w.z2, r: +w.r, seg: w.seg })),
      sources: m.sources, loads: [], tls: [], boom: null, ins: null, seg: { dm1: m.seg.dm1, dm2: m.seg.dm2, sc: m.seg.sc, ec: 1 },
      ground: { type: m.ground.type, height: m.ground.height, eps: m.ground.eps, sigma: m.ground.sigma, nf: 'sommerfeld' }, material: m.material, z0: m.z0 };
  }
  return JSON.parse(JSON.stringify(dx));
}

module.exports = { tee, teeSplit, closePair, WEAK_MODE, ring, dxCommander, wire, freeSpace };
