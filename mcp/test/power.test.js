// solve: the energy account of each result (engine.js MM.power, through the page's own finish()), additive and bounded;
// branch currents only on request; a result that is not passive carries no shares; hosted limits as they were.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { connect, call, appForParity, dipole } from './helpers.js';
import { HTTP_BUDGET } from '../src/http-budget.js';
import { BUDGET } from '../src/core.js';

const P = appForParity();
const plain = v => JSON.parse(JSON.stringify(v));
let S;
test.before(async () => { S = await connect(); });
test.after(async () => { await S.close(); });

const TERMILOOP = 'RF.Guru TermiLoop far end terminated, allband, flat top loop';
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, what + ': ' + a + ' vs ' + b);
const W = (x1, y1, z1, x2, y2, z2, seg = -1) => ({ x1, y1, z1, x2, y2, z2, r: 1, seg });

test('every result carries the account of its own solve, equal to the app pipeline on the same numeric model', async () => {
  const ex = P.EXAMPLES.find(e => e.name === TERMILOOP);
  assert.ok(ex, 'the TermiLoop example by its menu name');
  const { isError, data } = await call(S.client, 'solve', { example: TERMILOOP });
  assert.equal(isError, false, JSON.stringify(data).slice(0, 400));
  const num = P.numeric(P.build(ex));
  assert.ok(data.results.length > 1);
  for (const r of data.results) {
    const res = P.MM.solve(num, r.f), a = P.MM.analyzeSolved(res, num), sum = P.MM.patternSummary(a, num);
    assert.deepEqual(r.power, plain(P.MM.power.budget(res, num, { sky: sum.skyPower, pat: a.pat })), r.f + ' MHz');
    assert.equal(r.power.radiated.share, r.sum.skyPower); assert.equal(r.power.accepted, r.Pin);
    // ground loss is never a figure of its own, and no branch currents unless asked for
    assert.equal(r.power.ground.power, null); assert.equal(r.power.remainder.kind, 'ground+unresolved');
    assert.equal(r.branch_currents, undefined);
  }
  const r7 = data.results.find(r => r.f === 7.1);
  near(r7.power.loads.items[0].share, 0.2874084, 2e-7, 'resistor'); assert.equal(r7.power.loads.items[0].pos, 'w5c');
  near(r7.power.conductor.share, 0.0081496, 2e-7, 'copper'); near(r7.power.radiated.share, 0.4510608, 2e-7, 'sky'); near(r7.power.remainder.share, 0.2533812, 2e-7, 'ground + unresolved');
  assert.equal(r7.power.transformer.power, null);
  assert.deepEqual(r7.power.flags, []);
  // the fields a client already reads are untouched
  near(r7.swr, 1.08, 0.005, 'SWR');
  assert.equal(typeof r7.flags.perfect_mirror_fallback, 'boolean');
});

test('the account is bounded: a model at the load limit lists 32 loads, the totals cover all of them', async () => {
  // 150 short wires in a line with a resistor in each, fed in the middle
  const n = 150, wires = Array.from({ length: n }, (_, i) => W(0, i * 0.2, 10, 0, (i + 1) * 0.2, 10, 2));
  const model = { name: 'Many loads', freq: 14.15, wires, sources: [{ pos: 'w75e', phase: 0, mag: 1 }], loads: wires.map((_, i) => ({ pos: 'w' + (i + 1) + 'c', type: 1, R: 1 + i % 3, X: 0 })), ground: { type: 0 } };
  const { isError, data } = await call(S.client, 'solve', { model, include_bands: false });
  assert.equal(isError, false, JSON.stringify(data).slice(0, 400));
  const p = data.results[0].power;
  assert.equal(p.loads.items.length, 32); assert.equal(p.loads.omitted, n - 32);
  assert.ok(p.loads.share > 0 && p.loads.share < 1);
  near(p.loads.share + p.radiated.share + p.remainder.share, 1, 1e-12, 'the listed total is of all loads');
  assert.ok(JSON.stringify(p).length < 6000, 'account size ' + JSON.stringify(p).length + ' bytes');
});

