/* RF.Guru VertX D, 20–10 m (index.html: VERTX_D, ID 60, the RF.Guru Rigid Multiband Verticals group of the Antennas
 * menu after VertX C; validation/vertx-d). Unlike A, B and C, which are supplied share links kept as they are, D was
 * designed and tuned in Sommerwire for this release: the tube, feed, clamp and radials of VertX C, the 17 and 15 m
 * wires straight up beside the tube, and the 12 and 10 m wires sloping up and out from their own clamp holes.
 * tests/fixtures/vertx-d.share is the link of the final model (made by share.js from the preset); the design
 * parameters are in validation/vertx-d/geometry.json and the per-band study in validation/vertx-d/results.json.
 * Run from the repository root:  node --test tests/vertx-d.test.js   (SW_REQUIRE_CHROMIUM=1: the browser part too)
 * Pins: ID 60 after C in the group, name and label, the five bands and the opening frequency, every wire against the
 * design file and against C's tube, clamp, feed lead and radials, the buildable bounds (upright tips below the tube top,
 * sloped wires up and out), the link (the literal fixture line, and a fresh encoding of the preset that decodes to the
 * same payload: deflate bytes depend on the runtime's zlib, so they are not compared), the junction report, one solve
 * against the stored study, the
 * docs, and the menu, opening and page width in Chromium at 1280 and 390 px. Every A/B/C pin stays in
 * tests/vertx.test.js. The model has about 1,400 segments, so the solves are kept to one per run. Simulated, not
 * measured. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { evidenceLink } = require('./evidence-links');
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
const study = () => JSON.parse(read('validation/vertx-d/results.json'));
const design = () => JSON.parse(read('validation/vertx-d/geometry.json'));

const ID = 60, NAME = 'RF.Guru VertX D, 20–10 m', LABEL = 'VertX D, 20–10 m';
const F0 = 14.175, BANDS = [14.175, 18.118, 21.225, 24.94, 28.5];
const GROUP = 'RF.Guru Rigid Multiband Verticals';
const GROUPS = ['RF.Guru Monoband', 'RF.Guru Dualband', 'RF.Guru Multiband', GROUP, 'DX Commander', '160 m', '80 m', '40 m', '20 m', 'Multi-band HF', 'VHF / UHF'];
const ABC = [[57, 'RF.Guru VertX A, original layout'], [58, 'RF.Guru VertX B, 10 m wire sloped out'],
  [59, 'RF.Guru VertX C, no 40/80 m wires, 15 and 10 m wires sloped out']];
const EFOC29_FLAT = 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, flat top';
const FIXTURE = 'tests/fixtures/vertx-d.share';
const link = () => read(FIXTURE).trim();
const hashOf = () => new URL(link()).hash;
const payloadOf = hash => {
  const m = /^#sw=1\.([a-z])\.(.*)$/.exec(hash), bytes = Buffer.from(m[2], 'base64url');
  return (m[1] === 'd' ? zlib.inflateRawSync(bytes) : bytes).toString('utf8');
};
// European (IARU Region 1) allocations of the five bands, from the app's band table (index.html HF_COMMON)
const ALLOC = { 14.175: [14.0, 14.35], 18.118: [18.068, 18.168], 21.225: [21.0, 21.45], 24.94: [24.89, 24.99], 28.5: [28.0, 29.7] };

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
const preset = () => { assert.ok(APP.has(ID), 'ID ' + ID + ' is in the catalogue'); return APP.build(ID); };
const lenOf = w => Math.hypot(w.x2 - w.x1, w.y2 - w.y1, w.z2 - w.z1);

/* ---------- catalogue and menu ---------- */
test('catalogue: ID 60 is VertX D; A, B and C keep 57-59; every older ID and name is unchanged; 29 and 37 stay retired', () => {
  const ids = plain(APP.run('[...EXAMPLE_INDEX_BY_ID].map(([id, i]) => [id, EXAMPLES[i].name])'));
  assert.deepEqual(ids.map(([id]) => id).sort((a, b) => a - b), Array.from({ length: 67 }, (_, i) => i).filter(i => i !== 29 && i !== 37));
  assert.equal(new Set(ids.map(([, n]) => n)).size, ids.length, 'names are unique (MCP takes them as identifiers)');
  const byId = new Map(ids);
  assert.equal(byId.get(ID), NAME);
  for (const [id, name] of ABC) assert.equal(byId.get(id), name);
  assert.deepEqual(plain(APP.run('[57, 58, 59, 60].map(id => FIXED_EXAMPLE_IDS.get(EXAMPLES[EXAMPLE_INDEX_BY_ID.get(id)]))')), [57, 58, 59, 60], 'fixed IDs');
  assert.equal(APP.run('EXAMPLE_INDEX_BY_ID.get(59) + 1'), APP.run('EXAMPLE_INDEX_BY_ID.get(60)'), 'D directly follows C in the catalogue');
  // after D only Koen's examples, appended with their own fixed IDs: the five VHF/UHF ones (tests/upstream-sync.test.js) and
  // his EFOC29 with RG-58 (tests/system-chain.test.js)
  assert.deepEqual(plain(APP.run('EXAMPLES.slice(EXAMPLE_INDEX_BY_ID.get(60) + 1).map(e => FIXED_EXAMPLE_IDS.get(e))')), [61, 62, 63, 64, 65, 66]);
  assert.equal(APP.run('EXAMPLES[DEFAULT_EXAMPLE].name'), EFOC29_FLAT, 'a fresh visit still opens the EFOC29 flat top');
});

