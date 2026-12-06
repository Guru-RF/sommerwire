/* Real ground in .maa files. MMANA-GAL keeps no soil in its file. Koen's upstream Sommerwire (KoenVdH/sommerwire 352ac1b,
 * v1.14.0) writes the real ground's εr, its conductivity in mS/m and the impedance method as one comment line,
 * 'Sommerwire GND: 81, 5000, complex'. This edition reads and writes that line and nothing else of that commit (its
 * #m= share links, share origin and start-up are not taken), in the app's own .maa format layer: index.html maaFormat,
 * which Open .maa (modelFromMAA), Save .maa (maaFile) and the MCP server use. The low-level MMANA-GAL codec in engine.js,
 * MM.parseMAA and MM.toMAA, is unchanged and knows no soil line: these tests ask the format layer for the behaviour, and
 * check that the codec still keeps the line as comment text and writes none (the distinction is documented in Help).
 * The layer writes the line only for a real ground whose soil or method differs from what a file without the line opens
 * with (εr 13, 5 mS/m, Sommerfeld), so files with average ground, free space or perfect ground keep their bytes. A real
 * ground no file can hold (εr not above 0 or not finite, a conductivity below 0) is refused before anything is written.
 * Reading is strict, as for this edition's other Sommerwire lines: one line at most, three fields, εr a number above 0,
 * the conductivity a number 0 or above, the method sommerfeld, complex or perfect (any letter case); spaces and tabs at
 * the end of the line are ignored. Anything else is refused with the line named, never replaced by average ground as
 * upstream's reader does. The line is taken out of the comment, so Save .maa after an edit writes the soil once, as it is
 * now. The solver is unchanged: a file gives the solver the same numbers as the model that was saved.
 * Run from the repository root:  node --test tests/maa-ground.test.js
 * Fixtures: tests/fixtures/upstream-352ac1b/*.maa were written by upstream's engine.js toMAA at 352ac1b (stored with LF;
 * the CRLF bytes upstream wrote are checked against the SHA-256 in reference.json, which also holds the model each was
 * written from, upstream's own reading of it and upstream's solve of it). LEGACY: the first 16 hex of the SHA-256 of what
 * Save .maa wrote before this change (c756bb8 and 7360174 write the same). Figures are simulated, not measured. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
for (const f of ['engine.js', 'hexgen.js', 'structgen.js', 'efhwgen.js', 'share.js', 'topology.js']) require(path.join(ROOT, f));
const { MM, SWShare } = globalThis;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const html = read('index.html');
const plain = v => JSON.parse(JSON.stringify(v));
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const h16 = s => sha(s).slice(0, 16);
const FIX = 'tests/fixtures/upstream-352ac1b/';
const REF = JSON.parse(read(FIX + 'reference.json'));
// the bytes upstream wrote (CRLF), checked against the digest taken when they were written
const upstreamFile = name => {
  const text = read(FIX + name).replace(/\n/g, '\r\n');
  assert.equal(sha(text), REF.files[name].sha256, name + ': the bytes upstream wrote');
  return text;
};

// the app's own model code from index.html, as tests/load-interchange.test.js loads it: Open .maa is modelFromMAA(),
// Save .maa is maaFile() on the normalized model, Calculate gets numericModel()
function appSandbox() {
  const section = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); assert.ok(i >= 0 && j > i, 'section ' + a); return html.slice(i, j); };
  const nodes = {}, makeElement = () => ({ children: [], appendChild(c) { this.children.push(c); } });
  const ctx = vm.createContext({ MM, SWTopology: globalThis.SWTopology, WMStruct: globalThis.WMStruct, hexbeamFromTable: globalThis.hexbeamFromTable,
    rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL, rfGuruEfoc29: globalThis.rfGuruEfoc29, clone: plain, $: q => (nodes[q] = nodes[q] || { value: 'tot' }),
    loadModel() {}, drawPatterns() {}, document: { createElement: makeElement } });
  nodes['#exampleSel'] = makeElement();
  vm.runInContext(section('const NF_MODES', '/* ---------------- worker') + section('// G3TXQ dimension table', "$('#exampleSel').onchange") +
    section('const RETIRED_EXAMPLE_ID', '// G3TXQ dimension table') + section('function maaFile()', 'function downloadMaa'), ctx);
  const run = c => vm.runInContext(c, ctx);
  const normalize = m => { ctx.__m = plain(m); return plain(run('normalize(__m)')); };
  const numeric = m => { ctx.__m = plain(m); return plain(run('S.model = normalize(__m); numericModel()')); };
  const saveMaa = m => { ctx.__m = plain(m); return run('S.model = normalize(__m); maaFile()').text; };
  const open = text => { ctx.__t = text; return plain(run('modelFromMAA(__t)')); };
  // the format layer itself (maaFormat), as Open .maa and Save .maa call it
  const read = text => { ctx.__t = text; return plain(run('maaFormat.read(__t)')); };
  const write = m => { ctx.__m = plain(m); return run('maaFormat.write(__m)'); };
  const groundLine = m => { ctx.__m = plain(m); return run('maaFormat.groundLine(__m)'); };
  return { run, normalize, numeric, saveMaa, open, read, write, groundLine, ctx };
}
const APP = appSandbox();

const GND = /^\s*Sommerwire GND:/i;
const gndLines = text => String(text).split(/\r?\n/).filter(l => GND.test(l));
const lines = text => String(text).split(/\r?\n/);
// what the Calculate tab's fields store (index.html: #cEps, #cSig in mS/m, #cNf)
const typedSoil = (eps, mS, nf) => ({ eps: +eps || 13, sigma: (+mS || 0) / 1000, nf });
// models as the page holds them: table cells as typed, the radius in mm
const dipole = (ground, extra = {}) => Object.assign({ name: 'Ground settings', freq: 7.1, z0: 50, comment: 'Keep this note.', material: 1,
  seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 }, wires: [{ x1: '0', y1: '-10', z1: '8', x2: '0', y2: '10', z2: '8', r: '1', seg: '21' }],
  sources: [{ pos: 'w1c', phase: 0, mag: 1 }], loads: [], tls: [], objects: [], ground }, extra);
// a quarter-wave vertical standing on the ground: Calculate solves the whole impedance over the perfect mirror
const vertical = ground => ({ name: 'Earthed vertical', freq: 7.1, z0: 50, comment: '', material: 1, seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 },
  wires: [{ x1: '0', y1: '0', z1: '0', x2: '0', y2: '0', z2: '10', r: '10', seg: '15' }], sources: [{ pos: 'w1b', phase: 0, mag: 1 }],
  loads: [], tls: [], objects: [], ground });
const METHODS = ['sommerfeld', 'complex', 'perfect'];
// [εr, conductivity in mS/m as typed]: lossless, average, poor, good, sea water, and a soil with a decimal conductivity
const SOILS = [['13', '0'], ['13', '5'], ['5', '1'], ['20', '30'], ['81', '5000'], ['3.7', '0.3']];
const isDefault = (eps, mS, nf) => +eps === 13 && +mS === 5 && nf === 'sommerfeld';

/* ---------- files from Koen's Sommerwire ---------- */
test('files Koen\'s Sommerwire wrote with a GND line (352ac1b): the soil and method upstream reads, the line taken out of the comment, and Calculate gives upstream\'s own R + jX', (t) => {
  assert.equal(REF.engineSha256, '130f146667434e6f4bd9e0187a331f61563d57752e4181dcf05f5a0c99f1b297', 'upstream\'s engine.js at 352ac1b wrote them');
  assert.deepEqual(Object.keys(REF.files).sort(), ['average-sommerfeld.maa', 'earthed-vertical.maa', 'free-space.maa', 'lossless-sommerfeld.maa', 'poor-perfect-height.maa', 'sea-complex.maa', 'sea-feed-insulated.maa']);
  const near = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));
  let bitwise = 0;
  for (const name of Object.keys(REF.files)) {
    const ref = REF.files[name], text = upstreamFile(name), m = APP.open(text);
    assert.equal(gndLines(text).length, ref.model.ground.type === 2 ? 1 : 0, name + ': upstream writes the line for every real ground');
    assert.deepEqual(m.ground, ref.parsed.ground, name + ': the ground upstream reads, the conductivity in S/m');
    assert.equal(m.comment, ref.parsed.comment, name + ': the comment, without the line');
    // Calculate: upstream's R + jX for the file, recorded by its engine under Node 26.14.0 (fixture validation: simulated,
    // not measured). 1e-9 relative, as the browser and MCP tests: another V8 can differ in the last bit of sin and cos.
    const num = APP.numeric(m), res = MM.solve(num, ref.solve.f), s = res.sources[0];
    assert.ok(near(s.R, ref.solve.R) && near(s.X, ref.solve.X), name + ': ' + s.R + ' ' + s.X + ' against upstream ' + ref.solve.R + ' ' + ref.solve.X);
    if (Object.is(s.R, ref.solve.R) && Object.is(s.X, ref.solve.X)) bitwise++;
    assert.equal(!!res.mirrorMix, ref.solve.mirrorMix, name + ': the perfect mirror where upstream uses it');
    assert.deepEqual(res.earthed, ref.solve.earthed, name);
  }
  t.diagnostic('R + jX bit for bit equal to upstream\'s recorded values in ' + bitwise + ' of ' + Object.keys(REF.files).length + ' files under Node ' + process.version);
});

