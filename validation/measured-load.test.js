// Measured Z(f) loads (load type 4): a one-port whose series R + jX between the two terminals of its gap comes from a
// table of measured rows [f MHz, R ohm, X ohm]. Between two rows R and X are each linear in frequency; outside the
// table nothing is extrapolated; the whole table is checked on every use, and a bad row is refused, never repaired.
const assert = require('node:assert/strict');
const test = require('node:test');
require('../engine.js');

const TABLE = [[7, 400, -50], [7.1, 410, -45], [7.2, 420, -40]];
// a horizontal wire fed in its centre, a vertical wire down from that point and a short tail hanging from one end
const model = (loads, freq = 7.1) => ({ name: 'Measured load', freq, wires: [
  { x1: 0, y1: -10, z1: 10, x2: 0, y2: 10, z2: 10, r: 0.001, seg: 41 },
  { x1: 0, y1: 0, z1: 10, x2: 0, y2: 0, z2: 0.5, r: 0.003, seg: 21 },
  { x1: 0, y1: -10, z1: 10, x2: 0, y2: -10, z2: 8, r: 0.001, seg: 5 }],
sources: [{ pos: 'w1c', phase: 0, mag: 1, ratio: 1 }], loads, tls: [], objects: [],
seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 }, ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 1, z0: 50, comment: '' });
const measured = (zf, pos = 'w2c') => ({ pos, type: 4, zf });
const fixed = (R, X, pos = 'w2c') => ({ pos, type: 1, R, X });
const solution = r => [r.N, r.sources, r.Pin, Array.from(r.halfRe), Array.from(r.halfIm)];

test('the table at a frequency: the row itself at a row, R and X each linear in frequency between two rows', () => {
  const ld = measured(TABLE);
  TABLE.forEach(([f, R, X]) => assert.deepEqual(MM.measuredZ(ld, f, 0), [R, X], f + ' MHz'));
  for (const [f, R, X] of [[7.05, 405, -47.5], [7.025, 402.5, -48.75], [7.15, 415, -42.5], [7.19, 419, -40.5]]) {
    const z = MM.measuredZ(ld, f, 0);
    assert.ok(Math.abs(z[0] - R) < 1e-9 && Math.abs(z[1] - X) < 1e-9, f + ' MHz: ' + z);
  }
  // R and X each on their own straight line: a reactance that changes sign between two rows passes through 0
  const s = [[1, 10, -100], [2, 30, 100]];
  assert.deepEqual(MM.measuredZ(measured(s), 1.5, 0), [20, 0]);
});

test('outside the table nothing is extrapolated, and a table of one row holds at that frequency only', () => {
  const ld = measured(TABLE);
  for (const f of [6.99, 7.21, 3.6, 14.2])
    assert.throws(() => MM.measuredZ(ld, f, 1), new RegExp('Load 2 \\(w2c\\): the measured Z\\(f\\) table covers 7 to 7\\.2 MHz; ' + String(f).replace('.', '\\.') + ' MHz is outside it\\. Measured data is not extrapolated\\.'));
  // a relative 1e-9 at the two end rows is rounding: the end row as it is
  assert.deepEqual(MM.measuredZ(ld, 7 * (1 - 5e-10), 0), [400, -50]);
  assert.deepEqual(MM.measuredZ(ld, 7.2 * (1 + 5e-10), 0), [420, -40]);
  assert.throws(() => MM.measuredZ(ld, 7.2 * (1 + 2e-9), 0), /7\.2000000144 MHz is outside it/);
  assert.deepEqual(MM.measuredZ(measured([[7.1, 50, 5]]), 7.1, 0), [50, 5]);
  assert.throws(() => MM.measuredZ(measured([[7.1, 50, 5]]), 7.11, 0), /covers 7\.1 MHz only; 7\.11 MHz is outside it/);
});

test('a solve outside the table is refused before anything is solved, also for a load that is not on a wire', () => {
  assert.throws(() => MM.solve(model([fixed(22, 0, 'w3c'), measured(TABLE)]), 3.6), /Load 2 \(w2c\): the measured Z\(f\) table covers 7 to 7\.2 MHz; 3\.6 MHz is outside it/);
  assert.throws(() => MM.solve(model([measured(TABLE, 'w9c')]), 14.2), /Load 1 \(w9c\): the measured Z\(f\) table covers/);
  assert.throws(() => MM.analyze(model([measured(TABLE)]), 7.3, { eff: true }), /7\.3 MHz is outside it/);
});

