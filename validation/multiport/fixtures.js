/* Multiport qualification: the frozen fixtures, states, holdouts, refusal cases and gates (PREREG.md §5–§9 in the
 * lane's scratch). Validation only: nothing here is loaded by the app or the MCP server.
 * Run from the repository root:  node --test validation/multiport/qualification.test.js */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');

/* ---------- gates (PREREG §6, §8, §9): frozen ---------- */
const GATES = Object.freeze({
  absI: 1e-12, absW: 1e-12,              // A, W
  relDrive: 1e-10, relLoad: 1e-9,        // relative to the reference peak (G2, G3)
  rhoDrive: 1e-9, rhoLoad: 1e-8,         // pattern and flux, relative to the reference peak (G5)
  zExtra: 1e-12,                         // G4: 2 (abs + rel peak) / |I| + zExtra
  residual: 1e-11,                       // E4
  loadIdentityRel: 1e-15, loadIdentityAbs: 1e-18,   // E6
  closedForm: 1e-12,                     // A1, A2
  reversal: 1e-9, image: 1e-9,           // A3, A5
  highR9: 1e-4, highRRatio: 1e-2,        // A6
  closure: 0.01,                         // P2
  reciprocityFlag: 1e-8,                 // P3 (reported only)
  shortDipole: { rTol: 0.10, xOverR: 100, gain: [1.4, 1.6], broadside: 1e3 },   // A3, A4
  bench: { y: 1e-12, loaded: 1e-9, pec: 1e-12, metric: 1e-6, limits: { z: 0.03, iRaw: 0.05, iTransfer: 0.03, pL: 0.05, zPec: 0.03 } },
  rcw: { lminBad: -3.140461e-6, lminOk: 1.813410e-6, recip1m: 0.0014906291, rel: 1e-6, recipOk: 1e-12 },
  knownMiss: { lo: 1e-9, hi: 1e-3 },     // K1: recorded engine behaviour, not a qualification gate
  floors: { absI: 1e-12, relI: 1e-10, absV: 1e-12, relV: 1e-10 }, workRel: 1e-9
});
// the candidate's budget and limits as preregistered (PREREG §2); the test checks core.js against these
const FROZEN_CAPS = Object.freeze({ ports: 6, wires: 16, states: 64, segPerWire: 400, autoSegBound: 6400, leaves: 20000, unknowns: 800 });
const FROZEN_LIMITS = Object.freeze({ cond: 1e10, residual: 1e-11, passivity: 1e-10, reciprocityFlag: 1e-8, workRel: 1e-9, pointTol: 1e-9, dirTol: 1e-12 });

/* ---------- the far-field directions compared (G5), elevation x azimuth in degrees ---------- */
const AZ = Array.from({ length: 12 }, (_, i) => 30 * i);
const DIRS = Object.freeze({
  free: [-60, -30, 0, 30, 60, 85].flatMap(el => AZ.map(az => [el, az])),
  pec: [5, 20, 45, 70, 89].flatMap(el => AZ.map(az => [el, az]))
});

/* ---------- models: exactly the shape of the page's numericModel() ---------- */
const SEG = { dm1: 400, dm2: 40, sc: 2, ec: 1 };
const GROUND = { free: { type: 0, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' }, pec: { type: 1, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' } };
const wire = (a, b, seg, r = 0.001) => ({ x1: a[0], y1: a[1], z1: a[2], x2: b[0], y2: b[1], z2: b[2], r, seg });
const model = (name, f, wires, medium = 'free', loads = []) =>
  ({ name, freq: f, wires, sources: [], loads, tls: [], boom: null, ins: null, seg: Object.assign({}, SEG), ground: Object.assign({}, GROUND[medium]), material: 0, z0: 50 });
const port = (id, at, point, dir = [1, 0, 0]) => ({ id, at, point, dir });

