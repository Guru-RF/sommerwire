/* Sommerwire — Copyright (c) 2026 ON9PK Koen Van den Heuvel, Copyright (c) 2026 ON6URE Joeri Van Dooren (RF.Guru). MIT License (see LICENSE). */
/* Sommerwire engine — thin-wire method-of-moments solver in the MININEC style.
 * Pulse current expansion centred on nodes, constant charge per segment,
 * reduced thin-wire kernel, point matching at nodes, image theory for ground.
 * Written from the published method; not derived from MMANA-GAL source.
 */

/* Sommerfeld half-space ground, NEC-2 style.
 * Source: current element (unit I dl) at height zs in air above a homogeneous ground (eps_c = er - j ei).
 * Reflected field = Gamma x (perfect-mirror image field)  +  remainder,  Gamma = (eps_c - 1) / (eps_c + 1).
 * The remainder comes from Sommerfeld integrals (Hertz potentials, e^{jwt}, u_i = sqrt(lambda^2 - k_i^2)):
 *   VED:  Pi_z^r = int Rv e^{-u0 Z} J0 lam/u0          Rv = (k1^2 u0 - k0^2 u1) / (k1^2 u0 + k0^2 u1)
 *   HED:  Pi_x^r = int Rh e^{-u0 Z} J0 lam/u0          Rh = (u0 - u1) / (u0 + u1)
 *         Pi_z^r = d/dx int P e^{-u0 Z} J0 lam          P  = 2 (u0 - u1) / (k1^2 u0 + k0^2 u1)
 * E = k0^2 Pi + grad div Pi, times I dl / (4 pi j w eps0). With Gamma subtracted (Rv -> Rv - Gamma,
 * Rh -> Rh + Gamma) the remainder is only weakly singular (~1/R' at the image point), so R' e^{jkR'} x remainder
 * is smooth and is tabulated on a grid in (R', theta) around the image point.
 * Field of a source with direction s, seen at offset (rho_vec, Z = z + zs), rho_hat horizontal unit, phi_hat = z x rho_hat:
 *   E = sz (A1 z + A2 rho) + (s.rho)(Hr rho - A2 z) + (s.phi) Hf phi
 *   A1 = int (Rv-G) e J0 lam^3/u0,  A2 = int (Rv-G) e J1 lam^2,
 *   Hr = k0^2 I3 - I4 + I5,  Hf = k0^2 I3 - I5,  I3 = int (Rh+G)/u0 e J0 lam,
 *   I4 = int g e J0 lam^3,  I5 = int g e (J1/rho) lam^2,  g = (Rh+G)/u0 - u0 P.            */
(function (root) {
  // Bessel J0, J1 of real argument (rational approximations, about 1e-8)
  function bj0(x) {
    const ax = Math.abs(x);
    if (ax < 8) {
      const y = x * x;
      return (57568490574.0 + y * (-13362590354.0 + y * (651619640.7 + y * (-11214424.18 + y * (77392.33017 + y * (-184.9052456)))))) /
        (57568490411.0 + y * (1029532985.0 + y * (9494680.718 + y * (59272.64853 + y * (267.8532712 + y)))));
    }
    const z = 8 / ax, y = z * z, xx = ax - 0.785398164;
    const p1 = 1 + y * (-0.1098628627e-2 + y * (0.2734510407e-4 + y * (-0.2073370639e-5 + y * 0.2093887211e-6)));
    const p2 = -0.1562499995e-1 + y * (0.1430488765e-3 + y * (-0.6911147651e-5 + y * (0.7621095161e-6 - y * 0.934935152e-7)));
    return Math.sqrt(0.636619772 / ax) * (Math.cos(xx) * p1 - z * Math.sin(xx) * p2);
  }
  function bj1(x) {
    const ax = Math.abs(x);
    if (ax < 8) {
      const y = x * x;
      return x * (72362614232.0 + y * (-7895059235.0 + y * (242396853.1 + y * (-2972611.439 + y * (15704.48260 + y * (-30.16036606)))))) /
        (144725228442.0 + y * (2300535178.0 + y * (18583304.74 + y * (99447.43394 + y * (376.9991397 + y)))));
    }
    const z = 8 / ax, y = z * z, xx = ax - 2.356194491;
    const p1 = 1 + y * (0.183105e-2 + y * (-0.3516396496e-4 + y * (0.2457520174e-5 + y * (-0.240337019e-6))));
    const p2 = 0.04687499995 + y * (-0.2002690873e-3 + y * (0.8449199096e-5 + y * (-0.88228987e-6 + y * 0.105787412e-6)));
    const a = Math.sqrt(0.636619772 / ax) * (Math.cos(xx) * p1 - z * Math.sin(xx) * p2);
    return x < 0 ? -a : a;
  }
  const GLc = {};
  function gauss(n) {
    if (GLc[n]) return GLc[n];
    const x = new Float64Array(n), w = new Float64Array(n);
    for (let i = 0; i < (n + 1) >> 1; i++) {
      let z = Math.cos(Math.PI * (i + 0.75) / (n + 0.5)), pp = 1;
      for (let it = 0; it < 100; it++) {
        let p1 = 1, p2 = 0;
        for (let j = 0; j < n; j++) { const p3 = p2; p2 = p1; p1 = ((2 * j + 1) * z * p2 - j * p3) / (j + 1); }
        pp = n * (z * p1 - p2) / (z * z - 1);
        const z1 = z; z = z1 - p1 / pp; if (Math.abs(z - z1) < 1e-15) break;
      }
      x[i] = -z; x[n - 1 - i] = z; w[i] = w[n - 1 - i] = 2 / ((1 - z * z) * pp * pp);
    }
    return (GLc[n] = { x, w });
  }
  function csqrt(a, b) {            // principal root, Re >= 0
    const m = Math.hypot(a, b);
    const r = Math.sqrt((m + a) / 2); let i = Math.sqrt(Math.max(0, (m - a) / 2)); if (b < 0) i = -i;
    return [r, i];
  }

  // ground context: k0 (rad/m), eps_c = er - j ei.   mode 'pec': full mirror-image integrals (for tests)
  function context(k0, er, ei, mode) {
    const k1r = k0 * k0 * er, k1i = -k0 * k0 * ei;
    const dr = er + 1, di = -ei, nr = er - 1, ni = -ei, dd = dr * dr + di * di;
    const G = mode === 'pec' ? [0, 0] : [(nr * dr + ni * di) / dd, (ni * dr - nr * di) / dd];
    const k1 = csqrt(k1r, k1i);
    const fine = 0.05 / Math.sqrt(Math.hypot(er, ei));
    const km1r = k0 * k0 * (er - 1), km1i = -k0 * k0 * ei;            // k0^2 (eps_c - 1) = k1^2 - k0^2
    return { k0, k1r, k1i, k1re: Math.abs(k1[0]), G, pec: mode === 'pec', fine, er, eim: -ei, ep1r: er + 1, ep1i: -ei, km1r, km1i };
  }

  // integrand at real lam with given u0, weight w (includes dlam/dt); adds 5 complex values to acc.
  // Written without cancellation, using delta = u0 - u1 = k0^2 (eps_c - 1) / (u0 + u1) and W = eps_c u0 + u1:
  //   Rv - G = 2 eps_c delta / ((eps_c + 1) W),   Rh + G = delta / (u0 + u1) + G,
  //   g = (Rh + G)/u0 - u0 P = 2 delta / ((eps_c + 1) u0 W).
  function integrand(c, lam, u0r, u0i, w, rho, Z, acc) {
    const ud = u0r * u0r + u0i * u0i, iur = u0r / ud, iui = -u0i / ud;            // 1/u0
    let dvr, dvi, dhr, dhi, gr, gi;
    if (c.pec) { dvr = 1; dvi = 0; dhr = -1; dhi = 0; gr = -iur; gi = -iui; }
    else {
      const [u1r, u1i] = csqrt(lam * lam - c.k1r, -c.k1i);
      const sr = u0r + u1r, si = u0i + u1i, sd = sr * sr + si * si, isr = sr / sd, isi = -si / sd;   // 1/s
      const dr = c.km1r * isr - c.km1i * isi, di = c.km1r * isi + c.km1i * isr;                  // delta
      const Wr = c.er * u0r - c.eim * u0i + u1r, Wi = c.er * u0i + c.eim * u0r + u1i;           // W
      // q = 2 delta / ((eps_c + 1) W)
      const pr = c.ep1r * Wr - c.ep1i * Wi, pi = c.ep1r * Wi + c.ep1i * Wr, pd = pr * pr + pi * pi;
      const qr = 2 * (dr * pr + di * pi) / pd, qi = 2 * (di * pr - dr * pi) / pd;
      dvr = c.er * qr - c.eim * qi; dvi = c.er * qi + c.eim * qr;                                // eps_c q
      dhr = dr * isr - di * isi + c.G[0]; dhi = dr * isi + di * isr + c.G[1];
      gr = qr * iur - qi * iui; gi = qr * iui + qi * iur;                                        // q / u0
    }
    const ea = Math.exp(-u0r * Z), er = ea * Math.cos(u0i * Z) * w, ei = -ea * Math.sin(u0i * Z) * w;   // w e^{-u0 Z}
    const x = lam * rho, J0 = bj0(x), J1 = bj1(x), J1r = rho > 1e-12 ? J1 / rho : lam / 2;
    const l2 = lam * lam, l3 = l2 * lam;
    const hr = dhr * iur - dhi * iui, hi = dhr * iui + dhi * iur;     // dh/u0
    const vr = dvr * iur - dvi * iui, vi = dvr * iui + dvi * iur;     // dv/u0
    let f, fr, fi;
    fr = vr * er - vi * ei; fi = vr * ei + vi * er; f = J0 * l3; acc[0] += fr * f; acc[1] += fi * f;          // I1
    fr = dvr * er - dvi * ei; fi = dvr * ei + dvi * er; f = J1 * l2; acc[2] += fr * f; acc[3] += fi * f;      // I2
    fr = hr * er - hi * ei; fi = hr * ei + hi * er; f = J0 * lam; acc[4] += fr * f; acc[5] += fi * f;         // I3
    fr = gr * er - gi * ei; fi = gr * ei + gi * er; f = J0 * l3; acc[6] += fr * f; acc[7] += fi * f;          // I4
    f = J1r * l2; acc[8] += fr * f; acc[9] += fi * f;                                                       // I5
  }

  // Wynn epsilon extrapolation of a real sequence (returns best estimate)
  function wynn(s) {
    const n = s.length; if (n < 3) return s[n - 1];
    let e0 = new Float64Array(n + 1), e1 = Float64Array.from(s);
    let best = s[n - 1];
    for (let k = 1; k < n; k++) {
      const e2 = new Float64Array(n - k);
      for (let i = 0; i < n - k; i++) {
        const d = e1[i + 1] - e1[i];
        if (Math.abs(d) <= 1e-15 * Math.abs(e1[i + 1]) + 1e-300) return (k - 1) % 2 === 0 ? e1[i + 1] : best;   // converged column
        e2[i] = e0[i + 1] + 1 / d;
      }
      if (k % 2 === 0) best = e2[n - k - 1];
      e0 = e1; e1 = e2;
    }
    return best;
  }

  // the five integrals at (rho, Z); returns Float64Array(10)
  function point(c, rho, Z) {
    const acc = new Float64Array(10), k0 = c.k0;
    const quad = (a, b, n, fn) => { const g = gauss(n), h = (b - a) / 2, m = (a + b) / 2; for (let q = 0; q < n; q++) fn(m + h * g.x[q], h * g.w[q]); };
    const osc = Math.max(1, Math.ceil(k0 * rho / 2));
    // breakpoints graded toward the branch point lam = k0, where the reflection coefficients change over a
    // width of about 1/|sqrt(eps_c)| in the substituted variable
    const graded = (len, n) => {
      const br = []; for (let s = 0; s <= n; s++) br.push(len * s / n);
      let w = len / n; while (w > c.fine) { w /= 4; br.push(w); }
      return [...new Set(br)].sort((x, y) => x - y);
    };
    // (i) 0..k0:  lam = k0 sin t,  u0 = j k0 cos t   (tau = pi/2 - t, graded toward tau = 0)
    const b1 = graded(Math.PI / 2, 2 + osc);
    for (let s = 0; s + 1 < b1.length; s++) quad(b1[s], b1[s + 1], 10, (tau, w) => {
      const ct = Math.sin(tau); integrand(c, k0 * Math.cos(tau), 0, k0 * ct, w * k0 * ct, rho, Z, acc);
    });
    // (ii) k0..2k0:  lam = k0 cosh s,  u0 = k0 sinh s   (graded toward s = 0)
    const b2 = graded(Math.acosh(2), 2 + osc);
    for (let s = 0; s + 1 < b2.length; s++) quad(b2[s], b2[s + 1], 10, (t, w) => {
      const sh = Math.sinh(t); integrand(c, k0 * Math.cosh(t), k0 * sh, 0, w * k0 * sh, rho, Z, acc);
    });
    // (iii) 2k0..lamB, breakpoints at Re k1
    const lamB = Math.max(3 * k0, Math.min(1.5 * c.k1re, Z > 0 ? 45 / Z : Infinity));
    const brk = [2 * k0]; if (c.k1re > 2 * k0 && c.k1re < lamB) brk.push(c.k1re); brk.push(lamB);
    const step = Math.min(rho > 0 ? Math.PI / rho : Infinity, Z > 0 ? 2 / Z : Infinity, k0);
    for (let b = 0; b + 1 < brk.length; b++) {
      const a0 = brk[b], a1 = brk[b + 1], n = Math.max(1, Math.ceil((a1 - a0) / step));
      for (let s = 0; s < n; s++) quad(a0 + (a1 - a0) * s / n, a0 + (a1 - a0) * (s + 1) / n, 10, (l, w) => integrand(c, l, Math.sqrt(l * l - k0 * k0), 0, w, rho, Z, acc));
    }
    // (iv) tail: partial sums over intervals, Wynn extrapolation when oscillating
    const dl = Math.min(rho > 0 ? Math.PI / rho : Infinity, Z > 0 ? 3 / Z : Infinity);
    const seq = Array.from({ length: 10 }, () => []);
    const part = new Float64Array(10);
    let a = lamB, prev = null, stable = 0;
    for (let it = 0; it < 300; it++) {
      quad(a, a + dl, 10, (l, w) => integrand(c, l, Math.sqrt(l * l - k0 * k0), 0, w, rho, Z, part));
      a += dl;
      for (let q = 0; q < 10; q++) seq[q].push(part[q]);
      if (Math.exp(-a * Z) * a * a * a < 1e-14 * (1 + Math.abs(part[0]) + Math.abs(part[6]))) { prev = Array.from(part); break; }
      if (it >= 4) {
        const est = seq.map(s => wynn(s.slice(-14)));
        if (prev) {
          let d = 0, m = 0; for (let q = 0; q < 10; q++) { d = Math.max(d, Math.abs(est[q] - prev[q])); m = Math.max(m, Math.abs(est[q]) + Math.abs(acc[q])); }
          stable = d < 1e-9 * m ? stable + 1 : 0;
        }
        prev = est;
        if (stable >= 2) break;
      }
    }
    for (let q = 0; q < 10; q++) acc[q] += prev ? prev[q] : part[q];
    return acc;
  }

  // field quantities [A1, A2, Hr, Hf] as 8 reals from the five integrals
  function fields(c, I) {
    const k0s = c.k0 * c.k0;
    return [I[0], I[1], I[2], I[3],
      k0s * I[4] - I[6] + I[8], k0s * I[5] - I[7] + I[9],
      k0s * I[4] - I[8], k0s * I[5] - I[9]];
  }

  /* Interpolation table of the remainder fields around the image point.
   * T(R', theta) = R' e^{j k0 R'} F(rho = R' sin theta, Z = R' cos theta), F = [A1, A2, Hr, Hf] (complex).
   * The R' grid is uniform in xi = ln R' + R'/Rc: geometric (ratio q) close to the image, steps of lambda/nl far
   * away. Theta is uniform. Both directions use 4-point Lagrange interpolation with closed-form weights. */
  function table(c, Rmin, Rmax, thMax, opt) {
    opt = opt || {};
    const dx = Math.log(opt.q || 1.12), Rc = 2 * Math.PI / c.k0 / (opt.nl || 24) / dx, nt = Math.max(3, opt.nt || 18);
    return buildTable(c, Rmin, Rmax, thMax, dx, Rc, nt);
  }
  function buildTable(c, Rmin, Rmax, thMax, dx, Rc, nt) {
    const xiOf = R => Math.log(R) + R / Rc;
    const x0 = xiOf(Rmin * 0.999) - dx, nr = Math.max(4, Math.ceil((xiOf(Rmax * 1.001) - x0) / dx) + 2);
    const th = Math.min(Math.PI / 2, thMax * 1.0001), dth = th / nt;
    const T = new Float64Array(nr * (nt + 1) * 8);
    let R = Rmin;
    for (let i = 0; i < nr; i++) {
      const xi = x0 + i * dx;
      for (let it = 0; it < 50; it++) { const d = (Math.log(R) + R / Rc - xi) / (1 / R + 1 / Rc); R -= d; if (R <= 0) R = 1e-12; if (Math.abs(d) < 1e-14 * R) break; }
      for (let j = 0; j <= nt; j++) {
        const t = j * dth, F = fields(c, point(c, R * Math.sin(t), R * Math.cos(t)));
        const cr = R * Math.cos(c.k0 * R), ci = R * Math.sin(c.k0 * R), o = (i * (nt + 1) + j) * 8;
        for (let m = 0; m < 4; m++) { T[o + 2 * m] = F[2 * m] * cr - F[2 * m + 1] * ci; T[o + 2 * m + 1] = F[2 * m] * ci + F[2 * m + 1] * cr; }
      }
    }
    const k0 = c.k0, NT = nt + 1;
    const w4 = (u, w) => { w[0] = -u * (u - 1) * (u - 2) / 6; w[1] = (u + 1) * (u - 1) * (u - 2) / 2; w[2] = -(u + 1) * u * (u - 2) / 2; w[3] = (u + 1) * u * (u - 1) / 6; };
    const wR = new Float64Array(4), wT = new Float64Array(4);
    function evalF(rho, Z, out) {
      const R = Math.sqrt(rho * rho + Z * Z), t = Math.atan2(rho, Z);
      const fx = (Math.log(R) + R / Rc - x0) / dx; let i0 = Math.floor(fx) - 1; if (i0 < 0) i0 = 0; else if (i0 > nr - 4) i0 = nr - 4;
      const ft = t / dth; let j0 = Math.floor(ft) - 1; if (j0 < 0) j0 = 0; else if (j0 > nt - 3) j0 = nt - 3;
      w4(fx - i0 - 1, wR); w4(ft - j0 - 1, wT);
      let a0 = 0, a1 = 0, a2 = 0, a3 = 0, a4 = 0, a5 = 0, a6 = 0, a7 = 0;
      for (let a = 0; a < 4; a++) {
        let o = ((i0 + a) * NT + j0) * 8;
        for (let b = 0; b < 4; b++, o += 8) {
          const w = wR[a] * wT[b];
          a0 += w * T[o]; a1 += w * T[o + 1]; a2 += w * T[o + 2]; a3 += w * T[o + 3];
          a4 += w * T[o + 4]; a5 += w * T[o + 5]; a6 += w * T[o + 6]; a7 += w * T[o + 7];
        }
      }
      const cr = Math.cos(k0 * R) / R, ci = -Math.sin(k0 * R) / R;     // e^{-jk0R'}/R'
      out[0] = a0 * cr - a1 * ci; out[1] = a0 * ci + a1 * cr; out[2] = a2 * cr - a3 * ci; out[3] = a2 * ci + a3 * cr;
      out[4] = a4 * cr - a5 * ci; out[5] = a4 * ci + a5 * cr; out[6] = a6 * cr - a7 * ci; out[7] = a6 * ci + a7 * cr;
      return out;
    }
    return { evalF, points: nr * NT, nr, nt, bytes: T.byteLength };
  }

  /* Exact-key table cache. A table is a pure function of the ground context and of (Rmin, Rmax, thMax, q, nl, nt),
   * so a later request whose inputs are bit-for-bit the same gets the same table object back, and the solve is
   * bit-identical to building it again. The key is the raw IEEE-754 bits of every number the build reads, so a
   * neighbouring frequency, ground or geometry never matches: there is no reuse across frequency and no approximate
   * match. Least recently used entries are dropped past maxEntries or maxBytes. Each thread (page, Web Worker,
   * worker_thread) loads its own copy of the engine and so has its own cache; nothing is shared between threads. */
  const TC = { map: new Map(), bytes: 0, maxEntries: 8, maxBytes: 8 << 20, hits: 0, misses: 0 };
  const CTX_KEYS = ['k0', 'k1r', 'k1i', 'k1re', 'fine', 'er', 'eim', 'ep1r', 'ep1i', 'km1r', 'km1i'];
  const tkF = new Float64Array(CTX_KEYS.length + 9), tkU = new Uint32Array(tkF.buffer);
  function tableKey(c, Rmin, Rmax, thMax, dx, Rc, nt) {
    let i = 0;
    for (const n of CTX_KEYS) tkF[i++] = c[n];
    tkF[i++] = c.G[0]; tkF[i++] = c.G[1]; tkF[i++] = c.pec ? 1 : 0;
    tkF[i++] = Rmin; tkF[i++] = Rmax; tkF[i++] = thMax; tkF[i++] = dx; tkF[i++] = Rc; tkF[i++] = nt;
    return tkU.join(',');
  }
  function cachedTable(c, Rmin, Rmax, thMax, opt) {
    opt = opt || {};
    const dx = Math.log(opt.q || 1.12), Rc = 2 * Math.PI / c.k0 / (opt.nl || 24) / dx, nt = Math.max(3, opt.nt || 18);
    if (!(TC.maxEntries > 0)) return buildTable(c, Rmin, Rmax, thMax, dx, Rc, nt);
    const key = tableKey(c, Rmin, Rmax, thMax, dx, Rc, nt);
    let t = TC.map.get(key);
    if (t) { TC.hits++; TC.map.delete(key); TC.map.set(key, t); return t; }
    TC.misses++;
    t = buildTable(c, Rmin, Rmax, thMax, dx, Rc, nt);
    if (t.bytes <= TC.maxBytes) {
      TC.map.set(key, t); TC.bytes += t.bytes;
      for (const [k, v] of TC.map) {
        if (TC.map.size <= TC.maxEntries && TC.bytes <= TC.maxBytes) break;
        TC.map.delete(k); TC.bytes -= v.bytes;
      }
    }
    return t;
  }
  const tableCache = {
    stats: () => ({ entries: TC.map.size, bytes: TC.bytes, hits: TC.hits, misses: TC.misses, maxEntries: TC.maxEntries, maxBytes: TC.maxBytes }),
    clear: () => { TC.map.clear(); TC.bytes = 0; TC.hits = 0; TC.misses = 0; },
    // maxEntries 0 turns the cache off (and empties it)
    configure: o => {
      if (o && o.maxEntries !== undefined) TC.maxEntries = Math.max(0, o.maxEntries | 0);
      if (o && o.maxBytes !== undefined) TC.maxBytes = Math.max(0, +o.maxBytes || 0);
      for (const [k, v] of TC.map) {
        if (TC.map.size <= TC.maxEntries && TC.bytes <= TC.maxBytes) break;
        TC.map.delete(k); TC.bytes -= v.bytes;
      }
    }
  };

  root.SOMM = { bj0, bj1, gauss, context, point, fields, wynn, table, cachedTable, tableCache, integrand };
})(typeof globalThis !== 'undefined' ? globalThis : self);

