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
  const a = MM.analyze(m, 14.05, { eff: true });
  const ref = MM.feedLine(rg213(30), 14.05, [a.R, a.X]);
  assert.ok(Math.abs(a.feed.R - ref.R) < 1e-9 && Math.abs(a.feed.eta - ref.eta) < 1e-12);
  assert.ok(a.feed.swr > 1 && a.feed.swr < a.swr, 'the line hides part of the mismatch');
  const back = MM.parseMAA(MM.toMAA(Object.assign({}, m, { wires: m.wires.map(w => Object.assign({}, w, { r: w.r * 1000 })) })));
  assert.equal(back.feed.cable, 'RG-213'); assert.equal(back.feed.len, 30); assert.equal(back.feed.custom, false);
});

test('every source of an array gets its own feed line; the shares add up', () => {
  const v = x => ({ x1: x, y1: 0, z1: 0, x2: x, y2: 0, z2: 10.2, r: 0.01, seg: 21 });
  const m = { freq: 7.1, wires: [v(0), v(10)], sources: [{ pos: 'w1b', mag: 1, phase: 0 }, { pos: 'w2b', mag: 1, phase: 90 }], loads: [], material: 0, z0: 50,
    ground: { type: 1 }, feed: { cable: 'RG-213', len: 30 } };
  const a = MM.analyze(m, 7.1, {});
  assert.equal(a.feed.n, 2);
  const ref = a.res.sources.map(s => MM.feedLine(Object.assign({ len: 30 }, MM.CABLES.find(c => c.id === 'RG-213')), 7.1, [s.R, s.X]));
  assert.ok(a.res.sources.every(s => s.P > 0), 'both sources deliver power');
  const Pa = a.res.sources.reduce((x, s) => x + s.P, 0), Pr = a.res.sources.reduce((x, s, i) => x + s.P / ref[i].eta, 0);
  assert.ok(Math.abs(a.feed.eta - Pa / Pr) < 1e-9 && Math.abs(a.feed.R - ref[0].R) < 1e-9);
  assert.ok(!a.res.warnings.some(w => /feed line is left out/.test(w)));
});

const coupled = (mag, phase = 90) => ({
  freq: 14.1, ground: { type: 0 }, material: 0,
  wires: [0, 1.5].map(x => ({ x1: x, y1: -5, z1: 10, x2: x, y2: 5, z2: 10, r: 0.001, seg: 21 })),
  sources: [{ pos: 'w1c', mag: 1, phase: 0 }, { pos: 'w2c', mag, phase }],
  feed: { cable: 'RG-58', len: 10 }
});
const near = (actual, expected) => assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-8 * Math.abs(expected),
  actual + ' vs ' + expected);

// Independent RG-58 ABCD reference, using the two solved currents and the applied voltages.
for (const [mag, len, radioW] of [[0, 10, 0.0001094553030433], [0, 0.1, 0.0000019339568813],
  [0.5, 10, -0.00122565176077], [0.001, 10, 0.000105372635109]]) {
  test('coupled dipoles, second source at ' + mag + ' V and 90 degrees, ' + len + ' m of RG-58 each', () => {
    const m = coupled(mag);
    m.feed.len = len;
    const a = MM.analyze(m, m.freq), line = a.feed.lines[1];
    assert.ok(Math.hypot(a.res.sources[1].Ir, a.res.sources[1].Ii) > 0.005);
    assert.equal(line.Pa, a.res.sources[1].P);
    near(line.Pr, radioW);
    assert.ok(line.Pr > line.Pa, 'the passive line dissipates power');
    near(a.feed.eta, len === 10 ? 0.657145195847 : 0.996716833525);
    if (radioW < 0) {
      near(line.eta, radioW / line.Pa);
      near(line.lossDb, dB(radioW / line.Pa));
    } else {
      assert.equal(line.eta, mag === 0 ? 0 : null);  // all dissipated, or power entering both ends
      assert.equal(line.lossDb, null);
    }
  });
}

