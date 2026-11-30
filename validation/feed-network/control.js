/* Sommerwire — by ON9PK Koen Van den Heuvel. Upstream material: Unlicense. Original RF.Guru fork contributions: Apache-2.0. See repository LICENSE for scope and earlier grants. */
/* Analytic controls for the measured one-port termination (load type 3). See README.md in this directory.
 *
 *   node validation/feed-network/control.js            # runs the controls, prints them and checks them against the gates
 *   node validation/feed-network/control.js --write    # also rewrites results.json
 *   node --test validation/feed-network/               # pins the gates and the stored results
 *
 * Everything here is computed: analytic impedances of ideal parts (a resistor across a capacitor, a parallel RLC),
 * transmission-line theory and the solver's own results. Nothing here is a measurement and no hardware is modelled. */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
['engine.js', 'feednet.js'].forEach(f => require(path.join(ROOT, f)));
const { MM, SWFeed } = globalThis;
const net = SWFeed.net, C = net.C;

const C0 = 299.792458, ETA = 376.730313668;   // m MHz; ohm
// what each control must hold (the test fails outside these); the stored results show how far inside they are
const GATES = {
  identity: 1e-9,      // feed impedance and load current against the two-port reduction of the unloaded wires, relative
  legacy: 0,           // a table at one of its rows against the legacy fixed R + jX: the same doubles
  lineUpTo: 14.2,      // MHz: the range where the uniform two-wire line formula is a reference for this structure
  line: 0.02,          // |Zin - Zin(line theory)| / |Zin(line theory)| up to lineUpTo
  balance: 0.002,      // |1 - (P_load + P_radiated) / P_in|, free space, lossless wire
  denseRows: 0.005     // table error of a Q = 100 resonance sampled 28 times per bandwidth, at frequencies between rows
};

/* ---------- models ---------- */
// The balanced line of the accuracy study: two 13.4 m wires 0.2 m apart, 1 mm radius, joined by 0.2 m jumpers.
// Source at the centre of the near jumper (w3c), termination at the centre of the far one (w4c). Free space, lossless.
const LINE = { length: 13.4, spacing: 0.2, radius: 0.001 };
LINE.z0 = ETA / Math.PI * Math.acosh(LINE.spacing / (2 * LINE.radius));
const lineModel = (loads, sources) => ({
  wires: [
    { x1: 0, y1: 0, z1: 0, x2: LINE.length, y2: 0, z2: 0, r: LINE.radius, seg: -1 },
    { x1: 0, y1: LINE.spacing, z1: 0, x2: LINE.length, y2: LINE.spacing, z2: 0, r: LINE.radius, seg: -1 },
    { x1: 0, y1: 0, z1: 0, x2: 0, y2: LINE.spacing, z2: 0, r: LINE.radius, seg: 2 },
    { x1: LINE.length, y1: 0, z1: 0, x2: LINE.length, y2: LINE.spacing, z2: 0, r: LINE.radius, seg: 2 }
  ],
  sources: sources || [{ pos: 'w3c', phase: 0, mag: 1, ratio: 1 }], loads: loads || [],
  ground: { type: 0, height: 0 }, material: 0, z0: 50
});
// A 10.2 m dipole in three collinear wires: source at the centre (w2c), the part under test a quarter of the way along (w2b).
const dipoleModel = loads => ({
  wires: [
    { x1: -5.1, y1: 0, z1: 0, x2: -2.55, y2: 0, z2: 0, r: 0.001, seg: -1 },
    { x1: -2.55, y1: 0, z1: 0, x2: 2.55, y2: 0, z2: 0, r: 0.001, seg: -1 },
    { x1: 2.55, y1: 0, z1: 0, x2: 5.1, y2: 0, z2: 0, r: 0.001, seg: -1 }
  ],
  sources: [{ pos: 'w2c', phase: 0, mag: 1, ratio: 1 }], loads: loads || [],
  ground: { type: 0, height: 0 }, material: 0, z0: 50
});
const fixed = (z, pos) => ({ pos, type: 1, L: 0, C: 0, Q: 0, Qc: 0, Cp: 0, R: z[0], X: z[1] });
const measured = (zf, pos) => ({ pos, type: 3, zf });

