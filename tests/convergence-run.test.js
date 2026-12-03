// Opt-in mesh-convergence check (convergence.js): running the three levels. Connected junctions, a close pair,
// the budget gates that act before a finer level is allocated, cancellation, and what a check leaves untouched.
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

const F = 14.175;
const MIB = 1024 * 1024;
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ' expected ' + b + ' ± ' + tol + ', got ' + a);
// the engine with its solves counted, and optionally a fake clock that each solve advances
function spy(cost) {
  const calls = []; let t = 0;
  const engine = Object.assign({}, MM, { solve(m, f) { const r = MM.solve(m, f); calls.push({ f, N: r.N }); if (cost) t += cost(calls.length, r.N); return r; } });
  return { engine, calls, now: () => t };
}
// quarter-wave vertical with four sloping radials, fed at the foot of the vertical: five wires meet at the feed
const groundPlane = (seg = -1) => FX.freeSpace([FX.wire(0, 0, 0, 0, 0, 5.05, seg), FX.wire(0, 0, 0, 3.6, 0, -3.6, seg), FX.wire(0, 0, 0, -3.6, 0, -3.6, seg),
  FX.wire(0, 0, 0, 0, 3.6, -3.6, seg), FX.wire(0, 0, 0, 0, -3.6, -3.6, seg)], [{ pos: 'w1b', phase: 0, mag: 1 }]);

test('a check leaves the model and normal solves alone, and its level 1 is the normal solve', () => {
  const m = groundPlane(), before = JSON.stringify(m);
  const normal = MM.solve(m, F), z = [normal.sources[0].R, normal.sources[0].X];
  const report = SC.run(m, F);
  assert.equal(JSON.stringify(m), before, 'the model is not modified');
  const again = MM.solve(m, F);
  assert.deepEqual([again.sources[0].R, again.sources[0].X], z, 'a normal solve gives the same bits after a check');
  assert.equal(report.levels[0].sources[0].R, z[0]); assert.equal(report.levels[0].sources[0].X, z[1]);
  assert.equal(report.levels[0].unknowns, normal.N);
  assert.equal(report.kind, 'sommerwire-convergence'); assert.equal(report.f, F); assert.equal(report.policy, 'uniform');
  assert.doesNotThrow(() => structuredClone(report), 'a report can be posted from a worker');
});

test('connected junction: five wires at the feed keep their graph on all levels and converge', () => {
  const report = SC.run(groundPlane(), F);
  assert.equal(report.verdict, 'converged');
  assert.deepEqual(report.levels.map(l => l.unknowns), [84, 134, 229]);
  assert.ok(report.levels.every(l => l.ok && l.equivalent));
  assert.match(report.levels[0].signature, /w1b\+w2b\+w3b\+w4b\+w5b/, 'one junction of the five wire starts');
  near(report.levels[0].sources[0].R, 52.571, 0.001); near(report.levels[0].sources[0].X, -0.569, 0.001);
  near(report.levels[2].sources[0].R, 52.739, 0.001); near(report.levels[2].sources[0].X, -0.944, 0.001);
  near(report.steps[0].dZ, 0.367, 0.001); near(report.steps[1].dZ, 0.056, 0.001);
  near(report.levels[2].gain, 1.891, 0.001);
  assert.ok(Math.abs(report.steps[1].gainDb) < 0.001);
  assert.match(report.notes.join(' '), /not ground truth/i, 'the finest level is called a fine comparison');
  assert.ok(report.levels.every(l => l.ms >= 0 && l.bytes === 16 * l.unknowns * l.unknowns));
});

test('connected junction: a tee stays connected when its wire is split at the branch, and is judged on its numbers', () => {
  const report = SC.run(FX.teeSplit(), F);
  assert.ok(report.levels.every(l => l.equivalent));
  assert.match(report.levels[2].signature, /w2e\+w3b\+w4b/);
  assert.notEqual(report.verdict, 'topology-changed');
  // 690 - j2510 ohm, far from resonance: the change stays near 0.8 % per doubling and does not shrink
  assert.equal(report.verdict, 'unconverged');
  near(report.steps[0].dZ, 19.11, 0.01); near(report.steps[1].dZ, 21.78, 0.01);
  assert.match(report.reasons.join(' '), /did not shrink/);
});

