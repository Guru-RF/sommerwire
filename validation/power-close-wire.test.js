// Energy account (MM.power), reference fixtures 3: a recorded defect. Two parallel 10 m lossless wires close
// together in free space at 14.175 MHz, each with a port at its centre. When the two wires have different segment
// lengths the solved two-port is not reciprocal, and at 50 mm with 20 and 80 segments it is not even passive: one
// drive makes it return power. This file records the defect with figures of the whole two-port (reciprocity, the
// eigenvalues of the Hermitian part of Y, the total power), because the sign of the power at one source alone
// decides nothing, and it pins what the account says about such a result. It does not repair the solver.
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('./power/fixtures.js');
const MM = F.MM;

const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, (what || '') + ': ' + a + ' vs ' + b + ' (tolerance ' + tol + ')');
const rel = (a, b, tol, what) => assert.ok(Math.abs(a / b - 1) <= tol, (what || '') + ': ' + a + ' vs ' + b + ' (relative ' + tol + ')');
const f = 14.175, PORTS = ['w1c', 'w2c'];
const NEGATIVE_R = /^Negative feed resistance: this result is not physical\./;
const accountOf = t => MM.power.budget(t.weakest.res, t.weakest.model, { pat: MM.makePattern(t.weakest.res, t.weakest.model) });

test('the two-port of two close wires: unequal segment lengths break reciprocity, and at 50 mm passivity', () => {
  // spacing m, segments on the two wires (-1: automatic taper), unknowns, |Y12 - Y21| / mean |Y12|, smallest and
  // largest eigenvalue of (Y + Y^H)/2 in siemens, power accepted under the unit drive along the weakest mode in watts
  const rows = [
    [0.05, [20, 80], 98, 0.029970982, -3.140461e-6, 6.820248e-3, -1.570230533e-6],
    [0.05, [80, 160], 238, 0.0038836042, 1.718078e-6, 6.860268e-3, 8.590388027e-7],
    [0.05, [80, 80], 158, 0, 1.813410e-6, 6.848838e-3, 9.067049718e-7],
    [0.05, [-1, -1], 50, 0, 1.638290e-6, 6.922131e-3, 8.191450409e-7],
    [0.02, [20, 80], 98, 0.026291787, -6.015925e-6, 6.606443e-3, -3.007962261e-6],
    [0.2, [20, 80], 98, 0.015400504, 1.614489e-5, 7.020119e-3, 8.072444504e-6],
    [1, [20, 80], 98, 0.0014906291, 4.011200e-4, 7.096459e-3, 2.005600062e-4]
  ];
  for (const [d, segs, N, recip, lmin, lmax, accepted] of rows) {
    const t = F.twoPort(F.closeWires(d, segs), PORTS, f), what = d + ' m, ' + segs.join('/') + ' segments';
    assert.equal(t.N, N, what);
    if (recip === 0) near(t.reciprocity, 0, 1e-12, what + ', reciprocity'); else rel(t.reciprocity, recip, 1e-6, what + ', reciprocity');
    rel(t.eig[0], lmin, 1e-6, what + ', smallest eigenvalue'); rel(t.eig[1], lmax, 1e-6, what + ', largest eigenvalue');
    rel(t.weakest.accepted, accepted, 1e-6, what + ', accepted power');
    // the drive has unit norm, so a linear two-port accepts half the eigenvalue: the solve under that drive agrees
    // with the matrix built from the two single-port solves
    near(Math.hypot(...t.weakest.drive.map(s => s.mag)), 1, 1e-12, what + ', drive norm');
    rel(t.weakest.accepted, t.weakest.predicted, 1e-8, what + ', superposition');
    // passive or not is decided by the total, and it is the sign of the smallest eigenvalue
    assert.equal(t.weakest.accepted > 0, lmin > 0, what);
    assert.equal(t.weakest.sources.reduce((a, b) => a + b, 0), t.weakest.accepted, what + ', the total is the sum over the sources');
  }
  // the recorded case: 2.9971 % transfer non-reciprocity, a smallest eigenvalue of -3.1405 microsiemens, and the drive
  const worst = F.twoPort(F.closeWires(0.05, [20, 80]), PORTS, f);
  near(worst.reciprocity * 100, 2.9971, 5e-5, 'reciprocity error in percent'); near(worst.eig[0] * 1e6, -3.1405, 5e-5, 'smallest eigenvalue in microsiemens');
  near(worst.weakest.drive[0].mag, 0.7184189767, 1e-9); near(worst.weakest.drive[0].phase, -0.6285055, 1e-6);
  near(worst.weakest.drive[1].mag, 0.6956106482, 1e-9); near(Math.abs(worst.weakest.drive[1].phase), 180, 1e-9);
  // equal segments on both wires restore reciprocity, by symmetry; that alone does not make the figures accurate
  // (see the far field of these drives in the next test)
});

