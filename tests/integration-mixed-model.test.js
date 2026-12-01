/* The accuracy features in one model (integration of the junction rule, measured Z(f) loads and the power account).
 * Run from the repository root:  node --test tests/
 *
 * Each feature has its own tests. These hold what only the combination can get wrong:
 * 1. One solve: junctions at wire ends only, a measured load read from its table at the frequency of that solve, and
 *    a power account that gives that load the loss of the same solve, 1/2 R(f) |I|^2, next to a fixed resistor.
 * 2. The junction rule decides whether a measured load carries current at all; the solver, the junction report and
 *    the power account say the same thing about it.
 * 3. Share links and .maa files carry the rule and the table together, exactly, within the bounds of each.
 * 4. A model that uses none of it is what it was: no new field in its solver input, link or file. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const A = require('./fixtures/integration-app');
const { MM, SWTopology: T, SWShare, SWFeed } = A;

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ': got ' + a + ', expected ' + b + ' ± ' + tol);
const W = (x1, y1, z1, x2, y2, z2, seg) => ({ x1: String(x1), y1: String(y1), z1: String(z1), x2: String(x2), y2: String(y2), z2: String(z2), r: '1', seg: String(seg) });
// R rises and X crosses zero across the table, so a solve at another frequency has another load
const ZF = [[13.9, 4, -160], [14.0, 5, -110], [14.1, 6, -55], [14.2, 8, 10], [14.3, 11, 70], [14.4, 15, 140]];
const PLANE = 'At the two leads, SOL at the fixture';
const FIXED = { pos: 'w1c', type: 1, L: 0, C: 0, Q: 0, R: 12, X: 0 };
const TABLE = extra => Object.assign({ pos: 'w2c', type: 3, L: 0, C: 0, Q: 0, R: 0, X: 0, zf: ZF.map(r => r.slice()), plane: PLANE }, extra);
/* A dipole of two wires fed where they meet, with a fixed resistor in one arm and a measured part in the other, and
 * a stub (w3) whose begin rests on a mesh node inside w2: joined by the default rule, open with wire ends only.
 * Free space and lossless wire, so the account has nothing but the two loads and the far field. */
const MIXED = extra => Object.assign({ name: 'Mixed', freq: 14.175, comment: '', wires: [W(-5.1, 0, 10, 0, 0, 10, 10), W(0, 0, 10, 5.1, 0, 10, 10), W(1.02, 0, 10, 1.02, 0, 8, 6)],
  sources: [{ pos: 'w1e', phase: 0, mag: 1 }], loads: [FIXED, TABLE()], tls: [], ground: { type: 0, height: 0 }, material: 0, z0: 50, junctions: 'explicit' }, extra);
const i2 = (res, pos) => { const h = MM.locate(res.mesh, pos).half; return res.halfRe[h] * res.halfRe[h] + res.halfIm[h] * res.halfIm[h]; };