test('Save .maa of a file from Koen: his lines again, the GND line once and in his place (after FEED, before INS); average ground without it', () => {
  for (const name of Object.keys(REF.files)) {
    const text = upstreamFile(name), saved = APP.saveMaa(APP.open(text));
    // both editions write a comment's own line breaks as the comment holds them (LF), so compare line by line;
    // a file whose comment is one line comes back byte for byte
    const want = name === 'average-sommerfeld.maa' ? text.replace('Sommerwire GND: 13, 5, sommerfeld\r\n', '') : text;
    assert.deepEqual(lines(saved), lines(want), name);
    if (!/\n/.test(REF.files[name].parsed.comment)) assert.equal(saved, want, name + ': byte for byte');
  }
  const saved = lines(APP.saveMaa(APP.open(upstreamFile('sea-feed-insulated.maa'))));
  assert.deepEqual(saved.filter(l => /^Sommerwire /.test(l)), ['Sommerwire DUTY: 0.5, 25', 'Sommerwire FEED: RG-58, 25, 50, 0.66, 1.3138, 0.02874, lib, 100',
    'Sommerwire GND: 81, 4800, sommerfeld', 'Sommerwire INS: 0.5, 3.5, 0.02']);
});

/* ---------- every soil and method, through Save .maa and Open .maa ---------- */
test('real ground: Save .maa writes one GND line exactly when the soil or method is not average ground with Sommerfeld, and Open .maa gives the solver the same numbers', () => {
  let written = 0;
  for (const height of [0, 1.5]) for (const [eps, mS] of SOILS) for (const nf of METHODS) {
    const what = 'εr ' + eps + ', ' + mS + ' mS/m, ' + nf + ', height ' + height;
    const m = dipole(Object.assign({ type: 2, height }, typedSoil(eps, mS, nf))), text = APP.saveMaa(m), g = gndLines(text);
    if (isDefault(eps, mS, nf)) assert.deepEqual(g, [], what + ': no line');
    else { assert.deepEqual(g, ['Sommerwire GND: ' + +eps + ', ' + +mS + ', ' + nf], what); written++; }
    assert.ok(lines(text).includes('2,\t' + height.toFixed(2) + ',\t1,\t50.0,\t120,\t60,\t0'), what + ': the ground type and height line');
    const back = APP.open(text);
    assert.deepEqual(APP.normalize(back).ground, Object.assign({ type: 2, height }, typedSoil(eps, mS, nf)), what + ': the ground opened');
    assert.equal(back.comment, 'Keep this note.', what + ': the comment');
    assert.deepEqual(APP.numeric(back), APP.numeric(m), what + ': the solver input');
    assert.equal(APP.saveMaa(back), text, what + ': saved again, the same bytes');
  }
  assert.equal(written, 2 * (SOILS.length * METHODS.length - 1));
});

test('free space and perfect ground write no GND line whatever the soil fields hold: the solver does not use them there', () => {
  for (const type of [0, 1]) for (const [eps, mS] of SOILS) for (const nf of METHODS) {
    const m = dipole(Object.assign({ type, height: 1.5 }, typedSoil(eps, mS, nf))), text = APP.saveMaa(m);
    assert.deepEqual(gndLines(text), [], type + ' ' + eps + ' ' + mS + ' ' + nf);
    assert.equal(text, APP.saveMaa(dipole({ type, height: 1.5, eps: 13, sigma: 0.005, nf: 'sommerfeld' })), 'the same bytes as with average soil fields');
  }
});