test('connected junction: a branch on an unbroken wire changes the graph, and is never called converged', () => {
  const report = SC.run(FX.tee({ main: -1, feed: -1, branch: -1 }), F);
  assert.equal(report.verdict, 'topology-changed');
  assert.deepEqual(report.levels.map(l => l.equivalent), [true, false, false]);
  assert.match(report.levels[1].diff.join(' '), /level 1 only: w2 interior \+ w3 start/);
  assert.match(report.levels[1].diff.join(' '), /level 2 only: free w3 start/);
  assert.match(report.reasons.join(' '), /Levels 2 and 3 connect the wires differently/);
  // the numbers of the last refinement alone would pass every gate: 0.83 %, 0.12 degrees, 0.002 dB
  const numbersOnly = SC.compare(report.levels.map(l => Object.assign({}, l, { signature: 'forced', equivalent: true })));
  assert.equal(numbersOnly.verdict, 'converged');
  near(Math.abs(report.steps[1].magPct), 0.834, 0.001);
  // the fixed count of the study: 21 segments leave the branch loose, 42 connect it
  const fixed = SC.run(FX.tee({ main: 21 }), F);
  assert.equal(fixed.verdict, 'topology-changed');
  assert.deepEqual(fixed.levels.map(l => l.equivalent), [true, false, false]);
  near(fixed.levels[0].sources[0].R, 743.50, 0.01); near(fixed.levels[0].sources[0].X, -2517.79, 0.01);
  // what to do about it: only for a junction on the length of a wire, and not when the graph holds
  const advice = /Split the other wire at the meeting point/;
  assert.match(report.notes.join(' '), advice); assert.match(fixed.notes.join(' '), advice);
  assert.equal(report.notes.filter(n => advice.test(n)).length, 1, 'said once');
  assert.doesNotMatch(SC.run(FX.teeSplit(), F).notes.join(' '), advice);
});

test('close pair: the weak mode on unequal meshes is not physical and is marked unstable', () => {
  const report = SC.run(FX.closePair({ n1: 20, n2: 80, sources: FX.WEAK_MODE }), F);
  assert.equal(report.verdict, 'unstable');
  assert.ok(report.levels[0].pin < 0, 'level 1 takes negative net power: ' + report.levels[0].pin);
  assert.match(report.reasons.join(' '), /Level 1 is not physical/);
  assert.match(report.reasons.join(' '), /feed resistance of source 1 changes sign/);
  assert.equal(report.levels.length, 3);
  assert.ok(report.levels.every(l => l.equivalent), 'the graph is the same: this is not a topology problem');
  // equal meshes on both wires: every level is physical and the series is steady
  const matched = SC.run(FX.closePair({ n1: 80, n2: 80, sources: FX.WEAK_MODE }), F);
  assert.equal(matched.verdict, 'converged');
  assert.ok(matched.levels.every(l => l.pin > 0));
  near(matched.levels[2].gain, 7.214, 0.001);
  near(matched.steps[1].relPct, 0.46, 0.01);
});

test('a level that is no finer than the one before is refused: three identical meshes are not a converged series', () => {
  // sixteen short sides with Seg 0: one segment each at every density (two on the fed side, for its centre port)
  const loop = FX.ring({ seg: 0 });
  assert.deepEqual([1, 2, 4].map(s => MM.buildMesh(SC.scaleModel(loop, s), 3.6).segs.length), [17, 17, 17], 'the density ladder leaves this mesh as it is');
  const p = SC.plan(loop, 3.6);
  assert.equal(p.fits, false);
  assert.match(p.reasons.join(' '), /Level 2 is no finer than level 1: no wire gets more segments/);
  assert.match(p.reasons.join(' '), /Seg 0/);
  const s = spy(), report = SC.run(loop, 3.6, { engine: s.engine });
  assert.equal(s.calls.length, 0, 'nothing is solved');
  assert.equal(report.verdict, 'unavailable');
  assert.equal(report.reasons[report.reasons.length - 1], 'Nothing was solved.');
  // the same loop with a taper does get finer, and is judged on its numbers
  const tapered = SC.run(FX.ring({ seg: -1 }), 3.6);
  assert.notEqual(tapered.verdict, 'unavailable');
  assert.ok(tapered.levels[0].segments < tapered.levels[1].segments && tapered.levels[1].segments < tapered.levels[2].segments);
  // at a frequency where only the last level gets finer, level 2 is still refused
  const mid = MM.buildMesh(SC.scaleModel(loop, 2), 14.2).segs.length, top = MM.buildMesh(SC.scaleModel(loop, 4), 14.2).segs.length;
  assert.ok(mid === 17 && top > 17, 'level 2 as level 1, level 3 finer: ' + mid + ', ' + top);
  assert.equal(SC.run(loop, 14.2).verdict, 'unavailable');
});

