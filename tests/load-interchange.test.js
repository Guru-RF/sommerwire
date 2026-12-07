/* Load numbering across formats: this edition's load type 3 is a measured Z(f) table; upstream Sommerwire (KoenVdH,
 * from 2026-12) uses its type 3 for a ferrite choke. Here a ferrite choke is load type 4, and type 3 keeps its meaning
 * in every saved model, link and API. The .maa interchange is by tags, never by number: a choke is the R + jX row MMANA
 * reads plus a 'Sommerwire CHOKE' line naming that row; a measured table is the same kind of row plus 'Sommerwire ZF'
 * lines. Opening a file maps a CHOKE line only when it is well formed, names an existing R + jX row once, and that row
 * holds the choke's own impedance at the file's design frequency, to the precision of the header that gives it (the
 * header holds three decimals, the row is the choke at the frequency as set); anything else is refused with the load
 * named. A load row of a type other than 0, 1 or 2 is refused too, never read as a coil.
 * Run from the repository root:  node --test tests/load-interchange.test.js
 * Fixtures: tests/fixtures/upstream-eb1df17/*.maa are files written by upstream's engine.js at eb1df17 (stored with
 * LF; the CRLF bytes upstream wrote are checked against the SHA-256 in reference.json, which also holds upstream's own
 * reading of each file, and in rounding.json for the 160 m choke at 1.8366 MHz, with upstream's own saving of that file
 * again). tests/fixtures/legacy-pins.json pins what this edition wrote before the change. */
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
const h16 = s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
const FIX = 'tests/fixtures/upstream-eb1df17/';
const REF = JSON.parse(read(FIX + 'reference.json'));
const PINS = JSON.parse(read('tests/fixtures/legacy-pins.json'));
const RND = JSON.parse(read(FIX + 'rounding.json'));
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
// the bytes upstream wrote (CRLF), checked against the digest taken when they were written
const upstreamFile = name => {
  const text = read(FIX + name).replace(/\n/g, '\r\n');
  assert.equal(sha(text), (REF.files[name] || RND.files[name]).sha256, name + ': the bytes upstream wrote');
  return text;
};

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
  const numeric = m => { ctx.__m = plain(m); return plain(run('S.model = normalize(__m); numericModel()')); };
  const saveMaa = m => { ctx.__m = plain(m); return run('S.model = normalize(__m); maaFile()').text; };
  const open = text => { ctx.__t = text; return plain(run('modelFromMAA(__t)')); };
  return { run, numeric, saveMaa, open, ctx };
}
const APP = appSandbox();

// what upstream read from its own file, in this edition's numbering: its chokes (type 3) are type 4 here
const forkLoads = name => REF.files[name].parsed.loads.map(l => (l.type === 3 ? Object.assign({}, l, { type: 4 }) : l));
const solveZ = (model, f) => { const s = MM.solve(model, f).sources[0]; return [s.R, s.X]; };

/* ---------- upstream -> this edition ---------- */
test('a file upstream wrote: every CHOKE row opens as load type 4 with its core, never as type 3; the other rows as upstream read them', () => {
  for (const name of ['choke-dipole.maa', 'two-chokes.maa']) {
    const m = plain(MM.parseMAA(upstreamFile(name)));
    assert.deepEqual(m.loads, forkLoads(name), name);
    assert.ok(m.loads.every(l => l.type !== 3 && l.zf === undefined), name + ': no measured table');
    assert.ok(!/Sommerwire CHOKE/.test(m.comment), name + ': the CHOKE lines are read, not left in the comment');
  }
  assert.deepEqual(forkLoads('two-chokes.maa').map(l => l.type), [4, 1, 4, 0], 'rows 1 and 3 are chokes around a fixed R + jX and a coil');
});

