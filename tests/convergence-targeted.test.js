// Opt-in mesh-convergence check (convergence.js): targeted refinement. The mixed meshes are realised through the
// public solver API (one-segment wires), so these tests first prove that this reproduces the solver's own mesh,
// then check which wires are refined, and compare targeted with uniform refinement on the DX Commander at
// comparable cost. Run: node --test tests/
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
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ' expected ' + b + ' ± ' + tol + ', got ' + a);
const dist = (a, b) => Math.hypot(a.sources[0].R - b.sources[0].R, a.sources[0].X - b.sources[0].X);
function spy() {
  const calls = [];
  return { calls, engine: Object.assign({}, MM, { solve(m, f) { const r = MM.solve(m, f); calls.push({ f, N: r.N }); return r; } }) };
}
// vertical with n horizontal radials in free space, fed at the foot: with twelve radials each carries a twelfth
const radialPlane = (n, seg = -1) => FX.freeSpace([FX.wire(0, 0, 0, 0, 0, 5.05, seg)].concat(Array.from({ length: n }, (_, i) => {
  const a = 2 * Math.PI * i / n; return FX.wire(0, 0, 0, +(5.2 * Math.cos(a)).toFixed(4), +(5.2 * Math.sin(a)).toFixed(4), 0, seg);
})), [{ pos: 'w1b', phase: 0, mag: 1 }]);

// every wire given the nodes of the scaled model's own mesh must solve to the scaled model's own result
function sameAsScaled(model, f, s, label) {
  const scaled = SC.scaleModel(model, s), mesh = MM.buildMesh(scaled, f), direct = MM.solve(scaled, f);
  const ex = SC.explicitModel(model, SC.wireNodes(mesh), () => mesh, MM), via = MM.solve(ex.model, f);
  assert.equal(via.N, direct.N, label + ': same number of unknowns');
  direct.sources.forEach((sr, j) => {
    const tol = 1e-8 * Math.max(1, Math.hypot(sr.R, sr.X));
    near(via.sources[j].R, sr.R, tol, label + ' R' + (j + 1)); near(via.sources[j].X, sr.X, tol, label + ' X' + (j + 1));
  });
  assert.equal(SC.graphSignature(via.mesh, ex.wireMap).key, SC.graphSignature(direct.mesh).key, label + ': same connection graph, in the model\'s wire numbers');
  return { direct, via, ex };
}

test('explicit mesh: one-segment wires reproduce the solver\'s own mesh, ports included', () => {
  sameAsScaled(FX.tee({ main: 20 }), F, 1, 'tee, centre source');
  sameAsScaled(FX.teeSplit(), F, 2, 'split tee, tapered');
  sameAsScaled(FX.closePair({ n1: 20, n2: 80, sources: FX.WEAK_MODE }), F, 1, 'two sources');
  // a load in the middle of the branch and one at a wire end
  const loaded = FX.teeSplit();
  loaded.loads = [{ pos: 'w4c', type: 1, L: 0, C: 0, Q: 0, R: 50, X: 20 }, { pos: 'w3e', type: 1, L: 0, C: 0, Q: 0, R: 5, X: 0 }];
  sameAsScaled(loaded, F, 2, 'loads');
  // a transmission line from the driven dipole to a second one
  const line = FX.freeSpace([FX.wire(0, -5, 0, 0, 5, 0, -1), FX.wire(3, -4.6, 0, 3, 4.6, 0, -1)], [{ pos: 'w1c', phase: 0, mag: 1 }]);
  line.tls = [{ p1: 'w1c', p2: 'w2c', z0: 50, vf: 1, len: 3, rev: true, loss: 0, lossF: 0 }];
  sameAsScaled(line, F, 2, 'transmission line');
  // insulated wire: the wire list of the insulation follows the pieces
  const ins = FX.freeSpace([FX.wire(0, -5, 0, 0, 5, 0, -1), FX.wire(3, -4.6, 0, 3, 4.6, 0, -1)], [{ pos: 'w1c', phase: 0, mag: 1 }]);
  ins.ins = { t: 0.0008, er: 2.3, tand: 0, wires: [1] };
  const r = sameAsScaled(ins, F, 2, 'insulation');
  assert.equal(r.ex.model.ins.wires.length, MM.buildMesh(SC.scaleModel(ins, 2), F).wireSegs[1].length);
  assert.notEqual(MM.solve(Object.assign({}, ins, { ins: null }), F).sources[0].X, r.direct.sources[0].X, 'the insulation matters in this fixture');
  // ground: a wire standing on perfect ground, and a dipole lifted by the ground height setting
  const mono = FX.freeSpace([FX.wire(0, 0, 0, 0, 0, 5.1, -1), FX.wire(0, 0, 5.1, 2, 0, 5.1, -1)], [{ pos: 'w1b', phase: 0, mag: 1 }]);
  mono.ground = { type: 1, height: 0 };
  const onGround = sameAsScaled(mono, F, 2, 'vertical on perfect ground');
  assert.match(SC.graphSignature(onGround.via.mesh, onGround.ex.wireMap).key, /G:w1b/);
  const lifted = FX.freeSpace([FX.wire(0, -5, 0, 0, 5, 0, -1)], [{ pos: 'w1c', phase: 0, mag: 1 }]);
  lifted.ground = { type: 1, height: 7.5 };
  sameAsScaled(lifted, F, 2, 'dipole lifted by the ground height');
  // the DX Commander with its feed at a wire start, over Sommerfeld ground
  const dx = sameAsScaled(FX.dxCommander(), 7.15, 1, 'DX Commander');
  near(dx.via.sources[0].R, 48.525, 0.001); near(dx.via.sources[0].X, -17.562, 0.001);
});