/* ---------- 1. one solve ---------- */
test('one solve: wires joined at wire ends only, the table at that frequency, and the loss of that same solve on the table load', () => {
  const num = A.numeric(MIXED());
  assert.equal(num.junctions, 'explicit');
  assert.deepEqual(num.loads[1].zf, ZF, 'the solver input carries the table');
  assert.equal(num.loads[1].type, 3);
  assert.ok(!('zf' in num.loads[0]), 'and only the measured load has one');

  // the junction rule is in force in the very solve that reads the table
  const explicit = T.analyze(num, 14.175), legacyNum = A.numeric(MIXED({ junctions: undefined })), legacy = T.analyze(legacyNum, 14.175);
  assert.equal(explicit.mode, 'explicit');
  assert.ok(explicit.canonical.includes('\nN|w3b|1|O'), 'the stub is open: ' + explicit.canonical);
  assert.ok(legacy.canonical.includes('\nN|w2*+w3b|3'), 'and joined by the mesh without the rule: ' + legacy.canonical);
  const ze = MM.solve(num, 14.175).sources[0], zl = MM.solve(legacyNum, 14.175).sources[0];
  assert.ok(Math.hypot(ze.R - zl.R, ze.X - zl.X) > 5, 'two different antennas: ' + [ze.R, ze.X, zl.R, zl.X].map(v => v.toFixed(2)).join(' '));

  const shares = [];
  for (const [f, R] of [[14.05, 5.5], [14.175, 7.5], [14.35, 13]]) {
    const { res, out } = A.result(num, f), p = out.power;
    const z = MM.measuredZ(num.loads[1], f, 1);
    near(z[0], R, 1e-9, 'the table at ' + f + ' MHz');
    assert.equal(p.passive, true);
    assert.deepEqual(p.loads.items.map(l => [l.index, l.pos, l.connected]), [[0, 'w1c', true], [1, 'w2c', true]], 'each load under its own number');
    // the loss of each load is its resistance in this solve times the current of this solve through its gap
    near(p.loads.items[0].power / (0.5 * 12 * i2(res, 'w1c')), 1, 1e-12, 'fixed resistor at ' + f);
    near(p.loads.items[1].power / (0.5 * R * i2(res, 'w2c')), 1, 1e-12, 'measured load at ' + f);
    // and the far field, an independent path, confirms the split: loads + radiated = accepted
    assert.equal(p.remainder.kind, 'unresolved');
    near(p.loads.share + p.radiated.share, 1, 0.005, 'closure at ' + f);
    assert.deepEqual(p.flags, [], 'nothing flagged at ' + f);
    assert.equal(p.conductor.power, 0); assert.equal(p.insulation.power, 0);
    shares.push(p.loads.items[1].share);
  }
  assert.ok(shares[2] > 2 * shares[0], 'the share of the measured load follows its table: ' + shares.map(s => (100 * s).toFixed(2) + ' %').join(', '));

  // not the design-frequency value carried along: the same part frozen at 14.175 MHz loses less at 14.35 MHz
  const z0 = MM.measuredZ(num.loads[1], 14.175, 1), frozen = Object.assign({}, num, { loads: [num.loads[0], { pos: 'w2c', type: 1, L: 0, C: 0, Q: 0, Qc: 0, Cp: 0, R: z0[0], X: z0[1] }] });
  const atDesign = [A.result(num, 14.175).out.power, A.result(frozen, 14.175).out.power];
  near(atDesign[0].loads.items[1].power / atDesign[1].loads.items[1].power, 1, 1e-12, 'at the design frequency the two are the same load');
  const away = [A.result(num, 14.35).out.power, A.result(frozen, 14.35).out.power];
  assert.ok(Math.abs(away[0].loads.items[1].share / away[1].loads.items[1].share - 1) > 0.2, 'away from it they are not: ' + away.map(p => p.loads.items[1].share.toFixed(4)).join(' against '));
});

test('the number of a load is its place in the model, whatever the load before it is', () => {
  // the measured load first: a fixed load after it keeps its own number, resistance and loss
  const swapped = A.numeric(MIXED({ loads: [TABLE(), FIXED] })), { res, out } = A.result(swapped, 14.3);
  assert.deepEqual(out.power.loads.items.map(l => [l.index, l.pos, l.connected]), [[0, 'w2c', true], [1, 'w1c', true]]);
  near(out.power.loads.items[0].power / (0.5 * 11 * i2(res, 'w2c')), 1, 1e-12, 'the table row at 14.3 MHz');
  near(out.power.loads.items[1].power / (0.5 * 12 * i2(res, 'w1c')), 1, 1e-12, 'the fixed resistor');
  // the same currents and the same total either way round
  const direct = A.result(A.numeric(MIXED()), 14.3);
  near(out.power.accepted / direct.out.power.accepted, 1, 1e-12, 'accepted power');
  near(out.power.loads.power / direct.out.power.loads.power, 1, 1e-12, 'load loss');
  // a refusal names the load by that number
  assert.throws(() => MM.solve(swapped, 14.6), /^Error: Load 1 \(w2c\): the measured Z\(f\) table covers 13\.9 to 14\.4 MHz; 14\.6 MHz is outside it\. Measured data is not extrapolated\.$/);
  assert.throws(() => MM.solve(A.numeric(MIXED()), 14.6), /^Error: Load 2 \(w2c\): the measured Z\(f\) table covers/);
});