/* ---------- terms and states ---------- */
const drv = (mag, phase) => ({ kind: 'drive', mag, phase });
const SHORT = Object.freeze({ kind: 'short' }), OPEN = Object.freeze({ kind: 'open' });
const load = (R, X) => ({ kind: 'load', R, X });
const st = (id, terms) => ({ id, terms });
// a state whose last-named port voltage cancels that port's current (NZU) or leaves a part of it (NZN), resolved from
// the reference's own unit solves (PREREG §5.3, §5.4): proc.cancel is the port index, proc.base the other terms
const nz = (id, cancel, base, keep) => ({ id, proc: { cancel, base, keep } });

/* The gate class of a state's terms (PREREG §6): any open → 'open' (unqualified, no stock representation); else any
 * load → 'load' (G3); else every voltage zero → 'zero' (G7); exactly one drive 1∠0 and the rest zero → 'unit' (G1);
 * otherwise 'drive' (G2). */
function classOf(terms) {
  if (terms.some(t => t.kind === 'open')) return 'open';
  if (terms.some(t => t.kind === 'load')) return 'load';
  const v = terms.map(t => (t.kind === 'drive' ? [t.mag * Math.cos(t.phase * Math.PI / 180), t.mag * Math.sin(t.phase * Math.PI / 180)] : [0, 0]));
  if (v.every(z => z[0] === 0 && z[1] === 0)) return 'zero';
  const live = terms.filter((t, k) => !(v[k][0] === 0 && v[k][1] === 0));
  if (live.length === 1 && live[0].kind === 'drive' && live[0].mag === 1 && live[0].phase === 0) return 'unit';
  return 'drive';
}
// the complex phasor of a drive term, exactly as engine.js solve() forms a source
const phasor = t => { const ph = (+t.phase || 0) * Math.PI / 180, m = t.mag; return [m * Math.cos(ph), m * Math.sin(ph)]; };
// NZU / NZN: V_c = keep × (−Σ_{q≠c} Y_cq V_q / Y_cc), written as a drive [mag, phase°]
function resolveNZ(def, Y) {
  const c = def.proc.cancel, terms = def.proc.base.slice();
  let sr = 0, si = 0;
  terms.forEach((t, q) => { if (q === c) return; const [vr, vi] = phasor(t), [yr, yi] = Y[c][q]; sr += yr * vr - yi * vi; si += yr * vi + yi * vr; });
  const [ar, ai] = Y[c][c], d = ar * ar + ai * ai;
  const qr = -(sr * ar + si * ai) / d * def.proc.keep, qi = -(si * ar - sr * ai) / d * def.proc.keep;
  terms[c] = drv(Math.hypot(qr, qi), Math.atan2(qi, qr) * 180 / Math.PI);
  return { id: def.id, terms };
}

