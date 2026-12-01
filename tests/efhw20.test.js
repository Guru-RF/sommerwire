/* Regression test for the RF.Guru EFHW20 flat top, 20 m, ideal 49:1 (efhwgen.js rfGuruEfhw20) and the study that
 * derived it from the EFHW4020 flat top (validation/efhw20). Run from the repository root: node --test tests/
 * Pins: exact half of the parent radiator as the baseline; only the radiator length differs from the parent; one band
 * at the validated 20 m dip; the original engine's output; the stored study and its objective; stable option ID 50
 * under RF.Guru Monoband with every older ID, group and default unchanged; the share fixture, MCP alias and docs.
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
const P = require(path.join(ROOT, 'validation/efhw4020/sweep.js'));
const study = require(path.join(ROOT, 'validation/efhw20/sweep.js'));
const results = JSON.parse(read('validation/efhw20/results.json'));

const NAME = 'RF.Guru EFHW20 flat top, 20 m, 49:1', ALIAS = 'RF.Guru EFHW20 flat top', ID = 50;
const PARENT = 'RF.Guru EFHW4020 flat top, 40/20 m, 49:1';
const HALF = 10.255, LENGTH = 10.07, DIP = 14.169;
const WIRES = [['0', '0', '15.9', '10.07', '0', '15.9', '1', '-1'], ['0', '0', '15.9', '0', '-3.4641', '13.9', '5', '-1']];
const SWR_AT_DIP = 1.2158;
const WC = ['x1', 'y1', 'z1', 'x2', 'y2', 'z2', 'r', 'seg'];
const rows = m => m.wires.map(w => WC.map(c => w[c]));
const preset = () => rfGuruEfhwInvL.flatTop20();
const numeric = m => P.model({ length: +m.wires[0].x2, height: +m.wires[0].z1 });
const swrAt = (m, f) => { const s = MM.solve(numeric(m), f).sources[0]; return P.swrOf(s.R, s.X); };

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

test('derivation: half the EFHW4020 radiator is the baseline; only the radiator length differs from the parent', () => {
  const m = preset(), parent = rfGuruEfhwInvL.flatTop4020();
  assert.equal(parent.name, PARENT);
  assert.equal(+parent.wires[0].x2 / 2, HALF, 'exactly half the parent radiator');
  assert.equal(study.half(), HALF); assert.equal(results.half, HALF);
  assert.equal(m.name, NAME);
  assert.deepEqual(rows(m), WIRES, 'literal geometry');
  const w = rows(m), pw = rows(parent);
  assert.deepEqual(w[1], pw[1], 'the parent return wire: 4 m shield at 30 degrees to the ideal choke');
  assert.deepEqual(w[0].filter((_, i) => i !== 3), pw[0].filter((_, i) => i !== 3), 'the radiator differs only in its far end (same height, feed end, radius)');
  for (const k of ['sources', 'loads', 'ground', 'material', 'z0']) assert.deepEqual(m[k], parent[k], k + ' as the parent');
  assert.equal(m.sources[0].ratio, 49);
  assert.deepEqual(m.bands, [DIP], 'one band only'); assert.equal(m.freq, DIP);
  assert.ok(DIP > 14.0 && DIP < 14.35, 'inside the 20 m allocation');
  for (const x of m.wires) assert.ok(Math.max(+x.z1, +x.z2) <= 16, 'no point above 16 m');
  assert.equal(results.trim, -0.185); assert.equal(+(LENGTH - HALF).toFixed(3), -0.185);
  assert.match(m.comment, /derived from the RF\.Guru EFHW4020 flat-top model/);
  assert.match(m.comment, /exactly half the EFHW4020 radiator, 10\.255 m/);
  assert.match(m.comment, /No measured SWR or loss is implied\.$/);
  assert.deepEqual(plain(m), plain(globalThis.rfGuruEfhw20()));
  // the parent itself is untouched by the derivation
  assert.deepEqual(parent.bands, [7.1, 14.248]); assert.equal(parent.wires[0].x2, '20.51');
});

test('original engine: the default frequency is the validated dip, no warnings, no mirror fallback', () => {
  const m = preset(), at = swrAt(m, DIP);
  assert.ok(Math.abs(at - SWR_AT_DIP) < 5e-4, 'SWR at the dip ' + at);
  for (const d of [-0.001, 0.001]) assert.ok(swrAt(m, DIP + d) > at - 1e-3, 'a dip to the kHz');
  const res = MM.solve(numeric(m), DIP);
  assert.equal(res.mirrorMix, false); assert.deepEqual(res.warnings, []);
  const { run } = appSandbox();
  const app = plain(run('(() => { S.model = normalize(clone(EXAMPLES[EXAMPLE_INDEX_BY_ID.get(' + ID + ')])); return numericModel(); })()'));
  const st = plain(numeric(m));
  for (const k of ['wires', 'sources', 'seg', 'ground']) assert.deepEqual(app[k], st[k], k + ': the study model is the app model');
});

test('study: baseline, objective and checks', () => {
  assert.deepEqual(results.edges, [14.0, 14.35]);
  assert.deepEqual(results.parent.wires, plain(rfGuruEfhwInvL.flatTop4020().wires), 'started from the materialized parent');
  assert.deepEqual(results.tolerances, { crossingMHz: 1e-6, dipMHz: 1e-5, widthTieMHz: 0.001, swrTie: 0.005 });
  const B = results.baseline, W = results.winner;
  assert.equal(B.length, HALF);
  assert.equal(B.b20.w2.width, 0.35, 'the half-length baseline already covers the whole allocation at SWR 2');
  assert.equal(B.b20.dip.inBand, false); assert.ok(B.b20.dip.f < 14.0, 'baseline dip below the band');
  assert.equal(W.length, LENGTH);
  assert.equal(W.b20.w2.width, B.b20.w2.width, 'the trim does not widen the in-band SWR 2 coverage (already 100 %)');
  assert.ok(W.b20.worst < B.b20.worst - 0.4, 'the trim lowers the worst in-band SWR (tie rule 2)');
  assert.equal(W.b20.dip.inBand, true);
  assert.equal(Math.round(results.denseCheck.winner.b20.dip.f * 1000) / 1000, DIP, 'the default frequency is the dense-grid dip, to the kHz');
  assert.equal(results.onBound, false);
  assert.equal(results.denseCheck.agrees, true);
  assert.equal(study.rank([W, ...results.runnersUp.map(e => ({ length: e.length, b20: { w2: { width: e.w2 }, worst: e.worst } }))], HALF)[0], W);
  for (const k of ['cross2Lo', 'cross2Hi']) assert.ok(Math.abs(results.exact[k].swr - 2) < 1e-3);
  assert.ok(results.exact.edgeLo.swr < 2 && results.exact.edgeHi.swr < 2);
  for (const e of results.sensitivity) assert.equal(e.w2, 0.35, 'whole band in every sensitivity case: ' + JSON.stringify([e.seg, e.soil, e.geom]));
});

test('study: the winner reproduces from the solver', () => {
  const W = results.winner, e = study.evaluate({ length: W.length });
  assert.deepEqual([e.b20.w2, e.b20.w3, e.b20.worst, e.b20.dip], [W.b20.w2, W.b20.w3, W.b20.worst, W.b20.dip]);
});

test('app: stable option ID 50 under RF.Guru Monoband; older IDs, groups and the EFOC29 default unchanged', () => {
  const { nodes, log, run } = appSandbox();
  const ids = plain(run('[...EXAMPLE_INDEX_BY_ID].map(([id, i]) => [id, EXAMPLES[i].name])'));
  assert.deepEqual(ids.map(([id]) => id).sort((a, b) => a - b), Array.from({ length: 61 }, (_, i) => i).filter(i => i !== 29 && i !== 37));
  assert.equal(new Set(ids.map(([, n]) => n)).size, ids.length);
  const byId = new Map(ids);
  assert.equal(byId.get(ID), NAME); assert.equal(byId.get(49), PARENT);
  const group = label => nodes['#exampleSel'].children.find(g => g.label === label).children;
  assert.deepEqual(group('RF.Guru Monoband').map(o => o.value), [43, 46, 47, 48, ID]);
  assert.equal(group('RF.Guru Monoband').at(-1).textContent, 'EFHW20 flat top, 20 m, 49:1');
  assert.deepEqual(group('RF.Guru Dualband').map(o => o.value), [25, 26, 36, 42, 44, 45, 49]);
  log.length = 0;
  run('loadExample(EXAMPLE_INDEX_BY_ID.get(' + ID + '))');
  assert.deepEqual(plain(log[0]), plain(Object.assign(preset(), { pol: 'hv' })));
  assert.equal(run('EXAMPLES[DEFAULT_EXAMPLE].name'), 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, flat top');
});

test('share fixture: the saved preset opens at the 20 m dip with one band', async () => {
  const url = new URL(read('tests/fixtures/efhw20.share').trim());
  assert.equal(url.origin + url.pathname, 'https://sommerwire.app/');
  const s = await SWShare.decode(url.hash), want = SWShare.sanitize({ model: preset(), calcFreq: DIP, view: { pol: 'hv' } });
  assert.deepEqual(plain(s.model), plain(want.model));
  assert.equal(s.calcFreq, DIP); assert.deepEqual(s.model.bands, [DIP]); assert.deepEqual(s.view, { pol: 'hv' });
});

test('MCP alias, README, Help and MCP README', () => {
  assert.match(read('mcp/src/core.js'), new RegExp("\\['" + ALIAS + "', app\\.EFHW20_FLAT_TOP\\.name\\]"));
  const readme = read('README.md'), help = read('help.html'), mcp = read('mcp/README.md'), ev = read('validation/efhw20/README.md');
  assert.ok(readme.includes('EFHW20 flat top, 20 m, 49:1') && help.includes('EFHW20 flat top, 20 m, 49:1'));
  assert.ok(mcp.includes('`' + NAME + '`') && mcp.includes('`' + ALIAS + '`'));
  for (const doc of [readme, mcp]) assert.match(doc, /\b50\b/);
  for (const doc of [readme, help, mcp, ev]) {
    for (const s of ['10.255 m', '10.07 m', String(DIP)]) assert.ok(doc.includes(s), s);
    assert.match(doc, /simulat/i);
  }
  assert.ok(readme.includes('tests/fixtures/efhw20.share'));
  assert.match(readme, /validation\/efhw20/);
  assert.match(help, /<b>RF\.Guru Monoband<\/b> contains[^]*EFHW20/);
});

let browser;
test.before(async () => { if (!skip()) browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });

test('Chromium: ID 50 opens at the dip with one band', { skip: skip(), timeout: 180000 }, async () => {
  const page = await browser.page({ width: 1100, height: 800, fresh: true });
  try {
    const name = "document.querySelector('#mName').value";
    await page.until(`${name}.startsWith('RF.Guru EFOC29') && /SWR/.test(document.querySelector('#bandRes [data-band="3.6"]')?.textContent)`, 90000);
    await page.evaluate(`(() => { const menu = document.querySelector('#exampleSel'); menu.value = '${ID}'; menu.dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('#calcBtn').click(); })()`);
    await page.until(`${name} === ${JSON.stringify(NAME)} && /SWR/.test(document.querySelector('#bandRes [data-band="${DIP}"]')?.textContent) && Number(document.querySelector('#roSWR').textContent) > 0`, 90000);
    assert.equal(await page.evaluate("document.querySelector('#cFreq').value"), String(DIP));
    assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('#bandRes [data-band]')].map(b => Number(b.dataset.band))`), [DIP]);
    assert.equal(await page.evaluate("Number(document.querySelector('#roSWR').textContent)"), +SWR_AT_DIP.toFixed(2));
  } finally { await page.close(); }
});
