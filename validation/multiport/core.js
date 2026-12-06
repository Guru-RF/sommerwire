/* Sommerwire multiport qualification: the candidate core, bounded slices S1 and S2 (S2 changes the labels and the scope
 * statement only; every number is computed as in v1). Validation only: nothing in the app, the embed or the MCP server
 * loads it. The port contract is README.md beside this file.
 *
 * One stock matrix fill and one stock factorization per call (model, frequency, port set). The matrix is read through
 * the released four-port tap: fourport.js instrument() applied to an in-memory copy of engine.js (two exact anchors,
 * each must occur once, or nothing is computed); solve(model, f, tap) hands over the filled and loaded matrix just
 * before stock luFactor. Production bytes are untouched. P unit right-hand sides, built exactly as the stock series
 * source builds them, give the raw short-circuit admittance Y. A state is a reduction on the port network (drive and
 * short: known voltage; open: I = 0; load: V = −Z_L I); the antenna currents are the complex superposition of the
 * unit columns, and fields come from those currents through the unmodified makePattern. Nothing is symmetrized,
 * clipped or rounded; what cannot be given is returned as unavailable with the reason. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..', '..');
const VERSION = 'sw-multiport-candidate/5';   // /5: the /4 labels plus ground-ports-one-conductor (labels only; the numerics of /1)
const CAPS = Object.freeze({ ports: 6, wires: 16, states: 64, segPerWire: 400, autoSegBound: 6400, leaves: 20000, unknowns: 800 });
const LIMITS = Object.freeze({ cond: 1e10, residual: 1e-11, passivity: 1e-10, reciprocityFlag: 1e-8, workRel: 1e-9, pointTol: 1e-9, dirTol: 1e-12, loadRel: 1e-10, dirs: 2000 });
const FLOORS = Object.freeze({ absI: 1e-12, relI: 1e-10, absV: 1e-12, relV: 1e-10 });
const GROUND_WARNING = /^Wires touching the ground \(/;
const SPEC = /^w([1-9]\d*)([bce])$/;
const KINDS = new Set(['drive', 'short', 'open', 'load']);
const WHERE = { b: 0, c: 1, e: 2 };
const SEG_DEFAULT = { dm1: 400, dm2: 40, sc: 2, ec: 1 };
// the fields of the page's numeric model that v1 reads (the radio side, boom, insulation, lines and the junction mode are refused by name)
const MODEL_KEYS = new Set(['name', 'freq', 'wires', 'sources', 'loads', 'tls', 'boom', 'ins', 'seg', 'ground', 'material', 'z0', 'feed', 'xfmr', 'tuner', 'junctions']);
const now = () => performance.now();
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

/* ---------- the tapped engine: fourport.js and its instrumented copy of engine.js, in their own context ---------- */
let ENG = null;
function engine() {
  if (ENG) return ENG;
  const fpSrc = fs.readFileSync(path.join(ROOT, 'fourport.js'), 'utf8'), enSrc = fs.readFileSync(path.join(ROOT, 'engine.js'), 'utf8');
  const ctx = vm.createContext({ performance });
  vm.runInContext(fpSrc, ctx, { filename: 'fourport.js' });
  const tapped = ctx.SWFourPort.instrument(enSrc);
  vm.runInContext(tapped, ctx, { filename: 'engine.js (instrumented copy)' });
  ENG = { MM: ctx.MM, FP: ctx.SWFourPort, prov: { engineSha256: sha(enSrc), fourportSha256: sha(fpSrc), tappedSha256: sha(tapped), anchors: ctx.SWFourPort.TAP.length } };
  return ENG;
}
function provenance() { try { return Object.assign({}, engine().prov); } catch (e) { return { error: String(e.message || e) }; } }

class Refusal extends Error { constructor(stage, code, why, detail) { super(why); this.stage = stage; this.code = code; this.detail = detail || null; } }
const refuse = (stage, code, why, detail) => { throw new Refusal(stage, code, why, detail); };

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const fin = v => typeof v === 'number' && Number.isFinite(v);
const cabs = z => Math.hypot(z[0], z[1]);
// a drive phasor exactly as engine.js solve() forms a source (peak volts, exp(+jωt))
const phasor = (mag, phaseDeg) => { const ph = (+phaseDeg || 0) * Math.PI / 180, m = +mag; return [m * Math.cos(ph), m * Math.sin(ph)]; };

// the size of the input: every value visited (arrays, objects and leaves; a shared reference counts each time it is
// reached), with an early stop, so a huge, deeply shared or cyclic input is refused after at most `limit` steps and
// no copy of it is made
function valuesOver(v, limit) {
  let n = 0;
  const stack = [v];
  while (stack.length) {
    const x = stack.pop();
    if (++n > limit) return true;
    if (x && typeof x === 'object') {
      const kids = Array.isArray(x) ? x : Object.values(x);
      if (kids.length > limit - n - stack.length) return true;
      for (let i = 0; i < kids.length; i++) stack.push(kids[i]);
    }
  }
  return false;
}