test('explicit mesh: a wire map gives every piece its model wire, and unrefined wires keep their nodes', () => {
  const m = FX.teeSplit(), base = MM.buildMesh(m, F), fine = MM.buildMesh(SC.scaleModel(m, 2), F);
  const nb = SC.wireNodes(base), nf = SC.wireNodes(fine);
  assert.deepEqual(nb.map(n => n.length - 1), base.wireSegs.map(l => l.length));
  const mixed = [nf[0], nf[1], nb[2], nf[3]];                       // wire 3 stays as it is
  const ex = SC.explicitModel(m, mixed, i => (i === 2 ? base : fine), MM);
  assert.equal(ex.model.wires.length, mixed.reduce((t, n) => t + n.length - 1, 0));
  assert.ok(ex.model.wires.every(w => w.seg === 1));
  assert.deepEqual(ex.wireMap.filter(w => w.first).map(w => w.wire), [0, 1, 2, 3]);
  assert.deepEqual(ex.wireMap.filter(w => w.last).map(w => w.wire), [0, 1, 2, 3]);
  const mesh = MM.buildMesh(ex.model, F);
  assert.equal(mesh.segs.length, fine.segs.length - fine.wireSegs[2].length + base.wireSegs[2].length);
  assert.equal(SC.graphSignature(mesh, ex.wireMap).key, SC.graphSignature(base).key);
  assert.equal(JSON.stringify(m), JSON.stringify(FX.teeSplit()), 'the model is not modified');
});

test('explicit mesh: a port on a wire the model does not have stays on no wire, as the solver treats it in the model', () => {
  // wire 40 and wire 41 of a 13-wire model: the solver ignores the load, the second source and the line
  const loose = () => {
    const m = radialPlane(12);
    m.loads = [{ pos: 'w40c', type: 1, L: 0, C: 0, Q: 0, R: 50, X: 0 }];
    m.sources.push({ pos: 'w40c', phase: 0, mag: 1 });
    m.tls = [{ p1: 'w1b', p2: 'w41e', z0: 50, vf: 1, len: 3, rev: false, loss: 0, lossF: 0 }];
    return m;
  };
  const m = loose(), mesh = MM.buildMesh(SC.scaleModel(m, 2), F);
  const ex = SC.explicitModel(m, SC.wireNodes(mesh), () => mesh, MM), pieces = ex.model.wires.length;
  assert.ok(pieces > 41, 'the pieces are numbered past the dangling wire numbers: ' + pieces);
  [ex.model.loads[0].pos, ex.model.sources[1].pos, ex.model.tls[0].p2].forEach(spec => assert.ok(MM.parsePos(spec).wire >= pieces, spec + ' must not land on a piece'));
  assert.equal(ex.ports[ex.model.loads[0].pos], 'w40c', 'and the position in the model can be found back');
  assert.equal(ex.ports[ex.model.tls[0].p2], 'w41e');
  assert.equal(ex.ports[ex.model.sources[0].pos], 'w1b');
  const direct = MM.solve(SC.scaleModel(m, 2), F), via = MM.solve(ex.model, F);
  assert.equal(direct.sources.length, 1); assert.equal(via.sources.length, 1);
  near(via.sources[0].R, direct.sources[0].R, 1e-7); near(via.sources[0].X, direct.sources[0].X, 1e-7);
  // a targeted check gives the numbers of the model without the dangling ports, on every level
  const clean = SC.run(radialPlane(12), F, { policy: 'targeted' }), report = SC.run(loose(), F, { policy: 'targeted' });
  assert.equal(report.targeted.quiet.length, 12);
  assert.equal(report.verdict, clean.verdict);
  report.levels.forEach((l, k) => {
    assert.equal(l.sources.length, 1);
    near(l.sources[0].R, clean.levels[k].sources[0].R, 1e-9); near(l.sources[0].X, clean.levels[k].sources[0].X, 1e-9);
  });
  // the solver's remark about the line names the model's own positions on every level, and is not new on level 2
  report.levels.forEach(l => assert.ok(l.warnings.some(w => /^Transmission line 1 \(w1b to w41e\) needs two different points/.test(w)), l.warnings.join(' | ')));
  assert.doesNotMatch(report.notes.join(' '), /adds a solver warning/);
});

