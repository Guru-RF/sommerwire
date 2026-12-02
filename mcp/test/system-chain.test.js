// The radio side and the ferrite choke over MCP, through the official SDK client on the local stdio server: a choke is load
// type 4 (type 3 stays the measured table), upstream's .maa opens with its choke, unun, feed line, tuner and duty, the
// solve gives the planes, where the radio's power goes and the heat in the ferrite, export_maa writes upstream's lines
// again, and share_link carries the radio side as it is. Simulated figures, not measurements (tests/system-chain.test.js
// holds the engine's own checks against upstream's numbers).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { connect, call, ROOT } from './helpers.js';
import { SWShare, resolveSource } from '../src/core.js';

const fixture = name => fs.readFileSync(path.join(ROOT, 'tests/fixtures/upstream-eb1df17', name), 'utf8').replace(/\n/g, '\r\n');
const REF = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/upstream-eb1df17/reference.json'), 'utf8'));
const dipole = extra => Object.assign({ name: 'Choke test', freq: 14.1, wires: [{ x1: 0, y1: -5, z1: 10, x2: 0, y2: 5, z2: 10, r: 1, seg: -1 }, { x1: 0, y1: 5, z1: 10, x2: 0, y2: 5.5, z2: 10, r: 1, seg: -1 }],
  sources: [{ pos: 'w1c' }], ground: { type: 2 } }, extra);

let S;
test.before(async () => { S = await connect(); });
test.after(async () => { await S.close(); });

test('stdio: upstream\'s EFOC29 file with a Guanella 4:1, an L tuner at the antenna and RG-58: the planes and the account from the radio', async () => {
  const { isError, data } = await call(S.client, 'solve', { maa: fixture('system-chain.maa'), frequency: 3.6, include_bands: false });
  assert.equal(isError, false, JSON.stringify(data.error));
  const r = data.results[0], sys = r.system, ref = REF.files['system-chain.maa'].solves[0];
  for (const [a, b, what] of [[r.R, ref.R, 'feed point R'], [r.X, ref.X, 'feed point X'], [sys.feedline.R, ref.feed.R, 'radio end R'], [sys.tuner.eta, ref.tuner.eta, 'tuner'], [sys.xfmr.eta, ref.xfmr.eta, 'unun']])
    assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), what + ': ' + a + ' against upstream ' + b);
  assert.equal(sys.feedpoint.plane, 'transformer input');
  assert.deepEqual(sys.stages.map(x => x.key), ['mismatch', 'feedline', 'tuner', 'xfmr']);
  assert.equal(sys.shares.ref, 'available');
  assert.ok(Math.abs(sys.shares.rows.reduce((a, x) => a + x.share, 0) - 1) < 1e-9, 'the shares add up');
  assert.equal(sys.shares.rows.find(x => x.key === 'remainder').label, 'Ground and unresolved');
  assert.match(sys.shares.rows.find(x => x.key === 'feedline').label, /inside of the coax/);
  assert.equal(sys.pw, 100);
  assert.deepEqual(r.heat.rows.map(x => x.what), ['xfmr']);
  assert.deepEqual([r.heat.duty, r.heat.amb], [0.44, 40]);
  assert.ok(data.assumptions.some(a => /real unun or balun/.test(a)) && data.assumptions.some(a => /L-network tuner/.test(a)) && data.assumptions.some(a => /25 m of RG-58/.test(a)));
});

test('stdio: a ferrite choke is load type 4 with its five fields; type 3 with choke fields and choke fields on other loads are refused', async () => {
  const choke = { pos: 'w2c', type: 4, core: 'FT240', mix: '31', stack: 1, N: 12, Cs: 3 };
  const ok = await call(S.client, 'solve', { model: dipole({ loads: [choke] }), include_bands: false });
  assert.equal(ok.isError, false, JSON.stringify(ok.data.error));
  const r = ok.data.results[0];
  assert.equal(r.system, undefined, 'no radio side described: no chain');
  assert.deepEqual(r.heat.rows.map(x => [x.what, x.pos, x.core, x.mix]), [['choke', 'w2c', 'FT240', '31']]);
  assert.ok(ok.data.assumptions.some(a => /Load 1 \(w2c\) is a ferrite choke: 12 turns on one FT240 core of Fair-Rite 31/.test(a)));
  const refused = async (model, re) => { const x = await call(S.client, 'solve', { model, include_bands: false }); assert.equal(x.isError, true); assert.match(x.data.error, re); };
  await refused(dipole({ loads: [Object.assign({}, choke, { type: 3 })] }), /Load 1: core, mix, stack, N, Cs belong to load type 4 \(a ferrite choke\); this load has type 3, a measured Z\(f\) table/);
  await refused(dipole({ loads: [{ pos: 'w2c', type: 1, R: 5, X: 0, core: 'FT240' }] }), /Load 1: core belong[s]? to load type 4/);
  await refused(dipole({ loads: [Object.assign({}, choke, { zf: [[14, 50, 0]] })] }), /Load 1: zf and plane belong to load type 3/);
  await refused(dipole({ loads: [Object.assign({}, choke, { stack: 0 })] }), /stack|Too small|>=\s*1/i);
  await refused(dipole({ tuner: { type: 'L', at: 'radio', qL: 0, qC: 1000, cmax: 2000, lmax: 25 } }), /qL|Too small|>=\s*1/i);
});

