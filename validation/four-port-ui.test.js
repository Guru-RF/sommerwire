// Four-port drive study, the page side (fourport-ui.js), with fakes for the page and the worker: nothing before the
// button, one job per press, duplicate presses, drive edits that only replay I = Y·V, invalidation with no numbers left
// over, late and foreign answers, refusals, worker loss, the time limit, a browser without workers, and the worker
// script itself (engine.js with the tap, fourport.js and serve()) answering a job.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
require('../fourport.js');
require('../fourport-ui.js');

const read = f => readFileSync(require.resolve('../' + f), 'utf8');
const plain = x => JSON.parse(JSON.stringify(x));
const ENGINE = read('engine.js'), FOURPORT = read('fourport.js'), UI = read('fourport-ui.js');
const FP = globalThis.SWFourPort, UIX = globalThis.SWFourPortUI;

// the worker script exactly as the runner makes it, run in a context of its own with a fake self
const WORKER_SCRIPT = FP.instrument(ENGINE) + '\n' + FOURPORT + '\nSWFourPort.serve(self);\n';
function workerScope() {
  const out = [];
  const scope = vm.createContext({ performance, postMessage: m => out.push(plain(m)) });
  scope.self = scope;
  vm.runInContext(WORKER_SCRIPT, scope, { filename: 'four-port worker' });
  return { scope, out, send: job => scope.onmessage({ data: job }) };
}
const SNAP = plain(FP.SNAPSHOTS[0].model);
// the supported model with the bundled example's row order (w2b, w1b, w3b, w4b) and simple drive voltages of its own
const MODEL = Object.assign({ name: '4-square vertical array, 40 m' }, SNAP, {
  sources: [{ pos: 'w2b', phase: -90, mag: 1, ratio: 1 }, { pos: 'w1b', phase: 0, mag: 1, ratio: 1 }, { pos: 'w3b', phase: -90, mag: 1, ratio: 1 }, { pos: 'w4b', phase: -180, mag: 1, ratio: 1 }]
});
const W0 = workerScope();
W0.send({ kind: 'four-port', run: 1, model: plain(MODEL), f: 7.1 });
const REPLY = W0.out[0];

test('the worker script answers one job with the study, and nothing else', () => {
  assert.equal(REPLY.ok, true, REPLY.error);
  assert.equal(REPLY.run, 1); assert.equal(REPLY.done, true);
  assert.equal(REPLY.study.snapshot, 'four-square-40m');
  // the same Y as the study run directly on the module and the solver, bit for bit
  const direct = vm.createContext({ performance });
  vm.runInContext(FOURPORT, direct); vm.runInContext(FP.instrument(ENGINE), direct);
  const r = plain(direct.SWFourPort.study(plain(MODEL), 7.1));
  r.Y.forEach((row, i) => row.forEach((z, j) => assert.ok(Object.is(z[0], REPLY.study.Y[i][j][0]) && Object.is(z[1], REPLY.study.Y[i][j][1]))));
  // other messages: no answer at all
  const w = workerScope();
  w.send({ kind: 'solve', run: 2 }); w.send(null); w.send({});
  assert.equal(w.out.length, 0);
  // a refused model: an answer with the reason, nothing computed
  w.send({ kind: 'four-port', run: 3, model: Object.assign(plain(MODEL), { z0: 75 }), f: 7.1 });
  assert.equal(w.out.length, 1);
  assert.equal(w.out[0].ok, false); assert.equal(w.out[0].refused, true); assert.equal(w.out[0].run, 3);
  assert.match(w.out[0].error, /Not the supported model: the SWR reference differs/);
  w.send({ kind: 'four-port', run: 4, model: plain(MODEL), f: 7.0 });
  assert.match(w.out[1].error, /calculation frequency is 7 MHz/);
});