/* ---------- 2. the rule decides whether the measured load carries current ---------- */
test('a measured load on the stub begin: open with wire ends only, and the solver, the junction report and the power account all say so', () => {
  const onStub = rule => A.numeric(MIXED({ junctions: rule, loads: [FIXED, TABLE({ pos: 'w3b' })] }));
  const open = A.result(onStub('explicit'), 14.175), topo = T.analyze(onStub('explicit'), 14.175);
  assert.deepEqual(open.res.warnings, ['Load 2 (w3b), a measured Z(f) table, sits on a free wire end: no current can flow through it, so it has no effect. Put it inside a wire or where two wires meet.']);
  const port = topo.warnings.find(w => w.code === 'open-port');
  assert.ok(port && port.kind === 'load' && port.index === 2 && port.pos === 'w3b', JSON.stringify(topo.warnings));
  assert.deepEqual(topo.advisories.map(a => a.code), ['open-tee'], 'the stub on w2 is open by the rule, and taken as meant');
  const l = open.out.power.loads.items[1];
  assert.deepEqual([l.index, l.pos, l.connected, l.power, l.share], [1, 'w3b', false, 0, 0]);
  assert.deepEqual(open.out.power.flags, ['load-unconnected']);
  near(open.out.power.loads.items[0].share + open.out.power.radiated.share, 1, 0.005, 'the account closes without it');

  // the default rule joins the stub through the mesh node: the same load now carries current and takes power
  const joined = A.result(onStub(undefined), 14.175), jt = T.analyze(onStub(undefined), 14.175);
  assert.deepEqual(joined.res.warnings, []);
  assert.deepEqual(jt.warnings.map(w => w.code), ['mesh-junction']);
  const j = joined.out.power.loads.items[1];
  assert.equal(j.connected, true);
  near(j.power / (0.5 * 7.5 * i2(joined.res, 'w3b')), 1, 1e-12, 'its loss with the table at 14.175 MHz');
  assert.ok(j.share > 0.001, 'it takes ' + (100 * j.share).toFixed(2) + ' %');
  assert.deepEqual(joined.out.power.flags, []);
});

test('outside its table the solve is refused, with or without the junction rule; the junction report needs no table and is still made', () => {
  for (const rule of ['explicit', undefined]) {
    const num = A.numeric(MIXED({ junctions: rule }));
    assert.throws(() => MM.solve(num, 13.5), /Load 2 \(w2c\): the measured Z\(f\) table covers 13\.9 to 14\.4 MHz; 13\.5 MHz is outside it\. Measured data is not extrapolated\./);
    assert.deepEqual(SWFeed.gaps(num.loads, [13.5, 14.2]), [{ load: 1, pos: 'w2c', f: 13.5, range: [13.9, 14.4] }]);
    const t = T.analyze(num, 13.5, { freqs: [14.2] });
    assert.equal(t.mode, rule === 'explicit' ? 'explicit' : 'legacy');
    assert.equal(typeof t.stable, 'boolean');
  }
});

/* ---------- 3. links and files ---------- */
test('a share link carries the junction rule and the table together, exactly, and the solver input is the same after the trip', async () => {
  const url = await SWShare.encode({ model: MIXED(), calcFreq: 14.2, view: { pol: 'hv' } }), payload = A.payloadOf(url);
  assert.equal(payload.model.junctions, 'explicit');
  assert.deepEqual(payload.model.loads[1].zf, ZF);
  assert.equal(payload.model.loads[1].plane, PLANE);
  assert.ok(!('zf' in payload.model.loads[0]) && !('plane' in payload.model.loads[0]));
  const back = await SWShare.decode(url.slice(url.indexOf('#')));
  assert.equal(back.calcFreq, 14.2);
  assert.equal(back.model.junctions, 'explicit');
  assert.deepEqual(back.model.loads[1].zf, ZF);
  assert.equal(back.model.loads[1].plane, PLANE);
  assert.deepEqual(A.numeric(back.model), A.numeric(MIXED()), 'the same solver input');
  assert.equal(await SWShare.encode({ model: back.model, calcFreq: back.calcFreq, view: back.view }), url, 'and the same link again');
  // each of the two alone leaves the other out: nothing is invented
  const onlyRule = A.payloadOf(await SWShare.encode({ model: MIXED({ loads: [FIXED] }), calcFreq: 14.2, view: {} }));
  assert.equal(onlyRule.model.junctions, 'explicit'); assert.ok(onlyRule.model.loads.every(l => !('zf' in l)));
  const onlyTable = A.payloadOf(await SWShare.encode({ model: MIXED({ junctions: undefined }), calcFreq: 14.2, view: {} }));
  assert.ok(!('junctions' in onlyTable.model)); assert.deepEqual(onlyTable.model.loads[1].zf, ZF);
});

