// Browser performance release: the band pool, the order of the work, progressive band results, quiet cancellation,
// per-band refusals, worker failure and fallback, where the cuts and grid are asked, the auto-rotate pause, and the
// boundary with the MCP server. The page's own code from index.html runs here with stand-in workers whose answers the
// tests give one by one, so every interleaving below is exact. The same behaviour with the real engine in a real
// Chromium: tests/browser-performance-browser.test.js.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
function section(start, end, from = html) {
  const i = from.indexOf(start), j = from.indexOf(end, i + start.length);
  assert.ok(i >= 0 && j > i, 'index.html section ' + start);
  return from.slice(i, j);
}
const plain = x => JSON.parse(JSON.stringify(x));
const flush = () => new Promise(setImmediate);
const TOO_LARGE = 'Model too large (3000 unknowns, maximum 2500), even with long passive wires cut into λ/10 segments. Reduce segment density.';

// The page with stand-in workers. Each worker records what it was sent; reply() and fail() answer one job.
function app({ bands = [3.6, 7.1, 14.2, 21.2], calcFreq, cores = 8, memory, coarse = false, heap = null, search = '', embed = false, refuse = () => false, tab = 'calc', wires } = {}) {
  const nodes = {}, workers = [], timers = [], warn = [];
  const $ = id => nodes[id] ||= { contains: () => false, innerHTML: '', hidden: false, value: '', checked: false, textContent: '', title: '' };
  const $$ = sel => (sel === '#warnList li' ? Array.from({ length: ($('#warnList').innerHTML.match(/<li/g) || []).length }, (_, i) => (warn[i] = {})) : []);
  class Worker {
    constructor(url) {
      if (refuse(workers.length)) throw new Error('Worker refused');
      Object.assign(this, { url, sent: [], answered: new Set(), dead: false, onmessage: null, onerror: null });
      workers.push(this);
    }
    postMessage(m) { assert.ok(!this.dead, 'nothing is posted to a stopped worker'); this.sent.push(m); }
    terminate() { this.dead = true; }
    open() { return this.sent.filter(m => !this.answered.has(m.id)); }
  }
  const S = { model: { name: 'm', v: 1, bands, wires }, calcFreq: calcFreq ?? bands[0], history: [], dirty: true, seq: 0, opt: {}, tab };
  const ctx = {
    $, $$, S, Worker, URLSearchParams, location: { search },
    navigator: { hardwareConcurrency: cores, deviceMemory: memory },
    matchMedia: q => ({ matches: coarse && /coarse/.test(q) }),
    performance: { now: () => 0, memory: heap || undefined },
    document: { documentElement: { classList: { contains: c => embed && c === 'embed' } } },
    // timers wait for tick(ms), except the next turn the main-thread fallback solves on (10 ms), which comes by itself
    setTimeout: (fn, ms) => { const t = { fn, ms, on: true }; timers.push(t); if (ms === 10) setImmediate(() => { if (t.on) { t.on = false; fn(); } }); return timers.length; },
    clearTimeout: n => { if (timers[n - 1]) timers[n - 1].on = false; },
    fmt: (x, d = 2) => x.toFixed(d), swrClass: () => 'good', numericModel: () => ({ v: S.model.v, w: S.model.wires }),
    invalidateSweep() {}, validateCells() {}, drawView() {}, renderVars() {}, setStatus: (k, t) => (S.status = [k, t]),
    renderResults() {}, renderReadout() {}, drawPatterns() {}, drawSmith() {}, drawEdPolar() {}, setSweepDefaults() {},
    feedReadout: () => ({ v: '–', title: '' }), topReadout: () => ({ v: '–', title: '' }),
    // the page without a worker: the main-thread fallback, here a stand-in solve
    MM: { solve: (m, f) => ({ f }) }, afterPaint: fn => fn(),
    fallback: { packZ: (res, m, f) => ({ stage: 'z', f, R: 50 + f, X: 1, swr: 1 + f / 10, z0: 50, N: 9, nseg: 9, warnings: [], sources: [] }),
      finish: (z, res, m, want, ref) => Object.assign({}, z, { stage: 'done', ref, fb: 1, sum: {}, page: true }),
      detail: m => ({ ref: m.ref, resolved: true, cutAz: [[0]], cutEl: [[0]], grid: { els: [] }, page: true }) }
  };
  vm.runInNewContext(section('let worker = null, workerUrl = null;', 'const snapOpt') + section('function job(msg, onProgress, w, owner) {', '/* ---------------- status') +
    section('let calcTimer', "document.addEventListener('input'") + section('async function calculate', 'const GNAME'), ctx);
  vm.runInContext('workerUrl = "blob:engine"; worker = watch(makeWorker());', ctx);
  const result = (m, extra) => Object.assign({ stage: 'done', f: m.f, R: 50 + m.f, X: 1, swr: 1 + m.f / 10, z0: 50, N: 9, nseg: 9, fb: 1, sum: {}, warnings: [], sources: [], ref: m.id }, extra);
  const reply = (w, m, extra) => {
    assert.ok(!w.dead, 'a stopped worker does not answer');
    w.answered.add(m.id);
    if (m.early) w.onmessage({ data: { id: m.id, progress: Object.assign(result(m), { stage: 'z' }) } });
    w.onmessage({ data: { id: m.id, ok: true, data: result(m, extra) } });
  };
  const fail = (w, m, error) => { w.answered.add(m.id); w.onmessage({ data: { id: m.id, ok: false, error } }); };
  const main = () => vm.runInContext('worker', ctx);
  const pool = () => vm.runInContext('POOL', ctx);
  const calculating = () => vm.runInContext('calculating()', ctx);
  const strip = () => [...$('#bandRes').innerHTML.matchAll(/<button[^>]*title="([^"]*)"[^>]*>(.*?)<\/button>/g)].map(m => ({ title: m[1], text: m[2].replace(/<[^>]+>/g, '') }));
  const calcs = w => w.open().filter(m => m.kind === 'calc');
  // the band jobs on their way, over all workers: [worker index, f]
  const open = () => workers.flatMap((w, n) => (w.dead ? [] : calcs(w).map(m => [n, m.f])));
  const tick = ms => { for (const t of timers) if (t.on && t.ms === ms) { t.on = false; t.fn(); } };
  return { ctx, S, $, workers, warn, timers, reply, fail, main, pool, calculating, strip, calcs, open, tick };
}
// a full calculation of the selected frequency, answered on the page's worker; the band run starts behind it
async function solved(a) {
  const run = a.ctx.calculate();
  const m = a.calcs(a.main())[0];
  a.reply(a.main(), m); await run; await flush();
  return m;
}

/* ---------- 1. how many workers ---------- */
test('pool size: a few extra workers on capable devices, none on small ones, with ?workers=1, in the embed, or after a failure', () => {
  const size = (o, others = 6) => app(o).ctx.bandPoolSize(others);
  assert.equal(size({ cores: 32 }), 4, 'four at most');
  assert.equal(size({ cores: 8 }), 4); assert.equal(size({ cores: 6 }), 4); assert.equal(size({ cores: 5 }), 3);
  assert.equal(size({ cores: 4 }), 2, 'a core for the page and one for its own worker');
  assert.equal(size({ cores: 3 }), 1); assert.equal(size({ cores: 2 }), 0); assert.equal(size({ cores: null }), 0, 'core count unknown');
  assert.equal(size({ cores: 32 }, 2), 2, 'never more than the bands left');
  assert.equal(size({ cores: 32, memory: 8 }), 4); assert.equal(size({ cores: 32, memory: 4 }), 2);
  assert.equal(size({ cores: 32, memory: 2 }), 1); assert.equal(size({ cores: 32, memory: 1 }), 0); assert.equal(size({ cores: 32, memory: 0.5 }), 0);
  assert.equal(size({ cores: 32, coarse: true }), 2, 'phones and tablets: two at most');
  assert.equal(size({ cores: 32, heap: { usedJSHeapSize: 80, jsHeapSizeLimit: 100 } }), 0, 'the page heap close to its limit');
  assert.equal(size({ cores: 32, heap: { usedJSHeapSize: 20, jsHeapSizeLimit: 100 } }), 4);
  assert.equal(size({ cores: 32, search: '?workers=1' }), 0, 'the off switch');
  assert.equal(size({ cores: 32, search: '?embed=1&workers=1' }), 0);
  assert.equal(size({ cores: 32, embed: true }), 0, 'the embed solves one frequency');
  const a = app({ cores: 32 }); a.pool().failed = true; assert.equal(a.ctx.bandPoolSize(6), 0, 'after a worker failed');
  const b = app({ cores: 32 }); vm.runInContext('workerUrl = null', b.ctx); assert.equal(b.ctx.bandPoolSize(6), 0, 'without workers');
});

