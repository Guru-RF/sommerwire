/* Multiport qualification: the comparator (PREREG §6–§9 in the lane's scratch), frozen with fixtures.js before any
 * candidate-versus-reference comparison. It runs the candidate core and the stock reference (reference.js) on one
 * fixture and evaluates every gate as preregistered. It never changes a value it compares: nothing is rounded,
 * clipped or symmetrized. Each gate is a record { gate, state, pass, value, limit, note }; the tests assert them and,
 * when SW_MULTIPORT_RESULTS names a directory, every record is written there as JSON. Validation only. */
'use strict';
const fs = require('fs');
const path = require('path');
const F = require('./fixtures.js');
const G = F.GATES;

const cabs = z => Math.hypot(z[0], z[1]);
const csub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const cmul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const cdiv = (a, b) => { const d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; };
const cadd = (a, b) => [a[0] + b[0], a[1] + b[1]];
const peak = list => list.reduce((m, z) => Math.max(m, cabs(z)), 0);
const pairs = h => Array.from(h.re, (r, i) => [r, h.im[i]]);
const maxDiff = (a, b) => { let d = 0; for (let i = 0; i < a.length; i++) d = Math.max(d, cabs(csub(a[i], b[i]))); return d; };
const relOf = cls => (cls === 'load' ? G.relLoad : G.relDrive);
const rhoOf = cls => (cls === 'load' ? G.rhoLoad : G.rhoDrive);
const exact = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const exactZ = (a, b) => a.length === b.length && a.every((z, i) => z[0] === b[i][0] && z[1] === b[i][1]);
const negZ = (a, b) => a.length === b.length && a.every((z, i) => z[0] === -b[i][0] && z[1] === -b[i][1]);
const now = () => performance.now();

function recorder(id) {
  const rec = { fixture: id, gates: [], states: {}, notes: [] };
  rec.gate = (g, state, pass, value, limit, note) => {
    rec.gates.push({ gate: g, state: state || null, pass: !!pass, value: value === undefined ? null : value, limit: limit === undefined ? null : limit, note: note || null });
    return !!pass;
  };
  return rec;
}
const refusalOf = c => (c && c.refused ? c.refused.stage + '/' + c.refused.code + ': ' + c.refused.why : 'no answer');
// the candidate's answer without its arrays
function describe(c) {
  if (!c || !c.ok) return { ok: false, refused: c && c.refused, counters: c && c.counters };
  return { ok: true, version: c.version, N: c.N, segments: c.segments, ports: c.ports, Y: c.Y, Zoc: c.Zoc, diag: c.diag, fixedLoads: c.fixedLoads, counters: c.counters, timing: c.timing, qualified: c.qualified, medium: c.medium };
}
function compactState(s) {
  return { V: s.V, I: s.I, IY: s.IY, work: s.work, Z: s.Z, Zth: s.Zth, floors: s.floors, checks: s.checks, flux: s.flux, fluxWhy: s.fluxWhy, patternWhy: s.pattern ? null : s.patternWhy };
}

/* ---------- one fixture: every state against a fresh stock solve, then the fixture-level checks ---------- */
function runFixture(fx, deps) {
  const { core, ref } = deps;
  const t0 = now();
  const rec = recorder(fx.id);
  Object.assign(rec, { group: fx.group, kind: fx.kind, medium: fx.medium, mesh: fx.mesh, f: fx.f });
  const dirs = F.DIRS[fx.medium === 'pec' ? 'pec' : 'free'];
  const units = ref.units(fx);
  rec.referenceY = units.Y;
  const states = fx.states.map(s => (s.proc ? F.resolveNZ(s, units.Y) : s));
  rec.resolved = states.filter((s, i) => fx.states[i].proc).map(s => ({ id: s.id, terms: s.terms }));
  const cand = core.solve({ model: fx.model, f: fx.f, ports: fx.ports, states, opts: Object.assign({ dirs }, fx.opts || {}) });
  rec.candidate = describe(cand);
  if (!rec.gate('ACCEPT', null, cand && cand.ok, cand && cand.ok ? 'accepted' : refusalOf(cand), 'accepted')) { rec.ms = now() - t0; return rec; }
  const pas = cand.diag.passivity;
  rec.gate('P1', null, pas.pass, pas.min, -F.FROZEN_LIMITS.passivity * Math.max(...pas.eig.map(Math.abs)), 'λmin of (Y+Yᴴ)/2 ≥ −1e-10 max|λ|');
  rec.reciprocity = cand.diag.reciprocity;   // P3: reported, never gated
  // the work of one call: one matrix (tap), one factorization, a unit solve per port, N solves for the exact κ₁
  const cn = cand.counters || {};
  rec.gate('W', null, cn.taps === 1 && cn.factorizations === 1 && cn.unitSolves === fx.ports.length && cn.condSolves === cand.N && cn.meshes === 2,
    cn, { taps: 1, factorizations: 1, unitSolves: fx.ports.length, condSolves: cand.N, meshes: 2 }, 'work per call');
  const byId = {};
  let meshDone = false;
  states.forEach((st, k) => {
    const cs = cand.states[k], cls = F.classOf(st.terms), srec = { class: cls, terms: st.terms, candidate: compactState(cs) };
    rec.states[st.id] = srec;
    byId[st.id] = { st, cs, cls };
    evalConstraints(rec, fx, st, cs, cls);
    if (cls === 'open') { srec.reference = 'none: an open gap has no stock representation (unqualified; constraints only)'; closure(rec, fx, st, cs, cls); return; }
    const rs = ref.solveState(fx, st.terms, { dirs });
    byId[st.id].rs = rs;
    srec.reference = { Pin: rs.Pin, ports: rs.ports.map(p => ({ I: p.I, P: p.P, R: p.R, X: p.X, WL: p.WL })), apparent: rs.apparent, flux: rs.flux, warnings: rs.warnings, ms: rs.ms };
    if (!meshDone) { meshDone = true; meshGate(rec, cand, rs); }
    if (cls === 'zero') { zeroGate(rec, st, cs, rs); return; }
    if (cls === 'unit') unitGate(rec, fx, st, cs, rs);
    solveGate(rec, fx, st, cs, rs, cls, cand);
    impedanceGate(rec, fx, st, cs, rs, cls, ref);
    patternGate(rec, fx, st, cs, rs, cls);
    closure(rec, fx, st, cs, cls);
  });
  fixtureChecks(rec, fx, cand, byId, deps, states);
  rec.ms = now() - t0;
  return rec;
}