/* ---------- the controller ---------- */
function harness() {
  const h = { model: plain(MODEL), f: 7.1, jobs: [], renders: 0, timers: [], throwInput: false };
  h.ctl = UIX.createController({
    input: () => { if (h.throwInput) throw new Error('Wire 2 has a value that is not a number or valid expression.'); return { model: plain(h.model), f: h.f }; },
    runner: (job, deliver) => { const j = { job, deliver, cancelled: 0 }; h.jobs.push(j); return { cancel() { j.cancelled++; } }; },
    render: () => { h.renders++; },
    setTimer: (fn, ms) => { h.timers.push({ fn, ms, cleared: false }); return h.timers.length - 1; },
    clearTimer: id => { if (h.timers[id]) h.timers[id].cleared = true; }
  });
  h.st = () => h.ctl.state();
  h.reply = (k = h.jobs.length - 1, msg = REPLY) => h.jobs[k].deliver(Object.assign({}, plain(msg), { run: h.jobs[k].job.run }));
  return h;
}
const replayOf = V => plain(FP.replay(REPLY.study.Y, V));
const DRIVE = REPLY.study.drive;

test('nothing before the button: no job, no timer, invalidation and drive edits do nothing', () => {
  const h = harness();
  assert.equal(h.st().phase, 'idle');
  h.model.wires[0].z2 = 9; h.ctl.invalidate();
  assert.equal(h.ctl.setInput(0, 'mag', '2'), false);
  assert.equal(h.ctl.resetDrive(), false);
  assert.equal(h.jobs.length, 0); assert.equal(h.timers.length, 0);
  assert.equal(h.st().phase, 'idle'); assert.equal(h.st().result, null);
});

test('one job per press; a press while running or while the study shown is current starts nothing', () => {
  const h = harness();
  assert.equal(h.ctl.start(), true);
  assert.equal(h.jobs.length, 1);
  const job = h.jobs[0].job;
  assert.equal(job.kind, 'four-port'); assert.equal(job.run, 1); assert.equal(job.f, 7.1);
  assert.deepEqual(plain(job.model), plain(MODEL));
  assert.equal(h.st().phase, 'running');
  assert.equal(h.timers.length, 1); assert.equal(h.timers[0].ms, UIX.TIME_LIMIT_MS);
  assert.equal(h.ctl.start(), false); assert.equal(h.ctl.start(), false);
  assert.equal(h.jobs.length, 1, 'duplicate presses while running: still one job');
  h.reply();
  assert.equal(h.st().phase, 'done');
  assert.equal(h.timers[0].cleared, true, 'the time limit is cleared with the answer');
  assert.equal(h.ctl.start(), false, 'the study shown is current');
  assert.equal(h.jobs.length, 1);
  assert.equal(h.st().jobs, 1);
});

test('the model’s drive in port order, and a drive edit only replays I = Y·V: no job, no solve', () => {
  const h = harness();
  h.ctl.start(); h.reply();
  const st = h.st();
  assert.deepEqual(st.inputs, [{ mag: '1', ph: '0' }, { mag: '1', ph: '-90' }, { mag: '1', ph: '-90' }, { mag: '1', ph: '-180' }], 'w1b, w2b, w3b, w4b, whatever the rows');
  assert.deepEqual(plain(st.replay), replayOf(DRIVE));
  assert.equal(h.ctl.setInput(3, 'ph', '-165'), true);
  assert.deepEqual(plain(h.st().replay), replayOf([DRIVE[0], DRIVE[1], DRIVE[2], FP.phasor(1, -165)]));
  assert.equal(h.ctl.setInput(1, 'mag', '0.5'), true);
  assert.deepEqual(plain(h.st().replay), replayOf([DRIVE[0], FP.phasor(0.5, -90), DRIVE[2], FP.phasor(1, -165)]));
  assert.equal(h.jobs.length, 1, 'no further job for any drive edit');
  // unreadable fields: nothing shown until every field is a finite number
  for (const [k, f, text] of [[0, 'mag', 'abc'], [0, 'mag', ''], [0, 'mag', '1,5'], [2, 'ph', 'NaN'], [2, 'ph', '1e400'], [3, 'mag', '-Infinity']]) {
    h.ctl.setInput(k, f, text);
    assert.equal(h.st().replay, null, f + ' ' + JSON.stringify(text));
    assert.ok(h.st().bad.some(([kk, ff]) => kk === k && ff === f));
    h.ctl.setInput(k, f, f === 'mag' ? '1' : '-90');
  }
  assert.equal(h.st().bad.length, 0);
  // a negative voltage, as the source table and the solver take it: the same as +180°
  h.ctl.setInput(0, 'mag', '-1');
  assert.deepEqual(plain(h.st().replay), replayOf([FP.phasor(-1, 0), FP.phasor(0.5, -90), DRIVE[2], FP.phasor(1, -165)]));
  h.ctl.setInput(0, 'mag', '1');
  // the model's drive back
  assert.equal(h.ctl.resetDrive(), true);
  assert.deepEqual(plain(h.st().replay), replayOf(DRIVE));
  assert.equal(h.st().resetAt, 1);
  assert.equal(h.ctl.setInput(9, 'mag', '1'), false); assert.equal(h.ctl.setInput(0, 'other', '1'), false);
  assert.equal(h.jobs.length, 1);
});

