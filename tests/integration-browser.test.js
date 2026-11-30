// Real Chromium checks of the accuracy features together on the page: one model with junctions at wire ends only, a
// fixed resistor and a measured Z(f) load, through the calculation, the band strip, the warnings, the power box, the
// opt-in convergence card (worker and page), a narrow screen and the presentation (?embed=1).
// Each feature has its own browser tests; these hold what only the combination can get wrong.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { launch, skip } = require('./chromium');
const A = require('./fixtures/integration-app');
const { MM, SWShare } = A;

const options = { skip: skip(), timeout: 240000 };
const F = 14.175;
const W = (x1, y1, z1, x2, y2, z2, seg) => ({ x1: String(x1), y1: String(y1), z1: String(z1), x2: String(x2), y2: String(y2), z2: String(z2), r: '1', seg: String(seg) });
const ZF = [[13.9, 4, -160], [14.0, 5, -110], [14.1, 6, -55], [14.2, 8, 10], [14.3, 11, 70], [14.4, 15, 140]];
const LOADS = () => [{ pos: 'w1c', type: 1, L: 0, C: 0, Q: 0, R: 12, X: 0 }, { pos: 'w2c', type: 3, L: 0, C: 0, Q: 0, R: 0, X: 0, zf: ZF.map(r => r.slice()), plane: 'At the two leads, SOL at the fixture' }];
// A dipole of two wires fed where they meet, a fixed resistor in one arm, a measured part in the other, and a stub
// whose begin rests on a mesh node inside w2 (joined by the default rule, open with wire ends only). seg is the
// segment count of the two arms. The band 14.6 MHz is outside the table.
const MIXED = (extra, seg = 10) => Object.assign({ name: 'Mixed', freq: F, comment: '', wires: [W(-5.1, 0, 10, 0, 0, 10, seg), W(0, 0, 10, 5.1, 0, 10, seg), W(1.02, 0, 10, 1.02, 0, 8, 6)],
  sources: [{ pos: 'w1e', phase: 0, mag: 1 }], loads: LOADS(), tls: [], ground: { type: 0, height: 0 }, material: 0, z0: 50, junctions: 'explicit', bands: [14.05, 14.2, 14.6] }, extra);
// the tee of the convergence study with 20 segments on the unbroken wire: a mesh node at the branch on every level
const TEE20 = extra => Object.assign({ name: 'Tee, wire ends only', freq: F, wires: [W(-7, 0, 0, -5, 0, 0, -1), W(-5, 0, 0, 5, 0, 0, 20), W(0, 0, 0, 1, 2, 3, -1)], sources: [{ pos: 'w1c', phase: 0, mag: 1 }], ground: { type: 0 }, junctions: 'explicit' }, extra);
const link = async model => { const url = await SWShare.encode({ model, calcFreq: model.freq, view: {} }); return url.slice(url.indexOf('#')); };
const zText = z => z.R.toFixed(1) + (z.X >= 0 ? ' + j' : ' − j') + Math.abs(z.X).toFixed(1);
// Chromium and Node run the same code on different builds of the same engine: figures agree to the last digits, not always to the last one
const close = (got, want, msg) => { assert.equal(got.length, want.length, msg); got.forEach((g, i) => assert.ok(Math.abs(g - want[i]) <= 1e-9 * Math.max(1, Math.abs(want[i])), msg + ': ' + g + ' against ' + want[i])); };
const OUTSIDE = f => 'Load 2 (w2c): the measured Z(f) table covers 13.9 to 14.4 MHz; ' + f + ' MHz is outside it. Measured data is not extrapolated.';

const state = 'SWConvergenceUI.state()';
const card = `document.querySelector('#convCard')`;
const BANDS = `[...document.querySelectorAll('#bandRes [data-band]')].map(b => b.textContent)`;
const bandsDone = `(() => { const b = ${BANDS}; return /ok/.test(document.querySelector('#status .pill').className) && b.length === 3 && /SWR/.test(b[0]) && /SWR/.test(b[1]) && / · –$/.test(b[2]); })()`;
const SNAP = `(() => { const t = e => (e ? e.textContent.replace(/\\s+/g, ' ').trim() : null), q = s => document.querySelector(s), li = c => [...document.querySelectorAll('#warnList li' + c)].map(t);
  return { rule: q('#sJn').value, z: t(q('#roZ')), status: t(q('#status')), bands: ${BANDS}, warn: li(':not(.note):not(.topo)'), topo: li('.topo'), notes: li('.note'), jn: t(q('#geomJn')), ja: t(q('#geomJa')),
    power: [...q('#powerSum').children].map(t).join(' '), over: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()`;
