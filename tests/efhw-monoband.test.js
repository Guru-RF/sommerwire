/* Regression test for the three RF.Guru monoband inverted-L EFHW presets (efhwgen.js keys 160, 80 and 40) and the
 * study that placed their SWR dips (validation/efhw-monoband). Run from the repository root: node --test tests/
 * Pins: each preset is its parent with only the horizontal wire shortened; it opens at its own modelled dip and lists
 * only that one frequency, inside its own band; the stored study reproduces and its winner follows the stated
 * objective; the stable option IDs 46 to 48 collide with nothing and sit under RF.Guru Monoband; both multiband
 * parents, the EFOC29 start and every older ID are unchanged. Figures are simulated, not measured. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const { launch, skip } = require('./chromium.js');
const ROOT = path.join(__dirname, '..');
for (const f of ['engine.js', 'hexgen.js', 'structgen.js', 'efhwgen.js', 'share.js']) require(path.join(ROOT, f));
const { MM, SWShare, rfGuruEfhwInvL, RFGURU_EFHW } = globalThis;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const html = read('index.html');
const plain = v => JSON.parse(JSON.stringify(v));
const studyPath = path.join(ROOT, 'validation/efhw-monoband/sweep.js');
const study = fs.existsSync(studyPath) ? require(studyPath) : null;
const results = study ? require(path.join(ROOT, 'validation/efhw-monoband/results.json')) : null;

const PRESETS = [
  { key: '160', id: 46, parent: '16080', parentId: 25, band: '160 m', edges: [1.81, 2.0], ratio: 68, horiz: 52.13, radiator: 74.43, dip: 1.932,
    name: 'RF.Guru EFHW16080 monoband inverted-L, 160 m, 68:1', swr: 1.3204, w2: [1.880, 1.984], zeroWidth: false },
  { key: '80', id: 47, parent: '8040', parentId: 26, band: '80 m', edges: [3.5, 3.8], ratio: 70, horiz: 26.66, radiator: 39.16, dip: 3.681,
    name: 'RF.Guru EFHW8040 monoband inverted-L, 80 m, 70:1', swr: 1.0846, w2: [3.578, 3.782], zeroWidth: false },
  { key: '40', id: 48, parent: '8040', parentId: 26, band: '40 m', edges: [7.0, 7.2], ratio: 70, horiz: 8.13, radiator: 20.63, dip: 7.102,
    name: 'RF.Guru EFHW8040 monoband inverted-L, 40 m, 70:1', swr: 1.0631, w2: [7.0, 7.2], zeroWidth: false }
];
// the parents as they were on origin/main before these presets: name, start, bands and the literal wire table
const PARENTS = {
  '16080': { name: 'RF.Guru EFHW16080 inverted-L, 160/80 m, 68:1', freq: 1.85, bands: [1.85, 3.65] },
  '8040': { name: 'RF.Guru EFHW8040 inverted-L, 80/40 m, 70:1', freq: 3.65, bands: [3.65, 7.1] }
};
const PARENT_WIRES = {
  '16080': [['0', '0', '3.7', '0', '0', '26', '1', '-1'], ['0', '0', '26', '59.7', '0', '26', '1', '-1'], ['0', '0', '3.7', '0', '-7.3321', '0.5', '5', '-1']],
  '8040': [['0', '0', '1', '0', '0', '13.5', '1', '-1'], ['0', '0', '13.5', '28.36', '0', '13.5', '1', '-1'], ['0', '0', '1', '0', '-4', '1', '5', '-1']]
};
const WC = ['x1', 'y1', 'z1', 'x2', 'y2', 'z2', 'r', 'seg'];
const rows = m => m.wires.map(w => WC.map(c => w[c]));
const swrAt = (m, f) => { const s = MM.solve(study.numeric(m), f).sources[0]; return study.swrOf(s.R, s.X); };

// the app's example registry and menu, with the page stubbed (as tests/fork-defaults.test.js does)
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

test('generator: each monoband preset is its parent with only the horizontal wire shortened', () => {
  for (const p of PRESETS) {
    assert.ok(RFGURU_EFHW[p.key], 'efhwgen.js has the ' + p.band + ' monoband entry');
    const m = rfGuruEfhwInvL(p.key), parent = rfGuruEfhwInvL(p.parent);
    assert.equal(m.name, p.name);
    assert.notEqual(m.name, parent.name);
    const w = rows(m), pw = rows(parent);
    assert.deepEqual([w[0], w[2]], [pw[0], pw[2]], 'vertical radiator and shield return are the parent\'s');
    assert.deepEqual(w[1].filter((_, i) => i !== 3), pw[1].filter((_, i) => i !== 3), 'the horizontal wire differs only in its far end');
    assert.equal(w[1][3], String(p.horiz), 'horizontal length');
    assert.ok(+w[1][3] < +pw[1][3], 'shortened, never lengthened: trimming removes wire');
    assert.deepEqual([m.sources, m.loads, m.ground, m.material, m.z0], [parent.sources, parent.loads, parent.ground, parent.material, parent.z0]);
    assert.equal(m.sources[0].ratio, p.ratio, 'the parent\'s ideal unun ratio');
    const n = study.numeric(m);
    assert.ok(Math.abs(n.wires[0].z2 - n.wires[0].z1 + n.wires[1].x2 - p.radiator) < 1e-9, 'radiator length');
    assert.match(m.comment, /^Monoband model variant of the RF\.Guru EFHW\d+ inverted-L preset, not a separate RF\.Guru product/);
    assert.match(m.comment, /No measured SWR or loss is implied\.$/);
    assert.match(m.comment, /ideal lossless transformer/);
    assert.match(m.comment, /Belgian \d+ m allocation/);
  }
  assert.match(rfGuruEfhwInvL('40').comment, /fundamental half-wave.*different operating mode.*second harmonic/);
});

test('generator: each preset opens at its own modelled dip and lists only that frequency, inside its own band', () => {
  for (const p of PRESETS) {
    const m = rfGuruEfhwInvL(p.key), [lo, hi] = p.edges;
    assert.equal(m.freq, p.dip);
    assert.deepEqual(m.bands, [p.dip], 'one frequency: its own band only');
    assert.ok(m.freq > lo && m.freq < hi, 'inside the ' + p.band + ' allocation');
    for (const other of PRESETS) if (other !== p) assert.ok(!(m.freq >= other.edges[0] && m.freq <= other.edges[1]));
    const at = swrAt(m, p.dip);
    assert.ok(Math.abs(at - p.swr) < 5e-4, p.band + ' SWR at the dip: ' + at);
    // a dip, to the kHz: 1 kHz either side is no lower than 0.1 % below it
    for (const d of [-0.001, 0.001]) assert.ok(swrAt(m, p.dip + d) > at - 1e-3, 'the start frequency is the dip');
    const res = MM.solve(study.numeric(m), p.dip);
    assert.equal(res.mirrorMix, false, 'Sommerfeld soil, no perfect-mirror fallback');
    assert.deepEqual(res.warnings, []);
  }
});

test('the parents are untouched: names, start frequencies, bands and wire tables', () => {
  for (const [key, want] of Object.entries(PARENTS)) {
    const m = rfGuruEfhwInvL(key);
    assert.deepEqual([m.name, m.freq, m.bands], [want.name, want.freq, want.bands]);
    assert.deepEqual(rows(m), PARENT_WIRES[key]);
    assert.doesNotMatch(m.comment, /Monoband model variant/);
    assert.match(m.comment, /^Sourced from RF\.Guru: /);
  }
});

test('study: Belgian allocation edges, the parent starting points and the stated tolerances', () => {
  assert.deepEqual(plain(study.BANDS), { '160 m': [1.81, 2.0], '80 m': [3.5, 3.8], '40 m': [7.0, 7.2] });
  assert.deepEqual(plain(results.BANDS), plain(study.BANDS));
  assert.deepEqual(results.tolerances, { crossingMHz: 1e-6, dipMHz: 1e-5, widthTieMHz: 0.001, swrTie: 0.005, horizontalStepM: 0.01 });
  for (const p of PRESETS) {
    const c = study.CASES[p.key], r = results.cases[p.key];
    assert.equal(c.parent, p.parent);
    assert.equal(c.band, p.band);
    const parent = study.numeric(rfGuruEfhwInvL(p.parent));
    assert.deepEqual(r.parent.wires, parent.wires, 'the study started from the materialized parent preset');
    assert.equal(r.parent.ratio, p.ratio);
    assert.ok(c.horiz[1] <= RFGURU_EFHW[p.parent].total - (parent.wires[0].z2 - parent.wires[0].z1) + 1e-9, 'never longer than the supplied wire');
    // the study model is the preset: same numbers into the solver
    assert.deepEqual(study.model(p.key, p.horiz), Object.assign(study.numeric(rfGuruEfhwInvL(p.key)), { name: parent.name, freq: parent.freq }));
  }
});

test('study: the stored winners are the presets, follow the objective and survive the checks', () => {
  for (const p of PRESETS) {
    const r = results.cases[p.key], fam = r.families[r.selected], w = fam.winner;
    assert.equal(w.horiz, p.horiz, p.band + ' winner');
    assert.equal(Math.round(w.dip.f * 1000) / 1000, p.dip, 'the preset opens at the winner\'s dip, to the kHz');
    assert.equal(w.dip.inBand, true);
    assert.equal(fam.zeroWidth, p.zeroWidth);
    assert.equal(fam.atBound, false, 'not on the edge of the searched lengths');
    assert.equal(w.mirrorMix, false);
    assert.equal(w.warnings, 0);
    assert.deepEqual([Math.round(w.w2.lo * 1000) / 1000, Math.round(w.w2.hi * 1000) / 1000], p.w2, '2:1 window');
    assert.ok(w.w3.width >= w.w2.width && w.w2.unclipped.width >= w.w2.width - 1e-9);
    assert.ok(w.w2.width > r.baseline.w2.width, 'wider in band than the unchanged parent');
    // the objective: nothing evaluated is more than the tie tolerance wider, and no tied candidate has a lower worst SWR
    for (const e of fam.runnersUp) {
      assert.ok(e.w2.width <= w.w2.width + study.WIDTH_TIE + 1e-9, 'no runner-up is wider beyond the tie tolerance');
      if (e.w2.width >= w.w2.width - 1e-9) assert.ok(e.worstInBand >= w.worstInBand - study.SWR_TIE - 1e-9);
    }
    assert.equal(study.rank([w, ...fam.runnersUp], r.parent.horiz)[0], w);
    assert.equal(r.denseAgrees, true, 'the same winner on the 1 kHz grid');
    assert.ok(r.denseMaxDiff.widthKHz < 0.01 && r.denseMaxDiff.worstSwr < 0.001, 'coarse and 1 kHz grids agree');
    // segmentation: the dip moves by well under 1 % and the 2:1 width by under 1 kHz
    for (const s of ['x2', 'x4']) {
      const e = r.segmentation[s];
      assert.ok(Math.abs(e.dip.f - w.dip.f) / w.dip.f < 0.002, p.band + ' ' + s + ' dip');
      assert.ok(Math.abs(e.w2.width - w.w2.width) < 0.001, p.band + ' ' + s + ' width');
    }
    for (const s of ['average', 'good']) assert.ok(r.soil[s].dip && Number.isFinite(r.soil[s].worstInBand), 'soil comparison ' + s);
  }
  // 40 m: the fundamental half-wave wins; the harmonic-size wire is a labelled comparator held to the supplied 41 m
  const r40 = results.cases['40'];
  assert.equal(r40.selected, 'fundamental');
  assert.ok(r40.families.fundamental.winner.dip.halfWaves > 0.9 && r40.families.fundamental.winner.dip.halfWaves < 1.1);
  const h = r40.families.harmonic.winner;
  assert.ok(h.dip.halfWaves > 1.9 && h.dip.halfWaves < 2.1);
  assert.equal(h.horiz, 28.5);
  assert.equal(r40.families.harmonic.atBound, true);
  assert.ok(h.w2.width < r40.families.fundamental.winner.w2.width);
  assert.match(r40.extended.note, /comparator only/);
  // 160 and 80 m: the band is wider than the 2:1 window, so the worst in-band SWR is above 2 and is reported
  for (const k of ['160', '80']) assert.ok(results.cases[k].families.all.winner.worstInBand > 3);
});

test('study: a stored winner reproduces from the solver (40 m)', () => {
  const w = results.cases['40'].families.fundamental.winner, e = study.evaluate({ case: '40', horiz: w.horiz });
  assert.deepEqual([e.w2, e.w3, e.worstInBand, e.edgeLo, e.edgeHi, e.dip], [w.w2, w.w3, w.worstInBand, w.edgeLo, w.edgeHi, w.dip]);
});

test('app: stable option IDs 46 to 48 collide with nothing and sit under RF.Guru Monoband', () => {
  const { nodes, log, run } = appSandbox();
  const ids = plain(run('[...EXAMPLE_INDEX_BY_ID].map(([id, i]) => [id, EXAMPLES[i].name])'));
  assert.equal(new Set(ids.map(([id]) => id)).size, ids.length, 'every option ID is unique');
  assert.equal(ids.length, run('EXAMPLES.length'), 'every example has an ID');
  assert.equal(new Set(ids.map(([, name]) => name)).size, ids.length, 'every example name is unique (MCP addresses presets by name)');
  for (const retired of [29, 37]) assert.ok(!ids.some(([id]) => id === retired), 'retired ID ' + retired + ' stays unused');
  const byId = new Map(ids);
  for (const p of PRESETS) {
    assert.equal(byId.get(p.id), p.name, 'ID ' + p.id);
    assert.equal(byId.get(p.parentId), rfGuruEfhwInvL(p.parent).name, 'the parent keeps ID ' + p.parentId);
  }
  // every older ID keeps its preset
  assert.deepEqual(ids.map(([id]) => id).sort((a, b) => a - b), Array.from({ length: 67 }, (_, i) => i).filter(i => i !== 29 && i !== 37));
  assert.equal(byId.get(43), 'RF.Guru EFOC30 end-fed off-centre, 30 m, 4:1, flat top');
  assert.equal(byId.get(45), 'RF.Guru EFOC1712 end-fed off-centre, 17/12 m, 4:1, sloper, 2.62 m stub');
  assert.equal(byId.get(27), 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, flat top');
  const group = label => nodes['#exampleSel'].children.find(g => g.label === label).children;
  assert.deepEqual(group('RF.Guru Monoband').map(o => o.value), [43, 46, 47, 48, 50], '50: EFHW20 flat top');
  assert.deepEqual(group('RF.Guru Monoband').slice(1, 4).map(o => o.textContent), PRESETS.map(p => p.name.replace(/^RF\.Guru /, '')));
  assert.deepEqual(group('RF.Guru Dualband').map(o => o.value), [25, 26, 36, 42, 44, 45, 49], 'both multiband parents stay under Dualband (49: EFHW4020 flat top)');
  assert.deepEqual(group('RF.Guru Multiband').map(o => o.value), [34, 27, 28, 30, 35, 40, 41, 38, 39]);
  // the menu loads the generator's preset, in the parents' horizontal + vertical view
  for (const p of PRESETS) {
    log.length = 0;
    run('loadExample(EXAMPLE_INDEX_BY_ID.get(' + p.id + '))');
    assert.deepEqual(plain(log[0]), plain(Object.assign(rfGuruEfhwInvL(p.key), { pol: 'hv' })));
    assert.equal(nodes['#polSel'].value, 'hv');
    const band = plain(run('HAM_BANDS[1]')).find(([lo, hi]) => p.dip >= lo && p.dip <= hi);
    assert.deepEqual(band.slice(0, 2), p.edges, 'the app\'s Region 1 ' + p.band + ' edges are the Belgian allocation edges');
  }
  assert.match(run('EXAMPLES[DEFAULT_EXAMPLE].name'), /^RF\.Guru EFOC29 .*flat top$/, 'an ordinary visit still opens the EFOC29 flat top');
});

test('share fixtures: one saved model per winner, opening at the dip with only its own band', async () => {
  for (const p of PRESETS) {
    const link = read('tests/fixtures/efhw-monoband-' + p.key + '.share').trim(), url = new URL(link);
    assert.equal(url.origin + url.pathname, 'https://sommerwire.app/');
    const s = await SWShare.decode(url.hash), want = SWShare.sanitize({ model: rfGuruEfhwInvL(p.key), calcFreq: p.dip, view: { pol: 'hv' } });
    assert.deepEqual(plain(s.model), plain(want.model));
    assert.equal(s.calcFreq, p.dip);
    assert.deepEqual(s.model.bands, [p.dip]);
    assert.deepEqual(s.view, { pol: 'hv' });
    // Equivalent models can produce different DEFLATE byte streams across runtimes.
    assert.deepEqual(plain(await SWShare.decode(await SWShare.encode(want))), plain(s), 'the current preset round-trips to the fixture model');
  }
});

test('README, Help and the MCP README name the three presets, their IDs, the band edges and the limits', () => {
  const readme = read('README.md'), help = read('help.html'), mcp = read('mcp/README.md'), study = read('validation/efhw-monoband/README.md');
  for (const p of PRESETS) {
    const label = p.name.replace(/^RF\.Guru /, '');
    assert.ok(readme.includes(label) && help.includes(label), label + ' in README and Help');
    assert.ok(mcp.includes('`' + p.name + '`'), p.name + ' as an MCP example name');
    for (const doc of [readme, mcp]) assert.match(doc, new RegExp('\\b' + p.id + '\\b'));
    for (const doc of [readme, help, mcp, study]) assert.ok(doc.includes(String(p.dip)), p.dip + ' MHz');
    assert.ok(readme.includes('tests/fixtures/efhw-monoband-' + p.key + '.share'));
  }
  for (const doc of [readme, help, study]) {
    assert.match(doc, /BIPT/);
    assert.match(doc, /24 May 2019/);
    assert.match(doc, /simulat/i);
  }
  assert.match(readme, /validation\/efhw-monoband/);
  assert.match(study, /allocation/i);
  assert.match(study, /band plan/i);
  assert.match(help, /<h3 id="change-efhw-monoband">/);
});

let browser;
test.before(async () => { if (!skip()) browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });

test('Chromium: each preset opens at its dip, shows one band button and its own band only', { skip: skip(), timeout: 180000 }, async () => {
  const page = await browser.page({ width: 1100, height: 800, fresh: true });
  try {
    const name = "document.querySelector('#mName').value";
    const pickers = `[...document.querySelectorAll('#bandRes [data-band]')].map(b => Number(b.dataset.band))`;
    await page.until(`${name}.startsWith('RF.Guru EFOC29') && /SWR/.test(document.querySelector('#bandRes [data-band="3.6"]')?.textContent)`, 90000);
    assert.equal(await page.evaluate(name), 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, flat top', 'EFOC29 startup');
    const groups = await page.evaluate(`[...document.querySelectorAll('#exampleSel optgroup')].map(g => [g.label, [...g.children].map(o => +o.value)])`);
    assert.deepEqual(groups[0], ['RF.Guru Monoband', [43, 46, 47, 48, 50]]);
    for (const p of PRESETS) {
      await page.evaluate(`(() => { const menu = document.querySelector('#exampleSel'); menu.value = '${p.id}'; menu.dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('#calcBtn').click(); })()`);
      await page.until(`${name} === ${JSON.stringify(p.name)} && /SWR/.test(document.querySelector('#bandRes [data-band="${p.dip}"]')?.textContent) && Number(document.querySelector('#roSWR').textContent) > 0`, 90000);
      assert.equal(await page.evaluate("document.querySelector('#cFreq').value"), String(p.dip), 'opens at the dip');
      assert.deepEqual(await page.evaluate(pickers), [p.dip], 'only its own band');
      assert.equal(await page.evaluate("Number(document.querySelector('#roSWR').textContent)"), +p.swr.toFixed(2));
      assert.deepEqual(await page.evaluate(`['#polSel', '#edPol'].map(id => document.querySelector(id).value)`), ['hv', 'hv']);
    }
  } finally { await page.close(); }
});
