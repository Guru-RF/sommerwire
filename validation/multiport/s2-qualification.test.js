// Multiport qualification S2: the primary gates of the second slice (PREREG-S2.md in the lane's scratch). Opt-in and
// validation only: the stock glob validation/*.test.js does not pick it up. One replay command for the whole folder:
//   TMPDIR=<scratch>/tmp SW_REQUIRE_CHROMIUM=1 SW_MULTIPORT_RESULTS=<dir> node --test validation/multiport/
// This file: the candidate version and the unchanged S1 caps; every S2 primary fixture and its class gates; the class
// controls (image pairs, the four-port control, the class 3 substitutions); the label table; the S2 refusals; the mesh
// pairs (reported). The holdouts are in s2-holdout.test.js, Chromium in s2-calculate-browser.test.js, the D4
// diagnostic in s2-d4-browser.test.js. Fresh-solve parity does not prove physical validity or mesh convergence.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S2 = require('./s2-fixtures.js');
const S2C = require('./s2-compare.js');
const Cmp = require('./compare.js');
const ref = require('./reference.js');
const core = require('./core.js');

const deps = { core, ref };
const LONG = { timeout: 900000 };
const check = rec => { Cmp.write(/^s2-/.test(rec.fixture) ? rec.fixture : 's2-' + rec.fixture, rec); const bad = Cmp.failures(rec); assert.equal(bad.length, 0, rec.fixture + ':\n' + Cmp.summary(rec)); };
const records = [];

test('S2 version: the S2 candidate, with the S1 caps, limits, floors, engine and tap unchanged', () => {
  check(S2C.versionGate(core));
});

for (const fx of S2.PRIMARY) {
  test('S2 primary ' + fx.id + ' (class ' + fx.s2class + '): every state against a fresh ordinary solve, its label and class gates', LONG, () => {
    const rec = S2C.runS2Fixture(fx, deps);
    records.push(rec);
    check(rec);
  });
}

for (const fx of S2.CONTROLS) {
  test('S2 control ' + fx.id + ' (class ' + fx.s2class + ')', LONG, () => {
    const rec = S2C.runS2Fixture(fx, deps);
    records.push(rec);
    check(rec);
  });
}

for (const ctl of S2.F3_CONTROLS) {
  test('S2 class 3 controls of ' + ctl.of + ': unloaded, 0 Ω fixed load, port substitution (unchanged geometry)', LONG, () => {
    const parts = [ctl.unloaded, ctl.zero, ctl.portSub].map(fx => S2C.runS2Fixture(fx, deps));
    const cmp = S2C.classThreeControls(ctl, S2.byId(ctl.of), deps);
    const all = { fixture: 's2-F3-controls-' + ctl.of, s2class: 3, gates: parts.flatMap(r => r.gates.map(g => Object.assign({ fixture: r.fixture }, g))).concat(cmp.gates),
      parts, unloadedEffect: cmp.unloadedEffect, notes: cmp.notes };
    Cmp.write(all.fixture, all);
    assert.equal(Cmp.failures(all).length, 0, parts.concat([cmp]).map(Cmp.summary).filter(Boolean).join('\n'));
  });
}

test('S2 labels: the preregistered envelope, case by case (qualified, envelope, codes)', LONG, () => {
  const out = S2.LABELS.map(lc => S2C.labelCase(lc, core));
  const all = { fixture: 's2-labels', gates: out.flatMap(r => r.gates) };
  Cmp.write('s2-labels', all);
  assert.equal(Cmp.failures(all).length, 0, out.map(Cmp.summary).filter(Boolean).join('\n'));
});

test('S2 refusals (E7): each with its named code and stage, before any matrix where the stage says so', LONG, () => {
  const out = S2.REFUSALS.map(rc => S2C.refusal(rc, core));
  const all = { fixture: 's2-refusals', gates: out.flatMap(r => r.gates.map(g => Object.assign({ s2class: r.s2class }, g))) };
  Cmp.write('s2-refusals', all);
  assert.equal(Cmp.failures(all).length, 0, out.map(Cmp.summary).filter(Boolean).join('\n'));
});

test('S2 P4 (reported): mesh A against mesh B, not a convergence claim', () => {
  const pairs = Cmp.meshPairs(records);
  Cmp.write('s2-P4-mesh-pairs', { fixture: 's2-P4', gates: [], pairs });
  assert.ok(pairs.length >= 6 || records.some(r => !r.candidate || !r.candidate.ok), 'mesh pairs were formed');
});
