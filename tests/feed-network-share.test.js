/* Measured terminations in share links and .maa files (share.js, engine.js: toMAA, parseMAA).
 * Run from the repository root:  node --test tests/
 * 1. Legacy links: every saved fixture carries the same payload bytes after a round trip, and no load gains a field.
 * 2. A measured load (type 3) round-trips with its rows and its reference-plane text exactly.
 * 3. Untrusted links: a malformed, oversized, non-passive or out-of-bounds table is refused with a ShareError that names
 *    the load and the row; nothing of the table is taken over without a check.
 * 4. .maa: MMANA has no measured table. The file carries it in Sommerwire comment lines and gives MMANA a fixed
 *    R + jX fallback; Sommerwire reads the table back exactly. Legacy files are written byte for byte as before. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const zlib = require('node:zlib');
const ROOT = path.join(__dirname, '..');
['engine.js', 'feednet.js', 'share.js'].forEach(f => require(path.join(ROOT, f)));
const { MM, SWFeed, SWShare } = globalThis;
const { ShareError, LIMITS } = SWShare;

const TABLE = [[3.5, 480, 12], [7, 400, -50], [8, 600, 50], [14, 510, -140], [30, 300, -220]];
const PLANE = 'At the two leads of the resistor, 10 mm each, VNA calibrated SOL at the fixture';
const base = loads => ({
  name: 'Terminated line', freq: 7.1,
  wires: [
    { x1: '0', y1: '0', z1: '0', x2: '13.4', y2: '0', z2: '0', r: '1', seg: '-1' }, { x1: '0', y1: '0.2', z1: '0', x2: '13.4', y2: '0.2', z2: '0', r: '1', seg: '-1' },
    { x1: '0', y1: '0', z1: '0', x2: '0', y2: '0.2', z2: '0', r: '1', seg: '2' }, { x1: '13.4', y1: '0', z1: '0', x2: '13.4', y2: '0.2', z2: '0', r: '1', seg: '2' }
  ],
  sources: [{ pos: 'w3c', phase: 0, mag: 1, ratio: 1 }], loads,
  ground: { type: 0, height: 0 }, material: 0, z0: 50
});
const measured = (zf = TABLE, extra) => Object.assign({ pos: 'w4c', type: 3, L: 0, C: 0, Q: 0, Qc: 0, Cp: 0, R: 0, X: 0, zf }, extra);
const b64 = buf => Buffer.from(buf).toString('base64url');
const raw = model => '#sw=1.j.' + b64(JSON.stringify({ app: 'sommerwire', v: 1, f: 7.1, view: {}, model }));
const refused = async (model, re) => {
  await assert.rejects(SWShare.decode(raw(model)), e => { assert.ok(e instanceof ShareError, 'ShareError, got ' + e); assert.match(e.message, re); return true; });
  assert.throws(() => SWShare.sanitize({ model, calcFreq: 7.1 }), e => e instanceof ShareError && re.test(e.message));
};
const payloadOf = hash => {
  const m = /^#sw=1\.([a-z])\.(.*)$/.exec(hash), bytes = Buffer.from(m[2], 'base64url');
  return (m[1] === 'd' ? zlib.inflateRawSync(bytes) : bytes).toString('utf8');
};

/* ---------- 1. legacy links ---------- */
test('legacy links: every saved fixture carries the same payload bytes after a round trip, and no load gains a field', async () => {
  const dir = path.join(__dirname, 'fixtures'), files = fs.readdirSync(dir).filter(f => f.endsWith('.share'));
  assert.ok(files.length >= 19);
  let loads = 0;
  for (const f of files) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8').trim(), hash = text.slice(text.indexOf('#'));
    const back = await SWShare.decode(hash);
    // the JSON the link carries, before compression: the same bytes (the compressed bytes depend on who deflated them)
    assert.equal(JSON.stringify({ app: 'sommerwire', v: 1, f: back.calcFreq, view: back.view, model: back.model }), payloadOf(hash), f);
    assert.equal(payloadOf(await SWShare.encode({ model: back.model, calcFreq: back.calcFreq, view: back.view })), payloadOf(hash), f);
    back.model.loads.forEach(l => { loads++; assert.ok(!('zf' in l) && !('plane' in l) && [0, 1, 2].includes(l.type), f); });
  }
  assert.ok(loads >= 3, 'fixtures with loads are among them: ' + loads);
});