/* ---------- analytic one-ports ---------- */
// R ohm across C pF: the termination sensitivity case of the study (500 ohm with 5 pF of stray capacitance)
const rc = (f, R = 500, pF = 5) => { const b = 2 * Math.PI * f * 1e6 * pF * 1e-12 * R, d = 1 + b * b; return [R / d, -R * b / d]; };
// a parallel RLC: resonant at f0 MHz with quality q, inductance uH
function rlc(f, f0 = 14.2, q = 100, uH = 2) {
  const w0 = 2 * Math.PI * f0 * 1e6, w = 2 * Math.PI * f * 1e6, L = uH * 1e-6, Cc = 1 / (w0 * w0 * L), Rp = q * w0 * L;
  return C.div([1, 0], [1 / Rp, w * Cc - 1 / (w * L)]);
}
const ROWS = [1.8, 3.5, 5.3, 7.1, 10.1, 14.2, 18.1, 21.2, 24.9, 28.5];           // the table's own frequencies
const BETWEEN = [2.65, 6.2, 12.15, 16.15, 23.05, 26.7];                           // frequencies between rows
const rel = (a, b) => C.abs(C.sub(a, b)) / C.abs(b);
const feed = r => [r.sources[0].R, r.sources[0].X];
const gapCurrent = (r, pos) => { const loc = MM.locate(r.mesh, pos); return [r.halfRe[loc.half], r.halfIm[loc.half]]; };

/* 1. Exact: the loaded solve against the two-port reduction of the unloaded wires.
 *    Two legacy solves with a second source in the termination gap give the admittances Y11, Y12, Y21, Y22 of the wires
 *    between the two gaps. A series impedance ZL in gap 2 is V2 = -ZL I2, so
 *      Yin = Y11 - Y12 Y21 ZL / (1 + Y22 ZL)   and   I2 = Y21 V1 / (1 + Y22 ZL).
 *    This is linear algebra on the solver's own matrix (no line theory), and it never uses load type 3. */
function identity() {
  const zf = ROWS.map(f => [f, ...rc(f)]);
  return ROWS.concat(BETWEEN).sort((a, b) => a - b).map(f => {
    const y = v => MM.solve(lineModel([], [{ pos: 'w3c', mag: v[0], phase: 0 }, { pos: 'w4c', mag: v[1], phase: 0 }]), f).sources.map(s => [s.Ir, s.Ii]);
    const [y11, y21] = y([1, 0]), [y12, y22] = y([0, 1]), zl = SWFeed.zAt(zf, f), den = C.add([1, 0], C.mul(y22, zl));
    const zWant = C.div([1, 0], C.sub(y11, C.div(C.mul(C.mul(y12, y21), zl), den))), iWant = C.div(y21, den);
    const r = MM.solve(lineModel([measured(zf, 'w4c')]), f), z = feed(r), i = gapCurrent(r, 'w4c');
    return { f, row: ROWS.includes(f), zl, z, zReduction: zWant, zRel: rel(z, zWant), iLoad: i, iReduction: iWant, iRel: rel(i, iWant), reciprocity: rel(y12, y21) };
  });
}

/* 2. A table at one of its own rows is the legacy fixed R + jX of that row: the same doubles for the feed and every current. */
function legacy() {
  const zf = ROWS.map(f => [f, ...rc(f)]);
  return ROWS.map(f => {
    const a = MM.solve(lineModel([measured(zf, 'w4c')]), f), b = MM.solve(lineModel([fixed(rc(f), 'w4c')]), f);
    let worst = Math.max(Math.abs(a.sources[0].R - b.sources[0].R), Math.abs(a.sources[0].X - b.sources[0].X), Math.abs(a.Pin - b.Pin));
    for (let k = 0; k < a.halfRe.length; k++) worst = Math.max(worst, Math.abs(a.halfRe[k] - b.halfRe[k]), Math.abs(a.halfIm[k] - b.halfIm[k]));
    return { f, largestDifference: worst };
  });
}

