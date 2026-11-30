// Opt-in mesh-convergence check (convergence.js): refinement levels, the provisional connection-graph signature,
// the cost plan that is made before any matrix is allocated, and the verdict rules. Run: node --test tests/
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
// an engine that must not be asked to solve: planning is geometry only
const noSolve = Object.assign({}, MM, { solve() { throw new Error('the plan must not solve'); } });

test('level 1 is the model itself; finer levels scale the segmentation density and keep the taper', () => {
  const m = FX.tee({ main: 21 });
  assert.equal(SC.scaleModel(m, 1), m, 'level 1 must be the very model that a normal calculation solves');
  const before = JSON.stringify(m), fine = SC.scaleModel(m, 2);
  assert.equal(JSON.stringify(m), before, 'the model is not modified');
  assert.deepEqual(fine.seg, { dm1: 800, dm2: 80, sc: 2, ec: 1 });
  assert.deepEqual(fine.wires.map(w => w.seg), [8, 42, 24], 'fixed segment counts are multiplied');
  const auto = SC.scaleModel(FX.tee({ main: 0, feed: -1, branch: -2 }), 4);
  assert.deepEqual(auto.wires.map(w => w.seg), [-1, 0, -2], 'automatic and tapered modes are kept');
  assert.deepEqual(auto.seg, { dm1: 1600, dm2: 160, sc: 2, ec: 1 });
  // an automatically divided 10 m wire: 19 segments of about lambda/40, then 38, then 76
  const counts = [1, 2, 4].map(s => MM.buildMesh(SC.scaleModel(FX.tee({ main: 0 }), s), F).wireSegs[1].length);
  assert.deepEqual(counts, [19, 38, 76]);
  assert.deepEqual(SC.SCALES, [1, 2, 4]);
});

test('provisional graph signature: an unbroken wire with an odd count leaves the branch unconnected', () => {
  const sig = n => SC.graphSignature(MM.buildMesh(FX.tee({ main: n }), F));
  const s20 = sig(20), s21 = sig(21), s22 = sig(22);
  assert.equal(s20.key, s22.key, 'both even counts put a node at the branch point');
  assert.notEqual(s21.key, s20.key, '21 segments have no node at x = 0: the branch hangs loose');
  assert.match(s20.key, /w2i\+w2i\+w3b/, 'the branch start taps the interior of wire 2');
  assert.doesNotMatch(s21.key, /w2i/);
  const diff = SC.signatureDiff(s20, s21);
  assert.ok(diff.length > 0);
  assert.match(diff.join(' '), /w3/, 'the difference names the wire that changed its connection');
  assert.deepEqual(SC.signatureDiff(s20, s22), []);
});

test('provisional graph signature: refinement and translation do not change it, a lost connection does', () => {
  const split = FX.teeSplit();
  const keys = [1, 2, 4].map(s => SC.graphSignature(MM.buildMesh(SC.scaleModel(split, s), F)).key);
  assert.equal(keys[0], keys[1]); assert.equal(keys[1], keys[2]);
  const moved = Object.assign({}, split, { wires: split.wires.map(w => Object.assign({}, w, { x1: w.x1 + 3.3, x2: w.x2 + 3.3, z1: w.z1 + 7, z2: w.z2 + 7 })) });
  assert.equal(SC.graphSignature(MM.buildMesh(moved, F)).key, keys[0], 'no coordinates in the key');
  // tapered automatic segmentation of the unbroken tee: connected as modelled, loose at the finer levels
  const taper = FX.tee({ main: -1, feed: -1, branch: -1 });
  const tk = [1, 2, 4].map(s => SC.graphSignature(MM.buildMesh(SC.scaleModel(taper, s), F)).key);
  assert.notEqual(tk[0], tk[1], 'the finer mesh has no node where the branch meets the wire');
  assert.equal(tk[1], tk[2]);
  // ground connections are part of the graph
  const mono = h => ({ wires: [{ x1: 0, y1: 0, z1: h, x2: 0, y2: 0, z2: h + 5, r: 0.001, seg: 10 }], sources: [{ pos: 'w1b', mag: 1 }], loads: [], tls: [],
    ground: { type: 1, height: 0 }, material: 0, seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 } });
  const onGround = SC.graphSignature(MM.buildMesh(mono(0), F)), lifted = SC.graphSignature(MM.buildMesh(mono(0.01), F));
  assert.match(onGround.key, /G:w1b/);
  assert.notEqual(onGround.key, lifted.key);
});

