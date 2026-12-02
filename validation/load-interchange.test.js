// Load kinds in .maa files. MMANA-GAL knows series L/C, R + jX and (Sommerwire) parallel L/C rows. A richer kind is
// written as an R + jX row that stands in for it at the design frequency, plus comment lines that name that row:
// a ferrite choke as 'Sommerwire CHOKE: n, …', a measured impedance table (load type 4 here) as
// 'Sommerwire ZF: n, f MHz, R ohm, X ohm' rows and 'Sommerwire ZFPLANE: n, text'. The number n is the load's place in
// the file. The load type numbers inside a program are not part of the file and differ between editions.
const assert = require('node:assert/strict');
const test = require('node:test');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
require('../engine.js');
require('../structgen.js');

// The files below were written by the exporters themselves (line endings shown as they are read: the reader drops CR).
const HEAD = ['Load interchange fixture', '*', '7.100', '***Wires***', '3',
  '0,\t-10,\t10,\t0,\t10,\t10,\t1.000e-3,\t41', '0,\t0,\t10,\t0,\t0,\t0.5,\t3.000e-3,\t21', '0,\t-10,\t10,\t0,\t-10,\t8,\t1.000e-3,\t5',
  '*** Source ***', '1,\t1', 'w1c,\t0.0,\t1.0'];
const TAIL = ['*** Segmentation ***', '400,\t40,\t2,\t1', '*** G/H/M/R/AzEl/X ***', '0,\t0.00,\t1,\t50.0,\t120,\t60,\t0', '### Comment ###'];
const maa = (rows, comment) => HEAD.concat('*** Load ***', rows.length + ',\t1', rows, TAIL, comment).join('\r\n') + '\r\n';
const TABLE = [[7, 400, -50], [7.1, 410, -45], [7.2, 420, -40]];
const ZF2 = ['Sommerwire ZF: 2, 7, 400, -50', 'Sommerwire ZF: 2, 7.1, 410, -45', 'Sommerwire ZF: 2, 7.2, 420, -40'];
const PLANE2 = 'Sommerwire ZFPLANE: 2, at the choke leads, SOL calibrated';
// written by another edition: a fixed R + jX (load 1) and a measured table with its reference plane (load 2)
const OTHER = maa(['w3c,\t1,\t22,\t0', 'w2c,\t1,\t410,\t-45'], ['measured table'].concat(ZF2, PLANE2));
// written by this program before this change: a ferrite choke (load 1) and a fixed R + jX (load 2)
const CHOKE = maa(['w2c,\t1,\t8836.465,\t-3585.423', 'w3c,\t1,\t22,\t0'], ['choke', 'Sommerwire CHOKE: 1, FT240, 31, 2, 11, 2.5']);
// the other edition's file opened here before this change, a choke added as load 3, saved
const MIXED = maa(['w3c,\t1,\t22,\t0', 'w2c,\t1,\t410,\t-45', 'w3b,\t1,\t1169.832,\t1375.264'], ['measured table'].concat(ZF2, PLANE2, 'Sommerwire CHOKE: 3, FT140, 43, 1, 9, 2'));
// the other way round: this program's choke file opened in the other edition, a measured load added as load 3, saved
const MIXED2 = maa(['w2c,\t1,\t8836.465,\t-3585.423', 'w3c,\t1,\t22,\t0', 'w3b,\t1,\t410,\t-45'], ['choke', 'Sommerwire CHOKE: 1, FT240, 31, 2, 11, 2.5'].concat(ZF2.map(l => l.replace(': 2,', ': 3,'))));
// …and with the measured load turned into a choke instead: the file now says two different things about load 2
const BOTH = maa(['w3c,\t1,\t22,\t0', 'w2c,\t1,\t6087.114,\t-472.079'], ['measured table'].concat(ZF2, PLANE2, 'Sommerwire CHOKE: 2, FT240, 31, 1, 12, 3'));
// …and with load 1 deleted: the ZF lines, kept as comment text, still name load 2
const STALE = maa(['w2c,\t1,\t410,\t-45'], ['measured table'].concat(ZF2, PLANE2));
const loadsOf = text => JSON.parse(JSON.stringify(MM.parseMAA(text).loads));
const lines = text => text.split('\r\n');