/* 3. Physics: the line terminated in the complex table against Zin = Z0 (ZL + j Z0 tan bl) / (Z0 + j ZL tan bl),
 *    with Z0 = (eta/pi) acosh(D/2a) and the free-space wavelength. Gated up to GATES.lineUpTo; reported above it. */
function lineTheory() {
  const zf = ROWS.map(f => [f, ...rc(f)]);
  return ROWS.map(f => {
    const r = MM.solve(lineModel([measured(zf, 'w4c')]), f), z = feed(r), zl = rc(f);
    const want = net.zin(net.line(LINE.z0, [0, 2 * Math.PI * f / C0 * LINE.length]), zl), g = v => C.div(C.sub(v, [LINE.z0, 0]), C.add(v, [LINE.z0, 0]));
    const il = C.abs(gapCurrent(r, 'w4c')), pLoad = 0.5 * zl[0] * il * il, pRad = MM.makePattern(r, lineModel()).powerRatio();
    return { f, segments: r.N, zl, z, zLine: want, zRel: rel(z, want), gammaDiff: C.abs(C.sub(g(z), g(want))), gated: f <= GATES.lineUpTo, loadShare: pLoad / r.Pin, radiatedShare: pRad };
  });
}

/* 4. Power balance on a radiating wire, free space, lossless: what enters at the feed is dissipated in the measured
 *    part (R(f) |I|^2 / 2 with the solved gap current) or radiated (the far field integrated over the sphere). */
const LOSSY = [[7, 120, -300], [14.2, 300, 150], [21.3, 700, 40], [28.4, 90, 400]];
function balance() {
  const out = [];
  for (const [name, zf] of [['lossy', LOSSY], ['reactive', LOSSY.map(p => [p[0], 0, p[2]])]]) for (const f of [7, 10.6, 14.2, 17.75, 21.3, 28.4]) {
    const m = dipoleModel([measured(zf, 'w2b')]), r = MM.solve(m, f), zl = SWFeed.zAt(zf, f), il = C.abs(gapCurrent(r, 'w2b'));
    const loadShare = 0.5 * zl[0] * il * il / r.Pin, radiatedShare = MM.makePattern(r, m).powerRatio();
    out.push({ table: name, f, zl, z: feed(r), loadShare, radiatedShare, closure: loadShare + radiatedShare });
  }
  return out;
}

/* 5. How dense the rows must be: a parallel RLC with Q = 100 at 14.2 MHz (142 kHz wide) in the dipole, sampled every
 *    step kHz from 13.2 to 15.2 MHz, against the same impedance given exactly (as a fixed R + jX) at frequencies
 *    close to resonance that are not rows. Straight lines between rows cut the corners of a resonance. */
function density() {
  const F0 = 14.2, AT = [-52.5, -12.5, -2.5, 2.5, 12.5, 52.5].map(k => +(F0 + k / 1000).toFixed(4));
  return [100, 20, 5].map(step => {
    const n = Math.round(2000 / step), zf = Array.from({ length: n + 1 }, (_, i) => { const f = +(13.2 + i * step / 1000).toFixed(4); return [f, ...rlc(f)]; });
    let table = 0, feedErr = 0;
    for (const f of AT) {
      const exact = rlc(f);
      table = Math.max(table, rel(SWFeed.zAt(zf, f), exact));
      feedErr = Math.max(feedErr, rel(feed(MM.solve(dipoleModel([measured(zf, 'w2b')]), f)), feed(MM.solve(dipoleModel([fixed(exact, 'w2b')]), f))));
    }
    return { stepKHz: step, rows: n + 1, rowsPerBandwidth: +(142 / step).toFixed(2), tableError: table, feedError: feedErr };
  });
}