test('signature seam: another signature replaces the provisional one, per call or for the whole module', () => {
  const tee = FX.tee({ main: -1, feed: -1, branch: -1 });
  assert.equal(SC.plan(tee, F).equivalent, false, 'the provisional signature sees the branch come loose');
  // per call: a signature that calls every mesh the same graph, and one that calls every mesh different
  const calls = [];
  const blind = (mesh, wireMap, model) => { calls.push([mesh.segs.length, wireMap, model.wires.length]); return { key: 'one graph' }; };
  assert.equal(SC.plan(tee, F, { signature: blind }).equivalent, true);
  assert.deepEqual(calls.map(c => c.slice(1)), [[null, 3], [null, 3], [null, 3]], 'it is given the mesh, the wire map and the model of each level');
  let n = 0;
  const p = SC.plan(FX.teeSplit(), F, { signature: () => ({ key: 'graph ' + (++n) }), signatureDiff: (a, b, labels) => [labels[1] + ': ' + a.key + ' -> ' + b.key] });
  assert.equal(p.equivalent, false);
  assert.deepEqual(p.diff, ['level 2: graph 1 -> graph 2', 'level 3: graph 1 -> graph 3']);
  // without its own wording, a signature that only has a key still reports a difference
  n = 0;
  assert.deepEqual(SC.plan(FX.teeSplit(), F, { signature: () => ({ key: 'graph ' + (++n) }) }).diff, ['the connection graphs differ', 'the connection graphs differ']);
  // for the whole module (what a worker needs, since functions do not travel in a message)
  try {
    SC.use({ signature: blind });
    assert.equal(SC.plan(tee, F).equivalent, true);
    assert.equal(SC.run(tee, F).levels.every(l => l.signature === 'one graph'), true);
    assert.equal(SC.plan(tee, F, { signature: SC.graphSignature }).equivalent, false, 'a signature given with the call comes first');
  } finally { SC.use(); }
  assert.equal(SC.plan(tee, F).equivalent, false, 'use() without arguments restores the provisional signature');
  assert.equal(SC.run(tee, F).verdict, 'topology-changed');
});

test('plan: unknowns and matrix memory of all three levels are known before anything is solved', () => {
  const m = FX.teeSplit();
  const plan = SC.plan(m, F, { engine: noSolve });
  assert.equal(plan.policy, 'uniform');
  assert.deepEqual(plan.levels.map(l => l.scale), [1, 2, 4]);
  plan.levels.forEach(l => {
    const mesh = MM.buildMesh(SC.scaleModel(m, l.scale), F);
    assert.equal(l.unknowns, mesh.bases.length);
    assert.equal(l.segments, mesh.segs.length);
    assert.equal(l.bytes, 16 * l.unknowns * l.unknowns, 'free space: the real and imaginary N x N matrices');
  });
  assert.deepEqual(plan.levels.map(l => l.unknowns), [59, 89, 149]);
  assert.equal(plan.fits, true);
  assert.equal(plan.equivalent, true, 'the same connection graph at all three levels');
  assert.deepEqual(plan.reasons, []);
  const loose = SC.plan(FX.tee({ main: 21 }), F, { engine: noSolve });
  assert.equal(loose.equivalent, false, 'a changed graph is already visible in the plan');
});

test('plan: a level over the unknown, memory or solver limit is refused with its numbers', () => {
  const dx = FX.dxCommander();
  const plan = SC.plan(dx, F, { engine: noSolve });
  assert.deepEqual(plan.levels.map(l => l.unknowns), [651, 1102, 1968]);
  // Sommerfeld ground adds the remainder matrices over the participating half segments
  assert.deepEqual(plan.levels.map(l => Math.round(l.bytes / MIB)), [31, 91, 292]);
  assert.equal(plan.fits, true, 'inside the default budget');
  assert.equal(plan.budget.unknowns, 2500); assert.equal(plan.budget.memoryBytes, 512 * MIB);

  const small = SC.plan(dx, F, { engine: noSolve, budget: { memoryBytes: 128 * MIB } });
  assert.equal(small.fits, false);
  assert.match(small.reasons.join(' '), /level 3/i); assert.match(small.reasons.join(' '), /292 MiB/); assert.match(small.reasons.join(' '), /128 MiB/);

  const few = SC.plan(dx, F, { engine: noSolve, budget: { unknowns: 1500 } });
  assert.equal(few.fits, false);
  assert.match(few.reasons.join(' '), /1968 unknowns/);

  // the solver coarsens or refuses meshes over its own limit, so such a level is never a refinement
  const big = SC.plan(dx, F, { engine: noSolve, budget: { unknowns: 1e9, memoryBytes: 1e15 }, scales: [1, 4, 16] });
  assert.equal(big.fits, false);
  assert.match(big.reasons.join(' '), /2500/);
  assert.equal(SC.plan(dx, F, { engine: noSolve, budget: { unknowns: 1e9 } }).budget.unknowns, 2500, 'the solver limit cannot be raised');
});