test('a change clears the numbers at once and stops a running study; its late answer is dropped', () => {
  // finished study, then the frequency changes
  const h = harness();
  h.ctl.start(); h.reply();
  h.f = 7.15; h.ctl.invalidate();
  assert.equal(h.st().phase, 'idle'); assert.equal(h.st().result, null); assert.equal(h.st().replay, null); assert.equal(h.st().inputs, null);
  assert.equal(h.st().cleared, true);
  assert.match(h.st().message, /changed, so the study’s numbers were cleared/);
  // the same model again (key equal): invalidate does nothing
  const h2 = harness();
  h2.ctl.start(); h2.reply(); h2.ctl.invalidate();
  assert.equal(h2.st().phase, 'done');
  // a running study: stopped, its worker cancelled, its time limit cleared, its answer dropped when it comes
  const h3 = harness();
  h3.ctl.start();
  h3.model.loads[0].R = 12; h3.ctl.invalidate();
  assert.equal(h3.jobs[0].cancelled, 1);
  assert.equal(h3.timers[0].cleared, true);
  assert.equal(h3.st().phase, 'idle');
  assert.match(h3.st().message, /changed, so the study was stopped/);
  h3.reply(0);
  assert.equal(h3.st().phase, 'idle'); assert.equal(h3.st().result, null, 'the late answer is not shown');
  // then a new press studies the model as it is now (here refused: it is no longer the supported model)
  assert.equal(h3.ctl.start(), false);
  assert.equal(h3.st().phase, 'error'); assert.match(h3.st().message, /Not available for this model: the loads differ/);
  assert.equal(h3.jobs.length, 1);
  // the name is not part of the study's key; every other part of the model is
  const h4 = harness();
  h4.ctl.start(); h4.reply();
  h4.model.name = 'renamed'; h4.ctl.invalidate();
  assert.equal(h4.st().phase, 'done');
  // a source voltage is part of the model: the study belongs to the model as it was
  h4.model.sources[0].phase = -80; h4.ctl.invalidate();
  assert.equal(h4.st().phase, 'idle'); assert.equal(h4.st().result, null);
});

test('a change the page did not report is caught by the answer and by a drive edit', () => {
  const h = harness();
  h.ctl.start();
  h.f = 7.0;   // no invalidate()
  h.reply();
  assert.equal(h.st().phase, 'idle'); assert.equal(h.st().result, null);
  assert.match(h.st().message, /changed while the study ran, so its answer was dropped/);
  const h2 = harness();
  h2.ctl.start(); h2.reply();
  h2.model.wires[1].x2 = 10.5;   // no invalidate()
  assert.equal(h2.ctl.setInput(0, 'mag', '2'), false);
  assert.equal(h2.st().phase, 'idle'); assert.equal(h2.st().result, null);
  const h3 = harness();
  h3.ctl.start(); h3.reply();
  h3.f = 7.2;
  assert.equal(h3.ctl.resetDrive(), false);
  assert.equal(h3.st().result, null);
});

