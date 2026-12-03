/* Sommerwire — Copyright (c) 2026 ON9PK Koen Van den Heuvel, Copyright (c) 2026 ON6URE Joeri Van Dooren (RF.Guru). MIT License (see LICENSE). */
/* Sommerwire mesh-convergence check — RF.Guru fork contribution. Opt-in, local only.
 *
 * A normal calculation solves one mesh. This module solves the same model on three meshes (the model as it is,
 * then twice and four times as fine) and reports how the feed impedance, the peak gain and, when a frequency
 * window is given, the resonance move between them. It never changes a normal solve: it only calls the public
 * engine API (MM.buildMesh, MM.solve, MM.makePattern, ...) with models it derives from the numeric model, and
 * nothing in engine.js knows about it. It is not loaded by the hosted MCP server and is never run automatically.
 *
 * What every level keeps of the model
 *   the junction rule    model.junctions === 'explicit' (wires joined at wire ends only) holds on every level and at
 *                        every frequency of a window. A targeted level is a mesh of one-segment wire pieces, whose
 *                        ends the solver joins wherever they meet: where that would join what the rule keeps apart,
 *                        the targeted check stops as unavailable and says so (it never reports such a level).
 *   measured loads       a load with a measured Z(f) table (type 3) is read from its table at the frequency of every
 *                        solve, on every level. The table is never extrapolated: a frequency window that leaves it is
 *                        not searched, and that is said before anything is solved for the window.
 *   the connection graph when topology.js is loaded (the page and the page's worker load it), the graph of every
 *                        level is the one the junction report shows (SWTopology.graph); see graphSignature below.
 *
 * What a verdict means
 *   converged         same connection graph at all levels, every gate met at the last refinement, and the change
 *                     shrinking (or under the settled floor, where a trend is not judged)
 *   unconverged       same graph, but a gate is exceeded at the last refinement or the change does not shrink
 *   topology-changed  the meshes do not connect the wires the same way: the levels are different antennas
 *   unstable          a level is not physical, a feed resistance changes sign, or a change over its gate grows
 *   unavailable       the check could not be made: over budget, a level no finer than the one before, a level
 *                     that failed, levels that report different sources, cancelled, ...
 * "Converged" is a statement about this solver on these meshes. The finest level is a fine comparison, not ground
 * truth: all levels share the thin-wire kernel, the source model and the ground model. The gates are the proposed
 * engineering gates of the model-accuracy study for named controls, not guarantees for arbitrary models.
 */