const SHOWN = `(() => { const c = ${card}, s = ${state}, r = s.report; return { phase: s.phase, where: s.where, stale: s.stale, cancelled: s.cancelled, run: s.run, graph: r && r.graph, verdict: r && r.verdict, pieces: !!(r && r.piecesFault),
  levels: r ? r.levels.map(l => [l.unknowns, l.equivalent, l.sources ? l.sources[0].R : null, l.sources ? l.sources[0].X : null]) : [], resonance: r && r.resonance ? { verdict: r.resonance.verdict, f: (r.resonance.levels || []).map(l => l.f), reasons: r.resonance.reasons } : null,
  pill: c.querySelector('#convStatus .pill').textContent, status: c.querySelector('#convStatus').textContent, notes: c.querySelector('#convNotes').textContent, staleMark: c.dataset.stale,
  good: c.querySelectorAll('#convTbl td.good').length, rows: c.querySelectorAll('#convTbl tbody tr').length }; })()`;
const set = (sel, value, type = 'input') => `(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event(${JSON.stringify(type)}, { bubbles: true })); return true; })()`;
const click = sel => `(() => { document.querySelector(${JSON.stringify(sel)}).click(); return true; })()`;
const check = async (p, policy, ms = 60000) => {
  await p.evaluate(set('#convPolicy', policy, 'change'));
  await p.evaluate(click('#convRun'));
  await p.until(`${state}.phase === 'done'`, ms);
  return p.evaluate(SHOWN);
};
// another table for load 2, through its dialog, as a user pastes one
const TABLE2 = 'MHz,R,X\n13.9,6,-160\n14.0,7,-110\n14.1,8,-55\n14.2,10,10\n14.3,13,70\n14.4,17,140';
const pasteTable = async (p, text) => {
  await p.evaluate(`(() => { document.querySelectorAll('#loadTbl tbody tr')[1].querySelector('button[data-zf]').click(); return document.querySelector('#zfDlg').open; })()`);
  await p.evaluate(set('#zfTxt', text));
  assert.equal(await p.evaluate(`document.querySelector('#zfUse').disabled`), false, await p.evaluate(`document.querySelector('#zfMsg').textContent`));
  await p.evaluate(click('#zfUse'));
};

let browser;
test.before(async () => { if (!skip()) browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });

test('one model with both: the solve of the rule and the table, the junction report kept beside the band that was not calculated, and the measured load in the power box', options, async () => {
  const p = await browser.page({ width: 1440, height: 900, url: await link(MIXED()), fresh: true });
  try {
    await p.until(bandsDone, 90000);
    const num = A.numeric(MIXED()), { res, out } = A.result(num, F);
    let s = await p.evaluate(SNAP);
    assert.equal(s.rule, 'explicit');
    assert.equal(s.z, zText(res.sources[0]), 'the readout is the engine\'s solve of this model');
    assert.equal(s.jn, 'Junctions (at wire ends only) w1e+w2b ×2');
    assert.equal(s.ja, 'Open, taken as intended w3b on w2, open');
    // the band strip: the two bands the table covers, with the rule in force; the third is not calculated
    for (const [k, f] of [[0, 14.05], [1, 14.2]]) assert.ok(s.bands[k].startsWith(f + ' MHz · SWR ') && s.bands[k].includes(zText(MM.solve(num, f).sources[0]) + ' Ω'), s.bands[k]);
    assert.equal(s.bands[2], '14.6 MHz · –');
    // the reason for that band and the junction report stand together: the report is not lost when the strip adds its line
    assert.deepEqual(s.warn, [OUTSIDE(14.6) + ' That band was not calculated.']);
    assert.deepEqual(s.notes, ['Note: w3b lies on w2, 1.02 m from w2b, and is not connected: junctions are at wire ends only. Split w2 at that point to connect it.']);
    assert.deepEqual(s.topo, []);
    // the power box: each load by its position, with the share of this solve
    const pc = share => (100 * share).toFixed(2) + ' %', items = out.power.loads.items;
    assert.ok(s.power.includes('Load w1c ' + pc(items[0].share) + ' · Load w2c ' + pc(items[1].share)), s.power);
    assert.match(s.power, /Unresolved 0\.0\d % \(numerical\)/);
    assert.ok(s.over <= 1, 'no sideways scroll');

    // the default rule joins the stub by the mesh: another solve, and now a warning of the junction report, also kept
    await p.evaluate(set('#sJn', 'legacy', 'change'));
    const legacy = A.numeric(MIXED({ junctions: undefined })), zl = MM.solve(legacy, F).sources[0];
    await p.until(`document.querySelector('#roZ').textContent.trim() === ${JSON.stringify(zText(zl))} && ${bandsDone}`, 90000);
    s = await p.evaluate(SNAP);
    assert.equal(s.jn, 'Junctions w3b on w2 ×3 mesh only · w1e+w2b ×2');
    assert.deepEqual(s.warn, [OUTSIDE(14.6) + ' That band was not calculated.']);
    assert.equal(s.topo.length, 1);
    assert.match(s.topo[0], /^w3b lies on w2, 1\.02 m from w2b, and is connected to it only because a mesh node of w2 falls there at this segmentation/);
    assert.deepEqual(s.notes, []);
    const lp = A.result(legacy, F).out.power.loads.items;
    assert.ok(s.power.includes('Load w1c ' + pc(lp[0].share) + ' · Load w2c ' + pc(lp[1].share)), s.power);
    assert.notEqual(pc(lp[1].share), pc(items[1].share), 'the share of the measured load is that of the antenna that was solved');
    // the band outside the table, chosen: the solver's refusal, and no figure
    await p.evaluate(click('#bandRes [data-band="14.6"]'));
    await p.until(`/err/.test(document.querySelector('#status .pill').className)`, 60000);
    assert.ok((await p.evaluate(`document.querySelector('#status').textContent`)).includes(OUTSIDE(14.6)));
  } finally { await p.close(); }
});

test('the convergence card on that model: the worker reads the junction report\'s graph, the table is read at every solve, and a window outside it is not searched', options, async () => {
  const p = await browser.page({ width: 1440, height: 900, url: await link(MIXED()), fresh: true });
  try {
    await p.until(bandsDone, 90000);
    await p.evaluate(click('.tab[data-tab="calc"]'));
    const num = A.numeric(MIXED()), z = MM.solve(num, F).sources[0];
    let v = await check(p, 'uniform');
    assert.equal(v.where, 'worker');
    assert.equal(v.graph, 'topology', 'topology.js is in the worker');
    assert.equal(v.verdict, 'converged'); assert.equal(v.pill, 'Converged');
    assert.equal(v.levels.length, 3); assert.ok(v.levels.every(l => l[1] === true));
    close(v.levels[0].slice(2), [z.R, z.X], 'level 1 is the calculation of the page');
    // the report of the worker is the report of the check run here on the same solver input
    const here = A.SWConvergence.run(num, F);
    assert.equal(here.graph, 'topology');
    close(v.levels.flatMap(l => [l[0], l[2], l[3]]), here.levels.flatMap(l => [l.unknowns, l.sources[0].R, l.sources[0].X]), 'the three levels');
    assert.equal(await p.evaluate(`${state}.report.levels[0].signature`), here.levels[0].signature);
    assert.ok(here.levels[0].signature.includes('\nN|w3b|1|O'), 'wire ends only on every level: the stub is open');

    // a window that leaves the table: not searched, and said; the verdict on the impedance stands
    await p.evaluate(click('#convWin'));
    await p.evaluate(set('#convFrom', '13.8')); await p.evaluate(set('#convTo', '14.3'));
    v = await check(p, 'uniform');
    assert.equal(v.verdict, 'converged');
    assert.equal(v.resonance.verdict, 'unavailable');
    assert.deepEqual(v.resonance.reasons, [OUTSIDE(13.8) + ' The resonance window must lie inside the table.']);
    assert.ok(v.notes.includes('Resonance was not compared: ' + OUTSIDE(13.8) + ' The resonance window must lie inside the table.'), v.notes);
    // a window inside it: the resonance of the model with its table, the same on the page and here
    await p.evaluate(set('#convFrom', '13.95')); await p.evaluate(set('#convTo', '14.38'));
    v = await check(p, 'uniform');
    assert.equal(v.resonance.verdict, 'converged');
    const win = A.SWConvergence.run(num, F, { window: { from: 13.95, to: 14.38 } });
    assert.equal(v.resonance.f.length, 3); v.resonance.f.forEach((f, k) => assert.ok(Math.abs(f - win.resonance.levels[k].f) < 1e-6, 'resonance of level ' + (k + 1) + ': ' + f + ' against ' + win.resonance.levels[k].f));
    assert.ok(Math.abs(MM.solve(num, v.resonance.f[0]).sources[0].X) < 0.05, 'X = 0 there with the table at that frequency');

    // a finished report belongs to the model it was run on: another table, or the other junction rule, marks it
    await p.evaluate(`(() => { document.querySelector('#autoCalc').checked = false; return true; })()`);
    await pasteTable(p, TABLE2);
    v = await p.evaluate(SHOWN);
    assert.deepEqual([v.phase, v.stale, v.pill, v.staleMark], ['done', true, 'Model changed', '1']);
    assert.equal(v.good, 0, 'no value of the old model is shown as passed');
    v = await check(p, 'uniform');
    assert.deepEqual([v.stale, v.pill], [false, 'Converged']);
    await p.evaluate(set('#sJn', 'legacy', 'change'));
    v = await p.evaluate(SHOWN);
    assert.deepEqual([v.phase, v.stale, v.pill, v.staleMark], ['done', true, 'Model changed', '1']);
    v = await check(p, 'uniform');
    assert.equal(v.stale, false);
    assert.ok(await p.evaluate(`${state}.report.levels[0].signature.includes('N|w2*+w3b|3')`), 'the new run is on the default rule: the stub is joined on the inside of w2');
  } finally { await p.close(); }
});