/* ---------- admission: no mesh, no matrix ---------- */
function admit(input, E) {
  if (!isObj(input) || !isObj(input.model) || !Array.isArray(input.ports) || !Array.isArray(input.states) || !Array.isArray(input.model.wires))
    refuse('admission', 'bad-input', 'The input needs a model with wires, a list of ports and a list of states.');
  const { model, ports, states } = input, opts = input.opts === undefined ? {} : input.opts;
  if (model.wires.length > CAPS.wires) refuse('admission', 'budget', 'The model has ' + model.wires.length + ' wires; at most ' + CAPS.wires + '.');
  if (ports.length > CAPS.ports) refuse('admission', 'budget', ports.length + ' ports; at most ' + CAPS.ports + '.');
  if (states.length > CAPS.states) refuse('admission', 'budget', states.length + ' states; at most ' + CAPS.states + '.');
  if (!model.wires.length || !ports.length || !states.length) refuse('admission', 'bad-input', 'At least one wire, one port and one state are needed.');
  if (valuesOver(input, CAPS.leaves)) refuse('admission', 'budget', 'The input has more than ' + CAPS.leaves + ' values (arrays, objects and numbers counted).');
  if (!isObj(opts)) refuse('admission', 'bad-input', 'opts must be an object.');
  const f = input.f;
  if (typeof f !== 'number') refuse('admission', 'bad-input', 'The frequency is not a number.');
  if (!Number.isFinite(f)) refuse('admission', 'non-finite', 'The frequency is not finite.');
  if (!(f > 0)) refuse('admission', 'bad-input', 'The frequency must be positive.');
  const unq = opts.unqualified === true;
  // the scope of v1
  if (model.sources !== undefined && !Array.isArray(model.sources)) refuse('admission', 'bad-input', 'model.sources must be a list.');
  if (model.sources && model.sources.length) refuse('admission', 'model-sources', 'The model has its own sources; the drive is declared on the ports.');
  if (model.tls !== undefined && !Array.isArray(model.tls)) refuse('admission', 'bad-input', 'model.tls must be a list.');
  if (model.tls && model.tls.length) refuse('admission', 'unsupported-network', 'Transmission lines are not part of v1.');
  for (const k of ['boom', 'ins', 'feed', 'xfmr', 'tuner', 'junctions']) if (model[k] !== undefined && model[k] !== null) refuse('admission', 'unsupported-model', 'model.' + k + ' is not part of v1.');
  // every other field must be one v1 knows: a field it does not know could change the solve
  const unknown = Object.keys(model).filter(k => !MODEL_KEYS.has(k) && model[k] !== undefined);
  if (unknown.length) refuse('admission', 'unsupported-model', 'The model has a field v1 does not know (' + unknown.slice(0, 3).join(', ') + '); it is refused rather than ignored.');
  const mat = model.material === undefined ? 0 : model.material;
  if (!fin(mat)) refuse('admission', 'non-finite', 'The wire material is not a number.');
  if ((mat | 0) !== 0 && !unq) refuse('admission', 'unsupported-model', 'A lossy conductor (material ' + mat + ') is not part of v1: the conductor work is not available.');
  const g = model.ground === undefined ? { type: 0 } : model.ground;
  if (!isObj(g) || ![0, 1, 2].includes(g.type)) refuse('admission', 'bad-input', 'ground.type must be 0, 1 or 2.');
  if (g.type === 2 && !unq) refuse('admission', 'unqualified-ground', 'Real ground is not qualified in v1.');
  if (g.type > 0 && g.height !== undefined && !fin(g.height)) refuse('admission', 'non-finite', 'The ground height is not finite.');
  const segCfg = Object.assign({}, SEG_DEFAULT, model.seg === undefined ? {} : model.seg);
  if (model.seg !== undefined && !isObj(model.seg)) refuse('admission', 'bad-input', 'model.seg must be an object.');
  for (const k of ['dm1', 'dm2', 'sc', 'ec']) if (!fin(segCfg[k]) || !(segCfg[k] > 0)) refuse('admission', 'bad-input', 'model.seg.' + k + ' must be a positive number.');
  // wires and the segment bound
  const lambda = E.MM.lambdaOf(f);
  let bound = 0;
  model.wires.forEach((w, i) => {
    if (!isObj(w)) refuse('admission', 'bad-input', 'Wire ' + (i + 1) + ' is not an object.');
    for (const k of ['x1', 'y1', 'z1', 'x2', 'y2', 'z2', 'r', 'seg']) {
      if (typeof w[k] !== 'number') refuse('admission', 'bad-input', 'Wire ' + (i + 1) + ' ' + k + ' is not a number.');
      if (!Number.isFinite(w[k])) refuse('admission', 'non-finite', 'Wire ' + (i + 1) + ' ' + k + ' is not finite.');
    }
    if (!(w.r > 0)) refuse('admission', 'bad-input', 'Wire ' + (i + 1) + ' needs a positive radius.');
    if (Math.abs(w.seg) > CAPS.segPerWire) refuse('admission', 'budget', 'Wire ' + (i + 1) + ' asks for ' + w.seg + ' segments; at most ' + CAPS.segPerWire + '.');
    const mode = w.seg | 0;
    if (mode > 0) bound += mode + 1;
    else {
      const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1, w.z2 - w.z1), dmax = lambda / segCfg.dm2;
      const dmin = Math.min(dmax, Math.max(lambda / (segCfg.sc * segCfg.dm1), 2 * w.r));
      bound += Math.ceil(2 * L / dmin) + 2;
    }
    if (!(bound <= CAPS.autoSegBound)) refuse('admission', 'budget', 'The wires would make more than ' + CAPS.autoSegBound + ' segments.');
  });
  // fixed loads: type 1 only, finite and passive
  const loads = model.loads === undefined ? [] : model.loads;
  if (!Array.isArray(loads)) refuse('admission', 'bad-input', 'model.loads must be a list.');
  loads.forEach((ld, i) => {
    if (!isObj(ld) || typeof ld.pos !== 'string') refuse('admission', 'bad-input', 'Load ' + (i + 1) + ' needs a position.');
    if (ld.type !== 1) refuse('admission', 'unsupported-load', 'Load ' + (i + 1) + ' is type ' + ld.type + '; v1 takes R + jX loads (type 1) only.');
    for (const k of ['R', 'X']) {
      if (ld[k] === undefined) continue;
      if (typeof ld[k] !== 'number') refuse('admission', 'bad-input', 'Load ' + (i + 1) + ' ' + k + ' is not a number.');
      if (!Number.isFinite(ld[k])) refuse('admission', 'non-finite', 'Load ' + (i + 1) + ' ' + k + ' is not finite.');
    }
    if ((+ld.R || 0) < 0) refuse('admission', 'non-passive-termination', 'Load ' + (i + 1) + ' has a negative resistance.');
  });
  // ports
  const ids = new Set(), ats = new Set();
  const P = ports.map((p, k) => {
    if (!isObj(p) || typeof p.id !== 'string' || !p.id || ids.has(p.id)) refuse('admission', 'bad-input', 'Port ' + (k + 1) + ' needs a unique id.');
    ids.add(p.id);
    const m = typeof p.at === 'string' ? SPEC.exec(p.at) : null;
    if (!m || +m[1] > model.wires.length) refuse('admission', 'unresolved', 'Port ' + p.id + ' (' + p.at + ') names no wire position (w<wire><b|c|e>).');
    if (ats.has(p.at)) refuse('admission', 'duplicate', 'Two ports at ' + p.at + '.');
    ats.add(p.at);
    const vec = (v, what) => {
      if (v === undefined) return null;
      if (!Array.isArray(v) || v.length !== 3 || !v.every(x => typeof x === 'number')) refuse('admission', 'bad-input', 'Port ' + p.id + ' ' + what + ' must be three numbers.');
      if (!v.every(Number.isFinite)) refuse('admission', 'non-finite', 'Port ' + p.id + ' ' + what + ' is not finite.');
      return v.slice();
    };
    const point = vec(p.point, 'point'), dir = vec(p.dir, 'dir');
    if (dir && Math.abs(Math.hypot(dir[0], dir[1], dir[2]) - 1) > LIMITS.dirTol) refuse('admission', 'bad-input', 'Port ' + p.id + ' dir is not a unit vector.');
    return { user: k, id: p.id, at: p.at, wire: +m[1] - 1, where: m[2], point, dir };
  });
  // the physical order (wire, then b, c, e): every sum over ports runs in this order
  const canon = P.slice().sort((a, b) => a.wire - b.wire || WHERE[a.where] - WHERE[b.where]);
  const toCanon = new Array(P.length);
  canon.forEach((p, c) => { toCanon[p.user] = c; });
  // states
  const sids = new Set();
  const S = states.map((s, k) => {
    if (!isObj(s) || typeof s.id !== 'string' || !s.id || sids.has(s.id)) refuse('admission', 'bad-input', 'State ' + (k + 1) + ' needs a unique id.');
    sids.add(s.id);
    if (!Array.isArray(s.terms) || s.terms.length !== P.length) refuse('admission', 'bad-term', 'State ' + s.id + ' needs one termination per port.');
    const terms = s.terms.map((t, p) => {
      if (!isObj(t) || !KINDS.has(t.kind)) refuse('admission', 'bad-term', 'State ' + s.id + ', port ' + P[p].id + ': the termination must be drive, short, open or load.');
      if (t.kind === 'drive') {
        if (typeof t.mag !== 'number' || typeof t.phase !== 'number') refuse('admission', 'bad-term', 'State ' + s.id + ', port ' + P[p].id + ': a drive needs mag and phase numbers.');
        if (!Number.isFinite(t.mag) || !Number.isFinite(t.phase)) refuse('admission', 'non-finite', 'State ' + s.id + ', port ' + P[p].id + ': the drive is not finite.');
        return { kind: 'drive', mag: t.mag, phase: t.phase };
      }
      if (t.kind === 'load') {
        if (typeof t.R !== 'number' || typeof t.X !== 'number') refuse('admission', 'bad-term', 'State ' + s.id + ', port ' + P[p].id + ': a load needs R and X numbers.');
        if (!Number.isFinite(t.R) || !Number.isFinite(t.X)) refuse('admission', 'non-finite', 'State ' + s.id + ', port ' + P[p].id + ': the load is not finite.');
        if (t.R < 0) refuse('admission', 'non-passive-termination', 'State ' + s.id + ', port ' + P[p].id + ': a negative resistance is not a passive termination.');
        return { kind: 'load', R: t.R, X: t.X };
      }
      return { kind: t.kind };
    });
    return { id: s.id, terms };
  });
  // the far-field directions asked for
  let dirs = null;
  if (opts.dirs !== undefined) {
    if (!Array.isArray(opts.dirs) || opts.dirs.length > LIMITS.dirs) refuse('admission', 'budget', 'At most ' + LIMITS.dirs + ' directions.');
    if (!opts.dirs.every(d => Array.isArray(d) && d.length === 2 && fin(d[0]) && fin(d[1]))) refuse('admission', 'bad-input', 'A direction is [elevation, azimuth] in degrees.');
    dirs = opts.dirs.map(d => d.slice());
  }
  return { model, f, ports: P, canon, toCanon, states: S, unq, dirs, flux: opts.flux !== false, medium: g.type === 0 ? 'free' : g.type === 1 ? 'pec' : 'real' };
}

