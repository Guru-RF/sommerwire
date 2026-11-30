// Energy account (MM.power), reference fixtures 2: a terminated two-wire line against line theory, and the two
// TermiLoop approximations (presets 38 and 39), where the question is how the accepted power divides between the
// 500 ohm resistor, the sky and the rest. References are line theory and the closure of the account in free space;
// the TermiLoop figures as shipped are pinned results of this program, not measurements.
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('./power/fixtures.js');
const MM = F.MM;

const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, (what || '') + ': ' + a + ' vs ' + b + ' (tolerance ' + tol + ')');
const BANDS = [1.85, 3.6, 7.1, 14.175, 28.5];

test('terminated two-wire line: input impedance as line theory, and the resistor receives what the sources supply', () => {
  near(F.LINE.Z0, 635.3552, 1e-4, 'Z0 = eta/pi acosh(D/2a)');
  // [theory, Sommerwire with 0.1 m segments, Sommerwire with the automatic taper], ohms
  const pin = { 1.85: [[551.78, 115.04], [552.063, 113.378], [551.328, 111.587]], 3.6: [[688.10, 149.77], [688.971, 145.814], [687.461, 144.260]], 7.1: [[731.52, -132.50], [729.554, -140.832], [724.099, -138.703]],
    14.175: [[633.59, 152.36], [636.217, 137.915], [642.059, 141.085]], 28.5: [[796.41, -56.95], [788.702, -94.219], [777.317, -99.904]] };
  const radiated = { 1.85: 1.0023e-6, 3.6: 1.2345e-5, 7.1: 1.0243e-4, 14.175: 2.9966e-4, 28.5: 1.4170e-3 };
  for (const f of BANDS) {
    const th = F.lineTheory(f);
    near(th[0], pin[f][0][0], 0.006, f + ' MHz theory R'); near(th[1], pin[f][0][1], 0.006, f + ' MHz theory X');
    const uni = F.account(F.line([134, 2]), f), tap = F.account(F.line([-1, -1]), f);
    for (const [name, run, z, rTol, closes] of [['0.1 m segments', uni, pin[f][1], 0.01, 3e-6], ['automatic taper', tap, pin[f][2], 0.025, 3e-5]]) {
      const s = run.res.sources[0], what = f + ' MHz, ' + name;
      assert.deepEqual(run.res.warnings, [], what);
      near(s.R, z[0], 1e-3, what + ' R'); near(s.X, z[1], 1e-3, what + ' X');
      // against theory: the resistance within 1 % (taper 2.5 %); the reactance differs by the 0.2 m jumpers at the
      // two ends, which line theory leaves out: at most 40 ohm (6 % of Z0) at 28.5 MHz
      near(s.R / th[0], 1, rTol, what + ' R against theory'); near(s.X, th[1], 44, what + ' X against theory');
      // power: nothing but the resistor and a little radiation, and the two add up to what is accepted
      const b = run.b;
      assert.equal(b.loads.items.length, 1); assert.equal(b.loads.items[0].pos, 'w4c'); assert.equal(b.loads.items[0].connected, true);
      near(b.loads.share + b.radiated.share, 1, closes, what + ', closure');
      near(b.radiated.share / radiated[f], 1, 2e-3, what + ', radiated share');
      assert.equal(b.conductor.power, 0); assert.equal(b.remainder.kind, 'unresolved'); assert.deepEqual(b.flags, []);
    }
    // a line, not an antenna: the resistor takes all but 0.15 % at most
    assert.ok(uni.b.loads.share > 0.9985 && uni.b.loads.share < 1, f + ' MHz load share ' + uni.b.loads.share);
  }
  // what it does radiate grows with frequency (1 ppm on 160 m, 0.14 % on 10 m)
  for (let i = 1; i < BANDS.length; i++) assert.ok(radiated[BANDS[i]] > radiated[BANDS[i - 1]]);
});