test('the chokes act as upstream\'s: the same impedance at every frequency, and the same feed impedance', () => {
  for (const name of ['choke-dipole.maa', 'two-chokes.maa']) {
    const m = APP.open(upstreamFile(name)), num = APP.numeric(m), ref = REF.files[name];   // as Open .maa reads it (radius to mm)
    for (const c of ref.chokes) for (const [f, R, X] of c.z) assert.deepEqual(plain(MM.chokeZ(num.loads[c.index], f * 1e6)), [R, X], name + ' load ' + (c.index + 1) + ' at ' + f + ' MHz');
    for (const s of ref.solves) {
      const [R, X] = solveZ(num, s.f);
      assert.ok(Math.abs(R - s.Rant / (num.sources[0].ratio || 1)) < 1e-9 * Math.abs(s.Rant) + 1e-9 && Math.abs(X - s.Xant / (num.sources[0].ratio || 1)) < 1e-9 * Math.abs(s.Xant) + 1e-9,
        name + ' at ' + s.f + ' MHz: ' + R + ' ' + X + ' against upstream ' + s.Rant + ' ' + s.Xant);
    }
  }
});

/* ---------- this edition -> upstream ---------- */
test('a type 4 choke saves as upstream writes its choke: the same R + jX row and CHOKE line, the whole file byte for byte', () => {
  for (const name of ['choke-dipole.maa', 'two-chokes.maa']) {
    const text = upstreamFile(name);
    assert.equal(MM.toMAA(MM.parseMAA(text)), text, name + ': opened and saved again, nothing changes');
  }
  // a choke made here, not read from a file
  const m = plain(MM.parseMAA(upstreamFile('choke-dipole.maa')));
  m.loads = [{ pos: 'w2c', type: 4, core: 'FT240', mix: '31', stack: 1, N: 12, Cs: 3 }];
  const lines = MM.toMAA(m).split('\r\n');
  assert.ok(lines.includes('w2c,\t1,\t2658,\t-3726.852'), 'MMANA and older readers get the choke as the R + jX it has at the design frequency');
  assert.equal(lines.filter(l => /^Sommerwire CHOKE:/.test(l)).join('|'), 'Sommerwire CHOKE: 1, FT240, 31, 1, 12, 3');
  assert.ok(!lines.some(l => /^Sommerwire ZF/.test(l)), 'a choke is never written as a measured table');
});

// [system lane] the one known byte difference: upstream also writes a 'Sommerwire LOAD: n, Qc, Cp' line (a trap's Q of
// the capacitor and parallel C) for its choke when the load still carries them from a trap, right before the CHOKE line
// in its line order. They do nothing for a choke, and this edition does not write them for one. Such a file opens as the
// same choke, and saved again only that line is gone.
test('a trap\'s Q or parallel C left on a choke in upstream\'s file: the same choke opens, and saved again only that unused LOAD line is gone', () => {
  const text = upstreamFile('choke-dipole.maa'), withLoad = text.replace('Sommerwire CHOKE: 1,', 'Sommerwire LOAD: 1, 300, 2\r\nSommerwire CHOKE: 1,');
  assert.notEqual(withLoad, text);
  const m = MM.parseMAA(withLoad), d = m.loads[0];
  assert.deepEqual([d.type, d.core, d.mix, d.stack, d.N, d.Cs], [4, 'FT240', '31', 1, 12, 3]);
  for (const f of [14.1e6, 7e6]) assert.deepEqual(MM.chokeZ(d, f), MM.chokeZ(MM.parseMAA(text).loads[0], f), 'Q C and Cp do nothing for a choke');
  assert.equal(MM.toMAA(m), text, 'saved again: the same file without the LOAD line, byte for byte');
});

/* ---------- type 3 stays the measured table ---------- */
const ZF = [[6.9, 120, 45], [7.1, 135, 60.5], [7.3, 150, 77.25]];
const measured = (pos, zf = ZF) => ({ pos, type: 3, R: 0, X: 0, zf: plain(zf) });
const choke = (pos, core, mix, stack, N, Cs) => ({ pos, type: 4, R: 0, X: 0, core, mix, stack, N, Cs });

