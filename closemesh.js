/* Sommerwire — Copyright (c) 2026 ON9PK Koen Van den Heuvel, Copyright (c) 2026 ON6URE Joeri Van Dooren (RF.Guru). MIT License (see LICENSE). */
/* Close parallel wires whose segment ends do not line up, on the mesh the solver actually solves.
 *
 * Two nearly parallel wires much closer together than a segment is long, whose segment ends do not line up, give the
 * current that runs between them as on a transmission line a wrong power balance: its small resistance, and with it
 * the power and loss of that mode, can come out wrong, even negative. validation/close-wire-regression replays the
 * known case: two 10 m wires 50 mm apart with 20 and 80 segments take in a negative total power while the currents
 * the solver gives them radiate. Koen added a warning for such pairs to his solver upstream (KoenVdH/sommerwire
 * 95fa500, in engine.js buildMesh). This file adapts his check for the RF.Guru edition without changing the solver:
 * it reads a mesh the engine has already built, the one MM.solve solves (boom correction, ground height offset and
 * the coarser long passive wires of an over-size model included), and returns plain data. It moves, joins, splits or
 * re-segments nothing and repairs nothing: a model it warns about is solved exactly as before, and a model it does
 * not warn about is not thereby correct.
 *
 * API. "mesh" is a mesh of engine.js (MM.solve(model, f).mesh, MM.solvedMesh(model, f), MM.buildMesh(model, f)).
 *   SWCloseMesh.check(mesh, opts)       -> report for a mesh already built
 *   SWCloseMesh.analyze(model, f, opts) -> report for the mesh MM.solve(model, f) uses (needs MM from engine.js)
 *   SWCloseMesh.warning(report)         -> the warning in words, or '' when there is none
 *   SWCloseMesh.note(report)            -> what the check could not do, in words, or ''
 *   opts.userWires: how many leading wires are the user's own; the rest are generated house wires, which are not
 *     checked against each other (their segments are generated, and Seg does not reach them). Default: all.
 *   opts.workMax: the bound on the search (default WORK_MAX). opts.fitWork: segments of extra mesh work allowed to fit
 *     an over-size model (default FIT_WORK, as topology.js); beyond it the mesh is not the one solve() uses, and
 *     nothing is checked (approximate: true).
 *
 * The check, for every pair of wires that have segments:
 *   parallel   the angle between them is within about 5.7° (|cos| at least 0.995), in either direction
 *   overlap    their extents along a common axis (the bisector of their two directions) overlap over more than
 *              1 nm: wires end to end, or side by side without overlapping, are not a pair
 *   close      the largest distance between them over that overlap is above 0 and below both half their mean
 *              segment length (over all segments of both wires) and λ/50
 *   misaligned a segment end inside one of the wires, within the overlap, has no segment end of the other wire within
 *              0.1 of that mean segment length (the ends of the wires themselves are not compared)
 * These are upstream's thresholds. Upstream measures the distance from the second wire's ends to the first wire's line
 * and projects on the first wire's direction, so for two wires that are not exactly parallel its answer can depend on
 * which wire comes first; the common axis and the distance over the overlap give the same answer in either order and
 * either direction. For exactly parallel wires the two agree.
 * Bounds: the first PAIRS_MAX pairs found are listed (upstream lists eight) and every pair found is counted. The search
 * takes at most workMax units of work (one per pair of wires looked at, one per segment end compared); where the next
 * step would take more, it stops there and says so (complete: false), and the pairs found until then stand.
 *
 * report = {
 *   f, lambda,                  // MHz and metres of the mesh
 *   pairs: [{ a, b, gap, overlap, seg, segsA, segsB, offset, house }],   // the first PAIRS_MAX pairs found, a < b
 *                               // (0-based wire indices); gap: largest distance over the overlap (m); overlap: its
 *                               // length (m); seg: the mean segment length of the two wires (m); segsA, segsB:
 *                               // segment counts in the mesh; offset: the largest distance from a segment end inside
 *                               // the overlap to the nearest one of the other wire (m), null when the other wire has
 *                               // none there; house: b is a house wire
 *   count,                      // pairs found
 *   complete,                   // every pair of wires was looked at
 *   checked, of,                // pairs of wires looked at in full, and pairs to look at
 *   work, workMax, userWires,
 *   approximate                 // the mesh is not the one solve() uses (mesh.unfitted): nothing was checked
 * }
 * No dependencies. */
