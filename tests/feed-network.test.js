/* Measured one-port termination: load type 3, a frequency-dependent complex series impedance (engine.js).
 * Run from the repository root:  node --test tests/
 * 1. Legacy: every example with a load (series L/C, trap, fixed R + jX) solves to the same doubles as before load
 *    type 3 existed, and a legacy load on a free wire end stays silent.
 * 2. At one of its own frequencies a measured table solves exactly like the fixed R + jX it holds there; between
 *    rows R and X follow straight lines; a one-port series element has no orientation.
 * 3. Outside the table nothing is extrapolated: the solve is refused and says which load, which range and which
 *    frequency. Only rounding at the two end rows is forgiven, and it uses the end row as it is.
 * 4. Malformed and non-passive tables are refused, never repaired.
 * 5. A measured table that cannot carry current (free wire end, or no such wire) is reported, not dropped silently.
 * 6. The app's own model helpers (index.html: numericModel, maaFile, modelFromMAA), which the MCP server uses too: a
 *    measured load reaches the solver with its table and nothing else new, and survives Save .maa and Open. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const ROOT = path.join(__dirname, '..');
['engine.js', 'hexgen.js', 'structgen.js', 'efhwgen.js'].forEach(f => require(path.join(ROOT, f)));
const { MM, WMStruct } = globalThis;
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
function section(start, end) {
  const i = html.indexOf(start), j = html.indexOf(end, i);
  assert.ok(i >= 0 && j > i, 'section ' + start);
  return html.slice(i, j);
}
const plain = v => JSON.parse(JSON.stringify(v));
const app = vm.createContext({ MM, WMStruct, hexbeamFromTable: globalThis.hexbeamFromTable, rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL, rfGuruEfoc29: globalThis.rfGuruEfoc29, clone: o => JSON.parse(JSON.stringify(o)), $: () => ({ appendChild() {} }), document: { createElement: () => ({}) } });
vm.runInContext(section('const NF_MODES', '/* ---------------- worker') + section('// G3TXQ dimension table', "$('#exampleSel').onchange") + section('function maaFile()', 'function downloadMaa'), app);
const EXAMPLES = vm.runInContext('EXAMPLES', app);
const build = ex => plain(vm.runInContext('(ex => ex.build === "hextable" ? hexTableModel(ex.centre, ex.tuned) : ex.maa ? modelFromMAA(ex.maa) : clone(ex))', app)(ex));
const numeric = m => { app.__m = JSON.parse(JSON.stringify(m)); return plain(vm.runInContext('S.model = normalize(__m); numericModel()', app)); };

// The balanced terminated line of the accuracy study: two 13.4 m wires 0.2 m apart joined by 0.2 m jumpers, the source
// at the centre of the near jumper and the termination at the centre of the far one. Free space, lossless, metres.
const line = load => ({
  wires: [
    { x1: 0, y1: 0, z1: 0, x2: 13.4, y2: 0, z2: 0, r: 0.001, seg: -1 },
    { x1: 0, y1: 0.2, z1: 0, x2: 13.4, y2: 0.2, z2: 0, r: 0.001, seg: -1 },
    { x1: 0, y1: 0, z1: 0, x2: 0, y2: 0.2, z2: 0, r: 0.001, seg: 2 },
    { x1: 13.4, y1: 0, z1: 0, x2: 13.4, y2: 0.2, z2: 0, r: 0.001, seg: 2 }
  ],
  sources: [{ pos: 'w3c', phase: 0, mag: 1, ratio: 1 }],
  loads: load ? [load] : [],
  ground: { type: 0, height: 0 }, material: 0, z0: 50
});
const fixed = (R, X, pos = 'w4c') => ({ pos, type: 1, L: 0, C: 0, Q: 0, Qc: 0, Cp: 0, R, X });
const measured = (zf, pos = 'w4c') => ({ pos, type: 3, zf });
// every double the solve returns for the feed and the currents
const digest = r => ({ N: r.N, R: r.sources[0].R, X: r.sources[0].X, Pin: r.Pin, re: Array.from(r.halfRe), im: Array.from(r.halfIm), warnings: r.warnings.slice() });
const TABLE = [[3.5, 480, 12], [7, 400, -50], [8, 600, 50], [14, 510, -140], [30, 300, -220]];

/* ---------- 1. legacy ---------- */
// Exact doubles from engine.js before load type 3 existed (design frequency, first source), for every example that has a load.
const LEGACY = [
  ['Coil-loaded short dipole, 40 m', 7.1, [0, 0], 33, 54.88802814847347, 51.656584507009924, 0.004830758481874699],
  ['Trap dipole, 80 + 40 m (W3DZZ type)', 3.7, [2, 2], 45, 50.74637262822415, -4.177287222284126, 0.009786606141473222],
  ['Inverted-L, 160 m, elevated radials', 1.84, [0], 96, 48.938494288157266, 0.13470353787193545, 0.010216828677601503],
  ['4-square vertical array, 40 m', 7.1, [1, 1, 1, 1], 68, 48.70041006551952, -19.677782493101486, 0.2891767372216756],
  ['Magnetic loop, 20 m, 1.1 m diameter', 14.1, [0], 96, 55.4808536845853, 3.1820231382734305, 0.008982570477714969],
  ['Trap vertical, 40 + 20 m, elevated radials', 7.1, [2], 137, 50.64668532559497, -2.3316605186898993, 0.009851434500334481],
  ['Beverage receive antenna, 150 m', 1.83, [1], 55, 53.90811704790748, -5.736590759962953, 0.001019020740693805],
  ['EFHW-8010 end-fed half-wave, 80–10 m, inverted V', 30, [0, 0], 393, 17.673564625276953, 5.763349964287199, 0.0005218680084107286],
  ['RF.Guru TermiLoop far end terminated, allband, flat top loop', 7.1, [1], 62, 52.72555904412462, 2.7216923181996213, 0.0023644662974182636],
  ['RF.Guru TermiLoop cold side terminated, allband, flat top loop', 7.1, [1], 59, 218.8074731769646, -36.82659485580022, 0.0005555417104581287]
];
test('legacy loads: examples with series L/C, trap and fixed R + jX loads solve to the same doubles as before measured terminations existed', () => {
  assert.deepEqual([...new Set(LEGACY.flatMap(p => p[2]))].sort(), [0, 1, 2], 'the pins cover every legacy load type');
  for (const [name, f, types, N, R, X, Pin] of LEGACY) {
    const ex = EXAMPLES.find(e => e.name === name);
    assert.ok(ex, 'example ' + name);
    const m = build(ex), num = numeric(m);
    assert.equal(+m.freq, f, name);
    assert.deepEqual(num.loads.map(l => l.type), types, name);
    // the solver input of a legacy load keeps exactly its legacy keys: nothing of load type 3 leaks into it
    num.loads.forEach(l => assert.deepEqual(Object.keys(l), ['pos', 'type', 'L', 'C', 'Q', 'Qc', 'Cp', 'R', 'X'], name));
    const r = MM.solve(num, f);
    assert.deepEqual([r.N, r.sources[0].R, r.sources[0].X, r.Pin], [N, R, X, Pin], name);
  }
});