test('files without load tags read as before: R + jX rows stay plain R + jX loads', () => {
  const m = MM.parseMAA(maa(['w3c,\t1,\t22,\t0', 'w2c,\t0,\t1.5,\t100,\t200', 'w1c,\t2,\t5,\t47,\t0'], ['just a comment']));
  assert.deepEqual(JSON.parse(JSON.stringify(m.loads)), [
    { pos: 'w3c', type: 1, R: 22, X: 0 }, { pos: 'w2c', type: 0, L: 1.5, C: 100, Q: 200, R: 0 }, { pos: 'w1c', type: 2, L: 5, C: 47, Q: 0, R: 0 }]);
  assert.equal(m.comment, 'just a comment');
  // tag lines of kinds this version does not know stay in the comment, as before
  assert.equal(MM.parseMAA(maa(['w3c,\t1,\t22,\t0'], ['Sommerwire JUNCTIONS: explicit'])).comment, 'Sommerwire JUNCTIONS: explicit');
});

test('a ferrite choke file reads and writes exactly as before', () => {
  const m = MM.parseMAA(CHOKE);
  assert.deepEqual(JSON.parse(JSON.stringify(m.loads)), [
    { pos: 'w2c', type: 3, R: 0, X: 0, core: 'FT240', mix: '31', stack: 2, N: 11, Cs: 2.5 }, { pos: 'w3c', type: 1, R: 22, X: 0 }]);
  assert.equal(MM.toMAA(m), CHOKE);
});

test('a measured table in a .maa file is a measured Z(f) load (type 4); its R + jX row is what MMANA-GAL gets', () => {
  const m = MM.parseMAA(OTHER);
  assert.deepEqual(JSON.parse(JSON.stringify(m.loads)), [
    { pos: 'w3c', type: 1, R: 22, X: 0 },
    { pos: 'w2c', type: 4, R: 0, X: 0, zf: TABLE, plane: 'at the choke leads, SOL calibrated' }]);
  assert.equal(m.comment, 'measured table', 'the tag lines are no longer loose comment text');
  // saved again: the same file, byte for byte (its R + jX row is the table's value at the design frequency, 7.1 MHz)
  assert.equal(MM.toMAA(m), OTHER);
});

// the parsed model as the solver takes it: wire coordinates as numbers
const solvable = text => { const m = MM.parseMAA(text); m.wires = m.wires.map(w => Object.fromEntries(Object.entries(w).map(([k, v]) => [k, +v]))); return m; };

test('the measured load is solved from its table, not from the R + jX row that stood in for it', () => {
  const m = solvable(OTHER);
  for (const [f, R, X] of [[7.1, 410, -45], [7, 400, -50], [7.2, 420, -40]]) {   // at each row: that row as a plain R + jX load
    const plain = JSON.parse(JSON.stringify(m)); Object.assign(plain.loads[1], { type: 1, R, X }); delete plain.loads[1].zf; delete plain.loads[1].plane;
    const a = MM.solve(m, f), b = MM.solve(plain, f);
    assert.deepEqual([a.N, a.sources, a.Pin, Array.from(a.halfRe), Array.from(a.halfIm)], [b.N, b.sources, b.Pin, Array.from(b.halfRe), Array.from(b.halfIm)], f + ' MHz');
    assert.deepEqual(a.warnings, b.warnings);
  }
  // outside the table: refused, not extrapolated and not replaced by the R + jX row
  for (const f of [3.6, 14.2]) assert.throws(() => MM.solve(m, f), /Load 2 \(w2c\): the measured Z\(f\) table covers 7 to 7\.2 MHz; [\d.]+ MHz is outside it\. Measured data is not extrapolated\./);
});