/* ---------- 2. the selected frequency first ---------- */
test('the selected frequency first: nothing else is sent and no worker is made until its far field is in', async () => {
  const a = app({ bands: [3.6, 7.1, 10.1, 14.2, 21.2], calcFreq: 7.1, cores: 32 });
  const run = a.ctx.calculate();
  assert.equal(a.workers.length, 1);
  assert.deepEqual(plain(a.main().sent.map(m => [m.kind, m.f, m.early])), [['calc', 7.1, true]]);
  const m = a.main().sent[0];
  a.main().onmessage({ data: { id: m.id, progress: { stage: 'z', f: 7.1, R: 57, X: 1, swr: 1.7, N: 9, nseg: 9, warnings: [], sources: [] } } });
  assert.equal(a.S.last.stage, 'z', 'the impedance is on screen');
  await flush();
  assert.equal(a.workers.length, 1, 'no band worker while the far field of the selected frequency is computed');
  assert.equal(a.open().length, 1);
  a.main().answered.add(m.id); a.main().onmessage({ data: { id: m.id, ok: true, data: { stage: 'done', f: 7.1, R: 57, X: 1, swr: 1.7, N: 9, nseg: 9, fb: 1, sum: {}, warnings: [], sources: [], ref: m.id } } });
  await run; await flush();
  assert.equal(a.S.last.stage, 'done'); assert.equal(a.S.status[0], 'ok');
  assert.equal(a.workers.length, 5, 'then the page worker and four band workers');
  assert.deepEqual(plain(a.open().map(x => x[1]).sort((x, y) => x - y)), [3.6, 10.1, 14.2, 21.2]);
  assert.equal(a.workers[1].sent[0].f, 21.2, 'the highest frequency (the largest solve) starts first');
  assert.deepEqual(a.calcs(a.main()), [], 'the page worker stays free for the selected frequency');
  for (const w of a.workers.slice(1)) assert.deepEqual(plain(Object.keys(w.sent[0]).sort()), ['f', 'id', 'kind', 'model'], 'a band job is the plain calc message');
});

/* ---------- 3. bounded and progressive ---------- */
test('bounded: never more band jobs at once than the pool, workers are reused, bands show as they come in their own place', async () => {
  const bands = [1.85, 3.6, 5.3, 7.1, 10.1, 14.2, 18.1, 21.2, 24.9, 28.5];
  const a = app({ bands, calcFreq: 7.1, cores: 32 });
  await solved(a);
  let most = 0;
  assert.equal(a.workers.length, 5);
  assert.match(a.$('#bandRes').innerHTML, /<div class="bandgrid" role="group" aria-labelledby="bandsK" aria-busy="true">/);
  assert.deepEqual(a.strip().map(b => b.text.split(' · ')[1].slice(0, 3)), ['…', '…', '…', 'SWR', '…', '…', '…', '…', '…', '…'], 'the selected band at once, the others on their way');
  assert.match(a.$('#bandRes').innerHTML, /Calculating the other bands… 1 of 10 done/);
  const order = [];
  for (let n = 0; n < 9; n++) {
    const busy = a.workers.slice(1).filter(w => !w.dead && a.calcs(w).length);
    most = Math.max(most, busy.length);
    // answer the band job sent last first, so the results arrive out of order
    const w = busy[busy.length - 1], m = a.calcs(w)[0];
    a.reply(w, m); order.push(m.f); await flush();
    const b = a.strip();
    assert.deepEqual(b.map(x => +x.text.split(' MHz')[0]), bands, 'the strip keeps the order of the bands');
    for (const f of order) assert.match(b[bands.indexOf(f)].text, /SWR/, f + ' shows as soon as it is solved');
    assert.match(b[bands.indexOf(7.1)].text, /SWR/);
  }
  assert.equal(most, 4, 'four band jobs at once at most');
  assert.equal(a.workers.length, 5, 'no worker made after the first four');
  assert.notDeepEqual(order, order.slice().sort((x, y) => y - x), 'they did arrive out of order');
  assert.deepEqual(plain(a.S.bandRes.rows.map(r => r.f)), bands);
  assert.equal(a.S.bandRes.running, false);
  assert.doesNotMatch(a.$('#bandRes').innerHTML, /aria-busy|Calculating the other bands|…/);
  assert.equal(a.S.history.length, 1, 'band results do not enter the results list');
  assert.equal(a.pool().idle.length, 4, 'the four wait for the next model');
});

/* ---------- 4. one worker ---------- */
for (const o of [{ search: '?workers=1' }, { cores: 2 }, { memory: 1 }]) {
  test('one worker (' + JSON.stringify(o) + '): the bands go one after another to the page worker, in the order of the list', async () => {
    const a = app(Object.assign({ bands: [3.6, 7.1, 14.2, 21.2], calcFreq: 7.1, cores: 32 }, o));
    await solved(a);
    const seen = [];
    for (;;) {
      assert.equal(a.workers.length, 1, 'no other worker');
      const open = a.calcs(a.main());
      if (!open.length) break;
      assert.equal(open.length, 1, 'one band at a time');
      seen.push(open[0].f); a.reply(a.main(), open[0]); await flush();
    }
    assert.deepEqual(seen, [3.6, 14.2, 21.2]);
    assert.deepEqual(plain(a.S.bandRes.rows.map(r => r.f)), [3.6, 7.1, 14.2, 21.2]);
    assert.equal(a.S.status[0], 'ok');
  });
}

/* ---------- 5. choosing a band while they come ---------- */
test('choosing a band still in the queue solves it first; one being solved is waited for, not solved twice', async () => {
  const a = app({ bands: [3.6, 7.1, 14.2, 21.2], calcFreq: 3.6, search: '?workers=1' });
  await solved(a);
  const b71 = a.calcs(a.main())[0];
  assert.equal(b71.f, 7.1);
  // 21.2 is still queued: it becomes the selected calculation, with its impedance first, at the worker's next turn
  // (the second review: nothing is posted behind the band being solved; the choice waits for that band only)
  a.S.calcFreq = 21.2;
  let run = a.ctx.calculate(); await flush();
  assert.deepEqual(plain(a.calcs(a.main()).map(m => [m.f, !!m.early])), [[7.1, false]], 'nothing posted behind the band being solved');
  a.reply(a.main(), b71); await flush();
  assert.deepEqual(plain(a.calcs(a.main()).map(m => [m.f, !!m.early])), [[21.2, true]], 'then 21.2, before any other band');
  a.reply(a.main(), a.calcs(a.main())[0]); await run; await flush();
  assert.equal(a.S.last.f, 21.2); assert.equal(a.S.bandRes.rows[3], a.S.last, 'the selected result fills its band');
  assert.deepEqual(plain(a.calcs(a.main()).map(m => m.f)), [14.2], 'the run goes on without 21.2');
  // 14.2 is being solved: choosing it waits for that job
  const b142 = a.calcs(a.main())[0];
  assert.equal(b142.f, 14.2);
  a.S.calcFreq = 14.2;
  run = a.ctx.calculate(); await flush();
  assert.equal(a.calcs(a.main()).length, 1, 'no second solve of 14.2');
  a.reply(a.main(), b142); await run; await flush();
  assert.equal(a.S.last, a.S.bandRes.rows[2]);
  assert.match(a.S.status[1], /from the band results/);
  assert.equal(a.S.bandRes.running, false);
  const total = a.main().sent.filter(m => m.kind === 'calc').map(m => m.f);
  assert.deepEqual(total.slice().sort((x, y) => x - y), [3.6, 7.1, 14.2, 21.2], 'each frequency solved once');
});

