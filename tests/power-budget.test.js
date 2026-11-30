/* Energy accounting (engine.js: the [power hook] lines in solve() and the MM.power block).
 * Run from the repository root:  node --test tests/
 *
 * What is checked, on hand-built models whose answers are known without the accounting code:
 * 1. The hook only records what solve() already stamps into the matrix: impedance, input power and currents are
 *    bit-for-bit what they were before the hook existed.
 * 2. Every dissipating term is the one the solved system holds: a resistor, a coil's loss resistance, the skin
 *    resistance of the wire, the loss tangent of the insulation and the matched loss of a transmission line. For the
 *    solved currents the accepted power equals those terms plus the power that leaves the wires as field, exactly.
 * 3. The far-field integral is a second, independent path: where nothing else can absorb power (free space, perfect
 *    ground) it must close the account, and what is left is reported as "unresolved", never hidden or clamped.
 * 4. What the engine cannot compute is null with a reason: ground loss is never a number of its own; over real ground
 *    the remainder is labelled "ground + unresolved", and with mirror currents it is labelled inconsistent.
 * 5. Several sources: signed power per source, passivity judged on the total, no shares when the total is not positive.
 * 6. Lists are bounded; branch currents are a separate call and never part of the default account. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const ROOT = path.join(__dirname, '..');
require(path.join(ROOT, 'engine.js'));
const MM = globalThis.MM;

const SEG = { dm1: 400, dm2: 40, sc: 2, ec: 1 };
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ' got ' + a + ', expected ' + b + ' ± ' + tol);
const rel = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol * Math.abs(b), (msg || '') + ' got ' + a + ', expected ' + b + ' within ' + tol + ' relative');
const W = (x1, y1, z1, x2, y2, z2, seg = -1, r = 0.001) => ({ x1, y1, z1, x2, y2, z2, r, seg });
const M = (o) => Object.assign({ wires: [], sources: [], loads: [], tls: [], seg: SEG, ground: { type: 0 }, material: 0, z0: 50 }, o);
const src = (pos, phase = 0, mag = 1, ratio = 1) => ({ pos, phase, mag, ratio });
const R = (pos, r) => ({ pos, type: 1, R: r, X: 0 });
const dipole = (o) => M(Object.assign({ wires: [W(0, -5, 0, 0, 5, 0)], sources: [src('w1c')] }, o));
// the whole account for one model: the pattern is integrated by MM.power itself (1 x 4 degree grid)
function account(model, f, opts) {
  const res = MM.solve(model, f);
  return { res, b: MM.power.budget(res, model, Object.assign({ pat: MM.makePattern(res, model) }, opts)) };
}
const sumHalves = res => { let s = 0; for (let i = 0; i < res.halfRe.length; i++) s += res.halfRe[i] ** 2 + res.halfIm[i] ** 2; return s; };

/* ---------- 1. the hook leaves the solve alone ---------- */
// figures of this engine before the hook was added (same models, full double precision)
const BEFORE = [
  { name: 'dipole with a resistor, free space', f: 14.175, N: 25, R: 116.26591450812070, X: -37.060832169279301, Pin: 0.0039038285147544073, sumI2: 0.0012864813401236579,
    m: dipole({ loads: [R('w1c', 50)] }) },
  { name: 'copper, insulated, coil with Q, Sommerfeld ground, 4:1 transformer', f: 7.1, N: 37, R: 47.491645827406600, X: 149.78846639671696, Pin: 0.00024041980600381392, sumI2: 0.00018090568215947892,
    m: M({ wires: [W(0, -10, 8, 0, 10, 8), W(0, 10, 8, 0, 10, 3)], sources: [src('w1c', 0, 1, 4)], loads: [{ pos: 'w2c', type: 0, L: 5, C: 0, Q: 150, Qc: 0, Cp: 0, R: 0, X: 0 }],
      ground: { type: 2, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' }, material: 1, ins: { t: 0.8, er: 3, tand: 0.02, wires: [0] } }) },
  { name: 'lossy reversed line between two aluminium dipoles over perfect ground', f: 14.175, N: 50, R: 80.555212257140866, X: 21.899155943661818, Pin: 0.0057797749896824060, sumI2: 0.0022274969383054509,
    m: M({ wires: [W(0, -5, 10, 0, 5, 10), W(4, -5, 10, 4, 5, 10)], sources: [src('w1c')], tls: [{ p1: 'w1c', p2: 'w2c', z0: 75, vf: 0.8, len: 6, rev: true, loss: 4, lossF: 10 }],
      ground: { type: 1, height: 0 }, material: 2 }) }
];
test('the hook records, it does not change the solve: impedance, input power and currents are bit-for-bit as before', () => {
  for (const c of BEFORE) {
    const r = MM.solve(c.m, c.f), s = r.sources[0];
    assert.equal(r.N, c.N, c.name);
    assert.equal(s.R, c.R, c.name + ' R'); assert.equal(s.X, c.X, c.name + ' X');
    assert.equal(r.Pin, c.Pin, c.name + ' Pin'); assert.equal(sumHalves(r), c.sumI2, c.name + ' currents');
    assert.equal(r.warnings.length, 0, c.name);
    // the fields every caller already reads are all still there, and a source result has no new fields
    for (const k of ['f', 'lambda', 'k', 'mesh', 'sources', 'Pin', 'halfRe', 'halfIm', 'segCur', 'N', 'warnings', 'mirrorMix', 'earthed']) assert.ok(k in r, c.name + ' ' + k);
    assert.deepEqual(Object.keys(s), ['spec', 'R', 'X', 'Rant', 'Xant', 'ratio', 'Ir', 'Ii', 'V', 'P']);
    assert.ok(r.powerTerms && typeof r.powerTerms === 'object', c.name + ': the recorded terms');
  }
});

/* ---------- 2. the terms of the solved system ---------- */
test('a resistor at the feed point: its power is half R |I|^2 with the source current, and the account adds up exactly', () => {
  const m = dipole({ loads: [R('w1c', 50)] }), { res, b } = account(m, 14.175), s = res.sources[0];
  assert.equal(b.unit, 'W');
  assert.equal(b.accepted, res.Pin);
  assert.equal(b.passive, true);
  // source and resistor share one gap, so the source current (not the half currents) gives the expected dissipation
  const expected = 0.5 * 50 * (s.Ir * s.Ir + s.Ii * s.Ii);
  assert.equal(b.loads.items.length, 1);
  assert.deepEqual({ index: b.loads.items[0].index, pos: b.loads.items[0].pos, connected: b.loads.items[0].connected }, { index: 0, pos: 'w1c', connected: true });
  rel(b.loads.items[0].power, expected, 1e-12, 'resistor power');
  rel(b.loads.power, expected, 1e-12, 'all loads');
  near(b.loads.share, 0.4300487, 2e-7, 'resistor share of the accepted power');   // 50 / (50 + 66.26591), the dipole alone is 66.26591 ohm
  near(b.loads.share, 50 / s.R, 1e-12);
  // lossless wire, no insulation, no line: these are known to be zero, not unknown
  assert.equal(b.conductor.power, 0); assert.equal(b.insulation.power, 0); assert.equal(b.lines.power, 0); assert.deepEqual(b.lines.items, []);
  // accepted = known dissipation + power leaving the wires as field
  rel(b.known.power, expected, 1e-12);
  assert.equal(b.field.power, b.accepted - b.known.power);
  near(b.known.share + b.field.share, 1, 1e-15);
});

test('lossless wire, no loads: nothing is dissipated and all accepted power leaves as field', () => {
  const { res, b } = account(dipole({}), 14.175);
  assert.equal(b.known.power, 0); assert.equal(b.field.power, res.Pin); assert.equal(b.field.share, 1);
  assert.deepEqual(b.loads.items, []); assert.equal(b.loads.omitted, 0);
});

test('conductor loss: half Rs/(2 pi a) |I|^2 over every half segment, for copper and for a magnetic steel wire', () => {
  const MU0 = 4e-7 * Math.PI, f = 14.175, a = 0.001;
  for (const [material, share] of [[1, 0.01162391], [4, 0.267382]]) {
    const m = dipole({ material }), { res, b } = account(m, f), mat = MM.MATERIALS[material];
    const Rs = Math.sqrt(2 * Math.PI * f * 1e6 * MU0 * (mat.mu || 1) / (2 * mat.sigma));
    let p = 0; res.mesh.halves.forEach((h, i) => { p += 0.5 * Rs / (2 * Math.PI * a) * h.len * (res.halfRe[i] ** 2 + res.halfIm[i] ** 2); });
    rel(b.conductor.power, p, 1e-12, mat.name || material);
    near(b.conductor.share, share, 5e-7 * Math.max(1, share * 100), 'share for material ' + material);
    assert.equal(b.known.power, b.conductor.power);
    // independent check through the far field: wire loss plus radiation is all of the accepted power in free space
    near(b.conductor.share + b.radiated.share, 1, 1e-3, 'closure for material ' + material);
  }
});

test('insulation: only the loss tangent dissipates, only on the insulated wires, and the account still closes', () => {
  const two = o => M(Object.assign({ wires: [W(0, -5, 0, 0, 0, 0, 12), W(0, 0, 0, 0, 5, 0, 12)], sources: [src('w1e')] }, o));
  const lossy = account(two({ ins: { t: 1, er: 3, tand: 0.05, wires: [0] } }), 14.175).b;
  assert.ok(lossy.insulation.power > 0);
  near(lossy.insulation.share + lossy.radiated.share, 1, 1e-3, 'insulation loss plus radiation');
  // both wires insulated: more than one wire alone, by symmetry about twice as much at the same current
  const both = account(two({ ins: { t: 1, er: 3, tand: 0.05 } }), 14.175).b;
  assert.ok(both.insulation.share > 1.6 * lossy.insulation.share && both.insulation.share < 2.4 * lossy.insulation.share, 'two wires: ' + both.insulation.share + ' against ' + lossy.insulation.share);
  // a lossless dielectric shifts resonance but takes no power
  const clean = account(two({ ins: { t: 1, er: 3, tand: 0, wires: [0] } }), 14.175).b;
  assert.equal(clean.insulation.power, 0);
  // the term is the one in the matrix: X0 tan d / (er (1 + tan d^2)) per half segment
  const m = two({ ins: { t: 1, er: 3, tand: 0.05, wires: [0] } }), res = MM.solve(m, 14.175), MU0 = 4e-7 * Math.PI;
  let p = 0; res.mesh.halves.forEach((h, i) => {
    if (h.seg.wire !== 0) return;
    const X0 = 2 * Math.PI * 14.175e6 * MU0 / (2 * Math.PI) * Math.log((0.001 + 0.001) / 0.001) * h.len;
    p += 0.5 * X0 * 0.05 / (3 * (1 + 0.05 * 0.05)) * (res.halfRe[i] ** 2 + res.halfIm[i] ** 2);
  });
  rel(lossy.insulation.power, p, 1e-12);
});

test('a coil dissipates through its Q, a trap through coil and capacitor Q, a pure reactance not at all', () => {
  const f = 7.1, w = 2 * Math.PI * f * 1e6;
  const feedI2 = res => res.sources[0].Ir ** 2 + res.sources[0].Ii ** 2;
  // series coil at the feed point: R = w L / Q
  const coil = { pos: 'w1c', type: 0, L: 10, C: 0, Q: 200, Qc: 0, Cp: 0, R: 0, X: 0 };
  let { res, b } = account(dipole({ loads: [coil] }), f);
  rel(b.loads.items[0].power, 0.5 * (w * 10e-6 / 200) * feedI2(res), 1e-12, 'coil');
  // the same coil with an added series resistance of 2 ohm
  ({ res, b } = account(dipole({ loads: [Object.assign({}, coil, { R: 2 })] }), f));
  rel(b.loads.items[0].power, 0.5 * (w * 10e-6 / 200 + 2) * feedI2(res), 1e-12, 'coil plus resistor');
  // trap (parallel L and C, each with its Q): the real part of the parallel impedance
  const trap = { pos: 'w1c', type: 2, L: 5, C: 100, Q: 150, Qc: 1000, Cp: 0, R: 0, X: 0 };
  ({ res, b } = account(dipole({ loads: [trap] }), f));
  const lr = w * 5e-6 / 150, li = w * 5e-6, cr = 1 / (w * 100e-12 * 1000), ci = -1 / (w * 100e-12);
  const nr = lr * cr - li * ci, ni = lr * ci + li * cr, dr = lr + cr, di = li + ci, zr = (nr * dr + ni * di) / (dr * dr + di * di);
  assert.ok(zr > 0);
  rel(b.loads.items[0].power, 0.5 * zr * feedI2(res), 1e-12, 'trap');
  // a lossless reactance (R + jX with R = 0, or a coil without Q)
  for (const ld of [{ pos: 'w1c', type: 1, R: 0, X: 250 }, Object.assign({}, coil, { Q: 0 })]) {
    ({ b } = account(dipole({ loads: [ld] }), f));
    assert.equal(b.loads.items[0].power, 0); assert.equal(b.loads.items[0].connected, true); assert.equal(b.known.power, 0);
  }
});

// A source on a short stub, a 50 ohm line to a small loop that holds a 50 ohm resistor: far below the loop's own
// resonances the line is matched, so the resistor receives 10^(-dB/10) of the accepted power and the line the rest.
const lineModel = (lossDb, len, extra) => M(Object.assign({
  wires: [W(0, 0, 0, 0.2, 0, 0, 2), W(5, 0, 0, 5.1, 0, 0, 2), W(5.1, 0, 0, 5.1, 0.1, 0, 2), W(5.1, 0.1, 0, 5, 0.1, 0, 2), W(5, 0.1, 0, 5, 0, 0, 2)],
  sources: [src('w1c')], loads: [R('w4c', 50)], tls: [{ p1: 'w1c', p2: 'w2c', z0: 50, vf: 0.66, len, rev: false, loss: lossDb, lossF: 0 }] }, extra));
test('transmission line: a matched line with 3 dB loss takes half the accepted power; a lossless line takes exactly none', () => {
  for (const [db, len] of [[3, 100], [10, 30]]) {
    const { res, b } = account(lineModel(db, len), 0.1), through = Math.pow(10, -db * len / 100 / 10);
    assert.equal(res.warnings.length, 0);
    assert.deepEqual(b.lines.items.map(l => l.index), [0]);
    near(b.loads.share, through, 2e-6, 'resistor behind the line');
    near(b.lines.share, 1 - through, 2e-6, 'line loss');
    assert.equal(b.lines.items[0].power, b.lines.power);
    rel(b.known.power, b.loads.power + b.lines.power, 1e-15);
    // nothing else: a 0.1 m loop at 100 kHz radiates nothing measurable
    near(b.field.share, 0, 1e-9);
    near(b.loads.share + b.lines.share, 1, 1e-9);
  }
  const { b } = account(lineModel(0, 100), 0.1);
  assert.equal(Math.abs(b.lines.power), 0); assert.equal(Math.abs(b.lines.items[0].power), 0);
  near(b.loads.share, 1, 1e-9);
});

test('a reversed line, loss given at another frequency, and two lines: each line has its own figure and the sum is the line loss', () => {
  // loss 2 dB/100 m at 0.4 MHz scales with sqrt(f): 1 dB/100 m at 0.1 MHz
  const one = account(lineModel(2, 100, { tls: [{ p1: 'w1c', p2: 'w2c', z0: 50, vf: 0.66, len: 100, rev: true, loss: 2, lossF: 0.4 }] }), 0.1).b;
  near(one.lines.share, 1 - Math.pow(10, -0.1), 2e-6, 'reversed, scaled loss');
  // a second, lossless line from the loop to an open stub: listed with zero loss, the first line unchanged in kind
  const m = lineModel(3, 100, { wires: lineModel(3, 100).wires.concat([W(9, 0, 0, 9.2, 0, 0, 2)]),
    tls: [{ p1: 'w1c', p2: 'w2c', z0: 50, vf: 0.66, len: 100, rev: false, loss: 3, lossF: 0 }, { p1: 'w2c', p2: 'w6c', z0: 300, vf: 1, len: 7, rev: false, loss: 0, lossF: 0 }] });
  const two = account(m, 0.1).b;
  assert.deepEqual(two.lines.items.map(l => l.index), [0, 1]);
  assert.equal(Math.abs(two.lines.items[1].power), 0);
  assert.ok(two.lines.items[0].power > 0);
  rel(two.lines.power, two.lines.items[0].power + two.lines.items[1].power, 1e-15);
  near(two.loads.share + two.lines.share + two.field.share, 1, 1e-12);
});

test('a load that carries no current is explained, not counted: on a free wire end, or at a position that does not exist', () => {
  const m = dipole({ loads: [R('w1e', 1000), R('w7c', 50), R('w1c', 10)] }), { res, b } = account(m, 14.175);
  assert.equal(res.warnings.length, 0, 'the solver itself says nothing about either load');
  const [end, gone, real] = b.loads.items;
  assert.deepEqual([end.index, end.pos, end.connected, end.power], [0, 'w1e', false, 0]);
  assert.match(end.why, /free wire end/);
  assert.deepEqual([gone.index, gone.pos, gone.connected, gone.power], [1, 'w7c', false, null]);
  assert.match(gone.why, /not on a wire of the model/);
  assert.equal(real.connected, true); assert.ok(real.power > 0); assert.equal(real.why, undefined);
  assert.equal(b.loads.power, real.power);
  assert.ok(b.flags.includes('load-unconnected'));
  assert.ok(b.notes.some(n => /w1e/.test(n) && /carries no current/.test(n)), b.notes.join(' | '));
});

/* ---------- 3. the far field closes the account, or the remainder says what it is ---------- */
test('free space and perfect ground: nothing can absorb the rest, the remainder is "unresolved" and below 0.1 %', () => {
  const free = account(dipole({ loads: [R('w1c', 50)] }), 14.175).b;
  assert.equal(free.radiated.domain, 'sphere');
  near(free.radiated.share, 0.5695811, 2e-7, 'radiated share');
  assert.equal(free.remainder.kind, 'unresolved'); assert.equal(free.remainder.label, 'Unresolved');
  assert.equal(free.remainder.power, free.field.power - free.radiated.power);
  assert.ok(Math.abs(free.remainder.share) < 1e-3, 'remainder ' + free.remainder.share);
  near(free.loads.share + free.radiated.share + free.remainder.share, 1, 1e-15);
  assert.deepEqual(free.ground, { power: 0, share: 0 });
  assert.deepEqual(free.flags, []); assert.deepEqual(free.notes, []);
  assert.equal(free.transformer, undefined);

  const pec = account(M({ wires: [W(0, -5, 10, 0, 5, 10)], sources: [src('w1c')], ground: { type: 1, height: 0 } }), 14.175).b;
  assert.equal(pec.radiated.domain, 'sky'); assert.equal(pec.remainder.kind, 'unresolved');
  near(pec.radiated.share, 0.9993172, 2e-7);
  assert.ok(Math.abs(pec.remainder.share) < 1e-3);
  assert.deepEqual(pec.ground, { power: 0, share: 0 });
  assert.deepEqual(pec.flags, []);
});

test('real ground: ground loss is never a number of its own; the remainder is "ground + unresolved", by difference', () => {
  const m = h => M({ wires: [W(0, -5, h, 0, 5, h)], sources: [src('w1c')], ground: { type: 2, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' } });
  const low = account(m(0.5), 14.175).b, high = account(m(10), 14.175).b;
  for (const b of [low, high]) {
    assert.equal(b.remainder.kind, 'ground+unresolved'); assert.equal(b.remainder.label, 'Ground and unresolved');
    assert.match(b.remainder.why, /absorbed in the ground, together with any numerical error/);
    assert.deepEqual(Object.keys(b.ground), ['power', 'share', 'why']);
    assert.equal(b.ground.power, null); assert.equal(b.ground.share, null);
    assert.match(b.ground.why, /part of the remainder/);
    assert.equal(b.radiated.domain, 'sky');
    near(b.radiated.share + b.remainder.share, 1, 1e-15);
    assert.deepEqual(b.flags, []);
  }
  near(low.radiated.share, 0.0712144, 2e-7, '0.5 m above average ground'); near(high.radiated.share, 0.7470391, 2e-7, '10 m above average ground');
  assert.ok(low.remainder.share > 0.9 && high.remainder.share < 0.26);
});

test('mirror currents with a real-ground pattern: the raw pattern is reported, the remainder is labelled inconsistent, nothing is clamped', () => {
  const m = M({ wires: [W(0, -5, 1, 0, 5, 1)], sources: [src('w1c')], ground: { type: 2, height: 0, eps: 13, sigma: 0.005, nf: 'perfect' } });
  const res = MM.solve(m, 14.175), a = MM.analyzeSolved(res, m), sum = MM.patternSummary(a, m);
  assert.equal(res.mirrorMix, true);
  near(a.pat.scale, 0.5556961, 2e-7, 'the cap analyze() applies to the gains');
  near(sum.skyPower, 0.9998992, 2e-7, 'the capped pattern holds the accepted power');
  const b = MM.power.budget(res, m, { sky: sum.skyPower, pat: a.pat });
  near(b.radiated.share, 1.7993634, 2e-7, 'the pattern as computed holds 1.8 times the accepted power');
  near(b.remainder.share, -0.7993634, 2e-7);
  assert.equal(b.remainder.kind, 'inconsistent'); assert.equal(b.remainder.label, 'Not an energy balance');
  assert.match(b.remainder.why, /perfect mirror/);
  assert.equal(b.ground.power, null); assert.match(b.ground.why, /perfect mirror, which absorbs nothing/);
  assert.deepEqual(b.flags, ['over-unity', 'mirror-mix']);
  // the cap can also be handed over alone, and integrating here gives the same raw figure
  rel(MM.power.budget(res, m, { sky: sum.skyPower, scale: a.pat.scale }).radiated.power, b.radiated.power, 1e-15);
  rel(MM.power.budget(res, m, { pat: a.pat }).radiated.power, b.radiated.power, 1e-12);
  // a wire that touches real ground is solved over the mirror as well
  const v = M({ wires: [W(0, 0, 0, 0, 0, 5.1)], sources: [src('w1b')], loads: [R('w1b', 20)], ground: { type: 2, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' } });
  const vb = account(v, 14.175).b;
  assert.equal(vb.remainder.kind, 'inconsistent'); assert.deepEqual(vb.flags, ['mirror-mix']);
  near(vb.loads.share, 20 / 55.25274, 1e-6, 'the earth resistor against 35.25 + 20 ohm');
});

test('the far-field integral: same figure as the pattern summary, theta plus phi, and it converges under angular refinement', () => {
  const m = M({ wires: [W(0, 0, 0, 0, 0, 5.1)], sources: [src('w1b')], ground: { type: 1, height: 0 } });
  const res = MM.solve(m, 14.175), a = MM.analyzeSolved(res, m), sum = MM.patternSummary(a, m);
  const r = MM.power.radiated(res, m, { pat: a.pat });
  rel(r.power / res.Pin, sum.skyPower, 1e-12, 'against patternSummary().skyPower');
  assert.equal(r.power, r.v + r.h); assert.equal(r.domain, 'sky'); assert.deepEqual([r.de, r.da], [1, 4]);
  assert.ok(r.h < 1e-12 * r.v, 'a vertical wire radiates no phi component');
  // lossless over perfect ground: closure approaches 1 as the grid is refined (6 x 12, 3 x 6, 1 x 4, 0.5 x 1 degrees)
  const err = [[6, 12], [3, 6], [1, 4], [0.5, 1]].map(([de, da]) => Math.abs(1 - MM.power.radiated(res, m, { de, da }).power / res.Pin));
  for (let i = 1; i < err.length; i++) assert.ok(err[i] < err[i - 1], 'refinement ' + err.join(' > '));
  assert.ok(err[0] < 1e-3 && err[3] < 3e-5, err.join(', '));
  assert.throws(() => MM.power.radiated(res, m, { de: 7 }), /steps must divide/);
  // budget with the summary's figure and budget integrating by itself agree
  rel(MM.power.budget(res, m, { sky: sum.skyPower, pat: a.pat }).radiated.power, MM.power.budget(res, m, { pat: a.pat }).radiated.power, 1e-12);
});

test('without a far field the known terms are still exact and the rest is null with a reason', () => {
  const m = dipole({ loads: [R('w1c', 50)], material: 1 }), res = MM.solve(m, 14.175), b = MM.power.budget(res, m);
  assert.ok(b.loads.power > 0 && b.conductor.power > 0);
  assert.equal(b.field.power, b.accepted - b.known.power);
  assert.deepEqual(b.radiated, { power: null, share: null, domain: 'sphere', why: 'the far field was not integrated' });
  assert.equal(b.remainder.power, null); assert.equal(b.remainder.share, null); assert.equal(b.remainder.why, 'the far field was not integrated');
  assert.deepEqual(b.flags, ['not-integrated']);
  assert.throws(() => MM.power.budget({ Pin: 1, sources: [] }, m), /does not come from solve/);
});

test('the feed transformer is ideal: its loss is null with a reason, and only present when a ratio is set', () => {
  const b = account(dipole({ sources: [src('w1c', 0, 1, 49)] }), 14.175).b;
  assert.deepEqual(Object.keys(b.transformer), ['power', 'share', 'why']);
  assert.equal(b.transformer.power, null); assert.match(b.transformer.why, /ideal/);
  // the ratio changes what the feeder sees, not the power the antenna accepts
  assert.equal(b.accepted, account(dipole({}), 14.175).b.accepted);
});

/* ---------- 4. several sources ---------- */
const NEGATIVE_R = 'Negative feed resistance: this result is not physical. Usually a ground approximation is stretched too far (see any ground warning) or the segmentation is too coarse.';
const pair = (d, phase, mag = 1) => M({ wires: [0, 1].map(i => W(d * i, -5.05, 0, d * i, 5.05, 0, 40)), sources: [src('w1c'), src('w2c', phase, mag)] });
test('two phased dipoles: signed power per source, the total is what is accepted, and a source that absorbs is said to absorb', () => {
  const { res, b } = account(pair(2.6, 135), 14.175);
  near(b.sources.items[0].power, 13.2503e-3, 1e-7); near(b.sources.items[1].power, -0.0838e-3, 1e-7);
  assert.deepEqual(b.sources.items.map(s => s.pos), ['w1c', 'w2c']); assert.equal(b.sources.omitted, 0);
  assert.equal(b.accepted, res.sources[0].P + res.sources[1].P); assert.equal(b.accepted, res.Pin);
  assert.equal(b.passive, true);
  near(b.sources.items[0].share + b.sources.items[1].share, 1, 1e-15);
  assert.ok(b.sources.items[1].share < 0);
  // the far field confirms the total: a real, passive condition
  near(b.radiated.share, 1, 1e-3);
  assert.deepEqual(b.flags, ['source-absorbs']);
  assert.match(b.notes[0], /^Source w2c takes power out of the system/);
  // the far field agrees with the total, so nothing is said against the split, and nothing needs explaining
  assert.doesNotMatch(b.notes.join(' '), /not reliable/); assert.ok(!('why' in b.sources));
  // the solver's own warning is unchanged
  assert.deepEqual(res.warnings, [NEGATIVE_R]);
});

test('two sources: equal drive splits equally, and the shares do not depend on the common level or phase', () => {
  const eq = account(pair(2.6, 180), 14.175).b;
  near(eq.sources.items[0].share, 0.5, 1e-12); near(eq.sources.items[1].share, 0.5, 1e-12);
  assert.deepEqual(eq.flags, []);
  const base = account(pair(5.29, 90), 14.175).b;
  const m = pair(5.29, 90); m.sources = [src('w1c', 40, 3), src('w2c', 130, 3)];
  const scaled = account(m, 14.175).b;
  rel(scaled.accepted, 9 * base.accepted, 1e-12, 'power goes with the square of the voltage');
  for (const i of [0, 1]) near(scaled.sources.items[i].share, base.sources.items[i].share, 1e-12);
  near(scaled.radiated.share, base.radiated.share, 1e-12);
});

test('a source on a line port and a second source elsewhere: line loss, both sources and the far field add up', () => {
  const m = M({ wires: [W(0, -5, 0, 0, 5, 0, 20), W(4, -5, 0, 4, 5, 0, 20), W(-6, -5, 0, -6, 5, 0, 20)], sources: [src('w1c'), src('w3c', 60, 0.7)],
    tls: [{ p1: 'w1c', p2: 'w2c', z0: 75, vf: 0.8, len: 6, rev: true, loss: 4, lossF: 10 }] });
  const { res, b } = account(m, 14.175);
  assert.equal(res.warnings.length, 0);
  assert.equal(b.accepted, res.sources[0].P + res.sources[1].P);
  assert.ok(b.lines.power > 0 && b.lines.share > 0.01, 'line loss ' + b.lines.share);
  assert.equal(b.known.power, b.lines.power);
  // lossless wires in free space: what the line does not take is radiated
  near(b.lines.share + b.radiated.share, 1, 1e-3);
  assert.deepEqual(b.flags, []);
});

// Two lossless 10 m wires 50 mm apart with 20 and 80 segments, driven in the weakest mode of their two-port
// (validation/power-close-wire.test.js derives this drive): the solved system returns power.
const CLOSE = M({ wires: [W(-5, 0, 0, 5, 0, 0, 20), W(-5, 0.05, 0, 5, 0.05, 0, 80)], sources: [src('w1c', -0.6285055, 0.7184189767), src('w2c', 180, 0.6956106482)] });
test('a solution that is not passive: the total is reported as it is, no share of anything is given, and it is flagged', () => {
  const { res, b } = account(CLOSE, 14.175);
  rel(b.accepted, -1.570230533e-6, 1e-6); assert.equal(b.accepted, res.Pin);
  assert.equal(b.passive, false);
  near(b.sources.items[0].power, 1.17671e-5, 1e-10); near(b.sources.items[1].power, -1.33373e-5, 1e-10);
  for (const t of [b.sources.items[0], b.sources.items[1], b.loads, b.conductor, b.insulation, b.lines, b.known, b.field, b.radiated, b.remainder, b.ground]) assert.equal(t.share, null);
  // the far field still carries power away, so the two paths disagree by more than the total
  assert.ok(b.radiated.power > 0, 'far field ' + b.radiated.power);
  assert.equal(b.remainder.power, b.field.power - b.radiated.power);
  assert.ok(b.remainder.power < b.accepted);
  assert.deepEqual(b.flags, ['non-passive']);
  assert.match(b.notes[0], /not passive and no shares are given/);
  assert.match(b.notes[0], /-1\.570e-6 W/);
  assert.ok(res.warnings.includes(NEGATIVE_R));
  // the figures per source stay as solved, in watts, but they are said not to be a power flow
  assert.match(b.sources.why, /not passive/); assert.match(b.sources.why, /not a flow of power/);
});

test('a passive total that the far field does not confirm: a source that seems to absorb is not presented as a finding', () => {
  // the same two wires with 80 and 160 segments, again in the weakest mode of their two-port: the total is positive,
  // but the far field holds 9 % more than the sources supply, and the split between the sources is no better than that
  const m = M({ wires: [W(-5, 0, 0, 5, 0, 0, 80), W(-5, 0.05, 0, 5, 0.05, 0, 160)], sources: [src('w1c', -0.072332954, 0.7122751829), src('w2c', 180, 0.7019003232)] });
  const { b } = account(m, 14.175);
  rel(b.accepted, 8.590388e-7, 1e-6); assert.equal(b.passive, true);
  near(b.sources.items[0].power, 2.56453e-6, 1e-11); near(b.sources.items[1].power, -1.70550e-6, 1e-11);
  near(b.radiated.share, 1.08996, 1e-5); near(b.remainder.share, -0.08996, 1e-5);
  assert.deepEqual(b.flags, ['source-absorbs', 'over-unity', 'unresolved']);
  assert.match(b.notes[0], /^Source w2c takes power out of the system/);
  assert.match(b.notes[0], /the split between the sources is not reliable/);
  assert.doesNotMatch(b.notes[0], /can be a real condition/);
  // the figures per source carry the same caution, for a reader of the data alone
  assert.match(b.sources.why, /split between the sources is not reliable/);
  // one source and a far field that does not agree: there is no split to doubt
  const one = account(M({ wires: [W(-5, 0, 0, 5, 0, 0, 20), W(-5, 0.05, 0, 5, 0.05, 0, 80)], sources: [src('w1c')] }), 14.175).b;
  assert.deepEqual(one.flags, ['over-unity', 'unresolved']); assert.ok(!('why' in one.sources));
});

/* ---------- 5. bounded, plain data ---------- */
test('lists are bounded: at most 32 entries per kind (or opts.max), the largest, in model order; totals cover everything', () => {
  // 40 short wires in a line, a resistor in each, fed in the middle
  const n = 40, wires = Array.from({ length: n }, (_, i) => W(0, i * 0.5, 0, 0, (i + 1) * 0.5, 0, 2));
  const m = M({ wires, sources: [src('w20e')], loads: wires.map((_, i) => R('w' + (i + 1) + 'c', 1 + i % 3)) });
  const res = MM.solve(m, 14.175), b = MM.power.budget(res, m);
  assert.equal(MM.power.LIST, 32);
  assert.equal(b.loads.items.length, 32); assert.equal(b.loads.omitted, 8);
  const idx = b.loads.items.map(l => l.index);
  assert.deepEqual(idx, idx.slice().sort((x, y) => x - y), 'model order');
  const all = MM.power.budget(res, m, { max: 1000 });
  assert.equal(all.loads.items.length, 40); assert.equal(all.loads.omitted, 0);
  rel(b.loads.power, all.loads.items.reduce((s, l) => s + l.power, 0), 1e-12, 'the total covers the omitted entries');
  const listed = Math.min(...b.loads.items.map(l => l.power)), left = all.loads.items.filter(l => !idx.includes(l.index)).map(l => l.power);
  assert.ok(Math.max(...left) <= listed, 'the omitted entries are the smallest');
  const five = MM.power.budget(res, m, { max: 5 });
  assert.equal(five.loads.items.length, 5); assert.equal(five.loads.omitted, 35);
});

test('the account is plain data, the same on every call, and leaves the solve as it was', () => {
  const m = M({ wires: [W(0, -10, 8, 0, 10, 8), W(0, 10, 8, 0, 10, 3)], sources: [src('w1c', 0, 1, 4)], loads: [{ pos: 'w2c', type: 0, L: 5, C: 0, Q: 150, Qc: 0, Cp: 0, R: 0, X: 0 }, R('w2e', 5)],
    ground: { type: 2, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' }, material: 1, ins: { t: 0.8, er: 3, tand: 0.02, wires: [0] } });
  const res = MM.solve(m, 7.1), pat = MM.makePattern(res, m), before = JSON.stringify({ w: res.warnings, s: res.sources, P: res.Pin });
  const a = MM.power.budget(res, m, { pat }), b = MM.power.budget(res, m, { pat });
  assert.deepEqual(a, b);
  assert.deepEqual(JSON.parse(JSON.stringify(a)), a, 'JSON round trip');
  assert.equal(JSON.stringify({ w: res.warnings, s: res.sources, P: res.Pin }), before);
  assert.deepEqual(Object.keys(a), ['unit', 'accepted', 'passive', 'sources', 'loads', 'conductor', 'insulation', 'lines', 'known', 'field', 'radiated', 'remainder', 'ground', 'transformer', 'flags', 'notes']);
  // every part present: coil loss, copper, insulation, ground by difference, an idle load, an ideal transformer
  assert.ok(a.loads.items[0].share > 0 && a.conductor.share > 0 && a.insulation.share > 0 && a.remainder.share > 0);
  near(a.loads.share + a.conductor.share + a.insulation.share + a.radiated.share + a.remainder.share, 1, 1e-12);
  assert.deepEqual(a.flags, ['load-unconnected']);
  assert.ok(JSON.stringify(a).length < 2500, 'compact: ' + JSON.stringify(a).length + ' bytes');
});

/* ---------- 6. branch currents: a separate call ---------- */
test('branch currents are not part of the account; asked for, they give each wire end against the source current', () => {
  // a vertical fed at its foot, a radial there, and two arms of different length at the top
  const m = M({ wires: [W(0, 0, 0, 0, 0, 5, 10), W(0, 0, 5, 0, -5, 5, 10), W(0, 0, 5, 0, 4, 5, 8), W(0, 0, 0, 0, 3, 0, 6)], sources: [src('w1b')] });
  const res = MM.solve(m, 14.175), b = MM.power.budget(res, m);
  assert.ok(!('wires' in b) && !('branches' in b) && !/"begin"/.test(JSON.stringify(b)));
  const c = MM.power.branchCurrents(res, m), s = res.sources[0];
  assert.deepEqual(c.ref, { pos: 'w1b', amps: Math.hypot(s.Ir, s.Ii) });
  assert.deepEqual(c.wires.map(w => w.id), ['w1', 'w2', 'w3', 'w4']); assert.equal(c.omitted, 0);
  const [w1, w2, w3, w4] = c.wires, z = e => [e.rel * Math.cos(e.phase * Math.PI / 180), e.rel * Math.sin(e.phase * Math.PI / 180)];
  // the source gap is the first half of w1: that is the reference
  near(w1.begin.rel, 1, 1e-12); near(w1.begin.phase, 0, 1e-9); assert.equal(w1.begin.amps, c.ref.amps);
  // free ends carry nothing
  for (const w of [w2, w3, w4]) assert.deepEqual(w.end, { amps: 0, rel: 0, phase: null });
  // Kirchhoff at the top: what arrives on w1 leaves on w2 and w3; at the foot the radial carries the feed current back
  const top = z(w1.end), a2 = z(w2.begin), a3 = z(w3.begin);
  near(top[0], a2[0] + a3[0], 1e-9); near(top[1], a2[1] + a3[1], 1e-9);
  near(w4.begin.rel, 1, 1e-9); near(Math.abs(w4.begin.phase), 180, 1e-6);
  assert.ok(w2.begin.rel > w3.begin.rel, 'the longer arm takes more of the current');
  assert.ok(w1.peak.rel >= w1.end.rel && w1.peak.amps >= w1.begin.amps);
  // bounded like the account, and limited to the user's wires on request
  assert.deepEqual(MM.power.branchCurrents(res, m, { userWires: 2 }).wires.map(w => w.id), ['w1', 'w2']);
  const two = MM.power.branchCurrents(res, m, { max: 2 });
  assert.deepEqual(two.wires.map(w => w.id), ['w1', 'w2']); assert.equal(two.omitted, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(c)), c);
});

test('branch currents: along a terminated two-wire line the current lags as line theory says, in size and in sign', () => {
  // 13.4 m of two-wire line, 0.2 m apart, 1 mm radius: Z0 = (eta / pi) acosh(D / 2a) = 635.4 ohm, fed at one end, 500 ohm at the other
  const L = 13.4, D = 0.2, RL = 500, f = 3.6, Z0 = 376.730313668 / Math.PI * Math.acosh(D / 0.002), bl = 2 * Math.PI * f / 299.792458 * L;
  const m = M({ wires: [W(0, 0, 0, L, 0, 0, 134), W(0, D, 0, L, D, 0, 134), W(0, 0, 0, 0, D, 0, 2), W(L, 0, 0, L, D, 0, 2)], sources: [src('w3c')], loads: [R('w4c', RL)] });
  const res = MM.solve(m, f), [w1, w2, w3, w4] = MM.power.branchCurrents(res, m).wires;
  // I_load / I_in = 1 / (cos bl + j (RL / Z0) sin bl): 1.173 at -51.5 degrees
  const mag = 1 / Math.hypot(Math.cos(bl), RL / Z0 * Math.sin(bl)), lag = -Math.atan2(RL / Z0 * Math.sin(bl), Math.cos(bl)) * 180 / Math.PI;
  near(mag, 1.1731, 1e-4); near(lag, -51.47, 0.01);
  // w2 leaves the feed jumper (w3 runs from wire 1 to wire 2) and arrives at the load jumper
  near(w2.begin.rel, 1, 0.01); near(w2.begin.phase, 0, 1);
  near(w2.end.rel, mag, 0.02, 'size at the far end'); near(w2.end.phase, lag, 1.5, 'lag at the far end');
  // the return conductor carries the same current the other way, and the load jumper (drawn from wire 1 to wire 2) too
  near(w1.end.rel, mag, 0.02); near(Math.abs(w1.end.phase - lag), 180, 1.5);
  near(w4.begin.rel, mag, 0.02); near(Math.abs(w4.begin.phase - lag), 180, 1.5);
  assert.equal(w3.id, 'w3');
});