test('targeted check: solver warnings name the model\'s wires, and a warning that level 1 already had is not new', () => {
  // a driven dipole 10 m up, a 2 m rod standing on real ground 8 m away, and a wire of no length
  const m = FX.freeSpace([FX.wire(0, -5, 10, 0, 5, 10, -1), FX.wire(8, 0, 0, 8, 0, 2, -1), FX.wire(3, 3, 3, 3, 3, 3, -1)], [{ pos: 'w1c', phase: 0, mag: 1 }]);
  m.ground = { type: 2, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' };
  const report = SC.run(m, F, { policy: 'targeted' });
  assert.deepEqual(report.targeted.refined, [0]);
  assert.deepEqual(report.targeted.quiet, [1, 2]);
  assert.ok(report.levels.every(l => l.ok));
  const pieces = report.levels[2].segments;
  assert.ok(pieces > 40, 'level 3 has ' + pieces + ' pieces, so piece numbers would be far past wire 3');
  report.levels.forEach(l => {
    assert.ok(l.warnings.some(w => /^Wires touching the ground \(w2\)/.test(w)), 'level ' + (l.index + 1) + ': ' + l.warnings.join(' | '));
    assert.ok(l.warnings.includes('Wire 3 has zero length.'), 'level ' + (l.index + 1) + ': ' + l.warnings.join(' | '));
    assert.ok(!l.warnings.some(w => /\bw\d\d|Wire \d\d/.test(w)), 'no piece numbers: ' + l.warnings.join(' | '));
  });
  assert.doesNotMatch(report.notes.join(' '), /adds a solver warning/);
  // a warning that only a finer level has is still reported, in the model's wire numbers
  const noisy = Object.assign({}, MM, { solve(model, f) {
    const r = MM.solve(model, f);
    if (model.wires.length > 3) r.warnings.push('Wire ' + model.wires.length + ' is odd, as are w1, w2, w3, w' + model.wires.length + ' …');
    return r;
  } });
  const second = SC.run(m, F, { policy: 'targeted', engine: noisy });
  const added = second.notes.filter(n => /adds a solver warning/.test(n));
  assert.deepEqual(added, ['Level 2 adds a solver warning: Wire 3 is odd, as are w1, w3 …']);
});

test('classification: ports, active wires and close conductors are refined; quiet radials are not', () => {
  const dx = FX.dxCommander(), res = MM.solve(dx, 7.15);
  const c = SC.classify(dx, 7.15, res, { engine: MM });
  const radials = Array.from({ length: 16 }, (_, i) => 19 + i), arms = [9, 10, 11, 12, 13, 14];
  assert.deepEqual(c.quiet.filter(i => i >= 19), radials, 'all sixteen radials are quiet: under a tenth of the peak current, no port, nothing close alongside');
  assert.ok(c.quiet.every(i => !c.refine[i]) && c.refined.every(i => c.refine[i]));
  assert.equal(c.refined.length + c.quiet.length, dx.wires.length);
  assert.ok(c.why[18].includes('port'), 'w19 carries the source');
  assert.ok(c.why[9].includes('current'), 'w10 is the 40 m radiator');
  arms.forEach(i => assert.ok(c.refine[i], 'arm w' + (i + 1) + ' is refined'));
  assert.ok(c.why[11].includes('close') && !c.why[11].includes('current'), 'the idle 2.6 m arm carries little current but runs close alongside the others');
  assert.equal(c.threshold, 0.1);
  radials.forEach(i => assert.ok(c.current[i] < 0.1, 'radial w' + (i + 1) + ' current ' + c.current[i]));
});

test('classification: a close pair is found with its gap, and both wires are refined', () => {
  const m = FX.closePair({ n1: 20, n2: 80 }), res = MM.solve(m, F);
  const c = SC.classify(m, F, res, { engine: MM });
  assert.equal(c.closePairs.length, 1);
  const p = c.closePairs[0];
  assert.deepEqual([p.a, p.b], [0, 1]); near(p.gap, 0.05, 1e-9);
  near(p.segA, 0.5, 1e-9); near(p.segB, 0.125, 1e-9);
  assert.equal(p.unequal, true);
  assert.deepEqual(c.refined, [0, 1]);
  // 2 m apart with half-metre segments is not close; a twelve-radial plane has no close pair either
  assert.equal(SC.classify(FX.closePair({ d: 2 }), F, MM.solve(FX.closePair({ d: 2 }), F), { engine: MM }).closePairs.length, 0);
  const plane = radialPlane(12);
  assert.equal(SC.classify(plane, F, MM.solve(plane, F), { engine: MM }).closePairs.length, 0, 'wires that only meet at a junction are not a close pair');
  // the check itself warns about a close pair, whatever the policy
  const report = SC.run(m, F);
  assert.match(report.notes.join(' '), /w1 and w2 run 0\.05 m apart/);
  assert.match(report.notes.join(' '), /cut differently/);
});

test('classification: wires in line are not a close pair; a wire is refined for the share of its own length that runs close', () => {
  // two wires joined end to end in one line: the segments at the joint are near each other, not alongside
  const inLine = FX.freeSpace([FX.wire(0, -5, 0, 0, 0, 0, 4), FX.wire(0, 0, 0, 0, 5, 0, 4)], [{ pos: 'w1e', phase: 0, mag: 1 }]);
  assert.equal(SC.closePairs(MM.buildMesh(inLine, F)).length, 0);
  assert.doesNotMatch(SC.run(inLine, F).notes.join(' '), /Close wires/);
  // the same two wires in line with a gap between their ends are not alongside either
  const apart = FX.freeSpace([FX.wire(0, -5, 0, 0, -0.1, 0, 4), FX.wire(0, 0.1, 0, 0, 5, 0, 4)], [{ pos: 'w1c', phase: 0, mag: 1 }]);
  assert.equal(SC.closePairs(MM.buildMesh(apart, F)).length, 0);
  // folded back on itself at 5 cm (a hairpin) they are
  const hairpin = FX.freeSpace([FX.wire(0, -5, 0, 0, 0, 0, 10), FX.wire(0, 0, 0, 0.05, 0, 0, 1), FX.wire(0.05, 0, 0, 0.05, -5, 0, 10)], [{ pos: 'w1b', phase: 0, mag: 1 }]);
  assert.deepEqual(SC.closePairs(MM.buildMesh(hairpin, F)).map(pr => [pr.a, pr.b]), [[0, 2]]);
  // staggered parallel wires count where they overlap: 2 m of each 5 m wire
  const staggered = FX.freeSpace([FX.wire(0, 0, 0, 0, 5, 0, 10), FX.wire(0.05, 3, 0, 0.05, 8, 0, 10)], [{ pos: 'w1c', phase: 0, mag: 1 }]);
  const st = SC.closePairs(MM.buildMesh(staggered, F));
  assert.equal(st.length, 1); near(st[0].fracA, 0.4, 1e-9); near(st[0].fracB, 0.4, 1e-9); near(st[0].gap, 0.05, 1e-9);

  // a driven dipole, and 100 m away a 20 m wire with a 1 m wire 5 cm alongside its middle: neither carries current
  const m = FX.freeSpace([FX.wire(0, -5, 0, 0, 5, 0, -1), FX.wire(100, -10, 0, 100, 10, 0, -1), FX.wire(100.05, -0.5, 0, 100.05, 0.5, 0, -1)], [{ pos: 'w1c', phase: 0, mag: 1 }]);
  const c = SC.classify(m, F, MM.solve(m, F), { engine: MM });
  assert.equal(c.closePairs.length, 1);
  assert.ok(c.closePairs[0].fracA < 0.25 && c.closePairs[0].fracB === 1, 'a twentieth of the long wire, all of the short one');
  assert.ok(c.current[1] < 0.1 && c.current[2] < 0.1);
  // the short wire is close over all of its length and is refined; the long wire, close over a twentieth, is not
  // (in the DX Commander every radial starts 6 cm under a hub wire: refining both sides would refine every radial)
  assert.deepEqual(c.why, [['port', 'current'], [], ['close']]);
  assert.deepEqual(c.quiet, [1]);
  assert.deepEqual(c.beside, [1], 'but it is known to run beside a refined wire');
  // the report does not say that such a wire has nothing close: it says how much, and what that means
  const report = SC.run(m, F, { policy: 'targeted' }), notes = report.notes.join(' ');
  assert.deepEqual(report.targeted.quiet, [1]); assert.deepEqual(report.targeted.beside, [1]);
  assert.match(notes, /w2 stays as modelled \(no source, load or line, under 10 % of the peak current, no other wire close along a quarter or more of its length\) and is not tested by this check\./);
  assert.match(notes, /w2 runs close to a refined wire over a short part of its length: there the two are cut differently on levels 2 and 3\./);
  assert.doesNotMatch(notes, /nothing close alongside/);
  // a quiet wire with nothing near it gets no such remark
  const far = SC.run(radialPlane(12), F, { policy: 'targeted' });
  assert.deepEqual(far.targeted.beside, []);
  assert.doesNotMatch(far.notes.join(' '), /runs? close to a refined wire/);
  assert.match(far.notes.join(' '), /w2–w13 stay as modelled \(no source, load or line, under 10 % of the peak current, no other wire close along a quarter or more of their length\) and are not tested by this check\./);
});

test('targeted check: quiet radials keep their mesh, the rest is refined, and the report says what was not tested', () => {
  const m = radialPlane(12), s = spy();
  const report = SC.run(m, F, { engine: s.engine, policy: 'targeted' });
  assert.equal(report.policy, 'targeted');
  assert.deepEqual(report.targeted.refined, [0]); assert.equal(report.targeted.quiet.length, 12);
  assert.equal(s.calls.length, 3);
  const uniform = SC.run(m, F);
  assert.equal(report.levels[0].unknowns, uniform.levels[0].unknowns, 'level 1 is the model as it is in both');
  assert.equal(report.levels[0].sources[0].R, uniform.levels[0].sources[0].R);
  assert.ok(report.levels[2].unknowns < uniform.levels[1].unknowns, 'refining one wire of thirteen costs less than one uniform refinement');
  assert.ok(report.levels.every(l => l.ok && l.equivalent), 'same connection graph, in the model\'s wire numbers');
  assert.equal(report.levels[2].signature, uniform.levels[2].signature);
  assert.match(report.notes.join(' '), /w2–w13 .*not tested/);
  assert.match(report.notes.join(' '), /not ground truth/);
  assert.deepEqual(report.plan.levels.map(l => l.unknowns), report.levels.map(l => l.unknowns), 'the plan of the finer levels is made after level 1, before they are allocated');
  // when no wire is quiet the targeted levels are the uniform ones
  const all = SC.run(FX.teeSplit(), F, { policy: 'targeted' }), same = SC.run(FX.teeSplit(), F);
  assert.equal(all.targeted.quiet.length, 0);
  assert.match(all.notes.join(' '), /every wire is refined/i);
  all.levels.forEach((l, k) => { assert.equal(l.unknowns, same.levels[k].unknowns); near(l.sources[0].R, same.levels[k].sources[0].R, 1e-6); near(l.sources[0].X, same.levels[k].sources[0].X, 1e-6); });
});

test('targeted check: the budget is applied to the mixed meshes after level 1, before they are allocated', () => {
  const s = spy();
  const report = SC.run(radialPlane(12), F, { engine: s.engine, policy: 'targeted', budget: { unknowns: 300 } });
  assert.equal(report.verdict, 'converged', 'fits: the targeted levels are small');
  const s2 = spy(), tight = SC.run(radialPlane(12), F, { engine: s2.engine, policy: 'targeted', budget: { unknowns: report.levels[2].unknowns - 1 } });
  assert.equal(s2.calls.length, 1, 'only level 1, which costs what a normal calculation costs');
  assert.equal(tight.verdict, 'unavailable');
  assert.match(tight.reasons.join(' '), /Level 3 needs \d+ unknowns/);
  assert.equal(tight.reasons[tight.reasons.length - 1], 'Levels 2 and 3 were not run.');
  // a boom correction changes element lengths inside the solver, so pieces cannot stand in for the wires
  const boom = Object.assign(radialPlane(12), { boom: { d: 40, mount: 'bonded', axis: 'x' } });
  const s3 = spy(), nb = SC.run(boom, F, { engine: s3.engine, policy: 'targeted' });
  assert.equal(nb.verdict, 'unavailable'); assert.equal(s3.calls.length, 0);
  assert.match(nb.reasons.join(' '), /boom/i);
  assert.equal(nb.reasons.length, 2); assert.equal(nb.reasons[1], 'Nothing was solved.');
  // a boom the solver does not correct for (mount "none") is no reason to refuse
  const idle = SC.run(Object.assign(radialPlane(12), { boom: { d: 40, mount: 'none', axis: 'x' } }), F, { policy: 'targeted' });
  assert.equal(idle.verdict, 'converged'); assert.equal(idle.targeted.quiet.length, 12);
});

test('targeted check with a resonance window: the mixed mesh is rebuilt for every frequency', () => {
  const s = spy(), report = SC.run(radialPlane(12), F, { engine: s.engine, policy: 'targeted', window: { from: 13.5, to: 15 } });
  assert.equal(report.policy, 'targeted'); assert.equal(report.targeted.quiet.length, 12);
  assert.ok(s.calls.filter(c => c.f !== F).length >= 15, 'window solves on every level');
  assert.ok(s.calls.every(c => c.N <= report.plan.levels[2].maxUnknowns), 'none larger than the plan allowed');
  assert.equal(report.resonance.levels.length, 3);
  assert.ok(report.resonance.levels.every(l => l.status === 'ok'), JSON.stringify(report.resonance.levels.map(l => l.status)));
  assert.ok(report.levels.every(l => l.equivalent));
  assert.ok(Math.abs(report.resonance.steps[1].pct) < 0.1);
});

test('DX Commander: targeted refinement gets closer to the fine comparison than uniform refinement of the same size', () => {
  const dx = FX.dxCommander(), f = 7.15;
  const uniform = SC.run(dx, f), targeted = SC.run(dx, f, { policy: 'targeted' });
  assert.deepEqual(uniform.levels.map(l => l.unknowns), [419, 651, 1119]);
  near(uniform.levels[0].sources[0].R, 48.525, 0.001); near(uniform.levels[0].sources[0].X, -17.562, 0.001);
  near(uniform.levels[2].sources[0].R, 48.595, 0.001); near(uniform.levels[2].sources[0].X, -16.464, 0.001);
  // the sixteen radials are 256 of the 414 segments of the model and stay as they are
  assert.deepEqual(targeted.targeted.quiet.filter(i => i >= 19).length, 16);
  const fine = uniform.levels[2];                                   // a fine comparison, not ground truth
  const sameSize = uniform.levels[1], t3 = targeted.levels[2];
  assert.ok(Math.abs(t3.unknowns - sameSize.unknowns) <= 0.1 * sameSize.unknowns, 'comparable cost: ' + t3.unknowns + ' and ' + sameSize.unknowns + ' unknowns');
  const eU = dist(sameSize, fine), eT = dist(t3, fine);
  near(eU, 0.218, 0.005, 'uniform level 2 to the fine comparison');
  assert.ok(eT < eU / 4, 'targeted level 3 is ' + eT.toFixed(3) + ' ohm from the fine comparison, uniform level 2 ' + eU.toFixed(3) + ' ohm');
  assert.ok(t3.unknowns < 0.62 * fine.unknowns, 'at well under two thirds of its unknowns');
  assert.equal(uniform.verdict, 'converged'); assert.equal(targeted.verdict, 'converged');
  assert.match(targeted.notes.join(' '), /not ground truth/);
  // the hub is a nest of close wires: one compact caution, not one per pair
  assert.equal(targeted.notes.filter(n => /^Close wires/.test(n)).length, 1);
  assert.match(targeted.notes.join(' '), /Close wires: \d+ pairs run closer than one segment length; the longest runs are w10 and w13 \(0\.22 m apart\)/);
});
