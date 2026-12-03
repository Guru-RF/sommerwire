/* The opt-in mesh convergence check together with the junction rule, measured Z(f) loads and the power account.
 * Run from the repository root:  node --test tests/
 *
 * 1. The graph: where topology.js is loaded (the page and the page's worker), the levels are compared on the graph
 *    of the junction report, and differences are worded as that report words them. The check's own stand-in is
 *    still what the file alone uses.
 * 2. Junctions at wire ends only hold on every level. A targeted level is a mesh of wire pieces whose ends the
 *    solver joins wherever they meet: where that would join what the rule keeps apart, the check is unavailable and
 *    says why, before anything finer is solved. It is never reported as converged or as a changed topology.
 * 3. A measured load is read from its table at the frequency of every solve, on every level and on wire pieces.
 *    A window that leaves the table is not searched, and no solve is spent on it.
 * 4. Power: level 1 is the normal calculation, the account of every level closes, and the account of a mesh of
 *    pieces is that of the same mesh as wires, with every load under its own number.
 * 5. A transmission-line end at a wire centre gets no even segment count, as a source or load there does: on an odd
 *    count it sits half a segment off the centre, so it moves as the mesh is refined, and the page's check (with its
 *    readouts) refuses to compare such levels. The bundled G5RV is the case in point; Help names the others. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const A = require('./fixtures/integration-app');
const FX = require('./fixtures/convergence-fixtures');
const { MM, SWTopology: T, SWConvergence: SC } = A;

const F = 14.175;
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ': got ' + a + ', expected ' + b + ' ± ' + tol);
const explicit = m => Object.assign({}, m, { junctions: 'explicit' });
const counting = () => { const c = { n: 0, at: [] }; c.engine = Object.assign({}, MM, { solve: (m, f) => { c.n++; c.at.push(f); return MM.solve(m, f); } }); return c; };
// the tee of the convergence study: a branch from the middle of an unbroken 10 m wire. Tapered, the 10 m wire has a
// mesh node there as modelled and none on the finer levels; with 20 segments it has one on every level.
const teeTapered = () => FX.tee({ main: -1, feed: -1, branch: -1 }), tee20 = () => FX.tee({ main: 20, feed: -1, branch: -1 });
// a measured part in one arm of a dipole fed where its two wires meet
const ZF = [[13.9, 4, -160], [14.0, 5, -110], [14.1, 6, -55], [14.2, 8, 10], [14.3, 11, 70], [14.4, 15, 140]];
const measured = pos => ({ pos, type: 3, L: 0, C: 0, Q: 0, Qc: 0, Cp: 0, R: 0, X: 0, zf: ZF.map(r => r.slice()) });
const loadedDipole = () => Object.assign(FX.freeSpace([FX.wire(-5.1, 0, 10, 0, 0, 10, -1), FX.wire(0, 0, 10, 5.1, 0, 10, -1)], [{ pos: 'w1e', phase: 0, mag: 1 }]), { loads: [measured('w2c')] });
// a quarter-wave vertical over sixteen radials: each radial carries a sixteenth of the base current, so a targeted
// check leaves the radials as modelled. A fixed resistor at the base of the vertical, a measured part in its middle.
function groundPlane() {
  const wires = [FX.wire(0, 0, 10, 0, 0, 15.1, 10)];
  for (let k = 0; k < 16; k++) wires.push(FX.wire(0, 0, 10, 5 * Math.cos(2 * Math.PI * k / 16), 5 * Math.sin(2 * Math.PI * k / 16), 9, 6));
  return Object.assign(FX.freeSpace(wires, [{ pos: 'w1b', phase: 0, mag: 1 }]), { loads: [{ pos: 'w1e', type: 1, L: 0, C: 0, Q: 0, Qc: 0, Cp: 0, R: 0, X: 0 }, measured('w1c')] });
}

/* ---------- 1. the graph ---------- */
test('with topology.js loaded the levels are compared on the graph of the junction report; the file alone keeps its stand-in', () => {
  const model = FX.teeSplit(), rep = SC.run(model, F);
  assert.equal(rep.graph, 'topology');
  assert.equal(rep.plan.graph, 'topology');
  // the key of a level is the canonical text of that report, so its hash is the signature the Geometry box and the MCP tools show
  const report = T.analyze(model, F);
  assert.equal(rep.levels[0].signature, report.canonical);
  assert.equal(T.hash(rep.levels[0].signature), report.signature);
  assert.match(report.signature, /^swt1-[0-9a-f]{16}$/);
  assert.ok(rep.levels.every(l => l.signature === report.canonical && l.equivalent), 'one graph on the three levels');
  rep.levels.forEach((l, k) => assert.equal(l.signature, T.graph(MM.buildMesh(SC.scaleModel(model, SC.SCALES[k]), F)).canonical, 'level ' + (k + 1)));

  // engine.js and convergence.js alone, as the check's own tests load them: the stand-in, and the same verdicts
  const alone = vm.createContext({ performance });
  for (const f of ['engine.js', 'convergence.js']) vm.runInContext(fs.readFileSync(path.join(A.ROOT, f), 'utf8'), alone, { filename: f });
  const lone = alone.SWConvergence.run(A.plain(model), F);
  assert.equal(lone.graph, 'provisional');
  assert.equal(lone.verdict, rep.verdict);
  assert.deepEqual(A.plain(lone.levels.map(l => [l.unknowns, l.sources[0].R, l.sources[0].X])), rep.levels.map(l => [l.unknowns, l.sources[0].R, l.sources[0].X]), 'the numbers do not depend on the signature');
  assert.equal(alone.SWConvergence.run(A.plain(teeTapered()), F).verdict, 'topology-changed');
  // the stand-in can still be asked for where topology.js is loaded, and another signature can still be installed
  assert.equal(SC.run(model, F, { signature: SC.graphSignature, signatureDiff: SC.signatureDiff }).graph, 'provisional');
  try {
    SC.use({ signature: () => ({ key: 'one graph' }) });
    const custom = SC.run(teeTapered(), F);
    assert.equal(custom.graph, 'custom'); assert.notEqual(custom.verdict, 'topology-changed');
  } finally { SC.use(); }
  assert.equal(SC.run(model, F).graph, 'topology', 'use() without arguments goes back to the topology graph');
});

