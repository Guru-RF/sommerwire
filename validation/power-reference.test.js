// Energy account (MM.power), reference fixtures 4: the same structures in another program, nec2c (NEC-2).
// These are program comparisons, not measurements, and no column is a calibrated value. The feed sits at the same
// point in both programs. For nec2c two figures are kept apart: the RAW impedance it prints, and the NORMALISED one,
// raw x balance, where balance is the share of its own input power that nec2c's output accounts for (far field plus
// structure loss). A balance below one means the printed input power, and with it the impedance, is not that of the
// currents and fields nec2c prints; normalising is a hypothesis about that, not a correction that is known to hold.
//   validation/power/reference/     decks and results.json, written by validation/power/nec2c-reference.js
//   validation/nec2c/decks/balance/ decks and nec2c outputs archived by validation/nec2c/scripts/necbal.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const F = require('./power/fixtures.js');
const MM = F.MM;

const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, (what || '') + ': ' + a + ' vs ' + b + ' (tolerance ' + tol + ')');
const pct = (a, b) => 100 * (a - b) / b;
const KEEP = path.join(__dirname, 'power', 'reference');
const REF = JSON.parse(fs.readFileSync(path.join(KEEP, 'results.json'), 'utf8'));
// the two sides of each pinned case: the nec2c deck (model, feed card, load card, title) and the Sommerwire model
const SIDES = {
  line: { nec: () => F.line([134, 3]), feed: [3, 2], ld: 'LD 4 4 2 2 500 0', title: 'terminated two-wire line', sw: () => F.line([134, 2]), loadWire: 4, loadSeg: 2 },
  'termiloop-matched': { nec: () => F.termiloopMatched(0.1, true), feed: [1, 1], ld: 'LD 4 5 1 1 500 0', title: 'TermiLoop far end, matched feed', sw: () => F.termiloopMatched(0.1, false), loadWire: 5, loadSeg: 1 }
};
// centre of segment k of n on a wire of a deck model
const segCentre = (w, k) => ['x', 'y', 'z'].map(a => w[a + '1'] + (w[a + '2'] - w[a + '1']) * (k - 0.5) / w.seg);

test('the pinned nec2c results name their program, and both programs have the same wires, feed point and load point', () => {
  assert.equal(REF.kind, 'program comparison, not measurement');
  assert.equal(REF.program, 'nec2c 1.3'); assert.equal(REF.repository, F.NEC2C.repository);
  assert.equal(REF.commit, '55be1e0e3fe5ee9dad4ce6050711450d19c562fd'); assert.equal(REF.commit, F.NEC2C.commit);
  assert.equal(REF.binarySha256, '4418bd1cf215ca82a06dad7681a293a67a3e96ab51f0233fa5359a23489d060b');
  assert.deepEqual(Object.keys(REF.cases), ['line-1.85', 'line-3.6', 'line-7.1', 'line-14.175', 'line-28.5', 'term-7.1', 'term-14.175']);
  for (const [id, c] of Object.entries(REF.cases)) {
    const side = SIDES[c.fixture], nec = side.nec(), sw = side.sw();
    // the balance is what the file says it is: far field plus structure loss (here the 500 ohm resistor) over input
    near(c.balance, c.radFrac + c.lossFrac, 1e-12, id + ': balance'); assert.ok(c.lossFrac > 0.25 && c.inputW > 0, id);
    // the archived deck is the fixture, card for card
    assert.equal(fs.readFileSync(path.join(KEEP, c.deck), 'utf8'), F.deck(nec, c.f, side.feed, [side.ld], side.title), id + ': deck');
    // same wires; only the segment count of the feed and load pieces differs, so that both have a node or a segment
    // centre at the same point
    const ends = m => m.wires.map(w => [w.x1, w.y1, w.z1, w.x2, w.y2, w.z2, w.r]);
    assert.deepEqual(ends(sw), ends(nec), id + ': wires');
    const mesh = MM.solve(sw, c.f).mesh;
    const feedNec = segCentre(nec.wires[side.feed[0] - 1], side.feed[1]), loadNec = segCentre(nec.wires[side.loadWire - 1], side.loadSeg);
    MM.portPoint(mesh, sw.sources[0].pos).forEach((x, i) => near(x, feedNec[i], 1e-12, id + ': feed point'));
    MM.portPoint(mesh, sw.loads[0].pos).forEach((x, i) => near(x, loadNec[i], 1e-12, id + ': load point'));
    assert.equal(sw.loads[0].R, 500); assert.equal(sw.sources[0].ratio, 1); assert.equal(sw.material, 0); assert.equal(sw.ground.type, 0);
  }
});