test('a solve above 120 MHz warns once for ferrite chokes, including when several are present', () => {
  const model = {
    wires: [0, 0.4].map(y => ({ x1: -0.6, y1: y, z1: 2, x2: 0.6, y2: y, z2: 2, r: 0.001, seg: 20 })),
    sources: [{ pos: 'w1c', phase: 0, mag: 1 }], ground: { type: 0 }, material: 0, z0: 50
  };
  const ferrite = choke('w2c', 'FT240', '31', 1, 12, 3);
  const warning = 'Ferrite data (Fair-Rite) only go up to 120 MHz; at 121 MHz the ferrite chokes use the 120 MHz permeability, so their impedance and loss are uncertain.';
  function cutoffWarnings(f, loads) {
    const result = MM.solve({ ...model, loads }, f);
    const { R, X } = result.sources[0];
    assert.ok(Number.isFinite(R) && R > 0 && Number.isFinite(X));
    assert.ok(Number.isFinite(result.Pin) && result.Pin > 0);
    return result.warnings.filter(w => w.startsWith('Ferrite data'));
  }
  assert.deepEqual(cutoffWarnings(120, [ferrite]), []);
  assert.deepEqual(cutoffWarnings(121, []), []);
  assert.deepEqual(cutoffWarnings(121, [measured('w2c', [[120, 80, 5], [122, 82, 7]])]), []);
  assert.deepEqual(cutoffWarnings(121, [ferrite]), [warning]);
  assert.deepEqual(cutoffWarnings(121, [ferrite, { ...ferrite, pos: 'w1c' }]), [warning]);
});

function mixedModel() {
  return { name: 'Mixed loads', freq: 7.1, wires: [{ x1: 0, y1: -10, z1: 10, x2: 0, y2: 10, z2: 10, r: 0.001, seg: -1 }, { x1: 0, y1: 10, z1: 10, x2: 0, y2: 10, z2: 4, r: 0.003, seg: -1 },
    { x1: 0, y1: -10, z1: 10, x2: 0, y2: -10, z2: 4, r: 0.003, seg: -1 }], sources: [{ pos: 'w1c', phase: 0, mag: 1, ratio: 1 }],
  loads: [choke('w2c', 'FT240', '31', 2, 10, 4), measured('w3c'), { pos: 'w1b', type: 1, R: 22, X: -7 }, choke('w3e', 'FT140', '43', 1, 14, 0), measured('w2e', [[7, 500, -20], [7.2, 480, -30]])],
  seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 }, ground: { type: 2, height: 0, eps: 13, sigma: 0.005 }, material: 1, z0: 50, comment: 'Chokes and measured tables on several rows', tls: [], objects: [] };
}
test('chokes and measured tables on several rows of one file: each keeps its type, its data and its effect at every frequency', () => {
  const m = mixedModel(), text = MM.toMAA(m), lines = text.split('\r\n');
  assert.deepEqual(lines.filter(l => /^Sommerwire (CHOKE|ZF):/.test(l)), ['Sommerwire ZF: 2, 6.9, 120, 45', 'Sommerwire ZF: 2, 7.1, 135, 60.5', 'Sommerwire ZF: 2, 7.3, 150, 77.25',
    'Sommerwire ZF: 5, 7, 500, -20', 'Sommerwire ZF: 5, 7.2, 480, -30', 'Sommerwire CHOKE: 1, FT240, 31, 2, 10, 4', 'Sommerwire CHOKE: 4, FT140, 43, 1, 14, 0']);
  const back = plain(MM.parseMAA(text));
  assert.deepEqual(back.loads.map(l => l.type), [4, 3, 1, 4, 3]);
  assert.deepEqual(back.loads, plain(m.loads));
  assert.equal(MM.toMAA(back), text, 'saved again: the same bytes');
  // physics: a choke is its own Z(f), not the fixed row MMANA gets; the measured tables are untouched
  const num = APP.numeric(APP.open(text));   // as Open .maa reads it
  for (const f of [7.0, 7.1, 7.2]) {
    const fixed = plain(num); fixed.loads = fixed.loads.map((l, i) => (l.type === 4 ? { pos: l.pos, type: 1, R: MM.chokeZ(l, f * 1e6)[0], X: MM.chokeZ(l, f * 1e6)[1] } : l));
    assert.deepEqual(solveZ(num, f), solveZ(fixed, f), 'at ' + f + ' MHz the chokes act as their own impedance');
  }
  const row = lines[lines.indexOf('*** Load ***') + 1 + 1].split(',\t').map(Number);
  const at7 = plain(num); at7.loads[0] = { pos: 'w2c', type: 1, R: row[2], X: row[3] };
  assert.notDeepEqual(solveZ(num, 7.0), solveZ(at7, 7.0), 'off the design frequency the choke differs from its fixed row');
});