// E4 state residual, E5 open constraint, E6 load relation and work identity
function evalConstraints(rec, fx, st, cs, cls) {
  rec.gate('E4', st.id, cs.checks.residual <= G.residual, cs.checks.residual, G.residual, '‖Ax − b(V)‖∞ / (‖A‖∞‖x‖∞ + ‖b‖∞) against the stock matrix');
  st.terms.forEach((t, p) => {
    if (t.kind === 'open') rec.gate('E5', st.id + ':' + fx.ports[p].id, cabs(cs.I[p]) <= cs.floors.I, cabs(cs.I[p]), cs.floors.I, '|I| at the open gap');
    if (t.kind === 'load') {
      const ZL = [t.R, t.X], V = cs.V[p], I = cs.I[p], r = cabs(cadd(V, cmul(ZL, I))), scale = cabs(V) + cabs(ZL) * cabs(I);
      rec.gate('E6', st.id + ':' + fx.ports[p].id + ':relation', r <= G.floors.relI * scale + 1e-18, r, G.floors.relI * scale + 1e-18, '|V + Z_L I| ≤ 1e-10 (|V| + |Z_L||I|)');
      const w = cs.work.port[p], WL = cs.work.load[p], lim = G.floors.relI * cs.work.apparent + 1e-18;
      rec.gate('E6', st.id + ':' + fx.ports[p].id + ':work', Math.abs(w + WL) <= lim && WL >= 0, Math.abs(w + WL), lim, 'w_p + W_L,p (W_L ≥ 0)');
    }
  });
}

// G6: the mesh and the fixed loads as stamped, against the first reference solve
function meshGate(rec, cand, rs) {
  const a = cand.mesh, b = rs.mesh;
  const same = a.N === b.N && a.halves === b.halves && a.segs.length === b.segs.length && a.segs.every((s, i) => exact(s, b.segs[i]));
  rec.gate('G6', null, same, 'N ' + a.N + '/' + b.N + ', segments ' + a.segs.length + '/' + b.segs.length, 'identical', 'segments (wire, length, radius, ends) and unknowns');
  const fl = cand.fixedLoads, rl = rs.fixed;
  const loadsSame = fl.length === rl.length && fl.every((l, i) => l.index === rl[i].index && l.half === rl[i].half && l.R === rl[i].R && l.X === rl[i].X && l.on === rl[i].on);
  rec.gate('G6', null, loadsSame, JSON.stringify(fl), JSON.stringify(rl), 'fixed loads as stamped');
}

// G7: zero excitation
function zeroGate(rec, st, cs, rs) {
  const candZero = Array.from(cs.halves.re).every(x => x === 0) && Array.from(cs.halves.im).every(x => x === 0) && cs.I.every(z => z[0] === 0 && z[1] === 0);
  const unavailable = cs.Z.every(z => z === null) && cs.pattern === null && cs.flux === null;
  const refZero = Array.from(rs.halves.re).every(x => x === 0) && Array.from(rs.halves.im).every(x => x === 0) && rs.Pin === 0 && rs.ports.every(p => Number.isNaN(p.R) || p.R === 0);
  rec.gate('G7', st.id, candZero && unavailable && refZero, { candZero, unavailable, refZero, refR: rs.ports.map(p => p.R) }, 'all true', 'x ≡ 0; Z, patterns, flux unavailable; stock x ≡ 0, Pin 0');
}

// G1: unit states, bit for bit against the fresh stock unit drive
function unitGate(rec, fx, st, cs, rs) {
  const q = st.terms.findIndex(t => t.kind === 'drive' && t.mag === 1 && t.phase === 0);
  const ports = exactZ(cs.I, rs.ports.map(p => p.I));
  const halves = exact(Array.from(cs.halves.re), Array.from(rs.halves.re)) && exact(Array.from(cs.halves.im), Array.from(rs.halves.im));
  const works = cs.work.port.every((w, p) => w === rs.ports[p].P) && cs.work.source === rs.Pin;
  const z = cs.Z[q] !== null && cs.Z[q][0] === rs.ports[q].R && cs.Z[q][1] === rs.ports[q].X;
  rec.gate('G1', st.id, ports && halves && works && z, { ports, halves, works, z }, 'bitwise', 'unit column against the fresh stock unit drive');
}

// G2 (drive, short) and G3 (load): port and half currents, works, stamped loads
function solveGate(rec, fx, st, cs, rs, cls, cand) {
  const rel = relOf(cls), g = cls === 'load' ? 'G3' : 'G2';
  const Ir = rs.ports.map(p => p.I), pk = peak(Ir);
  const dI = maxDiff(cs.I, Ir), limI = G.absI + rel * pk;
  rec.gate(g, st.id + ':ports', dI <= limI, dI, limI, 'port currents');
  const hc = pairs(cs.halves), hr = pairs(rs.halves), pkH = peak(hr), dH = maxDiff(hc, hr), limH = G.absI + rel * pkH;
  rec.gate(g, st.id + ':halves', dH <= limH, dH, limH, 'half-segment currents');
  const A = rs.apparent, limW = G.absW + rel * A;
  let dW = 0;
  st.terms.forEach((t, p) => {
    if (t.kind === 'load') dW = Math.max(dW, Math.abs(cs.work.load[p] - rs.ports[p].WL));
    else dW = Math.max(dW, Math.abs(cs.work.port[p] - rs.ports[p].P));
  });
  dW = Math.max(dW, Math.abs(cs.work.source - rs.Pin));
  rec.gate(g, st.id + ':work', dW <= limW, dW, limW, 'per-port source and load work, total source work');
  if (cls === 'load') {
    const ok = st.terms.every((t, p) => t.kind !== 'load' || (rs.ports[p].stamped && rs.ports[p].stamped.zr === t.R && rs.ports[p].stamped.zi === t.X && rs.ports[p].stamped.half === cand.ports[p].half && rs.ports[p].stamped.on === true));
    rec.gate('G3', st.id + ':stamped', ok, rs.ports.map(p => p.stamped), 'R, X exact at the port gap', 'the stock load as stamped');
    const dF = cs.work.fixed.length === rs.fixedWork.length ? Math.max(0, ...cs.work.fixed.map((w, i) => Math.abs(w - rs.fixedWork[i]))) : Infinity;
    rec.gate('G3', st.id + ':fixed-work', dF <= limW, dF, limW, 'fixed model loads');
  } else if (cs.work.fixed.length) {
    const dF = cs.work.fixed.length === rs.fixedWork.length ? Math.max(0, ...cs.work.fixed.map((w, i) => Math.abs(w - rs.fixedWork[i]))) : Infinity;
    rec.gate(g, st.id + ':fixed-work', dF <= limW, dF, limW, 'fixed model loads');
  }
}

