/* Multiport qualification /5: two ground-contact ports on one conductor, shared by conductor-controls.test.js and the
 * label parity tests. Validation only: nothing here is loaded by the app, the embed or the MCP server.
 *
 * The defect corrected by /5 (N1, found in the publication review, inherited from S2 /2, /3 and /4): a wire inside the
 * engine's 1e-4 m contact tolerance, with one segment and BOTH of its ends declared as ground-contact ports, has exactly
 * two contacts, each the single-segment end of a wire with its own declared port. /4's contact bound passes it, so the
 * call was labelled `qualified: true, envelope: 'S2-1'` whenever its two-port network passed the passivity check. The
 * S2-1 evidence (M1, M2) puts each ground-contact port on a conductor of its own (one monopole each): no qualified
 * fixture has two ground-contact ports on one conductor. /5 reads the conductors from the checked stock mesh (its nodes
 * joined by its segments; the ground plane joins nothing) and each port's conductor from the port's own mesh node, never
 * from the port's name or from the order or direction the wires are written in, and labels the call unqualified, code
 * ground-ports-one-conductor, when one conductor carries two or more ground-contact ports. The two ends of one wire (N1)
 * are the smallest case; the same conductor written as two or three wires (N1's wire with its middle raised 0.9 mm
 * above the tolerance band, a half loop, an inverted U), labelled S2-1 by /2, /3 and /4 as well, is the same case.
 * Labels only: the numbers, the refusals and every other label stay as in /4.
 *
 * Gate ids of /5 (distinct from every S1, S2, /3 and /4 id): V5 version, L5 label, M5 the conductors of the stock mesh,
 * O5 wire order, wire direction, port order and port ids, S5 stock parity, H5 the numbers before /5 reproduced, R5 the
 * refusals kept, Q5 the conductor invariant over every label table (conductor-controls.test.js); I5 the label on the
 * effective inputs (label-parity.test.js); CL5 the label on what Chromium solves (label-parity-browser.test.js). */
'use strict';
const F = require('./fixtures.js');
const LF = require('./label-fixtures.js');
const CF = require('./contact-fixtures.js');
const { wire } = F;

