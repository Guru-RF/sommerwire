/* Close-wire passivity: a replay of a known stock defect. Validation only; see README.md in this folder.
 *
 * Two parallel lossless 10 m wires 50 mm apart in free space at 14.175 MHz, a centre gap on each, meshed 20 and 80
 * segments. Under the frozen historical drive the stock solver's total accepted power is negative while the solved
 * currents radiate a positive power: the two-port is not passive. This script reproduces that with the stock engine.js,
 * beside controls, and records the raw terminal values. It repairs nothing: exit 0 means the defect is still there,
 * exactly as recorded.
 *
 * Run from the repository root (an explicit command; node --test does not collect this file):
 *   node validation/close-wire-regression/replay.js [--out <record.json>] [--diagnose]
 * Exit: 0 known defect reproduced (only a completed replay exits 0); 1 a gate failed on the pinned inputs; 2 usage
 *       (--help included), IO or internal error; 3 an input differs from its pinned bytes: nothing is compared
 *       (--diagnose computes anyway, still exit 3). The --out record is written before the report is printed.
 * Simulations of an idealised geometry, not measurements. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { performance } = require('node:perf_hooks');

const ROOT = path.join(__dirname, '..', '..');
// Pinned bytes. Changing any of them is a deliberate re-record (README.md), never a routine update.
const PINS = {
  'engine.js': '37d72c408b8e1cd99050d9f794ab3c0dbf6f3e75981cb4ccd3e04b28832bf67d',
  'fourport.js': '2d90952d519353ffd525b3a220a1b4579a242c18f83ab0cf1f64071af9200969',
  'validation/close-wire-regression/fixture.json': '61a00a4a6ba513429b6602f1c5ef823129a1851baa62823de2b22ef419deba23'
};
const FIXTURE = 'validation/close-wire-regression/fixture.json';
const ETA = 376.730313668;   // free-space wave impedance, ohm, as engine.js
const PHYS = ['A', 'B'];     // physical port order, whatever the wire order
const STATUS = {
  0: ['KNOWN-DEFECT-REPRODUCED', 'The stock defect is present exactly as recorded. Nothing was repaired; this is not a correct result.'],
  1: ['GATE-FAILURE', 'A gate failed while every pinned input is unchanged: not a fix. Look at the runtime, the platform or this harness.'],
  3: ['PROVENANCE-REFUSED', 'An input differs from its pinned bytes, so the frozen record does not apply and nothing was compared. A solver change needs its own qualification, then a deliberate re-record (README.md).']
};
const DIAGNOSIS = 'An input differs from its pinned bytes, so the frozen record does not apply. Diagnosis only (--diagnose): every case and gate was computed against the frozen record anyway; nothing here is a reproduction or a fix.';
const HELP = 'usage: node validation/close-wire-regression/replay.js [--out <record.json>] [--diagnose]';

/* ---------- small helpers ---------- */
const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');
const cabs = z => Math.hypot(z[0], z[1]);
const csub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const cmul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const rel = (v, ref) => Math.abs(v / ref - 1);
const finite = (...xs) => xs.flat(Infinity).every(Number.isFinite);
const plain = x => JSON.parse(JSON.stringify(x));   // values from another context, as plain data
// a source's phasor exactly as engine.js solve() forms it from mag and phase
const phasorOf = (mag, phaseDeg) => { const ph = (+phaseDeg || 0) * Math.PI / 180; return [mag * Math.cos(ph), mag * Math.sin(ph)]; };
const sourceOf = (pos, v) => ({ pos, phase: Math.atan2(v[1], v[0]) * 180 / Math.PI, mag: Math.hypot(v[0], v[1]), ratio: 1 });

function parseArgs(argv) {
  const o = { out: null, diagnose: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out' && i + 1 < argv.length) o.out = argv[++i];
    else if (argv[i] === '--diagnose') o.diagnose = true;
    else if (argv[i] === '--help' || argv[i] === '-h') o.help = true;
    else throw new Error('unknown or incomplete argument: ' + argv[i] + '\n' + HELP);
  }
  return o;
}

/* ---------- the gates ---------- */
const gates = [];
function gate(id, caseId, pass, value, limit) {
  gates.push({ id, case: caseId, pass: pass === true, value, limit });
  return pass === true;
}