/* ---------- the frozen fixtures ---------- */
function f1(mesh, n, f) {
  return { id: 'F1-' + mesh + '-' + f, group: 'F1', kind: 'primary', medium: 'free', mesh, f,
    model: model('F1-' + mesh + '-' + f, f, [wire([-5, 0, 0], [5, 0, 0], n)]),
    ports: [port('P1', 'w1c', [0, 0, 0])],
    states: [st('U1', [drv(1, 0)]), st('D', [drv(0.8, 35)]), st('NEG', [drv(-0.8, 35)]), st('ZERO', [drv(0, 0)])],
    checks: { neg: ['D', 'NEG'] } };
}
function f1p(mesh, n, f, kind = 'primary', states) {
  return { id: 'F1P-' + mesh + '-' + f + (kind === 'benchmark' ? '-n' + n : ''), group: 'F1P', kind, medium: 'pec', mesh, f,
    model: model('F1P-' + mesh + '-' + f, f, [wire([-5, 0, 5], [5, 0, 5], n)], 'pec'),
    ports: [port('P1', 'w1c', [0, 0, 5])],
    states: states || [st('U1', [drv(1, 0)]), st('D', [drv(0.8, 35)]), st('NEG', [drv(-0.8, 35)]), st('ZERO', [drv(0, 0)])],
    checks: states ? {} : { neg: ['D', 'NEG'] } };
}
function img(mesh, n, f) {   // A5: the free-space dipole and its antiphase image wire
  return { id: 'IMG-' + mesh + '-' + f, group: 'IMG', kind: 'control', medium: 'free', mesh, f,
    model: model('IMG-' + mesh + '-' + f, f, [wire([-5, 0, 5], [5, 0, 5], n), wire([-5, 0, -5], [5, 0, -5], n)]),
    ports: [port('P1', 'w1c', [0, 0, 5]), port('P2', 'w2c', [0, 0, -5])],
    states: [st('IMG', [drv(1, 0), drv(-1, 0)])], checks: {} };
}
const F2_STATES = () => [
  st('U1', [drv(1, 0), SHORT]), st('U2', [SHORT, drv(1, 0)]),
  st('D1', [drv(1, 0), drv(0.7, -110)]), st('D2', [drv(0.5, 30), drv(1.3, -160)]), st('NEG', [drv(-1, 0), drv(-0.7, -110)]),
  st('ZERO', [drv(0, 0), drv(0, 0)]), st('ZEROS', [SHORT, SHORT]),
  st('OPEN', [drv(1, 0), OPEN]), st('OPEN2', [OPEN, drv(0.6, 45)]), st('SHORT', [drv(1, 0), SHORT]),
  st('LOAD', [drv(1, 0), load(50, 50)]), st('LOADB', [load(25, -80), drv(0.6, 45)]), st('LOAD0', [drv(1, 0), load(0, 0)]),
  st('HIGHR6', [drv(1, 0), load(1e6, 0)]), st('HIGHR9', [drv(1, 0), load(1e9, 0)]),
  nz('NZU', 1, [drv(1, 0), null], 1), nz('NZN', 1, [drv(1, 0), null], 1 - 1e-6)
];
const F2_CHECKS = { neg: ['D1', 'NEG'], load0: ['LOAD0', 'SHORT'], open: { state: 'OPEN', r6: 'HIGHR6', r9: 'HIGHR9' },
  closedForm: { load: 'LOAD', open: 'OPEN' }, perm: [1, 0], reversal: { wire: 1, state: 'D1' }, nz: { undefined: 'NZU', near: 'NZN', port: 1 } };
function f2(mesh, n, f, kind = 'primary', states, checks) {
  return { id: 'F2-' + mesh + '-' + f + (kind === 'benchmark' ? '-n' + n : ''), group: 'F2', kind, medium: 'free', mesh, f,
    model: model('F2-' + mesh + '-' + f, f, [wire([-5, 0, 0], [5, 0, 0], n), wire([-5, 1, 0], [5, 1, 0], n)]),
    ports: [port('P1', 'w1c', [0, 0, 0]), port('P2', 'w2c', [0, 1, 0])],
    states: states || F2_STATES(), checks: checks || F2_CHECKS };
}
const F3_STATES = () => [
  st('U1', [drv(1, 0), SHORT, SHORT]), st('U2', [SHORT, drv(1, 0), SHORT]), st('U3', [SHORT, SHORT, drv(1, 0)]),
  st('D1', [drv(1, 0), drv(0.6, 75), drv(0.35, -140)]), st('D2', [drv(0.8, -20), drv(1.1, 95), drv(0.45, 180)]),
  st('NEG', [drv(-1, 0), drv(-0.6, 75), drv(-0.35, -140)]), st('ZERO', [drv(0, 0), drv(0, 0), drv(0, 0)]),
  st('OPEN', [drv(1, 0), drv(0.6, 75), OPEN]), st('SHORT', [drv(1, 0), SHORT, drv(0.35, -140)]),
  st('LOAD', [drv(1, 0), load(50, 50), load(25, -80)]), st('MIXED', [drv(1, 0), OPEN, load(25, -80)]),
  st('SHORTL', [drv(1, 0), SHORT, load(25, -80)]), st('LOAD0', [drv(1, 0), load(0, 0), load(25, -80)]),
  st('HIGHR6', [drv(1, 0), drv(0.6, 75), load(1e6, 0)]), st('HIGHR9', [drv(1, 0), drv(0.6, 75), load(1e9, 0)]),
  nz('NZU', 2, [drv(1, 0), drv(0.6, 75), null], 1), nz('NZN', 2, [drv(1, 0), drv(0.6, 75), null], 1 - 1e-6)
];
const F3_CHECKS = { neg: ['D1', 'NEG'], load0: ['LOAD0', 'SHORTL'], open: { state: 'OPEN', r6: 'HIGHR6', r9: 'HIGHR9' },
  perm: [2, 0, 1], reversal: { wire: 2, state: 'D1' }, nz: { undefined: 'NZU', near: 'NZN', port: 2 } };
