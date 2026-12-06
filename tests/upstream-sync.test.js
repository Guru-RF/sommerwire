/* Koen's upstream changes in the RF.Guru edition: KoenVdH/sommerwire from the merge base 0b99051 up to eb1df17, where they
 * fit this edition as they are. New (a8d4254), the sweep band margins (8ac959f), the 3D editor's navigation (71f3806),
 * the five VHF/UHF examples (d0676f6) under the fixed IDs 61 to 65, and the MIT License (8aed595) with the edition's
 * copyright notice beside Koen's.
 * Run from the repository root:  node --test tests/upstream-sync.test.js   (SW_REQUIRE_CHROMIUM=1: the browser part too)
 * Pins: the five examples are upstream's objects (digests of upstream's literals), appended after every older entry with
 * IDs nothing else uses, in the VHF / UHF group after the dual-band pair; one solve each at its design frequency (fixture
 * validation: the same doubles upstream's engine gives at eb1df17 on the same model; simulated, not measured); an
 * upstream .maa with a choke, unun, feed line, tuner and duty lines opens with the choke as load type 4 (never a
 * measured type 3 load) and the radio side as the model's own, and Save .maa writes each line once (the full chain:
 * tests/load-interchange.test.js and tests/system-chain.test.js); the New starting designs; the empty-model guard; the
 * band margins; the presentation's own rules; the licence files and notices; and in Chromium New, Feed point, the wheel,
 * the sweep range, the phone toolbar at 390 px and the 247 px embed. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const crypto = require('crypto');
const { launch, skip } = require('./chromium.js');
const ROOT = path.join(__dirname, '..');
for (const f of ['engine.js', 'hexgen.js', 'structgen.js', 'efhwgen.js']) require(path.join(ROOT, f));
const { MM } = globalThis;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const html = read('index.html'), help = read('help.html'), readme = read('README.md');
const plain = v => JSON.parse(JSON.stringify(v));
const section = (a, b, text = html) => { const i = text.indexOf(a), j = text.indexOf(b, i); assert.ok(i >= 0 && j > i, 'section ' + a); return text.slice(i, j); };

function appSandbox() {
  const nodes = {};
  const makeElement = () => ({ children: [], appendChild(child) { this.children.push(child); } });
  const ctx = vm.createContext({
    MM, WMStruct: globalThis.WMStruct, hexbeamFromTable: globalThis.hexbeamFromTable, rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL,
    rfGuruEfoc29: globalThis.rfGuruEfoc29, clone: plain, $: q => (nodes[q] = nodes[q] || { value: 'tot' }), loadModel() {},
    drawPatterns() {}, document: { createElement: makeElement }
  });
  nodes['#exampleSel'] = makeElement();
  vm.runInContext(section('const NF_MODES', '/* ---------------- worker') + section('// G3TXQ dimension table', "$('#exampleSel').onchange") +
    section('const RETIRED_EXAMPLE_ID', '// G3TXQ dimension table') + section('function maaFile()', 'function downloadMaa') +
    section('/* a new design', "$('#newBtn').onclick"), ctx);
  const run = c => vm.runInContext(c, ctx);
  const numeric = m => { ctx.__m = plain(m); return plain(run('S.model = normalize(__m); numericModel()')); };
  const saveMaa = m => { ctx.__m = plain(m); return run('S.model = normalize(__m); maaFile()').text; };
  return { nodes, run, numeric, saveMaa, ctx };
}
const APP = appSandbox();

// [ID, name, design frequency (MHz), sha256 of JSON.stringify of upstream's object literal (index.html at d0676f6, unchanged up to eb1df17)]
const UPSTREAM = [
  [61, '6 m, 3-element Yagi, 10 m up', 50.2, '71fb434c5a12221ecc997c50dff2f4dce16812f46fb72a1e83c21f2a7ede0db1'],
  [62, '2 m, quarter-wave ground plane, 45° radials', 145, '07bdbd1bb70b7cc15f9ffeddb8249750775582b069871eb3d5c48cb7a369156d'],
  [63, '2 m, 5/8-wave vertical with base coil', 145, '49f7f94c366b96ea4e4a3920aaafcaa02ed0d8e5309cfe84e58e35a9a43c3f13'],
  [64, '2 m, 6-element Yagi, direct 50 Ω feed', 145, '1142326b1b16f9436e1ead29a15fc616b1bd4a57c63cf062c5451d1283b4090f'],
  [65, '70 cm, 9-element Yagi, direct 50 Ω feed', 435, '9f852cacdffa2dbcd616a90f13d1530c380e3f6c9540210018fe85ea89145866']
];
const byId = id => plain(APP.run('EXAMPLES[EXAMPLE_INDEX_BY_ID.get(' + id + ')]'));

/* ---------- the five VHF/UHF examples ---------- */
test('VHF/UHF examples: upstream\'s objects, appended with IDs 61 to 65; every older ID, position and name is unchanged', () => {
  const ids = plain(APP.run('[...EXAMPLE_INDEX_BY_ID].map(([id, i]) => [id, EXAMPLES[i].name])'));
  assert.deepEqual(ids.map(([id]) => id).sort((a, b) => a - b), Array.from({ length: 67 }, (_, i) => i).filter(i => i !== 29 && i !== 37));
  assert.equal(new Set(ids.map(([, n]) => n)).size, ids.length, 'names are unique (the MCP takes them as identifiers)');
  // appended after VertX D: the 59 older entries keep their array positions, so the sequential IDs cannot move; Koen's
  // EFOC29 with RG-58 (ID 66, tests/system-chain.test.js) follows them
  assert.equal(APP.run('EXAMPLES.length'), 65);
  assert.deepEqual(plain(APP.run('EXAMPLES.slice(-6, -1).map(e => [FIXED_EXAMPLE_IDS.get(e), e.name])')), UPSTREAM.map(([id, n]) => [id, n]));
  assert.equal(APP.run('EXAMPLE_INDEX_BY_ID.get(60)'), 58, 'VertX D stays where it was');
  for (const [id, name, f, digest] of UPSTREAM) {
    const ex = byId(id);
    assert.equal(ex.name, name);
    assert.equal(ex.freq, f, name);
    assert.equal(crypto.createHash('sha256').update(JSON.stringify(ex)).digest('hex'), digest, 'upstream\'s object, unchanged: ' + name);
    assert.match(ex.comment, /Tuned in Sommerwire; not built or measured\.$/, name);
    assert.equal(ex.bands, undefined, 'one design frequency, no band strip: ' + name);
  }
  // the retired IDs stay free; old IDs keep their names
  assert.equal(APP.run('EXAMPLE_INDEX_BY_ID.has(29) || EXAMPLE_INDEX_BY_ID.has(37)'), false);
  assert.equal(plain(APP.run('EXAMPLES[EXAMPLE_INDEX_BY_ID.get(33)].name')), 'Dual-band Yagi pair, 2 m and 70 cm, on a mast');
  assert.match(APP.run('EXAMPLES[DEFAULT_EXAMPLE].name'), /^RF\.Guru EFOC29 .*flat top$/, 'a fresh visit still opens the EFOC29 flat top');
});

