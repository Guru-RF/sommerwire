/* Multiport qualification S2: the frozen fixtures, states, holdouts, label table, refusal cases, Chromium cases and the
 * D4 diagnostic cases of the second bounded slice (PREREG-S2.md in the lane's scratch). Built on the S1 fixtures
 * (fixtures.js): the S1 gates, tolerances, floors, caps, directions and helpers are reused unchanged, and the S1 state
 * sets are taken from the S1 fixtures themselves. Validation only: nothing here is loaded by the app or the MCP server.
 *   class 1: two quarter-wave monopoles on perfect ground, ports at their ground contacts (w1b, w2b)
 *   class 2: an asymmetric five-port free-space array (five wires, three directions, one wire reversed)
 *   class 3: the S1 asymmetric F3 plus a fourth, passive wire with a fixed 30 − j40 Ω series load at its centre */
'use strict';
const F = require('./fixtures.js');
const { wire, model, port, drv, SHORT, OPEN, load, st } = F;

// /3 (after S2): the S2 labels plus the ground-contact correction (label-fixtures.js); /4: plus the S2-1 contact bound
// (contact-fixtures.js); /5: plus ground-ports-one-conductor (conductor-fixtures.js); the numerics of /1
const EXPECTED_VERSION = 'sw-multiport-candidate/5';
const copy = o => JSON.parse(JSON.stringify(o));
const nz = (id, cancel, base, keep) => ({ id, proc: { cancel, base, keep } });   // as fixtures.js (PREREG §5.3)
// the S1 state sets and checks, taken from the S1 fixtures (not retyped)
const S1_F2 = F.byId('F2-A-14.175'), S1_F3 = F.byId('F3-A-14.175');
const F2_STATES = () => copy(S1_F2.states), F3_STATES = () => copy(S1_F3.states);
const F3_CHECKS = S1_F3.checks;

/* ---------- S2 directions for the class 1 sign check (horizon against zenith) ---------- */
const AZ = Array.from({ length: 12 }, (_, i) => 30 * i);
const SIGN_DIRS = Object.freeze({ horizon: AZ.map(az => [5, az]), zenith: AZ.map(az => [89, az]) });

/* ---------- class 1: two monopoles on perfect ground ---------- */
// w1 at the origin (r 1 mm), w2 at (3, 4) (5 m away, off the axes, r 2 mm), both 5 m: λ/4 at 14.99 MHz.
// Mesh A: 10 segments (0.5 m), B: 20 (0.25 m), C: 40 (0.125 m). Ports at the ground contacts, current upwards.
const MONO_BASE = [[0, 0], [3, 4]], MONO_R = [0.001, 0.002], MONO_H = 5;
const monoWire = (k, n, up = true) => { const [x, y] = MONO_BASE[k]; return up ? wire([x, y, 0], [x, y, MONO_H], n, MONO_R[k]) : wire([x, y, MONO_H], [x, y, 0], n, MONO_R[k]); };
const monoPort = (k, up = true) => port('P' + (k + 1), 'w' + (k + 1) + (up ? 'b' : 'e'), [MONO_BASE[k][0], MONO_BASE[k][1], 0], [0, 0, up ? 1 : -1]);
const M2_CHECKS = { neg: ['D1', 'NEG'], load0: ['LOAD0', 'SHORT'], open: { state: 'OPEN', r6: 'HIGHR6', r9: 'HIGHR9' },
  closedForm: { load: 'LOAD', open: 'OPEN' }, perm: [1, 0], nz: { undefined: 'NZU', near: 'NZN', port: 1 } };
