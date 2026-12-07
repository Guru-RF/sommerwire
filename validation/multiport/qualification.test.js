// Multiport qualification, first bounded slice: the primary gates (PREREG §6–§9 in the lane's scratch). Opt-in and
// validation only: the stock glob validation/*.test.js does not pick it up. One replay command for the whole folder:
//   TMPDIR=<scratch>/tmp SW_REQUIRE_CHROMIUM=1 SW_MULTIPORT_RESULTS=<dir> node --test validation/multiport/
// This file: the frozen constants, every primary fixture and state against a fresh ordinary solve, the controls, the
// refusals, the benchmark reuse and the regressions. The holdouts are in holdout.test.js, Chromium in
// calculate-browser.test.js. Fresh-solve parity does not prove physical validity or mesh convergence.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const F = require('./fixtures.js');
const Cmp = require('./compare.js');
const ref = require('./reference.js');
const core = require('./core.js');

const deps = { core, ref };
const LONG = { timeout: 900000 };
const sha = f => crypto.createHash('sha256').update(fs.readFileSync(path.join(F.ROOT, f))).digest('hex');
const check = (rec, name) => { Cmp.write(name || rec.fixture, rec); const bad = Cmp.failures(rec); assert.equal(bad.length, 0, rec.fixture + ':\n' + Cmp.summary(rec)); };
const records = [];

test('the candidate keeps the preregistered caps, limits and floors, on the released engine and tap', () => {
  assert.deepEqual(Object.assign({}, core.CAPS), Object.assign({}, F.FROZEN_CAPS));
  for (const [k, v] of Object.entries(F.FROZEN_LIMITS)) assert.equal(core.LIMITS[k], v, 'limit ' + k);
  assert.deepEqual(Object.assign({}, core.FLOORS), Object.assign({}, F.GATES.floors));
  const pv = core.provenance();
  assert.equal(pv.engineSha256, '37d72c408b8e1cd99050d9f794ab3c0dbf6f3e75981cb4ccd3e04b28832bf67d');
  assert.equal(pv.fourportSha256, '2d90952d519353ffd525b3a220a1b4579a242c18f83ab0cf1f64071af9200969');
  assert.equal(pv.engineSha256, sha('engine.js'), 'the candidate read the bytes on disk');
  assert.equal(pv.anchors, 2, 'the released tap: two exact anchors');
});

for (const fx of F.PRIMARY) {
  test('primary ' + fx.id + ': every state against a fresh ordinary solve', LONG, () => {
    const rec = Cmp.runFixture(fx, deps);
    records.push(rec);
    check(rec);
  });
}

test('P4 (reported): mesh A against mesh B, not a convergence claim', () => {
  const pairs = Cmp.meshPairs(records);
  Cmp.write('P4-mesh-pairs', { fixture: 'P4', gates: [], pairs });
  assert.ok(pairs.length >= 4 || records.some(r => !r.candidate || !r.candidate.ok), 'mesh pairs were formed');
});

test('controls: A3 sign and polarity, A4 short dipole, A5 perfect ground as an image pair', LONG, () => {
  const out = [Cmp.signCheck(F.byId('F1-A-14.175'), deps), Cmp.shortDipole(deps)];
  for (const m of ['A', 'B']) out.push(Cmp.imageCheck(F.byId('F1P-' + m + '-14.175'), F.byId('IMG-' + m + '-14.175'), deps));
  const all = { fixture: 'controls', gates: out.flatMap(r => r.gates), parts: out };
  Cmp.write('controls', all);
  assert.equal(Cmp.failures(all).length, 0, out.map(Cmp.summary).filter(Boolean).join('\n'));
});

test('E7 refusals: each with its named code and stage, admission and mesh refusals before any matrix', LONG, () => {
  const out = F.REFUSALS.map(rc => Cmp.refusal(rc, core));
  const all = { fixture: 'refusals', gates: out.flatMap(r => r.gates) };
  Cmp.write('refusals', all);
  assert.equal(Cmp.failures(all).length, 0, out.map(Cmp.summary).filter(Boolean).join('\n'));
});

// the MomWire reports live outside the repository (fixtures.js BENCH_REPORTS): skipped, with the reason, when absent
const benchSkip = F.BENCH_REPORTS.load.file || process.env.SW_REQUIRE_MOMWIRE ? false
  : 'the MomWire load+ground reports are not available: set SW_MOMWIRE_LOAD_GROUND to that lane\'s folder (SW_REQUIRE_MOMWIRE=1 makes this a failure)';
test('B1–B5 benchmark reuse: the MomWire lane\'s recorded Sommerwire values, its MomWire values and limits unchanged', Object.assign({ skip: benchSkip }, LONG), () => {
  assert.ok(F.BENCH_REPORTS.load.file && F.BENCH_REPORTS.ground.file, 'SW_MOMWIRE_LOAD_GROUND is not set: the MomWire reports cannot be read');
  const fxRecs = F.BENCH.map(fx => Cmp.runFixture(fx, deps));
  const b = Cmp.benchmark(deps);
  const all = { fixture: 'benchmark', gates: fxRecs.flatMap(r => r.gates.map(g => Object.assign({ fixture: r.fixture }, g))).concat(b.gates), fixtures: fxRecs, priorMiss: b.priorMiss };
  Cmp.write('benchmark', all);
  assert.equal(Cmp.failures(all).length, 0, fxRecs.map(Cmp.summary).concat([Cmp.summary(b)]).filter(Boolean).join('\n'));
});

// the released four-port study core, in its own context: fourport.js and its instrumented copy of engine.js
function releasedFourPort() {
  const ctx = vm.createContext({ performance });
  vm.runInContext(fs.readFileSync(path.join(F.ROOT, 'fourport.js'), 'utf8'), ctx, { filename: 'fourport.js' });
  vm.runInContext(ctx.SWFourPort.instrument(fs.readFileSync(path.join(F.ROOT, 'engine.js'), 'utf8')), ctx, { filename: 'engine.js (instrumented)' });
  return (model, f, ports) => ctx.SWFourPort.core(model, f, ports);
}

test('regressions: the released four-square (unqualified), the recorded close-wire defect, the known reversal miss', LONG, () => {
  const sq = Cmp.fourSquare(deps, releasedFourPort());
  const cw = Cmp.closeWire(deps).rec;
  const k1 = Cmp.knownMiss(deps);
  const all = { fixture: 'regressions', gates: [sq, cw, k1].flatMap(r => r.gates), parts: [sq, cw, k1] };
  Cmp.write('regressions', all);
  assert.equal(Cmp.failures(all).length, 0, [sq, cw, k1].map(Cmp.summary).filter(Boolean).join('\n'));
});