(function (root) {
  'use strict';

  /* Refinement levels as multiples of the model's own segmentation density. */
  const SCALES = Object.freeze([1, 2, 4]);
  /* Gates at the last refinement (level 2 -> level 3): impedance magnitude (%), impedance phase (degrees), gain (dB),
   * resonant frequency (%). floor: a change below this fraction of its gate counts as settled, whatever its trend
   * (a fixed-count mesh typically drifts by a few tenths of a percent per doubling without shrinking).
   * shrink: above the floor, the last change must be at most this fraction of the one before to count as shrinking;
   * a change that is larger than the one before by the same margin (1 / shrink) grows. In between it is neither.
   * The first three are the study's proposed gates; the resonance gate, the floor and the shrink margin are this
   * module's own choice. */
  const GATES = Object.freeze({ magPct: 2, phaseDeg: 2, gainDb: 0.15, resonancePct: 0.1, floor: 0.25, shrink: 0.9 });
  /* The engine solves at most this many unknowns; above it, it coarsens long passive wires or refuses. */
  const SOLVER_UNKNOWNS = 2500;
  const MIB = 1024 * 1024;
  /* Default budget of one check: unknowns of the finest level, matrix memory of one level, total solve time. */
  const BUDGET = Object.freeze({ unknowns: SOLVER_UNKNOWNS, memoryBytes: 512 * MIB, timeMs: 120000 });

  const num = (x, d) => (Number.isFinite(x) ? x.toFixed(d) : String(x));
  const mib = b => Math.round(b / MIB) + ' MiB';

  function budgetOf(b) {
    b = b || {};
    const pick = (v, dflt) => (Number.isFinite(v) && v > 0 ? v : dflt);
    return { unknowns: Math.min(SOLVER_UNKNOWNS, pick(b.unknowns, BUDGET.unknowns)), memoryBytes: pick(b.memoryBytes, BUDGET.memoryBytes), timeMs: pick(b.timeMs, BUDGET.timeMs) };
  }

  /* ---------- refinement levels ----------
   * A finer level divides every wire the way the model asks for, only denser: the two automatic densities
   * (lambda / dm1 at the ends, lambda / dm2 along the wire) are multiplied, and so is a fixed segment count.
   * Tapers stay tapers, so the fine segments at wire ends and junctions get finer too. Scale 1 returns the model
   * itself: level 1 is exactly the mesh of a normal calculation. */
  function scaleModel(model, s) {
    if (s === 1) return model;
    const seg = Object.assign({}, model.seg, { dm1: model.seg.dm1 * s, dm2: model.seg.dm2 * s });
    return Object.assign({}, model, { seg, wires: model.wires.map(w => (w.seg > 0 ? Object.assign({}, w, { seg: Math.ceil(w.seg * s - 1e-9) }) : w)) });
  }

  /* ---------- cost of a mesh, from its geometry alone ----------
   * The solver holds the N x N impedance matrix as two Float64Arrays and factors it in place: 16 N^2 bytes.
   * With Sommerfeld ground it also holds the M x M remainder matrix over the M half segments that carry a basis
   * function: 16 M^2 bytes more. Everything else is small next to these.
   * A model with a wire end on the ground is solved over the perfect image as a whole (the solver warns "Wires
   * touching the ground ..."), so it has no remainder matrix. tests/convergence-core.test.js holds this estimate
   * against the arrays the solver really allocates. */
  function usesSommerfeld(model, mesh) {
    const g = model.ground || {};
    return !!mesh.hasGround && g.type === 2 && (g.nf === undefined || g.nf === '' || g.nf === 'sommerfeld' || g.nf === 'somm-pec-test') && !mesh.nodes.some(nd => nd.ground);
  }
  function meshCost(mesh, model) {
    const N = mesh.bases.length;
    let halves = 0, bytes = 16 * N * N;
    if (usesSommerfeld(model, mesh)) {
      const used = new Set();
      mesh.bases.forEach(b => { if (b.a) used.add(b.a.half); if (b.b) used.add(b.b.half); });
      halves = used.size; bytes += 16 * halves * halves;
    }
    return { unknowns: N, segments: mesh.segs.length, halves, bytes };
  }

  /* ---------- provisional connection-graph signature ----------
   * Two meshes of one model are comparable only if they connect the wires the same way. The solver joins wire
   * ends and mesh nodes that coincide, so a refinement can add or lose a connection (a branch that starts on the
   * middle of an unbroken wire is connected only while that wire has a node there).
   *
   * The signature lists every structural node of the solved mesh: ground connections, wire ends (free or joined)
   * and nodes where different wires meet. A node is written as its incidences, each "w<wire><b|e|i>" for the
   * begin, the end or the interior of that wire, sorted, with "G:" in front for a ground node; the plain interior
   * nodes of a wire are left out, so refining a wire does not change the signature. There are no coordinates in it.
   * Equal keys mean the same graph; nothing else is read from a signature.
   *
   * This is a stand-in built from the actual solver mesh, used only where topology.js is not loaded (this file
   * alone, as in most of its tests). Where SWTopology.graph exists, the graph of a level is the topology lane's
   * canonical text instead (topologySignature below): the same electrical nodes the junction report lists, so the
   * check and the report cannot disagree about what is joined. The report says which was used (report.graph:
   * 'topology', 'provisional' or 'custom').
   * Another signature can still be given:
   *   - for one call, pass { signature: fn } to plan() / steps() / run();
   *   - for every call, SWConvergence.use({ signature: fn }) once after this file has loaded. A worker needs this
   *     form, because functions do not travel in a message: the page's worker is given its scripts through the
   *     sources of SWConvergenceUI.mount() (convergence-ui.js).
   * fn(mesh, wireMap, model) returns { key: string } (and may return more for its own diff); wireMap is null, or
   * for a targeted level maps each mesh wire to { wire, first, last } of the model wire it is a piece of. Give
   * { signatureDiff: fn(a, b, labels) -> [string] } with it for the wording of differences; without it a
   * difference is reported as "the connection graphs differ". use() without arguments restores the default: the
   * topology lane's graph where topology.js is loaded, this stand-in where it is not. */
  function graphSignature(mesh, wireMap) {
    const owner = new Array(mesh.segs.length), cls = new Array(mesh.segs.length);
    mesh.wireSegs.forEach((list, wi) => {
      const map = wireMap ? wireMap[wi] : null, wire = map ? map.wire : wi, first = map ? map.first : true, last = map ? map.last : true;
      list.forEach((s, k) => { owner[s] = wire; cls[s] = [k === 0 && first ? 'b' : 'i', k === list.length - 1 && last ? 'e' : 'i']; });
    });
    const nodes = [];
    mesh.nodes.forEach(nd => {
      const inc = nd.inc.map(i => ({ wire: owner[i.seg], c: cls[i.seg][i.isEnd ? 1 : 0] }));
      if (!inc.length && !nd.ground) return;
      if (!nd.ground && inc.length === 2 && inc[0].wire === inc[1].wire && inc[0].c === 'i' && inc[1].c === 'i') return;
      const parts = inc.map(i => 'w' + (i.wire + 1) + i.c).sort();
      nodes.push({ key: (nd.ground ? 'G:' : '') + parts.join('+'), ground: !!nd.ground, p: nd.p.slice() });
    });
    nodes.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    return { key: nodes.map(n => n.key).join(' | '), nodes };
  }
  const WHERE = { b: 'start', e: 'end', i: 'interior' };
  function describeNode(key) {
    const ground = key.startsWith('G:'), parts = [...new Set((ground ? key.slice(2) : key).split('+').filter(Boolean))];
    const names = parts.map(p => { const m = /^w(\d+)([bei])$/.exec(p); return m ? 'w' + m[1] + ' ' + WHERE[m[2]] : p; });
    if (ground) return 'ground + ' + names.join(' + ');
    return names.length === 1 ? 'free ' + names[0] : names.join(' + ');
  }
  /* The structural nodes that only one of two signatures has, in words. Empty when the graphs are the same. */
  function signatureDiff(a, b, labels) {
    const la = (labels && labels[0]) || 'first', lb = (labels && labels[1]) || 'second';
    if (!a || !b) return ['a signature is missing'];
    if (a.key === b.key) return [];
    if (!a.nodes || !b.nodes) return ['the connection graphs differ'];
    const count = new Map();
    a.nodes.forEach(n => count.set(n.key, (count.get(n.key) || 0) + 1));
    const onlyB = [];
    b.nodes.forEach(n => { const c = count.get(n.key) || 0; if (c > 0) count.set(n.key, c - 1); else onlyB.push(n.key); });
    const out = [];
    count.forEach((c, key) => { for (let i = 0; i < c; i++) out.push(la + ' only: ' + describeNode(key)); });
    onlyB.forEach(key => out.push(lb + ' only: ' + describeNode(key)));
    return out.length ? out : ['the connection graphs differ'];
  }

  /* A difference in words, never empty: whether two graphs differ is decided by their keys alone, so a wording
   * function that has nothing to say (or a replaced one that returns nothing) still leaves a line to show. */
  function inWords(diffOf, a, b, labels) {
    let lines = null;
    try { lines = diffOf(a, b, labels); } catch (e) { lines = null; }
    return Array.isArray(lines) && lines.length ? lines : [labels[1] + ': the connection graph differs from ' + labels[0]];
  }

  /* ---------- the topology lane's graph (topology.js), where it is loaded ----------
   * SWTopology.graph(mesh, wireMap) is the canonical text of the electrical nodes of a mesh, in the model's wire
   * numbers also for a mesh of pieces: 'N|w2*+w3b|3' is the begin of wire 3 on a mesh node inside wire 2. It does
   * not depend on segment counts, frequency or coordinates, and a wire lying on the ground is one entry however it
   * is cut (the stand-in above lists every ground node of such a wire, so refining it reads as a change).
   * The key is the whole text, so equal keys are the same graph exactly, not by a hash; SWTopology.hash(key) is the
   * signature the junction report shows. */
  const topologyLane = () => { const T = root.SWTopology; return T && typeof T.graph === 'function' && typeof T.compare === 'function' ? T : null; };
  function topologySignature(mesh, wireMap) {
    const g = topologyLane().graph(mesh, wireMap || null);
    return { key: g.canonical, canonical: g.canonical, id: g.signature };
  }
  /* The electrical nodes only one of two graphs has, in the junction report's words: "w3b on w2" (a wire end on a
   * mesh node inside another wire), "w1 across w2" (two wires on one mesh node), "w1e+w2b" (wire ends), with
   * "open" for a free end and "on the ground" for a ground contact. Joined nodes first; at most eight a side. */
  const DIFF_MAX = 8;
  function topologyDiff(a, b, labels) {
    const T = topologyLane(), la = (labels && labels[0]) || 'first', lb = (labels && labels[1]) || 'second';
    if (!a || !b || typeof a.canonical !== 'string' || typeof b.canonical !== 'string' || !T) return ['the connection graphs differ'];
    const d = T.compare(a.canonical, b.canonical), out = [];
    const joined = line => /[+*]/.test(line.split('|')[1] || '');
    const words = line => { const part = line.split('|'), id = T.describe(part[1]); return part.includes('G') ? id + ' on the ground' : part.includes('O') ? id + ' open' : id; };
    [[d.onlyA, la], [d.onlyB, lb]].forEach(side => {
      const lines = side[0].filter(joined).concat(side[0].filter(l => !joined(l)));
      lines.slice(0, DIFF_MAX).forEach(l => out.push(side[1] + ' only: ' + words(l)));
      if (lines.length > DIFF_MAX) out.push(side[1] + ' only: ' + (lines.length - DIFF_MAX) + ' more');
    });
    return out;
  }

  /* The signature in use. Until use() installs another: the topology lane's graph where topology.js is loaded, the
   * provisional one above where it is not (see graphSignature). */
  const active = { signature: null, signatureDiff: null };
  function use(impl) {
    const sig = impl && typeof impl.signature === 'function' ? impl.signature : null, diff = impl && typeof impl.signatureDiff === 'function' ? impl.signatureDiff : null;
    // one of the two alone keeps the provisional other, as before: a wording function written for the stand-in's
    // nodes is never handed another signature's data
    active.signature = sig || (diff ? graphSignature : null);
    active.signatureDiff = sig || diff ? diff || signatureDiff : null;
  }
  /* The signature and the wording of one call: given with the call, installed with use(), or the default. */
  function graphFor(opts) {
    const named = sigOf => (sigOf === topologySignature ? 'topology' : sigOf === graphSignature ? 'provisional' : 'custom');
    if (opts.signature) return { sigOf: opts.signature, diffOf: opts.signatureDiff || signatureDiff, source: named(opts.signature) };
    if (active.signature) return { sigOf: active.signature, diffOf: opts.signatureDiff || active.signatureDiff, source: named(active.signature) };
    return topologyLane() ? { sigOf: topologySignature, diffOf: opts.signatureDiff || topologyDiff, source: 'topology' }
      : { sigOf: graphSignature, diffOf: opts.signatureDiff || signatureDiff, source: 'provisional' };
  }

  /* ---------- plan: what the three levels cost, before anything is solved ----------
   * Builds the meshes (geometry only, no matrices) and checks them against the budget. A level over the solver's
   * own limit is never accepted: the solver would coarsen that mesh or refuse it, so it would not be a refinement.
   * Planning stops at the first level over the unknown limit; finer ones are larger still.
   * With a frequency window (opts.window) every level is also meshed at both ends of the window, because the
   * automatic segmentation follows the wavelength: the budget applies to the largest of these meshes
   * (maxUnknowns, maxBytes) and the connection graph must be the same on all of them. */
  const fmtF = fq => String(+fq.toFixed(4));
  /* Segments of every model wire in a mesh. A targeted mesh is made of pieces: its wire map says whose they are. */
  function wireCounts(mesh, wireMap, n) {
    const out = new Array(n).fill(0);
    mesh.wireSegs.forEach((list, i) => { const w = wireMap ? wireMap[i].wire : i; if (w < n) out[w] += list.length; });
    return out;
  }
  // Identify the driven gaps and the load/line attachments on the returned mesh. A half or
  // piece number can change on refinement. Its original wire, oriented side and point must agree.
  function terminalSnapshot(engine, res, lm, original) {
    const ports = [], rows = new Map();
    let issue = '';
    lm.model.sources.forEach((s, i) => rows.set(s.pos, rows.has(s.pos) ? -1 : i));
    function record(label, spec, originalSpec, active, stampedHalf) {
      const loc = engine.locate(res.mesh, spec), pos = engine.parsePos(originalSpec);
      if (!loc || !pos) { issue = 'Cannot locate ' + label + '.'; return; }
      const sg = res.mesh.segs[loc.seg], end = loc.half % 2, wire = lm.wireMap ? lm.wireMap[sg.wire].wire : sg.wire;
      const at = end ? sg.p1 : sg.p0;
      if (wire !== pos.wire || !at.every(Number.isFinite) || (stampedHalf !== undefined && stampedHalf !== loc.half)) {
        issue = 'Cannot match ' + label + ' to its original wire.'; return;
      }
      ports.push({ label, wire, end, at, active });
    }
    const sources = res.sources.map(sr => {
      const index = rows.get(sr.spec), source = original.sources[index];
      if (!source) issue = 'Cannot identify a unique source row for ' + sr.spec + '.';
      else record('source ' + (index + 1) + ' (' + source.pos + ')', sr.spec, source.pos, true);
      return { index, spec: source ? source.pos : null, R: sr.Rant, X: sr.Xant };
    });
    for (const load of res.powerTerms.loads) {
      const i = load.index, spec = original.loads[i].pos;
      record('load ' + (i + 1) + ' (' + spec + ')', lm.model.loads[i].pos, spec, load.on, load.half);
    }
    for (const line of res.powerTerms.lines) {
      const i = line.index;
      for (const end of ['p1', 'p2']) {
        const spec = original.tls[i][end];
        record('line ' + (i + 1) + ' ' + end + ' (' + spec + ')', lm.model.tls[i][end], spec, true);
      }
    }
    return { sources, ports, issue };
  }

  function attachmentIssue(base, next, model) {
    if (base.length !== next.length) return 'The solved sets of source, load or line attachments differ.';
    for (let i = 0; i < base.length; i++) {
      const a = base[i], b = next[i], w = model.wires[a.wire];
      // Allow accumulated floating-point roundoff when a wire is cut into pieces at its mesh nodes.
      const extent = Math.max(1, ...a.at.map(Math.abs), Math.hypot(w.x2 - w.x1, w.y2 - w.y1, w.z2 - w.z1));
      if (a.label !== b.label || a.wire !== b.wire || a.end !== b.end || a.active !== b.active ||
          a.at.some((v, j) => Math.abs(v - b.at[j]) > 1e-12 * extent)) {
        return 'The physical attachment for ' + a.label + ' differs from level 1.';
      }
    }
    return '';
  }

  function windowOf(opts) {
    const w = opts && opts.window;
    if (!w) return null;
    const from = +w.from, to = +w.to, int = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, Math.round(+v))) : d);
    if (!(from > 0) || !(to > from)) return { error: 'The frequency window must run from a lower to a higher frequency.' };
    return { from, to, points: int(opts.windowPoints, 3, 21, 5), iterations: int(opts.windowIterations, 1, 20, 6) };
  }
  function plan(model, f, opts) {
    opts = opts || {};
    const engine = opts.engine || root.MM, budget = budgetOf(opts.budget), scales = opts.scales || SCALES;
    const graph = graphFor(opts), sigOf = graph.sigOf, diffOf = graph.diffOf;
    const win = windowOf(opts), freqs = win && !win.error ? [f, win.from, win.to] : [f];
    const levelModel = opts.levelModel || ((k, fq) => ({ model: scaleModel(model, scales[k]), wireMap: null }));
    const levels = [], reasons = [], diff = [];
    let first = null, equivalent = true, stop = false;
    scales.forEach((s, i) => {
      const name = 'Level ' + (i + 1);
      if (stop) { levels.push({ scale: s, planned: false }); return; }
      const lv = { scale: s, planned: true, maxUnknowns: 0, maxBytes: 0, maxAt: f, maxBytesAt: f };
      try {
        freqs.forEach((fq, q) => {
          const lm = levelModel(i, fq), mesh = engine.buildMesh(lm.model, fq), cost = meshCost(mesh, lm.model), sig = sigOf(mesh, lm.wireMap, lm.model);
          if (q === 0) Object.assign(lv, cost, { signature: sig.key, wireSegments: wireCounts(mesh, lm.wireMap, model.wires.length) });
          if (cost.unknowns > lv.maxUnknowns) { lv.maxUnknowns = cost.unknowns; lv.maxAt = fq; }
          if (cost.bytes > lv.maxBytes) { lv.maxBytes = cost.bytes; lv.maxBytesAt = fq; }
          if (!first) first = sig;
          else if (sig.key !== first.key) {
            // differs: this level does not connect the wires as level 1 does at the calculation frequency (pieces: on a mesh of wire pieces)
            equivalent = false; lv.differs = true; if (lm.wireMap) lv.pieces = true;
            if (diff.length < 12) inWords(diffOf, first, sig, ['level 1', 'level ' + (i + 1) + (q ? ' at ' + fmtF(fq) + ' MHz' : '')]).forEach(d => diff.push(d));
          }
        });
      } catch (e) {
        levels.push({ scale: s, planned: false, error: String((e && e.message) || e) }); reasons.push(name + ' cannot be meshed: ' + ((e && e.message) || e)); stop = true; return;
      }
      levels.push(lv);
      if (lv.unknowns === 0) { reasons.push(name + ' has no connected current path.'); stop = true; return; }
      // a level must be finer than the one before, or the levels would be compared with themselves
      const before = i > 0 ? levels[i - 1].wireSegments : null;
      if (before && !lv.wireSegments.some((c, w) => c > before[w])) {
        reasons.push(name + ' is no finer than level ' + i + ': no wire gets more segments, so the levels cannot be compared. A wire keeps its segments when it has Seg 0 and is ' +
          'shorter than the longest segment, or when it is too short or too thick to cut further; give such wires a taper (Seg -1) or a fixed segment count.');
        stop = true; return;
      }
      // with a window the largest mesh can be the one of another frequency than the rows of the level show
      const needs = name + ' needs ' + lv.maxUnknowns + ' unknowns' + (lv.maxAt !== f ? ' at ' + fmtF(lv.maxAt) + ' MHz (' + lv.unknowns + ' at ' + fmtF(f) + ' MHz)' : '');
      if (lv.maxUnknowns > SOLVER_UNKNOWNS) {
        reasons.push(needs + ', over the solver limit of ' + SOLVER_UNKNOWNS + ': the solver would coarsen or refuse that mesh, so it would not be a refinement.');
        stop = true; return;
      }
      if (lv.maxUnknowns > budget.unknowns) { reasons.push(needs + '; the budget is ' + budget.unknowns + '.'); stop = true; return; }
      if (lv.maxBytes > budget.memoryBytes) reasons.push(name + ' needs about ' + mib(lv.maxBytes) + ' of matrix memory' + (lv.maxBytesAt !== f ? ' at ' + fmtF(lv.maxBytesAt) + ' MHz' : '') + '; the budget is ' + mib(budget.memoryBytes) + '.');
    });
    // wires that have no more segments on the finest planned level than on the first: no level tests them
    const counted = levels.filter(l => l.wireSegments), unrefined = [];
    if (counted.length > 1) counted[0].wireSegments.forEach((c, w) => { if (c > 0 && counted[counted.length - 1].wireSegments[w] <= c) unrefined.push(w); });
    return { policy: 'uniform', f, scales: scales.slice(), levels, budget, fits: reasons.length === 0, equivalent, diff, reasons, unrefined, graph: graph.source };
  }

  /* ---------- verdict ----------
   * levels[k]: { ok, sources: [{ R, X }], pin, gain, gainRef, signature, equivalent, warnings } for a solved level
   * (gain: peak gain in dBi; gainRef: gain in the direction of level 1's peak), or { ok: false, error }.
   * Order of the rules: a changed graph first (never converged), then non-physical or diverging results, then
   * missing levels, then the gates. */
  const NOT_RUN = 'not run';                 // the error of a level that was never started
  const notRun = list => 'Level' + (list.length > 1 ? 's ' : ' ') + (list.length > 1 ? list.slice(0, -1).map(k => k + 1).join(', ') + ' and ' : '') + (list[list.length - 1] + 1) + (list.length > 1 ? ' were' : ' was') + ' not run.';
  function compare(levels, opts) {
    const gates = Object.assign({}, GATES, opts && opts.gates);
    const n = levels.length, solved = levels.map(l => !!(l && l.ok)), reasons = [], steps = [];
    const many = levels.some(l => l && l.ok && l.sources.length > 1);
    const sourceRows = levels.find(l => l && l.ok)?.sources;
    const src = j => (many ? ' of source ' + ((sourceRows[j]?.index ?? j) + 1) : '');
    const out = (verdict, comparable = false) => ({ verdict, reasons, steps: opts?.requireComparable && !comparable ? [] : steps, gates });

    // steps between consecutive solved levels
    for (let k = 1; k < n; k++) {
      if (!solved[k] || !solved[k - 1]) continue;
      const a = levels[k - 1], b = levels[k], per = [];
      for (let j = 0; j < Math.min(a.sources.length, b.sources.length); j++) {
        const za = a.sources[j], zb = b.sources[j], ma = Math.hypot(za.R, za.X), mb = Math.hypot(zb.R, zb.X);
        const dZ = Math.hypot(zb.R - za.R, zb.X - za.X);
        // a source at 0 V has 0 ohm on both levels: no change, not 0 / 0
        per.push(ma === 0 && mb === 0 ? { dZ: 0, relPct: 0, magPct: 0, phaseDeg: 0 } : { dZ, relPct: 100 * dZ / mb, magPct: 100 * (mb - ma) / ma,
          phaseDeg: Math.atan2(zb.X * za.R - zb.R * za.X, zb.R * za.R + zb.X * za.X) * 180 / Math.PI });
      }
      const worst = key => per.reduce((w, p) => (Number.isNaN(p[key]) || (w !== null && Math.abs(p[key]) <= Math.abs(w[key])) ? w : p), null);
      const st = { from: k - 1, to: k, sources: per, gainDb: b.gain - a.gain, gainRefDb: b.gainRef - a.gainRef };
      ['dZ', 'relPct', 'magPct', 'phaseDeg'].forEach(key => { const w = worst(key); st[key] = w ? w[key] : NaN; });
      steps.push(st);
    }

    // 1. the connection graph
    const ref = solved[0] ? levels[0] : null, changed = [];
    for (let k = 0; k < n; k++) if (solved[k] && ((ref && levels[k].signature !== ref.signature) || levels[k].equivalent === false)) changed.push(k);
    if (changed.length) {
      // level 1 itself is in the list when one of its own window solves connected the wires differently
      const others = changed.filter(k => k > 0), self = changed[0] === 0;
      const than = others.length ? 'Level' + (others.length > 1 ? 's ' : ' ') + others.map(k => k + 1).join(' and ') + (others.length > 1 ? ' connect' : ' connects') + ' the wires differently than level 1' : '';
      reasons.push((than ? than + (self ? ', and level 1 does not connect them' : '') : 'Level 1 does not connect the wires') + (self ? ' the same way at every frequency of the window' : '') +
        '. The meshes are different antennas, so their results are not a convergence series.');
      return out('topology-changed');
    }

    // 2. results that are not physical
    let unstable = false;
    for (let k = 0; k < n; k++) {
      if (!solved[k]) continue;
      const l = levels[k], finite = l.sources.every(s => Number.isFinite(s.R) && Number.isFinite(s.X)) && Number.isFinite(l.gain);
      if (!finite) { reasons.push('Level ' + (k + 1) + ' did not give finite numbers.'); unstable = true; }
      else if ((Number.isFinite(l.pin) && l.pin <= 0) || (l.sources.length === 1 && l.sources[0].R < 0)) {
        reasons.push('Level ' + (k + 1) + ' is not physical: the antenna takes no net power from its source' + (l.sources.length > 1 ? 's' : '') + ' (negative feed resistance).'); unstable = true;
      }
    }
    const count = Math.min.apply(null, levels.filter(l => l && l.ok).map(l => l.sources.length).concat([Infinity]));
    for (let j = 0; j < count && Number.isFinite(count); j++) {
      const signs = levels.filter(l => l && l.ok).map(l => Math.sign(l.sources[j].R)).filter(s => s !== 0 && !Number.isNaN(s));
      if (signs.some(s => s !== signs[0])) { reasons.push('The feed resistance' + src(j) + ' changes sign between levels.'); unstable = true; }
    }
    if (unstable) return out('unstable');

    // 3. the same sources on every level, and all levels, are needed for a verdict
    const base = solved.indexOf(true), odd = [];
    for (let k = 0; k < n; k++) if (solved[k] && levels[k].sources.length !== levels[base].sources.length) odd.push(k);
    if (odd.length) {
      const groups = new Map();
      odd.forEach(k => { const c = levels[k].sources.length; groups.set(c, (groups.get(c) || []).concat(k)); });
      groups.forEach((list, c) => reasons.push('Level' + (list.length > 1 ? 's ' : ' ') + list.map(k => k + 1).join(' and ') + (list.length > 1 ? ' have ' : ' has ') + c + ' source' + (c === 1 ? '' : 's') +
        ' where level ' + (base + 1) + ' has ' + levels[base].sources.length + ', so the levels cannot be compared source by source.'));
      return out('unavailable');
    }
    const missing = solved.map((ok, k) => (ok ? -1 : k)).filter(k => k >= 0);
    if (missing.length || n < 3) {
      // a level that failed gives its error; levels that never started share one sentence
      const idle = missing.filter(k => levels[k] && levels[k].error === NOT_RUN);
      missing.filter(k => !idle.includes(k)).forEach(k => reasons.push('Level ' + (k + 1) + ' was not solved' + (levels[k] && levels[k].error ? ': ' + levels[k].error : '.')));
      if (idle.length) reasons.push(notRun(idle));
      if (!missing.length) reasons.push('Three levels are needed.');
      // No verdict from fewer levels. When every missing level was never started (the budget or the time estimate
      // stopped the check before it), the changes between the solved levels, which passed the rules above, are kept;
      // after a level that failed they are not.
      return out('unavailable', missing.length > 0 && idle.length === missing.length);
    }

    // 4. gates at the last refinement, and the trend over the two refinements
    const last = steps[steps.length - 1], prev = steps[steps.length - 2];
    const shrinks = (now, before) => now <= gates.shrink * before, grows = (now, before) => !shrinks(now, before) && now * gates.shrink >= before;
    const over = [], drift = [], grow = [], floorPct = gates.floor * gates.magPct;
    last.sources.forEach((p, j) => {
      const q = prev.sources[j], overMag = Math.abs(p.magPct) > gates.magPct, overPhase = Math.abs(p.phaseDeg) > gates.phaseDeg;
      if (overMag) over.push('The impedance magnitude' + src(j) + ' changed by ' + num(Math.abs(p.magPct), 2) + ' % at the last refinement (gate ' + gates.magPct + ' %).');
      if (overPhase) over.push('The impedance phase' + src(j) + ' changed by ' + num(Math.abs(p.phaseDeg), 2) + '° at the last refinement (gate ' + gates.phaseDeg + '°).');
      if ((overMag || overPhase) && grows(p.dZ, q.dZ)) grow.push('The impedance change' + src(j) + ' grows with refinement: ' + num(q.dZ, 3) + ' Ω, then ' + num(p.dZ, 3) + ' Ω.');
      else if (!shrinks(p.dZ, q.dZ) && p.relPct > floorPct) drift.push('The impedance change' + src(j) + ' did not shrink with refinement: ' + num(q.dZ, 3) + ' Ω, then ' + num(p.dZ, 3) + ' Ω.');
    });
    [['gainDb', 'peak gain'], ['gainRefDb', 'gain in the direction of the level 1 peak']].forEach(pair => {
      const g = Math.abs(last[pair[0]]), g0 = Math.abs(prev[pair[0]]), isOver = g > gates.gainDb;
      if (isOver) over.push('The ' + pair[1] + ' changed by ' + num(g, 2) + ' dB at the last refinement (gate ' + gates.gainDb + ' dB).');
      if (isOver && grows(g, g0)) grow.push('The change of the ' + pair[1] + ' grows with refinement: ' + num(g0, 2) + ' dB, then ' + num(g, 2) + ' dB.');
      else if (!shrinks(g, g0) && g > gates.floor * gates.gainDb) drift.push('The change of the ' + pair[1] + ' did not shrink with refinement: ' + num(g0, 3) + ' dB, then ' + num(g, 3) + ' dB.');
    });
    if (grow.length) { over.concat(grow).forEach(r => reasons.push(r)); return out('unstable', true); }
    if (over.length || drift.length) {
      over.concat(drift).forEach(r => reasons.push(r));
      if (!over.length) reasons.push('The last refinement is inside the gates, but three levels that do not settle are not evidence of convergence.');
      return out('unconverged', true);
    }
    // what the change of the source that moved most did: above the floor it shrank, or the check would have stopped above
    let lead = 0;
    last.sources.forEach((p, j) => { if (p.relPct > last.sources[lead].relPct) lead = j; });
    const p = last.sources[lead], q = prev.sources[lead], change = 'impedance change' + src(lead), ohms = v => num(v, 3) + ' Ω';
    reasons.push('The last refinement changed the impedance magnitude by ' + num(Math.abs(last.magPct), 2) + ' %, its phase by ' + num(Math.abs(last.phaseDeg), 2) +
      '° and the peak gain by ' + num(Math.abs(last.gainDb), 3) + ' dB: inside the gates (' + gates.magPct + ' %, ' + gates.phaseDeg + '°, ' + gates.gainDb + ' dB)' +
      (p.relPct > floorPct ? ', and the ' + change + ' shrank from ' + ohms(q.dZ) + ' to ' + ohms(p.dZ) + '.'
        : '. The ' + change + ' went from ' + ohms(q.dZ) + ' to ' + ohms(p.dZ) + ', under ' + +floorPct.toFixed(3) + ' % of |Z|, where a trend is not judged.'));
    return out('converged', true);
  }

  /* ---------- targeted refinement ----------
   * "Refine junctions, active arms and close conductors before quiet radials." A wire keeps the mesh it has only
   * if it is quiet: no source, load or line on it, a peak current under a tenth of the largest current in the
   * model (taken from the solved level 1), and no other wire running close along a quarter or more of its length.
   * Every other wire gets the nodes that the uniform level would give it. Sixteen radials that each carry a
   * sixteenth of the base current are quiet; four radials are not.
   *
   * The solver has no per-wire density, so a mixed mesh is handed to it through its public API as an explicit
   * mesh: every segment becomes a wire of one segment, with the ports moved to the piece that holds them. The
   * solver's own node matching then rebuilds exactly that mesh (tests/convergence-targeted.test.js checks that
   * this reproduces a normal solve to rounding). Not available with a boom correction, which the solver applies
   * to whole elements.
   *
   * What a targeted check cannot say: the wires left as they are stay untested. */

  /* Node positions of every wire of a mesh, in model coordinates (the mesh carries the ground height in z). */
  function wireNodes(mesh) {
    const H = mesh.H || 0;
    return mesh.wireSegs.map(list => (list.length ? [mesh.segs[list[0]].p0].concat(list.map(si => mesh.segs[si].p1)).map(q => [q[0], q[1], q[2] - H]) : null));
  }
  /* The model with wire i cut at nodes[i] (a wire without nodes is kept as it is). meshFor(i) is the mesh those
   * nodes came from: a port at a wire centre sits where the solver puts it on that mesh. Returns the model, a
   * wire map for graphSignature (wireMap[piece] = { wire, first, last }) and ports: for every port position of
   * the returned model, the position it has in the model that was given.
   * A port on a wire the model does not have is one the solver ignores; it is moved to a wire number that no
   * piece has, so that it stays ignored instead of landing on a piece that happens to carry its number. */
  function explicitModel(model, nodes, meshFor, engine) {
    engine = engine || root.MM;
    const wires = [], wireMap = [], pieces = [];
    model.wires.forEach((w, i) => {
      const nd = nodes[i]; pieces[i] = [];
      if (!nd || nd.length < 2) { pieces[i].push(wires.length); wires.push(Object.assign({}, w)); wireMap.push({ wire: i, first: true, last: true }); return; }
      for (let k = 0; k + 1 < nd.length; k++) {
        pieces[i].push(wires.length);
        wires.push({ x1: nd[k][0], y1: nd[k][1], z1: nd[k][2], x2: nd[k + 1][0], y2: nd[k + 1][1], z2: nd[k + 1][2], r: w.r, seg: 1 });
        wireMap.push({ wire: i, first: k === 0, last: k + 2 === nd.length });
      }
    });
    const ports = {};
    const nowhere = pos => 'w' + (wires.length + 1 + pos.wire) + pos.where;
    const place = (spec, pos) => {
      const nd = nodes[pos.wire], own = pieces[pos.wire];
      if (!own) return nowhere(pos);
      if (!nd || nd.length < 2) return 'w' + (own[0] + 1) + pos.where;
      if (pos.where === 'b') return 'w' + (own[0] + 1) + 'b';
      if (pos.where === 'e') return 'w' + (own[own.length - 1] + 1) + 'e';
      const mesh = meshFor(pos.wire), pt = engine.portPoint(mesh, spec);
      if (!pt) return nowhere(pos);
      const H = mesh.H || 0;
      let best = 0, bd = Infinity;
      nd.forEach((q, k) => { const d = Math.hypot(q[0] - pt[0], q[1] - pt[1], q[2] + H - pt[2]); if (d < bd) { bd = d; best = k; } });
      return best === 0 ? 'w' + (own[0] + 1) + 'b' : 'w' + (own[best - 1] + 1) + 'e';
    };
    const remap = spec => {
      const pos = engine.parsePos(spec);
      if (!pos) return spec;                     // not a position: the solver ignores it either way
      const to = place(spec, pos);
      if (!(to in ports)) ports[to] = String(spec);
      return to;
    };
    const out = Object.assign({}, model, { wires,
      sources: (model.sources || []).map(x => Object.assign({}, x, { pos: remap(x.pos) })),
      loads: (model.loads || []).map(x => Object.assign({}, x, { pos: remap(x.pos) })),
      tls: (model.tls || []).map(x => Object.assign({}, x, { p1: remap(x.p1), p2: remap(x.p2) })) });
    if (model.ins && Array.isArray(model.ins.wires)) out.ins = Object.assign({}, model.ins, { wires: model.ins.wires.reduce((all, i) => all.concat(pieces[i] || []), []) });
    return { model: out, wireMap, ports };
  }

  /* Solver warnings of a mesh made of pieces name the pieces. This puts the model's own wire numbers and port
   * positions back ("Wire 58 has zero length." is wire 3 of the model) and drops what then repeats. The solver
   * lists only the first few wires of a remark, so on pieces the same remark can show fewer of the model's wires
   * than it does on level 1: a warning that level 1 gave too (known), wire numbers aside, is given in level 1's
   * words. The pieces lie on the model's wires and connect as they do, so it is the same remark. */
  const warningShape = w => String(w).replace(/\bw\d+[bce]?\b/g, 'w#').replace(/\bWire \d+\b/g, 'Wire #').replace(/w#(?:, w#)*(?: …)?/g, 'w#');
  function ownWarnings(list, lm, known) {
    if (!lm || !lm.wireMap) return list.slice();
    const wire = n => (lm.wireMap[n - 1] ? lm.wireMap[n - 1].wire + 1 : n), ports = lm.ports || {}, out = [];
    const asKnown = new Map((known || []).map(w => [warningShape(w), w]));
    list.forEach(w => {
      let t = String(w).replace(/\bw(\d+)([bce]?)\b/g, (all, n, where) => (where ? (all in ports ? ports[all] : 'w' + wire(+n) + where) : 'w' + wire(+n)))
        .replace(/\bWire (\d+)\b/g, (all, n) => 'Wire ' + wire(+n))
        .replace(/w\d+(?:, w\d+)+/g, names => [...new Set(names.split(', '))].join(', '));
      if (asKnown.has(warningShape(t))) t = asKnown.get(warningShape(t));
      if (!out.includes(t)) out.push(t);
    });
    return out;
  }

  /* Pairs of wires that run close alongside each other: closer than one segment length (the longer of the two
   * facing segments) over at least a quarter of either wire. Alongside means that a segment has the other wire
   * beside it, not ahead of it: wires that continue each other in one line are not a pair. Wires that meet at a
   * junction and part at more than ten degrees are not a pair either: they are close only where every junction
   * is. Each pair: a, b (wire indices), gap (smallest distance, m), fracA / fracB (share of each wire that is
   * close), segA / segB (mean segment length there), unequal (the two are cut differently). Longest overlap first. */
  function closePairs(mesh, opts) {
    const factor = (opts && opts.closeFactor) || 1, share = (opts && opts.closeFraction) || 0.25, segs = mesh.segs, W = mesh.wireSegs.length;
    const info = mesh.wireSegs.map(list => {
      if (!list.length) return null;
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], nodes = new Set();
      let total = 0, longest = 0;
      list.forEach(si => {
        const sg = segs[si]; total += sg.len; longest = Math.max(longest, sg.len); nodes.add(sg.n0); nodes.add(sg.n1);
        [sg.p0, sg.p1].forEach(q => { for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], q[c]); hi[c] = Math.max(hi[c], q[c]); } });
      });
      return { list, lo, hi, nodes, total, longest, dir: segs[list[0]].dir };
    });
    // distance from q to a segment that q lies beside: the foot of the perpendicular is on the segment itself
    const distTo = (q, sg) => {
      const ax = sg.p1[0] - sg.p0[0], ay = sg.p1[1] - sg.p0[1], az = sg.p1[2] - sg.p0[2];
      const t = ((q[0] - sg.p0[0]) * ax + (q[1] - sg.p0[1]) * ay + (q[2] - sg.p0[2]) * az) / (ax * ax + ay * ay + az * az);
      if (!(t >= -1e-9 && t <= 1 + 1e-9)) return Infinity;
      return Math.hypot(q[0] - sg.p0[0] - t * ax, q[1] - sg.p0[1] - t * ay, q[2] - sg.p0[2] - t * az);
    };
    const side = (A, B) => {                      // how much of A lies close to B
      let close = 0, gap = Infinity, sum = 0, n = 0;
      A.list.forEach(si => {
        const sg = segs[si]; let d = Infinity, facing = 0;
        B.list.forEach(sj => { const dd = distTo(sg.mid, segs[sj]); if (dd < d) { d = dd; facing = segs[sj].len; } });
        if (d < factor * Math.max(sg.len, facing)) { close += sg.len; gap = Math.min(gap, d); sum += sg.len; n++; }
      });
      return { close, gap, seg: n ? sum / n : 0 };
    };
    const out = [];
    for (let a = 0; a < W; a++) for (let b = a + 1; b < W; b++) {
      const A = info[a], B = info[b];
      if (!A || !B) continue;
      const reach = factor * Math.max(A.longest, B.longest);
      if ([0, 1, 2].some(c => A.lo[c] - reach > B.hi[c] || B.lo[c] - reach > A.hi[c])) continue;
      let shared = false; A.nodes.forEach(nd => { if (B.nodes.has(nd)) shared = true; });
      if (shared && Math.abs(A.dir[0] * B.dir[0] + A.dir[1] * B.dir[1] + A.dir[2] * B.dir[2]) < Math.cos(10 * Math.PI / 180)) continue;
      const sa = side(A, B), sb = side(B, A), fracA = sa.close / A.total, fracB = sb.close / B.total;
      if (fracA < share && fracB < share) continue;
      const segA = sa.seg || sb.seg, segB = sb.seg || sa.seg;
      out.push({ a, b, gap: Math.min(sa.gap, sb.gap), fracA, fracB, overlap: Math.max(sa.close, sb.close), segA, segB, unequal: Math.max(segA, segB) > 1.5 * Math.min(segA, segB) });
    }
    return out.sort((x, y) => y.overlap - x.overlap);
  }

  /* Which wires a targeted check refines, from the solved model as it is (res = engine.solve(model, f)).
   * why[i] lists the reasons for wire i: 'port', 'current', 'close'; a wire without a reason is quiet.
   * 'close' goes by the wire's own length: a wire is refined when a quarter or more of it runs close to another
   * wire. The other wire of that pair is not refined for it (every radial of a DX Commander starts a few
   * centimetres under a hub wire; refining both sides of such pairs would refine every radial). beside lists the
   * quiet wires this leaves next to a refined one: there the facing segments are cut differently on the finer
   * levels, which the report says. */
  function classify(model, f, res, opts) {
    opts = opts || {};
    const engine = opts.engine || root.MM, threshold = opts.activeFraction > 0 ? opts.activeFraction : 0.1, share = opts.closeFraction || 0.25;
    const mesh = res.mesh, W = model.wires.length, why = Array.from({ length: W }, () => []);
    const peak = mesh.wireSegs.map(list => list.reduce((m, si) => Math.max(m, res.segCur[si].mag), 0)), top = peak.reduce((m, v) => Math.max(m, v), 0);
    const current = peak.map(v => (top > 0 ? v / top : 0));
    const port = spec => { const pos = engine.parsePos(spec); if (pos && why[pos.wire] && !why[pos.wire].includes('port')) why[pos.wire].push('port'); };
    (model.sources || []).forEach(x => port(x.pos)); (model.loads || []).forEach(x => port(x.pos)); (model.tls || []).forEach(x => { port(x.p1); port(x.p2); });
    current.forEach((c, i) => { if (c >= threshold && mesh.wireSegs[i].length) why[i].push('current'); });
    const pairs = closePairs(mesh, opts);
    pairs.forEach(pr => { if (pr.fracA >= share && !why[pr.a].includes('close')) why[pr.a].push('close'); if (pr.fracB >= share && !why[pr.b].includes('close')) why[pr.b].push('close'); });
    const refine = why.map((w, i) => w.length > 0 && mesh.wireSegs[i].length > 0);
    const beside = [];
    pairs.forEach(pr => [[pr.a, pr.b], [pr.b, pr.a]].forEach(ab => { if (!refine[ab[0]] && refine[ab[1]] && !beside.includes(ab[0])) beside.push(ab[0]); }));
    beside.sort((x, y) => x - y);
    return { refine, why, current, threshold, refined: refine.map((r, i) => (r ? i : -1)).filter(i => i >= 0), quiet: refine.map((r, i) => (r ? -1 : i)).filter(i => i >= 0), beside, closePairs: pairs };
  }
  /* "w1–w19, w22" for a sorted list of wire indices. */
  function wireList(list) {
    const out = [];
    for (let i = 0; i < list.length; i++) {
      let j = i; while (j + 1 < list.length && list[j + 1] === list[j] + 1) j++;
      out.push('w' + (list[i] + 1) + (j > i ? (j === i + 1 ? ', w' : '–w') + (list[j] + 1) : '')); i = j;
    }
    return out.join(', ');
  }
  const metres = v => +v.toPrecision(3) + ' m';

  /* ---------- resonance verdict ----------
   * Only when a window was given. The resonant frequency must have been found on every level; its relative change
   * is gated at the last refinement like the impedance. A window that holds no crossing of X = 0, or several, is
   * reported as such and leaves the impedance and gain verdict standing. */
  function resonanceVerdict(report, win, scales, gates) {
    const rz = { window: win.error ? null : { from: win.from, to: win.to }, points: win.points || 0, iterations: win.iterations || 0, levels: [], steps: [], verdict: 'unavailable', reasons: [] };
    report.resonance = rz;
    const note = () => { if (!report.cancelled && report.levels.length) report.notes.push('Resonance was not compared: ' + rz.reasons.join(' ')); };
    if (win.error) { rz.reasons.push(win.error); note(); return; }
    const span = fmtF(win.from) + ' and ' + fmtF(win.to) + ' MHz';
    rz.levels = scales.map((s, k) => {
      const l = report.levels[k], r = l && l.ok && l.resonance;
      return r ? { status: r.status, f: r.f, x: r.x, rising: r.rising, resolved: r.resolved, solves: r.solves, count: r.count, error: r.error } : { status: 'missing' };
    });
    const all = st => rz.levels.every(r => r.status === st);
    if (all('none')) rz.reasons.push('There is no resonance (X = 0) between ' + span + ' on any level.');
    else if (all('several')) rz.reasons.push('Every level has several crossings of X = 0 between ' + span + '; narrow the window to one resonance.');
    else rz.levels.forEach((r, k) => {
      const name = 'Level ' + (k + 1);
      if (r.status === 'none') rz.reasons.push(name + ' has no resonance (X = 0) between ' + span + '.');
      else if (r.status === 'several') rz.reasons.push(name + ' has ' + r.count + ' crossings of X = 0 between ' + span + '; narrow the window to one resonance.');
      else if (r.status === 'unresolved') rz.reasons.push(name + ': the resonance was not pinned down in ' + r.solves + ' solves.');
      else if (r.status === 'failed') rz.reasons.push(name + ': ' + r.error);
      else if (r.status === 'missing') rz.reasons.push(name + ' was not solved.');
    });
    if (report.verdict === 'topology-changed') { rz.verdict = 'topology-changed'; rz.reasons.unshift('The levels connect the wires differently, so their resonances are not compared.'); return; }
    // targeted levels that could not keep the junction rule (steps(): piecesFault) are not this antenna either
    if (report.piecesFault) { rz.reasons.unshift('The targeted levels could not keep junctions at wire ends only, so their resonances are not compared.'); return; }
    if (rz.reasons.length) { note(); return; }
    for (let k = 1; k < rz.levels.length; k++) rz.steps.push({ from: k - 1, to: k, pct: 100 * (rz.levels[k].f - rz.levels[k - 1].f) / rz.levels[k - 1].f });
    const last = Math.abs(rz.steps[rz.steps.length - 1].pct), prev = rz.steps.length > 1 ? Math.abs(rz.steps[rz.steps.length - 2].pct) : Infinity;
    const text = 'The resonance moved by ' + num(last, 3) + ' % at the last refinement (' + num(rz.levels[rz.levels.length - 1].f, 4) + ' MHz; gate ' + gates.resonancePct + ' %)';
    if (last > gates.resonancePct) rz.reasons.push(text + '.');
    else if (last > gates.shrink * prev && last > gates.floor * gates.resonancePct) rz.reasons.push(text + ', and the move did not shrink with refinement (' + num(prev, 3) + ' %, then ' + num(last, 3) + ' %).');
    if (rz.reasons.length) {
      rz.verdict = 'unconverged';
      if (report.verdict === 'converged') { report.verdict = 'unconverged'; report.reasons = rz.reasons.concat(report.reasons); }
      else rz.reasons.forEach(r => report.reasons.push(r));
      return;
    }
    rz.verdict = 'converged';
    rz.reasons.push(text + '.');
    if (report.verdict === 'converged') report.reasons.push(text + '.');
  }

  /* ---------- running the levels ----------
   * steps() is a generator: it yields before and after every solve, so the caller decides whether the next solve
   * happens at all. Nothing is allocated for a level until the caller asks for the step after its "solving" event.
   *   { type: 'plan' }               the plan is known; if it does not fit, the generator ends without solving
   *   { type: 'solving', index }     level index + 1 is about to be solved
   *   { type: 'window', index }      one more solve of that level's resonance search is about to start
   *   { type: 'level', index }       it has been solved (or has failed)
   *   { type: 'estimate' }           the time of the finer levels, estimated from the measured level 1
   * Every event carries the report as it stands (event.report); the generator returns the finished report.
   *
   * Budget, in the order it is applied: unknowns and matrix memory of every level from the plan, before anything
   * is solved; then time. Level 1 costs what a normal calculation costs and is measured. The finer levels are
   * estimated from it as t (N' / N)^p with p between 2 (matrix fill) and 3 (factorisation): the check stops when
   * even p = 2 does not fit, and before level 3 it uses the exponent measured between levels 1 and 2.
   *
   * opts: policy 'uniform' (default: every wire) or 'targeted', engine (default the global MM),
   *       budget { unknowns, memoryBytes, timeMs }, gates, scales,
   *       meshDetails (browser readout): actual counts, matched terminals and comparable differences only,
   *       window { from, to } in MHz (resonance is compared only when this is given), windowPoints, windowIterations,
   *       cancelled() -> bool (asked before every solve), now() -> ms, signature, signatureDiff. */
  const clock = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
  /* A measured Z(f) table (load type 3, engine.js measuredZ) is read at the frequency of every solve and never
   * extrapolated: the solver refuses a frequency outside it. The first such refusal among freqs, in the solver's own
   * words, or null. A table is one unbroken range, so both ends of a window inside it mean every sample is. */
  function tableGap(engine, model, freqs) {
    if (typeof engine.measuredZ !== 'function') return null;
    const loads = model.loads || [];
    for (let i = 0; i < loads.length; i++) {
      if (!loads[i] || +loads[i].type !== 3) continue;
      for (const fq of freqs) { try { engine.measuredZ(loads[i], fq, i); } catch (e) { return String((e && e.message) || e); } }
    }
    return null;
  }
  /* Why a targeted check stops under the junction rule "wire ends only" (see the head of this file). */
  const PIECES = 'Targeted refinement cannot keep junctions at wire ends only on this model: its finer levels are meshes of one-segment wire pieces, and the solver joins the ends of ' +
    'pieces wherever they meet, which would connect what that rule keeps apart';
  const piecesReason = diff => { const d = [...new Set(diff || [])]; return PIECES + (d.length ? ' (' + d.slice(0, 4).join('; ') + (d.length > 4 ? '; …' : '') + ')' : '') + '. Use the check on all wires.'; };
  /* Segment length over wire radius under which a note says that the thin-wire approximation, not the mesh, limits
   * further refinement. 8 is the familiar NEC guideline for the reduced kernel; a note, not a gate. */
  const THIN = 8;
  const secs = ms => (ms < 9500 ? num(ms / 1000, 1) : String(Math.round(ms / 1000))) + ' s';

  function* steps(model, f, opts) {
    opts = opts || {};
    const engine = opts.engine || root.MM, now = opts.now || clock, budget = budgetOf(opts.budget);
    const gates = Object.assign({}, GATES, opts.gates), scales = opts.scales || SCALES;
    const graph = graphFor(opts), sigOf = graph.sigOf, diffOf = graph.diffOf;
    const cancelled = () => !!(opts.cancelled && opts.cancelled());
    // graph: where the connection graph of the levels comes from ('topology': SWTopology.graph, 'provisional', 'custom')
    const report = { kind: 'sommerwire-convergence', version: 1, f, policy: 'uniform', verdict: 'unavailable', reasons: [], notes: [], gates, budget, scales: scales.slice(),
      plan: null, estimate: null, levels: [], steps: [], resonance: null, targeted: null, unrefined: [], cancelled: false, graph: graph.source };
    const ev = (type, index) => (index === undefined ? { type, report } : { type, index, report });
    const started = now(), stop = [];
    const win = windowOf(opts), targeted = opts.policy === 'targeted';
    const diagnostic = opts.meshDetails === true;
    let basePorts = null, comparisonIssue = '';
    function inspect(res, lm, where) {
      const snap = terminalSnapshot(engine, res, lm, model);
      if (!basePorts) basePorts = snap.ports;
      const why = snap.issue || attachmentIssue(basePorts, snap.ports, model);
      if (why && !comparisonIssue) comparisonIssue = where + ' — ' + why;
      return snap.sources;
    }
    report.policy = targeted ? 'targeted' : 'uniform';
    // a window that leaves a measured Z(f) table is not searched: said once, before anything is solved for it
    if (win && !win.error) {
      const gap = tableGap(engine, model, [win.from, win.to]);
      if (gap) win.error = gap + ' The resonance window must lie inside the table.';
    }
    const planOpts = win && win.error ? Object.assign({}, opts, { window: null }) : opts;   // a window that is not searched is not planned either
    // junctions at wire ends only (engine.js buildMesh): a level made of wire pieces must connect the wires as level 1 does
    const endsOnly = model.junctions === 'explicit';
    // the mesh of level k at a frequency: the scaled model, or for a targeted level the mixed explicit mesh
    let cls = null, kept = null;
    const levelModel = (k, fq) => {
      if (k === 0 || !targeted || !cls || !cls.quiet.length) return { model: scaleModel(model, scales[k]), wireMap: null };
      if (kept && kept.k === k && kept.fq === fq) return kept.lm;
      const base = engine.buildMesh(model, fq), fine = engine.buildMesh(scaleModel(model, scales[k]), fq), nb = wireNodes(base), nf = wireNodes(fine);
      const lm = explicitModel(model, model.wires.map((w, i) => (cls.refine[i] ? nf[i] : nb[i])), i => (cls.refine[i] ? fine : base), engine);
      if (fq === f) kept = { k, fq, lm };
      return lm;
    };
    const finish = () => {
      const padded = scales.map((s, k) => report.levels[k] || { index: k, scale: s, ok: false, error: NOT_RUN });
      const cmp = compare(padded, { gates, requireComparable: diagnostic });
      report.steps = cmp.steps;
      report.verdict = report.cancelled ? 'unavailable' : cmp.verdict;
      // "Nothing was solved" already says that no level ran
      const own = report.levels.length ? cmp.reasons : cmp.reasons.filter(r => r !== notRun(scales.map((s, k) => k)));
      report.reasons = report.cancelled ? stop.slice() : (cmp.verdict === 'unavailable' ? stop.concat(own) : cmp.reasons.concat(stop));
      const done = report.levels.filter(l => l.ok);
      // Under "wire ends only" level 1 is the model itself, and a level of wire pieces that connects the wires
      // differently is the transform's doing, not the antenna's: no verdict on it, and never "topology changed".
      const odd = endsOnly && !report.cancelled && cmp.verdict === 'topology-changed' && !(done[0] && done[0].equivalent === false) ? done.filter(l => l.pieces && l.equivalent === false) : [];
      if (odd.length) {
        report.piecesFault = true;
        report.verdict = 'unavailable';
        report.reasons = [piecesReason(odd[0].diff)].concat(stop);
      }
      // wires the ladder could not cut finer (the quiet wires of a targeted check are named in its own note)
      if (report.plan && report.plan.unrefined && done.length > 1) {
        const quiet = report.targeted ? report.targeted.quiet : [];
        report.unrefined = report.plan.unrefined.filter(w => !quiet.includes(w));
        if (report.unrefined.length) {
          const many = report.unrefined.length > 1;
          report.notes.push(wireList(report.unrefined) + (many ? ' keep' : ' keeps') + ' the same segments on every level (Seg 0 on a wire shorter than the longest segment, or a wire too short or too thick to cut further), ' +
            'so this check does not test ' + (many ? 'them' : 'it') + '.');
        }
      }
      // a difference that names the interior of one wire together with another wire: a junction on the length of a wire
      // (in the stand-in's words "w2 interior + w3 start", in the topology lane's "w3b on w2" or "w1 across w2")
      const taps = d => { const at = [...String(d).matchAll(/\bw(\d+) (start|end|interior)\b/g)]; return at.some(x => x[2] === 'interior' && at.some(y => y[1] !== x[1])) || /\bw\d+[be]?(?:\+w\d+[be])* (?:on|across) w\d+\b/.test(String(d)); };
      if (report.verdict === 'topology-changed' && done.some(l => (l.diff || []).some(taps))) {
        report.notes.push('A wire that ends on another wire away from that wire\'s ends is connected only where the mesh happens to have a node there, so the junction comes and goes with the segmentation. ' +
          'Split the other wire at the meeting point (two wires that both end there) and run the check again.' +
          // the junction opt-in exists where topology.js does (the page); with it the levels are one graph, with that meeting point open
          (report.graph === 'topology' && !endsOnly ? ' With Junctions set to Wire ends only, wires are joined at wire ends and nowhere else on every mesh, so such a meeting point stays open until the wire is split there.' : ''));
      }
      if (done.length > 1) {
        report.notes.push('Level ' + done.length + ' is a fine comparison, not ground truth: all levels share the solver\'s thin-wire kernel, source model and ground model.');
        // solver warnings that level 1 did not have (those of a level made of pieces are already in the model's wire numbers)
        const base = new Set(done[0].warnings), fresh = [];
        done.slice(1).forEach(l => l.warnings.forEach(w => { if (!base.has(w)) { base.add(w); if (fresh.length < 3) fresh.push('Level ' + (l.index + 1) + ' adds a solver warning: ' + w); } }));
        fresh.forEach(w => report.notes.push(w));
        const finest = done[done.length - 1];
        if (finest.minSegRadius < THIN) report.notes.push('The shortest segments of level ' + (finest.index + 1) + ' are ' + num(finest.minSegRadius, 1) + ' wire radii long. ' +
          'Thin-wire results get less reliable as segments approach the wire radius, so a still finer mesh is not automatically more accurate.');
      }
      if (diagnostic && report.plan && !report.plan.equivalent && done.length === scales.length && !comparisonIssue) comparisonIssue = 'The planned meshes have different wire connections.';
      if (diagnostic && comparisonIssue && !report.cancelled && report.verdict !== 'topology-changed' && !report.piecesFault) {
        if (report.verdict === 'unstable' && done.some(l => !l.physical)) report.reasons.push(comparisonIssue);
        else {
          report.verdict = 'unavailable';
          report.reasons = [comparisonIssue].concat(stop);
        }
      }
      // A refused, incomplete or unphysical series has no electrical differences to publish.
      if (diagnostic && (report.cancelled || comparisonIssue || report.piecesFault)) report.steps = [];
      if (win && (!diagnostic || report.steps.length)) resonanceVerdict(report, win, scales, gates);
      return report;
    };
    const cancel = () => { report.cancelled = true; stop.push('Cancelled before all levels were solved.'); return finish(); };

    /* Resonance of level k inside the window: the reactance of source 1 at `points` evenly spaced frequencies, then,
     * if it changes sign exactly once, at most `iterations` regula falsi (Illinois) steps inside that bracket. The
     * cost is known beforehand: at most points + iterations solves per level, each on a mesh no larger than the
     * plan allowed. Every solve meshes for its own frequency, as a sweep does, and its graph is compared. */
    function* seek(k) {
      const out = { status: 'none', f: null, x: null, rising: null, resolved: false, solves: 0, changed: false, diff: [] };
      const ask = function* () { if (cancelled()) return false; yield ev('window', k); return !cancelled(); };
      const xAt = fq => {
        const l = levelModel(k, fq), r = engine.solve(l.model, fq); out.solves++;
        const sig = sigOf(r.mesh, l.wireMap, l.model);
        // the keys decide; the words are only for the reader
        if (sig.key !== first.key && !out.changed) { out.changed = true; out.diff = inWords(diffOf, first, sig, ['level 1', 'level ' + (k + 1) + ' at ' + fmtF(fq) + ' MHz']); }
        if (diagnostic) {
          const where = 'Level ' + (k + 1) + ' at ' + fmtF(fq) + ' MHz';
          const ports = inspect(r, l, where);
          const cost = meshCost(r.mesh, l.model);
          if (!Number.isFinite(r.Pin) || r.Pin <= 0 || !ports.every(s => Number.isFinite(s.R) && Number.isFinite(s.X)) ||
              cost.unknowns > budget.unknowns || cost.bytes > budget.memoryBytes || r.warnings.some(w => /^To stay within/.test(w))) {
            comparisonIssue ||= where + ' has no comparable resonance sample.';
          }
        }
        return r.sources[0].X;
      };
      const xs = [];
      try {
        for (let i = 0; i < win.points; i++) {
          if (!(yield* ask())) return null;
          const fq = win.from + (win.to - win.from) * i / (win.points - 1);
          xs.push({ f: fq, X: xAt(fq) });
        }
        const cross = [];
        for (let i = 0; i + 1 < xs.length; i++) if (xs[i].X === 0 || xs[i].X * xs[i + 1].X < 0) cross.push(i);
        if (!cross.length && xs[xs.length - 1].X === 0) cross.push(xs.length - 2);
        if (!cross.length) return out;
        if (cross.length > 1) { out.status = 'several'; out.count = cross.length; return out; }
        let lo = xs[cross[0]], hi = xs[cross[0] + 1], flo = lo.X, fhi = hi.X, side = 0, prev = null;
        out.rising = hi.X > lo.X; out.status = 'unresolved';
        for (let it = 0; it < win.iterations; it++) {
          const c = flo === fhi ? (lo.f + hi.f) / 2 : (lo.f * fhi - hi.f * flo) / (fhi - flo);
          if (!(yield* ask())) return null;
          const X = xAt(c);
          out.f = c; out.x = X;
          if (Math.abs(X) <= 0.01 || (prev !== null && Math.abs(c - prev) <= 2e-5 * c)) { out.resolved = true; out.status = 'ok'; break; }
          prev = c;
          if (X * fhi > 0) { hi = { f: c, X }; fhi = X; if (side === -1) flo /= 2; side = -1; }
          else { lo = { f: c, X }; flo = X; if (side === 1) fhi /= 2; side = 1; }
        }
      } catch (e) {
        out.status = 'failed'; out.error = String((e && e.message) || e);
      }
      return out;
    }

    if (targeted && model.boom && +model.boom.d > 0 && (model.boom.mount === 'bonded' || model.boom.mount === 'insulated')) {
      stop.push('Targeted refinement is not available for a model with a boom correction: the solver corrects whole elements, so wire pieces cannot stand in for them. Use the check on all wires.');
      stop.push('Nothing was solved.');
      return finish();
    }
    // a targeted check can plan its finer levels only when level 1 has told which wires are quiet
    report.plan = plan(model, f, Object.assign({}, planOpts, targeted ? { scales: scales.slice(0, 1) } : null));
    report.plan.policy = report.policy; if (targeted) report.plan.partial = true;
    yield ev('plan');
    if (!report.plan.fits) { report.plan.reasons.forEach(r => stop.push(r)); stop.push('Nothing was solved.'); return finish(); }
    const planned = k => report.plan.levels[k].unknowns;

    let first = null, peak = null;
    for (let k = 0; k < scales.length; k++) {
      if (cancelled()) return cancel();
      if (k === 2 && report.levels[0].ms > 0 && report.levels[1].ms > 0) {
        const a = report.levels[0], b = report.levels[1];
        const p = b.unknowns > a.unknowns ? Math.min(3, Math.max(2, Math.log(b.ms / a.ms) / Math.log(b.unknowns / a.unknowns))) : 3;
        const pred = b.ms * Math.pow(planned(2) / b.unknowns, p), left = budget.timeMs - (now() - started);
        if (pred > left) {
          stop.push('Level 3 is estimated at about ' + secs(pred) + ' (levels 1 and 2 took ' + secs(a.ms) + ' and ' + secs(b.ms) + '); ' + secs(Math.max(0, left)) + ' of the ' + secs(budget.timeMs) + ' time budget are left.');
          return finish();
        }
      }
      yield ev('solving', k);
      if (cancelled()) return cancel();
      const lm = levelModel(k, f);
      const t0 = now();
      let level, solved = null;
      try {
        const res = engine.solve(lm.model, f);
        solved = res;
        if (res.warnings.some(w => /^To stay within/.test(w))) throw new Error('the solver coarsened this mesh to stay within its limit, so it is not a refinement');
        const pat = engine.makePattern(res, lm.model), mx = pat.findMax();
        if (!peak) peak = { el: mx.el, az: mx.az };
        const sig = sigOf(res.mesh, lm.wireMap, lm.model);
        if (!first) first = sig;
        const same = sig.key === first.key;
        level = { index: k, scale: scales[k], ok: true, unknowns: res.N, segments: res.mesh.segs.length, bytes: meshCost(res.mesh, lm.model).bytes, ms: 0,
          minSegRadius: res.mesh.segs.reduce((m, sg) => Math.min(m, sg.len / sg.a), Infinity),
          sources: diagnostic ? inspect(res, lm, 'Level ' + (k + 1)) : res.sources.map(sr => ({ R: sr.R, X: sr.X })),
          pin: res.Pin, gain: engine.dB(mx.g), gainDir: { el: mx.el, az: mx.az }, gainRef: engine.dB(pat.gain(peak.el, peak.az).tot),
          signature: sig.key, equivalent: same, diff: same ? [] : inWords(diffOf, first, sig, ['level 1', 'level ' + (k + 1)]), warnings: ownWarnings(res.warnings, lm, report.levels.length ? report.levels[0].warnings : null) };
        if (diagnostic) {
          const where = 'Level ' + (k + 1);
          level.wireSegments = wireCounts(res.mesh, lm.wireMap, model.wires.length);
          level.physical = Number.isFinite(res.Pin) && res.Pin > 0 && level.gain > -200 && Number.isFinite(level.gain) &&
            level.sources.every(s => Number.isFinite(s.R) && Number.isFinite(s.X));
          const before = report.levels[k - 1]?.wireSegments;
          if (before && (level.wireSegments.some((n, i) => n < before[i]) || !level.wireSegments.some((n, i) => n > before[i]))) {
            comparisonIssue ||= where + ' did not refine the solved mesh.';
          }
          if (res.N > budget.unknowns || level.bytes > budget.memoryBytes) comparisonIssue ||= where + ' exceeds the mesh budget.';
          if (pat.scale < 1) comparisonIssue ||= where + ' has power-limited peak gain.';
          if (!Number.isFinite(res.Pin) || !Number.isFinite(level.gainRef) || (res.Pin > 0 && level.gain <= -200)) comparisonIssue ||= where + ' has no physical gain comparison.';
        }
        if (lm.wireMap) level.pieces = true;       // a targeted level: a mesh of one-segment wire pieces
      } catch (e) {
        level = { index: k, scale: scales[k], ok: false, error: String((e && e.message) || e) };
      }
      if (level.ok && win && !win.error) {
        const rz = yield* seek(k);
        if (!rz) return cancel();
        level.resonance = rz;
        if (rz.changed) { level.equivalent = false; level.diff = level.diff.concat(rz.diff); }
      }
      level.ms = now() - t0;
      report.levels.push(level);
      yield ev('level', k);
      if (!level.ok) break;
      if (k === 0) {
        // level 1 tells which wires are quiet and which run close together (a caution whatever the policy)
        const c = classify(model, f, solved, opts), pairs = c.closePairs;
        if (pairs.length) {
          const name = pr => 'w' + (pr.a + 1) + ' and w' + (pr.b + 1), uneq = pairs.filter(pr => pr.unequal).length;
          report.notes.push((diagnostic ? 'Level 1 · ' : '') + 'Close wires: ' + (pairs.length === 1
            ? name(pairs[0]) + ' run ' + metres(pairs[0].gap) + ' apart, closer than one segment length' + (uneq ? ', and are cut differently (' + metres(pairs[0].segA) + ' and ' + metres(pairs[0].segB) + ' segments)' : '')
            : pairs.length + ' pairs run closer than one segment length; the longest runs are ' + pairs.slice(0, 3).map(pr => name(pr) + ' (' + metres(pr.gap) + ' apart)').join(', ') +
              (uneq ? '. ' + uneq + ' of the pairs ' + (uneq > 1 ? 'are' : 'is') + ' cut differently' : '')) +
            '. The thin-wire kernel is least reliable between close wires; this check does not test reciprocity or passivity.');
        }
        if (targeted) {
          cls = c;
          report.targeted = { refined: c.refined, quiet: c.quiet, beside: c.beside, why: c.why, current: c.current.map(v => +v.toFixed(4)), threshold: c.threshold, closePairs: c.closePairs.length };
          if (!c.quiet.length) report.notes.push('Targeted refinement: every wire is refined (each carries a port or at least ' + Math.round(100 * c.threshold) + ' % of the peak current, or runs close to another wire), so these are the levels of the check on all wires.');
          else report.notes.push('Targeted refinement: ' + wireList(c.refined) + ' ' + (c.refined.length > 1 ? 'are' : 'is') + ' refined. ' + wireList(c.quiet) + ' ' + (c.quiet.length > 1 ? 'stay' : 'stays') +
            ' as modelled (no source, load or line, under ' + Math.round(100 * c.threshold) + ' % of the peak current, no other wire close along a quarter or more of ' + (c.quiet.length > 1 ? 'their' : 'its') +
            ' length) and ' + (c.quiet.length > 1 ? 'are' : 'is') + ' not tested by this check.' +
            (c.beside.length ? ' ' + wireList(c.beside) + ' ' + (c.beside.length > 1 ? 'run' : 'runs') + ' close to a refined wire over a short part of ' + (c.beside.length > 1 ? 'their' : 'its') +
              ' length: there the two are cut differently on levels 2 and 3.' : ''));
          report.plan = plan(model, f, Object.assign({}, planOpts, { levelModel }));
          report.plan.policy = 'targeted';
          yield ev('plan');
          // wire ends only: a level of pieces that would join what the rule keeps apart is not solved at all
          if (endsOnly && report.plan.levels.some(l => l.differs && l.pieces) && !report.plan.levels[0].differs) {
            report.piecesFault = true;
            stop.push(piecesReason(report.plan.diff)); return finish();
          }
          if (!report.plan.fits) { report.plan.reasons.forEach(r => stop.push(r)); return finish(); }
        }
      }
      solved = null;
      if (k === 0 && scales.length > 1) {
        const rest = scales.slice(1).map((s, i) => planned(i + 1) / level.unknowns);
        report.estimate = { unknowns: level.unknowns, ms: level.ms, lowMs: rest.reduce((t, r) => t + level.ms * r * r, 0), highMs: rest.reduce((t, r) => t + level.ms * r * r * r, 0) };
        yield ev('estimate');
        if (now() - started + report.estimate.lowMs > budget.timeMs) {
          stop.push('Level 1 took ' + secs(level.ms) + ' for ' + level.unknowns + ' unknowns. The finer levels are estimated at ' + secs(report.estimate.lowMs) + ' to ' + secs(report.estimate.highMs) +
            ' more; the time budget is ' + secs(budget.timeMs) + '.');
          return finish();
        }
      }
    }
    return finish();
  }

  /* Run a check to the end, in this thread. opts.onProgress(event) is called for every step. */
  function run(model, f, opts) {
    const it = steps(model, f, opts);
    for (;;) { const r = it.next(); if (r.done) return r.value; if (opts && opts.onProgress) opts.onProgress(r.value); }
  }
  /* The same, giving the thread back between the steps (opts.pause, by default a macrotask), so that a page stays
   * alive between solves and a cancel request can arrive. A solve that has started still runs to its end. */
  async function runAsync(model, f, opts) {
    const it = steps(model, f, opts), pause = (opts && opts.pause) || (() => new Promise(r => setTimeout(r, 0)));
    for (;;) { const r = it.next(); if (r.done) return r.value; if (opts && opts.onProgress) opts.onProgress(r.value); await pause(); }
  }

  /* Worker glue. In a worker that has loaded engine.js and this file, serve(self) answers
   *   { kind: 'convergence', run, model, f, options }
   * with { run, progress, index, report } for every step and one final { run, done: true, report }. The run id comes
   * back on every message so that the page can drop the messages of a run it has given up. A worker cannot be
   * interrupted inside a solve: the page cancels by terminating it. */
  function serve(scope) {
    scope.onmessage = e => {
      const m = e && e.data;
      if (!m || m.kind !== 'convergence') return;
      try {
        const report = run(m.model, m.f, Object.assign({}, m.options, { onProgress: ev => scope.postMessage({ run: m.run, progress: ev.type, index: ev.index, report: ev.report }) }));
        scope.postMessage({ run: m.run, done: true, report });
      } catch (err) {
        scope.postMessage({ run: m.run, done: true, error: String((err && err.message) || err) });
      }
    };
  }

  root.SWConvergence = { SCALES, GATES, BUDGET, SOLVER_UNKNOWNS, scaleModel, meshCost, graphSignature, signatureDiff, describeNode, use, plan, compare,
    wireNodes, explicitModel, closePairs, classify, wireList, steps, run, runAsync, serve };
})(typeof globalThis !== 'undefined' ? globalThis : self);