test('menu: D follows A, B and C in RF.Guru Rigid Multiband Verticals, under a label without the brand; the groups are unchanged', () => {
  const groups = APP.nodes['#exampleSel'].children;
  assert.deepEqual(groups.map(g => g.label), GROUPS);
  assert.deepEqual(groups[3].children.map(o => [o.value, o.textContent]),
    [...ABC.map(([id, n]) => [id, n.replace(/^RF\.Guru /, '')]), [ID, LABEL]]);
  assert.equal(groups.flatMap(g => g.children).length, APP.run('EXAMPLES.length'), 'every preset is in exactly one group');
});

/* ---------- the model ---------- */
test('opening: D opens at 14.175 MHz, calculates exactly 20, 17, 15, 12 and 10 m, and keeps the pattern view on screen', () => {
  const ex = preset();
  assert.equal(ex.name, NAME);
  assert.equal(ex.freq, F0, 'opens at 14.175 MHz, not at its first band');
  assert.deepEqual(ex.bands, BANDS, 'the five band centres, nothing for 30, 40 or 80 m');
  assert.equal('pol' in ex, false, 'no stored view, as A, B and C');
  for (const f of BANDS) assert.match(ex.comment, new RegExp('\\b' + String(f).replace('.', '\\.') + '\\b'), f + ' MHz stated in the comment');
  assert.match(ex.comment, /Simulated, not measured\.$/);
  APP.nodes['#polSel'] = { value: 'v' };
  APP.log.length = 0;
  APP.run('loadExample(EXAMPLE_INDEX_BY_ID.get(' + ID + '))');
  assert.deepEqual(plain(APP.log[0]), ex, 'the registry entry itself');
  assert.equal(APP.nodes['#polSel'].value, 'v', 'the view on screen is kept');
});

