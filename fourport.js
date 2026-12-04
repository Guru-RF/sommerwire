/* Sommerwire — Copyright (c) 2026 ON9PK Koen Van den Heuvel, Copyright (c) 2026 ON6URE Joeri Van Dooren (RF.Guru). MIT License (see LICENSE). */
/* The four-port voltage-drive study (opt-in, local) — RF.Guru fork contribution.
 *
 * For one supported electrical snapshot (the bundled 40 m four-square at 7.1 MHz) it takes the solver's own impedance
 * matrix once, factors it once and solves it for four right-hand sides: +1 V across one port gap and exactly 0 V across
 * the other three. That gives the raw complex 4×4 terminal admittance Y (rows: port currents, columns: applied
 * voltages, physical port order). Any other drive is then I = Y·V on the page, with no further solve.
 *
 * The rules it keeps:
 *   - the ordinary solve is untouched: engine.js is not changed. The study's own worker runs a copy of engine.js in
 *     which solve() takes one extra, optional argument (instrument() below, two exact text anchors that must each
 *     occur once, or the study is refused). Without that argument the copy solves exactly as engine.js does;
 *   - the right-hand sides are built exactly as the ordinary series source of engine.js builds them (locate() and
 *     partSign() of the same mesh), so a unit column is bit for bit the current a fresh ordinary solve gives;
 *   - nothing is symmetrized, clamped or repaired: Y, the currents and the signed work are the raw values;
 *   - it is refused, never approximated: another model, a non-finite value, an unresolved, duplicated or shared port, a
 *     line or radio side at a port, a solver warning other than the known earthed-wire ground warning, a singular or
 *     ill-conditioned matrix, a large residual;
 *   - bounded: four ports, at most four wires and 120 unknowns, checked before the matrix is built.
 * study() runs in the worker (fourport-ui.js makes it); core() is its part after the admission, which tests and the
 * offline evidence also call on controls the page does not admit; replay(), the admission and the number rules are
 * shared with the page. Tested in Node (tests/four-port.test.js) and Chromium (tests/four-port-browser.test.js).
 *
 * The steering readout (steer() below, shown by fourport-ui.js) reuses the same four solves: the answer also carries,
 * for each port, the half-segment currents of its unit column and once the geometry of those halves (typed arrays,
 * 16,320 bytes for the snapshot; no matrix and no field values). On the page a drive is then I = Σ V_q I_q on the
 * halves and one call of the unmodified MM.makePattern gives one azimuth cut of its pattern: relative figures only.
 * Tested in tests/four-port-steer.test.js, tests/four-port-steer-ui.test.js and tests/four-port-steer-browser.test.js. */