test('wires that never get more segments are named: the check did not test them', () => {
  // a tapered dipole and, a metre away, a 10 cm wire with Seg 0 that stays one segment on every level
  const model = FX.freeSpace([FX.wire(0, -5, 0, 0, 5, 0, -1), FX.wire(1, -0.05, 0, 1, 0.05, 0, 0)], [{ pos: 'w1c', phase: 0, mag: 1 }]);
  const p = SC.plan(model, 14.2);
  assert.equal(p.fits, true);
  assert.deepEqual(p.levels.map(l => l.wireSegments[1]), [1, 1, 1]);
  assert.ok(p.levels[0].wireSegments[0] < p.levels[1].wireSegments[0] && p.levels[1].wireSegments[0] < p.levels[2].wireSegments[0]);
  assert.deepEqual(p.unrefined, [1]);
  const report = SC.run(model, 14.2);
  assert.notEqual(report.verdict, 'unavailable');
  assert.deepEqual(report.unrefined, [1]);
  assert.match(report.notes.join(' '), /w2 keeps the same segments on every level.*does not test it/);
  // a model whose wires all get finer has no such note
  const clean = SC.run(groundPlane(), F);
  assert.deepEqual(clean.unrefined, []);
  assert.doesNotMatch(clean.notes.join(' '), /same segments on every level/);
});

test('budget: a plan over the memory or unknown budget stops the check before anything is solved', () => {
  const s = spy();
  const report = SC.run(FX.dxCommander(), F, { engine: s.engine, budget: { memoryBytes: 128 * MIB } });
  assert.equal(s.calls.length, 0, 'no solve and no matrix');
  assert.equal(report.verdict, 'unavailable');
  assert.match(report.reasons.join(' '), /292 MiB/);
  assert.equal(report.plan.fits, false);
  assert.deepEqual(report.levels, []);
  const s2 = spy(), r2 = SC.run(groundPlane(), F, { engine: s2.engine, budget: { unknowns: 200 } });
  assert.equal(s2.calls.length, 0); assert.equal(r2.verdict, 'unavailable'); assert.match(r2.reasons.join(' '), /229 unknowns/);
});

test('budget: the finer levels are estimated from the measured level 1 before they are allocated', () => {
  // level 1 takes 200 s: even with quadratic growth the other two levels cannot fit in the default 120 s
  const slow = spy(() => 200000);
  const r = SC.run(groundPlane(), F, { engine: slow.engine, now: slow.now });
  assert.equal(slow.calls.length, 1, 'only level 1 was solved');
  assert.equal(r.verdict, 'unavailable');
  assert.match(r.reasons.join(' '), /time budget/i); assert.match(r.reasons.join(' '), /120 s/);
  assert.equal(r.levels.length, 1); assert.equal(r.levels[0].ok, true); assert.equal(r.levels[0].ms, 200000);
  assert.ok(r.estimate.lowMs > 120000 && r.estimate.highMs > r.estimate.lowMs);
  // level 1: 10 s, level 2: 40 s. Measured growth is cubic, so level 3 (about 196 s) is refused before it starts
  const steep = spy(n => (n === 1 ? 10000 : 40000));
  const r2 = SC.run(groundPlane(), F, { engine: steep.engine, now: steep.now });
  assert.equal(steep.calls.length, 2, 'level 3 was not solved');
  assert.equal(r2.verdict, 'unavailable');
  assert.match(r2.reasons.join(' '), /Level 3 is estimated/);
  assert.equal(r2.levels.length, 2);
  // a larger budget lets the same run finish
  const ok = spy(n => (n === 1 ? 10000 : 40000));
  const r3 = SC.run(groundPlane(), F, { engine: ok.engine, now: ok.now, budget: { timeMs: 600000 } });
  assert.equal(ok.calls.length, 3); assert.equal(r3.verdict, 'converged');
});