test('branch currents: the balanced line carries no common-mode current, the TermiLoop feed drives its shield wire', () => {
  const cx = c => { const p = (c.phase || 0) * Math.PI / 180; return [c.rel * Math.cos(p), c.rel * Math.sin(p)]; };
  const sum = list => list.reduce((a, b) => [a[0] + b[0], a[1] + b[1]], [0, 0]);
  // the line: the currents on its two wires are equal and opposite at both ends
  const lm = F.line([134, 2]), lres = MM.solve(lm, 7.1), lb = MM.power.branchCurrents(lres, lm);
  for (const end of ['begin', 'end']) { const cm = sum([cx(lb.wires[0][end]), cx(lb.wires[1][end])]); near(Math.hypot(cm[0], cm[1]), 0, 1e-9, 'common-mode current at the ' + end); }
  near(lb.wires[0].begin.rel, 0.996239, 2e-6, 'line current at the source end'); near(lb.wires[0].end.rel, 1.207865, 2e-6, 'line current at the resistor end');
  // line theory for the same ratio, |I_load / I_in| = 1 / |cos(bl) + j (R / Z0) sin(bl)|
  const bl = 2 * Math.PI * 7.1 / F.C0 * F.LINE.L, ratio = 1 / Math.hypot(Math.cos(bl), F.LINE.RL / F.LINE.Z0 * Math.sin(bl));
  near(lb.wires[3].begin.rel / ratio, 1, 0.005, 'load current against line theory');

  // TermiLoop far end terminated, as shipped, 7.1 MHz: the source sits in wire 1 at the junction with the shield wire
  // (w2) and the jumper to the second top wire (w3). Kirchhoff holds there, and the shield wire carries 1.43 times
  // the source current: the feed is not balanced, which is where the radiation comes from.
  const m = F.termiloop('far'), run = F.account(m, 7.1), c = MM.power.branchCurrents(run.res, m), w = Object.fromEntries(c.wires.map(x => [x.id, x]));
  assert.equal(c.ref.pos, 'w1b'); assert.equal(c.omitted, 0); assert.deepEqual(c.wires.map(x => x.id), ['w1', 'w2', 'w3', 'w4', 'w5']);
  near(w.w1.begin.rel, 1, 1e-12, 'the source current is the reference');
  const node = sum(['w1', 'w2', 'w3'].map(id => cx(w[id].begin)));
  near(Math.hypot(node[0], node[1]), 0, 1e-12, 'Kirchhoff at the feed junction');
  near(w.w2.begin.rel, 1.4313, 1e-4, 'shield wire'); near(w.w2.begin.phase, 173.7, 0.06, 'shield wire phase');
  near(w.w3.begin.rel, 0.4509, 1e-4, 'jumper'); near(w.w3.begin.phase, -20.4, 0.06, 'jumper phase');
  assert.deepEqual(w.w2.end, { amps: 0, rel: 0, phase: null }, 'the free end of the shield wire');
  // the resistor's share from the current at the two ends of its jumper, against the account (within 1 %)
  const iL = (w.w5.begin.rel + w.w5.end.rel) / 2, rAnt = run.res.sources[0].Rant;
  near(500 * iL * iL / rAnt / run.b.loads.share, 1, 0.01, 'resistor share from the branch currents');
  // none of this is in the account itself
  assert.ok(!/"begin"/.test(JSON.stringify(run.b)));
});