test('foreign answers are ignored: another run, an answer that is not done, an answer after another press', () => {
  const h = harness();
  h.ctl.start();
  h.jobs[0].deliver(Object.assign(plain(REPLY), { run: 99 }));
  h.jobs[0].deliver(Object.assign(plain(REPLY), { run: 1, done: false }));
  h.jobs[0].deliver(null);
  assert.equal(h.st().phase, 'running');
  h.reply();
  assert.equal(h.st().phase, 'done');
  // a second study after a change: the first job's deliver is bound to its run and stays ignored
  h.f = 7.0; h.ctl.invalidate(); h.f = 7.1;
  h.ctl.start();
  h.jobs[0].deliver(Object.assign(plain(REPLY), { run: 1 }));
  assert.equal(h.st().phase, 'running');
  h.reply(1);
  assert.equal(h.st().phase, 'done'); assert.equal(h.st().run, 2);
});

test('refusal, worker loss, an unreadable answer and the time limit: an error with the reason, no numbers', () => {
  const cases = [
    [{ done: true, ok: false, refused: true, error: 'The impedance matrix is ill-conditioned.' }, /ill-conditioned/, { refused: true, lost: false }],
    [{ done: true, ok: false, lost: true, error: 'The study’s background worker stopped before it answered.' }, /stopped before it answered/, { refused: false, lost: true }],
    [Object.assign(plain(REPLY), { study: Object.assign(plain(REPLY.study), { Y: plain(REPLY.study.Y).map((r, i) => (i ? r : r.map(() => [NaN, 0]))) }) }), /could not be read/, {}],
    [Object.assign(plain(REPLY), { study: Object.assign(plain(REPLY.study), { ports: plain(REPLY.study.ports).reverse() }) }), /could not be read/, {}],
    [Object.assign(plain(REPLY), { study: null }), /could not be read/, {}]
  ];
  for (const [msg, re, flags] of cases) {
    const h = harness();
    h.ctl.start(); h.reply(0, msg);
    assert.equal(h.st().phase, 'error'); assert.match(h.st().message, re);
    assert.equal(h.st().result, null); assert.equal(h.st().replay, null);
    for (const [k, v] of Object.entries(flags)) assert.equal(h.st()[k], v, k);
    // Try again: a new job
    assert.equal(h.ctl.start(), true); assert.equal(h.jobs.length, 2);
  }
  const h = harness();
  h.ctl.start();
  h.timers[0].fn();
  assert.equal(h.st().phase, 'error'); assert.equal(h.st().lost, true);
  assert.match(h.st().message, /gave no answer within 20 s/);
  assert.equal(h.jobs[0].cancelled, 1);
  h.reply(0);
  assert.equal(h.st().phase, 'error', 'an answer after the time limit is dropped');
});

test('refused on the page before any worker: another model, or a model that cannot be read', () => {
  const h = harness();
  h.f = 14.1;
  assert.equal(h.ctl.start(), false);
  assert.equal(h.st().phase, 'error'); assert.equal(h.st().refused, true);
  assert.match(h.st().message, /^Not available for this model: the calculation frequency is 14\.1 MHz, not 7\.1 MHz\. The study takes only the bundled 40 m 4-square/);
  h.f = 7.1; h.throwInput = true;
  assert.equal(h.ctl.start(), false);
  assert.match(h.st().message, /The model could not be read: Wire 2 has a value/);
  assert.equal(h.jobs.length, 0); assert.equal(h.timers.length, 0);
});