const EXPECTED_VERSION = 'sw-multiport-candidate/5';
const CODE = 'ground-ports-one-conductor';
// the N1 model, as the publication review's reproduction wrote it (perfect ground at height 0; the soil fields are unused)
const nmodel = (id, f, wires) => ({ name: id, freq: f, wires, sources: [], loads: [], tls: [], boom: null, ins: null, seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 },
  ground: { type: 1, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' }, material: 0, z0: 50 });
const call = (id, f, wires, ports) => ({ id, f, model: nmodel(id, f, wires), ports, states: LF.states(ports), opts: {} });
const same = (p, q) => p[0] === q[0] && p[1] === q[1] && p[2] === q[2];
// a port position named from the geometry: the wire (1-based, in the order given) and its end at the physical point pt
function atPoint(wires, pt, offset = 0) {
  for (let j = 0; j < wires.length; j++) {
    const w = wires[j];
    if (same([w.x1, w.y1, w.z1], pt)) return 'w' + (j + 1 + offset) + 'b';
    if (same([w.x2, w.y2, w.z2], pt)) return 'w' + (j + 1 + offset) + 'e';
  }
  return null;
}

/* ---------- one conductor with a ground-contact port at each of two feet ----------
 * wires: [a, b, segments] each, r 1 mm, written a → b; feet: the physical points of P1 and P2. `before`: the numbers of
 * the call before /5, 5 significant digits: Z11, κ₁ of the unit factorization and the smallest eigenvalue of
 * (Y + Yᴴ)/2 (n1a–n1c: the publication review's reproduction, identical under /2, /3 and /4; the others: exact /4
 * before any /5 edit; both kept with the lane records outside the repository). `conductors`: the stock mesh's
 * conductors with two or more ground-contact ports, as `ports|wires` (wires 1-based). */
const ROWS = [
  ['n1a', 'N1a: a 5 m wire 1e-5 m above perfect ground at 50 MHz, one segment, ports P1 at w1b and P2 at w1e', 50,
    [[[0, 0, 1e-5], [5, 0, 1e-5], 1]], { z11: '1.0986e-8,0.014471', cond1A: '1.1705', min: '0.000047758' }, ['P1+P2|w1']],
  ['n1b', 'N1b: a 5 m wire crossing the ground plane, from 5e-5 m below to 5e-5 m above, at 15 MHz, one segment, both ends ported', 15,
    [[[0, 0, -5e-5], [5, 0, 5e-5], 1]], { z11: '2.8230e-8,0.16960', cond1A: '2.6189', min: '5.6659e-8' }, ['P1+P2|w1']],
  ['n1c', 'N1c: a 5 m wire 9e-5 m below the ground plane (inside the tolerance) at 30 MHz, one segment, both ends ported', 30,
    [[[0, 0, -9e-5], [5, 0, -9e-5], 1]], { z11: '9.2562e-8,0.56070', cond1A: '1.6799', min: '1.7859e-7' }, ['P1+P2|w1']],
  ['n1a-split', 'N1a\'s conductor written as two wires, its middle raised to 1e-3 m (0.9 mm above the tolerance band), one segment each, a port at each foot', 50,
    [[[0, 0, 1e-5], [2.5, 0, 1e-3], 1], [[2.5, 0, 1e-3], [5, 0, 1e-5], 1]], { z11: '0.0000075334,-8.5828', cond1A: '16.724', min: '4.6680e-8' }, ['P1+P2|w1+w2']],
  ['half-loop', 'a half loop of two wires, 4 m high and 4 m wide (the review\'s A5 bent pair), a port at each foot, 15 MHz', 15,
    [[[0, 0, 0], [2, 0, 4], 10], [[2, 0, 4], [4, 0, 0], 10]], { z11: '80.316,-222.87', cond1A: '551.51', min: '0.000029731' }, ['P1+P2|w1+w2']],
  ['inv-u', 'an inverted U of three wires, 3 m high and 3 m wide, a port at each foot, 15 MHz', 15,
    [[[0, 0, 0], [0, 0, 3], 6], [[0, 0, 3], [3, 0, 3], 6], [[3, 0, 3], [3, 0, 0], 6]], { z11: '77.117,-201.78', cond1A: '492.81', min: '0.000041863' }, ['P1+P2|w1+w2+w3']]
].map(([id, what, f, wires, before, conductors]) => {
  const feet = [wires[0][0], wires[wires.length - 1][1]];
  const input = () => { const ws = wires.map(([a, b, n]) => wire(a, b, n)); return call(id, f, ws, [{ id: 'P1', at: atPoint(ws, feet[0]) }, { id: 'P2', at: atPoint(ws, feet[1]) }]); };
  return { id, what, f, wires, feet, before, input, count: wires.length === 1 ? 24 : wires.length === 2 ? 32 : 192,
    want: { qualified: false, envelope: null, codes: [CODE], conductors } };
});
const N1 = ROWS.filter(r => /^n1[abc]$/.test(r.id));

/* ---------- wire order, wire direction, port order and port ids ----------
 * per row: every order of its wires and every direction of each; one wire (N1): alone, or with an elevated passive
 * dipole (no contact) after it or before it (the N1 wire then w2); the ports array in either order; P1 at the first
 * foot and P2 at the second, or swapped. The port positions are named from the geometry for each spelling. */
const DIP = () => wire([-1, 3, 6], [1, 3, 6], 10);
const perms = k => (k === 1 ? [[0]] : k === 2 ? [[0, 1], [1, 0]] : [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]);
function variants(row) {
  const k = row.wires.length, out = [];
  for (const perm of perms(k)) for (let mask = 0; mask < (1 << k); mask++) for (const ctx of (k === 1 ? ['alone', 'first', 'second'] : ['alone'])) for (const flip of [false, true]) for (const swap of [false, true]) {
    const ws = perm.map(i => { const [a, b, n] = row.wires[i]; return mask & (1 << i) ? wire(b, a, n) : wire(a, b, n); });
    const wires = ctx === 'alone' ? ws : ctx === 'first' ? ws.concat([DIP()]) : [DIP()].concat(ws), off = ctx === 'second' ? 1 : 0;
    const atA = atPoint(ws, row.feet[0], off), atB = atPoint(ws, row.feet[1], off);
    let ports = swap ? [{ id: 'P1', at: atB }, { id: 'P2', at: atA }] : [{ id: 'P1', at: atA }, { id: 'P2', at: atB }];
    if (flip) ports = ports.slice().reverse();
    const key = 'order=' + perm.join('') + ':reversed=' + perm.filter(i => mask & (1 << i)).join('') + ':' + ctx + (flip ? ':ports-reversed' : '') + (swap ? ':ids-swapped' : '');
    out.push({ key, input: call(row.id, row.f, wires, ports) });
  }
  return out;
}

/* ---------- controls: the S2-1 evidence, the prior F1 rows, and conductors, not wires ---------- */
const UNQ4 = { qualified: false, envelope: null, codes: ['ground-contact-unported'] }, S21 = { qualified: true, envelope: 'S2-1', codes: [] };
const CONTROLS = [
  ['c-M1', 'the S2 fixture M1-A-15 (p-M1): one monopole, its contact the one port', () => CF.byId('p-M1').input(), S21],
  ['c-M2', 'the S2 fixture M2-A-15 (p-M2): two monopoles, each contact its own port', () => CF.byId('p-M2').input(), S21],
  ['c-F1a', 'the review\'s F1a (u-three-two): a third earthed monopole behind two ports', () => CF.byId('u-three-two').input(), UNQ4],
  ['c-F1b', 'the review\'s F1b (u-band): the band wire with its one port at w1b', () => CF.byId('u-band').input(), UNQ4],
  ['c-half-loop-one', 'the half loop with one port, at w1b (the review\'s A5): one ground-contact port on the conductor, the other foot unported', () => {
    const ws = ROWS.find(r => r.id === 'half-loop').input().model.wires;
    return call('c-half-loop-one', 15, ws, [{ id: 'P1', at: 'w1b' }]);
  }, UNQ4],
  ['c-tophat-pair', 'two conductors, each with its own ground-contact port: a monopole with a 2 m top wire (two wires, one conductor) and a plain monopole, 15 MHz',
    () => call('c-tophat-pair', 15, [wire([0, 0, 0], [0, 0, 5], 10), wire([0, 0, 5], [2, 0, 5], 4), wire([3, 4, 0], [3, 4, 5], 10, 0.002)], [{ id: 'P1', at: 'w1b' }, { id: 'P2', at: 'w3b' }]), S21]
].map(([id, what, input, want]) => ({ id, what, input: () => Object.assign(input(), { id }), want }));
// the /4 S2-1 order family (16 variants of M2): every one stays S2-1 without the /5 code
const M2_FAMILY = CF.FAMILIES.find(f => f.id === 'o-M2');

/* ---------- the refusals the label must not mask ----------
 * `min`: the smallest eigenvalue of (Y + Yᴴ)/2 at the refusal (5 significant digits), as exact /4 gave it (r-n1d-seg2:
 * the reproduction's two-segment control; r-band-both: contact-fixtures.js) */
const REFUSALS = [
  { id: 'r-n1d-seg2', what: 'the N1a wire with two segments, both ends ported: its middle node is a contact with two segments; a provably non-passive port network',
    stage: 'matrix', code: 'non-passive', min: '-1.6161', input: () => call('r-n1d-seg2', 50, [wire([0, 0, 1e-5], [5, 0, 1e-5], 2)], [{ id: 'P1', at: 'w1b' }, { id: 'P2', at: 'w1e' }]) },
  { id: 'r-band-both', what: 'the F1b wire with both ends declared as ports (P1 w1b, P2 w1e): a provably non-passive port network (contact-fixtures.js BAND_BOTH)',
    stage: 'matrix', code: 'non-passive', min: '-169.55', input: () => CF.BAND_BOTH.input() }
];

// the label on the effective inputs (I5) and in Chromium (CL5): one wire, and the same conductor as two wires
const PARITY = ['n1a', 'n1a-split'];
const BROWSER = ['n1a', 'n1a-split'];
const byId = id => ROWS.find(r => r.id === id) || null;

module.exports = { EXPECTED_VERSION, CODE, ROWS, N1, variants, CONTROLS, M2_FAMILY, REFUSALS, PARITY, BROWSER, byId };