// the line with a 3 m stub (w5) hanging from the feed corner: w5e is a free wire end
const stubbed = load => { const m = line(load); m.wires.push({ x1: 0, y1: 0, z1: 0, x2: 0, y2: -3, z2: 0, r: 0.001, seg: -1 }); return m; };
test('legacy loads: a fixed R + jX on a free wire end still has no effect and raises no warning', () => {
  const open = MM.solve(stubbed(null), 7.1), ended = MM.solve(stubbed(fixed(1000, 0, 'w5e')), 7.1);
  assert.deepEqual(digest(ended), digest(open));
  assert.deepEqual(ended.warnings, []);
});

/* ---------- 2. the table is the load ---------- */
test('at a row frequency a measured table solves exactly like the fixed R + jX of that row', () => {
  for (const [f, R, X] of TABLE) {
    assert.deepEqual(digest(MM.solve(line(measured(TABLE)), f)), digest(MM.solve(line(fixed(R, X)), f)), f + ' MHz');
  }
});

test('between rows R and X follow straight lines in frequency', () => {
  // a quarter and three quarters of the way from 7 to 8 MHz, and the middle of 14 to 30 MHz
  for (const [f, R, X] of [[7.25, 450, -25], [7.75, 550, 25], [22, 405, -180]]) {
    assert.deepEqual(MM.measuredZ(measured(TABLE), f), [R, X], f + ' MHz');
    assert.deepEqual(digest(MM.solve(line(measured(TABLE)), f)), digest(MM.solve(line(fixed(R, X)), f)), f + ' MHz');
  }
  // an interpolated value never leaves the interval of its two rows, so two passive rows stay passive in between
  for (let f = 3.5; f <= 30; f += 0.137) {
    const [R, X] = MM.measuredZ(measured(TABLE), f), k = TABLE.findIndex(r => r[0] > f), a = TABLE[k - 1] || TABLE[TABLE.length - 1], b = TABLE[k] || a;
    assert.ok(R >= Math.min(a[1], b[1]) - 1e-9 && R <= Math.max(a[1], b[1]) + 1e-9, 'R at ' + f);
    assert.ok(X >= Math.min(a[2], b[2]) - 1e-9 && X <= Math.max(a[2], b[2]) + 1e-9, 'X at ' + f);
  }
});

