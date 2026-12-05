/* Multiport qualification S2: the comparator of the second slice (PREREG-S2.md §5–§8 in the lane's scratch), frozen
 * with s2-fixtures.js before any S2 comparison. Every fixture runs the unchanged S1 comparator (compare.js runFixture:
 * every S1 gate with its S1 threshold), then the S2 gates of its class. Nothing compared is rounded, clipped or
 * symmetrized. A gate is a record { gate, state, pass, value, limit, note }; "exact" means === on every number, as in
 * S1. Validation only. */
'use strict';
const F = require('./fixtures.js');
const S2 = require('./s2-fixtures.js');
const Cmp = require('./compare.js');
const G = F.GATES;
const { cabs, csub, peak, pairs, maxDiff, physicalDiff, reversedFixture } = Cmp;

const exact = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const exactZ = (a, b) => a.length === b.length && a.every((z, i) => z[0] === b[i][0] && z[1] === b[i][1]);
const exactH = (a, b) => exact(Array.from(a.re), Array.from(b.re)) && exact(Array.from(a.im), Array.from(b.im));
const relOf = cls => (cls === 'load' ? G.relLoad : G.relDrive);
const refusalOf = c => (c && c.refused ? c.refused.stage + '/' + c.refused.code + ': ' + c.refused.why : 'no answer');
const wireOf = p => +/^w(\d+)/.exec(p.at)[1] - 1;
const copy = S2.copy;

function recorder(id) {
  const rec = { fixture: id, gates: [], notes: [] };
  rec.gate = (g, state, pass, value, limit, note) => {
    rec.gates.push({ gate: g, state: state || null, pass: !!pass, value: value === undefined ? null : value, limit: limit === undefined ? null : limit, note: note || null });
    return !!pass;
  };
  return rec;
}
const solveC = (core, fx, states, opts) => core.solve({ model: fx.model, f: fx.f, ports: fx.ports, states, opts: Object.assign({}, fx.opts || {}, opts || {}) });
const stateOf = (fx, id) => fx.states.find(s => s.id === id);

/* ---------- V: the candidate version, the S1 caps, limits and floors unchanged ---------- */
function versionGate(core) {
  const rec = recorder('s2-version');
  rec.gate('V', 'version', core.VERSION === S2.EXPECTED_VERSION, core.VERSION, S2.EXPECTED_VERSION, 'the S2 candidate (labels and scope; the numerics of /1)');
  const caps = JSON.stringify(Object.assign({}, core.CAPS)) === JSON.stringify(Object.assign({}, F.FROZEN_CAPS));
  rec.gate('V', 'caps', caps, core.CAPS, F.FROZEN_CAPS, 'the hard caps of S1, unchanged');
  const lim = Object.entries(F.FROZEN_LIMITS).every(([k, v]) => core.LIMITS[k] === v);
  rec.gate('V', 'limits', lim, core.LIMITS, F.FROZEN_LIMITS, 'the limits of S1, unchanged');
  rec.gate('V', 'floors', JSON.stringify(Object.assign({}, core.FLOORS)) === JSON.stringify(Object.assign({}, G.floors)), core.FLOORS, G.floors);
  const pv = core.provenance();
  rec.gate('V', 'engine', pv.engineSha256 === '0cdfae715828496bfc4bb35313fd0ccb2e2b6ff3e3f8f25f8bacb2784d65e75a' && pv.fourportSha256 === '2d90952d519353ffd525b3a220a1b4579a242c18f83ab0cf1f64071af9200969' && pv.anchors === 2,
    pv, 'engine.js 0cdfae71…, fourport.js 2d90952d…, two anchors', 'the released engine and tap');
  return rec;
}