/* ---------- 6. quiet cancellation ---------- */
test('a model edit stops the band run at once: workers busy only with it are stopped, idle ones kept, nothing late is shown', async () => {
  const a = app({ bands: [3.6, 7.1, 14.2, 21.2, 28.5], calcFreq: 3.6, cores: 32 });
  await solved(a);
  const [w1, w2, w3, w4] = a.workers.slice(1);
  a.reply(w4, a.calcs(w4)[0]); await flush();          // w4 done, idle
  a.reply(w1, a.calcs(w1)[0]); await flush();          // w1 done, idle
  a.S.model.v = 2; a.ctx.changed();
  assert.equal(a.S.bandRes, null);
  assert.deepEqual([w1, w2, w3, w4].map(w => w.dead), [false, true, true, false], 'only the busy band workers are stopped');
  assert.match(a.$('#bandRes').innerHTML, /Not calculated for the current model yet/);
  assert.notEqual(a.S.status[0], 'err');
  await flush();
  assert.equal(a.S.bandRes, null, 'their rejected jobs leave no trace');
  // the next model's run reuses the idle two before making new ones
  await solved(a);
  assert.equal(a.workers.length, 7, 'two idle reused, two new');
  assert.ok(a.calcs(w1).length && a.calcs(w4).length);
  for (const w of a.workers) if (!w.dead) for (const m of a.calcs(w)) a.reply(w, m);
  await flush();
  assert.deepEqual(plain(a.S.bandRes.rows.map(r => r.f)), [3.6, 7.1, 14.2, 21.2, 28.5]);
  assert.equal(a.S.bandRes.key, JSON.stringify({ v: 2 }));
});

test('a calculation for another frequency or model replaces the running one at once and quietly', async () => {
  const a = app({ bands: [], calcFreq: 7.1, cores: 32 });
  const first = a.ctx.calculate(), w0 = a.main(), m0 = a.calcs(w0)[0];
  a.S.calcFreq = 14.2;
  const second = a.ctx.calculate(), w1 = a.main();
  assert.ok(w0.dead && w1 !== w0, 'the worker that only had the replaced solve is replaced');
  assert.deepEqual(plain(a.calcs(w1).map(m => m.f)), [14.2], 'the new solve starts at once');
  await first; await flush();
  assert.equal(a.S.status[1], 'Solving…', 'no error and no result from the replaced calculation');
  w0.onmessage({ data: { id: m0.id, progress: { stage: 'z', f: 7.1 } } });
  assert.equal(a.S.last, undefined, 'a late message of the replaced worker is ignored');
  // three quick model edits: each replaces the last
  for (const v of [2, 3, 4]) { a.S.model.v = v; a.ctx.calculate(); }
  const live = a.main(), open = a.calcs(live);
  assert.equal(open.length, 1); assert.deepEqual(plain(open[0].model), { v: 4 });
  a.reply(live, open[0]); await second; await flush(); await flush();
  assert.deepEqual(plain(a.S.history.map(r => r.f)), [14.2]);
  assert.equal(a.S.status[0], 'ok'); assert.equal(a.S.calcBusy, false);
  assert.equal(a.workers.filter(w => !w.dead).length, 1, 'one page worker, no leftovers');
  // the same request again while one runs is queued, as before
  const again = a.ctx.calculate(), w = a.main(); a.ctx.calculate();
  assert.equal(a.main(), w); assert.equal(a.S.calcAgain, 'full');
  a.reply(w, a.calcs(w)[0]); await again; await flush();
});

test('only owned work is stopped: the cuts of the result on show, a resonance search and jobs on other workers are kept', async () => {
  const a = app({ bands: [], calcFreq: 7.1, cores: 32, tab: 'pattern' });
  const first = a.ctx.calculate(); const w0 = a.main(); a.reply(w0, a.calcs(w0)[0]); await first; await flush();
  // the cuts of the result on show are on their way when the next calculation starts
  const r = a.S.last; r.cutAz = undefined;
  assert.equal(w0.open().filter(m => m.kind === 'detail').length, 0);
  a.ctx.ensureDetail(r);
  assert.equal(w0.open().filter(m => m.kind === 'detail').length, 1);
  a.S.calcFreq = 14.2; const next = a.ctx.calculate();
  assert.equal(a.main(), w0, 'kept: the cuts for the result on show are still wanted');
  assert.equal(w0.dead, false);
  // (the final review) the next calculation is not queued behind them: it goes when they are in
  assert.deepEqual(a.calcs(w0), [], 'nothing queued behind the cuts');
  sampled(w0, w0.open().find(m => m.kind === 'detail')); await flush();
  assert.ok(r.cutAz, 'the cuts came');
  a.reply(w0, a.calcs(w0)[0]); await next; await flush();
  // a resonance search on the page worker
  const res = a.ctx.job({ kind: 'res', model: { v: 1 }, f: 7 });
  a.S.calcFreq = 3.6; const third = a.ctx.calculate(); a.S.calcFreq = 3.7; const fourth = a.ctx.calculate();
  assert.equal(a.main(), w0); assert.equal(w0.dead, false, 'a resonance search is not replaced work');
  // (the final review) nothing queued behind it either: the latest calculation goes when it is done
  assert.deepEqual(a.calcs(w0), [], 'nothing queued behind the resonance search');
  const q = w0.open().find(m => m.kind === 'res');
  w0.answered.add(q.id); w0.onmessage({ data: { id: q.id, ok: true, data: { f: 7, X: 0 } } });
  assert.deepEqual(plain(await res), { f: 7, X: 0 }); await flush();
  assert.deepEqual(plain(a.calcs(w0).map(m => m.f)), [3.7], 'then the latest calculation, alone');
  a.reply(w0, a.calcs(w0)[0]); await third; await fourth; await flush();
  assert.equal(a.S.last.f, 3.7); assert.equal(a.S.status[0], 'ok');
  // retire settles the jobs of that worker only (another worker, the optimizer's for instance, keeps its own)
  const [x, y] = [0, 1].map(() => { const w = new (a.ctx.Worker)('blob:engine'); w.onmessage = vm.runInContext('onWorkerMsg', a.ctx); return w; });
  const onX = a.ctx.job({ kind: 'opt', model: {}, vars: [], goals: {}, freqs: [], maxEval: 1 }, null, x);
  const onY = a.ctx.job({ kind: 'detail', ref: 1, model: {}, f: 1, want: {} }, null, y);
  let settled = false; onX.then(() => (settled = true), () => (settled = true));
  a.ctx.retire(y, new Error('gone')); await assert.rejects(onY, /gone/); await flush();
  assert.equal(y.dead, true); assert.equal(x.dead, false);
  assert.equal(settled, false, 'a job on another worker is untouched');
});

/* ---------- 7. a band that cannot be solved ---------- */
test('a band that cannot be solved shows why; the other bands and the status of the selected result stay', async () => {
  const a = app({ bands: [3.6, 7.1, 14.2, 28.5], calcFreq: 3.6, cores: 32 });
  await solved(a);
  const w285 = a.workers.slice(1).find(w => a.calcs(w).some(m => m.f === 28.5));
  a.fail(w285, a.calcs(w285)[0], TOO_LARGE); await flush();
  for (const w of a.workers.slice(1)) for (const m of a.calcs(w)) a.reply(w, m);
  await flush();
  const b = a.strip();
  assert.deepEqual(b.map(x => x.text.split(' · ').slice(0, 2).join(' · ').replace(/ \d.*$/, '')), ['3.6 MHz · SWR', '7.1 MHz · SWR', '14.2 MHz · SWR', '28.5 MHz · –']);
  assert.equal(b[3].title, '28.5 MHz: ' + TOO_LARGE + ' That band was not calculated. Use 28.5 MHz as the calculation frequency');
  assert.equal(a.S.status[0], 'ok', 'the selected result is still calculated');
  assert.deepEqual(a.warn.map(li => li.textContent), ['28.5 MHz: ' + TOO_LARGE + ' That band was not calculated.']);
  assert.deepEqual(plain(a.S.bandRes.notDone), ['28.5 MHz: ' + TOO_LARGE + ' That band was not calculated.']);
  assert.equal(a.S.bandRes.running, false);
  // choosing that band is the same refusal, with the engine's words in the status
  a.S.calcFreq = 28.5;
  const run = a.ctx.calculate(); a.fail(a.main(), a.calcs(a.main())[0], TOO_LARGE); await run;
  assert.deepEqual(plain(a.S.status), ['err', TOO_LARGE]);
  assert.deepEqual(a.strip().slice(0, 3).map(x => /SWR/.test(x.text)), [true, true, true], 'the other bands are not blanked');
});

/* ---------- 8. failures ---------- */
test('a band worker that fails hands its band to the page worker; no band worker is made after that', async () => {
  const a = app({ bands: [3.6, 7.1, 14.2, 21.2], calcFreq: 3.6, cores: 32 });
  await solved(a);
  const bad = a.workers.find(w => a.calcs(w).some(m => m.f === 14.2));
  bad.onerror(new Event('error')); await flush();
  assert.equal(bad.dead, true);
  assert.deepEqual(plain(a.calcs(a.main()).map(m => m.f)), [14.2], 'its band, once more, on the page worker');
  for (const w of a.workers) if (!w.dead) for (const m of a.calcs(w)) a.reply(w, m);
  await flush();
  assert.deepEqual(plain(a.S.bandRes.rows.map(r => r.f)), [3.6, 7.1, 14.2, 21.2]);
  assert.equal(a.S.status[0], 'ok');
  assert.equal(a.pool().failed, true);
  const made = a.workers.length;
  a.S.model.v = 2; a.ctx.changed(); await solved(a);
  assert.equal(a.workers.length, made, 'the next run uses the page worker only');
  assert.equal(a.calcs(a.main()).length, 1);
});