test('targeted refinement under wire ends only: Unavailable with the reason and one solved level, not a changed topology; the check on all wires gives its verdict', options, async () => {
  const p = await browser.page({ width: 1440, height: 900, url: await link(TEE20()), fresh: true });
  try {
    await p.until(`/ok/.test(document.querySelector('#status .pill').className) && /\\d/.test(document.querySelector('#roZ').textContent)`, 90000);
    assert.equal(await p.evaluate(`document.querySelector('#sJn').value`), 'explicit');
    await p.evaluate(click('.tab[data-tab="calc"]'));
    let v = await check(p, 'targeted');
    assert.equal(v.where, 'worker'); assert.equal(v.graph, 'topology');
    assert.equal(v.verdict, 'unavailable'); assert.equal(v.pill, 'Unavailable'); assert.equal(v.pieces, true);
    assert.equal(await p.evaluate(`${card}.dataset.verdict`), 'unavailable');
    assert.equal(v.levels.length, 1, 'nothing finer was solved');
    assert.ok(v.status.includes('Targeted refinement cannot keep junctions at wire ends only on this model'), v.status);
    assert.ok(v.status.includes('level 2 only: w3b on w2'), v.status);
    assert.ok(v.status.includes('Use the check on all wires.'), v.status);
    assert.equal(v.good, 0);
    assert.doesNotMatch(v.status + v.notes, /Split the other wire|different antennas|Topology changed/);
    // what it asks for
    v = await check(p, 'uniform');
    assert.equal(v.levels.length, 3); assert.ok(v.levels.every(l => l[1] === true), 'one graph on the three levels');
    assert.ok(['converged', 'unconverged'].includes(v.verdict), v.verdict);
    assert.equal(v.pieces, false);
  } finally { await p.close(); }
  // a page that cannot fetch its scripts again runs the check itself: the same graph, the same refusal
  const q = await browser.page({ width: 1440, height: 900, url: await link(TEE20()), fresh: true });
  try {
    await q.until(`/ok/.test(document.querySelector('#status .pill').className) && /\\d/.test(document.querySelector('#roZ').textContent)`, 90000);
    await q.evaluate(`(window.fetch = () => Promise.reject(new Error('offline')), true)`);
    const v = await check(q, 'targeted');
    assert.equal(v.where, 'page'); assert.equal(v.graph, 'topology');
    assert.equal(v.verdict, 'unavailable'); assert.equal(v.pieces, true); assert.equal(v.levels.length, 1);
    // under the default rule the pieces join what the mesh joins: the targeted levels are solved
    await q.evaluate(`(() => { document.querySelector('#autoCalc').checked = false; return true; })()`);
    await q.evaluate(set('#sJn', 'legacy', 'change'));
    const legacy = await check(q, 'targeted');
    assert.equal(legacy.pieces, false); assert.equal(legacy.levels.length, 3);
    assert.ok(legacy.levels.every(l => l[1] === true)); assert.notEqual(legacy.verdict, 'unavailable'); assert.notEqual(legacy.verdict, 'topology-changed');
  } finally { await q.close(); }
});