test('a branch on an unbroken wire: a changed topology, in the words of the junction report, which warns of the same joint', () => {
  const model = teeTapered(), rep = SC.run(model, F);
  assert.equal(rep.verdict, 'topology-changed');
  assert.deepEqual(rep.levels.map(l => l.equivalent), [true, false, false]);
  assert.deepEqual(rep.levels[1].diff, ['level 1 only: w3b on w2', 'level 2 only: w3b open']);
  assert.deepEqual(rep.levels[2].diff, ['level 1 only: w3b on w2', 'level 3 only: w3b open']);
  // the junction report of the model as it is names the very same joint as made by the mesh alone
  const w = T.analyze(model, F).warnings.find(x => x.code === 'mesh-junction');
  assert.ok(w && w.connected && w.short === 'w3b on w2, joined by the mesh only', JSON.stringify(w));
  const note = rep.notes.find(n => /comes and goes with the segmentation/.test(n));
  assert.match(note, /Split the other wire at the meeting point/);
  assert.match(note, /With Junctions set to Wire ends only, wires are joined at wire ends and nowhere else on every mesh, so such a meeting point stays open until the wire is split there\.$/);
});

test('a wire lying on the ground is one entry of the graph however it is cut; the stand-in counts its ground nodes and sees a change', () => {
  const model = { wires: [FX.wire(0, 0, 0, 0, 0, 5, 10), FX.wire(0, 0, 0, 6, 0, 0, 12)], sources: [{ pos: 'w1b', phase: 0, mag: 1 }], loads: [], tls: [], ground: { type: 1, height: 0 }, material: 0, seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 }, z0: 50 };
  const plan = SC.plan(model, F);
  assert.equal(plan.graph, 'topology'); assert.equal(plan.equivalent, true);
  assert.ok(plan.levels[0].signature.includes('\nN|w2*|G'), plan.levels[0].signature);
  assert.ok(plan.levels[0].unknowns < plan.levels[1].unknowns && plan.levels[1].unknowns < plan.levels[2].unknowns);
  assert.equal(SC.plan(model, F, { signature: SC.graphSignature, signatureDiff: SC.signatureDiff }).equivalent, false);
});