test('terminated two-wire line: nec2c accounts for all of its input power, and the two programs agree as printed', () => {
  // MHz: nec2c raw ohms, Sommerwire ohms (0.1 m segments)
  const pin = { 1.85: [[553.56, 117.34], [552.063, 113.378]], 3.6: [[694.69, 150.82], [688.971, 145.814]], 7.1: [[729.27, -141.41], [729.554, -140.832]],
    14.175: [[648.11, 151.26], [636.217, 137.915]], 28.5: [[785.61, -95.698], [788.702, -94.219]] };
  for (const f of [1.85, 3.6, 7.1, 14.175, 28.5]) {
    const c = REF.cases['line-' + f], { res, b } = F.account(SIDES.line.sw(), f), s = res.sources[0], what = f + ' MHz';
    assert.deepEqual(c.z, pin[f][0], what + ' nec2c raw'); near(s.R, pin[f][1][0], 1e-3, what); near(s.X, pin[f][1][1], 1e-3, what);
    // nec2c: resistor plus far field is its input power within 15 ppm, so raw and normalised are the same figure
    near(c.balance, 1, 1.5e-5, what + ' nec2c balance');
    F.normalised(c).forEach((x, i) => near(x, c.z[i], 0.01, what + ' normalised = raw'));
    // the two programs: resistance within 2 %, reactance within 14 ohm (2 % of Z0), the resistor's share within
    // 20 ppm and the radiated share within 1 % of its small value
    near(pct(s.R, c.z[0]), 0, 2, what + ' R, percent'); near(s.X, c.z[1], 14, what + ' X');
    near(b.loads.share, c.lossFrac, 2e-5, what + ' resistor share');
    near(b.radiated.share / c.radFrac, 1, 0.01, what + ' radiated share');
    near(b.loads.share + b.radiated.share, 1, 3e-6, what + ' Sommerwire closure');
  }
});

