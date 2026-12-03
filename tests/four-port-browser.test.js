// Real headless Chromium checks of the opt-in four-port voltage-drive study (fourport.js, fourport-ui.js) on the
// bundled 40 m four-square: its numbers against fresh unmodified solves, the page's own per-source table and the
// answer of the page's own solve worker to Calculate (full precision; unit drives bit for bit), drive
// edits without any solve or worker message, no default work, invalidation with no stale numbers left on screen,
// late replies, duplicate runs, worker loss, a broken worker script and a page without workers, desktop and narrow
// phone, the presentation, and nothing written into the model, Results, a share link or a saved file.
// Run from the repository root:  SW_REQUIRE_CHROMIUM=1 node --test tests/four-port-browser.test.js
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
const NO_WORKER_TEXT = 'This browser could not start a background worker for the study, and the study does not run on the page itself. Nothing was computed or changed.';

const opts = { skip: skip(), timeout: 300000 };
const CALC_DONE = `document.querySelector('#status .pill')?.textContent === 'Calculated'`;
const PICK_EXAMPLE = name => `(() => {
  const menu = document.querySelector('#exampleSel');
  const o = [...menu.options].find(x => x.textContent.startsWith(${JSON.stringify(name)}));
  menu.value = o.value;
  menu.dispatchEvent(new Event('change', { bubbles: true }));
  return o.textContent;
})()`;
// Counts every Worker the page makes, every message posted to one (by kind: blob URLs are not readable, so the study's
// worker is recognised by its message) and every terminate(); logs every fetch(). window.__fpHook lets a test hold a
// study message back (delay, ms) or lose the study's worker (lose) when its job is posted.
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
const NO_WORKER = async send => {
  await INSTRUMENT(send);
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "Object.defineProperty(window, 'Worker', { value: undefined, configurable: true, writable: true });" });
};
const link = async (model, f) => SWShare.encode({ model, calcFreq: f, view: {} });

// independent numbers and formats (never the page's helpers)
const wrap = d => { let a = d % 360; if (a <= -180) a += 360; if (a > 180) a -= 360; return a === 0 ? 0 : a; };
const deg1 = d => { let r = Math.round(wrap(d) * 10) / 10; if (r <= -180) r = 180; if (r === 0) r = 0; return r.toFixed(1); };
const angle = (re, im) => Math.atan2(im, re) * 180 / Math.PI;
const fixed3 = x => { const t = x.toFixed(3); return /^-0\.0+$/.test(t) ? t.slice(1) : t; };
const expMA = (re, im) => fixed3(Math.hypot(re, im) * 1000);
const expMW = p => fixed3(p * 1000);

