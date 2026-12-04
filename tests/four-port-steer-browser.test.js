// Real headless Chromium checks of the steering readout of the four-port study (fourport.js steer(), fourport-ui.js):
// after Run the study, one text line for the drive in the study's table at an explicit elevation: the strongest azimuth
// of that one cut in the model frame, the front-to-back against the antipodal azimuth at the same elevation, and the
// deepest null(s), all relative. Its raw values against fresh unmodified solves in Node (a dense 0.01° reference), no
// solve, worker job or message for a drive or elevation edit (counted, not timed), one evaluation per frame for a burst
// of edits, every change of the model or the frequency (εr and σ included) clearing it in the same task, late answers,
// worker loss, a broken script and a page without workers, desktop and narrow phone, the presentation, and nothing
// written into the model, Results, a share link or a saved file. In a window 640 CSS px wide or less the drive and the
// elevation are shown, not typed: real touch and mouse presses (never .click()) at 360 and 640 px, the 641 px window,
// a touch tablet and the desktop, live resizes and rotations across 640 px, and no work for any of it.
// Run from the repository root:  SW_REQUIRE_CHROMIUM=1 node --test tests/four-port-steer-browser.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { launch, skip } = require('./chromium.js');

const ROOT = path.join(__dirname, '..');
['engine.js', 'structgen.js', 'hexgen.js', 'efhwgen.js', 'share.js'].forEach(f => require(path.join(ROOT, f)));
const { MM, SWShare } = globalThis;

const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const sec = (a, b) => html.slice(html.indexOf(a), html.indexOf(b, html.indexOf(a)));
const appCtx = vm.createContext({
  MM, WMStruct: globalThis.WMStruct, hexbeamFromTable: globalThis.hexbeamFromTable,
  rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL, rfGuruEfoc29: globalThis.rfGuruEfoc29,
  clone: o => JSON.parse(JSON.stringify(o)), $: () => ({ appendChild() {} }), document: { createElement: () => ({}) }
});
vm.runInContext(sec('const NF_MODES', '/* ---------------- worker') + '\nglobalThis.__app = { EXAMPLES, normalize, numericModel, clone, S };', appCtx);
const APP = appCtx.__app;
const numeric = m => { APP.S.model = APP.normalize(APP.clone(m)); return JSON.parse(JSON.stringify(APP.numericModel())); };
const FOUR_SQ_EX = APP.EXAMPLES.find(e => e.name.startsWith('4-square'));
const FOUR_SQ_NUM = numeric(FOUR_SQ_EX);
const PORTS = ['w1b', 'w2b', 'w3b', 'w4b'];
const NOMINAL = PORTS.map(pos => { const s = FOUR_SQ_NUM.sources.find(x => x.pos === pos); return [String(s.mag), String(s.phase)]; });