/* ---------- L: labels ---------- */
const ENVELOPE_OF = { M2: 'S2-1', M1: 'S2-1', M2IMG: 'S1', P5: 'S2-2', P4: 'S2-2', F3L: 'S2-3', F3L0: 'S2-3', F3U: 'S1', F3P4: 'S2-2' };
function labelCheck(rec, id, out, want) {
  if (!out || !out.ok) return rec.gate('L', id, false, refusalOf(out), 'accepted');
  const codes = Array.isArray(out.unqualifiedCodes) ? out.unqualifiedCodes : null;
  const sameCodes = !!codes && codes.length === want.codes.length && want.codes.every(c => codes.includes(c)) && new Set(codes).size === codes.length;
  const envelope = out.envelope === undefined ? 'absent' : out.envelope;
  const why = Array.isArray(out.unqualifiedWhy) && codes ? out.unqualifiedWhy.length === codes.length : false;
  return rec.gate('L', id, out.qualified === want.qualified && envelope === want.envelope && sameCodes && why,
    { qualified: out.qualified, envelope, codes, why: out.unqualifiedWhy }, { qualified: want.qualified, envelope: want.envelope, codes: want.codes }, 'the preregistered label');
}
const labelInput = fx => ({ model: fx.model, f: fx.f, ports: fx.ports, states: [{ id: 'Z', terms: fx.ports.map(() => F.SHORT) }], opts: Object.assign({}, fx.opts || {}, { flux: false }) });
function fixtureLabel(rec, fx, core) {
  const want = { qualified: true, envelope: ENVELOPE_OF[fx.group], codes: [] };
  labelCheck(rec, fx.id, core.solve(labelInput(fx)), want);
}
function labelCase(lc, core) {
  const rec = recorder('L-' + lc.id);
  labelCheck(rec, lc.id, core.solve(lc.input()), lc);
  return rec;
}

