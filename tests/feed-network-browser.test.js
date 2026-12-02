// Measured terminations (load type 3) in the app, in a real headless Chromium: a share link with a measured table opens
// and solves to the engine's own figures; a frequency outside the table is refused in the status line, not
// extrapolated; a table is entered through the dialog (pasted rows, a Touchstone .s1p text), with non-passive data
// refused; Share carries it; undo restores the load; the legacy loads table is unchanged. The page is driven through
// its own controls only (the app's code is not reachable from outside, as for any visitor).
// Run from the repository root:  node --test tests/   (skips without Chromium; see tests/chromium.js)
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { launch, skip } = require('./chromium.js');
['engine.js', 'feednet.js', 'share.js'].forEach(f => require(path.join(__dirname, '..', f)));
const { MM, SWShare } = globalThis;

let browser;
test.before(async () => { if (!skip()) browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });

const TABLE = [[3.5, 480, 12], [7, 400, -50], [8, 600, 50], [14, 510, -140], [30, 300, -220]];
const PLANE = 'At the two resistor leads, SOL at the fixture';
const w = (x1, y1, x2, y2, seg) => ({ x1: String(x1), y1: String(y1), z1: '0', x2: String(x2), y2: String(y2), z2: '0', r: '1', seg: String(seg) });
const LINE = loads => ({ name: 'Terminated line', freq: 7.1, wires: [w(0, 0, 13.4, 0, -1), w(0, 0.2, 13.4, 0.2, -1), w(0, 0, 0, 0.2, 2), w(13.4, 0, 13.4, 0.2, 2)],
  sources: [{ pos: 'w3c', phase: 0, mag: 1, ratio: 1 }], loads, tls: [], ground: { type: 0, height: 0 }, material: 0, z0: 50 });
const numeric = loads => ({ wires: [[0, 0, 13.4, 0, -1], [0, 0.2, 13.4, 0.2, -1], [0, 0, 0, 0.2, 2], [13.4, 0, 13.4, 0.2, 2]].map(([x1, y1, x2, y2, seg]) => ({ x1, y1, z1: 0, x2, y2, z2: 0, r: 0.001, seg })),
  sources: [{ pos: 'w3c', phase: 0, mag: 1, ratio: 1 }], loads, ground: { type: 0, height: 0 }, material: 0, z0: 50 });