test('a band worker that cannot be made: the bands go to the page worker, and the results are the same', async () => {
  const a = app({ bands: [3.6, 7.1, 14.2], calcFreq: 3.6, cores: 32, refuse: n => n >= 1 });
  await solved(a);
  assert.equal(a.workers.length, 1); assert.equal(a.pool().failed, true);
  for (let n = 0; n < 2; n++) { a.reply(a.main(), a.calcs(a.main())[0]); await flush(); }
  assert.deepEqual(plain(a.S.bandRes.rows.map(r => r.f)), [3.6, 7.1, 14.2]);
});

test('the page worker failing under the selected calculation: the same solve once more on the page itself', async () => {
  const a = app({ bands: [3.6, 7.1], calcFreq: 3.6, cores: 32 });
  const run = a.ctx.calculate(), w0 = a.main();
  w0.onerror(new Event('error'));
  await run; await flush();
  assert.equal(a.main(), null, 'no page worker any more');
  assert.equal(a.S.last.page, true, 'solved on the page'); assert.equal(a.S.status[0], 'ok');
  for (let n = 0; n < 3; n++) await flush();
  assert.ok(a.S.bandRes, 'the bands still come');
});

test('a worker that cannot start at all: every solve on the page, as before', async () => {
  const a = app({ bands: [3.6, 7.1], calcFreq: 3.6, cores: 32 });
  vm.runInContext('worker = null; workerUrl = null;', a.ctx);
  const run = a.ctx.calculate(); await run; await flush(); await flush();
  assert.equal(a.S.last.page, true); assert.equal(a.workers.length, 1, 'only the one made before');
  for (let n = 0; n < 3; n++) await flush();
  assert.deepEqual(plain(a.S.bandRes.rows.map(r => r.f)), [3.6, 7.1]);
});

/* ---------- 9. where the cuts and the grid come from ---------- */
test('the cuts and grid are asked from the worker that kept the solve; any other worker gets a new id', async () => {
  const a = app({ bands: [3.6, 7.1, 14.2], calcFreq: 3.6, cores: 32, tab: 'calc' });
  await solved(a);
  const [wa, wb] = a.workers.slice(1);
  for (const w of [wa, wb]) a.reply(w, a.calcs(w)[0]);
  await flush();
  const rowOf = w => a.S.bandRes.rows.find(r => r && r.ref === w.sent[0].id);
  // shown later, its parts come from the worker that solved it: the same id, no second solve there
  a.S.tab = 'pattern'; a.S.calcFreq = rowOf(wa).f; await a.ctx.calculate(); await flush();
  const ra = a.S.last;
  assert.equal(ra, rowOf(wa)); a.ctx.ensureDetail(ra);
  const d = wa.open().find(m => m.kind === 'detail');
  assert.ok(d, 'asked from its own worker'); assert.equal(d.ref, ra.ref);
  assert.equal(a.main().open().filter(m => m.kind === 'detail').length, 0);
  // the worker of the other band went away: the page worker solves it once more under a new id and keeps it
  const rb = rowOf(wb);
  wb.onerror(new Event('error'));
  a.S.calcFreq = rb.f; await a.ctx.calculate(); await flush();
  assert.equal(a.S.last, rb); a.ctx.ensureDetail(rb);
  const d2 = a.main().open().find(m => m.kind === 'detail');
  assert.ok(d2, 'asked from the page worker');
  assert.notEqual(d2.ref, rb.ref, 'never an id another worker gave out'); assert.ok(d2.ref > rb.ref);
  a.main().answered.add(d2.id);
  a.main().onmessage({ data: { id: d2.id, ok: true, data: { ref: d2.ref, resolved: true, cutAz: [[0]], cutEl: [[0]], grid: { els: [] } } } });
  await flush();
  assert.equal(rb.ref, d2.ref, 'the page worker keeps it now'); assert.equal(rb.resolved, 1);
  assert.equal(vm.runInContext('LANES', a.ctx).solvedBy(rb), a.main());
});

/* ---------- 10. idle workers ---------- */
test('idle band workers are closed a minute after the last run, except those holding the bands on show', async () => {
  const a = app({ bands: [3.6, 7.1, 14.2], calcFreq: 3.6, cores: 32 });
  await solved(a);
  for (const w of a.workers.slice(1)) a.reply(w, a.calcs(w)[0]);
  await flush();
  a.tick(60000);
  assert.deepEqual(a.workers.map(w => w.dead), [false, false, false], 'they keep the solves of the bands on show');
  a.S.model.v = 2; a.ctx.changed();
  a.tick(60000);
  assert.deepEqual(a.workers.map(w => w.dead), [false, true, true], 'closed once their bands are gone; the page worker stays');
  assert.equal(a.pool().idle.length, 0);
});

/* ---------- 11. auto-rotate ---------- */
test('auto-rotate waits while the full app calculates the selected result or its bands, not in the embed', async () => {
  const a = app({ bands: [3.6, 7.1], calcFreq: 3.6, cores: 32 });
  assert.equal(a.calculating(), false);
  const run = a.ctx.calculate();
  assert.equal(a.calculating(), true, 'while solving');
  a.reply(a.main(), a.calcs(a.main())[0]); await run; await flush();
  assert.equal(a.calculating(), true, 'while the bands come');
  const w = a.workers[1]; a.reply(w, a.calcs(w)[0]); await flush();
  assert.equal(a.calculating(), false, 'and turns again after');
  const e = app({ bands: [3.6, 7.1], calcFreq: 3.6, embed: true });
  e.ctx.calculate();
  assert.equal(e.calculating(), false, 'the embed keeps turning');
  const spin = section('(function edSpin() {', '/* ---------------- polar plots');
  assert.match(spin, /const busy = \(\) => ED\.mode === 'draw' \|\| ED\.start \|\| ED\.drag \|\| typing\(\) \|\| performance\.now\(\) - lastAct < IDLE \|\| calculating\(\);/);
  assert.match(spin, /cb\.checked = saved === null \? !reduce : saved === '1';/, 'the switch and reduced motion as before');
  assert.doesNotMatch(spin, /cb\.checked = (?!saved)/, 'the pause never changes the switch');
});

/* ---------- 12. the embed ---------- */
test('the embed: one worker, no band jobs, no pool', async () => {
  const a = app({ bands: [3.6, 7.1, 14.2], calcFreq: 3.6, cores: 32, embed: true });
  const run = a.ctx.calculate(); a.reply(a.main(), a.calcs(a.main())[0]); await run; await flush();
  assert.equal(a.workers.length, 1); assert.equal(a.main().sent.length, 1); assert.equal(a.S.bandRes, undefined);
});

/* ---------- 13. what the MCP server loads ---------- */
test('the MCP server loads the same page sections as before, and none of the browser-only worker code', () => {
  const loader = fs.readFileSync(path.join(__dirname, '..', 'mcp', 'src', 'app.js'), 'utf8');
  const marks = ['const NF_MODES', '/* ---------------- worker', 'const WORKER_SRC = `', '`;\nlet worker', '// G3TXQ dimension table', "$('#exampleSel').onchange", 'function maaFile()', 'function downloadMaa'];
  for (const m of marks) assert.ok(loader.includes(JSON.stringify(m).slice(1, -1).replace(/\\n/g, '\\n')) || loader.includes(m.replace('\n', '\\n')), 'the loader still names ' + JSON.stringify(m));
  const at = marks.map(m => html.indexOf(m));
  assert.ok(at.every(i => i >= 0), 'every marker is in index.html');
  assert.ok(at[0] < at[1] && at[2] < at[3] && at[4] < at[5] && at[6] < at[7]);
  const served = section('const NF_MODES', '/* ---------------- worker') + section('const WORKER_SRC = `', '`;\nlet worker') +
    section('// G3TXQ dimension table', "$('#exampleSel').onchange") + section('function maaFile()', 'function downloadMaa');
  for (const word of ['hardwareConcurrency', 'deviceMemory', 'POOL', 'bandPoolSize', 'workers', 'bandLane', 'retire', 'freeMain', 'SOLVED_BY', 'calcToken', '\\.terminate\\('])
    assert.doesNotMatch(served, new RegExp(word), word + ' stays out of the server');
  // the pool lives between the worker source and job(), where no loader looks
  const poolAt = html.indexOf('const POOL = '), jobAt = html.indexOf('function job(msg');
  assert.ok(html.indexOf('`;\nlet worker') < poolAt && poolAt < jobAt);
  assert.equal(html.match(/hardwareConcurrency/g).length, 2, 'the band pool and the sweep');
});