/* ---------- class 1: attachment, sign, orientation, image ---------- */
function sameMeshS(a, b) {
  return a.bases.length === b.bases.length && a.segs.length === b.segs.length && a.halves.length === b.halves.length &&
    a.segs.every((s, i) => { const t = b.segs[i]; return s.wire === t.wire && s.len === t.len && s.a === t.a && exact(s.p0, t.p0) && exact(s.p1, t.p1); });
}
// M-ATT: each port at a ground contact with one segment and one half-basis, at its declared point and polarity, on a
// stock mesh that is the same with and without the ports
function attachGate(rec, fx, cand, MM) {
  if (!cand || !cand.ok) { rec.gate('M-ATT', null, false, refusalOf(cand), 'an answer'); return; }
  const mWith = MM.solvedMesh(F.stockModel(fx, fx.ports.map(() => F.SHORT)), fx.f), mNo = MM.solvedMesh(fx.model, fx.f);
  const same = sameMeshS(mWith, mNo);
  fx.ports.forEach((p, k) => {
    const cp = cand.ports[k], loc = MM.locate(mWith, p.at), seg = mWith.segs[loc.seg], nodeId = loc.half % 2 ? seg.n1 : seg.n0, node = mWith.nodes[nodeId];
    const across = mWith.bases.filter(b => b.node === nodeId), list = mWith.wireSegs[wireOf(p)];
    const endHalf = /b$/.test(p.at) ? 2 * list[0] : 2 * list[list.length - 1] + 1;
    const v = { kind: cp.kind, ground: node.ground, incident: node.inc.length, unknowns: across.length, halfBasis: across.length === 1 && across[0].b === null,
      half: cp.half, stockHalf: loc.half, endHalf, point: cp.point, nodePoint: node.p, dir: cp.dir, sameMesh: same };
    rec.gate('M-ATT', p.id, cp.kind === 'ground' && node.ground === true && node.inc.length === 1 && v.halfBasis && loc.half === endHalf && cp.half === loc.half &&
      exact(cp.point, p.point) && exact(node.p, p.point) && exact(cp.dir, p.dir) && same, v, 'exact',
      'ground contact, one segment, one half-basis, the end half of the wire, declared point and polarity, the mesh with and without the ports identical');
  });
}
// M-SIGN: +1 V at a monopole: R > 0, Re I > 0, W > 0 into the antenna, and the vertical pattern (horizon ≫ zenith)
function signGate(rec, fx, deps) {
  const { core, ref } = deps, dirs = S2.SIGN_DIRS.horizon.concat(S2.SIGN_DIRS.zenith), nh = S2.SIGN_DIRS.horizon.length, B = G.shortDipole.broadside;
  for (const id of fx.s2.sign) {
    const st = stateOf(fx, id), q = st.terms.findIndex(t => t.kind === 'drive' && t.mag === 1 && t.phase === 0);
    const rs = ref.solveState(fx, st.terms, { dirs }), p = rs.ports[q];
    const hz = Math.max(...rs.pattern.U.slice(0, nh)), zn = Math.max(...rs.pattern.U.slice(nh));
    rec.gate('M-SIGN', id + ':stock', p.R > 0 && p.I[0] > 0 && p.P > 0 && hz > B * zn, { R: p.R, X: p.X, Ire: p.I[0], P: p.P, horizon: hz, zenith: zn }, 'R > 0, Re I > 0, W > 0, max U(5°) > 1e3 max U(89°)');
    const c = solveC(core, fx, [st], { dirs });
    if (!c || !c.ok) { rec.gate('M-SIGN', id + ':candidate', false, refusalOf(c)); continue; }
    const s = c.states[0], hc = Math.max(...s.pattern.U.slice(0, nh)), zc = Math.max(...s.pattern.U.slice(nh));
    rec.gate('M-SIGN', id + ':candidate', s.Z[q] !== null && s.Z[q][0] > 0 && s.I[q][0] > 0 && s.work.port[q] > 0 && hc > B * zc,
      { R: s.Z[q] && s.Z[q][0], X: s.Z[q] && s.Z[q][1], Ire: s.I[q][0], W: s.work.port[q], horizon: hc, zenith: zc }, 'R > 0, Re I > 0, W > 0, max U(5°) > 1e3 max U(89°)');
  }
}
// the same monopole written top-down: its ground contact is the e end, its port w<k>e runs downwards, and the same
// physical drive needs the opposite voltage
function orientedFixture(fx, w) {
  const r = copy(fx), a = r.model.wires[w];
  [a.x1, a.y1, a.z1, a.x2, a.y2, a.z2] = [a.x2, a.y2, a.z2, a.x1, a.y1, a.z1];
  r.id = fx.id + '-ori' + (w + 1);
  r.ports.forEach(p => { if (wireOf(p) === w) { p.at = p.at.replace(/b$/, 'e'); p.dir = p.dir.map(x => -x); } });
  r.flip = r.ports.map(p => (wireOf(p) === w ? -1 : 1));
  return r;
}
const segKey = s => { const a = s.slice(3, 6).join(','), b = s.slice(6, 9).join(','); return a < b ? a + '|' + b : b + '|' + a; };
function orientGate(rec, fx, deps) {
  const { core, ref } = deps, w = fx.s2.orient.wire, sid = fx.s2.orient.state, st = stateOf(fx, sid), rfx = orientedFixture(fx, w);
  const terms = st.terms.map((t, k) => (rfx.flip[k] < 0 && t.kind === 'drive' ? F.drv(-t.mag, t.phase) : t));
  const base = ref.solveState(fx, st.terms), rr = ref.solveState(rfx, terms);
  const ka = new Set(base.mesh.segs.map(segKey)), kb = new Set(rr.mesh.segs.map(segKey));
  const s = physicalDiff(base.halfGeom, base.halves, rr.halfGeom, rr.halves);
  const sameDisc = ka.size === kb.size && [...ka].every(k => kb.has(k)) && s.missing === 0;
  const bc = solveC(core, fx, [st], { flux: false }), rc = solveC(core, rfx, [{ id: sid + '-ori', terms }], { flux: false });
  const out = { sameDiscretization: sameDisc, stock: s };
  if (!bc || !bc.ok || !rc || !rc.ok) { rec.gate('M-ORI', sid + ':candidate', false, refusalOf(bc && bc.ok ? rc : bc)); rec.orientation = out; return; }
  const c = physicalDiff(base.halfGeom, bc.states[0].halves, rr.halfGeom, rc.states[0].halves);
  const portsOk = rfx.flip.every((f, p) => cabs(csub([f * rc.states[0].I[p][0], f * rc.states[0].I[p][1]], bc.states[0].I[p])) <= G.reversal * peak(bc.states[0].I));
  const att = rfx.ports.every((p, k) => rc.ports[k].kind === 'ground' && exact(rc.ports[k].dir, p.dir) && exact(rc.ports[k].point, p.point));
  Object.assign(out, { candidate: Object.assign(c, { portsOk, attachment: att }) });
  rec.orientation = out;
  if (!sameDisc) {   // PREREG-S2 §5.2: a changed discretization is labelled and the comparison is reported apart, not gated
    rec.notes.push('M-ORI ' + sid + ': the reversed orientation changes the physical discretization; the comparison is reported apart (rec.orientation), not gated');
    rec.gate('M-ORI', sid + ':attachment', att, att, 'ground contact at the e end, polarity downwards');
    return;
  }
  rec.gate('M-ORI', sid + ':stock', s.rel <= G.reversal, s, G.reversal, 'stock: wire ' + (w + 1) + ' written top-down (port at its e end), physical frame');
  rec.gate('M-ORI', sid + ':candidate', c.missing === 0 && c.rel <= G.reversal && portsOk && att, out.candidate, G.reversal, 'candidate: the same, ports flipped');
}
// M-IMG: perfect ground against its explicit image (the free-space dipole pair at twice the voltage): the same
// currents on the upper half, port currents equal (image theory; same engine, a different representation)
function upperDiff(gm, hm, gd, hd) {
  const A = new Map(), B = new Map();
  gm.forEach((h, i) => A.set(h.mid.map(x => Math.round(x * 1e9)).join(','), [0, 1, 2].map(c => [hm.re[i] * h.dir[c], hm.im[i] * h.dir[c]])));
  gd.forEach((h, i) => { if (h.mid[2] > 0) B.set(h.mid.map(x => Math.round(x * 1e9)).join(','), [0, 1, 2].map(c => [hd.re[i] * h.dir[c], hd.im[i] * h.dir[c]])); });
  let d = 0, pk = 0, missing = Math.abs(A.size - B.size);
  for (const [k, va] of A) {
    const vb = B.get(k);
    if (!vb) { missing++; continue; }
    for (let c = 0; c < 3; c++) { d = Math.max(d, cabs(csub(va[c], vb[c]))); pk = Math.max(pk, cabs(va[c])); }
  }
  return { d, peak: pk, rel: d / pk, missing };
}
function imageGate(rec, fx, deps) {
  const { core, ref } = deps, ifx = S2.byId('M2IMG-' + fx.mesh + '-' + fx.f), out = [];
  if (!ifx) { rec.gate('M-IMG', null, false, 'no image fixture for ' + fx.id); return; }
  for (const sid of fx.s2.image) {
    const st = stateOf(fx, sid), ist = stateOf(ifx, sid);
    const twice = st.terms.every((t, k) => { const u = ist.terms[k]; if (t.kind !== 'drive') return u.kind === t.kind; const a = F.phasor(t), b = F.phasor(u); return u.kind === 'drive' && b[0] === 2 * a[0] && b[1] === 2 * a[1]; });
    const rp = ref.solveState(fx, st.terms), ri = ref.solveState(ifx, ist.terms);
    const s = upperDiff(rp.halfGeom, rp.halves, ri.halfGeom, ri.halves), pkS = peak(rp.ports.map(p => p.I));
    const dS = maxDiff(rp.ports.map(p => p.I), ri.ports.map(p => p.I)) / pkS;
    rec.gate('M-IMG', sid + ':stock', twice && s.missing === 0 && s.rel <= G.image && dS <= G.image, Object.assign({}, s, { dI: dS, twice }), G.image, 'stock: PEC monopoles against the free-space dipoles at 2V (upper halves, port currents)');
    const cp = solveC(core, fx, [st]), ci = solveC(core, ifx, [ist]);
    if (!cp || !cp.ok || !ci || !ci.ok) { rec.gate('M-IMG', sid + ':candidate', false, refusalOf(cp && cp.ok ? ci : cp)); continue; }
    const a = cp.states[0], b = ci.states[0], c = upperDiff(rp.halfGeom, a.halves, ri.halfGeom, b.halves), dC = maxDiff(a.I, b.I) / peak(a.I);
    rec.gate('M-IMG', sid + ':candidate', twice && c.missing === 0 && c.rel <= G.image && dC <= G.image, Object.assign({}, c, { dI: dC }), G.image, 'candidate: the same');
    // reported, not gated: Z_monopole against Z_dipole/2 at each driven port; the sky flux against half the sphere flux
    const zr = a.Z.map((z, k) => (z && b.Z[k] ? cabs(csub(z, [b.Z[k][0] / 2, b.Z[k][1] / 2])) / cabs(z) : null));
    out.push({ state: sid, Zrel: zr, Zmono: a.Z, ZdipHalf: b.Z.map(z => (z ? [z[0] / 2, z[1] / 2] : null)), fluxMono: a.flux, fluxDip: b.flux, fluxRatioMinus1: a.flux && b.flux ? b.flux / (2 * a.flux) - 1 : null });
  }
  rec.image = out;
}