test('cancellation: no solve is started after a cancel, and the report says it was cancelled', () => {
  const s = spy(); let stop = false;
  const report = SC.run(groundPlane(), F, { engine: s.engine, cancelled: () => stop, onProgress: ev => { if (ev.type === 'level' && ev.index === 0) stop = true; } });
  assert.equal(s.calls.length, 1);
  assert.equal(report.cancelled, true); assert.equal(report.verdict, 'unavailable');
  assert.match(report.reasons.join(' '), /cancel/i);
  // abandoning the step generator does the same: nothing runs unless the caller asks for the next step
  const s2 = spy(), it = SC.steps(groundPlane(), F, { engine: s2.engine });
  let ev; do { ev = it.next(); } while (!ev.done && !(ev.value.type === 'level' && ev.value.index === 0));
  it.return();
  assert.equal(s2.calls.length, 1);
});

test('progress: plan, then each level announced before it is solved; runAsync yields between the steps', async () => {
  const types = [];
  SC.run(groundPlane(), F, { onProgress: ev => types.push(ev.type + (ev.index === undefined ? '' : ev.index)) });
  assert.deepEqual(types, ['plan', 'solving0', 'level0', 'estimate', 'solving1', 'level1', 'solving2', 'level2']);
  let pauses = 0; const seen = [];
  const report = await SC.runAsync(groundPlane(), F, { pause: async () => { pauses++; }, onProgress: ev => seen.push(ev.type) });
  assert.equal(report.verdict, 'converged');
  assert.equal(pauses, seen.length); assert.ok(pauses >= 8);
  let stop = false; const s = spy();
  const cancelled = await SC.runAsync(groundPlane(), F, { engine: s.engine, cancelled: () => stop, pause: async () => { stop = true; } });
  assert.equal(cancelled.cancelled, true); assert.equal(s.calls.length, 0, 'cancelled while paused before the first solve');
});

test('a level that fails is unavailable, not a verdict', () => {
  let n = 0;
  const engine = Object.assign({}, MM, { solve(m, f) { if (++n === 2) throw new Error('Singular matrix — check that wires connect properly.'); return MM.solve(m, f); } });
  const report = SC.run(groundPlane(), F, { engine });
  assert.equal(report.verdict, 'unavailable');
  assert.equal(report.levels[1].ok, false);
  assert.match(report.reasons.join(' '), /Level 2 was not solved: Singular matrix/);
  assert.equal(n, 2, 'the finer level is not attempted after a failure');
});

test('reasons: the cause is given once; levels that never started are named in one sentence, or not at all when nothing was solved', () => {
  const refused = SC.run(FX.dxCommander(), F, { budget: { memoryBytes: 128 * MIB } });
  assert.deepEqual(refused.reasons, ['Level 3 needs about 292 MiB of matrix memory; the budget is 128 MiB.', 'Nothing was solved.']);
  const slow = spy(() => 200000), stopped = SC.run(groundPlane(), F, { engine: slow.engine, now: slow.now });
  assert.equal(stopped.reasons.length, 2);
  assert.match(stopped.reasons[0], /time budget is 120 s/);
  assert.equal(stopped.reasons[1], 'Levels 2 and 3 were not run.');
  const steep = spy(n => (n === 1 ? 10000 : 40000)), late = SC.run(groundPlane(), F, { engine: steep.engine, now: steep.now });
  assert.equal(late.reasons.length, 2);
  assert.equal(late.reasons[1], 'Level 3 was not run.');
  let n = 0;
  const failing = SC.run(groundPlane(), F, { engine: Object.assign({}, MM, { solve(m, f) { if (++n === 2) throw new Error('Singular matrix.'); return MM.solve(m, f); } }) });
  assert.deepEqual(failing.reasons, ['Level 2 was not solved: Singular matrix.', 'Level 3 was not run.']);
  assert.doesNotMatch([refused, stopped, late, failing].map(r => r.reasons.join(' ')).join(' '), /not solved: not run/);
  // compare() on its own says the same of levels it is given as not run
  assert.deepEqual(SC.compare([{ ok: false, error: 'not run' }, { ok: false, error: 'not run' }, { ok: false, error: 'not run' }]).reasons, ['Levels 1, 2 and 3 were not run.']);
});