test('TermiLoop far end, matched feed: nec2c loses 7 % and 3 % of its input power; raw and normalised are both recorded', () => {
  // free space, lossless, no transformer, 0.1 m segments, fed in the middle of a 0.2 m piece of wire 1 at (0.1, 0, 12)
  // MHz: nec2c raw ohms, balance, Sommerwire ohms, Sommerwire closure, R difference raw and normalised in percent,
  //      resistor share: nec2c raw, nec2c over its balance, Sommerwire
  const pin = { 7.1: { raw: [203.55, -16.046], balance: 0.9276, sw: [187.617, 10.887], closure: 0.99989, dRraw: -7.83, dRnorm: -0.64, load: [0.2560, 0.2760, 0.2548] },
    14.175: { raw: [414.67, 195.7], balance: 0.9703, sw: [376.136, 149.731], closure: 0.99963, dRraw: -9.29, dRnorm: -6.52, load: [0.7283, 0.7505, 0.6803] } };
  for (const f of [7.1, 14.175]) {
    const c = REF.cases['term-' + f], p = pin[f], { res, b } = F.account(SIDES['termiloop-matched'].sw(), f), s = res.sources[0], n = F.normalised(c), what = f + ' MHz';
    assert.equal(res.N, 352, what); assert.deepEqual(res.warnings, [], what);
    assert.deepEqual(c.z, p.raw, what + ' nec2c raw'); near(c.balance, p.balance, 5e-5, what + ' nec2c balance');
    near(s.R, p.sw[0], 1e-3, what); near(s.X, p.sw[1], 1e-3, what);
    // Sommerwire: resistor plus far field is the accepted power within 0.04 %; nec2c: 7.2 % and 3.0 % are missing
    near(b.loads.share + b.radiated.share, p.closure, 1e-5, what + ' Sommerwire closure'); assert.deepEqual(b.flags, []);
    assert.ok(1 - c.balance > 60 * Math.abs(1 - b.loads.share - b.radiated.share), what + ': the reference output balances far worse than the result it is compared with');
    // resistance: raw against normalised
    near(pct(s.R, c.z[0]), p.dRraw, 0.01, what + ' R against raw'); near(pct(s.R, n[0]), p.dRnorm, 0.01, what + ' R against normalised');
    // the resistor's share of the input power
    near(c.lossFrac, p.load[0], 5e-5, what + ' nec2c resistor share'); near(c.lossFrac / c.balance, p.load[1], 5e-5, what + ' nec2c resistor share over its balance');
    near(b.loads.share, p.load[2], 5e-5, what + ' Sommerwire resistor share');
  }
  // What the record shows and does not show: on 40 m normalising moves the resistance difference from -7.8 % to
  // -0.6 %; on 20 m it leaves -6.5 %, and the reactance stays 26 and 40 ohm apart on the two bands. Neither nec2c
  // column is a reference to tune against.
  const c7 = REF.cases['term-7.1'], s7 = F.account(SIDES['termiloop-matched'].sw(), 7.1).res.sources[0];
  near(s7.X - F.normalised(c7)[1], 25.8, 0.1, '7.1 MHz X against normalised');
});

