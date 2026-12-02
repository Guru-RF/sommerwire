// Drive the same message handler the page puts in its Worker blob.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
require('../engine.js');
const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
const src = html.match(/const WORKER_SRC = `([\s\S]*?)`;/)[1];
const model = {
  ground: { type: 2, height: 6, eps: 13, sigma: 0.005 }, material: 1, z0: 50,
  wires: [{ x1: 0, y1: -5, z1: 0, x2: 0, y2: 5, z2: 0, r: 0.001, seg: 21 }],
  sources: [{ pos: 'w1c', phase: 0, mag: 1 }], loads: [],
  xfmr: { ...MM.XFMR_PRESETS[0] }, feed: { cable: 'RG-58', len: 20 },
  tuner: { type: 'L', at: 'radio', qL: 100, qC: 1000, lmax: 25, cmax: 1000 }
};

for (const at of ['antenna', 'radio']) {
  test('Calculate publishes the ' + at + ' tuner and feed impedance before sampling the field', () => {
    const m = { ...model, tuner: { ...model.tuner, at } }, f = 14.15;
    const expected = MM.analyze(m, f, { eff: true });
    const events = [], messages = [];
    const engine = { ...MM,
      solveFeed(...args) { events.push('solve'); return MM.solveFeed(...args); },
      finishAnalysis(...args) { events.push('field'); return MM.finishAnalysis(...args); }
    };
    const self = { postMessage(msg) { events.push(msg.progress ? 'impedance' : 'reply'); messages.push(structuredClone(msg)); } };
    vm.runInNewContext(src, { MM: engine, self });
    self.onmessage({ data: { kind: 'calc', id: 1, f, model: m } });
    assert.deepEqual(events, ['solve', 'impedance', 'field', 'reply']);
    const [early, done] = [messages[0].progress, messages[1].data];
    for (const k of ['R', 'X', 'swr', 'z0', 'xfmr', 'feed', 'tuner']) {
      assert.deepEqual(early[k], expected[k], k);
      assert.deepEqual(done[k], early[k], k);
    }
    assert.equal(early.grid, undefined);
    assert.deepEqual(done.eff, expected.eff);
    assert.deepEqual(done.warnings, expected.res.warnings);
    assert.equal(done.gain, expected.gain);
    assert.equal(done.cutAz.length, 361);
    assert.equal(done.grid.tot.length, 19 * 72);
  });
}

const { ui } = require('./calculate-ui.js');
test('A, B, A shares the in-flight calculation and records the completed A once', async () => {
  const { S, jobs, select, result, flush } = ui();
  select(7); select(14); select(7);
  assert.deepEqual(jobs.map(j => j.msg.f), [7]);
  jobs[0].progress({ f: 7 });
  assert.equal(S.last.f, 7);
  assert.equal(S.history.length, 0);
  jobs[0].ok(result(jobs[0])); await flush();
  assert.equal(S.history.length, 1);
  assert.equal(S.history[0].f, 7);
  assert.equal(jobs.length, 1);
});

for (const auto of [false, true]) {
  test('typing supersedes the solve before debounce, auto=' + auto, async () => {
    const { $, S, jobs, timers, statuses, select, type, result, flush } = ui();
    $('#autoCalc').checked = auto;
    select(7); type(8);
    jobs[0].progress({ f: 7 }); jobs[0].ok(result(jobs[0])); await flush();
    assert.equal(S.history.length, 0); assert.ok(!S.last);
    assert.equal(statuses.at(-1)[0], 'stale');
    assert.equal(timers.size, auto ? 1 : 0);
    if (auto) { [...timers.values()][0](); assert.equal(jobs[1].msg.f, 8); }
  });
}

test('failed far field retains its impedance and releases only the newest waiting choice', async () => {
  const { S, jobs, select, result, flush, statuses } = ui();
  select(7); jobs[0].progress({ f: 7 }); jobs[0].fail(Error('field failed')); await flush();
  assert.equal(S.last.fieldError, 'field failed'); assert.equal(S.history.length, 0);
  select(8); jobs[1].progress({ f: 8 }); select(9); select(10);
  jobs[1].fail(Error('obsolete failure')); await flush();
  assert.deepEqual(jobs.map(j => j.msg.f), [7, 8, 10]);
  assert.ok(!statuses.some(([, s]) => s === 'obsolete failure'));
  jobs[2].ok(result(jobs[2])); await flush();
  assert.equal(S.last.f, 10);
});

test('without a worker, a frame can paint the impedance before field sampling, or the tab can go into the background', async () => {
  for (const hide of [false, true]) {
    const timers = [], frames = new Map(), events = new Map(), seen = [];
    const document = { hidden: false, addEventListener: (k, fn) => events.set(k, fn), removeEventListener: k => events.delete(k) };
    const ctx = { WORKER_SRC: src, MM, S: { seq: 0 }, worker: null, document,
      setTimeout: fn => timers.push(fn), requestAnimationFrame: fn => { frames.set(1, fn); return 1; }, cancelAnimationFrame: id => frames.delete(id) };
    vm.runInNewContext(html.slice(html.indexOf('// main-thread fallback mirrors the worker'), html.indexOf('/* ---------------- status / readout')), ctx);
    const result = ctx.job({ kind: 'calc', model, f: 14.15 }, () => seen.push('impedance'));
    timers.shift()();
    assert.deepEqual(seen, ['impedance']);
    assert.equal(timers.length, 0, 'detail must wait for the frame');
    if (hide) { document.hidden = true; events.get('visibilitychange')(); }
    else frames.get(1)();
    assert.equal(events.size, 0);
    assert.equal(timers.length, 1);
    timers.shift()(); assert.equal((await result).cutAz.length, 361);
  }
});