/* ---------- Calculate on the opened file ---------- */
// one ordinary Calculate at the design frequency: impedance, gain and pattern (MM.analyze), the warnings, and the power
// account's remainder (MM.power.budget over the pattern of the same solve), as the page's worker computes them
function calculate(num) {
  const a = MM.analyze(num, num.freq), acct = MM.power.budget(a.res, num, { pat: a.pat });
  return { R: a.R, X: a.X, swr: a.swr, gain: a.gain, el: a.el, az: a.az, fb: a.fb, approx: a.approx, capDb: a.capDb, earthed: a.res.earthed,
    warnings: a.res.warnings.slice(), remainder: { kind: acct.remainder.kind, label: acct.remainder.label, share: acct.remainder.share } };
}
test('Calculate after Open .maa: the same R + jX, gain, warnings and power account as the model saved, over a suspended dipole and an earthed vertical, for every method', () => {
  for (const [geo, make] of [['suspended dipole', dipole], ['earthed vertical', vertical]]) for (const [eps, mS] of [['13', '0'], ['5', '1'], ['81', '5000']]) for (const nf of METHODS) {
    const what = geo + ', εr ' + eps + ', ' + mS + ' mS/m, ' + nf;
    const m = make(Object.assign({ type: 2, height: 0 }, typedSoil(eps, mS, nf))), opened = APP.open(APP.saveMaa(m));
    const want = calculate(APP.numeric(m)), got = calculate(APP.numeric(opened));
    assert.deepEqual(got, want, what);
    // the method asked for is kept; the method in effect follows from it and the geometry, as before
    assert.equal(APP.normalize(opened).ground.nf, nf, what + ': the method asked for');
    const earthed = geo === 'earthed vertical', mirror = earthed || nf === 'perfect';
    assert.equal(got.approx, mirror, what + ': currents over the perfect mirror');
    assert.deepEqual(got.earthed, earthed ? [0] : [], what);
    assert.equal(got.warnings.some(w => /^Wires touching the ground \(w1\)/.test(w)), earthed && nf !== 'perfect', what + ': the warning that the impedance is solved over perfect ground');
    assert.equal(got.warnings.some(w => /^Gain is approximate/.test(w)), mirror, what + ': the gain is marked approximate');
    assert.deepEqual([got.remainder.kind, got.remainder.label], mirror ? ['inconsistent', 'Not an energy balance'] : ['ground+unresolved', 'Ground and unresolved'], what);
  }
});

test('the soil reaches the far field of an earthed vertical: εr and σ from the file change its gain although its impedance is solved over the perfect mirror', () => {
  const at = (eps, mS) => calculate(APP.numeric(APP.open(APP.saveMaa(vertical(Object.assign({ type: 2, height: 0 }, typedSoil(eps, mS, 'sommerfeld')))))));
  const sea = at('81', '5000'), poor = at('5', '1');
  assert.ok(Object.is(sea.R, poor.R) && Object.is(sea.X, poor.X), 'the same impedance over the perfect mirror');
  assert.ok(sea.gain - poor.gain > 1, 'the gain follows the soil read from the file: sea ' + sea.gain + ' dBi, poor ' + poor.gain + ' dBi');
});

/* ---------- conductivity: mS/m in the file, S/m in the model ---------- */
test('conductivity: mS/m in the file and S/m in the model, every value typed in the Calculate tab back exactly, εr exactly', () => {
  for (const mS of ['0', '0.1', '0.3', '0.0003', '1e-3', '1', '2', '5.5', '7.25', '10', '33.3', '100', '1000', '4000', '5000', '12.345678901234']) {
    const g = typedSoil('13', mS, 'complex'), text = APP.saveMaa(dipole(Object.assign({ type: 2, height: 0 }, g)));
    assert.deepEqual(gndLines(text), ['Sommerwire GND: 13, ' + +mS + ', complex'], mS + ' mS/m as typed');
    assert.ok(Object.is(APP.open(text).ground.sigma, g.sigma), mS + ' mS/m: ' + APP.open(text).ground.sigma + ' S/m against ' + g.sigma);
  }
  assert.equal(APP.open(upstreamFile('sea-complex.maa')).ground.sigma, 5, '5000 mS/m is 5 S/m');
  assert.equal(APP.open(upstreamFile('poor-perfect-height.maa')).ground.sigma, 0.001, '1 mS/m is 0.001 S/m');
  // any double: εr exactly; σ exactly, or one unit in the last place off where no decimal in mS/m divides back to it
  let seed = 20261206, off = 0;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let k = 0; k < 2000; k++) {
    const eps = 1 + 100 * rnd(), sigma = Math.pow(10, -6 + 7 * rnd());
    const g = APP.open(APP.saveMaa(dipole({ type: 2, height: 0, eps, sigma, nf: 'sommerfeld' }))).ground;
    assert.ok(Object.is(g.eps, eps), 'εr ' + eps);
    if (!Object.is(g.sigma, sigma)) { off++; assert.ok(Math.abs(g.sigma - sigma) <= 2.3e-16 * sigma, 'σ ' + sigma + ' came back as ' + g.sigma); }
  }
  assert.ok(off < 100, off + ' of 2000 one unit in the last place off');
});