// G4: drive impedance at driven ports; terminal impedance at every port
function impedanceGate(rec, fx, st, cs, rs, cls, ref) {
  const rel = relOf(cls), pk = peak(rs.ports.map(p => p.I)), floor = Math.max(G.floors.absI, G.floors.relI * pk);
  st.terms.forEach((t, p) => {
    if (t.kind !== 'drive') return;
    const V = F.phasor(t);
    if (V[0] === 0 && V[1] === 0) return;
    const Ir = rs.ports[p].I, Zr = [rs.ports[p].R, rs.ports[p].X];
    if (!(cabs(Ir) > floor)) { rec.gate('G4', st.id + ':' + fx.ports[p].id + ':drive', cs.Z[p] === null, cs.Z[p], 'unavailable', 'stock |I| ≤ floor: the candidate must say unavailable'); return; }
    if (cs.Z[p] === null) { rec.gate('G4', st.id + ':' + fx.ports[p].id + ':drive', false, null, 'available', 'stock |I| > floor but the candidate gave no Z'); return; }
    const d = cabs(csub(cs.Z[p], Zr)) / cabs(Zr), lim = 2 * (G.absI + rel * pk) / cabs(Ir) + G.zExtra;
    rec.gate('G4', st.id + ':' + fx.ports[p].id + ':drive', d <= lim, d, lim, 'drive impedance V/I at the gap');
  });
  st.terms.forEach((t, p) => {
    const tr = ref.terminal(fx, st.terms, p), c = cs.Zth[p];
    if (!tr) { rec.notes.push(st.id + ':' + fx.ports[p].id + ': terminal impedance not compared (another port is open: no stock representation)'); return; }
    const fl = Math.max(G.floors.absI, G.floors.relI * tr.peakI);
    if (!(cabs(tr.I) > fl)) { rec.gate('G4', st.id + ':' + fx.ports[p].id + ':terminal', c === null, c, 'unavailable'); return; }
    if (c === null) { rec.gate('G4', st.id + ':' + fx.ports[p].id + ':terminal', false, null, 'available'); return; }
    const d = cabs(csub(c, tr.Z)) / cabs(tr.Z), lim = 2 * (G.absI + relOf(tr.cls) * tr.peakI) / cabs(tr.I) + G.zExtra;
    rec.gate('G4', st.id + ':' + fx.ports[p].id + ':terminal', d <= lim, d, lim, 'terminal impedance (other drives shorted, loads in place)');
  });
}

// G5: raw intensity at the frozen directions, flux, the normalized gain where it is defined
function patternGate(rec, fx, st, cs, rs, cls) {
  if (!rs.pattern) { rec.gate('G5', st.id, cs.pattern === null, cs.patternWhy, 'unavailable', 'no reference pattern'); return; }
  if (!cs.pattern) { rec.gate('G5', st.id, false, cs.patternWhy, 'a pattern', 'the candidate gave no pattern'); return; }
  const rho = rhoOf(cls);
  const Ur = rs.pattern.U, Uc = cs.pattern.U, mU = Math.max(...Ur), dU = Math.max(...Uc.map((u, i) => Math.abs(u - Ur[i])));
  rec.gate('G5', st.id + ':U', dU <= rho * mU, dU, rho * mU, 'radiation intensity W/sr at ' + Ur.length + ' directions');
  const dFx = Math.abs(cs.flux - rs.flux);
  rec.gate('G5', st.id + ':flux', dFx <= rho * Math.abs(rs.flux), dFx, rho * Math.abs(rs.flux), 'radiated power (flux of U)');
  const defR = rs.Pin > G.workRel * rs.apparent, defC = cs.pattern.gain !== null;
  if (defR !== defC) { rec.gate('G5', st.id + ':gain', false, { reference: defR, candidate: defC }, 'same definedness', 'normalized gain defined on one side only'); return; }
  if (!defR) { rec.notes.push(st.id + ': normalized gain undefined on both sides (source work ≤ 1e-9 × apparent)'); return; }
  const gr = rs.pattern.gain, gc = cs.pattern.gain, mg = Math.max(...gr), dg = Math.max(...gc.map((x, i) => Math.abs(x - gr[i])));
  rec.gate('G5', st.id + ':gain', dg <= rho * mg, dg, rho * mg, 'normalized gain 4πU/W_src');
}

// P2: power closure of the candidate, lossless free space or perfect ground, non-zero states
function closure(rec, fx, st, cs, cls) {
  if (cls === 'zero' || fx.medium === 'real') return;
  if (cs.flux === null) { rec.gate('P2', st.id, false, cs.fluxWhy, 'a flux'); return; }
  const loads = cs.work.load.reduce((a, w) => a + (w || 0), 0) + cs.work.fixed.reduce((a, w) => a + w, 0);
  const r = Math.abs(cs.work.source - loads - cs.flux) / cs.work.apparent;
  rec.gate('P2', st.id, r <= G.closure, r, G.closure, '|W_src − ΣW_L − flux| / apparent');
}

/* ---------- fixture-level checks: E1 permutation, E2 negation, E3 load 0, A1/A2 closed forms, A6 open limit,
 * near-zero impedance, A3 wire reversal ---------- */