test('notes: how short the finest segments are against the wire radius, when that limits further refinement', () => {
  const report = SC.run(FX.teeSplit(), F);
  near(report.levels[0].minSegRadius, 26.4, 0.1); near(report.levels[2].minSegRadius, 6.6, 0.1);
  assert.match(report.notes.join(' '), /level 3 are 6\.6 wire radii long/);
  // fixed half-metre segments on a 1 mm wire are nowhere near that limit
  assert.doesNotMatch(SC.run(FX.closePair({ n1: 80, n2: 80 }), F).notes.join(' '), /wire radii/);
  // a fixed count on a thick tube goes under two radii, and nothing claims that the solver stops there
  const tube = SC.run(FX.freeSpace([FX.wire(0, -5, 0, 0, 5, 0, 60, 0.03)], [{ pos: 'w1c', phase: 0, mag: 1 }]), F);
  near(tube.levels[2].minSegRadius, 1.39, 0.01);
  assert.match(tube.notes.join(' '), /level 3 are 1\.4 wire radii long\. Thin-wire results/);
  assert.doesNotMatch(tube.notes.join(' ') + report.notes.join(' '), /never goes below/);
});

test('notes: the advice to split a wire is given only where a wire meets the length of another wire', () => {
  // a signature that differs on every level, with the difference in words chosen by the test
  const perLevel = mesh => ({ key: 'segments ' + mesh.segs.length });
  const withDiff = line => SC.run(groundPlane(), F, { signature: perLevel, signatureDiff: (a, b, labels) => [labels[1] + ' only: ' + line] });
  const advice = /Split the other wire at the meeting point/;
  const tee = withDiff('w2 interior + w3 start');
  assert.equal(tee.verdict, 'topology-changed');
  assert.match(tee.notes.join(' '), advice);
  assert.match(withDiff('w1 end + w2 interior + w4 start').notes.join(' '), advice);
  // the ground, a free interior or a wire that meets itself give no other wire to split
  assert.doesNotMatch(withDiff('ground + w1 interior').notes.join(' '), advice);
  assert.doesNotMatch(withDiff('w1 interior + w1 end').notes.join(' '), advice);
  assert.doesNotMatch(withDiff('free w3 start').notes.join(' '), advice);
  assert.doesNotMatch(withDiff('the interior of the model').notes.join(' '), advice);
});

test('worker glue: serve() answers a convergence message with progress and one final report, tagged with its run', () => {
  const out = [], scope = { postMessage(m) { out.push(structuredClone(m)); } };
  SC.serve(scope);
  scope.onmessage({ data: { kind: 'other' } });
  assert.equal(out.length, 0, 'other messages are ignored');
  scope.onmessage({ data: { kind: 'convergence', run: 7, model: groundPlane(), f: F, options: { policy: 'uniform' } } });
  assert.ok(out.every(m => m.run === 7));
  assert.deepEqual(out.filter(m => m.progress).map(m => m.progress + (m.index === undefined ? '' : m.index)), ['plan', 'solving0', 'level0', 'estimate', 'solving1', 'level1', 'solving2', 'level2']);
  const last = out[out.length - 1];
  assert.equal(last.done, true); assert.equal(last.report.verdict, 'converged');
  assert.equal(out.filter(m => m.done).length, 1);
  assert.equal(out[2].report.levels.length, 1, 'progress carries the report as it stood');
  // a model the solver refuses comes back as a report, not as an exception
  out.length = 0;
  scope.onmessage({ data: { kind: 'convergence', run: 8, model: Object.assign(groundPlane(), { wires: [] }), f: F, options: {} } });
  const end = out[out.length - 1];
  assert.equal(end.done, true); assert.equal(end.run, 8);
  assert.equal(end.report.verdict, 'unavailable');
});

test('browser levels identify the solved antenna terminal, skips and actual mesh of each solve', () => {
  const model = FX.freeSpace([FX.wire(0, 0, 0, 0, 0, 0, 3), FX.wire(0, -5, 0, 0, 5, 0, 5)],
    [{ pos: 'w1c' }, { pos: 'w2c', ratio: 4 }]);
  const s = spy(), report = SC.run(model, F, { engine: s.engine, meshDetails: true });
  const sr = MM.solve(model, F).sources[0];
  assert.equal(s.calls.length, 3);
  assert.deepEqual(report.levels.map(l => l.wireSegments), [[0, 6], [0, 10], [0, 20]]);
  assert.deepEqual(report.levels[0].sources, [{ index: 1, spec: 'w2c', R: sr.Rant, X: sr.Xant }]);
  assert.equal(report.levels[0].sources[0].R, 4 * sr.R);
  assert.equal(report.verdict, SC.run(model, F).verdict);
  assert.equal(report.steps.length, 2);
});