test('a legacy load keeps its keys and their order; a stray table on it is not carried', async () => {
  const legacy = { pos: 'w4c', type: 1, L: 0, C: 0, Q: 0, Qc: 0, Cp: 0, R: 500, X: -20 };
  const a = await SWShare.encode({ model: base([legacy]), calcFreq: 7.1 });
  const b = await SWShare.encode({ model: base([Object.assign({}, legacy, { zf: TABLE, plane: PLANE })]), calcFreq: 7.1 });
  assert.equal(a, b, 'a table left on a fixed load changes nothing in the link');
  const back = (await SWShare.decode(a)).model.loads[0];
  assert.deepEqual(Object.keys(back), ['L', 'C', 'Q', 'Qc', 'Cp', 'R', 'X', 'pos', 'type']);
});

/* ---------- 2. measured loads ---------- */
test('a measured load round-trips with its rows and its reference-plane text exactly', async () => {
  const model = base([measured(TABLE, { plane: PLANE }), { pos: 'w3c', type: 1, R: 5, X: 0 }]);
  const hash = await SWShare.encode({ model, calcFreq: 7.1 });
  assert.match(hash, /^#sw=1\.d\.[A-Za-z0-9_-]+$/);
  const back = await SWShare.decode(hash), l = back.model.loads[0];
  assert.deepEqual(Object.keys(l), ['L', 'C', 'Q', 'Qc', 'Cp', 'R', 'X', 'pos', 'type', 'zf', 'plane']);
  assert.equal(l.type, 3); assert.deepEqual(l.zf, TABLE); assert.equal(l.plane, PLANE);
  assert.deepEqual(back.model.loads[1], { R: 5, X: 0, pos: 'w3c', type: 1 });
  // a second trip is the same link
  assert.equal(await SWShare.encode({ model: back.model, calcFreq: back.calcFreq, view: back.view }), hash);
  // the copy is fresh: changing the input afterwards changes nothing that was sanitized
  const src = base([measured(TABLE.map(r => r.slice()))]), clean = SWShare.sanitize({ model: src, calcFreq: 7.1 });
  src.loads[0].zf[0][1] = -1; src.loads[0].zf.push([99, 1, 1]);
  assert.deepEqual(clean.model.loads[0].zf, TABLE);
  // no plane text: no plane key (and an empty one is not carried)
  assert.ok(!('plane' in (await SWShare.decode(await SWShare.encode({ model: base([measured()]), calcFreq: 7.1 }))).model.loads[0]));
  assert.ok(!('plane' in SWShare.sanitize({ model: base([measured(TABLE, { plane: '' })]), calcFreq: 7.1 }).model.loads[0]));
});

test('the bounds of a table are the same in links and in the import module', () => {
  assert.equal(LIMITS.zfRows, SWFeed.LIMITS.rows);
  assert.equal(LIMITS.zfOhm, SWFeed.LIMITS.ohm);
  assert.equal(LIMITS.plane, SWFeed.LIMITS.plane);
  assert.equal(LIMITS.fMin, SWFeed.LIMITS.fMin); assert.equal(LIMITS.fMax, SWFeed.LIMITS.fMax);
});

test('a full table of 1001 imported rows fits in a link', async () => {
  // an analytic 500 ohm across 5 pF, as the import leaves it: six significant figures, whole hertz
  const text = 'MHz,R,X\n' + Array.from({ length: 1001 }, (_, i) => { const f = 1 + i * 0.029, b = 2 * Math.PI * f * 1e6 * 5e-12 * 500, d = 1 + b * b; return f.toFixed(3) + ',' + 500 / d + ',' + (-500 * b / d); }).join('\n');
  const { zf } = SWFeed.fromText(text);
  assert.equal(zf.length, 1001);
  const hash = await SWShare.encode({ model: base([measured(zf, { plane: PLANE })]), calcFreq: 7.1 });
  const link = 'https://koenvdh.github.io/sommerwire/' + hash;
  assert.ok(link.length <= LIMITS.link, 'link of ' + link.length + ' characters, limit ' + LIMITS.link);
  assert.deepEqual((await SWShare.decode(hash)).model.loads[0].zf, zf);
});

/* ---------- 3. untrusted links ---------- */
test('a measured load without a valid table is refused, with the load and the row named', async () => {
  await refused(base([{ pos: 'w4c', type: 3 }]), /^Load 1 \(w4c\) has no measured Z\(f\) table/);
  await refused(base([measured([])]), /^Load 1 \(w4c\) has no measured Z\(f\) table/);
  await refused(base([measured('7,500,0')]), /Load 1 measured Z\(f\) table must be a list/);
  await refused(base([measured({ length: 1, 0: [7, 500, 0] })]), /Load 1 measured Z\(f\) table must be a list/);
  await refused(base([{ pos: 'w1c', type: 0, L: 1 }, measured([[7, 500, 0], [7, 400, 0]])]), /^Load 2 \(w4c\): measured Z\(f\) table row 2: frequencies must increase/);
  await refused(base([measured([[7, 500]])]), /row 1 must be \[frequency MHz, R ohm, X ohm\], three finite numbers/);
  await refused(base([measured([[7, 500, 0, 1]])]), /row 1 must be \[frequency MHz, R ohm, X ohm\]/);
  await refused(base([measured([['7', 500, 0]])]), /row 1 must be \[frequency MHz, R ohm, X ohm\]/);
  await refused(base([measured([[7, 500, null]])]), /row 1 must be \[frequency MHz, R ohm, X ohm\]/);
  await refused(base([measured([{ 0: 7, 1: 500, 2: 0, length: 3 }])]), /row 1 must be \[frequency MHz, R ohm, X ohm\]/);
  await refused(base([measured([[7, 500, 0], [9, -0.001, 3]])]), /row 2 \(9 MHz\) has R = -0\.001 ohm.*not passive.*not repaired/);
  await refused(base([measured([[0.001, 500, 0]])]), /row 1: the frequency must be from 0\.01 to 10000 MHz/);
  await refused(base([measured([[7, 500, 0], [10001, 500, 0]])]), /row 2: the frequency must be from 0\.01 to 10000 MHz/);
  await refused(base([measured([[7, 2e9, 0]])]), /row 1: R and X must stay within 1e\+9 ohm/);
  await refused(base([measured([[7, 5, -2e9]])]), /row 1: R and X must stay within 1e\+9 ohm/);
  const many = Array.from({ length: LIMITS.zfRows + 1 }, (_, i) => [1 + i * 0.01, 50, 0]);
  await refused(base([measured(many)]), new RegExp('Load 1 measured Z\\(f\\) table: ' + (LIMITS.zfRows + 1) + ' entries, at most ' + LIMITS.zfRows + ' in a link'));
  assert.equal(SWShare.sanitize({ model: base([measured(many.slice(1))]), calcFreq: 7.1 }).model.loads[0].zf.length, LIMITS.zfRows);
  await refused(base([measured(TABLE, { plane: 'x'.repeat(LIMITS.plane + 1) })]), /Load 1 reference plane is longer than 200 characters/);
  await refused(base([measured(TABLE, { plane: 7 })]), /Load 1 reference plane must be text/);
  // [system lane] type 4 is the ferrite choke now: a table on it is refused as belonging to type 3; an unknown type still is
  await refused(base([{ pos: 'w4c', type: 4, zf: TABLE }]), /^Load 1 \(w4c\) is type 4, a ferrite choke: a measured Z\(f\) table \(zf, plane\) belongs to load type 3/);
  await refused(base([{ pos: 'w4c', type: 5, zf: TABLE }]), /Load 1 type has an unsupported value/);
  // a non-finite number cannot be written in JSON; given directly it is refused as well
  assert.throws(() => SWShare.sanitize({ model: base([measured([[7, Infinity, 0]])]), calcFreq: 7.1 }), e => e instanceof ShareError && /three finite numbers/.test(e.message));
  assert.throws(() => SWShare.sanitize({ model: base([measured([[7, 5, NaN]])]), calcFreq: 7.1 }), e => e instanceof ShareError && /three finite numbers/.test(e.message));
});

test('a link whose calculation frequency is outside the table still opens: the solver says so when it is asked', async () => {
  const hash = await SWShare.encode({ model: base([measured()]), calcFreq: 50 });
  const back = await SWShare.decode(hash);
  assert.equal(back.calcFreq, 50);
  assert.deepEqual(SWFeed.gaps(back.model.loads, [back.calcFreq]), [{ load: 0, pos: 'w4c', f: 50, range: [3.5, 30] }]);
});

/* ---------- 4. .maa files ---------- */
const maaModel = loads => ({ name: 'Terminated line', freq: 7.1, comment: 'kept',
  wires: [{ x1: 0, y1: 0, z1: 0, x2: 13.4, y2: 0, z2: 0, r: 0.001, seg: -1 }, { x1: 0, y1: 0.2, z1: 0, x2: 13.4, y2: 0.2, z2: 0, r: 0.001, seg: -1 },
    { x1: 0, y1: 0, z1: 0, x2: 0, y2: 0.2, z2: 0, r: 0.001, seg: 2 }, { x1: 13.4, y1: 0, z1: 0, x2: 13.4, y2: 0.2, z2: 0, r: 0.001, seg: 2 }],
  sources: [{ pos: 'w3c', phase: 0, mag: 1, ratio: 1 }], loads, tls: [], objects: [],
  seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 }, ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50 });