const link = (model, f) => SWShare.encode({ model, calcFreq: f, view: {} });
const $ = sel => `document.querySelector(${JSON.stringify(sel)})`;
const SOLVED = `(() => /ok/.test(${$('#status .pill')}.className) && /\\d/.test(${$('#roZ')}.textContent))()`;
const STATUS = `${$('#status')}.textContent`;
// the impedance the readout shows, as numbers (one decimal on screen)
const shownZ = async p => { const m = /^([\d.]+) ([+−]) j([\d.]+)$/.exec((await p.evaluate(`${$('#roZ')}.textContent`)).trim()); assert.ok(m, 'readout impedance'); return [+m[1], (m[2] === '+' ? 1 : -1) * +m[3]]; };
const near = (got, want, msg) => assert.ok(Math.abs(got[0] - want.R) <= 0.051 && Math.abs(got[1] - want.X) <= 0.051, msg + ': shown ' + got + ', engine ' + want.R + ' ' + want.X);
const input = (p, sel, value) => p.evaluate(`(() => { const e = ${$(sel)}; e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
const click = (p, sel) => p.evaluate(`(() => { ${$(sel)}.click(); return true; })()`);
// the model as the page would share it now
async function shared(p) {
  await input(p, '#shareLink', ''); await click(p, '#shareBtn');
  await p.until(`${$('#shareLink')}.value.includes('#sw=')`);
  const url = await p.evaluate(`${$('#shareLink')}.value`);
  await click(p, '#shareClose');
  return SWShare.decode(url.slice(url.indexOf('#')));
}
const ROW = `(() => { const tr = ${$('#loadTbl tbody tr')}, sum = tr.querySelector('[data-zf-sum]'), b = tr.querySelector('button[data-zf]'); return { type: tr.querySelector('select').value,
  options: [...tr.querySelectorAll('select option')].map(o => o.value + ':' + o.textContent), text: sum ? sum.textContent : null, title: sum ? sum.title : null, bad: sum ? sum.classList.contains('bad') : null,
  ids: [...tr.querySelectorAll('input, select')].map(e => e.id), disabled: [...tr.querySelectorAll('input:disabled')].map(e => e.id), button: b ? b.textContent : null, cells: tr.children.length }; })()`;

test('a share link with a measured termination opens, solves to the engine\'s figures and shows the table', { skip: skip(), timeout: 180000 }, async () => {
  const p = await browser.page({ width: 1440, height: 900, url: await link(LINE([{ pos: 'w4c', type: 3, zf: TABLE, plane: PLANE }]), 7.1), fresh: true });
  await p.until(SOLVED, 90000);
  near(await shownZ(p), MM.solve(numeric([{ pos: 'w4c', type: 3, zf: TABLE }]), 7.1).sources[0], 'the measured table at 7.1 MHz');
  // the loads table: the type is selected, the row says what the table holds, the L/C/R/X cells are gone for this row
  const row = await p.evaluate(ROW);
  assert.equal(row.type, '3');
  assert.deepEqual(row.options, ['0:Series L / C', '2:Parallel L / C (trap)', '1:R + jX', '3:Measured Z(f) table', '4:Ferrite choke']);   // 4: Koen's choke, after the table
  assert.match(row.text, /^5 rows, 3\.5 to 30 MHz · at 7\.1 MHz: 420\.0 − j40\.0 Ω$/);
  assert.equal(row.bad, false);
  assert.equal(row.title, 'Reference plane: ' + PLANE);
  assert.deepEqual(row.ids, ['l0pos', 'l0type'], 'only the position and the type stay controls'); assert.equal(row.button, 'Table…');
  assert.equal(row.cells, 5, 'number, position, type, the table cell across seven columns, delete');

  // a frequency the table does not cover is refused by name; nothing is extrapolated and the shown result stays the old one
  await input(p, '#cFreq', '50'); await click(p, '#calcBtn');
  await p.until(`/err/.test(${$('#status .pill')}.className)`, 60000);
  assert.match(await p.evaluate(STATUS), /Load 1 \(w4c\): the measured Z\(f\) table covers 3\.5 to 30 MHz; 50 MHz is outside it\. Measured data is not extrapolated\./);
  const out = await p.evaluate(ROW);
  assert.match(out.text, /^5 rows, 3\.5 to 30 MHz · 50 MHz is outside the table$/); assert.equal(out.bad, true);
  assert.match(await p.evaluate(`${$('#roF')}.textContent`), /7\.1/, 'the readout still belongs to the last calculation');

  // Share carries the table, the reference plane and the frequency
  const again = await shared(p);
  assert.deepEqual(again.model.loads[0].zf, TABLE); assert.equal(again.model.loads[0].plane, PLANE); assert.equal(again.model.loads[0].type, 3); assert.equal(again.calcFreq, 50);
  await p.close();
});

test('a table is entered in the dialog: pasted rows or a Touchstone .s1p, checked before it is used', { skip: skip(), timeout: 180000 }, async () => {
  const p = await browser.page({ width: 1440, height: 900, url: await link(LINE([{ pos: 'w4c', type: 1, R: 500, X: 0 }]), 7.1), fresh: true });
  await p.until(SOLVED, 90000);
  const before = await shownZ(p);
  near(before, MM.solve(numeric([{ pos: 'w4c', type: 1, R: 500, X: 0 }]), 7.1).sources[0], 'the fixed 500 ohm');
  await p.evaluate(`(() => { ${$('#autoCalc')}.checked = false; return true; })()`);
  // choosing the type opens the dialog, because a measured load is nothing without its table; the load is not changed yet
  await input(p, '#l0type', '3');
  await p.until(`${$('#zfDlg')}.open`);
  assert.match(await p.evaluate(`${$('#zfTitle')}.textContent`), /Load 1 \(w4c\)/);
  assert.equal((await p.evaluate(ROW)).type, '1');
  const set = async text => { await input(p, '#zfTxt', text); return p.evaluate(`({ msg: ${$('#zfMsg')}.textContent, bad: ${$('#zfMsg')}.classList.contains('bad'), off: ${$('#zfUse')}.disabled })`); };
  // nothing yet: cannot be used
  assert.equal((await set('')).off, true);
  // a table without units is refused, and says how to state them
  let s = await set('7.1 500 0\n14.2 480 -20\n');
  assert.equal(s.off, true); assert.equal(s.bad, true); assert.match(s.msg, /does not state its units/);
  // a non-passive row is refused, never repaired
  s = await set('MHz,R,X\n7.1,500,0\n14.2,-3,-20\n');
  assert.equal(s.off, true); assert.match(s.msg, /row 2 \(14\.2 MHz\) has R = -3 ohm.*not passive/);
  s = await set('# MHz S RI R 50\n7.1 0.5 0\n14.2 1.02 0\n');
  assert.equal(s.off, true); assert.match(s.msg, /row 2 \(14\.2 MHz\).*reflection coefficient is 1\.02.*not passive.*not repaired/);
  // a Touchstone one-port: 150 ohm at both rows, converted to ohms, with what the import did
  s = await set('! synthetic test data\n# MHz S RI R 50\n3.5 0.5 0\n14.2 0.5 0\n');
  assert.equal(s.off, false); assert.equal(s.bad, false);
  assert.match(s.msg, /2 rows, 3\.5 to 14\.2 MHz/); assert.match(s.msg, /Touchstone S, RI, 50 Ω/); assert.match(s.msg, /at 7\.1 MHz: 150\.0 \+ j0\.0 Ω/); assert.match(s.msg, /six significant figures/);
  await input(p, '#zfPlane', PLANE); await click(p, '#zfUse');
  await p.until(`!${$('#zfDlg')}.open`);
  const row = await p.evaluate(ROW);
  assert.equal(row.type, '3'); assert.match(row.text, /^2 rows, 3\.5 to 14\.2 MHz · at 7\.1 MHz: 150\.0 \+ j0\.0 Ω$/); assert.equal(row.title, 'Reference plane: ' + PLANE);
  const load = (await shared(p)).model.loads[0];
  assert.equal(load.type, 3); assert.deepEqual(load.zf, [[3.5, 150, 0], [14.2, 150, 0]]); assert.equal(load.plane, PLANE);
  // it solves as a fixed 150 ohm does at this frequency, and differently from the 500 ohm it replaced
  await click(p, '#calcBtn');
  await p.until(`${SOLVED} && !/Model changed/.test(${STATUS})`, 60000);
  const got = await shownZ(p);
  near(got, MM.solve(numeric([{ pos: 'w4c', type: 1, R: 150, X: 0 }]), 7.1).sources[0], 'the table of 150 ohm');
  assert.ok(Math.abs(got[0] - before[0]) > 1, 'the result changed with the termination: ' + before + ' -> ' + got);
  // the dialog opens again on the table as text; Cancel changes nothing
  await click(p, '#loadTbl button[data-zf]');
  await p.until(`${$('#zfDlg')}.open`);
  assert.equal(await p.evaluate(`${$('#zfTxt')}.value`), 'MHz,R,X\n3.5,150,0\n14.2,150,0\n');
  assert.equal(await p.evaluate(`${$('#zfPlane')}.value`), PLANE);
  await set('MHz,R,X\n7.1,1,1\n');
  await click(p, '#zfClose');
  assert.deepEqual((await shared(p)).model.loads[0].zf, [[3.5, 150, 0], [14.2, 150, 0]]);
  // the editor's Undo restores the fixed load as it was
  await click(p, '#edUndo');
  const undone = await p.evaluate(ROW);
  assert.equal(undone.type, '1'); assert.equal(undone.text, null);
  assert.equal(await p.evaluate(`${$('#l0R')}.value`), '500');
  const back = (await shared(p)).model.loads[0];
  assert.equal(back.type, 1); assert.ok(!('zf' in back));
  await p.close();
});

test('legacy loads: the loads table of an example with loads is as it was', { skip: skip(), timeout: 180000 }, async () => {
  const p = await browser.page({ width: 1440, height: 900, fresh: true });
  await p.until(SOLVED, 90000);
  // the trap dipole has two parallel L/C loads
  await p.evaluate(`(() => { const sel = ${$('#exampleSel')}; sel.value = [...sel.options].find(o => /Trap dipole/.test(o.textContent)).value; sel.dispatchEvent(new Event('change')); return true; })()`);
  await p.until(`document.querySelectorAll('#loadTbl tbody tr').length === 2 && ${SOLVED}`, 90000);
  const r = await p.evaluate(ROW);
  assert.equal(r.cells, 11); assert.equal(await p.evaluate(`document.querySelectorAll('#loadTbl thead th').length`), 11);
  assert.deepEqual(r.ids, ['l0pos', 'l0type', 'l0L', 'l0C', 'l0Q', 'l0Qc', 'l0Cp', 'l0R', 'l0X']);
  assert.deepEqual(r.disabled, ['l0R', 'l0X']);
  assert.equal(r.text, null); assert.equal(r.button, null);
  assert.equal(await p.evaluate(`${$('#zfDlg')}.open`), false);
  const loads = (await shared(p)).model.loads;
  assert.equal(loads.length, 2); loads.forEach(l => { assert.equal(l.type, 2); assert.ok(!('zf' in l) && !('plane' in l)); });
  await p.close();
});

test('a band outside a measured table is not calculated and says why; the bands inside it are', { skip: skip(), timeout: 180000 }, async () => {
  const model = Object.assign(LINE([{ pos: 'w4c', type: 3, zf: TABLE, plane: PLANE }]), { bands: [7.1, 14.2, 50.15] });
  const p = await browser.page({ width: 1440, height: 900, url: await link(model, 7.1), fresh: true });
  const BANDS = `[...document.querySelectorAll('#bandRes [data-band]')].map(b => b.textContent)`;
  await p.until(`(() => { const b = ${BANDS}; return b.length === 3 && /SWR/.test(b[0]) && /SWR/.test(b[1]); })()`, 90000);
  const bands = await p.evaluate(BANDS);
  // the two bands the table covers show their results, as the engine gives them
  for (const [i, f] of [[0, 7.1], [1, 14.2]]) {
    const z = MM.solve(numeric([{ pos: 'w4c', type: 3, zf: TABLE }]), f).sources[0];
    assert.ok(bands[i].startsWith(f + ' MHz · SWR ') && bands[i].includes(z.R.toFixed(1) + (z.X >= 0 ? ' + j' : ' − j') + Math.abs(z.X).toFixed(1) + ' Ω'), bands[i]);
  }
  // the band outside it shows no figure, and the reason stands with the warnings; the calculation itself is not an error
  assert.equal(bands[2], '50.15 MHz · –');
  assert.match(await p.evaluate(`${$('#status .pill')}.className`), /ok/);
  const warnings = await p.evaluate(`[...document.querySelectorAll('#warnList li')].map(li => li.textContent)`);
  assert.ok(warnings.includes('Load 1 (w4c): the measured Z(f) table covers 3.5 to 30 MHz; 50.15 MHz is outside it. Measured data is not extrapolated. That band was not calculated.'), JSON.stringify(warnings));
  // choosing that band is the same refusal as typing its frequency
  await p.evaluate(`(() => { document.querySelector('#bandRes [data-band="50.15"]').click(); return true; })()`);
  await p.until(`/err/.test(${$('#status .pill')}.className)`, 60000);
  assert.match(await p.evaluate(STATUS), /50\.15 MHz is outside it\. Measured data is not extrapolated\./);
  // and back on a covered band everything is calculated again, with the far-field tables of the covered bands only
  await p.evaluate(`(() => { document.querySelector('#bandRes [data-band="14.2"]').click(); return true; })()`);
  await p.until(`(() => /ok/.test(${$('#status .pill')}.className) && /14\\.2/.test(${$('#roF')}.textContent) && /SWR/.test(${BANDS}[0]))()`, 90000);
  assert.equal((await p.evaluate(BANDS))[2], '50.15 MHz · –');
  await click(p, 'nav.tabs [data-tab="pattern"]');
  await p.until(`${$('#patSum')}.textContent.length > 20`, 60000);
  const sum = await p.evaluate(`${$('#patSum')}.textContent`);
  assert.ok(/7\.1/.test(sum) && /14\.2/.test(sum) && !/50\.15/.test(sum), sum.slice(0, 300));
  await p.close();
});

test('a sweep that leaves a measured table is not started and says why; a sweep inside it runs', { skip: skip(), timeout: 180000 }, async () => {
  const p = await browser.page({ width: 1440, height: 900, url: await link(LINE([{ pos: 'w4c', type: 3, zf: TABLE, plane: PLANE }]), 7.1), fresh: true });
  await p.until(SOLVED, 90000);
  await click(p, 'nav.tabs [data-tab="sweep"]');
  const SW = `${$('#swStatus')}.textContent`, RUN = `${$('#swRun')}.textContent`;
  const NOT_STARTED = ' Measured data is not extrapolated. The sweep was not started: set its range inside the table.';
  // a range that starts below the table: refused at once, with the load, its range and the first frequency outside it
  await input(p, '#swFrom', '3'); await input(p, '#swTo', '7.5'); await input(p, '#swN', '10');
  await click(p, '#swRun');
  assert.equal(await p.evaluate(SW), 'Load 1 (w4c): the measured Z(f) table covers 3.5 to 30 MHz; 3 MHz is outside it.' + NOT_STARTED);
  assert.equal(await p.evaluate(RUN), 'Run sweep', 'no sweep is running');
  // a range that ends above it names the first frequency above the table
  await input(p, '#swFrom', '29'); await input(p, '#swTo', '31'); await input(p, '#swN', '5');
  await click(p, '#swRun');
  assert.equal(await p.evaluate(SW), 'Load 1 (w4c): the measured Z(f) table covers 3.5 to 30 MHz; 30.5 MHz is outside it.' + NOT_STARTED);
  // the whole-HF plan starts at 1.8 MHz: the same refusal
  await p.evaluate(`(() => { const e = ${$('#swMode')}; e.value = 'hf'; e.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await click(p, '#swRun');
  assert.match(await p.evaluate(SW), /^Load 1 \(w4c\): the measured Z\(f\) table covers 3\.5 to 30 MHz; 1\.8\d* MHz is outside it\. Measured data is not extrapolated\. The sweep was not started/);
  assert.equal(await p.evaluate(RUN), 'Run sweep');
  // inside the table the sweep runs, edge rows included
  await p.evaluate(`(() => { const e = ${$('#swMode')}; e.value = 'custom'; e.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await input(p, '#swFrom', '3.5'); await input(p, '#swTo', '7'); await input(p, '#swN', '6');
  await click(p, '#swRun');
  await p.until(`/^6 points in /.test(${SW})`, 90000);
  // the resonance search probes 2 % either side of the calculation frequency: where that leaves the table it stops with the same message
  await input(p, '#cFreq', '3.52');
  await p.until(`/3\\.52/.test(${$('#roF')}.textContent) && /ok/.test(${$('#status .pill')}.className)`, 60000);
  await click(p, '#resBtn');
  await p.until(`/outside it/.test(${SW})`, 60000);
  assert.match(await p.evaluate(SW), /^Load 1 \(w4c\): the measured Z\(f\) table covers 3\.5 to 30 MHz; 3\.4496 MHz is outside it\. Measured data is not extrapolated\.$/);
  await p.close();
});