/* ---------- mesh stage: the stock meshes and the port attachment, no matrix ---------- */
function sameMesh(a, b) {
  return a.bases.length === b.bases.length && a.segs.length === b.segs.length && a.halves.length === b.halves.length &&
    a.segs.every((s, i) => { const t = b.segs[i]; return s.wire === t.wire && s.len === t.len && s.a === t.a && s.p0.every((x, c) => x === t.p0[c]) && s.p1.every((x, c) => x === t.p1[c]); });
}
function meshStage(adm, E, counters) {
  const { MM } = E, model = adm.model, f = adm.f;
  counters.meshes++;
  const m0 = MM.solvedMesh(model, f);
  if (m0.bases.length > CAPS.unknowns) refuse('mesh', 'budget', 'The mesh has ' + m0.bases.length + ' unknowns; at most ' + CAPS.unknowns + '.');
  const withSrc = Object.assign({}, model, { sources: adm.canon.map(p => ({ pos: p.at, phase: 0, mag: 0, ratio: 1 })) });
  counters.meshes++;
  const m1 = MM.solvedMesh(withSrc, f);
  if (m1.bases.length > CAPS.unknowns) refuse('mesh', 'budget', 'The mesh has ' + m1.bases.length + ' unknowns; at most ' + CAPS.unknowns + '.');
  if (m1.warnings.length || m0.warnings.length) refuse('mesh', 'mesh-warning', 'The mesh came with a warning: ' + (m1.warnings[0] || m0.warnings[0]));
  if (!sameMesh(m0, m1)) refuse('mesh', 'remesh', 'A port would change the mesh (' + m0.segs.length + ' segments without it, ' + m1.segs.length + ' with it); v1 never remeshes.');
  // fixed loads: each in a gap with a current path
  const fixedAt = new Map(), fixedInfo = [];
  (model.loads || []).forEach((ld, i) => {
    const loc = MM.locate(m1, ld.pos);
    if (!loc) refuse('mesh', 'fixed-load-unresolved', 'Load ' + (i + 1) + ' (' + ld.pos + ') is not a position on a wire.');
    const seg = m1.segs[loc.seg], node = loc.half % 2 ? seg.n1 : seg.n0;
    if (!m1.bases.some(b => b.node === node)) refuse('mesh', 'fixed-load-unresolved', 'Load ' + (i + 1) + ' (' + ld.pos + ') sits on a free wire end.');
    if (!fixedAt.has(loc.half)) fixedAt.set(loc.half, []);
    fixedAt.get(loc.half).push({ index: i, R: +ld.R || 0, X: +ld.X || 0 });
    // where the load sits, for the labels only (S2): its gap half, wire and node
    const nd = m1.nodes[node];
    fixedInfo.push({ index: i, pos: ld.pos, half: loc.half, wire: seg.wire, node, incident: nd.inc.length, wiresAt: new Set(nd.inc.map(e => m1.segs[e.seg].wire)).size, ground: !!nd.ground });
  });
  // where a wire touches the ground, for the labels only (/3): every node of the checked stock mesh that the engine itself
  // marks as a ground contact (engine.js buildMesh: node.ground, within GROUND_CONTACT_TOL of the ground after the height
  // offset), with the wires at it (0-based, as ports[].wire) and the wire ends on it (w<k>b: the wire's first node, w<k>e:
  // its last). Read from the mesh, not from a source kind or the order a wire is written in, so either end can touch.
  const firstNode = m1.wireSegs.map(l => (l.length ? m1.segs[l[0]].n0 : -1)), lastNode = m1.wireSegs.map(l => (l.length ? m1.segs[l[l.length - 1]].n1 : -1));
  const groundContact = [];
  m1.nodes.forEach((nd, i) => {
    if (!nd.ground) return;
    const wires = [...new Set(nd.inc.map(e => m1.segs[e.seg].wire))].sort((a, b) => a - b), ends = [];
    wires.forEach(w => { if (firstNode[w] === i) ends.push('w' + (w + 1) + 'b'); if (lastNode[w] === i) ends.push('w' + (w + 1) + 'e'); });
    groundContact.push({ node: i, point: nd.p.slice(), wires, ends });
  });
  // ports: an interior node of one wire (c) or a ground contact with one segment (b, e); one unknown across the gap
  const halves = new Map(), owners = new Map();
  const ports = adm.canon.map(p => {
    const loc = MM.locate(m1, p.at);
    if (!loc) refuse('mesh', 'unresolved', 'Port ' + p.id + ' (' + p.at + ') is not a position on this mesh.');
    const seg = m1.segs[loc.seg], nodeId = loc.half % 2 ? seg.n1 : seg.n0, node = m1.nodes[nodeId];
    const wiresAt = new Set(node.inc.map(e => m1.segs[e.seg].wire));
    if (wiresAt.size > 1) refuse('mesh', 'junction', 'Port ' + p.id + ' (' + p.at + ') sits where ' + wiresAt.size + ' wires meet.');
    let kind;
    if (node.ground) {
      if (node.inc.length !== 1 || p.where === 'c') refuse('mesh', 'junction', 'Port ' + p.id + ' (' + p.at + ') is a ground contact with ' + node.inc.length + ' segments.');
      kind = 'ground';
    } else {
      if (node.inc.length === 1) refuse('mesh', 'free-end', 'Port ' + p.id + ' (' + p.at + ') is a free wire end: no current can flow through it.');
      if (node.inc.length !== 2 || p.where !== 'c') refuse('mesh', 'junction', 'Port ' + p.id + ' (' + p.at + ') is not an interior node of one wire.');
      kind = 'centre';
    }
    const across = [];
    m1.bases.forEach((b, i) => { if (b.node === nodeId) across.push(i); });
    if (across.length !== 1) refuse('mesh', 'junction', 'Port ' + p.id + ' (' + p.at + ') has ' + across.length + ' unknowns across its gap.');
    if (halves.has(loc.half) || owners.has(across[0])) refuse('mesh', 'coincident', 'Ports ' + (halves.get(loc.half) || owners.get(across[0])) + ' and ' + p.id + ' share one gap.');
    halves.set(loc.half, p.id); owners.set(across[0], p.id);
    const pt = node.p.slice(), dir = loc.dir.slice();   // mesh coordinates (the ground height offset included), as PREREG §2
    if (p.point && !(Math.hypot(pt[0] - p.point[0], pt[1] - p.point[1], pt[2] - p.point[2]) <= LIMITS.pointTol))
      refuse('mesh', 'port-point', 'Port ' + p.id + ' resolves to (' + pt.join(', ') + '), not the declared (' + p.point.join(', ') + ').', { resolved: pt, declared: p.point });
    if (p.dir && !(dir[0] * p.dir[0] + dir[1] * p.dir[1] + dir[2] * p.dir[2] >= 1 - LIMITS.dirTol))
      refuse('mesh', 'port-polarity', 'Port ' + p.id + ' runs along (' + dir.join(', ') + '), not the declared (' + p.dir.join(', ') + ').', { resolved: dir, declared: p.dir });
    const inGap = fixedAt.get(loc.half) || null;
    return Object.assign({}, p, { kind, half: loc.half, seg: loc.seg, node: nodeId, nodePoint: pt, segDir: dir, basis: across[0], fixedLoadInGap: inGap });
  });
  // for the labels only (/4): each contact's segment count on the stock mesh and the declared port on it, if any (a
  // ground-contact port, which the classifier above admits only at a contact with one segment)
  groundContact.forEach(c => { c.segments = m1.nodes[c.node].inc.length; const q = ports.find(p => p.kind === 'ground' && p.node === c.node); c.port = q ? q.id : null; });
  // for the labels only (/5): every conductor of the checked stock mesh (its nodes joined by its segments; the ground
  // plane joins nothing) that carries two or more ground-contact ports, with those ports (canonical order), the wire end
  // each sits on (w<k>b: the wire's first node, w<k>e: its last) and the conductor's wires (0-based). Read from the mesh
  // node each port resolves to, never from a port's name or the order or direction the wires are written in.
  const root = m1.nodes.map((_, i) => i), find = i => { while (root[i] !== i) { root[i] = root[root[i]]; i = root[i]; } return i; };
  m1.segs.forEach(s => { const a = find(s.n0), b = find(s.n1); if (a !== b) root[Math.max(a, b)] = Math.min(a, b); });
  const onConductor = new Map(), sharedGround = [];
  ports.forEach(p => { if (p.kind !== 'ground') return; const k = find(p.node); if (!onConductor.has(k)) onConductor.set(k, []); onConductor.get(k).push(p); });
  onConductor.forEach((ps, k) => {
    if (ps.length < 2) return;
    // a ground-contact port's node has one segment (the classifier above), so it is its wire's first or last node
    const ends = ps.map(p => { const w = m1.segs[p.seg].wire; return 'w' + (w + 1) + (p.node === firstNode[w] ? 'b' : 'e'); });
    const wires = [...new Set(m1.segs.filter(s => find(s.n0) === k).map(s => s.wire))].sort((a, b) => a - b);
    sharedGround.push({ ports: ps.map(p => p.id), ends, wires });
  });
  return { m0, m1, withSrc, ports, fixedInfo, groundContact, sharedGround };
}