/* ---------- models and stock solves ---------- */
// the wires of validation/power/fixtures.js closeWires(d, segs), in the case's wire order, with the given sources
function modelOf(FX, c, sources) {
  const wires = c.order.map(id => {
    const w = FX.wires[id], y = w.y === 'd' ? c.d : w.y;
    return { x1: w.x1, y1: y, z1: w.z, x2: w.x2, y2: y, z2: w.z, r: w.r, seg: c.segs[id] };
  });
  return Object.assign({ wires, sources }, plain(FX.modelFields));
}
// one stock solve under physical volts { A: [re, im], B: [re, im] }; the ports are read back by physical wire
function solveCase(MM, FX, c, volts) {
  const sources = c.order.map((id, i) => sourceOf('w' + (i + 1) + 'c', volts[id]));
  const model = modelOf(FX, c, sources);
  const t0 = performance.now();
  const res = MM.solve(model, FX.frequencyMHz);
  const ms = performance.now() - t0;
  const ports = {};
  c.order.forEach((id, i) => {
    const spec = 'w' + (i + 1) + 'c', s = res.sources.find(x => x.spec === spec);
    if (!s) throw new Error(c.id + ': the solve has no source result at ' + spec);
    const V = phasorOf(sources[i].mag, sources[i].phase), I = [s.Ir, s.Ii];
    ports[id] = { wire: id, spec, Vfrozen: volts[id], source: { mag: sources[i].mag, phaseDeg: sources[i].phase }, V, I,
      P: 0.5 * (V[0] * I[0] + V[1] * I[1]), Psolver: s.P, R: s.R, X: s.X, segments: res.mesh.wireSegs[i].length };
  });
  return { model, res, ms, ports };
}
// Y[i][j]: current at physical port i for +1 V at physical port j, the other port at exactly 0 V (two stock solves)
function admittance(MM, FX, c) {
  const Y = [[null, null], [null, null]], ms = [];
  PHYS.forEach((q, j) => {
    const s = solveCase(MM, FX, c, { A: [Number(q === 'A'), 0], B: [Number(q === 'B'), 0] });
    ms.push(s.ms);
    PHYS.forEach((p, i) => { Y[i][j] = s.ports[p].I.slice(); });
  });
  return { Y, ms };
}
// eigenvalues and weakest unit eigenvector of (Y + Y^H)/2, the closed form of validation/power/fixtures.js twoPort
function hermitian2(Y) {
  const a = Y[0][0][0], b = Y[1][1][0], c = [(Y[0][1][0] + Y[1][0][0]) / 2, (Y[0][1][1] - Y[1][0][1]) / 2];
  const root = Math.hypot((a - b) / 2, c[0], c[1]), lmin = (a + b) / 2 - root, lmax = (a + b) / 2 + root;
  const v = [c, [lmin - a, 0]], norm = Math.hypot(v[0][0], v[0][1], v[1][0], v[1][1]);
  return { lmin, lmax, weakest: v.map(z => [z[0] / norm, z[1] / norm]) };
}
const reciprocity2 = Y => {
  const num = cabs(csub(Y[0][1], Y[1][0])), den = (cabs(Y[0][1]) + cabs(Y[1][0])) / 2;
  return { num, den, ratio: num / den };
};
// Re(V^H H V) with H = (Y + Y^H)/2, and Y V
function quadratic(Y, V) {
  const n = V.length, YV = [];
  let q = 0;
  for (let i = 0; i < n; i++) {
    let s = [0, 0];
    for (let j = 0; j < n; j++) {
      const p = cmul(Y[i][j], V[j]); s = [s[0] + p[0], s[1] + p[1]];
      const h = [(Y[i][j][0] + Y[j][i][0]) / 2, (Y[i][j][1] - Y[j][i][1]) / 2], hv = cmul(h, V[j]);
      q += V[i][0] * hv[0] + V[i][1] * hv[1];   // Re(conj(V_i) h V_j)
    }
    YV.push(s);
  }
  return { q, YV };
}

/* ---------- the independent far-field integral ----------
 * Point moments I_h len_h dir_h at the half-segment midpoints, F = sum p exp(+j k rhat.r), U = k^2 eta/(32 pi^2)|F_perp|^2,
 * integrated over the whole sphere: Gauss-Legendre in cos(theta) times nPhi uniform azimuths. Independent of the solver's
 * port power and of its own far-field code. */
