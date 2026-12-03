// Browser performance release in a real headless Chromium, with the real engine and large models: DX Commander Classic
// (7 bands) and Nebula 18 m (80–17 m) from the Examples menu, and a synthetic 75-wire vertical with 64 radials over
// real ground ("S75", a stand-in of that size class, not a user's file). A script placed in every page before its own
// code counts the workers the page makes and stops, and notes what passes through them; nothing else of the page is
// reached from outside. The interleavings themselves are pinned down in tests/browser-performance.test.js.
// Run from the repository root:  node --test tests/   (skips without Chromium; see tests/chromium.js)
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { launch, skip } = require('./chromium.js');
['engine.js', 'feednet.js', 'share.js'].forEach(f => require(path.join(__dirname, '..', f)));
const { SWShare } = globalThis;

const options = { skip: skip(), timeout: 300000 };
let browser;
test.before(async () => { if (!skip()) browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });

const CLASSIC = 'DX Commander Classic, 40–10 m', NEBULA = 'DX Commander Nebula 18 m, 80–17 m';
// what every page gets before its own script: the workers it makes (__sw.made), stops (ended), the messages it sends
// them (sent) and the results it gets back (got), the band jobs on their way at once (peak), the 3D view's redraws
// (draws), and every change of the status pill and of the band strip (log)
const SPY = `(() => {
  const T = () => performance.now();
  const R = window.__sw = { made: 0, ended: 0, alive: 0, sent: [], got: [], open: new Map(), peak: 0, draws: [], log: [] };
  R.mark = () => { R.sent = []; R.got = []; R.peak = R.open.size; R.draws = []; R.log = []; R.made0 = R.made; R.ended0 = R.ended; R.t0 = T(); return true; };
  R.mark();
  const Real = window.Worker;
  if (window.__swNoWorker) { window.Worker = undefined; }
  else if (Real) {
    window.Worker = function (url, opts) {
      const n = R.made;
      if (window.__swRefuseFrom != null && n >= window.__swRefuseFrom) throw new DOMException('Refused by the test', 'SecurityError');
      R.made++;
      const w = new Real(url, opts), post = w.postMessage.bind(w), stop = w.terminate.bind(w);
      R.alive = Math.max(R.alive, R.made - R.ended);
      w.postMessage = (m, t) => {
        R.sent.push({ n, t: T(), id: m && m.id, kind: m && m.kind, f: m && m.f, early: !!(m && m.early) });
        if (m && m.kind === 'calc' && !m.early) { R.open.set(m.id, n); R.peak = Math.max(R.peak, R.open.size); }
        const c = window.__swCrash;
        if (c && m && m.kind === 'calc' && !m.early && n === c.worker) {
          window.__swCrash = null;
          setTimeout(() => { stop(); R.open.delete(m.id); R.crashed = n; if (w.onerror) w.onerror(new ErrorEvent('error', { message: 'Stopped by the test' })); }, 30);
        }
        return post(m, t);
      };
      w.addEventListener('message', e => {
        const d = e.data || {}; if (d.progress !== undefined) return;
        R.open.delete(d.id);
        const r = d.data || {};
        R.got.push({ n, t: T(), id: d.id, ok: !!d.ok, error: d.error || null, f: r.f, R: r.R, X: r.X, swr: r.swr, gain: r.gain, fb: r.fb, N: r.N, stage: r.stage });
      });
      w.terminate = () => { R.ended++; for (const [id, k] of R.open) if (k === n) R.open.delete(id); return stop(); };
      return w;
    };
    window.Worker.prototype = Real.prototype;
  }
  const clear = CanvasRenderingContext2D.prototype.clearRect;
  CanvasRenderingContext2D.prototype.clearRect = function (...a) { if (this.canvas && this.canvas.id === 'view3d') R.draws.push(T()); return clear.apply(this, a); };
  document.addEventListener('DOMContentLoaded', () => {
    const note = () => { const p = document.querySelector('#status .pill'), b = document.querySelector('#bandRes');
      R.log.push({ t: T(), pill: p ? p.className : '', busy: !!(b && b.querySelector('[aria-busy="true"]')), bands: b ? [...b.querySelectorAll('[data-band]')].map(x => x.textContent) : [] }); };
    const o = new MutationObserver(note);
    o.observe(document.querySelector('#status'), { childList: true, subtree: true, attributes: true });
    o.observe(document.querySelector('#bandRes'), { childList: true, subtree: true, attributes: true });
  });
})();`;
const preload = (before = '') => async send => { await send('Page.addScriptToEvaluateOnNewDocument', { source: before + '\n' + SPY }); };
const both = (...fs) => async send => { for (const f of fs) await f(send); };
const cores = n => send => send('Emulation.setHardwareConcurrencyOverride', { hardwareConcurrency: n });
const memory = gb => "Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => " + gb + ", configurable: true });";
// a capable desktop whatever machine runs the tests (eight cores, 8 GB): room for four band workers, so the pool's own
// behaviour is what these tests see, also on a two-core runner where the page would rightly use one worker
const CAPABLE = (before = '') => both(cores(8), preload(memory(8) + '\n' + before));