test('a running check stops when the junction rule or a measured table changes, and when it is cancelled; nothing arrives afterwards', options, async () => {
  // 120 segments on each arm: the finest level takes seconds
  const p = await browser.page({ width: 1440, height: 900, url: await link(MIXED({ bands: [] }, 120)), fresh: true });
  const running = `${state}.phase === 'running' && ${state}.progress && ${state}.progress.type !== 'plan'`;
  const stopped = async what => {
    assert.deepEqual(await p.evaluate(`[${state}.phase, ${state}.report]`), ['idle', null], what);
    assert.match(await p.evaluate(`${card}.querySelector('#convStatus').textContent`), /model changed/i, what);
    await new Promise(r => setTimeout(r, 2500));
    assert.deepEqual(await p.evaluate(`[${state}.phase, ${state}.report]`), ['idle', null], what + ': the stopped run delivered nothing afterwards');
  };
  try {
    await p.until(`/ok/.test(document.querySelector('#status .pill').className) && /\\d/.test(document.querySelector('#roZ').textContent)`, 90000);
    await p.evaluate(click('.tab[data-tab="calc"]'));
    await p.evaluate(`(() => { document.querySelector('#autoCalc').checked = false; return true; })()`);
    // the junction rule
    await p.evaluate(click('#convRun'));
    await p.until(running, 60000);
    await p.evaluate(set('#sJn', 'legacy', 'change'));
    await stopped('the junction rule changed');
    // a measured table
    await p.evaluate(click('#convRun'));
    await p.until(running, 60000);
    await pasteTable(p, TABLE2);
    await stopped('the table changed');
    assert.equal(await p.evaluate(`${state}.run`), 2, 'the edits started no run');
    // Cancel
    await p.evaluate(click('#convRun'));
    await p.until(running, 60000);
    await p.evaluate(click('#convCancel'));
    assert.deepEqual(await p.evaluate(`[${state}.phase, ${state}.cancelled, ${card}.querySelector('#convStatus .pill').textContent]`), ['done', true, 'Cancelled']);
    const kept = await p.evaluate(`${state}.report ? ${state}.report.levels.length : 0`);
    await new Promise(r => setTimeout(r, 2500));
    assert.deepEqual(await p.evaluate(`[${state}.phase, ${state}.cancelled, ${state}.report ? ${state}.report.levels.length : 0]`), ['done', true, kept], 'the cancelled run delivered nothing afterwards');
    assert.equal(await p.evaluate(`${card}.querySelectorAll('#convTbl td.good').length`), 0);
  } finally { await p.close(); }
});