function gaussLegendre(n) {
  if (!(Number.isInteger(n) && n >= 2 && n % 2 === 0)) throw new Error('gaussLegendre: an even number of nodes');
  const x = new Float64Array(n), w = new Float64Array(n);
  const P = z => { let p0 = 1, p1 = z; for (let k = 2; k <= n; k++) { const p2 = ((2 * k - 1) * z * p1 - (k - 1) * p0) / k; p0 = p1; p1 = p2; } return [p1, n * (z * p1 - p0) / (z * z - 1)]; };
  for (let i = 0; i < n / 2; i++) {
    let z = Math.cos(Math.PI * (i + 0.75) / (n + 0.5));
    for (let it = 0; it < 100; it++) { const [p, dp] = P(z), dz = p / dp; z -= dz; if (Math.abs(dz) <= 1e-15) break; }
    const dp = P(z)[1];
    x[i] = -z; x[n - 1 - i] = z; w[i] = w[n - 1 - i] = 2 / ((1 - z * z) * dp * dp);
  }
  if (Math.abs(w.reduce((s, v) => s + v, 0) - 2) > 1e-13) throw new Error('gaussLegendre: weights do not sum to 2');
  return { x, w };
}
function flux(res, nTheta, nPhi) {
  const H = res.mesh.halves, n = H.length, k = res.k;
  const X = new Float64Array(n), Yp = new Float64Array(n), Z = new Float64Array(n);
  const mr = [0, 1, 2].map(() => new Float64Array(n)), mi = [0, 1, 2].map(() => new Float64Array(n));
  H.forEach((h, i) => {
    X[i] = h.mid[0]; Yp[i] = h.mid[1]; Z[i] = h.mid[2];
    for (let c = 0; c < 3; c++) { mr[c][i] = res.halfRe[i] * h.len * h.seg.dir[c]; mi[c][i] = res.halfIm[i] * h.len * h.seg.dir[c]; }
  });
  const gl = gaussLegendre(nTheta);
  let sum = 0;
  for (let t = 0; t < nTheta; t++) {
    const ct = gl.x[t], st = Math.sqrt(Math.max(0, 1 - ct * ct));
    let ring = 0;
    for (let q = 0; q < nPhi; q++) {
      const ph = 2 * Math.PI * q / nPhi, ux = st * Math.cos(ph), uy = st * Math.sin(ph), uz = ct;
      const F = [0, 0, 0, 0, 0, 0];   // re x, y, z, im x, y, z
      for (let i = 0; i < n; i++) {
        const a = k * (ux * X[i] + uy * Yp[i] + uz * Z[i]), co = Math.cos(a), si = Math.sin(a);
        for (let c = 0; c < 3; c++) { F[c] += mr[c][i] * co - mi[c][i] * si; F[c + 3] += mr[c][i] * si + mi[c][i] * co; }
      }
      const dr = ux * F[0] + uy * F[1] + uz * F[2], di = ux * F[3] + uy * F[4] + uz * F[5];
      ring += F.reduce((s, v) => s + v * v, 0) - dr * dr - di * di;   // |F|^2 - |rhat.F|^2 = |F_perp|^2
    }
    sum += gl.w[t] * ring * (2 * Math.PI / nPhi);
  }
  return k * k * ETA / (32 * Math.PI * Math.PI) * sum;
}