/* ---------- 14. the independent review: regressions ---------- */
const EDIT = ['stale', 'Press Calculate to update the results.'];
// what the Calculation frequency field does on each keystroke (#cFreq oninput), and a band button with Auto-calculate off
const typeFreq = (a, f) => { a.S.calcFreq = f; a.ctx.changed(false, false); };
const clickBand = (a, f) => { a.S.calcFreq = f; a.ctx.changed(true, false); return a.ctx.calculate(); };
// the far field of the result on show (the Far field tab), asked from the worker that solved it; its answer; what the
// page worker has on it, in order: [kind, f, early]
const farField = a => { a.S.tab = 'pattern'; a.ctx.ensureDetail(a.S.last); return a.main().open().find(m => m.kind === 'detail'); };
const sampled = (w, d) => { w.answered.add(d.id); w.onmessage({ data: { id: d.id, ok: true, data: { ref: d.ref, cutAz: [[0]], cutEl: [[0]], grid: { els: [] } } } }); };
const onPage = a => plain(a.main().open().map(m => [m.kind, m.f, !!m.early]));
// a wire from (0, 0, 1) to (0, 5, 1)
const W0 = () => ({ x1: '0', y1: '0', z1: '1', x2: '0', y2: '5', z2: '1' });
// the page's own dragMove (and its geometry helpers) on a stand-in 3D view seen from above: a point on the screen is
// that point of the work plane. The grid is on, with the given step. grab() takes wire 1 at its first end, as
// selectDown does; move(x, y) is a pointer move there.
function dragger(a, step) {
  vm.runInContext(section('const PLANES = ', 'function camera(') + section('function setEnd(w, k, p) {', 'function endGroup(p)') +
    section('function dragMove(sx, sy) {', 'function dragEnd()'), a.ctx);
  Object.assign(a.ctx, { planeHit: (sx, sy, off) => [sx, sy, off], hitEnd: () => null, gridSnap: p => p });
  a.$('#edSnap').checked = true;
  vm.runInContext('ED.step = ' + step, a.ctx);
  return {
    grab: () => vm.runInContext(`(() => { const w = S.model.wires[0], A = [+w.x1, +w.y1, +w.z1], B = [+w.x2, +w.y2, +w.z2];
      ED.drag = { kind: 'wire', snap: JSON.stringify({ w: S.model.wires }), groups: [[A, [[0, 0]]], [B, [[0, 1]]]], grab: planeHit(A[0], A[1], A[2]), off: A[2], moved: true }; })()`, a.ctx),
    move: (sx, sy) => vm.runInContext(`dragMove(${sx}, ${sy})`, a.ctx)
  };
}

test('review 1: typing another frequency with Auto-calculate off drops the running calculation at once; nothing of it is shown', async () => {
  const a = app({ bands: [], calcFreq: 7.1 });
  const run = a.ctx.calculate(), w0 = a.main(), m0 = a.calcs(w0)[0];
  typeFreq(a, 14.2);
  if (!w0.dead) a.reply(w0, m0);   // the old answer, if its worker was still there
  await run; await flush();
  assert.equal(a.S.last, undefined, 'the 7.1 MHz result is not shown with 14.2 MHz in the field');
  assert.equal(a.S.history.length, 0, 'nor listed');
  assert.deepEqual(plain(a.S.status), EDIT);
  assert.ok(w0.dead, 'its worker was freed when the frequency was typed');
  assert.equal(a.S.calcBusy, false);
  const next = a.ctx.calculate(), w1 = a.main();
  assert.deepEqual(plain(a.calcs(w1).map(m => m.f)), [14.2], 'Calculate then solves 14.2 at once');
  a.reply(w1, a.calcs(w1)[0]); await next; await flush();
  assert.equal(a.S.last.f, 14.2); assert.equal(a.S.status[0], 'ok');
});

test('review 1: with Auto-calculate on, the running calculation is dropped when the frequency is typed, not after the pause', async () => {
  const a = app({ bands: [], calcFreq: 7.1 });
  a.$('#autoCalc').checked = true;
  const run = a.ctx.calculate(), w0 = a.main(), m0 = a.calcs(w0)[0];
  typeFreq(a, 14.2);
  if (!w0.dead) a.reply(w0, m0);   // answered inside the 350 ms pause
  await run; await flush();
  assert.equal(a.S.last, undefined); assert.equal(a.S.history.length, 0);
  assert.deepEqual(plain(a.S.status), EDIT);
  a.tick(350);
  const w1 = a.main();
  assert.deepEqual(plain(a.calcs(w1).map(m => m.f)), [14.2]);
  a.reply(w1, a.calcs(w1)[0]); await flush(); await flush();
  assert.deepEqual(plain(a.S.history.map(r => r.f)), [14.2]); assert.equal(a.S.status[0], 'ok');
});

test('review 1: an edit while a calculation runs: its late failure does not replace the edit status', async () => {
  for (const edit of [a => typeFreq(a, 14.2), a => { a.S.model.v = 2; a.ctx.changed(); }]) {
    const a = app({ bands: [], calcFreq: 7.1 });
    const run = a.ctx.calculate(), w0 = a.main(), m0 = a.calcs(w0)[0];
    edit(a);
    if (!w0.dead) a.fail(w0, m0, TOO_LARGE);
    await run; await flush();
    assert.deepEqual(plain(a.S.status), EDIT);
    assert.equal(a.S.last, undefined);
  }
});

for (const o of [{ cores: 32 }, { search: '?workers=1' }]) {
  test('review 2: the first move of a drag that moves a wire drops the band run at once (' + JSON.stringify(o) + '); nothing of the old geometry comes in', async () => {
    const a = app(Object.assign({ bands: [3.6, 7.1, 14.2, 21.2], calcFreq: 3.6, wires: [W0()] }, o));
    await solved(a);
    const busy = a.workers.filter(w => a.calcs(w).length), held = busy.map(w => [w, a.calcs(w)[0]]);
    assert.ok(busy.length >= 1);
    const d = dragger(a, 1); d.grab(); d.move(1.2, 0);   // one grid step
    assert.equal(a.S.model.wires[0].x1, '1');
    assert.equal(a.S.bandRes, null);
    assert.match(a.$('#bandRes').innerHTML, /Not calculated for the current model yet/);
    assert.ok(busy.every(w => w.dead), 'the workers busy with the old geometry are stopped');
    for (const [w, m] of held) if (!w.dead) a.reply(w, m);
    await flush(); await flush();
    assert.equal(a.S.bandRes, null, 'no old band shows while the drag goes on');
    assert.notEqual(a.S.status[0], 'err');
    // the live solves during the drag do not start a band run
    a.$('#autoCalc').checked = true;
    d.move(2.4, 0);
    const w = a.main(), m = a.calcs(w)[0];
    a.reply(w, m); await flush(); await flush();
    assert.equal(a.S.last.f, 3.6); assert.equal(a.S.bandRes, null);
  });
}

test('review 2: a pinch that cancels a drag that moved marks the result for a new calculation', () => {
  const pinch = section("box.addEventListener('pointerdown', e => {", 'const [sx, sy] = pos(e);', section("const box = $('#viewBox');", 'const end = e => {'));
  assert.match(pinch, /if \(ED\.drag\) \{ if \(ED\.drag\.moved\) \{ S\.model\.wires = JSON\.parse\(ED\.drag\.snap\)\.w; changed\(false, false\); \} ED\.drag = null; \}/);
});

test('review 2: a pinch after the drag moved: the dragged calculation is dropped, the result needs a calculation again', async () => {
  const a = app({ bands: [3.6, 7.1], calcFreq: 3.6, wires: [W0()] });
  await solved(a);
  a.$('#autoCalc').checked = true;
  const d = dragger(a, 1); d.grab(); d.move(1.2, 0);   // the first move: a live solve of the dragged geometry
  const w = a.main(), m = a.calcs(w)[0];
  vm.runInContext('S.model.wires = JSON.parse(ED.drag.snap).w; changed(false, false); ED.drag = null;', a.ctx);   // the pinch: the wires go back
  if (!w.dead) a.reply(w, m);
  await flush(); await flush();
  assert.deepEqual(plain(a.S.status), EDIT, 'the live result of the dragged geometry is not shown');
  a.tick(350);
  for (let n = 0; n < 3; n++) { for (const x of a.workers) if (!x.dead) for (const c of a.calcs(x)) a.reply(x, c); await flush(); await flush(); }
  assert.equal(a.S.status[0], 'ok');
  assert.deepEqual(plain(a.S.bandRes.rows.map(r => r && r.f)), [3.6, 7.1], 'the bands of the model as it is again');
});