/* ---------- class 2: E8, a port removed is a shorted gap ---------- */
function e8Gate(rec, fx, deps) {
  const { core, ref } = deps, ids = fx.s2.e8, five = S2.byId('P5-' + fx.mesh + '-' + fx.f);
  if (!five) { rec.gate('E8', null, false, 'no five-port fixture for ' + fx.id); return; }
  const fx5 = { id: fx.id + '-as5', model: fx.model, f: fx.f, ports: copy(five.ports), medium: fx.medium };
  const s4 = ids.map(id => stateOf(fx, id)), s5 = s4.map(s => ({ id: s.id, terms: s.terms.concat([F.SHORT]) }));
  const c4 = solveC(core, fx, s4, { flux: false }), c5 = solveC(core, fx5, s5, { flux: false });
  if (!c4 || !c4.ok || !c5 || !c5.ok) { rec.gate('E8', null, false, refusalOf(c4 && c4.ok ? c5 : c4)); return; }
  s4.forEach((s, k) => {
    const a = c4.states[k], b = c5.states[k];
    const ok = exactZ(a.I, b.I.slice(0, 4)) && exactZ(a.V, b.V.slice(0, 4)) && exactH(a.halves, b.halves) && exact(a.work.port, b.work.port.slice(0, 4)) && a.work.source === b.work.source;
    rec.gate('E8', s.id, ok, ok ? 'identical' : { dI: maxDiff(a.I, b.I.slice(0, 4)), dH: maxDiff(pairs(a.halves), pairs(b.halves)) }, 'exact', 'candidate: four ports against five with the fifth shorted');
    const r4 = ref.solveState(fx, s.terms), r5 = ref.solveState(fx5, s5[k].terms);
    const okS = exactZ(r4.ports.map(p => p.I), r5.ports.slice(0, 4).map(p => p.I)) && exactH(r4.halves, r5.halves) && r4.Pin === r5.Pin;
    rec.gate('E8', s.id + ':stock', okS, okS ? 'identical' : 'differs', 'exact', 'stock: no source against a 0 V source at w5c');
  });
}