test('browser comparison declines a line end moving on the same wire on an otherwise identical graph', () => {
  const m = FX.closePair({ d: 4, n1: 18, n2: 5 });
  m.tls = [{ p1: 'w1c', p2: 'w2c', z0: 50, vf: 1, len: 5 }];
  const s = spy(), report = SC.run(m, F, { engine: s.engine, meshDetails: true });
  assert.equal(s.calls.length, 3);
  assert.ok(report.levels.every(l => l.ok && l.equivalent));
  assert.equal(report.verdict, 'unavailable');
  assert.match(report.reasons.join(' '), /line 1.*w2c/i);
  assert.deepEqual(report.steps, []);
});

test('browser close-pair diagnostic with the frozen drive retains the unphysical verdict and withholds changes', () => {
  const vr = 0.7183757535339199, vi = -0.007880532496986769;
  const model = FX.closePair({ sources: [{ pos: 'w1c', mag: Math.hypot(vr, vi), phase: Math.atan2(vi, vr) * 180 / Math.PI },
    { pos: 'w2c', mag: 0.695610648238033, phase: 180 }] });
  const r = SC.run(model, F, { meshDetails: true });
  assert.equal(r.verdict, 'unstable');
  assert.ok(r.levels[0].pin < 0);
  assert.deepEqual(r.steps, []);
  assert.deepEqual(r.levels.map(l => l.wireSegments), [[20, 80], [40, 160], [80, 320]]);
});

test('browser targeted meshes retain original wire and source numbers across piece boundaries', () => {
  const m = FX.freeSpace([FX.wire(100, 1, 0, 100, 2, 0, 3), FX.wire(0, -5, 0, 0, 5, 0, 5)], [{ pos: 'w2c' }]);
  const s = spy(), r = SC.run(m, F, { engine: s.engine, meshDetails: true, policy: 'targeted' });
  assert.equal(s.calls.length, 3);
  assert.deepEqual(r.targeted.quiet, [0]);
  assert.deepEqual(r.levels.map(l => l.wireSegments), [[3, 6], [3, 10], [3, 20]]);
  assert.ok(r.levels.slice(1).every(l => l.pieces));
  assert.ok(r.levels.every(l => l.sources[0].spec === 'w2c'));
  assert.equal(r.steps.length, 2);
});

test('browser check with ambiguous duplicate sources refuses a port match', () => {
  const m = FX.freeSpace([FX.wire(0, -5, 0, 0, 5, 0, 5)], [{ pos: 'w1c' }, { pos: 'w1c' }]);
  const r = SC.run(m, F, { meshDetails: true });
  assert.ok(r.levels.every(l => l.sources.length === 2));
  assert.equal(r.verdict, 'unavailable');
  assert.match(r.reasons[0], /unique source row for w1c/);
  assert.deepEqual(r.steps, []);
});

test('browser comparison keeps a physical multi-source result and a lossy-ground result eligible', () => {
  const absorbed = FX.closePair({ n1: 80, n2: 80, sources: FX.WEAK_MODE });
  const ground = FX.freeSpace([FX.wire(0, -5, 0, 0, 5, 0, -1)], [{ pos: 'w1c' }]);
  ground.ground = { type: 2, height: 4, eps: 13, sigma: 0.005 };
  for (const model of [absorbed, ground]) {
    const report = SC.run(model, F, { meshDetails: true });
    assert.ok(report.levels.every(l => l.pin > 0));
    if (model === absorbed) assert.ok(report.levels[0].sources.some(s => s.R < 0));
    assert.equal(report.steps.length, 2);
    assert.equal(report.verdict, SC.run(model, F).verdict);
  }
});

test('non-finite terminal results retain their unstable classification and have no browser deltas', () => {
  const model = FX.closePair({ sources: [{ pos: 'w1c', mag: NaN }] });
  const r = SC.run(model, F, { meshDetails: true });
  assert.equal(r.verdict, 'unstable');
  assert.match(r.reasons.join(' '), /finite numbers/);
  assert.deepEqual(r.steps, []);
});

// a clock on which level 1 takes 1 s and level 2 8 s: with a 30 s budget the time estimate lets level 2 run and stops
// the check before level 3 (as on a large model)
const stopsBeforeLevel3 = () => spy(n => (n === 1 ? 1000 : 8000)), BEFORE_3 = { timeMs: 30000 };