test('the whole table is checked on every use: a bad row is refused by its number and never repaired', () => {
  const bad = [
    [[], /Load 1 \(w2c\) has no measured Z\(f\) table: load type 4 needs zf, a list of \[frequency MHz, R ohm, X ohm\] rows\./],
    [null, /has no measured Z\(f\) table/],
    ['7, 400, -50', /has no measured Z\(f\) table/],
    [[[7, 400]], /Load 1 \(w2c\): measured Z\(f\) table row 1 must be \[frequency MHz, R ohm, X ohm\], three finite numbers\./],
    [[[7, 400, -50, 0]], /row 1 must be \[frequency MHz, R ohm, X ohm\]/],
    [[[7, 400, -50], [7.1, NaN, -45]], /row 2 must be/],
    [[[7, 400, -50], [7.1, 410, Infinity]], /row 2 must be/],
    [[[7, 400, -50], ['7.1', 410, -45]], /row 2 must be/],
    [[[7, 400, -50], null], /row 2 must be/],
    [[[0, 400, -50], [7, 400, -50]], /row 1: the frequency must be above 0 MHz/],
    [[[7, 400, -50], [7, 410, -45]], /row 2: frequencies must increase \(7 MHz after 7 MHz\)/],
    [[[7.1, 400, -50], [7, 410, -45]], /row 2: frequencies must increase \(7 MHz after 7\.1 MHz\)/],
    [[[7, 400, -50], [7.1, -0.001, -45], [7.2, 420, -40]], /row 2 \(7\.1 MHz\) has R = -0\.001 ohm\. A negative resistance is not passive; measured data is not repaired here/],
    // a bad row far from the frequency asked for is refused just the same
    [[[7, 400, -50], [7.1, 410, -45], [7.2, -1, -40]], /row 3 \(7\.2 MHz\) has R = -1 ohm/]
  ];
  for (const [zf, re] of bad) {
    const ld = measured(zf), copy = structuredClone(ld);
    assert.throws(() => MM.measuredZ(ld, 7.01, 0), re, JSON.stringify(zf));
    assert.throws(() => MM.solve(model([ld]), 7.01), re);
    assert.deepEqual(ld, copy, 'the table is left as it was');
  }
  assert.throws(() => MM.solve(model([{ pos: 'w2c', type: 4 }]), 7.1), /Load 1 \(w2c\) has no measured Z\(f\) table/);
});

test('between two passive rows the load stays passive', () => {
  const zf = [[1, 0, 300], [2, 50, -300], [3, 0, 0], [4, 1e-3, 1e4]];
  for (let f = 1; f <= 4; f += 1 / 256) {
    const [R] = MM.measuredZ(measured(zf), f, 0);
    assert.ok(R >= 0, f + ' MHz: R ' + R);
  }
});

test('in a solve a measured load is exactly the R + jX that its table gives at that frequency', () => {
  for (const f of [7, 7.025, 7.05, 7.1, 7.15, 7.2]) {
    const [R, X] = MM.measuredZ(measured(TABLE), f, 1);
    const m = model([fixed(22, 0, 'w3c'), measured(TABLE)]), r = model([fixed(22, 0, 'w3c'), fixed(R, X)]);
    const a = MM.solve(m, f), b = MM.solve(r, f);
    assert.deepEqual(solution(a), solution(b), f + ' MHz');
    assert.deepEqual(a.warnings, b.warnings);
    const ea = MM.analyze(m, f, { eff: true }).eff, eb = MM.analyze(r, f, { eff: true }).eff;
    assert.deepEqual(ea, eb);
    // the power the load takes: |I|^2 R / 2 of its own current, never negative
    const P = ea.loads[1].f * ea.Pin;
    assert.ok(P >= 0 && Math.abs(P - 0.5 * R * ea.loads[1].I ** 2) <= 1e-12 * ea.Pin, f + ' MHz: ' + P);
  }
});

test('a measured load that cannot act says so; other load types stay as they were', () => {
  const none = MM.solve(model([]), 7.1);
  const off = MM.solve(model([measured(TABLE, 'w9c')]), 7.1);
  assert.deepEqual(solution(off), solution(none));
  assert.deepEqual(off.warnings, none.warnings.concat('Load 1 (w9c), a measured Z(f) table, is not a position on a wire of this model. It was left out.'));
  const end = MM.solve(model([measured(TABLE, 'w3e')]), 7.1);
  assert.deepEqual(solution(end), solution(none));
  assert.deepEqual(end.warnings, none.warnings.concat('Load 1 (w3e), a measured Z(f) table, sits on a free wire end: no current can flow through it, so it has no effect. Put it inside a wire or where two wires meet.'));
  assert.deepEqual(MM.solve(model([fixed(5, 0, 'w9c'), fixed(5, 0, 'w3e')]), 7.1).warnings, none.warnings);
});

test('in a .maa file MMANA-GAL gets the value of the table at the design frequency, or its nearest end row', () => {
  const row = (freq, zf) => MM.toMAA(model([measured(zf)], freq)).split('\r\n').find(l => /^w2c,/.test(l));
  assert.equal(row(7.1, TABLE), 'w2c,\t1,\t410,\t-45');
  assert.equal(row(7.05, TABLE), 'w2c,\t1,\t405,\t-47.5');
  assert.equal(row(3.6, TABLE), 'w2c,\t1,\t400,\t-50', 'below the table: its first row');
  assert.equal(row(14.2, TABLE), 'w2c,\t1,\t420,\t-40', 'above the table: its last row');
  assert.equal(row(7.1, []), 'w2c,\t1,\t0,\t0', 'no usable table: 0 + j0');
  assert.equal(row(7.1, [[7, NaN, -50]]), 'w2c,\t1,\t0,\t0');
});