test('power near zero on either side of ideal baluns agrees with a distortionless line', () => {
  for (const phase of [-90, 90]) {
    const m = coupled(1e-300, phase);
    m.sources[0].ratio = 0.25;
    m.sources[1].ratio = 4;
    // Equal conductor and dielectric attenuation at this frequency give a real characteristic impedance.
    const z0 = 75, len = 17;
    m.feed = { cable: 'custom', custom: true, len, z0, vf: 0.8, k1: Math.sqrt(m.freq), k2: 1 };
    const al = (m.feed.k1 * Math.sqrt(m.freq) + m.feed.k2 * m.freq) * len / 100 * Math.LN10 / 20;
    const a = MM.analyze(m, m.freq);
    let total = 0;
    a.res.sources.forEach((s, i) => {
      const current2 = (s.Ir ** 2 + s.Ii ** 2) * s.ratio, voltage2 = m.sources[i].mag ** 2 / s.ratio;
      const Pr = s.P * Math.cosh(2 * al) + (z0 * current2 + voltage2 / z0) * Math.sinh(2 * al) / 4;
      total += Pr;
      near(a.feed.lines[i].Pr, Pr);
    });
    near(a.feed.eta, a.res.Pin / total);
    const line = a.feed.lines[1];
    if (phase < 0) near(line.lossDb, dB(line.Pa / line.Pr));
    else assert.equal(line.eta, null);
  }
});

test('a lossless line preserves signed power, including a shorted or unexcited feed', () => {
  for (const [first, second] of [[1, 0.5], [1, 0], [0, 0]]) {
    const m = coupled(second);
    m.sources[0].mag = first;
    m.feed = { cable: 'lossless', custom: true, len: 10, z0: 50, vf: 0.66, k1: 0, k2: 0 };
    const a = MM.analyze(m, m.freq);
    for (const line of a.feed.lines) {
      assert.equal(line.Pr, line.Pa);
      assert.equal(line.eta, line.Pa === 0 ? null : 1);
    }
    assert.equal(a.feed.eta, 1);
  }
});

test('forward efficiency alone cannot give signed line powers behind an antenna-side network', () => {
  for (const mag of [0, 1]) for (const network of [{ xfmr: MM.XFMR_PRESETS.at(-1) }, { tuner: { type: 'ideal', at: 'antenna' } }]) {
    const m = Object.assign(coupled(0), network);
    m.wires.pop();
    m.sources = [{ pos: 'w1c', mag, phase: 0, ratio: 4 }];
    m.loads = [{ pos: 'w1c', type: 1, R: -150, X: 0 }];
    const a = MM.analyze(m, m.freq), line = a.feed.lines[0], atLine = a.xfmr || a.tuner;
    assert.ok(mag ? a.res.Pin < 0 : a.res.Pin === 0);
    assert.deepEqual([line.Pa, line.Pr, line.eta, line.lossDb], [null, null, null, null]);
    assert.equal(a.feed.eta, MM.feedLine(MM.feedOf(m), m.freq, [atLine.R, atLine.X]).eta);
  }
});

