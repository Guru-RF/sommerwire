// [system lane] Koen's tests from upstream Sommerwire (KoenVdH/sommerwire eb1df17, MIT), run against this edition's copy of
// his model (engine.js, the same names). Unchanged except the tests marked [adapted]: the chain is read from MM.systemChain and MM.feedpoint, not from upstream's analyze(). Simulated, not measured.
// Feed line from the radio: lossy coax with a complex characteristic impedance, chained after the first source.
const assert = require('node:assert/strict');
const test = require('node:test');
require('../engine.js');

const rg213 = len => Object.assign({ len }, MM.CABLES.find(c => c.id === 'RG-213'));
const dB = x => -10 * Math.log10(x);

test('library loss figures match the tables they were fitted to', () => {
  const c = MM.CABLES.find(x => x.id === 'RG-213');
  assert.ok(Math.abs(MM.cableLoss(c, 10) - 2.0) < 0.2);    // W2VA 0.6 dB/100 ft, VK5BAR 2.0 dB/100 m
  assert.ok(Math.abs(MM.cableLoss(c, 100) - 7.1) < 0.4);   // W2VA 2.2 dB/100 ft = 7.2 dB/100 m
  const l = MM.CABLES.find(x => x.id === 'LMR-400');
  assert.ok(Math.abs(MM.cableLoss(l, 100) - 4.1) < 0.2);   // VK5BAR 4.1 dB/100 m
});

test('a matched line loses its matched loss and leaves the impedance at Z0', () => {
  const r = MM.feedLine(rg213(30), 14, [50, 0]);
  assert.ok(Math.abs(dB(r.eta) - r.matchedDb) < 0.01, dB(r.eta) + ' vs ' + r.matchedDb);
  assert.ok(Math.abs(r.R - 50) < 0.5 && Math.abs(r.X) < 0.5);
});

test('mismatch raises the loss as the textbook formula says', () => {
  const r = MM.feedLine(rg213(30), 14, [150, 0]);
  const a = Math.pow(10, r.matchedDb / 10), G = 0.5, ref = 10 * Math.log10((a * a - G * G) / (a * (1 - G * G)));
  assert.ok(Math.abs(dB(r.eta) - ref) < 0.05, dB(r.eta) + ' vs ' + ref);
});

test('a lossless half-wave line repeats the load impedance', () => {
  const f = 14, vf = 0.66, len = 0.5 * 299.792458 / f * vf;
  const r = MM.feedLine({ len, z0: 50, vf, k1: 0, k2: 0 }, f, [20, 30]);
  assert.ok(Math.abs(r.R - 20) < 1e-6 && Math.abs(r.X - 30) < 1e-6 && Math.abs(r.eta - 1) < 1e-12);
});

test('two-point fit reproduces both loss figures', () => {
  const k = MM.cableFit(2.0, 10, 7.0, 100);
  assert.ok(Math.abs(MM.cableLoss(k, 10) - 2.0) < 1e-9 && Math.abs(MM.cableLoss(k, 100) - 7.0) < 1e-9);
});

test('analyze chains the feed line after the balun and survives a .maa round trip', () => {
  const m = {
    name: 't', freq: 14.05, wires: [{ x1: 0, y1: -5.17, z1: 0, x2: 0, y2: 5.17, z2: 0, r: 0.0008, seg: 21 }],
    sources: [{ pos: 'w1c', mag: 1, phase: 0, ratio: 1 }], loads: [], material: 1, z0: 50,
    ground: { type: 0, height: 10, eps: 13, sigma: 0.005 }, seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 }, tls: [], comment: '',
    feed: { cable: 'RG-213', len: 30, pw: 100 }
  };
  // [adapted] the chain is MM.systemChain of the solve, the feed point MM.feedpoint (upstream: analyze().feed and .R)
  const res = MM.solve(m, 14.05), a = MM.feedpoint(res, m), feed = MM.systemChain(res, m).feedline;
  const ref = MM.feedLine(rg213(30), 14.05, [a.R, a.X]);
  assert.ok(Math.abs(feed.R - ref.R) < 1e-9 && Math.abs(feed.eta - ref.eta) < 1e-12);
  assert.ok(feed.swr > 1 && feed.swr < a.swr, 'the line hides part of the mismatch');
  const back = MM.parseMAA(MM.toMAA(Object.assign({}, m, { wires: m.wires.map(w => Object.assign({}, w, { r: w.r * 1000 })) })));
  assert.equal(back.feed.cable, 'RG-213'); assert.equal(back.feed.len, 30); assert.equal(back.feed.custom, false);
});

test('every source of an array gets its own feed line; the shares add up', () => {
  const v = x => ({ x1: x, y1: 0, z1: 0, x2: x, y2: 0, z2: 10.2, r: 0.01, seg: 21 });
  const m = { freq: 7.1, wires: [v(0), v(10)], sources: [{ pos: 'w1b', mag: 1, phase: 0 }, { pos: 'w2b', mag: 1, phase: 90 }], loads: [], material: 0, z0: 50,
    ground: { type: 1 }, feed: { cable: 'RG-213', len: 30 } };
  const res = MM.solve(m, 7.1), sys = MM.systemChain(res, m), a = { res, feed: sys.feedline };   // [adapted] the chain of the solve
  assert.equal(a.feed.n, 2);
  const ref = a.res.sources.map(s => MM.feedLine(Object.assign({ len: 30 }, MM.CABLES.find(c => c.id === 'RG-213')), 7.1, [s.R, s.X]));
  const Pa = a.res.sources.reduce((x, s) => x + s.P, 0), Pr = a.res.sources.reduce((x, s, i) => x + (s.P >= 0 ? s.P / ref[i].eta : s.P * ref[i].eta), 0);
  assert.ok(Math.abs(a.feed.eta - Pa / Pr) < 1e-9 && Math.abs(a.feed.R - ref[0].R) < 1e-9);
  assert.ok(!sys.warnings.some(w => /feed line is left out/.test(w)));
});