/* ---------- one case ---------- */
function runCase(ctx, c) {
  const { MM, FP, FX, B, timing } = ctx;
  const t = timing[c.id] = {};
  const volts = c.drive === 'frozen' ? FX.drives.frozen.volts : { [c.order[0]]: [FX.drives.unit.volts, 0] };
  const run = solveCase(MM, FX, c, volts);
  t.solveMs = run.ms;
  const ids = c.order.slice().sort(), V = ids.map(id => run.ports[id].V), I = ids.map(id => run.ports[id].I);
  const Pin = run.res.Pin, Psum = ids.reduce((s, id) => s + run.ports[id].P, 0);
  const apparent = ids.reduce((s, id) => s + 0.5 * cabs(run.ports[id].V) * cabs(run.ports[id].I), 0);
  let t0 = performance.now();
  const [g1, g2] = B.fluxGrids;
  const fluxW = { [g1.join('x')]: flux(run.res, g1[0], g1[1]), [g2.join('x')]: flux(run.res, g2[0], g2[1]) };
  const fl = fluxW[g2.join('x')], flCoarse = fluxW[g1.join('x')];
  t.fluxMs = performance.now() - t0;
  t0 = performance.now();
  const pat = MM.makePattern(run.res, run.model), native = MM.power.radiated(run.res, run.model, { pat }), acc = MM.power.budget(run.res, run.model, { pat });
  t.nativeMs = performance.now() - t0;
  const out = {
    id: c.id, role: c.role, orderOf: c.orderOf || null, d: c.d, segs: c.segs, order: c.order, drive: c.drive,
    N: run.res.N, ports: run.ports, Pin, Psum, PsumBitwiseSolver: Psum === ids.reduce((s, id) => s + run.ports[id].Psolver, 0), apparent,
    flux: { W: fluxW, used: g2.join('x') },
    native: { W: native.power, v: native.v, h: native.h, de: native.de, da: native.da, domain: native.domain },
    closure: (Pin - fl) / fl,
    warnings: run.res.warnings.slice(),
    account: { passive: acc.passive, flags: acc.flags.slice(), accepted: acc.accepted, radiatedW: acc.radiated.power, remainderW: acc.remainder.power }
  };
  const K = FX.comparators[c.id.replace(/-(AB|BA)$/, '')];
  // every case
  gate('C1', c.id, run.res.N === K.N.value && c.order.every(id => run.ports[id].segments === c.segs[id]),
    { N: run.res.N, segments: Object.fromEntries(ids.map(id => [id, run.ports[id].segments])) }, { N: K.N.value, segments: c.segs });
  gate('C2', c.id, finite(V, I, ids.map(id => [run.ports[id].P, run.ports[id].Psolver]), Pin, Array.from(run.res.halfRe), Array.from(run.res.halfIm)), 'finite', 'finite');
  gate('C3', c.id, Math.abs(Psum - Pin) <= B.roundoff * apparent, Math.abs(Psum - Pin), B.roundoff * apparent);
  gate('C4', c.id, fl > 0 && Math.abs(flCoarse - fl) <= B.angularQuadrature * fl, { flux: fl, gridDiff: Math.abs(flCoarse - fl) }, { flux: '> 0', gridDiff: B.angularQuadrature * fl });
  // the admittance
  let Y, lam;
  if (c.order.length === 2) {
    t0 = performance.now();
    const adm = admittance(MM, FX, c);
    t.unitSolvesMs = adm.ms; t.admittanceMs = performance.now() - t0;
    Y = adm.Y;
    const h = hermitian2(Y), rc = reciprocity2(Y), qd = quadratic(Y, V);
    lam = h;
    out.Y = Y; out.hermitian = h; out.reciprocity = rc; out.reciprocityFourPort = plain(FP.reciprocity(Y));
    const dI = Math.max(...qd.YV.map((z, k) => cabs(csub(I[k], z)))), peakI = Math.max(...I.map(cabs));
    out.superposition = { dI, peakI, quadraticW: qd.q / 2, dW: Math.abs(Pin - qd.q / 2) };
    gate('Y1', c.id, dI <= B.roundoff * peakI, dI, B.roundoff * peakI);
    gate('Y2', c.id, Math.abs(Pin - qd.q / 2) <= B.roundoff * apparent, Math.abs(Pin - qd.q / 2), B.roundoff * apparent);
    if (c.role === 'defect') {
      const P = id => run.ports[id].P;
      gate('D1', c.id, Pin < 0, Pin, '< 0');
      gate('D2', c.id, h.lmin < 0, h.lmin, '< 0');
      gate('D3', c.id, Pin < 0 && fl > 0, { Pin, flux: fl }, 'Pin < 0 < flux');
      gate('D4.A1', c.id, rel(Pin, K.acceptedW.value) <= B.stockRel, Pin, { ref: K.acceptedW.value, rel: B.stockRel });
      gate('D4.stock', c.id, rel(Pin, K.acceptedStockW.value) <= B.stockRel, Pin, { ref: K.acceptedStockW.value, rel: B.stockRel });
      gate('D5.A1', c.id, rel(h.lmin, K.lminS.value) <= B.stockRel, h.lmin, { ref: K.lminS.value, rel: B.stockRel });
      gate('D5.stock', c.id, rel(h.lmin, K.lminStockS.value) <= B.stockRel, h.lmin, { ref: K.lminStockS.value, rel: B.stockRel });
      gate('D5.max', c.id, rel(h.lmax, K.lmaxS.value) <= B.stockRel, h.lmax, { ref: K.lmaxS.value, rel: B.stockRel });
      gate('D6.A1', c.id, rel(rc.ratio, K.reciprocity.value) <= B.stockRel, rc.ratio, { ref: K.reciprocity.value, rel: B.stockRel });
      gate('D6.stock', c.id, rel(rc.ratio, K.reciprocityStock.value) <= B.stockRel, rc.ratio, { ref: K.reciprocityStock.value, rel: B.stockRel });
      gate('D7', c.id, rel(fl, K.fluxW.value) <= B.stockRel, fl, { ref: K.fluxW.value, rel: B.stockRel });
      gate('D8', c.id, native.power > 0 && rel(native.power, K.nativeRadiatedW.value) <= B.stockNativeRel, native.power, { ref: K.nativeRadiatedW.value, rel: B.stockNativeRel });
      gate('D9', c.id, Math.abs(P('A') - K.portW.value.A) <= B.stockSourceAbs && Math.abs(P('B') - K.portW.value.B) <= B.stockSourceAbs,
        { A: P('A'), B: P('B') }, { ref: K.portW.value, abs: B.stockSourceAbs });
      gate('D10', c.id, Math.abs(Pin / (h.lmin / 2) - 1) <= B.stockSuperposition, Pin / (h.lmin / 2) - 1, B.stockSuperposition);
      if (!c.orderOf) {
        const fz = PHYS.map(id => FX.drives.frozen.volts[id]), dv = Math.max(...h.weakest.map((z, k) => cabs(csub(z, fz[k]))));
        out.driveProvenance = { weakest: h.weakest, frozen: fz, maxDiffV: dv };
        gate('D11', c.id, dv <= B.roundoff, dv, B.roundoff);
      }
      out.bitwise = { acceptedA1: Pin === K.acceptedW.value, lminA1: h.lmin === K.lminS.value, reciprocityA1: rc.ratio === K.reciprocity.value, fluxA1: fl === K.fluxW.value };
    } else if (c.role === 'safe') {
      gate('S1', c.id, rc.ratio <= B.stockZero, rc.ratio, B.stockZero);
      gate('S2', c.id, h.lmin > 0 && rel(h.lmin, K.lminS.value) <= B.stockRel && rel(h.lmax, K.lmaxS.value) <= B.stockRel,
        { lmin: h.lmin, lmax: h.lmax }, { lmin: K.lminS.value, lmax: K.lmaxS.value, rel: B.stockRel });
      gate('S3', c.id, Pin > 0, Pin, '> 0');
    } else if (c.role === 'moderate') {
      gate('M1', c.id, rel(rc.ratio, K.reciprocity.value) <= B.stockRel, rc.ratio, { ref: K.reciprocity.value, rel: B.stockRel });
      gate('M2', c.id, h.lmin > 0 && rel(h.lmin, K.lminS.value) <= B.stockRel && rel(h.lmax, K.lmaxS.value) <= B.stockRel,
        { lmin: h.lmin, lmax: h.lmax }, { lmin: K.lminS.value, lmax: K.lmaxS.value, rel: B.stockRel });
      gate('M3', c.id, Pin > 0, Pin, '> 0');
    }
  } else {
    // one port at 1 V: Y = I, and the Hermitian part is Re Y
    Y = [[I[0].slice()]];
    lam = { lmin: Y[0][0][0], lmax: Y[0][0][0] };
    out.Y = Y; out.hermitian = { lmin: lam.lmin, lmax: lam.lmax };
    gate('I1', c.id, Pin > 0 && Y[0][0][0] > 0, { Pin, reY: Y[0][0][0] }, '> 0');
    gate('I2', c.id, Math.abs(Pin - fl) <= B.closure * fl, Math.abs(Pin - fl) / fl, B.closure);
  }
  // the matrix residual and the tap's own Y (released fourport.js core on the instrumented in-memory copy)
  if (c.tap) {
    t0 = performance.now();
    let tap;
    try {
      const a = FP.core(plain(run.model), FX.frequencyMHz, c.order.map((_, i) => 'w' + (i + 1) + 'c'));
      tap = { ok: true, N: a.N, wireSegments: plain(a.wireSegments), Y: plain(a.Y), diag: plain(a.diag), timing: plain(a.timing) };
    } catch (e) { tap = { ok: false, refused: !!(e && e.refused), message: String((e && e.message) || e) }; }
    t.tapMs = performance.now() - t0;
    if (tap.ok) { t.tapInternal = tap.timing; delete tap.timing; }
    out.tap = tap;
    gate('T1', c.id, tap.ok, tap.ok ? 'answered' : tap.message, 'answered');
    if (tap.ok) {
      const idx = id => c.order.indexOf(id), ph = c.order.length === 2 ? PHYS : c.order;
      const Yt = ph.map(p => ph.map(q => tap.Y[idx(p)][idx(q)]));
      const big = Math.max(...Y.flat().map(cabs)), dY = Math.max(...Yt.flatMap((row, i) => row.map((z, j) => cabs(csub(z, Y[i][j])))));
      const lamAbs = Math.max(Math.abs(lam.lmin), Math.abs(lam.lmax)), dl = Math.abs(tap.diag.passivity.min - lam.lmin);
      tap.physicalY = Yt; tap.bitwiseY = Yt.every((row, i) => row.every((z, j) => z[0] === Y[i][j][0] && z[1] === Y[i][j][1]));
      gate('T2', c.id, tap.diag.residual.every(r => r <= B.tapResidual), tap.diag.residual, B.tapResidual);
      gate('T3', c.id, tap.diag.cond1A < B.tapCond, tap.diag.cond1A, B.tapCond);
      gate('T4', c.id, dY <= B.roundoff * big, dY, B.roundoff * big);
      gate('T5', c.id, tap.diag.passivity.checked === true && dl <= B.roundoff * lamAbs, { min: tap.diag.passivity.min, diff: dl }, B.roundoff * lamAbs);
    }
  }
  // signed-work demonstration: one source returning power on a passive two-port (fixture.demo.absorbing)
  if (c.demo === 'absorbing') {
    const YBA = Y[1][0], reBB = Y[1][1][0], m = cabs(YBA), s = m / (2 * reBB);
    gate('X1', c.id, reBB > 0, reBB, '> 0');
    const VB = [-s * YBA[0] / m, -s * YBA[1] / m];
    t0 = performance.now();
    const dm = solveCase(MM, FX, c, { A: [1, 0], B: VB });
    t.demoSolveMs = performance.now() - t0;
    const Vd = PHYS.map(id => dm.ports[id].V), qd = quadratic(Y, Vd), fd = flux(dm.res, g2[0], g2[1]);
    const appd = PHYS.reduce((acc2, id) => acc2 + 0.5 * cabs(dm.ports[id].V) * cabs(dm.ports[id].I), 0);
    out.demo = { kind: 'absorbing', volts: { A: [1, 0], B: VB }, ports: dm.ports, Pin: dm.res.Pin, fluxW: fd, closure: (dm.res.Pin - fd) / fd,
      predictedPBW: -(m * m) / (8 * reBB), quadraticW: qd.q / 2, warnings: dm.res.warnings.slice() };
    gate('X2', c.id, dm.ports.B.P < 0, dm.ports.B.P, '< 0');
    gate('X3', c.id, dm.res.Pin > 0 && fd > 0, { Pin: dm.res.Pin, flux: fd }, '> 0');
    gate('X4', c.id, Math.abs(dm.res.Pin - qd.q / 2) <= B.roundoff * appd, Math.abs(dm.res.Pin - qd.q / 2), B.roundoff * appd);
  }
  return out;
}

