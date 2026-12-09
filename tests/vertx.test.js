/* RF.Guru VertX rigid multiband verticals (index.html: VERTX_A, VERTX_B, VERTX_C and the RF.Guru Rigid Multiband
 * Verticals group of the Antennas menu; validation/vertx). The three supplied share links are the fixtures, byte for byte
 * and in A/B/C order: tests/fixtures/vertx-a.share, vertx-b.share and vertx-c.share.
 * Run from the repository root:  node --test tests/vertx.test.js   (SW_REQUIRE_CHROMIUM=1: the browser part too)
 * Pins: each preset is the model of its link with only the name changed; stable IDs 57-59 in a fourth RF.Guru group
 * between RF.Guru Multiband and DX Commander; the links' opening frequency (14.175 MHz), bands, junctions at wire ends
 * only and their pattern view, which is none: opening one keeps the view on screen, as a preset without pol does; every
 * older ID, group and the EFOC29 default unchanged; one solve per preset, at its opening frequency, against
 * validation/vertx/results.json; the docs; the menu, source parity and page width in Chromium at 1280 and 390 px.
 * The models have 75-79 wires and about 1,400 segments, so the solves are kept to a few. Simulated, not measured. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { evidenceLink } = require('./evidence-links');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const zlib = require('zlib');
const { launch, skip } = require('./chromium.js');
const ROOT = path.join(__dirname, '..');
for (const f of ['engine.js', 'hexgen.js', 'structgen.js', 'efhwgen.js', 'share.js', 'topology.js']) require(path.join(ROOT, f));
const { MM, SWShare, SWTopology } = globalThis;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const html = read('index.html');
const plain = v => JSON.parse(JSON.stringify(v));
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ': got ' + a + ', expected ' + b + ' ± ' + tol);
const results = () => JSON.parse(read('validation/vertx/results.json'));

// SHA-256 of the supplied shares.txt: the three links, one per line, A, B then C
const INPUT_SHA256 = '6bfc4d8fa9d2a5f54d0be70628696834cfaef4a45cfe2fabd5b35353447ce85f';
const F0 = 14.175;   // each link's calculation and design frequency: the presets open there
const B8 = [3.65, 7.1, 10.125, 14.175, 18.118, 21.225, 24.94, 28.5];
// radius in mm and segment count of the wires: the tube (17.5 mm), the clamp arms (4), the feed lead (1), wires and radials (0.8)
const AB_RADII = { 17.5: 2, 4: 5, 1: 1, 0.8: 71 }, AB_SEGS = { 25: 1, 2: 1, 1: 6, '-1': 7, 20: 64 };
const PRESETS = [
  { id: 57, file: 'vertx-a.share', name: 'RF.Guru VertX A, original layout', label: 'VertX A, original layout',
    link: 'VertX 80/40/20/15/10, tuned (A: wires beside the tube)', wires: 79, bands: B8, radii: AB_RADII, segs: AB_SEGS, estimate: 1627 },
  { id: 58, file: 'vertx-b.share', name: 'RF.Guru VertX B, 10 m wire sloped out', label: 'VertX B, 10 m wire sloped out',
    link: 'VertX 80/40/20/15/10, tuned (B: 10 m wire sloped out)', wires: 79, bands: B8, radii: AB_RADII, segs: AB_SEGS, estimate: 1626 },
  { id: 59, file: 'vertx-c.share', name: 'RF.Guru VertX C, no 40/80 m wires, 15 and 10 m wires sloped out',
    label: 'VertX C, no 40/80 m wires, 15 and 10 m wires sloped out', link: 'VertX 20/15/10, tuned (C: no 40/80 m wires, 15 and 10 m wires sloped out)',
    wires: 75, bands: B8.slice(2), radii: { 17.5: 2, 4: 5, 1: 1, 0.8: 67 }, segs: { 22: 1, 2: 1, 1: 6, '-1': 3, 20: 64 }, estimate: 1449 }
];
const GROUP = 'RF.Guru Rigid Multiband Verticals';
const GROUPS = ['RF.Guru Monoband', 'RF.Guru Dualband', 'RF.Guru Multiband', GROUP, 'DX Commander', '160 m', '80 m', '40 m', '20 m', 'Multi-band HF', 'VHF / UHF'];
const EFOC29_FLAT = 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, flat top';
const fixtureBytes = p => fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', p.file));
const hashOf = p => new URL(fixtureBytes(p).toString('utf8').trim()).hash;
const payloadOf = hash => {
  const m = /^#sw=1\.([a-z])\.(.*)$/.exec(hash), bytes = Buffer.from(m[2], 'base64url');
  return (m[1] === 'd' ? zlib.inflateRawSync(bytes) : bytes).toString('utf8');
};

function appSandbox() {
  const section = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); assert.ok(i >= 0 && j > i, 'section ' + a); return html.slice(i, j); };
  const nodes = {}, log = [];
  const makeElement = () => ({ children: [], appendChild(child) { this.children.push(child); } });
  const ctx = vm.createContext({
    MM, WMStruct: globalThis.WMStruct, hexbeamFromTable: globalThis.hexbeamFromTable, rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL,
    rfGuruEfoc29: globalThis.rfGuruEfoc29, clone: plain, $: q => (nodes[q] = nodes[q] || { value: 'tot' }), loadModel: m => log.push(m),
    drawPatterns() {}, document: { createElement: makeElement }
  });
  nodes['#exampleSel'] = makeElement();
  vm.runInContext(section('const NF_MODES', '/* ---------------- worker') + section('// G3TXQ dimension table', "$('#exampleSel').onchange") +
    section('const RETIRED_EXAMPLE_ID', '// G3TXQ dimension table'), ctx);
  const run = c => vm.runInContext(c, ctx);
  const build = id => plain(run('(ex => ex.build === "hextable" ? hexTableModel(ex.centre, ex.tuned) : ex.maa ? modelFromMAA(ex.maa) : clone(ex))(EXAMPLES[EXAMPLE_INDEX_BY_ID.get(' + id + ')])'));
  const numeric = m => { ctx.__m = plain(m); return plain(run('S.model = normalize(__m); numericModel()')); };
  const has = id => run('EXAMPLE_INDEX_BY_ID.has(' + id + ')');
  return { nodes, log, run, build, numeric, has };
}
const APP = appSandbox();
const preset = p => { assert.ok(APP.has(p.id), 'ID ' + p.id + ' is in the catalogue'); return APP.build(p.id); };

/* ---------- the supplied links ---------- */
test('fixtures: the three supplied links byte for byte, one per file, in A/B/C order', () => {
  const bytes = PRESETS.map(fixtureBytes);
  assert.equal(crypto.createHash('sha256').update(Buffer.concat(bytes)).digest('hex'), INPUT_SHA256, 'together they are the supplied file');
  for (const [i, b] of bytes.entries()) assert.match(b.toString('utf8'), /^https:\/\/sommerwire\.app\/#sw=1\.d\.[A-Za-z0-9_-]+\n$/, PRESETS[i].file);
});

test('codec: each link decodes with share.js as supplied, and its payload is unchanged by a decode', async () => {
  for (const p of PRESETS) {
    const s = await SWShare.decode(hashOf(p)), m = s.model, what = p.file;
    assert.equal(JSON.stringify({ app: 'sommerwire', v: 1, f: s.calcFreq, view: s.view, model: m }), payloadOf(hashOf(p)), what + ': payload');
    assert.equal(m.name, p.link, what);
    assert.equal(m.wires.length, p.wires, what + ': wires');
    assert.deepEqual([m.freq, s.calcFreq], [F0, F0], what + ': design and calculation frequency');
    assert.deepEqual(plain(s.view), {}, what + ': no pattern view in the link');
    assert.deepEqual(plain(m.bands), p.bands, what + ': bands');
    assert.deepEqual(plain(m.sources), [{ phase: 0, mag: 1, pos: 'w8b' }], what + ': one source, at the plate end of the feed lead');
    assert.deepEqual([m.loads.length, m.tls.length, m.objects.length], [0, 0, 0], what + ': no loads, lines or houses');
    assert.deepEqual(plain(m.ground), { height: 0, eps: 13, sigma: 0.005, type: 2, nf: 'sommerfeld' }, what + ': Sommerfeld ground');
    assert.deepEqual([m.material, MM.MATERIALS[m.material].name, m.z0], [1, 'Copper', 50], what);
    assert.deepEqual([plain(m.seg), plain(m.ins), plain(m.boom), m.junctions], [{}, {}, {}, 'explicit'],
      what + ': default segmentation, bare wire, no boom, junctions at wire ends only');
    const hist = k => m.wires.reduce((o, w) => { o[w[k]] = (o[w[k]] || 0) + 1; return o; }, {});
    assert.deepEqual(hist('r'), p.radii, what + ': radii'); assert.deepEqual(hist('seg'), p.segs, what + ': segments');
    const radials = m.wires.filter(w => w.seg === 20);
    assert.ok(radials.length === 64 && radials.every(w => w.z1 === 0.05 && w.z2 === 0.05), what + ': 64 radials 0.05 m up');
    assert.ok(radials.every(w => Math.abs(Math.hypot(w.x2, w.y2) - 10) < 1e-5), what + ': each ends 10 m from the axis (six decimals)');
    assert.deepEqual(radials.filter(w => w.x1 !== 0 || w.y1 !== 0).map(w => [w.x1, w.y1]), [[0.076509, 0.076509]],
      what + ': 63 start at the hub, the 45° one at the foot of the feed lead');
    assert.ok(m.wires.every(w => Object.values(w).every(v => typeof v === 'number')), what + ': plain numbers, no expressions');
    assert.match(m.comment, /Simulated, not measured\.$/, what);
    assert.deepEqual(plain(s.estimate), { segments: p.estimate, houseWires: 0, fMax: 28.5 }, what + ': segment estimate');
  }
});

/* ---------- catalogue and menu ---------- */
test('catalogue: IDs 57-59 are VertX A, B and C; every older ID and name is unchanged; 29 and 37 stay retired', () => {
  const ids = plain(APP.run('[...EXAMPLE_INDEX_BY_ID].map(([id, i]) => [id, EXAMPLES[i].name])'));
  assert.deepEqual(ids.map(([id]) => id).sort((a, b) => a - b), Array.from({ length: 67 }, (_, i) => i).filter(i => i !== 29 && i !== 37));
  assert.equal(new Set(ids.map(([, n]) => n)).size, ids.length, 'names are unique (MCP takes them as identifiers)');
  const byId = new Map(ids);
  for (const p of PRESETS) assert.equal(byId.get(p.id), p.name);
  assert.deepEqual(plain(APP.run('[57, 58, 59].map(id => FIXED_EXAMPLE_IDS.get(EXAMPLES[EXAMPLE_INDEX_BY_ID.get(id)]))')), [57, 58, 59], 'fixed IDs');
  for (const [id, name] of [[27, EFOC29_FLAT], [31, 'DX Commander vertical, fed against the ground'], [32, 'DX Commander vertical, 16 × 5 m radials'],
    [33, 'Dual-band Yagi pair, 2 m and 70 cm, on a mast'], [38, 'RF.Guru TermiLoop far end terminated, allband, flat top loop'],
    [50, 'RF.Guru EFHW20 flat top, 20 m, 49:1'], [56, 'DX Commander Nebula 18 m, 80–17 m']]) assert.equal(byId.get(id), name);
  assert.equal(APP.run('EXAMPLES[DEFAULT_EXAMPLE].name'), EFOC29_FLAT, 'a fresh visit still opens the EFOC29 flat top');
});

test('menu: RF.Guru Rigid Multiband Verticals sits between RF.Guru Multiband and DX Commander with A, B, C (then D); the other groups are unchanged', () => {
  const groups = APP.nodes['#exampleSel'].children;
  assert.deepEqual(groups.map(g => g.label), GROUPS);
  const ids = label => groups.find(g => g.label === label).children.map(o => o.value);
  // A, B and C, then VertX D (ID 60, designed in Sommerwire; tests/vertx-d.test.js)
  assert.deepEqual(groups[3].children.map(o => [o.value, o.textContent]), PRESETS.map(p => [p.id, p.label]).concat([[60, 'VertX D, 20–10 m']]), 'A, B, C under labels without the brand');
  assert.deepEqual(ids('RF.Guru Monoband'), [43, 46, 47, 48, 50]);
  assert.deepEqual(ids('RF.Guru Dualband'), [25, 26, 36, 42, 44, 45, 49]);
  assert.deepEqual(ids('RF.Guru Multiband'), [34, 27, 28, 30, 35, 40, 41, 38, 39]);
  assert.deepEqual(ids('DX Commander'), [31, 32, 51, 52, 53, 54, 55, 56]);
  for (const [label, want] of [['160 m', [18, 22]], ['80 m', [13]], ['40 m', [3, 4, 6, 12, 19]], ['20 m', [0, 1, 2, 5, 14, 15, 20]],
    ['Multi-band HF', [7, 8, 9, 10, 11, 16, 17, 21, 23, 24, 66]], ['VHF / UHF', [33, 61, 62, 63, 64, 65]]]) assert.deepEqual(ids(label), want, label);
  assert.equal(groups.flatMap(g => g.children).length, APP.run('EXAMPLES.length'), 'every preset is in exactly one group');
});

/* ---------- parity with the links ---------- */
test('parity: each preset is the model of its link; only the name differs', async () => {
  for (const p of PRESETS) {
    const s = await SWShare.decode(hashOf(p)), ex = preset(p);
    assert.equal(ex.name, p.name);
    assert.equal(ex.comment, s.model.comment, p.name + ': the link\'s comment, unchanged');
    const mine = SWShare.sanitize({ model: ex });
    assert.deepEqual(plain(mine.model), Object.assign(plain(s.model), { name: p.name }), p.name + ': the whole model');
    assert.deepEqual([mine.calcFreq, plain(mine.view), plain(mine.estimate)], [s.calcFreq, plain(s.view), plain(s.estimate)], p.name);
    assert.deepEqual(APP.numeric(ex), Object.assign(APP.numeric(s.model), { name: p.name }), p.name + ': solver input');
    // byte for byte: under the link's own name the preset makes the link's payload
    const again = await SWShare.encode({ model: Object.assign(plain(ex), { name: p.link }), calcFreq: ex.freq, view: {} });
    assert.equal(payloadOf(again), payloadOf(hashOf(p)), p.name + ': the payload of its link');
  }
});

test('opening: the presets open at 14.175 MHz with their bands and keep the pattern view on screen, as their links do', () => {
  // the link's view is {}: openShared applies a view only when the link has one; loadExample only when the preset has one
  assert.match(html.slice(html.indexOf('async function openShared'), html.indexOf('function loadEmbedBands')), /if \(s\.view\.pol\) \{ \$\('#polSel'\)\.value = s\.view\.pol;/);
  assert.match(html.slice(html.indexOf('// open an example exactly as the Examples menu does'), html.indexOf("$('#openBtn')")), /if \(ex\.pol\) \$\('#polSel'\)\.value = ex\.pol;/);
  for (const p of PRESETS) {
    const ex = preset(p);
    assert.equal('pol' in ex, false, p.name + ': no stored view');
    APP.nodes['#polSel'] = { value: 'v' };
    APP.log.length = 0;
    APP.run('loadExample(EXAMPLE_INDEX_BY_ID.get(' + p.id + '))');
    const m = plain(APP.log[0]);
    assert.deepEqual(m, ex, p.name + ': the registry entry itself');
    assert.equal(m.freq, F0, p.name + ': loadModel takes the calculation frequency from the design frequency, the link\'s 14.175 MHz');
    assert.deepEqual(m.bands, p.bands, p.name + ': band frequencies');
    assert.equal(APP.nodes['#polSel'].value, 'v', p.name + ': the view on screen is kept');
  }
  APP.run('loadExample(EXAMPLE_INDEX_BY_ID.get(27))');
  assert.equal(APP.nodes['#polSel'].value, 'hv', 'a preset with a stored view still applies it');
});

test('junctions: each preset keeps its link\'s rule (at wire ends only); the junction report is silent and stable over the bands', () => {
  for (const p of PRESETS) {
    const m = APP.numeric(preset(p));
    assert.equal(m.junctions, 'explicit', p.name);
    const scan = SWTopology.scan(m, { userWires: p.wires }), rep = SWTopology.analyze(m, F0, { userWires: p.wires, scan });
    assert.equal(rep.mode, 'explicit', p.name);
    assert.deepEqual([rep.warnings.length, rep.advisories.length], [0, 0], p.name + ': no warning or advisory');
    assert.equal(SWTopology.across(m, p.bands, { userWires: p.wires, scan }).same, true, p.name + ': one graph on every band');
  }
});

/* ---------- solves: one per preset ---------- */
test('solve (simulation): each preset at 14.175 MHz matches the stored per-band study of its link', () => {
  const study = results();
  assert.deepEqual(study.presets.map(x => [x.id, x.name, x.fixture, x.link_name]), PRESETS.map(p => [p.id, p.name, 'tests/fixtures/' + p.file, p.link]));
  for (const p of PRESETS) {
    const st = study.presets.find(x => x.id === p.id);
    assert.deepEqual([st.wires, st.calc_frequency, st.bands, st.junctions], [p.wires, F0, p.bands, 'explicit'], p.name);
    assert.deepEqual(st.results.map(r => r.f), p.bands.slice().sort((a, b) => a - b), p.name + ': every band');
    assert.ok(st.results.every(r => !r.error && r.unknowns <= 2500 && r.warnings.length === 0), p.name + ': each band solved within 2500 unknowns, no warning');
    const m = APP.numeric(preset(p)), res = MM.solve(m, F0), z = res.sources[0], row = st.results.find(r => r.f === F0);
    assert.deepEqual(res.warnings, [], p.name + ': no solver warning');
    assert.equal(res.mirrorMix, false, p.name + ': Sommerfeld throughout');
    assert.equal(res.mesh.bases.length, row.unknowns, p.name + ': unknowns');
    near(z.R, row.R, 1e-6, p.name + ' R'); near(z.X, row.X, 1e-6, p.name + ' X');
  }
});

/* ---------- docs ---------- */
test('docs: README, Help, MCP README, the validation notes and the footer name VertX A, B and C, the group and the limits', () => {
  const readme = read('README.md'), help = read('help.html'), mcp = read('mcp/README.md'), ev = read('validation/vertx/README.md');
  for (const doc of [readme, help, mcp, ev]) {
    for (const p of PRESETS) assert.ok(doc.includes(p.label), p.label);
    assert.ok(doc.includes(GROUP), GROUP);
  }
  for (const p of PRESETS) for (const doc of [mcp, ev]) assert.ok(doc.includes(p.name), p.name);
  for (const doc of [readme, help, ev]) assert.match(doc, /simulated, not measured/i);
  // the opening README credits: Koen first, then VertX A, B and C (after VertX D, tests/vertx-d.test.js), before the browser performance release
  const credits = readme.slice(0, readme.indexOf('## Features'));
  assert.ok(credits.indexOf('ON9PK Koen Van den Heuvel') < credits.indexOf('VertX A'), 'Koen first');
  assert.ok(credits.indexOf('VertX A') < credits.indexOf('browser performance release'), 'VertX first among the releases');
  assert.match(credits, /\[What changed\]\(help\.html#change-vertx\)/);
  assert.ok(credits.includes('(' + evidenceLink('validation/vertx/README.md') + ')'));
  // Help: the group's place in the Antennas list, and a dated What changed entry, unchanged, right after VertX D's (newest first)
  // (What changed is newest first: the dated entries of releases made since stand above these, each with a paragraph or a list)
  assert.match(help, /<b>RF\.Guru Multiband<\/b>[^]*<b>RF\.Guru Rigid Multiband Verticals<\/b>[^]*<b>DX Commander<\/b> follows/);
  const changes = help.slice(help.indexOf('<h2 id="h-changes">'));
  assert.match(changes, /^<h2 id="h-changes">What changed<\/h2>\n<p>[^\n]*<\/p>\n(?:<h3 id="change-[a-z0-9-]+">\d{4}-\d{2}-\d{2} · [^\n]*<\/h3>\n(?:<p>[^\n]*<\/p>\n|<ul>\n(?:  <li>[^\n]*<\/li>\n)+<\/ul>\n)+\n?)*<h3 id="change-four-port-steer">[^\n]*<\/h3>\n<ul>\n(?:  <li>[^\n]*<\/li>\n)+<\/ul>\n<h3 id="change-four-port">[^\n]*<\/h3>\n<ul>\n(?:  <li>[^\n]*<\/li>\n)+<\/ul>\n<h3 id="change-current-phase">[^\n]*<\/h3>\n<ul>\n(?:  <li>[^\n]*<\/li>\n)+<\/ul>\n<h3 id="change-mesh-diagnostics">[^\n]*<\/h3>\n<ul>\n(?:  <li>[^\n]*<\/li>\n)+<\/ul>\n<h3 id="change-upstream-sync">[^\n]*<\/h3>\n<ul>\n(?:  <li>[^\n]*<\/li>\n)+<\/ul>\n<h3 id="change-vertx-d">[^\n]*<\/h3>\n<ul>\n(?:  <li>[^\n]*<\/li>\n)+<\/ul>\n<h3 id="change-vertx">2026-12-01 · RF\.Guru VertX rigid multiband verticals<\/h3>/);
  // MCP README: the hosted service refuses every band; local stdio, one band per call or a longer budget for all of them
  assert.match(mcp, /RF\.Guru VertX C, no 40\/80 m wires, 15 and 10 m wires sloped out[^]*hosted solve work budget/);
  assert.match(mcp, /120 s/);
  for (const p of PRESETS) assert.ok(ev.includes('tests/fixtures/' + p.file), p.file);
  // the footer: Koen's disclosure first; in Joeri's list the VertX A, B and C item follows VertX D's (tests/vertx-d.test.js)
  const footer = html.slice(html.indexOf('ON9PK Koen Van den Heuvel · Original app'), html.indexOf('</footer>'));
  assert.ok(footer.indexOf('ON9PK Koen') < footer.indexOf('ON6URE Joeri Van Dooren · RF.Guru development'), 'Koen first');
  const joeri = footer.slice(footer.indexOf('ON6URE Joeri Van Dooren · RF.Guru development'));
  const items = joeri.split('<li>').slice(1).map(x => x.slice(0, x.indexOf('</li>')));
  // releases made since stand above the steering readout in Joeri's list, newest first, each with its link
  // (tests/maa-ground-docs.test.js names the newest)
  const s = items.findIndex(x => /^Added a steering readout to the four-port drive study/.test(x));
  assert.ok(s >= 0, 'the steering readout release in Joeri’s list');
  for (const x of items.slice(0, s)) assert.match(x, /<a href="[^"]+" target="_blank" rel="noopener">/, 'a release made since: ' + x.slice(0, 60));
  assert.match(items[s + 1], /^Added an optional four-port drive study/, 'then the four-port release (tests/four-port-docs.test.js)');
  assert.match(items[s + 2], /^Added the current phase of each source/, 'then the current-phase release (tests/feed-current-phase.test.js)');
  assert.match(items[s + 3], /readouts of the mesh Koen’s solver actually solved/, 'then the mesh readouts (tests/convergence-ui.test.js)');
  assert.match(items[s + 4], /Koen’s upstream changes up to eb1df17/, 'then the upstream-sync item (tests/upstream-sync.test.js)');
  assert.match(items[s + 5], /VertX D/, 'then VertX D');
  const abc = items[s + 6];
  assert.match(abc, /VertX A[^]*VertX B[^]*VertX C/);
  assert.match(abc, /href="help\.html#change-vertx"/); assert.ok(abc.includes('href="' + evidenceLink('validation/vertx/README.md') + '"'));
  assert.match(abc, /simulated, not measured/);
});

/* ---------- browser ---------- */
let browser;
test.before(async () => { if (!skip()) browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });
const WC = ['x1', 'y1', 'z1', 'x2', 'y2', 'z2', 'r', 'seg'];
const READY = `(() => document.querySelectorAll('#exampleSel option').length > 1 && !!document.querySelector('#mName').value && !!document.querySelector('#w0x1'))()`;
// what the editor shows of the model on screen: every field a link carries, the tables, the band pickers and the view
const SNAP = `(() => {
  const v = id => document.querySelector(id).value;
  const rows = (tbl, t) => [...document.querySelectorAll(tbl + ' tbody tr')].map(r => [...r.querySelectorAll('[data-t="' + t + '"]')].map(i => i.dataset.c + '=' + i.value));
  return { name: v('#mName'), freq: v('#mFreq'), calc: v('#cFreq'), comment: v('#mComment'), view: v('#polSel'), junctions: v('#sJn'),
    ground: ['#cGround', '#cHeight', '#cEps', '#cSig', '#cNf'].map(v), material: v('#cMat'), z0: v('#cZ0'),
    ins: ['#iT', '#iEr', '#iTd', '#iW'].map(v), seg: ['#sDm1', '#sDm2', '#sSc'].map(v), boom: ['#bMount', '#bD', '#bAx'].map(v),
    wires: rows('#wireTbl', 'w'), sources: rows('#srcTbl', 's'), loads: rows('#loadTbl', 'l'), lines: rows('#tlTbl', 't'), houses: rows('#objTbl', 'o'),
    bands: [...document.querySelectorAll('#bandRes [data-band]')].map(b => Number(b.dataset.band)),
    pressed: (document.querySelector('#bandRes [aria-pressed="true"]') || {}).dataset?.band || null };
})()`;
const WIDTH = `(() => ({ page: document.documentElement.scrollWidth, view: document.documentElement.clientWidth }))()`;
const choose = id => `(() => { const s = document.querySelector('#exampleSel'); s.value = '${id}'; s.dispatchEvent(new Event('change', { bubbles: true })); return s.value; })()`;
// solved at the selected band, its Geometry box drawn with the junction of the radial hub
const SOLVED = `(() => { const b = document.querySelector('#bandRes [aria-pressed="true"]'), g = document.querySelector('#geomSum');
  return !!b && /SWR/.test(b.textContent) && !!g && !g.classList.contains('stale') && /×64/.test((document.querySelector('#geomJn') || {}).textContent || ''); })()`;
const GEOM = `(() => { const box = document.querySelector('#geomSum'), r = box.getBoundingClientRect(), range = document.createRange();
  const spilling = [...box.querySelectorAll('.gl')].filter(row => { range.selectNodeContents(row); return [...range.getClientRects()].some(q => q.left < r.left - 0.5 || q.right > r.right + 0.5); }).length;
  return { spilling, left: r.left, right: r.right, scroll: box.scrollWidth, client: box.clientWidth }; })()`;
const expectedSnap = (p, s) => ({ name: p.name, freq: String(F0), calc: String(F0), comment: s.model.comment, junctions: 'explicit',
  wires: s.model.wires.map(w => WC.map(c => c + '=' + w[c])), bands: p.bands, pressed: String(F0) });
const pick = (snap, keys) => Object.fromEntries(keys.map(k => [k, snap[k]]));
const KEYS = ['name', 'freq', 'calc', 'comment', 'junctions', 'wires', 'bands', 'pressed'];

test('Chromium 1280 px: the group, A/B/C as their links, the view kept, no sideways scroll; VertX A solves at 14.175 MHz as stored', { skip: skip(), timeout: 420000 }, async () => {
  const p = await browser.page({ width: 1280, height: 900, fresh: true });
  try {
    await p.until(READY, 60000);
    assert.equal((await p.evaluate(SNAP)).name, EFOC29_FLAT, 'a fresh visit opens the EFOC29 flat top');
    const groups = await p.evaluate(`[...document.querySelectorAll('#exampleSel > optgroup')].map(g => [g.label, [...g.children].map(o => [+o.value, o.textContent])])`);
    assert.deepEqual(groups.map(g => g[0]), GROUPS);
    assert.deepEqual(groups[3][1], PRESETS.map(x => [x.id, x.label]).concat([[60, 'VertX D, 20–10 m']]));
    await p.evaluate(`(() => { const s = document.querySelector('#polSel'); s.value = 'v'; s.dispatchEvent(new Event('change')); })()`);
    const fromMenu = [];
    for (const x of PRESETS) {
      assert.equal(await p.evaluate(choose(x.id)), '', 'the menu returns to Antennas…');
      const snap = await p.evaluate(SNAP), s = await SWShare.decode(hashOf(x));
      assert.deepEqual(pick(snap, KEYS), expectedSnap(x, s), x.name);
      assert.equal(snap.view, 'v', x.name + ': the view on screen is kept');
      const w = await p.evaluate(WIDTH);
      assert.ok(w.page <= w.view, x.name + ': page ' + w.page + ' > ' + w.view);
      fromMenu.push(snap);
    }
    // each link opened in the page shows the same model, its own name aside, and keeps the view too
    for (const [i, x] of PRESETS.entries()) {
      await p.evaluate(`(() => { location.hash = ${JSON.stringify(hashOf(x))}; })()`);
      await p.until(`document.querySelector('#mName').value === ${JSON.stringify(x.link)}`, 30000);
      const snap = await p.evaluate(SNAP);
      assert.deepEqual(Object.assign({}, snap, { name: x.name }), fromMenu[i], x.file + ': the link and the preset show the same model');
    }
    await p.evaluate(choose(57));
    await p.until(SOLVED, 300000);
    const st = results().presets.find(x => x.id === 57).results.find(r => r.f === F0);
    assert.equal(await p.evaluate(`document.querySelector('#bandRes [data-band="${F0}"] > span').textContent`), st.swr.toFixed(2), 'browser SWR = stored study');
    const g = await p.evaluate(GEOM), w = await p.evaluate(WIDTH);
    assert.equal(g.spilling, 0, 'Geometry rows stay in their box'); assert.ok(g.scroll <= g.client && w.page <= w.view);
  } finally { await p.close(); }
});

test('Chromium 390 px: each VertX preset opens as its link, solves its opening band (14.175 MHz) and fits the phone width', { skip: skip(), timeout: 900000 }, async () => {
  const p = await browser.page({ width: 390, height: 844, mobile: true, fresh: true });
  try {
    await p.until(READY, 60000);
    for (const x of PRESETS) {
      await p.evaluate(choose(x.id));
      const s = await SWShare.decode(hashOf(x));
      assert.deepEqual(pick(await p.evaluate(SNAP), KEYS), expectedSnap(x, s), x.name);
      await p.until(SOLVED, 300000);
      const g = await p.evaluate(GEOM), w = await p.evaluate(WIDTH);
      assert.ok(w.page <= w.view && w.view <= 390, x.name + ': page ' + w.page + ' > ' + w.view);
      assert.equal(g.spilling, 0, x.name + ': Geometry rows stay in their box');
      assert.ok(g.scroll <= g.client && g.left >= 0 && g.right <= 390, x.name + ': ' + JSON.stringify(g));
    }
  } finally { await p.close(); }
});