test('review 3: band A, band B and band A again, quickly, with one worker: A is solved once and shown when that solve is in', async () => {
  const a = app({ bands: [3.6, 7.1, 14.2, 21.2, 28.5], calcFreq: 3.6, search: '?workers=1' });
  await solved(a);
  const x = a.calcs(a.main())[0];
  assert.equal(x.f, 7.1, 'the band being solved, held');
  const runs = [clickBand(a, 21.2), clickBand(a, 14.2), clickBand(a, 21.2)];
  await flush();
  assert.deepEqual(plain(a.calcs(a.main()).map(m => m.f)), [7.1], 'nothing queued behind the band being solved');
  a.reply(a.main(), x); await flush();
  assert.deepEqual(plain(a.calcs(a.main()).map(m => m.f)), [21.2], '21.2 is asked once, next');
  a.reply(a.main(), a.calcs(a.main()).find(m => m.f === 21.2)); await flush(); await flush();
  assert.equal(a.S.last.f, 21.2, 'shown as soon as its one solve is in, not behind 14.2');
  assert.equal(a.S.last.stage, 'done'); assert.equal(a.S.status[0], 'ok');
  for (let n = 0; n < 4 && a.calcs(a.main()).length; n++) { a.reply(a.main(), a.calcs(a.main())[0]); await flush(); }
  await Promise.all(runs); await flush();
  const asked = a.main().sent.filter(m => m.kind === 'calc').map(m => m.f);
  assert.deepEqual(asked.slice().sort((p, q) => p - q), [3.6, 7.1, 14.2, 21.2, 28.5], 'each frequency solved once');
  assert.equal(a.S.last.f, 21.2); assert.equal(a.S.status[0], 'ok');
  assert.deepEqual(plain(a.S.bandRes.rows.map(r => r && r.f)), [3.6, 7.1, 14.2, 21.2, 28.5]);
  assert.equal(a.S.bandRes.running, false);
});

test('review 3: the selected band on a band worker that fails is solved once more, not twice', async () => {
  const a = app({ bands: [3.6, 7.1, 14.2, 21.2], calcFreq: 3.6, cores: 32 });
  await solved(a);
  const bad = a.workers.find(w => a.calcs(w).some(m => m.f === 14.2));
  const run = clickBand(a, 14.2); await flush();
  assert.equal(a.calcs(a.main()).length, 0, 'it waits for the band job on its way');
  bad.onerror(new Event('error')); await flush(); await flush();
  const again = a.workers.filter(w => !w.dead).flatMap(w => a.calcs(w).map(m => [w, m])).filter(([, m]) => m.f === 14.2);
  assert.equal(again.length, 1, 'one more solve of 14.2');
  a.reply(again[0][0], again[0][1]); await run; await flush();
  assert.equal(a.S.last.f, 14.2); assert.equal(a.S.status[0], 'ok');
  for (const w of a.workers) if (!w.dead) for (const m of a.calcs(w)) a.reply(w, m);
  await flush();
  assert.deepEqual(plain(a.S.bandRes.rows.map(r => r.f)), [3.6, 7.1, 14.2, 21.2]);
  assert.equal(a.workers.flatMap(w => w.sent).filter(m => m.kind === 'calc' && m.f === 14.2).length, 2, 'the failed one and one retry');
});

test('review 4: a failure of the next calculation is not written into the impedance of the one it replaced', async () => {
  const a = app({ bands: [], calcFreq: 7.1 });
  const first = a.ctx.calculate(), w0 = a.main(), m0 = a.calcs(w0)[0];
  w0.onmessage({ data: { id: m0.id, progress: { stage: 'z', f: 7.1, R: 57, X: 1, swr: 1.7, N: 9, nseg: 9, warnings: [], sources: [] } } });
  const z = a.S.last;
  assert.equal(z.stage, 'z');
  a.S.calcFreq = 28.5;
  const second = a.ctx.calculate(), w1 = a.main();
  a.fail(w1, a.calcs(w1)[0], TOO_LARGE);
  await second; await first; await flush();
  assert.deepEqual(plain(a.S.status), ['err', TOO_LARGE]);
  assert.notEqual(z.detailError, TOO_LARGE, 'the error of 28.5 MHz is not the far field of 7.1 MHz');
  assert.match(String(z.detailError), /stopped when the model or frequency changed/, 'its own far field says why it will not come');
});

test('review 5: a worker lost while it samples the far field of a band: asked once more on the page worker; the plots come', async () => {
  const a = app({ bands: [3.6, 7.1, 14.2], calcFreq: 3.6, cores: 32 });
  await solved(a);
  const [wa] = a.workers.slice(1);
  for (const w of a.workers.slice(1)) a.reply(w, a.calcs(w)[0]);
  await flush();
  const ra = a.S.bandRes.rows.find(r => r && r.ref === wa.sent[0].id);
  a.S.tab = 'pattern'; await clickBand(a, ra.f); await flush();
  assert.equal(a.S.last, ra); a.ctx.ensureDetail(ra);
  const d = wa.open().find(m => m.kind === 'detail');
  assert.ok(d, 'asked from the worker that solved it');
  wa.onerror(new Event('error')); await flush(); await flush();
  assert.equal(ra.detailError, undefined, 'not given up');
  const d2 = a.main().open().find(m => m.kind === 'detail');
  assert.ok(d2, 'once more, on the page worker'); assert.notEqual(d2.ref, d.ref, 'under a new id');
  a.main().answered.add(d2.id);
  a.main().onmessage({ data: { id: d2.id, ok: true, data: { ref: d2.ref, resolved: true, cutAz: [[0]], cutEl: [[0]], grid: { els: [] } } } });
  await flush();
  assert.ok(ra.cutAz, 'the cuts came'); assert.equal(ra.detailError, undefined);
  // a second loss gives up with its reason: once, not again and again
  const rb = a.S.bandRes.rows.find(r => r && r !== ra && r.f !== 3.6);
  await clickBand(a, rb.f); await flush();
  a.ctx.ensureDetail(rb); await flush();
  const lose = () => { const w = a.workers.find(x => !x.dead && x.open().some(m => m.kind === 'detail')); w.onerror(new Event('error')); };
  lose(); await flush(); await flush();
  assert.equal(rb.detailError, undefined, 'the first loss: asked once more');
  lose(); await flush(); await flush();
  assert.match(String(rb.detailError), /worker stopped/, 'the second: given up, with the reason');
});

/* ---------- 15. the second review ---------- */
test('second review 1: a drag whose first move snaps back to where the wire was, then one grid step: the band run of the old geometry stops at that step', async () => {
  for (const o of [{ cores: 32 }, { search: '?workers=1' }]) {
    const a = app(Object.assign({ bands: [3.6, 7.1, 14.2], calcFreq: 3.6, wires: [W0()] }, o));   // Recalculate on every edit off
    const d = dragger(a, 1);
    const run = a.ctx.calculate(), m = a.calcs(a.main())[0];   // a full calculation of the geometry as it is
    d.grab(); d.move(0.3, 0);   // rounds to no move on a 1 m grid
    assert.equal(a.S.model.wires[0].x1, '0');
    assert.equal(a.S.calcBusy, true, 'nothing changed: the calculation goes on');
    a.reply(a.main(), m); await run; await flush();
    assert.ok(a.S.bandRes && a.S.bandRes.running, 'its band run started, for the geometry as it still is');
    const busy = a.workers.filter(w => !w.dead && a.calcs(w).length), held = busy.map(w => [w, a.calcs(w)[0]]);
    assert.ok(busy.length >= 1);
    d.move(1.2, 0);   // one grid step: the wire is at x = 1 now
    assert.equal(a.S.model.wires[0].x1, '1');
    assert.equal(a.S.bandRes, null, JSON.stringify(o) + ': the band run of the old geometry stops at this move');
    assert.match(a.$('#bandRes').innerHTML, /Not calculated for the current model yet/);
    assert.ok(busy.every(w => w.dead), 'the workers busy with it are stopped');
    for (const [w, x] of held) if (!w.dead) a.reply(w, x);
    await flush(); await flush();
    assert.equal(a.S.bandRes, null, 'nothing of the old geometry fills the strip');
    assert.deepEqual(plain(a.S.status), EDIT, 'and the result on show says it is out of date');
  }
});