test('opening a file this edition wrote with a measured table: still type 3 with its rows, and upstream gets a fixed R + jX for it', () => {
  const m = mixedModel(); m.loads = [measured('w2c')];
  const text = MM.toMAA(m), back = plain(MM.parseMAA(text));
  assert.deepEqual(back.loads, [measured('w2c')]);
  assert.ok(text.includes('w2c,\t1,\t135,\t60.5'), 'the row MMANA and upstream read: the table at the design frequency');
  assert.ok(!/CHOKE/.test(text));
});

/* ---------- malformed, duplicate or conflicting metadata ---------- */
test('a CHOKE line that is malformed, duplicated, conflicting or unknown is refused with the load named; nothing is guessed', () => {
  const text = upstreamFile('choke-dipole.maa');
  const good = 'Sommerwire CHOKE: 1, FT240, 31, 1, 12, 3';
  const swap = (line, extra = '') => text.replace(good, line) + extra;
  const cases = [
    [swap('Sommerwire CHOKE: 2, FT240, 31, 1, 12, 3'), /load 2\b.*1 load/i],
    [swap('Sommerwire CHOKE: 0, FT240, 31, 1, 12, 3'), /load 0\b/i],
    [swap('Sommerwire CHOKE: one, FT240, 31, 1, 12, 3'), /load one\b/i],
    [text + good + '\r\n', /load 1\b.*more than one/i],
    [text + 'Sommerwire ZF: 1, 14, 50, 0\r\n', /load 1\b.*measured Z\(f\) table/i],
    [text.replace('w2c,\t1,\t2658,\t-3726.852', 'w2c,\t0,\t1.5,\t0,\t0'), /load 1\b.*R \+ jX/i],
    [text.replace('w2c,\t1,\t2658,\t-3726.852', 'w2c,\t1,\t2658,\t-1000'), /load 1\b.*does not match/i],
    [swap('Sommerwire CHOKE: 1, FT37, 31, 1, 12, 3'), /load 1\b.*FT37/i],
    [swap('Sommerwire CHOKE: 1, FT240, 77, 1, 12, 3'), /load 1\b.*77/i],
    [swap('Sommerwire CHOKE: 1, FT240, 31, 0, 12, 3'), /load 1\b.*stack/i],
    [swap('Sommerwire CHOKE: 1, FT240, 31, 1.5, 12, 3'), /load 1\b.*stack/i],
    [swap('Sommerwire CHOKE: 1, FT240, 31, 1, 0, 3'), /load 1\b.*turns/i],
    [swap('Sommerwire CHOKE: 1, FT240, 31, 1, x, 3'), /load 1\b.*turns/i],
    [swap('Sommerwire CHOKE: 1, FT240, 31, 1, 12, -1'), /load 1\b.*capacitance/i],
    [swap('Sommerwire CHOKE: 1, FT240, 31, 1, 12'), /load 1\b.*six fields/i],
    [swap('Sommerwire CHOKE: 1, FT240, 31, 1, 12, 3, 9'), /load 1\b.*six fields/i]
  ];
  for (const [t, re] of cases) assert.throws(() => MM.parseMAA(t), e => { assert.match(e.message, re); return true; }, re.toString());
});