// the same physical pair listed in the other wire order
function orderGates(B, a, b) {
  gate('O1', b.id, a.N === b.N, { AB: a.N, BA: b.N }, 'equal');
  const peak = Math.max(...PHYS.flatMap(id => [cabs(a.ports[id].I), cabs(b.ports[id].I)]));
  const dI = Math.max(...PHYS.map(id => cabs(csub(a.ports[id].I, b.ports[id].I))));
  gate('O2', b.id, dI <= B.roundoff * peak, dI, B.roundoff * peak);
  const fa = a.flux.W[a.flux.used], fb = b.flux.W[b.flux.used];
  gate('O3', b.id, Math.abs(a.Pin - b.Pin) <= B.roundoff * a.apparent && Math.abs(fa - fb) <= B.roundoff * a.apparent,
    { dPin: Math.abs(a.Pin - b.Pin), dFlux: Math.abs(fa - fb) }, B.roundoff * a.apparent);
  const big = Math.max(...a.Y.flat().map(cabs)), dY = Math.max(...a.Y.flatMap((row, i) => row.map((z, j) => cabs(csub(z, b.Y[i][j])))));
  gate('O4', b.id, dY <= B.roundoff * big, dY, B.roundoff * big);
}

// what the sign of the work means, case by case (computed from the signs, never asserted)
function reading(P, total, fluxW) {
  const neg = Object.keys(P).filter(id => P[id] < 0);
  if (total < 0 && fluxW > 0) return 'negative total while the currents radiate outward: the solution creates power, so it is not passive' + (neg.length ? ' (port ' + neg.join(', ') + ' returns power as well)' : '');
  if (total > 0 && neg.length) return 'port ' + neg.join(', ') + ' returns power into its source while the total is positive: allowed in a passive network, power passes from one port to the other';
  if (total > 0) return 'every port supplies power and the total is positive';
  return 'total ' + total + ' W, flux ' + fluxW + ' W';
}

