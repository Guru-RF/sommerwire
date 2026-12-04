// A .maa section starts with its row count. A file that ends before that many rows (truncated, or a count that is
// simply wrong) is refused instead of being filled up with empty wires, sources or loads, which for a large count
// would also take all the memory of the page.
const assert = require('node:assert/strict');
const test = require('node:test');
require('../engine.js');

const WIRE = '0,\t-10,\t10,\t0,\t10,\t10,\t1.000e-3,\t41';
const file = (wires, sources, loads) => ['Rows', '*', '7.100', '***Wires***'].concat(wires, '*** Source ***', sources, '*** Load ***', loads,
  '*** Segmentation ***', '400,\t40,\t2,\t1', '*** G/H/M/R/AzEl/X ***', '0,\t0.00,\t1,\t50.0,\t120,\t60,\t0', '### Comment ###', '').join('\r\n');

test('a section whose count is larger than the rest of the file is refused', () => {
  for (const count of ['100000', '2147483647']) {
    assert.throws(() => MM.parseMAA(file([count, WIRE], ['1,\t1', 'w1c,\t0.0,\t1.0'], ['0,\t1'])), /The \.maa wire section ends before its declared row count\./, count);
    assert.throws(() => MM.parseMAA(file(['1', WIRE], [count + ',\t1', 'w1c,\t0.0,\t1.0'], ['0,\t1'])), /The \.maa source section ends before its declared row count\./);
    assert.throws(() => MM.parseMAA(file(['1', WIRE], ['1,\t1', 'w1c,\t0.0,\t1.0'], [count + ',\t1', 'w1c,\t1,\t50,\t0'])), /The \.maa load section ends before its declared row count\./);
  }
  // a file that stops inside its wire section
  assert.throws(() => MM.parseMAA(['Rows', '*', '7.100', '***Wires***', '3', WIRE].join('\r\n')), /The \.maa wire section ends before its declared row count\./);
});

test('counts that the file holds read as before', () => {
  const m = MM.parseMAA(file(['1', WIRE], ['1,\t1', 'w1c,\t0.0,\t1.0'], ['1,\t1', 'w1c,\t1,\t50,\t0']));
  assert.deepEqual([m.wires.length, m.sources.length, m.loads.length], [1, 1, 1]);
  assert.deepEqual(JSON.parse(JSON.stringify(m.loads)), [{ pos: 'w1c', type: 1, R: 50, X: 0 }]);
  const none = MM.parseMAA(file(['0'], ['0,\t1'], ['0,\t1']));
  assert.deepEqual([none.wires.length, none.sources.length, none.loads.length], [0, 0, 0]);
  // the shipped models
  for (const f of require('node:fs').readdirSync(require('node:path').join(__dirname, '..', 'models')).filter(f => /\.maa$/i.test(f)))
    assert.doesNotThrow(() => MM.parseMAA(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'models', f), 'utf8')), f);
});