test('geometry: VertX C\'s tube, clamp, feed lead and radials; 17 and 15 m straight up, 12 and 10 m sloping up and out from their own holes', () => {
  const ex = preset(), C = APP.build(59), g = design(), w = ex.wires;
  assert.equal(w.length, 77, '8 tube, clamp and feed wires, 4 elements and the 65 radial wires');
  assert.ok(w.every(x => ['x1', 'y1', 'z1', 'x2', 'y2', 'z2', 'r', 'seg'].every(k => typeof x[k] === 'number')), 'plain numbers');
  // the tube's foot, the five clamp arms, the feed lead and every radial wire are C's, exactly
  assert.deepEqual(w.slice(1, 8), C.wires.slice(1, 8), 'tube foot, clamp arms and feed lead');
  assert.deepEqual(w.slice(12), C.wires.slice(10), 'the 64 radials and the hub link');
  // the tube: C's 35 mm tube and its 22 segments from the clamp, its top from the design file
  const top = +(g.clamp_z + g.tube_above_clamp_m).toFixed(6);
  assert.deepEqual(w[0], { x1: 0, y1: 0, z1: 0.35, x2: 0, y2: 0, z2: top, r: 17.5, seg: 22 });
  assert.ok(g.tube_above_clamp_m >= g.bounds.tube_above_clamp_m[0] && g.tube_above_clamp_m <= g.bounds.tube_above_clamp_m[1], 'tube within its bounds');
  // the hole of each element (108.2 mm from the axis) and its direction, as the design file states
  const holes = { '17m': [0, 'w9'], '15m': [180, 'w10'], '12m': [90, 'w11'], '10m': [270, 'w12'] };
  for (const [band, [az, id]] of Object.entries(holes)) {
    assert.deepEqual([g.holes[band].azimuth_deg, g.holes[band].wire], [az, id], band + ' hole');
    const e = w[+id.slice(1) - 1], ux = Math.round(Math.cos(az * Math.PI / 180)), uy = Math.round(Math.sin(az * Math.PI / 180));
    assert.deepEqual([e.x1, e.y1, e.z1], [+(0.1082 * ux).toFixed(6) + 0, +(0.1082 * uy).toFixed(6) + 0, 0.35], band + ': starts at its hole');
    assert.deepEqual([e.r, e.seg], [0.8, -1], band + ': 1.6 mm wire, automatic segments');
    near(lenOf(e), g.lengths_m[band], 2e-6, band + ': length from its hole');
    if (g.holes[band].form === 'vertical') {
      assert.deepEqual([e.x2, e.y2], [e.x1, e.y1], band + ': straight up, the same x and y at both ends');
      assert.ok(e.z2 <= top - g.reserve_m + 1e-9, band + ': its tip at least ' + g.reserve_m + ' m below the tube top');
      near(Math.hypot(e.x1, e.y1) - 0.0175 - 0.0008, 0.0899, 1e-9, band + ': 89.9 mm clear of the tube');
    } else {
      assert.equal(g.holes[band].form, 'sloped', band);
      const out = (e.x2 - e.x1) * ux + (e.y2 - e.y1) * uy, side = (e.x2 - e.x1) * uy - (e.y2 - e.y1) * ux;
      near(out, g.tip_offsets_m[band], 2e-6, band + ': tip offset out from its hole');
      assert.ok(side === 0, band + ': in the vertical plane of its hole, straight out from the axis (side ' + side + ')');   // === : -0 from the rounded unit vector counts as 0
      assert.ok(out > 0 && e.z2 > e.z1, band + ': up and out, not in or down');
      const deg = Math.asin(out / lenOf(e)) * 180 / Math.PI;
      assert.ok(deg >= g.bounds.slope_deg_from_vertical[0] && deg <= g.bounds.slope_deg_from_vertical[1], band + ': slope ' + deg.toFixed(1) + '° within its bounds');
    }
  }
  // the four elements keep apart: the uprights on opposite sides of the tube, the sloped wires on the other two sides
  assert.equal(Math.hypot(w[8].x1 - w[9].x1, w[8].y1 - w[9].y1), 0.2164);
});

test('model: source at the plate end of the feed lead, Sommerfeld average soil, copper, 50 Ω, junctions at wire ends only, nothing else', () => {
  const ex = preset();
  assert.deepEqual(ex.sources, [{ phase: 0, mag: 1, pos: 'w8b' }]);
  assert.deepEqual([ex.loads, ex.tls, ex.objects, ex.seg, ex.ins, ex.boom], [[], [], [], {}, {}, {}], 'no load, line, house, insulation or boom; default segmentation');
  assert.deepEqual(ex.ground, { height: 0, eps: 13, sigma: 0.005, type: 2, nf: 'sommerfeld' });
  assert.deepEqual([ex.material, MM.MATERIALS[ex.material].name, ex.z0, ex.junctions], [1, 'Copper', 50, 'explicit']);
  assert.match(ex.comment, /aluminium/i, 'the comment says the tube is aluminium');
  assert.match(ex.comment, /copper/i, 'and that the model makes every wire copper');
});

