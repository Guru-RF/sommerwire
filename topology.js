/* Sommerwire — by ON9PK Koen Van den Heuvel. Upstream material: Unlicense. Original RF.Guru fork contributions: Apache-2.0. See repository LICENSE for scope and earlier grants. */
/* Electrical topology of a model as the solver meshes it (README "Electrical topology and junction diagnostics").
 *
 * The solver (engine.js buildMesh) joins conductors wherever two mesh nodes fall in the same 10 µm grid cell. Wire
 * ends are always mesh nodes, so wire ends that meet are always joined. A node inside a wire is a mesh node only at
 * some segment counts, so a wire end that rests on the inside of another wire (a T on an unbroken wire), and two wires
 * that cross, are joined at one segmentation or frequency and not at the next, and the solve says nothing. This module
 * reads the graph the solver built and reports it. It never joins, moves or splits anything.
 *
 * API. "model" is the numeric model given to MM.solve (metres); every result is plain JSON data.
 *   SWTopology.analyze(model, f, opts)    -> report for the mesh MM.solve(model, f) uses (needs MM from engine.js).
 *                                            With opts.freqs (the other frequencies the model is solved at) the report
 *                                            also has stable and frequencies: [{ f, signature }], and a
 *                                            'frequency-dependent' warning first when the graph is not the same on all.
 *   SWTopology.ofMesh(model, mesh, opts)  -> report for a mesh already built: MM.solve(model, f).mesh, MM.solvedMesh(model, f)
 *   SWTopology.signature(model, f, opts)  -> report.signature only (the mesh is read, nothing is searched)
 *   SWTopology.graph(mesh, wireMap)       -> { canonical, signature } of a mesh alone: no model, no search, no report.
 *                                            wireMap is for a mesh whose wires are pieces of the model's wires (the
 *                                            targeted levels of convergence.js): wireMap[i] = { wire, first, last } says
 *                                            that mesh wire i is a piece of model wire `wire`, and whether it holds that
 *                                            wire's begin and its end. The text then names the model's wires, so it
 *                                            compares with the text of the model's own mesh. Without wireMap: the mesh as it is.
 *   SWTopology.compare(a, b)              -> { same, onlyA, onlyB }; a and b are reports or canonical texts
 *   SWTopology.across(model, freqs, opts) -> { same, signatures: [{ f, signature }], diff, text, approximate }: one model, several frequencies
 *   SWTopology.scan(model, opts)          -> the geometry search (no mesh, no frequency); pass it as opts.scan to reuse it
 *   SWTopology.brief(items, each)         -> texts of a warnings or advisories list for a short display: each kind in
 *                                            full up to `each` items (default 3), then one line for the rest of that kind
 *   SWTopology.describe(id)               -> a junction id in words: 'w2*+w3b' -> 'w3b on w2'
 *   SWTopology.hash(text)                 -> 'swt1-' + the 64-bit FNV-1a of the text as 16 hex digits
 *   opts.userWires: how many leading wires are the user's own (the rest are generated house wires). Default: all.
 *   opts.fitWork: segments of extra mesh work allowed to fit an over-size model (default FIT_WORK). The solver cuts the
 *     long passive wires of a model with more than 2500 unknowns coarser, one wire and one whole mesh at a time; the
 *     report repeats that only within this bound. Beyond it the report is for the mesh as first built, with
 *     approximate: true (SWTopology.APPROXIMATE says what that means); wire ends are joined the same way in both.
 *
 * report = {
 *   mode: 'legacy' | 'explicit',  // 'explicit' when model.junctions === 'explicit' (the opt-in: joined at wire ends only)
 *   f, tolerance,                 // MHz of the mesh; the solver's node grid in metres
 *   junctions: [{ id, at: [x, y, z], degree, kind: 'ends' | 'centre' | 'mesh' | 'ground', ends: ['w2e', …], through: ['w2', …], ground, house }],
 *   openEnds:  [{ end: 'w3e', at: [x, y, z], house }],
 *   warnings:   [{ code, text, short, … }],   // frequency-dependent, mesh-junction, mesh-crossing, near-miss, near-ground, open-port
 *                                             // (open-port of a source has solverWarns: true: the solver says it too when it solves)
 *   advisories: [{ code, text, short, … }],   // gap, open-tee, open-crossing: open, and taken as meant to be open
 *   counts: { junctions, openEnds, warnings, advisories, houseJunctions, houseOpenEnds },   // totals: each list holds at
 *                                 // most LIST_MAX entries; house…: of those, the ones between generated house wires only
 *   canonical, signature,
 *   approximate                   // true when the mesh was not fitted within opts.fitWork (mesh.unfitted), see above
 * }
 * A junction is every electrical node where conductors meet: wire ends ('ends'), a wire end or a second wire on a mesh
 * node inside a wire ('mesh', depends on the segmentation; 'centre' when that node is the centre of a wire with a
 * source or load at its centre, which the solver puts there at every segmentation), or a contact with the ground
 * ('ground'). degree is the number of segments that meet there, as in the mesh: a wire end counts 1, a wire that
 * passes through counts 2. "at" is in model coordinates (before the ground height offset).
 *
 * Signature. canonical is the text 'swt1' followed by one line per electrical node, in wire order:
 *   N|<members>|<degree>[|G][|O]     members joined by '+': w3b (begin of wire 3), w3e (its end), w2* (inside wire 2);
 *                                    G: a ground contact, O: an open end.   N|w2*|G: wire 2 lies on the ground
 *                                    (both ends on it), or touches it at a mesh node inside.
 * It depends on which conductors are joined and on nothing else: not on segment counts, frequency, coordinates or the
 * junction rule, so a legacy and an explicit solve of one graph compare equal. signature is hash(canonical). Equal
 * canonical texts mean the same electrical graph of the same wire list (reordering the wires renames them); compare()
 * names the nodes that differ. Compare electrical results of two meshes only when their signatures are equal.
 *
 * Distances, between conductors that are not connected. Up to the two wire radii together (at least 0.5 mm, at most
 * 5 mm): a near miss, a warning: such a gap is a coordinate slip far more often than a design. Wider, up to 5 mm or
 * the two radii together: a gap, an advisory: taken as meant. Wider still: nothing. A wire end on the axis of another
 * wire, or two axes that meet, where the mesh could put a node of each in one grid cell: a mesh junction or crossing,
 * a warning with the legacy rule (joined or not, it depends on the segmentation) and an advisory with the explicit
 * rule (never joined). House wires count with radius 0 (their radius is an equal-area figure for a sheet, not a
 * conductor size) and are not searched against each other. Radii above 100 mm count as 100 mm.
 * No dependencies. */