function fixtureChecks(rec, fx, cand, byId, deps, states) {
  const c = fx.checks || {};
  const { core, ref } = deps;
  const dirs = F.DIRS[fx.medium === 'pec' ? 'pec' : 'free'];
  if (c.perm) {
    const perm = c.perm, ports = perm.map(i => fx.ports[i]), pst = states.map(s => ({ id: s.id, terms: perm.map(i => s.terms[i]) }));
    const pc = core.solve({ model: fx.model, f: fx.f, ports, states: pst, opts: Object.assign({ dirs }, fx.opts || {}) });
    let ok = !!(pc && pc.ok), why = ok ? '' : refusalOf(pc);
    if (ok) {
      ok = perm.every((i, a) => perm.every((j, b) => pc.Y[a][b][0] === cand.Y[i][j][0] && pc.Y[a][b][1] === cand.Y[i][j][1]));
      if (!ok) why = 'Y';
      states.forEach((s, k) => {
        const A = cand.states[k], B = pc.states[k];
        const same = perm.every((i, a) => B.I[a][0] === A.I[i][0] && B.I[a][1] === A.I[i][1] && B.V[a][0] === A.V[i][0] && B.V[a][1] === A.V[i][1] && B.work.port[a] === A.work.port[i]) &&
          B.work.source === A.work.source && exact(Array.from(B.halves.re), Array.from(A.halves.re)) && exact(Array.from(B.halves.im), Array.from(A.halves.im)) &&
          B.flux === A.flux && ((B.pattern === null && A.pattern === null) || (B.pattern && A.pattern && exact(B.pattern.U, A.pattern.U)));
        if (!same) { ok = false; why += ' ' + s.id; }
      });
    }
    rec.gate('E1', null, ok, why || 'identical', 'bitwise', 'ports listed as ' + ports.map(p => p.id).join(', '));
  }
  if (c.neg) {
    const [a, b] = c.neg.map(id => byId[id].cs);
    const ok = negZ(b.I, a.I) && negZ(b.V, a.V) && Array.from(b.halves.re).every((x, i) => x === -a.halves.re[i]) && Array.from(b.halves.im).every((x, i) => x === -a.halves.im[i]) &&
      b.work.port.every((w, p) => w === a.work.port[p]) && b.work.source === a.work.source;
    rec.gate('E2', c.neg.join('/'), ok, ok ? 'exactly negated' : 'differs', 'bitwise');
  }
  if (c.load0) {
    const [l0, sh] = c.load0.map(id => byId[id]);
    const rel = G.relLoad, Ir = sh.cs.I, pk = peak(Ir);
    const dI = Math.max(maxDiff(l0.cs.I, sh.cs.I), maxDiff(pairs(l0.cs.halves), pairs(sh.cs.halves))), limI = G.absI + rel * Math.max(pk, peak(pairs(sh.cs.halves)));
    const dW = Math.max(Math.abs(l0.cs.work.source - sh.cs.work.source), ...l0.cs.work.port.map((w, p) => Math.abs(w - sh.cs.work.port[p])));
    rec.gate('E3', c.load0.join('/'), dI <= limI && dW <= G.absW + rel * sh.cs.work.apparent, { dI, dW }, { limI, limW: G.absW + rel * sh.cs.work.apparent }, 'candidate: a 0 Ω load against a short');
    const s0 = l0.rs, s1 = sh.rs;
    const stock = exactZ(s0.ports.map(p => p.I), s1.ports.map(p => p.I)) && exact(Array.from(s0.halves.re), Array.from(s1.halves.re)) && exact(Array.from(s0.halves.im), Array.from(s1.halves.im));
    rec.gate('E3', c.load0.join('/') + ':stock', stock, stock ? 'identical' : 'differs', 'bitwise', 'stock: a stamped 0 Ω load against a probe only');
  }
  if (c.closedForm) {
    const Y = cand.Y, [Y11, Y12] = Y[0], [Y21, Y22] = Y[1];
    const L = byId[c.closedForm.load], t = L.st.terms[1], ZL = [t.R, t.X], V1 = F.phasor(L.st.terms[0]);
    const one = [1, 0], den = cadd(one, cmul(Y22, ZL));
    const Yin = csub(Y11, cdiv(cmul(cmul(Y12, Y21), ZL), den)), Zin = cdiv(one, Yin), IL = cdiv(cmul(Y21, V1), den);
    const Zc = L.cs.Z[0], dZ = Zc === null ? Infinity : cabs(csub(Zc, Zin)) / cabs(Zin), dIL = cabs(csub(L.cs.I[1], IL)) / cabs(IL);
    rec.gate('A1', c.closedForm.load, dZ <= G.closedForm && dIL <= G.closedForm, { dZ, dIL }, G.closedForm, 'two-port: Z_in = 1/(Y11 − Y12Y21Z_L/(1+Y22Z_L)), I_L = Y21V1/(1+Y22Z_L)');
    const O = byId[c.closedForm.open], W1 = F.phasor(O.st.terms[0]);
    const V2 = cdiv(cmul(Y21, W1), Y22).map(x => -x), I1 = cmul(csub(Y11, cdiv(cmul(Y12, Y21), Y22)), W1);
    const dV = cabs(csub(O.cs.V[1], V2)) / cabs(V2), dI1 = cabs(csub(O.cs.I[0], I1)) / cabs(I1);
    rec.gate('A2', c.closedForm.open, dV <= G.closedForm && dI1 <= G.closedForm, { dV, dI1 }, G.closedForm, 'two-port open: V2 = −Y21V1/Y22, I1 = (Y11 − Y12Y21/Y22)V1');
  }
  if (c.open) {
    const O = byId[c.open.state].cs, hc = pairs(O.halves);
    const d = id => { const r = byId[id].rs, hr = pairs(r.halves); return maxDiff(hc, hr) / peak(hr); };
    const d6 = d(c.open.r6), d9 = d(c.open.r9);
    rec.gate('A6', c.open.state, d9 <= G.highR9 && d9 <= G.highRRatio * d6, { d6, d9 }, { d9: G.highR9, ratio: G.highRRatio }, 'open (candidate, unqualified) against stock series 1e6 and 1e9 Ω');
  }
  if (c.nz) {
    const U = byId[c.nz.undefined], N = byId[c.nz.near], p = c.nz.port;
    const rfl = Math.max(G.floors.absI, G.floors.relI * peak(U.rs.ports.map(x => x.I)));
    rec.gate('NZ', c.nz.undefined, U.cs.Z[p] === null && cabs(U.rs.ports[p].I) <= rfl && cabs(U.cs.I[p]) <= U.cs.floors.I,
      { cand: cabs(U.cs.I[p]), candFloor: U.cs.floors.I, stock: cabs(U.rs.ports[p].I), stockFloor: rfl }, 'unavailable', 'cancelled port current: no drive impedance');
    rec.gate('NZ', c.nz.near, N.cs.Z[p] !== null && cabs(N.cs.I[p]) > N.cs.floors.I, { cand: cabs(N.cs.I[p]), floor: N.cs.floors.I }, 'available', 'a part 1e-6 left: the drive impedance is given (and compared in G4)');
  }
  if (c.reversal) reversal(rec, fx, byId, deps, c.reversal);
}

