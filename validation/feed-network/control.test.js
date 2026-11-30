/* The analytic controls of the measured one-port termination stay inside their gates, and the stored results that the
 * README quotes are what the solver gives today. Run from the repository root:  node --test validation/feed-network/ */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const control = require('./control.js');

const res = control.run(), sum = control.summary(res);

test('every control is inside its gate', () => {
  assert.deepEqual(control.failures(res), []);
  // exact: the loaded solve is the two-port reduction of the unloaded wires, for the feed and for the load current
  assert.ok(sum.identityZ <= 1e-9 && sum.identityI <= 1e-9, JSON.stringify(sum));
  assert.equal(res.identity.length, 16); assert.equal(res.identity.filter(r => !r.row).length, 6, 'frequencies between rows are part of it');
  // a table at one of its rows is the legacy fixed load, to the last bit
  assert.equal(sum.legacy, 0);
  // line theory where it is a reference; the range above it is reported and stays outside the claim
  assert.ok(sum.line <= control.GATES.line);
  assert.ok(res.lineTheory.filter(r => !r.gated).every(r => r.f > control.GATES.lineUpTo));
  assert.ok(sum.lineAbove > control.GATES.line, 'the stated limit of the line reference is real: above it the formula and the wires part');
  // power: dissipated in the measured part plus radiated is what entered; a table with R = 0 dissipates nothing
  assert.ok(sum.balance <= control.GATES.balance);
  res.balance.filter(r => r.table === 'reactive').forEach(r => assert.equal(r.loadShare, 0));
  assert.ok(res.balance.filter(r => r.table === 'lossy').some(r => r.loadShare > 0.5 && r.radiatedShare > 0.25), 'the balance is tested where both shares matter');
  // straight lines between rows cut a resonance: the error falls as the rows get denser
  const [coarse, mid, fine] = res.density;
  assert.ok(coarse.tableError > 0.2 && mid.tableError < 0.03 && fine.tableError <= control.GATES.denseRows, JSON.stringify(res.density));
});

test('the stored results are what the solver gives today', () => {
  const stored = JSON.parse(fs.readFileSync(path.join(__dirname, 'results.json'), 'utf8'));
  assert.match(stored.note, /no measurement, no hardware/);
  assert.deepEqual(stored.gates, control.GATES);
  // figures that are rounding noise (the exact identities) are compared by size, everything else to one part in a million
  const NOISE = new Set(['zRel', 'iRel', 'reciprocity', 'largestDifference']);
  const same = (a, b, where) => {
    if (typeof a === 'number' && typeof b === 'number') { assert.ok(Math.abs(a - b) <= 1e-6 * Math.max(1e-9, Math.abs(a), Math.abs(b)), where + ': ' + a + ' vs ' + b); return; }
    if (Array.isArray(a)) { assert.ok(Array.isArray(b) && a.length === b.length, where); a.forEach((v, i) => same(v, b[i], where + '[' + i + ']')); return; }
    if (a && typeof a === 'object') {
      assert.deepEqual(Object.keys(a), Object.keys(b), where);
      for (const k of Object.keys(a)) { if (NOISE.has(k) && where.startsWith('identity')) assert.ok(a[k] <= 1e-4 && b[k] <= 1e-4, where + '.' + k); else same(a[k], b[k], where + '.' + k); }
      return;
    }
    assert.equal(a, b, where);
  };
  for (const key of ['line', 'identity', 'legacy', 'lineTheory', 'balance', 'density']) same(res[key], stored[key], key);
});

test('the README quotes the stored figures', () => {
  const readme = fs.readFileSync(path.join(__dirname, 'README.md'), 'utf8'), pct = (v, d) => (100 * v).toFixed(d);
  for (const r of res.lineTheory) assert.ok(readme.includes('| ' + r.f.toFixed(1) + ' | ') && readme.includes(pct(r.zRel, 2) + ' %'), 'line row ' + r.f + ': ' + pct(r.zRel, 2) + ' %');
  for (const d of res.density) assert.ok(readme.includes(pct(d.tableError, 2) + ' %') && readme.includes(pct(d.feedError, 3) + ' %'), 'density ' + d.stepKHz + ' kHz');
  const worst = res.balance.reduce((m, r) => Math.min(m, r.closure), 1);
  assert.ok(readme.includes(worst.toFixed(5)), 'worst power closure ' + worst.toFixed(5));
  assert.match(readme, /not a measurement/i);
});