/* ---------- class 3: the stamped load, the work split, the controls ---------- */
function stampGate(rec, fx, cand, MM) {
  if (!cand || !cand.ok) { rec.gate('L-STAMP', null, false, refusalOf(cand)); return; }
  const mWith = MM.solvedMesh(F.stockModel(fx, fx.ports.map(() => F.SHORT)), fx.f);
  const loc = MM.locate(mWith, 'w4c'), seg = mWith.segs[loc.seg], nodeId = loc.half % 2 ? seg.n1 : seg.n0, node = mWith.nodes[nodeId];
  const fl = cand.fixedLoads, RX = fx.fixedRX;
  const v = { fixedLoads: fl, stockHalf: loc.half, node: node.p, incident: node.inc.map(e => mWith.segs[e.seg].wire), portHalves: cand.ports.map(p => p.half) };
  rec.gate('L-STAMP', null, fl.length === 1 && fl[0].index === 0 && fl[0].half === loc.half && fl[0].R === RX[0] && fl[0].X === RX[1] && fl[0].on === true && fl[0].port === null &&
    exact(node.p, S2.W4_CENTRE) && node.inc.length === 2 && node.inc.every(e => mWith.segs[e.seg].wire === 3) && !cand.ports.some(p => p.half === loc.half), v, 'exact',
    'one load, stamped R and X exactly, at the centre gap of w4 (an interior node of w4 only), not in a port gap');
  // the same mesh as the geometry without the load (and without the ports)
  const noLoad = Object.assign({}, fx.model, { loads: [] }), mNo = MM.solvedMesh(noLoad, fx.f);
  rec.gate('L-MESH', null, sameMeshS(mWith, mNo), { N: [mWith.bases.length, mNo.bases.length], segs: [mWith.segs.length, mNo.segs.length] }, 'identical', 'the mesh with the load and the ports = the unloaded geometry');
  rec.loadHalf = loc.half;
}
// L-WORK: the dissipated work of the fixed load from the solved current at its gap (½ R |I|²), against the stock budget
// (exact: the same formula) and the candidate (the G2/G3 work tolerance); the work split recorded per state
function workGate(rec, fx, deps) {
  const { ref } = deps, h = rec.loadHalf, R = fx.fixedRX[0], X = fx.fixedRX[1], split = {};
  if (h === undefined) { rec.gate('L-WORK', null, false, 'no stamped load half'); return; }
  for (const [id, sr] of Object.entries(rec.states)) {
    if (sr.class === 'open' || sr.class === 'zero') continue;
    const rs = ref.solveState(fx, sr.terms, { dirs: F.DIRS[fx.medium === 'pec' ? 'pec' : 'free'] }), re = rs.halves.re[h], im = rs.halves.im[h];
    const expect = 0.5 * R * (re * re + im * im) + 0, c = sr.candidate.work, lim = G.absW + relOf(sr.class) * rs.apparent;
    rec.gate('L-WORK', id + ':stock', rs.fixedWork.length === 1 && rs.fixedWork[0] === expect, { budget: rs.fixedWork[0], halfCurrent: expect }, 'exact', 'stock budget = ½ R |I_half|² at the load gap');
    rec.gate('L-WORK', id + ':candidate', c.fixed.length === 1 && c.fixed[0] >= 0 && Math.abs(c.fixed[0] - expect) <= lim, Math.abs(c.fixed[0] - expect), lim, 'candidate fixed-load work against ½ R |I_stock|²');
    split[id] = { portWork: c.port, portLoadWork: c.load, fixedLoadWork: c.fixed, sourceWork: c.source, radiated: sr.candidate.flux, net: c.net,
      fixedReactive: 0.5 * X * (re * re + im * im), loadCurrent: [re, im], loadVoltage: [R * re - X * im, R * im + X * re] };
  }
  rec.workSplit = split;
}
function revLoadedGate(rec, fx, deps) {
  const { core, ref } = deps, rv = fx.s2.revLoaded, st = stateOf(fx, rv.state), rfx = reversedFixture(fx, rv.wire);
  const rr = ref.solveState(rfx, st.terms), base = ref.solveState(fx, st.terms);
  const s = physicalDiff(base.halfGeom, base.halves, rr.halfGeom, rr.halves);
  rec.gate('L-A3', rv.state + ':stock', s.missing === 0 && s.rel <= G.reversal, s, G.reversal, 'stock: the loaded passive wire reversed, physical frame');
  const bc = solveC(core, fx, [st], { flux: false }), rc = solveC(core, rfx, [{ id: rv.state + '-rev', terms: st.terms }], { flux: false });
  if (!bc || !bc.ok || !rc || !rc.ok) { rec.gate('L-A3', rv.state + ':candidate', false, refusalOf(bc && bc.ok ? rc : bc)); return; }
  const c = physicalDiff(base.halfGeom, bc.states[0].halves, rr.halfGeom, rc.states[0].halves);
  const portsOk = rc.states[0].I.every((z, p) => cabs(csub(z, bc.states[0].I[p])) <= G.reversal * peak(bc.states[0].I));
  rec.gate('L-A3', rv.state + ':candidate', c.missing === 0 && c.rel <= G.reversal && portsOk, Object.assign(c, { portsOk }), G.reversal, 'candidate: the same');
}
// L-SUB0, L-PORT, L-UNL: the controls with unchanged geometry
function classThreeControls(ctl, fxL, deps) {
  const { core, ref } = deps, rec = recorder('s2-F3-controls-' + ctl.of), U = ctl.unloaded, Z = ctl.zero, P = ctl.portSub;
  const ids = fxL.s2.controls, RX = fxL.fixedRX;
  const pick = (fx, list) => list.map(id => stateOf(fx, id));
  const cU = solveC(core, U, pick(U, ids), { flux: false }), cZ = solveC(core, Z, pick(Z, ids), { flux: false }), cL = solveC(core, fxL, pick(fxL, ids), { flux: false });
  const cP = solveC(core, P, pick(P, ids), { flux: false });
  if (![cU, cZ, cL, cP].every(c => c && c.ok)) { rec.gate('L-SUB0', null, false, [cU, cZ, cL, cP].map(c => (c && c.ok ? 'ok' : refusalOf(c)))); return rec; }
  const hz = cZ.fixedLoads;
  rec.gate('L-SUB0', 'stamp', hz.length === 1 && hz[0].R === 0 && hz[0].X === 0 && hz[0].on === true && cZ.N === cU.N, { fixedLoads: hz, N: [cZ.N, cU.N] }, 'R 0, X 0, on, same N');
  const effect = {};
  ids.forEach((id, k) => {
    const a = cZ.states[k], b = cU.states[k];
    const ok = exactZ(a.I, b.I) && exactH(a.halves, b.halves) && exact(a.work.port, b.work.port) && a.work.source === b.work.source && a.work.fixed.length === 1 && a.work.fixed[0] === 0;
    rec.gate('L-SUB0', id, ok, ok ? 'identical' : { dI: maxDiff(a.I, b.I), dH: maxDiff(pairs(a.halves), pairs(b.halves)) }, 'exact', 'candidate: a 0 Ω fixed load against no load');
    const sZ = ref.solveState(Z, stateOf(Z, id).terms), sU = ref.solveState(U, stateOf(U, id).terms);
    const okS = exactZ(sZ.ports.map(p => p.I), sU.ports.map(p => p.I)) && exactH(sZ.halves, sU.halves) && sZ.Pin === sU.Pin && sZ.fixedWork.length === 1 && sZ.fixedWork[0] === 0;
    rec.gate('L-SUB0', id + ':stock', okS, okS ? 'identical' : 'differs', 'exact', 'stock: a stamped 0 Ω load against no load');
    // L-PORT: the fixed load against a fourth port terminated in the same impedance (the network reduction)
    const l = cL.states[k], p = cP.states[k], cls = 'load';
    const pk = peak(l.I), dI = maxDiff(l.I, p.I.slice(0, 3)), limI = G.absI + relOf(cls) * pk;
    const hl = pairs(l.halves), dH = maxDiff(hl, pairs(p.halves)), limH = G.absI + relOf(cls) * peak(hl);
    const A = l.work.apparent, limW = G.absW + relOf(cls) * Math.max(A, p.work.apparent);
    const dW = Math.max(Math.abs(l.work.source - p.work.source), ...l.work.port.map((w, q) => Math.abs(w - p.work.port[q])), Math.abs(l.work.fixed[0] - p.work.load[3]));
    const hL = cL.fixedLoads[0].half, dG = cabs(csub([l.halves.re[hL], l.halves.im[hL]], p.I[3]));
    rec.gate('L-PORT', id, dI <= limI && dH <= limH && dW <= limW && dG <= limI,
      { dI, dH, dW, dGap: dG }, { limI, limH, limW }, 'candidate: the fixed load (stamped) against port P4 at w4c terminated in ' + RX[0] + (RX[1] < 0 ? ' − j' + -RX[1] : ' + j' + RX[1]) + ' Ω (reduced)');
    const sL = ref.solveState(fxL, stateOf(fxL, id).terms), sP = ref.solveState(P, stateOf(P, id).terms);
    const okP = exactH(sL.halves, sP.halves) && exactZ(sL.ports.map(q => q.I), sP.ports.slice(0, 3).map(q => q.I));
    rec.gate('L-PORT', id + ':stock', okP, okP ? 'identical' : 'differs', 'exact', 'stock: the model load against a 0 V probe with the same load as a port load');
    // L-UNL (reported): what the 30 − j40 Ω load does to this state
    const u = cU.states[k];
    effect[id] = { portCurrentChangeRel: maxDiff(l.I, u.I) / peak(u.I), halfCurrentChangeRel: maxDiff(hl, pairs(u.halves)) / peak(pairs(u.halves)), fixedLoadWork: l.work.fixed[0], sourceWorkLoaded: l.work.source, sourceWorkUnloaded: u.work.source };
  });
  rec.unloadedEffect = effect;
  return rec;
}