/* ---------- 2. junctions at wire ends only ---------- */
test('wire ends only: the branch is open on every level, so the levels are one antenna and the check gives a verdict on it', () => {
  for (const model of [teeTapered(), tee20()]) {
    const rep = SC.run(explicit(model), F);
    assert.notEqual(rep.verdict, 'topology-changed'); assert.notEqual(rep.verdict, 'unavailable');
    assert.equal(rep.levels.length, 3);
    assert.ok(rep.levels.every(l => l.ok && l.equivalent && l.signature === rep.levels[0].signature));
    assert.ok(rep.levels[0].signature.includes('\nN|w3b|1|O'), 'the branch begin is an open end: ' + rep.levels[0].signature);
    assert.ok(!/\*/.test(rep.levels[0].signature), 'no joint on the inside of a wire');
    assert.ok(!rep.notes.some(n => /comes and goes/.test(n)));
    // every level was meshed by that rule: its graph is the graph of the scaled model under it
    rep.levels.forEach((l, k) => assert.equal(T.analyze(SC.scaleModel(explicit(model), SC.SCALES[k]), F).mode, 'explicit'));
  }
  // with 20 segments the default rule keeps the branch joined on every level: another antenna, also one graph
  const joined = SC.run(tee20(), F), open = SC.run(explicit(tee20()), F);
  assert.ok(joined.levels.every(l => l.equivalent)); assert.notEqual(joined.levels[0].signature, open.levels[0].signature);
  assert.ok(Math.abs(joined.levels[0].sources[0].X - open.levels[0].sources[0].X) > 10, 'and other numbers');
});

test('targeted refinement cannot keep wire ends only where its pieces meet the branch: unavailable, said before level 2 is solved', () => {
  const c = counting(), rep = SC.run(explicit(tee20()), F, { policy: 'targeted', engine: c.engine });
  assert.equal(rep.verdict, 'unavailable');
  assert.equal(rep.piecesFault, true);
  assert.deepEqual(rep.targeted.quiet, [2], 'the branch carries little current and stays as modelled');
  assert.equal(c.n, 1, 'only level 1 was solved');
  assert.equal(rep.levels.length, 1);
  assert.equal(rep.reasons[0], 'Targeted refinement cannot keep junctions at wire ends only on this model: its finer levels are meshes of one-segment wire pieces, and the solver joins the ends of ' +
    'pieces wherever they meet, which would connect what that rule keeps apart (level 1 only: w3b open; level 2 only: w3b on w2; level 3 only: w3b on w2). Use the check on all wires.');
  assert.equal(rep.reasons[1], 'Levels 2 and 3 were not run.');
  assert.deepEqual(rep.plan.levels.map(l => [!!l.differs, !!l.pieces]), [[false, false], [true, true], [true, true]]);
  assert.ok(!rep.notes.some(n => /comes and goes|Split the other wire/.test(n)), 'not the advice for a model whose own topology changes');
  // the same with the check's stand-in signature: what is reported does not depend on which graph is read
  const lone = SC.run(explicit(tee20()), F, { policy: 'targeted', signature: SC.graphSignature, signatureDiff: SC.signatureDiff });
  assert.equal(lone.verdict, 'unavailable'); assert.equal(lone.piecesFault, true); assert.equal(lone.levels.length, 1);
  assert.match(lone.reasons[0], /^Targeted refinement cannot keep junctions at wire ends only on this model/);
  // what it asks for works: the check on all wires gives its verdict on the three levels
  const all = SC.run(explicit(tee20()), F);
  assert.equal(all.levels.length, 3); assert.ok(all.levels.every(l => l.equivalent)); assert.ok(!all.piecesFault);
  // and the default rule is not affected: there the pieces join exactly what the mesh nodes join
  const legacy = SC.run(tee20(), F, { policy: 'targeted' });
  assert.ok(!legacy.piecesFault); assert.notEqual(legacy.verdict, 'unavailable'); assert.ok(legacy.levels.every(l => l.equivalent));
});