// the fixture with one wire reversed: its port's dir flips and the same physical drive needs the opposite voltage
function reversedFixture(fx, w) {
  const r = JSON.parse(JSON.stringify(fx));
  const a = r.model.wires[w];
  [a.x1, a.y1, a.z1, a.x2, a.y2, a.z2] = [a.x2, a.y2, a.z2, a.x1, a.y1, a.z1];
  r.id = fx.id + '-rev' + (w + 1);
  const wireOf = p => +/^w(\d+)/.exec(p.at)[1] - 1;
  r.ports.forEach(p => { if (wireOf(p) === w) p.dir = p.dir.map(x => -x); });
  r.flip = r.ports.map(p => (wireOf(p) === w ? -1 : 1));
  return r;
}
// physical currents per half (I × direction), keyed by the half's midpoint
function physical(geom, halves) {
  const m = new Map();
  geom.forEach((h, i) => m.set(h.mid.map(x => Math.round(x * 1e9)).join(','), [0, 1, 2].map(c => [halves.re[i] * h.dir[c], halves.im[i] * h.dir[c]])));
  return m;
}
function physicalDiff(ga, ha, gb, hb) {
  const A = physical(ga, ha), B = physical(gb, hb);
  let d = 0, pk = 0, missing = 0;
  for (const [k, va] of A) {
    const vb = B.get(k);
    if (!vb) { missing++; continue; }
    for (let c = 0; c < 3; c++) { d = Math.max(d, cabs(csub(va[c], vb[c]))); pk = Math.max(pk, cabs(va[c])); }
  }
  return { d, peak: pk, rel: d / pk, missing: missing + Math.abs(A.size - B.size) };
}
function reversal(rec, fx, byId, deps, rv) {
  const { core, ref } = deps;
  const base = byId[rv.state], rfx = reversedFixture(fx, rv.wire);
  const terms = base.st.terms.map((t, k) => (rfx.flip[k] < 0 && t.kind === 'drive' ? F.drv(-t.mag, t.phase) : t));
  const rc = core.solve({ model: rfx.model, f: rfx.f, ports: rfx.ports, states: [{ id: rv.state + '-rev', terms }], opts: Object.assign({ flux: false }, fx.opts || {}) });
  const rr = ref.solveState(rfx, terms);
  const s = physicalDiff(base.rs.halfGeom, base.rs.halves, rr.halfGeom, rr.halves);
  rec.gate('A3', rv.state + ':reversal:stock', s.missing === 0 && s.rel <= G.reversal, s, G.reversal, 'stock: wire ' + (rv.wire + 1) + ' reversed, physical frame');
  if (!rc || !rc.ok) { rec.gate('A3', rv.state + ':reversal:candidate', false, refusalOf(rc), G.reversal); return; }
  const c = physicalDiff(base.rs.halfGeom, base.cs.halves, rr.halfGeom, rc.states[0].halves);
  const portsOk = rfx.flip.every((f, p) => cabs(csub([f * rc.states[0].I[p][0], f * rc.states[0].I[p][1]], base.cs.I[p])) <= G.reversal * peak(base.cs.I));
  rec.gate('A3', rv.state + ':reversal:candidate', c.missing === 0 && c.rel <= G.reversal && portsOk, Object.assign(c, { portsOk }), G.reversal, 'candidate: wire ' + (rv.wire + 1) + ' reversed, physical frame');
}

/* ---------- controls: A3 sign, A4 short dipole, A5 image ---------- */
function signCheck(fx, deps) {
  const { core, ref } = deps, rec = recorder('A3-sign-' + fx.id);
  const dirs = [[0, 90], [0, 0]], st = fx.states.find(s => s.id === 'U1');
  const rs = ref.solveState(fx, st.terms, { dirs });
  const p = rs.ports[0];
  rec.gate('A3', 'stock', p.R > 0 && p.I[0] > 0 && p.P > 0 && rs.pattern.U[0] > G.shortDipole.broadside * rs.pattern.U[1],
    { R: p.R, Ire: p.I[0], P: p.P, broadside: rs.pattern.U[0], endfire: rs.pattern.U[1] }, 'R > 0, Re I > 0, W > 0, U(0°,90°) > 1e3 U(0°,0°)');
  const c = core.solve({ model: fx.model, f: fx.f, ports: fx.ports, states: [st], opts: { dirs } });
  if (!c || !c.ok) { rec.gate('A3', 'candidate', false, refusalOf(c)); return rec; }
  const s = c.states[0];
  rec.gate('A3', 'candidate', s.Z[0][0] > 0 && s.I[0][0] > 0 && s.work.source > 0 && s.pattern.U[0] > G.shortDipole.broadside * s.pattern.U[1],
    { R: s.Z[0][0], Ire: s.I[0][0], W: s.work.source, broadside: s.pattern.U[0], endfire: s.pattern.U[1] }, 'R > 0, Re I > 0, W > 0, U(0°,90°) > 1e3 U(0°,0°)');
  return rec;
}
function shortDipole(deps) {
  const { core, ref } = deps, fx = F.SHORT_DIPOLE, rec = recorder(fx.id);
  const lambda = ref.MM.lambdaOf(fx.f), L = 1, Rth = 20 * Math.PI * Math.PI * Math.pow(L / lambda, 2), S = G.shortDipole;
  const dirs = [[0, 90]], st = fx.states[0];
  const ok = (R, X, g) => Math.abs(R / Rth - 1) <= S.rTol && X < -S.xOverR * R && g >= S.gain[0] && g <= S.gain[1];
  const rs = ref.solveState(fx, st.terms, { dirs }), p = rs.ports[0];
  rec.gate('A4', 'stock', ok(p.R, p.X, rs.pattern.gain[0]), { R: p.R, X: p.X, Rth, gain: rs.pattern.gain[0] }, { rTol: S.rTol, xOverR: S.xOverR, gain: S.gain });
  const c = core.solve({ model: fx.model, f: fx.f, ports: fx.ports, states: [st], opts: { dirs } });
  if (!c || !c.ok) { rec.gate('A4', 'candidate', false, refusalOf(c)); return rec; }
  const s = c.states[0];
  rec.gate('A4', 'candidate', ok(s.Z[0][0], s.Z[0][1], s.pattern.gain[0]), { R: s.Z[0][0], X: s.Z[0][1], Rth, gain: s.pattern.gain[0] }, { rTol: S.rTol, xOverR: S.xOverR, gain: S.gain });
  return rec;
}
// PEC dipole (F1P, U1) against the free-space dipole and its antiphase image wire (IMG)
function imageCheck(pecFx, imgFx, deps) {
  const { core, ref } = deps, rec = recorder('A5-' + pecFx.id);
  const nh = 2 * pecFx.model.wires[0].seg;
  const cmp = (hp, ip, Ip, Ii) => {
    const a = pairs(hp).slice(0, nh), b = pairs(ip).slice(0, nh), pk = peak(a);
    return { d: maxDiff(a, b) / pk, dI: cabs(csub(Ip, Ii)) / cabs(Ip) };
  };
  const rp = ref.solveState(pecFx, pecFx.states[0].terms), ri = ref.solveState(imgFx, imgFx.states[0].terms);
  const s = cmp(rp.halves, ri.halves, rp.ports[0].I, ri.ports[0].I);
  rec.gate('A5', 'stock', s.d <= G.image && s.dI <= G.image, s, G.image, 'PEC against the free-space image pair');
  const cp = core.solve({ model: pecFx.model, f: pecFx.f, ports: pecFx.ports, states: [pecFx.states[0]], opts: {} });
  const ci = core.solve({ model: imgFx.model, f: imgFx.f, ports: imgFx.ports, states: imgFx.states, opts: {} });
  if (!cp || !cp.ok || !ci || !ci.ok) { rec.gate('A5', 'candidate', false, refusalOf(cp && cp.ok ? ci : cp)); return rec; }
  const c = cmp(cp.states[0].halves, ci.states[0].halves, cp.states[0].I[0], ci.states[0].I[0]);
  rec.gate('A5', 'candidate', c.d <= G.image && c.dI <= G.image, c, G.image, 'PEC against the free-space image pair');
  return rec;
}