function main() {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (e) { console.error(e.message); return 2; }
  if (args.help) { console.log(HELP); return 2; }   // exit 0 is kept for a completed replay
  const tStart = performance.now(), timing = {};
  const record = {
    format: 'sommerwire-close-wire-regression-record/1',
    meaning: 'A replay of a known stock defect. Status KNOWN-DEFECT-REPRODUCED means the defect is present exactly as recorded, not that any result here is right.',
    status: null,
    provenance: { pins: PINS, sha256: {} },
    cases: {}, signedWork: {}, gates: null, summary: null, timing, run: null
  };
  const bytes = {};
  for (const f of Object.keys(PINS)) { bytes[f] = fs.readFileSync(path.join(ROOT, f)); record.provenance.sha256[f] = sha256(bytes[f]); }
  gate('P1', null, record.provenance.sha256['engine.js'] === PINS['engine.js'], record.provenance.sha256['engine.js'], PINS['engine.js']);
  gate('P2', null, record.provenance.sha256['fourport.js'] === PINS['fourport.js'], record.provenance.sha256['fourport.js'], PINS['fourport.js']);
  gate('P3', null, record.provenance.sha256[FIXTURE] === PINS[FIXTURE], record.provenance.sha256[FIXTURE], PINS[FIXTURE]);
  const provenanceOk = gates.every(g => g.pass);
  record.run = { node: process.version, v8: process.versions.v8, platform: process.platform + ' ' + process.arch, root: ROOT, argv: process.argv.slice(2), startedAt: new Date().toISOString() };
  if (provenanceOk || args.diagnose) {
    const FX = JSON.parse(bytes[FIXTURE].toString('utf8'));
    record.fixture = { id: FX.id, format: FX.format, status: FX.status };
    const B = Object.fromEntries(Object.entries(FX.bands).map(([k, v]) => [k, v.value]));
    // the stock engine from the hashed bytes, in a context of its own; the tap in another (as tests/four-port.test.js)
    const engineSrc = bytes['engine.js'].toString('utf8');
    const plainCtx = vm.createContext({ performance, console });
    vm.runInContext(engineSrc, plainCtx, { filename: 'engine.js' });
    const tapCtx = vm.createContext({ performance, console });
    vm.runInContext(bytes['fourport.js'].toString('utf8'), tapCtx, { filename: 'fourport.js' });
    vm.runInContext(tapCtx.SWFourPort.instrument(engineSrc), tapCtx, { filename: 'engine.js (instrumented in memory)' });
    const ctx = { MM: plainCtx.MM, FP: tapCtx.SWFourPort, FX, B, timing };
    for (const c of FX.cases) record.cases[c.id] = runCase(ctx, c);
    for (const c of FX.cases) if (c.orderOf) orderGates(B, record.cases[c.orderOf], record.cases[c.id]);
    for (const id of ['RCW-BAD-AB', 'SAFE-80-80-AB', 'MOD-1M-AB']) {
      const r = record.cases[id], P = Object.fromEntries(PHYS.map(p => [p, r.ports[p].P])), fl = r.flux.W[r.flux.used];
      record.signedWork[id + ' (frozen drive)'] = { P, total: r.Pin, flux: fl, reading: reading(P, r.Pin, fl), solverWarnings: r.warnings };
    }
    const dm = record.cases['SAFE-80-80-AB'].demo, Pd = Object.fromEntries(PHYS.map(p => [p, dm.ports[p].P]));
    record.signedWork['SAFE-80-80-AB (absorbing drive)'] = { P: Pd, total: dm.Pin, flux: dm.fluxW, reading: reading(Pd, dm.Pin, dm.fluxW), solverWarnings: dm.warnings };
    record.signedWork.rule = 'P_k = 1/2 Re(V_k conj I_k): positive, source k supplies the antenna; negative, the antenna returns power into source k. One negative port is allowed in a passive network. For lossless wires in free space the total must equal the outgoing radiation, so a negative total with positive flux is the defect. The solver warning "Negative feed resistance" looks at single ports and fires in both situations.';
  }
  const failed = gates.filter(g => !g.pass);
  const code = !provenanceOk ? 3 : failed.length ? 1 : 0;
  const diagnose = !provenanceOk && args.diagnose;
  record.status = { code, name: STATUS[code][0], meaning: diagnose ? DIAGNOSIS : STATUS[code][1], diagnose };
  record.gates = gates;
  record.summary = { total: gates.length, passed: gates.length - failed.length, failed: failed.map(g => g.id + (g.case ? ' ' + g.case : '')) };
  timing.totalMs = performance.now() - tStart;
  // the record first: if it cannot be written, the run ends with exit 2 before any STATUS line is printed
  if (args.out) {
    const out = path.resolve(args.out), tmp = out + '.tmp-' + process.pid;
    try { fs.writeFileSync(tmp, JSON.stringify(record, null, 1) + '\n'); fs.renameSync(tmp, out); }
    catch (e) { try { fs.unlinkSync(tmp); } catch (_) { /* nothing was written */ } throw e; }   // no stray temporary file
  }
  report(record);
  return code;
}