test('a refusal or a stop goes with the next change of the model or the frequency; an unchanged model keeps it', () => {
  // refused on the page: another frequency; the same model again keeps the reason, a change takes it away
  const h = harness();
  h.f = 14.1; h.ctl.start();
  assert.equal(h.st().phase, 'error');
  h.ctl.invalidate();
  assert.equal(h.st().phase, 'error');
  h.f = 7.1; h.ctl.invalidate();
  assert.equal(h.st().phase, 'idle'); assert.equal(h.st().message, ''); assert.equal(h.st().refused, false);
  // a model that could not be read: any change takes the message away
  const h2 = harness();
  h2.throwInput = true; h2.ctl.start(); assert.equal(h2.st().phase, 'error');
  h2.throwInput = false; h2.ctl.invalidate();
  assert.equal(h2.st().phase, 'idle');
  // a lost worker: the stop stays while the model is the same, and goes with a change; a change starts nothing
  const h3 = harness();
  h3.ctl.start(); h3.reply(0, { done: true, ok: false, lost: true, error: 'The study’s background worker stopped before it answered.' });
  h3.ctl.invalidate(); assert.equal(h3.st().phase, 'error');
  h3.model.sources[0].phase = -80; h3.ctl.invalidate();
  assert.equal(h3.st().phase, 'idle'); assert.equal(h3.st().lost, false); assert.equal(h3.st().result, null);
  assert.equal(h3.jobs.length, 1);
  // the time limit
  const h4 = harness();
  h4.ctl.start(); h4.timers[0].fn(); assert.equal(h4.st().phase, 'error');
  h4.f = 7.0; h4.ctl.invalidate(); assert.equal(h4.st().phase, 'idle');
  assert.equal(h4.jobs.length, 1);
});

/* ---------- the runner: the worker of its own ---------- */
// fourport.js and fourport-ui.js in a context with fake fetch, Blob, URL and Worker
function runnerScope(opts = {}) {
  const log = { fetches: [], blobs: [], workers: [], urls: 0 };
  const g = { performance, Promise, setTimeout, clearTimeout };
  g.fetch = src => { log.fetches.push(src); return Promise.resolve(opts.fetch ? opts.fetch(src) : { ok: true, status: 200, text: () => Promise.resolve(src === 'engine.js' ? (opts.engine || ENGINE) : FOURPORT) }); };
  if (!opts.noBlob) g.Blob = function (parts, o) { log.blobs.push({ text: parts.join(''), type: o && o.type }); this.i = log.blobs.length - 1; };
  g.URL = { createObjectURL: b => { log.urls++; return 'blob:four-port/' + b.i; }, revokeObjectURL() {} };
  if (!opts.noWorker) {
    g.Worker = function (url) {
      if (opts.workerThrows) throw new Error('blocked');
      this.url = url; this.posted = []; this.terminated = 0; log.workers.push(this);
    };
    g.Worker.prototype.postMessage = function (m) { this.posted.push(m); };
    g.Worker.prototype.terminate = function () { this.terminated++; };
  }
  const ctx = vm.createContext(g);
  vm.runInContext(FOURPORT, ctx); vm.runInContext(UI, ctx);
  return { ctx, log, runner: ctx.SWFourPortUI.makeRunner(['engine.js', 'fourport.js']) };
}
const tick = () => new Promise(r => setTimeout(r, 0));
const JOB = { kind: 'four-port', run: 7, model: plain(MODEL), f: 7.1 };

test('the runner: one worker of its own per job, made from engine.js with the tap and fourport.js, closed after its answer', async () => {
  const R = runnerScope();
  const got = [];
  R.runner(JOB, m => got.push(m));
  assert.equal(R.log.workers.length, 0, 'made asynchronously');
  await tick(); await tick();
  assert.deepEqual(R.log.fetches, ['engine.js', 'fourport.js']);
  assert.equal(R.log.blobs.length, 1);
  assert.equal(R.log.blobs[0].text, WORKER_SCRIPT, 'exactly the worker script: the engine with the tap, fourport.js, serve(self)');
  assert.equal(R.log.blobs[0].type, 'text/javascript');
  const w = R.log.workers[0];
  assert.equal(w.url, 'blob:four-port/0');
  assert.deepEqual(plain(w.posted), [JOB]);
  w.onmessage({ data: plain(REPLY) });
  assert.equal(w.terminated, 1, 'closed after its answer');
  assert.equal(got.length, 1); assert.equal(got[0].ok, true);
  // a second job: a new worker from the same script, nothing fetched again
  R.runner(Object.assign({}, JOB, { run: 8 }), m => got.push(m));
  await tick(); await tick();
  assert.equal(R.log.fetches.length, 2); assert.equal(R.log.urls, 1);
  assert.equal(R.log.workers.length, 2); assert.equal(R.log.workers[1].url, 'blob:four-port/0');
});