test('second review 1: a move that changes the geometry while its full calculation runs drops that calculation, also after a first move that snapped back', async () => {
  const a = app({ bands: [3.6, 7.1], calcFreq: 3.6, wires: [W0()] });
  const d = dragger(a, 1);
  const run = a.ctx.calculate(), w = a.main(), m = a.calcs(w)[0];
  d.grab(); d.move(0.4, 0); d.move(-0.2, 0);   // no move yet
  assert.equal(a.S.calcBusy, true);
  d.move(0.9, 0);
  assert.equal(a.S.calcBusy, false, 'dropped at the move that changed the geometry');
  if (!w.dead) a.reply(w, m);
  await run; await flush();
  assert.equal(a.S.last, undefined, 'nothing of the old geometry is shown');
  assert.equal(a.S.bandRes, undefined);
});

test('second review 1: with Recalculate on every edit, the moves of a drag do not drop its live solves', async () => {
  const a = app({ bands: [3.6, 7.1], calcFreq: 3.6, wires: [W0()] });
  await solved(a);
  a.$('#autoCalc').checked = true;
  const d = dragger(a, 1); d.grab();
  d.move(1.2, 0);   // the band run stops; a live solve of x = 1 starts
  assert.equal(a.S.bandRes, null);
  const w = a.main(), first = a.calcs(w).filter(m => !m.early);
  assert.equal(first.length, 1);
  d.move(2.3, 0); d.move(3.4, 0);   // while it runs
  assert.ok(!w.dead, 'the live solve is not dropped by the moves');
  a.reply(w, first[0]); await flush(); await flush();
  assert.equal(a.S.last.f, 3.6);
  assert.match(a.S.status[1], /^Live while editing/);
  const next = a.calcs(a.main()).filter(m => !m.early);
  assert.equal(next.length, 1, 'then one live solve of the geometry as it is now');
  assert.equal(next[0].model.w[0].x1, a.S.model.wires[0].x1);
});

test('second review 2: bands chosen while the one worker solves another band: only the latest is solved next, nothing is queued behind it there', async () => {
  const a = app({ bands: [3.6, 7.1, 14.2, 21.2, 28.5], calcFreq: 3.6, search: '?workers=1' });
  await solved(a);
  const x = a.calcs(a.main())[0];
  assert.equal(x.f, 7.1, 'the band being solved, held');
  const runs = [clickBand(a, 14.2), clickBand(a, 21.2), clickBand(a, 28.5)];
  await flush();
  assert.deepEqual(plain(a.calcs(a.main()).map(m => m.f)), [7.1], 'nothing queued behind the band being solved');
  a.reply(a.main(), x); await flush();
  assert.deepEqual(plain(a.calcs(a.main()).map(m => m.f)), [28.5], 'the latest choice is next, alone');
  a.reply(a.main(), a.calcs(a.main())[0]); await flush(); await flush();
  assert.equal(a.S.last.f, 28.5, 'shown at the first answer after the band that was being solved');
  assert.equal(a.S.last.stage, 'done'); assert.equal(a.S.status[0], 'ok');
  for (let n = 0; n < 4 && a.calcs(a.main()).length; n++) { a.reply(a.main(), a.calcs(a.main())[0]); await flush(); }
  await Promise.all(runs); await flush();
  const asked = a.workers.flatMap(w => w.sent).filter(m => m.kind === 'calc').map(m => m.f);
  assert.deepEqual(asked.slice().sort((p, q) => p - q), [3.6, 7.1, 14.2, 21.2, 28.5], 'each frequency solved once');
  assert.equal(a.S.last.f, 28.5);
  assert.deepEqual(plain(a.S.bandRes.rows.map(r => r && r.f)), [3.6, 7.1, 14.2, 21.2, 28.5]);
  assert.equal(a.S.bandRes.running, false);
});

test('second review 2: frequencies typed and calculated while the one worker solves a band: only the latest is solved next', async () => {
  const a = app({ bands: [3.6, 7.1, 14.2], calcFreq: 3.6, search: '?workers=1' });
  await solved(a);
  const x = a.calcs(a.main())[0];
  assert.equal(x.f, 7.1);
  const runs = [];
  for (const f of [5, 6, 8]) { typeFreq(a, f); runs.push(a.ctx.calculate()); }
  await flush();
  assert.deepEqual(plain(a.calcs(a.main()).map(m => m.f)), [7.1], 'nothing queued behind the band being solved');
  a.reply(a.main(), x); await flush();
  assert.deepEqual(plain(a.calcs(a.main()).map(m => m.f)), [8], 'the frequency in the field, alone');
  a.reply(a.main(), a.calcs(a.main())[0]); await Promise.all(runs); await flush(); await flush();
  assert.equal(a.S.last.f, 8); assert.equal(a.S.status[0], 'ok');
  assert.deepEqual(plain(a.S.history.map(r => r.f)), [8, 3.6], 'the earlier choices are not listed');
  assert.deepEqual(plain(a.calcs(a.main()).map(m => m.f)), [14.2], 'then the bands carry on');
  a.reply(a.main(), a.calcs(a.main())[0]); await flush(); await flush();
  assert.deepEqual(plain(a.S.bandRes.rows.map(r => r && r.f)), [3.6, 7.1, 14.2]);
  assert.equal(a.workers.flatMap(w => w.sent).filter(m => m.kind === 'calc' && [5, 6].includes(m.f)).length, 0, 'the earlier choices were never sent');
});

test('second review 2: a model edit while a choice waits for the one worker: the choice ends quietly, nothing of it is sent', async () => {
  const a = app({ bands: [3.6, 7.1, 14.2], calcFreq: 3.6, search: '?workers=1' });
  await solved(a);
  const w0 = a.main();
  const run = clickBand(a, 14.2); await flush();   // waits for the band being solved (7.1)
  a.S.model.v = 2; a.ctx.changed();   // an edit of the numbers
  await run; await flush(); await flush();
  assert.ok(w0.dead, 'the worker busy only with the old run is stopped');
  assert.deepEqual(plain(a.S.status), EDIT);
  assert.equal(a.workers.flatMap(w => w.sent).filter(m => m.kind === 'calc' && m.f === 14.2).length, 0, 'the choice was never sent');
  const next = a.ctx.calculate();
  assert.deepEqual(plain(a.calcs(a.main()).map(m => m.f)), [14.2], 'Calculate goes at once');
  a.reply(a.main(), a.calcs(a.main())[0]); await next; await flush();
  assert.equal(a.S.last.f, 14.2); assert.equal(a.S.status[0], 'ok');
});

test('second review 2: an edit of the name only while a choice waits for the one worker: the band run starts again, the choice goes next', async () => {
  const a = app({ bands: [3.6, 7.1, 14.2], calcFreq: 3.6, search: '?workers=1' });
  await solved(a);
  const run = clickBand(a, 14.2); await flush();
  a.S.model.name = 'renamed'; a.ctx.changed();   // the numbers are the same: the choice is still current
  await flush(); await flush();
  const sent = a.calcs(a.main()).map(m => m.f);
  assert.deepEqual(plain(sent), [14.2], 'the choice is sent once the old run is stopped');
  a.reply(a.main(), a.calcs(a.main())[0]); await run; await flush(); await flush();
  assert.equal(a.S.last.f, 14.2); assert.equal(a.S.status[0], 'ok');
  for (let n = 0; n < 3 && a.calcs(a.main()).length; n++) { a.reply(a.main(), a.calcs(a.main())[0]); await flush(); await flush(); }
  assert.deepEqual(plain(a.S.bandRes.rows.map(r => r && r.f)), [3.6, 7.1, 14.2], 'the bands of the model as it is');
});

/* ---------- 16. the final review ---------- */
// eight bands, 3.6 MHz on show: four band workers solve the highest (28.5, 24.9, 21.2, 18.1); 14.2, 10.1 and 7.1 wait
const EIGHT = [3.6, 7.1, 10.1, 14.2, 18.1, 21.2, 24.9, 28.5];
async function sampling(o) {
  const a = app(Object.assign({ bands: EIGHT, calcFreq: 3.6, cores: 8 }, o));
  await solved(a);
  const w0 = a.main(), r = a.S.last, d = farField(a);
  assert.ok(d, 'the far field of 3.6 MHz is sampled on the page worker, and held');
  return { a, w0, r, d };
}
// the band workers answer until the strip is complete
async function finish(a) {
  for (let n = 0; n < 8 && a.open().length; n++) { for (const w of a.workers) if (!w.dead) for (const m of a.calcs(w)) a.reply(w, m); await flush(); await flush(); }
}