test('browser check stopped before level 3 by its time estimate keeps the comparable change from level 1 to level 2, and gives no verdict', () => {
  const on = stopsBeforeLevel3(), off = stopsBeforeLevel3();
  const r = SC.run(groundPlane(), F, { engine: on.engine, now: on.now, budget: BEFORE_3, meshDetails: true });
  const plain = SC.run(groundPlane(), F, { engine: off.engine, now: off.now, budget: BEFORE_3 });
  assert.equal(on.calls.length, 2);
  assert.deepEqual(r.levels.map(l => l.ok), [true, true]);
  assert.equal(r.verdict, 'unavailable', 'two levels are never a verdict');
  assert.match(r.reasons[0], /^Level 3 is estimated at about .* of the 30 s time budget are left\.$/);
  assert.equal(r.reasons[1], 'Level 3 was not run.');
  assert.equal(r.steps.length, 1);
  assert.deepEqual(r.steps, plain.steps, 'the change the check showed before the readouts');
  assert.deepEqual(r.reasons, plain.reasons);
});

test('browser check stopped before level 3 shows no change across two levels that cannot be compared, or after a level that failed', () => {
  const vr = 0.7183757535339199, vi = -0.007880532496986769;
  const moved = FX.closePair({ d: 4, n1: 18, n2: 5 });
  moved.tls = [{ p1: 'w1c', p2: 'w2c', z0: 50, vf: 1, len: 5 }];
  const pairs = [
    [moved, 'unavailable', /^Level 2 — The physical attachment for line 1 p2 \(w2c\) differs from level 1\.$/],
    [FX.freeSpace([FX.wire(0, -5, 0, 0, 5, 0, 5)], [{ pos: 'w1c' }, { pos: 'w1c' }]), 'unavailable', /unique source row for w1c/],
    [FX.closePair({ sources: [{ pos: 'w1c', mag: Math.hypot(vr, vi), phase: Math.atan2(vi, vr) * 180 / Math.PI }, { pos: 'w2c', mag: 0.695610648238033, phase: 180 }] }),
      'unstable', /^Level 1 is not physical/],
    [FX.tee({ main: -1, feed: -1, branch: -1 }), 'topology-changed', /^Level 2 connects the wires differently than level 1/]
  ];
  for (const [model, verdict, reason] of pairs) {
    const on = stopsBeforeLevel3(), off = stopsBeforeLevel3();
    const r = SC.run(model, F, { engine: on.engine, now: on.now, budget: BEFORE_3, meshDetails: true });
    assert.equal(on.calls.length, 2, verdict);
    assert.equal(r.verdict, verdict);
    assert.match(r.reasons[0], reason);
    assert.deepEqual(r.steps, [], verdict + ': no change across this pair');
    assert.equal(SC.run(model, F, { engine: off.engine, now: off.now, budget: BEFORE_3 }).steps.length, 1, verdict + ': the check without readouts shows one');
  }
  // a level 3 that failed is not a budget or time stop: no change is shown, as for a series that failed earlier
  let n = 0;
  const failing = SC.run(groundPlane(), F, { meshDetails: true, engine: Object.assign({}, MM, { solve(m, f) { if (++n === 3) throw new Error('Singular matrix.'); return MM.solve(m, f); } }) });
  assert.deepEqual(failing.reasons, ['Level 3 was not solved: Singular matrix.']);
  assert.deepEqual(failing.steps, []);
  // compare() itself: levels never started keep the steps between the solved levels, a failed level does not
  const lvl = R => ({ ok: true, sources: [{ R, X: 0 }], pin: 1, gain: 2, gainRef: 2, signature: 's', equivalent: true, warnings: [] });
  const idle = SC.compare([lvl(50), lvl(50.5), { ok: false, error: 'not run' }], { requireComparable: true });
  assert.equal(idle.verdict, 'unavailable'); assert.equal(idle.steps.length, 1);
  assert.deepEqual(SC.compare([lvl(50), lvl(50.5), { ok: false, error: 'Singular matrix.' }], { requireComparable: true }).steps, []);
  assert.equal(SC.compare([lvl(50), lvl(50.5), { ok: false, error: 'Singular matrix.' }]).steps.length, 1, 'without the readouts, as before');
});
