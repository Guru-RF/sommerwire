/* Sommerwire — by ON9PK Koen Van den Heuvel. Upstream material: Unlicense. Original RF.Guru fork contributions: Apache-2.0. See repository LICENSE for scope and earlier grants. */
/* Opt-in mesh-convergence check (convergence.js), RF.Guru fork contribution: the controlled cases and the DX
 * Commander, as numbers. Writes results.json next to this file.
 *   node validation/convergence/study.js          about 20 s
 * tests/convergence-study.test.js runs the same cases and compares them with the stored file. */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
require(path.join(ROOT, 'engine.js'));
require(path.join(ROOT, 'convergence.js'));
const root = globalThis, SC = globalThis.SWConvergence;
const FX = require(path.join(ROOT, 'tests', 'fixtures', 'convergence-fixtures.js'));

const F = 14.175, MIB = 1024 * 1024;
const r6 = v => (Number.isFinite(v) ? +v.toPrecision(9) : v);
const groundPlane = () => FX.freeSpace([FX.wire(0, 0, 0, 0, 0, 5.05, -1), FX.wire(0, 0, 0, 3.6, 0, -3.6, -1), FX.wire(0, 0, 0, -3.6, 0, -3.6, -1),
  FX.wire(0, 0, 0, 0, 3.6, -3.6, -1), FX.wire(0, 0, 0, 0, -3.6, -3.6, -1)], [{ pos: 'w1b', phase: 0, mag: 1 }]);
const dist = (a, b) => Math.hypot(a.sources[0].R - b.sources[0].R, a.sources[0].X - b.sources[0].X);

// what is kept of a report: everything that does not depend on the machine
function digest(report) {
  return { policy: report.policy, verdict: report.verdict, reasons: report.reasons,
    levels: report.levels.map(l => (l.ok ? { unknowns: l.unknowns, segments: l.segments, MiB: Math.round(l.bytes / MIB), Z: l.sources.map(s => [r6(s.R), r6(s.X)]), pin: r6(l.pin), gain: r6(l.gain),
      minSegRadius: r6(l.minSegRadius), equivalent: l.equivalent, diff: l.diff } : { error: l.error })),
    steps: report.steps.map(s => ({ dZ: r6(s.dZ), magPct: r6(s.magPct), phaseDeg: r6(s.phaseDeg), gainDb: r6(s.gainDb) })),
    unrefined: SC.wireList(report.unrefined),
    targeted: report.targeted ? { refined: SC.wireList(report.targeted.refined), quiet: SC.wireList(report.targeted.quiet), beside: SC.wireList(report.targeted.beside) } : undefined };
}
const big = { timeMs: 3600000 };          // the study must not depend on how fast this machine is
const dipole = (seg = -1) => FX.freeSpace([FX.wire(0, -5, 0, 0, 5, 0, seg)], [{ pos: 'w1c', phase: 0, mag: 1 }]);
// a tapered dipole with, a metre away, a 10 cm wire that stays one segment on every level
const dipoleAndStub = () => FX.freeSpace([FX.wire(0, -5, 0, 0, 5, 0, -1), FX.wire(1, -0.05, 0, 1, 0.05, 0, 0)], [{ pos: 'w1c', phase: 0, mag: 1 }]);
// the resonance comparison of a check that was given a frequency window
function resonance(report) {
  const rz = report.resonance;
  return { policy: report.policy, verdict: report.verdict, window: rz.window, points: rz.points, iterations: rz.iterations, resonanceVerdict: rz.verdict,
    levels: rz.levels.map(l => ({ status: l.status, MHz: r6(l.f), solves: l.solves })), steps: rz.steps.map(st => ({ pct: r6(st.pct) })) };
}

function dx(f) {
  const model = FX.dxCommander();
  const uniform = SC.run(model, f, { budget: big }), targeted = SC.run(model, f, { policy: 'targeted', budget: big });
  // the targeted ladder continued one step, to see what the "fine comparison" is worth
  const further = SC.run(model, f, { policy: 'targeted', scales: [1, 4, 8], budget: big });
  const fine = uniform.levels[2], u2 = uniform.levels[1], t3 = targeted.levels[2], t8 = further.levels[2];
  return { f, uniform: digest(uniform), targeted: digest(targeted),
    comparableCost: { fineComparison: 'uniform level 3, ' + fine.unknowns + ' unknowns: a finer mesh of the same solver, not ground truth',
      uniformLevel2: { unknowns: u2.unknowns, ohmFromFine: r6(dist(u2, fine)) }, targetedLevel3: { unknowns: t3.unknowns, ohmFromFine: r6(dist(t3, fine)) } },
    targetedTimes8: { unknowns: t8.unknowns, Z: [r6(t8.sources[0].R), r6(t8.sources[0].X)], minSegRadius: r6(t8.minSegRadius), ohmFromFine: r6(dist(t8, fine)), ohmFromTargetedLevel3: r6(dist(t8, t3)) } };
}

