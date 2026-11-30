// Pins the stored convergence study (validation/convergence): the same cases are solved again and must give the
// stored numbers, and the figures quoted in the documents must be the stored ones. Run: node --test tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const { study } = require(path.join(ROOT, 'validation', 'convergence', 'study.js'));
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const stored = JSON.parse(read('validation/convergence/results.json'));

// same structure and text; numbers to nine digits
function same(a, b, where) {
  if (typeof b === 'number' && typeof a === 'number') { assert.ok(Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b)), where + ': ' + a + ' against the stored ' + b); return; }
  if (Array.isArray(b)) { assert.ok(Array.isArray(a) && a.length === b.length, where + ': length'); b.forEach((v, i) => same(a[i], v, where + '[' + i + ']')); return; }
  if (b && typeof b === 'object') { assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort(), where + ': keys'); Object.keys(b).forEach(k => same(a[k], b[k], where + '.' + k)); return; }
  assert.equal(a, b, where);
}

test('the stored study is what the check computes today', { timeout: 300000 }, () => {
  const now = JSON.parse(JSON.stringify(study()));
  same(now, stored, 'results');
});

test('the stored study holds the cases the documents describe', () => {
  const j = stored.junction, c = stored.closePair, d7 = stored.dxCommander['7.15'], d14 = stored.dxCommander['14.175'];
  assert.equal(j.groundPlane.verdict, 'converged');
  assert.equal(j.teeSplit.verdict, 'unconverged');
  assert.equal(j.teeUnbrokenTapered.verdict, 'topology-changed');
  assert.equal(j.teeUnbroken21.verdict, 'topology-changed');
  assert.equal(c.weakMode20and80.verdict, 'unstable');
  assert.equal(c.weakMode80and80.verdict, 'converged');
  for (const d of [d7, d14]) {
    assert.equal(d.uniform.verdict, 'converged'); assert.equal(d.targeted.verdict, 'converged');
    const cc = d.comparableCost;
    assert.ok(Math.abs(cc.targetedLevel3.unknowns - cc.uniformLevel2.unknowns) <= 0.1 * cc.uniformLevel2.unknowns, 'comparable cost');
    assert.ok(cc.targetedLevel3.ohmFromFine < cc.uniformLevel2.ohmFromFine / 4, 'targeted is the closer of the two');
    assert.match(cc.fineComparison, /not ground truth/);
    // the next targeted doubling moves on by more than targeted level 3 differed from the fine comparison
    assert.ok(d.targetedTimes8.ohmFromTargetedLevel3 > cc.targetedLevel3.ohmFromFine);
  }
  assert.deepEqual(d14.uniform.levels.map(l => l.unknowns), [651, 1102, 1968]);
  assert.deepEqual(d14.targeted.levels.map(l => l.unknowns), [651, 790, 1044]);
  assert.deepEqual(d14.uniform.levels.map(l => l.MiB), [31, 91, 292]);
  // levels that are not finer are refused; a wire that cannot be cut finer is named
  const r = stored.refinement;
  assert.equal(r.loop16sidesEven.verdict, 'unavailable'); assert.equal(r.loop16sidesEven.levels.length, 0, 'nothing was solved');
  assert.match(r.loop16sidesEven.reasons[0], /^Level 2 is no finer than level 1/);
  assert.equal(r.loop16sidesTapered.verdict, 'converged');
  assert.equal(r.loop16sidesEvenReference.X[0], r.loop16sidesTapered.levels[0].Z[0][1], 'one segment per side is also what the tapered loop has at level 1');
  assert.ok(r.loop16sidesEvenReference.X[2] - r.loop16sidesEvenReference.X[0] > 1.6, 'and it is 1.7 ohm from sixteen segments per side');
  assert.equal(r.dipoleAndOneSegmentStub.verdict, 'converged'); assert.equal(r.dipoleAndOneSegmentStub.unrefined, 'w2');
  // the trend rule: the same dipole, four segmentations
  const t = stored.trend, ratio = d => d.steps[1].dZ / d.steps[0].dZ;
  assert.deepEqual([t.dipoleEven, t.dipole21, t.dipole41, t.dipoleTapered].map(d => d.verdict), ['unconverged', 'unconverged', 'converged', 'converged']);
  assert.ok(ratio(t.dipoleEven) > 0.9 && ratio(t.dipole21) > 0.9 && ratio(t.dipole41) < 0.9, 'the shrink margin of ' + stored.gates.shrink);
  assert.match(t.dipoleEven.reasons[0], /did not shrink with refinement: 1\.099 Ω, then 1\.065 Ω/);
  assert.match(t.dipole41.reasons[0], /shrank from 0\.987 Ω to 0\.692 Ω\.$/);
  assert.match(t.dipoleTapered.reasons[0], /under 0\.5 % of \|Z\|, where a trend is not judged\.$/);
});