/* ---------- refusals (E7) ---------- */
function refusal(rc, core) {
  const rec = recorder('E7-' + rc.id);
  const out = core.solve(rc.input());
  const r = out && out.refused, cnt = (out && out.counters) || {};
  const noWork = rc.stage === 'matrix' ? cnt.taps === 1 : cnt.taps === 0 && (rc.stage === 'admission' ? cnt.meshes === 0 : true);
  rec.gate('E7', rc.id, !!(out && !out.ok && r && rc.codes.includes(r.code) && r.stage === rc.stage && noWork),
    out && !out.ok ? { code: r && r.code, stage: r && r.stage, why: r && r.why, detail: r && r.detail, counters: cnt } : 'accepted', { codes: rc.codes, stage: rc.stage });
  return rec;
}

/* ---------- benchmark reuse (B1–B4) against the read-only MomWire report ---------- */
function readReport(which) {
  const b = F.BENCH_REPORTS[which], buf = fs.readFileSync(b.file);
  const sha = require('crypto').createHash('sha256').update(buf).digest('hex');
  return { sha, expected: b.sha256, json: JSON.parse(buf.toString('utf8')) };
}
const relC = (a, b) => cabs(csub(a, b)) / cabs(b);
function benchmark(deps) {
  const { core } = deps, rec = recorder('BENCH');
  const load = readReport('load'), ground = readReport('ground');
  rec.gate('B0', 'load', load.sha === load.expected, load.sha, load.expected, 'report bytes as recorded');
  rec.gate('B0', 'ground', ground.sha === ground.expected, ground.sha, ground.expected, 'report bytes as recorded');
  const L = load.json.descriptive, Gd = ground.json.descriptive;
  for (const n of [160, 320]) {
    const fx = F.BENCH.find(b => b.id === 'F2-BM-14.175-n' + n);
    const c = core.solve({ model: fx.model, f: fx.f, ports: fx.ports, states: fx.states, opts: {} });
    if (!rec.gate('B1', 'n' + n, c && c.ok, c && c.ok ? 'accepted' : refusalOf(c))) continue;
    const tp = L['twoPort-sw-n' + n], keys = [['Y11', 0, 0], ['Y12', 0, 1], ['Y21', 1, 0], ['Y22', 1, 1]];
    const dY = Math.max(...keys.map(([k, i, j]) => relC(c.Y[i][j], tp[k])));
    rec.gate('B1', 'n' + n, dY <= G.bench.y, dY, G.bench.y, 'candidate Y against twoPort-sw-n' + n);
    const s = c.states[fx.states.findIndex(x => x.id === 'BMLOAD')], d = L['loaded-n' + n];
    const sw = { Z: s.Z[0], I: s.I[0], P: s.work.source, LI: s.I[1], PL: s.work.load[1] };
    const dl = { Z: relC(sw.Z, d.Z.sw), I: relC(sw.I, d.I.sw), P: Math.abs(sw.P / d.P.sw - 1), LI: relC(sw.LI, d.load.sw.I), PL: Math.abs(sw.PL / d.load.sw.PL - 1) };
    rec.gate('B2', 'n' + n, Object.values(dl).every(x => x <= G.bench.loaded), dl, G.bench.loaded, 'candidate (reduction) against the recorded stock loaded solve');
    {
      const mw = { Z: d.Z.mw, I: d.I.mw, P: d.P.mw, LI: d.load.mw.I, PL: d.load.mw.PL };
      const m = { drivenImpedance: relC(sw.Z, mw.Z), acceptedPower: (sw.P - mw.P) / mw.P, loadCurrentRaw: relC(sw.LI, mw.LI), loadCurrentTransfer: relC(cdiv(sw.LI, sw.I), cdiv(mw.LI, mw.I)), loadWork: (sw.PL - mw.PL) / mw.PL };
      const recorded = {};
      (load.json.findings.list || []).filter(x => x.level === n && x.kind === 'loaded' && x.metric && m[x.metric] !== undefined).forEach(x => { recorded[x.metric] = x.value; });
      const lim = G.bench.limits, pass = { drivenImpedance: m.drivenImpedance <= lim.z, loadCurrentRaw: m.loadCurrentRaw <= lim.iRaw, loadCurrentTransfer: m.loadCurrentTransfer <= lim.iTransfer, loadWork: Math.abs(m.loadWork) <= lim.pL, acceptedPower: Math.abs(m.acceptedPower) <= lim.pL };
      const same = Object.keys(recorded).every(k => Math.abs(m[k] / recorded[k] - 1) <= G.bench.metric);
      // the report gates its primary level (n = 320) and only describes n = 160: the same here
      if (n === 320) rec.gate('B4', 'loaded-n320', Object.values(pass).every(Boolean) && same && Object.keys(recorded).length === 5, { metrics: m, recorded, pass }, lim, 'cross-engine, the report\'s limits unchanged; derived metrics equal the report\'s');
      else rec.gate('B4', 'loaded-n' + n + ':recorded', same, { metrics: m, recorded, pass }, G.bench.metric, 'descriptive level: derived metrics equal the report\'s (limits not applied, as in the report)');
    }
  }
  for (const n of [160, 320]) {
    const fx = F.BENCH.find(b => b.id === 'F1P-BM-14.175-n' + n);
    const c = core.solve({ model: fx.model, f: fx.f, ports: fx.ports, states: fx.states, opts: {} });
    if (!rec.gate('B3', 'n' + n, c && c.ok, c && c.ok ? 'accepted' : refusalOf(c))) continue;
    const s = c.states[0], d = Gd['pec-n' + n];
    const dl = { Z: relC(s.Z[0], d.Z.sw), I: relC(s.I[0], d.I.sw), P: Math.abs(s.work.source / d.P.sw - 1) };
    rec.gate('B3', 'n' + n, Object.values(dl).every(x => x <= G.bench.pec), dl, G.bench.pec, 'candidate against the recorded stock PEC solve');
    const zp = relC(s.Z[0], d.Z.mw), recorded = ((ground.json.findings.list || []).find(x => x.level === n && x.kind === 'pec' && x.metric === 'drivenImpedance') || {}).value;
    const same = Number.isFinite(recorded) && Math.abs(zp / recorded - 1) <= G.bench.metric;
    if (n === 320) rec.gate('B4', 'pec-n320', zp <= G.bench.limits.zPec && same, { drivenImpedance: zp, recorded }, G.bench.limits.zPec, 'cross-engine PEC, the report\'s limit unchanged');
    else rec.gate('B4', 'pec-n' + n + ':recorded', same, { drivenImpedance: zp, recorded }, G.bench.metric, 'descriptive level: equals the report\'s');
  }
  rec.priorMiss = F.PRIOR_MISS;   // B5: quoted, not re-run, not re-judged
  return rec;
}