test('the bounds of each field hold with the other present, and a field that is not valid is refused, never dropped', async () => {
  const { ShareError, LIMITS } = SWShare;
  const rows = n => Array.from({ length: n }, (_, k) => [10 + k * 0.01, 5 + (k % 7), -100 + k * 0.2]);
  const refused = (model, re) => assert.throws(() => SWShare.sanitize({ model, calcFreq: 14.175 }), e => e instanceof ShareError && re.test(e.message), String(re));
  assert.equal(LIMITS.zfRows, 1001); assert.equal(LIMITS.plane, 200);
  // the largest table a model may carry, with the rule: accepted, linked, and whole after the trip
  const full = MIXED({ loads: [FIXED, TABLE({ zf: rows(1001), plane: 'p'.repeat(200) })] });
  const kept = SWShare.sanitize({ model: full, calcFreq: 14.175 }).model;
  assert.equal(kept.junctions, 'explicit'); assert.equal(kept.loads[1].zf.length, 1001); assert.equal(kept.loads[1].plane.length, 200);
  const url = await SWShare.encode({ model: full, calcFreq: 14.175, view: {} });
  assert.ok(url.length <= LIMITS.link, 'the link is ' + url.length + ' characters');
  const back = (await SWShare.decode(url.slice(url.indexOf('#')))).model;
  assert.equal(back.junctions, 'explicit'); assert.deepEqual(back.loads[1].zf, rows(1001)); assert.equal(back.loads[1].plane, 'p'.repeat(200));
  // one over each bound
  refused(MIXED({ loads: [FIXED, TABLE({ zf: rows(1002) })] }), /^Load 2 measured Z\(f\) table: 1002 entries, at most 1001 in a link\.$/);
  refused(MIXED({ loads: [FIXED, TABLE({ plane: 'p'.repeat(201) })] }), /^Load 2 reference plane is longer than 200 characters\.$/);
  refused(MIXED({ junctions: 'weld' }), /^Junctions has an unsupported value\.$/);
  refused(MIXED({ loads: [FIXED, TABLE({ zf: undefined })] }), /^Load 2 \(w2c\) has no measured Z\(f\) table/);
  refused(MIXED({ loads: [FIXED, TABLE({ zf: [[14, -1, 0]] })] }), /Load 2 \(w2c\): measured Z\(f\) table row 1 \(14 MHz\) has R = -1 ohm/);
  // a refused table does not come back as a link without it
  await assert.rejects(SWShare.encode({ model: MIXED({ loads: [FIXED, TABLE({ zf: rows(1002) })] }), calcFreq: 14.175, view: {} }), e => e instanceof ShareError);
  // 'legacy' is the rule every model has: it is not stored, and the table beside it stays
  const legacy = SWShare.sanitize({ model: MIXED({ junctions: 'legacy' }), calcFreq: 14.175 }).model;
  assert.ok(!('junctions' in legacy)); assert.deepEqual(legacy.loads[1].zf, ZF);
});