/* ---------- strict reading ---------- */
const BASE = () => upstreamFile('sea-complex.maa').replace('Sommerwire GND: 81, 5000, complex\r\n', '');
const withLines = (...ls) => BASE() + ls.map(l => l + '\r\n').join('');
test('a GND line that is damaged, or a second one, is refused with the line named; nothing falls back to average ground (upstream\'s reader would)', () => {
  const refused = [
    // upstream's own damaged line (validation/maa-ground.test.js): upstream opens it over average ground with Sommerfeld
    ['Sommerwire GND: -4, x, swamp', /^The Sommerwire GND line of the \.maa file: εr \(field 1\) is a number above 0 \(it is -4\)\.$/],
    ['Sommerwire GND:', /^The Sommerwire GND line of the \.maa file has 1 field; it has 3: εr, conductivity in mS\/m and method\.$/],
    ['Sommerwire GND: 81', /has 1 field; it has 3/],
    ['Sommerwire GND: 81, 5000', /has 2 fields; it has 3/],
    ['Sommerwire GND: 81, 5000, complex, 2', /has 4 fields; it has 3/],
    ['Sommerwire GND: 81 5000 complex', /has 1 field; it has 3/],
    ['Sommerwire GND: 0, 5000, complex', /εr \(field 1\) is a number above 0 \(it is 0\)/],
    ['Sommerwire GND: x, 5000, complex', /εr \(field 1\) is a number above 0 \(it is x\)/],
    ['Sommerwire GND: , 5000, complex', /εr \(field 1\) is a number above 0 \(it is empty\)/],
    ['Sommerwire GND: Infinity, 5000, complex', /εr \(field 1\) is a number above 0/],
    ['Sommerwire GND: 1e999, 5000, complex', /εr \(field 1\) is a number above 0/],
    ['Sommerwire GND: 0x51, 5000, complex', /εr \(field 1\) is a number above 0/],
    ['Sommerwire GND: 81 F, 5000, complex', /εr \(field 1\) is a number above 0/],
    ['Sommerwire GND: 81, -1, complex', /the conductivity in mS\/m \(field 2\) is a number, 0 or more \(it is -1\)/],
    ['Sommerwire GND: 81, x, complex', /the conductivity in mS\/m \(field 2\) is a number, 0 or more \(it is x\)/],
    ['Sommerwire GND: 81, NaN, complex', /field 2/],
    ['Sommerwire GND: 81, 1e999, complex', /field 2/],
    ['Sommerwire GND: 81, 5 mS/m, complex', /field 2/],
    ['Sommerwire GND: 81, 5000, swamp', /the method \(field 3\) is sommerfeld, complex or perfect \(it is swamp\)/],
    ['Sommerwire GND: 81, 5000, somm-pec-test', /the method \(field 3\) is sommerfeld, complex or perfect \(it is somm-pec-test\)/],
    ['Sommerwire GND: 81, 5000, perfect mirror', /field 3/],
    ['Sommerwire GND: 81, 5000, ' + 'x'.repeat(5000), /\(it is x{40}…\)\.$/]
  ];
  for (const [line, re] of refused) {
    assert.throws(() => APP.read(withLines(line)), { message: re }, line.slice(0, 80));
    assert.throws(() => APP.open(withLines(line)), { message: re }, 'Open .maa: ' + line.slice(0, 80));
    // the codec under it refuses nothing here: the line is comment text to it, over average ground
    const raw = MM.parseMAA(withLines(line));
    assert.equal(raw.comment.split('\n').pop(), line.trim(), 'the codec: ' + line.slice(0, 80));
    assert.deepEqual(raw.ground, { type: 2, height: 0, eps: 13, sigma: 0.005 }, 'the codec: ' + line.slice(0, 80));
  }
  for (const pair of [['Sommerwire GND: 81, 5000, complex', 'Sommerwire GND: 81, 5000, complex'], ['Sommerwire GND: 81, 5000, complex', 'Sommerwire GND: 5, 1, perfect'],
    ['sommerwire gnd: 20, 30, sommerfeld', 'Sommerwire GND: 81, 5000, complex']])
    assert.throws(() => APP.open(withLines(pair[0], 'Keep this too.', pair[1])), { message: /^The \.maa file has more than one Sommerwire GND line\.$/ }, pair.join(' | '));
});

test('the line is read as Koen writes it, with tabs, spaces and any letter case; only a whole line of its own is the record, other comment text stays as it is', () => {
  const ok = [['Sommerwire GND: 81, 5000, complex', [81, 5, 'complex']], ['  sommerwire gnd:  20 ,\t30 , Complex  ', [20, 0.03, 'complex']],
    ['Sommerwire GND: 2.5e1,3e1,PERFECT', [25, 0.03, 'perfect']], ['Sommerwire GND: +5, .5, Sommerfeld', [5, 0.0005, 'sommerfeld']],
    ['Sommerwire GND: 13, -0, sommerfeld', [13, 0, 'sommerfeld']], ['Sommerwire GND: 0.5, 0, complex', [0.5, 0, 'complex']]];
  for (const [line, [eps, sigma, nf]] of ok) {
    const m = APP.open(withLines('Before the line.', line, 'After the line.'));
    assert.deepEqual(m.ground, { type: 2, height: 0, eps, sigma, nf }, line);
    assert.ok(Object.is(m.ground.sigma, sigma), line + ': σ ' + m.ground.sigma);
    assert.equal(m.comment, 'Keep this note.\nA second line of the note.\nBefore the line.\nAfter the line.', line + ': the rest of the comment, in order');
  }
  // not the record: text that only mentions it stays in the comment, and the soil is average ground as for any file without the line
  const notes = ['Sommerwire GND 81, 5000, complex', 'Note: Sommerwire GND: 81, 5000, complex', 'Sommerwire GROUND: 81, 5000, complex', 'WireModel GND: 81, 5000, complex',
    'Sommerwire GNDS: 81, 5000, complex', '# Sommerwire GND: 81, 5000, complex', ''];
  const m = APP.open(withLines(...notes, 'Last line.'));
  assert.deepEqual(m.ground, { type: 2, height: 0, eps: 13, sigma: 0.005 });
  assert.equal(m.comment, ['Keep this note.', 'A second line of the note.'].concat(notes, 'Last line.').join('\n'));
  const again = APP.saveMaa(m);
  assert.deepEqual(gndLines(again), [], 'saved again: still no record, the text as it was');
  assert.ok(notes.filter(Boolean).every(n => lines(again).includes(n)));
});

test('a GND line in a free-space or perfect-ground file is checked and fills the soil fields, which only real ground uses; Save .maa writes it again only for real ground', () => {
  const free = upstreamFile('free-space.maa');
  const m = APP.open(free.replace('A second line of the note.\r\n', 'A second line of the note.\r\nSommerwire GND: 81, 5000, complex\r\n'));
  assert.deepEqual(m.ground, { type: 0, height: 0, eps: 81, sigma: 5, nf: 'complex' });
  assert.deepEqual(gndLines(APP.saveMaa(m)), []);
  assert.deepEqual(gndLines(APP.saveMaa(Object.assign({}, m, { ground: Object.assign({}, m.ground, { type: 2 }) }))), ['Sommerwire GND: 81, 5000, complex'], 'switched to real ground');
  assert.throws(() => APP.open(free + 'Sommerwire GND: 81, x, complex\r\n'), { message: /field 2/ }, 'checked in free space too');
});