test('VHF/UHF examples: in the VHF / UHF group after the dual-band pair; every other group unchanged', () => {
  const groups = APP.nodes['#exampleSel'].children;
  assert.deepEqual(groups.map(g => g.label), ['RF.Guru Monoband', 'RF.Guru Dualband', 'RF.Guru Multiband', 'RF.Guru Rigid Multiband Verticals',
    'DX Commander', '160 m', '80 m', '40 m', '20 m', 'Multi-band HF', 'VHF / UHF']);
  const vhf = groups.find(g => g.label === 'VHF / UHF').children;
  assert.deepEqual(vhf.map(o => [o.value, o.textContent]), [[33, 'Dual-band Yagi pair, 2 m and 70 cm, on a mast']].concat(UPSTREAM.map(([id, n]) => [id, n])));
  assert.deepEqual(groups.find(g => g.label === 'Multi-band HF').children.map(o => o.value), [7, 8, 9, 10, 11, 16, 17, 21, 23, 24, 66], 'Koen\'s EFOC29 with RG-58 (66) joins Multi-band HF');
  // the group follows the names upstream gives them; nothing else in the catalogue starts with a VHF/UHF band
  for (const [, name] of UPSTREAM) assert.equal(APP.run('exampleGroup(' + JSON.stringify(name) + ', 0)'), 'VHF / UHF');
  assert.equal(groups.flatMap(g => g.children).length, APP.run('EXAMPLES.length'), 'every example is in exactly one group');
});

// R and X (exact) and the maximum gain at the design frequency. Fixture validation only: upstream's engine at eb1df17 gives
// the same doubles on the same model (evidence kept outside the repository); none of these antennas was built or measured.
const SOLVES = [
  [61, 44.95274604854576, -1.0078202691665714, 12.944183003009467],
  [62, 49.98967960378, -0.03247094339047055, 3.8765906051888104],
  [63, 49.99663727690429, -0.06517327161594039, 3.7291625911871096],
  [64, 53.2060464787936, 4.348379593191855, 15.542323910745973],
  [65, 53.35811503863692, 6.050523300944719, 19.666704111999834]
];
test('VHF/UHF examples: one solve each at its design frequency gives the figures of Koen\'s app', () => {
  for (const [id, R, X, gain] of SOLVES) {
    const ex = byId(id), a = MM.analyze(APP.numeric(ex), ex.freq);
    assert.deepEqual([a.R, a.X], [R, X], ex.name);
    assert.ok(Math.abs(a.gain - gain) <= 1e-9, ex.name + ': gain ' + a.gain);
    assert.ok(a.swr < 1.2, ex.name + ': SWR at the design frequency ' + a.swr);
  }
});

test('VHF/UHF examples: the power box agrees with upstream\'s own note on the 2 m ground plane (about 58 % radiated)', () => {
  const ex = byId(62), num = APP.numeric(ex), a = MM.analyze(num, ex.freq), b = MM.power.budget(a.res, num, { pat: a.pat });
  assert.match(ex.comment, /The radiated share is about 58 %/);
  assert.ok(Math.abs(b.radiated.share - 0.58) < 0.01, 'radiated share ' + b.radiated.share);
  // the rest is ground and unresolved, as the power box says; ground loss is never claimed on its own
  assert.equal(b.ground.share, null);
  assert.equal(b.remainder.kind, 'ground+unresolved');
});