/* ---------- regressions: the released four-square, the recorded close-wire defect, the known reversal miss ---------- */
function fourSquare(deps, fpCore) {
  const { core, ref } = deps, rec = recorder('R4SQ'), fx = F.fourSquare();
  rec.gate('R4SQ', 'example', fx.exampleFreq === 7.1, fx.exampleFreq, 7.1, 'the bundled example is the 7.1 MHz four-square');
  const c = core.solve({ model: fx.model, f: fx.f, ports: fx.ports, states: fx.states, opts: fx.opts });
  if (!rec.gate('R4SQ', 'accept', c && c.ok && c.qualified === false, c && c.ok ? 'accepted, unqualified' : refusalOf(c), 'accepted, unqualified')) return rec;
  const fp = fpCore(fx.withSources, fx.f, fx.ports.map(p => p.at));
  rec.gate('R4SQ', 'Y=SWFourPort', c.Y.every((row, i) => row.every((z, j) => z[0] === fp.Y[i][j][0] && z[1] === fp.Y[i][j][1])), 'released four-port core Y', 'bitwise');
  fx.states.forEach((st, k) => {
    const rs = ref.solveState(fx, st.terms), cs = c.states[k];
    if (F.classOf(st.terms) === 'unit') {
      const ok = exactZ(cs.I, rs.ports.map(p => p.I)) && exact(Array.from(cs.halves.re), Array.from(rs.halves.re)) && exact(Array.from(cs.halves.im), Array.from(rs.halves.im));
      rec.gate('R4SQ', st.id, ok, ok ? 'bitwise' : 'differs', 'bitwise', 'unit column against the fresh stock unit drive');
    } else {
      const pk = peak(rs.ports.map(p => p.I)), d = maxDiff(cs.I, rs.ports.map(p => p.I)), lim = G.absI + G.relDrive * pk;
      const dW = Math.max(Math.abs(cs.work.source - rs.Pin), ...cs.work.port.map((w, p) => Math.abs(w - rs.ports[p].P))), limW = G.absW + G.relDrive * rs.apparent;
      rec.gate('R4SQ', st.id, d <= lim && dW <= limW, { d, dW }, { lim, limW }, 'the bundled drive against a fresh stock solve (G2)');
    }
  });
  rec.gate('R4SQ', 'no-pattern', c.states.every(s => s.pattern === null && s.flux === null), 'patterns and flux unavailable over real ground', 'unavailable');
  return rec;
}
// the recorded figures' own reciprocity (validation/power/fixtures.js twoPort): |Y12 − Y21| / mean(|Y12|, |Y21|)
// (PREREG-DEVIATIONS D2: the frozen comparator compared the recorded value with the candidate's max-|Y| normalized
// figure, a different quantity; the candidate's figure is still recorded beside it)
const transferRecip = Y => cabs(csub(Y[0][1], Y[1][0])) / ((cabs(Y[0][1]) + cabs(Y[1][0])) / 2);
function closeWire(deps) {
  const { core } = deps, rec = recorder('RCW'), R = G.rcw;
  const bad = core.solve({ model: F.RCW.bad.model, f: F.RCW.bad.f, ports: F.RCW.bad.ports, states: F.RCW.bad.states, opts: {} });
  const lmin = bad && bad.refused && bad.refused.detail && bad.refused.detail.min;
  rec.gate('RCW', 'bad', bad && !bad.ok && bad.refused.code === 'non-passive' && Math.abs(lmin / R.lminBad - 1) <= R.rel, { refused: bad && bad.refused }, { code: 'non-passive', lmin: R.lminBad });
  const ok = core.solve({ model: F.RCW.ok.model, f: F.RCW.ok.f, ports: F.RCW.ok.ports, states: F.RCW.ok.states, opts: {} });
  rec.gate('RCW', 'ok', ok && ok.ok && Math.abs(ok.diag.passivity.min / R.lminOk - 1) <= R.rel && transferRecip(ok.Y) <= R.recipOk,
    ok && ok.ok ? { lmin: ok.diag.passivity.min, recip: transferRecip(ok.Y), candidateRecip: ok.diag.reciprocity.rel } : refusalOf(ok), { lmin: R.lminOk, recip: R.recipOk });
  if (ok && ok.ok) {
    const st = F.RCW.ok.states[0], rs = deps.ref.solveState(F.RCW.ok, st.terms), cs = ok.states[0];
    const Ir = rs.ports.map(p => p.I), dI = maxDiff(cs.I, Ir), limI = G.absI + G.relDrive * peak(Ir);
    const hr = pairs(rs.halves), dH = maxDiff(pairs(cs.halves), hr), limH = G.absI + G.relDrive * peak(hr);
    const dW = Math.max(Math.abs(cs.work.source - rs.Pin), ...cs.work.port.map((w, p) => Math.abs(w - rs.ports[p].P))), limW = G.absW + G.relDrive * rs.apparent;
    rec.gate('RCW', 'ok:D1', dI <= limI && dH <= limH && dW <= limW, { dI, dH, dW }, { limI, limH, limW }, 'G2 against a fresh stock solve');
  }
  const m1 = core.solve({ model: F.RCW.oneMetre.model, f: F.RCW.oneMetre.f, ports: F.RCW.oneMetre.ports, states: F.RCW.oneMetre.states, opts: {} });
  rec.gate('RCW', '1m', m1 && m1.ok && Math.abs(transferRecip(m1.Y) / R.recip1m - 1) <= R.rel && m1.diag.reciprocity.flagged === true,
    m1 && m1.ok ? { recip: transferRecip(m1.Y), candidate: m1.diag.reciprocity } : refusalOf(m1), { recip: R.recip1m, flagged: true });
  return { rec, okFixture: F.RCW.ok, okAnswer: ok };
}
function knownMiss(deps) {
  const { core, ref } = deps, rec = recorder('K1'), a = F.K1.forward, b = F.K1.reversed;
  const ra = ref.solveState(a, a.states[0].terms), rb = ref.solveState(b, b.states[0].terms);
  const s = physicalDiff(ra.halfGeom, ra.halves, rb.halfGeom, rb.halves);
  rec.gate('K1', 'stock', s.missing === 0 && s.rel > G.knownMiss.lo && s.rel < G.knownMiss.hi, s, G.knownMiss, 'known engine miss (quadrature tie), recorded, not a qualification gate');
  const ca = core.solve({ model: a.model, f: a.f, ports: a.ports, states: a.states, opts: {} }), cb = core.solve({ model: b.model, f: b.f, ports: b.ports, states: b.states, opts: {} });
  if (!ca || !ca.ok || !cb || !cb.ok) { rec.gate('K1', 'candidate', false, refusalOf(ca && ca.ok ? cb : ca)); return rec; }
  const c = physicalDiff(ra.halfGeom, ca.states[0].halves, rb.halfGeom, cb.states[0].halves);
  const sameH = (x, y) => exact(Array.from(x.re), Array.from(y.re)) && exact(Array.from(x.im), Array.from(y.im));
  const parity = sameH(ca.states[0].halves, ra.halves) && sameH(cb.states[0].halves, rb.halves);
  rec.gate('K1', 'candidate', c.missing === 0 && c.rel === s.rel && parity, Object.assign(c, { parity }), 'the stock value, bit for bit');
  return rec;
}