test('stdio: a choke at 1.8366 MHz (.maa header 1.837) opens over MCP, written by export_maa or by upstream; the row stays bound; an unknown row type is refused', async () => {
  const model = { name: 'Rounding', freq: 1.8366, wires: [{ x1: 0, y1: -5, z1: 10, x2: 0, y2: 5, z2: 10, r: 1, seg: -1 }, { x1: 0, y1: 5, z1: 10, x2: 0, y2: 5.5, z2: 10, r: 1, seg: -1 }],
    sources: [{ pos: 'w1c' }], loads: [{ pos: 'w2c', type: 4, core: 'FT240', mix: '43', stack: 3, N: 15, Cs: 10 }], ground: { type: 0 } };
  const x = await call(S.client, 'export_maa', { model });
  assert.equal(x.isError, false, JSON.stringify(x.data.error));
  const lines = x.data.maa.split('\r\n');
  assert.deepEqual([lines[2], lines[lines.indexOf('*** Load ***') + 2]], ['1.837', 'w2c,\t1,\t16790.654,\t13246.231'], 'the header to three decimals, the row at 1.8366 MHz');
  for (const [what, maa] of [['written by export_maa', x.data.maa], ['written by upstream eb1df17', fixture('choke-160m-1.8366.maa')]]) {
    const v = await call(S.client, 'validate_model', { maa });
    assert.equal(v.isError, false, what + ': ' + JSON.stringify(v.data.error));
    const s = await call(S.client, 'solve', { maa, frequency: 1.8366, include_bands: false });
    assert.equal(s.isError, false, what + ': ' + JSON.stringify(s.data.error));
    assert.deepEqual(s.data.results[0].heat.rows.map(r => [r.what, r.pos, r.core, r.mix]), [['choke', 'w2c', 'FT240', '43']], what + ': the choke, type 4');
  }
  const refused = async (maa, re) => { const r = await call(S.client, 'validate_model', { maa }); assert.equal(r.isError, true, re.toString()); assert.match(r.data.error, re); };
  await refused(fixture('choke-160m-1.8366.maa').replace('w2c,\t1,\t16790.654,\t13246.231', 'w2c,\t1,\t16790.654,\t-1000'), /Load 1 \(w2c\): its Sommerwire CHOKE line does not match/);
  await refused(fixture('choke-160m-1.8366.maa').replace('w2c,\t1,\t16790.654,\t13246.231', 'w2c,\t1,\t2658,\t-3726.852'), /Load 1 \(w2c\): its Sommerwire CHOKE line does not match/);
  await refused(fixture('two-chokes.maa').replace('w1e,\t0,\t2.2,\t0,\t300', 'w1e,\t3,\t2.2,\t0,\t300'), /Load 4 \(w1e\) in the \.maa file has type "3"\. A load row holds type 0 \(series L\/C\), 1 \(R \+ jX\) or 2 \(parallel L\/C\)/);
});

test('stdio: export_maa writes upstream\'s lines again and says what MMANA-GAL gets; share_link carries the radio side', async () => {
  const text = fixture('system-chain.maa');
  const x = await call(S.client, 'export_maa', { maa: text });
  assert.equal(x.isError, false, JSON.stringify(x.data.error));
  assert.equal(x.data.maa, text, 'byte for byte');
  assert.ok(x.data.format_loss.some(l => /"Sommerwire FEED", "XFMR", "TUNER" and "DUTY"/.test(l)));
  const c = await call(S.client, 'export_maa', { maa: fixture('two-chokes.maa') });
  assert.equal(c.data.maa, fixture('two-chokes.maa'), 'two chokes, byte for byte');
  assert.equal(c.data.format_loss.filter(l => /MMANA-GAL has no ferrite choke/.test(l)).length, 2);
  const s = await call(S.client, 'share_link', { maa: text });
  assert.equal(s.isError, false, JSON.stringify(s.data.error));
  const back = (await SWShare.decode(s.data.url.slice(s.data.url.indexOf('#')))).model;
  assert.deepEqual([back.feed.cable, back.xfmr.topo, back.tuner.type, back.tuner.at], ['RG-58', 'guanella', 'L', 'antenna']);
});