// every Float64Array of at least `least` elements that fn allocates, smallest first
function largeArrays(fn, least) {
  const Real = globalThis.Float64Array, sizes = [];
  globalThis.Float64Array = new Proxy(Real, { construct(target, args) { const a = new target(...args); if (a.length >= least) sizes.push(a.length); return a; } });
  try { fn(); } finally { globalThis.Float64Array = Real; }
  return sizes.sort((x, y) => x - y);
}

test('plan: the memory estimate is what the solver allocates, also when a wire on the ground switches the Sommerfeld remainder off', () => {
  // free space: the two N x N matrices
  const tee = FX.teeSplit(), ct = SC.meshCost(MM.buildMesh(tee, F), tee);
  assert.deepEqual(largeArrays(() => MM.solve(tee, F), ct.unknowns * ct.unknowns), [ct.unknowns * ct.unknowns, ct.unknowns * ct.unknowns]);
  assert.equal(ct.bytes, 16 * ct.unknowns * ct.unknowns);
  // Sommerfeld ground with every wire above it (the DX Commander's radials are elevated): two M x M matrices more
  const dx = FX.dxCommander(), cd = SC.meshCost(MM.buildMesh(dx, 7.15), dx), N = cd.unknowns;
  const held = largeArrays(() => MM.solve(dx, 7.15), N * N);
  assert.deepEqual(held, [N * N, N * N, cd.halves * cd.halves, cd.halves * cd.halves]);
  assert.equal(cd.bytes, 8 * held.reduce((a, b) => a + b, 0));
  // a rod standing on the same ground: the solver uses the perfect image for the whole model and says so
  const m = FX.freeSpace([FX.wire(0, -5, 10, 0, 5, 10, -1), FX.wire(8, 0, 0, 8, 0, 2, -1)], [{ pos: 'w1c', phase: 0, mag: 1 }]);
  m.ground = { type: 2, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' };
  const cg = SC.meshCost(MM.buildMesh(m, F), m), n = cg.unknowns;
  assert.match(MM.solve(m, F).warnings.join(' '), /solved over perfect ground for the whole model/);
  assert.deepEqual(largeArrays(() => MM.solve(m, F), n * n), [n * n, n * n], 'no remainder matrix is allocated');
  assert.equal(cg.halves, 0);
  assert.equal(cg.bytes, 16 * n * n, 'so none is budgeted');
});

const lvl = (R, X, gain, extra) => Object.assign({ ok: true, sources: [{ R, X }], pin: 1, gain, gainRef: gain, signature: 'same', warnings: [] }, extra || {});

test('verdict: converged only when the last refinement is inside every gate and the change is settling', () => {
  const r = SC.compare([lvl(50, 0, 2.10), lvl(50.4, 0.3, 2.12), lvl(50.5, 0.4, 2.125)]);
  assert.equal(r.verdict, 'converged');
  assert.equal(r.steps.length, 2);
  assert.ok(Math.abs(r.steps[0].dZ - 0.5) < 1e-12);
  assert.ok(Math.abs(r.steps[1].dZ - Math.hypot(0.1, 0.1)) < 1e-12);
  assert.ok(r.steps[1].magPct > 0 && r.steps[1].magPct < 0.25);
  assert.ok(Math.abs(r.steps[1].gainDb - 0.005) < 1e-12);
  assert.deepEqual(SC.GATES, { magPct: 2, phaseDeg: 2, gainDb: 0.15, resonancePct: 0.1, floor: 0.25, shrink: 0.9 });
});

test('verdict: a gate exceeded at the last refinement is unconverged, and the reason names the quantity', () => {
  const mag = SC.compare([lvl(50, 0, 2), lvl(52, 0, 2), lvl(53.5, 0, 2)]);
  assert.equal(mag.verdict, 'unconverged'); assert.match(mag.reasons.join(' '), /impedance magnitude/i); assert.match(mag.reasons.join(' '), /2\.88 %/);
  const phase = SC.compare([lvl(50, 0, 2), lvl(50, 2.2, 2), lvl(50, 4.3, 2)]);
  assert.equal(phase.verdict, 'unconverged'); assert.match(phase.reasons.join(' '), /phase/i);
  const gain = SC.compare([lvl(50, 0, 2), lvl(50, 0, 2.25), lvl(50, 0, 2.45)]);
  assert.equal(gain.verdict, 'unconverged'); assert.match(gain.reasons.join(' '), /gain/i); assert.match(gain.reasons.join(' '), /0\.20 dB/);
  const dir = SC.compare([lvl(50, 0, 2, { gainRef: 2 }), lvl(50, 0, 2, { gainRef: 1.6 }), lvl(50, 0, 2, { gainRef: 1.3 })]);
  assert.equal(dir.verdict, 'unconverged', 'the gain in the fixed direction of level 1 is gated too');
});

test('verdict: inside the gates but not settling is not called converged, unless the change is negligible', () => {
  const drift = SC.compare([lvl(50, 0, 2), lvl(50.3, 0, 2), lvl(50.7, 0, 2)]);
  assert.equal(drift.verdict, 'unconverged');
  assert.match(drift.reasons.join(' '), /not (shrink|settl)/i);
  const tiny = SC.compare([lvl(50, 0, 2), lvl(50.01, 0, 2), lvl(50.03, 0, 2)]);
  assert.equal(tiny.verdict, 'converged', 'below a quarter of the gate the trend does not matter');
  // 0.46 % per doubling without shrinking: the slow drift of a fixed-count mesh, inside the study's gates
  assert.equal(SC.compare([lvl(-0.022, -40.379, 7.174), lvl(-0.022, -40.204, 7.206), lvl(-0.023, -40.022, 7.214)].map(l => Object.assign(l, { sources: l.sources.concat([{ R: 0.034, X: -39 }]) }))).verdict, 'converged');
});

test('verdict: a changed connection graph is never converged, whatever the numbers say', () => {
  const r = SC.compare([lvl(50, 0, 2), lvl(50, 0, 2), lvl(50, 0, 2, { signature: 'other' })]);
  assert.equal(r.verdict, 'topology-changed');
  assert.match(r.reasons.join(' '), /level 3/i);
  const mid = SC.compare([lvl(50, 0, 2), lvl(50, 0, 2, { signature: 'other' }), lvl(50, 0, 2)]);
  assert.equal(mid.verdict, 'topology-changed');
  const extra = SC.compare([lvl(50, 0, 2), lvl(50, 0, 2), lvl(50, 0, 2, { equivalent: false })]);
  assert.equal(extra.verdict, 'topology-changed', 'a difference found on another solve of that level counts as well');
});

test('verdict: non-physical or diverging results are unstable; a missing level is unavailable', () => {
  assert.equal(SC.compare([lvl(50, 0, 2), lvl(-0.1, 40, 2, { pin: -1e-6 }), lvl(50, 0, 2)]).verdict, 'unstable');
  assert.equal(SC.compare([lvl(50, 0, 2), lvl(NaN, 0, 2), lvl(50, 0, 2)]).verdict, 'unstable');
  const flip = SC.compare([{ ok: true, sources: [{ R: 0.07, X: -40 }, { R: -0.08, X: -39 }], pin: 1e-6, gain: 7, gainRef: 7, signature: 's', warnings: [] },
    { ok: true, sources: [{ R: -0.08, X: -40 }, { R: 0.08, X: -39 }], pin: 1e-6, gain: 7, gainRef: 7, signature: 's', warnings: [] },
    { ok: true, sources: [{ R: -0.11, X: -40 }, { R: 0.12, X: -39 }], pin: 1e-6, gain: 7, gainRef: 7, signature: 's', warnings: [] }]);
  assert.equal(flip.verdict, 'unstable'); assert.match(flip.reasons.join(' '), /sign/i);
  const grow = SC.compare([lvl(50, 0, 2), lvl(51, 0, 2), lvl(54, 0, 2)]);
  assert.equal(grow.verdict, 'unstable'); assert.match(grow.reasons.join(' '), /grow/i);
  const missing = SC.compare([lvl(50, 0, 2), lvl(50, 0, 2), { ok: false, error: 'not run' }]);
  assert.equal(missing.verdict, 'unavailable');
  // a graph difference between the levels that were solved is still reported as such
  assert.equal(SC.compare([lvl(50, 0, 2), lvl(50, 0, 2, { signature: 'x' }), { ok: false, error: 'not run' }]).verdict, 'topology-changed');
});

test('verdict: a change must shrink by a real margin to count as settling, and under the floor the reason says so', () => {
  // 1.000 ohm then 0.999 ohm at 52 ohm (1.9 %, inside the gate) is not a shrinking series
  const flat = SC.compare([lvl(50, 0, 2), lvl(51, 0, 2), lvl(51.999, 0, 2)]);
  assert.equal(flat.verdict, 'unconverged');
  assert.match(flat.reasons.join(' '), /did not shrink with refinement: 1\.000 Ω, then 0\.999 Ω/);
  assert.equal(SC.compare([lvl(50, 0, 2), lvl(51, 0, 2), lvl(52.001, 0, 2)]).verdict, 'unconverged', 'the same verdict on both sides of an equal step');
  // a tenth smaller is the least that counts as shrinking
  assert.equal(SC.GATES.shrink, 0.9);
  assert.equal(SC.compare([lvl(50, 0, 2), lvl(51, 0, 2), lvl(51.89, 0, 2)]).verdict, 'converged');
  assert.equal(SC.compare([lvl(50, 0, 2), lvl(51, 0, 2), lvl(51.91, 0, 2)]).verdict, 'unconverged');
  // the reason of a converged result says what the change did
  const ok = SC.compare([lvl(50, 0, 2), lvl(51, 0, 2), lvl(51.5, 0, 2)]);
  assert.equal(ok.verdict, 'converged');
  assert.match(ok.reasons[0], /inside the gates \(2 %, 2°, 0\.15 dB\), and the impedance change shrank from 1\.000 Ω to 0\.500 Ω\.$/);
  // under the floor a change may grow: converged, but not described as shrinking or settling
  const tiny = SC.compare([lvl(50, 0, 2), lvl(50.12, 0, 2), lvl(50.32, 0, 2)]);
  assert.equal(tiny.verdict, 'converged');
  assert.doesNotMatch(tiny.reasons.join(' '), /shrank|settling/);
  assert.match(tiny.reasons[0], /The impedance change went from 0\.120 Ω to 0\.200 Ω, under 0\.5 % of \|Z\|, where a trend is not judged\.$/);
  // over a gate: growing by a real margin is unstable, an equal step is unconverged and says that it did not shrink
  const level = SC.compare([lvl(50, 0, 2), lvl(52, 0, 2), lvl(54.05, 0, 2)]);
  assert.equal(level.verdict, 'unconverged'); assert.match(level.reasons.join(' '), /did not shrink/);
  assert.equal(SC.compare([lvl(50, 0, 2), lvl(52, 0, 2), lvl(54.3, 0, 2)]).verdict, 'unstable');
  // the gain follows the same rule: 0.100 dB then 0.099 dB is not shrinking, 0.100 dB then 0.050 dB is
  assert.equal(SC.compare([lvl(50, 0, 2), lvl(50, 0, 2.10), lvl(50, 0, 2.199)]).verdict, 'unconverged');
  assert.equal(SC.compare([lvl(50, 0, 2), lvl(50, 0, 2.10), lvl(50, 0, 2.15)]).verdict, 'converged');
  // with several sources the reason names the one that changed most
  const two = (a, b) => ({ ok: true, sources: [{ R: a, X: 0 }, { R: b, X: 0 }], pin: 1, gain: 5, gainRef: 5, signature: 's', warnings: [] });
  assert.match(SC.compare([two(50, 30), two(50.1, 31), two(50.12, 31.4)]).reasons[0], /the impedance change of source 2 shrank from 1\.000 Ω to 0\.400 Ω\.$/);
});

test('verdict: a source that is switched off (0 V, so 0 Ω on every level) is a zero step, not a NaN', () => {
  const off = a => ({ ok: true, sources: [{ R: 0, X: 0 }, { R: a, X: 0 }], pin: 1, gain: 5, gainRef: 5, signature: 's', warnings: [] });
  const r = SC.compare([off(50), off(50.4), off(50.5)]);
  assert.equal(r.verdict, 'converged');
  r.steps.forEach(st => ['dZ', 'relPct', 'magPct', 'phaseDeg'].forEach(k => assert.ok(Number.isFinite(st[k]), k + ' is ' + st[k])));
  assert.ok(Math.abs(r.steps[0].dZ - 0.4) < 1e-9 && Math.abs(r.steps[1].dZ - 0.1) < 1e-9, 'the live source gives the step');
  assert.deepEqual(r.steps[1].sources[0], { dZ: 0, relPct: 0, magPct: 0, phaseDeg: 0 });
  assert.doesNotMatch(r.reasons.join(' '), /NaN/);
  // the live source still decides
  const bad = SC.compare([off(50), off(52), off(53.5)]);
  assert.equal(bad.verdict, 'unconverged'); assert.match(bad.reasons.join(' '), /source 2 changed by 2\.88 %/);
  // the solver gives exactly 0 Ω for a source at 0 V
  const pair = FX.closePair({ d: 2, n1: 20, n2: 20, sources: [{ pos: 'w1c', mag: 0, phase: 0 }, { pos: 'w2c', mag: 1, phase: 0 }] });
  const z = MM.solve(pair, F).sources[0];
  assert.deepEqual([z.R, z.X], [0, 0]);
  const report = SC.run(pair, F);
  assert.notEqual(report.verdict, 'unavailable');
  assert.doesNotMatch(report.reasons.join(' '), /NaN/);
  report.steps.forEach(st => assert.ok(Number.isFinite(st.relPct) && Number.isFinite(st.magPct)));
});

test('verdict: levels that do not report the same sources cannot be compared', () => {
  const one = lvl(50, 0, 2), two = { ok: true, sources: [{ R: 50, X: 0 }, { R: 30, X: 0 }], pin: 1, gain: 2, gainRef: 2, signature: 'same', warnings: [] };
  [[one, two, two], [two, one, two], [two, two, one]].forEach((levels, i) => {
    const r = SC.compare(levels);
    assert.equal(r.verdict, 'unavailable', 'case ' + i);
    assert.match(r.reasons.join(' '), /ha(s|ve) [12] sources? where level \d has [12], so the levels cannot be compared source by source/);
  });
  assert.deepEqual(SC.compare([one, two, two]).reasons, ['Levels 2 and 3 have 2 sources where level 1 has 1, so the levels cannot be compared source by source.']);
  assert.deepEqual(SC.compare([two, two, one]).reasons, ['Level 3 has 1 source where level 1 has 2, so the levels cannot be compared source by source.']);
  // a changed graph and a non-physical level still come first
  assert.equal(SC.compare([one, Object.assign({}, two, { signature: 'x' }), two]).verdict, 'topology-changed');
  assert.equal(SC.compare([one, Object.assign({}, two, { pin: -1 }), two]).verdict, 'unstable');
});

test('verdict: a level 1 that changes its own graph inside the window is not said to differ from level 1', () => {
  const self = SC.compare([lvl(50, 0, 2, { equivalent: false }), lvl(50, 0, 2), lvl(50, 0, 2)]);
  assert.equal(self.verdict, 'topology-changed');
  assert.deepEqual(self.reasons, ['Level 1 does not connect the wires the same way at every frequency of the window. The meshes are different antennas, so their results are not a convergence series.']);
  const both = SC.compare([lvl(50, 0, 2, { equivalent: false }), lvl(50, 0, 2), lvl(50, 0, 2, { signature: 'other' })]);
  assert.deepEqual(both.reasons, ['Level 3 connects the wires differently than level 1, and level 1 does not connect them the same way at every frequency of the window. The meshes are different antennas, so their results are not a convergence series.']);
  const two = SC.compare([lvl(50, 0, 2), lvl(50, 0, 2, { equivalent: false }), lvl(50, 0, 2, { signature: 'other' })]);
  assert.deepEqual(two.reasons, ['Levels 2 and 3 connect the wires differently than level 1. The meshes are different antennas, so their results are not a convergence series.']);
});

test('verdict: with several sources the worst one decides', () => {
  const two = (a, b) => ({ ok: true, sources: [{ R: a, X: 0 }, { R: b, X: 0 }], pin: 1, gain: 5, gainRef: 5, signature: 's', warnings: [] });
  assert.equal(SC.compare([two(50, 30), two(50.1, 30.1), two(50.12, 30.12)]).verdict, 'converged');
  const r = SC.compare([two(50, 30), two(50.1, 31), two(50.12, 32.4)]);
  assert.equal(r.verdict, 'unstable');
  assert.match(r.reasons.join(' '), /source 2/i);
});