const tunerDipole = () => {
  const m = coupled(0);
  m.wires.pop();
  m.sources = [{ pos: 'w1c', mag: 1, phase: 0, ratio: 4 }];
  m.tuner = { type: 'L', at: 'antenna', qL: 30, qC: 200, cmax: 2000, lmax: 25 };
  return m;
};
for (const realTransformer of [false, true]) {
  test('coax supplies the matched antenna tuner' + (realTransformer ? ' and real transformer' : ''), () => {
    const m = tunerDipole();
    if (realTransformer) m.xfmr = MM.XFMR_PRESETS.find(x => x.topo === 'guanella');
    for (const mag of [1, 2]) {
      m.sources[0].mag = mag;
      const a = MM.analyze(m, m.freq), line = a.feed.lines[0];
      assert.ok(a.tuner.ok && a.tuner.parts.length === 2);
      // Series losses of both parts, using their RMS currents at 1 W entering the tuner.
      const w = 2 * Math.PI * m.freq * 1e6;
      const heat = a.tuner.parts.reduce((sum, p) => sum + p.I1 ** 2 *
        (p.k === 'L' ? w * p.v / m.tuner.qL : 1 / (w * p.v * m.tuner.qC)), 0);
      const afterTuner = a.res.Pin / (a.xfmr ? a.xfmr.eta : 1);
      const cable = MM.feedLine(MM.feedOf(m), m.freq, [a.tuner.R, a.tuner.X]);
      near(line.Pa, afterTuner / (1 - heat));
      near(line.Pr, line.Pa / cable.eta);
      assert.equal(line.eta, cable.eta);
      assert.equal(a.feed.eta, cable.eta);
    }
  });
}

test('a failed antenna tuner or a matched radio tuner leaves coax watts at the same planes', () => {
  const m = tunerDipole();
  m.xfmr = MM.XFMR_PRESETS.find(x => x.topo === 'guanella');
  const direct = MM.analyze({ ...m, tuner: null }, m.freq);
  for (const [settings, ok] of [[{ cmax: 0.001, lmax: 0.001 }, false], [{ at: 'radio' }, true]]) {
    const a = MM.analyze({ ...m, tuner: { ...m.tuner, ...settings } }, m.freq);
    assert.equal(a.tuner.ok, ok);
    assert.deepEqual(a.feed, direct.feed);
  }
});

test('optimizer and Find resonance score the impedance Calculate shows, real transformer included', () => {
  const m = { freq: 7.1, wires: [{ x1: 0, y1: 0, z1: 10, x2: 20.4, y2: 0, z2: 10, r: 0.001, seg: 41 }, { x1: 0, y1: 0, z1: 10, x2: 0, y2: 0, z2: 9, r: 0.003, seg: 3 }],
    sources: [{ pos: 'w2b', mag: 1, phase: 0, ratio: 49 }], loads: [], material: 0, z0: 50, ground: { type: 0 }, xfmr: MM.XFMR_PRESETS[0] };
  const a = MM.analyze(m, 7.1, {}), fz = MM.feedImpedance(m, 7.1);
  assert.ok(Math.abs(fz.R - a.R) < 1e-9 && Math.abs(fz.X - a.X) < 1e-9 && Math.abs(fz.swr - a.swr) < 1e-9);
  const goals = { swr: { w: 1, target: 1 }, jx: { w: 0 }, gain: { w: 0 }, fb: { w: 0, cap: 30 }, el: { w: 0, target: 10 } };
  const withGain = Object.assign({}, goals, { gain: { w: 1e-9 } });
  const r1 = MM.evalGoals(m, [7.1], goals).per[0], r2 = MM.evalGoals(m, [7.1], withGain).per[0];
  assert.ok(Math.abs(r1.swr - r2.swr) < 1e-9, 'switching on a gain goal does not change the SWR scored');
  // Find resonance follows the same impedance: here the unun keeps jX below zero, so it reports what it reached
  const res = MM.findResonance(m, 7.1);
  assert.ok(Math.abs(MM.feedImpedance(m, res.f).X - res.X) < 1e-9);
  // and on a plain dipole it lands on jX = 0
  const dip = { freq: 14.1, wires: [{ x1: 0, y1: -5.1, z1: 0, x2: 0, y2: 5.1, z2: 0, r: 0.001, seg: 21 }], sources: [{ pos: 'w1c', mag: 1, phase: 0 }], loads: [], material: 0, z0: 50, ground: { type: 0 } };
  const rd = MM.findResonance(dip, 14.1);
  assert.ok(Math.abs(rd.X) < 0.05 && Math.abs(MM.solve(dip, rd.f).sources[0].X) < 0.05);
});