(function (root) {
  'use strict';

  const CAPS = { ports: 4, wires: 4, unknowns: 120 };
  // the protocol's gates: refused at or above COND, above RESIDUAL; RECIPROCITY and PASSIVITY are shown and flagged
  const LIMITS = { cond: 1e10, residual: 1e-11, reciprocity: 1e-8, passivity: 1e-10 };
  // display floors, as the per-source current phase of Calculate: a phase is withheld at or below max(abs, rel × peak)
  const FLOORS = { absI: 1e-12, relI: 1e-10, absV: 1e-12, relV: 1e-10 };

  /* ---------- the one supported electrical snapshot ----------
   * The bundled "4-square vertical array, 40 m" as the page's numericModel() gives it, at 7.1 MHz. The name, the source
   * voltages and the order of the source rows are free; everything else must be exactly this (tests pin it to the
   * bundled example). */
  const SNAPSHOTS = [{
    id: 'four-square-40m',
    title: 'the bundled 40 m four-square at 7.1 MHz',
    f: 7.1,
    model: {
      freq: 7.1,
      wires: [
        { x1: 0, y1: 0, z1: 0, x2: 0, y2: 0, z2: 10.13, r: 0.0125, seg: -1 },
        { x1: 10.56, y1: 0, z1: 0, x2: 10.56, y2: 0, z2: 10.13, r: 0.0125, seg: -1 },
        { x1: 0, y1: 10.56, z1: 0, x2: 0, y2: 10.56, z2: 10.13, r: 0.0125, seg: -1 },
        { x1: 10.56, y1: 10.56, z1: 0, x2: 10.56, y2: 10.56, z2: 10.13, r: 0.0125, seg: -1 }],
      sources: [{ pos: 'w1b', ratio: 1 }, { pos: 'w2b', ratio: 1 }, { pos: 'w3b', ratio: 1 }, { pos: 'w4b', ratio: 1 }],
      loads: ['w1b', 'w2b', 'w3b', 'w4b'].map(pos => ({ pos, type: 1, L: 0, C: 0, Q: 0, Qc: 0, Cp: 0, R: 10, X: 0 })),
      tls: [], boom: null, ins: null,
      seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 },
      ground: { type: 2, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' },
      material: 2, z0: 50
    }
  }];

  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  function canon(v) {   // keys sorted, so two models compare by content and not by the order their keys were written in
    if (Array.isArray(v)) return v.map(canon);
    if (isObj(v)) { const o = {}; Object.keys(v).sort().forEach(k => { o[k] = canon(v[k]); }); return o; }
    return v;
  }
  const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
  // the physical order of the ports: wire, then begin, centre, end
  const WHERE = { b: 0, c: 1, e: 2 };
  function parsePort(pos) {
    const m = /^w(\d+)([bce])$/.exec(typeof pos === 'string' ? pos : '');
    return m && +m[1] >= 1 ? { wire: +m[1] - 1, where: m[2], spec: 'w' + (+m[1]) + m[2] } : null;
  }
  function physicalOrder(sources) {
    return sources.map(s => parsePort(s && s.pos)).filter(Boolean)
      .sort((a, b) => a.wire - b.wire || WHERE[a.where] - WHERE[b.where]).map(p => p.spec);
  }

  /* Is this numeric model (and frequency) the supported snapshot? { ok, snapshot } or { ok: false, why: [...] }.
   * Pure and cheap (no mesh, no solve): the page asks it before making a worker, the worker again before solving. */
  function admit(model, f) {
    const why = [];
    if (!isObj(model) || !Array.isArray(model.wires) || !Array.isArray(model.sources)) return { ok: false, why: ['the model could not be read'] };
    const snap = SNAPSHOTS[0], ref = snap.model;
    if (f !== snap.f) why.push('the calculation frequency is ' + (Number.isFinite(f) ? +f.toFixed(6) + ' MHz' : 'not a number') + ', not ' + snap.f + ' MHz');
    const srcs = model.sources;
    const specs = srcs.map(s => (s && typeof s.pos === 'string' ? s.pos : ''));
    const okSources = srcs.length === 4 && new Set(specs).size === 4 &&
      same(srcs.map(s => ({ pos: s.pos, ratio: s.ratio })).sort((a, b) => (a.pos < b.pos ? -1 : a.pos > b.pos ? 1 : 0)), ref.sources);
    if (!okSources) why.push('the sources are not exactly four, at w1b, w2b, w3b and w4b with ratio 1:1');
    const bad = srcs.filter(s => !(s && Number.isFinite(s.mag) && Number.isFinite(s.phase)));
    if (bad.length) why.push('a source voltage is not a finite number');
    const parts = [['freq', 'the design frequency differs'], ['wires', 'the wires differ (positions, radius or segments)'], ['loads', 'the loads differ'],
      ['tls', 'transmission lines are present'], ['boom', 'a boom correction is set'], ['ins', 'wire insulation is set'], ['seg', 'the segment settings differ'],
      ['ground', 'the ground differs'], ['material', 'the wire material differs'], ['z0', 'the SWR reference impedance differs']];
    for (const [k, what] of parts) if (!same(model[k], ref[k])) why.push(what);
    const known = new Set(['name'].concat(Object.keys(ref)));
    const extra = Object.keys(model).filter(k => !known.has(k) && model[k] !== undefined);
    if (extra.length) why.push('the model has ' + extra.map(k => ({ feed: 'a radio side (feed line or radio settings)', xfmr: 'an unun or balun on the radio side', tuner: 'a tuner on the radio side', junctions: 'the wire-ends-only junction mode' })[k] || k).join(', '));
    return why.length ? { ok: false, why } : { ok: true, snapshot: snap.id, title: snap.title, ports: physicalOrder(srcs) };
  }

  /* ---------- the tap: one optional argument for the worker's copy of engine.js ---------- */
  const TAP = [
    ['  function solve(model, f) {\n', '  function solve(model, f, fourPortTap) {\n'],
    ['    const fac = luFactor(N, Zr, Zi);\n',
      '    if (fourPortTap) return fourPortTap({ model, mesh, N, k, Zr, Zi, gnd, pwLoads, earthed, allPec, somm, wantSomm, wantComplex, hasGround, locate, partSign, luFactor, luSolve });   // [four-port study] fourport.js\n' +
      '    const fac = luFactor(N, Zr, Zi);\n']
  ];
  function instrument(src) {
    if (typeof src !== 'string') throw new Error('The solver source could not be read.');
    let out = src;
    for (const [from, to] of TAP) {
      if (out.split(from).length !== 2) throw new Error('This version of engine.js is not one the four-port study knows (a tap point is missing or repeated), so the study is not offered.');
      out = out.split(from).join(to);
    }
    return out;
  }

  /* ---------- small complex and matrix helpers (Y is [[ [re, im] × n ] × n]) ---------- */
  const cabs = z => Math.hypot(z[0], z[1]);
  const finiteZ = z => Array.isArray(z) && z.length === 2 && Number.isFinite(z[0]) && Number.isFinite(z[1]);
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];   // as engine.js dot()
  function norm1(n, re, im) {   // column-sum norm of a row-major n×n complex matrix
    let best = 0;
    for (let j = 0; j < n; j++) { let s = 0; for (let i = 0; i < n; i++) s += Math.hypot(re[i * n + j], im[i * n + j]); if (s > best) best = s; }
    return best;
  }
  function normInf(n, re, im) {
    let best = 0;
    for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < n; j++) s += Math.hypot(re[i * n + j], im[i * n + j]); if (s > best) best = s; }
    return best;
  }
  // ‖A⁻¹‖₁ from a factorization: the largest column sum of A⁻¹, one back-solve per column
  function invNorm1(fac, n, luSolve) {
    let best = 0;
    for (let j = 0; j < n; j++) {
      const br = new Float64Array(n), bi = new Float64Array(n); br[j] = 1;
      const [xr, xi] = luSolve(fac, br, bi);
      let s = 0; for (let i = 0; i < n; i++) s += Math.hypot(xr[i], xi[i]);
      if (!Number.isFinite(s)) return NaN;
      if (s > best) best = s;
    }
    return best;
  }
  /* Eigenvalues of a real symmetric matrix (array of rows), ascending: cyclic Jacobi rotations. */
  function symEigen(rows) {
    const n = rows.length, a = rows.map(r => r.slice());
    let scale = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) scale = Math.max(scale, Math.abs(a[i][j]));
    if (!(scale > 0)) return new Array(n).fill(0);
    for (let sweep = 0; sweep < 100; sweep++) {
      let off = 0;
      for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += a[p][q] * a[p][q];
      if (Math.sqrt(off) <= 1e-17 * scale) break;
      for (let p = 0; p < n - 1; p++) for (let q = p + 1; q < n; q++) {
        const apq = a[p][q]; if (apq === 0) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * apq);
        const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1), s = t * c;
        a[p][p] -= t * apq; a[q][q] += t * apq; a[p][q] = a[q][p] = 0;
        for (let r = 0; r < n; r++) if (r !== p && r !== q) {
          const arp = a[r][p], arq = a[r][q];
          a[r][p] = a[p][r] = c * arp - s * arq;
          a[r][q] = a[q][r] = s * arp + c * arq;
        }
      }
    }
    return a.map((r, i) => r[i]).sort((x, y) => x - y);
  }
  /* Signed work for every complex drive: the eigenvalues of the Hermitian part H = (Y + Yᴴ)/2, from its real form
   * [[Re H, −Im H], [Im H, Re H]] (each eigenvalue twice; the pairs and the trace are checked). Mean work of a drive V
   * is ½ Vᴴ H V, so the least work at |V| = 1 V is ½ λmin. */
  function passivity(Y) {
    const n = Y.length, H = Y.map((row, i) => row.map((z, j) => [(z[0] + Y[j][i][0]) / 2, (z[1] - Y[j][i][1]) / 2]));
    const M = Array.from({ length: 2 * n }, (_, i) => Array.from({ length: 2 * n }, (_, j) => {
      const [hr, hi] = H[i % n][j % n];
      return (i < n) === (j < n) ? hr : i < n ? -hi : hi;
    }));
    const e = symEigen(M), lam = [];
    let pairs = 0;
    const big = Math.max(...e.map(Math.abs), 0);
    for (let i = 0; i < n; i++) { lam.push((e[2 * i] + e[2 * i + 1]) / 2); pairs = Math.max(pairs, Math.abs(e[2 * i] - e[2 * i + 1])); }
    const trace = H.reduce((s, row, i) => s + row[i][0], 0), traceErr = Math.abs(lam.reduce((s, x) => s + x, 0) - trace);
    const min = lam[0], max = Math.max(...lam.map(Math.abs));
    return { eig: lam, min, pass: min >= -LIMITS.passivity * max, pairErr: pairs, traceErr, checked: pairs <= 1e-12 * Math.max(big, 1e-300) && traceErr <= 1e-12 * Math.max(big, 1e-300) * n };
  }
  function reciprocity(Y) {
    let diff = 0, big = 0;
    Y.forEach((row, i) => row.forEach((z, j) => { big = Math.max(big, cabs(z)); diff = Math.max(diff, cabs([z[0] - Y[j][i][0], z[1] - Y[j][i][1]])); }));
    const rel = big > 0 ? diff / big : NaN;
    return { abs: diff, rel, flagged: !(rel <= LIMITS.reciprocity) };
  }

  /* ---------- the drive: voltages and their replay ---------- */
  // a source's phasor exactly as engine.js solve() forms it from mag and phase (peak volts, exp(+jωt))
  function phasor(mag, phaseDeg) {
    const ph = (+phaseDeg || 0) * Math.PI / 180, m = (mag === undefined || mag === '') ? 1 : +mag;
    return [m * Math.cos(ph), m * Math.sin(ph)];
  }
  // the model's own drive in the physical order of ports
  function driveOf(model, ports) {
    return ports.map(spec => { const s = model.sources.find(x => x.pos === spec); return phasor(s.mag, s.phase); });
  }
  /* I = Y·V, the work of each port ½ Re(V·I*) (signed: positive is taken from that port's source) and their sum.
   * peakI and peakV give the display floors. Nothing is rounded, clamped or symmetrized. */
  function replay(Y, V) {
    const n = Y.length;
    if (!Array.isArray(V) || V.length !== n || !V.every(finiteZ)) throw new Error('Four finite complex voltages are needed.');
    const I = Y.map(row => {
      let re = 0, im = 0;
      for (let q = 0; q < n; q++) { const [yr, yi] = row[q], [vr, vi] = V[q]; re += yr * vr - yi * vi; im += yr * vi + yi * vr; }
      return [re, im];
    });
    const P = I.map((z, k) => 0.5 * (V[k][0] * z[0] + V[k][1] * z[1]));
    let total = 0; P.forEach(p => { total += p; });
    const peakI = Math.max(0, ...I.map(cabs)), peakV = Math.max(0, ...V.map(cabs));
    const apparent = I.reduce((s, z, k) => s + cabs(z) * cabs(V[k]) / 2, 0);
    return { V, I, P, total, peakI, peakV, apparent, floorI: Math.max(FLOORS.absI, FLOORS.relI * peakI), floorV: Math.max(FLOORS.absV, FLOORS.relV * peakV) };
  }

  /* ---------- angles, as the per-source current phase of Calculate: (−180°, +180°], no −0 ---------- */
  function wrapDeg(deg) {
    if (!Number.isFinite(deg)) return NaN;
    let a = deg;
    if (a <= -180 || a > 180) { a = ((a + 180) % 360 + 360) % 360 - 180; if (a <= -180) a = 180; }
    return a === 0 ? 0 : a;
  }
  function fmtDeg(deg, d = 1) {
    const a = wrapDeg(deg);
    if (!Number.isFinite(a)) return '–';
    const p = Math.pow(10, d);
    let r = Math.round(a * p) / p;
    if (r <= -180) r = 180; else if (r > 180) r -= 360;
    if (r === 0) r = 0;
    return r.toFixed(d);
  }
  const angleOf = z => wrapDeg(Math.atan2(z[1], z[0]) * 180 / Math.PI);
  function relAngle(z, ref) {
    const m = cabs(z), rm = cabs(ref);
    if (!(m > 0) || !(rm > 0)) return NaN;
    const ur = z[0] / m, ui = z[1] / m, rr = ref[0] / rm, ri = ref[1] / rm;
    return wrapDeg(Math.atan2(ui * rr - ur * ri, ur * rr + ui * ri) * 180 / Math.PI);
  }

  /* ---------- the steering readout: one azimuth cut of one drive, relative figures only ----------
   * From a study answer (its Y, its steer data and the ground it was asked for) and the four drive phasors of the
   * page's fields, at one elevation above the horizon. The currents of the drive are I = Σ V_q I_q on the halves of the
   * study's mesh: no solve. One call of the unmodified MM.makePattern gives their pattern with the studied ground, as
   * Calculate draws it: currents over the perfect mirror the matrix was solved on, real-ground (Fresnel) reflection
   * of εr and σ in the pattern. Its gain is 4πK|F|²·scale/Pin with one scale and one Pin for every direction, so both
   * cancel from the ratios below: the power cap of Calculate (scale, from the mirrorMix integral) is not run and no
   * absolute gain is ever given. The cut: 1° samples; each local maximum and minimum refined by golden section on
   * ±1° to a 0.01° bracket; every comparison in linear power relative to the strongest direction of the cut.
   * Azimuth in the model frame: 0° along +X, counter-clockwise seen from above. Pure and deterministic. */
  // el: the default elevation, where Calculate finds the strongest direction of the bundled drive (analyzeSolved)
  const STEER = { el: 24.5, min: 1, max: 80, half: 1, tol: 0.01, floor: 1e-4, tieDb: 0.5, flatDb: 1, sep: 30, noField: 1e-10, workRel: 1e-9 };
  const wrap360 = a => ((a % 360) + 360) % 360;
  const adist = (a, b) => { const d = Math.abs(wrap360(a) - wrap360(b)); return Math.min(d, 360 - d); };
  function golden(fn, a, b, tol, wantMax) {
    const r = (Math.sqrt(5) - 1) / 2;
    let c = b - r * (b - a), d = a + r * (b - a), fc = fn(c), fd = fn(d);
    while (b - a > tol) {
      if (wantMax ? fc > fd : fc < fd) { b = d; d = c; fd = fc; c = b - r * (b - a); fc = fn(c); }
      else { a = c; c = d; fc = fd; d = a + r * (b - a); fd = fn(d); }
    }
    const x = (a + b) / 2;
    return { x, f: fn(x) };
  }
  // the steering data of an answer as the page received it: typed arrays of the exact lengths, finite, of this study
  const isF64 = (a, n) => Object.prototype.toString.call(a) === '[object Float64Array]' && a.length === n && a.every(Number.isFinite);
  function steerReadable(s) {
    const d = s && s.steer;
    if (!isObj(d) || !Array.isArray(s.ports) || !Array.isArray(s.Y) || s.Y.length !== s.ports.length || !s.ground || !isObj(s.ground.requested)) return false;
    const n = d.n, np = s.ports.length;
    return Number.isInteger(n) && n > 0 && n === 2 * s.segments && n <= 2 * (CAPS.unknowns + CAPS.wires) &&
      Number.isFinite(d.lambda) && d.lambda > 0 && d.lambda === s.lambda && d.k === 2 * Math.PI / d.lambda &&
      isF64(d.geom, 7 * n) && Array.isArray(d.re) && Array.isArray(d.im) && d.re.length === np && d.im.length === np &&
      d.re.every(a => isF64(a, n)) && d.im.every(a => isF64(a, n));
  }
  /* The readout of drive V (phasors in the physical order of the ports) at elevation el (degrees), refused outside
   * STEER.min–STEER.max before anything is computed. trace(el, az, gain), if given, sees every direction evaluated. */
  function steer(s, V, el, trace) {
    if (!(typeof el === 'number' && Number.isFinite(el) && el >= STEER.min && el <= STEER.max)) return { state: 'bad-elevation', el, evals: 0 };
    return steerAt(s, V, el, trace);
  }
  function steerAt(s, V, el, trace) {
    const d = s.steer, out = { state: '', el, evals: 0 };
    if (!Array.isArray(V) || V.length !== s.Y.length || !V.every(finiteZ)) { out.state = 'bad-drive'; return out; }
    // the drive: its largest voltage sets the scale, which no ratio depends on
    let vmax = 0;
    V.forEach(z => { vmax = Math.max(vmax, cabs(z)); });
    if (!(vmax > FLOORS.absV)) { out.state = 'no-drive'; return out; }
    const Vn = V.map(z => [z[0] / vmax, z[1] / vmax]);
    const rp = replay(s.Y, Vn);
    out.Pin = rp.total; out.apparent = rp.apparent;
    // a total work that is not positive, or lost in the rounding of the port works, normalizes nothing
    if (!(rp.total > STEER.workRel * rp.apparent)) { out.state = 'not-passive'; return out; }
    // the currents of this drive on the halves (ports at 0 V add nothing)
    const n = d.n, re = new Float64Array(n), im = new Float64Array(n);
    Vn.forEach(([vr, vi], q) => {
      if (vr === 0 && vi === 0) return;
      const ar = d.re[q], ai = d.im[q];
      for (let h = 0; h < n; h++) { re[h] += vr * ar[h] - vi * ai[h]; im[h] += vr * ai[h] + vi * ar[h]; }
    });
    const halves = [];
    for (let h = 0, g = d.geom; h < n; h++) { const o = 7 * h; halves.push({ mid: [g[o], g[o + 1], g[o + 2]], len: g[o + 3], seg: { dir: [g[o + 4], g[o + 5], g[o + 6]] } }); }
    const pat = root.MM.makePattern({ mesh: { halves, lambda: d.lambda }, k: d.k, halfRe: re, halfIm: im, Pin: rp.total, mirrorMix: false }, { ground: s.ground.requested });
    const P = a => { const az = wrap360(a), G = pat.gain(el, az).tot; out.evals++; if (trace) trace(el, az, G); return G; };
    // the cut, 1° apart
    const p = new Float64Array(360);
    for (let i = 0; i < 360; i++) p[i] = P(i);
    if (!p.every(x => Number.isFinite(x) && x >= 0)) { out.state = 'nonfinite'; return out; }
    let top = 0;
    p.forEach(x => { if (x > top) top = x; });
    if (!(top > STEER.noField)) { out.state = 'no-field'; return out; }
    // its local extremes (periodic), each refined
    const ext = wantMax => {
      const o = [];
      for (let i = 0; i < 360; i++) { const a = p[(i + 359) % 360], b = p[i], c = p[(i + 1) % 360]; if (wantMax ? b >= a && b > c : b <= a && b < c) o.push(i); }
      return o;
    };
    const refine = wantMax => i => { const r = golden(P, i - STEER.half, i + STEER.half, STEER.tol, wantMax); return { az: wrap360(r.x), p: r.f }; };
    const maxima = ext(true).map(refine(true)), minima = ext(false).map(refine(false));
    if (!maxima.concat(minima).every(m => Number.isFinite(m.p) && m.p >= 0)) { out.state = 'nonfinite'; return out; }
    if (!maxima.length || !minima.length) { out.state = 'no-heading'; out.why = 'flat'; return out; }
    let head = maxima[0], deep = minima[0];
    maxima.forEach(m => { if (m.p > head.p) head = m; });
    minima.forEach(m => { if (m.p < deep.p) deep = m; });
    const peak = head.p, q = m => m.p / peak;
    out.maxima = maxima.map(m => [m.az, q(m)]); out.minima = minima.map(m => [m.az, q(m)]);
    // no single heading: a cut that varies by less than 1 dB, or another maximum 30° or more away within 0.5 dB
    const flat = q(deep) > Math.pow(10, -STEER.flatDb / 10);
    const rival = maxima.some(m => m !== head && adist(m.az, head.az) >= STEER.sep && q(m) >= Math.pow(10, -STEER.tieDb / 10));
    if (flat || rival) { out.state = 'no-heading'; out.why = flat ? 'flat' : 'rival'; return out; }
    // front-to-back against the opposite azimuth at the same elevation; below the floor only a bound
    const back = P(head.az + 180);
    if (!(Number.isFinite(back) && back >= 0)) { out.state = 'nonfinite'; return out; }
    out.heading = head.az; out.backAz = wrap360(head.az + 180);
    out.fbBound = back <= STEER.floor * peak;
    out.fbDb = out.fbBound ? null : 10 * Math.log10(peak / back);
    // the deepest null and the minima tied with it: 30° or more away and within 0.5 dB, or both below the floor
    const qd = q(deep), tie = Math.pow(10, STEER.tieDb / 10);
    const set = minima.filter(m => m === deep || (adist(m.az, deep.az) >= STEER.sep && q(m) <= tie * qd) || (q(m) <= STEER.floor && qd <= STEER.floor));
    out.nullBound = qd <= STEER.floor;
    out.nullDepthDb = out.nullBound ? null : 10 * Math.log10(peak / deep.p);
    out.nullCount = set.length;
    out.nullAz = set.length <= 2 ? set.map(m => m.az).sort((x, y) => x - y) : 'several';
    out.state = 'figures';
    return out;
  }

  /* ---------- the worker's computation ---------- */
  const refuse = msg => Object.assign(new Error(msg), { refused: true });
  const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
  const GROUND_WARNING = /^Wires touching the ground \(/;

  /* The study of the supported snapshot: the admission, then the core. This is all the worker runs. */
  function study(model, f) {
    const adm = admit(model, f);
    if (!adm.ok) throw refuse('Not the supported model: ' + adm.why.join('; ') + '.');
    const out = core(model, f, adm.ports);
    out.snapshot = adm.snapshot;
    return out;
  }

  /* The terminal admittance of up to four series ports of a small model, with the same caps and refusals. Only study()
   * calls it in the page's worker; tests and the offline evidence call it directly for controls the page does not admit
   * (an asymmetric array, a tilted or a close-wire control), to show what the core does with them. */
  function core(model, f, ports) {
    const t0 = now();
    const MM = root.MM;
    if (!MM || typeof MM.solve !== 'function' || typeof MM.solvedMesh !== 'function') throw refuse('The solver is not loaded.');
    if (!isObj(model) || !Array.isArray(model.wires) || !Array.isArray(model.sources)) throw refuse('The model could not be read.');
    if (!Number.isFinite(f) || !(f > 0)) throw refuse('The frequency is not a positive number.');
    // caps before the matrix is built (the mesh alone is cheap: at most four wires)
    if (!Array.isArray(ports) || ports.length < 1 || ports.length > CAPS.ports || ports.some(p => !parsePort(p) || parsePort(p).spec !== p)) throw refuse('The study takes one to ' + CAPS.ports + ' ports, each written as w<wire><b|c|e>.');
    if (new Set(ports).size !== ports.length) throw refuse('A port is listed twice.');
    if (model.wires.length > CAPS.wires) throw refuse('The study takes at most ' + CAPS.wires + ' wires.');
    const lineAt = (model.tls || []).find(t => t && (ports.includes(t.p1) || ports.includes(t.p2)));
    if (lineAt) throw refuse('A transmission line ends at port ' + (ports.includes(lineAt.p1) ? lineAt.p1 : lineAt.p2) + ': the solver’s current there combines the gap and the line.');
    if (model.wires.some(w => !(Number.isFinite(w.seg) && w.seg <= CAPS.unknowns))) throw refuse('A wire has more segments than the study allows.');
    const pre = MM.solvedMesh(model, f);
    if (!pre || pre.unfitted || !Array.isArray(pre.bases)) throw refuse('The mesh could not be built as the solver builds it.');
    if (pre.bases.length > CAPS.unknowns) throw refuse('The mesh has ' + pre.bases.length + ' unknowns; the study takes at most ' + CAPS.unknowns + '.');
    if (pre.warnings && pre.warnings.length) throw refuse('The mesh came with a warning: ' + pre.warnings[0]);

    let tapped = null;
    const tap = ctx => { tapped = { ctx, at: now() }; return compute(ctx, ports); };
    const out = MM.solve(model, f, tap);
    if (!tapped || !out || out.tap !== true) throw refuse('This copy of the solver has no study tap, so nothing was computed.');
    // the mesh the matrix was built on is the one checked above
    const mesh = tapped.ctx.mesh;
    if (mesh.bases.length !== pre.bases.length || mesh.segs.length !== pre.segs.length ||
        mesh.segs.some((s, i) => s.wire !== pre.segs[i].wire || s.len !== pre.segs[i].len || s.p0.some((x, c) => x !== pre.segs[i].p0[c]) || s.p1.some((x, c) => x !== pre.segs[i].p1[c])))
      throw refuse('The solved mesh differs from the mesh that was checked.');
    out.drive = ports.every(spec => model.sources.some(x => x && x.pos === spec)) ? driveOf(model, ports) : null;
    out.f = f;
    out.timing.prepMs = tapped.at - t0;
    out.timing.totalMs = now() - t0;
    delete out.tap;
    return out;
  }

  // inside solve(), after the matrix is filled and loaded, before engine.js would factor it
  function compute(ctx, ports) {
    const tStart = now();
    const { mesh, N, Zr, Zi } = ctx, bases = mesh.bases;
    if (N !== bases.length || N > CAPS.unknowns) throw refuse('Unexpected matrix size.');
    // the only warning allowed is the known earthed-wire ground warning of this model
    const warns = mesh.warnings.slice();
    const groundWarn = warns.filter(w => GROUND_WARNING.test(w));
    const other = warns.filter(w => !GROUND_WARNING.test(w));
    if (other.length) throw refuse('The solver warned: ' + other[0]);
    // the ports, exactly as the ordinary series source of engine.js: its gap (locate) and the signed bases across it
    const halves = new Set(), basisOwner = new Map();
    const gaps = ports.map((spec, p) => {
      const loc = ctx.locate(mesh, spec);
      if (!loc) throw refuse('Port ' + spec + ' is not a point on a wire of this mesh.');
      const sg = bases.map(b => ctx.partSign(b, loc.half, loc.dir));
      const entries = [];
      sg.forEach((s, i) => { if (s) entries.push([i, s]); });
      if (!entries.length) throw refuse('Port ' + spec + ' sits on a free wire end: no current can flow through it.');
      if (halves.has(loc.half)) throw refuse('Two ports share the gap of ' + spec + '.');
      halves.add(loc.half);
      for (const [i] of entries) { if (basisOwner.has(i)) throw refuse('Ports ' + basisOwner.get(i) + ' and ' + spec + ' share one unknown (the same junction).'); basisOwner.set(i, spec); }
      const sgm = mesh.segs[loc.seg], pt = (loc.half % 2 ? sgm.p1 : sgm.p0).slice();
      const pp = parsePort(spec);
      return { spec, wire: pp.wire, where: pp.where, half: loc.half, seg: loc.seg, dir: loc.dir.slice(), pt, sg, entries };
    });
    // the loads as the solver stamped them (part of every drive at this plane)
    const loads = ctx.pwLoads.map(l => ({ index: l.index, half: l.half, R: l.zr, X: l.zi, on: !!l.on, port: (gaps.find(g => g.half === l.half) || {}).spec || null }));
    // the matrix before factoring: kept for its norms and the residuals
    const Ar = Float64Array.from(Zr), Ai = Float64Array.from(Zi);
    if (!Ar.every(Number.isFinite) || !Ai.every(Number.isFinite)) throw refuse('The impedance matrix has a non-finite entry.');
    const tFill = now();
    let fac;
    try { fac = ctx.luFactor(N, Zr, Zi); } catch (e) { throw refuse(String(e.message || e)); }
    const tFactor = now();
    // four right-hand sides: +1 V across one gap, exactly 0 V across the others (engine.js: br[i] += sign × vr)
    const cols = gaps.map(g => {
      const br = new Float64Array(N), bi = new Float64Array(N);
      g.sg.forEach((s, i) => { if (s) { br[i] += s * 1; bi[i] += s * 0; } });
      const [xr, xi] = ctx.luSolve(fac, br, bi);
      return { br, bi, xr, xi };
    });
    // Y[p][q]: current through port p for +1 V at port q, read as the ordinary source reads its current
    const Y = gaps.map(g => cols.map(c => {
      let ir = 0, ii = 0;
      g.sg.forEach((s, i) => { if (s) { ir += s * c.xr[i]; ii += s * c.xi[i]; } });
      return [ir, ii];
    }));
    const tCols = now();
    if (!Y.every(row => row.every(finiteZ))) throw refuse('The terminal admittance has a non-finite entry.');
    // residuals of the four solves against the matrix as filled: ‖Ax − b‖∞ / (‖A‖∞ ‖x‖∞ + ‖b‖∞)
    const nInf = normInf(N, Ar, Ai);
    const residual = cols.map(c => {
      let err = 0, xm = 0, bm = 0;
      for (let i = 0; i < N; i++) {
        let rr = -c.br[i], ri = -c.bi[i];
        const row = i * N;
        for (let j = 0; j < N; j++) { const ar = Ar[row + j], ai = Ai[row + j]; rr += ar * c.xr[j] - ai * c.xi[j]; ri += ar * c.xi[j] + ai * c.xr[j]; }
        err = Math.max(err, Math.hypot(rr, ri)); xm = Math.max(xm, Math.hypot(c.xr[i], c.xi[i])); bm = Math.max(bm, Math.hypot(c.br[i], c.bi[i]));
      }
      const den = nInf * xm + bm;
      return den > 0 ? err / den : err;
    });
    // conditioning: κ₁(A) of the N×N impedance matrix and κ₁(Y) of the terminal admittance, both exact 1-norm values
    const cond1A = norm1(N, Ar, Ai) * invNorm1(fac, N, ctx.luSolve);
    const n = gaps.length, yr = new Float64Array(n * n), yi = new Float64Array(n * n);
    Y.forEach((row, i) => row.forEach((z, j) => { yr[i * n + j] = z[0]; yi[i * n + j] = z[1]; }));
    let cond1Y = Infinity;
    try { const ny = norm1(n, yr, yi); cond1Y = ny * invNorm1(ctx.luFactor(n, yr.slice(), yi.slice()), n, ctx.luSolve); } catch (e) { cond1Y = Infinity; }
    const pas = passivity(Y), rec = reciprocity(Y);
    const tDiag = now();
    if (!(cond1A < LIMITS.cond)) throw refuse('The impedance matrix is ill-conditioned (κ₁ = ' + cond1A.toExponential(2) + ', the study refuses at ' + LIMITS.cond.toExponential(0) + ').');
    if (!(cond1Y < LIMITS.cond)) throw refuse('The terminal admittance is ill-conditioned (κ₁ = ' + cond1Y.toExponential(2) + ').');
    if (!residual.every(r => r <= LIMITS.residual)) throw refuse('A solve left a residual of ' + Math.max(...residual).toExponential(2) + ', above ' + LIMITS.residual.toExponential(0) + '.');
    if (!pas.checked || !pas.eig.every(Number.isFinite)) throw refuse('The passivity check did not converge.');
    // the steering readout's data, from the same four solves: per port the half-segment currents of its unit column,
    // mapped to the halves exactly as engine.js solve() maps the basis currents ("half currents along segment
    // direction"), and once what makePattern reads of each half (mid x y z, len, segment direction x y z)
    const halfN = mesh.halves.length, segs = mesh.segs, geom = new Float64Array(7 * halfN);
    mesh.halves.forEach((h, i) => { geom.set([h.mid[0], h.mid[1], h.mid[2], h.len, h.seg.dir[0], h.seg.dir[1], h.seg.dir[2]], 7 * i); });
    const unitRe = [], unitIm = [];
    cols.forEach(c => {
      const re = new Float64Array(halfN), im = new Float64Array(halfN);
      bases.forEach((b, i) => [b.a, b.b].forEach(pp => {
        if (!pp) return;
        const sg = dot3(pp.d, segs[pp.seg].dir) > 0 ? 1 : -1;
        re[pp.half] += sg * c.xr[i]; im[pp.half] += sg * c.xi[i];
      }));
      unitRe.push(re); unitIm.push(im);
    });
    // the ground the matrix was solved over, as engine.js solve() decides it
    const g = ctx.gnd || {};
    const mirrorMix = !!(ctx.hasGround && g.type === 2 && (ctx.allPec || (!ctx.wantSomm && !ctx.wantComplex) || g.nf === 'somm-pec-test'));
    const matrixGround = !ctx.hasGround ? 'free space' : g.type === 1 || ctx.allPec ? 'perfect mirror' : ctx.somm ? 'Sommerfeld' : ctx.wantComplex ? 'complex image' : 'perfect mirror';
    return {
      tap: true, snapshot: null,
      lambda: mesh.lambda, N, segments: mesh.segs.length, wireSegments: mesh.wireSegs.map(a => a.length),
      ports: gaps.map(gp => ({ spec: gp.spec, wire: gp.wire, where: gp.where, half: gp.half, pt: gp.pt, dir: gp.dir, basis: gp.entries })),
      Y, loads,
      steer: { n: halfN, k: ctx.k, lambda: mesh.lambda, geom, re: unitRe, im: unitIm },
      ground: { requested: Object.assign({}, g), matrix: matrixGround, earthed: [...ctx.earthed].sort((a, b) => a - b), mirrorMix, warning: groundWarn[0] || null },
      diag: { cond1A, cond1Y, residual, reciprocity: rec, passivity: pas },
      timing: { fillToFactorMs: tFill - tStart, factorMs: tFactor - tFill, columnsMs: tCols - tFactor, diagnosticsMs: tDiag - tCols }
    };
  }

  /* The worker: one job in, one answer out. */
  function serve(self) {
    self.onmessage = e => {
      const job = e.data || {};
      if (job.kind !== 'four-port') return;
      let msg;
      try { msg = { run: job.run, done: true, ok: true, study: study(job.model, job.f) }; } catch (err) { msg = { run: job.run, done: true, ok: false, refused: !!err.refused, error: String((err && err.message) || err) }; }
      self.postMessage(msg);
    };
  }

  root.SWFourPort = { CAPS, LIMITS, FLOORS, SNAPSHOTS, admit, physicalOrder, parsePort, instrument, TAP, study, core, serve,
    phasor, driveOf, replay, passivity, reciprocity, symEigen, wrapDeg, fmtDeg, angleOf, relAngle, canon, same,
    STEER, steer, steerAt, steerReadable, wrap360, adist };
})(typeof globalThis !== 'undefined' ? globalThis : self);