function f3(mesh, segs, f, kind = 'primary', z = [0, 0, 0.5], medium = 'free', states, checks, idSuffix = '') {
  return { id: 'F3' + (medium === 'pec' ? 'P' : '') + '-' + mesh + '-' + f + idSuffix, group: medium === 'pec' ? 'F3P' : 'F3', kind, medium, mesh, f,
    model: model('F3-' + mesh + '-' + f, f, [wire([-4.5, 0, z[0]], [4.5, 0, z[0]], segs[0]), wire([-5, 1.5, z[1]], [5, 1.5, z[1]], segs[1]),
      wire([-4.75, 4.25, z[2]], [6.25, 4.25, z[2]], segs[2])], medium),
    ports: [port('P1', 'w1c', [0, 0, z[0]]), port('P2', 'w2c', [0, 1.5, z[1]]), port('P3', 'w3c', [0.75, 4.25, z[2]])],
    states: states || F3_STATES(), checks: checks || F3_CHECKS };
}

const PRIMARY = [
  f1('A', 20, 14.175), f1('B', 40, 14.175), f1('A', 20, 10.1), f1('B', 40, 10.1),
  f1p('A', 20, 14.175), f1p('B', 40, 14.175),
  f2('A', 20, 14.175), f2('B', 40, 14.175), f2('A', 20, 10.1), f2('B', 40, 10.1),
  f3('A', [18, 20, 22], 14.175), f3('B', [36, 40, 44], 14.175), f3('A', [18, 20, 22], 18.1), f3('B', [36, 40, 44], 18.1)
];
const CONTROLS = [img('A', 20, 14.175), img('B', 40, 14.175)];
const HOLDOUT = [
  f3('B', [36, 40, 44], 18.1, 'holdout', [6, 6, 6.5], 'pec', [
    st('U1', [drv(1, 0), SHORT, SHORT]), st('U2', [SHORT, drv(1, 0), SHORT]), st('U3', [SHORT, SHORT, drv(1, 0)]),
    st('HD', [drv(0.9, 50), drv(0.4, -95), drv(1.2, 160)]), st('HM', [drv(1, 0), load(35, 20), SHORT]), st('HO', [drv(0.7, -30), OPEN, drv(0.9, 110)])], {}, '-H1'),
  f2('C', 80, 10.1, 'holdout', [st('U1', [drv(1, 0), SHORT]), st('U2', [SHORT, drv(1, 0)]), st('HD', [drv(0.75, -45), drv(1, 120)]),
    st('HL', [drv(1, 0), load(50, 50)]), st('HO', [drv(1, 0), OPEN])], {}),
  f3('A', [18, 20, 22], 14.175, 'holdout', [0, 0, 0.5], 'free', [st('HD', [drv(0.25, 10), drv(1, -170), drv(0.8, 55)])], {}, '-H3')
];
HOLDOUT[1].id = 'F2-C-10.1-H2';
const BENCH = [
  f2('BM', 160, 14.175, 'benchmark', [st('U1', [drv(1, 0), SHORT]), st('U2', [SHORT, drv(1, 0)]), st('BMLOAD', [drv(1, 0), load(50, 50)])], {}),
  f2('BM', 320, 14.175, 'benchmark', [st('U1', [drv(1, 0), SHORT]), st('U2', [SHORT, drv(1, 0)]), st('BMLOAD', [drv(1, 0), load(50, 50)])], {}),
  f1p('BM', 160, 14.175, 'benchmark', [st('U1', [drv(1, 0)])]),
  f1p('BM', 320, 14.175, 'benchmark', [st('U1', [drv(1, 0)])])
];
// A4: the short dipole
const SHORT_DIPOLE = { id: 'A4-short-dipole', group: 'A4', kind: 'control', medium: 'free', mesh: 'A4', f: 14.175,
  model: model('A4-short-dipole', 14.175, [wire([-0.5, 0, 0], [0.5, 0, 0], 20)]), ports: [port('P1', 'w1c', [0, 0, 0])], states: [st('U1', [drv(1, 0)])], checks: {} };