test('final review: with band workers, bands chosen while the page worker samples the far field of the result on show: it stays, only the latest choice goes, right after it', async () => {
  const { a, w0, r, d } = await sampling();
  assert.equal(a.workers.length, 5);
  assert.deepEqual(plain(a.open().map(x => x[1])), [28.5, 24.9, 21.2, 18.1]);
  const runs = [clickBand(a, 7.1), clickBand(a, 10.1), clickBand(a, 14.2)];
  await flush(); await flush();
  assert.deepEqual(onPage(a), [['detail', 3.6, false]], 'nothing queued behind the far field on the page worker');
  assert.equal(a.main(), w0); assert.equal(w0.dead, false, 'the far field of the result on show is kept');
  sampled(w0, d); await flush(); await flush();
  assert.ok(r.cutAz, 'its cuts came'); assert.equal(r.detailError, undefined);
  assert.deepEqual(onPage(a), [['calc', 14.2, true]], 'then the latest choice, alone');
  a.reply(w0, a.calcs(w0)[0]); await flush(); await flush();
  assert.equal(a.S.last.f, 14.2, 'shown at the first answer after the far field');
  assert.equal(a.S.last.stage, 'done'); assert.equal(a.S.status[0], 'ok');
  // the earlier choices went back to the queue: the band workers solve them, once
  await finish(a); await Promise.all(runs); await flush();
  const asked = a.workers.flatMap(w => w.sent).filter(m => m.kind === 'calc').map(m => m.f);
  assert.deepEqual(asked.slice().sort((p, q) => p - q), EIGHT, 'each frequency solved once');
  assert.equal(w0.sent.filter(m => m.kind === 'calc' && [7.1, 10.1].includes(m.f)).length, 0, 'the earlier choices never reached the page worker');
  assert.equal(a.S.last.f, 14.2); assert.equal(a.S.status[0], 'ok');
  assert.deepEqual(plain(a.S.bandRes.rows.map(x => x && x.f)), EIGHT);
  assert.equal(a.S.bandRes.running, false);
});

test('final review: frequencies typed and calculated while the page worker samples the far field of the result on show, no band run: only the latest goes, after it', async () => {
  const a = app({ bands: [], calcFreq: 7.1, cores: 8 });
  await solved(a);
  const w0 = a.main(), r = a.S.last, d = farField(a);
  const runs = [];
  for (const f of [5, 6, 8]) { typeFreq(a, f); runs.push(a.ctx.calculate()); }
  await flush();
  assert.deepEqual(onPage(a), [['detail', 7.1, false]], 'nothing queued behind the far field');
  sampled(w0, d); await flush(); await flush();
  assert.ok(r.cutAz);
  assert.deepEqual(onPage(a), [['calc', 8, true]], 'the frequency in the field, alone');
  a.reply(w0, a.calcs(w0)[0]); await Promise.all(runs); await flush();
  assert.equal(a.S.last.f, 8); assert.equal(a.S.status[0], 'ok');
  assert.deepEqual(plain(a.S.history.map(x => x.f)), [8, 7.1], 'the earlier ones are not listed');
  assert.equal(w0.sent.filter(m => m.kind === 'calc' && [5, 6].includes(m.f)).length, 0, 'they were never sent');
});

test('final review: one worker, bands chosen while it solves a band with the far field of the result on show behind it: no band goes ahead of the latest choice, which goes right after the far field', async () => {
  const a = app({ bands: [3.6, 7.1, 14.2, 21.2], calcFreq: 3.6, search: '?workers=1' });
  await solved(a);
  const w0 = a.main(), x = a.calcs(w0)[0], r = a.S.last, d = farField(a);
  assert.deepEqual(onPage(a), [['calc', 7.1, false], ['detail', 3.6, false]]);
  const runs = [clickBand(a, 21.2)];
  a.reply(w0, x); await flush(); await flush();
  assert.deepEqual(onPage(a), [['detail', 3.6, false]], 'the choice is not queued behind the far field');
  runs.push(clickBand(a, 14.2)); await flush(); await flush();
  assert.deepEqual(onPage(a), [['detail', 3.6, false]], 'the newer choice takes its place; no band goes ahead');
  sampled(w0, d); await flush(); await flush();
  assert.ok(r.cutAz);
  assert.deepEqual(onPage(a), [['calc', 14.2, true]], 'the latest choice, alone');
  a.reply(w0, a.calcs(w0)[0]); await flush(); await flush();
  assert.equal(a.S.last.f, 14.2); assert.equal(a.S.status[0], 'ok');
  assert.deepEqual(onPage(a), [['calc', 21.2, false]], 'then the bands go on');
  a.reply(w0, a.calcs(w0)[0]); await Promise.all(runs); await flush(); await flush();
  const asked = w0.sent.filter(m => m.kind === 'calc').map(m => m.f);
  assert.deepEqual(asked.slice().sort((p, q) => p - q), [3.6, 7.1, 14.2, 21.2], 'each frequency solved once');
  assert.deepEqual(plain(a.S.bandRes.rows.map(y => y && y.f)), [3.6, 7.1, 14.2, 21.2]);
  assert.equal(a.S.bandRes.running, false);
});

test('final review: a model edit while a choice waits behind the far field on the page worker: the choice ends quietly, never sent; the far field still comes', async () => {
  const { a, w0, r, d } = await sampling();
  const run = clickBand(a, 14.2); await flush();
  a.S.model.v = 2; a.ctx.changed(); await flush(); await flush();
  assert.deepEqual(plain(a.S.status), EDIT);
  assert.deepEqual(onPage(a), [['detail', 3.6, false]], 'the choice was never sent');
  assert.equal(w0.dead, false, 'the far field of the result on show is kept');
  sampled(w0, d); await run; await flush(); await flush();
  assert.ok(r.cutAz, 'it still comes'); assert.deepEqual(plain(a.S.status), EDIT);
  const next = a.ctx.calculate();
  assert.deepEqual(onPage(a), [['calc', 14.2, true]], 'Calculate goes at once');
  a.reply(w0, a.calcs(w0)[0]); await next; await flush();
  assert.equal(a.S.last.f, 14.2); assert.equal(a.S.status[0], 'ok');
  assert.equal(a.workers.flatMap(w => w.sent).filter(m => m.kind === 'calc' && m.f === 14.2).length, 1, 'solved once, for the model as it is');
});

test('final review: the far field on the page worker fails while a choice waits behind it: that failure stays with its own result, the choice goes at once', async () => {
  const { a, w0, r, d } = await sampling();
  const run = clickBand(a, 14.2); await flush();
  a.fail(w0, d, 'Sampling failed in the test.'); await flush(); await flush();
  assert.equal(r.detailError, 'Sampling failed in the test.', 'its own failure');
  assert.deepEqual(onPage(a), [['calc', 14.2, true]], 'the choice goes at once');
  a.reply(w0, a.calcs(w0)[0]); await run; await flush();
  assert.equal(a.S.last.f, 14.2); assert.equal(a.S.status[0], 'ok'); assert.equal(a.S.last.detailError, undefined);
  await finish(a);
  assert.deepEqual(plain(a.S.bandRes.rows.map(x => x && x.f)), EIGHT);
});

test('final review: the page worker lost while a choice waits behind its far field: the far field is asked once more on the page, the choice goes there; nothing waits for ever', async () => {
  const { a, w0, r } = await sampling();
  const run = clickBand(a, 14.2); await flush();
  w0.onerror(new Event('error')); await flush(); await flush(); await flush();
  assert.equal(a.main(), null, 'the page carries on without its own worker');
  await run; await flush(); await flush();
  assert.equal(a.S.last.f, 14.2, 'the choice came, solved on the page itself'); assert.equal(a.S.last.page, true);
  assert.equal(a.S.status[0], 'ok');
  assert.equal(r.resolved, 1, 'and the far field of 3.6 MHz, solved once more on the page'); assert.ok(r.cutAz); assert.equal(r.detailError, undefined);
  await finish(a);
  assert.deepEqual(plain(a.S.bandRes.rows.map(x => x && x.f)), EIGHT);
  assert.equal(a.workers.flatMap(w => w.sent).filter(m => m.kind === 'calc' && m.f === 14.2).length, 0, 'never sent to a worker');
});