// the study's card as the page shows it
const READ_STUDY = `(() => {
  const card = document.querySelector('#fourPortCard');
  if (!card) return null;
  const rows = [...card.querySelectorAll('#fpTbl tbody tr[data-port]')].map(tr => {
    const cell = k => tr.querySelector('[data-k="' + k + '"]');
    return { port: tr.dataset.port, vmag: cell('vmag').value, vph: cell('vph').value, bad: cell('vmag').classList.contains('bad') || cell('vph').classList.contains('bad'),
      imag: cell('imag').textContent.trim(), irel: cell('irel').textContent.trim(), iph: cell('iph').textContent.trim(), work: cell('work').textContent.trim(),
      ire: cell('imag').dataset.re, iim: cell('imag').dataset.im, p: cell('work').dataset.w, neg: cell('work').classList.contains('fpneg') };
  });
  const total = card.querySelector('#fpTotal'), run = card.querySelector('#fpRun'), wrapEl = card.querySelector('.tscroll'), rect = card.getBoundingClientRect();
  return { phase: card.dataset.phase, hidden: card.hidden, mounted: !!run, rows, table: !!card.querySelector('#fpTbl'),
    total: total ? total.textContent.trim() : '', totalW: total ? total.dataset.w : undefined,
    pill: (card.querySelector('#fpStatus .pill') || {}).textContent || '', status: (card.querySelector('#fpStatus') || {}).textContent || '',
    runText: run ? run.textContent : '', runDisabled: run ? run.disabled : null,
    notes: [...card.querySelectorAll('#fpNotes li')].map(li => li.textContent), diag: [...card.querySelectorAll('#fpDiag li')].map(li => li.textContent),
    text: card.textContent, sw: document.documentElement.scrollWidth, vw: innerWidth, right: Math.round(rect.right),
    tsw: wrapEl ? wrapEl.scrollWidth : 0, tcw: wrapEl ? wrapEl.clientWidth : 0 };
})()`;
const SET_DRIVE = (port, k, value) => `(() => {
  const inp = document.querySelector('#fpTbl tr[data-port="${port}"] [data-k="${k}"]');
  inp.value = ${JSON.stringify(String(value))};
  const t0 = performance.now();
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  return performance.now() - t0;   // the page's whole answer to the edit: I = Y·V, the work, the table
})()`;
// a model field as a person edits it (the page's own handlers), then the card at once, in the same task
const EDIT_THEN_READ = (sel, value, ev = 'input') => `(() => {
  const el = document.querySelector(${JSON.stringify(sel)});
  el.value = ${JSON.stringify(String(value))};
  el.dispatchEvent(new Event(${JSON.stringify(ev)}, { bubbles: true }));
  return ${READ_STUDY};
})()`;
// what the study must never change, as a person gets it out of the page: the share link's payload (what the Share
// button hands to SWShare.encode) and the .maa text the Save button writes, the Results list, the per-source table,
// every model field; and the study's own traffic so far
const COUNTS = `({ posts: window.__workers ? window.__workers.posts.slice() : [], fetches: window.__fetches.slice() })`;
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
    fields: [...document.querySelectorAll('input, select, textarea')].filter(e => !e.closest('#fourPortCard') && e.id !== 'shareLink').map(e => e.id + '=' + (e.type === 'checkbox' ? e.checked : e.value)).join('|'),
    posts: window.__workers ? window.__workers.posts.slice() : [], fetches: window.__fetches.slice() };
})()`;
const UNCHANGED = ['share', 'shared', 'maa', 'f', 'hist', 'src', 'fields'];
const studyPosts = l => l.posts.filter(k => k === 'four-port').length;

// a fresh unmodified solve of a drive typed as volts and phase strings, the rows in the given order
function solveTyped(drive, rows = PORTS) {
  const m = JSON.parse(JSON.stringify(FOUR_SQ_NUM));
  m.sources = rows.map(pos => { const d = drive[PORTS.indexOf(pos)]; return { pos, mag: Number(d[0]), phase: Number(d[1]), ratio: 1 }; });
  const r = MM.solve(m, 7.1);
  return PORTS.map(pos => r.sources.find(s => s.spec === pos)).concat([{ Pin: r.Pin }]);
}
// the protocol's gate, and the card's text, against a fresh solve
function checkAgainst(label, st, fresh) {
  const src = fresh.slice(0, 4);
  const peakI = Math.max(...src.map(s => Math.hypot(s.Ir, s.Ii))), peakP = Math.max(...src.map(s => Math.abs(s.P)));
  const floor = Math.max(1e-12, 1e-10 * peakI);
  const workFloor = Math.max(1e-15, 1e-10 * src.reduce((t, s) => t + Math.hypot(s.Ir, s.Ii) * s.V / 2, 0));
  assert.equal(st.phase, 'done', label);
  assert.deepEqual(st.rows.map(r => r.port), PORTS, label + ': physical order');
  st.rows.forEach((row, k) => {
    const s = src[k], ire = +row.ire, iim = +row.iim, p = +row.p, mag = Math.hypot(s.Ir, s.Ii);
    assert.ok(Math.hypot(ire - s.Ir, iim - s.Ii) <= 1e-12 + 1e-10 * peakI, label + ' ' + row.port + ' current ' + [ire, iim] + ' vs ' + [s.Ir, s.Ii]);
    assert.ok(Math.abs(p - s.P) <= 1e-12 + 1e-10 * peakP, label + ' ' + row.port + ' work ' + p + ' vs ' + s.P);
    if (mag <= floor) {
      assert.equal(row.iph, '–', label + ' ' + row.port + ': no phase for a negligible current');
      assert.ok(Math.hypot(ire, iim) <= floor, label + ' ' + row.port + ' shown current is negligible too');
    } else {
      assert.equal(row.imag, expMA(s.Ir, s.Ii), label + ' ' + row.port + ' |I| mA');
      assert.equal(row.iph, deg1(angle(s.Ir, s.Ii)), label + ' ' + row.port + ' ∠I');
    }
    assert.equal(row.work, expMW(s.P), label + ' ' + row.port + ' work mW');
    assert.equal(row.neg, s.P < 0 && -s.P > workFloor, label + ' ' + row.port + ' returned work marked');
    // relative phase against w1b
    const r0 = src[0], m0 = Math.hypot(r0.Ir, r0.Ii);
    if (m0 <= floor || mag <= floor) assert.equal(row.irel, '–', label + ' ' + row.port + ' ∠I vs w1b');
    else assert.equal(row.irel, k === 0 ? '0.0' : deg1(angle(s.Ir, s.Ii) - angle(r0.Ir, r0.Ii)), label + ' ' + row.port + ' ∠I vs w1b');
  });
  const tot = fresh[4].Pin;
  assert.ok(Math.abs(+st.totalW - tot) <= 1e-12 + 1e-10 * peakP, label + ' total ' + st.totalW + ' vs ' + tot);
  if (src.every(s => s.V === 0)) assert.match(st.total, /^No drive: all four ports at 0 V/);
  else assert.ok(st.total.includes(expMW(tot) + ' mW'), label + ' total text ' + st.total);
}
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
  const st = await p.evaluate(READ_STUDY);
  assert.equal(st.phase, phase, st.status);
  return st;
};
const NOMINAL = PORTS.map(pos => { const s = FOUR_SQ_NUM.sources.find(x => x.pos === pos); return [String(s.mag), String(s.phase)]; });
const noStale = (label, st) => {
  assert.equal(st.table, false, label + ': no numbers of the study left on screen');
  assert.equal(st.rows.length, 0, label);
  assert.doesNotMatch(st.text, /Total accepted work|κ₁|mA peak/, label);
};

let browser;
test.before(async () => { if (!skip()) browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });

test('desktop: the study matches fresh solves and the per-source table for every protocol drive; edits solve nothing and change nothing', opts, async () => {
  const p = await browser.page({ width: 1280, height: 900, fresh: true, setup: INSTRUMENT });
  try {
    await openFourSquare(p);
    const before = await p.evaluate(LEDGER);
    assert.equal(studyPosts(before), 0, 'no study job before the button is pressed');
    assert.ok(!before.fetches.some(u => /fourport/.test(u)), 'nothing fetched for the study before the button is pressed');

    // one press, timed from the click to the numbers on screen
    await p.evaluate(`(() => { const card = document.querySelector('#fourPortCard'); window.__fpT0 = performance.now(); window.__fpT1 = null;
      new MutationObserver((l, o) => { if (card.dataset.phase === 'done') { window.__fpT1 = performance.now(); o.disconnect(); } }).observe(card, { attributes: true, attributeFilter: ['data-phase'] }); return true; })()`);
    const st = await runStudy(p);
    const runMs = await p.evaluate(`window.__fpT1 - window.__fpT0`);
    console.log('[four-port perf] desktop worker run, click to numbers: ' + runMs.toFixed(1) + ' ms');
    assert.ok(runMs < 2000, 'worker run within the 2 s budget: ' + runMs);
    checkAgainst('nominal', st, solveTyped(NOMINAL));
    assert.deepEqual(st.rows.map(r => [r.vmag, r.vph]), NOMINAL, 'the model’s drive in the fields');
    assert.match(st.diag.join(' '), /κ₁\(A\) = 14,859 for the 68 × 68 impedance matrix and κ₁\(Y\) = 6\.20/);
    assert.match(st.diag.join(' '), /all positive/);
    assert.match(st.text, /solved over a perfect mirror/);
    assert.match(st.text, /0 V at a port is an ideal short across its gap/);
    // the page's own Calculate table shows the same current and work at its precision
    const src = await p.evaluate(`[...document.querySelectorAll('#srcRes table tr')].slice(1).map(tr => [...tr.cells].map(c => c.textContent.trim()))`);
    assert.equal(src.length, 4);
    for (const cells of src) {
      const row = st.rows.find(r => r.port === cells[0]);
      assert.equal(Math.hypot(+row.ire, +row.iim).toFixed(4), cells[4], cells[0] + ' |I| A as in Calculate');
      assert.equal((+row.p).toFixed(4), cells[cells.length - 1], cells[0] + ' Power W as in Calculate');
    }
    const mid = await p.evaluate(LEDGER);
    assert.equal(studyPosts(mid), 1, 'one study job for one press');
    assert.deepEqual(mid.fetches.filter(u => /fourport|engine/.test(u)).slice(-2), ['engine.js', 'fourport.js']);

    // every drive of the protocol, typed into the fields: replayed as I = Y·V, never solved
    await p.evaluate(`(() => { window.__solves = 0; const s = MM.solve; MM.solve = (...a) => { window.__solves++; return s(...a); }; return true; })()`);
    const unit = q => { const r = solveTyped(PORTS.map((_, k) => (k === q ? ['1', '0'] : ['0', '0']))); return r.slice(0, 4).map(s => [s.Ir, s.Ii]); };
    const col0 = unit(0), col1 = unit(1), y11 = col0[0], y12 = col1[0];
    const a = Math.min(0.1, Math.hypot(...y12) / (2 * Math.abs(y11[0])));
    const antiPh = angle(-y12[0], -y12[1]);
    const nul = [-(y12[0] * y11[0] + y12[1] * y11[1]) / (y11[0] ** 2 + y11[1] ** 2), -(y12[1] * y11[0] - y12[0] * y11[1]) / (y11[0] ** 2 + y11[1] ** 2)];
    const w4 = NOMINAL[3], w2 = NOMINAL[1];
    const drives = [
      ['w4 +15°', [NOMINAL[0], NOMINAL[1], NOMINAL[2], [w4[0], String(+w4[1] + 15)]]],
      ['w2 × 0.5', [NOMINAL[0], [String(+w2[0] * 0.5), w2[1]], NOMINAL[2], [w4[0], String(+w4[1] + 15)]]],
      ['w3 at 0 V', [NOMINAL[0], NOMINAL[1], ['0', NOMINAL[2][1]], NOMINAL[3]]],
      ['all zero', PORTS.map(() => ['0', '0'])],
      ['reverse work at w1', [[String(a), String(antiPh)], ['1', '0'], ['0', '0'], ['0', '0']]],
      ['current null at w1', [[String(Math.hypot(...nul)), String(angle(...nul))], ['1', '0'], ['0', '0'], ['0', '0']]]
    ];
    let shown = NOMINAL.map(d => d.slice());
    const replayMs = [];
    for (const [label, V] of drives) {
      for (let k = 0; k < 4; k++) for (const [j, key] of [[0, 'vmag'], [1, 'vph']]) {
        if (shown[k][j] === V[k][j]) continue;
        replayMs.push(await p.evaluate(SET_DRIVE(PORTS[k], key, V[k][j])));
      }
      shown = V.map(d => d.slice());
      const s = await p.evaluate(READ_STUDY);
      checkAgainst(label, s, solveTyped(V));
      if (label === 'w3 at 0 V') assert.ok(s.notes.some(n => /^w3b: 0 V, an ideal short across its gap/.test(n)) && +s.rows[2].p === 0);
      if (label === 'reverse work at w1') {
        assert.ok(+s.rows[0].p < 0 && +s.totalW > 0, 'returned work at w1, positive total');
        assert.ok(s.notes.some(n => /^w1b returns .* A returned power at one port is not a negative total\.$/.test(n)), s.notes.join(' | '));
        assert.match(s.total, /^Total accepted work: 11\.223 mW/);
      }
      if (label === 'current null at w1') assert.ok(s.notes.some(n => /^w1b: negligible current, so its phase is withheld/.test(n)), s.notes.join(' | '));
    }
    replayMs.sort((x, y) => x - y);
    console.log('[four-port perf] desktop drive edit (input event to numbers), median of ' + replayMs.length + ': ' + replayMs[replayMs.length >> 1].toFixed(3) + ' ms, max ' + replayMs[replayMs.length - 1].toFixed(3) + ' ms');
    assert.ok(replayMs[replayMs.length >> 1] <= 2, 'replay within the 2 ms budget');
    // an unreadable field: the numbers go, nothing else happens; the model's drive comes back with its button
    await p.evaluate(SET_DRIVE('w2b', 'vmag', 'abc'));
    const bad = await p.evaluate(READ_STUDY);
    assert.ok(bad.rows[1].bad); assert.ok(bad.rows.every(r => r.imag === '–' && r.work === '–'));
    assert.match(bad.total, /^Enter a number in every drive field/);
    await p.evaluate(`document.querySelector('#fpReset').click()`);
    checkAgainst('model’s drive again', await p.evaluate(READ_STUDY), solveTyped(NOMINAL));
    const after = await p.evaluate(LEDGER);
    assert.equal(await p.evaluate(`window.__solves`), 0, 'no drive edit solved anything on the page');
    assert.deepEqual(after.posts, mid.posts, 'no drive edit posted anything to any worker');
    for (const k of UNCHANGED) assert.equal(after[k], before[k], k + ' unchanged by the study');
    assert.ok(before.share && before.maa && before.shared, 'the share payload and the .maa text were captured');
  } finally { await p.close(); }
});

// every answer of the page's own solve worker to Calculate, as the page receives it (a listener beside the page's own)
const CAPTURE_CALC = async send => {
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
    window.__calc = [];
    const W = window.Worker; if (!W) return;
    window.Worker = function (url, o) {
      const w = new W(url, o);
      w.addEventListener('message', e => { const d = e.data; if (d && d.ok && d.data && d.data.stage === 'done' && Array.isArray(d.data.sources))
        window.__calc.push({ f: d.data.f, Pin: d.data.Pin, sources: d.data.sources.map(s => ({ spec: s.spec, Ir: s.Ir, Ii: s.Ii, P: s.P, V: s.V })) }); });
      return w;
    };
    window.Worker.prototype = W.prototype;
  })();` });
};
// the drive typed into the model's source table, row by row as the rows stand
const SET_MODEL_DRIVE = V => `(() => { const V = ${JSON.stringify(V)}, P = ${JSON.stringify(PORTS)};
  document.querySelectorAll('#srcTbl tbody tr').forEach(tr => {
    const k = P.indexOf(tr.querySelector('input[data-c="pos"]').value);
    for (const [c, v] of [['mag', V[k][0]], ['phase', V[k][1]]]) { const i = tr.querySelector('input[data-c="' + c + '"]'); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); }
  });
  return true; })()`;