test('the table follows its load when loads are deleted or changed', () => {
  // load 1 deleted: the table is now load 1's
  const a = MM.parseMAA(OTHER); a.loads.splice(0, 1);
  const outA = lines(MM.toMAA(a));
  assert.deepEqual(outA.filter(l => /^Sommerwire ZF/.test(l)), ZF2.concat(PLANE2).map(l => l.replace(': 2,', ': 1,')));
  assert.deepEqual(loadsOf(MM.toMAA(a)), loadsOf(OTHER).slice(1));
  // the measured load deleted: no table left in the file
  const b = MM.parseMAA(OTHER); b.loads.splice(1, 1);
  assert.ok(!MM.toMAA(b).includes('Sommerwire ZF'));
  // the load turned into something else (here a choke): saved as that, without the table
  const c = MM.parseMAA(OTHER); Object.assign(c.loads[1], { type: 3, core: 'FT240', mix: '31', stack: 1, N: 12, Cs: 3 });
  const outC = MM.toMAA(c);
  assert.ok(!outC.includes('Sommerwire ZF') && outC.includes('Sommerwire CHOKE: 2, FT240, 31, 1, 12, 3'));
  assert.equal(MM.parseMAA(outC).loads[1].type, 3);
  // …or into a plain R + jX load: saved as that, without the table
  c.loads[1].type = 1;
  assert.deepEqual(lines(MM.toMAA(c)).filter(l => /^Sommerwire ZF|^w2c/.test(l)), ['w2c,\t1,\t0,\t0']);
  // set back to a measured load before saving: like its other values, the load's table is there again (the app's type select only sets the type)
  c.loads[1].type = 4;
  assert.deepEqual(lines(MM.toMAA(c)).filter(l => /^Sommerwire ZF|^w2c/.test(l)), ['w2c,\t1,\t410,\t-45'].concat(ZF2, PLANE2));
});

test('a choke and a measured table on different loads are both kept', () => {
  const m = MM.parseMAA(MIXED);
  assert.deepEqual(m.loads.map(l => [l.pos, l.type, !!l.zf, l.core || null]), [['w3c', 1, false, null], ['w2c', 4, true, null], ['w3b', 3, false, 'FT140']]);
  assert.deepEqual(m.loads[1].zf, TABLE);
  const again = MM.toMAA(m);
  assert.deepEqual(loadsOf(again), loadsOf(MIXED));
  assert.ok(lines(again).includes('Sommerwire CHOKE: 3, FT140, 43, 1, 9, 2'));
  ZF2.forEach(l => assert.ok(lines(again).includes(l), l));
  // the file the other edition wrote: the choke line it kept as comment text is a choke here again
  const n = MM.parseMAA(MIXED2);
  assert.deepEqual(n.loads.map(l => [l.pos, l.type, !!l.zf, l.core || null]), [['w2c', 3, false, 'FT240'], ['w3c', 1, false, null], ['w3b', 4, true, null]]);
  assert.equal(n.comment, 'choke');
  // written back as it came, its lines in the order both editions write them: the table's before the choke's
  assert.equal(MM.toMAA(n), maa(['w2c,\t1,\t8836.465,\t-3585.423', 'w3c,\t1,\t22,\t0', 'w3b,\t1,\t410,\t-45'],
    ['choke'].concat(ZF2.map(l => l.replace(': 2,', ': 3,')), 'Sommerwire CHOKE: 1, FT240, 31, 2, 11, 2.5')));
});

test('the lines of a measured table come right after the LOAD lines, before BOOM and CHOKE, as the other edition writes them', () => {
  // the same order in both editions makes their files of one model the same bytes
  const m = MM.parseMAA(MIXED);
  Object.assign(m, { boom: { d: 50, mount: 'insulated', axis: 'x' }, material: 4 });
  Object.assign(m.loads[0], { type: 0, L: 1.5, C: 100, Q: 200, Qc: 500, Cp: 2 });
  m.sources[0].ratio = 4;
  const tags = lines(MM.toMAA(m)).filter(l => /^Sommerwire [A-Z]+:/.test(l)).map(l => /^Sommerwire ([A-Z]+):/.exec(l)[1]);
  assert.deepEqual(tags.filter((t, i) => t !== tags[i - 1]), ['MAT', 'SRC', 'LOAD', 'ZF', 'ZFPLANE', 'BOOM', 'CHOKE']);
});

test('an empty measured table is kept as empty', () => {
  const m = MM.parseMAA(maa(['w2c,\t1,\t0,\t0'], ['empty table', 'Sommerwire ZF: 1']));
  assert.deepEqual(m.loads[0].zf, []);
  assert.ok(lines(MM.toMAA(m)).includes('Sommerwire ZF: 1'));
});