test('TermiLoop approximations at 12 m: where the accepted power goes, as shipped and with nothing else to absorb it', () => {
  // shares of the accepted power: [resistor, copper, sky, ground and unresolved] as shipped (copper wire, poor ground
  // with Sommerfeld near field), then [resistor, far field] in free space with lossless wire
  const pin = {
    far: { load: 'w5c', 3.6: [[0.9935670, 0.0038938, 0.0010686, 0.0014705], [0.9977187, 0.0022243]], 7.1: [[0.2874084, 0.0081496, 0.4510608, 0.2533812], [0.2582414, 0.7422461]],
      14.175: [[0.6498655, 0.0069046, 0.1988255, 0.1444043], [0.6723599, 0.3273899]], 28.5: [[0.5073771, 0.0083839, 0.3136698, 0.1705692], [0.5056843, 0.4938309]] },
    cold: { load: 'w4c', 3.6: [[0.9944870, 0.0032287, 0.0008999, 0.0013844], [0.9980136, 0.0019538]], 7.1: [[0.9037170, 0.0066271, 0.0541896, 0.0354664], [0.9202522, 0.0798925]],
      14.175: [[0.8411190, 0.0040552, 0.0957558, 0.0590699], [0.8397345, 0.1603438]], 28.5: [[0.5445845, 0.0122835, 0.2810179, 0.1621140], [0.5562360, 0.4436076]] }
  };
  for (const which of ['far', 'cold']) {
    const m = F.termiloop(which);
    assert.equal(m.ground.type, 2); assert.equal(m.material, 1); assert.equal(m.sources[0].ratio, 4); assert.equal(m.loads.length, 1); assert.equal(m.loads[0].R, 500);
    for (const f of [3.6, 7.1, 14.175, 28.5]) {
      const what = which + ' ' + f + ' MHz', [shipped, free] = pin[which][f];
      const { res, b } = F.account(m, f);
      assert.deepEqual(res.warnings, [], what);
      [b.loads.share, b.conductor.share, b.radiated.share, b.remainder.share].forEach((x, i) => near(x, shipped[i], 2e-7, what + ' share ' + i));
      assert.equal(b.loads.items[0].pos, pin[which].load);
      // the four parts are all there is, exactly; the last one is by difference and says so
      near(b.loads.share + b.conductor.share + b.radiated.share + b.remainder.share, 1, 1e-12, what + ' sum');
      assert.equal(b.remainder.kind, 'ground+unresolved'); assert.equal(b.remainder.label, 'Ground and unresolved');
      assert.equal(b.ground.power, null); assert.match(b.ground.why, /part of the remainder/);
      assert.equal(b.transformer.power, null); assert.match(b.transformer.why, /ideal/);
      assert.equal(b.radiated.domain, 'sky'); assert.deepEqual(b.flags, []);
      // free space, lossless wire: resistor plus far field is the accepted power, within 0.05 %
      const fs = F.account(F.freeSpaceLossless(m), f).b;
      near(fs.loads.share, free[0], 2e-7, what + ' free space, resistor'); near(fs.radiated.share, free[1], 2e-7, what + ' free space, far field');
      near(fs.loads.share + fs.radiated.share, 1, 5e-4, what + ' free space, closure');
      assert.equal(fs.remainder.kind, 'unresolved'); assert.equal(fs.ground.power, 0); assert.deepEqual(fs.flags, []);
    }
  }
  // the two approximations differ where it matters: on 40 m the far-end resistor takes 29 % and the sky gets 45 %,
  // the feed-end resistor takes 90 % and the sky gets 5 %
  const far = F.account(F.termiloop('far'), 7.1).b, cold = F.account(F.termiloop('cold'), 7.1).b;
  assert.ok(far.radiated.share > 8 * cold.radiated.share && cold.loads.share > 3 * far.loads.share);
});

test('a choke at the free end of the shield wire is on no current path: the result is unchanged and the account says why', () => {
  const m = F.termiloop('far'), base = F.account(m, 7.1);
  const withChoke = JSON.parse(JSON.stringify(m)); withChoke.loads.push({ pos: 'w2e', type: 1, R: 5000, X: 0 });
  const c = F.account(withChoke, 7.1);
  assert.equal(c.res.sources[0].R, base.res.sources[0].R); assert.equal(c.res.sources[0].X, base.res.sources[0].X);
  assert.deepEqual(c.res.warnings, [], 'the solver itself says nothing');
  assert.deepEqual(c.b.flags, ['load-unconnected']);
  const choke = c.b.loads.items[1];
  assert.deepEqual([choke.pos, choke.connected, choke.power], ['w2e', false, 0]); assert.match(choke.why, /free wire end/);
  assert.match(c.b.notes.join(' '), /Load at w2e sits on a free wire end and carries no current/);
  assert.equal(c.b.loads.power, base.b.loads.power);
  // one segment in, the same resistor is on the path and takes its share
  const inLine = JSON.parse(JSON.stringify(m)); inLine.loads.push({ pos: 'w2c', type: 1, R: 5000, X: 0 });
  const d = F.account(inLine, 7.1).b;
  near(d.loads.items[1].share, 0.0811, 1e-4, 'choke resistance in the middle of the shield wire'); assert.deepEqual(d.flags, []);
});
