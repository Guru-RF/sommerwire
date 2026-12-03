// Real headless Chromium checks for multi-source solved current phase in the Calculate table:
// - Bundled 40 m 4-square on desktop and narrow mobile (360 px), validated against independent
//   atan2 arithmetic on raw MM.solve Ir/Ii, preserving source order and mixed-ground warning.
// - Reference switching needs zero solves and leaves solver output, history, and share link intact.
// - Global phase rotation (+140° crossing ±180°) and asymmetric drive (+15° on w4b).
// - Zero drive, scale-aware near-null target, explicitly chosen near-null reference (never 0.0,
//   never silently switched), and 0 V feed with induced current.
// - Same-gap alias disambiguation and active transmission-line unsupported plane.
// - Stale result dimming and snapshot preservation after edit and frequency change.
// - Main-thread fallback (no Worker), single-source parity, and 247 px ?embed=1 parity.
// Run from the repository root:  SW_REQUIRE_CHROMIUM=1 node --test tests/feed-current-phase-browser.test.js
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
vm.runInContext(sec('const NF_MODES', '/* ---------------- worker') +
  '\nglobalThis.__app = { EXAMPLES, normalize, numericModel, clone, S };', appCtx);
const APP = appCtx.__app;
const numeric = m => { APP.S.model = APP.normalize(APP.clone(m)); return JSON.parse(JSON.stringify(APP.numericModel())); };
const FOUR_SQ_EX = APP.EXAMPLES.find(e => e.name.startsWith('4-square'));
const FOUR_SQ_NUM = numeric(FOUR_SQ_EX);

function indepWrap(deg) {
  let a = deg % 360;
  if (a <= -180) a += 360;
  if (a > 180) a -= 360;
  return a === 0 ? 0 : a;
}
function indepFmt1(deg) {
  let r = Math.round(indepWrap(deg) * 10) / 10;
  if (r <= -180) r = 180;
  if (r === 0) r = 0;
  return r.toFixed(1);
}
const indepAbs = s => indepWrap(Math.atan2(s.Ii, s.Ir) * 180 / Math.PI);
const indepRel = (s, ref) => indepWrap(indepAbs(s) - indepAbs(ref));

const w = (x1, y1, z1, x2, y2, z2, r = 1, seg = -1) => ({
  x1: String(x1), y1: String(y1), z1: String(z1),
  x2: String(x2), y2: String(y2), z2: String(z2),
  r: String(r), seg: String(seg)
});
const link = async (model, f) => SWShare.encode({ model, calcFreq: f, view: {} });
const opts = { skip: skip(), timeout: 180000 };
const CALC_DONE = `document.querySelector('#status .pill')?.textContent === 'Calculated'`;
const NO_WORKER = async send => {
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: "Object.defineProperty(window, 'Worker', { value: undefined, configurable: true, writable: true });"
  });
};

const READ_SRC = `(() => {
  const box = document.querySelector('#srcRes');
  const sel = box.querySelector('#srcPhaseRef');
  const note = box.querySelector('#srcPhaseNote');
  const stale = box.querySelector('#srcPhaseStale');
  const rows = [...box.querySelectorAll('table tr')].map(tr =>
    [...tr.cells].map(c => ({
      text: c.textContent.trim(),
      title: c.title || '',
      aria: c.getAttribute('aria-label') || '',
      cls: c.className || ''
    }))
  );
  const tscroll = box.querySelector('.tscroll');
  const rect = box.getBoundingClientRect();
  return {
    staleCls: box.classList.contains('stale'),
    staleTitle: box.title || '',
    staleBanner: stale ? (!stale.hidden ? stale.textContent.trim() : '') : '',
    refValue: sel ? sel.value : null,
    refOptions: sel ? [...sel.options].map(o => ({ value: o.value, text: o.textContent.trim(), selected: o.selected, disabled: o.disabled })) : null,
    noteText: note ? note.textContent.trim() : '',
    head: rows[0] ? rows[0].map(c => c.text) : [],
    rows: rows.slice(1),
    sw: document.documentElement.scrollWidth,
    vw: innerWidth,
    tsw: tscroll ? tscroll.scrollWidth : 0,
    tcw: tscroll ? tscroll.clientWidth : 0,
    boxRight: Math.round(rect.right),
    histRows: document.querySelectorAll('#resTbl tbody tr').length,
    warns: [...document.querySelectorAll('#warnList li')].map(li => li.textContent.trim())
  };
})()`;