/* ---------- .maa files from upstream: load type 3 means different things ---------- */
// Written by upstream's engine.js toMAA at eb1df17: a 10 m dipole with a ferrite choke (upstream load type 3) on a 0.5 m stub,
// a 4:1 Guanella unun, 25 m of RG-58, a T tuner and a 50 % duty cycle. MMANA gets the choke as a fixed R + jX at 14.1 MHz.
const UPSTREAM_MAA = ['Upstream choke test', '*', '14.100', '***Wires***', '2',
  '0,\t-5,\t10,\t0,\t5,\t10,\t1.000e-3,\t-1', '0,\t5,\t10,\t0,\t5.5,\t10,\t1.000e-3,\t-1',
  '*** Source ***', '1,\t1', 'w1c,\t0.0,\t1.0', '*** Load ***', '1,\t1', 'w2c,\t1,\t2658,\t-3726.852',
  '*** Segmentation ***', '800,\t80,\t2,\t1', '*** G/H/M/R/AzEl/X ***', '2,\t0.00,\t1,\t50.0,\t120,\t60,\t0', '### Comment ###',
  'A dipole with a ferrite choke on a stub, written by upstream Sommerwire'].join('\r\n');
const UPSTREAM_LINES = ['Sommerwire CHOKE: 1, FT240, 31, 1, 12, 3',
  'Sommerwire XFMR: guanella, FT240, 43, 1, 0, 0, 8, 70, 0, 0, 1, 50, 0.7, 0, 0, Test 4:1',
  'Sommerwire TUNER: T, radio, 100, 500, 500, 30', 'Sommerwire DUTY: 0.5, 25',
  'Sommerwire FEED: RG-58, 25, 50, 0.66, 1.3138, 0.02874, lib, 100'];
test('an upstream .maa with a choke, unun, feed line, tuner and duty: the choke is load type 4 (never a measured type 3 load), the radio side is the model\'s, and Save .maa writes each line once', () => {
  const text = UPSTREAM_MAA + '\r\n' + UPSTREAM_LINES.join('\r\n') + '\r\n';
  APP.ctx.__t = text;
  const m = plain(APP.run('modelFromMAA(__t)'));
  // the choke is upstream's choke (this edition's type 4), not this edition's measured Z(f) termination (type 3)
  assert.equal(m.loads.length, 1);
  assert.deepEqual(m.loads[0], { pos: 'w2c', type: 4, R: 0, X: 0, core: 'FT240', mix: '31', stack: 1, N: 12, Cs: 3 });
  assert.deepEqual(m.feed, { cable: 'RG-58', len: 25, z0: 50, vf: 0.66, k1: 1.3138, k2: 0.02874, custom: false, pw: 100, duty: 0.5, amb: 25 });
  assert.deepEqual(m.xfmr, { topo: 'guanella', core: 'FT240', mix: '43', stack: 1, Np: 0, Ns: 0, N: 8, lleak: 70, cs: 0, ccomp: 0, wire: 1, z0: 50, vf: 0.7, lineLoss: 0, len: 0, id: 'Test 4:1' });
  assert.deepEqual(m.tuner, { type: 'T', at: 'radio', qL: 100, qC: 500, cmax: 500, lmax: 30 });
  // the lines are the model's now: none stays behind in the comment, and Save .maa writes each once, as upstream does
  for (const l of UPSTREAM_LINES) assert.ok(!m.comment.split('\n').includes(l), l);
  const saved = APP.saveMaa(m).split(/\r?\n/);
  for (const l of UPSTREAM_LINES) assert.equal(saved.filter(x => x === l).length, 1, 'saved once: ' + l);
  assert.ok(saved.includes('w2c,\t1,\t2658,\t-3726.852'), 'the load row is saved as upstream wrote it');
  assert.ok(!saved.some(l => /^Sommerwire ZF/.test(l)), 'no measured table is made up');
  assert.equal(APP.saveMaa(m), text, 'byte for byte');
  // the solver gets the choke; the chain gets the unun, the line and the tuner
  const num = APP.numeric(m);
  assert.deepEqual(num.loads.map(l => l.type), [4]);
  const res = MM.solve(num, 14.1), sys = MM.systemChain(res, num);
  assert.ok(Number.isFinite(res.sources[0].R));
  assert.deepEqual(sys.stages.map(x => x.key), ['mismatch', 'tuner', 'feedline', 'xfmr']);
});