/* ---------- small complex linear algebra (row-major re/im arrays), as fourport.js ---------- */
function norm1(n, re, im) { let best = 0; for (let j = 0; j < n; j++) { let s = 0; for (let i = 0; i < n; i++) s += Math.hypot(re[i * n + j], im[i * n + j]); if (s > best) best = s; } return best; }
function normInf(n, re, im) { let best = 0; for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < n; j++) s += Math.hypot(re[i * n + j], im[i * n + j]); if (s > best) best = s; } return best; }
function invNorm1(fac, n, luSolve, count) {
  let best = 0;
  for (let j = 0; j < n; j++) {
    const br = new Float64Array(n), bi = new Float64Array(n); br[j] = 1;
    const [xr, xi] = luSolve(fac, br, bi);
    if (count) count();
    let s = 0; for (let i = 0; i < n; i++) s += Math.hypot(xr[i], xi[i]);
    if (!Number.isFinite(s)) return NaN;
    if (s > best) best = s;
  }
  return best;
}
// ‖Ax − b‖∞ / (‖A‖∞ ‖x‖∞ + ‖b‖∞)
function residual(n, Ar, Ai, nInf, br, bi, xr, xi) {
  let err = 0, xm = 0, bm = 0;
  for (let i = 0; i < n; i++) {
    let rr = -br[i], ri = -bi[i];
    const row = i * n;
    for (let j = 0; j < n; j++) { const ar = Ar[row + j], ai = Ai[row + j]; rr += ar * xr[j] - ai * xi[j]; ri += ar * xi[j] + ai * xr[j]; }
    err = Math.max(err, Math.hypot(rr, ri)); xm = Math.max(xm, Math.hypot(xr[i], xi[i])); bm = Math.max(bm, Math.hypot(br[i], bi[i]));
  }
  const den = nInf * xm + bm;
  return den > 0 ? err / den : err;
}
// a source's current exactly as engine.js reads it: Σ sign × basis current, ascending basis index
function portCurrent(sg, xr, xi) { let ir = 0, ii = 0; for (let i = 0; i < sg.length; i++) { const g = sg[i]; if (g) { ir += g * xr[i]; ii += g * xi[i]; } } return [ir, ii]; }

/* ---------- matrix stage: one tap, one factorization, the unit columns, Y and its diagnostics ---------- */
function matrixStage(adm, msh, E, counters, timing) {
  const { MM, FP } = E;
  let tap = null;
  const t0 = now();
  counters.taps++;
  try { MM.solve(msh.withSrc, adm.f, c => { tap = c; return { tapped: true }; }); } catch (e) { refuse('matrix', 'solver-refused', String((e && e.message) || e)); }
  if (!tap) refuse('matrix', 'tap-unavailable', 'The solver copy has no tap.');
  const mesh = tap.mesh, N = tap.N;
  if (N !== mesh.bases.length || !sameMesh(mesh, msh.m1)) refuse('matrix', 'remesh', 'The matrix was built on another mesh than the one checked.');
  const warns = mesh.warnings.filter(w => !(adm.unq && GROUND_WARNING.test(w)));
  if (warns.length) refuse('matrix', 'mesh-warning', 'The solver warned: ' + warns[0]);
  // the ports with the stock partSign: the one unknown found in the mesh stage, and its sign
  const ports = msh.ports.map(p => {
    const loc = tap.locate(mesh, p.at);
    const sg = mesh.bases.map(b => tap.partSign(b, loc.half, loc.dir));
    const entries = [];
    sg.forEach((s, i) => { if (s) entries.push([i, s]); });
    if (loc.half !== p.half || entries.length !== 1 || entries[0][0] !== p.basis) refuse('matrix', 'junction', 'Port ' + p.id + ': the stock gap differs from the checked one.');
    return Object.assign({}, p, { sg, entries });
  });
  const Ar = Float64Array.from(tap.Zr), Ai = Float64Array.from(tap.Zi);
  if (!Ar.every(Number.isFinite) || !Ai.every(Number.isFinite)) refuse('matrix', 'non-finite', 'The impedance matrix has a non-finite entry.');
  const t1 = now();
  let fac;
  counters.factorizations++;
  try { fac = tap.luFactor(N, tap.Zr, tap.Zi); } catch (e) { refuse('matrix', 'singular', String((e && e.message) || e)); }
  const t2 = now();
  // P right-hand sides: +1 V across one gap, exactly 0 V across the others (engine.js: br[i] += sign × vr)
  const cols = ports.map(p => {
    const br = new Float64Array(N), bi = new Float64Array(N);
    p.sg.forEach((s, i) => { if (s) { br[i] += s * 1; bi[i] += s * 0; } });
    counters.unitSolves++;
    const [xr, xi] = tap.luSolve(fac, br, bi);
    return { br, bi, xr, xi };
  });
  const Y = ports.map(p => cols.map(c => portCurrent(p.sg, c.xr, c.xi)));
  const t3 = now();
  if (!Y.every(row => row.every(z => Number.isFinite(z[0]) && Number.isFinite(z[1]))) || !cols.every(c => c.xr.every(Number.isFinite) && c.xi.every(Number.isFinite)))
    refuse('matrix', 'non-finite', 'A unit solve is not finite.');
  const nInf = normInf(N, Ar, Ai);
  const res = cols.map(c => residual(N, Ar, Ai, nInf, c.br, c.bi, c.xr, c.xi));
  if (!res.every(r => r <= LIMITS.residual)) refuse('matrix', 'residual', 'A unit solve left a residual of ' + Math.max(...res).toExponential(2) + '.', { residual: res });
  const inv = invNorm1(fac, N, tap.luSolve, () => { counters.condSolves++; });
  const cond1A = norm1(N, Ar, Ai) * inv;
  if (!(cond1A < LIMITS.cond)) refuse('matrix', 'ill-conditioned', 'The impedance matrix is ill-conditioned (κ₁ = ' + cond1A.toExponential(2) + ').', { cond1A });
  const pas = FP.passivity(Y), rec = FP.reciprocity(Y);
  const pasOut = { eig: Array.from(pas.eig), min: pas.min, pass: pas.pass, pairErr: pas.pairErr, traceErr: pas.traceErr, checked: pas.checked };
  if (!pas.checked || !pas.eig.every(Number.isFinite)) refuse('matrix', 'passivity-unchecked', 'The passivity check did not converge.', pasOut);
  if (!pas.pass) refuse('matrix', 'non-passive', 'The port network is provably not passive: λmin of (Y + Yᴴ)/2 = ' + pas.min.toExponential(6) + ' S.', pasOut);
  // the open-circuit impedance matrix Z = Y⁻¹, when Y is well conditioned (unqualified: an open has no stock form)
  const n = ports.length, yr = new Float64Array(n * n), yi = new Float64Array(n * n);
  Y.forEach((row, i) => row.forEach((z, j) => { yr[i * n + j] = z[0]; yi[i * n + j] = z[1]; }));
  let cond1Y = Infinity, Zoc = null;
  try {
    counters.portFactorizations++;
    const fy = tap.luFactor(n, yr.slice(), yi.slice());
    cond1Y = norm1(n, yr, yi) * invNorm1(fy, n, tap.luSolve);
    if (cond1Y < LIMITS.cond) {
      const colsZ = [];
      for (let j = 0; j < n; j++) { const br = new Float64Array(n), bi = new Float64Array(n); br[j] = 1; colsZ.push(tap.luSolve(fy, br, bi)); }
      Zoc = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => [colsZ[j][0][i], colsZ[j][1][i]]));
    }
  } catch (e) { cond1Y = Infinity; }
  timing.fillMs = t1 - t0; timing.factorMs = t2 - t1; timing.columnsMs = t3 - t2; timing.diagnosticsMs = now() - t3;
  return { tap, mesh, N, ports, cols, Y, Ar, Ai, nInf, fac, diag: { cond1A, cond1Y, residual: res, passivity: pasOut, reciprocity: { abs: rec.abs, rel: rec.rel, flagged: rec.flagged } }, Zoc };
}