test('a narrow screen: the mixed model, its table dialog and an Unavailable check stay inside the page width', options, async () => {
  const p = await browser.page({ width: 390, height: 800, mobile: true, url: await link(MIXED()), fresh: true });
  const over = `document.documentElement.scrollWidth - document.documentElement.clientWidth`;
  const inside = sel => `(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return r.width > 0 && r.left >= -0.5 && r.right <= innerWidth + 0.5; })()`;
  try {
    await p.until(bandsDone, 90000);
    const s = await p.evaluate(SNAP);
    assert.equal(s.rule, 'explicit'); assert.equal(s.bands[2], '14.6 MHz · –'); assert.equal(s.notes.length, 1);
    assert.ok(s.over <= 1, 'the page is ' + s.over + ' px wider than the screen');
    assert.equal(await p.evaluate(inside('#powerSum')), true, 'the power box');
    assert.equal(await p.evaluate(inside('#geomSum')), true, 'the geometry box');
    // the loads table with its measured row, and the dialog of the table
    await p.evaluate(click('.tab[data-tab="geometry"]'));
    assert.ok(await p.evaluate(over) <= 1, 'the tab of the tables');
    await p.evaluate(`(() => { document.querySelectorAll('#loadTbl tbody tr')[1].querySelector('button[data-zf]').click(); return true; })()`);
    assert.equal(await p.evaluate(`document.querySelector('#zfDlg').open`), true);
    assert.equal(await p.evaluate(inside('#zfDlg')), true, 'the table dialog');
    assert.equal(await p.evaluate(inside('#zfTxt')), true, 'its text box');
    assert.equal(await p.evaluate(`document.querySelector('#zfPlane').value`), 'At the two leads, SOL at the fixture');
    await p.evaluate(click('#zfClose'));
    // the calculate tab: the junction rule, the warnings, and a check with a window outside the table
    await p.evaluate(click('.tab[data-tab="calc"]'));
    assert.equal(await p.evaluate(inside('#sJn')), true, 'the junction rule');
    await p.evaluate(click('#convWin'));
    await p.evaluate(set('#convFrom', '13.8')); await p.evaluate(set('#convTo', '14.3'));
    const v = await check(p, 'uniform');
    assert.equal(v.graph, 'topology'); assert.equal(v.resonance.verdict, 'unavailable');
    assert.ok(await p.evaluate(over) <= 1, 'the calculate tab with a finished check');
    assert.equal(await p.evaluate(inside('#convNotes')), true, 'the notes of the check');
    assert.equal(await p.evaluate(inside('#warnList')), true, 'the warnings');
  } finally { await p.close(); }
  // the long reason of an unavailable targeted check wraps inside the card
  const q = await browser.page({ width: 390, height: 800, mobile: true, url: await link(TEE20()), fresh: true });
  try {
    await q.until(`/ok/.test(document.querySelector('#status .pill').className) && /\\d/.test(document.querySelector('#roZ').textContent)`, 90000);
    await q.evaluate(click('.tab[data-tab="calc"]'));
    const v = await check(q, 'targeted');
    assert.equal(v.verdict, 'unavailable'); assert.equal(v.pieces, true);
    assert.ok(await q.evaluate(over) <= 1, 'no sideways scroll');
    assert.equal(await q.evaluate(inside('#convStatus')), true, 'the status of the check');
  } finally { await q.close(); }
});

test('?embed=1: the mixed model is solved with its rule and its table; no card, no boxes, and a band outside the table shows no figure', options, async () => {
  const p = await browser.page({ width: 720, height: 600, url: '?embed=1' + await link(MIXED()), fresh: true });
  const shown = `document.querySelector('#embedBandResult').textContent.trim()`;
  try {
    const num = A.numeric(MIXED()), z = MM.solve(num, F).sources[0], zl = MM.solve(A.numeric(MIXED({ junctions: undefined })), F).sources[0];
    await p.until(`/SWR/.test(${shown})`, 90000);
    const first = await p.evaluate(shown);
    assert.ok(first.startsWith(F + ' MHz · SWR ') && first.includes(zText(z) + ' Ω'), first);
    assert.notEqual(zText(z), zText(zl), 'not the solve of the default rule');
    // nothing of the editor's boxes or the check
    assert.equal(await p.evaluate(`${card}.hidden`), true);
    assert.equal(await p.evaluate(`${card}.innerHTML`), '');
    assert.equal(await p.evaluate(state), null);
    for (const sel of ['#powerSum', '#geomSum', '#status']) assert.equal(await p.evaluate(`getComputedStyle(document.querySelector('${sel}')).display`), 'none', sel);
    // a band the table covers, then the one it does not
    await p.evaluate(click('#bandRes [data-band="14.2"]'));
    await p.until(`${shown}.startsWith('14.2 MHz · SWR ')`, 60000);
    assert.ok((await p.evaluate(shown)).includes(zText(MM.solve(num, 14.2).sources[0]) + ' Ω'));
    await p.evaluate(click('#bandRes [data-band="14.6"]'));
    await p.until(`${shown}.startsWith('14.6 MHz') && !/Calculating/.test(${shown})`, 60000);
    assert.equal(await p.evaluate(shown), '14.6 MHz · Calculation failed');
    assert.doesNotMatch(await p.evaluate(shown), /SWR|Ω/);
    // and back
    await p.evaluate(click('#bandRes [data-band="14.05"]'));
    await p.until(`${shown}.startsWith('14.05 MHz · SWR ')`, 60000);
    assert.ok((await p.evaluate(shown)).includes(zText(MM.solve(num, 14.05).sources[0]) + ' Ω'));
  } finally { await p.close(); }
});