test('what the account says of these drives: the total decides, no shares of a result that is not passive, no finding about one source', () => {
  // 20/80 at 50 mm, the weakest mode: the sources together take -1.57 microwatt
  const bad = F.twoPort(F.closeWires(0.05, [20, 80]), PORTS, f), b = accountOf(bad);
  assert.equal(b.passive, false); assert.deepEqual(b.flags, ['non-passive']);
  rel(b.accepted, -1.570230533e-6, 1e-6);
  for (const part of [...b.sources.items, b.loads, b.conductor, b.insulation, b.lines, b.known, b.field, b.radiated, b.remainder, b.ground]) assert.equal(part.share, null);
  // the far field of the same currents carries 3.33 microwatt away: the two paths differ by more than the total
  rel(b.radiated.power, 3.3315e-6, 1e-4); rel(b.remainder.power, -4.9018e-6, 1e-4);
  // per source the solver has +11.77 and -13.34 microwatt. They are kept as solved, in watts, and are explained as
  // not being a flow of power: neither figure is offered as "this source delivers" or "this source absorbs".
  rel(b.sources.items[0].power, 1.17671e-5, 1e-5); rel(b.sources.items[1].power, -1.33373e-5, 1e-5);
  assert.match(b.sources.why, /not passive/); assert.match(b.sources.why, /not a flow of power/);
  assert.match(b.notes[0], /-1\.570e-6 W/); assert.match(b.notes[0], /not passive and no shares are given/);
  assert.match(b.notes[1], /very close together with different segment lengths/);
  assert.doesNotMatch(b.notes.join(' '), /takes power/);
  // the solver's own warning looks at the sign of one source; it is as it was
  assert.ok(bad.weakest.warnings.some(w => NEGATIVE_R.test(w)));

  // 80/160: passive in total, and one source seems to take power. The far field holds 9 % more than is supplied,
  // so the account says the split between the sources is not reliable instead of reporting an absorbing source.
  const odd = F.twoPort(F.closeWires(0.05, [80, 160]), PORTS, f), o = accountOf(odd);
  assert.equal(o.passive, true); assert.deepEqual(o.flags, ['source-absorbs', 'over-unity', 'unresolved']);
  near(o.radiated.share, 1.08996, 1e-5); near(o.remainder.share, -0.08996, 1e-5);
  assert.match(o.notes[0], /the split between the sources is not reliable/); assert.doesNotMatch(o.notes[0], /can be a real condition/);
  assert.match(o.sources.why, /split between the sources is not reliable/);

  // equal segments: reciprocal, and the two sources supply the same, as the symmetry demands. The far field of this
  // weakly radiating mode still differs from the accepted power (1.8 % with 80/80, 14 % with the automatic taper):
  // reciprocity is restored, accuracy in this mode is not, and the account flags it.
  const even = F.twoPort(F.closeWires(0.05, [80, 80]), PORTS, f), e = accountOf(even);
  near(e.sources.items[0].share, 0.5, 1e-9); near(e.sources.items[1].share, 0.5, 1e-9);
  near(e.radiated.share, 0.98240, 1e-5); assert.deepEqual(e.flags, ['unresolved']);
  assert.match(e.sources.why, /split between the sources is not reliable/);
  const taper = F.twoPort(F.closeWires(0.05, [-1, -1]), PORTS, f), tp = accountOf(taper);
  near(tp.sources.items[0].share, 0.5, 1e-9); near(tp.radiated.share, 1.13742, 1e-5); assert.deepEqual(tp.flags, ['over-unity', 'unresolved']);
});

test('one source, the second wire passive: the far field exposes the defect in free space and over a perfect ground, not over real ground', () => {
  const run = (segs, ground) => {
    const m = F.closeWires(0.05, segs); m.sources = [F.src('w1c')]; m.ground = ground;
    for (const w of m.wires) w.z1 = w.z2 = ground.type ? 10 : 0;
    return F.account(m, f);
  };
  const FREE = { type: 0, height: 0 }, PEC = { type: 1, height: 0 }, REAL = { type: 2, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' };
  // [far field / accepted, flags] with 20/80 segments, with 80/80, with the automatic taper
  for (const [name, ground, pin] of [['free space', FREE, [1.054278, 0.999980, 0.999262]], ['perfect ground', PEC, [1.053900, 0.999939, 0.999237]]]) {
    const [bad, even, taper] = [[20, 80], [80, 80], [-1, -1]].map(s => run(s, ground));
    near(bad.b.radiated.share, pin[0], 2e-6, name + ', 20/80'); near(even.b.radiated.share, pin[1], 2e-6, name + ', 80/80'); near(taper.b.radiated.share, pin[2], 2e-6, name + ', taper');
    // 5.4 % more in the far field than the source supplies, with nothing that could absorb or supply power: flagged
    assert.deepEqual(bad.b.flags, ['over-unity', 'unresolved'], name); assert.equal(bad.b.remainder.kind, 'unresolved');
    assert.match(bad.b.notes.join(' '), /more than the sources supply/); assert.match(bad.b.notes.join(' '), /numerically unreliable \(segmentation, very close wires\)/);
    assert.deepEqual(even.b.flags, [], name); assert.deepEqual(taper.b.flags, [], name);
    // the solver itself is silent in all three, and the input impedance moves by about 5 % in resistance
    for (const r of [bad, even, taper]) assert.deepEqual(r.res.warnings, [], name);
    near(bad.res.sources[0].R / even.res.sources[0].R, 0.951, 2e-3, name + ', feed resistance 20/80 over 80/80');
  }
  // Recorded limitation: over real ground the same excess is inside "ground and unresolved" (21.2 % instead of 25.2 %),
  // because ground loss is not computed on its own. Nothing is flagged, and nothing can be from the power alone.
  const [bad, even] = [[20, 80], [80, 80]].map(s => run(s, REAL));
  near(bad.b.radiated.share, 0.787972, 2e-6); near(bad.b.remainder.share, 0.212028, 2e-6);
  near(even.b.radiated.share, 0.747545, 2e-6); near(even.b.remainder.share, 0.252455, 2e-6);
  assert.equal(bad.b.remainder.kind, 'ground+unresolved'); assert.equal(bad.b.ground.power, null);
  assert.deepEqual(bad.b.flags, []); assert.deepEqual(even.b.flags, []);
});