/* ---------- a design frequency with more digits than the header holds ---------- */
// Both editions write the header to three decimals and the R + jX row at the design frequency as it is set: a 160 m choke
// at the 1.8366 MHz WSPR dial is written with the header 1.837 and the row the choke has at 1.8366 MHz. The row is taken
// when it is the choke's own at a frequency that the header rounds from; it stays bound to its choke and to its load.
const R160 = 'choke-160m-1.8366.maa', REC160 = RND.files[R160];
const choke160 = () => choke('w2c', 'FT240', '43', 3, 15, 10);
const model160 = (freq = 1.8366) => ({ name: 'Rounding', freq, wires: [{ x1: 0, y1: -5, z1: 10, x2: 0, y2: 5, z2: 10, r: 0.001, seg: -1 }, { x1: 0, y1: 5, z1: 10, x2: 0, y2: 5.5, z2: 10, r: 0.001, seg: -1 }],
  sources: [{ pos: 'w1c', phase: 0, mag: 1, ratio: 1 }], loads: [choke160()], seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 },
  ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 1, z0: 50, comment: '', tls: [], objects: [] });

test('a choke at 1.8366 MHz (header 1.837): the file this edition writes opens again as the same choke, and saved again it stays so', () => {
  const text = MM.toMAA(model160()), lines = text.split('\r\n');
  assert.equal(lines[2], REC160.header, 'the header holds three decimals');
  assert.ok(lines.includes(REC160.row), 'the row is the choke at 1.8366 MHz, the frequency as set');
  const back = plain(MM.parseMAA(text));
  assert.deepEqual(back.loads, [choke160()], 'opened again: the same choke');
  assert.deepEqual(APP.open(text).loads, [choke160()], 'and so through Open .maa');
  assert.equal(back.freq, 1.837, 'the design frequency is the header\'s');
  // saved again, the row is the choke at the header's frequency; from then on the bytes do not change
  const again = MM.toMAA(back);
  assert.ok(again.split('\r\n').includes(REC160.resaved.row), 'saved again: the choke at 1.837 MHz');
  assert.deepEqual(plain(MM.parseMAA(again)).loads, [choke160()]);
  assert.equal(MM.toMAA(MM.parseMAA(again)), again, 'and from then on the same bytes');
  // every design frequency written with the same header opens: the row is the choke there, not at 1.837 MHz
  for (const f of [1.8366, 1.8368, 1.837, 1.8371, 1.8374, 1.83749]) {
    const t = MM.toMAA(model160(f));
    assert.equal(t.split('\r\n')[2], '1.837', f + ' MHz');
    assert.deepEqual(plain(MM.parseMAA(t)).loads, [choke160()], f + ' MHz');
  }
});

test('every library choke at design frequencies with four decimals: the file this edition writes opens again with its choke', () => {
  const bad = []; let n = 0;
  for (const f of [1.8366, 3.5686, 7.0386, 7.0475, 10.1387, 14.0956, 18.1046, 21.0946, 24.9246, 28.1246, 50.3135])
    for (const core of Object.keys(MM.TOROIDS)) for (const mix of Object.keys(MM.FERRITE)) for (const stack of [1, 3]) for (const N of [1, 6, 12, 15, 25, 40]) for (const Cs of [0, 10]) {
      const m = model160(f); m.loads = [choke('w2c', core, mix, stack, N, Cs)]; n++;
      try { assert.deepEqual(plain(MM.parseMAA(MM.toMAA(m))).loads, m.loads); } catch (e) { bad.push(f + ' MHz ' + core + '-' + mix + ' x' + stack + ', ' + N + ' turns, ' + Cs + ' pF'); }
    }
  assert.equal(bad.length, 0, bad.length + ' of ' + n + ' files refused or changed, first: ' + bad.slice(0, 3).join('; '));
});