/* ---------- one state ---------- */
/* ---------- compensated arithmetic for the port network (Dekker's exact product, Ogita–Rump–Oishi Dot2) ----------
 * A sum of products is formed as if in twice the working precision and rounded once. It is used for the superposition
 * of the unit columns and for the port reduction only: the current of a near-open port is a small difference of large
 * currents (|I| ~ 1e-7 of its terms at a 1 GΩ load), which plain summation leaves with an error larger than the port
 * relation it must satisfy. One product with a unit factor is exact, so a unit state is still the stock unit drive bit
 * for bit; every operation is sign-symmetric, so a negated drive gives exactly negated currents. */
const SPLITTER = 134217729;   // 2^27 + 1
function prodErr(a, b, p) {   // a·b − p exactly, for p = fl(a·b) (no FMA; |a|, |b| < 1e300)
  let c = SPLITTER * a; const ah = c - (c - a), al = a - ah;
  c = SPLITTER * b; const bh = c - (c - b), bl = b - bh;
  return ((ah * bh - p) + ah * bl + al * bh) + al * bl;
}
class Acc {   // s + c: a running sum and its compensation
  constructor() { this.s = 0; this.c = 0; }
  add(t) { const s = this.s + t, z = s - this.s; this.c += (this.s - (s - z)) + (t - z); this.s = s; }
  prod(a, b) { if (a === 0 || b === 0) { this.add(a * b); return; } const p = a * b; this.add(p); this.c += prodErr(a, b, p); }
  val() { return this.s + this.c; }
  dd() { const h = this.s + this.c; return [h, this.c - (h - this.s)]; }
}
// a port voltage as two double-double numbers: [re hi, re lo, im hi, im lo]
const ddOf = z => [z[0], 0, z[1], 0];
const ddZero = v => v[0] === 0 && v[1] === 0 && v[2] === 0 && v[3] === 0;
const ddRound = v => [v[0] + v[1], v[2] + v[3]];
function ddAddTo(v, k, d) {   // v[k], v[k+1] += d, renormalized
  const s = v[k] + d, z = s - v[k], e = (v[k] - (s - z)) + (d - z), lo = v[k + 1] + e, h = s + lo;
  v[k] = h; v[k + 1] = lo - (h - s);
}
// Σ_q Y[p][q] V_q for one port p, as a double-double pair per part
function yv(Yp, Vd) {
  const re = new Acc(), im = new Acc();
  for (let q = 0; q < Vd.length; q++) {
    const v = Vd[q]; if (ddZero(v)) continue;
    const [yr, yi] = Yp[q];
    re.prod(yr, v[0]); re.prod(-yi, v[2]); im.prod(yr, v[2]); im.prod(yi, v[0]);
    if (v[1] !== 0 || v[3] !== 0) { re.prod(yr, v[1]); re.prod(-yi, v[3]); im.prod(yr, v[3]); im.prod(yi, v[1]); }
  }
  return [...re.dd(), ...im.dd()];
}
// the relation a port of U must satisfy, in twice the precision: open: I_p = 0; load: V_p + Z_L I_p = 0
function relation(t, Vp, Ip) {
  if (t.kind === 'open') return Ip;
  const re = new Acc(), im = new Acc();
  re.add(Vp[0]); re.add(Vp[1]); im.add(Vp[2]); im.add(Vp[3]);
  re.prod(t.R, Ip[0]); re.prod(t.R, Ip[1]); re.prod(-t.X, Ip[2]); re.prod(-t.X, Ip[3]);
  im.prod(t.R, Ip[2]); im.prod(t.R, Ip[3]); im.prod(t.X, Ip[0]); im.prod(t.X, Ip[1]);
  return [...re.dd(), ...im.dd()];
}
/* The reduction on the unknown-voltage ports U (open, load): rows equilibrated by their largest entry, solved with
 * the stock LU, its κ₁ checked, then refined (residual of the exact relations in twice the precision) until the
 * correction no longer changes the voltages. Vd is changed in place. */