const M2_S2 = { attach: true, sign: ['U1', 'U2'], orient: { wire: 0, state: 'D1' }, image: ['U1', 'U2', 'D1'] };
function m2(mesh, n, f, kind = 'primary', states, checks, idSuffix = '', s2) {
  const id = 'M2-' + mesh + '-' + f + idSuffix;
  return { id, group: 'M2', s2class: 1, kind, medium: 'pec', mesh, f,
    model: model(id, f, [monoWire(0, n), monoWire(1, n)], 'pec'),
    ports: [monoPort(0), monoPort(1)], states: states || F2_STATES(), checks: checks || M2_CHECKS, s2: s2 || M2_S2, segs: n };
}
// the one-port control: one monopole alone (so that one ground-contact port is covered by a fixture)
const M1 = { id: 'M1-A-15', group: 'M1', s2class: 1, kind: 'primary', medium: 'pec', mesh: 'A', f: 15,
  model: model('M1-A-15', 15, [monoWire(0, 10)], 'pec'), ports: [monoPort(0)],
  states: [st('U1', [drv(1, 0)]), st('D', [drv(0.8, 35)]), st('NEG', [drv(-0.8, 35)]), st('ZERO', [drv(0, 0)])],
  checks: { neg: ['D', 'NEG'] }, s2: { attach: true, sign: ['U1'] }, segs: 10 };
// the image control: each monopole and its mirror image as one free-space dipole (2 × 5 m, 2n segments), fed at the
// centre with twice the monopole's voltage. Image theory: the same current on the upper half; Z_monopole = Z_dipole / 2.
function m2img(mesh, n, f) {
  const id = 'M2IMG-' + mesh + '-' + f;
  const dip = k => { const [x, y] = MONO_BASE[k]; return wire([x, y, -MONO_H], [x, y, MONO_H], 2 * n, MONO_R[k]); };
  return { id, group: 'M2IMG', s2class: 1, kind: 'control', medium: 'free', mesh, f,
    model: model(id, f, [dip(0), dip(1)]),
    ports: [port('P1', 'w1c', [0, 0, 0], [0, 0, 1]), port('P2', 'w2c', [3, 4, 0], [0, 0, 1])],
    states: [st('U1', [drv(2, 0), SHORT]), st('U2', [SHORT, drv(2, 0)]), st('D1', [drv(2, 0), drv(1.4, -110)])],
    checks: {}, segs: 2 * n };
}

/* ---------- class 2: the asymmetric five-port free-space array ---------- */
// w1 8 m along x; w2 10 m along x, 0.5 m higher; w3 9 m along −x (reversed); w4 10 m slanted in the x-z plane
// (direction (0.6, 0, 0.8), dyadic segment lengths); w5 7 m vertical, beyond the ends of w1–w3. Ports at the centres.
const P5_SEGS = { A: [16, 20, 18, 16, 14], B: [32, 40, 36, 32, 28], C: [64, 80, 72, 64, 56] };
const p5Wires = s => [wire([-4, 0, 0], [4, 0, 0], s[0]), wire([-5, 2.5, 0.5], [5, 2.5, 0.5], s[1]), wire([4.5, 5.5, -0.25], [-4.5, 5.5, -0.25], s[2], 0.0015),
  wire([-3, 8.5, -2], [3, 8.5, 6], s[3]), wire([6.5, 4, -3.5], [6.5, 4, 3.5], s[4])];
const P5_PORTS = () => [port('P1', 'w1c', [0, 0, 0]), port('P2', 'w2c', [0, 2.5, 0.5]), port('P3', 'w3c', [0, 5.5, -0.25], [-1, 0, 0]),
  port('P4', 'w4c', [0, 8.5, 2], [0.6, 0, 0.8]), port('P5', 'w5c', [6.5, 4, 0], [0, 0, 1])];