(function (root) {
  'use strict';
  const C0 = 299.792458;          // speed of light, m/us  -> lambda(m) = C0 / f(MHz)
  const ETA = 376.730313668;      // free-space impedance
  const MU0 = 4e-7 * Math.PI;
  const GL_X = [-0.9602898564975363, -0.7966664774136267, -0.5255324099163290, -0.1834346424956498,
                 0.1834346424956498,  0.5255324099163290,  0.7966664774136267,  0.9602898564975363];
  const GL_W = [0.1012285362903763, 0.2223810344533745, 0.3137066458778873, 0.3626837833783620,
                0.3626837833783620, 0.3137066458778873, 0.2223810344533745, 0.1012285362903763];
  const MATERIALS = [
    { name: 'Lossless', sigma: Infinity },
    { name: 'Copper', sigma: 5.8e7 },
    { name: 'Aluminium', sigma: 3.5e7 },
    { name: 'Iron (as MMANA, non-magnetic)', sigma: 1.0e7 },
    { name: 'Steel, galvanised (µr 100)', sigma: 6.0e6, mu: 100 },
    { name: 'Stainless steel', sigma: 1.4e6 },
    { name: 'Brass', sigma: 1.5e7 }
  ];

  const lambdaOf = f => C0 / f;

  /* ---------- expression evaluator (numbers, + - * / ( ), constants R=lambda, I=inch, F=foot) ---------- */
  function evalExpr(str, lambda) {
    if (typeof str === 'number') return str;
    const s = String(str).replace(/\s+/g, '');
    if (s === '') return NaN;
    let i = 0;
    const consts = { R: lambda, r: lambda, I: 0.0254, i: 0.0254, F: 0.3048, f: 0.3048 };
    function num() {
      const m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(s.slice(i));
      if (m) { i += m[0].length; return parseFloat(m[0]); }
      const c = s[i];
      if (c in consts) { i++; return consts[c]; }
      throw new Error('Unexpected "' + (c || 'end') + '"');
    }
    function factor() {
      if (s[i] === '-') { i++; return -factor(); }
      if (s[i] === '+') { i++; return factor(); }
      if (s[i] === '(') { i++; const v = expr(); if (s[i] !== ')') throw new Error('Missing )'); i++; return v; }
      return num();
    }
    function term() {
      let v = factor();
      while (s[i] === '*' || s[i] === '/') { const op = s[i++]; const w = factor(); v = op === '*' ? v * w : v / w; }
      return v;
    }
    function expr() {
      let v = term();
      while (s[i] === '+' || s[i] === '-') { const op = s[i++]; const w = term(); v = op === '+' ? v + w : v - w; }
      return v;
    }
    try { const v = expr(); if (i !== s.length) return NaN; return v; } catch (e) { return NaN; }
  }

  /* ---------- vector helpers ---------- */
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const scl = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const len = a => Math.hypot(a[0], a[1], a[2]);

  /* ---------- position spec "w3c" / "w3b" / "w3e" ---------- */
  function parsePos(spec) {
    const m = /^\s*w\s*(\d+)\s*([bce])/i.exec(String(spec));
    if (!m) return null;
    return { wire: parseInt(m[1], 10) - 1, where: m[2].toLowerCase() };
  }

  /* ---------- segmentation ---------- */
  function segmentLengths(L, mode, lambda, seg, radius, needCenter) {
    const dmax = lambda / seg.dm2;
    const dmin = Math.min(dmax, Math.max(lambda / (seg.sc * seg.dm1), 2 * radius));
    let lens;
    if (mode > 0) {
      let n = Math.round(mode); if (needCenter && n % 2) n++;
      lens = new Array(n).fill(L / n);
    } else if (mode === 0 || L <= 2 * dmin) {
      let n = Math.max(1, Math.ceil(L / dmax - 1e-9)); if (needCenter && n % 2) n++;
      lens = new Array(n).fill(L / n);
    } else {
      const both = mode === -1 || mode < -3;
      const taper = [];
      for (let d = dmin; d < dmax * 0.999; d *= 2) taper.push(d);
      const sides = both ? 2 : 1;
      let k = taper.length;
      const sumT = n => taper.slice(0, n).reduce((a, b) => a + b, 0);
      while (k > 0 && sides * sumT(k) > L) k--;
      let rem, n;
      for (;;) {
        rem = L - sides * sumT(k);
        n = rem > 1e-9 ? Math.ceil(rem / dmax - 1e-9) : 0;
        if (both && needCenter && n % 2) n++;
        if (k > 0 && n > 0 && rem / n < 0.5 * taper[k - 1]) { k--; continue; }
        break;
      }
      const T = taper.slice(0, k);
      const mid = n > 0 ? new Array(n).fill(rem / n) : [];
      if (mode === -1 || mode < -3) lens = T.concat(mid, T.slice().reverse());
      else if (mode === -2) lens = T.concat(mid);
      else lens = mid.concat(T.slice().reverse());
      const tot = lens.reduce((a, b) => a + b, 0);
      lens = lens.map(x => x * L / tot);
    }
    return lens;
  }

  /* ---------- mesh build ---------- */
  const GROUND_CONTACT_TOL = 1e-4; // metres
  function buildMesh(model, f) {
    const lambda = lambdaOf(f);
    const g = model.ground || { type: 0, height: 0 };
    const hasGround = g.type > 0;
    const H = hasGround ? (+g.height || 0) : 0;
    const segCfg = Object.assign({ dm1: 400, dm2: 40, sc: 2, ec: 1 }, model.seg || {});
    const warnings = [];

    const centerWires = new Set();
    (model.sources || []).concat(model.loads || []).forEach(s => {
      const p = parsePos(s.pos); if (p && p.where === 'c') centerWires.add(p.wire);
    });

    const nodes = [];      // {p:[x,y,z], inc:[{seg, isEnd}], ground:bool}
    const nodeMap = new Map();
    const tol = 1e-5;
    function nodeId(p) {
      const key = Math.round(p[0] / tol) + ',' + Math.round(p[1] / tol) + ',' + Math.round(p[2] / tol);
      let id = nodeMap.get(key);
      if (id === undefined) {
        id = nodes.length;
        nodes.push({ p: p.slice(), inc: [], ground: hasGround && Math.abs(p[2]) < GROUND_CONTACT_TOL });
        nodeMap.set(key, id);
      }
      return id;
    }
    /* --- junction opt-in (topology.js; README "Electrical topology and junction diagnostics") ---
     * Default (legacy): every mesh node goes through nodeId(), so a node inside a wire that lands in the grid cell of
     * another node is joined to it; whether one lands there depends on the segment count.
     * model.junctions === 'explicit': only wire ends go through nodeId(); a node inside a wire is always a node of its
     * own. Wires then join where wire ends meet and nowhere else, at every segmentation. Never adds a connection. */
    const explicitJunctions = model.junctions === 'explicit';
    function innerNode(p) {
      nodes.push({ p: p.slice(), inc: [], ground: hasGround && Math.abs(p[2]) < GROUND_CONTACT_TOL });
      return nodes.length - 1;
    }
    /* --- end junction opt-in --- */

    const segs = [];       // {n0, n1, p0, p1, len, dir, a, wire}
    const wireSegs = [];
    model.wires.forEach((w, wi) => {
      const A = [w.x1, w.y1, w.z1 + H], B = [w.x2, w.y2, w.z2 + H];
      const L = len(sub(B, A));
      const a = Math.abs(w.r);
      wireSegs.push([]);
      if (!(L > 0) || !(a > 0)) { if (!(L > 0)) warnings.push('Wire ' + (wi + 1) + ' has zero length.'); return; }
      if (hasGround && (A[2] < -GROUND_CONTACT_TOL || B[2] < -GROUND_CONTACT_TOL)) warnings.push('Wire ' + (wi + 1) + ' goes below ground.');
      const lens = segmentLengths(L, w.seg | 0, lambda, segCfg, a, centerWires.has(wi));
      const u = scl(sub(B, A), 1 / L);
      let t = 0, prev = nodeId(A);
      lens.forEach((dl, k) => {
        t += dl;
        const pt = k === lens.length - 1 ? B : add(A, scl(u, t));
        const nx = explicitJunctions && k < lens.length - 1 ? innerNode(pt) : nodeId(pt);   // junction opt-in, see above
        const si = segs.length;
        segs.push({ n0: prev, n1: nx, len: dl, dir: u, a, wire: wi });
        nodes[prev].inc.push({ seg: si, isEnd: false });
        nodes[nx].inc.push({ seg: si, isEnd: true });
        wireSegs[wi].push(si);
        prev = nx;
      });
    });
    segs.forEach(s => { s.p0 = nodes[s.n0].p; s.p1 = nodes[s.n1].p; s.mid = scl(add(s.p0, s.p1), 0.5); });

    // halves: index 2*s is the half touching n0, 2*s+1 touches n1
    const halves = [];
    segs.forEach(s => {
      halves.push({ seg: s, p0: s.p0, p1: s.mid, len: s.len / 2, mid: scl(add(s.p0, s.mid), 0.5) });
      halves.push({ seg: s, p0: s.mid, p1: s.p1, len: s.len / 2, mid: scl(add(s.mid, s.p1), 0.5) });
    });

    // basis functions
    const bases = [];
    nodes.forEach((nd, ni) => {
      const inc = nd.inc;
      const part = (e, into) => {
        const s = segs[e.seg];
        // flow direction: into node, or out of node
        const towardNode = e.isEnd ? s.dir : scl(s.dir, -1);
        const d = into ? towardNode : scl(towardNode, -1);
        return { seg: e.seg, half: 2 * e.seg + (e.isEnd ? 1 : 0), d, c: (into ? -1 : 1) / s.len };
      };
      if (nd.ground) {
        inc.forEach(e => bases.push({ node: ni, a: part(e, true), b: null }));
      } else if (inc.length >= 2) {
        for (let k = 1; k < inc.length; k++) bases.push({ node: ni, a: part(inc[0], true), b: part(inc[k], false) });
      }
    });

    return { lambda, f, segs, nodes, halves, bases, wireSegs, hasGround, H, warnings };
  }

  /* ---------- kernel integral psi(r) = int e^{-jkR}/R dl over a straight piece ----------
   * Far pieces (centre > 8 lengths away): midpoint rule. Medium (> 2.5 lengths): 4-point Gauss.
   * Near: exact static part (asinh) plus 8-point Gauss on the smooth remainder. */
  const G4_X = [-0.8611363115940526, -0.3399810435848563, 0.3399810435848563, 0.8611363115940526];
  const G4_W = [0.3478548451374538, 0.6521451548625461, 0.6521451548625461, 0.3478548451374538];
  function psi(r, p0, p1, a, k, out, o) {
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
    const L2 = dx * dx + dy * dy + dz * dz, L = Math.sqrt(L2);
    const mx = (p0[0] + p1[0]) / 2 - r[0], my = (p0[1] + p1[1]) / 2 - r[1], mz = (p0[2] + p1[2]) / 2 - r[2];
    const R0sq = mx * mx + my * my + mz * mz;
    if (R0sq > 64 * L2) {
      const R = Math.sqrt(R0sq + a * a), kr = k * R;
      out[o] = L * Math.cos(kr) / R; out[o + 1] = -L * Math.sin(kr) / R; return;
    }
    const ux = dx / L, uy = dy / L, uz = dz / L;
    const wx = r[0] - p0[0], wy = r[1] - p0[1], wz = r[2] - p0[2];
    const t0 = wx * ux + wy * uy + wz * uz;
    let rho2 = wx * wx + wy * wy + wz * wz - t0 * t0; if (rho2 < 0) rho2 = 0; rho2 += a * a;
    const h = L / 2;
    let re = 0, im = 0;
    if (R0sq > 6.25 * L2) {
      for (let q = 0; q < 4; q++) {
        const t = h + h * G4_X[q], R = Math.sqrt((t - t0) * (t - t0) + rho2), kr = k * R;
        re += G4_W[q] * h * Math.cos(kr) / R; im -= G4_W[q] * h * Math.sin(kr) / R;
      }
      out[o] = re; out[o + 1] = im; return;
    }
    const rho = Math.sqrt(rho2);
    re = Math.asinh((L - t0) / rho) + Math.asinh(t0 / rho);
    for (let q = 0; q < 8; q++) {
      const t = h + h * GL_X[q];
      const R = Math.sqrt((t - t0) * (t - t0) + rho2);
      const kr = k * R;
      // (e^{-jkR} - 1)/R
      re += GL_W[q] * h * (Math.cos(kr) - 1) / R;
      im -= GL_W[q] * h * Math.sin(kr) / R;
    }
    out[o] = re; out[o + 1] = im;
  }
  const mirror = p => [p[0], p[1], -p[2]];

  /* ---------- real ground for the impedance: complex image (Wait / Bannister) ----------
   * Lossy ground reflects roughly like a perfect mirror buried at a complex depth
   *   d = 1 / (j k0 sqrt(eps_c - 1)),   eps_c = eps_r - j 60 lambda sigma,
   * so the image of a point at height z sits at z' = -(z + 2d). Image currents and charges keep the
   * perfect-mirror signs. Good ground -> d -> 0 (perfect mirror); eps_c -> 1 -> d -> infinity (free space). */
  function complexDepth(eps, sigma, lambda) {
    const er = eps - 1, ei = -60 * lambda * sigma;            // eps_c - 1
    const m = Math.hypot(er, ei);
    if (m < 1e-9) return null;                                 // no ground at all
    let sr = Math.sqrt((m + er) / 2), si = Math.sqrt(Math.max(0, (m - er) / 2)); if (ei < 0) si = -si;
    const k0 = 2 * Math.PI / lambda;
    const gr = -k0 * si, gi = k0 * sr;                         // gamma = j k0 sqrt(eps_c - 1)
    const den = gr * gr + gi * gi;
    return [gr / den, -gi / den];                              // d = 1 / gamma
  }
  // psi of the image of piece p0-p1 at complex depth d = (dr, di), seen from r
  function psiImg(r, p0, p1, a, k, dr, di, out, o) {
    const ex = p1[0] - p0[0], ey = p1[1] - p0[1], ez = p1[2] - p0[2];
    const L = Math.sqrt(ex * ex + ey * ey + ez * ez), h = L / 2;
    const one = (t, w) => {
      const sx = p0[0] + ex * t, sy = p0[1] + ey * t, sz = p0[2] + ez * t;
      const dx = r[0] - sx, dy = r[1] - sy, dzr = r[2] + sz + 2 * dr, dzi = 2 * di;
      const R2r = dx * dx + dy * dy + dzr * dzr - dzi * dzi + a * a, R2i = 2 * dzr * dzi;
      const m = Math.hypot(R2r, R2i);
      const Rr = Math.sqrt((m + R2r) / 2); let Ri = Math.sqrt(Math.max(0, (m - R2r) / 2)); if (R2i < 0) Ri = -Ri;
      const amp = Math.exp(k * Ri), er = amp * Math.cos(k * Rr), ei = -amp * Math.sin(k * Rr);
      const den = Rr * Rr + Ri * Ri;
      return [w * (er * Rr + ei * Ri) / den, w * (ei * Rr - er * Ri) / den];
    };
    // far pieces: one point; otherwise 8-point Gauss (the image is never singular: it lies at least |2d| away)
    const cx = r[0] - (p0[0] + p1[0]) / 2, cy = r[1] - (p0[1] + p1[1]) / 2, cz = r[2] + (p0[2] + p1[2]) / 2 + 2 * dr;
    if (cx * cx + cy * cy + cz * cz + 4 * di * di > 64 * L * L) { const v = one(0.5, L); out[o] = v[0]; out[o + 1] = v[1]; return; }
    let re = 0, im = 0;
    for (let q = 0; q < 8; q++) { const v = one(0.5 + 0.5 * GL_X[q], GL_W[q] * h); re += v[0]; im += v[1]; }
    out[o] = re; out[o + 1] = im;
  }

  /* ---------- complex LU factorisation with partial pivoting (row-major, in place) ----------
   * Factor once, then solve for as many right-hand sides as needed (sources and line ports).
   * Large matrices go through a blocked version (luFactorBlocked) because the simple column-by-column
   * loop streams the whole trailing matrix through memory once per column. Both perform, for every
   * matrix entry, the same updates with the same operands in the same order, so the factors are
   * bit-identical; only the loop order (and so cache use) differs. */
  const LU_BLOCK_MIN = 128, LU_NB = 32, LU_JB = 512;
  function luFactor(n, Ar, Ai) {
    return n >= LU_BLOCK_MIN ? luFactorBlocked(n, Ar, Ai, LU_NB, LU_JB) : luFactorSimple(n, Ar, Ai);
  }
  function luFactorSimple(n, Ar, Ai) {
    const piv = new Int32Array(n);
    for (let c = 0; c < n; c++) {
      let p = c, best = -1;
      for (let r = c; r < n; r++) { const m = Ar[r * n + c] ** 2 + Ai[r * n + c] ** 2; if (m > best) { best = m; p = r; } }
      if (best === 0) throw new Error('Singular matrix — check that wires connect properly.');
      piv[c] = p;
      if (p !== c) {
        for (let j = 0; j < n; j++) {
          let t = Ar[c * n + j]; Ar[c * n + j] = Ar[p * n + j]; Ar[p * n + j] = t;
          t = Ai[c * n + j]; Ai[c * n + j] = Ai[p * n + j]; Ai[p * n + j] = t;
        }
      }
      const rc = c * n, pr = Ar[rc + c], pi = Ai[rc + c], pm = pr * pr + pi * pi;
      for (let r = c + 1; r < n; r++) {
        const rr = r * n, xr = Ar[rr + c], xi = Ai[rr + c];
        if (xr === 0 && xi === 0) continue;
        const fr = (xr * pr + xi * pi) / pm, fi = (xi * pr - xr * pi) / pm;
        Ar[rr + c] = fr; Ai[rr + c] = fi;            // keep the multiplier (L part)
        for (let j = c + 1; j < n; j++) {
          const ar = Ar[rc + j], ai = Ai[rc + j];
          Ar[rr + j] -= fr * ar - fi * ai; Ai[rr + j] -= fr * ai + fi * ar;
        }
      }
    }
    return { n, Ar, Ai, piv };
  }
  /* Blocked right-looking form of luFactorSimple. For a panel of nb columns [k, ke): factor the panel
   * (pivot search, full-row swaps, updates restricted to panel columns), then bring the columns right of
   * the panel up to date, nb column steps at a time, in strips of jb columns so the panel's U rows and the
   * row being updated stay in cache. Entry (r, j) still receives the step-c update for c = 0, 1, ... in
   * increasing order, each computed by the same expression from the same multiplier and the same final
   * U entry, and a step skipped by the simple loop (zero entry below the pivot) is skipped here too
   * (recorded in skip, because a multiplier that underflowed to zero is not skipped there). */
  function luFactorBlocked(n, Ar, Ai, nb, jb) {
    const piv = new Int32Array(n), skip = new Uint8Array(n * nb);
    for (let k = 0; k < n; k += nb) {
      const ke = Math.min(n, k + nb);
      skip.fill(0);
      for (let c = k; c < ke; c++) {
        let p = c, best = -1;
        for (let r = c; r < n; r++) { const m = Ar[r * n + c] ** 2 + Ai[r * n + c] ** 2; if (m > best) { best = m; p = r; } }
        if (best === 0) throw new Error('Singular matrix — check that wires connect properly.');
        piv[c] = p;
        if (p !== c) {
          for (let j = 0; j < n; j++) {
            let t = Ar[c * n + j]; Ar[c * n + j] = Ar[p * n + j]; Ar[p * n + j] = t;
            t = Ai[c * n + j]; Ai[c * n + j] = Ai[p * n + j]; Ai[p * n + j] = t;
          }
          const sc = c * nb, sp = p * nb;
          for (let q = 0; q < c - k; q++) { const t = skip[sc + q]; skip[sc + q] = skip[sp + q]; skip[sp + q] = t; }
        }
        const rc = c * n, pr = Ar[rc + c], pi = Ai[rc + c], pm = pr * pr + pi * pi;
        for (let r = c + 1; r < n; r++) {
          const rr = r * n, xr = Ar[rr + c], xi = Ai[rr + c];
          if (xr === 0 && xi === 0) { skip[r * nb + c - k] = 1; continue; }
          const fr = (xr * pr + xi * pi) / pm, fi = (xi * pr - xr * pi) / pm;
          Ar[rr + c] = fr; Ai[rr + c] = fi;
          for (let j = c + 1; j < ke; j++) {
            const ar = Ar[rc + j], ai = Ai[rc + j];
            Ar[rr + j] -= fr * ar - fi * ai; Ai[rr + j] -= fr * ai + fi * ar;
          }
        }
      }
      if (ke === n) break;
      // Columns right of the panel: row r takes steps c = k .. min(r, ke) - 1. Rows run upward in r, so
      // the U row c used by row r was finished earlier in the same strip.
      for (let j0 = ke; j0 < n; j0 += jb) {
        const j1 = Math.min(n, j0 + jb);
        for (let r = k + 1; r < n; r++) {
          const rr = r * n, cEnd = r < ke ? r : ke, sr = r * nb - k;
          let c = k;
          // four steps per pass over the strip while none of them is skipped: the entry is loaded and
          // stored once instead of four times, the subtractions are the same and in the same order
          while (c + 4 <= cEnd) {
            if (skip[sr + c] | skip[sr + c + 1] | skip[sr + c + 2] | skip[sr + c + 3]) break;
            const f0r = Ar[rr + c], f0i = Ai[rr + c], f1r = Ar[rr + c + 1], f1i = Ai[rr + c + 1];
            const f2r = Ar[rr + c + 2], f2i = Ai[rr + c + 2], f3r = Ar[rr + c + 3], f3i = Ai[rr + c + 3];
            const r0 = c * n, r1 = r0 + n, r2 = r1 + n, r3 = r2 + n;
            for (let j = j0; j < j1; j++) {
              let xr = Ar[rr + j], xi = Ai[rr + j], ar = Ar[r0 + j], ai = Ai[r0 + j];
              xr -= f0r * ar - f0i * ai; xi -= f0r * ai + f0i * ar;
              ar = Ar[r1 + j]; ai = Ai[r1 + j];
              xr -= f1r * ar - f1i * ai; xi -= f1r * ai + f1i * ar;
              ar = Ar[r2 + j]; ai = Ai[r2 + j];
              xr -= f2r * ar - f2i * ai; xi -= f2r * ai + f2i * ar;
              ar = Ar[r3 + j]; ai = Ai[r3 + j];
              xr -= f3r * ar - f3i * ai; xi -= f3r * ai + f3i * ar;
              Ar[rr + j] = xr; Ai[rr + j] = xi;
            }
            c += 4;
          }
          for (; c < cEnd; c++) {
            if (skip[sr + c]) continue;
            const fr = Ar[rr + c], fi = Ai[rr + c], rc = c * n;
            for (let j = j0; j < j1; j++) {
              const ar = Ar[rc + j], ai = Ai[rc + j];
              Ar[rr + j] -= fr * ar - fi * ai; Ai[rr + j] -= fr * ai + fi * ar;
            }
          }
        }
      }
    }
    return { n, Ar, Ai, piv };
  }
  function luSolve(F, br0, bi0) {
    const { n, Ar, Ai, piv } = F;
    const br = Float64Array.from(br0), bi = Float64Array.from(bi0);
    for (let c = 0; c < n; c++) { const p = piv[c]; if (p !== c) { let t = br[c]; br[c] = br[p]; br[p] = t; t = bi[c]; bi[c] = bi[p]; bi[p] = t; } }
    for (let c = 0; c < n; c++) {
      const vr = br[c], vi = bi[c]; if (vr === 0 && vi === 0) continue;
      for (let r = c + 1; r < n; r++) {
        const fr = Ar[r * n + c], fi = Ai[r * n + c];
        if (fr === 0 && fi === 0) continue;
        br[r] -= fr * vr - fi * vi; bi[r] -= fr * vi + fi * vr;
      }
    }
    const xr = new Float64Array(n), xi = new Float64Array(n);
    for (let r = n - 1; r >= 0; r--) {
      let sr = br[r], si = bi[r];
      for (let j = r + 1; j < n; j++) {
        const ar = Ar[r * n + j], ai = Ai[r * n + j];
        sr -= ar * xr[j] - ai * xi[j]; si -= ar * xi[j] + ai * xr[j];
      }
      const pr = Ar[r * n + r], pi = Ai[r * n + r], pm = pr * pr + pi * pi;
      xr[r] = (sr * pr + si * pi) / pm; xi[r] = (si * pr - sr * pi) / pm;
    }
    return [xr, xi];
  }

  /* ---------- locate a feed/load gap: returns {seg, half, wireDir} ---------- */
  function locate(mesh, spec) {
    const p = parsePos(spec);
    if (!p) return null;
    const list = mesh.wireSegs[p.wire];
    if (!list || !list.length) return null;
    let si, atEnd;
    if (p.where === 'b') { si = list[0]; atEnd = false; }
    else if (p.where === 'e') { si = list[list.length - 1]; atEnd = true; }
    else {
      // node nearest the wire centre
      let tot = 0; list.forEach(s => tot += mesh.segs[s].len);
      let t = 0, best = 0, bd = Infinity;
      for (let k = 0; k < list.length - 1; k++) { t += mesh.segs[list[k]].len; const d = Math.abs(t - tot / 2); if (d < bd) { bd = d; best = k; } }
      if (list.length === 1) { si = list[0]; atEnd = false; } else { si = list[best]; atEnd = true; }
    }
    return { seg: si, half: 2 * si + (atEnd ? 1 : 0), dir: mesh.segs[si].dir };
  }

  /* basis participation in a half: returns sign (+1/-1) of flow vs. dir, or 0 */
  function partSign(b, half, dir) {
    let s = 0;
    if (b.a && b.a.half === half) s += dot(b.a.d, dir) > 0 ? 1 : -1;
    if (b.b && b.b.half === half) s += dot(b.b.d, dir) > 0 ? 1 : -1;
    return s;
  }

  /* ---------- [feed-network lane] measured one-port termination: load type 3 ----------
   * ld.zf = [[f MHz, R ohm, X ohm], ...]: the series impedance R + jX between the two terminals of the gap at ld.pos,
   * as measured at those two terminals (e^{jwt}: an inductive reactance is positive), frequencies strictly increasing.
   * Between two rows R and X are each interpolated linearly in frequency, so two passive rows stay passive in between.
   * Outside the first and last row nothing is extrapolated: the solve is refused (a relative 1e-9 at the two end rows
   * is rounding, and takes the end row as it is). The whole table is checked on every use: a malformed row, or a row
   * with R < 0 (not passive), is refused and never repaired. A two-terminal series element has no orientation.
   * It is a one-port: not a transformer, and on a drawn feed-line shield only the series common-mode impedance of that
   * conductor, not a mixed-mode choke. feednet.js holds the import of measured files and the bounds a model may carry. */
  const ZF_EDGE = 1e-9;
  // a frequency in a message: to the hertz (a computed 3.4495999999999998 reads 3.4496), unless that would put it inside lo..hi
  const zfMHz = (f, lo, hi) => { const r = +(+f).toFixed(6); return r >= lo && r <= hi ? f : r; };
  // the table's own rules; who names the load in the message. Returns the number of rows.
  function checkZf(zf, who) {
    const n = Array.isArray(zf) ? zf.length : 0;
    if (!n) throw new Error(who + ' has no measured Z(f) table: load type 3 needs zf, a list of [frequency MHz, R ohm, X ohm] rows.');
    const row = k => who + ': measured Z(f) table row ' + (k + 1);
    for (let k = 0; k < n; k++) {
      const p = zf[k];
      if (!Array.isArray(p) || p.length !== 3 || !p.every(v => typeof v === 'number' && Number.isFinite(v))) throw new Error(row(k) + ' must be [frequency MHz, R ohm, X ohm], three finite numbers.');
      if (!(p[0] > 0)) throw new Error(row(k) + ': the frequency must be above 0 MHz.');
      if (k && !(p[0] > zf[k - 1][0])) throw new Error(row(k) + ': frequencies must increase (' + p[0] + ' MHz after ' + zf[k - 1][0] + ' MHz).');
      if (p[1] < 0) throw new Error(row(k) + ' (' + p[0] + ' MHz) has R = ' + p[1] + ' ohm. A negative resistance is not passive; measured data is not repaired here: correct it or measure again.');
    }
    return n;
  }
  // [R, X] of the load's table at f MHz. index: the load's place in model.loads, for the message (or who, a name to use instead).
  function measuredZ(ld, f, index, who) {
    if (who === undefined) who = 'Load ' + ((index | 0) + 1) + ' (' + (ld && ld.pos) + ')';
    const zf = ld && ld.zf, n = checkZf(zf, who), a = zf[0], b = zf[n - 1];
    if (!(f >= a[0] * (1 - ZF_EDGE) && f <= b[0] * (1 + ZF_EDGE))) throw new Error(who + ': the measured Z(f) table covers ' + (n > 1 ? a[0] + ' to ' + b[0] + ' MHz' : a[0] + ' MHz only') + '; ' + zfMHz(f, a[0], b[0]) + ' MHz is outside it. Measured data is not extrapolated.');
    if (f <= a[0]) return [a[1], a[2]];
    if (f >= b[0]) return [b[1], b[2]];
    let k = 1; while (zf[k][0] < f) k++;
    const hi = zf[k], lo = zf[k - 1];
    if (hi[0] === f) return [hi[1], hi[2]];
    const t = (f - lo[0]) / (hi[0] - lo[0]);
    return [lo[1] + (hi[1] - lo[1]) * t, lo[2] + (hi[2] - lo[2]) * t];
  }

  /* ---------- main solve ---------- */
  /* Sommerfeld remainder: for every pair of half segments (test i, source j), with unit directions u,
   *   G_ij = int_i int_j u_i . E_rem(r_i; r_j, u_j) dl dl,   E_rem from the interpolation table,
   * then Z_mn += (eta / 4 pi) (j / k) sum s s' G over the pieces of test basis m and source basis n.
   * Reciprocity makes G symmetric, so only j >= i is computed. */
  function sommerfeldFill(mesh, sctx, k, pre, Zr, Zi) {
    const { halves, bases } = mesh, Hn = halves.length, N = bases.length;
    let zmin = Infinity, zmax = 0, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, Lmax = 0;
    halves.forEach(h => [h.p0, h.p1].forEach(p => {
      zmin = Math.min(zmin, p[2]); zmax = Math.max(zmax, p[2]);
      x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]);
    }));
    halves.forEach(h => { Lmax = Math.max(Lmax, h.len); });
    const rhoMax = Math.hypot(x1 - x0, y1 - y0), Rmin = Math.max(2 * zmin, 1e-4);
    const tab = SOMM.cachedTable(sctx, Rmin, Math.hypot(rhoMax, 2 * zmax) + 1e-6, Math.max(0.2, Math.atan2(rhoMax, Rmin)));
    mesh.sommPoints = tab.points;
    const used = new Uint8Array(Hn);
    bases.forEach(b => [b.a, b.b].forEach(pp => { if (pp) used[pp.half] = 1; }));
    const list = []; for (let h = 0; h < Hn; h++) if (used[h]) list.push(h);
    const idx = new Int32Array(Hn).fill(-1); list.forEach((h, i) => { idx[h] = i; });
    const M = list.length, Gr = new Float64Array(M * M), Gi = new Float64Array(M * M);
    const F = new Float64Array(8);
    const GQ = { 1: { x: [0], w: [2] } }; [2, 3, 4, 6].forEach(n => { GQ[n] = SOMM.gauss(n); });
    const field = (r, s, t, out) => {      // t . E at r from unit element s at source point (s carries the point)
      const dx = r[0] - s[0], dy = r[1] - s[1], rho = Math.hypot(dx, dy), Z = r[2] + s[2];
      tab.evalF(rho, Z, F);
      let cx = 1, cy = 0; if (rho > 1e-9) { cx = dx / rho; cy = dy / rho; }
      const u = s[3], v = s[4], w = s[5];
      const sr = u * cx + v * cy, sf = -u * cy + v * cx, tr = t[0] * cx + t[1] * cy, tf = -t[0] * cy + t[1] * cx, tz = t[2];
      const a1 = w * tz, a2 = w * tr - sr * tz, hr = sr * tr, hf = sf * tf;
      out[0] += a1 * F[0] + a2 * F[2] + hr * F[4] + hf * F[6];
      out[1] += a1 * F[1] + a2 * F[3] + hr * F[5] + hf * F[7];
    };
    const acc = new Float64Array(2), sp = new Float64Array(6), rp = [0, 0, 0];
    for (let a = 0; a < M; a++) {
      const hi = halves[list[a]], ui = hi.seg.dir, mi = hi.mid;
      for (let b = a; b < M; b++) {
        const hj = halves[list[b]], uj = hj.seg.dir, mj = hj.mid;
        const Rimg = Math.hypot(mi[0] - mj[0], mi[1] - mj[1], mi[2] + mj[2]), L = Math.max(hi.len, hj.len);
        const nq = Rimg > 4 * L ? 1 : Rimg > 2 * L ? 2 : Rimg > 1 * L ? 3 : Rimg > 0.5 * L ? 4 : 6;
        const g = GQ[nq];
        acc[0] = 0; acc[1] = 0;
        sp[3] = uj[0]; sp[4] = uj[1]; sp[5] = uj[2];
        for (let p = 0; p < nq; p++) {
          const tp = (1 + g.x[p]) / 2, wp = g.w[p] / 2 * hi.len;
          rp[0] = hi.p0[0] + (hi.p1[0] - hi.p0[0]) * tp; rp[1] = hi.p0[1] + (hi.p1[1] - hi.p0[1]) * tp; rp[2] = hi.p0[2] + (hi.p1[2] - hi.p0[2]) * tp;
          for (let q = 0; q < nq; q++) {
            const tq = (1 + g.x[q]) / 2, wq = g.w[q] / 2 * hj.len;
            sp[0] = hj.p0[0] + (hj.p1[0] - hj.p0[0]) * tq; sp[1] = hj.p0[1] + (hj.p1[1] - hj.p0[1]) * tq; sp[2] = hj.p0[2] + (hj.p1[2] - hj.p0[2]) * tq;
            const a0 = acc[0], a1 = acc[1];
            field(rp, sp, ui, acc);
            acc[0] = a0 + (acc[0] - a0) * wp * wq; acc[1] = a1 + (acc[1] - a1) * wp * wq;
          }
        }
        Gr[a * M + b] = Gr[b * M + a] = acc[0]; Gi[a * M + b] = Gi[b * M + a] = acc[1];
      }
    }
    // assemble: Z += pre (j/k) G  ->  Zr += -pre Gi / k, Zi += pre Gr / k
    const c = pre / k, pI = new Int32Array(2 * N).fill(-1), pS = new Float64Array(2 * N);
    bases.forEach((b, n) => [b.a, b.b].forEach((x, q) => { if (x) { pI[2 * n + q] = idx[x.half]; pS[2 * n + q] = Math.sign(dot(x.d, halves[x.half].seg.dir)); } }));
    for (let m = 0; m < N; m++) for (let qa = 0; qa < 2; qa++) {
      const oa = pI[2 * m + qa]; if (oa < 0) continue;
      const sa = pS[2 * m + qa] * c, row = m * N, oM = oa * M;
      for (let n = 0; n < N; n++) for (let qb = 0; qb < 2; qb++) {
        const ob = pI[2 * n + qb]; if (ob < 0) continue;
        const o = oM + ob, w = sa * pS[2 * n + qb];
        Zr[row + n] -= w * Gi[o]; Zi[row + n] += w * Gr[o];
      }
    }
  }

  /* If a model has more unknowns than the solver allows, long passive wires (longer than one wavelength,
   * carrying no source, load or transmission line, such as a mast or a long boom) are cut into coarser
   * segments, longest first: first lambda/20, then lambda/10. Their current usually varies slowly, so this
   * mostly changes the results little, but a passive wire close to the antenna carries induced current and
   * the effect depends on that coupling; the warning gives the counts so it can be checked. Models that fit are untouched. */
  const MAX_UNKNOWNS = 2500;
  function fitMesh(model, f, budget) {   // budget: topology diagnostics only (solvedMesh below); solve() gives none
    const mesh = buildMesh(model, f);
    if (mesh.bases.length <= MAX_UNKNOWNS) return mesh;
    const lambda = lambdaOf(f);
    const active = new Set();
    (model.sources || []).concat(model.loads || []).forEach(s => { const p = parsePos(s.pos); if (p) active.add(p.wire); });
    (model.tls || []).forEach(t => [t.p1, t.p2].forEach(x => { const p = parsePos(x); if (p) active.add(p.wire); }));
    const lenOf = w => Math.hypot(w.x2 - w.x1, w.y2 - w.y1, w.z2 - w.z1);
    const cand = (model.wires || []).map((w, i) => ({ i, L: lenOf(w) })).filter(o => !active.has(o.i) && o.L > lambda).sort((a, b) => b.L - a.L);
    if (!cand.length) return mesh;
    const segs = (model.wires || []).map(w => w.seg), done = [];
    for (const per of [20, 10]) {
      for (const c of cand) {
        // topology diagnostics only: stop when the allowed extra mesh work (in segments) is used up
        if (budget) { if (!(budget.left > 0)) { mesh.unfitted = true; return mesh; } budget.left -= mesh.segs.length; }
        segs[c.i] = Math.max(2, Math.ceil(c.L / (lambda / per)));
        if (!done.includes(c.i)) done.push(c.i);
        const m2 = Object.assign({}, model, { wires: model.wires.map((w, i) => (segs[i] === w.seg ? w : Object.assign({}, w, { seg: segs[i] }))) });
        const mesh2 = buildMesh(m2, f);
        if (mesh2.bases.length <= MAX_UNKNOWNS) {
          mesh2.warnings.push('To stay within ' + MAX_UNKNOWNS + ' unknowns, the long passive wire' + (done.length > 1 ? 's ' : ' ') +
            done.map(i => 'w' + (i + 1)).join(', ') + ' (no source, load or line on ' + (done.length > 1 ? 'them' : 'it') + ') ' + (done.length > 1 ? 'were' : 'was') +
            ' cut into coarser segments, about λ/' + per + ' at ' + f + ' MHz (' + done.map(i => 'w' + (i + 1) + ': ' + mesh2.wireSegs[i].length + ' segments').join(', ') + '). This usually changes the results little, but a passive wire close to the antenna carries induced current. To check, set Seg on those wires to these counts, then try finer counts on one wire at a time and compare impedance and gain.');
          return mesh2;
        }
      }
    }
    return mesh;
  }

  /* Topology diagnostics (topology.js): the mesh solve() builds for this model and frequency (boom correction and the
   * coarser long passive wires included), without solving. budget = { left: segments } bounds the extra meshes built
   * to fit an over-size model (one per long passive wire tried): when it runs out, the mesh as first built comes back
   * with unfitted: true. Without a budget it is exactly the mesh of solve(). */
  function solvedMesh(model, f, budget) { return fitMesh(applyBoom(model, f), f, budget); }

  function checkGroundGeometry(model) {
    if (!model.ground || !(model.ground.type > 0)) return;
    const height = +model.ground.height || 0;
    const buried = model.wires.findIndex(w =>
      w.z1 + height <= -GROUND_CONTACT_TOL || w.z2 + height <= -GROUND_CONTACT_TOL);
    if (buried !== -1) throw new Error('Wire ' + (buried + 1) + ' extends below ground after the height offset. Buried wires and wires crossing the ground plane beyond the contact tolerance are unsupported.');
  }

  /* ---------- boom correction ----------
   * An element mounted through a metal boom resonates as if it were shorter than it is, so it must be cut longer
   * than its free-space length. DL6WU's measurements, curve-fitted by G3SEK: for a round boom bonded to the element,
   * the correction to the total element length is BC * boom diameter with
   *   BC = 733 B (0.055 - B) - 504 B (0.03 - B),  B = boom diameter in wavelengths (valid up to about 0.055),
   * and about half of that for an element insulated from the boom. The element length is not a parameter.
   * Sommerwire takes the entered lengths as built (through the boom) and shortens each element electrically by the
   * correction, so the boom itself is not drawn. Elements are straight open chains of wires square to the boom. */
  function straightGroups(wires) {
    const key = (x, y, z) => Math.round(x / 1e-5) + ',' + Math.round(y / 1e-5) + ',' + Math.round(z / 1e-5);
    const ends = new Map(), add = (k, i, e) => { if (!ends.has(k)) ends.set(k, []); ends.get(k).push([i, e]); };
    const ok = wires.map(w => Math.hypot(w.x2 - w.x1, w.y2 - w.y1, w.z2 - w.z1) > 0);
    wires.forEach((w, i) => { if (!ok[i]) return; add(key(w.x1, w.y1, w.z1), i, 0); add(key(w.x2, w.y2, w.z2), i, 1); });
    const dirOf = w => { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1, w.z2 - w.z1); return [(w.x2 - w.x1) / L, (w.y2 - w.y1) / L, (w.z2 - w.z1) / L]; };
    const seen = new Set(), groups = [];
    wires.forEach((w0, i0) => {
      if (!ok[i0] || seen.has(i0)) return;
      const d0 = dirOf(w0), members = [i0]; seen.add(i0); let straight = true;
      const queue = [i0];
      while (queue.length) {
        const i = queue.pop(), w = wires[i];
        for (const k of [key(w.x1, w.y1, w.z1), key(w.x2, w.y2, w.z2)]) {
          const at = ends.get(k);
          if (at.length > 2) straight = false;
          for (const [j] of at) if (!seen.has(j)) {
            seen.add(j); members.push(j); queue.push(j);
            const d = dirOf(wires[j]); if (Math.abs(Math.abs(d[0] * d0[0] + d[1] * d0[1] + d[2] * d0[2]) - 1) > 1e-6) straight = false;
          }
        }
      }
      if (straight) groups.push({ members, dir: d0 });
    });
    return groups;
  }
  function boomFraction(B) { return 733 * B * (0.055 - B) - 504 * B * (0.03 - B); }
  function applyBoom(model, f) {
    const bm = model.boom;
    if (!bm || !(+bm.d > 0) || !(bm.mount === 'bonded' || bm.mount === 'insulated')) return model;
    const lambda = lambdaOf(f), D = +bm.d / 1000, B = D / lambda;
    const axis = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[bm.axis] || [1, 0, 0];
    const notes = [];
    let frac = boomFraction(Math.min(B, 0.055));
    if (B > 0.055) notes.push('The boom is ' + B.toFixed(3) + ' λ thick, beyond the 0.055 λ the DL6WU/G3SEK correction covers; the correction for 0.055 λ was used.');
    if (bm.mount === 'insulated') frac *= 0.5;
    const corr = Math.max(0, frac * D);          // metres off the total element length
    if (!(corr > 0)) return model;
    const m = Object.assign({}, model, { wires: model.wires.map(w => Object.assign({}, w)) });
    const done = [];
    for (const g of straightGroups(model.wires)) {
      if (Math.abs(g.dir[0] * axis[0] + g.dir[1] * axis[1] + g.dir[2] * axis[2]) > 0.05) continue;   // not square to the boom
      // the two outer ends of the chain: the extreme projections on its direction
      let lo = Infinity, hi = -Infinity;
      const proj = (x, y, z) => x * g.dir[0] + y * g.dir[1] + z * g.dir[2];
      g.members.forEach(i => { const w = model.wires[i]; for (const t of [proj(w.x1, w.y1, w.z1), proj(w.x2, w.y2, w.z2)]) { lo = Math.min(lo, t); hi = Math.max(hi, t); } });
      if (hi - lo <= 2 * corr) continue;
      const moveEnd = (w, e, sgn) => { const k = e ? ['x2', 'y2', 'z2'] : ['x1', 'y1', 'z1']; k.forEach((c, q) => { w[c] += sgn * g.dir[q] * corr / 2; }); };
      g.members.forEach(i => {
        const w0 = model.wires[i], w = m.wires[i];
        if (Math.abs(proj(w0.x1, w0.y1, w0.z1) - lo) < 1e-6) moveEnd(w, 0, 1); else if (Math.abs(proj(w0.x1, w0.y1, w0.z1) - hi) < 1e-6) moveEnd(w, 0, -1);
        if (Math.abs(proj(w0.x2, w0.y2, w0.z2) - lo) < 1e-6) moveEnd(w, 1, 1); else if (Math.abs(proj(w0.x2, w0.y2, w0.z2) - hi) < 1e-6) moveEnd(w, 1, -1);
      });
      done.push(g.members.slice().sort((a, b) => a - b)[0]);
    }
    if (done.length) notes.push('Boom correction (' + (bm.mount === 'insulated' ? 'insulated' : 'bonded') + ' through a ' + (+bm.d) + ' mm boom): ' + done.length + ' element' + (done.length > 1 ? 's' : '') + ' (starting at ' + done.slice(0, 6).map(i => 'w' + (i + 1)).join(', ') + (done.length > 6 ? ' …' : '') + ') solved ' + (corr * 1000).toFixed(1) + ' mm shorter than drawn, so the lengths you entered are the lengths to cut.');
    else notes.push('Boom correction is on, but no straight element square to the ' + (bm.axis || 'x').toUpperCase() + ' axis was found.');
    m._boomNotes = notes;
    return m;
  }

  function solve(model, f) {
    checkGroundGeometry(model);
    model = applyBoom(model, f);
    const mesh = fitMesh(model, f);
    if (model._boomNotes) mesh.warnings.push(...model._boomNotes);
    const { segs, nodes, halves, bases, hasGround } = mesh;
    const N = bases.length;
    if (!segs.length) throw new Error('No wires defined.');
    if (!N) throw new Error('No connected current paths — every wire has two free ends and no source can drive it.');
    if (N > MAX_UNKNOWNS) throw new Error('Model too large (' + N + ' unknowns, maximum ' + MAX_UNKNOWNS + '), even with long passive wires cut into λ/10 segments. Reduce segment density.');
    // [feed-network lane] a measured Z(f) table (load type 3) that cannot be used at this frequency is refused here, before the matrix is built
    // [system lane] load type 3 is the measured table here; a ferrite choke (upstream's type 3) is type 4 in this edition
    if (f > 120 && (model.loads || []).some(ld => ld && ld.type === 4)) mesh.warnings.push('Ferrite data (Fair-Rite) only go up to 120 MHz; at ' + +f.toFixed(1) + ' MHz the ferrite chokes use the 120 MHz permeability, so their impedance and loss are uncertain.');
    (model.loads || []).forEach((ld, i) => {
      if (ld && ld.type === 3 && CHOKE_KEYS.some(k => ld[k] !== undefined && ld[k] !== null)) throw new Error('Load ' + (i + 1) + ' (' + ld.pos + ') is type 3, a measured Z(f) table in this model, but it carries ferrite-choke fields (' + CHOKE_KEYS.filter(k => ld[k] !== undefined && ld[k] !== null).join(', ') + '): a ferrite choke is load type 4 here.');
      if (ld && ld.type === 4) checkChoke(ld, 'Load ' + (i + 1) + ' (' + ld.pos + ')');
    });
    (model.loads || []).forEach((ld, i) => { if (ld.type === 3) measuredZ(ld, f, i); });
    const k = 2 * Math.PI / mesh.lambda;
    const omega = 2 * Math.PI * f * 1e6;
    const S = segs.length, Hn = halves.length;

    // Kernel tables are built one row at a time: all half pieces seen from a node, and all segments
    // seen from a test point. Bases are ordered by node and run along the wires, so rows are reused.
    const nNodes = nodes.length;
    const pt = i => (i < nNodes ? nodes[i].p : segs[i - nNodes].mid);
    const segM0 = segs.map(s => mirror(s.p0)), segM1 = segs.map(s => mirror(s.p1));
    // real ground (type 2): complex image unless the perfect mirror (as MININEC) was chosen
    const gnd = model.ground || {};
    // real ground (type 2) for the impedance: Sommerfeld (default), complex image, or perfect mirror (as MININEC)
    const wantSomm = hasGround && gnd.type === 2 && (gnd.nf === undefined || gnd.nf === '' || gnd.nf === 'sommerfeld' || gnd.nf === 'somm-pec-test');
    const wantComplex = hasGround && gnd.type === 2 && gnd.nf === 'complex';
    const earthed = new Set();
    // Structures connected to a ground node (found through the wire junctions). If there are any, the whole
    // model uses the perfect image: a perfect image for some wires and a complex one for others is not
    // energy-consistent (the feed resistance can even go negative), and a complex image cannot carry current
    // into the soil.
    {
      const par = nodes.map((_, i) => i), find = i => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
      segs.forEach(sg => { const a = find(sg.n0), b = find(sg.n1); if (a !== b) par[a] = b; });
      const gc = new Set(); nodes.forEach((nd, i) => { if (nd.ground) gc.add(find(i)); });
      if (gc.size) segs.forEach(sg => { if (gc.has(find(sg.n0))) earthed.add(sg.wire); });
    }
    if ((wantComplex || wantSomm) && earthed.size) mesh.warnings.push('Wires touching the ground (' + [...earthed].map(w => 'w' + (w + 1)).slice(0, 6).join(', ') + (earthed.size > 6 ? ' …' : '') + '): the impedance is solved over perfect ground for the whole model, as MMANA does, because the complex image cannot carry current into the soil and mixing the two images is not energy-consistent. The far field still uses the real ground. Ground loss at those wires is only the load you place at their base (house downpipes include their earth resistance). This applies even to a wire far away or not connected to the antenna: if such a wire is not part of what you want to model, raise it off the ground or remove it.');
    const cdepth = wantComplex ? complexDepth(+gnd.eps || 13, Number.isFinite(+gnd.sigma) && gnd.sigma !== '' ? +gnd.sigma : 0.005, mesh.lambda) : null;
    const noImage = wantComplex && !cdepth;
    const allPec = earthed.size > 0;
    const somm = wantSomm && !allPec;
    // Sommerfeld ground: quasi-static image (perfect-mirror geometry scaled by Gamma) plus the tabulated remainder
    let gR = 1, gI = 0, sctx = null;
    if (somm) {
      const epsr = +gnd.eps || 13, epsi = 60 * mesh.lambda * (Number.isFinite(+gnd.sigma) && gnd.sigma !== '' ? +gnd.sigma : 0.005);
      sctx = SOMM.context(k, epsr, epsi, gnd.nf === 'somm-pec-test' ? 'pec' : undefined);
      gR = sctx.G[0]; gI = sctx.G[1];
    }
    if (cdepth && !allPec) {
      // the single complex image is an approximation that degrades toward the soil: for a 20 m dipole it reads
      // 0.7 dB too high at 0.14 lambda, 3.5 dB at 0.05 lambda and 5.9 dB at 0.014 lambda (against Sommerfeld)
      const lowW = new Set(); segs.forEach(sg => { if (Math.min(sg.p0[2], sg.p1[2]) < 0.2 * mesh.lambda) lowW.add(sg.wire); });
      if (lowW.size) mesh.warnings.push('Wires ' + [...lowW].map(w => 'w' + (w + 1)).slice(0, 6).join(', ') + (lowW.size > 6 ? ' …' : '') + ' run less than 0.2 λ (' + (0.2 * mesh.lambda).toFixed(1) + ' m) above real ground. The complex image underestimates ground loss there, so the feed resistance comes out too low and the gain too high (for a 20 m dipole about 0.7 dB at 3 m, 3.5 dB at 1 m), and very close to the soil the resistance can even go negative. Choose Sommerfeld for the impedance over real ground.');
    }
    const halfM0 = halves.map(h => mirror(h.p0)), halfM1 = halves.map(h => mirror(h.p1));
    let hNode = -1;
    const hRow = new Float64Array(Hn * 2), hRowI = hasGround ? new Float64Array(Hn * 2) : null;
    function halfRow(ni) {
      if (ni === hNode) return;
      hNode = ni; const r = nodes[ni].p;
      for (let hh = 0; hh < Hn; hh++) {
        const hv = halves[hh];
        psi(r, hv.p0, hv.p1, hv.seg.a, k, hRow, 2 * hh);
        if (hasGround) { const pec = allPec; if (cdepth && !pec) psiImg(r, hv.p0, hv.p1, hv.seg.a, k, cdepth[0], cdepth[1], hRowI, 2 * hh); else if (noImage && !pec) { hRowI[2 * hh] = 0; hRowI[2 * hh + 1] = 0; } else psi(r, halfM0[hh], halfM1[hh], hv.seg.a, k, hRowI, 2 * hh); }
      }
    }
    const fullCache = new Map();
    function fullRow(pi) {
      let e = fullCache.get(pi); if (e) return e;
      const r = pt(pi), row = new Float64Array(S * 2), rowI = hasGround ? new Float64Array(S * 2) : null;
      for (let q = 0; q < S; q++) {
        const sg = segs[q];
        psi(r, sg.p0, sg.p1, sg.a, k, row, 2 * q);
        if (hasGround) { const pec = allPec; if (cdepth && !pec) psiImg(r, sg.p0, sg.p1, sg.a, k, cdepth[0], cdepth[1], rowI, 2 * q); else if (noImage && !pec) { rowI[2 * q] = 0; rowI[2 * q + 1] = 0; } else psi(r, segM0[q], segM1[q], sg.a, k, rowI, 2 * q); }
      }
      e = [row, rowI]; fullCache.set(pi, e);
      if (fullCache.size > 8) fullCache.delete(fullCache.keys().next().value);
      return e;
    }
    const bH = new Int32Array(N * 2).fill(-1), bS = new Int32Array(N * 2), bC = new Float64Array(N * 2), bD = new Float64Array(N * 6);
    bases.forEach((b, n) => [b.a, b.b].forEach((pp, q) => {
      if (!pp) return;
      bH[2 * n + q] = pp.half; bS[2 * n + q] = pp.seg; bC[2 * n + q] = pp.c;
      bD[6 * n + 3 * q] = pp.d[0]; bD[6 * n + 3 * q + 1] = pp.d[1]; bD[6 * n + 3 * q + 2] = pp.d[2];
    }));

    const Zr = new Float64Array(N * N), Zi = new Float64Array(N * N);
    const pre = ETA / (4 * Math.PI);
    for (let m = 0; m < N; m++) {
      const bm = bases[m];
      halfRow(bm.node);
      const t = add(scl(bm.a.d, segs[bm.a.seg].len / 2), bm.b ? scl(bm.b.d, segs[bm.b.seg].len / 2) : [0, 0, 0]);
      const tx = t[0], ty = t[1], tz = t[2];
      const [FA, FAi] = fullRow(nNodes + bm.a.seg);
      const [FB, FBi] = fullRow(bm.b ? nNodes + bm.b.seg : bm.node);
      const row = m * N;
      for (let n = 0; n < N; n++) {
        // vector potential jk t_m . sum d psi_half(P_m) and scalar potential (1/jk) sum c [psi(pb) - psi(pa)]
        let ar = 0, ai = 0, sr = 0, si = 0, iar = 0, iai = 0, isr = 0, isi = 0;
        for (let q = 0; q < 2; q++) {
          const hh = bH[2 * n + q]; if (hh < 0) continue;
          const od = 6 * n + 3 * q, dx = bD[od], dy = bD[od + 1], dz = bD[od + 2];
          const td = tx * dx + ty * dy + tz * dz;
          ar += td * hRow[2 * hh]; ai += td * hRow[2 * hh + 1];
          const s2 = 2 * bS[2 * n + q], c = bC[2 * n + q];
          sr += c * (FB[s2] - FA[s2]); si += c * (FB[s2 + 1] - FA[s2 + 1]);
          if (hasGround) {
            // image current (-Jx, -Jy, Jz), image charge negated
            const ti = -tx * dx - ty * dy + tz * dz;
            iar += ti * hRowI[2 * hh]; iai += ti * hRowI[2 * hh + 1];
            isr -= c * (FBi[s2] - FAi[s2]); isi -= c * (FBi[s2 + 1] - FAi[s2 + 1]);
          }
        }
        let zr = pre * (-k * ai + si / k), zi = pre * (k * ar - sr / k);
        if (hasGround) {
          const yr = pre * (-k * iai + isi / k), yi = pre * (k * iar - isr / k);
          zr += gR * yr - gI * yi; zi += gR * yi + gI * yr;
        }
        Zr[row + n] = zr; Zi[row + n] = zi;
      }
    }

    if (somm) sommerfeldFill(mesh, sctx, k, pre, Zr, Zi);

    // conductor loss (skin effect) on shared halves
    let hMap = null;
    const byHalf = () => {
      if (hMap) return hMap; hMap = new Map();
      bases.forEach((b, i) => [b.a, b.b].forEach(pp => { if (pp) { if (!hMap.has(pp.half)) hMap.set(pp.half, []); hMap.get(pp.half).push([i, pp.d]); } }));
      return hMap;
    };
    // [power hook] the real series resistance stamped on each half segment (skin effect, insulation loss) and the
    // impedance of each lumped load, recorded as stamped for MM.power; nothing below reads them
    const pwSkin = new Float64Array(Hn), pwIns = new Float64Array(Hn), pwLoads = [];
    const mat = MATERIALS[model.material | 0] || MATERIALS[0];
    if (isFinite(mat.sigma)) {
      const Rs = Math.sqrt(omega * MU0 * (mat.mu || 1) / (2 * mat.sigma));
      // a magnetic wire also has internal inductance equal to its skin resistance
      const Xs = mat.mu > 1 ? Rs : 0;
      byHalf().forEach((list, hi) => {
        const h = halves[hi]; const r = Rs / (2 * Math.PI * h.seg.a) * h.len, x = Xs / (2 * Math.PI * h.seg.a) * h.len;
        pwSkin[hi] = r;   // [power hook]
        for (const [i, di] of list) for (const [j, dj] of list) { const d = dot(di, dj); Zr[i * N + j] += r * d; Zi[i * N + j] += x * d; }
      });
    }
    // insulated wire: a distributed series impedance per metre (the thin-sheath approximation NEC-4 also uses)
    //   Z' = j omega mu0/(2 pi) (1 - 1/eps*) ln(b/a),  eps* = eps_r (1 - j tan d)
    const ins = model.ins;
    if (ins && +ins.t > 0 && +ins.er >= 1) {
      const er = +ins.er, td = +ins.tand > 0 ? +ins.tand : 0, dd = er * (1 + td * td);
      const A = 1 - 1 / dd, B = td / dd, set = Array.isArray(ins.wires) ? new Set(ins.wires) : null;
      byHalf().forEach((list, hi) => {
        const h = halves[hi]; if (set && !set.has(h.seg.wire)) return;
        const a = h.seg.a, b = a + ins.t / 1000;
        const X0 = omega * MU0 / (2 * Math.PI) * Math.log(b / a) * h.len;
        const r = X0 * B, x = X0 * A;
        pwIns[hi] = r;   // [power hook]
        for (const [i, di] of list) for (const [j, dj] of list) { const d = dot(di, dj); Zr[i * N + j] += r * d; Zi[i * N + j] += x * d; }
      });
    }

    // lumped loads
    const loadsUsed = [];
    (model.loads || []).forEach((ld, li) => {   // [power hook] li: the load's place in model.loads
      // [feed-network lane] load type 3: the measured Z(f) table at this frequency (measuredZ), checked even where it cannot be placed
      const zm = ld.type === 3 ? measuredZ(ld, f, li) : null;   // li is the [power hook] index above: one load number for the table, its messages and its power
      if (zm && !locate(mesh, ld.pos)) mesh.warnings.push('Load ' + (li + 1) + ' (' + ld.pos + '), a measured Z(f) table, is not a position on a wire of this model. It was left out.');
      const loc = locate(mesh, ld.pos); if (!loc) return;
      let zr, zi;
      if (zm) { zr = zm[0]; zi = zm[1]; } else   // [feed-network lane]
      if (ld.type === 4) [zr, zi] = chokeZ(ld, f * 1e6); else   // [system lane] ferrite choke: its winding impedance across Cs
      if (ld.type === 1) { zr = +ld.R || 0; zi = +ld.X || 0; }
      else {
        // coil: omega*L/Q in series with jwL, optionally across its own self-capacitance Cp;
        // capacitor: -j/(wC) with loss 1/(wC Qc) in series. Type 0 puts them in series, type 2 in parallel (trap).
        const L = (+ld.L || 0) * 1e-6, Cc = (+ld.C || 0) * 1e-12, Cp = (+ld.Cp || 0) * 1e-12;
        const par = (ar, ai, br, bi) => { const nr = ar * br - ai * bi, ni = ar * bi + ai * br, [qr, qi] = divC(nr, ni, ar + br, ai + bi); return [qr, qi]; };
        let lr = L > 0 && ld.Q > 0 ? omega * L / ld.Q : 0, li = omega * L;
        if (L > 0 && Cp > 0) [lr, li] = par(lr, li, 0, -1 / (omega * Cp));
        const cr = Cc > 0 && ld.Qc > 0 ? 1 / (omega * Cc * ld.Qc) : 0, ci = Cc > 0 ? -1 / (omega * Cc) : 0;
        if (ld.type === 2) {
          if (!(Cc > 0)) { zr = lr; zi = li; }
          else if (!(L > 0)) { zr = cr; zi = ci; }
          else [zr, zi] = par(lr, li, cr, ci);
        } else { zr = lr + cr; zi = li + ci; }
        if (+ld.R) zr += +ld.R;
      }
      const sg = bases.map(b => partSign(b, loc.half, loc.dir));
      // [feed-network lane] no current path through the gap: say so (legacy load types stay silent, as they always were)
      if (zm && !sg.some(x => x)) mesh.warnings.push('Load ' + (li + 1) + ' (' + ld.pos + '), a measured Z(f) table, sits on a free wire end: no current can flow through it, so it has no effect. Put it inside a wire or where two wires meet.');
      for (let i = 0; i < N; i++) if (sg[i]) for (let j = 0; j < N; j++) if (sg[j]) { Zr[i * N + j] += zr * sg[i] * sg[j]; Zi[i * N + j] += zi * sg[i] * sg[j]; }
      pwLoads.push({ index: li, half: loc.half, zr, zi, on: sg.some(x => x) });   // [power hook]
      loadsUsed.push(ld);
    });

    // ---- transmission lines ----
    // Like NEC's TL card: each line end is connected in parallel across a feed gap ("port").
    // The antenna is solved once per port (unit gap voltage); the ports then form a small network
    //   (Y_antenna + Y_lines) V = J,
    // where J is non-zero only at ports driven by a source. Sources elsewhere stay ordinary series sources.
    const fac = luFactor(N, Zr, Zi);
    const ports = [], portByHalf = new Map();
    const gapOf = spec => {
      const loc = locate(mesh, spec); if (!loc) return null;
      const sg = new Float64Array(N); let any = false;
      bases.forEach((b, i) => { const sv = partSign(b, loc.half, loc.dir); if (sv) { sg[i] = sv; any = true; } });
      if (!any) return null;
      const sgm = segs[loc.seg];
      return { loc, sg, pt: loc.half % 2 ? sgm.p1 : sgm.p0 };
    };
    const portIndex = g => {
      if (portByHalf.has(g.loc.half)) return portByHalf.get(g.loc.half);
      ports.push({ sg: g.sg, pt: g.pt, src: null }); portByHalf.set(g.loc.half, ports.length - 1);
      return ports.length - 1;
    };
    const lines = [];
    (model.tls || []).forEach((t, ti) => {
      const ga = gapOf(t.p1), gb = gapOf(t.p2);
      if (!ga || !gb || ga.loc.half === gb.loc.half) {
        mesh.warnings.push('Transmission line ' + (ti + 1) + ' (' + t.p1 + ' to ' + t.p2 + ') needs two different points on wires, not free wire ends. It was left out.');
        return;
      }
      const a = portIndex(ga), b = portIndex(gb);
      const L = +t.len > 0 ? +t.len : len(sub(ga.pt, gb.pt));
      if (!(L > 0)) { mesh.warnings.push('Transmission line ' + (ti + 1) + ' has zero length. It was left out.'); return; }
      // matched loss in dB per 100 m, given at lossF MHz and scaled with sqrt(f) (skin effect), or as is without lossF
      const dbm = +t.loss > 0 ? +t.loss / 100 * (+t.lossF > 0 ? Math.sqrt(f / +t.lossF) : 1) : 0;
      lines.push({ a, b, z0: +t.z0 > 0 ? +t.z0 : 50, vf: +t.vf > 0 ? Math.min(1, +t.vf) : 1, L, rev: !!t.rev, alpha: dbm / (20 / Math.LN10), index: ti });   // [power hook] index
    });

    // ---- sources: on a line port they drive the network, elsewhere they are series gap sources ----
    const br = new Float64Array(N), bi = new Float64Array(N);
    const srcs = [];
    (model.sources || []).forEach(sc => {
      const loc = locate(mesh, sc.pos); if (!loc) return;
      const ph = (+sc.phase || 0) * Math.PI / 180, mag = (sc.mag === undefined || sc.mag === '') ? 1 : +sc.mag;
      const vr = mag * Math.cos(ph), vi = mag * Math.sin(ph);
      if (portByHalf.has(loc.half)) {
        const k = portByHalf.get(loc.half);
        if (ports[k].src) { mesh.warnings.push('Two sources on the same feed point ' + sc.pos + '; only the first is used.'); return; }
        ports[k].src = { vr, vi }; srcs.push({ spec: sc.pos, vr, vi, port: k, ratio: +sc.ratio > 0 ? +sc.ratio : 1 }); return;
      }
      const sg = bases.map(b => partSign(b, loc.half, loc.dir));
      if (!sg.some(x => x)) { mesh.warnings.push('Source ' + sc.pos + ' sits on a free wire end and cannot be fed.'); return; }
      sg.forEach((sv, i) => { if (sv) { br[i] += sv * vr; bi[i] += sv * vi; } });
      srcs.push({ spec: sc.pos, vr, vi, sg, ratio: +sc.ratio > 0 ? +sc.ratio : 1 });
    });
    if (!srcs.length) throw new Error('No valid source. Add a source such as "w1c" (wire 1 centre).');

    const [x0r, x0i] = luSolve(fac, br, bi);
    let Ir = x0r, Ii = x0i;
    const P = ports.length;
    const Ytr = new Float64Array(P * P), Yti = new Float64Array(P * P);
    const g0r = new Float64Array(P), g0i = new Float64Array(P), Vr = new Float64Array(P), Vi = new Float64Array(P);
    if (P) {
      const dotS = (sg, vr, vi) => { let a = 0, b = 0; for (let i = 0; i < N; i++) if (sg[i]) { a += sg[i] * vr[i]; b += sg[i] * vi[i]; } return [a, b]; };
      const Xr = [], Xi = [];
      ports.forEach(pt => { const [r, im] = luSolve(fac, pt.sg, new Float64Array(N)); Xr.push(r); Xi.push(im); });
      for (let a = 0; a < P; a++) {
        for (let b = 0; b < P; b++) { const [yr, yi] = dotS(ports[a].sg, Xr[b], Xi[b]); Ytr[a * P + b] = yr; Yti[a * P + b] = yi; }
        const [gr, gi] = dotS(ports[a].sg, x0r, x0i); g0r[a] = gr; g0i[a] = gi;
      }
      // line with gamma = alpha + j beta: Y11 = Y22 = coth(gamma l)/Z0, Y12 = Y21 = -csch(gamma l)/Z0
      // (sign flipped when reversed); lossless this is -j cot(bl)/Z0 and +j csc(bl)/Z0
      const k0 = 2 * Math.PI * f / C0;
      lines.forEach(l => {
        const al = l.alpha * l.L;
        let th = k0 / l.vf * l.L; if (al < 1e-9 && Math.abs(Math.sin(th)) < 1e-9) th += 1e-6;
        const shr = Math.sinh(al) * Math.cos(th), shi = Math.cosh(al) * Math.sin(th);
        const chr = Math.cosh(al) * Math.cos(th), chi = Math.sinh(al) * Math.sin(th);
        const [ctr, cti] = divC(chr, chi, shr, shi), [csr, csi] = divC(1, 0, shr, shi), sg = l.rev ? -1 : 1;
        l.g11 = ctr / l.z0; l.g12 = -sg * csr / l.z0;   // [power hook] Re(Y11) = Re(Y22) and Re(Y12) = Re(Y21) of this line
        Ytr[l.a * P + l.a] += ctr / l.z0; Yti[l.a * P + l.a] += cti / l.z0;
        Ytr[l.b * P + l.b] += ctr / l.z0; Yti[l.b * P + l.b] += cti / l.z0;
        Ytr[l.a * P + l.b] -= sg * csr / l.z0; Yti[l.a * P + l.b] -= sg * csi / l.z0;
        Ytr[l.b * P + l.a] -= sg * csr / l.z0; Yti[l.b * P + l.a] -= sg * csi / l.z0;
      });
      const U = [], F = [];
      ports.forEach((pt, kk) => { if (pt.src) { F.push(kk); Vr[kk] = pt.src.vr; Vi[kk] = pt.src.vi; } else U.push(kk); });
      if (U.length) {
        const n = U.length, Ar = new Float64Array(n * n), Ai = new Float64Array(n * n), rr = new Float64Array(n), ri = new Float64Array(n);
        U.forEach((pu, r) => {
          U.forEach((qu, c) => { Ar[r * n + c] = Ytr[pu * P + qu]; Ai[r * n + c] = Yti[pu * P + qu]; });
          let sr = -g0r[pu], si = -g0i[pu];
          F.forEach(qf => { const yr = Ytr[pu * P + qf], yi = Yti[pu * P + qf]; sr -= yr * Vr[qf] - yi * Vi[qf]; si -= yr * Vi[qf] + yi * Vr[qf]; });
          rr[r] = sr; ri[r] = si;
        });
        const [vr, vi] = luSolve(luFactor(n, Ar, Ai), rr, ri);
        U.forEach((pu, r) => { Vr[pu] = vr[r]; Vi[pu] = vi[r]; });
      }
      Ir = Float64Array.from(x0r); Ii = Float64Array.from(x0i);
      for (let kk = 0; kk < P; kk++) {
        const vr = Vr[kk], vi = Vi[kk]; if (vr === 0 && vi === 0) continue;
        const XR = Xr[kk], XI = Xi[kk];
        for (let i = 0; i < N; i++) { Ir[i] += XR[i] * vr - XI[i] * vi; Ii[i] += XR[i] * vi + XI[i] * vr; }
      }
    }

    // source results
    let Pin = 0;
    const sourceResults = srcs.map(sr => {
      let ir = 0, ii = 0;
      if (sr.port !== undefined) {
        // current delivered by the source = current into the antenna gap + current into the lines
        const kk = sr.port; ir = g0r[kk]; ii = g0i[kk];
        for (let q = 0; q < P; q++) { const yr = Ytr[kk * P + q], yi = Yti[kk * P + q]; ir += yr * Vr[q] - yi * Vi[q]; ii += yr * Vi[q] + yi * Vr[q]; }
      } else sr.sg.forEach((g, i) => { if (g) { ir += g * Ir[i]; ii += g * Ii[i]; } });
      const den = ir * ir + ii * ii;
      const zr = (sr.vr * ir + sr.vi * ii) / den, zi = (sr.vi * ir - sr.vr * ii) / den;
      const pw = 0.5 * (sr.vr * ir + sr.vi * ii);
      Pin += pw;
      // an ideal feed transformer (balun / unun, impedance ratio n:1) divides the impedance seen by the feeder
      return { spec: sr.spec, R: zr / sr.ratio, X: zi / sr.ratio, Rant: zr, Xant: zi, ratio: sr.ratio, Ir: ir, Ii: ii, V: Math.hypot(sr.vr, sr.vi), P: pw };
    });

    // half currents along segment direction
    const hr = new Float64Array(Hn), hiA = new Float64Array(Hn);
    bases.forEach((b, i) => [b.a, b.b].forEach(pp => {
      if (!pp) return;
      const sg = dot(pp.d, segs[pp.seg].dir) > 0 ? 1 : -1;
      hr[pp.half] += sg * Ir[i]; hiA[pp.half] += sg * Ii[i];
    }));
    const segCur = segs.map((s, i) => {
      const r = 0.5 * (hr[2 * i] + hr[2 * i + 1]), im = 0.5 * (hiA[2 * i] + hiA[2 * i + 1]);
      return { re: r, im, mag: Math.hypot(r, im) };
    });

    if (sourceResults.some(sr => sr.R < 0)) mesh.warnings.push('Negative feed resistance: this result is not physical. Usually a ground approximation is stretched too far (see any ground warning) or the segmentation is too coarse.');
    // currents solved over a perfect mirror while the pattern uses real-ground (Fresnel) reflection, as MMANA does:
    // the two do not conserve energy, and close to the ground the gain comes out too high
    const mirrorMix = hasGround && gnd.type === 2 && (allPec || (!wantSomm && !wantComplex) || gnd.nf === 'somm-pec-test');
    // [power hook] what MM.power needs beyond the currents: the recorded resistances, the loads as placed, and for each
    // line the real part of its admittance with the voltages at its two ends. One extra field; nothing else changes.
    const powerTerms = { skin: pwSkin, ins: pwIns, loads: pwLoads, lossless: !isFinite(mat.sigma),
      lines: lines.map(l => ({ index: l.index, g11: l.g11, g12: l.g12, va: [Vr[l.a], Vi[l.a]], vb: [Vr[l.b], Vi[l.b]] })) };
    return { f, lambda: mesh.lambda, k, mesh, sources: sourceResults, Pin, halfRe: hr, halfIm: hiA, segCur, N, warnings: mesh.warnings, mirrorMix, earthed: [...earthed].sort((a, b) => a - b), powerTerms };
  }

  /* ---------- far field ---------- */
  function sqrtC(re, im) {
    const m = Math.hypot(re, im);
    let r = Math.sqrt((m + re) / 2), i = Math.sqrt(Math.max(0, (m - re) / 2));
    if (im < 0) i = -i;
    return [r, i];
  }
  function divC(ar, ai, br, bi) { const d = br * br + bi * bi; return [(ar * br + ai * bi) / d, (ai * br - ar * bi) / d]; }

  function makePattern(res, model) {
    const { mesh, k } = res;
    const g = model.ground || { type: 0 };
    const H = mesh.halves;
    const n = H.length;
    const X = new Float64Array(n), Y = new Float64Array(n), Z = new Float64Array(n);
    const Jr = [new Float64Array(n), new Float64Array(n), new Float64Array(n)];
    const Ji = [new Float64Array(n), new Float64Array(n), new Float64Array(n)];
    H.forEach((h, i) => {
      X[i] = h.mid[0]; Y[i] = h.mid[1]; Z[i] = h.mid[2];
      const d = h.seg.dir;
      for (let c = 0; c < 3; c++) { Jr[c][i] = res.halfRe[i] * h.len * d[c]; Ji[c][i] = res.halfIm[i] * h.len * d[c]; }
    });
    const lambda = mesh.lambda;
    const epsC = [(+g.eps || 13), -60 * lambda * (Number.isFinite(+g.sigma) && g.sigma !== '' ? +g.sigma : 0.005)];
    const Pin = res.Pin;
    const K = ETA * k * k / (32 * Math.PI * Math.PI);

    // returns gains in linear (relative to isotropic): {tot, v, h}
    function gain(elDeg, azDeg) {
      const e = elDeg * Math.PI / 180, a = azDeg * Math.PI / 180;
      if (g.type > 0 && e < 0) return { tot: 0, v: 0, h: 0 };
      const ce = Math.cos(e), se = Math.sin(e), ca = Math.cos(a), sa = Math.sin(a);
      const ux = ce * ca, uy = ce * sa, uz = se;
      const th = [se * ca, se * sa, -ce], ph = [-sa, ca, 0];
      let dtr = 0, dti = 0, dpr = 0, dpi = 0, itr = 0, iti = 0, ipr = 0, ipi = 0;
      for (let i = 0; i < n; i++) {
        const phase = k * (ux * X[i] + uy * Y[i] + uz * Z[i]);
        const c = Math.cos(phase), s = Math.sin(phase);
        const jxr = Jr[0][i], jyr = Jr[1][i], jzr = Jr[2][i], jxi = Ji[0][i], jyi = Ji[1][i], jzi = Ji[2][i];
        const atr = jxr * th[0] + jyr * th[1] + jzr * th[2], ati = jxi * th[0] + jyi * th[1] + jzi * th[2];
        const apr = jxr * ph[0] + jyr * ph[1], api = jxi * ph[0] + jyi * ph[1];
        dtr += atr * c - ati * s; dti += atr * s + ati * c;
        dpr += apr * c - api * s; dpi += apr * s + api * c;
        if (g.type > 0) {
          const p2 = k * (ux * X[i] + uy * Y[i] - uz * Z[i]);
          const c2 = Math.cos(p2), s2 = Math.sin(p2);
          // image current (-Jx,-Jy,Jz)
          const btr = -jxr * th[0] - jyr * th[1] + jzr * th[2], bti = -jxi * th[0] - jyi * th[1] + jzi * th[2];
          const bpr = -jxr * ph[0] - jyr * ph[1], bpi = -jxi * ph[0] - jyi * ph[1];
          itr += btr * c2 - bti * s2; iti += btr * s2 + bti * c2;
          ipr += bpr * c2 - bpi * s2; ipi += bpr * s2 + bpi * c2;
        }
      }
      if (g.type === 1) { dtr += itr; dti += iti; dpr += ipr; dpi += ipi; }
      else if (g.type === 2) {
        const cos2 = ce * ce;
        const [qr, qi] = sqrtC(epsC[0] - cos2, epsC[1]);
        const [rvr, rvi] = divC(epsC[0] * se - qr, epsC[1] * se - qi, epsC[0] * se + qr, epsC[1] * se + qi);
        const [rhr, rhi] = divC(se - qr, -qi, se + qr, qi);
        dtr += rvr * itr - rvi * iti; dti += rvr * iti + rvi * itr;
        // horizontal: -Rh * image
        dpr += -(rhr * ipr - rhi * ipi); dpi += -(rhr * ipi + rhi * ipr);
      }
      const v = 4 * Math.PI * K * (dtr * dtr + dti * dti) / Pin * scale;
      const h = 4 * Math.PI * K * (dpr * dpr + dpi * dpi) / Pin * scale;
      return { tot: v + h, v, h };
    }

    // Radiated power over input power: the mean gain over the sphere (hemisphere above ground), midpoint rule
    function powerRatio() {
      const de = 2, da = 5, e0 = g.type > 0 ? 0 : -90, r = Math.PI / 180;
      let sum = 0;
      for (let e = e0 + de / 2; e < 90; e += de) {
        let ring = 0; for (let a = da / 2; a < 360; a += da) ring += gain(e, a).tot;
        sum += ring * Math.cos(e * r) * de * r * da * r;
      }
      return sum / (4 * Math.PI);
    }
    // With mirror currents and real-ground reflection the pattern can hold more power than the feed supplies.
    // Then scale it down so radiated power equals input power: still optimistic, but no longer impossible.
    let scale = 1, ratio = null;
    if (res.mirrorMix && Pin > 0) { ratio = powerRatio(); if (ratio > 1) scale = 1 / ratio; }

    function findMax() {
      const e0 = g.type > 0 ? 0 : -90;
      let best = { g: -1, el: 0, az: 0 };
      const els = [];
      for (let el = e0; el <= 90; el += 5) els.push(el);
      els.sort((x, y) => Math.abs(x) - Math.abs(y));   // ties resolve toward the horizon
      for (const el of els) for (let az = 0; az < 360; az += 5) {
        const G = gain(el, az).tot; if (G > best.g * (1 + 1e-9)) best = { g: G, el, az };
      }
      for (let step of [1.5, 0.5, 0.25]) {
        const c = best;
        for (let el = c.el - 3 * step; el <= c.el + 3 * step; el += step) {
          if (el < e0 || el > 90) continue;
          for (let az = c.az - 3 * step; az <= c.az + 3 * step; az += step) {
            const G = gain(el, az).tot; if (G > best.g * (1 + 1e-9)) best = { g: G, el, az: (az + 360) % 360 };
          }
        }
      }
      return best;
    }
    return { gain, findMax, powerRatio, ratio, scale };
  }

  const dB = x => (x > 1e-30 ? 10 * Math.log10(x) : -300);

  // Feed impedance and SWR of the first source, from a solve alone: no pattern is needed for them
  // [system lane] plane: 'source' (the gap itself), 'ideal ratio' (after the source's lossless Balun ratio) or
  // 'transformer input' (a real unun or balun at a single source replaces the ratio: the coax sees its input)
  function feedpoint(res, model) {
    const s0 = res.sources[0];
    const z0 = +(model.z0 || 50);
    const X = model.xfmr && model.xfmr.topo && res.sources.length === 1 ? model.xfmr : null;
    const zx = X ? xfmrAnalyze(X, res.f * 1e6, [s0.Rant, s0.Xant]) : null, R = zx ? zx.R : s0.R, Xi = zx ? zx.X : s0.X;
    const gr = divC(R - z0, Xi, R + z0, Xi);
    const gm = Math.hypot(gr[0], gr[1]);
    const swr = gm >= 1 ? Infinity : (1 + gm) / (1 - gm);
    return { R, X: Xi, swr, z0, plane: zx ? 'transformer input' : s0.ratio !== undefined && s0.ratio !== 1 ? 'ideal ratio' : 'source' };
  }

  function analyze(model, f, opts) {
    return analyzeSolved(solve(model, f), model);
  }
  // analyze() for a solve already done (the same solve, so no second matrix fill or factorization)
  function analyzeSolved(res, model) {
    const f = res.f;
    const pat = makePattern(res, model);
    const mx = pat.findMax();
    const front = pat.gain(mx.el, mx.az), back = pat.gain(mx.el, (mx.az + 180) % 360);
    const { R, X, swr, z0 } = feedpoint(res, model);
    const capDb = pat.scale < 1 ? -dB(pat.scale) : 0;
    if (res.mirrorMix) res.warnings.push(capDb > 0
      ? 'Gain is approximate and was limited: the currents are solved over a perfect mirror while the pattern uses real-ground reflection. The pattern held ' + pat.ratio.toFixed(2) + ' times the input power, which is impossible, so all gains were lowered by ' + capDb.toFixed(1) + ' dB to make radiated power equal input power. The real gain is lower still, because the soil absorbs power. Impedance and SWR are those over the perfect mirror.'
      : 'Gain is approximate: the currents are solved over a perfect mirror while the pattern uses real-ground reflection, as MMANA-GAL does. Close to the ground this overstates gain.');
    return {
      res, pat, f, R, X, swr, z0, approx: !!res.mirrorMix, capDb,
      gain: dB(mx.g), el: mx.el, az: mx.az, fb: (fbRaw => (Math.abs(fbRaw) < 1e-9 ? 0 : fbRaw))(dB(front.tot) - dB(back.tot)),
      pol: front.h >= front.v ? 'Horizontal' : 'Vertical',
      gainH: dB(front.h), gainV: dB(front.v)
    };
  }

  /* ---------- angle summary and RDF ----------
   * Both work on one sampling of the pattern over the visible sky (skyGrid): every `de` degrees of elevation from the
   * horizon (free space: from -90) to the zenith, every `da` degrees of azimuth. All averages are averages of LINEAR
   * power gain weighted by solid angle (dOmega = cos(el) d el d az), never averages of dB values.
   * The elevation weights integrate a gain that is piecewise linear between the samples exactly, so a constant gain
   * returns the exact solid angle; the azimuth sum is the periodic trapezoid rule.
   * "V" and "H" are the theta and phi components, as everywhere else in the program. */
  const RAD = Math.PI / 180;
  function skyGrid(pat, hasGround, opts) {
    const de = (opts && opts.de) || 1, da = (opts && opts.da) || 4;
    const e0 = hasGround ? 0 : -90, nE = Math.round((90 - e0) / de) + 1, nA = Math.round(360 / da);
    if (!(de > 0 && da > 0) || Math.abs((nE - 1) * de - (90 - e0)) > 1e-9 || Math.abs(nA * da - 360) > 1e-9) throw new Error('Sky grid: the steps must divide 90 and 360 degrees');
    const els = Array.from({ length: nE }, (_, i) => e0 + i * de), azs = Array.from({ length: nA }, (_, i) => i * da);
    const tot = new Float64Array(nE * nA), v = new Float64Array(nE * nA), h = new Float64Array(nE * nA);
    for (let i = 0; i < nE; i++) for (let j = 0; j < nA; j++) {
      const G = pat.gain(els[i], azs[j]), k = i * nA + j;
      if (!(G.v >= 0 && G.h >= 0 && Number.isFinite(G.v + G.h))) throw new Error('The pattern is not finite at ' + els[i] + '° elevation, ' + azs[j] + '° azimuth');
      v[k] = G.v; h[k] = G.h; tot[k] = G.v + G.h;
    }
    return { els, azs, de, da, e0, nA, tot, v, h, hasGround: !!hasGround, gain: pat.gain };
  }
  function gridIndex(grid, el, what) {
    const i = Math.round((el - grid.e0) / grid.de);
    if (!Number.isFinite(el) || i < 0 || i >= grid.els.length || Math.abs(grid.els[i] - el) > 1e-9) throw new Error(what + ': ' + el + '° is not an elevation of the sky grid (' + grid.e0 + ' to 90° in steps of ' + grid.de + '°)');
    return i;
  }
  // band of elevations [a, b] (deg), all azimuths: solid angle, solid-angle mean of the linear gains, and the largest samples
  function bandStats(grid, a, b) {
    const ia = gridIndex(grid, a, 'Band start'), ib = gridIndex(grid, b, 'Band end');
    if (ib <= ia) throw new Error('Band: the end elevation must be above the start');
    const hR = grid.de * RAD, daR = grid.da * RAD, nA = grid.nA;
    const sum = { tot: 0, v: 0, h: 0 }, peak = { tot: { g: -1 }, v: { g: -1 }, h: { g: -1 } };
    let horizE = 0;
    for (let i = ia; i <= ib; i++) {
      const e = grid.els[i] * RAD, c = Math.cos(e), se2 = Math.sin(e) ** 2;
      // integral of the hat function of node i times cos(el), clipped to the band
      const w = ((i > ia ? c - Math.cos(e - hR) : 0) + (i < ib ? c - Math.cos(e + hR) : 0)) / hR + (i === ia ? -Math.sin(e) : 0) + (i === ib ? Math.sin(e) : 0);
      let rt = 0, rv = 0, rh = 0;
      for (let j = 0; j < nA; j++) {
        const k = i * nA + j; rt += grid.tot[k]; rv += grid.v[k]; rh += grid.h[k];
        for (const p of ['tot', 'v', 'h']) if (grid[p][k] > peak[p].g) peak[p] = { g: grid[p][k], el: grid.els[i], az: grid.azs[j] };
      }
      sum.tot += w * rt * daR; sum.v += w * rv * daR; sum.h += w * rh * daR; horizE += w * (rh + rv * se2) * daR;
    }
    const sr = 2 * Math.PI * (Math.sin(b * RAD) - Math.sin(a * RAD));
    return { el0: a, el1: b, sr, integral: sum, mean: { tot: sum.tot / sr, v: sum.v / sr, h: sum.h / sr }, peak,
      horizE: sum.tot > 0 ? horizE / sum.tot : null };   // share of the band's power whose E field is horizontal
  }
  /* H / V by angle. Two elevation bands, all azimuths:
   *   low  (default 5-30 deg):  mean and peak of V and of H. `dominant` is 'V' or 'H' only when the two means differ by
   *        at least `margin` dB (default 3), otherwise null: no dominance is claimed.
   *   high (default 60-90 deg): mean and peak of the total field. These are the angles a near-vertical-incidence (NVIS)
   *        path would use; whether such a path exists depends on the ionosphere, which is not modelled, so this is a
   *        candidate figure, not a propagation prediction. Close to the zenith theta and phi are both horizontal
   *        E fields (which is which depends only on the azimuth), so no V/H dominance is derived there; `horizE` gives
   *        the share of the power whose E field is horizontal (never below sin^2(60 deg) = 75 % in the default band).
   *   `favoured` is 'high' or 'low' only when the mean total gains of the two bands differ by at least `margin` dB. */
  const ANGLE_BANDS = { low: [5, 30], high: [60, 90], margin: 3 };
  function angleSummary(grid, opts) {
    const o = Object.assign({}, ANGLE_BANDS, opts);
    const fin = x => (Number.isFinite(x) ? x : null);
    const dbs = b => Object.assign(b, { meanDb: { tot: dB(b.mean.tot), v: dB(b.mean.v), h: dB(b.mean.h) },
      peakDb: { tot: dB(b.peak.tot.g), v: dB(b.peak.v.g), h: dB(b.peak.h.g) } });
    const low = dbs(bandStats(grid, o.low[0], o.low[1])), high = dbs(bandStats(grid, o.high[0], o.high[1]));
    const some = low.mean.tot > 1e-30 && high.mean.tot > 1e-30;
    // a component that is absent has no dB value: no difference is given, and the other one dominates
    const hasV = low.mean.v > 1e-30, hasH = low.mean.h > 1e-30;
    low.vMinusH = hasV && hasH ? fin(low.meanDb.v - low.meanDb.h) : null;
    low.dominant = low.vMinusH == null ? (hasV ? 'V' : hasH ? 'H' : null) : low.vMinusH >= o.margin ? 'V' : low.vMinusH <= -o.margin ? 'H' : null;
    const highMinusLow = some ? fin(high.meanDb.tot - low.meanDb.tot) : null;
    return { low, high, margin: o.margin, highMinusLow, favoured: highMinusLow == null ? null : highMinusLow >= o.margin ? 'high' : highMinusLow <= -o.margin ? 'low' : null };
  }
  /* Receiving directivity factor: RDF = 10 log10( G(desired direction) / mean G over the noise ), in dB.
   *   desired {el, az} (required): the direction the wanted signal arrives from; its total-field gain is the numerator.
   *   domain [el0, el1]: the elevations noise arrives from, all azimuths, spread evenly per unit solid angle
   *        (default: the whole visible sky, horizon to zenith over ground, the full sphere in free space).
   *   pol 'tot' | 'v' | 'h': the polarization component that receives the noise (default 'tot': unpolarized noise).
   *   ref '4pi' | 'domain': the solid angle the noise integral is divided by. '4pi' is the published convention
   *        (RDF = directivity; forward gain minus average gain): over ground it is 3.01 dB above the mean over the
   *        hemisphere, in free space the two are the same. 'domain' is the plain mean over the noise domain.
   * Named background assumptions (RDF_BACKGROUNDS):
   *   sky: noise from the whole visible sky, unpolarized, '4pi'. Comparable with published RDF tables.
   *   low: noise only from 0-30 deg elevation, unpolarized, mean over that band. Not comparable with `sky` in absolute
   *        value: it answers how much the desired direction stands above the low-angle average.
   * Losses cancel (numerator and denominator are the same pattern), so RDF is a pattern-shape figure. It says nothing
   * about real noise, which is neither uniform nor known here. */
  const RDF_BACKGROUNDS = { sky: { domain: null, pol: 'tot', ref: '4pi' }, low: { domain: [0, 30], pol: 'tot', ref: 'domain' } };
  function rdf(grid, opts) {
    const o = Object.assign({}, RDF_BACKGROUNDS.sky, opts), d = o.desired;
    if (!d || !Number.isFinite(d.el) || !Number.isFinite(d.az)) throw new Error('RDF needs a desired direction {el, az}');
    if (d.el < grid.e0 || d.el > 90) throw new Error('RDF: the desired elevation ' + d.el + '° is outside the pattern');
    if (!['tot', 'v', 'h'].includes(o.pol)) throw new Error('RDF: unknown polarization ' + o.pol);
    if (o.ref !== '4pi' && o.ref !== 'domain') throw new Error('RDF: unknown reference ' + o.ref);
    const dom = o.domain || [grid.e0, 90];
    if (o.ref === '4pi' && (dom[0] !== grid.e0 || dom[1] !== 90)) throw new Error('RDF: the 4 pi reference needs the whole visible sky as the noise domain');
    const b = bandStats(grid, dom[0], dom[1]);
    const gDes = grid.gain(d.el, d.az).tot, mean = b.integral[o.pol] / (o.ref === '4pi' ? 4 * Math.PI : b.sr);
    const ok = gDes > 1e-30 && mean > 1e-30 && Number.isFinite(gDes / mean);
    return { rdf: ok ? 10 * Math.log10(gDes / mean) : null, desired: { el: d.el, az: d.az }, gDes, gDesDb: dB(gDes), mean, meanDb: dB(mean), domain: dom, sr: b.sr, pol: o.pol, ref: o.ref };
  }
  /* Polarization, for display only (nothing here feeds back into the solve). Two different things, kept apart:
   *   share / vMinusH / kind: how the radiated power over the whole visible sky divides between the H (phi) and the
   *        V (theta) component, linear power weighted by solid angle. `kind` is 'mixed' when the two are within
   *        `margin` dB (default 3), else 'H' or 'V'; `pure` when the weaker one is at least `pure` dB down (default 20)
   *        or absent. null when nothing is radiated. This is what the H and V plots show, summed over direction.
   *   peak: the theta and phi gains toward one direction {el, az} (the total-field maximum). These are the LOCAL
   *        spherical components: at elevation el the theta unit vector is tilted el from the vertical, so of the
   *        theta power only cos^2(el) is a vertical E field in space. `horizE` is the share of the power toward that
   *        direction whose E field is horizontal in space, (h + v sin^2 el) / (h + v); `nearZenith` (el >= `zenith`,
   *        default 60 deg, the start of the high band) marks directions where theta and phi are both nearly
   *        horizontal and which of the two is larger depends on the azimuth only.
   * Neither says which wire radiates what: every component is the sum over all the currents of one coupled solution. */
  const POL_RULE = { margin: 3, pure: 20, zenith: ANGLE_BANDS.high[0] };
  function polarization(grid, peak, opts) {
    const o = Object.assign({}, POL_RULE, opts);
    if (!peak || !Number.isFinite(peak.el) || !Number.isFinite(peak.az)) throw new Error('Polarization needs a direction {el, az}');
    const b = bandStats(grid, grid.e0, 90), P = b.integral, some = P.tot > 1e-30;
    const hasV = some && P.v > 1e-30 * P.tot, hasH = some && P.h > 1e-30 * P.tot;
    const vMinusH = hasV && hasH ? 10 * Math.log10(P.v / P.h) : null;
    const kind = !some ? null : vMinusH == null ? (hasV ? 'V' : 'H') : Math.abs(vMinusH) < o.margin ? 'mixed' : vMinusH > 0 ? 'V' : 'H';
    const G = grid.gain(peak.el, peak.az), tot = G.v + G.h, s2 = Math.sin(peak.el * RAD) ** 2;
    return { share: some ? { h: P.h / P.tot, v: P.v / P.tot } : null, vMinusH, kind, pure: some && (vMinusH == null || Math.abs(vMinusH) >= o.pure),
      margin: o.margin, pureDb: o.pure, horizE: b.horizE,
      peak: { el: peak.el, az: peak.az, vDb: dB(G.v), hDb: dB(G.h), vMinusH: G.v > 1e-30 && G.h > 1e-30 ? dB(G.v) - dB(G.h) : null,
        horizE: tot > 1e-30 ? (G.h + G.v * s2) / tot : null, nearZenith: peak.el >= o.zenith } };
  }
  /* Largest gain of ONE component ('h' = phi, 'v' = theta, 'tot') over the elevations [el0, el1], all azimuths, each
   * searched on its own: the V peak and the H peak are generally in different directions from each other and from the
   * total-field maximum, and none of them is assumed from another. Start: the largest sample of the sky grid in the
   * window (ties go to the lower elevation, then the lower azimuth); then a local search on the pattern itself in steps
   * of 2, 1, 0.5 and 0.25 deg that never leaves the window, so a window peak on its edge stays on the edge.
   * Returns { g (linear), db, el, az, el0, el1 }, or null when the component carries no power in the window.
   * Nothing here says why the component is there, which wire produces it, or where a signal at that angle would go. */
  const PEAK_WINDOWS = { low: ANGLE_BANDS.low, high: ANGLE_BANDS.high };
  function componentPeak(grid, comp, el0, el1) {
    if (!['tot', 'v', 'h'].includes(comp)) throw new Error('Peak: unknown component ' + comp);
    const lo = el0 == null ? grid.e0 : el0, hi = el1 == null ? 90 : el1;
    const ia = gridIndex(grid, lo, 'Peak window start'), ib = gridIndex(grid, hi, 'Peak window end');
    if (ib < ia) throw new Error('Peak window: the end elevation must not be below the start');
    const nA = grid.nA, arr = grid[comp];
    let best = { g: -1, el: lo, az: 0 };
    for (let i = ia; i <= ib; i++) for (let j = 0; j < nA; j++) { const x = arr[i * nA + j]; if (x > best.g) best = { g: x, el: grid.els[i], az: grid.azs[j] }; }
    if (!(best.g > 1e-30)) return null;
    const val = (el, az) => grid.gain(el, az)[comp];
    for (const step of [2, 1, 0.5, 0.25]) {
      const c = best;
      for (let k = -3; k <= 3; k++) {
        const el = c.el + k * step; if (el < lo - 1e-9 || el > hi + 1e-9) continue;
        for (let m = -3; m <= 3; m++) {
          const az = (((c.az + m * step) % 360) + 360) % 360, G = val(el, az);
          if (G > best.g * (1 + 1e-9)) best = { g: G, el, az };
        }
      }
    }
    return { g: best.g, db: dB(best.g), el: best.el, az: best.az, el0: lo, el1: hi };
  }
  /* The peaks the readout shows: H and V each over the whole visible pattern (horizon to zenith over ground, the full
   * sphere in free space), and H and V each over the low window and over the high window (over ground only: those
   * windows are elevations above a ground). All six come from the same sky grid and the same search (componentPeak).
   * The window limits travel with the figures so the page prints them, not assumes them. */
  function componentPeaks(grid, opts) {
    const w = Object.assign({}, PEAK_WINDOWS, opts);
    const out = { h: componentPeak(grid, 'h'), v: componentPeak(grid, 'v'), lowV: null, lowH: null, highH: null, highV: null, windows: { low: w.low.slice(), high: w.high.slice() } };
    if (grid.hasGround) {
      out.lowV = componentPeak(grid, 'v', w.low[0], w.low[1]); out.lowH = componentPeak(grid, 'h', w.low[0], w.low[1]);
      out.highH = componentPeak(grid, 'h', w.high[0], w.high[1]); out.highV = componentPeak(grid, 'v', w.high[0], w.high[1]);
    }
    return out;
  }
  /* Summary of one analyze() result for the user interface. Flags that make every figure in it approximate:
   *   approx:  currents over the perfect mirror with a real-ground pattern (see analyze); the pattern shape is not exact.
   *   coarse:  the sky grid misses the main lobe (its largest sample is over 1 dB below the refined maximum), so the
   *            averages are unreliable for this narrow a beam.
   *   overUnity: the pattern holds over 5 % more power than the sources supply, which is not physical. */
  function patternSummary(a, model, opts) {
    const hasGround = ((model.ground || {}).type | 0) > 0;
    const grid = skyGrid(a.pat, hasGround, opts);
    const desired = { el: a.el, az: a.az };
    const sky = rdf(grid, Object.assign({}, RDF_BACKGROUNDS.sky, { desired }));
    const gridMax = grid.tot.reduce((m, x) => Math.max(m, x), 0), skyPower = sky.mean;
    const strip = b => ({ el0: b.el0, el1: b.el1, meanDb: b.meanDb, peakDb: b.peakDb, horizE: b.horizE, vMinusH: b.vMinusH, dominant: b.dominant,
      peakAt: { tot: [b.peak.tot.el, b.peak.tot.az], v: [b.peak.v.el, b.peak.v.az], h: [b.peak.h.el, b.peak.h.az] } });
    const out = { hasGround, approx: !!a.approx, coarse: !(gridMax * 1.2589 >= sky.gDes), overUnity: skyPower > 1.05, skyPower, desired,
      rdf: { sky: { rdf: sky.rdf, meanDb: sky.meanDb, domain: sky.domain, ref: sky.ref } }, hv: null };
    if (hasGround) {
      const low = rdf(grid, Object.assign({}, RDF_BACKGROUNDS.low, { desired }));
      out.rdf.low = { rdf: low.rdf, meanDb: low.meanDb, domain: low.domain, ref: low.ref };
      const s = angleSummary(grid);
      out.hv = { low: strip(s.low), high: strip(s.high), margin: s.margin, highMinusLow: s.highMinusLow, favoured: s.favoured };
    }
    out.pol = polarization(grid, desired);
    out.peaks = componentPeaks(grid);
    out.uncertain = out.approx || out.coarse || out.overUnity;
    return out;
  }

  /* ---------- [system lane] the radio side of the antenna: ferrite chokes, ununs and baluns, tuner, feed line ----------
   * Ported from Koen's upstream Sommerwire (KoenVdH/sommerwire, commits 672c852 to eb1df17, MIT) as it stands at
   * eb1df17, function for function, so the numbers are his. In this edition a ferrite choke is load type 4 (type 3 is
   * the measured Z(f) table); the system chain is applied in system() below, which leaves the solve and its feed point
   * as they are and gives each reference plane on its own. */
  /* ---------- ferrite: ununs, baluns and chokes ----------
     Based on the work of Owen Duffy (VK1OD, owenduffy.net): a winding of N turns on a toroid has
     Zw = j w mu0 N^2 (A/l) (mu' - j mu''), so any voltage across it loses |V|^2 Re(1/Zw) in the core.
     Complex permeability: Fair-Rite "Complex Permeability vs. Frequency" data for 31, 43, 52 and 61 material
     (small signal, B < 1 mT, 25 degC), 0.1-120 MHz, interpolated linearly in log f. Toroid sizes: Fair-Rite nominal. */
  const FERRITE = {
    '31': [
    [1.00e5,1401.93,41.61],[2.00e5,1386.57,72.67],[3.00e5,1387.50,106.76],[5.00e5,1390.55,183.07],
    [6.67e5,1390.14,260.16],[1.00e6,1400.65,463.22],[2.00e6,980.76,734.77],[2.33e6,854.67,752.33],
    [2.68e6,757.67,728.33],[3.09e6,668.67,696.33],[3.56e6,590.00,657.67],[4.09e6,520.67,616.00],
    [4.71e6,460.33,571.33],[5.43e6,409.00,527.00],[6.25e6,365.67,484.33],[7.20e6,329.0,444.33],
    [8.29e6,299.0,408.33],[9.54e6,272.0,375.33],[1.10e7,248.0,346.67],[1.26e7,227.0,321.67],
    [1.46e7,206.0,299.00],[1.68e7,187.0,278.67],[1.93e7,168.0,260.00],[2.22e7,149.67,242.33],
    [2.56e7,132.33,226.33],[2.95e7,115.67,210.33],[3.39e7,100.7,195.0],[3.91e7,86.2,180.0],
    [4.50e7,73.33,165.33],[5.18e7,61.8,151.67],[5.96e7,51.27,138.67],[6.87e7,43.0,130.0],
    [7.56e7,39.06,125.0],[1.24e8,14.7,86.5],
    ],
    '43': [
    [1.17e5,788.0,6.0],[3.00e5,790.6,10.9],[5.48e5,795.1,17.9],[7.00e5,787.8,24.9],
    [1.00e6,747.1,62.8],[1.17e6,713.5,83.0],[1.36e6,673.6,107.3],[1.60e6,637.4,131.6],
    [1.84e6,608.7,155.2],[2.15e6,572.3,176.3],[2.50e6,544.2,194.4],[2.92e6,513.4,208.9],
    [3.40e6,480.6,219.6],[3.96e6,446.9,226.8],[4.62e6,413.5,230.6],[5.38e6,380.8,231.5],
    [6.27e6,349.2,230.3],[7.31e6,318.9,227.4],[8.51e6,289.8,223.5],[9.92e6,261.7,218.7],
    [1.16e7,234.3,212.7],[1.35e7,207.7,205.8],[1.57e7,182.0,197.6],[1.83e7,157.5,188.2],
    [2.13e7,134.6,177.5],[2.48e7,113.8,165.8],[2.89e7,94.9,153.5],[3.37e7,78.7,140.9],
    [3.93e7,64.2,128.3],[4.58e7,51.9,116.0],[5.34e7,41.5,104.2],[6.22e7,32.8,92.9],
    [7.25e7,25.7,82.3],[8.44e7,19.9,72.6],[9.84e7,15.3,63.8],[1.15e8,11.6,55.9],
    ],
    '52': [
    [1.00e5,268.08,3.14],[3.00e5,266.51,2.74],[5.00e5,265.73,2.74],[9.60e5,265.25,3.01],
    [3.00e6,268.44,5.62],[5.00e6,293.51,18.88],[5.29e6,290.76,24.42],[5.74e6,295.23,33.27],
    [6.19e6,298.26,43.80],[6.64e6,299.66,55.65],[7.16e6,298.92,70.27],[7.77e6,295.43,87.04],
    [8.38e6,288.51,103.16],[8.99e6,278.83,117.07],[9.69e6,265.16,129.99],[1.05e7,249.12,139.81],
    [1.13e7,233.44,145.57],[1.22e7,217.14,148.73],[1.32e7,200.97,149.32],[1.42e7,186.96,148.17],
    [1.53e7,174.90,145.94],[1.65e7,162.89,142.49],[1.79e7,151.28,137.95],[1.93e7,141.63,133.21],
    [2.07e7,133.64,128.53],[2.23e7,126.05,123.35],[2.41e7,119.14,118.07],[2.59e7,113.54,113.46],
    [2.80e7,108.44,108.87],[3.04e7,103.41,104.39],[3.27e7,99.30,100.66],[3.51e7,95.63,97.55],
    [3.79e7,91.73,94.55],[4.11e7,87.85,91.53],[4.43e7,84.32,89.01],[4.75e7,81.03,86.86],
    [5.13e7,77.51,84.65],[5.55e7,73.90,82.51],[6.43e7,67.17,78.73],[7.53e7,60.20,75.03],
    [8.71e7,53.85,71.85],[1.02e8,47.02,68.63],[1.18e8,40.44,65.52],
    ],
    '61': [
    [1.00e6,123.63,0.497],[1.49e6,123.60,0.520],[2.06e6,123.69,0.490],[3.07e6,123.83,0.567],
    [4.06e6,124.19,0.644],[5.16e6,124.68,0.758],[6.06e6,125.19,0.842],[7.11e6,125.98,0.953],
    [8.02e6,126.72,1.080],[9.04e6,127.70,1.230],[1.02e7,129.10,1.492],[1.11e7,129.14,1.758],
    [1.23e7,130.88,2.191],[1.34e7,132.62,2.704],[1.44e7,134.62,3.359],[1.55e7,136.86,4.233],
    [1.66e7,139.62,5.515],[1.80e7,143.43,7.752],[1.94e7,147.58,10.923],[2.08e7,151.80,15.316],
    [2.16e7,154.11,18.431],[2.25e7,156.53,22.544],[2.34e7,158.61,27.286],[2.43e7,160.14,32.535],
    [2.52e7,161.01,38.278],[2.62e7,161.11,44.287],[2.71e7,160.39,50.416],[2.81e7,158.30,57.409],
    [2.93e7,154.55,64.979],[3.05e7,149.89,71.434],[3.17e7,144.33,76.886],[3.29e7,138.30,81.204],
    [3.41e7,132.23,84.361],[3.53e7,126.29,86.575],[3.65e7,120.52,88.059],[3.79e7,114.38,88.922],
    [3.95e7,108.09,89.144],[4.27e7,97.31,88.268],[4.59e7,88.67,86.347],[4.93e7,81.28,83.851],
    [5.35e7,74.11,80.710],[5.77e7,68.43,77.844],[6.66e7,59.39,72.861],[7.77e7,50.96,67.713],
    [9.01e7,44.08,63.044],[1.01e8,39.42,59.682],[1.17e8,33.81,55.538],
    ],
    };
  // Curie temperature (degC, Fair-Rite minimum)
  const CURIE = { '31': 130, '43': 130, '52': 250, '61': 300 };
  // toroid OD, ID, height in mm
  const TOROIDS = { FT50: [12.70, 7.15, 4.90], FT82: [21.00, 13.20, 6.35], FT114: [29.00, 19.00, 7.50], FT140: [35.55, 22.90, 12.70], FT240: [61.00, 35.55, 12.70] };
  const MU0F = 4e-7 * Math.PI, RHO_CU = 1.72e-8;
  function ferriteMu(mix, fHz) {
    const d = FERRITE[mix] || FERRITE['43'];
    if (fHz <= d[0][0]) return [d[0][1], -d[0][2]];
    if (fHz >= d[d.length - 1][0]) return [d[d.length - 1][1], -d[d.length - 1][2]];
    for (let i = 0; i < d.length - 1; i++) {
      const [f1, a1, b1] = d[i], [f2, a2, b2] = d[i + 1];
      if (f1 <= fHz && fHz <= f2) { const t = Math.log(fHz / f1) / Math.log(f2 / f1); return [a1 + t * (a2 - a1), -(b1 + t * (b2 - b1))]; }
    }
    return [d[0][1], -d[0][2]];
  }
  function toroid(size, mix, stack) {
    const [OD, ID, h] = (TOROIDS[size] || TOROIDS.FT240).map(x => x * 1e-3), n = Math.max(1, Math.round(+stack || 1));
    const odc = OD * 100, idc = ID * 100, H = h * 100 * n;
    return {
      size, mix: FERRITE[mix] ? mix : '43', stack: n,
      k: n * h * Math.log(OD / ID) / (2 * Math.PI),          // A/l, m
      Ae: n * (OD - ID) / 2 * h,                              // m^2
      surface: 2 * Math.PI / 4 * (odc * odc - idc * idc) + Math.PI * (odc + idc) * H,   // cm^2
      turn: 2 * (h * n + (OD - ID) / 2) + 0.006               // m of wire per turn
    };
  }
  // winding impedance (series form) of N turns at fHz, as [re, im]
  function windingZ(core, N, fHz) { const w = 2 * Math.PI * fHz, m = ferriteMu(core.mix, fHz), s = w * MU0F * N * N * core.k; return [-s * m[1], s * m[0]]; }
  // AC resistance of round copper wire with skin effect, times a proximity factor
  function rAC(len, dmm, fHz, prox = 2) {
    const d = dmm * 1e-3, del = Math.sqrt(RHO_CU / (Math.PI * fHz * MU0F));
    return prox * RHO_CU * len / (d > 2 * del ? Math.PI * d * del : Math.PI * d * d / 4);
  }
  const cadd = (...z) => z.reduce((a, b) => [a[0] + b[0], a[1] + b[1]], [0, 0]);
  const cinv = a => cdiv([1, 0], a);
  const cpar = (...z) => cinv(cadd(...z.map(cinv)));
  const cabs2 = a => a[0] * a[0] + a[1] * a[1];
  const capC = (fHz, C) => [0, -1 / (2 * Math.PI * fHz * C)];
  // ABCD of a short line: Z0 (real), length, velocity factor, matched loss in dB/m at 10 MHz scaled with sqrt(f)
  function lineABCD(fHz, z0, len, vf, lossDbM10) {
    const al = lossDbM10 / 8.686 * Math.sqrt(fHz / 10e6), be = 2 * Math.PI * fHz / (C0 * 1e6 * vf);
    const ep = cexp([al * len, be * len]), em = cexp([-al * len, -be * len]);
    const ch = [(ep[0] + em[0]) / 2, (ep[1] + em[1]) / 2], sh = [(ep[0] - em[0]) / 2, (ep[1] - em[1]) / 2];
    return [ch, [z0 * sh[0], z0 * sh[1]], [sh[0] / z0, sh[1] / z0], ch];
  }
  /* One transformer at fHz loaded by ZL ([R, X]); RMS convention with 1 V at the input.
     Returns the input impedance, the share of the input power that reaches the load, the shares lost in core, copper
     and line, and what is needed to scale flux and heating to a real power. */
  function xfmrAnalyze(x, fHz, ZL) {
    const core = toroid(x.core, x.mix, x.stack), w = 2 * Math.PI * fHz;
    let Zin, Pin, Pload, Pcore, Pcu = 0, Pline = 0, Vc, Nc;
    if (x.topo === 'auto') {
      const n = x.Ns / x.Np, Lk = (+x.lleak || 70) * 1e-9 * x.Np * x.Np;
      const Zm = windingZ(core, x.Np, fHz);
      const Rcu = rAC(core.turn * x.Np, +x.wire || 1, fHz) + rAC(core.turn * x.Ns, +x.wire || 1, fHz) / (n * n);
      const Zser = [Rcu, w * Lk];
      const Zsec = +x.cs > 0 ? cpar(ZL, capC(fHz, x.cs * 1e-12)) : ZL;
      const ZM = cpar(Zm, [Zsec[0] / (n * n), Zsec[1] / (n * n)]), Zb = cadd(Zser, ZM);
      const Cc = x.ccomp === 'auto' ? Lk / 2500 : (+x.ccomp || 0) * 1e-12;
      Zin = Cc > 0 ? cpar(Zb, capC(fHz, Cc)) : Zb;
      const I = cinv(Zb), VM = cmul(I, ZM);
      Pcu = cabs2(I) * Rcu; Pcore = cabs2(VM) * cinv(Zm)[0];
      const Vs = [VM[0] * n, VM[1] * n]; Pload = cabs2(Vs) * cinv(ZL)[0];
      Pin = cinv(Zin)[0]; Vc = Math.sqrt(cabs2(VM)); Nc = x.Np;
    } else {
      const L = +x.len > 0 ? +x.len : x.N * core.turn, z0 = +x.z0 || 50, vf = +x.vf || 0.7, lo = +x.lineLoss >= 0 ? +x.lineLoss : 0.05;
      const [A, B, C, D] = lineABCD(fHz, z0, L, vf, lo), Zch = windingZ(core, x.N, fHz);
      if (x.topo === 'ruthroff') {
        const I2 = cdiv([1 + A[0], A[1]], cadd(cmul(A, ZL), B));
        const V2 = cadd(cmul(I2, ZL), [-1, 0]);
        const I1 = cadd(cmul(C, V2), cmul(D, I2));
        const Is = cadd(I1, I2, cinv(Zch));
        Zin = cinv(Is); Pin = Is[0]; Pload = cabs2(I2) * ZL[0]; Pcore = cinv(Zch)[0]; Vc = 1;
      } else {   // guanella: two lines in parallel at the input, in series at the output
        const Zh = [ZL[0] / 2, ZL[1] / 2];
        const Z1 = cdiv(cadd(cmul(A, Zh), B), cadd(cmul(C, Zh), D));
        const I1 = cinv(Z1), I2 = cinv(cadd(cmul(A, Zh), B)), V2 = cmul(I2, Zh);
        Pcore = cabs2(V2) * cinv(Zch)[0];
        const Is = cadd([2 * I1[0], 2 * I1[1]], cdiv(V2, Zch));
        Zin = cinv(Is); Pin = Is[0]; Pload = cabs2(I2) * ZL[0]; Vc = Math.sqrt(cabs2(V2));
      }
      Pline = Math.max(0, Pin - Pload - Pcore); Nc = x.N;
    }
    const fr = v => (Pin > 0 ? v / Pin : 0);
    // flux at 1 W into the transformer, peak, mT: B = sqrt(2) Vrms / (w N Ae)
    const B1 = Math.sqrt(2) * Vc / Math.sqrt(Math.max(Pin, 1e-30)) / (w * Nc * core.Ae) * 1e3;
    // rms volts at the input at 1 W in (the voltage across the input capacitor)
    const V1 = 1 / Math.sqrt(Math.max(Pin, 1e-30));
    return { R: Zin[0], X: Zin[1], eta: fr(Pload), core: fr(Pcore), cu: fr(Pcu), line: fr(Pline), B1, V1, surface: core.surface, curie: CURIE[core.mix] };
  }
  const xfmrRatio = x => (x.topo === 'auto' ? (x.Ns / x.Np) * (x.Ns / x.Np) : 4);
  /* Temperature rise of a core in still air, steady state: natural convection from its whole surface,
     dT = P / (h A), with h = 10 W/m2K (Owen Duffy's figure, as used by N1FD / K1FQL; the US Army Research Laboratory
     measured up to about 14 W/m2K, ARL-MR-595). This reproduces N1FD's limits: 6.17 W for an FT240 and 2.79 W for an
     FT140 between a 50 degC enclosure and the 130 degC Curie point of 43 material. The ferrite-industry rule
     (P_mW / A_cm2)^0.833 gives about half this rise at tens of watts, which is too optimistic for a closed box. */
  const HTC = 10;
  const coreRise = (P, surface) => (P > 0 ? P / (HTC * surface * 1e-4) : 0);
  // the average power a core can dissipate before it reaches its Curie temperature, at an ambient temperature
  const coreLimit = (surface, curie, amb) => Math.max(0, HTC * surface * 1e-4 * (curie - amb));
  // ferrite choke on a wire: the winding impedance across its own capacitance
  function chokeZ(ld, fHz) {
    const core = toroid(ld.core, ld.mix, ld.stack), Zw = windingZ(core, Math.max(1, +ld.N || 1), fHz);
    return +ld.Cs > 0 ? cpar(Zw, capC(fHz, ld.Cs * 1e-12)) : Zw;
  }
  // [system lane] The fields of a ferrite choke (load type 4) and their rules, the same in a file, a link and the API:
  // a core and a material this version has data for, a whole number of stacked cores, turns and a winding capacitance in
  // range. Upstream falls back to FT240, 31, 1, 12 and 3 for what it cannot read; here such a load is refused, by name.
  const CHOKE_KEYS = ['core', 'mix', 'stack', 'N', 'Cs'];
  function checkChoke(ld, who) {
    const core = ld && ld.core, mix = ld && ld.mix, own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
    if (typeof core !== 'string' || !own(TOROIDS, core)) throw new Error(who + ': the ferrite choke names core ' + core + ', which this version does not know (' + Object.keys(TOROIDS).join(', ') + ').');
    if (typeof mix !== 'string' || !own(FERRITE, mix)) throw new Error(who + ': the ferrite choke names material ' + mix + ', which this version does not know (' + Object.keys(FERRITE).join(', ') + ').');
    if (!(Number.isInteger(ld.stack) && ld.stack >= 1 && ld.stack <= 20)) throw new Error(who + ': the number of cores stacked must be a whole number from 1 to 20 (it is ' + ld.stack + ').');
    if (!(typeof ld.N === 'number' && ld.N > 0 && ld.N <= 200)) throw new Error(who + ': the number of turns must be above 0 and at most 200 (it is ' + ld.N + ').');
    if (!(typeof ld.Cs === 'number' && ld.Cs >= 0 && ld.Cs <= 1000)) throw new Error(who + ': the winding capacitance Cs must be from 0 to 1000 pF (it is ' + ld.Cs + ').');
    return true;
  }
  // twelve common designs (1:1 chokes are a choke load on the shield wire instead)
  const XFMR_PRESETS = [
    { id: 'EFHW 49:1, FT240-43, 2:14, 100 pF', topo: 'auto', core: 'FT240', mix: '43', stack: 1, Np: 2, Ns: 14, ccomp: 100 },
    { id: 'EFHW 49:1, FT240-43, 3:21, auto C', topo: 'auto', core: 'FT240', mix: '43', stack: 1, Np: 3, Ns: 21, ccomp: 'auto', lleak: 35 },
    { id: 'EFHW 49:1, 2 × FT240-43, 2:14, 100 pF', topo: 'auto', core: 'FT240', mix: '43', stack: 2, Np: 2, Ns: 14, ccomp: 100, lleak: 90 },
    { id: 'EFHW 49:1, FT240-52, 3:21, auto C', topo: 'auto', core: 'FT240', mix: '52', stack: 1, Np: 3, Ns: 21, ccomp: 'auto', lleak: 35 },
    { id: 'EFHW 49:1, FT240-61, 4:28, auto C', topo: 'auto', core: 'FT240', mix: '61', stack: 1, Np: 4, Ns: 28, ccomp: 'auto', lleak: 20 },
    { id: 'EFHW 64:1, FT140-43, 2:16 (QRP 25 W)', topo: 'auto', core: 'FT140', mix: '43', stack: 1, Np: 2, Ns: 16, ccomp: 'auto', lleak: 50, wire: 0.6 },
    { id: 'EFHW 49:1, FT82-43, 3:21 (QRP 10 W)', topo: 'auto', core: 'FT82', mix: '43', stack: 1, Np: 3, Ns: 21, ccomp: 'auto', lleak: 20, wire: 0.4 },
    { id: '9:1 auto, FT240-43, 9 t trifilar', topo: 'auto', core: 'FT240', mix: '43', stack: 1, Np: 9, Ns: 27, lleak: 8, cs: 10 },
    { id: '9:1 auto, FT140-43, 7 t trifilar', topo: 'auto', core: 'FT140', mix: '43', stack: 1, Np: 7, Ns: 21, lleak: 10, cs: 8, wire: 0.8 },
    { id: '4:1 Ruthroff, FT140-43, 10 t bifilar', topo: 'ruthroff', core: 'FT140', mix: '43', stack: 1, N: 10, z0: 50 },
    { id: '4:1 Ruthroff, FT240-61, 12 t (Z0 100)', topo: 'ruthroff', core: 'FT240', mix: '61', stack: 1, N: 12, z0: 100 },
    { id: '4:1 Guanella, FT240-31, 8 t (Z0 100)', topo: 'guanella', core: 'FT240', mix: '31', stack: 1, N: 8, z0: 100 }
  ].map(p => Object.assign({ lleak: 70, cs: p.topo === 'auto' ? 4 : 0, ccomp: 0, wire: 1, vf: 0.7, lineLoss: 0.05, len: 0 }, p));

  /* ---------- antenna tuner ----------
     Matches the impedance at its output to the reference z0 at its input, with lossy parts: a coil is wL/Q + jwL, a
     capacitor 1/(wC Qc) - j/(wC). "L network": one series and one shunt part, the shunt either at the load or at the
     input, each a coil or a capacitor (up to four solutions; the one that loses least is used). "T network": the usual
     high-pass C-L-C of amateur tuners (series C at the input, shunt coil, series C at the output); for every input
     capacitance on a sweep up to the largest one it has, the coil and output capacitor that match are found, and the
     setting with the least loss is used. The lossless solution is the starting point and Newton's method then finds
     the exact match with the lossy parts. */
  const zCoil = (w, L, Q) => [Q > 0 ? w * L / Q : 0, w * L];
  const zCap = (w, C, Q) => [Q > 0 ? 1 / (w * C * Q) : 0, -1 / (w * C)];
  // a part from its reactance (series) or susceptance (shunt): kind 'L' or 'C' and value in H or F
  const partFromX = (w, X) => (X >= 0 ? { k: 'L', v: Math.max(X, 1e-9) / w } : { k: 'C', v: -1 / (w * X) });
  const partFromB = (w, B) => (B >= 0 ? { k: 'C', v: Math.max(B, 1e-12) / w } : { k: 'L', v: -1 / (w * B) });
  const zPart = (w, p, t) => (p.k === 'L' ? zCoil(w, p.v, t.qL) : zCap(w, p.v, t.qC));
  // input impedance and power flow of a network given as a list of steps from the load toward the input
  function netEval(w, t, steps, ZL) {
    // work from the load back: series adds, shunt goes in parallel; keep each part's impedance for the losses
    let Z = ZL; const zs = [];
    for (const st of steps) { const zp = zPart(w, st.p, t); zs.push(zp); Z = st.shunt ? cpar(Z, zp) : cadd(Z, zp); }
    // forward from 1 A rms... use 1 V at the input: walk back toward the load and collect the dissipation
    let V = [1, 0], I = cinv(Z), Pin = cmul(V, [I[0], -I[1]])[0], loss = 0, Zr = Z;
    const vParts = [];
    for (let i = steps.length - 1; i >= 0; i--) {
      const st = steps[i], zp = zs[i];
      // impedance seen at the load side of this step
      let Zl = ZL; for (let j = 0; j < i; j++) Zl = steps[j].shunt ? cpar(Zl, zs[j]) : cadd(Zl, zs[j]);
      if (st.shunt) { const Ip = cdiv(V, zp); loss += cabs2(Ip) * zp[0]; vParts.push({ p: st.p, V: Math.sqrt(cabs2(V)), I: Math.sqrt(cabs2(Ip)) }); I = cdiv(V, Zl); }
      else { const Vp = cmul(I, zp); loss += cabs2(I) * zp[0]; vParts.push({ p: st.p, V: Math.sqrt(cabs2(Vp)), I: Math.sqrt(cabs2(I)) }); V = cmul(I, Zl); }
      Zr = Zl;
    }
    const Pload = cabs2(I) * ZL[0];
    return { Z, Pin, Pload, loss, parts: vParts.reverse() };
  }
  // Newton on the values of the parts listed in `free` (log scale, so they stay positive) for Zin = z0
  function netSolve(w, t, steps, ZL, z0, free) {
    const F = () => { const z = netEval(w, t, steps, ZL).Z; return [z[0] - z0, z[1]]; };
    for (let it = 0; it < 40; it++) {
      const f0 = F(); if (Math.hypot(f0[0], f0[1]) < 1e-7 * z0) return true;
      const J = free.map(k => { const p = steps[k].p, v = p.v; p.v = v * (1 + 1e-6); const f1 = F(); p.v = v; return [(f1[0] - f0[0]) / 1e-6, (f1[1] - f0[1]) / 1e-6]; });
      const det = J[0][0] * J[1][1] - J[1][0] * J[0][1]; if (!Number.isFinite(det) || Math.abs(det) < 1e-30) return false;
      let d0 = (-f0[0] * J[1][1] + f0[1] * J[1][0]) / det, d1 = (-J[0][0] * f0[1] + J[0][1] * f0[0]) / det;
      const m = Math.max(Math.abs(d0), Math.abs(d1)); if (m > 0.5) { d0 *= 0.5 / m; d1 *= 0.5 / m; }
      steps[free[0]].p.v *= Math.exp(d0); steps[free[1]].p.v *= Math.exp(d1);
      if (!steps.every(st => Number.isFinite(st.p.v) && st.p.v > 0)) return false;
    }
    const f = F(); return Math.hypot(f[0], f[1]) < 1e-4 * z0;
  }
  function tunerL(w, t, ZL, z0) {
    const cands = [], [R, X] = ZL, Y = cinv(ZL), G = Y[0], Bl = Y[1];
    // shunt at the load, then series toward the input
    if (G > 0 && G <= 1 / z0) for (const sg of [1, -1]) {
      const B = -Bl + sg * Math.sqrt(Math.max(0, G / z0 - G * G)), Zp = cinv([G, Bl + B]);
      cands.push([{ shunt: true, p: partFromB(w, B), name: 'across the antenna side' }, { shunt: false, p: partFromX(w, -Zp[1]), name: 'in series' }]);
    }
    // series at the load, then shunt across the input
    if (R > 0 && R <= z0) for (const sg of [1, -1]) {
      const Xs = -X + sg * Math.sqrt(Math.max(0, R * z0 - R * R)), Yp = cinv([R, X + Xs]);
      cands.push([{ shunt: false, p: partFromX(w, Xs), name: 'in series' }, { shunt: true, p: partFromB(w, -Yp[1]), name: 'across the radio side' }]);
    }
    let best = null; const cmax = (+t.cmax > 0 ? +t.cmax : 2000) * 1e-12, lmax = (+t.lmax > 0 ? +t.lmax : 25) * 1e-6;
    for (const st of cands) {
      if (!netSolve(w, t, st, ZL, z0, [0, 1])) continue;
      if (st.some(x => x.p.v > (x.p.k === 'C' ? cmax : lmax) * 1.0001)) continue;
      const e = netEval(w, t, st, ZL), eta = e.Pin > 0 ? e.Pload / e.Pin : 0;
      if (!best || eta > best.eta) best = { steps: st, e, eta };
    }
    return best;
  }
  function tunerT(w, t, ZL, z0) {
    const cmax = (+t.cmax > 0 ? +t.cmax : 250) * 1e-12, lmax = (+t.lmax > 0 ? +t.lmax : 30) * 1e-6, cmin = Math.min(5e-12, cmax / 2);
    // the best match for one input capacitance C1, or null
    const atC1 = C1 => {
      const X1 = 1 / (w * C1), Yb = cinv([z0, X1]), Ga = Yb[0], Ba = Yb[1], [R, X] = ZL;
      if (!(R > 0) || R > 1 / Ga) return null;
      let best = null;
      for (const sg of [1, -1]) {
        // lossless: the output C and the coil must make the impedance after them R0 + jX1
        const Xa = sg * Math.sqrt(Math.max(0, R / Ga - R * R)), xc2 = X - Xa;
        if (!(xc2 > 0)) continue;
        const C2 = 1 / (w * xc2), Ya = cinv([R, Xa]), bl = Ya[1] - Ba;
        if (!(bl > 0)) continue;
        const st = [{ shunt: false, p: { k: 'C', v: C2 }, name: 'output (antenna side)' }, { shunt: true, p: { k: 'L', v: 1 / (w * bl) }, name: 'to ground' }, { shunt: false, p: { k: 'C', v: C1 }, name: 'input (radio side)' }];
        if (!netSolve(w, t, st, ZL, z0, [0, 1])) continue;
        if (st[0].p.v > cmax * 1.0001 || st[1].p.v > lmax * 1.0001) continue;
        const e = netEval(w, t, st, ZL), eta = e.Pin > 0 ? e.Pload / e.Pin : 0;
        if (!best || eta > best.eta) best = { steps: st, e, eta };
      }
      return best;
    };
    // a coarse sweep of C1, then a golden-section search between the neighbours of the best one
    const n = 30, u = i => cmin * Math.pow(cmax / cmin, i / n);
    let best = null, bi = -1;
    for (let i = 0; i <= n; i++) { const r = atC1(u(i)); if (r && (!best || r.eta > best.eta)) { best = r; bi = i; } }
    if (!best) return null;
    let lo = Math.max(0, bi - 1), hi = Math.min(n, bi + 1);
    const val = x => { const r = atC1(u(x)); return r ? r : null; };
    const g = (Math.sqrt(5) - 1) / 2;
    let x1 = hi - g * (hi - lo), x2 = lo + g * (hi - lo), r1 = val(x1), r2 = val(x2);
    for (let it = 0; it < 18; it++) {
      const e1 = r1 ? r1.eta : -1, e2 = r2 ? r2.eta : -1;
      if (e1 > e2) { hi = x2; x2 = x1; r2 = r1; x1 = hi - g * (hi - lo); r1 = val(x1); }
      else { lo = x1; x1 = x2; r1 = r2; x2 = lo + g * (hi - lo); r2 = val(x2); }
    }
    for (const r of [r1, r2]) if (r && r.eta > best.eta) best = r;
    return best;
  }
  // one tuner: type 'none' (a radio of the reference impedance z0 straight into the load), 'ideal', 'L' or 'T'
  function tunerMatch(t, fMHz, ZL, z0) {
    const w = 2 * Math.PI * fMHz * 1e6, g = Math.hypot(ZL[0] - z0, ZL[1]) / Math.hypot(ZL[0] + z0, ZL[1]);
    if (t.type === 'none') return { ok: true, R: ZL[0], X: ZL[1], eta: Math.max(0, 1 - g * g), mismatch: true, parts: [] };
    if (t.type === 'ideal') return { ok: true, R: z0, X: 0, eta: 1, parts: [] };
    const sol = t.type === 'T' ? tunerT(w, t, ZL, z0) : tunerL(w, t, ZL, z0);
    if (!sol) return { ok: false, R: ZL[0], X: ZL[1], eta: Math.max(0, 1 - g * g), mismatch: true, parts: [] };
    // parts listed from the radio side; V1 and I1 are rms volts and amps at 1 W into the tuner
    return { ok: true, R: sol.e.Z[0], X: sol.e.Z[1], eta: sol.eta, parts: sol.e.parts.map((q, i) => ({ k: q.p.k, v: q.p.v, name: sol.steps[i].name, V1: q.V / Math.sqrt(sol.e.Pin), I1: q.I / Math.sqrt(sol.e.Pin) })).reverse() };
  }

  /* ---------- feed line from the radio ----------
     Matched loss in dB/100 m = k1 sqrt(f) + k2 f (f in MHz): the first term is conductor loss (skin effect), the second
     dielectric loss. Fitted to published tables: W2VA (qsl.net/w2va/coax.htm, converted from dB/100 ft), VK5BAR
     (qsl.net/vk5bar) for LMR-400, SV1BSX (qsl.net/sv1bsx/coaxial_data.htm, 50 MHz and up) for the Messi & Paoloni
     and Ecoflex cables; within about 7 % of the tables from 10 MHz up. Velocity factors are typical datasheet values. */
  const CABLES = [
    { id: 'RG-58', z0: 50, vf: 0.66, k1: 1.3138, k2: 0.02874 },
    { id: 'RG-8X', z0: 50, vf: 0.78, k1: 1.1595, k2: 0.00688 },
    { id: 'RG-213', z0: 50, vf: 0.66, k1: 0.6455, k2: 0.006926 },
    { id: 'H155', z0: 50, vf: 0.79, k1: 0.9113, k2: 0.001702 },
    { id: 'Aircell 7', z0: 50, vf: 0.83, k1: 0.6487, k2: 0.001898 },
    { id: 'LMR-400', z0: 50, vf: 0.85, k1: 0.3897, k2: 0.001279 },
    { id: 'Ecoflex 10', z0: 50, vf: 0.86, k1: 0.3737, k2: 0.002405 },
    { id: 'H2000 Flex', z0: 50, vf: 0.83, k1: 0.3732, k2: 0.001766 },
    { id: 'Ecoflex 15', z0: 50, vf: 0.86, k1: 0.2669, k2: 0.001357 },
    { id: 'RG-174', z0: 50, vf: 0.66, k1: 3.1369, k2: 0 },
    { id: 'RG-6', z0: 75, vf: 0.82, k1: 0.6464, k2: 0.000628 },
    { id: 'RG-11', z0: 75, vf: 0.78, k1: 0.4717, k2: 0.003877 }
  ];
  // matched loss in dB/100 m at f MHz
  const cableLoss = (c, fMHz) => (+c.k1 || 0) * Math.sqrt(fMHz) + (+c.k2 || 0) * fMHz;
  // k1, k2 from the matched loss at two frequencies (dB/100 m), for a cable the user describes
  function cableFit(a1, f1, a2, f2) {
    const s1 = Math.sqrt(f1), s2 = Math.sqrt(f2), d = s1 * f2 - s2 * f1;
    let k1 = (a1 * f2 - a2 * f1) / d, k2 = (s1 * a2 - s2 * a1) / d;
    if (k2 < 0) { k2 = 0; k1 = (a1 * s1 + a2 * s2) / (f1 + f2); }
    if (k1 < 0) { k1 = 0; k2 = (a1 * f1 + a2 * f2) / (f1 * f1 + f2 * f2); }
    return { k1, k2 };
  }
  const cmul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
  const cdiv = (a, b) => divC(a[0], a[1], b[0], b[1]);
  const csqrt = a => sqrtC(a[0], a[1]);
  const cexp = a => { const e = Math.exp(a[0]); return [e * Math.cos(a[1]), e * Math.sin(a[1])]; };
  /* A lossy line of length len (m) loaded by ZL = [R, X]. R, L, G, C per metre follow from Z0, the velocity factor and
     the split of the matched loss into conductor (R = 2 Z0 alpha_c) and dielectric (G = 2 alpha_d / Z0) parts, so the
     characteristic impedance turns slightly complex at low frequencies, as in real coax. Returns the impedance at the
     input, the power that reaches the load over the power put in, and the matched loss. */
  function feedLine(line, fMHz, ZL) {
    const e = lineEnds(line, fMHz, ZL);
    return { R: e.Zin[0], X: e.Zin[1], eta: e.Pin > 0 ? Math.max(0, Math.min(1, e.Pout / e.Pin)) : 0, matchedDb: cableLoss(line, fMHz) * line.len / 100, Zc: e.Zc };
  }
  // the same line as a two-port with 1 A into ZL: the impedance at its input and the power at both ends, signed (positive
  // towards ZL), so a load that gives power back to the line (R < 0) is followed through the line too
  function lineEnds(line, fMHz, ZL) {
    const w = 2 * Math.PI * fMHz * 1e6, z0 = +line.z0 > 0 ? +line.z0 : 50, v = C0 * 1e6 * Math.min(1, Math.max(0.1, +line.vf || 0.66));
    const np = 1 / (20 / Math.LN10) / 100;   // dB/100 m to Np/m
    const ac = (+line.k1 || 0) * Math.sqrt(fMHz) * np, ad = (+line.k2 || 0) * fMHz * np;
    const Zs = [2 * z0 * ac, w * z0 / v], Yp = [2 * ad / z0, w / (z0 * v)];
    const g = csqrt(cmul(Zs, Yp)), Zc = csqrt(cdiv(Zs, Yp)), gl = [g[0] * line.len, g[1] * line.len];
    // cosh and sinh of gamma*l
    const ep = cexp(gl), em = cexp([-gl[0], -gl[1]]);
    const ch = [(ep[0] + em[0]) / 2, (ep[1] + em[1]) / 2], sh = [(ep[0] - em[0]) / 2, (ep[1] - em[1]) / 2];
    // load end: V2 = ZL, I2 = 1; input: V1 = ch V2 + Zc sh I2, I1 = sh/Zc V2 + ch I2
    const V2 = [ZL[0], ZL[1]], I2 = [1, 0];
    const t = cmul(Zc, sh), V1 = [cmul(ch, V2)[0] + t[0], cmul(ch, V2)[1] + t[1]];
    const u = cmul(cdiv(sh, Zc), V2), I1 = [u[0] + ch[0], u[1] + ch[1]];
    const Zin = cdiv(V1, I1);
    const Pin = 0.5 * (V1[0] * I1[0] + V1[1] * I1[1]), Pout = 0.5 * ZL[0];
    return { Zin, Pin, Pout, Zc };
  }
  const fmtZ = (R, X) => R.toFixed(1) + (X >= 0 ? ' + j' : ' − j') + Math.abs(X).toFixed(1) + ' Ω';
  const swrOf = (R, X, z0) => { const g = Math.hypot(R - z0, X) / Math.hypot(R + z0, X); return g >= 1 ? Infinity : (1 + g) / (1 - g); };
  // the feed line described on the model, or null when there is none
  function feedOf(model) {
    const fd = model.feed; if (!fd || !fd.cable || !(+fd.len > 0)) return null;
    const c = CABLES.find(x => x.id === fd.cable);
    return c && !fd.custom ? { id: c.id, z0: c.z0, vf: c.vf, k1: c.k1, k2: c.k2, len: +fd.len }
      : { id: fd.cable || 'custom', z0: +fd.z0 || 50, vf: +fd.vf || 0.66, k1: +fd.k1 || 0, k2: +fd.k2 || 0, len: +fd.len };
  }

  /* [system lane] What a model may say about its radio side, checked the same way for files, links, the page and the
   * tool server: a feed line (model.feed: a cable from CABLES or one described by its own numbers, its length, and the
   * transmit power, duty and ambient temperature used for heating), a real unun or balun at the first source
   * (model.xfmr, the fields of XFMR_PRESETS) and a tuner (model.tuner). Values out of range are refused by name, never
   * repaired. Absent means not modelled. */
  const SYS = { cable: 40, id: 80, len: 10000, pw: 1e6 };
  const TUNER_TYPES = ['none', 'ideal', 'L', 'T'], XFMR_TOPOS = ['auto', 'ruthroff', 'guanella'];
  const isNum = v => typeof v === 'number' && Number.isFinite(v), inR = (v, lo, hi) => isNum(v) && v >= lo && v <= hi;
  const given = (o, k) => o[k] !== undefined && o[k] !== null;
  function checkFeed(fd, who) {
    const w = (who || 'The feed line') + ': ';
    if (!fd || typeof fd !== 'object' || Array.isArray(fd)) throw new Error(w + 'it must be an object.');
    if (given(fd, 'cable') || given(fd, 'len')) {
      if (typeof fd.cable !== 'string' || !fd.cable.trim() || fd.cable.length > SYS.cable) throw new Error(w + 'the cable must be named, in at most ' + SYS.cable + ' characters.');
      if (!inR(fd.len, 0, SYS.len)) throw new Error(w + 'the length must be from 0 to ' + SYS.len + ' m (it is ' + fd.len + ').');
      if (given(fd, 'custom') && typeof fd.custom !== 'boolean') throw new Error(w + 'custom must be true or false.');
      if (fd.custom || !CABLES.some(c => c.id === fd.cable)) {
        if (!inR(fd.z0, 1, 1000)) throw new Error(w + 'the cable ' + fd.cable + ' is described by its own numbers: Z0 must be from 1 to 1000 ohm (it is ' + fd.z0 + ').');
        if (!inR(fd.vf, 0.1, 1)) throw new Error(w + 'the velocity factor must be from 0.1 to 1 (it is ' + fd.vf + ').');
        if (!inR(fd.k1, 0, 1000) || !inR(fd.k2, 0, 1000)) throw new Error(w + 'the loss coefficients k1 and k2 must be from 0 to 1000 (dB/100 m at sqrt(f) and f in MHz).');
      }
    }
    if (given(fd, 'pw') && !inR(fd.pw, 0, SYS.pw)) throw new Error(w + 'the transmit power must be from 0 to ' + SYS.pw + ' W (it is ' + fd.pw + ').');
    if (given(fd, 'duty') && !(isNum(fd.duty) && fd.duty > 0 && fd.duty <= 1)) throw new Error(w + 'the duty cycle must be above 0 and at most 1 (it is ' + fd.duty + ').');
    if (given(fd, 'amb') && !inR(fd.amb, -50, 150)) throw new Error(w + 'the ambient temperature must be from -50 to 150 °C (it is ' + fd.amb + ').');
    return true;
  }
  function checkXfmr(x, who) {
    const w = (who || 'The unun or balun') + ': ';
    if (!x || typeof x !== 'object' || Array.isArray(x)) throw new Error(w + 'it must be an object.');
    if (!XFMR_TOPOS.includes(x.topo)) throw new Error(w + 'the winding must be ' + XFMR_TOPOS.join(', ') + ' (it is ' + x.topo + ').');
    checkChoke({ core: x.core, mix: x.mix, stack: x.stack, N: x.topo === 'auto' ? 1 : x.N, Cs: 0 }, w.slice(0, -2));
    if (x.topo === 'auto') {
      if (!(Number.isInteger(x.Np) && x.Np >= 1 && x.Np <= 100)) throw new Error(w + 'the primary turns must be a whole number from 1 to 100 (it is ' + x.Np + ').');
      if (!(Number.isInteger(x.Ns) && x.Ns >= 1 && x.Ns <= 400)) throw new Error(w + 'the secondary turns must be a whole number from 1 to 400 (it is ' + x.Ns + ').');
    }
    const opt = [['lleak', 0, 1e4, 'the leakage inductance (nH per turn squared)'], ['cs', 0, 1e4, 'the secondary capacitance (pF)'], ['wire', 0.05, 10, 'the wire diameter (mm)'],
      ['z0', 1, 1000, 'the line impedance (ohm)'], ['vf', 0.1, 1, 'the velocity factor'], ['lineLoss', 0, 100, 'the line loss (dB per metre at 10 MHz)'], ['len', 0, 100, 'the line length (m)'],
      ['Np', 0, 100, 'the primary turns'], ['Ns', 0, 400, 'the secondary turns'], ['N', 0, 200, 'the turns']];
    opt.forEach(([k, lo, hi, what]) => { if (given(x, k) && !inR(x[k], lo, hi)) throw new Error(w + what + ' must be from ' + lo + ' to ' + hi + ' (it is ' + x[k] + ').'); });
    if (given(x, 'ccomp') && x.ccomp !== 'auto' && !inR(x.ccomp, 0, 1e5)) throw new Error(w + 'the input capacitor must be auto or from 0 to 100000 pF (it is ' + x.ccomp + ').');
    if (given(x, 'id') && (typeof x.id !== 'string' || x.id.length > SYS.id)) throw new Error(w + 'its name must be text of at most ' + SYS.id + ' characters.');
    return true;
  }
  function checkTuner(t, who) {
    const w = (who || 'The tuner') + ': ';
    if (!t || typeof t !== 'object' || Array.isArray(t)) throw new Error(w + 'it must be an object.');
    if (!TUNER_TYPES.includes(t.type)) throw new Error(w + 'the type must be ' + TUNER_TYPES.join(', ') + ' (it is ' + t.type + ').');
    if (given(t, 'at') && t.at !== 'radio' && t.at !== 'antenna') throw new Error(w + 'it is at the radio or at the antenna (it is ' + t.at + ').');
    if (t.type === 'L' || t.type === 'T') {
      if (!inR(t.qL, 1, 1e9) || !inR(t.qC, 1, 1e9)) throw new Error(w + 'the Q of its coil and capacitors must be from 1 to 1e9 (they are ' + t.qL + ' and ' + t.qC + ').');
      if (!(isNum(t.cmax) && t.cmax > 0 && t.cmax <= 1e6)) throw new Error(w + 'the largest capacitor must be above 0 and at most 1e6 pF (it is ' + t.cmax + ').');
      if (!(isNum(t.lmax) && t.lmax > 0 && t.lmax <= 1e4)) throw new Error(w + 'the largest coil must be above 0 and at most 1e4 µH (it is ' + t.lmax + ').');
    }
    return true;
  }
  function checkSystem(model) {
    if (given(model, 'feed')) checkFeed(model.feed);
    if (given(model, 'xfmr')) checkXfmr(model.xfmr);
    if (given(model, 'tuner')) checkTuner(model.tuner);
    return true;
  }

  /* [system lane] The radio side of the first source, plane by plane, from the antenna to the radio:
   *   antenna terminals | unun or balun (else the ideal ratio) | feed point | tuner at the antenna | feed line |
   *   line end | tuner at the radio | radio
   * Every plane keeps its own impedance; nothing is written back into the solve. A mismatch is taken once, at the radio:
   * with a tuner set (also 'none', a radio of the reference impedance z0 without one) the reference is the power the
   * radio delivers into a matched load (ref 'available'), of which 1 - |G|^2 is accepted, G at the radio's own terminals
   * against z0; a tuner that cannot match is out of circuit (bypassed), as a radio without one. With no tuner set the
   * reference is the power that goes into the system (ref 'delivered') and no mismatch is taken. The unun or balun and
   * the tuner apply to a single source; with several sources they are left out with a warning, and every source gets its
   * own line of the same cable. feedline.lines, one per source: Pa and Pr, the power at its antenna and radio end, signed
   * (positive towards the antenna, in the solve's units), lost = Pr - Pa, what the line dissipates at the source's own
   * current (so also for a source of no real power of its own: 0 V, a reactive load), flow ('to the antenna', 'to the
   * radio', 'into the line from both ends', 'none' without real power at either end, or 'not available' behind the
   * first source's network when its antenna takes no power, and for a record with neither a current nor a resistance:
   * its powers are then null) and eta, the share the line passes on in the direction of
   * flow (0 when none reaches the antenna; null for both ends, none or not available), lossDb the same in dB (null where
   * it has no bound); feedline.eta is the sum of Pa over the sum of Pr (one source: its line's forward efficiency; 1
   * where no current flows at all, as nothing is lost).
   * stages: from the radio, each passing on eta of what reaches it (before), losing lost; k: the share of the reference
   * power that reaches the antenna terminals. null when the model has no feed line, unun, balun or tuner. */
  function systemChain(res, model) {
    checkSystem(model);
    const s0 = res.sources[0], f = res.f, z0 = +(model.z0 || 50), n = res.sources.length, warnings = [];
    const X = model.xfmr && model.xfmr.topo ? model.xfmr : null, tn = model.tuner && model.tuner.type ? model.tuner : null, line = feedOf(model);
    if (!X && !tn && !line) return null;
    let xfmr = null;
    if (X && n === 1) {
      xfmr = Object.assign({ name: X.id || 'Transformer', ratio: xfmrRatio(X) }, xfmrAnalyze(X, f * 1e6, [s0.Rant, s0.Xant]));
      const want = +(model.sources[0] || {}).ratio > 0 ? +model.sources[0].ratio : 1, lab = r => +r.toFixed(r < 10 ? 2 : 1) + ':1';
      if (want !== 1 && Math.abs(Math.log(xfmr.ratio / want)) > Math.log(1.25))
        warnings.push('The unun or balun (' + xfmr.name + ') is ' + lab(xfmr.ratio) + ', but the source is set up for ' + lab(want) + ' (its Balun ratio). The antenna is the same, but the coax sees a very different impedance, so the SWR is far off. Check the ratio of the source or choose another unun or balun.');
    } else if (X) warnings.push('The unun or balun is left out because the model has ' + n + ' sources; it applies to a single source only. Use the ideal Balun ratio on each source instead.');
    if (f > 120 && xfmr) warnings.push('Ferrite data (Fair-Rite) only go up to 120 MHz; at ' + +f.toFixed(1) + ' MHz the unun or balun uses the 120 MHz permeability, so its loss is uncertain.');
    if (tn && n !== 1) warnings.push('The tuner is left out because the model has ' + n + ' sources; a tuner applies to a single source only. The feed line is given to every source.');
    const tun = tn && n === 1 ? Object.assign({}, tn, { at: tn.type === 'none' ? 'radio' : tn.at === 'antenna' ? 'antenna' : 'radio' }) : null;
    let Zf = xfmr ? [xfmr.R, xfmr.X] : [s0.R, s0.X];
    const feedpoint = { R: Zf[0], X: Zf[1], swr: swrOf(Zf[0], Zf[1], z0), plane: xfmr ? 'transformer input' : s0.ratio !== undefined && s0.ratio !== 1 ? 'ideal ratio' : 'source' };
    // a tuner out of circuit (none, or one that cannot match) loses nothing itself: the mismatch is taken at the radio
    const tunerAt = (at, Z) => {
      const m = tunerMatch(tun, f, Z, z0), t = Object.assign({ type: tun.type, at, inR: Z[0], inX: Z[1], swrIn: swrOf(Z[0], Z[1], z0) }, m);
      delete t.mismatch; if (tun.type === 'none' || !m.ok) { t.eta = 1; t.inCircuit = false; } else t.inCircuit = true;
      if (!m.ok) t.bypassed = true;
      return t;
    };
    let tuner = null;
    if (tun && tun.at === 'antenna') { tuner = tunerAt('antenna', Zf); if (tuner.inCircuit) Zf = [tuner.R, tuner.X]; }
    let feedline = null;
    if (line) {
      // the first source's network (a real unun or balun, a tuner at the antenna in circuit) is modelled by its forward
      // efficiency only, so the power into it is the source's over that efficiency: known while the antenna takes power,
      // as the one source of a passive antenna always does
      const net = !!xfmr || !!(tuner && tuner.inCircuit), at0 = (xfmr ? xfmr.eta : 1) * (tuner && tuner.inCircuit ? tuner.eta : 1);
      const lossOf = e => (e > 0 ? -10 * Math.log10(e) : null);   // dB; none (null) where nothing is passed on
      let fwd0 = 0;
      const lines = res.sources.map((sr, i) => {
        const ZL = i === 0 ? Zf : [sr.R, sr.X], fl = feedLine(line, f, ZL), base = { spec: sr.spec, R: fl.R, X: fl.X, swr: swrOf(fl.R, fl.X, z0) };
        if (i === 0) fwd0 = fl.eta;
        const none = () => Object.assign(base, { eta: null, lossDb: null, Pa: null, Pr: null, lost: null, flow: 'not available' });
        // the line's current at its antenna end (I2: |I|^2, peak A^2) and the power there (Pa, signed: positive towards
        // the antenna): a source fed directly gives its solved current, on the coax side of an ideal ratio, and its own
        // power (a record that carries no current, only its power and impedance, gives it by P = R |I|^2 / 2 where R is
        // not 0); behind the network, the power into the network at the line's load Zf
        let I2 = null, Pa = null;
        if (i === 0 && net) { if (sr.P > 0 && at0 > 0 && ZL[0] > 0) { Pa = sr.P / at0; I2 = 2 * Pa / ZL[0]; } }
        else {
          Pa = sr.P;
          I2 = Number.isFinite(sr.Ir) && Number.isFinite(sr.Ii) ? (sr.Ir * sr.Ir + sr.Ii * sr.Ii) * (+sr.ratio > 0 ? +sr.ratio : 1) : sr.R !== 0 ? 2 * sr.P / sr.R : NaN;
        }
        if (!(Number.isFinite(I2) && I2 >= 0 && Number.isFinite(Pa))) return none();
        // what the line dissipates is its own two-port's loss at that current (Pin - Pout for 1 A into ZL, never below 0:
        // a passive line), whatever the sign of Pa, and the radio end has Pr = Pa + lost. Nothing is divided by an
        // efficiency, so a source of little or no real power of its own (0 V with its current induced, a reactive load)
        // keeps its line's loss, and one with no current none.
        const e = lineEnds(line, f, ZL), lost = I2 > 0 ? I2 * Math.max(0, e.Pin - e.Pout) : 0, Pr = Pa + lost;
        if (!Number.isFinite(Pr)) return none();
        // the share passed on in the direction the power flows: towards the antenna the line's forward efficiency, as
        // before (0 when none reaches the antenna; its loss in dB then has no bound: null), towards the radio Pr / Pa;
        // none for a line fed at both ends, or with no real power at either end ('none')
        if (Pr > 0 && Pa >= 0) return Object.assign(base, { eta: fl.eta, lossDb: lossOf(fl.eta), Pa, Pr, lost, flow: 'to the antenna' });
        if (Pa < 0 && Pr < 0) { const eta = Math.max(0, Math.min(1, Pr / Pa)); return Object.assign(base, { eta, lossDb: lossOf(eta), Pa, Pr, lost, flow: 'to the radio' }); }
        return Object.assign(base, { eta: null, lossDb: null, Pa, Pr, lost, flow: Pa === 0 && Pr === 0 ? 'none' : 'into the line from both ends' });
      });
      // all lines together: what reaches the antennas over what the radios put in, both net of the power that flows back;
      // one source keeps its line's forward efficiency at its load, as before, and so does the chain where a line's
      // powers are not available (none is made up from the other lines). Where no power goes in on balance (no current
      // at all) a line that dissipates nothing passes everything on: no loss is made up either
      const avail = lines.every(l => l.Pr !== null), Pa = avail ? lines.reduce((a, l) => a + l.Pa, 0) : null, Pr = avail ? lines.reduce((a, l) => a + l.Pr, 0) : null, l0 = lines[0];
      const eta = !avail || (lines.length === 1 && l0.flow !== 'none') ? fwd0 : Pr > 0 ? Math.max(0, Math.min(1, Pa / Pr)) : lines.some(l => l.lost > 0) ? 0 : 1;
      feedline = { cable: line.id, len: line.len, z0line: line.z0, R: l0.R, X: l0.X, swr: l0.swr, eta, lossDb: lossOf(eta), matchedDb: line.k1 || line.k2 ? cableLoss(line, f) * line.len / 100 : 0, n: lines.length, lines,
        coax: !model.feed.custom && CABLES.some(c => c.id === line.id) };
    }
    const lineEnd = feedline ? { R: feedline.R, X: feedline.X, swr: feedline.swr } : { R: Zf[0], X: Zf[1], swr: swrOf(Zf[0], Zf[1], z0) };
    let radio = lineEnd;
    if (tun && tun.at === 'radio') { tuner = tunerAt('radio', [lineEnd.R, lineEnd.X]); if (tuner.inCircuit) radio = { R: tuner.R, X: tuner.X, swr: swrOf(tuner.R, tuner.X, z0) }; }
    if (tuner && tuner.bypassed) warnings.push('The ' + (tuner.type === 'T' ? 'T-network' : tuner.type === 'L' ? 'L-network' : '') + ' tuner ' + (tuner.at === 'antenna' ? 'at the antenna ' : '') + 'cannot match ' + fmtZ(tuner.inR, tuner.inX) + ' with its largest coil and capacitor; it is left out of circuit, as a radio without a tuner, and the mismatch is taken at the radio.');
    let mismatch = null;
    if (tun) { const g = Math.hypot(radio.R - z0, radio.X) / Math.hypot(radio.R + z0, radio.X); mismatch = { gamma: g, eta: g < 1 ? 1 - g * g : 0 }; }
    const stages = [];
    if (mismatch) stages.push({ key: 'mismatch', eta: mismatch.eta });
    if (tuner && tuner.at === 'radio' && tuner.inCircuit) stages.push({ key: 'tuner', eta: tuner.eta });
    if (feedline) stages.push({ key: 'feedline', eta: feedline.eta });
    if (tuner && tuner.at === 'antenna' && tuner.inCircuit) stages.push({ key: 'tuner', eta: tuner.eta });
    if (xfmr) stages.push({ key: 'xfmr', eta: xfmr.eta });
    let k = 1; stages.forEach(x => { x.before = k; x.lost = k * (1 - x.eta); k *= x.eta; });
    return { f, z0, antenna: { R: s0.Rant, X: s0.Xant }, feedpoint, xfmr, tuner, feedline, lineEnd, radio, mismatch, ref: mismatch ? 'available' : 'delivered', stages, k, warnings };
  }

  /* ---------- MAA files ---------- */
  function parseMAA(text) {
    const lines = text.replace(/\r/g, '').split('\n');
    let i = 0;
    const next = () => (i < lines.length ? lines[i++] : null);
    const isHdr = l => /^\s*\*\*\*|^\s*###/.test(l);
    const nums = l => l.split(/[,\t]+/).map(s => s.trim()).filter(s => s !== '');
    const rowCount = (value, section) => {
      const n = parseInt(value, 10) || 0;
      // A truncated file must not allocate rows that were never supplied.
      if (n > lines.length - i) throw new Error('The .maa ' + section + ' section ends before its declared row count.');
      return n;
    };
    const model = { name: (next() || 'Untitled').trim(), wires: [], sources: [], loads: [], seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 },
      ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50, comment: '', tls: [], objects: [] };
    let l, freqText = '';   // the design frequency as the file writes it: its digits say how far it was rounded
    while ((l = next()) !== null) {
      if (/^\s*\*\s*$/.test(l)) continue;
      if (!isHdr(l) && !model.freq && parseFloat(l) > 0) { model.freq = parseFloat(l); freqText = l; continue; }
      const h = l.toLowerCase();
      if (/wire/.test(h)) {
        const n = rowCount(next(), 'wire');
        for (let k = 0; k < n; k++) {
          const v = nums(next() || '');
          model.wires.push({ x1: v[0], y1: v[1], z1: v[2], x2: v[3], y2: v[4], z2: v[5], r: v[6], seg: parseInt(v[7], 10) || 0 });
        }
      } else if (/source/.test(h)) {
        const n = rowCount(nums(next() || '0')[0], 'source');
        for (let k = 0; k < n; k++) { const v = nums(next() || ''); model.sources.push({ pos: v[0], phase: +v[1] || 0, mag: v[2] !== undefined ? +v[2] : 1, ratio: 1 }); }
      } else if (/load/.test(h)) {
        const n = rowCount(nums(next() || '0')[0], 'load');
        for (let k = 0; k < n; k++) {
          const row = next();
          // a load section shorter than its count: the next section's header (or a blank line) is not read as a load
          if (row === null || !row.trim() || isHdr(row)) throw new Error('The .maa load section ends before its declared row count: it declares ' + n + (n === 1 ? ' load' : ' loads') + ' and has ' + k + '.');
          const v = nums(row);
          // [system lane] the three row types of the format, as a number: a ferrite choke or a measured table is a type 1 row
          // with its own Sommerwire line, so a row of any other type (another program's own kind) is refused, not read as a coil
          const type = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(v[1] === undefined ? '' : v[1]) ? +v[1] : NaN;
          if (type !== 0 && type !== 1 && type !== 2) throw new Error('Load ' + (k + 1) + ' (' + v[0] + ') in the .maa file has ' + (v[1] === undefined ? 'no type' : 'type "' + v[1] + '"') + '. A load row holds type 0 (series L/C), 1 (R + jX) or 2 (parallel L/C); a ferrite choke or a measured Z(f) table is a type 1 row with a Sommerwire CHOKE or ZF line. The row is not read as a coil or as anything else.');
          if (type === 1) model.loads.push({ pos: v[0], type: 1, R: +v[2] || 0, X: +v[3] || 0 });
          else model.loads.push({ pos: v[0], type: type === 2 ? 2 : 0, L: +v[2] || 0, C: +v[3] || 0, Q: +v[4] || 0, R: 0 });
        }
      } else if (/segment/.test(h)) {
        const v = nums(next() || '');
        model.seg = { dm1: +v[0] || 400, dm2: +v[1] || 40, sc: +v[2] || 2, ec: +v[3] || 1 };
      } else if (/g\/h/.test(h)) {
        const v = nums(next() || '');
        model.ground.type = Math.min(2, Math.max(0, parseInt(v[0], 10) || 0));
        model.ground.height = +v[1] || 0;
        // MMANA material numbers above 3 have no match here and were always lossless; Sommerwire's own
        // materials 4 and up come from a 'Sommerwire MAT' line instead
        model.material = (m => (m >= 0 && m <= 3 ? m : 0))(parseInt(v[2], 10) || 0);
        model.z0 = +v[3] || 50;
      } else if (/comment/.test(h)) {
        const rest = []; let c; while ((c = next()) !== null) rest.push(c);
        const keep = [], extra = [];
        rest.forEach(line => {
          const hh = /^\s*(?:Sommerwire|WireModel) HOUSE:\s*(.*)$/i.exec(line);
          if (hh) {
            const v = hh[1].split(/[,\t]+/).map(x => x.trim());
            model.objects.push({ type: 'house', x: +v[0] || 0, y: +v[1] || 0, len: +v[2] || 10, wid: +v[3] || 8, eave: +v[4] || 0, ridge: +v[5] || 0, rot: +v[6] || 0, roof: v[7] === 'metal' ? 'metal' : 'none', grid: +v[8] || 1, gutters: v[9] === 'metal' ? 'metal' : 'none', pipes: +v[10] || 0, rEarth: v[11] !== undefined ? +v[11] || 0 : 50 });
            return;
          }
          // [feed-network lane] the reference plane of a measured table: the load number, then free text to the end of the line
          const zp = /^\s*Sommerwire ZFPLANE:\s*(\d+)\s*,(.*)$/i.exec(line);
          if (zp) { extra.push(['ZFPLANE', [zp[1], zp[2].trim()]]); return; }
          const ex = /^\s*Sommerwire (SRC|LOAD|INS|MAT|BOOM|JUNCTIONS|ZF|CHOKE|FEED|XFMR|TUNER|DUTY):\s*(.*)$/i.exec(line);
          if (ex) { extra.push([ex[1].toUpperCase(), ex[2].split(/[,\t]+/).map(x => x.trim())]); return; }
          const mm = /^\s*(?:Sommerwire|WireModel) TL:\s*(.*)$/i.exec(line);
          if (!mm) { keep.push(line); return; }
          const v = mm[1].split(/[,\t]+/).map(x => x.trim());
          model.tls.push({ p1: v[0], p2: v[1], z0: +v[2] || 50, vf: +v[3] || 1, len: +v[4] > 0 ? +v[4] : '', rev: v[5] === '1', loss: +v[6] > 0 ? +v[6] : '', lossF: +v[7] > 0 ? +v[7] : '' });
        });
        model.comment = keep.join('\n').trim();
        // Sommerwire extensions that MMANA's own sections have no room for
        extra.forEach(([kind, v]) => {
          if (kind === 'SRC') { const s = model.sources[(+v[0] || 0) - 1]; if (s) s.ratio = +v[1] > 0 ? +v[1] : 1; }
          else if (kind === 'LOAD') { const d = model.loads[(+v[0] || 0) - 1]; if (d) { d.Qc = +v[1] || 0; d.Cp = +v[2] || 0; } }
          else if (kind === 'INS') model.ins = { t: +v[0] || 0, er: +v[1] || 1, tand: +v[2] || 0, wires: v.slice(3).join(',') };
          else if (kind === 'BOOM') model.boom = { d: +v[0] || 0, mount: ['bonded', 'insulated'].includes(v[1]) ? v[1] : 'none', axis: ['x', 'y', 'z'].includes(v[2]) ? v[2] : 'x' };
          else if (kind === 'MAT') { const m = parseInt(v[0], 10); if (m >= 0 && m < MATERIALS.length) model.material = m; }
          else if (kind === 'JUNCTIONS') { if (String(v[0]).toLowerCase() === 'explicit') model.junctions = 'explicit'; }   // junction opt-in (topology.js)
          // [feed-network lane] One row of a measured Z(f) table per line: load number, f MHz, R ohm, X ohm. The load
          // (written for MMANA as a fixed R + jX) becomes a measured one. Rows are taken as they are written, never
          // repaired: a field that is not a number stays not a number, and the solver refuses the table by row.
          else if (kind === 'ZF' || kind === 'ZFPLANE') {
            const n = parseInt(v[0], 10), d = model.loads[n - 1];
            if (!d) { if (kind === 'ZF') throw new Error('The .maa file holds measured Z(f) rows for load ' + v[0] + ', but it has ' + model.loads.length + (model.loads.length === 1 ? ' load.' : ' loads.')); return; }
            if (kind === 'ZFPLANE') { if (v[1]) d.plane = v[1]; return; }
            if (d.type !== 3) { d.type = 3; d.R = 0; d.X = 0; d.zf = []; }
            if (v.length > 1) d.zf.push(v.slice(1).map(x => (/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(x) ? +x : NaN)));
          }
        });
        // [system lane] ferrite chokes last, when every row and every measured table is known; then the radio side
        chokeRows(model, extra.filter(([kind]) => kind === 'CHOKE').map(([, v]) => v), freqText);
        systemLines(model, extra);
      }
    }
    if (!model.freq) model.freq = 14.0;
    return model;
  }

  /* [system lane] 'Sommerwire CHOKE: <load>, <core>, <material>, <cores stacked>, <turns>, <Cs pF>' (upstream's line) makes
   * that load a ferrite choke, type 4 here. The load is named by its place in the Load section, and the row MMANA reads
   * there is the choke's R + jX at the design frequency, so the line is taken only when it belongs to that row: well
   * formed, one per load, an R + jX row (not a coil or a measured table) whose value is the choke's own. Both editions
   * write the header to three decimals and the row at the frequency as set (1.837 and the choke at 1.8366 MHz), so the
   * row is the choke's own when it is within 0.1 % plus 2 mΩ of the choke at the header's frequency, plus the most that
   * R or X changes over the frequencies the header rounds from (half a unit of its last digit either side, sampled at
   * both ends and in between). Anything else is refused with the load named; nothing is guessed or defaulted. */
  /* [system lane] The radio side as upstream writes it: 'Sommerwire FEED: cable, length m, Z0, vf, k1, k2, custom|lib,
   * power W', 'Sommerwire DUTY: duty, ambient °C', 'Sommerwire XFMR: topo, core, material, stack, Np, Ns, N, leakage,
   * Cs, Ccomp, wire, Z0, vf, line loss, line length, name' and 'Sommerwire TUNER: type, at, QL, QC, Cmax pF, Lmax µH'.
   * A model without a feed line has no FEED line; this edition then writes its transmit power as a third DUTY field
   * ('duty, ambient °C, power W'), which upstream's reader passes over, and a file with the power in both is refused.
   * One line of each at most; every field is read as written and checked as for a link, so a field that is not a number
   * or out of range is refused with the line named, never replaced by a default. */
  function systemLines(model, extra) {
    const num = x => (/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(String(x)) ? +x : NaN), seen = new Set();
    const lines = extra.filter(([kind]) => kind === 'FEED' || kind === 'XFMR' || kind === 'TUNER' || kind === 'DUTY');
    lines.forEach(([kind]) => { if (seen.has(kind)) throw new Error('The .maa file has more than one Sommerwire ' + kind + ' line.'); seen.add(kind); });
    const at = (kind, n, v) => { if (v.length < n) throw new Error('The Sommerwire ' + kind + ' line of the .maa file has ' + v.length + ' fields; it needs ' + n + '.'); };
    lines.forEach(([kind, v]) => {
      const who = 'The Sommerwire ' + kind + ' line of the .maa file';
      if (kind === 'FEED') {
        at(kind, 8, v); if (v.length > 8) throw new Error(who + ' has ' + v.length + ' fields; it has 8.');
        if (v[6] !== 'custom' && v[6] !== 'lib') throw new Error(who + ': field 7 is custom or lib (it is ' + v[6] + ').');
        const c = CABLES.find(x => x.id === v[0]);
        model.feed = Object.assign(model.feed || {}, { cable: v[0], len: num(v[1]), z0: num(v[2]), vf: num(v[3]), k1: num(v[4]), k2: num(v[5]), custom: !c || v[6] === 'custom', pw: num(v[7]) });
        checkFeed(model.feed, who);
      } else if (kind === 'DUTY') {
        if (v.length < 1 || v.length > 3) throw new Error(who + ' has ' + v.length + ' fields; it has 1 to 3.');
        if (v.length > 2 && seen.has('FEED')) throw new Error('The .maa file gives the transmit power twice: in its Sommerwire FEED line and as the third field of its DUTY line.');
        model.feed = Object.assign(model.feed || {}, { duty: num(v[0]) }, v.length > 1 ? { amb: num(v[1]) } : {}, v.length > 2 ? { pw: num(v[2]) } : {});
        checkFeed(model.feed, who);
      } else if (kind === 'XFMR') {
        at(kind, 16, v);
        const x = { topo: v[0], core: v[1], mix: v[2], stack: num(v[3]), Np: num(v[4]), Ns: num(v[5]), N: num(v[6]), lleak: num(v[7]), cs: num(v[8]), ccomp: v[9] === 'auto' ? 'auto' : num(v[9]),
          wire: num(v[10]), z0: num(v[11]), vf: num(v[12]), lineLoss: num(v[13]), len: num(v[14]), id: v.slice(15).join(', ').replace(/;/g, ',') };
        checkXfmr(x, who); model.xfmr = x;
      } else {
        if (v.length !== 6) throw new Error(who + ' has ' + v.length + ' fields; it has 6.');
        const t = { type: v[0], at: v[1], qL: num(v[2]), qC: num(v[3]), cmax: num(v[4]), lmax: num(v[5]) };
        checkTuner(t, who); model.tuner = t;
      }
    });
    // a model that came with a power, duty or temperature but no cable keeps them: they are used for the unun's heating
  }
  function chokeRows(model, lines, freqText) {
    const seen = new Set(), num = x => (/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(x) ? +x : NaN);
    const fz = (R, X) => +R.toFixed(3) + (X < 0 ? ' − j' : ' + j') + +Math.abs(X).toFixed(3) + ' ohm';
    // the header as written (the number parseFloat read) and half a unit of its last digit: 0.0005 MHz for '1.837'
    const hm = /^\s*[-+]?(\d*)(?:\.(\d*))?(?:e([-+]?\d+))?/i.exec(String(freqText || '')), hdr = hm && (hm[1] || hm[2]) ? hm[0].trim() : '';
    const half = hdr ? 0.5 * Math.pow(10, (hm[3] ? +hm[3] : 0) - (hm[2] ? hm[2].length : 0)) : 0;
    lines.forEach(v => {
      const tag = String(v[0] === undefined ? '' : v[0]).trim(), n = /^\d+$/.test(tag) ? +tag : NaN, d = model.loads[n - 1];
      if (!(n >= 1) || !d) throw new Error('The .maa file has a ferrite choke (Sommerwire CHOKE) for load ' + tag + ', but it has ' + model.loads.length + (model.loads.length === 1 ? ' load.' : ' loads.'));
      const who = 'Load ' + n + ' (' + d.pos + ')';
      if (seen.has(n)) throw new Error(who + ': the .maa file has more than one ferrite choke line (Sommerwire CHOKE) for it.');
      seen.add(n);
      if (v.length !== 6) throw new Error(who + ': its Sommerwire CHOKE line must have six fields (load, core, material, cores stacked, turns, Cs pF); it has ' + v.length + '.');
      if (d.type === 3) throw new Error(who + ' has both a measured Z(f) table (Sommerwire ZF) and a ferrite choke (Sommerwire CHOKE); a load is one or the other.');
      if (d.type !== 1) throw new Error(who + ': a ferrite choke is written as an R + jX row, but this row is a coil or capacitor (type ' + d.type + ').');
      const ch = { core: v[1], mix: v[2], stack: num(v[3]), N: num(v[4]), Cs: num(v[5]) };
      checkChoke(ch, who);
      const fd = +model.freq || 14, z = chokeZ(ch, fd * 1e6), tol = Math.hypot(z[0], z[1]) * 1e-3 + 2e-3, spread = [0, 0];
      // how far R and X move over the frequencies the header rounds from: both ends and seven points between on each side
      if (half > 0) for (let s = -8; s <= 8; s++) if (s) { const y = chokeZ(ch, (fd + s * half / 8) * 1e6); spread[0] = Math.max(spread[0], Math.abs(y[0] - z[0])); spread[1] = Math.max(spread[1], Math.abs(y[1] - z[1])); }
      if (!(Math.abs(d.R - z[0]) <= tol + spread[0] && Math.abs(d.X - z[1]) <= tol + spread[1])) throw new Error(who + ': its Sommerwire CHOKE line does not match the R + jX the file gives this load (the choke is ' + fz(z[0], z[1]) + ' at ' + fd + ' MHz' +
        (half > 0 ? ', and its R and X move by up to ' + +spread[0].toFixed(3) + ' and ' + +spread[1].toFixed(3) + ' ohm from ' + +(fd - half).toPrecision(12) + ' to ' + +(fd + half).toPrecision(12) + ' MHz, the frequencies the header ' + hdr + ' rounds from' : '') +
        '; the row says ' + fz(d.R, d.X) + '). The load was changed in another program, or the line belongs to another load: remove the line to keep the fixed R + jX.');
      Object.assign(d, { type: 4, R: 0, X: 0 }, ch);
    });
  }

  // [feed-network lane] What an .maa file gives MMANA in place of a measured Z(f) table, which MMANA does not have: the
  // table's value at the design frequency, or its nearest end row when the design frequency is outside it (a table
  // that cannot be used gives 0 + j0). The table itself is in 'Sommerwire ZF' comment lines, which only Sommerwire reads.
  function zfFallback(d, f) {
    const short = z => z.map(v => +v.toPrecision(9));
    try { return short(measuredZ(d, f, 0)); } catch (e) { /* outside the table, or no usable table */ }
    try { const n = checkZf(d.zf, ''), end = d.zf[f < d.zf[0][0] ? 0 : n - 1]; return short([end[1], end[2]]); } catch (e) { return [0, 0]; }
  }
  // [system lane] the R + jX row MMANA and older readers get for a ferrite choke: its impedance at the design frequency,
  // rounded as upstream writes it; 0 + j0 for a choke that cannot be used (it is refused again when the file is opened)
  function chokeFallback(d, f) {
    try { checkChoke(d, ''); } catch (e) { return [0, 0]; }
    const z = chokeZ(d, (f || 14) * 1e6); return [+z[0].toFixed(3), +z[1].toFixed(3)];
  }
  function toMAA(model) {
    const L = [];
    const f = x => (typeof x === 'number' ? (+x.toFixed(6)).toString() : String(x));
    L.push(model.name || 'Untitled', '*', (+model.freq).toFixed(3), '***Wires***', String(model.wires.length));
    model.wires.forEach(w => L.push([w.x1, w.y1, w.z1, w.x2, w.y2, w.z2].map(f).join(',\t') + ',\t' + (+w.r).toExponential(3) + ',\t' + (w.seg | 0)));
    L.push('*** Source ***', model.sources.length + ',\t1');
    model.sources.forEach(s => L.push(s.pos + ',\t' + (+s.phase).toFixed(1) + ',\t' + (+s.mag).toFixed(1)));
    L.push('*** Load ***', model.loads.length + ',\t1');
    model.loads.forEach(d => L.push(
      d.type === 3 ? d.pos + ',\t1,\t' + zfFallback(d, +model.freq).join(',\t') :   // [feed-network lane] MMANA has no measured table: a fixed R + jX stands in
      d.type === 4 ? d.pos + ',\t1,\t' + chokeFallback(d, +model.freq).join(',\t') :   // [system lane] a choke: its R + jX at the design frequency, as upstream writes it
      d.type === 1 ? d.pos + ',\t1,\t' + d.R + ',\t' + d.X : d.pos + ',\t' + (d.type === 2 ? 2 : 0) + ',\t' + d.L + ',\t' + d.C + ',\t' + (d.Q || 0)));
    L.push('*** Segmentation ***', [model.seg.dm1, model.seg.dm2, model.seg.sc, model.seg.ec].join(',\t'));
    // MMANA gets its nearest material (steel as iron, brass as copper); Sommerwire's own is named in a separate line
    const mat = model.material | 0;
    L.push('*** G/H/M/R/AzEl/X ***', [model.ground.type, (+model.ground.height).toFixed(2), [0, 1, 2, 3, 3, 3, 1][mat] ?? 0, (+model.z0).toFixed(1), 120, 60, 0.0].join(',\t'));
    const tl = (model.tls || []).map(t => 'Sommerwire TL: ' + [t.p1, t.p2, +t.z0 || 50, +t.vf || 1, +t.len > 0 ? +t.len : 0, t.rev ? 1 : 0].concat(+t.loss > 0 ? [+t.loss, +t.lossF > 0 ? +t.lossF : 0] : []).join(', '));
    const ext = [];
    if (mat > 3) ext.push('Sommerwire MAT: ' + mat);
    model.sources.forEach((s, i) => { if (+s.ratio > 0 && +s.ratio !== 1) ext.push('Sommerwire SRC: ' + (i + 1) + ', ' + +s.ratio); });
    model.loads.forEach((d, i) => { if (d.type !== 1 && d.type !== 4 && (+d.Qc > 0 || +d.Cp > 0)) ext.push('Sommerwire LOAD: ' + (i + 1) + ', ' + (+d.Qc || 0) + ', ' + (+d.Cp || 0)); });
    // [feed-network lane] measured Z(f) tables, one row per line, and the description of their reference plane
    model.loads.forEach((d, i) => {
      if (d.type !== 3) return;
      const rows = Array.isArray(d.zf) ? d.zf.filter(Array.isArray) : [];
      if (!rows.length) ext.push('Sommerwire ZF: ' + (i + 1));
      rows.forEach(p => ext.push('Sommerwire ZF: ' + (i + 1) + ', ' + p.join(', ')));
      const plane = String(d.plane == null ? '' : d.plane).replace(/\s*[\r\n]+\s*/g, ' ').trim();
      if (plane) ext.push('Sommerwire ZFPLANE: ' + (i + 1) + ', ' + plane);
    });
    const bm = model.boom; if (bm && +bm.d > 0 && (bm.mount === 'bonded' || bm.mount === 'insulated')) ext.push('Sommerwire BOOM: ' + [+bm.d, bm.mount, bm.axis || 'x'].join(', '));
    // [system lane] each ferrite choke on its own line, as written (never repaired; an unusable one gets a 0 + j0 row)
    model.loads.forEach((d, i) => { if (d.type === 4) ext.push('Sommerwire CHOKE: ' + [i + 1, d.core, d.mix, +d.stack, +d.N, +d.Cs].join(', ')); });
    // [system lane] the radio side, in upstream's order and format (an unset field is written as upstream writes it)
    const xm = model.xfmr; if (xm && xm.topo) ext.push('Sommerwire XFMR: ' + [xm.topo, xm.core, xm.mix, +xm.stack || 1, +xm.Np || 0, +xm.Ns || 0, +xm.N || 0, +xm.lleak || 0, +xm.cs || 0, String(xm.ccomp).trim().toLowerCase() === 'auto' ? 'auto' : +xm.ccomp || 0, +xm.wire || 1, +xm.z0 || 50, +xm.vf || 0.7, +xm.lineLoss || 0, +xm.len || 0].join(', ') + ', ' + String(xm.id || '').replace(/,/g, ';'));
    const tu = model.tuner; if (tu && tu.type) ext.push('Sommerwire TUNER: ' + [tu.type, tu.at === 'antenna' ? 'antenna' : 'radio', +tu.qL || 0, +tu.qC || 0, +tu.cmax || 0, +tu.lmax || 0].join(', '));
    // the transmit power as given (0 W too) goes in the FEED line, which upstream writes only for a feed line; without one
    // it is a third field of the DUTY line (upstream reads the first two), so a model without coax keeps its power as well
    const fd = model.feed, fl = feedOf(model), pwSet = !!fd && fd.pw !== undefined && fd.pw !== null && fd.pw !== '' && Number.isFinite(+fd.pw);
    const duty = fd && +fd.duty > 0 ? +fd.duty : 1, amb = fd && Number.isFinite(+fd.amb) && fd.amb !== '' && fd.amb != null ? +fd.amb : 50;
    if (fd && (duty !== 1 || amb !== 50 || (!fl && pwSet))) ext.push('Sommerwire DUTY: ' + [duty, amb].concat(!fl && pwSet ? [+fd.pw] : []).join(', '));
    if (fl) ext.push('Sommerwire FEED: ' + [fl.id, fl.len, fl.z0, fl.vf, fl.k1, fl.k2, fd.custom ? 'custom' : 'lib', pwSet ? +fd.pw : 100].join(', '));
    const ins = model.ins; if (ins && +ins.t > 0) ext.push('Sommerwire INS: ' + [+ins.t, +ins.er || 1, +ins.tand || 0].join(', ') + (ins.wires && String(ins.wires).trim() ? ', ' + String(ins.wires).trim() : ''));
    if (model.junctions === 'explicit') ext.push('Sommerwire JUNCTIONS: explicit');   // junction opt-in (topology.js): written only when chosen
    const ho = (model.objects || []).filter(o => o.type === 'house').map(o => 'Sommerwire HOUSE: ' + [o.x, o.y, o.len, o.wid, o.eave, o.ridge, o.rot, o.roof, o.grid, o.gutters || 'none', +o.pipes || 0, +o.rEarth || 0].map(v => (typeof v === 'number' ? +(+v).toFixed(4) : v)).join(', '));
    L.push('### Comment ###', [model.comment || ''].concat(tl, ho, ext).filter(x => x !== '').join('\r\n'));
    return L.join('\r\n') + '\r\n';
  }

  /* ---------- optimizer variables ----------
   * var = { type: 'len-c'|'len-b'|'pos'|'end'|'load', idx, axis:'x'|'y'|'z', end:'b'|'e', field:'L'|'C'|'R'|'X', min, max }
   * len-c: wire length, centre fixed · len-b: wire length, begin fixed · pos: wire centre coordinate
   * end: one end point coordinate · load: a load value. Moved points drag every wire end that touches them.
   */
  const AX = { x: 0, y: 1, z: 2 };
  const wirePts = w => [[w.x1, w.y1, w.z1], [w.x2, w.y2, w.z2]];
  function setPt(w, k, p) { if (k === 0) { w.x1 = p[0]; w.y1 = p[1]; w.z1 = p[2]; } else { w.x2 = p[0]; w.y2 = p[1]; w.z2 = p[2]; } }
  function movePoint(m, old, np) {
    const t = 1e-6;
    m.wires.forEach(w => wirePts(w).forEach((p, k) => {
      if (Math.abs(p[0] - old[0]) < t && Math.abs(p[1] - old[1]) < t && Math.abs(p[2] - old[2]) < t) setPt(w, k, np);
    }));
  }
  function varValue(m, v) {
    if (v.type === 'load') { const l = m.loads[v.idx]; return l ? +l[v.field] || 0 : NaN; }
    const w = m.wires[v.idx]; if (!w) return NaN;
    const [A, B] = wirePts(w);
    if (v.type === 'len-c' || v.type === 'len-b') return len(sub(B, A));
    if (v.type === 'pos') return (A[AX[v.axis]] + B[AX[v.axis]]) / 2;
    if (v.type === 'end') return (v.end === 'b' ? A : B)[AX[v.axis]];
    return NaN;
  }
  function applyVar(m, v, val) {
    if (v.type === 'load') { if (m.loads[v.idx]) m.loads[v.idx][v.field] = val; return; }
    const w = m.wires[v.idx]; if (!w) return;
    const [A, B] = wirePts(w);
    const L = len(sub(B, A)); const u = L > 0 ? scl(sub(B, A), 1 / L) : [0, 0, 0];
    if (v.type === 'len-c') {
      const c = scl(add(A, B), 0.5);
      movePoint(m, A, sub(c, scl(u, val / 2))); movePoint(m, B, add(c, scl(u, val / 2)));
    } else if (v.type === 'len-b') {
      movePoint(m, B, add(A, scl(u, val)));
    } else if (v.type === 'pos') {
      const k = AX[v.axis], d = val - (A[k] + B[k]) / 2;
      const nA = A.slice(), nB = B.slice(); nA[k] += d; nB[k] += d;
      movePoint(m, A, nA); movePoint(m, B, nB);
    } else if (v.type === 'end') {
      const P = v.end === 'b' ? A : B, nP = P.slice(); nP[AX[v.axis]] = val;
      movePoint(m, P, nP);
    }
  }
  function applyVars(model, vars, vals) {
    const m = JSON.parse(JSON.stringify(model));
    vars.forEach((v, i) => applyVar(m, v, vals[i]));
    return m;
  }

  /* goals = { swr:{w,target}, jx:{w}, gain:{w}, fb:{w,cap}, el:{w,target} } — cost is minimised */
  function evalGoals(model, freqs, goals) {
    const needPat = goals.gain.w > 0 || goals.fb.w > 0 || goals.el.w > 0;
    const z0 = +model.z0 || 50;
    let cost = 0; const per = [];
    for (const f of freqs) {
      let r;
      if (needPat) { const a = analyze(model, f); r = { f, R: a.R, X: a.X, swr: a.swr, gain: a.gain, fb: a.fb, el: a.el, approx: a.approx }; }
      else {
        // the feed point Calculate shows (the input of a real unun or balun when there is one), as analyze() gives it
        const res = solve(model, f), fp = feedpoint(res, model);
        r = { f, R: fp.R, X: fp.X, swr: fp.swr, gain: NaN, fb: NaN, el: NaN, approx: !!res.mirrorMix };
      }
      let c = 0;
      if (goals.swr.w) c += goals.swr.w * Math.max(0, Math.min(r.swr, 50) - goals.swr.target);
      if (goals.jx.w) c += goals.jx.w * Math.abs(r.X) / z0;
      if (goals.gain.w) c -= goals.gain.w * r.gain / 3;
      if (goals.fb.w) c -= goals.fb.w * Math.min(r.fb, goals.fb.cap) / 10;
      if (goals.el.w) c += goals.el.w * Math.abs(r.el - goals.el.target) / 5;
      cost += c; per.push(r);
    }
    return { cost: cost / freqs.length, per, approx: per.some(r => r.approx) };
  }

  /* Bounded Nelder–Mead on variables scaled to [0,1], restarted with smaller steps. step() runs one evaluation. */
  function makeOptimizer(model, vars, goals, freqs, maxEval) {
    checkGroundGeometry(model);
    const n = vars.length;
    const lo = vars.map(v => +v.min), hi = vars.map(v => +v.max);
    const clamp = t => Math.min(1, Math.max(0, t));
    const toVals = x => x.map((t, i) => lo[i] + (hi[i] - lo[i]) * clamp(t));
    const x0 = vars.map((v, i) => clamp((varValue(model, v) - lo[i]) / ((hi[i] - lo[i]) || 1)));
    const st = { evals: 0, best: null, start: null, history: [], done: false };
    function f(x) {
      st.evals++;
      const vals = toVals(x);
      let r;
      try { r = evalGoals(applyVars(model, vars, vals), freqs, goals); if (!Number.isFinite(r.cost)) r.cost = 1e6; }
      catch (e) {
        if (!st.start) throw e;
        r = { cost: 1e6, per: [] };
      }
      let pen = x.reduce((s, t) => s + (t < 0 ? -t : t > 1 ? t - 1 : 0), 0) * 10;
      // A trial that makes a wire touch the ground switches the whole model to the perfect mirror (approximate
      // impedance, and over real ground an approximate, often too high gain). That is a change of model, not an
      // improvement, so when the start was a proper solve such trials are ruled out.
      if (st.start && !st.start.approx && r.approx) { pen += 1000; st.switched = (st.switched || 0) + 1; }
      const c = r.cost + pen;
      if (!st.start) st.start = { cost: c, vals, per: r.per, approx: !!r.approx };
      if (!st.best || c < st.best.cost) st.best = { cost: c, vals, per: r.per, x: x.map(clamp) };
      st.history.push(st.best.cost);
      return c;
    }
    function* nm(xs, step) {
      let S = [xs.slice()];
      for (let i = 0; i < n; i++) { const p = xs.slice(); p[i] += p[i] + step <= 1 ? step : -step; S.push(p); }
      let F = [];
      for (const p of S) { F.push(f(p)); yield; }
      while (st.evals < maxEval) {
        const idx = F.map((v, i) => i).sort((a, b) => F[a] - F[b]);
        S = idx.map(i => S[i]); F = idx.map(i => F[i]);
        let spread = 0;
        for (let i = 1; i <= n; i++) for (let j = 0; j < n; j++) spread = Math.max(spread, Math.abs(S[i][j] - S[0][j]));
        if (spread < 2e-4 || F[n] - F[0] < 1e-10) return;
        const c = new Array(n).fill(0);
        for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += S[i][j] / n;
        const W = S[n];
        const xr = c.map((v, j) => v + (v - W[j])); const fr = f(xr); yield;
        if (fr < F[0]) {
          const xe = c.map((v, j) => v + 2 * (v - W[j])); const fe = f(xe); yield;
          if (fe < fr) { S[n] = xe; F[n] = fe; } else { S[n] = xr; F[n] = fr; }
        } else if (fr < F[n - 1]) { S[n] = xr; F[n] = fr; }
        else {
          const outside = fr < F[n];
          const xc = outside ? c.map((v, j) => v + 0.5 * (xr[j] - v)) : c.map((v, j) => v + 0.5 * (W[j] - v));
          const fc = f(xc); yield;
          if (fc < (outside ? fr : F[n])) { S[n] = xc; F[n] = fc; }
          else {
            for (let i = 1; i <= n; i++) { S[i] = S[i].map((v, j) => S[0][j] + 0.5 * (v - S[0][j])); F[i] = f(S[i]); yield; }
          }
        }
      }
    }
    function* run() {
      let x = x0, step = 0.15;
      for (let round = 0; round < 4 && st.evals < maxEval; round++) { yield* nm(x, step); x = st.best.x; step *= 0.35; }
    }
    const gen = run();
    st.step = () => { if (st.done) return true; const r = gen.next(); if (r.done || st.evals >= maxEval) st.done = true; return st.done; };
    return st;
  }

  function portPoint(mesh, spec) {
    const loc = locate(mesh, spec); if (!loc) return null;
    const sg = mesh.segs[loc.seg]; return loc.half % 2 ? sg.p1 : sg.p0;
  }

  /* ---------- geometry summary: what the modelled wires measure, from the numeric model that is solved ----------
   * Nothing here is electrical and no role (radiator, return, element) is inferred. opts.userWires: how many of
   * model.wires are the user's (the page appends house wires after them); only those are listed and totalled.
   * - wires: each wire's straight 3D length (m) with its ID; total: their sum; longest / shortest only when unique.
   * - ports: every distinct source position and line end, placed where the solver puts the gap (portPoint on the mesh
   *   built for f; z includes the ground height offset, so over ground it is a height).
   * - sides: for a port inside a wire (wNc), the length along the wires on each side of the gap to a free wire end, only
   *   when both sides run through unbranched wires (exactly two wire ends at every junction) and neither touches the
   *   ground or closes a loop; otherwise noSides says why. A port at a wire end (wNb, wNe) gets no sides: where two wires
   *   meet, either may be a modelled feedline exterior, and the model does not say which.
   * - lines: each line entry's physical length: its Length, or for an empty Length the straight distance between its
   *   ports, which is what the solver uses; omitted when the solver leaves it out.
   * - layout: only when ports lie on two or more separate wire groups; spacing between port pairs a line joins, then
   *   consecutive sources not joined by a line, in plan (x, y) and in 3D. Disjoint wires without a port are not used. */
  function geometrySummary(model, f, opts) {
    const all = model.wires || [], n = Math.max(0, Math.min(all.length, opts && opts.userWires != null ? opts.userWires : all.length));
    const g = model.ground || {}, hasGround = g.type > 0, H = hasGround ? (+g.height || 0) : 0;
    const ends = all.map(w => [[w.x1, w.y1, w.z1 + H], [w.x2, w.y2, w.z2 + H]]);
    const wires = all.slice(0, n).map((w, i) => ({ id: 'w' + (i + 1), len: len(sub(ends[i][1], ends[i][0])) }));
    const total = wires.reduce((a, w) => a + w.len, 0);
    const TIE = 1e-6;
    const pick = sign => {
      if (wires.length < 2) return null;
      const s = wires.slice().sort((a, b) => sign * (b.len - a.len));
      return Math.abs(s[0].len - s[1].len) > TIE ? { id: s[0].id, len: s[0].len } : null;
    };
    let mesh = null; try { mesh = buildMesh(model, f); } catch (e) { mesh = null; }
    const at = spec => { if (!mesh) return null; const p = portPoint(mesh, spec); return p ? p.slice() : null; };
    // topology over all wires (a house touching a wire is a branch), nodes keyed like the mesh
    const tol = 1e-5, key = p => Math.round(p[0] / tol) + ',' + Math.round(p[1] / tol) + ',' + Math.round(p[2] / tol);
    const nodes = new Map(), node = p => { const k = key(p); if (!nodes.has(k)) nodes.set(k, { p, inc: [] }); return k; };
    const edge = all.map((w, i) => { const L = len(sub(ends[i][1], ends[i][0])); if (!(L > 0)) return null; const a = node(ends[i][0]), b = node(ends[i][1]); nodes.get(a).inc.push(i); nodes.get(b).inc.push(i); return { a, b, L }; });
    const onGround = k => hasGround && Math.abs(nodes.get(k).p[2]) < GROUND_CONTACT_TOL;
    const wid = i => 'w' + (i + 1);
    // walk on from node k, reached along wire prev, to a free wire end; used: wires already on either side
    function walk(k, prev, used, list) {
      let L = 0;
      for (;;) {
        if (onGround(k)) return { why: 'a side reaches the ground at the end of ' + wid(prev), short: 'a side reaches the ground' };
        const inc = nodes.get(k).inc;
        if (inc.length === 1) return { len: L };
        if (inc.length > 2) return { why: 'the wire branches at the end of ' + wid(prev) + ' (' + inc.length + ' wires meet)', short: 'the wire branches' };
        const nx = inc[0] === prev ? inc[1] : inc[0];
        if (used.has(nx)) return { why: 'the wires form a closed loop', short: 'closed loop' };
        if (nx >= n) return { why: 'a side joins a house wire', short: 'joins a house wire' };
        used.add(nx); list.push(wid(nx)); L += edge[nx].L; prev = nx;
        k = edge[nx].a === k ? edge[nx].b : edge[nx].a;
      }
    }
    function sidesOf(spec, pt) {
      const p = parsePos(spec);
      if (!p || p.wire >= n || !edge[p.wire] || !pt) return { why: 'the feed point ' + spec + ' is not on a wire of the model', short: 'not on a wire' };
      const i = p.wire, e = edge[i];
      let S;
      if (p.where === 'c') {
        S = [{ len: len(sub(pt, ends[i][0])), from: e.a, prev: i, list: [wid(i)] }, { len: len(sub(ends[i][1], pt)), from: e.b, prev: i, list: [wid(i)] }];
      } else {
        const k = p.where === 'b' ? e.a : e.b, inc = nodes.get(k).inc;
        if (onGround(k)) return { why: 'the feed point ' + spec + ' is on the ground', short: 'feed point on the ground' };
        if (inc.length === 1) return { why: 'the feed point ' + spec + ' is at a free wire end', short: 'feed point at a free wire end' };
        if (inc.length > 2) return { why: inc.length + ' wires meet at the feed point ' + spec + ' (' + inc.map(wid).join(', ') + ')', short: 'three or more wires meet at the feed point' };
        // two wires meeting at their ends: one may be a modelled feedline exterior; the model does not say which
        return { why: 'the feed point ' + spec + ' is where ' + inc.map(wid).join(' and ') + ' meet at their ends; side lengths are given only for a feed point inside a wire', short: 'feed point where two wires meet at their ends' };
      }
      const used = new Set(S.map(s => s.prev)), out = [];
      for (const s of S) {
        const r = walk(s.from, s.prev, used, s.list);
        if (r.why) return r;
        out.push({ len: s.len + r.len, wires: s.list });
      }
      return { a: out[0], b: out[1] };
    }
    // ports: distinct source positions and line ends, in model order
    const ports = [], byKey = new Map();
    const portOf = (spec, role) => {
      const p = parsePos(spec), k = p ? 'w' + (p.wire + 1) + p.where : String(spec);
      if (!byKey.has(k)) {
        const pt = p && p.wire < all.length ? at(spec) : null;
        byKey.set(k, ports.length);
        ports.push({ spec: k, roles: [], pt, height: pt && hasGround ? pt[2] : null, wire: p ? p.wire : -1 });
      }
      const o = ports[byKey.get(k)]; o.roles.push(role); return o;
    };
    const srcs = model.sources || [], tls = model.tls || [];
    srcs.forEach((s, i) => { const o = portOf(s.pos, 'source ' + (i + 1)); if (srcs.length > 1 && o.phase === undefined) o.phase = +s.phase || 0; });
    const lines = tls.map((t, i) => {
      const a = portOf(t.p1, 'TL' + (i + 1) + ' end 1'), b = portOf(t.p2, 'TL' + (i + 1) + ' end 2');
      const omitted = !a.pt || !b.pt || a.spec === b.spec || len(sub(a.pt, b.pt)) === 0 && !(+t.len > 0);
      const given = +t.len > 0;
      return { id: 'TL' + (i + 1), p1: a.spec, p2: b.spec, given, omitted, len: omitted ? null : given ? +t.len : len(sub(a.pt, b.pt)) };
    });
    const sides = [], noSides = [];
    for (const p of ports) { const r = sidesOf(p.spec, p.pt); if (r.why) noSides.push({ port: p.spec, why: r.why, short: r.short }); else sides.push({ port: p.spec, a: r.a, b: r.b }); }
    // wire groups (connected through shared ends) of the placed ports
    const group = new Map(); let gi = 0;
    for (const [k] of nodes) {
      if (group.has(k)) continue;
      const stack = [k]; group.set(k, gi);
      while (stack.length) { const c = stack.pop(); for (const i of nodes.get(c).inc) for (const o of [edge[i].a, edge[i].b]) if (!group.has(o)) { group.set(o, gi); stack.push(o); } }
      gi++;
    }
    const groupOf = p => (p.wire >= 0 && edge[p.wire] ? group.get(edge[p.wire].a) : null);
    const used = new Set(ports.filter(p => p.pt).map(groupOf).filter(x => x != null));
    let layout = null;
    if (used.size >= 2) {
      const P = s => ports[byKey.get(s)], spacing = [], seen = new Set();
      const add = (a, b, via) => {
        const pa = P(a), pb = P(b), k = [a, b].sort().join('|');
        if (!pa || !pb || !pa.pt || !pb.pt || a === b || seen.has(k)) return; seen.add(k);
        spacing.push({ a, b, via, plan: Math.hypot(pb.pt[0] - pa.pt[0], pb.pt[1] - pa.pt[1]), d3: len(sub(pb.pt, pa.pt)) });
      };
      lines.forEach(l => add(l.p1, l.p2, l.id));
      for (let i = 1; i < srcs.length; i++) {
        const a = ports.find(p => p.roles.includes('source ' + i)), b = ports.find(p => p.roles.includes('source ' + (i + 1)));
        if (a && b) add(a.spec, b.spec, 'sources ' + i + '–' + (i + 1));
      }
      layout = { groups: used.size, spacing };
    }
    return { basis: 'solved', ground: hasGround, wires, count: wires.length, total, houseWires: all.length - n, longest: pick(1), shortest: pick(-1),
      ports: ports.map(p => { const o = { spec: p.spec, roles: p.roles, pt: p.pt, height: p.height }; if (p.phase !== undefined) o.phase = p.phase; return o; }),
      sides, noSides, lines, layout };
  }

  /* ---------- [power] energy accounting: MM.power ----------
   * Reads a finished solve; it changes no result and adds no warning. Kept apart from the solver and from any mesh or
   * convergence diagnostics: the only link to solve() is the result field powerTerms (the [power hook] lines there).
   *
   * For the solved currents the account is exact algebra, not an estimate. With Z I = V and
   * Z = Z_field + Z_wire + Z_insulation + Z_loads, and the lines as a network across their ports:
   *   accepted = sum over the sources of 1/2 Re(V I*)
   *            = loads + conductor + insulation + lines + field,
   *   load       1/2 Re(Z_load) |I|^2 with the current through its gap,
   *   conductor  1/2 sum over the half segments of Rs/(2 pi a) * length * |I|^2 (skin effect),
   *   insulation 1/2 sum over the insulated half segments of the loss part of the sheath impedance * |I|^2,
   *   line       1/2 Re(V^H Y_line V) with the voltages at its two ends (exactly zero without loss),
   *   field      what is left: the power the currents hand to the field.
   * The far field is a second, independent path: radiated = the radiation intensity integrated over the sky (the whole
   * sphere in free space). field - radiated is the remainder, and what it means depends on the model:
   *   'unresolved'         free space or perfect ground: nothing can absorb it, so it is numerical error;
   *   'ground+unresolved'  real ground with consistent currents: absorbed by the soil, plus numerical error. The two
   *                        are not separated: ground loss is never computed on its own (ground.power is null);
   *   'inconsistent'       currents over a perfect mirror with a real-ground pattern (res.mirrorMix): not an energy
   *                        balance at all. The radiated figure is then the raw pattern, without the cap of analyze().
   * Nothing is clamped: a negative term stays negative and is flagged. Powers are in watts for the source voltages as
   * entered (peak volts); a share is the power over the total accepted power, and null when that total is not
   * positive (flag 'non-passive'), because then no split means anything. With several sources the power at one source
   * is signed: a source can take power from the others, and only the total decides passivity. Where the far field
   * does not confirm that total, the split between the sources is said to be unreliable (sources.why) instead.
   * What the model does not hold is null with a reason (why): ground loss, the loss of a real feed transformer (the
   * ratio is an ideal transformer), a load that is not on a wire. A load on a free wire end carries no current. */
  const power = (() => {
    const LIST = 32;      // entries listed per kind (sources, loads, lines, wires); the totals always cover all of them
    const CLOSE = 0.01;   // a remainder beyond 1 % of the accepted power is flagged where nothing can absorb it
    const i2 = (res, h) => res.halfRe[h] * res.halfRe[h] + res.halfIm[h] * res.halfIm[h];
    const terms = res => { if (!res || !res.powerTerms) throw new Error('Power: this result does not come from solve()'); return res.powerTerms; };
    // the `max` largest entries by |power|, in model order
    function bound(items, max) {
      if (items.length <= max) return { items, omitted: 0 };
      const keep = new Set(items.map((it, i) => [Math.abs(it.power) || 0, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, max).map(x => x[1]));
      return { items: items.filter((_, i) => keep.has(i)), omitted: items.length - max };
    }
    const some = (list, n = 6) => list.slice(0, n).join(', ') + (list.length > n ? ' and ' + (list.length - n) + ' more' : '');

    /* Far-field power in watts: the radiation intensity integrated over the sky, on the grid of patternSummary
     * (1 x 4 degrees unless opts.de / opts.da say otherwise) with the elevation weights of bandStats, so for a passive
     * result power / accepted equals patternSummary().skyPower. It works on the raw pattern (a cap applied for mirror
     * currents is taken out again) and does not depend on the sign of the input power. v and h are the theta and phi
     * parts. opts.pat: a pattern already made for this solve. */
    function radiated(res, model, opts) {
      const o = opts || {}, hasGround = ((model.ground || {}).type | 0) > 0, de = o.de || 1, da = o.da || 4;
      const e0 = hasGround ? 0 : -90, nE = Math.round((90 - e0) / de) + 1, nA = Math.round(360 / da);
      if (!(de > 0 && da > 0) || Math.abs((nE - 1) * de - (90 - e0)) > 1e-9 || Math.abs(nA * da - 360) > 1e-9) throw new Error('Power: the steps must divide 90 and 360 degrees');
      const domain = hasGround ? 'sky' : 'sphere';
      if (!Number.isFinite(res.Pin) || res.Pin === 0) return { power: null, v: null, h: null, domain, de, da, why: 'the accepted power is zero, so the pattern has no scale' };
      const pat = o.pat || makePattern(res, model), hR = de * RAD;
      let v = 0, h = 0;
      for (let i = 0; i < nE; i++) {
        const el = e0 + i * de, e = el * RAD, c = Math.cos(e);
        const w = ((i > 0 ? c - Math.cos(e - hR) : 0) + (i < nE - 1 ? c - Math.cos(e + hR) : 0)) / hR + (i === 0 ? -Math.sin(e) : 0) + (i === nE - 1 ? Math.sin(e) : 0);
        let rv = 0, rh = 0;
        for (let j = 0; j < nA; j++) { const G = pat.gain(el, j * da); rv += G.v; rh += G.h; }
        v += w * rv; h += w * rh;
      }
      // gain = 4 pi U / Pin * scale, so the integral of U is Pin / (4 pi scale) times the integral of the gain
      const q = res.Pin / (4 * Math.PI) / pat.scale * da * RAD; v *= q; h *= q;
      if (!Number.isFinite(v + h)) return { power: null, v: null, h: null, domain, de, da, why: 'the pattern is not finite' };
      return { power: v + h, v, h, domain, de, da };
    }

    /* The account of one solve. model: the numeric model that was solved. opts:
     *   sky    radiated / accepted already integrated over the sky, as patternSummary().skyPower (no second integration);
     *   pat    the pattern of this solve: its cap is taken out of `sky`, and without `sky` it is integrated here;
     *   scale  the cap alone, when `sky` is given without `pat` (1 when the pattern was not capped);
     *   max    entries listed per kind (default LIST).
     * Without sky and pat the radiated power and the remainder are null (flag 'not-integrated'). */
    function budget(res, model, opts) {
      const o = opts || {}, t = terms(res), Pin = res.Pin, max = o.max > 0 ? Math.floor(o.max) : LIST;
      const passive = Pin > 0, share = p => (passive && p != null ? p / Pin : null), term = p => ({ power: p, share: share(p) });
      const flags = [], notes = [];
      const g = model.ground || {}, gt = g.type | 0, kind = res.mirrorMix ? 'inconsistent' : gt === 2 ? 'ground+unresolved' : 'unresolved';

      // sources: signed
      const srcItems = res.sources.map(s => ({ pos: s.spec, power: s.P, share: share(s.P) }));
      // loads, in the order of model.loads
      const placed = new Map(t.loads.map(l => [l.index, l]));
      let pLoads = 0, pChokes = 0; const idle = [], gone = [];
      const loadItems = (model.loads || []).map((ld, i) => {
        const l = placed.get(i), pos = String(ld.pos);
        if (!l) { gone.push(pos); return { index: i, pos, connected: false, power: null, share: null, why: 'not on a wire of the model, so the solver left it out' }; }
        if (!l.on) { idle.push(pos); return { index: i, pos, connected: false, power: 0, share: share(0), why: 'on a free wire end, where no current flows' }; }
        const p = 0.5 * l.zr * i2(res, l.half) + 0; pLoads += p; if (ld.type === 4) pChokes += p;
        // [system lane] a ferrite choke also gives its peak current and impedance, for the voltage across it and its heating
        if (ld.type === 4) return { index: i, pos, connected: true, power: p, share: share(p), choke: { core: ld.core, mix: ld.mix, stack: ld.stack, N: ld.N, Cs: ld.Cs }, amps: Math.sqrt(i2(res, l.half)), ohms: Math.hypot(l.zr, l.zi) };
        return { index: i, pos, connected: true, power: p, share: share(p) };
      });
      // conductor and insulation: the resistances as stamped, with the half-segment currents
      let pSkin = 0, pIns = 0;
      for (let h = 0; h < t.skin.length; h++) { const m2 = i2(res, h); pSkin += t.skin[h] * m2; pIns += t.ins[h] * m2; }
      pSkin *= 0.5; pIns *= 0.5;
      // lines
      let pLines = 0;
      const lineItems = t.lines.map(l => {
        const p = 0.5 * (l.g11 * (l.va[0] * l.va[0] + l.va[1] * l.va[1] + l.vb[0] * l.vb[0] + l.vb[1] * l.vb[1]) + 2 * l.g12 * (l.va[0] * l.vb[0] + l.va[1] * l.vb[1])) + 0;
        pLines += p; return { index: l.index, power: p, share: share(p) };
      });
      const known = pLoads + pSkin + pIns + pLines, field = Pin - known;

      // radiated: the far field, as a ratio handed in or integrated here
      const domain = gt > 0 ? 'sky' : 'sphere';
      let rad = { power: null, share: null, domain, why: 'the far field was not integrated' };
      if (Number.isFinite(o.sky) && Pin !== 0) {
        const scale = o.pat ? o.pat.scale : o.scale > 0 ? o.scale : 1;
        rad = { power: o.sky / scale * Pin, share: null, domain };
      } else if (o.pat) {
        const r = radiated(res, model, { pat: o.pat });
        rad = r.power == null ? { power: null, share: null, domain, why: r.why } : { power: r.power, share: null, domain };
      }
      rad.share = share(rad.power);
      const remP = rad.power == null ? null : field - rad.power;
      const remainder = { power: remP, share: share(remP), kind,
        label: kind === 'unresolved' ? 'Unresolved' : kind === 'ground+unresolved' ? 'Ground and unresolved' : 'Not an energy balance',
        why: remP == null ? rad.why
          : kind === 'unresolved' ? 'Nothing in this model can absorb power outside the listed parts, so this is the difference between the power the solved currents accept and the power found in the far field: numerical error.'
          : kind === 'ground+unresolved' ? 'Accepted power that is neither dissipated in the listed parts nor radiated to the sky: absorbed in the ground, together with any numerical error. The two are not separated.'
          : 'The currents were solved over a perfect mirror while the far field uses real-ground reflection. The two do not conserve energy, so this is neither ground loss nor an error estimate.' };
      const ground = gt === 2
        ? { power: null, share: null, why: kind === 'inconsistent' ? 'Ground loss is not computed: the currents were solved over a perfect mirror, which absorbs nothing.' : 'Ground loss is not computed on its own; it is part of the remainder.' }
        : { power: 0, share: share(0) };

      let doubt = false;
      if (!passive) {
        flags.push('non-passive');
        notes.push('The sources together accept ' + Pin.toExponential(3) + ' W: a system of wires and loads cannot return more than it takes, so this solution is not passive and no shares are given.');
        notes.push('Known causes: wires that run very close together with different segment lengths (give such wires the same number of segments), or a ground approximation stretched too far (see any ground warning).');
      } else {
        const neg = srcItems.filter(s => s.power < 0);
        const over = remainder.share != null && remainder.share < -CLOSE, open = kind === 'unresolved' && remainder.share != null && Math.abs(remainder.share) > CLOSE;
        // a source that takes power is a finding only where the far field confirms the total; where it does not (and the
        // two are a balance at all), the split between the sources is no better than the total
        doubt = kind !== 'inconsistent' && (over || open);
        if (neg.length) { flags.push('source-absorbs'); notes.push('Source ' + some(neg.map(s => s.pos)) + ' takes power out of the system instead of supplying it'
          + (doubt ? ' in this solution, but the far field does not confirm its total (see the next note): the split between the sources is not reliable.'
            : '. With several sources this can be a real condition (the others drive it through the coupling); the total accepted power is positive.')); }
        if (over) { flags.push('over-unity'); notes.push('The far field and the listed losses hold ' + ((1 - remainder.share) * 100).toFixed(1) + ' % of the accepted power, more than the sources supply.'); }
        if (open) { flags.push('unresolved'); notes.push((Math.abs(remainder.share) * 100).toFixed(1) + ' % of the accepted power is not accounted for although nothing in this model can absorb it: the solution is numerically unreliable (segmentation, very close wires).'); }
      }
      if (res.mirrorMix) flags.push('mirror-mix');
      if (rad.power == null) flags.push('not-integrated');
      if (idle.length || gone.length) {
        flags.push('load-unconnected');
        if (idle.length) notes.push('Load at ' + some(idle) + ' sits on a free wire end and carries no current: it has no effect on this result.');
        if (gone.length) notes.push('Load at ' + some(gone) + ' is not on a wire of the model and was left out.');
      }
      const out = { unit: 'W', accepted: Pin, passive, sources: bound(srcItems, max),
        loads: Object.assign(term(pLoads), bound(loadItems, max)), conductor: term(pSkin), insulation: term(pIns), lines: Object.assign(term(pLines), bound(lineItems, max)),
        known: term(known), field: term(field), radiated: rad, remainder, ground };
      // figures per source that are not to be read as a flow of power say so themselves
      if (!passive) out.sources.why = 'The solution is not passive, so the figure at each source is that of the solved equations, not a flow of power.';
      else if (doubt && srcItems.length > 1) out.sources.why = 'The far field does not confirm the total of this result, so the split between the sources is not reliable.';
      if (t.lossless) out.conductor.lossless = true;
      // [system lane] the ferrite chokes among the loads (type 4), only for a model that has them
      if ((model.loads || []).some(l => l && l.type === 4)) out.chokes = term(pChokes);
      const tr = res.sources.filter(s => s.ratio !== 1);
      if (tr.length) out.transformer = { power: null, share: null, why: 'The feed transformer is ideal in this model (an impedance ratio only); the loss of a real transformer is not included.' };
      out.flags = flags; out.notes = notes;
      return out;
    }

    /* Optional diagnostics, never part of budget(): the current at the two ends of each wire and the largest current
     * on it, as amperes for the source voltages as entered, relative to the current of one source (opts.ref, the index
     * into res.sources, default 0), with the phase against that source current in degrees. A current is positive
     * when it flows from the first end of the wire (x1, y1, z1) to the second; at a free end it is zero.
     * opts.userWires: only the first so many wires (the page appends house wires); opts.max: wires listed (default
     * LIST, the largest by peak current, in model order). */
    function branchCurrents(res, model, opts) {
      const o = opts || {}, mesh = res.mesh, all = mesh.wireSegs.length, n = Math.max(0, Math.min(all, o.userWires != null ? o.userWires : all));
      const max = o.max > 0 ? Math.floor(o.max) : LIST, s = res.sources[o.ref | 0] || res.sources[0];
      const d = s.Ir * s.Ir + s.Ii * s.Ii, deg = 180 / Math.PI;
      const at = h => {
        const re = res.halfRe[h], im = res.halfIm[h], amps = Math.hypot(re, im);
        if (!(amps > 0) || !(d > 0)) return { amps, rel: d > 0 ? 0 : null, phase: null };
        const qr = (re * s.Ir + im * s.Ii) / d, qi = (im * s.Ir - re * s.Ii) / d;
        return { amps, rel: Math.hypot(qr, qi), phase: Math.atan2(qi, qr) * deg + 0 };
      };
      const wires = [];
      for (let w = 0; w < n; w++) {
        const list = mesh.wireSegs[w]; if (!list || !list.length) continue;
        let peak = 0; for (const si of list) peak = Math.max(peak, Math.sqrt(i2(res, 2 * si)), Math.sqrt(i2(res, 2 * si + 1)));
        wires.push({ id: 'w' + (w + 1), begin: at(2 * list[0]), end: at(2 * list[list.length - 1] + 1), peak: { amps: peak, rel: d > 0 ? peak / Math.sqrt(d) : null }, power: peak });
      }
      const b = bound(wires, max); b.items.forEach(x => { delete x.power; });
      return { ref: { pos: s.spec, amps: Math.sqrt(d) }, wires: b.items, omitted: b.omitted };
    }
    /* [system lane] Where the power goes from the radio to the sky: the stages of systemChain (reflected at the radio,
     * a tuner, the feed line, the unun or balun) and the antenna's own account (budget), all as shares of the chain's
     * reference power: with a radio described (ref 'available') the power it would deliver into a matched load, else
     * the power into the system (ref 'delivered'); without a chain the antenna's accepted power (ref 'accepted').
     * The antenna's shares are its budget shares times k, the part that reaches its terminals; the remainder keeps the
     * kind and name of the budget (ground and unresolved over real ground, unresolved otherwise), and a feed line is the
     * loss inside it (between its conductors), not the outside of a coax shield, which is a wire of the model if drawn.
     * kind: 'radiated', 'reflected', 'dissipated' or 'remainder'. Shares are null where the budget has none. */
    function system(chain, bud) {
      const k = chain ? chain.k : 1, ok = !!bud && bud.passive, ant = sh => (ok && sh != null ? k * sh : null), rows = [];
      const st = key => (chain ? chain.stages.find(x => x.key === key) : null), tu = chain && chain.tuner, fl = chain && chain.feedline, xf = chain && chain.xfmr;
      const tName = t => (t.type === 'ideal' ? 'Ideal tuner' : t.type === 'T' ? 'T-network tuner' : 'L-network tuner') + (t.at === 'antenna' ? ' at the antenna' : ' at the radio');
      rows.push({ key: 'radiated', kind: 'radiated', label: bud && bud.radiated.domain === 'sky' ? 'Radiated to the sky' : 'Radiated', share: ant(bud && bud.radiated.share) });
      const m = st('mismatch');
      if (m) rows.push({ key: 'reflected', kind: 'reflected', share: m.lost, swr: chain.radio.swr,
        label: tu && tu.bypassed ? 'Reflected at the radio: the tuner cannot match' : tu && tu.type === 'none' ? 'Reflected at the radio (no tuner)' : 'Reflected at the radio' });
      const t = st('tuner'); if (t) rows.push({ key: 'tuner', kind: 'dissipated', share: t.lost, label: tName(tu) });
      const f = st('feedline'); if (f) rows.push({ key: 'feedline', kind: 'dissipated', share: f.lost,
        label: 'Feed line ' + (fl.n > 1 ? '(' + fl.n + ' lines of ' : '(') + fl.len + ' m of ' + fl.cable + '): ' + (fl.coax ? 'inside of the coax' : 'between its conductors') });
      const x = st('xfmr'); if (x) rows.push({ key: 'xfmr', kind: 'dissipated', share: x.lost, label: 'Unun or balun (' + xf.name + ')',
        parts: { core: x.before * xf.core, winding: x.before * xf.cu, line: x.before * xf.line } });
      if (bud) {
        const ch = bud.chokes ? bud.chokes.share : 0;
        if (bud.chokes) rows.push({ key: 'chokes', kind: 'dissipated', label: 'Ferrite chokes on the antenna', share: ant(ch) });
        if (bud.loads.items.length > (bud.chokes ? bud.loads.items.filter(l => l.choke).length : 0) || bud.loads.omitted) rows.push({ key: 'loads', kind: 'dissipated', label: bud.chokes ? 'Other loads' : 'Loads', share: ant(bud.loads.share == null ? null : bud.loads.share - (ch || 0)) });
        rows.push({ key: 'conductor', kind: 'dissipated', label: 'Wires (conductor)', share: ant(bud.conductor.share) });
        if (bud.insulation.power) rows.push({ key: 'insulation', kind: 'dissipated', label: 'Wire insulation', share: ant(bud.insulation.share) });
        if (bud.lines.items.length || bud.lines.omitted) rows.push({ key: 'lines', kind: 'dissipated', label: 'Transmission lines in the model', share: ant(bud.lines.share) });
        rows.push({ key: 'remainder', kind: 'remainder', remainder: bud.remainder.kind, label: bud.remainder.label, share: ant(bud.remainder.share), why: bud.remainder.why });
      }
      const tot = kind => { const r = rows.filter(q => q.kind === kind); return r.some(q => q.share == null) ? null : r.reduce((a, q) => a + q.share, 0); };
      const refl = m ? m.lost : 0;
      return { ref: chain ? chain.ref : 'accepted', k, rows, totals: { accepted: 1 - refl, reflected: refl, dissipated: tot('dissipated'), radiated: tot('radiated'), remainder: tot('remainder') },
        why: chain && chain.ref === 'available' ? 'Shares of the power the radio would deliver into a matched load (' + chain.z0 + ' ohm); into a mismatch it delivers less, and the rest is reflected.'
          : chain ? 'Shares of the power that goes into the feed line or the antenna side: no radio or tuner is described, so no mismatch is taken.' : 'Shares of the power the antenna accepts.' };
    }

    /* [system lane] Heat in the ferrite at a transmit power (upstream's heatSection): the core of the unun or balun and
     * every ferrite choke, as watts in the core (key down and averaged over the duty cycle), its temperature in still air
     * over the ambient, its Curie temperature, its flux, and the transmit power at which it reaches Curie. The power is
     * the chain's reference power (pw W). opts: { pw, duty, amb }. Simulated: small-signal Fair-Rite data, natural
     * convection (N1FD, K1FQL). */
    function heat(chain, bud, model, opts) {
      const o = opts || {}, pw = +o.pw, duty = o.duty > 0 ? +o.duty : 1, amb = Number.isFinite(+o.amb) && o.amb !== null && o.amb !== '' ? +o.amb : 50;
      if (!(pw >= 0)) return null;   // 0 W heats nothing: every core at the air temperature
      const k = chain ? chain.k : 1, f = chain ? chain.f : o.f > 0 ? +o.f : null, rows = [], notes = [];
      const add = (what, extra, Pc, surface, curie, B, frac) => {
        const dT = coreRise(Pc * duty, surface), t = amb + dT, P = coreLimit(surface, curie, amb);
        rows.push(Object.assign({ what, watts: Pc, average: Pc * duty, temp: t, curie, flux: B, limitW: frac > 0 ? P / (frac * duty) : Infinity, status: t >= curie ? 'hot' : t >= curie - 20 ? 'warm' : 'ok' }, extra));
      };
      const xs = chain && chain.stages.find(x => x.key === 'xfmr'), xf = chain && chain.xfmr;
      if (xs && xf) {
        const P = pw * xs.before;
        add('xfmr', { name: xf.name, inputW: P, inputVpeak: xf.V1 * Math.sqrt(P) * Math.SQRT2 }, P * xf.core, xf.surface, xf.curie, xf.B1 * Math.sqrt(P), xs.before * xf.core);
      }
      if (bud && bud.passive && bud.chokes) {
        const w = 2 * Math.PI * (f || 0) * 1e6;
        bud.loads.items.filter(l => l.choke && l.share > 0).forEach(l => {
          const c = l.choke, core = toroid(c.core, c.mix, c.stack), sc = pw * k / bud.accepted, V = l.amps * l.ohms * Math.sqrt(sc);
          add('choke', { pos: l.pos, core: c.core, mix: c.mix, stack: c.stack, N: c.N, ohms: l.ohms, vrms: V / Math.SQRT2 }, pw * k * l.share, core.surface, CURIE[core.mix], w > 0 ? V / (w * c.N * core.Ae) * 1e3 : null, k * l.share);
        });
      }
      const ts = chain && chain.stages.find(x => x.key === 'tuner'), tu = chain && chain.tuner;
      if (ts && tu && tu.parts && tu.parts.length) {
        const P = pw * ts.before;
        notes.push({ what: 'tuner', inputW: P, parts: tu.parts.map(q => ({ k: q.k, name: q.name, value: q.v, arms: q.I1 * Math.sqrt(P), vpeak: q.V1 * Math.sqrt(P) * Math.SQRT2 })) });
      }
      if (!rows.length && !notes.length) return null;
      return { pw, duty, amb, rows, notes, worst: rows.some(x => x.status === 'hot') ? 'hot' : rows.some(x => x.status === 'warm') ? 'warm' : 'ok', flux: rows.some(x => x.flux > 5) };
    }
    return { budget, radiated, branchCurrents, system, heat, LIST, CLOSE };
  })();

  root.MM = { geometrySummary, skyGrid, bandStats, angleSummary, rdf, polarization, componentPeak, componentPeaks, patternSummary, ANGLE_BANDS, PEAK_WINDOWS, RDF_BACKGROUNDS, POL_RULE, boomFraction, straightGroups, complexDepth, portPoint, evalExpr, buildMesh, solvedMesh, solve, makePattern, analyze, analyzeSolved, feedpoint, parseMAA, toMAA, parsePos, MATERIALS, lambdaOf, dB, C0,
    varValue, applyVars, evalGoals, makeOptimizer,
    _lu: { luFactor, luFactorSimple, luFactorBlocked, luSolve, LU_BLOCK_MIN } };   // internal, for tests and benchmarks
  root.MM.power = power;   // [power] energy accounting, one namespace
  Object.assign(root.MM, { measuredZ, checkZf, locate });
  // [system lane] upstream's ferrite, transformer, tuner and feed-line models (names as upstream), and this edition's choke rules
  Object.assign(root.MM, { FERRITE, TOROIDS, CURIE, XFMR_PRESETS, ferriteMu, toroid, windingZ, xfmrAnalyze, xfmrRatio, coreRise, coreLimit, HTC, chokeZ, CHOKE_KEYS, checkChoke,
    tunerMatch, CABLES, cableLoss, cableFit, feedLine, feedOf, swrOf, systemChain, checkFeed, checkXfmr, checkTuner, checkSystem, TUNER_TYPES, XFMR_TOPOS });   // [feed-network lane] the measured Z(f) table of a load and its rules; where a position's gap sits in a mesh
})(typeof globalThis !== 'undefined' ? globalThis : self);