test('two wires that cross node on node: open by the rule on every level of the check on all wires; targeted pieces would join them, and say so', () => {
  // a driven dipole and a wire across it at right angles, away from the source, both with a mesh node at the crossing
  const cross = rule => Object.assign(FX.freeSpace([FX.wire(-5, 0, 0, 5, 0, 0, 20), FX.wire(2, -3, 0, 2, 3, 0, 20)], [{ pos: 'w1c', phase: 0, mag: 1 }]), rule ? { junctions: rule } : {});
  assert.deepEqual(T.analyze(cross(), F).warnings.map(w => w.code), ['mesh-crossing'], 'the default rule joins them through the mesh, and the junction report warns');
  assert.deepEqual(T.analyze(cross('explicit'), F).advisories.map(a => a.code), ['open-crossing']);
  const all = SC.run(cross('explicit'), F);
  assert.equal(all.levels.length, 3); assert.ok(all.levels.every(l => l.equivalent && !/\*/.test(l.signature)), 'not joined on any level');
  const c = counting(), rep = SC.run(cross('explicit'), F, { policy: 'targeted', engine: c.engine });
  assert.deepEqual(rep.targeted.quiet, [1], 'the crossing wire carries no current to speak of');
  assert.equal(rep.verdict, 'unavailable'); assert.equal(rep.piecesFault, true); assert.equal(rep.levels.length, 1); assert.equal(c.n, 1);
  assert.match(rep.reasons[0], /^Targeted refinement cannot keep junctions at wire ends only on this model.*level 2 only: w1 across w2.*Use the check on all wires\.$/);
  // under the default rule the crossing is a joint of the model on every level, and nothing is refused
  const joined = SC.run(cross(), F, { policy: 'targeted' });
  assert.ok(!joined.piecesFault); assert.equal(joined.levels.length, 3); assert.ok(joined.levels.every(l => l.equivalent && l.signature.includes('N|w1*+w2*|4')));
});

test('targeted refinement keeps wire ends only where no piece end meets another wire: its levels are solved, on the same graph', () => {
  // tapered, the finer meshes of the unbroken wire have no node at the branch: the pieces join nothing new
  const rep = SC.run(explicit(teeTapered()), F, { policy: 'targeted' });
  assert.ok(!rep.piecesFault); assert.notEqual(rep.verdict, 'unavailable'); assert.notEqual(rep.verdict, 'topology-changed');
  assert.deepEqual(rep.levels.map(l => !!l.pieces), [false, true, true]);
  assert.ok(rep.levels.every(l => l.equivalent && l.signature === rep.levels[0].signature), 'the pieces, in the model\'s wire numbers, are the graph of level 1');
  // a mesh cut into pieces at its own nodes: the same graph under the default rule, and under wire ends only wherever no piece end meets another wire
  for (const model of [teeTapered(), explicit(FX.teeSplit()), explicit(groundPlane())]) {
    const mesh = MM.buildMesh(model, F), ex = SC.explicitModel(model, SC.wireNodes(mesh), () => mesh, MM);
    assert.equal(T.graph(MM.buildMesh(ex.model, F), ex.wireMap).canonical, T.graph(mesh).canonical);
    assert.equal(ex.model.junctions, model.junctions, 'the rule travels with the pieces');
  }
  // and where one does, the graph says so (this is what the check above stops on)
  const mesh = MM.buildMesh(explicit(tee20()), F), ex = SC.explicitModel(explicit(tee20()), SC.wireNodes(mesh), () => mesh, MM);
  assert.deepEqual(T.compare(T.graph(mesh).canonical, T.graph(MM.buildMesh(ex.model, F), ex.wireMap).canonical), { same: false, onlyA: ['N|w3b|1|O'], onlyB: ['N|w2*+w3b|3'] });
  assert.throws(() => T.graph(mesh, ex.wireMap), /the wire map must name a model wire for every wire of the mesh/);
});