function study() {
  return {
    about: 'Opt-in mesh-convergence check (convergence.js): three levels at 1x, 2x and 4x the model\'s segmentation density. Simulated figures of one solver on finer meshes; none of them is a measurement.',
    gates: SC.GATES,
    junction: {
      groundPlane: digest(SC.run(groundPlane(), F)),
      teeSplit: digest(SC.run(FX.teeSplit(), F)),
      teeUnbrokenTapered: digest(SC.run(FX.tee({ main: -1, feed: -1, branch: -1 }), F)),
      teeUnbroken21: digest(SC.run(FX.tee({ main: 21 }), F))
    },
    closePair: {
      weakMode20and80: digest(SC.run(FX.closePair({ n1: 20, n2: 80, sources: FX.WEAK_MODE }), F)),
      weakMode80and80: digest(SC.run(FX.closePair({ n1: 80, n2: 80, sources: FX.WEAK_MODE }), F)),
      oneFeed20and80: digest(SC.run(FX.closePair({ n1: 20, n2: 80 }), F)),
      oneFeed80and80: digest(SC.run(FX.closePair({ n1: 80, n2: 80 }), F))
    },
    // levels that are not finer are refused; wires that cannot be cut finer are named
    refinement: {
      loop16sidesEven: digest(SC.run(FX.ring({ seg: 0 }), 3.6)),
      loop16sidesEvenReference: { note: 'single solves of the same loop: X of source 1 with 1, 4 and 16 segments per side', X: [0, 4, 16].map(n => r6(root.MM.solve(FX.ring({ seg: n }), 3.6).sources[0].X)) },
      loop16sidesTapered: digest(SC.run(FX.ring({ seg: -1 }), 3.6)),
      dipoleAndOneSegmentStub: digest(SC.run(dipoleAndStub(), 14.2))
    },
    // the trend rule on one 10 m dipole at 14.2 MHz: evenly divided, 21 and 41 fixed segments, tapered
    trend: {
      dipoleEven: digest(SC.run(dipole(0), 14.2)),
      dipole21: digest(SC.run(dipole(21), 14.2)),
      dipole41: digest(SC.run(dipole(41), 14.2)),
      dipoleTapered: digest(SC.run(dipole(), 14.2))
    },
    resonance: {
      dipole10m: resonance(SC.run(dipole(), 14.2, { window: { from: 13.5, to: 15 }, budget: big })),
      dxCommanderTargeted: resonance(SC.run(FX.dxCommander(), 7.15, { policy: 'targeted', window: { from: 7.0, to: 7.8 }, budget: big }))
    },
    dxCommander: { '7.15': dx(7.15), '14.175': dx(14.175) }
  };
}

module.exports = { study, digest, groundPlane };
if (require.main === module) {
  const t0 = Date.now(), out = study();
  fs.writeFileSync(path.join(__dirname, 'results.json'), JSON.stringify(out, null, 1) + '\n');
  console.log('wrote results.json in ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s');
  for (const f of ['7.15', '14.175']) {
    const d = out.dxCommander[f], c = d.comparableCost;
    console.log('DX Commander ' + f + ' MHz: uniform ' + d.uniform.levels.map(l => l.unknowns).join('/') + ' ' + d.uniform.verdict + ', targeted ' + d.targeted.levels.map(l => l.unknowns).join('/') + ' ' + d.targeted.verdict +
      '; from the fine comparison: uniform level 2 ' + c.uniformLevel2.ohmFromFine.toFixed(3) + ' ohm, targeted level 3 ' + c.targetedLevel3.ohmFromFine.toFixed(3) + ' ohm; targeted x8 moves on by ' + d.targetedTimes8.ohmFromTargetedLevel3.toFixed(3) + ' ohm');
  }
}
