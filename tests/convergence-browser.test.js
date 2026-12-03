// Real Chromium checks for the opt-in convergence card on the Calculate tab: nothing runs by itself, a run happens
// in a worker and leaves the page's results and share link alone, Cancel and model edits stop it without late
// results, and the presentation (?embed=1) does not have the card at all.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { launch, skip } = require('./chromium');
require('../engine');
require('../share');

const options = { skip: skip(), timeout: 180000 };
const calculated = `document.querySelector('#status .pill')?.textContent === 'Calculated'`;
const state = 'SWConvergenceUI.state()';
const card = `document.querySelector('#convCard')`;
const pick = name => `(() => { const menu = document.querySelector('#exampleSel'), o = [...menu.options].find(x => x.textContent.startsWith(${JSON.stringify(name)}));
  menu.value = o.value; menu.dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('#calcBtn').click(); return o.textContent; })()`;
const shareLink = async p => {
  await p.evaluate(`(document.querySelector('#shareLink').value = '', document.querySelector('#shareBtn').click(), true)`);
  await p.until(`document.querySelector('#shareLink').value.includes('#sw=')`);
  return p.evaluate(`(() => { const v = document.querySelector('#shareLink').value; document.querySelector('#shareClose').click(); return v.slice(v.indexOf('#')); })()`);
};

// pairs of controls of the card whose boxes intersect, and controls that stick out of the card
const overlaps = `(() => {
  const c = ${card}, edge = c.getBoundingClientRect(), ids = ['#convPolicy', '#convTime', '#convWin', '#convFrom', '#convTo', '#convRun'];
  const boxes = ids.map(id => { const r = c.querySelector(id).getBoundingClientRect(); return { id, l: r.left, r: r.right, t: r.top, b: r.bottom }; }), hits = [];
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i];
    if (a.r > edge.right + 0.5 || a.l < edge.left - 0.5) hits.push(a.id + ' sticks out of the card');
    for (let j = i + 1; j < boxes.length; j++) { const d = boxes[j]; if (a.l < d.r - 0.5 && d.l < a.r - 0.5 && a.t < d.b - 0.5 && d.t < a.b - 0.5) hits.push(a.id + ' over ' + d.id); }
  }
  return hits;
})()`;

let browser;
test.before(async () => { if (!skip()) browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });

test('the card is there, idle, and nothing was solved for it by loading or calculating', options, async () => {
  const p = await browser.page({ width: 1100, height: 800, fresh: true });
  try {
    await p.until(calculated);
    assert.equal(await p.evaluate(`${state}.phase`), 'idle');
    assert.equal(await p.evaluate(`${state}.run`), 0, 'no run was ever started');
    assert.equal(await p.evaluate(`${card}.hidden`), false);
    assert.equal(await p.evaluate(`${card}.closest('[data-panel]').dataset.panel`), 'calc');
    assert.equal(await p.evaluate(`${card}.querySelector('#convRun').textContent`), 'Check convergence');
    assert.equal(await p.evaluate(`${card}.querySelector('#convWrap').hidden`), true);
    assert.equal(await p.evaluate(`${card}.querySelector('#convWin').checked`), false, 'no resonance window unless it is ticked');
    assert.equal(await p.evaluate(`${card}.querySelector('#convFrom').disabled`), true);
    // another calculation and an edit do not start it either
    await p.evaluate(`(() => { const f = document.querySelector('#cFreq'); f.value = '7.1'; f.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#calcBtn').click(); })()`);
    await p.until(calculated);
    assert.equal(await p.evaluate(`${state}.run`), 0);
  } finally { await p.close(); }
});