test('a one-port series element has no orientation: reversing its wire changes nothing at the feed', () => {
  const a = line(measured(TABLE)), b = line(measured(TABLE));
  const w = b.wires[3]; [w.y1, w.y2] = [w.y2, w.y1];
  const ra = MM.solve(a, 14.2), rb = MM.solve(b, 14.2);
  assert.ok(Math.abs(ra.sources[0].R - rb.sources[0].R) < 1e-9 * Math.abs(ra.sources[0].R));
  assert.ok(Math.abs(ra.sources[0].X - rb.sources[0].X) < 1e-9 * Math.abs(ra.sources[0].R));
});

test('a single measured row is a spot value: it serves its own frequency and no other', () => {
  const spot = measured([[7.1, 500, -3]]);
  assert.deepEqual(MM.measuredZ(spot, 7.1), [500, -3]);
  assert.deepEqual(digest(MM.solve(line(spot), 7.1)), digest(MM.solve(line(fixed(500, -3)), 7.1)));
  assert.throws(() => MM.solve(line(spot), 7.15), /Load 1 \(w4c\).*covers 7\.1 MHz only.*7\.15 MHz.*not extrapolated/);
});

/* ---------- 3. no extrapolation ---------- */
test('outside the table the solve is refused: which load, which range, which frequency', () => {
  const m = line(measured(TABLE));
  assert.throws(() => MM.solve(m, 3.4), /Load 1 \(w4c\).*covers 3\.5 to 30 MHz.*3\.4 MHz is outside it.*not extrapolated/);
  assert.throws(() => MM.solve(m, 50.15), /Load 1 \(w4c\).*covers 3\.5 to 30 MHz.*50\.15 MHz is outside it.*not extrapolated/);
  // a computed frequency is named to the hertz, not as a raw double (3.52 × 0.98 is 3.4495999999999998)
  assert.throws(() => MM.solve(m, 3.52 * 0.98), /; 3\.4496 MHz is outside it\./);
  assert.throws(() => MM.analyze(m, 1.85), /not extrapolated/);
  // the second load is named as the second
  const two = line(fixed(10, 0, 'w1c')); two.loads.push(measured(TABLE));
  assert.throws(() => MM.solve(two, 60), /Load 2 \(w4c\)/);
});

test('only rounding at the end rows is forgiven, and it uses the end row unchanged', () => {
  const m = measured(TABLE);
  assert.deepEqual(MM.measuredZ(m, 30 * (1 + 1e-12)), [300, -220]);
  assert.deepEqual(MM.measuredZ(m, 3.5 * (1 - 1e-12)), [480, 12]);
  assert.throws(() => MM.measuredZ(m, 30.0001), /outside/);
  assert.throws(() => MM.measuredZ(m, 3.4999), /outside/);
});