test('.maa: legacy loads are written byte for byte as before measured tables existed', () => {
  // the text the untouched engine wrote for this model (series L/C with extras, fixed R + jX, trap)
  const before = 'Legacy loads\r\n*\r\n7.100\r\n***Wires***\r\n2\r\n0,\t-10,\t12,\t0,\t10,\t12,\t1.000e-3,\t-1\r\n0,\t10,\t12,\t0,\t10,\t2,\t1.000e-3,\t-1\r\n*** Source ***\r\n1,\t1\r\nw1c,\t0.0,\t1.0\r\n*** Load ***\r\n3,\t1\r\nw1b,\t0,\t3.3,\t47,\t200\r\nw2c,\t1,\t500,\t-20.5\r\nw2e,\t2,\t8.2,\t61,\t250\r\n*** Segmentation ***\r\n400,\t40,\t2,\t1\r\n*** G/H/M/R/AzEl/X ***\r\n2,\t0.00,\t1,\t50.0,\t120,\t60,\t0\r\n### Comment ###\r\nkept\r\nSommerwire SRC: 1, 4\r\nSommerwire LOAD: 1, 1000, 0.5\r\n';
  const m = { name: 'Legacy loads', freq: 7.1, comment: 'kept',
    wires: [{ x1: 0, y1: -10, z1: 12, x2: 0, y2: 10, z2: 12, r: 0.001, seg: -1 }, { x1: 0, y1: 10, z1: 12, x2: 0, y2: 10, z2: 2, r: 0.001, seg: -1 }],
    sources: [{ pos: 'w1c', phase: 0, mag: 1, ratio: 4 }],
    loads: [{ pos: 'w1b', type: 0, L: 3.3, C: 47, Q: 200, Qc: 1000, Cp: 0.5, R: 0, X: 0 }, { pos: 'w2c', type: 1, L: 0, C: 0, Q: 0, Qc: 0, Cp: 0, R: 500, X: -20.5 }, { pos: 'w2e', type: 2, L: 8.2, C: 61, Q: 250, Qc: 0, Cp: 0, R: 0, X: 0 }],
    tls: [], objects: [], seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 }, ground: { type: 2, height: 0, eps: 13, sigma: 0.005 }, material: 1, z0: 50 };
  assert.equal(MM.toMAA(m), before);
  // a table left on a load of another type is not written
  m.loads[1].zf = TABLE; m.loads[1].plane = PLANE;
  assert.equal(MM.toMAA(m), before);
  // and the bundled files are read as before: no load of them becomes a measured one
  for (const f of fs.readdirSync(path.join(ROOT, 'models')).filter(f => f.endsWith('.maa'))) MM.parseMAA(fs.readFileSync(path.join(ROOT, 'models', f), 'utf8')).loads.forEach(l => assert.ok(l.type !== 3 && !('zf' in l), f));
});