/* ---------- edit, then Save .maa ---------- */
test('edit after Open .maa, then Save .maa: only the soil and method as they are now, never the line the file came with', () => {
  const m = APP.normalize(APP.open(upstreamFile('sea-complex.maa')));
  const save = () => APP.saveMaa(m);
  // the file's comment section: the note, then the soil line as it is now and nothing else
  const tail = t => lines(t).slice(lines(t).indexOf('### Comment ###') + 1);
  // the Calculate tab's own handlers: #cEps, #cSig (mS/m), #cNf, #cGround, #cHeight
  Object.assign(m.ground, { eps: +'20' || 13 }); let t = save();
  assert.deepEqual(gndLines(t), ['Sommerwire GND: 20, 5000, complex']);
  m.ground.sigma = (+'30' || 0) / 1000; m.ground.nf = 'sommerfeld'; t = save();
  assert.deepEqual(gndLines(t), ['Sommerwire GND: 20, 30, sommerfeld']);
  assert.deepEqual(tail(t), ['Keep this note.', 'A second line of the note.', 'Sommerwire GND: 20, 30, sommerfeld', ''], 'nothing of the old soil or method is left');
  assert.deepEqual(APP.normalize(APP.open(t)).ground, { type: 2, height: 0, eps: 20, sigma: 0.03, nf: 'sommerfeld' });
  m.ground.height = +'2.25' || 0; t = save();
  assert.ok(lines(t).includes('2,\t2.25,\t1,\t50.0,\t120,\t60,\t0')); assert.deepEqual(gndLines(t), ['Sommerwire GND: 20, 30, sommerfeld']);
  assert.equal(APP.open(t).ground.height, 2.25, 'the added height');
  // back to average ground with Sommerfeld: no line at all, and the file opens over average ground
  Object.assign(m.ground, { eps: 13, sigma: 0.005, nf: 'sommerfeld' }); t = save();
  assert.deepEqual(gndLines(t), []); assert.deepEqual(APP.normalize(APP.open(t)).ground, { type: 2, height: 2.25, eps: 13, sigma: 0.005, nf: 'sommerfeld' });
  // free space and perfect ground: no line
  Object.assign(m.ground, { eps: 81, sigma: 5, nf: 'complex' });
  for (const type of [0, 1]) { m.ground.type = type; assert.deepEqual(gndLines(save()), [], 'ground type ' + type); }
  m.ground.type = 2; assert.deepEqual(gndLines(save()), ['Sommerwire GND: 81, 5000, complex']);
  assert.equal(m.comment, 'Keep this note.\nA second line of the note.', 'the comment never held the line');
});