function reduce(Y, terms, Vd, tap, counters) {
  const P = terms.length, U = [], isU = terms.map(t => t.kind === 'open' || t.kind === 'load');
  isU.forEach((u, p) => { if (u) U.push(p); });
  if (!U.length) return null;
  const n = U.length, Ar = new Float64Array(n * n), Ai = new Float64Array(n * n), br = new Float64Array(n), bi = new Float64Array(n), m = new Float64Array(n);
  U.forEach((p, r) => {
    let sr = 0, si = 0;
    for (let q = 0; q < P; q++) if (!isU[q]) { const [yr, yi] = Y[p][q], vr = Vd[q][0], vi = Vd[q][2]; sr += yr * vr - yi * vi; si += yr * vi + yi * vr; }
    const t = terms[p];
    if (t.kind === 'open') {
      U.forEach((q, c) => { Ar[r * n + c] = Y[p][q][0]; Ai[r * n + c] = Y[p][q][1]; });
      br[r] = -sr; bi[r] = -si;
    } else {
      const zr = t.R, zi = t.X;
      U.forEach((q, c) => { const [yr, yi] = Y[p][q]; Ar[r * n + c] = (p === q ? 1 : 0) + zr * yr - zi * yi; Ai[r * n + c] = zr * yi + zi * yr; });
      br[r] = -(zr * sr - zi * si); bi[r] = -(zr * si + zi * sr);
    }
    let mm = 0; for (let c = 0; c < n; c++) mm = Math.max(mm, Math.hypot(Ar[r * n + c], Ai[r * n + c]));
    if (!(mm > 0) || !Number.isFinite(mm)) refuse('state', 'ill-conditioned-state', 'A port relation of the reduction is empty or not finite.');
    m[r] = mm;
    for (let c = 0; c < n; c++) { Ar[r * n + c] /= mm; Ai[r * n + c] /= mm; }
    br[r] /= mm; bi[r] /= mm;
  });
  counters.reductions++; counters.portFactorizations++;
  let fac, cond;
  try { fac = tap.luFactor(n, Ar.slice(), Ai.slice()); cond = norm1(n, Ar, Ai) * invNorm1(fac, n, tap.luSolve); } catch (e) { cond = Infinity; }
  if (!(cond < LIMITS.cond)) refuse('state', 'ill-conditioned-state', 'The port reduction is ill-conditioned (κ₁ = ' + (Number.isFinite(cond) ? cond.toExponential(2) : 'singular') + ').', { cond1: cond });
  const [vr, vi] = tap.luSolve(fac, br, bi);
  const first = residual(n, Ar, Ai, normInf(n, Ar, Ai), br, bi, vr, vi);
  U.forEach((p, r) => { Vd[p] = [vr[r], 0, vi[r], 0]; });
  // refinement: r = relation(V) in twice the precision, δ = −A⁻¹ r (same equilibration), V += δ
  let steps = 0, last = Infinity;
  for (; steps < 6; steps++) {
    const rr = new Float64Array(n), ri = new Float64Array(n);
    U.forEach((p, r) => { const g = relation(terms[p], Vd[p], yv(Y[p], Vd)); rr[r] = -(g[0] + g[1]) / m[r]; ri[r] = -(g[2] + g[3]) / m[r]; });
    const [dr, di] = tap.luSolve(fac, rr, ri);
    let big = 0, size = 0;
    U.forEach((p, r) => { big = Math.max(big, Math.hypot(dr[r], di[r])); size = Math.max(size, Math.hypot(Vd[p][0], Vd[p][2])); });
    if (!Number.isFinite(big)) refuse('state', 'non-finite', 'The port reduction did not stay finite.');
    if (big === 0) break;
    U.forEach((p, r) => { ddAddTo(Vd[p], 0, dr[r]); ddAddTo(Vd[p], 2, di[r]); });
    last = big / (size || 1);
    if (last <= 1e-30) { steps++; break; }
  }
  // what is left of each relation, relative to its own scale (|V| + |Z_L||I| for a load, Σ|Y_pq||V_q| for an open)
  const left = U.map(p => {
    const I = yv(Y[p], Vd), g = relation(terms[p], Vd[p], I), t = terms[p];
    const sc = t.kind === 'open' ? Y[p].reduce((a, y, q) => a + cabs(y) * Math.hypot(Vd[q][0], Vd[q][2]), 0)
      : Math.hypot(Vd[p][0], Vd[p][2]) + Math.hypot(t.R, t.X) * Math.hypot(I[0], I[2]);
    const g0 = Math.hypot(g[0] + g[1], g[2] + g[3]);
    return sc > 0 ? g0 / sc : g0;
  });
  return { U, cond1: cond, residual: first, refined: { steps, lastStep: last, relation: left } };
}
function stateOf(st, adm, mat, E, counters, cache, unqualifiedWhy) {
  const { MM } = E, { tap, mesh, N, ports, cols, Y } = mat, P = ports.length;
  const terms = ports.map(p => st.terms[p.user]);   // canonical order
  const Vd = terms.map(t => ddOf(t.kind === 'drive' ? phasor(t.mag, t.phase) : [0, 0]));
  const red = reduce(Y, terms, Vd, tap, counters);
  const V = Vd.map(ddRound);
  if (!V.every(z => Number.isFinite(z[0]) && Number.isFinite(z[1]))) refuse('state', 'non-finite', 'State ' + st.id + ': a port voltage is not finite.');
  // the antenna currents: the complex superposition of the unit columns, each basis current rounded once
  const xr = new Float64Array(N), xi = new Float64Array(N), live = [];
  Vd.forEach((v, q) => { if (!ddZero(v)) live.push(q); });
  if (live.length) {
    for (let i = 0; i < N; i++) {
      const re = new Acc(), im = new Acc();
      for (const q of live) {
        const v = Vd[q], a = cols[q].xr[i], b = cols[q].xi[i];
        re.prod(a, v[0]); re.prod(-b, v[2]); im.prod(a, v[2]); im.prod(b, v[0]);
        if (v[1] !== 0 || v[3] !== 0) { re.prod(a, v[1]); re.prod(-b, v[3]); im.prod(a, v[3]); im.prod(b, v[1]); }
      }
      xr[i] = re.val(); xi[i] = im.val();
    }
  }
  const I = ports.map(p => portCurrent(p.sg, xr, xi));
  const IY = ports.map((_, p) => ddRound(yv(Y[p], Vd)));
  // half-segment currents along each segment's direction, exactly as engine.js maps the basis currents
  const H = mesh.halves.length, hr = new Float64Array(H), hi = new Float64Array(H), segs = mesh.segs;
  mesh.bases.forEach((b, i) => [b.a, b.b].forEach(pp => {
    if (!pp) return;
    const s = pp.d[0] * segs[pp.seg].dir[0] + pp.d[1] * segs[pp.seg].dir[1] + pp.d[2] * segs[pp.seg].dir[2] > 0 ? 1 : -1;
    hr[pp.half] += s * xr[i]; hi[pp.half] += s * xi[i];
  }));
  if (!I.every(z => Number.isFinite(z[0]) && Number.isFinite(z[1])) || !hr.every(Number.isFinite) || !hi.every(Number.isFinite)) refuse('state', 'non-finite', 'State ' + st.id + ': a current is not finite.');
  // the state against the stock matrix: A x = Σ V_q s_q (the port voltages as gap EMFs)
  const br = new Float64Array(N), bi = new Float64Array(N);
  ports.forEach((p, q) => { const [vr, vi] = V[q]; p.sg.forEach((s, i) => { if (s) { br[i] += s * vr; bi[i] += s * vi; } }); });
  const resid = residual(N, mat.Ar, mat.Ai, mat.nInf, br, bi, xr, xi);
  if (!(resid <= LIMITS.residual)) refuse('state', 'state-residual', 'State ' + st.id + ' leaves a residual of ' + resid.toExponential(2) + '.', { residual: resid });
  const peakI = Math.max(0, ...I.map(cabs)), peakV = Math.max(0, ...V.map(cabs));
  const floorI = Math.max(FLOORS.absI, FLOORS.relI * peakI), floorV = Math.max(FLOORS.absV, FLOORS.relV * peakV);
  const openI = [], loadRel = [];
  terms.forEach((t, p) => {
    if (t.kind === 'open') { openI.push(cabs(I[p])); if (!(cabs(I[p]) <= floorI)) refuse('state', 'open-constraint', 'State ' + st.id + ', port ' + ports[p].id + ': the open gap carries ' + cabs(I[p]).toExponential(3) + ' A.'); }
    if (t.kind === 'load') {
      const er = V[p][0] + (t.R * I[p][0] - t.X * I[p][1]), ei = V[p][1] + (t.R * I[p][1] + t.X * I[p][0]);
      const r = Math.hypot(er, ei), scale = cabs(V[p]) + Math.hypot(t.R, t.X) * cabs(I[p]);
      loadRel.push(scale > 0 ? r / scale : 0);
      if (!(r <= LIMITS.loadRel * scale + 1e-18)) refuse('state', 'load-constraint', 'State ' + st.id + ', port ' + ports[p].id + ': V + Z_L I = ' + r.toExponential(3) + ' V.');
    }
  });
  // works: signed port work ½ Re(V I*), source work over the driven ports, load work ½ R |I|², the fixed loads
  const wPort = V.map((v, p) => 0.5 * (v[0] * I[p][0] + v[1] * I[p][1]));
  let wSrc = 0; terms.forEach((t, p) => { if (t.kind === 'drive') wSrc += wPort[p]; });
  const wLoad = terms.map((t, p) => (t.kind === 'load' ? 0.5 * t.R * (I[p][0] * I[p][0] + I[p][1] * I[p][1]) : null));
  const wFixed = tap.pwLoads.map(l => (l.on ? 0.5 * l.zr * (hr[l.half] * hr[l.half] + hi[l.half] * hi[l.half]) : 0));
  const apparent = V.reduce((a, v, p) => a + cabs(v) * cabs(I[p]) / 2, 0);
  const loadTotal = wLoad.reduce((a, w) => a + (w || 0), 0), fixedTotal = wFixed.reduce((a, w) => a + w, 0);
  const zero = V.every(z => z[0] === 0 && z[1] === 0);
  // drive impedance at the gap of each driven port, as engine.js forms a source's Z
  const Z = [], Zwhy = [];
  terms.forEach((t, p) => {
    if (t.kind !== 'drive') { Z.push(null); Zwhy.push('not a driven port'); return; }
    if (!(cabs(V[p]) > floorV)) { Z.push(null); Zwhy.push('no drive voltage'); return; }
    if (!(cabs(I[p]) > floorI)) { Z.push(null); Zwhy.push('no current through the gap (|I| ≤ ' + floorI.toExponential(2) + ' A)'); return; }
    const [ir, ii] = I[p], [vr, vi] = V[p], den = ir * ir + ii * ii;
    Z.push([(vr * ir + vi * ii) / den, (vi * ir - vr * ii) / den]); Zwhy.push(null);
  });
  // terminal impedance at each port: +1 V there, every other drive and short at 0 V, opens and loads as in the state
  const Zth = [], ZthWhy = [], ZthQualified = [];
  terms.forEach((t, p) => {
    const sig = p + '|' + terms.map((u, q) => (q === p ? 'D' : u.kind === 'open' ? 'O' : u.kind === 'load' ? 'L' + u.R + ',' + u.X : 'S')).join(';');
    if (!cache.has(sig)) {
      const tt = terms.map((u, q) => (q === p ? { kind: 'drive', mag: 1, phase: 0 } : u.kind === 'open' || u.kind === 'load' ? u : { kind: 'short' }));
      const VV = tt.map(u => ddOf(u.kind === 'drive' ? [1, 0] : [0, 0]));
      reduce(Y, tt, VV, tap, counters);
      const II = Y.map(row => ddRound(yv(row, VV)));
      const [a, b] = II[p], den = a * a + b * b, fl = Math.max(FLOORS.absI, FLOORS.relI * Math.max(...II.map(cabs)));
      cache.set(sig, Math.hypot(a, b) > fl ? { z: [a / den, -b / den], why: null } : { z: null, why: 'no current through the gap for 1 V at this port (|I| ≤ ' + fl.toExponential(2) + ' A)' });
    }
    const c = cache.get(sig); Zth.push(c.z); ZthWhy.push(c.why);
    // with another port open the configuration has no stock form: the value is the network's, not Calculate parity
    ZthQualified.push(!unqualifiedWhy.length && !terms.some((u, q) => q !== p && u.kind === 'open'));
  });
  // fields from the coherent currents: unmodified makePattern with a reference input power of 1 W (it cancels)
  let pattern = null, patternWhy = null, flux = null, fluxWhy = null;
  if (zero) { patternWhy = fluxWhy = 'zero excitation: no current, no field'; }
  else if (adm.medium === 'real') { patternWhy = fluxWhy = 'real ground: unqualified in v1 (the currents are solved over the perfect mirror)'; }
  else {
    const resLike = { mesh, k: tap.k, halfRe: hr, halfIm: hi, Pin: 1, mirrorMix: false };
    const pat = MM.makePattern(resLike, adm.model);
    counters.patterns++;
    if (adm.dirs) {
      const U = adm.dirs.map(([el, az]) => pat.gain(el, az).tot / (4 * Math.PI));
      const defined = wSrc > LIMITS.workRel * apparent;
      pattern = { U, gain: defined ? adm.dirs.map(([el, az]) => pat.gain(el, az).tot / wSrc) : null, gainWhy: defined ? null : 'the source work is not above 1e-9 of the apparent power: no normalized gain' };
    } else patternWhy = 'no directions asked for';
    if (adm.flux) { const r = MM.power.radiated(resLike, adm.model, { pat }); flux = r.power; fluxWhy = r.power === null ? r.why : null; }
    else fluxWhy = 'not asked for';
  }
  // back to the user's port order
  const u = adm.toCanon, pick = arr => adm.ports.map((_, k) => arr[u[k]]);
  return {
    id: st.id, terms: st.terms, zero,
    qualified: !unqualifiedWhy.length && !terms.some(t => t.kind === 'open'),
    unqualifiedWhy: unqualifiedWhy.concat(terms.some(t => t.kind === 'open') ? ['an open port: I = 0 at the gap has no stock Calculate representation; checked by its own constraints and closed-form circuit relations, not by Calculate parity'] : []),
    V: pick(V), I: pick(I), IY: pick(IY), Z: pick(Z), Zwhy: pick(Zwhy), Zth: pick(Zth), ZthWhy: pick(ZthWhy), ZthQualified: pick(ZthQualified),
    work: { port: pick(wPort), load: pick(wLoad), source: wSrc, loadTotal, fixed: wFixed, fixedTotal, apparent, net: wSrc - loadTotal - fixedTotal },
    floors: { I: floorI, V: floorV }, peakI, peakV,
    halves: { re: hr, im: hi },
    checks: { residual: resid, openI, loadRel, reduction: red ? { n: red.U.length, cond1: red.cond1, residual: red.residual, refined: red.refined } : null },
    pattern, patternWhy, flux, fluxWhy
  };
}