const D1_5 = [drv(1, 0), drv(0.7, -110), drv(0.45, 65), drv(0.9, 150), drv(0.3, -35)];
const P5_STATES = () => [
  ...[0, 1, 2, 3, 4].map(j => st('U' + (j + 1), [0, 1, 2, 3, 4].map(k => (k === j ? drv(1, 0) : SHORT)))),
  st('D1', D1_5.slice()), st('D2', [drv(0.5, 30), drv(1.2, -160), drv(0.8, 10), drv(0.25, 95), drv(1.1, -75)]),
  st('D3', [drv(0.9, -50), SHORT, drv(0.6, 120), SHORT, drv(1, 0)]),
  st('NEG', [drv(-1, 0), drv(-0.7, -110), drv(-0.45, 65), drv(-0.9, 150), drv(-0.3, -35)]),
  st('ZERO', [0, 1, 2, 3, 4].map(() => drv(0, 0))), st('ZEROS', [SHORT, SHORT, SHORT, SHORT, SHORT]),
  st('SHORT', [drv(1, 0), SHORT, drv(0.45, 65), SHORT, SHORT]),
  st('LOAD', [drv(1, 0), load(50, 50), drv(0.45, 65), load(25, -80), load(75, 0)]),
  st('LOADB', [load(35, 20), drv(0.6, 45), load(100, -30), drv(0.8, -120), SHORT]),
  st('LOAD0', [drv(1, 0), load(0, 0), drv(0.45, 65), SHORT, SHORT]),
  st('OPEN', [drv(1, 0), drv(0.7, -110), OPEN, drv(0.9, 150), drv(0.3, -35)]),
  st('MIXED', [drv(1, 0), OPEN, load(25, -80), SHORT, drv(0.3, -35)]),
  st('HIGHR6', [drv(1, 0), drv(0.7, -110), load(1e6, 0), drv(0.9, 150), drv(0.3, -35)]),
  st('HIGHR9', [drv(1, 0), drv(0.7, -110), load(1e9, 0), drv(0.9, 150), drv(0.3, -35)]),
  nz('NZU', 3, [drv(1, 0), drv(0.7, -110), drv(0.45, 65), null, drv(0.3, -35)], 1),
  nz('NZN', 3, [drv(1, 0), drv(0.7, -110), drv(0.45, 65), null, drv(0.3, -35)], 1 - 1e-6)
];
const P5_CHECKS = { neg: ['D1', 'NEG'], load0: ['LOAD0', 'SHORT'], open: { state: 'OPEN', r6: 'HIGHR6', r9: 'HIGHR9' },
  perm: [3, 0, 4, 2, 1], reversal: { wire: 1, state: 'D1' }, nz: { undefined: 'NZU', near: 'NZN', port: 3 } };
function p5(mesh, f, kind = 'primary', states, checks, idSuffix = '') {
  const id = 'P5-' + mesh + '-' + f + idSuffix;
  return { id, group: 'P5', s2class: 2, kind, medium: 'free', mesh, f, model: model(id, f, p5Wires(P5_SEGS[mesh])),
    ports: P5_PORTS(), states: states || P5_STATES(), checks: checks || P5_CHECKS, s2: {} };
}
// the four-port control: the same five wires, w5 without a port (a continuous wire is a shorted gap: E8)
const P4_STATES = () => [
  ...[0, 1, 2, 3].map(j => st('U' + (j + 1), [0, 1, 2, 3].map(k => (k === j ? drv(1, 0) : SHORT)))),
  st('D1', D1_5.slice(0, 4)), st('SHORTX', [drv(1, 0), SHORT, drv(0.45, 65), SHORT]),
  st('LOAD', [drv(1, 0), load(50, 50), drv(0.45, 65), load(25, -80)]), st('ZERO', [0, 1, 2, 3].map(() => drv(0, 0)))
];
function p4(mesh, f) {
  const id = 'P4-' + mesh + '-' + f;
  return { id, group: 'P4', s2class: 2, kind: 'control', medium: 'free', mesh, f, model: model(id, f, p5Wires(P5_SEGS[mesh])),
    ports: P5_PORTS().slice(0, 4), states: P4_STATES(), checks: { perm: [2, 3, 0, 1] }, s2: { e8: ['U1', 'U2', 'U3', 'U4', 'D1', 'SHORTX', 'LOAD', 'ZERO'] } };
}

