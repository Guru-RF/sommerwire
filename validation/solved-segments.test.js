const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
require('../engine.js');

const html = readFileSync(require.resolve('../index.html'), 'utf8');
const src = new Function(html.slice(html.indexOf('const WORKER_SRC ='), html.indexOf('let worker =')) + '\nreturn WORKER_SRC;')();
function calculate(model) {
  let solves = 0;
  const engine = { ...MM };
  for (const name of ['analyze', 'solve', 'solveFeed']) {
    if (MM[name]) engine[name] = (...args) => { solves++; return MM[name](...args); };
  }
  let reply;
  const self = { postMessage: msg => { reply = msg; } };
  new Function('self', 'MM', src)(self, engine);
  self.onmessage({ data: { id: 1, kind: 'calc', f: 14.15, model } });
  assert.equal(reply.ok, true, reply.error);
  assert.equal(solves, 1);
  return reply.data;
}

const wire = { x1: 0, y1: -5, z1: 1, x2: 0, y2: 5, z2: 2, r: 0.001, seg: 5 };
for (const ground of [{ type: 0 }, { type: 1 }, { type: 2, height: -1 }]) {
  test('completed mesh keeps skipped wire numbers and centre adjustment, ground ' + ground.type, () => {
    const r = calculate({ wires: [{ ...wire, r: 0 }, wire, { ...wire, y2: -5, z2: 1 }],
      sources: [{ pos: 'w2c' }], ground });
    assert.deepEqual(r.wireSegments, [0, 6, 0]);
    assert.equal(r.nseg, 6);
  });
}
test('long passive wire reports the fitted count named in the manual refinement warning', () => {
  const r = calculate({ wires: [wire, { ...wire, x1: 1, x2: 1, y1: 0, y2: 30, seg: 2600 }],
    sources: [{ pos: 'w1c' }], ground: { type: 0 } });
  const expected = Math.ceil(30 * 20 / MM.lambdaOf(14.15));
  assert.ok(r.warnings.some(w => w.includes('w2: ' + expected + ' segments')));
  assert.deepEqual(r.wireSegments, [6, expected]);
  assert.equal(r.wireSegments.reduce((a, b) => a + b), r.nseg);
});
