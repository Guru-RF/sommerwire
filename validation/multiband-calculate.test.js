const test = require('node:test');
const assert = require('node:assert/strict');
const { ui } = require('./calculate-ui.js');

test('only the current frequency starts before its impedance, then the requested SWRs arrive independently', async () => {
  const { $, S, jobs, workers, select, result, flush } = ui(8);
  $('#calcBands').value = '14 7 28 14 21 3.6 10';
  select(7);
  assert.deepEqual(jobs.map(j => j.msg.f), [7]);
  jobs[0].progress({ f: 7, swr: 1.2 });
  assert.deepEqual(jobs.map(j => j.msg.f), [7, 28, 21, 14, 10]);
  assert.equal(workers.length, 4);
  jobs[1].fail(Error('Too many unknowns')); await flush();
  assert.equal(jobs.at(-1).msg.f, 3.6);
  for (const j of jobs.slice(2)) j.ok({ z: { f: j.msg.f, swr: 2 }, solved: { f: j.msg.f } });
  jobs[0].ok(result(jobs[0])); await flush();
  assert.equal(S.history.length, 1);
  assert.equal(S.last.f, 7);
  assert.ok(workers.every(w => w.closed));
  assert.equal(new Set(jobs.map(j => j.msg.f)).size, jobs.length);
});

test('one worker prioritizes a choice, shares an in-flight band and skips superseded choices', async () => {
  const { $, S, jobs, select, result, flush } = ui(2);
  $('#calcBands').value = '7 10 14 21';
  select(7); jobs[0].progress({ f: 7, swr: 2 }); jobs[0].ok(result(jobs[0])); await flush();
  assert.deepEqual(jobs.map(j => j.msg.f), [7, 21]);
  select(21); select(14); select(21);
  assert.equal(jobs.length, 2);
  jobs[1].ok({ z: { f: 21, swr: 1 }, solved: { f: 21 } }); await flush();
  assert.deepEqual(jobs.map(j => [j.msg.kind,j.msg.f]), [['calc',7],['band',21],['detail',21]]);
  assert.equal(S.last.f,21);
  select(10); select(14); jobs[2].fail(Error('obsolete field')); await flush();
  assert.equal(jobs[3].msg.f, 14);
  assert.equal(jobs[3].msg.kind, 'calc');
  jobs[3].progress({ f:14, swr:1 }); jobs[3].ok(result(jobs[3])); await flush();
  assert.deepEqual(S.history.map(r => r.f), [14,7]);
  assert.equal(jobs[4].msg.f, 10);
});

test('clearing the frequency cancels late results and the pending automatic calculation', async () => {
  const { $, S, jobs, select, type, result, flush, timers } = ui();
  $('#autoCalc').checked = true;
  select(7); type(8); type('');
  jobs[0].ok(result(jobs[0])); await flush();
  assert.equal(timers.size, 0); assert.equal(S.history.length, 0);
});

test('a resonance job occupying the page worker leaves only the latest Calculate request waiting', async () => {
  const { ctx, S, jobs, select, result, flush } = ui();
  ctx.pageWorkerBusy = () => true;
  select(7); select(14); select(21);
  assert.equal(jobs.length, 0);
  ctx.pageWorkerBusy = () => false; ctx.runSelected();
  assert.deepEqual(jobs.map(j => j.msg.f), [21]);
  jobs[0].ok(result(jobs[0])); await flush();
  assert.equal(S.last.f, 21);
});

test('a late resonance reply cannot set the calculation frequency after a user selection', async () => {
  const { $, S, jobs, type } = ui();
  const search = $('#resBtn').onclick();
  type(15);
  jobs[0].ok({ f: 14.07, X: 0 }); await search;
  assert.equal(S.calcFreq, 15);
  assert.match($('#swStatus').textContent, /changed/);
});

test('losing a band worker promotes its in-flight selection once and drains the other rows', async () => {
  const { $, S, jobs, select, result, flush, workers } = ui(4);
  $('#calcBands').value = '7 10 14 21';
  select(7); jobs[0].progress({ f: 7, swr: 2 });
  select(21); select(14); select(21);
  const lost = jobs.find(j => j.msg.f === 21);
  lost.fail(Object.assign(Error('worker lost'), { workerLost: true })); await flush();
  assert.equal(jobs.filter(j => j.msg.f === 21).length, 1);
  jobs[0].ok(result(jobs[0])); await flush();
  const retry = jobs.at(-1);
  assert.deepEqual([retry.msg.kind, retry.msg.f], ['calc',21]);
  retry.progress({ f:21, swr:1 }); retry.ok(result(retry)); await flush();
  assert.equal(S.last.f, 21);
  const other = jobs.find(j => j.msg.f === 14);
  other.ok({ z: { f:14, swr:2 }, solved: {} }); await flush();
  assert.equal(jobs.filter(j => j.msg.f === 21).length, 2);
  assert.equal(workers.length, 2);
});

test('turning automatic calculation off during the debounce leaves Calculate in control', () => {
  const { $, jobs, type, timers } = ui();
  $('#autoCalc').checked = true; type(10);
  $('#autoCalc').checked = false; [...timers.values()][0]();
  assert.equal(jobs.length, 0);
  $('#calcBtn').onclick(); assert.equal(jobs[0].msg.f, 10);
});

test('a different worker computes the selected band’s field from the same solved currents', () => {
  const fs = require('node:fs'), vm = require('node:vm');
  require('../engine.js');
  const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
  const src = html.match(/const WORKER_SRC = `([\s\S]*?)`;/)[1];
  const model = { wires: [{ x1: 0, y1: -5, z1: 0, x2: 0, y2: 5, z2: 0, r: 0.001, seg: 11 }],
    sources: [{ pos: 'w1c', phase: 0, mag: 1 }], ground: { type: 0, height: 0 }, loads: [] };
  let solves = 0, fields = 0;
  const engine = { ...MM, solveFeed(...args) { solves++; return MM.solveFeed(...args); },
    finishAnalysis(...args) { fields++; return MM.finishAnalysis(...args); } };
  function deliver(msg) {
    let reply;
    const self = { postMessage(m) { reply = structuredClone(m); } };
    vm.runInNewContext(src, { MM: engine, self });
    self.onmessage({ data: { id: 1, model, f: 14.15, ...msg } });
    assert.ok(reply.ok, reply.error);
    return reply.data;
  }
  const { solved, z } = deliver({ kind: 'band' });
  assert.equal(fields, 0);
  const detail = deliver({ kind: 'detail', solved });
  assert.equal(solves, 1); assert.equal(fields, 1);
  assert.equal(detail.swr, z.swr);
  assert.equal(detail.cutAz.length, 361); assert.equal(detail.grid.els.length, 37);
});