async function calculateInPage(p) {
  const h0 = await p.evaluate(`document.querySelectorAll('#resTbl tbody tr').length`), c0 = await p.evaluate(`window.__calc.length`);
  await p.evaluate(`document.querySelector('#calcBtn').click()`);
  await p.until(`document.querySelectorAll('#resTbl tbody tr').length > ${h0} && ${CALC_DONE} && window.__calc.length > ${c0}`, 90000);
  const raw = await p.evaluate(`window.__calc[window.__calc.length - 1]`);
  assert.equal(raw.f, 7.1);
  return PORTS.map(pos => raw.sources.find(s => s.spec === pos)).concat([{ Pin: raw.Pin }]);
}

test('desktop: every protocol drive against a fresh Calculate of the page itself, full precision; unit drives bit for bit', opts, async () => {
  const p = await browser.page({ width: 1280, height: 900, fresh: true, setup: CAPTURE_CALC });
  try {
    await openFourSquare(p);
    await runStudy(p);
    const unitV = j => PORTS.map((_, k) => (k === j ? ['1', '0'] : ['0', '0']));
    const w4 = NOMINAL[3], w2 = NOMINAL[1];
    const drives = [
      ['nominal', NOMINAL],
      ['w4 +15°', [NOMINAL[0], NOMINAL[1], NOMINAL[2], [w4[0], String(+w4[1] + 15)]]],
      ['w2 × 0.5', [NOMINAL[0], [String(+w2[0] * 0.5), w2[1]], NOMINAL[2], NOMINAL[3]]],
      ['w3 at 0 V', [NOMINAL[0], NOMINAL[1], ['0', NOMINAL[2][1]], NOMINAL[3]]],
      ['all zero', PORTS.map(() => ['0', '0'])]
    ].concat(PORTS.map((q, j) => ['unit ' + q, unitV(j)]));
    let shown = NOMINAL.map(d => d.slice());
    for (const [label, V] of drives) {
      // the drive in the study: replayed on the page, nothing solved
      for (let k = 0; k < 4; k++) for (const [j, key] of [[0, 'vmag'], [1, 'vph']]) if (shown[k][j] !== V[k][j]) await p.evaluate(SET_DRIVE(PORTS[k], key, V[k][j]));
      shown = V.map(d => d.slice());
      const replay = await p.evaluate(READ_STUDY);
      // the same text in the model's source table, then Calculate: the page's own worker answers
      await p.evaluate(SET_MODEL_DRIVE(V));
      const calc = await calculateInPage(p);
      checkAgainst(label + ' vs Calculate', replay, calc);
      if (label.startsWith('unit ')) replay.rows.forEach((r, k) => assert.ok(Object.is(+r.ire, calc[k].Ir) && Object.is(+r.iim, calc[k].Ii) && Object.is(+r.p, calc[k].P), label + ' ' + r.port + ': bit for bit'));
      // the study of the model as calculated: its fields hold the drive, and its numbers are the replay's, bit for bit
      const again = await runStudy(p);
      assert.deepEqual(again.rows.map(r => [r.vmag, r.vph]), V.map(([m, ph]) => [String(+m), String(+ph)]), label + ': the model’s drive in the fields');
      assert.deepEqual(again.rows.map(r => [r.ire, r.iim, r.p]), replay.rows.map(r => [r.ire, r.iim, r.p]), label + ': the same numbers as the replay');
      shown = again.rows.map(r => [r.vmag, r.vph]);
    }
  } finally { await p.close(); }
});