/* ---------- labels (S2, /3, /4, /5): what the qualified evidence covers; nothing here changes a number ---------- */
// Envelopes, each for the preregistered tested combinations only: S1 (free space or perfect ground with every wire clear
// of the ground (/3), one to three ports at wire centres, no fixed load), S2-1 (perfect ground, one or two ports, each
// at a ground contact of a conductor of its own (/5), and no other ground contact (/4), no fixed load), S2-2 (free
// space, four or five ports at wire centres, no fixed load), S2-3 (free space, one to three ports at wire centres,
// exactly one type-1 fixed load at the strict centre w<k>c of a wire without a port, at an interior node of that wire
// only). Everything else the core accepts is answered but labelled unqualified: one code, one reason each.
const FIXED_CENTRE = /^w([1-9]\d*)c$/;
const andList = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
function labelsOf(adm, msh, mat) {
  const codes = [], why = [];
  const add = (code, text) => { if (!codes.includes(code)) { codes.push(code); why.push(text); } };
  const P = mat.ports.length, nG = mat.ports.filter(p => p.kind === 'ground').length, nC = P - nG;
  const pec = adm.medium === 'pec', real = adm.medium === 'real';
  if (real) add('real-ground', 'real ground: admitted only with opts.unqualified (regression); the currents are solved as stock solves them, patterns and flux are not given');
  if (((adm.model.material === undefined ? 0 : adm.model.material) | 0) !== 0) add('lossy', 'lossy conductor: admitted only with opts.unqualified; its conductor work is not available, so there is no energy closure');
  if (P >= 6) add('ports-6', P + ' ports: admitted up to the cap of ' + CAPS.ports + ', but no qualified fixture has more than five');
  if (nG > 0) {
    if (real) add('ground-port-real', 'a port at a ground contact over real ground: ground-contact ports are qualified over perfect ground only (S2-1)');
    if (nG > 2) add('ground-ports-3', nG + ' ports at ground contacts: S2-1 covers one or two');
    if (nC > 0) add('ground-centre-mixed', 'ground-contact and wire-centre ports in one call: no qualified fixture mixes them');
  }
  // a wire on the ground with wire-centre ports only (/3): no S1 or S2 fixture has one (the S1 ground fixtures are 5 to
  // 6.5 m above perfect ground; S2-1 qualifies ports at the contacts themselves). With a ground-contact port present,
  // ground-centre-mixed already covers any centre port, so the two codes never meet.
  const gc = msh.groundContact;
  if (nG === 0 && gc.length) add('ground-contact-centre', 'a wire touches the ground (' + gc.map(c => (c.ends.length ? c.ends.join(', ') : 'mesh node ' + c.node)).join('; ') +
    ') and every port is a wire-centre port: S1 qualifies centre ports only with every wire clear of the ground, S2-1 only ports at the ground contacts');
  // a ground contact without a declared port while a ground-contact port is present (/4): S2-1's evidence (M1, M2) is one
  // or two contacts, each the single-segment end of a wire with its own declared port. Any other contact (another earthed
  // wire, the far end of a wire led back to the ground, the nodes of a wire lying within the contact tolerance) is outside
  // it, even where declaring that contact as a shorted port solves bitwise the same. Without a ground-contact port,
  // ground-contact-centre above names every contact, so the two codes never meet.
  if (nG > 0) {
    const loose = gc.filter(c => !(c.port !== null && c.segments === 1 && c.ends.length === 1));
    if (loose.length) add('ground-contact-unported', loose.length + (loose.length > 1 ? ' ground contacts carry' : ' ground contact carries') + ' no declared port (' +
      loose.map(c => (c.ends.length ? c.ends.join('+') : 'mesh node ' + c.node) + (c.segments !== 1 ? ' (' + c.segments + ' segments)' : '')).join(', ') +
      '): S2-1 qualifies one or two ground contacts, each a wire end with one segment and its own ground-contact port');
  }
  // two ground-contact ports on one conductor (/5): S2-1's evidence (M1, M2) puts each ground-contact port on a conductor
  // of its own, one monopole each. The two ends of one wire inside the contact tolerance (N1, found in the publication
  // review: /4 passes it, as each end is a single-segment contact with its own port) and the feet of a bent pair, a half
  // loop or an inverted U are each one conductor of the stock mesh, whichever order or direction the wires are written
  // in. Only ground-contact ports count; a conductor's further contacts are ground-contact-unported's (/4).
  if (msh.sharedGround.length) add('ground-ports-one-conductor', msh.sharedGround.map(s => 'ports ' + andList(s.ports.map((id, i) => id + ' (' + s.ends[i] + ')')) +
    ' are ground contacts of one conductor (' + s.wires.map(w => 'w' + (w + 1)).join(', ') + ')').join('; ') + ': S2-1\'s evidence (M1, M2) puts each ground-contact port on a conductor of its own');
  if (P >= 4 && pec) add('many-ports-pec', P + ' ports over perfect ground: four and five ports are qualified in free space only (S2-2)');
  const fixed = msh.fixedInfo;
  if (fixed.length) {
    if (fixed.length > 1) add('fixed-loads-2', fixed.length + ' fixed model loads: S2-3 covers exactly one');
    if (pec) add('fixed-load-pec', 'a fixed model load over perfect ground: S2-3 covers free space only');
    if (nG > 0) add('fixed-load-ground-port', 'a fixed model load with a ground-contact port: no qualified fixture combines them');
    if (P > 3) add('fixed-load-many-ports', 'a fixed model load with ' + P + ' ports: S2-3 covers one to three');
    fixed.forEach(l => {
      const name = 'load ' + (l.index + 1) + ' (' + l.pos + ')';
      if (typeof l.pos !== 'string' || !FIXED_CENTRE.test(l.pos)) add('fixed-load-position', name + ' is not at the strict wire-centre position w<k>c');
      if (mat.ports.some(p => p.half === l.half)) add('fixed-load-in-port-gap', name + ' is in a port gap, in series with the source plane (the four-square regression only)');
      if (mat.ports.some(p => p.wire === l.wire)) add('fixed-load-on-port-wire', name + ' is on a wire that carries a port: S2-3 covers a load on a passive wire');
      if (!(l.wiresAt === 1 && l.incident === 2 && !l.ground)) add('fixed-load-junction', name + ' is not at an interior node of one wire');
    });
  }
  const envelope = codes.length ? null : fixed.length === 1 ? 'S2-3' : nG > 0 ? 'S2-1' : P >= 4 ? 'S2-2' : 'S1';
  return { codes, why, envelope };
}