test('the file upstream eb1df17 writes for that choke opens as the same type 4 choke, acts as upstream\'s, and saves again as upstream saves it again', () => {
  const text = upstreamFile(R160);
  assert.equal(MM.toMAA(model160()), text, 'this edition writes the same bytes for the same choke');
  const m = plain(MM.parseMAA(text));
  assert.deepEqual(m.loads, REC160.parsed.loads.map(l => Object.assign({}, l, { type: 4 })), 'upstream\'s choke (its type 3) is type 4 here');
  const num = APP.numeric(APP.open(text));   // as Open .maa reads it
  for (const [f, R, X] of REC160.chokes[0].z) assert.deepEqual(plain(MM.chokeZ(num.loads[0], f * 1e6)), [R, X], 'the choke at ' + f + ' MHz');
  for (const s of REC160.solves) {
    const [R, X] = solveZ(num, s.f);
    assert.ok(Math.abs(R - s.Rant) <= 1e-9 * Math.abs(s.Rant) + 1e-9 && Math.abs(X - s.Xant) <= 1e-9 * Math.abs(s.Xant) + 1e-9, s.f + ' MHz: ' + R + ' ' + X + ' against upstream ' + s.Rant + ' ' + s.Xant);
  }
  assert.equal(sha(MM.toMAA(m)), REC160.resaved.sha256, 'saved again: the bytes upstream writes when it saves its own file again (the row at 1.837 MHz)');
});

test('at a rounded header the row stays bound to its choke and its load: another load\'s row, a changed row or another choke\'s line is refused', () => {
  const text = upstreamFile(R160), good = 'Sommerwire CHOKE: 1, FT240, 43, 3, 15, 10';
  const row = (R, X) => text.replace(REC160.row, 'w2c,\t1,\t' + R + ',\t' + X);
  const at = (ch, f) => MM.chokeZ(ch, f * 1e6).map(v => +v.toFixed(3));
  const cases = [
    [row(150, -20), 'a fixed 150 - j20 row'],
    [row(16790.654, -1000), 'the row changed to X = -1000'],
    [row(22, 0), 'a 22 ohm resistor row (the loads renumbered)'],
    [row(...at({ core: 'FT240', mix: '31', stack: 1, N: 12, Cs: 3 }, 1.8366)), 'the row of a 12-turn FT240-31 choke (another load)'],
    [row(...at(choke160(), 1.84)), 'the same choke at 1.84 MHz, which the header 1.837 does not round from'],
    [text.replace(good, 'Sommerwire CHOKE: 1, FT240, 43, 3, 14, 10'), 'the line of a 14-turn choke on this row'],
    [text.replace(good, 'Sommerwire CHOKE: 1, FT240, 43, 2, 15, 10'), 'the line of a two-core choke on this row']
  ];
  for (const [t, what] of cases) assert.throws(() => MM.parseMAA(t), e => { assert.match(e.message, /^Load 1 \(w2c\): its Sommerwire CHOKE line does not match/); return true; }, what);
  const kinds = [
    [text.replace(REC160.row, 'w2c,\t0,\t1.5,\t0,\t0'), /^Load 1 \(w2c\): a ferrite choke is written as an R \+ jX row/],
    [text + good + '\r\n', /^Load 1 \(w2c\): the \.maa file has more than one ferrite choke line/],
    [text + 'Sommerwire ZF: 1, 1.8, 50, 0\r\n', /^Load 1 \(w2c\) has both a measured Z\(f\) table/],
    [text.replace(good, 'Sommerwire CHOKE: 2, FT240, 43, 3, 15, 10'), /load 2\b.*1 load/i]
  ];
  for (const [t, re] of kinds) assert.throws(() => MM.parseMAA(t), e => { assert.match(e.message, re); return true; }, re.toString());
});