/* ---------- class 3: F3 plus a passive wire with a fixed 30 − j40 Ω load at its centre ---------- */
// w4: 8 m along x at y = −2.25, z = 0.25, its centre (0.5, −2.25, 0.25); mesh A 16, B 32, C 64 segments.
const W4_SEGS = { A: 16, B: 32, C: 64 }, F3_SEGS = { A: [18, 20, 22], B: [36, 40, 44], C: [72, 80, 88] };
const W4 = n => wire([-3.5, -2.25, 0.25], [4.5, -2.25, 0.25], n);
const W4_CENTRE = [0.5, -2.25, 0.25];
const fixedLoad = (R, X, pos = 'w4c') => ({ pos, type: 1, L: 0, C: 0, Q: 0, Qc: 0, Cp: 0, R, X });
const F3_WIRES = s => [wire([-4.5, 0, 0], [4.5, 0, 0], s[0]), wire([-5, 1.5, 0], [5, 1.5, 0], s[1]), wire([-4.75, 4.25, 0.5], [6.25, 4.25, 0.5], s[2])];
const F3_PORTS = () => [port('P1', 'w1c', [0, 0, 0]), port('P2', 'w2c', [0, 1.5, 0]), port('P3', 'w3c', [0.75, 4.25, 0.5])];
// variant 'L': the fixed load (R, X); 'U': no load (unloaded control); 'P4': w4c as a fourth port, no fixed load
function f3x(variant, mesh, f, kind = 'primary', states, checks, idSuffix = '', RX = [30, -40], s2) {
  const tag = variant === 'L' ? (RX[0] === 0 && RX[1] === 0 ? 'F3L0' : 'F3L') : variant === 'U' ? 'F3U' : 'F3P4';
  const id = tag + '-' + mesh + '-' + f + idSuffix;
  const loads = variant === 'L' ? [fixedLoad(RX[0], RX[1])] : [];
  const ports = F3_PORTS().concat(variant === 'P4' ? [port('P4', 'w4c', W4_CENTRE)] : []);
  return { id, group: tag, s2class: 3, kind, medium: 'free', mesh, f, model: model(id, f, F3_WIRES(F3_SEGS[mesh]).concat([W4(W4_SEGS[mesh])]), 'free', loads),
    ports, states: states || F3_STATES(), checks: checks || (variant === 'L' ? F3_CHECKS : {}), s2: s2 || (variant === 'L' ? F3L_S2 : {}), fixedRX: variant === 'L' ? RX : null };
}
const F3L_S2 = { stamp: true, work: true, controls: ['U1', 'D1', 'LOAD', 'SHORTL'], revLoaded: { wire: 3, state: 'D1' } };
const CTRL_STATES = () => F3_STATES().filter(s => ['U1', 'D1', 'LOAD', 'SHORTL', 'ZERO'].includes(s.id));
// the port-substitution states: P4 (at w4c) terminated in the fixed load's impedance in every state
const P4SUB = (states, RX) => states.map(s => st(s.id, s.terms.concat([load(RX[0], RX[1])])));