test('a check runs in a worker on request and leaves the results list and the share link as they were', options, async () => {
  const p = await browser.page({ width: 1100, height: 800, fresh: true });
  try {
    await p.until(calculated);
    await p.evaluate(pick('Half-wave dipole, 20 m'));
    await p.until(calculated);
    await p.evaluate(`document.querySelector('.tab[data-tab="calc"]').click()`);
    const rows = await p.evaluate(`document.querySelectorAll('#resTbl tbody tr').length`), before = await shareLink(p);
    const first = await p.evaluate(`[...document.querySelectorAll('#resTbl tbody tr.latest td')].slice(3, 5).map(td => td.textContent)`);
    await p.evaluate(`document.querySelector('#convRun').click()`);
    assert.equal(await p.evaluate(`${state}.phase`), 'running');
    assert.equal(await p.evaluate(`document.querySelector('#convCancel').hidden`), false);
    await p.until(`${state}.phase === 'done'`, 60000);
    const st = await p.evaluate(`(() => { const s = ${state}; return { where: s.where, verdict: s.report.verdict, levels: s.report.levels.map(l => [l.unknowns, l.sources[0].R, l.sources[0].X]), policy: s.report.policy, resonance: s.report.resonance }; })()`);
    assert.equal(st.where, 'worker', 'solved off the page thread');
    assert.equal(st.verdict, 'converged'); assert.equal(st.policy, 'uniform'); assert.equal(st.resonance, null);
    assert.equal(st.levels.length, 3);
    assert.ok(st.levels[0][0] < st.levels[1][0] && st.levels[1][0] < st.levels[2][0]);
    // level 1 is the normal calculation: the same R and jX as the newest row of the results list
    const shown = await p.evaluate(`[...${card}.querySelectorAll('#convTbl tbody tr')].map(tr => [...tr.children].map(td => td.textContent))`);
    assert.equal(shown.length, 3);
    const caption = await p.evaluate(`${card}.querySelector('caption').textContent`);
    assert.match(caption, /Check 1.*Half-wave dipole.*MHz.*antenna terminals/);
    assert.ok(shown.every(row => row[0].includes('Source 1 · w1c')));
    assert.equal(await p.evaluate(`${card}.querySelectorAll('details').length`), 3);
    assert.ok(Math.abs(+shown[0][4] - +first[0]) < 0.06 && Math.abs(+shown[0][5] - +first[1]) < 0.06, 'level 1 ' + shown[0].slice(4, 6) + ' against the results list ' + first);
    assert.equal(await p.evaluate(`${card}.dataset.verdict`), 'converged');
    assert.equal(await p.evaluate(`${card}.querySelector('#convStatus .pill').textContent`), 'Converged');
    assert.match(await p.evaluate(`${card}.querySelector('#convNotes').textContent`), /fine comparison, not ground truth/);
    assert.deepEqual(await p.evaluate(`[${card}.querySelectorAll('#convTbl td.good').length, ${card}.querySelectorAll('#convTbl td.bad').length]`), [3, 0], 'the last refinement is marked as inside its three gates');
    // the page's own results are untouched
    assert.equal(await p.evaluate(`document.querySelectorAll('#resTbl tbody tr').length`), rows);
    assert.equal(await p.evaluate(`document.querySelector('#status .pill').textContent`), 'Calculated');
    assert.equal(await shareLink(p), before, 'the share link holds the model, and the model is unchanged');
    // an edit afterwards marks the result as belonging to the earlier model
    await p.evaluate(`(() => { const f = document.querySelector('#cFreq'); f.value = '14.3'; f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    assert.equal(await p.evaluate(`${card}.dataset.stale`), '1');
    assert.equal(await p.evaluate(`${card}.querySelector('#convStatus .pill').textContent`), 'Model changed');
    // and nothing of it reads as a verdict on the model as it is now
    assert.equal(await p.evaluate(`${card}.dataset.verdict`), '', 'no verdict on a result of the earlier model');
    assert.deepEqual(await p.evaluate(`[${card}.querySelectorAll('#convTbl td.good').length, ${card}.querySelectorAll('#convTbl td.bad').length]`), [0, 0], 'no value is marked as passed or failed any more');
    assert.equal(await p.evaluate(`${card}.querySelectorAll('#convTbl tbody tr').length`), 3, 'the numbers stay, dimmed');
  } finally { await p.close(); }
});

test('an explicit window adds the resonance; the targeted policy says which wires it left alone', options, async () => {
  const p = await browser.page({ width: 1100, height: 800, fresh: true });
  try {
    await p.until(calculated);
    await p.evaluate(pick('Elevated ground plane, 40 m'));
    await p.until(calculated);
    await p.evaluate(`(() => { const c = ${card}; c.querySelector('#convPolicy').value = 'targeted'; const w = c.querySelector('#convWin'); w.checked = true; w.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    const win = await p.evaluate(`[${card}.querySelector('#convFrom').value, ${card}.querySelector('#convTo').value, ${card}.querySelector('#convFrom').disabled]`);
    assert.deepEqual(win, ['6.887', '7.313', false], 'ticking the window proposes 3 % either side of the calculation frequency');
    await p.evaluate(`document.querySelector('#convRun').click()`);
    await p.until(`${state}.phase === 'done'`, 90000);
    const rep = await p.evaluate(`(() => { const r = ${state}.report; return { policy: r.policy, verdict: r.verdict, window: r.resonance.window, rz: r.resonance.levels.map(l => l.status), targeted: r.targeted && { refined: r.targeted.refined.length, quiet: r.targeted.quiet.length }, notes: r.notes.join(' ') }; })()`);
    assert.equal(rep.policy, 'targeted');
    assert.deepEqual(rep.window, { from: 6.887, to: 7.313 });
    assert.equal(rep.rz.length, 3);
    assert.equal(rep.targeted.refined + rep.targeted.quiet, 5);
    assert.match(rep.notes, /Targeted refinement/);
    const head = await p.evaluate(`[...${card}.querySelectorAll('#convTbl thead th')].map(th => th.textContent)`);
    assert.ok(head.includes('Resonance MHz'));
    // a decimal comma is not a number in the page's own fields either: no window is guessed from "6,887"
    await p.evaluate(`(() => { ${card}.querySelector('#convFrom').value = '6,887'; document.querySelector('#convRun').click(); })()`);
    await p.until(`${state}.phase === 'done' && ${state}.run === 2`, 90000);
    const again = await p.evaluate(`(() => { const r = ${state}.report; return { window: r.resonance.window, verdict: r.resonance.verdict, notes: r.notes.join(' '), solves: r.levels.map(l => l.resonance) }; })()`);
    assert.equal(again.window, null);
    assert.equal(again.verdict, 'unavailable');
    assert.match(again.notes, /Resonance was not compared: The frequency window must run from a lower to a higher frequency\./);
  } finally { await p.close(); }
});

// a model of the page (radius in mm) opened through a share link, as a visitor would receive it
const W = (x1, y1, z1, x2, y2, z2, seg) => ({ x1: String(x1), y1: String(y1), z1: String(z1), x2: String(x2), y2: String(y2), z2: String(z2), r: '1', seg: String(seg) });
const TEE = { name: 'Tee on an unbroken wire', freq: 14.175, wires: [W(-7, 0, 0, -5, 0, 0, -1), W(-5, 0, 0, 5, 0, 0, -1), W(0, 0, 0, 1, 2, 3, -1)], sources: [{ pos: 'w1c', phase: 0, mag: 1 }], ground: { type: 0 } };
const PAIR = { name: 'Close pair, opposed feeds', freq: 14.175, wires: [W(0, -5, 0, 0, 5, 0, 20), W(0.05, -5, 0, 0.05, 5, 0, 80)],
  sources: [{ pos: 'w1c', phase: -0.6285, mag: 0.718419 }, { pos: 'w2c', phase: 180, mag: 0.695611 }], ground: { type: 0 } };
const shared = async model => { const url = await globalThis.SWShare.encode({ model, calcFreq: model.freq, view: { pol: 'hv' } }); return url.slice(url.indexOf('#')); };
const shown = `(() => { const c = ${card}, s = ${state}; return { phase: s.phase, verdict: s.report && s.report.verdict, levels: s.report ? s.report.levels.length : 0, pill: c.querySelector('#convStatus .pill').textContent,
  status: c.querySelector('#convStatus').textContent, notes: c.querySelector('#convNotes').textContent, good: c.querySelectorAll('#convTbl td.good').length, bad: c.querySelectorAll('#convTbl td.bad').length,
  rows: [...c.querySelectorAll('#convTbl tbody tr')].map(tr => [...tr.children].map(td => td.textContent)), head: [...c.querySelectorAll('#convTbl thead th')].map(th => th.textContent) }; })()`;

test('a changed topology is never shown as converged: no value is marked as inside its gate', options, async () => {
  const p = await browser.page({ width: 1100, height: 800, url: await shared(TEE), fresh: true });
  try {
    await p.until(calculated);
    await p.evaluate(`document.querySelector('#convRun').click()`);
    await p.until(`${state}.phase === 'done'`, 60000);
    const v = await p.evaluate(shown);
    assert.equal(v.verdict, 'topology-changed'); assert.equal(v.pill, 'Topology changed');
    assert.equal(await p.evaluate(`${card}.dataset.verdict`), 'topology-changed');
    assert.match(v.status, /different antennas/);
    // the last refinement alone is inside every gate (0.83 %, 0.12 degrees, 0.002 dB): it must not be shown as passed
    assert.deepEqual(v.rows.slice(1).map(row => [row[6], row[7], row[8], row[10]]), Array(2).fill(['–', '–', '–', '–']));
    assert.equal(v.good, 0, 'no green value under a changed topology');
    assert.deepEqual(v.rows.map(r => /connected differently/.test(r[0])), [false, true, true]);
    assert.equal(v.bad, 2, 'the two levels that are connected differently are marked');
    // the page loads topology.js into the check's worker, so the difference is worded as the junction report words it
    assert.match(v.notes, /level 1 only: w3b on w2/);
    assert.match(v.notes, /level 2 only: w3b open/);
    assert.match(v.notes, /Split the other wire at the meeting point/);
    assert.match(v.notes, /fine comparison, not ground truth/);
  } finally { await p.close(); }
});

test('an unstable result and a check that cannot run are marked, without a gain that is not one', options, async () => {
  const p = await browser.page({ width: 1100, height: 800, url: await shared(PAIR), fresh: true });
  try {
    await p.until(calculated);
    await p.evaluate(`document.querySelector('#convRun').click()`);
    await p.until(`${state}.phase === 'done'`, 60000);
    const v = await p.evaluate(shown), gain = v.head.indexOf('Gain dBi'), dGain = v.head.indexOf('Δ gain dB');
    assert.equal(v.verdict, 'unstable'); assert.equal(v.pill, 'Unstable');
    assert.match(v.status, /not physical/); assert.match(v.status, /changes sign between levels/);
    assert.equal(v.rows[0][gain], '–', 'level 1 takes no net power: it has no gain to show');
    assert.equal(v.rows[1][dGain], '–', 'and no gain change from it');
    assert.ok(Number.isFinite(+v.rows[2][gain]) && +v.rows[2][gain] > 0);
    assert.match(v.notes, /w1 and w2 run 0\.05 m apart/);
    assert.match(v.notes, /largest over all sources/);
    assert.deepEqual(v.rows.slice(1).map(row => [row[6], row[7], row[8], row[10]]), Array(2).fill(['–', '–', '–', '–']));
    // the last refinement of this pair is inside the gain gate, but nothing of an unstable result is shown as passed
    assert.deepEqual([v.good, v.bad], [0, 0], 'no value of an unstable result is marked against a gate');
  } finally { await p.close(); }
  // the dual-band Yagi pair on its mast is over the solver limit as modelled: the check refuses before solving
  const big = await browser.page({ width: 1100, height: 800, fresh: true });
  try {
    await big.until(calculated);
    await big.evaluate(pick('Dual-band Yagi pair'));
    await big.until(`${calculated} && document.querySelector('#cFreq').value.startsWith('435')`, 120000);
    await big.evaluate(`document.querySelector('#convRun').click()`);
    await big.until(`${state}.phase === 'done'`, 60000);
    const v = await big.evaluate(shown);
    assert.equal(v.verdict, 'unavailable'); assert.equal(v.pill, 'Unavailable'); assert.equal(v.levels, 0);
    assert.match(v.status, /3667 unknowns, over the solver limit of 2500/);
    assert.match(v.status, /Nothing was solved\.$/);
    assert.doesNotMatch(v.status, /not run/);
    assert.equal(v.good, 0);
  } finally { await big.close(); }
});

test('Cancel and a model edit stop a running check, and no late result appears', options, async () => {
  const p = await browser.page({ width: 1100, height: 800, fresh: true });
  try {
    await p.until(calculated);
    await p.evaluate(pick('DX Commander vertical, 16'));
    await p.until(calculated);
    await p.evaluate(`(document.querySelector('#convRun').click(), document.querySelector('#convCancel').click(), true)`);
    assert.deepEqual(await p.evaluate(`[${state}.phase, ${state}.cancelled, ${card}.querySelector('#convStatus .pill').textContent]`), ['done', true, 'Cancelled']);
    await new Promise(r => setTimeout(r, 2500));
    assert.deepEqual(await p.evaluate(`[${state}.phase, ${state}.cancelled, ${state}.report === null || ${state}.report.levels.length]`), ['done', true, true], 'the cancelled run delivered nothing afterwards');
    // start again, then edit the model while it runs
    await p.evaluate(`document.querySelector('#convRun').click()`);
    await p.until(`${state}.phase === 'running' && ${state}.progress && ${state}.progress.type !== 'plan'`, 30000);
    await p.evaluate(`(() => { const a = document.querySelector('#autoCalc'); a.checked = false; const f = document.querySelector('#cFreq'); f.value = '7.2'; f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    assert.deepEqual(await p.evaluate(`[${state}.phase, ${state}.report]`), ['idle', null]);
    assert.match(await p.evaluate(`${card}.querySelector('#convStatus').textContent`), /model changed/i);
    await new Promise(r => setTimeout(r, 2500));
    assert.deepEqual(await p.evaluate(`[${state}.phase, ${state}.report]`), ['idle', null], 'the stopped run delivered nothing afterwards');
    assert.equal(await p.evaluate(`${state}.run`), 2, 'and the edit started no run');
  } finally { await p.close(); }
});

test('without a worker the check runs in the page itself, says so, and gives the same result', options, async () => {
  const p = await browser.page({ width: 1100, height: 800, fresh: true });
  try {
    await p.until(calculated);
    await p.evaluate(pick('Half-wave dipole, 20 m'));
    await p.until(calculated);
    await p.evaluate(`document.querySelector('#convRun').click()`);
    await p.until(`${state}.phase === 'done'`, 60000);
    const inWorker = await p.evaluate(`JSON.stringify(${state}.report.levels.map(l => [l.unknowns, l.wireSegments, l.sources, l.gain]))`);
    assert.equal(await p.evaluate(`${state}.where`), 'worker');
    await p.close();
    // a page whose scripts cannot be fetched again (opened from a file, or offline) cannot build the worker
    const q = await browser.page({ width: 1100, height: 800, fresh: true });
    try {
      await q.until(calculated);
      await q.evaluate(pick('Half-wave dipole, 20 m'));
      await q.until(calculated);
      await q.evaluate(`(window.fetch = () => Promise.reject(new Error('offline')), true)`);
      await q.evaluate(`document.querySelector('#convRun').click()`);
      await q.until(`${state}.phase === 'done'`, 60000);
      assert.equal(await q.evaluate(`${state}.where`), 'page');
      assert.equal(await q.evaluate(`${state}.report.verdict`), 'converged');
      assert.equal(await q.evaluate(`JSON.stringify(${state}.report.levels.map(l => [l.unknowns, l.wireSegments, l.sources, l.gain]))`), inWorker, 'the same numbers as in the worker');
      // cancelled between solves: nothing arrives afterwards
      await q.evaluate(`(document.querySelector('#convRun').click(), document.querySelector('#convCancel').click(), true)`);
      await new Promise(r => setTimeout(r, 1500));
      assert.deepEqual(await q.evaluate(`[${state}.phase, ${state}.cancelled, ${card}.querySelector('#convStatus .pill').textContent]`), ['done', true, 'Cancelled']);
      assert.equal(await q.evaluate(`document.querySelector('#status .pill').textContent`), 'Calculated', 'the page itself is untouched');
    } finally { await q.close(); }
  } finally { await p.close().catch(() => {}); }
});

test('the presentation has no convergence card, and a narrow screen does not scroll sideways because of it', options, async () => {
  const embed = await browser.page({ width: 720, height: 600, url: '?embed=1', fresh: true });
  try {
    await embed.until(`document.querySelector('#embedBandResult')?.textContent.includes('SWR')`);
    assert.equal(await embed.evaluate(`${card}.hidden`), true);
    assert.equal(await embed.evaluate(`${card}.innerHTML`), '');
    assert.equal(await embed.evaluate(state), null);
    assert.equal(await embed.evaluate(`document.querySelector('#solvedMesh').hidden`), true);
  } finally { await embed.close(); }
  const phone = await browser.page({ width: 390, height: 800, mobile: true, fresh: true });
  try {
    await phone.until(calculated);
    await phone.evaluate(pick('Half-wave dipole, 20 m'));
    await phone.until(calculated);
    await phone.evaluate(`document.querySelector('.tab[data-tab="calc"]').click()`);
    await phone.evaluate(`document.querySelector('#convRun').click()`);
    await phone.until(`${state}.phase === 'done'`, 60000);
    await phone.evaluate(`(() => { for (const box of document.querySelectorAll('#convTbl details, #solvedMesh')) box.open = true; })()`);
    await phone.until(`[...document.querySelectorAll('#convTbl details p, #solvedMesh p')].every(p => p.textContent.includes('w1 · '))`);
    const over = await phone.evaluate(`document.documentElement.scrollWidth - document.documentElement.clientWidth`);
    assert.ok(over <= 1, 'the page is ' + over + ' px wider than the screen');
    assert.ok(await phone.evaluate(`${card}.querySelector('#convTbl').getBoundingClientRect().width > ${card}.querySelector('#convWrap').clientWidth`), 'the table scrolls inside its own frame');
    assert.deepEqual(await phone.evaluate(overlaps), [], 'no control of the card lies over another one at 390 px');
    // the two ends of the window share a row, under the tick box that enables them
    const rows = await phone.evaluate(`(() => { const top = id => Math.round(${card}.querySelector(id).getBoundingClientRect().top); return { win: top('#convWin'), from: top('#convFrom'), to: top('#convTo') }; })()`);
    assert.equal(rows.from, rows.to, 'From and To are on one row: ' + JSON.stringify(rows));
    assert.ok(rows.win < rows.from, 'and the tick box is above them: ' + JSON.stringify(rows));
  } finally { await phone.close(); }
  // the controls keep to their own places at other widths as well
  for (const width of [320, 768, 1100]) {
    const p = await browser.page({ width, height: 800, mobile: width < 700, fresh: true });
    try {
      await p.until(calculated);
      await p.evaluate(`document.querySelector('.tab[data-tab="calc"]').click()`);
      assert.deepEqual(await p.evaluate(overlaps), [], 'no control of the card lies over another one at ' + width + ' px');
      assert.ok(await p.evaluate(`document.documentElement.scrollWidth - document.documentElement.clientWidth`) <= 1, 'no sideways scroll at ' + width + ' px');
    } finally { await p.close(); }
  }
});

test('opening a Calculate snapshot reads the completed job only and an edit or error clears it', options, async () => {
  const m = { name: 'Mesh snapshot', freq: 14.175, wires: [W(0, 0, 0, 0, 0, 0, 1), W(0, -5, 0, 0, 5, 0, 5)],
    sources: [{ pos: 'w1c', phase: 0, mag: 1 }, { pos: 'w2c', phase: 0, mag: 1, ratio: 4 }], ground: { type: 0 } };
  const page = await browser.page({ width: 1100, height: 800, fresh: true, url: await shared(m) });
  try {
    await page.until(calculated);
    await page.evaluate(`document.querySelector('.tab[data-tab="calc"]').click()`);
    // Count all subsequent worker messages, including any detail or comparison request.
    await page.evaluate(`(() => { window.sent = []; const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function(msg, ...rest) { sent.push(msg.kind); return post.call(this, msg, ...rest); };
      document.querySelector('#solvedMesh summary').focus(); })()`);
    await page.key('Enter', 'Enter', 13);
    await page.until(`document.querySelector('#solvedMesh').open && document.querySelector('#solvedMesh p').textContent.includes('w2 · 6')`);
    const title = await page.evaluate(`document.querySelector('#solvedMesh summary').textContent`);
    assert.match(title, /Mesh snapshot · 14.175 MHz · result \d+/);
    assert.match(await page.evaluate(`document.querySelector('#solvedMesh p').textContent`), /w1 · 0 \(skipped\).*w2 · 6/);
    assert.deepEqual(await page.evaluate(`sent`), []);
    await page.evaluate(`document.querySelector('#convRun').click()`);
    await page.until(`${state}.phase === 'done'`);
    const v = await page.evaluate(shown);
    assert.ok(v.rows.every(row => row[0].includes('Source 2 · w2c')));
    const afterRatio = await page.evaluate(`Number(document.querySelector('#resTbl .latest').children[3].textContent)`);
    assert.ok(Number.isFinite(+v.rows[0][4]) && Math.abs(+v.rows[0][4] - 4 * afterRatio) < 0.21, 'R at the named antenna terminal');
    assert.equal(await page.evaluate(`${state}.report.steps.length`), 2);
    await page.evaluate(`document.querySelectorAll('#convTbl details').forEach(box => { box.open = true; })`);
    await page.until(`[...document.querySelectorAll('#convTbl details p')].every(p => p.textContent)`);
    const counts = await page.evaluate(`[...document.querySelectorAll('#convTbl details p')].map(p => p.textContent)`);
    assert.deepEqual(counts, [6, 10, 20].map(n => 'w1 · 0 (skipped)  /  w2 · ' + n));
    assert.deepEqual(await page.evaluate(`sent`), ['convergence']);
    await page.evaluate(`(() => { document.querySelector('#autoCalc').checked = false;
      const f = document.querySelector('#cFreq'); f.value = '7.1'; f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    assert.equal(await page.evaluate(`document.querySelector('#solvedMesh').hidden`), true);
    assert.equal(await page.evaluate(`document.querySelector('#solvedMesh').textContent`), '');
    assert.match(await page.evaluate(`${card}.querySelector('caption').textContent`), /Previous check 1.*14.175 MHz/);
    await page.evaluate(`(() => { const s = document.querySelector('#s1pos'); s.value = 'w9c'; s.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#calcBtn').click(); })()`);
    await page.until(`document.querySelector('#status .pill').textContent === 'Error'`);
    assert.equal(await page.evaluate(`document.querySelector('#solvedMesh').hidden`), true);
  } finally { await page.close(); }
});
