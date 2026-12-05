// Multiport qualification S2: the holdouts (PREREG-S2.md §4.4 in the lane's scratch), run only after the S2 primary
// gates are green and recorded in the lane's ledger: class 1 a mesh (0.125 m) at a held-out frequency and held-out
// drives; class 2 a mesh (four times finer than A) and a held-out frequency; class 3 a mesh, a held-out frequency and
// a held-out load value (120 + j75 Ω). The same gates as the primary fixtures, nothing relaxed.
// Run from the repository root:  node --test validation/multiport/s2-holdout.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S2 = require('./s2-fixtures.js');
const S2C = require('./s2-compare.js');
const Cmp = require('./compare.js');
const ref = require('./reference.js');
const core = require('./core.js');

for (const fx of S2.HOLDOUT) {
  test('S2 holdout ' + fx.id + ' (class ' + fx.s2class + '): every state against a fresh ordinary solve', { timeout: 900000 }, () => {
    const rec = S2C.runS2Fixture(fx, { core, ref });
    Cmp.write('s2-holdout-' + fx.id, rec);
    assert.equal(Cmp.failures(rec).length, 0, fx.id + ':\n' + Cmp.summary(rec));
  });
}
