// Opt-in mesh-convergence check (convergence.js): the resonance comparison. It exists only when a frequency
// window is given, costs a bounded number of solves, and checks the connection graph on every one of them.
// Run: node --test tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const ROOT = path.join(__dirname, '..');
require(path.join(ROOT, 'engine.js'));
require(path.join(ROOT, 'convergence.js'));
const MM = globalThis.MM, SC = globalThis.SWConvergence;
const FX = require('./fixtures/convergence-fixtures.js');

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ' expected ' + b + ' ± ' + tol + ', got ' + a);
function spy() {
  const calls = [];
  return { calls, engine: Object.assign({}, MM, { solve(m, f) { calls.push(f); return MM.solve(m, f); } }) };
}
// a 10 m centre-fed dipole in free space, tapered automatic segmentation
const dipole = (seg = -1) => FX.freeSpace([FX.wire(0, -5, 0, 0, 5, 0, seg)], [{ pos: 'w1c', phase: 0, mag: 1 }]);
const F = 14.2;

test('resonance is not looked for unless a frequency window is given', () => {
  const s = spy(), report = SC.run(dipole(), F, { engine: s.engine });
  assert.equal(report.resonance, null);
  assert.deepEqual(s.calls, [F, F, F], 'three solves, all at the calculation frequency');
  assert.ok(report.levels.every(l => l.resonance === undefined));
});

test('resonance in an explicit window: one crossing per level, a bounded number of solves, compared between levels', () => {
  const s = spy(), report = SC.run(dipole(), F, { engine: s.engine, window: { from: 13.5, to: 15 } });
  const rz = report.resonance;
  assert.deepEqual(rz.window, { from: 13.5, to: 15 });
  assert.equal(rz.levels.length, 3);
  rz.levels.forEach(l => {
    assert.equal(l.status, 'ok');
    assert.ok(l.f > 13.5 && l.f < 15);
    assert.ok(Math.abs(l.x) <= 0.01 || l.resolved, 'the crossing is resolved');
    assert.equal(l.rising, true, 'series resonance: the reactance rises through zero');
    assert.ok(l.solves <= rz.points + rz.iterations);
  });
  assert.equal(rz.points, 5); assert.equal(rz.iterations, 6);
  assert.ok(s.calls.length <= 3 * (1 + rz.points + rz.iterations), 'bounded cost: ' + s.calls.length + ' solves');
  assert.ok(s.calls.every(f => f === F || (f >= 13.5 && f <= 15)), 'every extra solve is inside the window');
  // the resonance of this dipole moves by less than a kHz between the levels: 14.5423, 14.5431, 14.5424 MHz
  near(rz.levels[0].f, 14.5423, 0.0003); near(rz.levels[1].f, 14.5431, 0.0003); near(rz.levels[2].f, 14.5424, 0.0003);
  assert.equal(rz.steps.length, 2);
  near(rz.steps[1].pct, 100 * (rz.levels[2].f - rz.levels[1].f) / rz.levels[1].f, 1e-12);
  assert.ok(Math.abs(rz.steps[1].pct) < SC.GATES.resonancePct);
  assert.equal(rz.verdict, 'converged');
  assert.equal(report.verdict, 'converged');
  // the page's own resonance search finds the same frequency on the level 1 mesh
  const x = MM.solve(dipole(), rz.levels[0].f).sources[0].X;
  assert.ok(Math.abs(x) < 0.05, 'X at the reported level 1 resonance: ' + x);
});

test('resonance: a window without a crossing, or with several, is marked unavailable and leaves the rest standing', () => {
  const none = SC.run(dipole(), F, { window: { from: 10, to: 11 } });
  assert.equal(none.resonance.verdict, 'unavailable');
  assert.ok(none.resonance.levels.every(l => l.status === 'none'));
  assert.match(none.resonance.reasons.join(' '), /no resonance/i);
  assert.equal(none.verdict, 'converged', 'impedance and gain are still judged');
  assert.match(none.notes.join(' '), /resonance was not compared/i);
  const several = SC.run(dipole(), F, { window: { from: 13, to: 45 } });
  assert.equal(several.resonance.verdict, 'unavailable');
  assert.ok(several.resonance.levels.some(l => l.status === 'several'));
  assert.match(several.resonance.reasons.join(' '), /narrow the window/i);
  const bad = SC.run(dipole(), F, { window: { from: 15, to: 14 } });
  assert.equal(bad.resonance.verdict, 'unavailable');
  assert.match(bad.resonance.reasons.join(' '), /window/i);
  assert.equal(bad.verdict, 'converged');
});

test('resonance: a resonance that moves more than the gate makes the check unconverged', () => {
  // with a much tighter gate the 0.7 kHz of this dipole are too much
  const report = SC.run(dipole(), F, { window: { from: 13.5, to: 15 }, gates: { resonancePct: 0.001 } });
  assert.equal(report.resonance.verdict, 'unconverged');
  assert.equal(report.verdict, 'unconverged');
  assert.match(report.reasons.join(' '), /resonan/i);
});