test('measured rows are kept as written, never repaired', () => {
  const m = MM.parseMAA(maa(['w2c,\t1,\t410,\t-45'], ['Sommerwire ZF: 1, 7.2, 420, -40', 'Sommerwire ZF: 1, 7, 4OO, -50', 'Sommerwire ZF: 1, 7.1, 410', 'Sommerwire ZF: 1, 7.1, -5, 0, 9']));
  assert.deepEqual(m.loads[0].zf, [[7.2, 420, -40], [7, NaN, -50], [7.1, 410], [7.1, -5, 0, 9]]);
  assert.deepEqual(lines(MM.toMAA(m)).filter(l => /^Sommerwire ZF/.test(l)),
    ['Sommerwire ZF: 1, 7.2, 420, -40', 'Sommerwire ZF: 1, 7, NaN, -50', 'Sommerwire ZF: 1, 7.1, 410', 'Sommerwire ZF: 1, 7.1, -5, 0, 9']);
});

test('tag lines that do not fit their rows are refused, not applied to some other load', () => {
  const refused = (text, re) => assert.throws(() => MM.parseMAA(text), re);
  // a file that calls one load both a choke and a measured table (a choke made of a measured load before this change)
  refused(BOTH, /describes load 2 both as a ferrite choke \(Sommerwire CHOKE\) and as a measured Z\(f\) table \(Sommerwire ZF\)/);
  refused(maa(['w2c,\t1,\t1,\t2'], ['Sommerwire CHOKE: 1, FT240, 31, 1, 12, 3', 'Sommerwire ZFPLANE: 1, at the leads']), /describes load 1 both as a ferrite choke/);
  // a number that names no load (after a load was deleted before this change), or that is no load number at all
  refused(STALE, /Sommerwire ZF line for load 2, but it has 1 load\./);
  refused(maa(['w2c,\t1,\t1,\t2'], ['Sommerwire CHOKE: 2, FT240, 31, 1, 12, 3']), /Sommerwire CHOKE line for load 2, but it has 1 load\./);
  refused(maa(['w2c,\t1,\t1,\t2', 'w3c,\t1,\t1,\t2'], ['Sommerwire ZF: 3, 7, 1, 2']), /Sommerwire ZF line for load 3, but it has 2 loads\./);
  refused(maa([], ['Sommerwire ZF: 1, 7, 1, 2']), /Sommerwire ZF line for load 1, but it has 0 loads\./);
  for (const n of ['0', '1.5', '-1', 'x', '', '01x'])
    refused(maa(['w2c,\t1,\t1,\t2'], ['Sommerwire CHOKE: ' + n + ', FT240, 31, 1, 12, 3']), /Sommerwire CHOKE line for load "?[^,]*"?.*(not a load number|but it has 1 load)/);
  refused(maa(['w2c,\t1,\t1,\t2'], ['Sommerwire ZFPLANE: x, at the leads']), /Sommerwire ZFPLANE line for load "x", which is not a load number/);
  // a kind line on a row that is not the R + jX stand-in
  refused(maa(['w2c,\t0,\t1.5,\t100,\t200'], ['Sommerwire CHOKE: 1, FT240, 31, 1, 12, 3']), /Sommerwire CHOKE line for load 1, but load 1 is a series L\/C load/);
  refused(maa(['w2c,\t2,\t1.5,\t100,\t200'], ['Sommerwire ZF: 1, 7, 1, 2']), /Sommerwire ZF line for load 1, but load 1 is a parallel L\/C load/);
  // the same thing said twice, or a plane without a table
  refused(maa(['w2c,\t1,\t1,\t2'], ['Sommerwire CHOKE: 1, FT240, 31, 1, 12, 3', 'Sommerwire CHOKE: 1, FT140, 43, 1, 9, 2']), /2 Sommerwire CHOKE lines for load 1/);
  refused(maa(['w2c,\t1,\t1,\t2'], ['Sommerwire ZF: 1, 7, 1, 2', 'Sommerwire ZFPLANE: 1, a', 'Sommerwire ZFPLANE: 1, b']), /2 Sommerwire ZFPLANE lines for load 1/);
  refused(maa(['w2c,\t1,\t1,\t2'], ['Sommerwire ZFPLANE: 1, at the leads']), /Sommerwire ZFPLANE line for load 1 but no Sommerwire ZF rows/);
});