/* ---------- the call ---------- */
function solve(input) {
  const counters = { meshes: 0, taps: 0, factorizations: 0, unitSolves: 0, condSolves: 0, portFactorizations: 0, reductions: 0, patterns: 0 };
  const timing = {}, t0 = now();
  try {
    let E;
    try { E = engine(); } catch (e) { refuse('tap', 'tap-unavailable', String((e && e.message) || e)); }
    const adm = admit(input, E);
    const msh = meshStage(adm, E, counters);
    const mat = matrixStage(adm, msh, E, counters, timing);
    const t1 = now(), cache = new Map();
    // what the qualification evidence covers (S1 and S2 envelopes); everything else the core accepts is answered but
    // labelled unqualified, with a code and the reason
    const lab = labelsOf(adm, msh, mat), unqualifiedWhy = lab.why;
    const states = adm.states.map(st => stateOf(st, adm, mat, E, counters, cache, unqualifiedWhy));
    timing.statesMs = now() - t1; timing.totalMs = now() - t0;
    const u = adm.toCanon, n = adm.ports.length;
    const userY = M => (M ? Array.from({ length: n }, (_, a) => Array.from({ length: n }, (_, b) => M[u[a]][u[b]].slice())) : null);
    const mesh = mat.mesh;
    return {
      ok: true, version: VERSION, qualified: !unqualifiedWhy.length, envelope: lab.envelope, unqualifiedCodes: lab.codes, unqualifiedWhy, medium: adm.medium, f: adm.f, lambda: mesh.lambda, k: mat.tap.k, N: mat.N,
      segments: mesh.segs.length, wireSegments: mesh.wireSegs.map(a => a.length),
      ports: adm.ports.map((_, k) => {
        const p = mat.ports[u[k]];
        return { id: p.id, at: p.at, wire: p.wire, where: p.where, kind: p.kind, node: p.node, point: p.nodePoint, dir: p.segDir, half: p.half, seg: p.seg, basis: p.entries,
          fixedLoadInGap: p.fixedLoadInGap, plane: p.fixedLoadInGap ? 'the source terminals in series with the fixed load in this gap' : 'the gap terminals' };
      }),
      Y: userY(mat.Y), Zoc: userY(mat.Zoc), ZocWhy: mat.Zoc ? 'Y⁻¹: open-circuit impedances, unqualified (an open gap has no stock form)' : 'Y is ill-conditioned: no Y⁻¹',
      diag: Object.assign({}, mat.diag, { residual: adm.ports.map((_, k) => mat.diag.residual[u[k]]) }),
      groundContact: msh.groundContact,
      fixedLoads: mat.tap.pwLoads.map(l => ({ index: l.index, half: l.half, R: l.zr, X: l.zi, on: !!l.on, port: (mat.ports.find(p => p.half === l.half) || {}).id || null })),
      mesh: { N: mesh.bases.length, halves: mesh.halves.length, segs: mesh.segs.map(s => [s.wire, s.len, s.a, s.p0[0], s.p0[1], s.p0[2], s.p1[0], s.p1[1], s.p1[2]]) },
      states, counters, timing, provenance: Object.assign({}, E.prov)
    };
  } catch (e) {
    if (e instanceof Refusal) return { ok: false, refused: { stage: e.stage, code: e.code, why: e.message, detail: e.detail }, counters, timing };
    return { ok: false, refused: { stage: 'internal', code: 'internal-error', why: String((e && e.stack) || e), detail: null }, counters, timing };
  }
}

module.exports = { VERSION, CAPS, LIMITS, FLOORS, solve, provenance };