test('branch currents are opt-in: include_branch_currents adds the wire-end currents, bounded, for the user\'s wires only', async () => {
  const model = { name: 'T', freq: 14.175, wires: [W(0, 0, 0, 0, 0, 5, 10), W(0, 0, 5, 0, -5, 5, 10), W(0, 0, 5, 0, 4, 5, 8), W(0, 0, 0, 0, 3, 0, 6)], sources: [{ pos: 'w1b', phase: 0, mag: 1 }], ground: { type: 0 },
    objects: [{ x: 30, y: 0, len: 10, wid: 8, eave: 5, ridge: 7, rot: 0, roof: 'metal', grid: 2, gutters: 'none', pipes: 0 }] };
  const without = await call(S.client, 'solve', { model, include_bands: false });
  assert.equal(without.data.results[0].branch_currents, undefined);
  const { isError, data } = await call(S.client, 'solve', { model, include_bands: false, include_branch_currents: true });
  assert.equal(isError, false, JSON.stringify(data).slice(0, 400));
  const r = data.results[0], c = r.branch_currents;
  assert.deepEqual(c.wires.map(w => w.id), ['w1', 'w2', 'w3', 'w4'], 'house wires are not listed');
  assert.equal(c.ref.pos, 'w1b'); assert.equal(c.omitted, 0);
  near(c.wires[0].begin.rel, 1, 1e-12, 'the feed gap is the reference'); near(c.wires[0].begin.phase, 0, 1e-9, 'phase');
  assert.deepEqual(c.wires[1].end, { amps: 0, rel: 0, phase: null });
  // the same figures as the engine on the same numeric model
  const num = P.numeric(model), res = P.MM.solve(num, 14.175);
  assert.deepEqual(c, plain(P.MM.power.branchCurrents(res, num, { userWires: 4 })));
  // everything else in the result is what it is without the option
  const strip = x => { const o = plain(x); delete o.branch_currents; delete o.ms; return o; };
  assert.deepEqual(strip(r), strip(without.data.results[0]));
  // a model with more wires than the list holds
  const many = { name: 'Fan', freq: 14.175, wires: Array.from({ length: 40 }, (_, i) => W(0, 0, 10, 5 * Math.cos(i / 40 * 2 * Math.PI), 5 * Math.sin(i / 40 * 2 * Math.PI), 10, 4)), sources: [{ pos: 'w1b', phase: 0, mag: 1 }], ground: { type: 0 } };
  const fan = await call(S.client, 'solve', { model: many, include_bands: false, include_branch_currents: true });
  assert.equal(fan.isError, false, JSON.stringify(fan.data).slice(0, 400));
  assert.equal(fan.data.results[0].branch_currents.wires.length, 32); assert.equal(fan.data.results[0].branch_currents.omitted, 8);
  // the option is a boolean and nothing else
  const bad = await call(S.client, 'solve', { model, include_bands: false, include_branch_currents: 'yes' });
  assert.equal(bad.isError, true);
});

test('earth resistors on house wires are marked as such in the account', async () => {
  const model = dipole({ ground: { type: 1 }, loads: [{ pos: 'w1c', type: 1, R: 5, X: 0 }], objects: [{ x: 12, y: 0, len: 8, wid: 6, eave: 5, ridge: 7, rot: 0, roof: 'none', grid: 2, gutters: 'metal', pipes: 2, rEarth: 30 }] });
  const { isError, data } = await call(S.client, 'solve', { model, include_bands: false });
  assert.equal(isError, false, JSON.stringify(data).slice(0, 400));
  const items = data.results[0].power.loads.items;
  assert.equal(items[0].pos, 'w1c'); assert.equal(items[0].house_earth, undefined);
  assert.ok(items.length >= 3, 'the two downpipe earths are loads of the solved model');
  assert.ok(items.slice(1).every(l => l.house_earth === true && l.connected === true));
});

test('a result that is not passive: the total in watts, no shares, flagged; the solver\'s warning unchanged', async () => {
  // two lossless 10 m wires 50 mm apart with 20 and 80 segments, driven in the weakest mode of their two-port
  const model = { name: 'Close wires', freq: 14.175, wires: [W(-5, 0, 0, 5, 0, 0, 20), W(-5, 0.05, 0, 5, 0.05, 0, 80)],
    sources: [{ pos: 'w1c', phase: -0.6285055, mag: 0.7184189767 }, { pos: 'w2c', phase: 180, mag: 0.6956106482 }], ground: { type: 0 }, material: 0 };
  const { isError, data } = await call(S.client, 'solve', { model, include_bands: false });
  assert.equal(isError, false, JSON.stringify(data).slice(0, 400));
  const r = data.results[0], p = r.power;
  near(p.accepted / -1.570230533e-6, 1, 1e-6, 'accepted power');
  assert.equal(p.passive, false);
  assert.deepEqual(p.flags, ['non-passive']);
  for (const t of [...p.sources.items, p.loads, p.conductor, p.known, p.field, p.radiated, p.remainder]) assert.equal(t.share, null);
  assert.deepEqual(p.sources.items.map(s => Math.sign(s.power)), [1, -1]);
  assert.match(p.sources.why, /not a flow of power/);
  assert.ok(r.warnings.some(w => /^Negative feed resistance: this result is not physical\./.test(w)));
});

test('the hosted limits and the local budget are what they were', () => {
  assert.deepEqual({ ...HTTP_BUDGET }, { requests: 8, bodyMs: 5000, exchangeMs: 25000, solveMs: 15000, workerHeapMb: 192, solveBurst: 4, solveRefillMs: 5000, solveSegments: 1200, solveWork: 2_000_000_000,
    validateSegments: 32000, validateTotalSegments: 100000 });
  assert.deepEqual([BUDGET.frequencies, BUDGET.unknowns, BUDGET.messageBytes], [17, 2500, 1024 * 1024]);
  const src = f => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8');
  assert.match(src('http-server.js'), /TOOLS/);
  assert.doesNotMatch(src('http-server.js') + src('http-budget.js') + src('http.js'), /power|branch/i, 'the hosted transport knows nothing of the account');
});