/* ---------- 4. malformed and non-passive tables ---------- */
test('malformed tables are refused with the row that is wrong', () => {
  const bad = (zf, re) => {
    assert.throws(() => MM.measuredZ(measured(zf), 7.1), re);
    assert.throws(() => MM.solve(line(measured(zf)), 7.1), re);
  };
  bad(undefined, /Load 1 \(w4c\).*no measured Z\(f\) table/);
  bad([], /no measured Z\(f\) table/);
  bad('7.1,500,0', /no measured Z\(f\) table/);
  bad({ 0: [7.1, 500, 0], length: 1 }, /no measured Z\(f\) table/);
  bad([[7.1, 500]], /row 1 must be \[frequency MHz, R ohm, X ohm\]/);
  bad([[7.1, 500, 0, 1]], /row 1 must be \[frequency MHz, R ohm, X ohm\]/);
  bad([7.1, 500, 0], /row 1 must be \[frequency MHz, R ohm, X ohm\]/);
  bad([[7, 500, 0], [7.2, '500', 0]], /row 2 must be \[frequency MHz, R ohm, X ohm\]/);
  bad([[7, 500, 0], [7.2, NaN, 0]], /row 2 must be \[frequency MHz, R ohm, X ohm\]/);
  bad([[7, 500, 0], [7.2, 500, Infinity]], /row 2 must be \[frequency MHz, R ohm, X ohm\]/);
  bad([[0, 500, 0], [7.2, 500, 0]], /row 1: the frequency must be above 0 MHz/);
  bad([[-7, 500, 0], [7.2, 500, 0]], /row 1: the frequency must be above 0 MHz/);
  bad([[7, 500, 0], [7, 500, 0]], /row 2: frequencies must increase \(7 MHz after 7 MHz\)/);
  bad([[7.2, 500, 0], [7, 500, 0]], /row 2: frequencies must increase \(7 MHz after 7\.2 MHz\)/);
});

test('a non-passive row is refused, not repaired: negative resistance anywhere in the table stops the solve', () => {
  const zf = [[3.5, 480, 12], [7, 400, -50], [14, -0.001, 30], [30, 300, -220]];
  // even when the frequency asked for lies between two passive rows
  assert.throws(() => MM.measuredZ(measured(zf), 5), /Load 1 \(w4c\).*row 3 \(14 MHz\) has R = -0\.001 ohm.*not passive.*not repaired/);
  assert.throws(() => MM.solve(line(measured(zf)), 5), /not passive/);
  // R = 0 is passive: a lossless reactance is accepted
  assert.deepEqual(MM.measuredZ(measured([[7, 0, 250], [8, 0, 300]]), 7.5), [0, 275]);
});

test('a frequency the table does not cover is refused before the matrix is built', () => {
  // a line fine enough that filling and factoring the matrix takes time
  const fine = load => { const m = line(load); m.wires[0].seg = m.wires[1].seg = 220; return m; };
  const t0 = process.hrtime.bigint();
  const N = MM.solve(fine(measured(TABLE)), 7.1).N;
  const full = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.ok(N > 400, 'a matrix worth avoiding: ' + N + ' unknowns');
  let refused = Infinity;
  for (let k = 0; k < 3; k++) {
    const t1 = process.hrtime.bigint();
    assert.throws(() => MM.solve(fine(measured(TABLE)), 50), /50 MHz is outside it/);
    refused = Math.min(refused, Number(process.hrtime.bigint() - t1) / 1e6);
  }
  assert.ok(refused < full / 4, 'refusing took ' + refused.toFixed(1) + ' ms, the solve ' + full.toFixed(1) + ' ms');
});