function run() {
  return {
    note: 'Computed controls for load type 3 (measured one-port termination). Analytic ideal parts and the solver only: no measurement, no hardware.',
    line: { lengthM: LINE.length, spacingM: LINE.spacing, radiusM: LINE.radius, z0: LINE.z0, termination: '500 ohm across 5 pF (analytic), rows at ' + ROWS.join(', ') + ' MHz' },
    gates: GATES,
    identity: identity(), legacy: legacy(), lineTheory: lineTheory(), balance: balance(), density: density()
  };
}
// the largest figure of each control, as the gates read them
function summary(res) {
  const max = (list, key) => list.reduce((m, r) => Math.max(m, r[key]), 0);
  const inRange = res.lineTheory.filter(r => r.gated), above = res.lineTheory.filter(r => !r.gated);
  return {
    identityZ: max(res.identity, 'zRel'), identityI: max(res.identity, 'iRel'), legacy: max(res.legacy, 'largestDifference'),
    line: max(inRange, 'zRel'), lineAbove: max(above, 'zRel'),
    balance: res.balance.reduce((m, r) => Math.max(m, Math.abs(1 - r.closure)), 0),
    denseRows: res.density.find(d => d.stepKHz === 5).tableError
  };
}
function failures(res) {
  const s = summary(res), bad = [];
  if (!(s.identityZ <= GATES.identity)) bad.push('feed impedance against the two-port reduction: ' + s.identityZ);
  if (!(s.identityI <= GATES.identity)) bad.push('load current against the two-port reduction: ' + s.identityI);
  if (!(s.legacy <= GATES.legacy)) bad.push('a table at its own row against the legacy fixed load: ' + s.legacy);
  if (!(s.line <= GATES.line)) bad.push('line theory up to ' + GATES.lineUpTo + ' MHz: ' + s.line);
  if (!(s.balance <= GATES.balance)) bad.push('power balance: ' + s.balance);
  if (!(s.denseRows <= GATES.denseRows)) bad.push('dense rows: ' + s.denseRows);
  return bad;
}

module.exports = { run, summary, failures, GATES, LINE, lineModel, dipoleModel, rc, rlc };

if (require.main === module) {
  const res = run(), s = summary(res), pct = v => (100 * v).toFixed(3) + ' %', z = v => v[0].toFixed(2) + (v[1] < 0 ? ' - j' : ' + j') + Math.abs(v[1]).toFixed(2);
  console.log('Two-wire line, Z0 = ' + LINE.z0.toFixed(1) + ' ohm, terminated in the table of 500 ohm across 5 pF');
  console.log('  f MHz   Zin solver            Zin line theory       |dZ|/|Z|   load   radiated');
  res.lineTheory.forEach(r => console.log('  ' + r.f.toFixed(1).padStart(5) + '   ' + z(r.z).padEnd(20) + '  ' + z(r.zLine).padEnd(20) + '  ' + pct(r.zRel).padStart(8) + (r.gated ? ' ' : '*') + '  ' + r.loadShare.toFixed(4) + '  ' + r.radiatedShare.toFixed(4)));
  console.log('  * above ' + GATES.lineUpTo + ' MHz the uniform-line formula is not a reference for this structure; reported, not gated');
  console.log('Against the two-port reduction of the unloaded wires (exact): feed impedance ' + s.identityZ.toExponential(2) + ', load current ' + s.identityI.toExponential(2) + ' (relative, ' + res.identity.length + ' frequencies)');
  console.log('A table at its own rows against the legacy fixed R + jX: largest difference ' + s.legacy);
  console.log('Dipole power balance (load + radiated over input):');
  res.balance.forEach(r => console.log('  ' + r.table.padEnd(8) + ' ' + r.f.toFixed(2).padStart(6) + ' MHz  ZL ' + z(r.zl).padEnd(18) + ' load ' + r.loadShare.toFixed(5) + '  radiated ' + r.radiatedShare.toFixed(5) + '  sum ' + r.closure.toFixed(5)));
  console.log('Row density on a Q = 100 resonance (142 kHz wide):');
  res.density.forEach(d => console.log('  every ' + String(d.stepKHz).padStart(3) + ' kHz (' + d.rows + ' rows, ' + d.rowsPerBandwidth + ' per bandwidth): table error ' + pct(d.tableError) + ', feed impedance error ' + pct(d.feedError)));
  const bad = failures(res);
  if (process.argv.includes('--write')) {
    fs.writeFileSync(path.join(__dirname, 'results.json'), JSON.stringify(res, null, 1) + '\n');
    console.log('wrote results.json');
  }
  if (bad.length) { console.error('OUTSIDE THE GATES:\n  ' + bad.join('\n  ')); process.exit(1); }
  console.log('All controls are inside their gates.');
}
