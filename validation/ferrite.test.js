// [system lane] Koen's tests from upstream Sommerwire (KoenVdH/sommerwire eb1df17, MIT), run against this edition's copy of
// his model (engine.js, the same names). Unchanged except the tests marked [adapted]: a ferrite choke is load type 4 (type 3 is the measured Z(f) table here), the chain is read from MM.systemChain and MM.feedpoint, and the account from MM.power.budget, not from upstream's analyze() and efficiency(). Simulated, not measured.
// Ununs, baluns and ferrite chokes (after Owen Duffy VK1OD, Fair-Rite data), checked against reference values
// computed independently while the model was developed.
const assert = require('node:assert/strict');
const test = require('node:test');
require('../engine.js');
const ref = require('./ferrite/reference.json');

test('every preset gives the reference numbers (120 cases)', () => {
  for (const r of ref) {
    const a = MM.xfmrAnalyze(MM.XFMR_PRESETS[r.i], r.f, [r.ZLr, r.ZLi]);
    const where = MM.XFMR_PRESETS[r.i].id + ' at ' + r.f / 1e6 + ' MHz';
    assert.ok(Math.abs(a.eta - r.eff) < 1e-9, where);
    assert.ok(Math.abs(a.core - r.core) < 1e-9 && Math.abs(a.cu - r.cu) < 1e-9 && Math.abs(a.line - r.line) < 1e-9, where);
    assert.ok(Math.hypot(a.R - r.R, a.X - r.X) < 1e-6 * Math.hypot(r.R, r.X), where);
    assert.ok(Math.abs(a.B1 * 10 - r.B) < 1e-6 * Math.max(1, r.B), where);         // 100 W
  }
});

test('a transformer at the source replaces the ideal ratio and its loss enters the chain', () => {
  const m = { freq: 7.1, wires: [{ x1: 0, y1: 0, z1: 10, x2: 20, y2: 0, z2: 10, r: 0.001, seg: 41 }, { x1: 0, y1: 0, z1: 10, x2: 0, y2: 0, z2: 9, r: 0.003, seg: 3 }],
    sources: [{ pos: 'w2b', mag: 1, phase: 0, ratio: 49 }], loads: [], material: 0, z0: 50, ground: { type: 0 }, xfmr: MM.XFMR_PRESETS[0] };
  // [adapted] the feed point is MM.feedpoint (the coax side), the unun MM.systemChain().xfmr (upstream: analyze())
  const res = MM.solve(m, 7.1), s = res.sources[0], a = Object.assign(MM.feedpoint(res, m), { xfmr: MM.systemChain(res, m).xfmr });
  const x = MM.xfmrAnalyze(MM.XFMR_PRESETS[0], 7.1e6, [s.Rant, s.Xant]);
  assert.ok(Math.abs(a.R - x.R) < 1e-9 && Math.abs(a.X - x.X) < 1e-9 && a.xfmr.eta < 1 && a.xfmr.eta > 0.5);
});

test('a ferrite choke load: impedance from the winding, loss counted as a load', () => {
  const ld = { type: 4, core: 'FT240', mix: '31', stack: 1, N: 12, Cs: 3 };   // [adapted] a ferrite choke is load type 4 here (3: measured table)
  const z = MM.chokeZ(ld, 7e6);
  assert.ok(Math.hypot(z[0], z[1]) > 1000, 'a 12-turn FT240-31 choke is kilohms on 40 m');
  const m = { freq: 7.1, wires: [{ x1: 0, y1: -10, z1: 10, x2: 0, y2: 10, z2: 10, r: 0.001, seg: 41 }, { x1: 0, y1: 0, z1: 10, x2: 0, y2: 0, z2: 0.5, r: 0.003, seg: 21 }],
    sources: [{ pos: 'w1c', mag: 1, phase: 0 }], loads: [Object.assign({ pos: 'w2c' }, ld)], material: 0, z0: 50, ground: { type: 1 } };
  // [adapted] the account is MM.power.budget (upstream: efficiency()); its remainder is ground and unresolved, by difference
  const res = MM.solve(m, 7.1), b = MM.power.budget(res, m, { pat: MM.makePattern(res, m) });
  assert.ok(b.loads.items[0].choke && b.loads.items[0].share >= 0 && b.chokes.share === b.loads.items[0].share);
  const sum = b.radiated.share + b.conductor.share + b.insulation.share + b.loads.share + b.lines.share + b.remainder.share;
  assert.ok(Math.abs(sum - 1) < 1e-9);
});

test('transformer, choke and mode survive a .maa round trip', () => {
  const m = { name: 't', freq: 7.1, wires: [{ x1: 0, y1: 0, z1: 10, x2: 20, y2: 0, z2: 10, r: 1, seg: 41 }, { x1: 0, y1: 0, z1: 10, x2: 0, y2: 0, z2: 1, r: 3, seg: 9 }],
    sources: [{ pos: 'w2e', mag: 1, phase: 0 }], loads: [{ pos: 'w2c', type: 4, core: 'FT240', mix: '31', stack: 2, N: 11, Cs: 2.5 }], tls: [], material: 1, z0: 50, comment: '',   // [adapted] type 4
    seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 }, ground: { type: 2, height: 0, eps: 13, sigma: 0.005 },
    xfmr: MM.XFMR_PRESETS[1], feed: { cable: 'RG-213', len: 20, pw: 100, duty: 0.4 } };
  const back = MM.parseMAA(MM.toMAA(m));
  assert.equal(back.xfmr.id, MM.XFMR_PRESETS[1].id); assert.equal(back.xfmr.ccomp, 'auto'); assert.equal(back.xfmr.Ns, 21);
  assert.deepEqual([back.loads[0].type, back.loads[0].mix, back.loads[0].stack, back.loads[0].N, back.loads[0].Cs], [4, '31', 2, 11, 2.5]);   // [adapted] type 4
  assert.equal(back.feed.duty, 0.4); assert.equal(back.feed.cable, 'RG-213');
});

test('core heating follows natural convection and gives N1FD\'s limits', () => {
  // N1FD (K1FQL): 6.17 W for an FT240 and 2.79 W for an FT140 of 43 material, 50 degC ambient, 130 degC Curie point
  assert.ok(Math.abs(MM.coreLimit(MM.toroid('FT240', '43', 1).surface, 130, 50) - 6.17) < 0.01);
  assert.ok(Math.abs(MM.coreLimit(MM.toroid('FT140', '43', 1).surface, 130, 50) - 2.79) < 0.01);
  const c = MM.toroid('FT240', '43', 1);
  assert.ok(Math.abs(MM.coreRise(6.17, c.surface) - 80) < 0.1);
});