// K1: the known non-dyadic reversal miss (engine quadrature tie), both orientations
const K1 = {
  forward: { id: 'K1-forward', group: 'K1', kind: 'known', medium: 'free', mesh: 'K1', f: 14.175, model: model('K1', 14.175, [wire([-3.25, 0, 0], [3.25, 0, 0], 20)]),
    ports: [port('P1', 'w1c', [0, 0, 0])], states: [st('U1', [drv(1, 0)])], checks: {} },
  reversed: { id: 'K1-reversed', group: 'K1', kind: 'known', medium: 'free', mesh: 'K1', f: 14.175, model: model('K1r', 14.175, [wire([3.25, 0, 0], [-3.25, 0, 0], 20)]),
    ports: [port('P1', 'w1c', [0, 0, 0], [-1, 0, 0])], states: [st('N1', [drv(-1, 0)])], checks: {} }
};
// RCW: the recorded close-wire defect (validation/power-close-wire.test.js), and two accepted neighbours
const closeWires = (id, d, segs) => ({ id, group: 'RCW', kind: 'regression', medium: 'free', mesh: segs.join('/'), f: 14.175,
  model: model(id, 14.175, [wire([-5, 0, 0], [5, 0, 0], segs[0]), wire([-5, d, 0], [5, d, 0], segs[1])]),
  ports: [port('P1', 'w1c', [0, 0, 0]), port('P2', 'w2c', [0, d, 0])], states: [st('D1', [drv(1, 0), drv(0.7, -110)])], checks: {} });
const RCW = { bad: closeWires('RCW-BAD', 0.05, [20, 80]), ok: closeWires('RCW-OK', 0.05, [80, 80]), oneMetre: closeWires('RCW-1M', 1, [20, 80]) };

// Chromium Calculate cases (PREREG §5.8)
const CHROMIUM = [['C1', 'F1-A-14.175', 'U1'], ['C2', 'F1-A-14.175', 'D'], ['C3', 'F1P-A-14.175', 'U1'], ['C4', 'F2-A-14.175', 'D1'],
  ['C5', 'F2-A-14.175', 'LOAD'], ['C6', 'F3-A-14.175', 'D1'], ['C7', 'F3-A-14.175', 'SHORTL']].map(([id, fixture, state]) => ({ id, fixture, state }));