/* ---------- the frozen fixtures ---------- */
const PRIMARY = [
  m2('A', 10, 14.175), m2('B', 20, 14.175), m2('A', 10, 15), m2('B', 20, 15), M1,
  p5('A', 14.175), p5('B', 14.175), p5('A', 10.1), p5('B', 10.1),
  f3x('L', 'A', 14.175), f3x('L', 'B', 14.175), f3x('L', 'A', 18.1), f3x('L', 'B', 18.1)
];
const CONTROLS = [
  m2img('A', 10, 14.175), m2img('B', 20, 14.175), m2img('A', 10, 15), m2img('B', 20, 15),
  p4('A', 14.175), p4('B', 10.1)
];
// class 3 controls with unchanged geometry, for every primary F3L fixture: unloaded, a 0 Ω fixed load, the port substitution
const F3_CONTROLS = PRIMARY.filter(fx => fx.group === 'F3L').map(fx => ({
  of: fx.id,
  unloaded: f3x('U', fx.mesh, fx.f, 'control', CTRL_STATES(), {}),
  zero: f3x('L', fx.mesh, fx.f, 'control', CTRL_STATES(), {}, '', [0, 0], {}),
  // (no zero state here: with a load termination it would be a 'load' state without excitation, which has no flux)
  portSub: f3x('P4', fx.mesh, fx.f, 'control', P4SUB(CTRL_STATES().filter(s => s.id !== 'ZERO'), fx.fixedRX), {})
}));
const HOLDOUT = [
  m2('C', 40, 14.6, 'holdout', [st('U1', [drv(1, 0), SHORT]), st('U2', [SHORT, drv(1, 0)]), st('HD', [drv(0.85, 25), drv(1.1, -140)]),
    st('HL', [drv(1, 0), load(36, -12)]), st('HO', [drv(0.6, -60), OPEN])], {}, '-H1', { attach: true, sign: ['U1', 'U2'] }),
  m2('A', 10, 15, 'holdout', [st('U1', [drv(1, 0), SHORT]), st('U2', [SHORT, drv(1, 0)]), st('HD', [drv(0.4, 170), drv(0.95, 15)]),
    st('HS', [SHORT, drv(0.7, -95)]), st('HL', [load(18, 44), drv(1.25, 60)])], {}, '-H2', { attach: true }),
  p5('C', 14.175, 'holdout', [...[0, 1, 2, 3, 4].map(j => st('U' + (j + 1), [0, 1, 2, 3, 4].map(k => (k === j ? drv(1, 0) : SHORT)))),
    st('HD', [drv(0.35, -15), drv(0.95, 40), drv(1.15, -130), drv(0.55, 175), drv(0.8, 70)]),
    st('HL', [load(60, -25), drv(1, 0), SHORT, drv(0.4, -90), load(15, 35)])], {}, '-H1'),
  p5('A', 18.1, 'holdout', [...[0, 1, 2, 3, 4].map(j => st('U' + (j + 1), [0, 1, 2, 3, 4].map(k => (k === j ? drv(1, 0) : SHORT)))),
    st('HD', [drv(1.05, 100), drv(0.2, -20), drv(0.65, -150), drv(1, 45), drv(0.5, 0)]),
    st('HM', [drv(1, 0), load(80, 40), SHORT, OPEN, drv(0.6, -100)]), st('HZ', [0, 1, 2, 3, 4].map(() => drv(0, 0)))], {}, '-H2'),
  f3x('L', 'C', 14.175, 'holdout', [st('U1', [drv(1, 0), SHORT, SHORT]), st('U2', [SHORT, drv(1, 0), SHORT]), st('U3', [SHORT, SHORT, drv(1, 0)]),
    st('HD', [drv(0.7, 140), drv(1, -30), drv(0.55, 80)]), st('HL', [drv(1, 0), load(40, 30), load(10, -60)])], {}, '-H1', [30, -40], { stamp: true, work: true }),
  f3x('L', 'A', 10.1, 'holdout', [st('U1', [drv(1, 0), SHORT, SHORT]), st('U2', [SHORT, drv(1, 0), SHORT]), st('U3', [SHORT, SHORT, drv(1, 0)]),
    st('HD', [drv(0.9, -75), drv(0.3, 45), drv(1.2, 10)]), st('HO', [drv(1, 0), OPEN, drv(0.5, 90)])], {}, '-H2', [30, -40], { stamp: true, work: true }),
  f3x('L', 'A', 14.175, 'holdout', [st('U1', [drv(1, 0), SHORT, SHORT]), st('U2', [SHORT, drv(1, 0), SHORT]), st('U3', [SHORT, SHORT, drv(1, 0)]),
    st('HD', [drv(0.6, -20), drv(0.8, 110), drv(1, -150)]), st('HL', [load(20, 20), drv(1, 0), SHORT])], {}, '-H3', [120, 75], { stamp: true, work: true })
];

/* ---------- labels (PREREG-S2 §6): the S2 envelope, preregistered per case ---------- */
// codes, as the S2 core must give them (a set; order free). qualified iff no code; envelope only when qualified.
const LABEL_CODES = ['real-ground', 'lossy', 'ports-6', 'ground-port-real', 'ground-ports-3', 'ground-centre-mixed', 'many-ports-pec',
  'fixed-loads-2', 'fixed-load-pec', 'fixed-load-ground-port', 'fixed-load-many-ports', 'fixed-load-in-port-gap', 'fixed-load-on-port-wire',
  'fixed-load-position', 'fixed-load-junction'];