test('stdio: the transmit power without a feed line survives solve, export_maa and solve again with its heat; 0 W is 0 W with or without a feed line', async () => {
  const base = (await resolveSource({ maa: fixture('system-chain.maa') })).model;
  const noCoax = JSON.parse(JSON.stringify(base));
  for (const k of ['cable', 'len', 'z0', 'vf', 'k1', 'k2', 'custom']) delete noCoax.feed[k];
  noCoax.feed.pw = 1000;
  const heatOf = async args => {
    const s = await call(S.client, 'solve', Object.assign({ frequency: 3.6, include_bands: false }, args));
    assert.equal(s.isError, false, JSON.stringify(s.data.error));
    const r = s.data.results[0];
    return { pw: r.heat.pw, sysPw: r.system.pw, rows: r.heat.rows.map(x => [x.what, +x.temp.toFixed(2), x.status]) };
  };
  // the independent review's case: no cable, the Guanella and the L tuner at the antenna, 1000 W, CW (0.44), 40 °C
  const before = await heatOf({ model: noCoax });
  assert.deepEqual(before, { pw: 1000, sysPw: 1000, rows: [['xfmr', 177.56, 'hot']] });
  const x = await call(S.client, 'export_maa', { model: noCoax });
  assert.equal(x.isError, false, JSON.stringify(x.data.error));
  assert.match(x.data.maa, /\r\nSommerwire DUTY: 0\.44, 40, 1000\r\n/);
  assert.equal(x.data.format_loss.some(l => /changes the solver input/.test(l)), false, x.data.format_loss.join(' | '));
  assert.deepEqual(await heatOf({ maa: x.data.maa }), before, 'opened again: the same power and heat');
  const s = await call(S.client, 'share_link', { model: noCoax });
  assert.equal((await SWShare.decode(s.data.url.slice(s.data.url.indexOf('#')))).model.feed.pw, 1000, 'the link carries it');
  // a power of 100 W without coax is written too (with the default duty and air temperature); that is no change on reopening
  const d = await call(S.client, 'export_maa', { model: Object.assign({}, noCoax, { feed: { pw: 100 } }) });
  assert.equal(d.isError, false, JSON.stringify(d.data.error));
  assert.match(d.data.maa, /\r\nSommerwire DUTY: 1, 50, 100\r\n/);
  assert.equal(d.data.format_loss.some(l => /changes the solver input/.test(l)), false, d.data.format_loss.join(' | '));
  // 0 W: in the file's FEED line with RG-58, and without a feed line
  for (const [what, args] of [['RG-58, 0 W in the FEED line', { maa: fixture('system-chain.maa').replace('lib, 100', 'lib, 0') }],
    ['no feed line, 0 W', { model: Object.assign({}, noCoax, { feed: Object.assign({}, noCoax.feed, { pw: 0 }) }) }]])
    assert.deepEqual(await heatOf(args), { pw: 0, sysPw: 0, rows: [['xfmr', 40, 'ok']] }, what);
});

test('stdio: several sources, one taking power from the array: each line\'s power is signed at both ends; its efficiency and loss are taken in the direction the power flows, never made up', async () => {
  const dip = x => ({ x1: x, y1: -5, z1: 10, x2: x, y2: 5, z2: 10, r: 1, seg: 21 });
  const model = feed => ({ name: 'Two coupled dipoles', freq: 14.1, wires: [dip(0), dip(1.5)], sources: [{ pos: 'w1c', phase: 0, mag: 1 }, { pos: 'w2c', phase: 90, mag: 0.5 }], ground: { type: 0 }, feed });
  const s = await call(S.client, 'solve', { model: model({ cable: 'RG-58', len: 10 }), include_bands: false });
  assert.equal(s.isError, false, JSON.stringify(s.data.error));
  const fl = s.data.results[0].system.feedline;
  // the independent review's passive ABCD control of the solved currents: 65.7145 %, and -1.22565 mW at the second radio end
  assert.equal(+(100 * fl.eta).toFixed(4), 65.7145);
  assert.equal(+(1e3 * fl.lines[1].Pr).toFixed(5), -1.22565);
  assert.deepEqual(fl.lines.map(l => [l.flow, l.lost >= 0]), [['to the antenna', true], ['to the radio', true]]);
  const back = fl.lines[1];
  assert.ok(Math.abs(back.eta - back.Pr / back.Pa) < 1e-12, 'line 2 passes on to its radio this share of what its antenna gives it: ' + back.eta);
  assert.ok(back.lossDb > 0.53 && back.lossDb < 1, 'line 2, towards the radio: about the matched loss of 10 m of RG-58 (0.53 dB), not 300 dB: ' + back.lossDb);
  const z = await call(S.client, 'solve', { model: model({ cable: 'Lossless', custom: true, len: 10, z0: 50, vf: 0.66, k1: 0, k2: 0 }), include_bands: false });
  assert.equal(z.isError, false, JSON.stringify(z.data.error));
  assert.ok(Math.abs(z.data.results[0].system.feedline.eta - 1) < 1e-12, 'lossless lines pass everything on: ' + z.data.results[0].system.feedline.eta);
});

