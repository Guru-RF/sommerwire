// [system lane] Koen's tests from upstream Sommerwire (KoenVdH/sommerwire eb1df17, MIT), run against this edition's copy of
// his model (engine.js, the same names). Unchanged except the tests marked [adapted]: the chain is read from MM.systemChain (upstream: analyze()), and a radio without a tuner gives its reflected share as the mismatch at the radio, not as a tuner's eta. Simulated, not measured.
// Antenna tuner: L and T networks with lossy parts, at the radio or at the antenna, and a radio without a tuner.
const assert = require('node:assert/strict');
const test = require('node:test');
require('../engine.js');

const L = { type: 'L', qL: 100, qC: 1000, cmax: 2000, lmax: 25 }, T = { type: 'T', qL: 100, qC: 1000, cmax: 250, lmax: 30 };

test('lossless parts match exactly and lose nothing', () => {
  for (const [t, f, Z] of [[{ type: 'L' }, 14, [200, 0]], [{ type: 'L' }, 7, [12, 30]], [{ type: 'T', cmax: 250, lmax: 30 }, 14, [200, 100]]]) {
    const r = MM.tunerMatch(t, f, Z, 50);
    assert.ok(r.ok && Math.abs(r.R - 50) < 1e-4 && Math.abs(r.X) < 1e-4 && Math.abs(r.eta - 1) < 1e-9, JSON.stringify(Z));
  }
});

test('an L network matching 200 to 50 ohm loses about Qnet / Qcoil, as the textbook says', () => {
  const r = MM.tunerMatch({ type: 'L', qL: 100, qC: 0 }, 14, [200, 0], 50);
  const qnet = Math.sqrt(200 / 50 - 1);
  assert.ok(r.ok && Math.abs((1 - r.eta) - qnet / 100) < 0.002, 'loss ' + (1 - r.eta));
});

test('the losses of the parts add up to the tuner loss', () => {
  for (const [t, f, Z] of [[T, 3.6, [17.3, 26.4]], [L, 14, [200, 0]], [Object.assign({}, T, { qL: 150, qC: 500, cmax: 300 }), 7.1, [900, -400]]]) {
    const r = MM.tunerMatch(t, f, Z, 50), w = 2 * Math.PI * f * 1e6;
    const parts = r.parts.reduce((a, q) => a + q.I1 * q.I1 * (q.k === 'L' ? w * q.v / t.qL : 1 / (w * q.v * t.qC)), 0);
    assert.ok(Math.abs((1 - r.eta) - parts) < 1e-9);
  }
});

test('a T network loses more than an L network on a low-impedance load; out of range it reports no match', () => {
  const t = MM.tunerMatch(T, 3.6, [17.3, 26.4], 50), l = MM.tunerMatch(L, 3.6, [17.3, 26.4], 50);
  assert.ok(t.ok && l.ok && 1 - t.eta > 3 * (1 - l.eta));
  const far = MM.tunerMatch(T, 1.85, [10, -200], 50);
  assert.ok(!far.ok && far.mismatch);
});

test('no tuner: the reflected power is lost; a tuner at the antenna lets the feed line run matched', () => {
  const m = { freq: 3.6, wires: [{ x1: 0, y1: 0, z1: 8, x2: 29, y2: 0, z2: 8, r: 0.001, seg: 51 }, { x1: 0, y1: 0, z1: 8, x2: 0, y2: -10.392, z2: 2, r: 0.005, seg: 21 }],
    sources: [{ pos: 'w1b', mag: 1, phase: 0, ratio: 4 }], loads: [], material: 1, z0: 50, ground: { type: 1 }, feed: { cable: 'RG-58', len: 25 } };
  // [adapted] the chain is MM.systemChain of the solve; without a tuner the reflected share is the mismatch at the radio
  // (upstream: the eta of the 'none' tuner), at the same plane, the radio end of the line
  const chain = t => { const mm = Object.assign({}, m, { tuner: t }); return MM.systemChain(MM.solve(mm, 3.6), mm); };
  const none = chain({ type: 'none' });
  const g = (none.feedline.swr - 1) / (none.feedline.swr + 1);
  assert.ok(Math.abs(none.mismatch.eta - (1 - g * g)) < 1e-9 && none.tuner.eta === 1);
  const atAnt = chain(Object.assign({ at: 'antenna' }, L));
  assert.ok(Math.abs(atAnt.feedline.lossDb - atAnt.feedline.matchedDb) < 0.02 && atAnt.feedline.swr < 1.1);
});

test('the tuner survives a .maa round trip', () => {
  const m = { name: 't', freq: 7.1, wires: [{ x1: 0, y1: -10, z1: 10, x2: 0, y2: 10, z2: 10, r: 1, seg: 21 }], sources: [{ pos: 'w1c', mag: 1, phase: 0 }], loads: [], tls: [],
    material: 1, z0: 50, comment: '', seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 }, ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, tuner: { type: 'T', at: 'antenna', qL: 150, qC: 800, cmax: 300, lmax: 28 } };
  assert.deepEqual(MM.parseMAA(MM.toMAA(m)).tuner, { type: 'T', at: 'antenna', qL: 150, qC: 800, cmax: 300, lmax: 28 });
});