const byIdLocal = id => PRIMARY.concat(CONTROLS, HOLDOUT).find(fx => fx.id === id);
const asInput = fx => ({ model: copy(fx.model), f: fx.f, ports: copy(fx.ports), states: [st('Z', fx.ports.map(() => SHORT))], opts: {} });
const lift = (o, dz, medium) => { o.model.wires.forEach(w => { w.z1 += dz; w.z2 += dz; }); o.ports.forEach(p => { p.point = [p.point[0], p.point[1], p.point[2] + dz]; }); o.model.ground = Object.assign({}, F.GROUND[medium]); return o; };
const reshape = (fx, mutate) => () => { const o = asInput(fx); mutate(o); o.states = [st('Z', o.ports.map(() => SHORT))]; return o; };
const LABELS = [
  ['M2-A-15', true, 'S2-1', []], ['M2-B-14.175', true, 'S2-1', []], ['M1-A-15', true, 'S2-1', []],
  ['P5-A-14.175', true, 'S2-2', []], ['P5-B-10.1', true, 'S2-2', []], ['P4-A-14.175', true, 'S2-2', []],
  ['F3L-A-14.175', true, 'S2-3', []], ['F3L-B-18.1', true, 'S2-3', []],
  ['F3L0-A-14.175', true, 'S2-3', []], ['F3U-A-14.175', true, 'S1', []], ['F3P4-A-14.175', true, 'S2-2', []],
  ['M2IMG-A-15', true, 'S1', []], ['F2-A-14.175', true, 'S1', []], ['F3P-B-18.1-H1', true, 'S1', []],
  // a centre port on a wire that touches perfect ground: S2 kept it inside S1 (true, 'S1', []) without a fixture; /3
  // labels it unqualified, since no S1 or S2 fixture has a wire on the ground with a centre port (label-fixtures.js)
  ['mono-centre-port', false, null, ['ground-contact-centre'], reshape(m2('A', 10, 15), o => { o.ports = [port('P1', 'w1c', [0, 0, 2.5], [0, 0, 1])]; })],
  ['six-ports', false, null, ['ports-6'], reshape(p5('A', 14.175), o => { o.model.wires.push(wire([-4, -3, 1], [4, -3, 1], 16)); o.ports.push(port('P6', 'w6c', [0, -3, 1])); })],
  ['five-pec', false, null, ['many-ports-pec'], reshape(p5('A', 14.175), o => lift(o, 10, 'pec'))],
  ['four-pec', false, null, ['many-ports-pec'], reshape(p4('A', 14.175), o => lift(o, 10, 'pec'))],
  ['mono-three', false, null, ['ground-ports-3'], reshape(m2('A', 10, 15), o => { o.model.wires.push(wire([-4, 1, 0], [-4, 1, 5], 10)); o.ports.push(port('P3', 'w3b', [-4, 1, 0], [0, 0, 1])); })],
  ['mono-mixed', false, null, ['ground-centre-mixed'], reshape(m2('A', 10, 15), o => { o.model.wires.push(wire([-5, -3, 6], [5, -3, 6], 20)); o.ports.push(port('P3', 'w3c', [0, -3, 6])); })],
  ['mono-real-unq', false, null, ['real-ground', 'ground-port-real'], reshape(m2('A', 10, 15), o => { o.model.ground = { type: 2, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' }; o.opts = { unqualified: true }; })],
  // /4 adds ground-contact-unported: the loaded wire w3 stands on the ground, a contact without a port (contact-fixtures.js)
  ['mono-fixed', false, null, ['ground-contact-unported', 'fixed-load-pec', 'fixed-load-ground-port'], reshape(m2('A', 10, 15), o => { o.model.wires.push(wire([-3, 2, 0], [-3, 2, 5], 10)); o.model.loads = [fixedLoad(30, -40, 'w3c')]; })],
  ['fixed-in-gap', false, null, ['fixed-load-many-ports', 'fixed-load-in-port-gap', 'fixed-load-on-port-wire'], reshape(f3x('L', 'A', 14.175), o => { o.ports.push(port('P4', 'w4c', W4_CENTRE)); })],
  ['fixed-two', false, null, ['fixed-loads-2'], reshape(f3x('L', 'A', 14.175), o => { o.model.wires.push(wire([-3, 7, 0.5], [3, 7, 0.5], 12)); o.model.loads.push(fixedLoad(10, 25, 'w5c')); })],
  ['fixed-pec', false, null, ['fixed-load-pec'], reshape(f3x('L', 'A', 14.175), o => lift(o, 5, 'pec'))],
  ['fixed-five', false, null, ['fixed-load-many-ports'], reshape(p5('A', 14.175), o => { o.model.wires.push(wire([-4, -3, 1], [4, -3, 1], 16)); o.model.loads = [fixedLoad(30, -40, 'w6c')]; })],
  ['fixed-pos', false, null, ['fixed-load-position'], reshape(f3x('L', 'A', 14.175), o => { o.model.loads[0].pos = 'W4C'; })]
].map(([id, qualified, envelope, codes, input]) => ({ id, qualified, envelope, codes, input: input || (() => { const fx = byIdLocal(id) || F.byId(id); return Object.assign(asInput(fx), { opts: Object.assign({}, fx.opts || {}) }); }) }));
// F3U-A-14.175, F3L0-A-14.175 and F3P4-A-14.175 are the class 3 controls of F3L-A-14.175
const controlFx = id => { for (const c of F3_CONTROLS) for (const k of ['unloaded', 'zero', 'portSub']) if (c[k].id === id) return c[k]; return null; };
LABELS.forEach(l => { const fx = controlFx(l.id); if (fx) l.input = () => asInput(fx); });

/* ---------- refusal cases (E7, S1 semantics: named code and stage, no matrix before the stage) ---------- */
const inp = (fx, mutate) => { const o = { model: copy(fx.model), f: fx.f, ports: copy(fx.ports), states: copy(fx.states.filter(s => s.terms).slice(0, 2)), opts: {} }; mutate(o); return o; };
const REFUSALS = [
  // class 1: the ground contact is admitted on perfect ground only, at a single-segment contact, with the declared polarity
  ['mono-free', 'free-end', 'mesh', 1, o => { o.model.ground = Object.assign({}, F.GROUND.free); }],
  ['mono-real', 'unqualified-ground', 'admission', 1, o => { o.model.ground = { type: 2, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' }; }],
  ['mono-lifted', 'free-end', 'mesh', 1, o => { o.model.wires[0].z1 = 0.001; o.ports[0].point = [0, 0, 0.001]; }],
  ['mono-below', 'mesh-warning', 'mesh', 1, o => { o.model.wires[0].z1 = -0.5; o.ports[0].point = [0, 0, -0.5]; }],
  ['mono-radial', 'junction', 'mesh', 1, o => { o.model.wires.push(wire([0, 0, 0], [1, 0, 1], 4)); }],
  ['mono-top', 'free-end', 'mesh', 1, o => { o.ports[0] = port('P1', 'w1e', [0, 0, 5], [0, 0, 1]); }],
  ['mono-polarity', 'port-polarity', 'mesh', 1, o => { o.ports[0].dir = [0, 0, -1]; }],
  ['mono-point', 'port-point', 'mesh', 1, o => { o.ports[0].point = [0, 0, 0.25]; }],
  // class 2
  ['five-polarity', 'port-polarity', 'mesh', 2, o => { o.ports[2].dir = [1, 0, 0]; }],
  ['five-point', 'port-point', 'mesh', 2, o => { o.ports[3].point = [0, 8.5, 2.001]; }],
  ['five-duplicate', 'duplicate', 'admission', 2, o => { o.ports[4] = port('P5', 'w2c', [0, 2.5, 0.5]); }],
  ['five-remesh', 'remesh', 'mesh', 2, o => { o.model.wires[0].seg = 15; }],
  ['seven-ports', 'budget', 'admission', 2, o => { o.model.wires.push(wire([-4, -3, 1], [4, -3, 1], 16), wire([-4, -6, 1], [4, -6, 1], 16)); o.ports.push(port('P6', 'w6c', [0, -3, 1]), port('P7', 'w7c', [0, -6, 1])); o.states = [st('Z', o.ports.map(() => SHORT))]; }],
  // class 3: R + jX with R ≥ 0 only, no feed line, no source on the passive wire, the load on a wire
  ['fixed-negR', 'non-passive-termination', 'admission', 3, o => { o.model.loads[0].R = -30; }],
  ['fixed-nan', 'non-finite', 'admission', 3, o => { o.model.loads[0].X = NaN; }],
  ['fixed-type0', 'unsupported-load', 'admission', 3, o => { o.model.loads[0].type = 0; o.model.loads[0].L = 1; }],
  ['fixed-type3', 'unsupported-load', 'admission', 3, o => { o.model.loads[0].type = 3; o.model.loads[0].zf = [[14, 30, -40], [15, 30, -40]]; }],
  ['fixed-line', 'unsupported-network', 'admission', 3, o => { o.model.tls = [{ p1: 'w3c', p2: 'w4c', z0: 50, vf: 0.66, len: 2, rev: false, loss: 0, lossF: 0 }]; }],
  ['fixed-source', 'model-sources', 'admission', 3, o => { o.model.sources = [{ pos: 'w4c', phase: 0, mag: 1, ratio: 1 }]; }],
  ['fixed-free-end', 'fixed-load-unresolved', 'mesh', 3, o => { o.model.loads[0].pos = 'w4b'; }],
  ['fixed-offwire', 'fixed-load-unresolved', 'mesh', 3, o => { o.model.loads[0].pos = 'w9c'; }]
].map(([id, code, stage, cls, mutate]) => ({ id, codes: [code], stage, s2class: cls,
  input: () => inp(cls === 1 ? byIdLocal('M2-A-15') : cls === 2 ? byIdLocal('P5-A-14.175') : byIdLocal('F3L-A-14.175'), mutate) }));

/* ---------- real stock Chromium Calculate, two representative states per class ---------- */
const CHROMIUM = [['S2C1', 'M2-A-14.175', 'D1'], ['S2C2', 'M2-A-15', 'LOAD'], ['S2C3', 'P5-A-14.175', 'D1'], ['S2C4', 'P5-A-14.175', 'LOAD'],
  ['S2C5', 'F3L-A-14.175', 'D1'], ['S2C6', 'F3L-A-14.175', 'SHORTL']].map(([id, fixture, state]) => ({ id, fixture, state }));

/* ---------- D4: the S1 Chromium cases and what S1 recorded for them (archived S1 results/final/chromium-C*.json) ---------- */
const D4_S1 = Object.freeze({
  C1: { bitwise: true, dI: 0, dP: 0 }, C2: { bitwise: true, dI: 0, dP: 0 }, C3: { bitwise: true, dI: 0, dP: 0 },
  C4: { bitwise: false, dI: 2.6020852139652106e-18, dP: 1.734723475976807e-18 }, C5: { bitwise: false, dI: 5.485677294651096e-18, dP: 8.673617379884035e-19 },
  C6: { bitwise: true, dI: 0, dP: 0 }, C7: { bitwise: false, dI: 4.336808689942018e-19, dP: 0 }
});
// the bound of the diagnostic: fresh pages per case; the replay set (C4, C5, C7 and the identical C6); recording rounds
// per replay; distinct Math arguments recorded per round
const D4_BOUNDS = Object.freeze({ runsPerCase: 2, recordCases: 4, replayRounds: 4, maxArgs: 2000000, mathFns: ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh', 'exp', 'expm1', 'log', 'log1p', 'log2', 'log10', 'pow', 'hypot', 'sqrt', 'cbrt'] });

const all = () => PRIMARY.concat(CONTROLS, HOLDOUT);
const byId = id => all().find(fx => fx.id === id) || controlFx(id) || null;

module.exports = { EXPECTED_VERSION, SIGN_DIRS, MONO_BASE, MONO_H, monoWire, monoPort, W4_CENTRE, fixedLoad, PRIMARY, CONTROLS, F3_CONTROLS, HOLDOUT,
  LABEL_CODES, LABELS, REFUSALS, CHROMIUM, D4_S1, D4_BOUNDS, P5_SEGS, all, byId, copy };