/* ---------- refusal cases (PREREG §7) ---------- */
const BASE = () => f1('A', 20, 14.175);
const TWO = () => f2('A', 20, 14.175);
const inp = (fx, mutate) => { const o = { model: JSON.parse(JSON.stringify(fx.model)), f: fx.f, ports: JSON.parse(JSON.stringify(fx.ports)), states: JSON.parse(JSON.stringify(fx.states.filter(s => s.terms))), opts: {} }; mutate(o); return o; };
const REFUSALS = [
  ['spec-w0c', 'unresolved', 'admission', o => { o.ports[0].at = 'w0c'; }],
  ['spec-w9c', 'unresolved', 'admission', o => { o.model.wires.push(wire([-5, 3, 0], [5, 3, 0], 20), wire([-5, 6, 0], [5, 6, 0], 20)); o.ports[0].at = 'w9c'; }],
  ['spec-x1c', 'unresolved', 'admission', o => { o.ports[0].at = 'x1c'; }],
  ['spec-w1m', 'unresolved', 'admission', o => { o.ports[0].at = 'w1m'; }],
  ['spec-W1C', 'unresolved', 'admission', o => { o.ports[0].at = 'W1C'; }],
  ['duplicate', 'duplicate', 'admission', o => { o.ports.push(port('P2', 'w1c', [0, 0, 0])); o.states = [st('U', [drv(1, 0), SHORT])]; }],
  ['joint', 'junction', 'mesh', o => { o.model.wires = [wire([-5, 0, 0], [0, 0, 0], 10), wire([0, 0, 0], [5, 0, 0], 10)]; o.ports = [port('P1', 'w1e', [0, 0, 0]), port('P2', 'w2b', [0, 0, 0])]; o.states = [st('U', [drv(1, 0), SHORT])]; }],
  ['free-end', 'free-end', 'mesh', o => { o.ports[0] = port('P1', 'w1b', [-5, 0, 0]); }],
  ['t-junction', 'junction', 'mesh', o => { o.model.wires.push(wire([0, 0, 0], [0, 0, 2], 4)); }],
  ['point', 'port-point', 'mesh', o => { o.ports[0].point = [0.1, 0, 0]; }],
  ['polarity', 'port-polarity', 'mesh', o => { o.ports[0].dir = [-1, 0, 0]; }],
  ['remesh', 'remesh', 'mesh', o => { o.model.wires[0].seg = 21; }],
  ['model-sources', 'model-sources', 'admission', o => { o.model.sources = [{ pos: 'w1c', phase: 0, mag: 1, ratio: 1 }]; }],
  ['line', 'unsupported-network', 'admission', o => { o.model.wires.push(wire([-5, 3, 0], [5, 3, 0], 20)); o.model.tls = [{ p1: 'w1c', p2: 'w2c', z0: 50, vf: 1, len: 3, rev: false, loss: 0, lossF: 0 }]; }],
  ['load-type', 'unsupported-load', 'admission', o => { o.model.loads = [{ pos: 'w1b', type: 2, L: 1, C: 10, Q: 0, Qc: 0, Cp: 0, R: 0, X: 0 }]; }],
  ['load-offwire', 'fixed-load-unresolved', 'mesh', o => { o.model.loads = [{ pos: 'w9c', type: 1, L: 0, C: 0, Q: 0, Qc: 0, Cp: 0, R: 10, X: 0 }]; }],
  ['ground2', 'unqualified-ground', 'admission', o => { o.model.ground = { type: 2, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' }; o.model.wires[0].z1 = 5; o.model.wires[0].z2 = 5; o.ports[0].point = [0, 0, 5]; }],
  ['mag-nan', 'non-finite', 'admission', o => { o.states[0].terms[0] = drv(NaN, 0); }],
  ['mag-inf', 'non-finite', 'admission', o => { o.states[0].terms[0] = drv(Infinity, 0); }],
  ['coord-nan', 'non-finite', 'admission', o => { o.model.wires[0].x1 = NaN; }],
  ['negative-R', 'non-passive-termination', 'admission', o => { o.ports.push(port('P2', 'w2c', [0, 1, 0])); o.model.wires.push(wire([-5, 1, 0], [5, 1, 0], 20)); o.states = [st('L', [drv(1, 0), load(-1, 0)])]; }],
  ['kind', 'bad-term', 'admission', o => { o.states[0].terms[0] = { kind: 'match' }; }],
  ['term-count', 'bad-term', 'admission', o => { o.states[0].terms = []; }],
  ['ports-cap', 'budget', 'admission', o => { o.model.wires = Array.from({ length: 7 }, (_, i) => wire([-5, 2 * i, 0], [5, 2 * i, 0], 20)); o.ports = o.model.wires.map((w, i) => port('P' + (i + 1), 'w' + (i + 1) + 'c', [0, 2 * i, 0])); o.states = [st('Z', o.ports.map(() => SHORT))]; }],
  ['states-cap', 'budget', 'admission', o => { o.states = Array.from({ length: 65 }, (_, i) => st('S' + i, [drv(1, 0)])); }],
  ['wires-cap', 'budget', 'admission', o => { o.model.wires = Array.from({ length: 100000 }, (_, i) => wire([i, 0, 0], [i + 0.5, 0, 0], 1)); }],
  ['seg-cap', 'budget', 'admission', o => { o.model.wires[0].seg = 1e9; }],
  ['auto-cap', 'budget', 'admission', o => { o.model.wires[0] = wire([-5e4, 0, 0], [5e4, 0, 0], -1); }],
  ['unknowns-cap', 'budget', 'mesh', o => { o.model.wires = [0, 1, 2].map(i => wire([-5, 2 * i, 0], [5, 2 * i, 0], 300)); }],
  ['zero-length', 'mesh-warning', 'mesh', o => { o.model.wires.push(wire([3, 3, 0], [3, 3, 0], 1)); }],
  // a second wire lying on w1 from x = 1 to 3 m (its nodes merge with those of w1): any matrix-stage refusal
  ['overlap', ['singular', 'ill-conditioned', 'non-finite', 'residual'], 'matrix', o => { o.model.wires.push(wire([1, 0, 0], [3, 0, 0], 4)); }]
].map(([id, code, stage, mutate]) => ({ id, codes: Array.isArray(code) ? code : [code], stage, input: () => inp(BASE(), mutate) }));
REFUSALS.push({ id: 'close-wire-bad', codes: ['non-passive'], stage: 'matrix', input: () => inp(RCW.bad, () => {}) });

/* ---------- the page side: page model of a state, and the page's own numericModel() in Node ---------- */
// the reference's stock numeric model of a state (PREREG §3): all ports as sources (ratio 1), port loads appended
function stockModel(fx, terms) {
  const m = JSON.parse(JSON.stringify(fx.model));
  m.sources = fx.ports.map((p, k) => { const t = terms[k]; return t.kind === 'drive' ? { pos: p.at, phase: t.phase, mag: t.mag, ratio: 1 } : { pos: p.at, phase: 0, mag: 0, ratio: 1 }; });
  fx.ports.forEach((p, k) => { const t = terms[k]; if (t.kind === 'load') m.loads.push({ pos: p.at, type: 1, L: 0, C: 0, Q: 0, Qc: 0, Cp: 0, R: t.R, X: t.X }); });
  return m;
}
// the page's model (S.model) that numericModel() turns into stockModel(): wires as text, radius in millimetres
function pageModel(fx, terms) {
  const m = stockModel(fx, terms);
  return { name: m.name, freq: m.freq,
    wires: m.wires.map(w => ({ x1: String(w.x1), y1: String(w.y1), z1: String(w.z1), x2: String(w.x2), y2: String(w.y2), z2: String(w.z2), r: String(w.r * 1000), seg: String(w.seg) })),
    sources: m.sources.map(s => Object.assign({}, s)), loads: m.loads.map(l => Object.assign({}, l)), tls: [],
    ground: Object.assign({}, m.ground), material: m.material, z0: m.z0, seg: Object.assign({}, m.seg) };
}
let APP = null;
// index.html's own normalize() and numericModel() (and EXAMPLES), sliced as the repository's tests slice them
function pageApp() {
  if (APP) return APP;
  ['engine.js', 'structgen.js', 'hexgen.js', 'efhwgen.js', 'share.js'].forEach(f => require(path.join(ROOT, f)));
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const sec = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); if (i < 0 || j < 0) throw new Error('index.html marker missing: ' + a); return html.slice(i, j); };
  const ctx = vm.createContext({ MM: globalThis.MM, WMStruct: globalThis.WMStruct, hexbeamFromTable: globalThis.hexbeamFromTable,
    rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL, rfGuruEfoc29: globalThis.rfGuruEfoc29,
    clone: o => JSON.parse(JSON.stringify(o)), $: () => ({ appendChild() {} }), document: { createElement: () => ({}) } });
  vm.runInContext(sec('const NF_MODES', '/* ---------------- worker') + '\nglobalThis.__app = { EXAMPLES, normalize, numericModel, clone, S };', ctx);
  const A = ctx.__app;
  APP = { numeric: m => { A.S.model = A.normalize(A.clone(m)); return JSON.parse(JSON.stringify(A.numericModel())); }, EXAMPLES: A.EXAMPLES };
  return APP;
}
// R4SQ: the bundled four-square as the page solves it, sources removed (they become the four ports)
function fourSquare() {
  const app = pageApp(), ex = app.EXAMPLES.find(e => e.name.startsWith('4-square vertical array, 40 m'));
  if (!ex) throw new Error('the bundled four-square example is missing');
  const num = app.numeric(ex), drive = num.sources.slice();
  const m = Object.assign({}, num, { sources: [] });
  const pts = { w1b: [0, 0, 0], w2b: [10.56, 0, 0], w3b: [0, 10.56, 0], w4b: [10.56, 10.56, 0] };
  const ports = ['w1b', 'w2b', 'w3b', 'w4b'].map((at, k) => port('P' + (k + 1), at, pts[at], [0, 0, 1]));
  const nom = ports.map(p => { const s = drive.find(x => x.pos === p.at); return drv(s.mag, s.phase); });
  return { id: 'R4SQ', group: 'R4SQ', kind: 'regression', medium: 'real', mesh: 'page', f: 7.1, exampleFreq: ex.freq, model: m, withSources: num, ports,
    states: [0, 1, 2, 3].map(j => st('U' + (j + 1), ports.map((_, k) => (k === j ? drv(1, 0) : SHORT)))).concat([st('NOM', nom)]), opts: { unqualified: true }, checks: {} };
}

/* ---------- benchmark reuse (PREREG §8): the read-only MomWire report ----------
 * The two reports are the analysis output of the MomWire load+ground benchmark lane. MomWire is not vendored or run
 * here, so they stay outside the repository: SW_MOMWIRE_LOAD_GROUND names that lane's folder (the one holding runs/load
 * and runs/ground). Their bytes are pinned; without the folder the B1–B5 test is skipped and says so
 * (SW_REQUIRE_MOMWIRE=1 makes that a failure). */
const BENCH_DIR = process.env.SW_MOMWIRE_LOAD_GROUND || '';
const benchFile = rel => (BENCH_DIR ? path.join(BENCH_DIR, rel) : null);
const BENCH_REPORTS = {
  load: { file: benchFile('runs/load/analysis/report.json'), sha256: '811e11fb6fac2b4cc0c97616cf1818fa5b3638b008e4d288bb429633b47a77f0' },
  ground: { file: benchFile('runs/ground/analysis/report.json'), sha256: '654119014bb5b3db8bdd27c59a2098a3907a8c5714c1c8e0bd93ce5f9d859368' }
};
const PRIOR_MISS = { case: 'held-out separation d = 4 m, unloaded pair, X1 drivenImpedance', n160: 0.0318, n320: 0.0197, limit: 0.03,
  source: 'sw-momwire-passive-current (2026-12-03), quoted in sw-momwire-load-ground HANDOFF §1; not re-run here' };

const all = () => PRIMARY.concat(CONTROLS, HOLDOUT, BENCH);
const byId = id => all().find(fx => fx.id === id) || null;

module.exports = { ROOT, GATES, FROZEN_CAPS, FROZEN_LIMITS, DIRS, SEG, GROUND, wire, model, port, drv, SHORT, OPEN, load, st,
  classOf, phasor, resolveNZ, PRIMARY, CONTROLS, HOLDOUT, BENCH, SHORT_DIPOLE, K1, RCW, CHROMIUM, REFUSALS,
  stockModel, pageModel, pageApp, fourSquare, BENCH_REPORTS, PRIOR_MISS, all, byId };