/* ---------- load row types ---------- */
test('a load row of a type other than 0, 1 or 2 is refused with the load named, never read as a coil; types 0, 1, 2 and measured tables are kept', () => {
  const m = mixedModel();
  m.loads = [{ pos: 'w2c', type: 0, L: 1.5, C: 0, Q: 200, R: 0 }, { pos: 'w1b', type: 1, R: 22, X: -7 }, { pos: 'w3c', type: 2, L: 2.2, C: 100, Q: 0, R: 0 }];
  const text = MM.toMAA(m), row = 'w2c,\t0,\t1.5,\t0,\t200';
  assert.ok(text.includes(row) && text.includes('w1b,\t1,\t22,\t-7') && text.includes('w3c,\t2,\t2.2,\t100,\t0'));
  assert.deepEqual(plain(MM.parseMAA(text)).loads, m.loads, 'types 0, 1 and 2 as before');
  assert.deepEqual(plain(MM.parseMAA(text.replace(row, 'w2c,\t+0,\t1.5,\t0,\t200').replace('w1b,\t1,', 'w1b,\t1.0,'))).loads, m.loads, 'a type written as +0 or 1.0 is that type');
  for (const t of ['3', '4', '5', '-1', '1.5', 'x', 'LC', '1x']) {
    const re = new RegExp('^Load 1 \\(w2c\\) in the \\.maa file has type "' + t.replace(/[.+]/g, '\\$&') + '"\\. A load row holds type 0 \\(series L/C\\), 1 \\(R \\+ jX\\) or 2 \\(parallel L/C\\)');
    assert.throws(() => MM.parseMAA(text.replace(row, 'w2c,\t' + t + ',\t1.5,\t0,\t200')), e => { assert.match(e.message, re); return true; }, 'type ' + t);
  }
  assert.throws(() => MM.parseMAA(text.replace(row, 'w2c')), e => { assert.match(e.message, /^Load 1 \(w2c\) in the \.maa file has no type\./); return true; }, 'no type');
  assert.throws(() => MM.parseMAA(text.replace('w1b,\t1,\t22,\t-7', 'w1b,\t3,\t22,\t-7')), e => { assert.match(e.message, /^Load 2 \(w1b\) in the \.maa file has type "3"/); return true; }, 'named by its place');
  // a load section shorter than its count: the next section's header is not read as a load
  assert.throws(() => MM.parseMAA(text.replace('*** Load ***\r\n3,', '*** Load ***\r\n4,')), e => { assert.match(e.message, /^The \.maa load section ends before its declared row count: it declares 4 loads and has 3\./); return true; });
  // through Open .maa as well
  assert.throws(() => APP.open(text.replace(row, 'w2c,\t3,\t1.5,\t0,\t200')), /Load 1 \(w2c\) in the \.maa file has type "3"/);
  // a measured table is a type 1 row with Sommerwire ZF lines, and opens as type 3 as before
  const z = mixedModel(); z.loads = [measured('w2c'), { pos: 'w1b', type: 0, L: 1.5, C: 0, Q: 200, R: 0 }];
  assert.deepEqual(plain(MM.parseMAA(MM.toMAA(z))).loads, plain(z.loads));
});

/* ---------- JSON: links, the API and saved models ---------- */
const linkModel = loads => ({ name: 'Link', freq: 7.1, wires: [{ x1: '0', y1: '-10', z1: '10', x2: '0', y2: '10', z2: '10', r: '1', seg: '-1' }, { x1: '0', y1: '10', z1: '10', x2: '0', y2: '10', z2: '4', r: '3', seg: '-1' }],
  sources: [{ pos: 'w1c', phase: 0, mag: 1 }], loads, ground: { type: 2, height: 0, eps: 13, sigma: 0.005 }, material: 1, z0: 50 });