function report(r) {
  const e = x => (typeof x === 'number' ? x.toExponential(9) : String(x)).padStart(17);
  const lines = ['close-wire regression replay: a known stock defect, documented and not repaired'];
  for (const [f, h] of Object.entries(r.provenance.sha256)) lines.push('  ' + f + '  ' + h.slice(0, 16) + '…  ' + (h === PINS[f] ? 'pinned' : 'DIFFERS FROM PIN ' + PINS[f].slice(0, 16) + '…'));
  if (Object.keys(r.cases).length) {
    lines.push('  case                N            Pin W           flux W   lambda_min S       reciprocity   max residual  solve ms');
    for (const c of Object.values(r.cases)) {
      const res = c.tap && c.tap.ok ? Math.max(...c.tap.diag.residual).toExponential(1) : c.tap ? 'refused' : '-';
      lines.push('  ' + c.id.padEnd(15) + String(c.N).padStart(5) + e(c.Pin) + e(c.flux.W[c.flux.used]) + e(c.hermitian.lmin) +
        (c.reciprocity ? e(c.reciprocity.ratio) : '-'.padStart(17)) + res.padStart(14) + r.timing[c.id].solveMs.toFixed(1).padStart(10));
    }
    for (const [k, v] of Object.entries(r.signedWork)) if (k !== 'rule') {
      lines.push('  ' + k + ': ' + Object.entries(v.P).map(([p, w]) => p + ' ' + w.toExponential(4)).join(', ') + ', total ' + v.total.toExponential(4) + ' W, flux ' + v.flux.toExponential(4) + ' W');
      lines.push('    ' + v.reading);
    }
  }
  lines.push('  gates: ' + r.summary.passed + ' of ' + r.summary.total + ' passed' + (r.summary.failed.length ? '; failed: ' + r.summary.failed.join(', ') : ''));
  lines.push('STATUS ' + r.status.name + (r.status.diagnose ? ' (diagnosis only)' : '') + ' (exit ' + r.status.code + '): ' + r.status.meaning);
  console.log(lines.join('\n'));
}

module.exports = { PINS, modelOf, sourceOf, phasorOf, hermitian2, reciprocity2, gaussLegendre, flux };

if (require.main === module) {
  let code;
  try { code = main(); } catch (e) { console.error('internal error: ' + ((e && e.stack) || e)); code = 2; }
  process.exitCode = code;
}