/* ---------- one S2 fixture: the S1 gates, its label, the gates of its class ---------- */
function runS2Fixture(fx, deps) {
  const { core, ref } = deps;
  const rec = Cmp.runFixture(fx, deps);
  rec.s2class = fx.s2class;
  fixtureLabel(rec, fx, core);
  const s2 = fx.s2 || {};
  const need = s2.attach || s2.stamp;
  const cand = need ? solveC(core, fx, [{ id: 'Z', terms: fx.ports.map(() => F.SHORT) }], { flux: false }) : null;
  if (s2.attach) attachGate(rec, fx, cand, ref.MM);
  if (s2.sign) signGate(rec, fx, deps);
  if (s2.orient) orientGate(rec, fx, deps);
  if (s2.image) imageGate(rec, fx, deps);
  if (s2.e8) e8Gate(rec, fx, deps);
  if (s2.stamp) stampGate(rec, fx, cand, ref.MM);
  if (s2.work) workGate(rec, fx, deps);
  if (s2.revLoaded) revLoadedGate(rec, fx, deps);
  return rec;
}

/* ---------- refusals (E7, S1 semantics) ---------- */
function refusal(rc, core) {
  const rec = Cmp.refusal(rc, core);
  rec.s2class = rc.s2class;
  return rec;
}

module.exports = { recorder, versionGate, labelCase, fixtureLabel, runS2Fixture, classThreeControls, refusal, ENVELOPE_OF, orientedFixture, upperDiff, sameMeshS };