/* ---------- 5. a table that cannot carry current ---------- */
test('a measured table on a free wire end, or on a wire that does not exist, is reported', () => {
  const open = MM.solve(stubbed(null), 7.1), r = MM.solve(stubbed(measured(TABLE, 'w5e')), 7.1);
  assert.equal(r.sources[0].R, open.sources[0].R); assert.equal(r.sources[0].X, open.sources[0].X);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0], /Load 1 \(w5e\).*measured Z\(f\) table.*free wire end.*no current.*no effect/);

  const gone = line(measured(TABLE, 'w9c')), rg = MM.solve(gone, 7.1);
  assert.equal(rg.warnings.length, 1);
  assert.match(rg.warnings[0], /Load 1 \(w9c\).*measured Z\(f\) table.*not a position on a wire of this model.*left out/);
  // the table is still checked: a broken table is refused wherever the load sits
  gone.loads[0].zf = [[7, -1, 0]];
  assert.throws(() => MM.solve(gone, 7), /not passive/);
});

/* ---------- 6. the app's own model helpers ---------- */
const edited = load => ({ name: 'Terminated line', freq: 7.1, comment: '',
  wires: [['0', '0', '13.4', '0', '-1'], ['0', '0.2', '13.4', '0.2', '-1'], ['0', '0', '0', '0.2', '2'], ['13.4', '0', '13.4', '0.2', '2']].map(([x1, y1, x2, y2, seg]) => ({ x1, y1, z1: '0', x2, y2, z2: '0', r: '1', seg })),
  sources: [{ pos: 'w3c', phase: 0, mag: 1, ratio: 1 }], loads: [load], tls: [], ground: { type: 0, height: 0 }, material: 0, z0: 50 });
test('the app gives the solver a measured load with its table, and every other load exactly its old fields', () => {
  const tab = { pos: 'w4c', type: 3, L: 1, C: 0, Q: 0, R: 0, X: 0, zf: TABLE, plane: 'at the leads' };
  const num = numeric(edited(tab));
  assert.deepEqual(Object.keys(num.loads[0]), ['pos', 'type', 'L', 'C', 'Q', 'Qc', 'Cp', 'R', 'X', 'zf']);
  assert.deepEqual(num.loads[0].zf, TABLE);
  assert.deepEqual(digest(MM.solve(num, 7.1)), digest(MM.solve(line(measured(TABLE)), 7.1)), 'the page solves what the engine solves');
  // a table left on a load of another type does not reach the solver
  const stray = numeric(edited({ pos: 'w4c', type: 1, R: 420, X: -40, zf: TABLE, plane: 'x' }));
  assert.deepEqual(Object.keys(stray.loads[0]), ['pos', 'type', 'L', 'C', 'Q', 'Qc', 'Cp', 'R', 'X']);
  // the type as a table cell holds it after an edit (text) is still the measured type
  assert.deepEqual(numeric(edited(Object.assign({}, tab, { type: '3' }))).loads[0].zf, TABLE);
});

test('Save .maa and Open keep a measured load: the same solver input comes back', () => {
  // (the L, C, R and X cells of a measured load are not used by the solver and are not saved: they are 0 here)
  const m = edited({ pos: 'w4c', type: 3, L: 0, C: 0, Q: 0, R: 0, X: 0, zf: TABLE, plane: 'at the leads' });
  app.__m = JSON.parse(JSON.stringify(m));
  const file = plain(vm.runInContext('S.model = normalize(__m); maaFile()', app));
  assert.equal(file.name, 'Terminated line.maa');
  assert.ok(file.text.includes('w4c,\t1,\t420,\t-40\r\n'), 'MMANA gets the value at the design frequency');
  assert.ok(file.text.includes('Sommerwire ZF: 1, 7, 400, -50\r\n') && file.text.includes('Sommerwire ZFPLANE: 1, at the leads\r\n'));
  const back = plain(vm.runInContext('modelFromMAA', app)(file.text));
  assert.equal(back.loads[0].type, 3); assert.deepEqual(back.loads[0].zf, TABLE); assert.equal(back.loads[0].plane, 'at the leads');
  assert.deepEqual(numeric(back).loads, numeric(m).loads);
  assert.deepEqual(digest(MM.solve(numeric(back), 7.1)), digest(MM.solve(numeric(m), 7.1)));
});