test('.maa: a measured table goes into Sommerwire comment lines, with a fixed R + jX at the design frequency for MMANA', () => {
  const text = MM.toMAA(maaModel([measured(TABLE, { plane: PLANE }), { pos: 'w3c', type: 1, R: 5, X: 0 }]));
  const lines = text.split('\r\n');
  // MMANA has no measured table: it gets the table's value at the design frequency (7.1 MHz, between the 7 and 8 MHz rows)
  const [R, X] = MM.measuredZ({ zf: TABLE }, 7.1, 0);
  assert.ok(Math.abs(R - 420) < 1e-9 && Math.abs(X + 40) < 1e-9, 'straight lines between the rows: ' + R + ' ' + X);   // written to nine figures
  assert.deepEqual(lines.slice(lines.indexOf('*** Load ***'), lines.indexOf('*** Load ***') + 4), ['*** Load ***', '2,\t1', 'w4c,\t1,\t420,\t-40', 'w3c,\t1,\t5,\t0']);
  assert.deepEqual(lines.filter(l => l.startsWith('Sommerwire ZF')), [
    'Sommerwire ZF: 1, 3.5, 480, 12', 'Sommerwire ZF: 1, 7, 400, -50', 'Sommerwire ZF: 1, 8, 600, 50', 'Sommerwire ZF: 1, 14, 510, -140', 'Sommerwire ZF: 1, 30, 300, -220',
    'Sommerwire ZFPLANE: 1, ' + PLANE]);
  // Sommerwire reads the table back exactly; the comment stays the comment
  const back = MM.parseMAA(text);
  assert.equal(back.comment, 'kept');
  assert.deepEqual(back.loads[0], { pos: 'w4c', type: 3, R: 0, X: 0, zf: TABLE, plane: PLANE });
  assert.deepEqual(back.loads[1], { pos: 'w3c', type: 1, R: 5, X: 0 });
  assert.equal(MM.toMAA(Object.assign(maaModel(back.loads), { comment: back.comment })), text, 'a second save is the same file');
  // and it solves as the model that was saved
  const solve = loads => { const r = MM.solve(maaModel(loads), 7.1); return [r.sources[0].R, r.sources[0].X]; };
  assert.deepEqual(solve(back.loads), solve([measured(TABLE), { pos: 'w3c', type: 1, R: 5, X: 0 }]));
});