const BANDS = `[...document.querySelectorAll('#bandRes [data-band]')].map(b => b.textContent)`;
// the strip is complete: the status is "Calculated", no band on its way, every band solved or marked "–"
const DONE = `(() => { const b = ${BANDS}, p = document.querySelector('#status .pill');
  return !!p && /ok/.test(p.className) && b.length > 0 && !document.querySelector('#bandRes [aria-busy="true"]') && b.every(t => /SWR/.test(t) || / · –$/.test(t)); })()`;
const named = name => `document.querySelector('#mName').value === ${JSON.stringify(name)}`;
const choose = name => `(() => { const s = document.querySelector('#exampleSel'); const o = [...s.options].find(o => o.textContent === ${JSON.stringify(name)});
  s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`;
const record = `(() => { const R = window.__sw; return { made: R.made - R.made0, ended: R.ended - R.ended0, total: R.made, alive: R.alive, peak: R.peak, sent: R.sent, got: R.got, log: R.log, draws: R.draws, t0: R.t0, crashed: R.crashed ?? null }; })()`;
const link = async (model, f) => { const url = await SWShare.encode({ model, calcFreq: f, view: {} }); return url.slice(url.indexOf('#')); };
// S75: 11 stacked 1 m wires from 0.05 m (fed at the base) and 64 radials of 10 m at 0.05 m, real ground, explicit junctions
const W = (x1, y1, z1, x2, y2, z2) => ({ x1: String(x1), y1: String(y1), z1: String(z1), x2: String(x2), y2: String(y2), z2: String(z2), r: '1', seg: '-1' });
const S75 = bands => ({ name: 'S75 synthetic 64-radial vertical', freq: bands[0], bands, material: 1, z0: 50, junctions: 'explicit', loads: [], tls: [],
  wires: [...Array.from({ length: 11 }, (_, i) => W(0, 0, (0.05 + i).toFixed(2), 0, 0, (1.05 + i).toFixed(2))),
    ...Array.from({ length: 64 }, (_, i) => { const a = 2 * Math.PI * i / 64; return W(0, 0, 0.05, (10 * Math.cos(a)).toFixed(6), (10 * Math.sin(a)).toFixed(6), 0.05); })],
  sources: [{ pos: 'w1b', phase: 0, mag: 1 }], ground: { type: 2, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' } });
const TOO_LARGE = 'Model too large (3000 unknowns, maximum 2500), even with long passive wires cut into λ/10 segments. Reduce segment density.';

// open the app, let the default model finish, then choose an example and wait for all its bands
async function opened(o, name) {
  const p = await browser.page(Object.assign({ width: 1440, height: 900, fresh: true }, o));
  await p.until(DONE, 120000);
  if (name) { await p.evaluate('window.__sw.mark()'); await p.evaluate(choose(name)); await p.until(`${named(name)} && ${DONE}`, 180000); }
  return p;
}
// the final figures per frequency the workers gave back
const figures = rec => { const m = {}; for (const g of rec.got) if (g.ok && g.stage === 'done') m[g.f] = [g.R, g.X, g.swr, g.gain, g.fb, g.N]; return m; };

test('DX Commander Classic: the band pool gives exactly the numbers of one worker, bounded, after the selected result, progressively and in order', options, async () => {
  const runs = {};
  for (const url of ['', '?workers=1']) {
    const p = await opened({ url, setup: CAPABLE() }, CLASSIC);
    try { runs[url || 'pool'] = { rec: await p.evaluate(record), bands: await p.evaluate(BANDS), sel: await p.evaluate(`document.querySelector('#bandRes .on').dataset.band`) }; }
    finally { await p.close(); }
  }
  const pool = runs.pool, one = runs['?workers=1'];
  // the same engine in the same browser: the same figures to the last bit, the same strip
  assert.deepEqual(figures(pool.rec), figures(one.rec));
  assert.equal(Object.keys(figures(pool.rec)).length, 7, 'seven bands');
  assert.deepEqual(pool.bands, one.bands);
  assert.equal(pool.sel, one.sel);
  // one worker: one page worker for everything, one band at a time
  assert.equal(one.rec.total, 1); assert.equal(one.rec.peak, 1);
  // the pool: at most four band jobs at once on eight cores, at most four band workers ever (they are reused)
  assert.ok(pool.rec.peak >= 2 && pool.rec.peak <= 4, 'band jobs at once: ' + pool.rec.peak);
  assert.ok(pool.rec.total <= 5, 'workers made: ' + pool.rec.total);
  for (const r of [pool.rec, one.rec]) {
    // the selected frequency first: no band job is sent before its result is back
    const main = r.sent.find(s => s.kind === 'calc' && s.early), done = r.got.find(g => g.id === main.id);
    const firstBand = Math.min(...r.sent.filter(s => s.kind === 'calc' && !s.early).map(s => s.t));
    assert.ok(done && firstBand >= done.t, 'bands start after the selected result');
    // the strip: progressive (some bands in while others are on their way) and always in the order of the list
    const strips = r.log.filter(l => l.bands.length === 7);
    const order = pool.bands.map(t => t.split(' MHz')[0]);
    for (const l of strips) assert.deepEqual(l.bands.map(t => t.split(' MHz')[0]), order);
    assert.ok(strips.some(l => l.busy && l.bands.some(t => /SWR/.test(t)) && l.bands.some(t => / · …$/.test(t))), 'bands showed while others were on their way');
    assert.ok(!r.log.some(l => /err/.test(l.pill)), 'never an error');
  }
});

test('the pool follows the device: two band workers on four cores, one with 2 GB of memory', options, async () => {
  for (const [label, setup, most] of [['4 cores', both(cores(4), preload()), 2],
    ['2 GB', both(cores(32), preload(memory(2))), 1],
    ['2 cores', both(cores(2), preload()), 0]]) {
    const p = await opened({ setup }, CLASSIC);
    try {
      const r = await p.evaluate(record);
      assert.ok(r.total <= 1 + most, label + ': workers made ' + r.total);
      assert.ok(r.peak <= Math.max(1, most), label + ': band jobs at once ' + r.peak);
      assert.equal(Object.keys(figures(r)).length, 7, label);
    } finally { await p.close(); }
  }
});

test('DX Commander Nebula: an edit while the bands come stops them quietly, shows nothing of the old model, no error', options, async () => {
  const p = await browser.page({ width: 1440, height: 900, fresh: true, setup: CAPABLE() });
  try {
    await p.until(DONE, 120000);
    await p.evaluate(choose(NEBULA));
    // the selected result is in and the other bands are on their way
    await p.until(`${named(NEBULA)} && !!document.querySelector('#bandRes [aria-busy="true"]') && ${BANDS}.some(t => / · …$/.test(t))`, 120000);
    const before = await p.evaluate(`(() => { const R = window.__sw, open = R.open.size; R.mark(); const ins = document.querySelectorAll('#wireTbl input[data-c="z2"]'), el = ins[ins.length - 1];
      el.value = String((parseFloat(el.value) || 0) + 0.25); el.dispatchEvent(new Event('input', { bubbles: true })); return { open }; })()`);
    await p.until(DONE, 180000);
    const r = await p.evaluate(record), final = await p.evaluate(BANDS);
    assert.ok(!r.log.some(l => /err/.test(l.pill)), 'no error: ' + JSON.stringify(r.log.filter(l => /err/.test(l.pill)).slice(0, 2)));
    // every band figure shown after the edit is the new model's own (a band settles once per model)
    for (const l of r.log) l.bands.forEach((t, i) => { if (/SWR/.test(t)) assert.equal(t, final[i], 'shown after the edit: ' + t); });
    assert.match(r.log[0].bands.join('|'), /^[^S]*$/, 'the strip clears at once');
    if (before.open) assert.ok(r.ended >= 1, 'the workers busy with the old bands were stopped');
    // stopped band workers are replaced only as the next run needs them; never more alive than the page worker and four
    assert.ok(r.made <= r.ended, 'made ' + r.made + ' after the edit, stopped ' + r.ended);
    assert.ok(r.alive <= 5, 'alive at once at most: ' + r.alive);
    assert.ok(final.every(t => /SWR/.test(t)));
  } finally { await p.close(); }
});

test('a frequency typed while Calculate solves, Auto-calculate off: the old result is not shown as calculated, nor listed', options, async () => {
  const p = await opened({ setup: CAPABLE() }, NEBULA);
  const freq = v => `(() => { const c = document.querySelector('#cFreq'); c.value = '${v}'; c.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`;
  const status = `[document.querySelector('#status .pill').className, document.querySelector('#status span:last-child').textContent]`;
  const rows = `[...document.querySelectorAll('#resTbl tbody tr')].map(tr => tr.children[2].textContent)`;
  try {
    await p.evaluate(`(() => { document.querySelector('#autoCalc').checked = false; return true; })()`);
    await p.evaluate(freq('7.05'));   // not a band of the model: a solve of its own
    const before = await p.evaluate(rows);
    // Calculate posts the 7.05 MHz solve at once; the next frequency is typed in the same turn, before any answer
    await p.evaluate(`(() => { window.__sw.mark(); document.querySelector('#calcBtn').click(); return ${freq('7.15')}; })()`);
    // long enough for the 7.05 MHz solve to have come back several times over
    await new Promise(ok => setTimeout(ok, 4000));
    const r = await p.evaluate(record);
    assert.ok(r.sent.some(s => s.kind === 'calc' && s.f === 7.05), 'the 7.05 MHz solve was asked');
    const [pill, text] = await p.evaluate(status);
    assert.match(pill, /stale/, 'not shown as calculated: ' + pill + ' ' + text);
    assert.equal(text, 'Press Calculate to update the results.');
    assert.doesNotMatch(await p.evaluate(`document.querySelector('#roF').textContent`), /^7\.05/);
    assert.deepEqual(await p.evaluate(`[document.querySelector('#solvedMesh').hidden, document.querySelector('#solvedMesh').textContent]`), [true, '']);
    assert.deepEqual(await p.evaluate(rows), before, 'nothing added to the results list');
    // Calculate then solves the frequency in the field
    await p.evaluate(`(() => { document.querySelector('#calcBtn').click(); return true; })()`);
    await p.until(`/ok/.test(document.querySelector('#status .pill').className)`, 60000);
    assert.match(await p.evaluate(`document.querySelector('#roF').textContent`), /^7\.15/);
    assert.equal((await p.evaluate(rows))[0], '7.150');
    assert.match(await p.evaluate(`document.querySelector('#solvedMesh summary').textContent`), /7\.15 MHz/);
  } finally { await p.close(); }
});

test('one worker: three bands chosen quickly while another band is being solved, each calculating at once: only the latest is sent, and it comes next', options, async () => {
  const p = await opened({ url: '?workers=1', setup: preload() }, NEBULA);
  try {
    // a fresh run of the model: its selected result in, the one worker on the first band of the list, the rest waiting
    await p.evaluate(choose(CLASSIC)); await p.until(`${named(CLASSIC)} && ${DONE}`, 180000);
    await p.evaluate(choose(NEBULA));
    await p.until(`${named(NEBULA)} && /ok/.test(document.querySelector('#status .pill').className) && window.__sw.open.size === 1 && ${BANDS}.filter(t => / · …$/.test(t)).length >= 4`, 120000);
    const picked = await p.evaluate(`(() => { const R = window.__sw, busy = R.sent.filter(s => R.open.has(s.id)).map(s => String(s.f));
      const waiting = [...document.querySelectorAll('#bandRes [data-band]')].filter(b => / · …$/.test(b.textContent) && !busy.includes(b.dataset.band)).map(b => b.dataset.band);
      const three = waiting.slice(-3);
      R.mark();
      // Recalculate on every edit off: each click calculates at once (on, the clicks of one turn share one timer)
      document.querySelector('#autoCalc').checked = false;
      for (const f of three) document.querySelector('#bandRes [data-band="' + f + '"]').click();
      return { three, busy }; })()`);
    assert.equal(picked.three.length, 3, JSON.stringify(picked));
    const last = picked.three[2];
    await p.until(`document.querySelector('#roF').textContent.startsWith(${JSON.stringify(last)}) && /ok/.test(document.querySelector('#status .pill').className)`, 120000);
    await p.until(DONE, 180000);
    const r = await p.evaluate(record);
    const selected = r.sent.filter(s => s.kind === 'calc' && s.early).map(s => String(s.f));
    assert.deepEqual(selected, [last], 'one selected solve, for the latest choice: ' + JSON.stringify(r.sent.map(s => [s.f, s.early])));
    assert.equal(String(r.sent.find(s => s.kind === 'calc').f), last, 'the first solve sent after the choices');
    const fs = r.sent.filter(s => s.kind === 'calc').map(s => s.f);
    assert.equal(new Set(fs).size, fs.length, 'no band solved twice: ' + JSON.stringify(fs));
    assert.ok(!r.log.some(l => /err/.test(l.pill)), 'no error');
    assert.equal((await p.evaluate(BANDS)).filter(t => /SWR/.test(t)).length, 7);
  } finally { await p.close(); }
});

test('S75 with 28.5 MHz (3,000 unknowns): that band says why, the other bands and the status stay; choosing it is the same refusal', options, async () => {
  const p = await browser.page({ width: 1440, height: 900, fresh: true, url: await link(S75([3.6, 7.1, 28.5]), 3.6), setup: preload() });
  try {
    await p.until(`${DONE} && ${BANDS}.length === 3`, 180000);
    const b = await p.evaluate(BANDS);
    assert.match(b[0], /^3\.6 MHz · SWR /); assert.match(b[1], /^7\.1 MHz · SWR /); assert.equal(b[2], '28.5 MHz · –');
    assert.equal(await p.evaluate(`document.querySelector('#bandRes [data-band="28.5"]').title`), '28.5 MHz: ' + TOO_LARGE + ' That band was not calculated. Use 28.5 MHz as the calculation frequency');
    assert.match(await p.evaluate(`document.querySelector('#status .pill').className`), /ok/);
    const warnings = await p.evaluate(`[...document.querySelectorAll('#warnList li')].map(li => li.textContent)`);
    assert.ok(warnings.includes('28.5 MHz: ' + TOO_LARGE + ' That band was not calculated.'), JSON.stringify(warnings));
    await p.evaluate(`(() => { document.querySelector('#bandRes [data-band="28.5"]').click(); return true; })()`);
    await p.until(`/err/.test(document.querySelector('#status .pill').className)`, 60000);
    assert.equal(await p.evaluate(`document.querySelector('#status span:last-child').textContent`), TOO_LARGE);
    const after = await p.evaluate(BANDS);
    assert.deepEqual(after.slice(0, 2), b.slice(0, 2), 'the other bands are not blanked');
  } finally { await p.close(); }
});

test('band workers refused, a band worker failing, or no Worker at all: the same bands, no error', options, async () => {
  const ref = await opened({ setup: CAPABLE() });
  const want = await ref.evaluate(BANDS); await ref.close();
  for (const [label, before] of [['refused', 'window.__swRefuseFrom = 1;'], ['failing', 'window.__swCrash = { worker: 1 };'], ['no Worker', 'window.__swNoWorker = true;']]) {
    const p = await opened({ setup: CAPABLE(before) });
    try {
      assert.deepEqual(await p.evaluate(BANDS), want, label);
      const r = await p.evaluate(record);
      assert.ok(!r.log.some(l => /err/.test(l.pill)), label + ': no error');
      if (label === 'refused') assert.equal(r.total, 1, 'only the page worker');
      if (label === 'failing') assert.equal(r.crashed, 1, 'the band worker did fail');
      if (label === 'no Worker') assert.equal(r.total, 0, 'everything on the page');
      // and the next model too
      await p.evaluate(choose(CLASSIC)); await p.until(`${named(CLASSIC)} && ${DONE}`, 180000);
      assert.equal((await p.evaluate(BANDS)).filter(t => /SWR/.test(t)).length, 7, label + ': Classic');
    } finally { await p.close(); }
  }
});

test('auto-rotate pauses while the full app calculates and turns again right after; switched off or reduced motion stays still; the embed keeps turning', options, async () => {
  const rate = (draws, a, b) => draws.filter(t => t >= a && t < b).length / Math.max(0.001, (b - a) / 1000);
  // busy: from the choice to the end of the band run, from the page's own log
  const busySpan = r => { const end = r.log.filter(l => /ok/.test(l.pill) && !l.busy).map(l => l.t).pop(); return [r.t0, end]; };
  {
    const p = await opened({ setup: preload() });
    try {
      assert.equal(await p.evaluate(`document.querySelector('#edSpin').checked`), true);
      await p.until(`(() => { const d = window.__sw.draws; return d.length > 20 && d[d.length - 1] > performance.now() - 200; })()`, 20000);
      await p.evaluate('window.__sw.mark()'); await p.evaluate(choose(NEBULA)); await p.until(`${named(NEBULA)} && ${DONE}`, 180000);
      const t = await p.evaluate('performance.now()');
      await p.until(`window.__sw.draws.filter(x => x > ${t}).length >= 15`, 10000);
      const r = await p.evaluate(record), [a, b] = busySpan(r);
      assert.ok(b - a > 500, 'a calculation long enough to see: ' + Math.round(b - a) + ' ms');
      assert.ok(rate(r.draws, a, b) < 4, 'paused while calculating: ' + rate(r.draws, a, b).toFixed(1) + ' redraws a second');
      const first = r.draws.find(x => x > b);
      assert.ok(first - b < 500, 'turning again within half a second: ' + Math.round(first - b) + ' ms');
      assert.equal(await p.evaluate(`document.querySelector('#edSpin').checked`), true, 'the switch is untouched');
      // switched off by hand: stays off and still through a calculation
      await p.evaluate(`document.querySelector('#edSpin').click()`);
      await p.evaluate('window.__sw.mark()'); await p.evaluate(choose(CLASSIC)); await p.until(`${named(CLASSIC)} && ${DONE}`, 180000);
      await new Promise(ok => setTimeout(ok, 700));
      const off = await p.evaluate(record), end = busySpan(off)[1];
      assert.equal(await p.evaluate(`document.querySelector('#edSpin').checked`), false);
      assert.equal(off.draws.filter(x => x > end + 100).length, 0, 'no turning after the calculation');
    } finally { await p.close(); }
  }
  {
    const reduce = send => send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    const p = await opened({ setup: both(reduce, preload()) });
    try {
      assert.equal(await p.evaluate(`document.querySelector('#edSpin').checked`), false, 'reduced motion: off');
      await p.evaluate('window.__sw.mark()'); await p.evaluate(choose(CLASSIC)); await p.until(`${named(CLASSIC)} && ${DONE}`, 180000);
      await new Promise(ok => setTimeout(ok, 700));
      const r = await p.evaluate(record), end = busySpan(r)[1];
      assert.equal(r.draws.filter(x => x > end + 100).length, 0);
      assert.equal(await p.evaluate(`document.querySelector('#edSpin').checked`), false);
    } finally { await p.close(); }
  }
  {
    // the embed: S75 7.1 MHz is solved while the view keeps turning
    const p = await browser.page({ width: 247, height: 280, fresh: true, url: '?embed=1' + await link(S75([3.6, 7.1]), 3.6), setup: preload() });
    try {
      await p.until(`/^3\\.6 MHz · SWR/.test(document.querySelector('#embedBandResult').textContent)`, 120000);
      await p.until(`window.__sw.draws.length > 10`, 20000);
      await p.evaluate(`(window.__sw.mark(), document.querySelector('#bandRes [data-band="7.1"]').click(), true)`);
      await p.until(`/^7\\.1 MHz · SWR/.test(document.querySelector('#embedBandResult').textContent)`, 120000);
      const r = await p.evaluate(record), solved = r.got.find(g => g.f === 7.1 && g.ok);
      assert.ok(solved.t - r.t0 > 300, 'a solve long enough to see');
      assert.ok(rate(r.draws, r.t0, solved.t) > 10, 'the embed turns while it solves: ' + rate(r.draws, r.t0, solved.t).toFixed(1));
    } finally { await p.close(); }
  }
});

test('no network beyond the page: the solves stay in this browser, nothing is uploaded, and it goes on offline', options, async () => {
  const from = browser.requests.length;
  const p = await opened({ setup: both(send => send('Network.enable'), preload()) });
  try {
    const host = new URL(browser.base).host;
    const urls = () => p.events().filter(e => e.method === 'Network.requestWillBeSent').map(e => e.params.request);
    // the page's own files, its worker from a blob, and the fonts the page has always linked
    for (const r of urls()) assert.ok(r.url.startsWith('blob:') || r.url.startsWith('data:') || new URL(r.url).host === host || /^fonts\.(googleapis|gstatic)\.com$/.test(new URL(r.url).host), r.url);
    assert.ok(urls().every(r => r.method === 'GET'), 'nothing sent');
    assert.ok(browser.requests.slice(from).every(r => r.method === 'GET'));
    const seen = urls().length;
    await p.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await p.evaluate('window.__sw.mark()'); await p.evaluate(choose(CLASSIC)); await p.until(`${named(CLASSIC)} && ${DONE}`, 180000);
    await p.evaluate(`(() => { document.querySelector('#bandRes [data-band="21.225"]').click(); return true; })()`);
    await p.until(`/^21\\.225/.test(document.querySelector('#roF').textContent) && ${DONE}`, 60000);
    const later = urls().slice(seen).filter(r => !r.url.startsWith('blob:') && !r.url.startsWith('data:'));
    assert.deepEqual(later.map(r => r.url), [], 'no request while calculating');
    assert.equal((await p.evaluate(BANDS)).filter(t => /SWR/.test(t)).length, 7);
  } finally { await p.close(); }
});

test('the embed at 247 px: one worker, one solve for each choice, no band jobs, no sideways scroll', options, async () => {
  const p = await browser.page({ width: 247, height: 280, fresh: true, url: '?embed=1', setup: preload() });
  try {
    await p.until(`/^3\\.6 MHz · SWR/.test(document.querySelector('#embedBandResult').textContent)`, 120000);
    await p.evaluate(`(document.querySelector('#bandRes [data-band="7.1"]').click(), true)`);
    await p.until(`/^7\\.1 MHz · SWR/.test(document.querySelector('#embedBandResult').textContent)`, 120000);
    const r = await p.evaluate(record);
    assert.equal(r.total, 1, 'one worker');
    assert.deepEqual(r.sent.filter(s => s.kind === 'calc').map(s => [s.f, s.early]), [[3.6, true], [7.1, true]], 'the frequency on show only');
    assert.ok(await p.evaluate(`document.documentElement.scrollWidth <= innerWidth`));
  } finally { await p.close(); }
});