const opts = { skip: skip(), timeout: 300000 };
const CALC_DONE = `document.querySelector('#status .pill')?.textContent === 'Calculated'`;
const PICK_EXAMPLE = name => `(() => {
  const menu = document.querySelector('#exampleSel');
  const o = [...menu.options].find(x => x.textContent.startsWith(${JSON.stringify(name)}));
  menu.value = o.value;
  menu.dispatchEvent(new Event('change', { bubbles: true }));
  return o.textContent;
})()`;
// Counts every Worker the page makes, every message posted to one (by kind), every terminate(); logs every fetch().
// window.__fpHook holds a study message back (delay, ms) or loses the study's worker (lose) when its job is posted.
const INSTRUMENT = async send => {
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
    window.__fetches = [];
    const f = window.fetch; window.fetch = function (u, o) { window.__fetches.push(String(u)); return f.call(this, u, o); };
    const W = window.Worker; if (!W) return;
    window.__workers = { made: 0, posts: [], terminated: 0, studyClosed: 0 };
    window.Worker = function (url, o) { const w = new W(url, o); window.__workers.made++; return w; };
    window.Worker.prototype = W.prototype;
    const post = W.prototype.postMessage, term = W.prototype.terminate;
    W.prototype.terminate = function () { window.__workers.terminated++; if (this.__study) window.__workers.studyClosed++; return term.call(this); };
    W.prototype.postMessage = function (m, t) {
      window.__workers.posts.push(m && m.kind);
      if (m && m.kind === 'four-port') this.__study = true;
      const h = m && m.kind === 'four-port' && window.__fpHook;
      if (h && h.lose) { const w = this; setTimeout(() => w.dispatchEvent(new ErrorEvent('error', { message: 'simulated worker loss' })), 0); return; }
      if (h && h.delay) { const w = this; setTimeout(() => post.call(w, m, t), h.delay); return; }
      return post.call(this, m, t);
    };
  })();` });
};
// every call of the solver's entry points and of makePattern on the page, counted from here on
const COUNT_MM = `(() => { window.__mm = {}; for (const k of ['solve', 'analyze', 'analyzeSolved', 'buildMesh', 'solvedMesh', 'makePattern']) { const fn = MM[k]; window.__mm[k] = 0; MM[k] = function () { window.__mm[k]++; return fn.apply(this, arguments); }; } return true; })()`;

// the steering readout as the page shows it
const READ_STEER = `(() => {
  const card = document.querySelector('#fourPortCard'), out = card && card.querySelector('#fpSteerOut'), elev = card && card.querySelector('#fpElev');
  const fields = [...card.querySelectorAll('#fpTbl tbody tr[data-port]')].map(tr => [tr.querySelector('[data-k="vmag"]').value, tr.querySelector('[data-k="vph"]').value]);
  return { phase: card.dataset.phase, present: !!out, state: out ? out.dataset.state : null, text: out ? out.textContent.trim() : '',
    raw: out && out.dataset.raw ? JSON.parse(out.dataset.raw) : null, stamp: out && out.dataset.stamp ? JSON.parse(out.dataset.stamp) : null,
    busy: out ? out.getAttribute('aria-busy') : null, elev: elev ? elev.value : null, fields, cardText: card.textContent };
})()`;
const SET_DRIVE = (port, k, value) => `(() => {
  const inp = document.querySelector('#fpTbl tr[data-port="${port}"] [data-k="${k}"]');
  inp.value = ${JSON.stringify(String(value))};
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
})()`;
const SET_ELEV = value => `(() => {
  const inp = document.querySelector('#fpElev');
  inp.value = ${JSON.stringify(String(value))};
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
})()`;
// the readout computed for exactly the fields and the elevation now on screen (one frame after the last edit)
const SETTLED = `(() => { const s = ${READ_STEER}; return !!s.present && s.state !== 'pending' && !!s.stamp && JSON.stringify(s.stamp.inputs) === JSON.stringify(s.fields) && s.stamp.elev === s.elev; })()`;
async function settled(p, ms = 10000) { await p.until(SETTLED, ms); return p.evaluate(READ_STEER); }

async function openFourSquare(p) {
  await p.until(CALC_DONE, 90000);
  await p.evaluate(PICK_EXAMPLE('4-square vertical array, 40 m'));
  await p.until(`${CALC_DONE} && document.querySelector('#mName').value.startsWith('4-square')`, 90000);
  await p.evaluate(`document.querySelector('.tab[data-tab="calc"]').click()`);
  await p.until(`!!document.querySelector('#srcPhaseRef') && !!document.querySelector('#fpRun')`, 15000);
}
const runStudy = async (p, phase = 'done') => {
  await p.evaluate(`document.querySelector('#fpRun').click()`);
  await p.until(`document.querySelector('#fourPortCard').dataset.phase !== 'running'`, 30000);
  assert.equal(await p.evaluate(`document.querySelector('#fourPortCard').dataset.phase`), phase);
};

/* ---------- the reference: a fresh unmodified solve of the typed drive, its own pattern, a dense search ---------- */
const wrap360 = a => ((a % 360) + 360) % 360;
const adist = (a, b) => { const d = Math.abs(wrap360(a) - wrap360(b)); return Math.min(d, 360 - d); };
function goldenRef(fn, a, b, tol, wantMax) {
  const r = (Math.sqrt(5) - 1) / 2; let c = b - r * (b - a), d = a + r * (b - a), fc = fn(c), fd = fn(d);
  while (b - a > tol) {
    if (wantMax ? fc > fd : fc < fd) { b = d; d = c; fd = fc; c = b - r * (b - a); fc = fn(c); }
    else { a = c; c = d; fc = fd; d = a + r * (b - a); fd = fn(d); }
  }
  const x = (a + b) / 2; return { x, f: fn(x) };
}
// rules R5–R9 of the lane's preregistration on a 0.01° scan of the direct pattern, refined to 1e-7°
function reference(drive, e) {
  const m = JSON.parse(JSON.stringify(FOUR_SQ_NUM));
  m.sources = PORTS.map((pos, k) => ({ pos, mag: Number(drive[k][0]), phase: Number(drive[k][1]), ratio: 1 }));
  const res = MM.solve(m, 7.1), pat = MM.makePattern(res, m), P = a => pat.gain(e, wrap360(a)).tot;
  const N = 36000, g = new Float64Array(N);
  for (let i = 0; i < N; i++) g[i] = P(i / 100);
  const ext = wantMax => { const o = []; for (let i = 0; i < N; i++) { const a = g[(i + N - 1) % N], b = g[i], c = g[(i + 1) % N]; if (wantMax ? b >= a && b > c : b <= a && b < c) o.push(i); } return o; };
  const maxima = ext(true).map(i => goldenRef(P, i / 100 - 0.01, i / 100 + 0.01, 1e-7, true)).map(r => ({ az: wrap360(r.x), p: r.f }));
  const minima = ext(false).map(i => goldenRef(P, i / 100 - 0.01, i / 100 + 0.01, 1e-7, false)).map(r => ({ az: wrap360(r.x), p: r.f }));
  const head = maxima.reduce((a, b) => (b.p > a.p ? b : a));
  const deep = minima.reduce((a, b) => (b.p < a.p ? b : a));
  const q = x => x.p / head.p;
  const back = P(head.az + 180) / head.p;
  const ties = minima.filter(x => x !== deep && ((adist(x.az, deep.az) >= 30 && q(x) <= Math.pow(10, 0.05) * q(deep)) || (q(x) <= 1e-4 && q(deep) <= 1e-4)));
  const flat = q(deep) > Math.pow(10, -0.1), rival = maxima.some(x => x !== head && adist(x.az, head.az) >= 30 && q(x) >= Math.pow(10, -0.05));
  return { state: flat || rival ? 'no-heading' : 'figures', heading: head.az, fbDb: back <= 1e-4 ? null : -10 * Math.log10(back), backAz: wrap360(head.az + 180),
    nullDepthDb: q(deep) <= 1e-4 ? null : -10 * Math.log10(q(deep)), nullAz: [deep, ...ties].map(x => x.az).sort((a, b) => a - b) };
}
const az1 = a => { let r = Math.round(wrap360(a) * 10) / 10; if (r >= 360) r -= 360; return r.toFixed(1); };
// the frozen N3 tolerances: heading 0.01°, F/B 0.01 dB, null depth 0.05 dB, null azimuths 0.01°
function checkFigures(label, s, ref, e) {
  assert.equal(s.state, ref.state, label + ': classification');
  assert.equal(s.raw.el, e, label + ': elevation');
  if (ref.state !== 'figures') return;
  assert.ok(adist(s.raw.heading, ref.heading) <= 0.01, label + ': heading ' + s.raw.heading + ' vs ' + ref.heading);
  if (ref.fbDb === null) assert.equal(s.raw.fbDb, null, label + ': F/B bound');
  else assert.ok(Math.abs(s.raw.fbDb - ref.fbDb) <= 0.01, label + ': F/B ' + s.raw.fbDb + ' vs ' + ref.fbDb);
  if (ref.nullDepthDb === null) assert.equal(s.raw.nullDepthDb, null, label + ': null bound');
  else assert.ok(Math.abs(s.raw.nullDepthDb - ref.nullDepthDb) <= 0.05, label + ': null ' + s.raw.nullDepthDb + ' vs ' + ref.nullDepthDb);
  if (ref.nullAz.length <= 2) {
    assert.ok(Array.isArray(s.raw.nullAz) && s.raw.nullAz.length === ref.nullAz.length, label + ': null azimuths ' + JSON.stringify(s.raw.nullAz) + ' vs ' + JSON.stringify(ref.nullAz));
    s.raw.nullAz.forEach((a, i) => assert.ok(adist(a, ref.nullAz[i]) <= 0.01, label + ': null azimuth ' + a + ' vs ' + ref.nullAz[i]));
  } else assert.equal(s.raw.nullAz, 'several', label + ': several null directions');
  // the shown text, every figure with its elevation and the model-frame azimuth
  assert.ok(s.text.includes(String(e) + '° elevation'), label + ': elevation in the text: ' + s.text);
  assert.ok(s.text.includes('azimuth ' + az1(ref.heading) + '°'), label + ': heading text: ' + s.text);
  assert.ok(s.text.includes(ref.fbDb === null ? 'more than 40 dB' : ref.fbDb.toFixed(1) + ' dB'), label + ': F/B text: ' + s.text);
  assert.doesNotMatch(s.text, /dBi/, label + ': never an absolute gain');
}

let browser;
test.before(async () => { if (!skip()) browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });

test('tracer: after Run the study, the readout of the bundled drive at 24.5°, then an edit; no solve, job or message', opts, async () => {
  const p = await browser.page({ width: 1280, height: 900, fresh: true, setup: INSTRUMENT });
  try {
    await openFourSquare(p);
    const none = await p.evaluate(READ_STEER);
    assert.equal(none.present, false, 'no readout before the study');
    await runStudy(p);
    const s0 = await settled(p);
    assert.equal(s0.elev, '24.5', 'the documented default elevation');
    // N4: the anchor against Calculate's own figures for the bundled drive
    const m0 = JSON.parse(JSON.stringify(FOUR_SQ_NUM)), an = MM.analyzeSolved(MM.solve(m0, 7.1), m0);
    assert.equal(an.el, 24.5); assert.equal(an.az, 45);
    assert.equal(s0.state, 'figures', s0.text);
    assert.ok(Math.abs(s0.raw.heading - an.az) <= 1e-6, 'heading ' + s0.raw.heading);
    assert.ok(Math.abs(s0.raw.fbDb - an.fb) <= 1e-9, 'F/B ' + s0.raw.fbDb + ' vs ' + an.fb);
    checkFigures('bundled drive', s0, reference(NOMINAL, 24.5), 24.5);
    assert.match(s0.text, /^At 24\.5° elevation, in this azimuth cut: strongest at azimuth 45\.0°; front-to-back 25\.8 dB against 225\.0°; deepest null 29\.8 dB below the strongest, at 187\.4° and 262\.6°\.$/);
    // a phase edit and an elevation edit: recomputed on the page, nothing solved, no worker touched
    const posts = await p.evaluate(`window.__workers.posts.length`), made = await p.evaluate(`window.__workers.made`);
    await p.evaluate(COUNT_MM);
    await p.evaluate(SET_DRIVE('w4b', 'vph', String(+NOMINAL[3][1] + 15)));
    const d15 = [NOMINAL[0], NOMINAL[1], NOMINAL[2], [NOMINAL[3][0], String(+NOMINAL[3][1] + 15)]];
    checkFigures('w4 +15°', await settled(p), reference(d15, 24.5), 24.5);
    await p.evaluate(SET_ELEV('10'));
    checkFigures('w4 +15° at 10°', await settled(p), reference(d15, 10), 10);
    const mm = await p.evaluate(`window.__mm`);
    for (const k of ['solve', 'analyze', 'analyzeSolved', 'buildMesh', 'solvedMesh']) assert.equal(mm[k], 0, k + ' never called for an edit');
    assert.ok(mm.makePattern >= 1 && mm.makePattern <= 2, 'one pattern per edit at most: ' + mm.makePattern);
    assert.equal(await p.evaluate(`window.__workers.posts.length`), posts, 'no message to any worker');
    assert.equal(await p.evaluate(`window.__workers.made`), made, 'no worker made');
  } finally { await p.close(); }
});

/* ---------- the browser gates (B1–B8 of the lane's preregistration) ---------- */
const NO_WORKER = async send => {
  await INSTRUMENT(send);
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "Object.defineProperty(window, 'Worker', { value: undefined, configurable: true, writable: true });" });
};
// a model field as a person edits it (the page's own handlers), then the readout at once, in the same task
const EDIT_THEN_READ = (sel, value, ev = 'input') => `(() => {
  const el = document.querySelector(${JSON.stringify(sel)});
  el.value = ${JSON.stringify(String(value))};
  el.dispatchEvent(new Event(${JSON.stringify(ev)}, { bubbles: true }));
  return ${READ_STEER};
})()`;
// what the readout must never change: the share link's payload, the .maa text, Results, the per-source table, every model field
const LEDGER = `(async () => {
  const wait = async ok => { for (let i = 0; i < 250 && !ok(); i++) await new Promise(r => setTimeout(r, 20)); };
  const enc = SWShare.encode; let share = null;
  SWShare.encode = async x => { share = JSON.stringify(x); return enc.call(SWShare, x); };
  const clip = navigator.clipboard, write = clip && clip.writeText;
  if (clip) clip.writeText = async () => {};
  document.querySelector('#shareBtn').click();
  await wait(() => document.querySelector('#shareLink').value);
  const link = document.querySelector('#shareLink').value;
  document.querySelector('#shareClose').click();
  SWShare.encode = enc; if (clip) clip.writeText = write;
  let maa = null; const pick = window.showSaveFilePicker;
  window.showSaveFilePicker = async () => ({ createWritable: async () => ({ write: async t => { maa = String(t); }, close: async () => {} }) });
  document.querySelector('#saveBtn').click();
  await wait(() => maa !== null);
  window.showSaveFilePicker = pick;
  const shared = link ? JSON.stringify(await SWShare.decode(link.slice(link.indexOf('#')))) : null;
  return { share, shared, maa, f: document.querySelector('#cFreq').value,
    hist: document.querySelector('#resTbl tbody').innerHTML, src: document.querySelector('#srcRes').innerHTML,
    fields: [...document.querySelectorAll('input, select, textarea')].filter(e => !e.closest('#fourPortCard') && e.id !== 'shareLink').map(e => e.id + '=' + (e.type === 'checkbox' ? e.checked : e.value)).join('|') };
})()`;
const UNCHANGED = ['share', 'shared', 'maa', 'f', 'hist', 'src', 'fields'];
const gone = (label, s) => { assert.equal(s.present, false, label + ': no readout'); assert.doesNotMatch(s.cardText, /elevation, in this azimuth cut|front-to-back|deepest null/, label); };
const setRows = rows => `(() => { ${rows.map((r, k) => `{ const tr = document.querySelector('#fpTbl tr[data-port="${PORTS[k]}"]'); for (const [key, v] of [['vmag', ${JSON.stringify(r[0])}], ['vph', ${JSON.stringify(r[1])}]]) { const i = tr.querySelector('[data-k="' + key + '"]'); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); } }`).join(' ')} return true; })()`;
const str = rows => rows.map(r => r.map(String));

test('desktop: the readout for edited drives and elevations against fresh solves, its states and texts; nothing written', opts, async () => {
  const p = await browser.page({ width: 1280, height: 900, fresh: true, setup: INSTRUMENT });
  try {
    await openFourSquare(p);
    const before = await p.evaluate(LEDGER);
    await runStudy(p);
    await settled(p);
    await p.evaluate(COUNT_MM);
    const D0 = NOMINAL;
    // B1: values against the dense reference of fresh solves
    const cases = [
      ['w2 × 0.5', [D0[0], ['1.5059', D0[1][1]], D0[2], D0[3]], '24.5'],
      ['w3 at 0 V', [D0[0], D0[1], ['0', D0[2][1]], D0[3]], '24.5'],
      ['the bundled drive at 60°', D0, '60'],
      ['w4 +15° at 1°', [D0[0], D0[1], D0[2], [D0[3][0], String(+D0[3][1] + 15)]], '1'],
      ['the bundled drive at 80°', D0, '80']
    ];
    for (const [label, rows, el] of cases) {
      await p.evaluate(setRows(rows)); await p.evaluate(SET_ELEV(el));
      checkFigures(label, await settled(p), reference(rows, +el), +el);
    }
    // a null-steered drive: both figures below the floor, given as bounds
    const DN = [['1.1494034768718038', '6.327186429624706'], ['2.8977670427517745', '-51.18190871919099'], ['2.897767042751775', '-51.18190871919102'], ['5.1562595925018755', '-81.50283730713532']];
    await p.evaluate(setRows(DN)); await p.evaluate(SET_ELEV('25'));
    const dn = await settled(p);
    checkFigures('null-steered', dn, reference(DN, 25), 25);
    assert.equal(dn.text, 'At 25° elevation, in this azimuth cut: strongest at azimuth 45.0°; front-to-back more than 40 dB against 225.0°; deepest null more than 40 dB below the strongest, at 225.0°.');
    // states: no single heading, no drive, a drive field or an elevation that is not a number
    await p.evaluate(setRows([['1', '0'], ['1', '0'], ['1', '0'], ['1', '0']]));
    const db = await settled(p);
    assert.equal(db.state, 'no-heading'); assert.equal(db.raw.heading, undefined);
    assert.equal(db.text, 'At 25° elevation, in this azimuth cut: no single strongest direction, the cut varies by less than 1 dB all round; no front-to-back or null is given.');
    await p.evaluate(setRows([['0', '0'], ['0', '0'], ['0', '0'], ['0', '0']]));
    const dz = await settled(p);
    assert.equal(dz.state, 'no-drive'); assert.equal(dz.text, 'No drive: all four ports at 0 V, so there is no field to read.');
    await p.evaluate(setRows(D0)); await settled(p);
    const mm0 = (await p.evaluate(`window.__mm`)).makePattern;
    await p.evaluate(SET_DRIVE('w3b', 'vph', 'abc'));
    const bd = await settled(p);
    assert.equal(bd.state, 'bad-drive'); assert.equal(bd.text, 'Enter a number in every drive field for the steering readout.');
    for (const t of ['0', '80.5', 'abc', '']) {
      // the drive field back and a refused elevation in one task: the next frame sees both
      await p.evaluate(`(() => { ${SET_DRIVE('w3b', 'vph', D0[2][1])}; ${SET_ELEV(t)}; return true; })()`);
      const be = await settled(p);
      assert.equal(be.state, 'bad-elevation', JSON.stringify(t)); assert.match(be.text, /^Enter an elevation from 1 to 80 degrees above the horizon/);
      assert.equal(await p.evaluate(`document.querySelector('#fpElev').classList.contains('bad')`), true);
    }
    assert.equal((await p.evaluate(`window.__mm`)).makePattern, mm0, 'nothing evaluated for a refused drive or elevation');
    // the model's drive back: the elevation stays as typed
    await p.evaluate(SET_ELEV('24.5'));
    await p.evaluate(`document.querySelector('#fpReset').click()`);
    checkFigures('the model’s drive again', await settled(p), reference(NOMINAL, 24.5), 24.5);
    // never an absolute gain: no dBi anywhere in the readout's block
    assert.doesNotMatch(await p.evaluate(`document.querySelector('#fpSteer').textContent`), /dBi/);
    const mm = await p.evaluate(`window.__mm`);
    for (const k of ['solve', 'analyze', 'analyzeSolved', 'buildMesh', 'solvedMesh']) assert.equal(mm[k], 0, k);
    // B8: nothing written into the model, Results, the per-source table, a share link or a saved file
    const after = await p.evaluate(LEDGER);
    for (const k of UNCHANGED) assert.equal(after[k], before[k], k);
  } finally { await p.close(); }
});

test('desktop: 30 drive and 10 elevation edits solve, make and post nothing; a burst of 50 edits is one pattern (B2, B3)', opts, async () => {
  const p = await browser.page({ width: 1280, height: 900, fresh: true, setup: INSTRUMENT });
  try {
    await openFourSquare(p);
    await runStudy(p);
    await settled(p);
    const w0 = await p.evaluate(`({ made: window.__workers.made, posts: window.__workers.posts.length, terminated: window.__workers.terminated, fetches: window.__fetches.length })`);
    await p.evaluate(COUNT_MM);
    await p.evaluate(`(() => { window.__steerMs = []; const s = SWFourPort.steer; SWFourPort.steer = function () { const t = performance.now(); const r = s.apply(this, arguments); window.__steerMs.push(performance.now() - t); return r; }; return true; })()`);
    let edits = 0;
    for (let i = 0; i < 30; i++) {
      await p.evaluate(SET_DRIVE(PORTS[i % 4], i % 2 ? 'vph' : 'vmag', i % 2 ? String(-90 + 7 * i) : String(1 + 0.1 * i)));
      edits++;
      await settled(p);
    }
    for (let i = 0; i < 10; i++) { await p.evaluate(SET_ELEV(String(5 + 7.5 * i))); edits++; await settled(p); }
    const mm = await p.evaluate(`window.__mm`);
    for (const k of ['solve', 'analyze', 'analyzeSolved', 'buildMesh', 'solvedMesh']) assert.equal(mm[k], 0, k + ' for an edit');
    assert.ok(mm.makePattern <= edits, 'at most one pattern per edit: ' + mm.makePattern + ' for ' + edits);
    const w1 = await p.evaluate(`({ made: window.__workers.made, posts: window.__workers.posts.length, terminated: window.__workers.terminated, fetches: window.__fetches.length })`);
    assert.deepEqual(w1, w0, 'no worker made, no message, no terminate, no fetch');
    // B3: 50 input events in one task, then one frame: one pattern, for the fields as they are
    const m0 = mm.makePattern;
    await p.evaluate(`(() => { const i = document.querySelector('#fpTbl tr[data-port="w4b"] [data-k="vph"]'); for (let k = 0; k < 50; k++) { i.value = String(-81.42 + k / 10); i.dispatchEvent(new Event('input', { bubbles: true })); } return true; })()`);
    const s = await settled(p);
    assert.equal(s.fields[3][1], String(-81.42 + 49 / 10));
    assert.equal((await p.evaluate(`window.__mm`)).makePattern, m0 + 1, 'one pattern for the burst');
    const ms = (await p.evaluate(`window.__steerMs`)).sort((a, b) => a - b);
    console.log('[four-port steer perf] desktop readout (steer() on the page), median of ' + ms.length + ': ' + ms[ms.length >> 1].toFixed(2) + ' ms, max ' + ms[ms.length - 1].toFixed(2) + ' ms');
  } finally { await p.close(); }
});

for (const vp of [{ name: 'desktop', width: 1280, height: 900, mobile: false }, { name: 'phone', width: 360, height: 780, mobile: true }]) {
  test(vp.name + ': every change clears the readout in the same task; late answers and worker loss show none; layout (B4, B5)', opts, async () => {
    const p = await browser.page({ width: vp.width, height: vp.height, mobile: vp.mobile, fresh: true, setup: INSTRUMENT });
    try {
      await openFourSquare(p);
      gone('before the study', await p.evaluate(READ_STEER));
      await runStudy(p);
      const s = await settled(p);
      assert.equal(s.state, 'figures');
      // B5: layout and access
      const L = await p.evaluate(`(() => {
        const card = document.querySelector('#fourPortCard'), sb = document.querySelector('#fpSteer'), ei = document.querySelector('#fpElev'), r = card.getBoundingClientRect(), er = ei.getBoundingClientRect();
        return { sw: document.documentElement.scrollWidth, vw: innerWidth, right: Math.round(r.right), after: sb.previousElementSibling && sb.previousElementSibling.classList.contains('fptotal'),
          label: ei.labels && ei.labels[0] ? ei.labels[0].textContent.trim() : '', h: er.height, inputMode: ei.inputMode, desc: !!document.getElementById(ei.getAttribute('aria-describedby')), disabled: ei.disabled,
          outRight: Math.round(document.querySelector('#fpSteerOut').getBoundingClientRect().right) };
      })()`);
      assert.ok(L.sw <= L.vw, vp.name + ': page wider than the screen ' + L.sw + ' > ' + L.vw);
      assert.ok(L.right <= L.vw && L.outRight <= L.vw, vp.name + ': past the edge');
      assert.equal(L.after, true, 'directly after the total row');
      assert.match(L.label, /^Elevation of the cut, ° above the horizon$/); assert.equal(L.inputMode, 'decimal'); assert.equal(L.desc, true);
      const { objectId } = (await p.send('Runtime.evaluate', { expression: `document.querySelector('#fpElev')` })).result;
      const ax = await p.send('Accessibility.getPartialAXTree', { objectId, fetchRelatives: false });
      const name = ax.nodes.find(n => n.name && n.name.value) || {};
      assert.match(name.name.value, /Elevation.*°/, 'accessible name ' + JSON.stringify(name.name));
      // at 360 px the elevation is shown, not typed (its row keeps the phone layout's 44 px); typed on the desktop
      assert.equal(L.disabled, !!vp.mobile, vp.name + ': the elevation ' + (vp.mobile ? 'shown, not typed' : 'typed'));
      if (vp.mobile) assert.ok(L.h >= 44, 'row height ' + L.h + ' px');
      // B4: every change of the model or the frequency clears the readout in the same task (εr and σ although Y stays)
      const changes = [['#cFreq', '7.15', '7.1', 'input'], ['#cEps', '14', '13', 'input'], ['#cSig', '30', '5', 'input'], ['#cHeight', '1', '0', 'input'], ['#cNf', 'complex', 'sommerfeld', 'change'], ['#cZ0', '75', '50', 'input']];
      for (const [sel, value, back, ev] of changes) {
        gone(sel, await p.evaluate(EDIT_THEN_READ(sel, value, ev)));
        gone(sel + ' back', await p.evaluate(EDIT_THEN_READ(sel, back, ev)));
        await runStudy(p);
        assert.equal((await settled(p)).state, 'figures', sel + ': a new study, a new readout');
      }
      await p.until(CALC_DONE, 90000);
      await p.evaluate(`(() => { document.querySelector('.tab[data-tab="geometry"]').click(); return true; })()`);
      gone('load', await p.evaluate(EDIT_THEN_READ('#l0R', '12')));
      await p.evaluate(EDIT_THEN_READ('#l0R', '10'));
      gone('source phase', await p.evaluate(EDIT_THEN_READ('#s0phase', '-85')));
      await p.evaluate(EDIT_THEN_READ('#s0phase', String(FOUR_SQ_NUM.sources[0].phase)));
      await p.evaluate(`document.querySelector('.tab[data-tab="calc"]').click()`);
      // an elevation typed, then a change: gone; the next answer starts again at 24.5°
      await runStudy(p); await settled(p);
      await p.evaluate(SET_ELEV('40')); await settled(p);
      gone('after an elevation', await p.evaluate(EDIT_THEN_READ('#cSig', '6')));
      await p.evaluate(EDIT_THEN_READ('#cSig', '5'));
      await runStudy(p);
      assert.equal((await settled(p)).elev, '24.5');
      // a held answer after a change: never a readout
      await p.evaluate(`(() => { window.__fpHook = { delay: 700 }; return true; })()`);
      await p.evaluate(EDIT_THEN_READ('#cFreq', '7.15')); await p.evaluate(EDIT_THEN_READ('#cFreq', '7.1'));
      await p.evaluate(`document.querySelector('#fpRun').click()`);
      await p.until(`window.__workers.posts.filter(k => k === 'four-port').length > 0 && document.querySelector('#fourPortCard').dataset.phase === 'running'`, 10000);
      gone('a reported change while held', await p.evaluate(EDIT_THEN_READ('#cFreq', '7.15')));
      await new Promise(r => setTimeout(r, 1500));
      gone('its late answer', await p.evaluate(READ_STEER));
      await p.evaluate(EDIT_THEN_READ('#cFreq', '7.1'));
      // worker loss: stopped, no readout
      await p.evaluate(`(() => { window.__fpHook = { lose: true }; return true; })()`);
      await runStudy(p, 'error');
      gone('worker loss', await p.evaluate(READ_STEER));
      // a broken worker script: no readout; the next press works again
      await p.evaluate(`(() => { const make = URL.createObjectURL; URL.createObjectURL = function (b) { URL.createObjectURL = make; return make.call(URL, new Blob(['throw new Error("broken study script")'], { type: 'text/javascript' })); }; window.__fpHook = null; return true; })()`);
      await runStudy(p, 'error');
      gone('broken script', await p.evaluate(READ_STEER));
      await runStudy(p);
      checkFigures(vp.name + ' after a broken script', await settled(p), reference(NOMINAL, 24.5), 24.5);
    } finally { await p.close(); }
  });
}

test('a page without background workers: no study, so no readout, and nothing solved on the page', opts, async () => {
  const p = await browser.page({ width: 1280, height: 900, fresh: true, setup: NO_WORKER });
  try {
    await openFourSquare(p);
    await p.evaluate(COUNT_MM);
    await runStudy(p, 'error');
    gone('no workers', await p.evaluate(READ_STEER));
    const mm = await p.evaluate(`window.__mm`);
    for (const k of ['solve', 'makePattern', 'solvedMesh']) assert.equal(mm[k], 0, k);
  } finally { await p.close(); }
});

test('247 px ?embed=1: no study card, so no readout, no study script, no job', opts, async () => {
  const link = await SWShare.encode({ model: FOUR_SQ_EX, calcFreq: FOUR_SQ_EX.freq, view: {} });
  const p = await browser.page({ width: 247, height: 280, url: '?embed=1' + link, fresh: true, setup: INSTRUMENT });
  try {
    await p.until(`document.querySelector('#embedBandResult')?.textContent.startsWith('7.1 MHz · SWR ')`, 90000);
    const e = await p.evaluate(`({ sw: document.documentElement.scrollWidth, vw: innerWidth, steer: !!document.querySelector('#fpSteer, #fpElev, #fpSteerOut'), inner: document.querySelector('#fourPortCard').innerHTML,
      posts: window.__workers.posts.slice(), fetches: window.__fetches.slice(), ui: SWFourPortUI.state() })`);
    assert.equal(e.steer, false); assert.equal(e.inner, ''); assert.equal(e.ui, null);
    assert.ok(!e.posts.includes('four-port')); assert.ok(!e.fetches.some(u => /fourport/.test(u)));
    assert.ok(e.sw <= e.vw);
  } finally { await p.close(); }
});

/* ---------- a window 640 CSS px wide or less: the drive and the elevation shown, not typed ----------
 * fourport-ui.js disables the eight drive fields and the elevation at the width of the page's phone layout
 * ((max-width: 640px), never the device), so no field takes focus there and no on-screen keyboard opens over the card;
 * nothing a person presses can then move under the finger because a field let focus go (the first press lost in the
 * publish audit). Every press below is a real one, touch or mouse, through the DevTools protocol: never .click(). */
const NARROW_Q = '(max-width: 640px)';
const FIELDS = '#fpTbl input, #fpElev';
const FRAMES = 'new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)))';
const W1 = '#fpTbl tr[data-port="w1b"] [data-k="vph"]', W2 = '#fpTbl tr[data-port="w2b"] [data-k="vmag"]', W4 = '#fpTbl tr[data-port="w4b"] [data-k="vph"]', W4V = '#fpTbl tr[data-port="w4b"] [data-k="vmag"]';
const FOOTER_HELP = 'footer a[href="help.html"]';
// the study's fields as a person meets them, the element with focus, and what the card says can be done
const READ_FIELDS = `(() => {
  const f = [...document.querySelectorAll(${JSON.stringify(FIELDS)})], a = document.activeElement, row = a && a.closest && a.closest('tr[data-port]');
  return { n: f.length, disabled: f.filter(i => i.disabled).length, activeIsField: f.includes(a),
    active: a === document.body ? 'body' : row ? row.dataset.port + ':' + a.dataset.k : (a.id || a.tagName.toLowerCase()),
    caption: document.querySelector('#fpTbl caption').textContent, status: document.querySelector('#fpStatus').textContent,
    narrow: matchMedia(${JSON.stringify(NARROW_Q)}).matches, width: innerWidth, resets: SWFourPortUI.state().resetAt || 0 };
})()`;
// every click from here on (the footer link's navigation stopped), and every time a study field gets focus
const WATCH = `(() => { window.__clicks = []; window.__fieldFocus = 0;
  document.addEventListener('click', e => { window.__clicks.push(e.target.id || e.target.tagName.toLowerCase()); if (e.target.closest(${JSON.stringify(FOOTER_HELP)})) e.preventDefault(); }, true);
  document.addEventListener('focusin', e => { if (e.target.matches(${JSON.stringify(FIELDS)})) window.__fieldFocus++; }, true);
  return true; })()`;
const WORK = `({ made: window.__workers.made, posts: window.__workers.posts.length, terminated: window.__workers.terminated, fetches: window.__fetches.length })`;
// a real press and release at the centre of the element: what got the click, and how far the element moved
async function press(p, sel, how) {
  const b = await p.evaluate(`(async () => { window.__clicks = []; const e = document.querySelector(${JSON.stringify(sel)}); e.scrollIntoView({ block: 'center' }); await ${FRAMES};
    const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top }; })()`);
  if (how === 'touch') {
    await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x, y: b.y }] });
    await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: b.x, y: b.y });
    await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: b.x, y: b.y, button: 'left', clickCount: 1 });
    await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: b.x, y: b.y, button: 'left', clickCount: 1 });
  }
  await p.evaluate(FRAMES);
  await new Promise(r => setTimeout(r, 400));   // a tap's click follows the touch
  const a = await p.evaluate(`({ top: document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect().top, clicks: window.__clicks.slice() })`);
  return { clicks: a.clicks, moved: Math.abs(a.top - b.top) };
}
// text typed into the field that has focus, as the browser's text input gives it
const typeInFocus = async (p, text) => { await p.evaluate('(document.activeElement.select(), true)'); await p.type(text); };
async function runByPress(p, how) {
  const r = await press(p, '#fpRun', how);
  assert.ok(r.clicks.includes('fpRun'), 'Run the study answers the first press: ' + JSON.stringify(r.clicks));
  await p.until(`document.querySelector('#fourPortCard').dataset.phase === 'done'`, 30000);
  return settled(p);
}
const NARROW_STATUS = /The currents and the work of the drive below, from Y alone\. In a window 640 px wide or less the drive and the elevation are shown but cannot be typed; a wider window, as on a tablet or a computer, has the fields\./;
const CAPTION_NARROW = 'Drive and response at the four ports (peak phasors).';
const CAPTION_WIDE = CAPTION_NARROW + ' Edit the volts and the phase of any port.';

for (const vp of [{ name: 'phone 360 × 780, touch', width: 360, height: 780, mobile: true, how: 'touch' }, { name: 'window 640 × 900, mouse', width: 640, height: 900, mobile: false, how: 'mouse' }]) {
  test(vp.name + ': the drive and the elevation are shown, not typed; Run, Model’s drive, the raw Y and the footer answer the first press; no work', opts, async () => {
    const p = await browser.page({ width: vp.width, height: vp.height, mobile: vp.mobile, fresh: true, setup: INSTRUMENT });
    try {
      await openFourSquare(p);
      await p.evaluate(WATCH);
      // Run the study by a press: the model's drive, its currents and work, the full readout at the default elevation
      const s0 = await runByPress(p, vp.how);
      assert.deepEqual(s0.fields, NOMINAL); assert.equal(s0.elev, '24.5');
      checkFigures(vp.name + ': the bundled drive', s0, reference(NOMINAL, 24.5), 24.5);
      const shown = await p.evaluate(`({ cells: [...document.querySelectorAll('#fpTbl td[data-k="imag"], #fpTbl td[data-k="work"]')].map(td => td.textContent), total: document.querySelector('#fpTotal').textContent, y: document.querySelectorAll('#fpY tbody td').length })`);
      assert.ok(shown.cells.length === 8 && shown.cells.every(c => /^\d+\.\d{3}$/.test(c)), 'currents and work: ' + shown.cells);
      assert.match(shown.total, /^Total accepted work: \d+\.\d{3} mW/); assert.equal(shown.y, 20, 'the raw Y is there');
      let F = await p.evaluate(READ_FIELDS);
      assert.equal(F.narrow, true); assert.equal(F.n, 9);
      assert.equal(F.disabled, 9, 'the eight drive fields and the elevation are shown, not typed');
      assert.equal(F.caption, CAPTION_NARROW); assert.match(F.status, NARROW_STATUS);
      assert.doesNotMatch(F.status + F.caption, /Change a drive below|Edit the volts/);
      const look = await p.evaluate(`[document.querySelector('#fpElev'), document.querySelector(${JSON.stringify(W1)})].map(e => getComputedStyle(e).opacity)`);
      assert.deepEqual(look, ['1', '1'], 'values, not dimmed fields');
      await p.evaluate(COUNT_MM);
      const w0 = await p.evaluate(WORK);
      // a press on a drive field or on the elevation: no focus (so no keyboard), and nothing can be typed
      for (const sel of [W1, W4V, '#fpElev']) {
        await press(p, sel, vp.how);
        F = await p.evaluate(READ_FIELDS);
        assert.equal(F.activeIsField, false, sel + ': no focus (' + F.active + ')');
        await p.type('9');
        const s = await p.evaluate(READ_STEER);
        assert.deepEqual(s.fields, NOMINAL, sel + ': nothing typed'); assert.equal(s.elev, '24.5');
      }
      assert.equal(await p.evaluate('window.__fieldFocus'), 0, 'no study field ever had focus');
      // Tab passes over them: from Model’s drive straight to the raw Y
      await p.evaluate(`(document.querySelector('#fpReset').focus(), true)`);
      await p.key('Tab', 'Tab', 9);
      assert.equal(await p.evaluate(`document.activeElement === document.querySelector('#fpY summary')`), true, 'Tab skips the elevation');
      await p.evaluate('(document.activeElement.blur(), true)');
      // Model’s drive: the first press reaches it (its counter moves once), nothing moves under it
      const r0 = (await p.evaluate(READ_FIELDS)).resets;
      let r = await press(p, '#fpReset', vp.how);
      assert.equal((await p.evaluate(READ_FIELDS)).resets, r0 + 1, 'the first press reached Model’s drive: ' + JSON.stringify(r.clicks));
      assert.ok(r.clicks.includes('fpReset') && r.moved < 1, JSON.stringify(r));
      const s1 = await settled(p);
      assert.deepEqual(s1.fields, NOMINAL); assert.equal(s1.text, s0.text);
      // the raw Y: the first press opens it, the next closes it
      r = await press(p, '#fpY summary', vp.how);
      assert.equal(await p.evaluate(`document.querySelector('#fpY').open`), true, 'the first press opened the raw Y: ' + JSON.stringify(r));
      assert.ok(r.moved < 1, JSON.stringify(r));
      await press(p, '#fpY summary', vp.how);
      assert.equal(await p.evaluate(`document.querySelector('#fpY').open`), false);
      // the footer's Help link
      r = await press(p, FOOTER_HELP, vp.how);
      assert.ok(r.clicks.includes('a') && r.moved < 1, 'the footer link got the first press: ' + JSON.stringify(r));
      // none of it solved, posted or fetched anything; Model’s drive made its one pattern
      const mm = await p.evaluate(`window.__mm`);
      for (const k of ['solve', 'analyze', 'analyzeSolved', 'buildMesh', 'solvedMesh']) assert.equal(mm[k], 0, k);
      assert.equal(mm.makePattern, 1, 'one pattern, for Model’s drive');
      assert.deepEqual(await p.evaluate(WORK), w0, 'no worker made, no message, no fetch');
    } finally { await p.close(); }
  });
}

for (const vp of [{ name: 'window 641 × 900, mouse', width: 641, height: 900, mobile: false, how: 'mouse' }, { name: 'touch tablet 800 × 1280', width: 800, height: 1280, mobile: true, how: 'touch' },
  { name: 'desktop 1280 × 900, mouse', width: 1280, height: 900, mobile: false, how: 'mouse' }]) {
  test(vp.name + ': the fields are typed; with a drive field in focus, Model’s drive, the raw Y, the elevation and the footer answer the first press', opts, async () => {
    const p = await browser.page({ width: vp.width, height: vp.height, mobile: vp.mobile, fresh: true, setup: INSTRUMENT });
    try {
      await openFourSquare(p);
      await p.evaluate(WATCH);
      await runByPress(p, vp.how);
      const F = await p.evaluate(READ_FIELDS);
      assert.equal(F.narrow, false); assert.equal(F.disabled, 0, 'every field takes input');
      assert.equal(F.caption, CAPTION_WIDE); assert.match(F.status, /Change a drive below: the currents and the work follow at once, from Y alone\./);
      await p.evaluate(COUNT_MM);
      const w0 = await p.evaluate(WORK);
      let edits = 0;
      // the drive field focused by a press, a phase typed: the field keeps focus until the next press
      const edit = async () => {
        await press(p, W1, vp.how);
        assert.equal((await p.evaluate(READ_FIELDS)).active, 'w1b:vph', 'the press focused the drive field');
        await typeInFocus(p, '-73'); edits++;
        const s = await settled(p);
        assert.equal(s.fields[0][1], '-73');
        return s;
      };
      const s73 = await edit();
      checkFigures(vp.name + ': w1 at −73°', s73, reference([[NOMINAL[0][0], '-73'], NOMINAL[1], NOMINAL[2], NOMINAL[3]], 24.5), 24.5);
      const r0 = (await p.evaluate(READ_FIELDS)).resets;
      let r = await press(p, '#fpReset', vp.how); edits++;
      assert.equal((await p.evaluate(READ_FIELDS)).resets, r0 + 1, 'the first press reached Model’s drive: ' + JSON.stringify(r));
      assert.ok(r.moved < 1, 'Model’s drive did not move under the press: ' + JSON.stringify(r));
      assert.deepEqual((await settled(p)).fields, NOMINAL);
      await edit();
      r = await press(p, '#fpY summary', vp.how);
      assert.equal(await p.evaluate(`document.querySelector('#fpY').open`), true, 'the first press opened the raw Y: ' + JSON.stringify(r));
      assert.ok(r.moved < 1, JSON.stringify(r));
      await p.evaluate(`(document.querySelector('#fpY').open = false, true)`);
      await edit();
      r = await press(p, '#fpElev', vp.how);
      assert.equal((await p.evaluate(READ_FIELDS)).active, 'fpElev', 'the first press focused the elevation: ' + JSON.stringify(r));
      assert.ok(r.moved < 1, JSON.stringify(r));
      await typeInFocus(p, '40'); edits++;
      const s40 = await settled(p);
      assert.equal(s40.elev, '40'); assert.equal(s40.raw.el, 40);
      await edit();
      r = await press(p, FOOTER_HELP, vp.how);
      assert.ok(r.clicks.includes('a') && r.moved < 1, 'the footer link got the first press: ' + JSON.stringify(r));
      // Tab from Model’s drive reaches the elevation at this width
      await p.evaluate(`(document.querySelector('#fpReset').focus(), true)`);
      await p.key('Tab', 'Tab', 9);
      assert.equal(await p.evaluate(`document.activeElement.id`), 'fpElev');
      const mm = await p.evaluate(`window.__mm`);
      for (const k of ['solve', 'analyze', 'analyzeSolved', 'buildMesh', 'solvedMesh']) assert.equal(mm[k], 0, k);
      assert.ok(mm.makePattern >= 1 && mm.makePattern <= edits, 'at most one pattern per edit: ' + mm.makePattern + ' for ' + edits);
      assert.deepEqual(await p.evaluate(WORK), w0, 'no worker made, no message, no fetch');
    } finally { await p.close(); }
  });
}

test('live: a resize or a rotation across 640 px keeps the drive, the elevation and the readout, takes focus off a field and computes nothing; a rerun stays a press', opts, async () => {
  const p = await browser.page({ width: 800, height: 1280, mobile: true, fresh: true, setup: INSTRUMENT });
  const turn = async (width, height, landscape) => {
    await p.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true, screenOrientation: landscape ? { type: 'landscapePrimary', angle: 90 } : { type: 'portraitPrimary', angle: 0 } });
    await p.until(`innerWidth === ${width} && matchMedia(${JSON.stringify(NARROW_Q)}).matches === ${width <= 640}`, 5000);
    await p.evaluate(FRAMES);
  };
  try {
    await openFourSquare(p);
    await p.evaluate(WATCH);
    await runByPress(p, 'touch');
    const ledger = await p.evaluate(LEDGER);
    // a tablet: a drive and an elevation typed after presses; the elevation keeps focus
    const d15 = [NOMINAL[0], NOMINAL[1], NOMINAL[2], [NOMINAL[3][0], String(+NOMINAL[3][1] + 15)]];
    await press(p, W4, 'touch'); await typeInFocus(p, d15[3][1]); await settled(p);
    await press(p, '#fpElev', 'touch'); await typeInFocus(p, '40');
    const s1 = await settled(p);
    checkFigures('tablet: w4 +15° at 40°', s1, reference(d15, 40), 40);
    assert.equal((await p.evaluate(READ_FIELDS)).active, 'fpElev');
    await p.evaluate(COUNT_MM);
    const w0 = await p.evaluate(WORK);
    // upright phone width: shown, not typed; the focus is gone, the values and the readout are as they were
    await turn(360, 780, false);
    let F = await p.evaluate(READ_FIELDS), s = await p.evaluate(READ_STEER);
    assert.equal(F.narrow, true); assert.equal(F.disabled, 9);
    assert.equal(F.activeIsField, false, 'the elevation let focus go: ' + F.active);
    assert.deepEqual(s.fields, d15, 'the drive as typed'); assert.equal(s.elev, '40', 'the elevation as typed');
    assert.equal(s.state, 'figures'); assert.equal(s.text, s1.text); assert.deepEqual(s.stamp, s1.stamp, 'the same readout, not computed again');
    assert.equal(F.caption, CAPTION_NARROW); assert.match(F.status, NARROW_STATUS);
    const focus0 = await p.evaluate('window.__fieldFocus');
    await press(p, '#fpElev', 'touch'); await press(p, W4, 'touch');
    assert.equal((await p.evaluate(READ_FIELDS)).activeIsField, false);
    assert.equal(await p.evaluate('window.__fieldFocus'), focus0, 'no study field got focus at this width');
    let mm = await p.evaluate(`window.__mm`);
    for (const k of ['solve', 'analyze', 'analyzeSolved', 'buildMesh', 'solvedMesh', 'makePattern']) assert.equal(mm[k], 0, k + ' for a resize');
    assert.deepEqual(await p.evaluate(WORK), w0);
    // the phone turned sideways (780 px, wider than 640): the fields again, the values as they were, nothing computed
    await turn(780, 360, true);
    F = await p.evaluate(READ_FIELDS); s = await p.evaluate(READ_STEER);
    assert.equal(F.narrow, false); assert.equal(F.disabled, 0);
    assert.equal(F.caption, CAPTION_WIDE);
    assert.deepEqual(s.fields, d15); assert.equal(s.elev, '40'); assert.deepEqual(s.stamp, s1.stamp);
    assert.equal((await p.evaluate(`window.__mm`)).makePattern, 0, 'nothing computed for a rotation');
    await press(p, W2, 'touch');
    assert.equal((await p.evaluate(READ_FIELDS)).active, 'w2b:vmag');
    await typeInFocus(p, '1.5059');
    const d2 = [d15[0], ['1.5059', d15[1][1]], d15[2], d15[3]];
    const s2 = await settled(p);
    checkFigures('sideways: w2 × 0.5', s2, reference(d2, 40), 40);
    assert.equal((await p.evaluate(`window.__mm`)).makePattern, 1, 'one pattern for the one edit');
    // turned upright again while the field has focus: focus goes, the value stays
    await turn(360, 780, false);
    F = await p.evaluate(READ_FIELDS); s = await p.evaluate(READ_STEER);
    assert.equal(F.activeIsField, false, 'focus left the field: ' + F.active); assert.equal(F.disabled, 9);
    assert.deepEqual(s.fields, d2); assert.deepEqual(s.stamp, s2.stamp);
    // Model’s drive by a press: the model's drive back, the elevation as typed
    const r = await press(p, '#fpReset', 'touch');
    assert.ok(r.clicks.includes('fpReset') && r.moved < 1, JSON.stringify(r));
    const s3 = await settled(p);
    assert.deepEqual(s3.fields, NOMINAL); assert.equal(s3.elev, '40');
    checkFigures('upright: the model’s drive at 40°', s3, reference(NOMINAL, 40), 40);
    // a refused elevation typed in a wider window stays as typed, with its reason
    await turn(800, 1280, false);
    await press(p, '#fpElev', 'touch'); await typeInFocus(p, '0');
    assert.equal((await settled(p)).state, 'bad-elevation');
    await turn(360, 780, false);
    s = await p.evaluate(READ_STEER);
    assert.equal(s.state, 'bad-elevation'); assert.equal(s.elev, '0');
    assert.equal((await p.evaluate(READ_FIELDS)).activeIsField, false);
    assert.equal(await p.evaluate(`document.querySelector('#fpElev').classList.contains('bad')`), true);
    // in all of this: no solve, no job, no fetch, nothing written; patterns only for the two edits that needed one
    mm = await p.evaluate(`window.__mm`);
    for (const k of ['solve', 'analyze', 'analyzeSolved', 'buildMesh', 'solvedMesh']) assert.equal(mm[k], 0, k);
    assert.equal(mm.makePattern, 2, 'the w2 edit and Model’s drive; a refused elevation evaluates nothing');
    assert.deepEqual(await p.evaluate(WORK), w0, 'no worker made, no message, no fetch');
    const after = await p.evaluate(LEDGER);
    for (const k of UNCHANGED) assert.equal(after[k], ledger[k], k);
    // a rerun stays explicit: a change clears the study, and a press on Run the study at this width runs it again
    gone('a frequency change', await p.evaluate(EDIT_THEN_READ('#cFreq', '7.15')));
    await p.evaluate(EDIT_THEN_READ('#cFreq', '7.1'));
    await p.until(CALC_DONE, 90000);
    assert.equal(await p.evaluate(`document.querySelector('#fpRun').disabled`), false);
    const s4 = await runByPress(p, 'touch');
    assert.deepEqual(s4.fields, NOMINAL); assert.equal(s4.elev, '24.5');
    checkFigures('upright: a new study', s4, reference(NOMINAL, 24.5), 24.5);
    assert.equal((await p.evaluate(READ_FIELDS)).disabled, 9);
  } finally { await p.close(); }
});