(function (root) {
  'use strict';
  const PARALLEL = 0.995;           // |cos| of the angle between two wires, at least (upstream)
  const GAP_SEG = 0.5;              // closer together than this many mean segment lengths (upstream)
  const GAP_LAMBDA = 1 / 50;        // and closer than this many wavelengths (upstream)
  const TOL_SEG = 0.1;              // segment ends line up within this many mean segment lengths (upstream)
  const PAIRS_MAX = 8;              // pairs listed (upstream)
  const EPS = 1e-9;                 // m, a segment end this close to an end of the overlap is not compared (upstream)
  const WORK_MAX = 1e6;             // units of work of one check: pairs of wires looked at plus segment ends compared
                                    // (about 40 ns each on a desktop; the bundled examples take at most a few thousand)
  const FIT_WORK = 60000;           // segments of extra mesh work to fit an over-size model (topology.js FIT_WORK)

  // the wires of a mesh as the check reads them: ends, direction, the segment ends inside the wire as distances from
  // its first end along its direction (ascending), segment count and total length, bounding box
  function wiresOf(mesh) {
    const segs = mesh.segs;
    return mesh.wireSegs.map((list, w) => {
      if (!list || !list.length) return null;
      const first = segs[list[0]], last = segs[list[list.length - 1]], p0 = first.p0, p1 = last.p1, u = first.dir;
      const along = new Float64Array(list.length - 1);
      let total = 0;
      for (let k = 0; k < list.length; k++) {
        const s = segs[list[k]];
        total += s.len;
        if (k < list.length - 1) along[k] = (s.p1[0] - p0[0]) * u[0] + (s.p1[1] - p0[1]) * u[1] + (s.p1[2] - p0[2]) * u[2];
      }
      const lo = [0, 1, 2].map(c => Math.min(p0[c], p1[c])), hi = [0, 1, 2].map(c => Math.max(p0[c], p1[c]));
      return { w, n: list.length, p0, p1, u, along, total, mean: total / list.length, lo, hi };
    });
  }

  // the largest distance from a value of x to the nearest value of y (both ascending); 0 for an empty x, Infinity for
  // an empty y. Linear in the two lengths.
  function farthest(x, y) {
    if (!x.length) return 0;
    if (!y.length) return Infinity;
    let worst = 0, j = 0;
    for (let i = 0; i < x.length; i++) {
      while (j + 1 < y.length && y[j + 1] <= x[i]) j++;
      let d = Math.abs(x[i] - y[j]);
      if (j + 1 < y.length) d = Math.min(d, Math.abs(y[j + 1] - x[i]));
      if (d > worst) worst = d;
    }
    return worst;
  }

  // one pair: null when it is not close, parallel and misaligned; STOP when comparing its segment ends would go past
  // the work limit (afford(n) takes n units of work when they are left)
  const STOP = {};
  function pairOf(A, B, lambda, afford) {
    const c = A.u[0] * B.u[0] + A.u[1] * B.u[1] + A.u[2] * B.u[2];
    if (!(Math.abs(c) >= PARALLEL)) return null;
    // the common axis: the bisector of the two directions, so neither wire comes first
    const sg = c < 0 ? -1 : 1;
    let e0 = A.u[0] + sg * B.u[0], e1 = A.u[1] + sg * B.u[1], e2 = A.u[2] + sg * B.u[2];
    const ne = Math.hypot(e0, e1, e2); e0 /= ne; e1 /= ne; e2 /= ne;
    const o = A.p0, proj = p => (p[0] - o[0]) * e0 + (p[1] - o[1]) * e1 + (p[2] - o[2]) * e2;
    const a0 = proj(A.p0), a1 = proj(A.p1), b0 = proj(B.p0), b1 = proj(B.p1);
    const lo = Math.max(Math.min(a0, a1), Math.min(b0, b1)), hi = Math.min(Math.max(a0, a1), Math.max(b0, b1));
    if (!(hi - lo > EPS)) return null;
    // the distance between the wires at a position along the axis; over the overlap it is largest at one of its ends
    const at = (W, t0, t1, t, q) => { const r = (t - t0) / (t1 - t0); return W.p0[q] + (W.p1[q] - W.p0[q]) * r; };
    const sep = t => Math.hypot(at(A, a0, a1, t, 0) - at(B, b0, b1, t, 0), at(A, a0, a1, t, 1) - at(B, b0, b1, t, 1), at(A, a0, a1, t, 2) - at(B, b0, b1, t, 2));
    const gap = Math.max(sep(lo), sep(hi));
    const seg = (A.total + B.total) / (A.n + B.n);
    if (!(gap > 0) || gap >= GAP_SEG * seg || gap >= GAP_LAMBDA * lambda) return null;
    // the segment ends inside each wire that lie inside the overlap, as positions along the axis, ascending
    const inside = (W, t0) => {
      const k = W.u[0] * e0 + W.u[1] * e1 + W.u[2] * e2, out = [];
      for (let i = 0; i < W.along.length; i++) { const t = t0 + W.along[i] * k; if (t > lo + EPS && t < hi - EPS) out.push(t); }
      if (k < 0) out.reverse();
      return out;
    };
    if (!afford(A.along.length + B.along.length)) return STOP;
    const ea = inside(A, a0), eb = inside(B, b0);
    const off = Math.max(farthest(ea, eb), farthest(eb, ea));
    if (!(off >= TOL_SEG * seg)) return null;
    return { gap, overlap: hi - lo, seg, offset: Number.isFinite(off) ? off : null };
  }

  function check(mesh, opts) {
    opts = opts || {};
    const W = wiresOf(mesh), n = W.length, lambda = mesh.lambda;
    const userWires = Number.isInteger(opts.userWires) && opts.userWires >= 0 ? Math.min(opts.userWires, n) : n;
    const workMax = opts.workMax > 0 ? +opts.workMax : WORK_MAX;
    const live = W.map(x => !!x), users = live.slice(0, userWires).filter(Boolean).length, all = live.filter(Boolean).length;
    // pairs to look at: every pair with at least one of the user's wires
    const of = users * (users - 1) / 2 + users * (all - users);
    const rep = { f: mesh.f, lambda, pairs: [], count: 0, complete: true, checked: 0, of, work: 0, workMax, userWires, approximate: !!mesh.unfitted };
    if (rep.approximate) { rep.complete = false; return rep; }
    let work = 0;
    const afford = k => { if (work + k > workMax) return false; work += k; return true; };
    search:
    for (let i = 0; i < userWires; i++) {
      const A = W[i]; if (!A) continue;
      for (let j = i + 1; j < n; j++) {
        const B = W[j]; if (!B) continue;
        if (!afford(1)) { rep.complete = false; break search; }
        // the cheap tests first: nearly parallel, and the two boxes within reach of each other
        const c = A.u[0] * B.u[0] + A.u[1] * B.u[1] + A.u[2] * B.u[2];
        const reach = Math.min(GAP_LAMBDA * lambda, GAP_SEG * Math.max(A.mean, B.mean));
        const p = !(Math.abs(c) >= PARALLEL) || A.lo[0] - reach > B.hi[0] || B.lo[0] - reach > A.hi[0] || A.lo[1] - reach > B.hi[1] || B.lo[1] - reach > A.hi[1] ||
          A.lo[2] - reach > B.hi[2] || B.lo[2] - reach > A.hi[2] ? null : pairOf(A, B, lambda, afford);
        if (p === STOP) { rep.complete = false; break search; }
        rep.checked++;
        if (!p) continue;
        rep.count++;
        if (rep.pairs.length < PAIRS_MAX) rep.pairs.push(Object.assign({ a: i, b: j }, p, { segsA: A.n, segsB: B.n, house: j >= userWires }));
      }
    }
    rep.work = work;
    return rep;
  }

  // the mesh solve() uses; budget = { left: segments } bounds the extra meshes an over-size model needs (engine.js solvedMesh)
  function analyze(model, f, opts) {
    const MM = root.MM;
    if (!MM) throw new Error('SWCloseMesh needs the engine (engine.js) for the mesh of a model.');
    const budget = { left: opts && opts.fitWork >= 0 ? +opts.fitWork : FIT_WORK };
    return check(MM.solvedMesh ? MM.solvedMesh(model, f, budget) : MM.buildMesh(model, f), opts);
  }

  const metres = v => +v.toPrecision(3) + ' m';
  const name = p => 'w' + (p.a + 1) + ' and w' + (p.b + 1) + (p.house ? ', a house wire,' : '') + ' (' + metres(p.gap) + ' apart, ' + p.segsA + ' and ' + p.segsB + ' segments)';
  function warning(rep) {
    if (!rep || rep.approximate || !rep.pairs || !rep.pairs.length) return '';
    const more = rep.count - rep.pairs.length, one = rep.count === 1;
    return 'Close parallel wires: ' + rep.pairs.map(name).join(', ') + (more > 0 ? ' and ' + more + ' more pair' + (more > 1 ? 's' : '') : '') +
      (one ? ' run' : ' each run') + ' side by side closer than half a segment, and their segment ends do not line up there. The current that runs between such wires as on a transmission line can then lose its power balance: its small resistance, and with it the power and loss of that mode, can come out wrong, even negative. This is a warning about the mesh, not an error: the result is as solved and nothing was changed. Where you can, segment these wires so that their segment ends line up where they run side by side: the same segment length on both, starting from the same point (Seg on the Geometry tab).';
  }
  function note(rep) {
    if (!rep) return '';
    if (rep.approximate) return 'Close parallel wires were not checked: this model has more unknowns than the solver takes, and the coarser mesh the solver makes to fit it was not built within the check\'s limit.';
    if (!rep.complete) return 'The check for close parallel wires stopped at its work limit after ' + rep.checked + ' of ' + rep.of + ' pairs of wires; the other pairs were not checked.';
    return '';
  }

  root.SWCloseMesh = { check, analyze, warning, note, PARALLEL, GAP_SEG, GAP_LAMBDA, TOL_SEG, PAIRS_MAX, EPS, WORK_MAX, FIT_WORK };
})(typeof globalThis !== 'undefined' ? globalThis : self);