test('desktop: other source rows give the same physical ports and numbers; the asymmetric array is refused on the page', opts, async () => {
  const p = await browser.page({ width: 1280, height: 900, fresh: true, setup: INSTRUMENT });
  try {
    await openFourSquare(p);
    const first = await runStudy(p);
    // swap the first and the last source rows, position, phase and volts together: the same physical drive
    const rows0 = await p.evaluate(`[0, 3].map(i => ({ pos: document.querySelector('#s' + i + 'pos').value, phase: document.querySelector('#s' + i + 'phase').value, mag: document.querySelector('#s' + i + 'mag').value }))`);
    for (const [i, from] of [[0, 1], [3, 0]]) for (const c of ['pos', 'phase', 'mag']) await p.evaluate(EDIT_THEN_READ('#s' + i + c, rows0[from][c]));
    assert.deepEqual(await p.evaluate(`[0, 1, 2, 3].map(i => document.querySelector('#s' + i + 'pos').value)`), [rows0[1].pos, 'w1b', 'w3b', rows0[0].pos]);
    noStale('after the rows changed', await p.evaluate(READ_STUDY));
    const again = await runStudy(p);
    assert.deepEqual(again.rows.map(r => r.port), PORTS);
    assert.deepEqual(again.rows.map(r => [r.ire, r.iim, r.p, r.imag, r.iph, r.irel, r.work]), first.rows.map(r => [r.ire, r.iim, r.p, r.imag, r.iph, r.irel, r.work]), 'the same numbers bit for bit');
    assert.equal(again.totalW, first.totalW);
    // w4 shortened to 9.63 m: refused before any worker, with the reason
    const posts = studyPosts(await p.evaluate(COUNTS));
    await p.evaluate(`(() => { document.querySelector('.tab[data-tab="geometry"]').click(); return true; })()`);
    const cleared = await p.evaluate(EDIT_THEN_READ('#w3z2', '9.63'));
    noStale('after w4 was shortened', cleared);
    await p.evaluate(`document.querySelector('.tab[data-tab="calc"]').click()`);
    const refused = await runStudy(p, 'error');
    assert.equal(refused.pill, 'Not available');
    assert.equal(refused.runText, 'Run the study', 'not “Try again”: pressing again changes nothing until the model does');
    assert.match(refused.status, /Not available for this model: the wires differ \(positions, radius or segments\)\. The study takes only the bundled 40 m four-square at 7\.1 MHz/);
    noStale('refused', refused);
    assert.equal(studyPosts(await p.evaluate(COUNTS)), posts, 'nothing posted for a refused model');
  } finally { await p.close(); }
});