test('resonance: the connection graph is checked on every solve of the window', () => {
  // automatic even division: the 10 m wire gets ceil(1.334 f) segments, twice and four times that at the finer
  // levels. At 14.9 MHz all three counts are even and the branch is connected; at 14.0 MHz level 1 has 19.
  const tee = FX.tee({ main: 0, feed: 0, branch: 0 });
  const plain = SC.run(tee, 14.9);
  assert.ok(plain.levels.every(l => l.equivalent), 'connected at the calculation frequency on all levels');
  const report = SC.run(tee, 14.9, { window: { from: 14.0, to: 15.5 } });
  assert.equal(report.verdict, 'topology-changed');
  assert.equal(report.levels[0].equivalent, false);
  assert.match(report.levels[0].diff.join(' '), /14 MHz/);
  assert.equal(report.plan.equivalent, false, 'already visible in the plan');
});

test('resonance: the plan budgets the largest mesh of the window', () => {
  const m = dipole(0);
  const at = SC.plan(m, F), wide = SC.plan(m, F, { window: { from: 14, to: 100 } });
  assert.deepEqual(wide.levels.map(l => l.unknowns), at.levels.map(l => l.unknowns), 'unknowns at the calculation frequency');
  assert.ok(wide.levels[2].maxUnknowns > 5 * at.levels[2].unknowns, 'about seven times as many at 100 MHz');
  assert.equal(at.levels[2].maxUnknowns, at.levels[2].unknowns);
  const s = spy(), report = SC.run(m, F, { engine: s.engine, window: { from: 14, to: 100 }, budget: { unknowns: 300 } });
  assert.equal(s.calls.length, 0); assert.equal(report.verdict, 'unavailable');
  // the refusal says at which frequency the mesh is that large: the table shows the mesh of the calculation frequency
  assert.equal(wide.levels[2].maxAt, 100); assert.equal(at.levels[2].maxAt, F);
  assert.equal(report.reasons[0], 'Level 3 needs ' + wide.levels[2].maxUnknowns + ' unknowns at 100 MHz (' + wide.levels[2].unknowns + ' at ' + F + ' MHz); the budget is 300.');
  const tight = SC.plan(m, F, { window: { from: 14, to: 100 }, budget: { memoryBytes: 2 * 1024 * 1024 } });
  assert.deepEqual(tight.reasons, ['Level 3 needs about 4 MiB of matrix memory at 100 MHz; the budget is 2 MiB.']);
  // without a window, or when the largest mesh is the one at the calculation frequency, no frequency is named
  assert.equal(SC.plan(m, F, { budget: { unknowns: 50 } }).reasons[0], 'Level 3 needs 75 unknowns; the budget is 50.');
  assert.equal(SC.plan(m, 100, { window: { from: 14, to: 100 }, budget: { unknowns: 300 } }).reasons[0], 'Level 3 needs ' + wide.levels[2].maxUnknowns + ' unknowns; the budget is 300.');
  // without the window the same budget is enough. (This evenly divided dipole is then judged on its numbers:
  // its reactance moves by 1.04 ohm and again by 1.05 ohm, so it is not called converged.)
  const narrow = SC.run(m, F, { budget: { unknowns: 300 } });
  assert.deepEqual(narrow.levels.map(l => l.ok), [true, true, true]);
  assert.equal(narrow.verdict, 'unconverged');
  assert.match(narrow.reasons.join(' '), /did not shrink with refinement: 1\.099 Ω, then 1\.065 Ω/);
});

test('resonance: a graph that changes inside the window is found by its key, whatever the wording function returns', () => {
  // a signature whose key depends on the frequency of the mesh, with a difference function that has nothing to say
  const byBand = mesh => ({ key: mesh.f < 14 ? 'low' : 'high' });
  const report = SC.run(dipole(), F, { window: { from: 13.5, to: 15 }, signature: byBand, signatureDiff: () => [] });
  assert.equal(report.plan.equivalent, false);
  assert.equal(report.verdict, 'topology-changed');
  assert.ok(report.levels.every(l => l.equivalent === false), 'every level meets the other key inside the window');
  assert.ok(report.levels.every(l => l.diff.length > 0), 'and says so, even without wording');
  assert.equal(report.resonance.verdict, 'topology-changed');
  // the same signature without a window never leaves the upper band
  assert.equal(SC.run(dipole(), F, { signature: byBand, signatureDiff: () => [] }).verdict, 'converged');
});

test('resonance: cancelling during the window search stops the solves', () => {
  const s = spy(); let stop = false;
  const report = SC.run(dipole(), F, { engine: s.engine, window: { from: 13.5, to: 15 }, cancelled: () => stop, onProgress: ev => { if (ev.type === 'window') stop = true; } });
  assert.equal(report.cancelled, true);
  assert.equal(s.calls.length, 1, 'only the level 1 solve at the calculation frequency');
});