test('a GND line held as comment text (a share link made before this edition read the line, or typed): Save .maa leaves it out, so the file holds the soil the model has, once', async () => {
  // before this change Open .maa kept Koen's line in the comment, and a link made then carries it as text
  const stale = 'Keep this note.\r\nSommerwire GND: 81, 5000, complex\nAfter the line.\n  sommerwire gnd: -4, x, swamp\nSommerwire GND 81 (a note, not the line)';
  for (const g of [{ type: 2, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' }, { type: 2, height: 0, eps: 5, sigma: 0.001, nf: 'perfect' }, { type: 0, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' }]) {
    const what = JSON.stringify(g), link = await SWShare.encode({ model: dipole(g, { comment: stale }), calcFreq: 7.1 });
    const m = (await SWShare.decode(link)).model;
    assert.equal(m.comment, stale, what + ': the link carries the comment as it was');
    const text = APP.saveMaa(m), back = APP.open(text);
    assert.deepEqual(gndLines(text), (+g.type === 2 && g.nf !== 'sommerfeld') ? ['Sommerwire GND: 5, 1, perfect'] : [], what + ': only the model\'s own line');
    assert.deepEqual(APP.numeric(back).ground, APP.numeric(m).ground, what + ': the solver gets the soil of the link, not the stale line\'s');
    assert.equal(back.comment, 'Keep this note.\nAfter the line.\nSommerwire GND 81 (a note, not the line)', what + ': the rest of the comment');
  }
  // a comment without such a line is written exactly as before
  const plainNote = 'Line one.\r\nLine two with Sommerwire GND: inside.\nGND: 81, 5000, complex';
  assert.ok(APP.saveMaa(dipole({ type: 2, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' }, { comment: plainNote })).includes('### Comment ###\r\n' + plainNote + '\r\n'));
});

/* ---------- what did not change ---------- */
// Save .maa at c756bb8 (before this change) of dipole() over these grounds: 16 hex of the SHA-256
const LEGACY = { real: ['1795d9dce9eb4a43', 'fbb19f90870e3d53'], free: ['8e13640efca409d6', 'cbbaf272212af737'], perfect: ['e78d6580a0a9aa9d', 'c5b62488f466ed99'] };
test('average ground with Sommerfeld, free space and perfect ground: Save .maa writes the bytes it wrote before this change, whatever the unused soil fields hold', () => {
  [0, 1.5].forEach((height, k) => {
    assert.equal(h16(APP.saveMaa(dipole({ type: 2, height, eps: 13, sigma: 0.005, nf: 'sommerfeld' }))), LEGACY.real[k], 'real ground, average, height ' + height);
    assert.equal(h16(APP.saveMaa(dipole({ type: 2, height, eps: 13, sigma: 0.005 }))), LEGACY.real[k], 'real ground, no method, height ' + height);
    for (const [type, key] of [[0, 'free'], [1, 'perfect']]) for (const g of [{ eps: 13, sigma: 0.005, nf: 'sommerfeld' }, { eps: 81, sigma: 5, nf: 'complex' }, { eps: 5, sigma: 0.001, nf: 'perfect' }])
      assert.equal(h16(APP.saveMaa(dipole(Object.assign({ type, height }, g)))), LEGACY[key][k], key + ', ' + JSON.stringify(g) + ', height ' + height);
  });
  // a file without the line: average ground with Sommerfeld, as before (the layer gives no method; the page fills in Sommerfeld)
  const old = upstreamFile('sea-complex.maa').replace('Sommerwire GND: 81, 5000, complex\r\n', '');
  assert.deepEqual(APP.read(old), MM.parseMAA(old), 'without the line the layer gives what the codec gives');
  assert.deepEqual(APP.read(old).ground, { type: 2, height: 0, eps: 13, sigma: 0.005 });
  assert.deepEqual(APP.normalize(APP.open(old)).ground, { type: 2, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' });
});

test('every example and every saved link: Save .maa, then Open .maa, gives Calculate the ground it had (εr, σ, method, height)', async () => {
  const ids = plain(APP.run('[...EXAMPLE_INDEX_BY_ID.keys()]')).sort((a, b) => a - b);
  let real = 0;
  for (const id of ids) {
    APP.ctx.__id = id;
    const m = plain(APP.run('(() => { const ex = EXAMPLES[EXAMPLE_INDEX_BY_ID.get(__id)]; return ex.build === "hextable" ? hexTableModel(ex.centre, ex.tuned) : ex.maa ? modelFromMAA(ex.maa) : clone(ex); })()'));
    const want = APP.numeric(m).ground, text = APP.saveMaa(m), got = APP.numeric(APP.open(text)).ground;
    // the file holds the added height to two decimals, as it always did
    assert.deepEqual(got, Object.assign({}, want, { height: +want.height.toFixed(2) }), 'example ' + id);
    if (want.type === 2 && !(want.eps === 13 && want.sigma === 0.005 && want.nf === 'sommerfeld')) { real++; assert.equal(gndLines(text).length, 1, 'example ' + id); }
    else assert.equal(gndLines(text).length, 0, 'example ' + id);
  }
  assert.ok(real >= 20, real + ' examples over a soil or method other than average ground with Sommerfeld');
  for (const f of fs.readdirSync(path.join(ROOT, 'tests/fixtures')).filter(x => x.endsWith('.share'))) {
    const t = read('tests/fixtures/' + f).trim(), s = await SWShare.decode(t.slice(t.indexOf('#sw=')));
    const want = APP.numeric(s.model).ground, got = APP.numeric(APP.open(APP.saveMaa(s.model))).ground;
    assert.deepEqual(got, Object.assign({}, want, { height: +want.height.toFixed(2) }), f);
  }
});

/* ---------- spaces and tabs at the end of the line ---------- */
test('spaces and tabs after the method are ignored wherever the line stands (the codec drops them from the comment\'s last line); anything else after it is a field', () => {
  const want = { type: 2, height: 0, eps: 81, sigma: 5, nf: 'complex' };
  for (const end of ['\t', ' \t ', '  ', '\t\t'])
    for (const [where, text] of [['first', BASE().replace('### Comment ###\r\n', '### Comment ###\r\nSommerwire GND: 81, 5000, complex' + end + '\r\n')],
      ['middle', withLines('Sommerwire GND: 81, 5000, complex' + end, 'After the line.')], ['last', withLines('Sommerwire GND: 81, 5000, complex' + end)]]) {
      const m = APP.open(text);
      assert.deepEqual(m.ground, want, JSON.stringify(end) + ', ' + where);
      assert.deepEqual(gndLines(APP.saveMaa(m)), ['Sommerwire GND: 81, 5000, complex'], JSON.stringify(end) + ', ' + where + ': written without them');
    }
  for (const line of ['Sommerwire GND: 81, 5000, complex,', 'Sommerwire GND: 81, 5000, complex, \t', 'Sommerwire GND: 81, 5000, complex\t,'])
    for (const text of [withLines(line), withLines(line, 'After the line.')])
      assert.throws(() => APP.open(text), { message: /^The Sommerwire GND line of the \.maa file has 4 fields; it has 3/ }, JSON.stringify(line));
});

/* ---------- where the line goes ---------- */
test('the line stands where upstream writes it, after FEED and before INS and JUNCTIONS, whatever else the file holds; comment text cannot move it', () => {
  const soil = { type: 2, height: 0, eps: 81, sigma: 5, nf: 'complex' }, average = { type: 2, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' };
  const LINE = 'Sommerwire GND: 81, 5000, complex';
  const ins = { t: 0.5, er: 3.5, tand: 0.02, wires: '' }, feed = { cable: 'RG-58', len: 25, pw: 100, duty: 0.5, amb: 25 };
  const tl = [{ p1: 'w1c', p2: 'w1c', z0: 50, vf: 0.66, len: 2, rev: false, loss: '', lossF: '' }];
  const house = [{ type: 'house', x: 5, y: 0, len: 10, wid: 8, eave: 5, ridge: 7, rot: 0, roof: 'none', grid: 1, gutters: 'none', pipes: 0, rEarth: 0 }];
  // a comment that imitates the lines around the place, and the section header
  const imitation = 'Keep this note.\nSommerwire INS: 9, 9, 9\nSommerwire JUNCTIONS: explicit\n### Comment ###';
  let n = 0;
  for (const comment of ['', 'Keep this note.', imitation]) for (const extra of [{}, { ins }, { junctions: 'explicit' }, { ins, junctions: 'explicit' }, { feed }, { feed, ins, junctions: 'explicit', tls: tl, objects: house, material: 5 }]) {
    const what = JSON.stringify(comment).slice(0, 30) + ' ' + Object.keys(extra).join('+');
    const without = APP.saveMaa(dipole(average, Object.assign({ comment }, extra))), saved = APP.saveMaa(dipole(soil, Object.assign({ comment }, extra)));
    // the file written over average ground (no line, the bytes as before) with the line put in before the codec's own
    // INS or JUNCTIONS line (its last lines), or at the end of the comment section when there is neither
    const own = extra.ins ? '\r\nSommerwire INS: ' : extra.junctions ? '\r\nSommerwire JUNCTIONS: ' : null;
    const at = own ? without.lastIndexOf(own) : -1;
    const want = at > 0 ? without.slice(0, at) + '\r\n' + LINE + without.slice(at)
      : without.endsWith('### Comment ###\r\n\r\n') && !comment ? without.slice(0, -2) + LINE + '\r\n' : without.slice(0, -2) + '\r\n' + LINE + '\r\n';
    assert.equal(saved, want, what);
    const tail = lines(saved).slice(lines(saved).indexOf('### Comment ###') + 1);
    if (extra.feed) { const fd = tail.findIndex(l => l.startsWith('Sommerwire FEED: RG-58, 25, ')); assert.ok(fd >= 0 && tail.lastIndexOf(LINE) === fd + 1, what + ': right after FEED'); }
    // reopened: the soil, once
    assert.deepEqual(APP.open(saved).ground, Object.assign({}, soil), what);
    n++;
  }
  assert.equal(n, 18);
  // a model with nothing in its comment section but the line
  assert.ok(APP.saveMaa(dipole(soil, { comment: '' })).endsWith('### Comment ###\r\n' + LINE + '\r\n'));
  assert.ok(APP.saveMaa(dipole(soil, { comment: '', junctions: 'explicit' })).endsWith('### Comment ###\r\n' + LINE + '\r\nSommerwire JUNCTIONS: explicit\r\n'));
});

/* ---------- a real ground no file can hold ---------- */
test('Save .maa refuses a real ground no .maa file can hold, with the value named, before anything is written; Calculate is unchanged, and free space, perfect ground and every soil the reader takes save as before', () => {
  // the values as the Calculate tab stores what is typed in its fields (εr, conductivity in mS/m)
  const refused = [
    [['-4', '5'], 'The real ground has εr -4; a .maa file holds an εr above 0.'],
    [['-0.5', '0'], 'The real ground has εr -0.5; a .maa file holds an εr above 0.'],
    [['1e999', '5'], 'The real ground has εr Infinity; a .maa file holds an εr above 0.'],
    [['-1e999', '5'], 'The real ground has εr -Infinity; a .maa file holds an εr above 0.'],
    [['13', '-1'], 'The real ground has a conductivity of -1 mS/m; a .maa file holds 0 mS/m or more.'],
    [['81', '-0.3'], 'The real ground has a conductivity of -0.3 mS/m; a .maa file holds 0 mS/m or more.'],
    [['-4', '-1'], 'The real ground has εr -4; a .maa file holds an εr above 0.']
  ];
  for (const [[eps, mS], message] of refused) for (const nf of METHODS) {
    const what = eps + ' / ' + mS + ' mS/m, ' + nf;
    // set in the page's own state (S.model), as the Calculate tab sets it: JSON would turn Infinity into null
    APP.ctx.__m = plain(dipole({ type: 2, height: 0, eps: 13, sigma: 0.005, nf })); APP.ctx.__eps = eps; APP.ctx.__mS = mS;
    APP.run("S.model = normalize(__m); S.model.ground.eps = +__eps || 13; S.model.ground.sigma = (+__mS || 0) / 1000;");
    assert.throws(() => APP.run('maaFile()'), { message }, what + ': Save .maa');
    assert.throws(() => APP.run('maaFormat.write(S.model)'), { message }, what + ': the format layer');
    // Calculate solves the model as it is, as before: the refusal is the file's, not the solver's
    const g = APP.run('numericModel().ground');
    assert.ok(Object.is(g.eps, +eps || 13) && Object.is(g.sigma, (+mS || 0) / 1000), what + ': Calculate gets ' + g.eps + ' / ' + g.sigma);
    // the codec under the layer would have written the file, with no soil in it
    assert.deepEqual(gndLines(APP.run('MM.toMAA(S.model)')), [], what + ': the codec');
    // free space and perfect ground do not use the soil: saved as before, without a line
    for (const type of [0, 1]) {
      APP.run('S.model.ground.type = ' + type);
      assert.equal(APP.run('maaFile().text'), APP.saveMaa(dipole({ type, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' })), what + ', ground type ' + type);
    }
  }
  // a conductivity a link or the MCP server can give in S/m, too large for any number of mS/m (the field cannot: what it
  // stores past 1.8e308 mS/m is not finite, and Calculate takes average ground's 5 mS/m for it)
  for (const [sigma, message] of [[1e306, 'The real ground has a conductivity of 1e+306 S/m; a .maa file holds it in mS/m, and that is too large a number.'],
    [-1e306, 'The real ground has a conductivity of -1e+306 S/m; a .maa file holds 0 mS/m or more.']])
    assert.throws(() => APP.saveMaa(dipole({ type: 2, height: 0, eps: 13, sigma, nf: 'complex' })), { message }, String(sigma));
  // what the fields store for an empty or zero εr, or text, is average ground's 13, and a conductivity of 0 is a soil
  for (const [eps, mS, line] of [['0', '5', null], ['', '5', null], ['abc', '5', null], ['13', '0', 'Sommerwire GND: 13, 0, sommerfeld'], ['13', '', 'Sommerwire GND: 13, 0, sommerfeld'], ['13', '-0', 'Sommerwire GND: 13, 0, sommerfeld']]) {
    const t = APP.saveMaa(dipole(Object.assign({ type: 2, height: 0 }, typedSoil(eps, mS, 'sommerfeld'))));
    assert.deepEqual(gndLines(t), line ? [line] : [], eps + ' / ' + mS);
  }
});

/* ---------- the line holds what Calculate solves ---------- */
test('the line holds exactly the εr, conductivity and method numericModel() gives the solver, whatever the model holds; reopened, the solver gets them again', () => {
  const EPS = [13, '13', 81, '81', 2.5, '2.5e1', 0, '0', '', null, undefined, 'abc', NaN, -4, Infinity, '1e999', -Infinity, 1e-300, Number.MAX_VALUE];
  // the conductivity in S/m; 1e-9 has no decimal number of mS/m that divides back to it (one unit in the last place, as
  // Help says), and MAX_VALUE none at all (refused: it is beyond any number in mS/m)
  const SIG = [0.005, '0.005', 0, '0', '', null, undefined, 'x', NaN, 5, '5', 1e-9, -0.001, -0, Infinity, -Infinity, 1e300, Number.MAX_VALUE, -Number.MAX_VALUE];
  const NF = ['sommerfeld', 'complex', 'perfect', undefined, '', 'swamp', 'Complex', null];
  APP.ctx.__base = plain(dipole({}));
  APP.ctx.__grounds = [];
  for (const eps of EPS) for (const sigma of SIG) for (const nf of NF) APP.ctx.__grounds.push({ type: 2, height: 0, eps, sigma, nf });
  const out = JSON.parse(APP.run(`(() => { const out = [];
    for (const g of __grounds) {
      S.model = normalize(Object.assign({}, __base, { ground: Object.assign({}, g) }));
      const n = numericModel().ground, ok = n.eps > 0 && Number.isFinite(n.eps) && n.sigma >= 0 && Number.isFinite(n.sigma * 1000);
      let line = null, err = null, back = null;
      try { line = maaFormat.groundLine(S.model); } catch (e) { err = e.message; }
      if (ok) { const t = maaFile().text; S.model = normalize(modelFromMAA(t)); const b = numericModel().ground;
        back = { eps: Object.is(b.eps, n.eps), sigma: b.sigma === n.sigma ? 'exact' : Math.abs(b.sigma - n.sigma) <= 2.3e-16 * n.sigma ? 'ulp' : 'off ' + b.sigma, nf: b.nf === n.nf,
          lines: t.split('\\r\\n').filter(l => /^Sommerwire GND:/.test(l)).length }; }
      out.push({ g: [String(g.eps), String(g.sigma), String(g.nf)], n: [String(n.eps), String(n.sigma), n.nf], ok, line, err, back });
    } return JSON.stringify(out); })()`));
  let lines = 0, none = 0, refused = 0, ulp = 0;
  for (const r of out) {
    const what = r.g.join(' / ') + ' -> ' + r.n.join(' / ');
    if (!r.ok) { assert.equal(r.line, null, what); assert.match(r.err, /^The real ground has (εr|a conductivity of) /, what); refused++; continue; }
    assert.equal(r.err, null, what);
    if (r.back.sigma === 'ulp') { ulp++; assert.equal(r.n[1], '1e-9', what + ': the one value here no decimal in mS/m divides back to'); }
    assert.deepEqual(r.back, { eps: true, sigma: r.back.sigma === 'ulp' ? 'ulp' : 'exact', nf: true, lines: r.line ? 1 : 0 }, what + ': reopened');
    const average = r.n[0] === '13' && r.n[1] === '0.005' && r.n[2] === 'sommerfeld';
    assert.equal(r.line === '', average, what + ': a line exactly where the soil is not average ground with Sommerfeld');
    if (r.line) { lines++; assert.equal(r.line, 'Sommerwire GND: ' + r.n[0] + ', ' + r.line.split(', ')[1] + ', ' + r.n[2], what); } else none++;
  }
  assert.equal(lines + none + refused, EPS.length * SIG.length * NF.length);
  assert.ok(lines > 1000 && none > 50 && refused > 300 && ulp > 0, lines + ' lines, ' + none + ' none, ' + refused + ' refused, ' + ulp + ' one unit off');
});

/* ---------- the codec under the layer, and every way in ---------- */
test('the codec under the format layer is unchanged and knows no soil line; every .maa the page and the MCP server read or write goes through maaFormat', async () => {
  // engine.js: MM.parseMAA and MM.toMAA know no GND line; a Koen file's line is comment text to them, a soil is not written
  assert.doesNotMatch(read('engine.js'), /GND/, 'engine.js has no soil line');
  const koenText = upstreamFile('sea-complex.maa'), raw = MM.parseMAA(koenText);
  assert.equal(raw.comment, 'Keep this note.\nA second line of the note.\nSommerwire GND: 81, 5000, complex');
  assert.deepEqual(raw.ground, { type: 2, height: 0, eps: 13, sigma: 0.005 });
  const sea = APP.normalize(dipole({ type: 2, height: 0, eps: 81, sigma: 5, nf: 'complex' }));
  assert.deepEqual(gndLines(MM.toMAA(sea)), [], 'the codec writes no soil');
  assert.deepEqual(APP.read(koenText).ground, { type: 2, height: 0, eps: 81, sigma: 5, nf: 'complex' }, 'the layer reads it');
  assert.deepEqual(gndLines(APP.write(sea)), ['Sommerwire GND: 81, 5000, complex'], 'the layer writes it');
  assert.ok(Object.isFrozen(APP.run('maaFormat')), 'the layer is one frozen object');
  // the page: the codec is called inside the layer only, and Open .maa, the examples and Save .maa go through the layer
  const start = html.indexOf('/* ---------------- .maa files: the app\'s own format layer'), end = html.indexOf('function modelFromMAA(text)');
  assert.ok(start > 0 && end > start, 'the layer stands just before modelFromMAA()');
  for (const re of [/\bparseMAA\b/g, /\btoMAA\b/g]) for (const m of html.matchAll(re)) assert.ok(m.index > start && m.index < end, 'index.html calls the codec outside the layer at ' + m.index);
  const body = name => { const i = html.indexOf('function ' + name + '('); return html.slice(i, html.indexOf('\n}\n', i)); };
  assert.match(body('modelFromMAA'), /const m = maaFormat\.read\(String\(text\)\);/);
  assert.match(body('maaFile'), /return \{ text: maaFormat\.write\(out\), name \};/);
  assert.match(html, /\$\('#fileIn'\)\.onchange = e => \{[\s\S]{0,400}loadModel\(modelFromMAA\(rd\.result\)\)/, 'Open .maa');
  assert.match(html, /ex\.maa \? modelFromMAA\(ex\.maa\)/, 'the examples kept as .maa text');
  assert.equal((html.match(/= maaFile\(\)/g) || []).length, 2, 'Save .maa and Download');
  // no other script of the page or the MCP server calls the codec
  const scripts = fs.readdirSync(ROOT).filter(f => f.endsWith('.js') && f !== 'engine.js');
  const mcpSrc = fs.readdirSync(path.join(ROOT, 'mcp/src')).filter(f => f.endsWith('.js')).map(f => 'mcp/src/' + f);
  assert.ok(scripts.includes('share.js') && mcpSrc.includes('mcp/src/core.js'));
  for (const f of scripts.concat(mcpSrc)) assert.doesNotMatch(read(f), /\b(parseMAA|toMAA)\s*\(/, f);
  // the MCP server: the page's own functions, loaded from index.html with the layer in them
  const core = read('mcp/src/core.js');
  assert.match(core, /app\.modelFromMAA\(args\.maa\)/, 'the maa source of every tool');
  assert.match(core, /app\.maaFile\(edit\)/, 'export_maa');
  assert.match(core, /app\.maaFormat\.groundLine\(edit\)/, 'export_maa refuses what Save .maa refuses');
  const { loadApp } = await import(require('node:url').pathToFileURL(path.join(ROOT, 'mcp/src/app.js')).href);
  const app = loadApp().app;
  assert.deepEqual(plain(app.modelFromMAA(koenText)).ground, { type: 2, height: 0, eps: 81, sigma: 5, nf: 'complex' }, 'the MCP loader reads the line');
  assert.deepEqual(gndLines(app.maaFile(sea).text), ['Sommerwire GND: 81, 5000, complex'], 'the MCP loader writes it');
  assert.throws(() => app.maaFile(Object.assign({}, sea, { ground: Object.assign({}, sea.ground, { eps: -4 }) })), /The real ground has εr -4; a \.maa file holds an εr above 0\./, 'and refuses what no file can hold');
  // the layer ships wherever the page ships: in index.html, which the site, the container image and the deploy bundle carry
  assert.ok(read('.github/pages/manifest.txt').split('\n').includes('index.html'), 'the site');
  assert.match(read('Dockerfile'), /^COPY [^\n]* index\.html /m, 'the container image');
  assert.ok(read('.dockerignore').split('\n').includes('!index.html'), 'the image build context');
  assert.match(read('deploy/cloudrun/lib.sh'), /\bindex\.html\b/, 'the deploy bundle');
});