for (const vp of [{ name: 'desktop', width: 1280, height: 900, mobile: false }, { name: 'phone', width: 360, height: 780, mobile: true }]) {
  test(vp.name + ': no default work; every change clears the numbers at once; late answers, duplicate presses, worker loss and a broken script', opts, async () => {
    const p = await browser.page({ width: vp.width, height: vp.height, mobile: vp.mobile, fresh: true, setup: INSTRUMENT });
    try {
      await p.until(CALC_DONE, 90000);
      // default: load, calculation, an example, a frequency edit: no study job, nothing fetched or made for it
      await openFourSquare(p);
      await p.evaluate(EDIT_THEN_READ('#cFreq', '7.15'));
      await p.evaluate(EDIT_THEN_READ('#cFreq', '7.1'));
      await p.until(CALC_DONE, 90000);
      const l0 = await p.evaluate(COUNTS);
      assert.equal(studyPosts(l0), 0); assert.ok(!l0.fetches.some(u => /fourport/.test(u)));
      const idle = await p.evaluate(READ_STUDY);
      assert.equal(idle.phase, 'idle'); assert.equal(idle.runText, 'Run the study'); assert.equal(idle.runDisabled, false);
      noStale('before the first press', idle);
      const made0 = await p.evaluate(`window.__workers.made`);

      // two presses in one task: one job; the button stays disabled while it runs and while the result is current
      const dbl = await p.evaluate(`(() => { const b = document.querySelector('#fpRun'); b.click(); const d = b.disabled; b.click(); b.click(); return d; })()`);
      assert.equal(dbl, true);
      await p.until(`document.querySelector('#fourPortCard').dataset.phase === 'done'`, 30000);
      let st = await p.evaluate(READ_STUDY);
      checkAgainst(vp.name + ' nominal', st, solveTyped(NOMINAL));
      assert.equal(st.runDisabled, true); assert.equal(st.runText, 'Study is up to date');
      assert.equal(studyPosts(await p.evaluate(COUNTS)), 1);
      assert.equal(await p.evaluate(`window.__workers.made`), made0 + 1, 'one worker of its own for the job');
      assert.equal(await p.evaluate(`window.__workers.studyClosed`), 1, 'closed after its answer');
      // layout: nothing wider than the screen; the table scrolls inside its own box
      assert.ok(st.sw <= st.vw, vp.name + ': page wider than the screen ' + st.sw + ' > ' + st.vw);
      assert.ok(st.right <= st.vw, vp.name + ': card past the edge');
      if (vp.mobile) assert.ok(st.tsw >= st.tcw);
      // a level edit on this screen too
      await p.evaluate(SET_DRIVE('w2b', 'vmag', '0.5'));
      checkAgainst(vp.name + ' w2 × 0.5', await p.evaluate(READ_STUDY), solveTyped([NOMINAL[0], ['0.5', NOMINAL[1][1]], NOMINAL[2], NOMINAL[3]]));

      // every change clears the numbers in the same task, before anything is painted
      const changes = [['#cFreq', '7.15', '7.1', 'input'], ['#cEps', '14', '13', 'input'], ['#cZ0', '75', '50', 'input'], ['#cHeight', '1', '0', 'input'], ['#cNf', 'complex', 'sommerfeld', 'change']];
      for (const [sel, value, back, ev] of changes) {
        const c = await p.evaluate(EDIT_THEN_READ(sel, value, ev));
        assert.equal(c.phase, 'idle', sel); assert.equal(c.pill, 'Cleared', sel);
        assert.match(c.status, /changed, so the study’s numbers were cleared/);
        noStale(sel, c);
        const b = await p.evaluate(EDIT_THEN_READ(sel, back, ev));
        noStale(sel + ' back', b);
        assert.equal(b.phase, 'idle', 'the old numbers do not come back with the old value');
        st = await runStudy(p);
      }
      await p.until(CALC_DONE, 90000);
      // the load table, then a source's phase in the source table
      await p.evaluate(`(() => { document.querySelector('.tab[data-tab="geometry"]').click(); return true; })()`);
      noStale('load', await p.evaluate(EDIT_THEN_READ('#l0R', '12')));
      await p.evaluate(EDIT_THEN_READ('#l0R', '10'));
      await p.evaluate(`document.querySelector('.tab[data-tab="calc"]').click()`);
      await runStudy(p);
      await p.evaluate(`(() => { document.querySelector('.tab[data-tab="geometry"]').click(); return true; })()`);
      noStale('source phase', await p.evaluate(EDIT_THEN_READ('#s0phase', '-85')));
      await p.evaluate(EDIT_THEN_READ('#s0phase', String(FOUR_SQ_NUM.sources[0].phase)));
      await p.evaluate(`document.querySelector('.tab[data-tab="calc"]').click()`);
      const posts1 = studyPosts(await p.evaluate(COUNTS));

      // a reported change while the answer is held back: stopped at once, its worker closed, its late answer never shown
      await p.evaluate(`(() => { window.__fpHook = { delay: 700 }; return true; })()`);
      await p.evaluate(`document.querySelector('#fpRun').click()`);
      await p.until(`window.__workers.posts.filter(k => k === 'four-port').length === ${posts1 + 1}`, 10000);
      const closed0 = await p.evaluate(`window.__workers.studyClosed`);
      const stopped = await p.evaluate(EDIT_THEN_READ('#cFreq', '7.15'));
      assert.equal(stopped.phase, 'idle'); assert.match(stopped.status, /changed, so the study was stopped/);
      assert.equal(await p.evaluate(`window.__workers.studyClosed`), closed0 + 1, 'its worker is closed at once');
      await new Promise(r => setTimeout(r, 1500));
      noStale('late answer after a reported change', await p.evaluate(READ_STUDY));
      await p.evaluate(EDIT_THEN_READ('#cFreq', '7.1'));
      // a change the study is not told about (its invalidate() taken away for the test): the late answer is checked
      // against the model and frequency as they are when it arrives, and dropped
      await p.evaluate(`document.querySelector('#fpRun').click()`);
      await p.until(`window.__workers.posts.filter(k => k === 'four-port').length === ${posts1 + 2}`, 10000);
      await p.evaluate(`(() => { window.__inv = SWFourPortUI.invalidate; SWFourPortUI.invalidate = () => {}; return true; })()`);
      await p.evaluate(EDIT_THEN_READ('#cFreq', '7.15'));
      assert.equal((await p.evaluate(READ_STUDY)).phase, 'running', 'not told: still running');
      await p.until(`document.querySelector('#fourPortCard').dataset.phase !== 'running'`, 10000);
      const dropped = await p.evaluate(READ_STUDY);
      assert.equal(dropped.phase, 'idle'); assert.match(dropped.status, /changed while the study ran, so its answer was dropped/);
      noStale('late answer after an unreported change', dropped);
      await p.evaluate(`(() => { SWFourPortUI.invalidate = window.__inv; window.__fpHook = null; return true; })()`);
      await p.evaluate(EDIT_THEN_READ('#cFreq', '7.1'));

      // worker loss: stopped with the reason, nothing shown; Try again works
      await p.evaluate(`(() => { window.__fpHook = { lose: true }; return true; })()`);
      const lost = await runStudy(p, 'error');
      assert.equal(lost.pill, 'Stopped'); assert.match(lost.status, /background worker stopped before it answered\. Nothing was changed; run the study again\./);
      assert.equal(lost.runText, 'Try again'); assert.equal(lost.runDisabled, false);
      noStale('worker loss', lost);
      // a broken worker script (it fails as it loads): not kept; the next press fetches and makes it again
      await p.evaluate(`(() => { const make = URL.createObjectURL; URL.createObjectURL = function (b) { URL.createObjectURL = make; return make.call(URL, new Blob(['throw new Error("broken study script")'], { type: 'text/javascript' })); }; window.__fpHook = null; return true; })()`);
      const fetched = (await p.evaluate(COUNTS)).fetches.filter(u => /fourport\.js/.test(u)).length;
      const broken = await runStudy(p, 'error');
      assert.match(broken.status, /stopped before it answered/); noStale('broken script', broken);
      const fixed = await runStudy(p);
      checkAgainst(vp.name + ' after a broken script', fixed, solveTyped(NOMINAL));
      assert.equal((await p.evaluate(COUNTS)).fetches.filter(u => /fourport\.js/.test(u)).length, fetched + 2, 'fetched again after each failed script');
    } finally { await p.close(); }
  });
}