/* ---------- New ---------- */
test('New: the starting designs are upstream\'s, sized with R, and an empty model asks for wires instead of solving', () => {
  const kinds = plain(APP.run('Object.keys(NEW_HINTS)'));
  assert.deepEqual(kinds, ['dipole', 'vertical', 'loop', 'empty']);
  assert.deepEqual(kinds, [...html.matchAll(/<option value="(\w+)">[^<]*<\/option>/g)].map(m => m[1]).filter(v => kinds.includes(v)), 'the dialog offers each kind');
  const make = (k, f = 14.15, g = 2) => plain(APP.run('newModel(' + JSON.stringify(k) + ', "New antenna", ' + f + ', ' + g + ')'));
  const lam = MM.lambdaOf(14.15);
  const dip = make('dipole'), dn = APP.numeric(dip);
  assert.equal(dip.wires.length, 1); assert.deepEqual(dip.sources, [{ pos: 'w1c', phase: 0, mag: 1 }]);
  assert.match(dip.wires[0].y2, /R/, 'lengths written with R follow the design frequency');
  assert.ok(Math.abs(Math.abs(dn.wires[0].y2 - dn.wires[0].y1) - 0.485 * lam) < 1e-9);
  const vert = make('vertical'); assert.equal(vert.wires.length, 5); assert.equal(vert.sources[0].pos, 'w1b');
  const loop = make('loop'); assert.equal(loop.wires.length, 4); assert.equal(loop.sources[0].pos, 'w1c');
  const empty = make('empty', 7.1, 0); assert.deepEqual([empty.wires, empty.sources, empty.ground.type], [[], [], 0]);
  // all three starting antennas solve near resonance over average ground at their design frequency
  for (const [m, lo, hi] of [[dip, 50, 100], [vert, 20, 45], [loop, 90, 140]]) {
    const r = MM.solve(APP.numeric(m), 14.15).sources[0];
    assert.ok(r.R > lo && r.R < hi && Math.abs(r.X) < 40, m.wires.length + ' wires: ' + r.R + ' j' + r.X);
  }
  // calculate(): an empty model clears the old numbers and says what to do; only a real empty wire list counts
  const calc = section('async function calculate(opts)', 'const key = JSON.stringify(model);');
  assert.match(calc, /if \(Array\.isArray\(source\.wires\) && !source\.wires\.length\) \{\n\s*S\.last = null; renderReadout\(\); renderResults\(\);\n\s*if \(embed\) renderEmbedBandResult\('No wires to calculate'\);\n\s*setStatus\('idle', 'No wires yet: [^']*'\); return;/);
  assert.ok(calc.indexOf('++calcToken') < calc.indexOf('Array.isArray(source.wires)'), 'a running calculation of the old model is dropped first');
  assert.match(html, /const cls = \{ ok: 'ok', stale: 'stale', err: 'err', busy: 'busy', idle: 'stale' \}\[kind\];/);
  // the New wiring lies outside the slices the MCP server and the tests evaluate (no dialog there)
  const mcpSlice = section('// G3TXQ dimension table', "$('#exampleSel').onchange");
  assert.doesNotMatch(mcpSlice, /newDlg|newBtn|NEW_HINTS/);
  assert.match(html, /\.fld select#nStart \{ width: min\(28em, 100%\); \} \.fld select#nGround \{ width: min\(16em, 100%\); \}/);
  assert.match(html, /html:not\(\.embed\) \.row > \.fld:has\(> #nStart\), html:not\(\.embed\) \.row > \.fld:has\(> #nGround\)/);
  assert.match(html, /<\/footer>\s*<\/div>\s*<dialog id="saveDlg">/, 'the footer is still the last child of .wrap');
});

/* ---------- sweep margins and the 3D editor ---------- */
test('sweep: one band is swept a little beyond its edges; navigation zooms toward the pointer; the presentation keeps its rules', () => {
  const ctl = section('function updateSweepControls', "$$('.sw-c')");
  assert.match(ctl, /const m = Math\.max\(0\.5 \* \(b\[1\] - b\[0\]\), 0\.01 \* \(b\[0\] \+ b\[1\]\) \/ 2\); \$\('#swFrom'\)\.value = \+\(b\[0\] - m\)\.toFixed\(4\); \$\('#swTo'\)\.value = \+\(b\[1\] \+ m\)\.toFixed\(4\);/);
  const input = section('(function edInput() {', '/* auto-rotate');
  // the presentation: the wheel scrolls the page, double-click does nothing, a pinch zooms around the middle (up to 20 times)
  assert.match(input, /box\.addEventListener\('wheel', e => \{ if \(isEmbed\(\)\) return; e\.preventDefault\(\); const \[sx, sy\] = pos\(e\); zoomAt\(/);
  assert.match(input, /box\.addEventListener\('dblclick', e => \{\n\s*if \(ED\.mode === 'draw' \|\| isEmbed\(\)\) return;/);
  assert.match(input, /if \(isEmbed\(\)\) \{ V\.zoom = Math\.min\(20, Math\.max\(ZMIN, z\)\); drawView\(\); \} else zoomAt\(z \/ V\.zoom, pinch\.mx, pinch\.my\);/);
  assert.match(input, /const pan = !isEmbed\(\) && \(e\.shiftKey \|\| e\.button === 1\);\n\s*if \(!pan\) foldPan\(\);/);
  assert.match(html, /if \(\$\('#edLobe'\)\.checked && S\.last && S\.last\.grid && \(V\.zoom <= 4 \|\| isEmbed\(\)\)\) \{/, 'the lobe stays at every zoom in the presentation');
  assert.match(html, /const ZMIN = 0\.2, ZMAX = 5000;/);
  assert.match(html, /<button type="button" id="edFeed" [^>]*>Feed point<\/button>/);
});

// the page's own camera and navigation code (index.html), in an 800 x 600 view
function viewSandbox() {
  const ctx = vm.createContext({ $: () => ({ getBoundingClientRect: () => ({ width: 800, height: 600 }) }), drawView() {}, S: { model: { sources: [] } } });
  vm.runInContext(section('const V = { yaw', 'const VPS') + section('const v3 = {', 'const same =') + section('function camera(w, h) {', 'function numWires()') +
    section('// the size of the editor canvas', 'function edReset()').replace(/\nfunction feedPoint\(\)[\s\S]*$/, '\n'), ctx);
  return c => vm.runInContext(c, ctx);
}
test('3D navigation: the wheel zooms toward the pointer, a turn starts around the middle of the view, a double-clicked point becomes the centre', () => {
  const run = viewSandbox(), near = (a, b, msg) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < 1e-9, msg + ': ' + a + ' vs ' + b));
  run('V.yaw = 0.7; V.pitch = 0.3; V.span = 20; V.ctr = [1, 2, 3]');
  const at = q => plain(run('camera(800, 600).P(' + JSON.stringify(q) + ').slice(0, 2)'));
  // the point under the pointer stays under it while the zoom changes, at any zoom
  const q = [4, -3, 9], s = at(q);
  run(`zoomAt(3, ${s[0]}, ${s[1]})`); near(at(q), s, 'zoom in'); assert.equal(run('V.zoom'), 3);
  run(`zoomAt(1 / 7, ${s[0]}, ${s[1]})`); near(at(q), s, 'zoom out');
  // limits: from a fifth to 5000 times (a few millimetres across a 20 m model)
  run('zoomAt(1e9, 400, 300)'); assert.equal(run('V.zoom'), 5000);
  run('zoomAt(1e-9, 400, 300)'); assert.equal(run('V.zoom'), 0.2);
  // folding the pan into the centre moves nothing on screen, and the turn is then around the middle of the view
  run('V.zoom = 2; V.panX = 120; V.panY = -45');
  const pts = [[0, 0, 0], [5, 1, 2], [-3, 7, 11]], before = pts.map(at), middle = plain(run('camera(800, 600).ray(400, 300)'));
  run('foldPan()');
  assert.deepEqual(plain(run('[V.panX, V.panY]')), [0, 0]);
  pts.forEach((pt, i) => near(at(pt), before[i], 'folded pan'));
  near(plain(run('V.ctr')), middle, 'the middle of the view is the new centre');
  // centreOn: the point becomes the centre, with no pan; with a span, about that many metres fill the view
  run('centreOn([2, 2, 12], 0.5)');
  assert.deepEqual(plain(run('[V.ctr, V.panX, V.panY, V.zoom]')), [[2, 2, 12], 0, 0, 40]);
  near(at([2, 2, 12]), [400, 300], 'centred');
});

/* ---------- licence ---------- */
test('licence: MIT everywhere it is stated now; Apache-2.0 and the Unlicense only as history; third-party terms untouched', () => {
  // the Apache-2.0 and Unlicense texts are gone (the folder held nothing else; a third-party notice may use it later)
  for (const f of ['Apache-2.0.txt', 'Unlicense.txt']) assert.ok(!fs.existsSync(path.join(ROOT, 'LICENSES', f)), f);
  assert.match(read('LICENSE'), /^MIT License\n\nCopyright \(c\) 2026 ON9PK Koen Van den Heuvel\nCopyright \(c\) 2026 ON6URE Joeri Van Dooren \(RF\.Guru\)\n\nPermission is hereby granted/);
  const pkg = JSON.parse(read('mcp/package.json')), lock = JSON.parse(read('mcp/package-lock.json'));
  assert.equal(pkg.license, 'MIT'); assert.equal(lock.packages[''].license, 'MIT');
  for (const dep of ['client', 'core', 'server']) assert.equal(lock.packages['node_modules/@modelcontextprotocol/' + dep].license, 'Apache-2.0', 'a dependency keeps its own licence');
  // the packaging ships LICENSE and names none of the old licence files; that every path it lets through exists is
  // checked by the MCP image-tree test (mcp/test/integration.test.js) and by deploy/cloudrun/check.sh --mode local
  for (const f of ['Dockerfile', '.dockerignore', 'deploy/cloudrun/lib.sh', 'deploy/cloudrun/check.sh']) assert.doesNotMatch(read(f), /Apache|Unlicense/, f);
  assert.match(read('Dockerfile'), /^COPY --chown=root:root LICENSE \.\/LICENSE$/m);
  assert.match(read('.dockerignore'), /^!LICENSE$/m);
  // every source header names the MIT License; none names the old terms
  const headers = ['engine.js', 'topology.js', 'feednet.js', 'share.js', 'efhwgen.js', 'convergence.js', 'convergence-ui.js', 'hexgen.js', 'structgen.js']
    .concat(fs.readdirSync(path.join(ROOT, 'mcp/src')).map(f => 'mcp/src/' + f));
  for (const f of headers) {
    const head = read(f).split('\n').slice(0, 2).join('\n');
    assert.match(head, /Copyright \(c\) 2026 ON(9PK Koen Van den Heuvel|6URE Joeri Van Dooren \(RF\.Guru\))[^\n]*MIT License/, f);
    assert.doesNotMatch(head, /Apache|Unlicense/, f);
  }
  // the page and the current docs: MIT; the old terms only where the history is told
  // (only the old project terms are checked here: a third-party notice may be named beside them)
  assert.doesNotMatch(html, /Apache|Unlicense|unlicense\.org/);
  const readmeNow = readme.slice(0, readme.indexOf('## Licence'));
  assert.doesNotMatch(readmeNow, /Apache|Unlicense/);
  const lic = readme.slice(readme.indexOf('## Licence'));
  assert.match(lic, /free software under the \[MIT License\]\(LICENSE\)/);
  assert.match(lic, /Copies published earlier keep the terms they came with/);
  assert.match(lic, /blob\/905ab997f80efd0dabbde6aba1ebefcf7ced3037\/LICENSE/, 'the last licence before MIT, at its commit');
  const helpNow = help.slice(0, help.indexOf('<h3 id="change-vertx-d">')) + help.slice(help.indexOf('<h2 id="h-licence">'), help.indexOf('<p>Copies published earlier'));
  assert.doesNotMatch(helpNow, /Apache|Unlicense/);
  assert.match(help, /<p>Copies published earlier keep the terms they came with\. Koen released upstream versions up to 1\.10\.0 under the Unlicense/);
  assert.match(help, /nec2c, used for the NEC-2 comparison in <code>validation\/nec2c<\/code>, is not part of Sommerwire and is not included: it belongs to its authors and is licensed under the GPL-3\.0\./);
  assert.match(read('validation/nec2c/README.md'), /nec2c itself is third-party software under the GPL-3\.0 and is not included/);
});

/* ---------- docs ---------- */
test('docs: Koen first; the upstream changes named in README, Help and the footer, with the verified fork PR', () => {
  const opening = readme.slice(0, readme.indexOf('## Features'));
  assert.ok(opening.indexOf('ON9PK Koen Van den Heuvel') < opening.indexOf('Koen\'s upstream changes up to [eb1df17]'));
  assert.ok(opening.indexOf('Koen\'s upstream changes up to [eb1df17]') < opening.indexOf('Joeri added **RF.Guru VertX D'), 'newest first');
  assert.match(opening, /\[Integration PR #90\]\(https:\/\/github\.com\/Guru-RF\/sommerwire\/pull\/90\)/);
  const changes = section('<h2 id="h-changes">', '<h2 id="h-licence">', help);
  const first = section('<h3 id="change-upstream-sync">', '<h3 id="change-vertx-d">', changes);
  assert.match(first, /^<h3 id="change-upstream-sync">Koen’s upstream changes and the MIT License<\/h3>/);
  for (const sha of ['eb1df17']) assert.match(first, new RegExp('commit/' + sha));
  assert.match(first, /IDs 61 to 65/); assert.match(first, /<code>\?embed=1<\/code> presentation is unchanged/);
  const footer = section('ON6URE Joeri Van Dooren · RF.Guru development', '</details>');
  // in Joeri's list the item follows the steering readout release (tests/four-port-steer-docs.test.js), the four-port
  // release (tests/four-port-docs.test.js), the current-phase release (tests/feed-current-phase.test.js) and the solved
  // mesh readouts (tests/convergence-ui.test.js)
  const items = footer.split('<li>').slice(1).map(x => x.slice(0, x.indexOf('</li>')));
  // releases made since stand above the steering readout in Joeri's list, newest first, each with its link
  // (tests/maa-ground-docs.test.js names the newest)
  const s = items.findIndex(x => /^Added a steering readout to the four-port drive study/.test(x));
  assert.ok(s >= 0, 'the steering readout release in Joeri’s list');
  for (const x of items.slice(0, s)) assert.match(x, /<a href="[^"]+" target="_blank" rel="noopener">/, 'a release made since: ' + x.slice(0, 60));
  assert.match(items[s + 1], /^Added an optional four-port drive study/, 'then the four-port release');
  assert.match(items[s + 2], /^Added the current phase of each source/, 'then the current-phase release');
  assert.match(items[s + 3], /readouts of the mesh Koen’s solver actually solved/, 'then the mesh readouts');
  const item = items[s + 4];
  assert.match(item, /Koen’s upstream changes up to eb1df17/);
  assert.match(item, /href="help\.html#change-upstream-sync"/);
  assert.match(item, /compare\/0b99051ae5e9d55210973ea21f419c0da7783556\.\.\.eb1df17a1692713c21fd96f8b940c72fb79e7916/);
  assert.match(item, /href="https:\/\/github\.com\/Guru-RF\/sommerwire\/pull\/90"[^>]*>Integration PR #90<\/a>/);
  assert.doesNotMatch(item, /version \d/);
  // [system lane] the radio side came in with the rest: the first disclosure says so, Koen's work first, and ID 66 and
  // load type 4 are named; nothing in the README or the footer still says it waits for a later release
  assert.match(item, /his radio side[^]*coax[^]*ununs and baluns[^]*ferrite chokes[^]*L and T tuners[^]*ID 66/);
  assert.match(item, /load type 4 here, because type 3 already is the measured Z\(f\) table/);
  for (const [what, text] of [['README', readme], ['the footer', footer]]) assert.doesNotMatch(text, /waits for its\s+own release/, what);
  // [system lane] .maa: what opens as it did and what is refused now, said exactly; Koen's files with chokes open with
  // their chokes now, so Help does not say they open as before
  const at = help.indexOf('<li><b>Files and links</b>'), files = help.slice(at, help.indexOf('</li>', at));
  assert.match(files, /Every example, link and file from this edition gives the figures it gave before\. A file with a load row of a type other than 0, 1 or 2, which was read as a coil, or with fewer load rows than it declares, is now refused\./);
  assert.doesNotMatch(help, /Every older example, link and file/);
  // the one known byte difference (tests/load-interchange.test.js) is named where Help says byte for byte
  assert.match(files, /save again as his Sommerwire saves them, byte for byte, but for a trap’s Q or parallel C left on a choke \(a <code>Sommerwire LOAD<\/code> line\), which does nothing for a choke and is not written again;/);
  assert.match(first, /Saving writes Koen’s choke lines again as his Sommerwire writes them, byte for byte\./);
  assert.match(first, /so no file written by Koen’s Sommerwire or by this edition is refused for this\./);
  assert.doesNotMatch(first, /from this edition open as before/);
});

/* ---------- browser ---------- */
let browser;
test.before(async () => { if (!skip()) browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });
const READY = `(() => document.querySelectorAll('#exampleSel option').length > 1 && !!document.querySelector('#mName').value && !!document.querySelector('#w0x1'))()`;
const CALCULATED = `(() => /Calculated/.test(document.querySelector('#status').textContent))()`;

const text = id => `document.querySelector('${id}').textContent`;
const value = id => `document.querySelector('${id}').value`;
const WIRES = `document.querySelectorAll('#wireTbl tr [data-t="w"][data-c="x1"]').length`;
const thrown = p => p.events().filter(e => e.method === 'Runtime.exceptionThrown').map(e => e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text);
// a wheel turn over the 3D view: whether the page took it (zoom) or left it to scroll the host page
const WHEEL = `(() => { const box = document.querySelector('#viewBox'), r = box.getBoundingClientRect();
  const w = new WheelEvent('wheel', { deltaY: -240, clientX: r.x + r.width * 0.75, clientY: r.y + r.height / 2, bubbles: true, cancelable: true });
  box.dispatchEvent(w); return w.defaultPrevented; })()`;

// the New dialog's selects show their option text in full (upstream draws them 9em wide, which cuts it):
// [option text that fits, all option texts, select width, its form's width, dialog right edge, viewport width]
const FITS = id => `(() => { const s = document.querySelector('${id}'), cs = getComputedStyle(s), c = document.createElement('canvas').getContext('2d');
  c.font = cs.font; const room = s.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 20;
  const fit = o => c.measureText(o.text).width <= room;
  return { selected: fit(s.selectedOptions[0]), all: [...s.options].every(fit), width: s.getBoundingClientRect().width,
    form: document.querySelector('#newForm').getBoundingClientRect().width, right: document.querySelector('#newDlg').getBoundingClientRect().right, view: innerWidth }; })()`;

test('Chromium 1280 px: New starts an empty or a starting design; Feed point and the wheel; a band sweep runs past its edges', { skip: skip(), timeout: 180000 }, async () => {
  const p = await browser.page({ width: 1280, height: 900, fresh: true });
  try {
    await p.until(READY, 60000); await p.until(CALCULATED, 120000);
    assert.match(await p.evaluate(value('#mName')), /^RF\.Guru EFOC29 .*flat top$/, 'the EFOC29 flat top opens as before');
    assert.deepEqual(await p.evaluate(`[...document.querySelector('header.top .toolbar').children].slice(0, 2).map(e => e.id)`), ['newBtn', 'exampleSel']);
    // Cancel keeps the model; the dialog offers the current calculation frequency
    const calcF = +(await p.evaluate(value('#cFreq')));
    await p.evaluate(`(document.querySelector('#newBtn').click(), true)`);
    assert.equal(await p.evaluate(`document.querySelector('#newDlg').open`), true);
    assert.equal(+(await p.evaluate(value('#nFreq'))), calcF);
    for (const id of ['#nStart', '#nGround']) assert.equal((await p.evaluate(FITS(id))).all, true, id + ': every option shows in full');
    await p.evaluate(`(document.querySelector('#newDlg button[value=cancel]').click(), true)`);
    await p.until(`!document.querySelector('#newDlg').open`);
    assert.match(await p.evaluate(value('#mName')), /^RF\.Guru EFOC29 /);
    // an empty design: no wires, no old numbers, the Geometry tab and a status that says what to do
    await p.evaluate(`(() => { document.querySelector('#newBtn').click(); const s = document.querySelector('#nStart'); s.value = 'empty';
      s.dispatchEvent(new Event('change')); document.querySelector('#nOk').click(); return true; })()`);
    await p.until(`document.querySelector('#mName').value === 'New antenna' && ${WIRES} === 0`);
    await p.evaluate(`(document.querySelector('#calcBtn').click(), true)`);
    await p.until(`/Empty/.test(${text('#status')})`);
    assert.match(await p.evaluate(text('#status')), /No wires yet/);
    assert.equal(await p.evaluate(text('#roZ')), '–', 'no impedance of the old model');
    assert.equal(await p.evaluate(`document.querySelector('button[data-tab=geometry]').getAttribute('aria-selected')`), 'true');
    // a half-wave dipole at 14.15 MHz solves near resonance
    await p.evaluate(`(() => { document.querySelector('#newBtn').click(); const s = document.querySelector('#nStart'); s.value = 'dipole';
      s.dispatchEvent(new Event('change')); document.querySelector('#nFreq').value = '14.15'; document.querySelector('#nOk').click(); return true; })()`);
    await p.until(`${WIRES} === 1`);
    await p.evaluate(`(document.querySelector('#calcBtn').click(), true)`);
    await p.until(CALCULATED, 60000);
    const z = /^([\d.]+) ([+−]) j([\d.]+)$/.exec(await p.evaluate(text('#roZ')));
    assert.ok(z, 'impedance shown');
    const R = +z[1], X = (z[2] === '−' ? -1 : 1) * +z[3];
    assert.ok(R > 50 && R < 100 && Math.abs(X) < 40, R + ' j' + X);
    // the 3D editor: Feed point and Fit run; the wheel zooms here (the page takes it)
    await p.evaluate(`(() => { const s = document.querySelector('#exampleSel'), o = [...s.options].find(o => o.value === '27');
      s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('button[data-tab=view]').click(); return true; })()`);
    await p.until(`/^RF\.Guru EFOC29 .*flat top$/.test(document.querySelector('#mName').value) && !!document.querySelector('#view3d').offsetParent`);
    await p.evaluate(`(document.querySelector('#edFeed').click(), document.querySelector('#edFit').click(), true)`);
    assert.equal(await p.evaluate(WHEEL), true, 'the wheel zooms the editor');
    assert.equal(await p.evaluate(`document.querySelector('#edFeed').textContent`), 'Feed point');
    // a band sweep: 20 m (14.0-14.35 MHz in Region 1) from 13.825 to 14.525 MHz, 30 m with at least 1 % of the frequency
    const range = band => p.evaluate(`(() => { const s = document.querySelector('#swMode'); const o = [...s.options].find(o => o.value === 'band:${band}');
      if (!o) return null; s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true }));
      return [+document.querySelector('#swFrom').value, +document.querySelector('#swTo').value]; })()`);
    assert.deepEqual(await range('20m'), [13.825, 14.525]);
    assert.deepEqual(await range('30m'), [9.9987, 10.2513]);
    assert.deepEqual(thrown(p), [], 'no page error');
  } finally { await p.close(); }
});

test('Chromium 390 px: New and Antennas share the first row; nothing runs past the screen', { skip: skip(), timeout: 120000 }, async () => {
  const p = await browser.page({ width: 390, height: 844, mobile: true, fresh: true });
  try {
    await p.until(READY, 60000);
    const g = await p.evaluate(`(() => { const r = id => document.querySelector(id).getBoundingClientRect();
      const n = r('#newBtn'), s = r('#exampleSel'), o = r('#openBtn'), c = r('#calcBtn');
      return { same: Math.abs(n.top - s.top) < 1, ratio: s.width / n.width, below: o.top >= n.bottom, calc: c.top > o.top,
        page: document.documentElement.scrollWidth, view: document.documentElement.clientWidth }; })()`);
    assert.ok(g.same, 'New and Antennas on one row');
    assert.ok(g.ratio > 1.8 && g.ratio < 2.4, 'Antennas twice as wide as New: ' + g.ratio);
    assert.ok(g.below && g.calc, 'the file actions and Calculate rows follow');
    assert.ok(g.page <= g.view, 'no sideways scroll: ' + g.page + ' > ' + g.view);
    // the New dialog: each select takes its own full row and shows its starting choice in full, inside the screen
    await p.evaluate(`(document.querySelector('#newBtn').click(), true)`);
    for (const id of ['#nStart', '#nGround']) {
      const f = await p.evaluate(FITS(id));
      assert.ok(f.selected && f.right <= f.view, id + ': ' + JSON.stringify(f));
    }
    const st = await p.evaluate(FITS('#nStart'));
    assert.ok(st.width >= 0.95 * st.form, 'Start from spans the dialog: ' + JSON.stringify(st));
    await p.evaluate(`(document.querySelector('#newDlg button[value=cancel]').click(), true)`);
  } finally { await p.close(); }
});

test('Chromium 247 px embed: EFOC29 with eight bands as before; no New; the wheel is left to the host page', { skip: skip(), timeout: 180000 }, async () => {
  const p = await browser.page({ width: 247, height: 280, fresh: true, url: '?embed=1' });
  try {
    await p.until(`document.documentElement.classList.contains('embed') && document.querySelectorAll('#bandRes [data-band]').length > 0`, 60000);
    assert.match(await p.evaluate(value('#mName')), /^RF\.Guru EFOC29 .*flat top$/);
    assert.equal(await p.evaluate(`document.querySelectorAll('#bandRes [data-band]').length`), 8);
    assert.equal(await p.evaluate(`document.querySelector('#newBtn').offsetParent`), null, 'the header with New is hidden');
    assert.equal(await p.evaluate(WHEEL), false, 'the wheel scrolls the host page');
    await p.evaluate(`(() => { const box = document.querySelector('#viewBox'), r = box.getBoundingClientRect();
      box.dispatchEvent(new MouseEvent('dblclick', { clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, bubbles: true })); return true; })()`);
    assert.equal(await p.evaluate(`document.documentElement.scrollWidth <= document.documentElement.clientWidth`), true, 'no sideways scroll at 247 px');
    assert.deepEqual(thrown(p), [], 'no page error');
  } finally { await p.close(); }
});