test('.maa: both extension lines are written and read back, in either order, to the same solver input', () => {
  const text = A.maa(MIXED()), lines = text.split(/\r?\n/);
  assert.equal(lines.filter(l => /Sommerwire JUNCTIONS: explicit/.test(l)).length, 1);
  assert.equal(lines.filter(l => /Sommerwire ZF: 2, /.test(l)).length, ZF.length);
  assert.equal(lines.filter(l => /Sommerwire ZFPLANE: 2, At the two leads, SOL at the fixture/.test(l)).length, 1);
  const back = A.fromMaa(text);
  assert.equal(back.junctions, 'explicit');
  assert.equal(back.loads[1].type, 3); assert.deepEqual(back.loads[1].zf, ZF); assert.equal(back.loads[1].plane, PLANE);
  assert.deepEqual(A.numeric(back), A.numeric(MIXED()), 'the same solver input after Save .maa and Open');
  assert.equal(A.maa(back), text, 'and the same file again');
  // the rule line before the table lines: the same model
  const rule = lines.find(l => /Sommerwire JUNCTIONS/.test(l)), firstZf = lines.findIndex(l => /Sommerwire ZF:/.test(l));
  const moved = lines.filter(l => l !== rule); moved.splice(firstZf, 0, rule);
  assert.deepEqual(A.numeric(A.fromMaa(moved.join('\n'))), A.numeric(MIXED()));
  // MMANA reads neither line: what it gets for the measured load is a fixed R + jX at the design frequency
  const plainOnly = A.fromMaa(lines.filter(l => !/Sommerwire (ZF|ZFPLANE|JUNCTIONS)/.test(l)).join('\n'));
  assert.ok(!('junctions' in plainOnly));
  assert.equal(plainOnly.loads[1].type, 1);
  near(+plainOnly.loads[1].R, 7.5, 1e-6, 'the table at 14.175 MHz'); near(+plainOnly.loads[1].X, -6.25, 1e-6, 'the table at 14.175 MHz');
});

/* ---------- 4. models that use none of it ---------- */
test('a model without the rule and without a table has no new field anywhere: solver input, link and .maa', async () => {
  const bare = MIXED({ junctions: undefined, loads: [FIXED] }), num = A.numeric(bare);
  assert.deepEqual(Object.keys(num), ['name', 'freq', 'wires', 'sources', 'loads', 'tls', 'boom', 'ins', 'seg', 'ground', 'material', 'z0']);
  assert.deepEqual(Object.keys(num.loads[0]), ['pos', 'type', 'L', 'C', 'Q', 'Qc', 'Cp', 'R', 'X']);
  const payload = A.payloadOf(await SWShare.encode({ model: bare, calcFreq: 14.175, view: {} }));
  assert.ok(!('junctions' in payload.model)); assert.ok(payload.model.loads.every(l => !('zf' in l) && !('plane' in l)));
  assert.doesNotMatch(A.maa(bare), /Sommerwire (ZF|ZFPLANE|JUNCTIONS)/);
});

test('every built-in example and every saved link is such a model, and the page still opens on the EFOC29', async () => {
  assert.equal(A.EXAMPLES[A.DEFAULT_EXAMPLE].name, 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, flat top');
  for (const name of ['RF.Guru EFHW4020', 'RF.Guru EFHW20']) assert.ok(A.EXAMPLES.some(e => e.name.startsWith(name)), name);
  // but the RF.Guru VertX presets: three supplied links as they are, with the rule of the links (tests/vertx.test.js), and
  // VertX D, designed with the same rule (tests/vertx-d.test.js)
  const vertx = new Set(['RF.Guru VertX A, original layout', 'RF.Guru VertX B, 10 m wire sloped out', 'RF.Guru VertX C, no 40/80 m wires, 15 and 10 m wires sloped out', 'RF.Guru VertX D, 20–10 m']);
  assert.equal(A.EXAMPLES.filter(ex => vertx.has(ex.name)).length, 4);
  for (const ex of A.EXAMPLES) {
    const num = A.numeric(A.build(ex));
    if (vertx.has(ex.name)) assert.equal(num.junctions, 'explicit', ex.name + ': junction rule of its link');
    else assert.ok(!('junctions' in num), ex.name + ': junction rule');
    assert.ok(num.loads.every(l => l.type !== 3 && !('zf' in l)), ex.name + ': loads');
  }
  const dir = path.join(__dirname, 'fixtures'), files = fs.readdirSync(dir).filter(f => f.endsWith('.share'));
  assert.ok(files.length >= 21, files.length + ' saved links');
  for (const f of files) {
    const hash = fs.readFileSync(path.join(dir, f), 'utf8').trim(), s = await SWShare.decode(hash.slice(hash.indexOf('#')));
    const again = await SWShare.encode({ model: s.model, calcFreq: s.calcFreq, view: s.view });
    assert.deepEqual(A.payloadOf(again), A.payloadOf(hash), f + ': the payload of the link is unchanged');
    // one fixture is the junction opt-in's own; no saved link holds a table
    assert.ok(s.model.loads.every(l => !('zf' in l)), f);
  }
});