test('a page without background workers: the study is refused with the reason and never solves on the page', opts, async () => {
  const p = await browser.page({ width: 1280, height: 900, fresh: true, setup: NO_WORKER });
  try {
    await openFourSquare(p);
    assert.equal(await p.evaluate(`typeof Worker`), 'undefined');
    const before = await p.evaluate(LEDGER);
    await p.evaluate(`(() => { window.__solves = 0; const s = MM.solve; MM.solve = (...a) => { window.__solves++; return s(...a); }; return true; })()`);
    const st = await runStudy(p, 'error');
    assert.equal(st.pill, 'Not available');
    assert.ok(st.status.includes(NO_WORKER_TEXT), st.status);
    noStale('no workers', st);
    const after = await p.evaluate(LEDGER);
    assert.equal(await p.evaluate(`window.__solves`), 0, 'nothing solved on the page for the study');
    assert.ok(!after.fetches.some(u => /fourport/.test(u)), 'nothing fetched');
    for (const k of UNCHANGED) assert.equal(after[k], before[k], k);
  } finally { await p.close(); }
});

test('247 px ?embed=1: no study card, no study work; the result line as before', opts, async () => {
  const p = await browser.page({ width: 247, height: 280, url: '?embed=1' + await link(FOUR_SQ_EX, FOUR_SQ_EX.freq), fresh: true, setup: INSTRUMENT });
  try {
    await p.until(`document.querySelector('#embedBandResult')?.textContent.startsWith('7.1 MHz · SWR ')`, 90000);
    const e = await p.evaluate(`({ sw: document.documentElement.scrollWidth, vw: innerWidth, card: document.querySelector('#fourPortCard').hidden,
      inner: document.querySelector('#fourPortCard').innerHTML, run: !!document.querySelector('#fpRun'), srcRef: !!document.querySelector('#srcPhaseRef'),
      res: document.querySelector('#embedBandResult').textContent.trim(), posts: window.__workers.posts.slice(), fetches: window.__fetches.slice(), ui: SWFourPortUI.state() })`);
    assert.equal(e.card, true); assert.equal(e.inner, ''); assert.equal(e.run, false); assert.equal(e.ui, null, 'not mounted');
    assert.equal(e.srcRef, false);
    assert.ok(!e.posts.includes('four-port')); assert.ok(!e.fetches.some(u => /fourport/.test(u)));
    assert.ok(e.sw <= e.vw, '247 px: no horizontal overflow ' + e.sw + ' > ' + e.vw);
    assert.match(e.res, /^7\.1 MHz · SWR \S+ · \S+ [+−] j\S+ Ω/);
  } finally { await p.close(); }
});