(function (root) {
  const TOL = 1e-5;                 // m, the solver's node grid (engine.js buildMesh)
  const ON_WIRE = 2 * TOL;          // m, beyond this from a wire axis no mesh node of that wire can share a point's cell
  const GROUND_TOL = 1e-4;          // m, the solver's ground contact tolerance (engine.js GROUND_CONTACT_TOL)
  const NEAR_MIN = 5e-4, NEAR_MAX = 5e-3;   // m, bounds of the near-miss distance (the two radii together in between)
  const GAP = 5e-3;                 // m, gaps up to this, or up to the two radii together, are advisories
  const RADIUS_MAX = 0.1;           // m, larger radii count as this in the distances
  const LIST_MAX = 400, SCAN_MAX = 20000;
  const FIT_WORK = 60000;           // segments of extra mesh work allowed to fit an over-size model, per report
  const APPROXIMATE = 'This model has more than 2500 unknowns, so the solver cuts its long passive wires into coarser segments, one after the other. ' +
    'Repeating all of that for this report would take too long: the junctions listed are those of the mesh before the cut. ' +
    'Wire ends are joined the same way in both; only a joint made by a mesh node inside one of those wires can differ.';
  const FORMAT = 'swt1';

  const wn = i => 'w' + (i + 1);
  const KIND = ['b', 'e', '*'];
  const tok = m => wn(m.w) + KIND[m.k];
  const byMember = (a, b) => a.w - b.w || a.k - b.k;
  function byMembers(a, b) {
    for (let i = 0; i < a.length && i < b.length; i++) { const c = byMember(a[i], b[i]); if (c) return c; }
    return a.length - b.length;
  }
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const mm = d => { const v = d * 1000; return (v < 1 ? v.toFixed(3) : v < 10 ? v.toFixed(2) : v.toFixed(1)) + ' mm'; };
  const m4 = v => String(+(+v).toFixed(4));
  const xyz = p => 'x ' + m4(p[0]) + ', y ' + m4(p[1]) + ', z ' + m4(p[2]);
  const userCount = (opts, n) => { const u = opts && opts.userWires; return Number.isInteger(u) && u >= 0 && u < n ? u : n; };

  /* ---------- hash: FNV-1a, 64 bit, on the UTF-8 bytes (16-bit limbs, no BigInt) ---------- */
  function utf8(text) {
    const out = [];
    for (let i = 0; i < text.length; i++) {
      let c = text.charCodeAt(i);
      if (c < 0x80) { out.push(c); continue; }
      if (c >= 0xd800 && c < 0xdc00 && i + 1 < text.length) {
        const d = text.charCodeAt(i + 1);
        if (d >= 0xdc00 && d < 0xe000) { c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00); i++; }
      }
      if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
      else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return out;
  }
  function fnv64(text) {
    const bytes = utf8(String(text));
    let h0 = 0x2325, h1 = 0x8422, h2 = 0x9ce4, h3 = 0xcbf2;          // offset basis cbf29ce484222325, low limb first
    for (let i = 0; i < bytes.length; i++) {
      h0 ^= bytes[i];
      // times the prime 2^40 + 0x1b3, modulo 2^64
      const t0 = h0 * 0x1b3, t1 = h1 * 0x1b3 + (t0 >>> 16), t2 = h2 * 0x1b3 + (h0 << 8) + (t1 >>> 16), t3 = h3 * 0x1b3 + (h1 << 8) + (t2 >>> 16);
      h0 = t0 & 0xffff; h1 = t1 & 0xffff; h2 = t2 & 0xffff; h3 = t3 & 0xffff;
    }
    return [h3, h2, h1, h0].map(x => x.toString(16).padStart(4, '0')).join('');
  }
  const hash = text => FORMAT + '-' + fnv64(text);

  /* ---------- geometry search: what lies close to what, whatever the mesh ----------
   * ee: two wire ends, eb: a wire end and the inside of another wire, bb: the insides of two wires (a crossing).
   * near and lim are the warning and advisory distances of that pair of wires.
   * A sweep along the widest axis over the wire boxes, so only wires that can be within reach are compared. */
  function scan(model, opts) {
    const wires = (model && model.wires) || [], n = wires.length, user = userCount(opts, n);
    const ok = new Uint8Array(n), P = new Float64Array(6 * n), U = new Float64Array(3 * n), L = new Float64Array(n), R = new Float64Array(n);
    let rmax = 0;
    for (let i = 0; i < n; i++) {
      const w = wires[i], c = [+w.x1, +w.y1, +w.z1, +w.x2, +w.y2, +w.z2], r = Math.abs(+w.r);
      const len = Math.hypot(c[3] - c[0], c[4] - c[1], c[5] - c[2]);
      if (!(len > 0) || !(r > 0) || !c.every(Number.isFinite)) continue;      // the solver leaves such a wire out
      ok[i] = 1; L[i] = len; P.set(c, 6 * i);
      for (let q = 0; q < 3; q++) U[3 * i + q] = (c[3 + q] - c[q]) / len;
      R[i] = i < user ? Math.min(r, RADIUS_MAX) : 0;
      if (R[i] > rmax) rmax = R[i];
    }
    const out = { n, user, ee: [], eb: [], bb: [], capped: false };
    const half = Math.max(GAP, 2 * rmax) / 2 + TOL;
    const lo = [0, 1, 2].map(() => new Float64Array(n)), hi = [0, 1, 2].map(() => new Float64Array(n));
    const order = [], span = [[Infinity, -Infinity], [Infinity, -Infinity], [Infinity, -Infinity]];
    for (let i = 0; i < n; i++) {
      if (!ok[i]) continue;
      order.push(i);
      for (let q = 0; q < 3; q++) {
        const a = P[6 * i + q], b = P[6 * i + 3 + q];
        lo[q][i] = Math.min(a, b) - half; hi[q][i] = Math.max(a, b) + half;
        if (lo[q][i] < span[q][0]) span[q][0] = lo[q][i];
        if (lo[q][i] > span[q][1]) span[q][1] = lo[q][i];
      }
    }
    let ax = 0;
    for (let q = 1; q < 3; q++) if (span[q][1] - span[q][0] > span[ax][1] - span[ax][0]) ax = q;
    order.sort((a, b) => lo[ax][a] - lo[ax][b] || a - b);
    const push = (list, item) => { if (list.length < SCAN_MAX) list.push(item); else out.capped = true; };

    function endOn(i, j, near, lim, rsum) {
      for (let e = 0; e < 2; e++) {
        const px = P[6 * i + 3 * e] - P[6 * j], py = P[6 * i + 3 * e + 1] - P[6 * j + 1], pz = P[6 * i + 3 * e + 2] - P[6 * j + 2];
        const t = px * U[3 * j] + py * U[3 * j + 1] + pz * U[3 * j + 2];
        if (!(t > ON_WIRE && t < L[j] - ON_WIRE)) continue;
        const d = Math.hypot(px - t * U[3 * j], py - t * U[3 * j + 1], pz - t * U[3 * j + 2]);
        if (d > lim) continue;
        // the distance to the nearer end of the other wire: an end that close is a matter of two wire ends
        const dEnd = Math.min(Math.hypot(px, py, pz), Math.hypot(d, L[j] - t));
        push(out.eb, { i, e, j, t, d, dEnd, near, lim, rsum });
      }
    }
    function cross(i, j, near, lim, rsum) {
      const ux = U[3 * i], uy = U[3 * i + 1], uz = U[3 * i + 2], vx = U[3 * j], vy = U[3 * j + 1], vz = U[3 * j + 2];
      const b = ux * vx + uy * vy + uz * vz, den = 1 - b * b;
      if (den < 1e-12) return;                    // parallel: an overlap shows as wire ends resting on the other wire
      const wx = P[6 * i] - P[6 * j], wy = P[6 * i + 1] - P[6 * j + 1], wz = P[6 * i + 2] - P[6 * j + 2];
      const d0 = ux * wx + uy * wy + uz * wz, e0 = vx * wx + vy * wy + vz * wz;
      const s = (b * e0 - d0) / den, t = (e0 - b * d0) / den;
      // inside both wires and clear of their ends: nearer an end it is a matter of that wire end
      if (!(s > lim && s < L[i] - lim && t > lim && t < L[j] - lim)) return;
      const cx = wx + s * ux - t * vx, cy = wy + s * uy - t * vy, cz = wz + s * uz - t * vz, d = Math.hypot(cx, cy, cz);
      if (d > lim) return;
      const at = [P[6 * i] + s * ux - cx / 2, P[6 * i + 1] + s * uy - cy / 2, P[6 * i + 2] + s * uz - cz / 2];
      push(out.bb, { i, j, s, t, d, near, rsum, at });
    }
    function pair(a, b) {
      const i = a < b ? a : b, j = a < b ? b : a;
      for (let q = 0; q < 3; q++) if (q !== ax && (lo[q][i] > hi[q][j] || lo[q][j] > hi[q][i])) return;
      const rsum = R[i] + R[j], near = clamp(rsum, NEAR_MIN, NEAR_MAX), lim = Math.max(GAP, rsum);
      for (let ei = 0; ei < 2; ei++) for (let ej = 0; ej < 2; ej++) {
        const dx = P[6 * i + 3 * ei] - P[6 * j + 3 * ej], dy = P[6 * i + 3 * ei + 1] - P[6 * j + 3 * ej + 1], dz = P[6 * i + 3 * ei + 2] - P[6 * j + 3 * ej + 2];
        if (dx === 0 && dy === 0 && dz === 0) continue;        // the very same point: one node in every mesh
        const d = Math.hypot(dx, dy, dz);
        if (d <= lim) push(out.ee, { i, ei, j, ej, d, near, rsum });
      }
      endOn(i, j, near, lim, rsum); endOn(j, i, near, lim, rsum);
      cross(i, j, near, lim, rsum);
    }
    // user wires against every wire; house wires are generated and not searched against each other
    const actU = [], actH = [];
    const prune = (act, x) => { let k = 0; for (let q = 0; q < act.length; q++) if (hi[ax][act[q]] >= x) act[k++] = act[q]; act.length = k; };
    for (const b of order) {
      const x = lo[ax][b];
      prune(actU, x); prune(actH, x);
      for (let q = 0; q < actU.length; q++) pair(actU[q], b);
      if (b < user) { for (let q = 0; q < actH.length; q++) pair(actH[q], b); actU.push(b); } else actH.push(b);
    }
    return out;
  }

  /* ---------- the mesh: which wire ends and which wire insides sit on each node ----------
   * wireMap (optional, see SWTopology.graph): the mesh wires are pieces of the model's wires. A piece end that is not
   * an end of its model wire is a node inside that wire, read exactly like a mesh node inside an unbroken wire. */
  function readMesh(mesh, wireMap) {
    const nodes = mesh.nodes, segs = mesh.segs;
    const nw = wireMap ? wireMap.reduce((n, m) => Math.max(n, m.wire + 1), 0) : mesh.wireSegs.length;
    const ends = new Array(nodes.length), through = new Array(nodes.length);
    const first = new Int32Array(nw).fill(-1), last = new Int32Array(nw).fill(-1);
    // an ordinary node inside a wire has that wire's two segments and nothing else
    const inside = (ni, w) => {
      if (nodes[ni].inc.length === 2 && !nodes[ni].ground) return;
      const t = through[ni] || (through[ni] = []);
      if (!wireMap || !t.includes(w)) t.push(w);          // two pieces of one wire meet on the node: said once
    };
    mesh.wireSegs.forEach((list, wi) => {
      if (!list.length) return;
      const m = wireMap ? wireMap[wi] : null, w = m ? m.wire : wi;
      const a = segs[list[0]].n0, b = segs[list[list.length - 1]].n1;
      if (!m || m.first) { first[w] = a; (ends[a] || (ends[a] = [])).push({ w, k: 0 }); } else inside(a, w);
      if (!m || m.last) { last[w] = b; (ends[b] || (ends[b] = [])).push({ w, k: 1 }); } else inside(b, w);
      for (let q = 0; q < list.length - 1; q++) inside(segs[list[q]].n1, w);
    });
    return { ends, through, first, last };
  }

  /* ---------- the electrical nodes of a mesh, and the canonical text of that graph ---------- */
  const names = list => list.map(tok).join('+');
  function graphOf(mesh, wireMap) {
    const rd = readMesh(mesh, wireMap), nodes = mesh.nodes;
    const entries = [], groundInside = new Map();
    for (let ni = 0; ni < nodes.length; ni++) {
      const e = rd.ends[ni], t = rd.through[ni];
      if (!e && !t) continue;
      const nd = nodes[ni];
      if (!e && t.length === 1 && nd.ground) {       // a wire lying on the ground: one entry per wire, not per node
        const g = groundInside.get(t[0]);
        if (g) g.nodes++; else groundInside.set(t[0], { node: ni, nodes: 1 });
        continue;
      }
      const members = (e || []).concat((t || []).map(w => ({ w, k: 2 }))).sort(byMember);
      const open = !nd.ground && members.length === 1;
      entries.push({ node: ni, members, degree: nd.inc.length, ground: !!nd.ground, open,
        line: 'N|' + names(members) + '|' + nd.inc.length + (nd.ground ? '|G' : open ? '|O' : '') });
    }
    // a wire with both ends on the ground lies on it over its whole length, also when it is one segment long and has
    // no mesh node inside: the same entry at every segmentation
    for (let w = 0; w < rd.first.length; w++)
      if (rd.first[w] >= 0 && nodes[rd.first[w]].ground && nodes[rd.last[w]].ground && !groundInside.has(w)) groundInside.set(w, { node: rd.first[w], nodes: 0 });
    groundInside.forEach((g, w) => entries.push({ node: g.node, members: [{ w, k: 2 }], degree: 2, ground: true, open: false, inside: g.nodes, line: 'N|' + wn(w) + '*|G' }));
    entries.sort((a, b) => byMembers(a.members, b.members));
    return { rd, entries, canonical: [FORMAT].concat(entries.map(x => x.line)).join('\n') };
  }

  function ofMesh(model, mesh, opts) {
    opts = opts || {};
    const wires = (model && model.wires) || [], user = userCount(opts, wires.length);
    const sc = opts.scan && opts.scan.n === wires.length && opts.scan.user === user ? opts.scan : scan(model, opts);
    const explicit = !!model && model.junctions === 'explicit';
    const gr = graphOf(mesh), rd = gr.rd, H = mesh.H || 0, nodes = mesh.nodes;
    const house = i => i >= user;
    const endPoint = m => { const w = wires[m.w]; return m.k ? [+w.x2, +w.y2, +w.z2] : [+w.x1, +w.y1, +w.z1]; };
    const nodePoint = ni => { const p = nodes[ni].p; return [p[0], p[1], +(p[2] - H).toFixed(9)]; };
    const endNode = (i, e) => (e ? rd.last[i] : rd.first[i]);
    const endsAt = ni => (rd.ends[ni] || []).slice().sort(byMember);
    const W = i => wn(i) + (house(i) ? ' (a house wire)' : '');

    /* A wire with a source or load at its centre has a mesh node at its exact centre at every segmentation (engine.js
     * buildMesh gives it an even segment count, unless it is tapered at one end only: segment modes -2 and -3). What
     * is joined on that node does not depend on the mesh. centre[wire] is that node, or -1. */
    const centre = new Int32Array(wires.length).fill(-1);
    (model.sources || []).concat(model.loads || []).forEach(s => {
      const m = /^\s*w\s*(\d+)\s*([bce])/i.exec(String(s && s.pos));
      if (!m || m[2].toLowerCase() !== 'c') return;
      const wi = +m[1] - 1, list = mesh.wireSegs[wi], mode = wires[wi] ? wires[wi].seg | 0 : 0;
      if (!list || list.length < 2 || list.length % 2 || mode === -2 || mode === -3) return;
      centre[wi] = mesh.segs[list[list.length / 2 - 1]].n1;
    });
    const held = (wi, ni) => centre[wi] === ni;

    /* ---- electrical nodes ---- */
    const { entries, canonical } = gr;

    const junctions = [], openEnds = [];
    let nJ = 0, nO = 0, hJ = 0, hO = 0;
    for (const x of entries) {
      const firstEnd = x.members.find(m => m.k < 2), at = firstEnd ? endPoint(firstEnd) : nodePoint(x.node);
      const isHouse = x.members.every(m => house(m.w));
      if (x.open) { nO++; if (isHouse) hO++; if (openEnds.length < LIST_MAX) openEnds.push({ end: tok(x.members[0]), at, house: isHouse }); continue; }
      nJ++; if (isHouse) hJ++;
      if (junctions.length >= LIST_MAX) continue;
      const inside = x.members.filter(m => m.k === 2);
      const j = { id: names(x.members), at, degree: x.degree, kind: x.ground ? 'ground' : !inside.length ? 'ends' : inside.every(m => held(m.w, x.node)) ? 'centre' : 'mesh',
        ends: x.members.filter(m => m.k < 2).map(tok), through: x.members.filter(m => m.k === 2).map(m => wn(m.w)), ground: x.ground, house: isHouse };
      if (x.inside !== undefined) j.nodes = x.inside;        // a wire on the ground: how many of its mesh nodes touch it inside
      junctions.push(j);
    }

    /* ---- diagnostics ---- */
    const why = (d, rsum) => (d <= rsum ? 'closer than their radii together, ' + mm(rsum) : 'closer than ' + mm(NEAR_MIN));
    const wiresOf = list => [...new Set(list)].sort((a, b) => a - b).map(wn);
    const shareNode = (i, j) => rd.first[i] === rd.first[j] || rd.first[i] === rd.last[j] || rd.last[i] === rd.first[j] || rd.last[i] === rd.last[j];
    const alongOf = (ni, j) => { const w = wires[j], p = nodePoint(ni); return Math.hypot(p[0] - w.x1, p[1] - w.y1, p[2] - w.z1); };
    // Can a mesh node of wire j share the grid cell of point p (solver coordinates)? Only if its axis passes through that cell.
    function axisInCell(j, p) {
      const w = wires[j], a = [+w.x1, +w.y1, +w.z1 + H], b = [+w.x2, +w.y2, +w.z2 + H];
      let t0 = 0, t1 = 1;
      for (let q = 0; q < 3; q++) {
        const c = Math.round(p[q] / TOL), lo = (c - 0.5) * TOL, hi = (c + 0.5) * TOL, d = b[q] - a[q];
        if (d === 0) { if (a[q] < lo || a[q] >= hi) return false; continue; }
        let u0 = (lo - a[q]) / d, u1 = (hi - a[q]) / d;
        if (u0 > u1) { const s = u0; u0 = u1; u1 = s; }
        if (u0 > t0) t0 = u0;
        if (u1 < t1) t1 = u1;
        if (t0 > t1) return false;
      }
      return true;
    }
    const wTee = [], aTee = [], wCross = [], aCross = [], nearList = [], gapList = [];

    // a wire end on, or beside, the inside of another wire (at ground level both are earthed whatever the mesh)
    const teeSeen = new Set(), besideSeen = new Set();
    function tee(ni, j, along, connected) {
      if (connected && held(j, ni)) return;          // on the centre node of a centre-fed wire: joined in every mesh
      const ms = endsAt(ni), e = names(ms), one = ms.length === 1;
      const where = e + (one ? ' lies on ' : ' lie on ') + W(j) + ', ' + m4(along) + ' m from ' + wn(j) + 'b, ';
      const item = { ends: ms.map(tok), wires: wiresOf(ms.map(m => m.w).concat(j)), along, at: endPoint(ms[0]), order: ms.concat({ w: j, k: 2 }) };
      if (explicit) {
        aTee.push(Object.assign({ code: 'open-tee', short: e + ' on ' + wn(j) + ', open',
          text: where + 'and ' + (one ? 'is' : 'are') + ' not connected: junctions are at wire ends only. Split ' + wn(j) + ' at that point to connect ' + (one ? 'it' : 'them') + '.' }, item));
        return;
      }
      wTee.push(Object.assign({ code: 'mesh-junction', connected, short: e + ' on ' + wn(j) + (connected ? ', joined by the mesh only' : ', not joined'), text: where + (connected
        ? 'and ' + (one ? 'is' : 'are') + ' connected to it only because a mesh node of ' + wn(j) + ' falls there at this segmentation; another segment count or frequency can leave ' + (one ? 'it' : 'them') + ' open.'
        : 'but ' + (one ? 'is' : 'are') + ' not connected: ' + wn(j) + ' has no mesh node there at this segmentation; another segment count or frequency can connect ' + (one ? 'it' : 'them') + '.') +
        ' Split ' + wn(j) + ' at that point so the junction is made of wire ends.' }, item));
    }
    function beside(c, ni) {
      const key = ni + '|' + c.j;
      if (besideSeen.has(key)) return;
      besideSeen.add(key);
      const ms = endsAt(ni), e = names(ms), one = ms.length === 1;
      const item = { kind: 'end-on-wire', ends: ms.map(tok), wires: wiresOf(ms.map(m => m.w).concat(c.j)), distance: c.d, along: c.t, at: endPoint(ms[0]), order: ms.concat({ w: c.j, k: 2 }) };
      const lead = e + (one ? ' ends ' : ' end ') + mm(c.d) + ' from ' + W(c.j) + ', ' + m4(c.t) + ' m from ' + wn(c.j) + 'b, ', short = e + ' – ' + wn(c.j) + ', ' + mm(c.d) + ' apart';
      if (c.d > c.near) gapList.push(Object.assign({ code: 'gap', short, text: lead + 'and ' + (one ? 'is' : 'are') + ' not connected: taken as an intentional gap.' }, item));
      else if (explicit) aTee.push(Object.assign({ code: 'open-tee', short: short + ', open', text: lead + 'and ' + (one ? 'is' : 'are') + ' not connected: junctions are at wire ends only.' }, item));
      else nearList.push(Object.assign({ code: 'near-miss', short, text: lead + 'without touching it: not connected (' + why(c.d, c.rsum) + ').' }, item));
    }
    for (const c of sc.eb) {
      if (c.d > ON_WIRE || c.dEnd <= c.near) continue;
      const ni = endNode(c.i, c.e);
      if (ni < 0 || rd.first[c.j] < 0 || nodes[ni].ground) continue;
      const key = ni + '|' + c.j;
      if (teeSeen.has(key)) continue;
      const connected = (rd.through[ni] || []).includes(c.j);
      if (!connected && !axisInCell(c.j, nodes[ni].p)) continue;       // off the axis by more than the mesh can bridge: see below
      teeSeen.add(key);
      tee(ni, c.j, c.t, connected);
    }
    // every junction of that kind in the mesh is reported, also one the geometry search did not look at
    for (let ni = 0; ni < nodes.length; ni++) {
      if (!rd.ends[ni] || !rd.through[ni] || nodes[ni].ground) continue;
      for (const j of rd.through[ni]) {
        const key = ni + '|' + j;
        if (teeSeen.has(key)) continue;
        teeSeen.add(key);
        tee(ni, j, alongOf(ni, j), true);
      }
    }
    for (const c of sc.eb) {
      if (c.dEnd <= c.lim) continue;                                    // that near the other wire's end: two wire ends, below
      const ni = endNode(c.i, c.e);
      if (ni < 0 || rd.first[c.j] < 0 || nodes[ni].ground || teeSeen.has(ni + '|' + c.j) || shareNode(c.i, c.j)) continue;
      beside(c, ni);
    }

    // the insides of two wires on, or beside, one point
    const welded = new Map();
    for (let ni = 0; ni < nodes.length; ni++) {
      const t = rd.through[ni];
      if (!t || t.length < 2 || nodes[ni].ground) continue;
      const s = t.slice().sort((a, b) => a - b);
      for (let a = 0; a < s.length; a++) for (let b = a + 1; b < s.length; b++) if (!welded.has(s[a] + '|' + s[b])) welded.set(s[a] + '|' + s[b], ni);
    }
    const crossSeen = new Set();
    function crossing(i, j, at, connected, ni) {
      if (connected && held(i, ni) && held(j, ni)) return;      // the centre nodes of two centre-fed wires: joined in every mesh
      const where = W(i) + ' and ' + W(j) + ' cross at ' + xyz(at) + ' and are ', x = wn(i) + ' × ' + wn(j);
      const item = { wires: [wn(i), wn(j)], at, order: [{ w: i, k: 2 }, { w: j, k: 2 }] };
      if (explicit) {
        aCross.push(Object.assign({ code: 'open-crossing', short: x + ' cross, open', text: where + 'not connected: junctions are at wire ends only. To connect them, split both wires at the crossing.' }, item));
        return;
      }
      wCross.push(Object.assign({ code: 'mesh-crossing', connected, short: x + ' cross, ' + (connected ? 'joined by the mesh only' : 'not joined'), text: where + (connected
        ? 'connected there only because both have a mesh node on the crossing at this segmentation; another segment count or frequency can leave them apart.'
        : 'not connected: they share no mesh node there at this segmentation; another segment count or frequency can connect them.') +
        ' To connect them, split both wires at the crossing.' }, item));
    }
    // could the mesh put a node of each wire in one cell? tried on the cells of the two closest points and of the point between
    function crossable(c) {
      const p = k => [+wires[k].x1, +wires[k].y1, +wires[k].z1 + H], u = k => { const w = wires[k], l = Math.hypot(w.x2 - w.x1, w.y2 - w.y1, w.z2 - w.z1); return [(w.x2 - w.x1) / l, (w.y2 - w.y1) / l, (w.z2 - w.z1) / l]; };
      const a = p(c.i), ua = u(c.i), b = p(c.j), ub = u(c.j);
      const ci = a.map((v, q) => v + c.s * ua[q]), cj = b.map((v, q) => v + c.t * ub[q]), mid = ci.map((v, q) => (v + cj[q]) / 2);
      return [ci, cj, mid].some(x => axisInCell(c.i, x) && axisInCell(c.j, x));
    }
    for (const c of sc.bb) {
      if (rd.first[c.i] < 0 || rd.first[c.j] < 0) continue;
      const key = c.i + '|' + c.j, connected = welded.has(key);
      if (connected || (c.d <= ON_WIRE && crossable(c))) { crossSeen.add(key); crossing(c.i, c.j, c.at, connected, welded.get(key)); continue; }
      if (shareNode(c.i, c.j)) continue;
      const x = wn(c.i) + ' × ' + wn(c.j) + ', ' + mm(c.d) + ' apart';
      const item = { kind: 'crossing', ends: [], wires: [wn(c.i), wn(c.j)], distance: c.d, at: c.at, order: [{ w: c.i, k: 2 }, { w: c.j, k: 2 }] };
      const lead = W(c.i) + ' and ' + W(c.j) + ' pass ' + mm(c.d) + ' apart at ' + xyz(c.at) + ' without a junction: ';
      if (c.d > c.near) gapList.push(Object.assign({ code: 'gap', short: x, text: lead + 'not connected, taken as an intentional gap.' }, item));
      else if (explicit) aCross.push(Object.assign({ code: 'open-crossing', short: x + ', open', text: lead + 'not connected: junctions are at wire ends only.' }, item));
      else nearList.push(Object.assign({ code: 'near-miss', short: x, text: lead + 'not connected (' + why(c.d, c.rsum) + ').' }, item));
    }
    welded.forEach((ni, key) => {
      if (crossSeen.has(key)) return;
      const [i, j] = key.split('|').map(Number);
      crossing(i, j, nodePoint(ni), true, ni);
    });

    // wire ends that almost meet: one report per pair of electrical nodes
    const direct = new Set();
    for (let i = 0; i < rd.first.length; i++) if (rd.first[i] >= 0) direct.add(Math.min(rd.first[i], rd.last[i]) + ':' + Math.max(rd.first[i], rd.last[i]));
    const pairs = new Map();
    for (const c of sc.ee) {
      const a = endNode(c.i, c.ei), b = endNode(c.j, c.ej);
      if (a < 0 || b < 0 || a === b) continue;
      if (teeSeen.has(a + '|' + c.j) || teeSeen.has(b + '|' + c.i)) continue;       // said above: it rests on that wire
      const key = Math.min(a, b) + ':' + Math.max(a, b);
      if (direct.has(key)) continue;                                               // the two ends of one wire between them
      const p = pairs.get(key), near = c.d <= c.near;
      if (!p) pairs.set(key, { a: Math.min(a, b), b: Math.max(a, b), d: c.d, near, rsum: c.rsum });
      else { if (c.d < p.d) { p.d = c.d; p.rsum = c.rsum; } if (near) p.near = true; }
    }
    pairs.forEach(p => {
      let A = endsAt(p.a), B = endsAt(p.b);
      if (byMembers(A, B) > 0) { const s = A; A = B; B = s; }
      const all = A.concat(B).sort(byMember);
      const item = { kind: 'ends', ends: all.map(tok), wires: wiresOf(all.map(m => m.w)), distance: p.d, at: endPoint(A[0]), order: all };
      const lead = names(A) + ' and ' + names(B) + ' are ' + mm(p.d) + ' apart and not connected', short = names(A) + ' – ' + names(B) + ', ' + mm(p.d) + ' apart';
      if (p.near) nearList.push(Object.assign({ code: 'near-miss', short, text: lead + ' (' + why(p.d, p.rsum) + '). If they should join, give them the same coordinates.' }, item));
      else gapList.push(Object.assign({ code: 'gap', short, text: lead + ': taken as an intentional gap.' }, item));
    });

    const inOrder = list => list.sort((a, b) => byMembers(a.order, b.order)).map(x => { delete x.order; return x; });
    const warnings = [].concat(inOrder(wTee), inOrder(wCross), inOrder(nearList));
    const advisories = [].concat(inOrder(aTee), inOrder(aCross), inOrder(gapList));

    // a wire end just above the ground
    if (mesh.hasGround) for (const x of entries) {
      if (x.ground) continue;
      const ms = x.members.filter(m => m.k < 2), z = nodes[x.node].p[2];
      if (!ms.length) continue;
      const r = Math.max(...ms.map(m => (house(m.w) ? 0 : Math.abs(+wires[m.w].r) || 0)));
      if (!(z > 0 && z <= clamp(r, NEAR_MIN, NEAR_MAX))) continue;
      warnings.push({ code: 'near-ground', short: names(ms) + ', ' + mm(z) + ' above the ground',
        text: names(ms) + (ms.length === 1 ? ' is ' : ' are ') + mm(z) + ' above the ground and ' + (ms.length === 1 ? 'does' : 'do') + ' not touch it: not earthed. A wire end is earthed within ' + mm(GROUND_TOL) + ' of the ground.',
        ends: ms.map(tok), wires: wiresOf(ms.map(m => m.w)), distance: z, at: endPoint(ms[0]) });
    }

    // a source or load on an open wire end
    const openNode = new Set(entries.filter(x => x.open).map(x => x.node));
    // the wire end a position is on, as the solver places it (engine.js locate): begin, end, or the centre of a
    // one-segment wire (its begin); null for a centre inside a wire
    const endOf = pos => {
      const m = /^\s*w\s*(\d+)\s*([bce])/i.exec(String(pos));
      if (!m) return null;
      const wi = +m[1] - 1, segs = mesh.wireSegs[wi], where = m[2].toLowerCase();
      if (!segs || !segs.length || (where === 'c' && segs.length > 1)) return null;
      return { w: wi, k: where === 'e' ? 1 : 0 };
    };
    const port = (list, what) => (list || []).forEach((s, k) => {
      const e = endOf(s && s.pos);
      if (!e || !openNode.has(e.k ? rd.last[e.w] : rd.first[e.w])) return;
      const end = tok(e), pos = String(s.pos).trim(), name = (what === 'load' ? 'Load ' : 'Source ') + (k + 1);
      const item = { code: 'open-port', kind: what, index: k + 1, pos, wires: [wn(e.w)], ends: [end], short: name + ' on the open end ' + end,
        text: name + ' (' + pos + ') is on an open wire end' + (what === 'load' ? ': no current flows there, so it has no effect.' : ' and cannot be fed.') };
      // the solver gives this one itself when it solves ("Source … sits on a free wire end and cannot be fed.")
      if (what === 'source') item.solverWarns = true;
      warnings.push(item);
    });
    port(model.sources, 'source'); port(model.loads, 'load');

    const counts = { junctions: nJ, openEnds: nO, warnings: warnings.length, advisories: advisories.length, houseJunctions: hJ, houseOpenEnds: hO };
    return { mode: explicit ? 'explicit' : 'legacy', f: mesh.f, tolerance: TOL, junctions, openEnds,
      warnings: warnings.slice(0, LIST_MAX), advisories: advisories.slice(0, LIST_MAX), counts, canonical, signature: hash(canonical), approximate: !!mesh.unfitted };
  }

  // the mesh solve() uses; budget = { left: segments } bounds the extra meshes an over-size model needs (engine.js solvedMesh)
  function meshOf(model, f, budget) {
    const MM = root.MM;
    if (!MM) throw new Error('SWTopology needs the engine (engine.js) for the mesh of a model.');
    return MM.solvedMesh ? MM.solvedMesh(model, f, budget) : MM.buildMesh(model, f);
  }
  const budgetOf = opts => ({ left: opts && opts.fitWork >= 0 ? +opts.fitWork : FIT_WORK });
  function analyze(model, f, opts) {
    const budget = budgetOf(opts), mesh = meshOf(model, f, budget);
    const rep = ofMesh(model, mesh, opts);
    // opts.freqs: the other frequencies this model is solved at; one graph on all of them, or a warning that names the change
    if (opts && Array.isArray(opts.freqs)) {
      const others = opts.freqs.filter((x, i, a) => Math.abs(x - f) > 1e-9 && a.findIndex(y => Math.abs(y - x) < 1e-9) === i);
      const ac = across(model, [f].concat(others), { budget, first: { canonical: rep.canonical, approximate: rep.approximate } });
      rep.stable = ac.same; rep.frequencies = ac.signatures;
      if (ac.approximate) rep.approximate = true;
      if (!ac.same) {
        rep.warnings.unshift({ code: 'frequency-dependent', short: 'joined differently at ' + ac.diff.a + ' and ' + ac.diff.b + ' MHz', text: ac.text, a: ac.diff.a, b: ac.diff.b, onlyA: ac.diff.onlyA, onlyB: ac.diff.onlyB });
        rep.counts.warnings++;
      }
    }
    return rep;
  }
  const signature = (model, f, opts) => hash(graphOf(meshOf(model, f, budgetOf(opts))).canonical);
  // the electrical graph of a mesh alone (see the API above); for a mesh of pieces, in the model's wire numbers
  function graph(mesh, wireMap) {
    if (wireMap && (!Array.isArray(wireMap) || wireMap.length !== mesh.wireSegs.length || !wireMap.every(m => m && Number.isInteger(m.wire) && m.wire >= 0)))
      throw new Error('SWTopology.graph: the wire map must name a model wire for every wire of the mesh.');
    const canonical = graphOf(mesh, wireMap || null).canonical;
    return { canonical, signature: hash(canonical) };
  }

  function linesOf(x) {
    const t = typeof x === 'string' ? x : x && x.canonical;
    if (typeof t !== 'string' || t.split('\n')[0] !== FORMAT) throw new Error('SWTopology.compare needs two reports or two canonical texts.');
    return t.split('\n').slice(1);
  }
  function compare(a, b) {
    const la = linesOf(a), lb = linesOf(b);
    const only = (x, y) => {
      const left = new Map();
      y.forEach(l => left.set(l, (left.get(l) || 0) + 1));
      return x.filter(l => { const c = left.get(l) || 0; if (c) left.set(l, c - 1); return !c; });
    };
    const onlyA = only(la, lb), onlyB = only(lb, la);
    return { same: !onlyA.length && !onlyB.length, onlyA, onlyB };
  }
  // 'w2*+w3b' -> 'w3b on w2', 'w1*+w2*' -> 'w1 across w2', 'w1e+w2b' as it is
  function describe(id) {
    const parts = String(id).split('+'), inside = parts.filter(t => t.endsWith('*')).map(t => t.slice(0, -1)), ends = parts.filter(t => !t.endsWith('*'));
    return ends.length ? ends.join('+') + (inside.length ? ' on ' + inside.join(' and ') : '') : inside.join(' across ');
  }
  // one model at several frequencies: the first frequency whose graph differs from that of the first one is named
  // (opts.budget and opts.first are analyze()'s own: its work bound, and the graph it has already read at freqs[0])
  function across(model, freqs, opts) {
    const budget = (opts && opts.budget) || budgetOf(opts), first = opts && opts.first;
    let approximate = false;
    const list = (freqs || []).map((f, i) => {
      if (!i && first) { if (first.approximate) approximate = true; return { f, signature: hash(first.canonical), canonical: first.canonical }; }
      const mesh = meshOf(model, f, budget), canonical = graphOf(mesh).canonical;
      if (mesh.unfitted) approximate = true;
      return { f, signature: hash(canonical), canonical };
    });
    let diff = null, text = '';
    for (let i = 1; i < list.length && !diff; i++) {
      if (list[i].canonical === list[0].canonical) continue;
      const d = compare(list[0].canonical, list[i].canonical);
      diff = { a: list[0].f, b: list[i].f, onlyA: d.onlyA, onlyB: d.onlyB };
      const id = l => describe(l.split('|')[1]), joined = l => /[+*]/.test(l.split('|')[1]);
      const ja = d.onlyA.filter(joined).map(id), jb = d.onlyB.filter(joined).map(id);
      const some = (l, f) => l.slice(0, 4).join(', ') + (l.length > 4 ? ' …' : '') + ' only at ' + f + ' MHz';
      text = 'The wires are joined differently at ' + list[0].f + ' MHz and ' + list[i].f + ' MHz' + (ja.length || jb.length ? ': ' : '') +
        [ja.length ? some(ja, list[0].f) : '', jb.length ? some(jb, list[i].f) : ''].filter(Boolean).join(', ') +
        '. Results at these frequencies are for different antennas.';
    }
    return { same: !diff, signatures: list.map(x => ({ f: x.f, signature: x.signature })), diff, text, approximate };
  }
  function brief(items, each) {
    each = each > 0 ? each : 3;
    const groups = new Map();
    (items || []).forEach(x => { if (!groups.has(x.code)) groups.set(x.code, []); groups.get(x.code).push(x); });
    const out = [];
    groups.forEach(g => {
      g.slice(0, each).forEach(x => out.push(x.text));
      if (g.length > each) out.push('… and ' + (g.length - each) + ' more of that kind: ' + g.slice(each, each + 10).map(x => x.short).join('; ') + (g.length > each + 10 ? ' …' : '') + '.');
    });
    return out;
  }

  root.SWTopology = { analyze, ofMesh, signature, graph, compare, across, scan, brief, describe, hash,
    TOLERANCE: TOL, ON_WIRE, NEAR_MIN, NEAR_MAX, GAP, RADIUS_MAX, LIST_MAX, FIT_WORK, APPROXIMATE, FORMAT };
})(typeof globalThis !== 'undefined' ? globalThis : self);