test('DX Commander over perfect ground, archived decks: nec2c balance 0.81 and 0.78; closure cannot see a segmentation error', () => {
  const dir = path.join(F.ROOT, 'validation', 'nec2c', 'decks', 'balance');
  // MHz: nec2c raw ohms and balance; Sommerwire on the deck's own 0.1 m segments, and with a fine automatic taper
  const pin = { 7.1: { raw: [46.535, -13.791], balance: 0.81121, norm: [37.750, -11.187], same: [37.326, -13.437], fine: [37.674, -11.092], N: [1141, 652] },
    14.175: { raw: [57.99, 22.765], balance: 0.78151, norm: [45.320, 17.791], same: [38.366, 4.920], fine: [45.084, 18.659], N: [1141, 1103] } };
  for (const f of [7.1, 14.175]) {
    const tag = 'b-19-' + f + '-35', p = pin[f], what = f + ' MHz';
    const d = F.fromDeck(fs.readFileSync(path.join(dir, tag + '.nec'), 'utf8')), n = F.readOut(fs.readFileSync(path.join(dir, tag + '.out'), 'utf8'), d.feed);
    assert.equal(d.f, f); assert.equal(d.feed, 19); assert.equal(d.model.wires.length, 35); assert.equal(d.model.ground.type, 1);
    assert.deepEqual(n.z, p.raw, what + ' nec2c raw'); near(n.balance, p.balance, 1e-5, what + ' nec2c balance'); assert.equal(n.lossFrac, 0);
    F.normalised(n).forEach((x, i) => near(x, p.norm[i], 1e-3, what + ' nec2c normalised'));
    // the feed: nec2c drives the one segment of the 60 mm wire between the two hubs, centred at (0, 0, 0.08);
    // Sommerwire gets two segments on that wire and the source on the node between them, the same point
    const m = d.model; assert.equal(m.wires[18].seg, 1); m.wires[18].seg = 2; m.sources[0].pos = 'w19c';
    const same = F.account(m, f), s = same.res.sources[0];
    MM.portPoint(same.res.mesh, 'w19c').forEach((x, i) => near(x, segCentre(d.model.wires[18], 1.5)[i], 1e-12, what + ' feed point'));
    assert.equal(same.res.N, p.N[0]); near(s.R, p.same[0], 1e-3, what); near(s.X, p.same[1], 1e-3, what);
    const fineModel = JSON.parse(JSON.stringify(m)); fineModel.wires.forEach(w => { w.seg = -1; }); fineModel.seg = { dm1: 1600, dm2: 160, sc: 2, ec: 1 };
    const fine = F.account(fineModel, f), sf = fine.res.sources[0];
    assert.equal(fine.res.N, p.N[1]); near(sf.R, p.fine[0], 1e-3, what); near(sf.X, p.fine[1], 1e-3, what);
    // nec2c's far field holds 81 % and 78 % of its input power; Sommerwire's holds all of it, in both meshes
    for (const r of [same, fine]) { near(r.b.radiated.share, 1, 2e-4, what + ' Sommerwire closure'); assert.deepEqual(r.b.flags, []); assert.equal(r.b.remainder.kind, 'unresolved'); }
    // the fine mesh agrees with the normalised nec2c figure within 0.6 % in resistance and 1 ohm in reactance; from
    // the raw one it is 19 % and 22 % away
    near(pct(sf.R, F.normalised(n)[0]), 0, 0.6, what + ' fine mesh against normalised'); near(sf.X, F.normalised(n)[1], 1, what + ' fine mesh X against normalised');
    assert.ok(pct(sf.R, n.z[0]) < -19, what + ' fine mesh against raw');
  }
  // Recorded limitation: on 20 m the deck's own 0.1 m segments give 38.4 ohm where the fine mesh gives 45.1 (-14.9 %),
  // and the account closes within 0.02 % for both. An energy balance that closes says the currents and their far field
  // agree; it does not say the currents are converged.
  const d = F.fromDeck(fs.readFileSync(path.join(dir, 'b-19-14.175-35.nec'), 'utf8'));
  near(pct(pin[14.175].same[0], pin[14.175].fine[0]), -14.9, 0.1, 'same mesh against fine mesh, percent'); assert.equal(d.model.wires[18].seg, 1);
  // the simple ground plane of the same archive (one vertical, 16 radials): nec2c's balance is 0.985 there, so the
  // loss of balance belongs to the hub of the DX Commander, not to nec2c over perfect ground as such
  const g = F.fromDeck(fs.readFileSync(path.join(dir, 'b-1-7.1-17.nec'), 'utf8')), gn = F.readOut(fs.readFileSync(path.join(dir, 'b-1-7.1-17.out'), 'utf8'), g.feed);
  near(gn.balance, 0.98504, 1e-5, 'simple ground plane, nec2c balance');
});

// With a nec2c binary at hand (NEC2C=/path/to/nec2c) the pinned results are reproduced from the archived decks.
if (process.env.NEC2C) test('live: the supplied nec2c reproduces the pinned results from the archived decks', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-power-'));
  try {
    for (const [id, c] of Object.entries(REF.cases)) {
      const short = 'd' + Object.keys(REF.cases).indexOf(id);   // nec2c wants short names
      fs.copyFileSync(path.join(KEEP, c.deck), path.join(dir, short + '.nec'));
      execFileSync(process.env.NEC2C, ['-i' + short + '.nec', '-o' + short + '.out'], { cwd: dir });
      const n = F.readOut(fs.readFileSync(path.join(dir, short + '.out'), 'utf8'), SIDES[c.fixture].feed[0]);
      n.z.forEach((x, i) => near(x, c.z[i], Math.max(1e-3 * Math.abs(c.z[i]), 0.01), id + ' Z'));
      near(n.balance, c.balance, 1e-4, id + ' balance'); near(n.lossFrac, c.lossFrac, 1e-4, id + ' structure loss');
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