test('a load row with a type number the .maa format does not have is refused, not read as a series L/C load', () => {
  // A program's own number for a richer kind (3 or 4 in some edition) never belongs in a row: such a load is a type-1
  // row plus its named line. A row with another number, or none, is not guessed at.
  for (const row of ['w2c,\t3,\t1,\t2,\t3', 'w2c,\t4,\t410,\t-45', 'w2c,\t-1,\t1,\t2', 'w2c,\tx,\t1,\t2', 'w2c'])
    assert.throws(() => MM.parseMAA(maa([row], [])), /Load 1 in the \.maa file has type "[^"]*"\. A load row holds type 0 \(series L\/C\), 1 \(R \+ jX\) or 2 \(parallel L\/C\)/, row);
  // a load section with fewer rows than it declares: the next section's header is not read as a load
  assert.throws(() => MM.parseMAA(maa(['w2c,\t1,\t22,\t0'], []).replace('*** Load ***\r\n1,', '*** Load ***\r\n2,')), /The \.maa load section ends before its declared row count: it declares 2 loads and has 1\./);
  // …or a file that ends inside the load section, with or without a last line break
  for (const end of ['\r\n', ''])
    assert.throws(() => MM.parseMAA(HEAD.concat('*** Load ***', '2,\t1', 'w2c,\t1,\t22,\t0').join('\r\n') + end), /The \.maa load section ends before its declared row count/);
  // the three types of the format still read as before (also with the type written as 1.0)
  assert.deepEqual(loadsOf(maa(['w2c,\t1.0,\t22,\t0', 'w3c,\t0,\t1,\t2,\t3', 'w1c,\t2,\t1,\t2,\t3'], [])).map(l => l.type), [1, 0, 2]);
});

test('a measured table on a load of another type is refused by the solver, not solved as that type', () => {
  const m = solvable(OTHER);
  // another edition's own model has the table on its own type number, for example 3, which is a ferrite choke here
  for (const [type, name] of [[3, 'a ferrite choke'], [1, 'an R \\+ jX load'], [0, 'a series L\\/C load'], [2, 'a parallel L\\/C load \\(trap\\)'], [7, 'a load of type 7']]) {
    const x = JSON.parse(JSON.stringify(m)); x.loads[1].type = type;
    assert.throws(() => MM.solve(x, 7.1), new RegExp('Load 2 \\(w2c\\) has a measured Z\\(f\\) table but is ' + name + '\\. Here a table belongs to a measured Z\\(f\\) load \\(type 4\\)'));
  }
});

// The app's own model helper (index.html) gives the solver the table of a measured load, and nothing new otherwise.
const html = readFileSync(require.resolve('../index.html'), 'utf8');
const section = (start, end) => { const i = html.indexOf(start), j = html.indexOf(end, i); assert.ok(i >= 0 && j > i, start); return html.slice(i, j); };
const app = vm.createContext({ MM, WMStruct });
vm.runInContext(section('const NF_MODES', '\n') + section('function xfmrNumeric(x)', '/* ---------------- worker'), app);
const numeric = loads => { app.__l = loads; return JSON.parse(JSON.stringify(vm.runInContext('S.model = normalize({ name: "t", freq: 7.1, wires: [], sources: [], loads: __l, tls: [], objects: [], seg: {}, ground: { type: 0 }, material: 0, z0: 50 }); numericModel()', app).loads)); };
test('the app gives the solver the table of a measured load, and every other load its old fields', () => {
  const old = ['pos', 'type', 'L', 'C', 'Q', 'Qc', 'Cp', 'R', 'X', 'core', 'mix', 'stack', 'N', 'Cs'];
  const [plain, carried, choke, typed, rx] = numeric([{ pos: 'w3c', type: 1, R: 22, X: 0 }, MM.parseMAA(OTHER).loads[1],
    { pos: 'w2c', type: 3, core: 'FT240', mix: '31', stack: 1, N: 12, Cs: 3 }, Object.assign({}, MM.parseMAA(OTHER).loads[1], { type: 0 }),
    Object.assign({}, MM.parseMAA(OTHER).loads[1], { type: '1' })]);
  assert.deepEqual(Object.keys(plain), old);
  assert.deepEqual(Object.keys(carried), old.concat('zf'));
  assert.deepEqual([carried.type, carried.zf], [4, TABLE]);
  assert.deepEqual(Object.keys(choke), old);
  assert.deepEqual(Object.keys(typed), old, 'a table left on a load changed to another type does not reach the solver');
  assert.deepEqual(Object.keys(rx), old);
});