test('README, Help and the study notes quote the stored figures', () => {
  const d7 = stored.dxCommander['7.15'], d14 = stored.dxCommander['14.175'];
  const notes = read('validation/convergence/README.md'), readme = read('README.md'), help = read('help.html');
  const z = l => l.Z[0][0].toFixed(2) + (l.Z[0][1] < 0 ? ' − j' : ' + j') + Math.abs(l.Z[0][1]).toFixed(2);
  for (const d of [d7, d14]) {
    d.uniform.levels.forEach(l => assert.ok(notes.includes(z(l)), 'study notes: uniform ' + z(l)));
    d.targeted.levels.forEach(l => assert.ok(notes.includes(z(l)), 'study notes: targeted ' + z(l)));
    assert.ok(notes.includes(d.comparableCost.uniformLevel2.ohmFromFine.toFixed(3)) && notes.includes(d.comparableCost.targetedLevel3.ohmFromFine.toFixed(3)));
    assert.ok(notes.includes(d.targetedTimes8.ohmFromTargetedLevel3.toFixed(3)));
  }
  // the short version in the README and in Help: the 20 m case
  const cc = d14.comparableCost;
  for (const [name, text] of [['README', readme], ['Help', help]]) {
    assert.ok(text.includes(cc.targetedLevel3.ohmFromFine.toFixed(2) + ' Ω') && text.includes(cc.uniformLevel2.ohmFromFine.toFixed(2) + ' Ω'), name + ' quotes ' + cc.targetedLevel3.ohmFromFine.toFixed(2) + ' and ' + cc.uniformLevel2.ohmFromFine.toFixed(2) + ' Ω');
    assert.ok(text.includes(String(cc.targetedLevel3.unknowns)) && text.includes(String(cc.uniformLevel2.unknowns)), name + ' quotes the unknowns');
    assert.match(text, /not ground truth/, name);
  }
  assert.match(readme, /validation\/convergence/);
  assert.match(notes, /topology lane/i, 'how to replace the provisional signature');
  assert.match(help, /id="change-convergence"/);
  // the factors, the wires and the added cases, as stored
  const factor = d => (d.comparableCost.uniformLevel2.ohmFromFine / d.comparableCost.targetedLevel3.ohmFromFine).toFixed(1);
  assert.ok(notes.includes('a factor of ' + factor(d7) + ' at 7.15 MHz and ' + factor(d14) + ' at 14.175 MHz'), 'factors ' + factor(d7) + ' and ' + factor(d14));
  for (const d of [d7, d14]) {
    assert.ok(notes.includes('| ' + d.targetedTimes8.unknowns + ' |') && notes.includes(d.targetedTimes8.ohmFromFine.toFixed(3) + ' Ω'), 'the 8x row at ' + d.f + ' MHz');
    d.targeted.targeted.quiet.split(', ').concat(d.targeted.targeted.refined.split(', ')).forEach(w => assert.ok(notes.includes(w), 'study notes name ' + w + ' at ' + d.f + ' MHz'));
    d.targeted.levels.forEach(l => assert.ok(notes.includes('| ' + l.unknowns + ' | ' + l.MiB + ' |'), 'targeted ' + l.unknowns + ' unknowns, ' + l.MiB + ' MiB'));
  }
  const r = stored.refinement, t = stored.trend;
  r.loop16sidesEvenReference.X.concat(r.loop16sidesTapered.levels.map(l => l.Z[0][1])).forEach(x => assert.ok(notes.includes('j' + x.toFixed(2) + ' Ω'), 'study notes: loop j' + x.toFixed(2)));
  const loop = r.loop16sidesTapered.levels.map((l, k) => l.unknowns + (k ? '' : ' unknowns') + ', j' + l.Z[0][1].toFixed(2) + ' Ω').join(' | ');
  assert.ok(notes.includes('| Tapered (Seg −1) | ' + loop + ' | **' + r.loop16sidesTapered.verdict + '** |'), 'the tapered loop row: ' + loop);
  [t.dipoleEven, t.dipole21, t.dipole41, t.dipoleTapered].forEach(d => {
    assert.ok(notes.includes('| ' + d.levels.map(l => l.unknowns).join(', ') + ' | ' + z(d.levels[2]) + ' | ' + d.steps[0].dZ.toFixed(3) + ' Ω | ' + d.steps[1].dZ.toFixed(3) + ' Ω | **' + d.verdict + '** |'),
      'study notes: trend row ' + d.levels.map(l => l.unknowns).join(', '));
  });
  // the short versions say that a model that cannot be refined is refused, and what the trend rule is
  for (const [name, text] of [['README', readme], ['Help', help], ['study notes', notes]]) {
    assert.match(text, /no finer/, name + ': a level that is no finer');
    assert.match(text, /a tenth smaller/, name + ': the shrink margin');
  }
  assert.doesNotMatch(readme + help + notes, /change (is )?settling|never goes below/);
});