test('.maa: every digit of a table survives, a plane text with commas too, and 1001 rows', () => {
  const zf = Array.from({ length: 1001 }, (_, i) => [+(1 + i * 0.029).toFixed(3), 499.123456 / (1 + i * 1e-3), i ? -1.23456e-4 * i : 0]);
  const plane = 'Choke on 1 m RG-58, measured at the two shield ends, fixture: 2 x SMA, de-embedded; date 2026-11-29';
  const back = MM.parseMAA(MM.toMAA(maaModel([{ pos: 'w1c', type: 0, L: 1, C: 0, Q: 100 }, measured(zf, { plane })])));
  assert.deepEqual(back.loads[1].zf, zf);
  assert.equal(back.loads[1].plane, plane);
  assert.equal(back.loads[0].type, 0);
  // a plane text is one line in the file
  assert.equal(MM.parseMAA(MM.toMAA(maaModel([measured(TABLE, { plane: 'two\r\nlines' })]))).loads[0].plane, 'two lines');
});

test('.maa: the MMANA fallback outside the table is the nearest end row, and an unusable table is kept as it is', () => {
  const row = text => text.split('\r\n')[text.split('\r\n').indexOf('*** Load ***') + 2];
  assert.equal(row(MM.toMAA(Object.assign(maaModel([measured()]), { freq: 1.8 }))), 'w4c,\t1,\t480,\t12');
  assert.equal(row(MM.toMAA(Object.assign(maaModel([measured()]), { freq: 50 }))), 'w4c,\t1,\t300,\t-220');
  // no table yet: the file says so and the load comes back as a measured load without rows (the solver then refuses it by name)
  const empty = MM.toMAA(maaModel([{ pos: 'w4c', type: 3 }]));
  assert.equal(row(empty), 'w4c,\t1,\t0,\t0');
  assert.ok(empty.includes('Sommerwire ZF: 1\r\n'));
  const back = MM.parseMAA(empty);
  assert.deepEqual(back.loads[0], { pos: 'w4c', type: 3, R: 0, X: 0, zf: [] });
  assert.throws(() => MM.solve(maaModel(back.loads), 7.1), /Load 1 \(w4c\) has no measured Z\(f\) table/);
  // a damaged row is not repaired on reading: it stays in the table and the solver refuses it with its row number
  const bad = MM.parseMAA(MM.toMAA(maaModel([measured()])).replace('Sommerwire ZF: 1, 8, 600, 50', 'Sommerwire ZF: 1, 8, , 50'));
  assert.equal(bad.loads[0].zf.length, 5);
  assert.throws(() => MM.solve(maaModel(bad.loads), 7.1), /Load 1 \(w4c\): measured Z\(f\) table row 3 must be \[frequency MHz, R ohm, X ohm\], three finite numbers/);
  const neg = MM.parseMAA(MM.toMAA(maaModel([measured()])).replace('Sommerwire ZF: 1, 8, 600, 50', 'Sommerwire ZF: 1, 8, -600, 50'));
  assert.throws(() => MM.solve(maaModel(neg.loads), 7.1), /row 3 \(8 MHz\) has R = -600 ohm.*not passive/);
  // rows for a load the file does not have: the file is inconsistent, and measured data is not dropped silently
  assert.throws(() => MM.parseMAA(MM.toMAA(maaModel([measured()])).replace(/Sommerwire ZF: 1,/g, 'Sommerwire ZF: 4,')), /measured Z\(f\) rows for load 4.*has 1 load/);
});