const PICK_EXAMPLE = name => `(() => {
  const menu = document.querySelector('#exampleSel');
  const o = [...menu.options].find(x => x.textContent.startsWith(${JSON.stringify(name)}));
  menu.value = o.value;
  menu.dispatchEvent(new Event('change', { bubbles: true }));
  return o.textContent;
})()`;

function fourSquareY() {
  const order = ['w1b', 'w2b', 'w3b', 'w4b'];
  const Y = Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => [0, 0]));
  for (let c = 0; c < 4; c++) {
    const m = JSON.parse(JSON.stringify(FOUR_SQ_NUM));
    m.sources = order.map((pos, k) => ({ pos, phase: 0, mag: k === c ? 1 : 0, ratio: 1 }));
    const r = MM.solve(m, FOUR_SQ_EX.freq);
    for (let row = 0; row < 4; row++) {
      const s = r.sources.find(x => x.spec === order[row]);
      Y[row][c] = [s.Ir, s.Ii];
    }
  }
  return Y;
}

let browser;
test.before(async () => { if (!skip()) browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });

test('desktop & narrow mobile: bundled 4-square matches independent atan2, keeps warnings, and switches reference with zero solves', opts, async () => {
  const raw = MM.solve(FOUR_SQ_NUM, FOUR_SQ_EX.freq);
  for (const vp of [{ name: 'desktop', width: 1280, height: 900, mobile: false }, { name: 'mobile', width: 360, height: 780, mobile: true }]) {
    const p = await browser.page({ width: vp.width, height: vp.height, mobile: vp.mobile, fresh: true });
    try {
      await p.until(CALC_DONE, 90000);
      await p.evaluate(PICK_EXAMPLE('4-square vertical array, 40 m'));
      await p.until(`${CALC_DONE} && document.querySelector('#mName').value.startsWith('4-square')`, 90000);
      await p.evaluate(`document.querySelector('.tab[data-tab="calc"]').click()`);
      await p.until(`!!document.querySelector('#srcPhaseRef')`, 15000);

      const s = await p.evaluate(READ_SRC);
      assert.equal(s.refValue, 'w1b', vp.name + ': explicit physical default w1b');
      assert.ok(s.head.includes('∠I vs w1b °'), vp.name + ': header names physical ref: ' + s.head.join(' | '));
      assert.ok(s.head.includes('∠I °'), vp.name + ': secondary absolute phase column');
      assert.ok(s.sw <= s.vw, vp.name + ': no horizontal page overflow (' + s.sw + ' > ' + s.vw + ')');
      assert.ok(s.boxRight <= s.vw + 1, vp.name + ': #srcRes fits viewport');
      assert.ok(s.warns.some(x => /Wires touching the ground/.test(x)), vp.name + ': mixed-ground warning kept');
      assert.deepEqual(s.rows.map(r => r[0].text), ['w2b', 'w1b', 'w3b', 'w4b'], vp.name + ': source order preserved');

      const col = name => s.head.indexOf(name);
      const refRaw = raw.sources[1]; // w1b
      for (let i = 0; i < 4; i++) {
        const row = s.rows[i], r0 = raw.sources[i];
        assert.equal(row[col('R Ω')].text, r0.R.toFixed(2));
        assert.equal(row[col('jX Ω')].text, r0.X.toFixed(2));
        assert.equal(row[col('|I| A')].text, Math.hypot(r0.Ir, r0.Ii).toFixed(4));
        assert.equal(row[col('Power W')].text, r0.P.toFixed(4));
        assert.equal(row[col('∠I vs w1b °')].text, indepFmt1(indepRel(r0, refRaw)), vp.name + ' rel ' + r0.spec);
        assert.equal(row[col('∠I °')].text, indepFmt1(indepAbs(r0)), vp.name + ' abs ' + r0.spec);
      }

      // Count solves & worker messages while switching reference -> MUST be zero, and share link must stay identical!
      const beforeHist = s.histRows;
      const getShare = async () => {
        await p.evaluate(`(document.querySelector('#shareLink').value = '', document.querySelector('#shareBtn').click(), true)`);
        await p.until(`document.querySelector('#shareLink').value.includes('#sw=')`, 10000);
        return p.evaluate(`(() => { const v = document.querySelector('#shareLink').value; document.querySelector('#shareClose').click(); return v.slice(v.indexOf('#')); })()`);
      };
      const shareBefore = await getShare();
      await p.evaluate(`(() => {
        window.__solveHits = 0; window.__postHits = 0;
        const origSolve = MM.solve; MM.solve = (...a) => { window.__solveHits++; return origSolve(...a); };
        const origPost = Worker.prototype.postMessage; Worker.prototype.postMessage = function(...a) { window.__postHits++; return origPost.apply(this, a); };
        return true;
      })()`);
      await p.evaluate(`(() => {
        const sel = document.querySelector('#srcPhaseRef');
        sel.value = 'w2b';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      const s2 = await p.evaluate(READ_SRC);
      const counts = await p.evaluate(`({ solves: window.__solveHits, posts: window.__postHits })`);
      assert.deepEqual(counts, { solves: 0, posts: 0 }, vp.name + ': reference switch must not solve or message worker');
      assert.equal(await getShare(), shareBefore, vp.name + ': reference switch does not change share link or model');
      assert.equal(s2.histRows, beforeHist, vp.name + ': history unchanged');
      assert.equal(s2.refValue, 'w2b');
      assert.ok(s2.head.includes('∠I vs w2b °'));
      const col2 = name => s2.head.indexOf(name);
      for (let i = 0; i < 4; i++) {
        assert.equal(s2.rows[i][col2('∠I vs w2b °')].text, indepFmt1(indepRel(raw.sources[i], raw.sources[0])));
        assert.equal(s2.rows[i][col2('∠I °')].text, indepFmt1(indepAbs(raw.sources[i])));
        assert.equal(s2.rows[i][col2('R Ω')].text, raw.sources[i].R.toFixed(2));
        assert.equal(s2.rows[i][col2('Power W')].text, raw.sources[i].P.toFixed(4));
      }
    } finally { await p.close(); }
  }
});

test('Chromium: phase-rotated (+140° crossing ±180°) and asymmetric (+15° w4b) four-square drives', opts, async () => {
  const rotModel = JSON.parse(JSON.stringify(FOUR_SQ_EX));
  rotModel.sources.forEach(s => { s.phase = Number(s.phase) + 140; });
  const rotRaw = MM.solve(numeric(rotModel), FOUR_SQ_EX.freq);

  const asymModel = JSON.parse(JSON.stringify(FOUR_SQ_EX));
  asymModel.sources[3].phase = Number(asymModel.sources[3].phase) + 15;
  const asymRaw = MM.solve(numeric(asymModel), FOUR_SQ_EX.freq);

  for (const [label, model, raw] of [['rotated +140°', rotModel, rotRaw], ['asymmetric +15° w4b', asymModel, asymRaw]]) {
    const p = await browser.page({ width: 1280, height: 900, url: await link(model, FOUR_SQ_EX.freq), fresh: true });
    try {
      await p.until(CALC_DONE, 90000);
      await p.evaluate(`document.querySelector('.tab[data-tab="calc"]').click()`);
      const s = await p.evaluate(READ_SRC);
      const col = name => s.head.indexOf(name);
      const refRaw = raw.sources[1];
      for (let i = 0; i < 4; i++) {
        assert.equal(s.rows[i][col('∠I vs w1b °')].text, indepFmt1(indepRel(raw.sources[i], refRaw)), label + ' rel ' + i);
        assert.equal(s.rows[i][col('∠I °')].text, indepFmt1(indepAbs(raw.sources[i])), label + ' abs ' + i);
        assert.notEqual(s.rows[i][col('∠I vs w1b °')].text, '-0.0');
        assert.notEqual(s.rows[i][col('∠I vs w1b °')].text, '-180.0');
        assert.notEqual(s.rows[i][col('∠I °')].text, '-0.0');
        assert.notEqual(s.rows[i][col('∠I °')].text, '-180.0');
      }
    } finally { await p.close(); }
  }
});

test('Chromium: near-null target, explicitly chosen near-null ref (not silently switched, never 0.0), all-zero drive, and 0 V induced current', opts, async () => {
  const Y = fourSquareY();
  const [y11r, y11i] = Y[0][0], [y12r, y12i] = Y[0][1];
  const d = y11r * y11r + y11i * y11i;
  const v1r = -(y12r * y11r + y12i * y11i) / d, v1i = -(y12i * y11r - y12r * y11i) / d;
  const nullModel = JSON.parse(JSON.stringify(FOUR_SQ_EX));
  nullModel.sources = [
    { pos: 'w2b', phase: 0, mag: 1 },
    { pos: 'w1b', phase: Math.atan2(v1i, v1r) * 180 / Math.PI, mag: Math.hypot(v1r, v1i) },
    { pos: 'w3b', phase: 0, mag: 0 },
    { pos: 'w4b', phase: 0, mag: 0 }
  ];
  const nullRaw = MM.solve(numeric(nullModel), FOUR_SQ_EX.freq);

  const p = await browser.page({ width: 1280, height: 900, url: await link(nullModel, FOUR_SQ_EX.freq), fresh: true });
  try {
    await p.until(CALC_DONE, 90000);
    await p.evaluate(`document.querySelector('.tab[data-tab="calc"]').click()`);
    const s = await p.evaluate(READ_SRC);
    const col = name => s.head.indexOf(name);
    assert.equal(s.refValue, 'w2b', 'auto default skips cancelled w1b and chooses w2b');
    assert.equal(s.rows[1][col('∠I vs w2b °')].text, '–', 'near-null w1b displays dash');
    assert.equal(s.rows[1][col('∠I °')].text, '–');
    assert.match(s.rows[1][col('∠I vs w2b °')].aria, /negligible current/i);
    // 0 V induced feeds w3b and w4b have valid current phases
    assert.equal(s.rows[2][col('∠I vs w2b °')].text, indepFmt1(indepRel(nullRaw.sources[2], nullRaw.sources[0])));
    assert.equal(s.rows[3][col('∠I vs w2b °')].text, indepFmt1(indepRel(nullRaw.sources[3], nullRaw.sources[0])));
    // 0 V induced feed w3b can be chosen as reference with zero solves
    await p.evaluate(`(() => { const sel = document.querySelector('#srcPhaseRef'); sel.value = 'w3b'; sel.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    const sZeroRef = await p.evaluate(READ_SRC);
    const czr = name => sZeroRef.head.indexOf(name);
    assert.equal(sZeroRef.refValue, 'w3b');
    assert.equal(sZeroRef.rows[2][czr('∠I vs w3b °')].text, '0.0');
    assert.equal(sZeroRef.rows[0][czr('∠I vs w3b °')].text, indepFmt1(indepRel(nullRaw.sources[0], nullRaw.sources[2])));
    assert.equal(sZeroRef.rows[1][czr('∠I vs w3b °')].text, '–');

    // Explicitly pick near-null w1b as reference -> stays w1b, all relative cells become dash (never 0.0!)
    await p.evaluate(`(() => { const sel = document.querySelector('#srcPhaseRef'); sel.value = 'w1b'; sel.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    const sNullRef = await p.evaluate(READ_SRC);
    const c2 = name => sNullRef.head.indexOf(name);
    assert.equal(sNullRef.refValue, 'w1b', 'explicitly chosen null reference is not silently changed');
    assert.ok(sNullRef.head.includes('∠I vs w1b °'));
    assert.ok(sNullRef.rows.every(r => r[c2('∠I vs w1b °')].text === '–'), 'all relative phases dash including w1b itself');
    assert.match(sNullRef.noteText, /w1b/);
    assert.match(sNullRef.noteText, /negligible current/i);
    assert.equal(sNullRef.rows[0][c2('∠I °')].text, indepFmt1(indepAbs(nullRaw.sources[0])), 'active absolute phase still shown');
  } finally { await p.close(); }

  // All-zero drive
  const zeroModel = JSON.parse(JSON.stringify(FOUR_SQ_EX));
  zeroModel.sources.forEach(s => { s.mag = 0; });
  const pz = await browser.page({ width: 1280, height: 900, url: await link(zeroModel, FOUR_SQ_EX.freq), fresh: true });
  try {
    await pz.until(CALC_DONE, 90000);
    await pz.evaluate(`document.querySelector('.tab[data-tab="calc"]').click()`);
    const sz = await pz.evaluate(READ_SRC);
    const cz = name => sz.head.indexOf(name);
    assert.ok(sz.rows.every(r => r[cz('∠I rel °')].text === '–' && r[cz('∠I °')].text === '–'));
    assert.match(sz.noteText, /zero/i);
  } finally { await pz.close(); }
});

test('Chromium: same-gap alias disambiguation and active transmission-line unsupported plane', opts, async () => {
  // Duplicate/aliased gap w1c & W01C with distinct w2c
  const aliasModel = {
    name: 'Alias gap test', freq: 14.175,
    wires: [w(0, -5, 0, 0, 5, 0), w(3, -5, 0, 3, 5, 0)],
    sources: [{ pos: 'w1c', phase: 0, mag: 1 }, { pos: ' W01C ', phase: 90, mag: 1 }, { pos: 'w2c', phase: 0, mag: 1 }],
    loads: [], tls: [], ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50
  };
  const p1 = await browser.page({ width: 1280, height: 900, url: await link(aliasModel, 14.175), fresh: true });
  try {
    await p1.until(CALC_DONE, 90000);
    await p1.evaluate(`document.querySelector('.tab[data-tab="calc"]').click()`);
    const s = await p1.evaluate(READ_SRC);
    const col = name => s.head.indexOf(name);
    assert.equal(s.refValue, 'w2c');
    assert.equal(s.rows[0][col('∠I vs w2c °')].text, '–');
    assert.equal(s.rows[1][col('∠I vs w2c °')].text, '–');
    assert.match(s.rows[0][col('∠I vs w2c °')].aria, /share the same solved gap/i);
    assert.notEqual(s.rows[0][0].text, s.rows[1][0].text, 'same-gap rows distinguished in display');
    // Ambiguous options are disabled for new selections and never carry row: keys
    assert.equal(s.refOptions[0].disabled, true);
    assert.equal(s.refOptions[1].disabled, true);
    assert.equal(s.refOptions[2].disabled, false);
    assert.ok(s.refOptions.every(o => !o.value.startsWith('row:')), 'no row-index keys in selector options');
  } finally { await p1.close(); }

  // Explicit w1e becomes ambiguous with differently named w2b at same two-wire junction while third feed w3c remains valid
  const jModel = {
    name: 'Junction ref edge case', freq: 14.175,
    wires: [w(0, -5, 0, 0, 0, 0, 1, 10), w(0, 0, 0, 0, 5, 0, 1, 10), w(3, -5, 0, 3, 5, 0, 1, 20)],
    sources: [{ pos: 'w1e', phase: 0, mag: 1 }, { pos: 'w3c', phase: 0, mag: 1 }],
    loads: [], tls: [], ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50
  };
  const pj = await browser.page({ width: 1280, height: 900, url: await link(jModel, 14.175), fresh: true });
  try {
    await pj.until(CALC_DONE, 90000);
    await pj.evaluate(`(document.querySelector('#autoCalc').checked = false, document.querySelector('.tab[data-tab="calc"]').click(), true)`);
    // Explicitly select w1e (even though it is also default, explicitly dispatch change so S.phaseRef = 'w1e')
    await pj.evaluate(`(() => { const sel = document.querySelector('#srcPhaseRef'); sel.value = 'w1e'; sel.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    // Add w2b on the opposite side of the same unbranched two-wire junction, then recalculate
    await pj.evaluate(`(() => {
      document.querySelector('#addSrc').click();
      const inp = document.querySelector('#srcTbl input[data-i="2"][data-c="pos"]');
      inp.value = 'w2b'; inp.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#calcBtn').click();
    })()`);
    await pj.until(`${CALC_DONE} && document.querySelectorAll('#srcRes tbody tr').length === 3`, 90000);
    const sj = await pj.evaluate(READ_SRC);
    const cj = name => sj.head.indexOf(name);
    assert.equal(sj.refValue, 'w1e', 'explicit canonical w1e is preserved instead of silently falling back to w3c');
    assert.ok(sj.head.includes('∠I vs w1e °'), 'header keeps explicit w1e: ' + sj.head.join(' | '));
    assert.ok(sj.rows.every(r => r[cj('∠I vs w1e °')].text === '–'), 'all relative phases suppressed including third valid feed w3c');
    assert.notEqual(sj.rows[1][cj('∠I °')].text, '–', 'third valid feed w3c keeps its absolute phase');
    assert.match(sj.noteText, /w1e/);
    assert.match(sj.noteText, /two-wire junction/i);
    assert.ok(sj.refOptions.every(o => !o.value.startsWith('row:')), 'no row-index keys in DOM');
    // Retained w1e and colliding rows are disabled; w3c is enabled and can be switched to with zero solves
    const w3Opt = sj.refOptions.find(o => o.value === 'w3c');
    assert.ok(w3Opt && !w3Opt.disabled);
    assert.ok(sj.refOptions.filter(o => o.value !== 'w3c').every(o => o.disabled));
    await pj.evaluate(`(() => { const sel = document.querySelector('#srcPhaseRef'); sel.value = 'w3c'; sel.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    const sj2 = await pj.evaluate(READ_SRC);
    const cj2 = name => sj2.head.indexOf(name);
    assert.equal(sj2.refValue, 'w3c');
    assert.equal(sj2.rows[1][cj2('∠I vs w3c °')].text, '0.0');
    assert.equal(sj2.rows[0][cj2('∠I vs w3c °')].text, '–');
    assert.equal(sj2.rows[2][cj2('∠I vs w3c °')].text, '–');
  } finally { await pj.close(); }

  // Active TL on source ports -> unsupported reference plane
  const tlModel = {
    name: 'TL on source ports', freq: 14.175,
    wires: [w(0, -5, 0, 0, 5, 0, 1, 20), w(3, -5, 0, 3, 5, 0, 1, 20)],
    sources: [{ pos: 'w1c', phase: 0, mag: 1 }, { pos: 'w2c', phase: 90, mag: 1 }],
    loads: [], tls: [{ p1: 'w1c', p2: 'w2c', z0: 50, vf: 0.66, len: '5', rev: false }],
    ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50
  };
  const p2 = await browser.page({ width: 1280, height: 900, url: await link(tlModel, 14.175), fresh: true });
  try {
    await p2.until(CALC_DONE, 90000);
    await p2.evaluate(`document.querySelector('.tab[data-tab="calc"]').click()`);
    const s = await p2.evaluate(READ_SRC);
    const col = name => s.head.indexOf(name);
    assert.ok(s.rows.every(r => r[col('∠I rel °')].text === '–' && r[col('∠I °')].text === '–'));
    assert.match(s.rows[0][col('∠I rel °')].aria, /TL1/);
    assert.match(s.noteText, /transmission line/i);
  } finally { await p2.close(); }
});

test('Chromium: stale result after edit and frequency change keeps solved snapshot and dims without solving on ref switch', opts, async () => {
  const p = await browser.page({ width: 1280, height: 900, url: await link(FOUR_SQ_EX, FOUR_SQ_EX.freq), fresh: true });
  try {
    await p.until(CALC_DONE, 90000);
    await p.evaluate(`document.querySelector('.tab[data-tab="calc"]').click()`);
    await p.evaluate(`(document.querySelector('#autoCalc').checked = false, true)`);
    const fresh = await p.evaluate(READ_SRC);
    assert.equal(fresh.staleCls, false);
    assert.equal(fresh.staleBanner, '');

    // Change frequency without calculating -> #srcRes becomes stale and retains 7.1 MHz numbers
    await p.evaluate(`(() => { const f = document.querySelector('#cFreq'); f.value = '7.3'; f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await p.until(`document.querySelector('#srcRes').classList.contains('stale')`, 10000);
    const stale = await p.evaluate(READ_SRC);
    assert.equal(stale.staleCls, true);
    assert.match(stale.staleTitle, /7\.100 MHz/);
    assert.match(stale.staleBanner, /7\.100 MHz/, 'stale banner shows solved frequency');
    assert.deepEqual(stale.rows.map(r => r.map(c => c.text)), fresh.rows.map(r => r.map(c => c.text)));

    // Switching reference while stale keeps stale class and does not solve
    await p.evaluate(`(() => { const sel = document.querySelector('#srcPhaseRef'); sel.value = 'w2b'; sel.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    const staleSwitched = await p.evaluate(READ_SRC);
    assert.equal(staleSwitched.staleCls, true);
    assert.equal(staleSwitched.refValue, 'w2b');
    assert.equal(staleSwitched.histRows, fresh.histRows);

    // Recalculate at 7.3 MHz -> fresh, non-stale, keeps explicit ref w2b!
    await p.evaluate(`document.querySelector('#calcBtn').click()`);
    await p.until(`${CALC_DONE} && !document.querySelector('#srcRes').classList.contains('stale')`, 90000);
    const at73 = await p.evaluate(READ_SRC);
    const raw73 = MM.solve(FOUR_SQ_NUM, 7.3);
    const col73 = name => at73.head.indexOf(name);
    assert.equal(at73.refValue, 'w2b', 'explicit physical ref survives recalculation');
    for (let i = 0; i < 4; i++) {
      assert.equal(at73.rows[i][col73('∠I vs w2b °')].text, indepFmt1(indepRel(raw73.sources[i], raw73.sources[0])));
      assert.equal(at73.rows[i][col73('∠I °')].text, indepFmt1(indepAbs(raw73.sources[i])));
    }

    // Geometry/source edit (changing source voltage phase on Geometry tab) also marks #srcRes stale and preserves 7.3 MHz snapshot
    await p.evaluate(`(() => { const inp = document.querySelector('#srcTbl input[data-i="3"][data-c="phase"]'); inp.value = '-66.42'; inp.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await p.until(`document.querySelector('#srcRes').classList.contains('stale')`, 10000);
    const editStale = await p.evaluate(READ_SRC);
    assert.equal(editStale.staleCls, true);
    assert.deepEqual(editStale.rows.map(r => r.map(c => c.text)), at73.rows.map(r => r.map(c => c.text)));
  } finally { await p.close(); }
});

test('Chromium: worker fallback (no Worker), single-source parity, and 247 px ?embed=1 parity', opts, async () => {
  // 1. Main-thread fallback (no Worker)
  const raw = MM.solve(FOUR_SQ_NUM, FOUR_SQ_EX.freq);
  const pf = await browser.page({ width: 1280, height: 900, url: await link(FOUR_SQ_EX, FOUR_SQ_EX.freq), fresh: true, setup: NO_WORKER });
  try {
    await pf.until(CALC_DONE, 90000);
    await pf.evaluate(`document.querySelector('.tab[data-tab="calc"]').click()`);
    const s = await pf.evaluate(READ_SRC);
    assert.equal(await pf.evaluate(`typeof Worker`), 'undefined');
    const col = name => s.head.indexOf(name);
    assert.equal(s.refValue, 'w1b');
    for (let i = 0; i < 4; i++) {
      assert.equal(s.rows[i][col('∠I vs w1b °')].text, indepFmt1(indepRel(raw.sources[i], raw.sources[1])));
      assert.equal(s.rows[i][col('∠I °')].text, indepFmt1(indepAbs(raw.sources[i])));
    }
  } finally { await pf.close(); }

  // 2. Single-source parity (default EFOC29 has 1 source with 4:1 balun so #srcRes renders)
  const ps = await browser.page({ width: 1280, height: 900, fresh: true });
  try {
    await ps.until(CALC_DONE, 90000);
    await ps.evaluate(`document.querySelector('.tab[data-tab="calc"]').click()`);
    const s = await ps.evaluate(READ_SRC);
    assert.equal(s.refValue, null, 'no phase ref selector for single source');
    assert.equal(s.noteText, '', 'no phase note for single source');
    assert.deepEqual(s.head, ['Source', 'R Ω', 'jX Ω', 'SWR 50 Ω', 'Balun', 'At the antenna Ω', '|I| A', 'Power W']);
  } finally { await ps.close(); }

  // 3. 247 px ?embed=1 parity with 4-square share link
  const pe = await browser.page({ width: 247, height: 280, url: '?embed=1' + await link(FOUR_SQ_EX, FOUR_SQ_EX.freq), fresh: true });
  try {
    await pe.until(`document.querySelector('#embedBandResult')?.textContent.startsWith('7.1 MHz · SWR ')`, 90000);
    const emb = await pe.evaluate(`({
      sw: document.documentElement.scrollWidth,
      vw: innerWidth,
      srcRef: !!document.querySelector('#srcPhaseRef'),
      calcDisp: getComputedStyle(document.querySelector('[data-panel="calc"]')).display,
      res: document.querySelector('#embedBandResult').textContent.trim()
    })`);
    assert.equal(emb.srcRef, false, 'no phase controls rendered in embed');
    assert.equal(emb.calcDisp, 'none');
    assert.ok(emb.sw <= emb.vw, '247 px embed has no horizontal overflow: ' + emb.sw + ' > ' + emb.vw);
    assert.match(emb.res, /^7\.1 MHz · SWR /);
  } finally { await pe.close(); }
});
