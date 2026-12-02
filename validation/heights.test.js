// Exercise the calculation reply that supplies the latest-result strip.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
require('../engine.js');

const html = readFileSync(require.resolve('../index.html'), 'utf8');
const workerSource = html.slice(html.indexOf('const WORKER_SRC ='), html.indexOf('let worker ='));
const context = vm.createContext({ MM: globalThis.MM, self: {} });
const source = vm.runInContext(workerSource + '\nWORKER_SRC', context);
vm.runInContext(source, context);

function calculate(wires, positions, ground = { type: 1, height: 3 }) {
  const model = { wires, sources: positions.map(pos => ({ pos })), ground };
  let reply;
  context.self.postMessage = msg => { reply = msg; };
  context.self.onmessage({ data: { kind: 'calc', model, f: 14.15 } });
  assert.equal(reply.ok, true, reply.error);
  return reply.data;
}

const slope = { x1: 0, y1: 0, z1: 2, x2: 0, y2: 8, z2: 8, r: 0.001, seg: 4 };

test('feed uses the first accepted source and top includes the other wires', () => {
  const other = { ...slope, x1: 4, x2: 4, z1: 11, z2: 3 };
  const empty = { ...slope, y2: 0, z1: 100, z2: 100 };
  const r = calculate([slope, other, empty], ['w1b', 'w1c', 'w2c']);
  assert.deepEqual(Array.from(r.sources, s => s.spec), ['w1c', 'w2c']);
  assert.equal(r.heights?.feed, 8);  // halfway up the slope, plus 3 m
  assert.equal(r.heights.top, 14);   // beginning of the descending wire
  assert.equal(r.heights.topWire, 1);
});

test('a centre source on a one-sided taper uses the node nearest the middle', () => {
  const r = calculate([{ ...slope, seg: -2 }], ['w1c']);
  // The mesh places the gap just below the geometric midpoint (8 m).
  assert.equal(r.heights?.feed?.toFixed(2), '7.94');
  assert.equal(r.heights.top, 11);
});

test('begin and end sources on a joint give the same height and a tied top names the first wire', () => {
  const other = { ...slope, y1: 8, z1: 8, y2: 13, z2: 4 };
  for (const pos of ['w1e', 'w2b']) {
    const r = calculate([slope, other], [pos]);
    assert.equal(r.heights?.feed, 11);
    assert.equal(r.heights.top, 11);
    assert.equal(r.heights.topWire, 0);
  }
});

test('a source on real ground has height zero', () => {
  const r = calculate([{ ...slope, z1: -3 }], ['w1b'], { type: 2, height: 3, eps: 13, sigma: 0.005 });
  assert.equal(r.heights?.feed, 0);
  assert.equal(r.heights.top, 11);
});

test('free space has no heights above ground, even with a stored offset', () => {
  const r = calculate([slope], ['w1c'], { type: 0, height: 70 });
  assert.equal(r.heights, null);
});

test('the height readout identifies the solved wires and clears unavailable values', () => {
  const result = calculate([slope], ['w1c']);
  const nodes = {}, $ = id => nodes[id] ||= {};
  const readout = html.slice(html.indexOf('/* ---------------- status / readout'), html.indexOf('/* ---------------- tables'));
  const render = vm.runInNewContext(readout + '\nrenderHeights', { $, fmt: x => x.toFixed(2) });
  render(result);
  assert.equal($('#roFH').textContent, '8.00 m');
  assert.equal($('#roFHAt').textContent, '(w1c)');
  assert.equal($('#roTH').textContent, '11.00 m');
  assert.equal($('#roTHAt').textContent, '(w1)');
  render({ ...result, heights: { ...result.heights, feed: null } });
  assert.equal($('#roFH').textContent, 'n/a');
  assert.equal($('#roFHAt').textContent, '');
  render(null);
  assert.equal($('#roFH').textContent, '–');
  assert.equal($('#roTH').textContent, '–');
  assert.equal($('#roTHAt').textContent, '');
});