/* ---------- P4: mesh A against mesh B (reported, not a convergence claim) ---------- */
function meshPairs(records) {
  const out = [];
  const by = new Map(records.filter(r => r.candidate && r.candidate.ok && (r.mesh === 'A' || r.mesh === 'B')).map(r => [r.group + '|' + r.f + '|' + r.mesh, r]));
  for (const [k, a] of by) {
    if (a.mesh !== 'A') continue;
    const b = by.get(a.group + '|' + a.f + '|B');
    if (!b) continue;
    const Ya = a.candidate.Y, Yb = b.candidate.Y, big = Math.max(...Yb.flat().map(cabs));
    const dY = Math.max(...Ya.flatMap((row, i) => row.map((z, j) => cabs(csub(z, Yb[i][j]))))) / big;
    const dZ = Ya.map((row, i) => { const za = cdiv([1, 0], row[i]), zb = cdiv([1, 0], Yb[i][i]); return cabs(csub(za, zb)) / cabs(zb); });
    out.push({ group: a.group, f: a.f, dY, dZself: dZ });
  }
  return out;
}

/* ---------- raw results ---------- */
function plain(v) {
  if (v && typeof v === 'object' && typeof v.length === 'number' && Object.prototype.toString.call(v).includes('Float64Array')) return Array.from(v);
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) if (typeof v[k] !== 'function') o[k] = plain(v[k]); return o; }
  if (typeof v === 'number' && !Number.isFinite(v)) return String(v);
  return v;
}
function write(name, rec) {
  const dir = process.env.SW_MULTIPORT_RESULTS;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, '.' + name + '.json.tmp');
  fs.writeFileSync(tmp, JSON.stringify(plain(rec), null, 1));
  fs.renameSync(tmp, path.join(dir, name + '.json'));
}
const failures = rec => rec.gates.filter(g => !g.pass);
const summary = rec => failures(rec).map(g => g.gate + ' ' + (g.state || '') + ': ' + JSON.stringify(g.value) + ' vs ' + JSON.stringify(g.limit) + (g.note ? ' (' + g.note + ')' : '')).join('\n');

module.exports = { runFixture, signCheck, shortDipole, imageCheck, refusal, benchmark, fourSquare, closeWire, knownMiss, meshPairs, write, failures, summary, plain,
  physicalDiff, reversedFixture, cabs, csub, cmul, cdiv, peak, pairs, maxDiff };
