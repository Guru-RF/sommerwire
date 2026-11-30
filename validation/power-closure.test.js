// Energy account (MM.power), reference fixtures 1: controls where every watt has a known place.
// Free space and perfect ground absorb nothing, so there the accepted power must be found again as the listed losses
// plus the far field: two independent paths (currents at the terminals, pattern at infinity). The references are
// circuit theory and that closure; no measured data is involved. Fixtures: validation/power/fixtures.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('./power/fixtures.js');
const MM = F.MM;

const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, (what || '') + ': ' + a + ' vs ' + b + ' (tolerance ' + tol + ')');
const f = 14.175;

test('free space, known losses: the listed losses plus the far field are the accepted power within 1 %', () => {
  const lossless = F.account(F.dipole({}), f), z0 = lossless.res.sources[0];
  near(lossless.b.radiated.share, 0.9993503, 2e-7, 'lossless dipole');
  assert.equal(lossless.b.known.power, 0); assert.equal(lossless.b.conductor.lossless, true);
  const controls = [
    // name, model, pinned shares { loads, conductor, insulation, radiated }
    ['50 ohm in the feed point', F.dipole({ loads: [F.R('w1c', 50)] }), { loads: 0.4300487, conductor: 0, insulation: 0, radiated: 0.5695811 }],
    ['copper wire', F.dipole({ material: 1 }), { loads: 0, conductor: 0.0116239, insulation: 0, radiated: 0.9877328 }],
    ['galvanised steel wire', F.dipole({ material: 4 }), { loads: 0, conductor: 0.2673820, insulation: 0, radiated: 0.7321155 }],
    ['lossy insulation', F.dipole({ ins: { t: 1, er: 3, tand: 0.05 } }), { loads: 0, conductor: 0, insulation: 0.0151551, radiated: 0.9842057 }],
    ['resistor, copper and insulation', F.dipole({ material: 1, loads: [F.R('w1c', 50)], ins: { t: 1, er: 3, tand: 0.05 } }), { loads: 0.4148252, conductor: 0.0066771, insulation: 0.0087673, radiated: 0.5693599 }]
  ];
  for (const [name, m, pin] of controls) {
    const { res, b } = F.account(m, f);
    assert.deepEqual(res.warnings, [], name);
    for (const k of ['loads', 'conductor', 'insulation', 'radiated']) near(b[k].share, pin[k], 2e-7, name + ', ' + k);
    // the acceptance figure: closure within 1 %; these controls close within 0.07 %
    near(b.known.share + b.radiated.share, 1, 0.01, name + ', closure');
    near(b.known.share + b.radiated.share, 1, 7e-4, name + ', closure as it is today');
    // what is left is labelled for what it is, and no ground loss is invented
    assert.equal(b.remainder.kind, 'unresolved'); assert.equal(b.remainder.label, 'Unresolved');
    near(b.remainder.share, 1 - b.known.share - b.radiated.share, 1e-12, name + ', remainder');
    assert.equal(b.ground.power, 0); assert.equal(b.radiated.domain, 'sphere');
    assert.deepEqual(b.flags, [], name);
  }
  // each known loss against a second route
  //  resistor in series with the feed point: same current, so its share is R / R feed, and the wire is unchanged
  const r50 = F.account(controls[0][1], f);
  near(r50.b.loads.share, 50 / r50.res.sources[0].R, 1e-12, 'resistor share');
  near(r50.res.sources[0].R - z0.R, 50, 1e-9, 'feed resistance rises by the resistor');
  near(r50.b.radiated.share, lossless.b.radiated.share * (1 - r50.b.loads.share), 1e-9, 'the rest radiates as before');
  //  copper: the rise of the feed resistance over the lossless wire (within 1 % of the figure), and the textbook
  //  estimate for a sinusoidal current, Rs/(2 pi a) (L/2 - sin(kL)/2k) / sin^2(kL/2) (within 6 %)
  const cu = F.account(controls[1][1], f), dR = cu.res.sources[0].R - z0.R;
  near(dR / cu.res.sources[0].R / cu.b.conductor.share, 1, 0.01, 'copper, feed resistance route');
  const k = 2 * Math.PI * f / F.C0, L = 10, a = 0.001, Rs = Math.sqrt(Math.PI * f * 1e6 * 4e-7 * Math.PI / MM.MATERIALS[1].sigma);
  const Rsin = Rs / (2 * Math.PI * a) * (L / 2 - Math.sin(k * L) / (2 * k)) / Math.sin(k * L / 2) ** 2;
  near(Rsin / (z0.R + Rsin) / cu.b.conductor.share, 1, 0.06, 'copper, sinusoidal current estimate');
});

