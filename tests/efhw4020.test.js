/* Regression test for the RF.Guru EFHW4020 flat top, 40/20 m, ideal 49:1 (efhwgen.js rfGuruEfhw4020) and the study
 * that set its length and height (validation/efhw4020). Run from the repository root: node --test tests/
 * Pins: the exact name, two default bands (40 m then 20 m, opening on 40 m), the literal geometry and ratio, the
 * 16 m height limit, the original engine's outputs at both bands, the stored study and its objective, stable option
 * ID 49 under RF.Guru Dualband with every older ID, group and default unchanged, the share fixture and the docs.
 * Figures are simulated, not measured. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const { launch, skip } = require('./chromium.js');
const ROOT = path.join(__dirname, '..');
for (const f of ['engine.js', 'hexgen.js', 'structgen.js', 'efhwgen.js', 'share.js']) require(path.join(ROOT, f));
const { MM, SWShare, rfGuruEfhwInvL } = globalThis;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const html = read('index.html');
const plain = v => JSON.parse(JSON.stringify(v));
const study = require(path.join(ROOT, 'validation/efhw4020/sweep.js'));
const results = JSON.parse(read('validation/efhw4020/results.json'));

const NAME = 'RF.Guru EFHW4020 flat top, 40/20 m, 49:1';
const ALIAS = 'RF.Guru EFHW4020 flat top';
const ID = 49;
const LENGTH = 20.51, HEIGHT = 15.9;
const BANDS = [7.1, 14.248];
// literal wire table: radiator (0,0,15.9) -> (20.51,0,15.9), 1 mm; shield 4 m at 30 degrees down to (0,-3.4641,13.9), 5 mm
const WIRES = [['0', '0', '15.9', '20.51', '0', '15.9', '1', '-1'], ['0', '0', '15.9', '0', '-3.4641', '13.9', '5', '-1']];
// original engine (MM.solve), SWR on the 50 ohm side of the ideal 49:1 at the two default bands
const SWR = { 7.1: 1.3996, 14.248: 1.0043 };
const WC = ['x1', 'y1', 'z1', 'x2', 'y2', 'z2', 'r', 'seg'];
const rows = m => m.wires.map(w => WC.map(c => w[c]));
const preset = () => rfGuruEfhwInvL.flatTop4020();
const numeric = m => study.model({ length: +m.wires[0].x2, height: +m.wires[0].z1 });
const swrAt = (m, f) => { const s = MM.solve(numeric(m), f).sources[0]; return study.swrOf(s.R, s.X); };

function appSandbox() {
  const section = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); assert.ok(i >= 0 && j > i, 'section ' + a); return html.slice(i, j); };
  const nodes = {}, log = [];
  const makeElement = () => ({ children: [], appendChild(child) { this.children.push(child); } });
  const ctx = vm.createContext({
    MM, WMStruct: globalThis.WMStruct, hexbeamFromTable: globalThis.hexbeamFromTable, rfGuruEfhwInvL, rfGuruEfoc29: globalThis.rfGuruEfoc29,
    clone: plain, $: q => (nodes[q] = nodes[q] || { value: 'tot' }), loadModel: m => log.push(m), drawPatterns() {},
    document: { createElement: makeElement }
  });
  nodes['#exampleSel'] = makeElement();
  vm.runInContext(section('const NF_MODES', '/* ---------------- worker') + section('/* amateur HF bands per IARU region', '/* Naming of the high-angle window') +
    section('// G3TXQ dimension table', "$('#exampleSel').onchange") + section('const RETIRED_EXAMPLE_ID', '// G3TXQ dimension table'), ctx);
  return { nodes, log, run: c => vm.runInContext(c, ctx) };
}

test('generator: exact name, two default bands opening on 40 m, flat end-fed radiator, ideal 49:1, at most 16 m', () => {
  const m = preset();
  assert.equal(m.name, NAME);
  assert.deepEqual(m.bands, BANDS, 'exactly two bands, 40 m then 20 m');
  assert.equal(m.freq, BANDS[0], 'opens on 40 m');
  assert.ok(m.bands[0] >= 7.0 && m.bands[0] <= 7.2 && m.bands[1] >= 14.0 && m.bands[1] <= 14.35, 'inside the Belgian allocations');
  assert.deepEqual(rows(m), WIRES, 'literal geometry');
  assert.deepEqual(m.sources, [{ pos: 'w1b', phase: 0, mag: 1, ratio: 49 }], 'fed at the radiator end through the ideal 49:1');
  assert.deepEqual([m.loads, m.material, m.z0], [[], 1, 50], 'no compensation coil or other load; copper; 50 ohm');
  assert.equal(m.tls, undefined); assert.equal(m.objects, undefined);
  assert.deepEqual(m.ground, { type: 2, height: 0, eps: 5, sigma: 0.001 }, 'the Belgian presets\' soil');
  const [rad, ret] = m.wires.map(w => Object.fromEntries(WC.map(c => [c, +w[c]])));
  assert.equal(rad.z1, rad.z2, 'radiator horizontal'); assert.equal(rad.y1, rad.y2);
  assert.deepEqual([rad.x1, rad.y1, ret.x1, ret.y1, ret.z1], [0, 0, 0, 0, rad.z1], 'radiator and return meet at the feed, the radiator\'s end');
  assert.equal(rad.x2, LENGTH); assert.equal(rad.z1, HEIGHT);
  for (const w of [rad, ret]) assert.ok(Math.max(w.z1, w.z2) <= 16 && Math.min(w.z1, w.z2) > 0, 'every point between the soil and 16 m');
  assert.ok(Math.abs(Math.hypot(ret.y2, ret.z2 - ret.z1) - 4) < 1e-4, '4 m shield return');
  assert.deepEqual(plain(m), plain(globalThis.rfGuruEfhw4020()), 'the same generator under both names');
  assert.match(m.comment, /ideal lossless 49:1 unun/);
  assert.match(m.comment, /Simulated model, not a published RF\.Guru build/);
  assert.match(m.comment, /No compensation coil or capacitor/);
  assert.match(m.comment, /No measured SWR or loss is implied\.$/);
  assert.match(m.comment, /7\.0–7\.2 and 14\.0–14\.35 MHz/);
});

test('original engine: SWR at both default bands, no warnings, no perfect-mirror fallback', () => {
  const m = preset();
  for (const f of BANDS) {
    const res = MM.solve(numeric(m), f), s = res.sources[0];
    assert.ok(Math.abs(study.swrOf(s.R, s.X) - SWR[f]) < 5e-4, f + ' MHz SWR ' + study.swrOf(s.R, s.X));
    assert.equal(res.mirrorMix, false); assert.deepEqual(res.warnings, []);
  }
  // the study model is this preset: same numbers into the solver as the app's numericModel
  const { run } = appSandbox();
  const app = plain(run('(() => { S.model = normalize(clone(EXAMPLES[EXAMPLE_INDEX_BY_ID.get(' + ID + ')])); return numericModel(); })()'));
  const st = plain(numeric(m));
  assert.deepEqual(app.wires, st.wires); assert.deepEqual(app.sources, st.sources); assert.deepEqual(app.seg, st.seg); assert.deepEqual(app.ground, st.ground);
});

test('study: bounds, tolerances, assumptions and the stored winner are the preset', () => {
  assert.deepEqual(plain(study.BANDS), { '40 m': [7.0, 7.2], '20 m': [14.0, 14.35] });
  assert.deepEqual(results.BANDS, plain(study.BANDS));
  assert.deepEqual(results.BOUNDS, { length: [18.5, 22.5], height: [4, 16] });
  assert.equal(results.BOUNDS.height[1], 16, 'never above the 16 m limit');
  assert.deepEqual(results.tolerances, { crossingMHz: 1e-6, dipMHz: 1e-5, fracTie: 0.002, swrTie: 0.005 });
  assert.deepEqual(results.assumptions, { ratio: 49, ret: 4, slope: 30, rWire: 1, rShield: 5, eps: 5, sigma: 0.001, maxHeight: 16,
    seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 }, material: 'copper' });
  const W = results.winner;
  assert.deepEqual([W.length, W.height], [LENGTH, HEIGHT]);
  assert.deepEqual(results.onBound, { heightMax: false, heightMin: false, lengthMin: false, lengthMax: false }, 'winner inside the searched box');
  // the strict worst-SWR minimum sits on the 16 m cap, inside the SWR tie; rule 4 (lower height) takes 15.9 m
  const cap = results.runnersUp.find(e => e.length === LENGTH && e.height === 16);
  assert.ok(cap && cap.worst < W.worst && W.worst - cap.worst < study.SWR_TIE, 'the 16 m strict minimum is within the tie');
  assert.equal(W.weaker, 1); assert.equal(W.combined, 1);
  assert.equal(W.mirrorMix, false); assert.equal(W.warnings, 0);
  assert.equal(study.rank([W, ...results.runnersUp])[0].length, W.length);
  for (const e of results.runnersUp) {
    assert.ok(e.weaker <= W.weaker + study.FRAC_TIE);
    if (e.weaker >= W.weaker - study.FRAC_TIE && e.combined >= W.combined - study.FRAC_TIE) assert.ok(e.worst >= W.worst - study.SWR_TIE - 1e-9);
  }
  // representative frequencies: 40 m dip below the allocation -> its centre; 20 m dip inside -> the dip, to the kHz
  assert.equal(W.b40.dip.inBand, false); assert.ok(W.b40.dip.f < 7.0);
  assert.equal(W.b20.dip.inBand, true); assert.equal(Math.round(results.dense.winner.b20.dip.f * 1000) / 1000, BANDS[1]);
  assert.equal(results.dense.agrees, true, '1 kHz cross-check picks the same winner');
  for (const d of results.dense.diff) assert.ok(d.weaker < 0.002 && d.worst < 0.002, 'coarse and dense grids agree');
  for (const band of ['40 m', '20 m']) {
    const x = results.exact[band];
    for (const k of ['cross2Lo', 'cross2Hi']) assert.ok(Math.abs(x[k].swr - 2) < 1e-3, band + ' ' + k + ' is a 2:1 crossing');
    assert.ok(x.edgeLo.swr <= 2 && x.edgeHi.swr <= 2, band + ' edges within 2:1');
  }
});

test('study: the winner reproduces from the solver', () => {
  const W = results.winner, e = study.evaluate({ length: W.length, height: W.height });
  assert.deepEqual([e.weaker, e.combined, e.worst, e.b40.w2, e.b20.w2, e.b40.dip, e.b20.dip], [W.weaker, W.combined, W.worst, W.b40.w2, W.b20.w2, W.b40.dip, W.b20.dip]);
});

test('app: stable option ID 49 under RF.Guru Dualband; every older ID, group and the EFOC29 default unchanged', () => {
  const { nodes, log, run } = appSandbox();
  const ids = plain(run('[...EXAMPLE_INDEX_BY_ID].map(([id, i]) => [id, EXAMPLES[i].name])'));
  assert.equal(new Set(ids.map(([id]) => id)).size, ids.length);
  assert.equal(new Set(ids.map(([, n]) => n)).size, ids.length, 'names unique (MCP addresses presets by name)');
  assert.deepEqual(ids.map(([id]) => id).sort((a, b) => a - b), Array.from({ length: 60 }, (_, i) => i).filter(i => i !== 29 && i !== 37));
  const byId = new Map(ids);
  assert.equal(byId.get(ID), NAME);
  assert.equal(byId.get(25), 'RF.Guru EFHW16080 inverted-L, 160/80 m, 68:1');
  assert.equal(byId.get(26), 'RF.Guru EFHW8040 inverted-L, 80/40 m, 70:1');
  assert.equal(byId.get(48), 'RF.Guru EFHW8040 monoband inverted-L, 40 m, 70:1');
  const group = label => nodes['#exampleSel'].children.find(g => g.label === label).children;
  assert.deepEqual(group('RF.Guru Dualband').map(o => o.value), [25, 26, 36, 42, 44, 45, ID]);
  assert.equal(group('RF.Guru Dualband').at(-1).textContent, 'EFHW4020 flat top, 40/20 m, 49:1');
  assert.deepEqual(group('RF.Guru Monoband').map(o => o.value), [43, 46, 47, 48, 50]);
  assert.deepEqual(group('RF.Guru Multiband').map(o => o.value), [34, 27, 28, 30, 35, 40, 41, 38, 39]);
  log.length = 0;
  run('loadExample(EXAMPLE_INDEX_BY_ID.get(' + ID + '))');
  assert.deepEqual(plain(log[0]), plain(Object.assign(preset(), { pol: 'hv' })), 'the menu loads the generator preset');
  assert.equal(nodes['#polSel'].value, 'hv');
  const hb = plain(run('HAM_BANDS[1]'));
  assert.deepEqual(hb.find(([lo, hi]) => BANDS[0] >= lo && BANDS[0] <= hi).slice(0, 2), [7.0, 7.2]);
  assert.deepEqual(hb.find(([lo, hi]) => BANDS[1] >= lo && BANDS[1] <= hi).slice(0, 2), [14.0, 14.35]);
  assert.equal(run('EXAMPLES[DEFAULT_EXAMPLE].name'), 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, flat top', 'desktop default unchanged');
});

test('share fixture: the saved preset opens on 40 m with exactly the two bands', async () => {
  const link = read('tests/fixtures/efhw4020.share').trim(), url = new URL(link);
  assert.equal(url.origin + url.pathname, 'https://sommerwire.app/');
  const s = await SWShare.decode(url.hash), want = SWShare.sanitize({ model: preset(), calcFreq: BANDS[0], view: { pol: 'hv' } });
  assert.deepEqual(plain(s.model), plain(want.model));
  assert.equal(s.calcFreq, BANDS[0]); assert.deepEqual(s.model.bands, BANDS); assert.deepEqual(s.view, { pol: 'hv' });
});

test('MCP: canonical name and short alias', () => {
  const core = read('mcp/src/core.js'), app = read('mcp/src/app.js');
  assert.match(core, new RegExp("\\['" + ALIAS + "', app\\.EFHW4020_FLAT_TOP\\.name\\]"));
  assert.match(app, /EFHW4020_FLAT_TOP/);
});

test('README, Help and the MCP README name the preset, ID, bands, geometry and limits', () => {
  const readme = read('README.md'), help = read('help.html'), mcp = read('mcp/README.md'), ev = read('validation/efhw4020/README.md');
  const label = NAME.replace(/^RF\.Guru /, '');
  assert.ok(readme.includes(label) && help.includes(label));
  assert.ok(mcp.includes('`' + NAME + '`') && mcp.includes('`' + ALIAS + '`'));
  for (const doc of [readme, mcp]) assert.match(doc, /\b49\b/);
  for (const doc of [readme, help, mcp, ev]) {
    for (const f of BANDS) assert.ok(doc.includes(String(f)), f + ' MHz');
    assert.ok(doc.includes('20.51 m'), '20.51 m radiator'); assert.ok(doc.includes('15.9'), '15.9 m height');
    assert.match(doc, /simulat/i);
  }
  for (const doc of [readme, help, ev]) assert.match(doc, /BIPT/);
  assert.ok(readme.includes('tests/fixtures/efhw4020.share'));
  assert.match(readme, /validation\/efhw4020/);
  assert.match(help, /<h3 id="change-efhw4020">/);
  assert.match(help, /RF\.Guru Dualband<\/b> contains[^<]*<[^]*EFHW4020/);
});

let browser;
test.before(async () => { if (!skip()) browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });

test('Chromium: ID 49 opens on 40 m, solves both bands and keeps the EFOC29 startup', { skip: skip(), timeout: 180000 }, async () => {
  const page = await browser.page({ width: 1100, height: 800, fresh: true });
  try {
    const name = "document.querySelector('#mName').value";
    await page.until(`${name}.startsWith('RF.Guru EFOC29') && /SWR/.test(document.querySelector('#bandRes [data-band="3.6"]')?.textContent)`, 90000);
    assert.equal(await page.evaluate(name), 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, flat top', 'EFOC29 startup');
    await page.evaluate(`(() => { const menu = document.querySelector('#exampleSel'); menu.value = '${ID}'; menu.dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('#calcBtn').click(); })()`);
    await page.until(`${name} === ${JSON.stringify(NAME)} && BANDS_DONE()`.replace('BANDS_DONE()', BANDS.map(f => `/SWR/.test(document.querySelector('#bandRes [data-band="${f}"]')?.textContent)`).join(' && ')) + ` && Number(document.querySelector('#roSWR').textContent) > 0`, 90000);
    assert.equal(await page.evaluate("document.querySelector('#cFreq').value"), String(BANDS[0]), 'opens on 40 m');
    assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('#bandRes [data-band]')].map(b => Number(b.dataset.band))`), BANDS);
    assert.equal(await page.evaluate("Number(document.querySelector('#roSWR').textContent)"), +SWR[BANDS[0]].toFixed(2));
    assert.deepEqual(await page.evaluate(`['#polSel', '#edPol'].map(id => document.querySelector(id).value)`), ['hv', 'hv']);
  } finally { await page.close(); }
});