test('a piece level that connects differently only at a window frequency: no verdict on it and no resonance either', () => {
  // a signature that differs for a mesh of pieces at any other frequency than the calculation frequency
  const signature = (mesh, wireMap) => ({ key: wireMap && Math.abs(mesh.f - F) > 1e-9 ? 'pieces joined' : 'as modelled' });
  const model = explicit(groundPlane());
  const rep = SC.run(model, F, { policy: 'targeted', window: { from: 14.0, to: 14.35 }, windowPoints: 3, windowIterations: 1, signature, signatureDiff: (a, b, labels) => [labels[1] + ': pieces joined'] });
  assert.equal(rep.graph, 'custom');
  assert.equal(rep.verdict, 'unavailable'); assert.equal(rep.piecesFault, true);
  assert.match(rep.reasons[0], /^Targeted refinement cannot keep junctions at wire ends only on this model.*\(level 2 at 14 MHz: pieces joined/);
  assert.equal(rep.resonance.verdict, 'unavailable');
  assert.equal(rep.resonance.reasons[0], 'The targeted levels could not keep junctions at wire ends only, so their resonances are not compared.');
  // the same differences under the default rule are the model's own: a changed topology, as before
  const legacy = SC.run(groundPlane(), F, { policy: 'targeted', window: { from: 14.0, to: 14.35 }, windowPoints: 3, windowIterations: 1, signature, signatureDiff: (a, b, labels) => [labels[1] + ': pieces joined'] });
  assert.equal(legacy.verdict, 'topology-changed'); assert.ok(!legacy.piecesFault);
});

/* ---------- 3. measured loads ---------- */
test('a measured load is read from its table at the frequency of every solve: the resonance of the check is that of the table, not of a value carried along', () => {
  const model = loadedDipole(), window = { from: 13.95, to: 14.38 };
  const c = counting(), rep = SC.run(model, F, { window, engine: c.engine });
  assert.equal(rep.verdict, 'converged'); assert.equal(rep.resonance.verdict, 'converged');
  // level 1 is the normal calculation, with the table at the calculation frequency
  const direct = MM.solve(model, F).sources[0];
  assert.deepEqual([rep.levels[0].sources[0].R, rep.levels[0].sources[0].X], [direct.R, direct.X]);
  // every frequency that was solved lies inside the window, so inside the table
  assert.ok(c.at.every(f => f === F || (f >= window.from && f <= window.to)), c.at.join(' '));
  assert.ok(c.n > 3 * 6, c.n + ' solves');
  // the resonance it found is where the model with its table has X = 0
  const fr = rep.resonance.levels[0].f;
  assert.ok(Math.abs(MM.solve(model, fr).sources[0].X) < 0.02, 'X at ' + fr + ' MHz');
  // the same part frozen at its value at the calculation frequency resonates elsewhere: the table was followed
  const z = MM.measuredZ(model.loads[0], F, 0), frozen = Object.assign({}, model, { loads: [{ pos: 'w2c', type: 1, L: 0, C: 0, Q: 0, Qc: 0, Cp: 0, R: z[0], X: z[1] }] });
  const rf = SC.run(frozen, F, { window });
  assert.deepEqual([rf.levels[0].sources[0].R, rf.levels[0].sources[0].X], [direct.R, direct.X], 'the same antenna at the calculation frequency');
  assert.ok(rf.resonance.levels[0].f - fr > 0.05, 'table ' + fr.toFixed(4) + ' MHz, frozen ' + rf.resonance.levels[0].f.toFixed(4) + ' MHz');
});

test('a window that leaves the table is not searched and costs no solve; the impedance verdict stands and the reason names the load', () => {
  const model = loadedDipole(), c = counting();
  const rep = SC.run(model, F, { window: { from: 13.8, to: 14.3 }, engine: c.engine });
  assert.equal(c.n, 3, 'one solve per level, none for the window');
  assert.equal(rep.verdict, 'converged');
  assert.equal(rep.resonance.verdict, 'unavailable'); assert.equal(rep.resonance.window, null);
  const why = 'Load 1 (w2c): the measured Z(f) table covers 13.9 to 14.4 MHz; 13.8 MHz is outside it. Measured data is not extrapolated. The resonance window must lie inside the table.';
  assert.deepEqual(rep.resonance.reasons, [why]);
  assert.ok(rep.notes.includes('Resonance was not compared: ' + why));
  assert.ok(rep.levels.every(l => l.resonance === undefined));
  // the window that is not searched is not planned for either: the budget is judged on the calculation frequency alone
  assert.ok(rep.plan.levels.every(l => l.maxAt === F && l.maxUnknowns === l.unknowns));
  // the upper end outside
  const top = SC.run(model, F, { window: { from: 14.0, to: 14.5 } });
  assert.match(top.resonance.reasons[0], /^Load 1 \(w2c\): the measured Z\(f\) table covers 13\.9 to 14\.4 MHz; 14\.5 MHz is outside it\./);
  // targeted refinement says the same before its finer levels exist
  const t = SC.run(Object.assign(groundPlane(), {}), F, { policy: 'targeted', window: { from: 13.0, to: 14.3 } });
  assert.match(t.resonance.reasons[0], /^Load 2 \(w1c\): the measured Z\(f\) table covers 13\.9 to 14\.4 MHz; 13 MHz is outside it\./);
  // a table that covers the window is searched as before
  assert.equal(SC.run(model, F, { window: { from: 13.9, to: 14.4 } }).resonance.verdict, 'converged');
});

test('a calculation frequency outside the table: the check is unavailable with the solver\'s refusal, after one attempt', () => {
  const c = counting(), rep = SC.run(loadedDipole(), 14.6, { engine: c.engine });
  assert.equal(rep.verdict, 'unavailable'); assert.equal(c.n, 1);
  assert.deepEqual(rep.reasons, ['Level 1 was not solved: Load 1 (w2c): the measured Z(f) table covers 13.9 to 14.4 MHz; 14.6 MHz is outside it. Measured data is not extrapolated.', 'Levels 2 and 3 were not run.']);
});

test('targeted levels carry the junction rule and the table: a mesh of pieces solves to the same impedance at every frequency of the table', () => {
  const model = explicit(groundPlane());
  const mesh = MM.buildMesh(model, F), ex = SC.explicitModel(model, SC.wireNodes(mesh), () => mesh, MM);
  assert.equal(ex.model.junctions, 'explicit');
  assert.deepEqual(ex.model.loads.map(l => l.type), [1, 3]); assert.deepEqual(ex.model.loads[1].zf, ZF);
  for (const f of [13.95, F, 14.35]) {
    const a = MM.solve(model, f).sources[0], b = MM.solve(ex.model, f).sources[0];
    near(b.R / a.R, 1, 1e-9, 'R at ' + f); near(b.X / a.X, 1, 1e-9, 'X at ' + f);
  }
  assert.throws(() => MM.solve(ex.model, 14.6), /Load 2 \(w\d+e\): the measured Z\(f\) table covers 13\.9 to 14\.4 MHz/, 'and the pieces are refused outside the table as the model is');
  // the check itself: the radials stay as modelled, the vertical with its two loads is refined, on one graph
  const rep = SC.run(model, F, { policy: 'targeted', window: { from: 13.95, to: 14.38 } });
  assert.ok(!rep.piecesFault); assert.notEqual(rep.verdict, 'unavailable'); assert.notEqual(rep.verdict, 'topology-changed');
  assert.deepEqual(rep.targeted.refined, [0]); assert.equal(rep.targeted.quiet.length, 16);
  assert.deepEqual(rep.levels.map(l => !!l.pieces), [false, true, true]);
  assert.ok(rep.levels.every(l => l.ok && l.equivalent));
  assert.ok(rep.levels.every(l => l.resonance && l.resonance.status === 'ok'), JSON.stringify(rep.levels.map(l => l.resonance && l.resonance.status)));
  // against the check on all wires: the same level 1, and a level 3 that agrees closely although the radials were left alone
  const all = SC.run(model, F);
  assert.deepEqual(rep.levels[0].sources, all.levels[0].sources);
  assert.ok(Math.hypot(rep.levels[2].sources[0].R - all.levels[2].sources[0].R, rep.levels[2].sources[0].X - all.levels[2].sources[0].X) < 0.5);
  assert.ok(rep.levels[2].unknowns < all.levels[2].unknowns);
});

/* ---------- 4. power ---------- */
test('power and convergence: level 1 is the normal calculation, and the account of every level closes with the table load at that level', () => {
  const model = explicit(groundPlane());
  const rep = SC.run(model, F);
  assert.equal(rep.levels.length, 3);
  const shares = rep.levels.map((l, k) => {
    const lm = SC.scaleModel(model, SC.SCALES[k]), res = MM.solve(lm, F), p = MM.power.budget(res, lm, { pat: MM.makePattern(res, lm) });
    assert.equal(l.pin, p.accepted, 'level ' + (k + 1) + ': the accepted power of the check is that of the account');
    assert.deepEqual(p.loads.items.map(x => [x.index, x.connected]), [[0, false], [1, true]], 'the resistor at the open top carries nothing; the measured part is load 2');
    const h = MM.locate(res.mesh, 'w1c').half, cur = res.halfRe[h] ** 2 + res.halfIm[h] ** 2;
    near(p.loads.items[1].power / (0.5 * 7.5 * cur), 1, 1e-12, 'level ' + (k + 1) + ': 1/2 R(f) |I|^2 with the table at ' + F + ' MHz');
    assert.equal(p.remainder.kind, 'unresolved');
    near(p.loads.share + p.radiated.share, 1, 0.01, 'level ' + (k + 1) + ': closure');
    return p.loads.items[1].share;
  });
  // level 1 is what the page's own calculation shows in its power box
  const page = A.result(model, F).out.power;
  assert.equal(page.accepted, rep.levels[0].pin); near(page.loads.items[1].share, shares[0], 1e-15, 'the share of the power box');
  // and the share of the table load settles with the refinement
  assert.ok(Math.abs(shares[2] - shares[1]) < Math.abs(shares[1] - shares[0]) + 1e-4 && Math.abs(shares[2] - shares[1]) < 0.002, shares.map(s => (100 * s).toFixed(3) + ' %').join(', '));
});

test('the power account of a mesh of pieces is that of the same mesh as wires, with every load under its own number', () => {
  const model = explicit(groundPlane()), mesh = MM.buildMesh(model, F), ex = SC.explicitModel(model, SC.wireNodes(mesh), () => mesh, MM);
  const ra = MM.solve(model, F), rb = MM.solve(ex.model, F);
  const a = MM.power.budget(ra, model, { pat: MM.makePattern(ra, model) }), b = MM.power.budget(rb, ex.model, { pat: MM.makePattern(rb, ex.model) });
  near(b.accepted / a.accepted, 1, 1e-9, 'accepted');
  near(b.radiated.power / a.radiated.power, 1, 1e-9, 'radiated');
  assert.deepEqual(b.loads.items.map(l => [l.index, l.connected]), a.loads.items.map(l => [l.index, l.connected]));
  near(b.loads.items[1].power / a.loads.items[1].power, 1, 1e-9, 'the table load');
  // its position is a piece of the model wire it sits on; the map of the pieces leads back to it
  assert.equal(ex.ports[b.loads.items[1].pos], 'w1c'); assert.equal(ex.ports[b.loads.items[0].pos], 'w1e');
  assert.deepEqual(b.flags, a.flags);
});

/* ---------- 5. a transmission-line end at a wire centre ---------- */
// where the solver attaches an end given as wNc: the node nearest the wire centre (engine.js locate)
const lineEnd = (mesh, spec) => { const loc = MM.locate(mesh, spec), sg = mesh.segs[loc.seg]; return loc.half % 2 ? sg.p1 : sg.p0; };
const bundled = prefix => { const ex = A.EXAMPLES.find(e => e.name.startsWith(prefix)); assert.ok(ex, prefix); return A.numeric(A.build(ex)); };

test('bundled G5RV: its ladder line ends on another point of the flat top on each level, so the page\'s check is unavailable', () => {
  const m = bundled('G5RV,'), f = m.freq, now = () => 0;
  assert.deepEqual(m.tls.map(t => [t.p1, t.p2]), [['w1c', 'w2c']]);
  assert.equal(m.wires[0].seg, -1, 'a tapered flat top');
  // the solver makes the count even for a source or load at a wire centre, not for a line end
  const meshes = [1, 2, 4].map(s => MM.buildMesh(SC.scaleModel(m, s), f));
  assert.deepEqual(meshes.map(mesh => mesh.wireSegs[0].length), [66, 125, 243]);
  [0, -0.131654, -0.065859].forEach((y, k) => near(lineEnd(meshes[k], 'w1c')[1], y, 1e-6, 'level ' + (k + 1) + ': y of the line end on w1'));
  const page = SC.run(m, f, { now, meshDetails: true });
  assert.ok(page.levels.every(l => l.ok && l.equivalent), 'the wires connect the same way on every level');
  assert.equal(page.verdict, 'unavailable');
  assert.deepEqual(page.reasons, ['Level 2 — The physical attachment for line 1 p1 (w1c) differs from level 1.']);
  assert.deepEqual(page.steps, [], 'no change between levels fed at different points');
  assert.equal(SC.run(m, f, { now }).verdict, 'converged', 'what the check said before the readouts, and still says without them');
  // the remedies Help gives: a fixed even Seg count, or the flat top split where the line ends and the line on that end
  const fixed = A.plain(m), split = A.plain(m);
  fixed.wires[0].seg = 66;
  split.wires.splice(1, 0, Object.assign({}, split.wires[0], { y1: 0 })); split.wires[0].y2 = 0;
  split.sources.forEach(s => { s.pos = 'w3c'; });
  split.tls[0].p1 = 'w1e'; split.tls[0].p2 = 'w3c';
  for (const [what, model] of [['a fixed even count', fixed], ['a split flat top', split]]) {
    const r = SC.run(model, f, { now, meshDetails: true });
    assert.equal(r.steps.length, 2, what);
    assert.equal(r.verdict, 'converged', what);
  }
});

test('Help names the bundled examples whose line end moves with the mesh, and the solver moves a line end of each', () => {
  const help = fs.readFileSync(path.join(A.ROOT, 'help.html'), 'utf8'), at = help.indexOf('<li id="m-conv-lines">'), item = help.slice(at, help.indexOf('</li>', at));
  assert.ok(at > 0);
  for (const [prefix, words] of [['G5RV,', 'G5RV'], ['ZS6BKW,', 'ZS6BKW'], ['Delta loop, 40 m,', '40 m delta loop'], ['Spiderbeam-style', 'Spiderbeam-style Yagi'],
    ['Log-periodic dipole array (LPDA)', 'LPDA'], ['G3TXQ hexbeam,', 'G3TXQ hexbeam']]) {
    assert.ok(item.includes(words), words);
    const m = bundled(prefix), ends = m.tls.flatMap(t => [t.p1, t.p2]).filter(p => /^w\d+c$/.test(p));
    const points = [1, 2, 4].map(s => { const mesh = MM.buildMesh(SC.scaleModel(m, s), m.freq); return ends.map(p => lineEnd(mesh, p)); });
    assert.ok(points.slice(1).some(level => level.some((p, i) => p.some((v, j) => Math.abs(v - points[0][i][j]) > 1e-6))), words + ': a line end moves on a finer level');
  }
});