test('the runner: worker loss, cancellation, a failed fetch, an unknown engine.js, no workers at all', async () => {
  // loss: an error event, or a message that cannot be read
  for (const ev of ['onerror', 'onmessageerror']) {
    const R = runnerScope(), got = [];
    R.runner(JOB, m => got.push(m));
    await tick(); await tick();
    let prevented = 0;
    R.log.workers[0][ev]({ preventDefault() { prevented++; } });
    assert.equal(R.log.workers[0].terminated, 1);
    assert.equal(prevented, 1);
    assert.equal(got.length, 1); assert.equal(got[0].lost, true); assert.equal(got[0].ok, false); assert.equal(got[0].run, 7);
    assert.match(got[0].error, /stopped before it answered/);
    // the script that failed is not kept: the next job fetches and makes it again
    R.runner(JOB, m => got.push(m));
    await tick(); await tick();
    assert.equal(R.log.fetches.length, 4); assert.equal(R.log.urls, 2);
  }
  // cancelled before the worker is made: none is made, nothing delivered
  {
    const R = runnerScope(), got = [];
    const h = R.runner(JOB, m => got.push(m));
    h.cancel();
    await tick(); await tick();
    assert.equal(R.log.workers.length, 0); assert.equal(got.length, 0);
  }
  // cancelled while it runs: closed, and a late message is not delivered
  {
    const R = runnerScope(), got = [];
    const h = R.runner(JOB, m => got.push(m));
    await tick(); await tick();
    h.cancel();
    assert.equal(R.log.workers[0].terminated, 1);
    R.log.workers[0].onmessage({ data: plain(REPLY) });
    assert.equal(got.length, 0);
  }
  // a failed fetch: refused with the reason, and the next job fetches again
  {
    const R = runnerScope({ fetch: src => (src === 'fourport.js' ? { ok: false, status: 404 } : { ok: true, status: 200, text: () => Promise.resolve(ENGINE) }) }), got = [];
    R.runner(JOB, m => got.push(m));
    await tick(); await tick(); await tick();
    assert.equal(got.length, 1); assert.equal(got[0].refused, true); assert.equal(got[0].unavailable, true);
    assert.match(got[0].error, /The study could not be prepared: fourport\.js could not be loaded \(HTTP 404\)/);
    assert.equal(R.log.workers.length, 0);
    R.runner(JOB, m => got.push(m));
    await tick(); await tick(); await tick();
    assert.equal(R.log.fetches.length, 4);
  }
  // an engine.js the study does not know: refused, no worker
  {
    const R = runnerScope({ engine: ENGINE.replace(FP.TAP[0][0], '  function solve(model, f, extra) {\n') }), got = [];
    R.runner(JOB, m => got.push(m));
    await tick(); await tick(); await tick();
    assert.equal(got.length, 1);
    assert.match(got[0].error, /could not be prepared: This version of engine\.js is not one the four-port study knows/);
    assert.equal(R.log.workers.length, 0);
  }
  // no workers in this browser, or the worker cannot be made: refused, never solved on the page
  for (const opts of [{ noWorker: true }, { noBlob: true }, { workerThrows: true }]) {
    const R = runnerScope(opts), got = [];
    R.runner(JOB, m => got.push(m));
    await tick(); await tick(); await tick();
    assert.equal(got.length, 1, JSON.stringify(opts));
    assert.equal(got[0].refused, true); assert.equal(got[0].unavailable, true);
    assert.equal(got[0].error, R.ctx.SWFourPortUI.NO_WORKER);
    if (!opts.workerThrows) assert.equal(R.log.fetches.length, 0);
    assert.equal(typeof R.ctx.MM, 'undefined', 'no solver was loaded on the page for it');
  }
});