test('stdio: a 0 V source with current induced by the array (its feed point shorted): its line dissipates what its radio puts in, as next to zero on either side; lossless lines lose nothing', { timeout: 240000 }, async () => {
  const dip = x => ({ x1: x, y1: -5, z1: 10, x2: x, y2: 5, z2: 10, r: 1, seg: 21 });
  const model = (feed, mag, phase) => ({ name: 'Two coupled dipoles', freq: 14.1, wires: [dip(0), dip(1.5)], sources: [{ pos: 'w1c', phase: 0, mag: 1 }, { pos: 'w2c', phase, mag }], ground: { type: 0 }, feed });
  const solve = async (feed, mag, phase = 90) => {
    const s = await call(S.client, 'solve', { model: model(feed, mag, phase), include_bands: false });
    assert.equal(s.isError, false, JSON.stringify(s.data.error));
    return s.data.results[0];
  };
  const RG58 = { cable: 'RG-58', len: 10 };
  // the re-review's independent propagation of the solved V and I: +0.109455 mW at the second radio end, all of it lost in
  // its line, +2.830569 mW at the first, 65.714520 % for the lines together (68.255635 % before), no warnings
  const r = await solve(RG58, 0), fl = r.system.feedline, L = fl.lines;
  const got = [['0 V', r.warnings, +(1e3 * r.sources[1].Ir).toFixed(5), +(1e3 * r.sources[1].Ii).toFixed(5),
    +(100 * fl.eta).toFixed(6), +(1e3 * L[1].Pa).toFixed(6), +(1e3 * L[1].Pr).toFixed(6), +(1e3 * L[1].lost).toFixed(6), +(1e3 * L[0].Pr).toFixed(6), L[1].flow, L[1].eta, L[1].lossDb]];
  // none reaches the antenna: its share is 0 and no loss in dB is made up
  const want = [['0 V', [], 3.0789, -7.65918, 65.71452, 0, 0.109455, 0.109455, 2.830569, 'to the antenna', 0, null]];
  // a tiny voltage either way: the same loss and the same lines together
  for (const phase of [-90, 90]) {
    const n = (await solve(RG58, 1e-20, phase)).system.feedline;
    got.push(['1e-20 V at ' + phase + '°', +(100 * n.eta).toFixed(6), +(1e3 * n.lines[1].lost).toFixed(6), n.lines[1].flow]);
    want.push(['1e-20 V at ' + phase + '°', 65.71452, 0.109455, phase < 0 ? 'to the antenna' : 'into the line from both ends']);
  }
  got.push(['0.1 m of RG-58', +(1e6 * (await solve({ cable: 'RG-58', len: 0.1 }, 0)).system.feedline.lines[1].lost).toFixed(3)]);
  want.push(['0.1 m of RG-58', 1.934]);
  const z = (await solve({ cable: 'Lossless', custom: true, len: 10, z0: 50, vf: 0.66, k1: 0, k2: 0 }, 0)).system.feedline;
  got.push(['lossless', Math.abs(z.eta - 1) < 1e-12, z.lines[1].flow, z.lines[1].Pr, z.lines[1].lost, z.lines[1].eta, z.lines[1].lossDb]);
  want.push(['lossless', true, 'none', 0, 0, null, null]);
  assert.deepEqual(got, want);
});

test('stdio: every tool that takes a model describes the unun or balun\'s winding line loss in the unit the solver reads, dB per metre at 10 MHz (0.05 = 5 dB/100 m)', { timeout: 60000 }, async () => {
  const tools = (await S.client.listTools()).tools;
  for (const name of ['solve', 'validate_model', 'export_maa', 'share_link']) {
    const found = [], walk = v => { if (v && typeof v === 'object') { if (v.properties && v.properties.lineLoss) found.push(v.properties.lineLoss); Object.values(v).forEach(walk); } };
    walk(tools.find(t => t.name === name).inputSchema);
    assert.ok(found.length >= 1, name + ': xfmr.lineLoss is in its input');
    for (const d of found) { assert.match(d.description || '', /dB per metre at 10 MHz/, name); assert.match(d.description || '', /0\.05/, name); }
  }
});
