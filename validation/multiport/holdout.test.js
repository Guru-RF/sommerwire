// Multiport qualification: the holdouts (PREREG §5.5 in the lane's scratch), run only after the primary gates are
// green and recorded in the lane's ledger: a setup (the asymmetric array over perfect ground), a mesh (the two-wire
// fixture at 0.125 m segments) and a drive. The same gates as the primary fixtures, nothing relaxed.
// Run from the repository root:  node --test validation/multiport/holdout.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('./fixtures.js');
const Cmp = require('./compare.js');
const ref = require('./reference.js');
const core = require('./core.js');

for (const fx of F.HOLDOUT) {
  test('holdout ' + fx.id + ': every state against a fresh ordinary solve', { timeout: 900000 }, () => {
    const rec = Cmp.runFixture(fx, { core, ref });
    Cmp.write('holdout-' + fx.id, rec);
    assert.equal(Cmp.failures(rec).length, 0, fx.id + ':\n' + Cmp.summary(rec));
  });
}