test('links: type 3 is the measured table as before, type 4 a choke with its five fields; type 3 with choke fields is refused', async () => {
  const s3 = SWShare.sanitize({ model: linkModel([measured('w2c')]) });
  assert.deepEqual(s3.model.loads, [{ R: 0, X: 0, pos: 'w2c', type: 3, zf: ZF }]);
  const s4 = SWShare.sanitize({ model: linkModel([choke('w2c', 'FT240', '31', 2, 10, 4)]) });
  assert.deepEqual(s4.model.loads, [{ R: 0, X: 0, pos: 'w2c', type: 4, core: 'FT240', mix: '31', stack: 2, N: 10, Cs: 4 }]);
  const back = await SWShare.decode(await SWShare.encode({ model: s4.model, calcFreq: 7.1 }));
  assert.deepEqual(back.model.loads, s4.model.loads, 'a choke survives a link');
  const upstreamShaped = { pos: 'w2c', type: 3, R: 0, X: 0, core: 'FT240', mix: '31', stack: 1, N: 12, Cs: 3 };
  assert.throws(() => SWShare.sanitize({ model: linkModel([upstreamShaped]) }), /Load 1.*type 3.*measured.*type 4/);
  assert.throws(() => SWShare.sanitize({ model: linkModel([Object.assign(measured('w2c'), { core: 'FT240' })]) }), /Load 1.*type 3.*type 4/);
  for (const [bad, re] of [[{ core: 'FT37' }, /core/], [{ mix: '77' }, /material/], [{ stack: 0 }, /stack/], [{ stack: 1.5 }, /stack/], [{ N: 0 }, /turns/], [{ N: 1e4 }, /turns/], [{ Cs: -1 }, /capacitance/]])
    assert.throws(() => SWShare.sanitize({ model: linkModel([Object.assign(choke('w2c', 'FT240', '31', 1, 12, 3), bad)]) }), re, JSON.stringify(bad));
  assert.throws(() => SWShare.sanitize({ model: linkModel([Object.assign(choke('w2c', 'FT240', '31', 1, 12, 3), { zf: ZF })]) }), /Load 1.*type 4.*table/);
});

test('the solver: type 4 is the choke; type 3 without a table is refused, and one with choke fields says type 4', () => {
  const num = APP.numeric(linkModel([choke('w2c', 'FT240', '31', 2, 10, 4)]));
  assert.deepEqual(num.loads.map(l => [l.type, l.core, l.mix, l.stack, l.N, l.Cs]), [[4, 'FT240', '31', 2, 10, 4]]);
  assert.ok(Number.isFinite(MM.solve(num, 7.1).sources[0].R));
  const wrong = plain(num); wrong.loads[0].type = 3;
  assert.throws(() => MM.solve(wrong, 7.1), /Load 1.*type 3.*measured.*type 4/);
});

/* ---------- old files and links ---------- */
test('every example saves and solves from the same bytes as before (plus the GND line over a soil or method other than average ground with Sommerfeld); every saved link opens to the same model', async () => {
  // every pinned ID is still there with the same bytes; the one example added since is upstream's EFOC29 with RG-58 (ID 66)
  const all = plain(APP.run('[...EXAMPLE_INDEX_BY_ID.keys()]')).sort((a, b) => a - b), ids = all.filter(id => id !== 66);
  assert.deepEqual(ids.map(String), Object.keys(PINS.maa).sort((a, b) => a - b), 'the example IDs');
  assert.deepEqual(all.filter(id => !(String(id) in PINS.maa)), [66], 'one new ID, the first one after 65');
  for (const id of ids) {
    APP.ctx.__id = id;
    const m = plain(APP.run('(() => { const ex = EXAMPLES[EXAMPLE_INDEX_BY_ID.get(__id)]; return ex.build === "hextable" ? hexTableModel(ex.centre, ex.tuned) : ex.maa ? modelFromMAA(ex.maa) : clone(ex); })()'));
    // [real ground] the soil and method travel in upstream's 'Sommerwire GND' line (tests/maa-ground.test.js); the rest
    // of the file is the bytes pinned before, and a model over average ground with Sommerfeld has no line at all
    const text = APP.saveMaa(m), g = APP.numeric(m).ground, gnd = text.split('\r\n').filter(l => /^Sommerwire GND: /.test(l));
    assert.equal(gnd.length, g.type === 2 && !(g.eps === 13 && g.sigma === 0.005 && g.nf === 'sommerfeld') ? 1 : 0, 'example ' + id + ': the GND line');
    assert.equal(h16(gnd.reduce((t, l) => t.replace(l + '\r\n', ''), text)), PINS.maa[id], 'example ' + id + ': Save .maa');
    assert.equal(h16(JSON.stringify(APP.numeric(m))), PINS.numeric[id], 'example ' + id + ': what the solver gets');
  }
  for (const [f, pin] of Object.entries(PINS.shares)) {
    const t = read('tests/fixtures/' + f).trim();
    assert.equal(h16(JSON.stringify((await SWShare.decode(t.slice(t.indexOf('#sw=')))).model)), pin, f);
  }
});