test('junctions: wire ends only; the junction report is silent and the same on all five bands', () => {
  const m = APP.numeric(preset());
  assert.equal(m.junctions, 'explicit');
  const scan = SWTopology.scan(m, { userWires: 77 }), rep = SWTopology.analyze(m, F0, { userWires: 77, scan });
  assert.equal(rep.mode, 'explicit');
  assert.deepEqual([rep.warnings.length, rep.advisories.length], [0, 0], 'no warning or advisory');
  assert.equal(SWTopology.across(m, BANDS, { userWires: 77, scan }).same, true, 'one graph on every band');
});

/* ---------- the link ---------- */
test('link: a real Sommerwire share link, one line, that decodes to the preset (its name included); a fresh encoding decodes to the same payload', async () => {
  assert.match(read(FIXTURE), /^https:\/\/sommerwire\.app\/#sw=1\.d\.[A-Za-z0-9_-]+\n$/);
  const s = await SWShare.decode(hashOf()), ex = preset();
  assert.equal(JSON.stringify({ app: 'sommerwire', v: 1, f: s.calcFreq, view: s.view, model: s.model }), payloadOf(hashOf()), 'payload');
  assert.deepEqual([s.calcFreq, plain(s.view)], [F0, {}], 'opens at 14.175 MHz with no view of its own');
  const mine = SWShare.sanitize({ model: ex });
  assert.deepEqual(plain(mine.model), plain(s.model), 'the whole model');
  assert.deepEqual(APP.numeric(ex), APP.numeric(s.model), 'the solver input');
  // a fresh encoding of the preset: its deflate bytes depend on the runtime's zlib (Node builds differ), so what it
  // decodes to is compared with the stored link, not its bytes; the stored link itself is the literal line above
  const fresh = await SWShare.encode({ model: ex, calcFreq: F0, view: {} });
  assert.match(fresh, /^#sw=1\.d\.[A-Za-z0-9_-]+$/, 'the same link format');
  assert.deepEqual(JSON.parse(payloadOf(fresh)), JSON.parse(payloadOf(hashOf())), 'the same decoded payload: app, version, calcFreq, view and model');
  const back = await SWShare.decode(fresh);
  assert.deepEqual([plain(back.model), back.calcFreq, plain(back.view)], [plain(s.model), s.calcFreq, plain(s.view)], 'decodes to the same model, calcFreq and view');
  assert.ok(s.estimate.segments < SWShare.LIMITS.segments, 'within the share limits');
});

/* ---------- the study ---------- */
test('study: every band of the final model solved within the engine limits, as stored; the design file matches the study', () => {
  const st = study(), g = design();
  assert.equal(st.preset.id, ID); assert.equal(st.preset.name, NAME); assert.equal(st.preset.fixture, FIXTURE);
  assert.deepEqual(st.preset.bands, BANDS);
  assert.deepEqual(st.geometry, g.parameters, 'the study is of the design file');
  assert.deepEqual(st.centres.map(r => r.f), BANDS);
  assert.ok(st.centres.every(r => !r.error && r.unknowns <= 2500 && r.warnings.length === 0), 'within 2500 unknowns, no solver warning');
  for (const b of st.bands) {
    assert.deepEqual([b.lo, b.hi], ALLOC[b.centre], b.band + ': the Region 1 allocation');
    const edges = b.points.filter(p => p.f === b.lo || p.f === b.hi || p.f === b.centre);
    assert.equal(edges.length, 3, b.band + ': both edges and the centre solved exactly');
  }
});

test('solve (simulation): D at 14.175 MHz matches the stored study; no warning, Sommerfeld throughout', () => {
  const row = study().centres.find(r => r.f === F0);
  const m = APP.numeric(preset()), res = MM.solve(m, F0), z = res.sources[0];
  assert.deepEqual(res.warnings, []);
  assert.equal(res.mirrorMix, false);
  assert.equal(res.mesh.bases.length, row.unknowns, 'unknowns');
  near(z.R, row.R, 1e-6, 'R'); near(z.X, row.X, 1e-6, 'X');
});

/* ---------- docs ---------- */
test('docs: README, Help, MCP README and the validation notes name VertX D, its ID, the group and the limits', () => {
  const readme = read('README.md'), help = read('help.html'), mcp = read('mcp/README.md'), ev = read('validation/vertx-d/README.md');
  for (const doc of [readme, help, mcp, ev]) { assert.ok(doc.includes(LABEL), LABEL); assert.ok(doc.includes(GROUP), GROUP); }
  for (const doc of [mcp, ev]) assert.ok(doc.includes(NAME), NAME);
  for (const doc of [readme, help, ev]) assert.match(doc, /simulated, not measured/i);
  assert.ok(ev.includes(FIXTURE), 'the validation notes point at the link');
  // the opening README credits: Koen first, then D, before the A/B/C entry, which stays as it was
  const credits = readme.slice(0, readme.indexOf('## Features'));
  assert.ok(credits.indexOf('ON9PK Koen Van den Heuvel') < credits.indexOf('VertX D'), 'Koen first');
  assert.ok(credits.indexOf('VertX D') < credits.indexOf('Joeri added the **RF.Guru VertX** in three layouts'), 'D before the A/B/C release');
  assert.match(credits, /\[What changed\]\(help\.html#change-vertx-d\)/);
  assert.ok(credits.includes('(' + evidenceLink('validation/vertx-d/README.md') + ')'));
  // Help: a dated What changed entry, after the steering readout (tests/four-port-steer-docs.test.js), the four-port
  // study (tests/four-port-docs.test.js), the current phase (tests/feed-current-phase.test.js), the mesh readouts
  // (tests/convergence-ui.test.js) and the upstream-sync entry (tests/upstream-sync.test.js), before the A/B/C entry
  // (What changed is newest first: the dated entries of releases made since stand above these, each with a paragraph or a list)
  const changes = help.slice(help.indexOf('<h2 id="h-changes">'));
  assert.match(changes, /^<h2 id="h-changes">What changed<\/h2>\n<p>[^\n]*<\/p>\n(?:<h3 id="change-[a-z0-9-]+">\d{4}-\d{2}-\d{2} · [^\n]*<\/h3>\n(?:<p>[^\n]*<\/p>\n|<ul>\n(?:  <li>[^\n]*<\/li>\n)+<\/ul>\n)+\n?)*<h3 id="change-four-port-steer">[^\n]*<\/h3>\n<ul>\n(?:  <li>[^\n]*<\/li>\n)+<\/ul>\n<h3 id="change-four-port">[^\n]*<\/h3>\n<ul>\n(?:  <li>[^\n]*<\/li>\n)+<\/ul>\n<h3 id="change-current-phase">[^\n]*<\/h3>\n<ul>\n(?:  <li>[^\n]*<\/li>\n)+<\/ul>\n<h3 id="change-mesh-diagnostics">[^\n]*<\/h3>\n<ul>\n(?:  <li>[^\n]*<\/li>\n)+<\/ul>\n<h3 id="change-upstream-sync">[^\n]*<\/h3>\n<ul>\n(?:  <li>[^\n]*<\/li>\n)+<\/ul>\n<h3 id="change-vertx-d">2026-12-01 · RF\.Guru VertX D, 20–10 m<\/h3>/);
  assert.ok(changes.indexOf('id="change-vertx-d"') < changes.indexOf('id="change-vertx"'));
  assert.match(help, /<b>RF\.Guru Rigid Multiband Verticals<\/b> holds[^<]*(<[^>]+>[^<]*)*VertX D, 20–10 m/);
  // the footer: Koen's disclosure first; in Joeri's list D's item follows the steering readout, the four-port study,
  // the current phase, the mesh readouts and the upstream-sync item, the A/B/C item follows unchanged
  const footer = html.slice(html.indexOf('ON9PK Koen Van den Heuvel · Original app'), html.indexOf('</footer>'));
  assert.ok(footer.indexOf('ON9PK Koen') < footer.indexOf('ON6URE Joeri Van Dooren · RF.Guru development'), 'Koen first');
  const joeri = footer.slice(footer.indexOf('ON6URE Joeri Van Dooren · RF.Guru development'));
  const items = joeri.split('<li>').slice(1).map(x => x.slice(0, x.indexOf('</li>')));
  // releases made since stand above the steering readout in Joeri's list, newest first, each with its link
  // (tests/maa-ground-docs.test.js names the newest)
  const s = items.findIndex(x => /^Added a steering readout to the four-port drive study/.test(x));
  assert.ok(s >= 0, 'the steering readout release in Joeri’s list');
  for (const x of items.slice(0, s)) assert.match(x, /<a href="[^"]+" target="_blank" rel="noopener">/, 'a release made since: ' + x.slice(0, 60));
  assert.match(items[s + 1], /^Added an optional four-port drive study/);
  assert.match(items[s + 2], /^Added the current phase of each source/);
  assert.match(items[s + 3], /readouts of the mesh Koen’s solver actually solved/);
  assert.match(items[s + 4], /Koen’s upstream changes up to eb1df17/);
  const first = items[s + 5];
  assert.match(first, /VertX D/);
  assert.match(first, /href="help\.html#change-vertx-d"/); assert.ok(first.includes('href="' + evidenceLink('validation/vertx-d/README.md') + '"'));
  assert.match(first, /simulated, not measured/);
  assert.match(joeri, /Added the RF\.Guru VertX to the app and local MCP in three layouts/, 'the A/B/C item is kept');
});

/* ---------- browser ---------- */
let browser;
test.before(async () => { if (!skip()) browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });
const WC = ['x1', 'y1', 'z1', 'x2', 'y2', 'z2', 'r', 'seg'];
const READY = `(() => document.querySelectorAll('#exampleSel option').length > 1 && !!document.querySelector('#mName').value && !!document.querySelector('#w0x1'))()`;
const SNAP = `(() => {
  const v = id => document.querySelector(id).value;
  const rows = (tbl, t) => [...document.querySelectorAll(tbl + ' tbody tr')].map(r => [...r.querySelectorAll('[data-t="' + t + '"]')].map(i => i.dataset.c + '=' + i.value));
  return { name: v('#mName'), freq: v('#mFreq'), calc: v('#cFreq'), comment: v('#mComment'), view: v('#polSel'), junctions: v('#sJn'),
    wires: rows('#wireTbl', 'w'), bands: [...document.querySelectorAll('#bandRes [data-band]')].map(b => Number(b.dataset.band)),
    pressed: (document.querySelector('#bandRes [aria-pressed="true"]') || {}).dataset?.band || null };
})()`;
const WIDTH = `(() => ({ page: document.documentElement.scrollWidth, view: document.documentElement.clientWidth }))()`;
const choose = id => `(() => { const s = document.querySelector('#exampleSel'); s.value = '${id}'; s.dispatchEvent(new Event('change', { bubbles: true })); return s.value; })()`;
const SOLVED = `(() => { const b = document.querySelector('#bandRes [aria-pressed="true"]'), g = document.querySelector('#geomSum');
  return !!b && /SWR/.test(b.textContent) && !!g && !g.classList.contains('stale') && /×64/.test((document.querySelector('#geomJn') || {}).textContent || ''); })()`;
const GEOM = `(() => { const box = document.querySelector('#geomSum'), r = box.getBoundingClientRect(), range = document.createRange();
  const spilling = [...box.querySelectorAll('.gl')].filter(row => { range.selectNodeContents(row); return [...range.getClientRects()].some(q => q.left < r.left - 0.5 || q.right > r.right + 0.5); }).length;
  return { spilling, left: r.left, right: r.right, scroll: box.scrollWidth, client: box.clientWidth }; })()`;
const expected = s => ({ name: NAME, freq: String(F0), calc: String(F0), comment: s.model.comment, junctions: 'explicit',
  wires: s.model.wires.map(w => WC.map(c => c + '=' + w[c])), bands: BANDS, pressed: String(F0) });
const pick = (snap, keys) => Object.fromEntries(keys.map(k => [k, snap[k]]));
const KEYS = ['name', 'freq', 'calc', 'comment', 'junctions', 'wires', 'bands', 'pressed'];

test('Chromium 1280 px: D after C in its group, opened from the menu and from its link, solved at 14.175 MHz as stored, no sideways scroll', { skip: skip(), timeout: 420000 }, async () => {
  const p = await browser.page({ width: 1280, height: 900, fresh: true });
  try {
    await p.until(READY, 60000);
    assert.equal((await p.evaluate(SNAP)).name, EFOC29_FLAT, 'a fresh visit opens the EFOC29 flat top');
    const groups = await p.evaluate(`[...document.querySelectorAll('#exampleSel > optgroup')].map(g => [g.label, [...g.children].map(o => [+o.value, o.textContent])])`);
    assert.deepEqual(groups.map(g => g[0]), GROUPS);
    assert.deepEqual(groups[3][1], [...ABC.map(([id, n]) => [id, n.replace(/^RF\.Guru /, '')]), [ID, LABEL]]);
    await p.evaluate(`(() => { const s = document.querySelector('#polSel'); s.value = 'v'; s.dispatchEvent(new Event('change')); })()`);
    assert.equal(await p.evaluate(choose(ID)), '', 'the menu returns to Antennas…');
    const s = await SWShare.decode(hashOf()), fromMenu = await p.evaluate(SNAP);
    assert.deepEqual(pick(fromMenu, KEYS), expected(s));
    assert.equal(fromMenu.view, 'v', 'the view on screen is kept');
    await p.until(SOLVED, 300000);
    const row = study().centres.find(r => r.f === F0);
    assert.equal(await p.evaluate(`document.querySelector('#bandRes [data-band="${F0}"] > span').textContent`), row.swr.toFixed(2), 'browser SWR = stored study');
    const g = await p.evaluate(GEOM), w = await p.evaluate(WIDTH);
    assert.equal(g.spilling, 0, 'Geometry rows stay in their box'); assert.ok(g.scroll <= g.client && w.page <= w.view);
    // the link opened in the page shows the same model
    await p.evaluate(`(() => { location.hash = ${JSON.stringify(hashOf())}; })()`);
    await p.until(`document.querySelector('#bandRes [data-band="${F0}"]') && document.querySelector('#mName').value === ${JSON.stringify(NAME)}`, 30000);
    assert.deepEqual(pick(await p.evaluate(SNAP), KEYS), expected(s), 'the link shows the same model');
  } finally { await p.close(); }
});

test('Chromium 390 px: D opens as its link, solves its opening band (14.175 MHz) and fits the phone width', { skip: skip(), timeout: 420000 }, async () => {
  const p = await browser.page({ width: 390, height: 844, mobile: true, fresh: true });
  try {
    await p.until(READY, 60000);
    await p.evaluate(choose(ID));
    const s = await SWShare.decode(hashOf());
    assert.deepEqual(pick(await p.evaluate(SNAP), KEYS), expected(s));
    await p.until(SOLVED, 300000);
    const g = await p.evaluate(GEOM), w = await p.evaluate(WIDTH);
    assert.ok(w.page <= w.view && w.view <= 390, 'page ' + w.page + ' > ' + w.view);
    assert.equal(g.spilling, 0, 'Geometry rows stay in their box');
    assert.ok(g.scroll <= g.client && g.left >= 0 && g.right <= 390, JSON.stringify(g));
  } finally { await p.close(); }
});