test('free space, lossy line that is not matched: the line loss is the textbook figure and the rest radiates', () => {
  // a 10 m dipole fed through a lossy line from a source on a short stub 100 m away; the line sees the dipole's own
  // impedance Z, so with G the reflection coefficient of Z on the line and A the matched loss as a power ratio the
  // dipole receives (1 - |G|^2) / (A - |G|^2 / A) of what the line accepts
  const alone = F.account(F.dipole({}), f), Z = [alone.res.sources[0].R, alone.res.sources[0].X];
  for (const [db, len, z0, pinLine] of [[3, 20, 50, 0.1542726], [10, 30, 50, 0.5412695], [6, 40, 300, 0.6088324]]) {
    const m = F.M({ wires: [F.W(0, -5, 0, 0, 5, 0), F.W(100, 0, 0, 100.2, 0, 0, 2)], sources: [F.src('w2c')], tls: [{ p1: 'w2c', p2: 'w1c', z0, vf: 0.66, len, rev: false, loss: db, lossF: 0 }] });
    const { res, b } = F.account(m, f), what = db + ' dB/100 m, ' + len + ' m, ' + z0 + ' ohm';
    assert.deepEqual(res.warnings, [], what);
    const A = Math.pow(10, db * len / 100 / 10), G2 = ((Z[0] - z0) ** 2 + Z[1] ** 2) / ((Z[0] + z0) ** 2 + Z[1] ** 2), through = (1 - G2) / (A - G2 / A);
    near(b.lines.share, 1 - through, 1e-6, what + ', line loss against theory');
    near(b.lines.share, pinLine, 2e-7, what + ', line loss');
    near(b.radiated.share, through * alone.b.radiated.share, 1e-6, what + ', far field');
    near(b.lines.share + b.radiated.share, 1, 0.01, what + ', closure');
    assert.equal(b.loads.power, 0); assert.equal(b.conductor.power, 0);
    assert.deepEqual(b.flags, []);
  }
});

test('perfect ground, lossless: the far field over the sky approaches the accepted power as the angular grid is refined', () => {
  const grids = [[6, 12], [3, 6], [2, 5], [1, 4], [0.5, 1]];
  const cases = [
    ['5.1 m vertical on the ground', F.verticalOnPec(), [0.9990698, 0.9997539, 0.9998807, 0.9999569, 0.9999759], 3e-5],
    ['10 m dipole at 10 m', F.dipoleOverPec(10), [0.9985122, 0.9991329, 0.9992481, 0.9993172, 0.9993345], 7e-4],
    ['10 m dipole at 30 m', F.dipoleOverPec(30), [0.9991135, 0.9992891, 0.9993229, 0.9993435, 0.9993486], 7e-4]
  ];
  for (const [name, m, pin, left] of cases) {
    const res = MM.solve(m, f), pat = MM.makePattern(res, m);
    assert.deepEqual(res.warnings, [], name);
    const closure = grids.map(([de, da]) => MM.power.radiated(res, m, { de, da, pat }).power / res.Pin);
    closure.forEach((c, i) => near(c, pin[i], 2e-7, name + ', ' + grids[i].join(' x ') + ' degrees'));
    for (let i = 1; i < closure.length; i++) assert.ok(Math.abs(1 - closure[i]) < Math.abs(1 - closure[i - 1]), name + ': closer to one at ' + grids[i].join(' x '));
    near(closure[closure.length - 1], 1, left, name + ', finest grid');
    // the account on the grid the page uses (1 x 4 degrees): the mirror absorbs nothing, the rest is numerical
    const { b } = F.account(m, f);
    near(b.radiated.share, pin[3], 2e-7, name + ', account');
    assert.equal(b.radiated.domain, 'sky'); assert.equal(b.remainder.kind, 'unresolved'); assert.equal(b.ground.power, 0);
    near(b.remainder.share, 0, 1e-3, name + ', remainder'); assert.deepEqual(b.flags, []);
  }
});

test('what is left in free space is the mesh: it shrinks as the segments do, which is why it is labelled numerical', () => {
  // the same lossless dipole with a fixed number of equal segments
  const pin = [[11, 0.9985670], [21, 0.9995339], [41, 0.9998869], [81, 0.9999855], [161, 1.0000089]];
  const left = pin.map(([seg, c]) => {
    const { b } = F.account(F.dipole({ wires: [F.W(0, -5, 0, 0, 5, 0, seg)] }), f);
    near(b.radiated.share, c, 2e-7, seg + ' segments');
    return Math.abs(b.remainder.share);
  });
  for (let i = 1; i < left.length; i++) assert.ok(left[i] < left[i - 1], pin[i][0] + ' segments: ' + left[i] + ' against ' + left[i - 1]);
  assert.ok(left[left.length - 1] < 2e-5);
});
