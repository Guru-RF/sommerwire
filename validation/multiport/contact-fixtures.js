/* Multiport qualification /4: the S2-1 contact bound, shared by contact-controls.test.js, label-parity.test.js and
 * label-parity-browser.test.js. Validation only: nothing here is loaded by the app, the embed or the MCP server.
 *
 * The defect corrected by /4 (found by an independent review, inherited from S2): the S2-1 label counted the ports at
 * ground contacts, not the contacts. With one or two ground-contact ports declared, any other earthed geometry stayed
 * `qualified: true, envelope: 'S2-1'` unless another code applied: another earthed monopole, the far end of a wire led
 * back to the ground, or the nodes of a wire lying inside the engine's 1e-4 m contact tolerance along its length. The
 * S2-1 evidence (the M1 and M2 fixtures) is one or two contacts, each the single-segment end of a wire that carries its
 * own declared ground-contact port. /4 reads every contact from the checked stock mesh (engine.js buildMesh:
 * node.ground), with its segment count and the declared port on it, and labels a call that has a ground-contact port
 * unqualified, code ground-contact-unported, whenever any contact is not such a declared single-segment end. Declaring
 * the hidden contact as a shorted port solves bitwise the same (K4) and is labelled by the existing rules (S2-1 for two
 * contacts, ground-ports-3 beyond): an undeclared contact is not qualified by that equivalence.
 *
 * Gate ids of /4 (distinct from every S1, S2 and /3 id): V4 version, L4 label, M4 the stock-mesh contact facts, K4 the
 * declared-short pairs, O4 wire order, wire direction and port order, Q4 the contact invariant over every label table,
 * S4 stock parity, R4 refusals kept, H4 the archived review geometry reproduced (contact-controls.test.js); I4 the label
 * on the effective inputs (label-parity.test.js); CL4 the same in real Chromium (label-parity-browser.test.js). */
'use strict';
const F = require('./fixtures.js');
const S2 = require('./s2-fixtures.js');
const LF = require('./label-fixtures.js');
const { wire, model, port } = F;

const EXPECTED_VERSION = 'sw-multiport-candidate/5';   // /5 adds ground-ports-one-conductor (conductor-fixtures.js); every row here keeps its /4 label
const CODE = 'ground-contact-unported';
const copy = o => JSON.parse(JSON.stringify(o));
// one call over perfect ground at 15 MHz: the model, the ports, a unit state per port (U<k>) and a short-everything state (Z)
const call = (id, wires, ports) => ({ id, f: 15, model: model(id, 15, wires, 'pec'), ports, states: LF.states(ports), opts: {} });
const fromFixture = (id, fx) => ({ id, f: fx.f, model: copy(fx.model), ports: copy(fx.ports), states: LF.states(fx.ports), opts: Object.assign({}, fx.opts || {}) });
// the S2 class 1 monopoles (w1 at the origin, r 1 mm; w2 at (3, 4), r 2 mm) and two more earthed monopoles at (−3, 2) and
// (1, −4), r 1 mm; each 5 m and 10 segments, written bottom up, a ground-contact port at a wire's lower end (w<k>b)
const BASES = [[0, 0], [3, 4], [-3, 2], [1, -4]];
const monos = n => [S2.monoWire(0, 10), S2.monoWire(1, 10)].concat(BASES.slice(2, n).map(([x, y]) => wire([x, y, 0], [x, y, 5], 10)));
const gport = (id, k) => port(id, 'w' + (k + 1) + 'b', [BASES[k][0], BASES[k][1], 0], [0, 0, 1]);
// the F1b wire: from the ground to 9e-5 m up over 5 m, inside the contact tolerance along its whole length, 10 segments
// (its ports declare the point only: the wire is tilted by 1.8e-5 rad, so the direction is left to the mesh)
const BAND = [[0, 0, 0], [5, 0, 9e-5]];
const band = (rev = false) => (rev ? wire(BAND[1], BAND[0], 10) : wire(BAND[0], BAND[1], 10));
const INNER = Array(9).fill('-|2|-');

/* ---------- a ground-contact port with a further contact: unqualified, ground-contact-unported ----------
 * contacts: every node of the stock mesh with the contact flag, as `ends|segments|port`: the wire ends on it (w<k>b: a
 * wire's first node, w<k>e: its last; - for a node inside a wire), its segment count and the declared port on it (-: none) */
const UNPORTED = [
  ['u-two-one', 'the S2 class 1 geometry (M2-A-15) with one port, at w1b: the contact w2b carries no port (two contacts, one declared)',
    () => call('u-two-one', monos(2), [gport('P1', 0)]), ['w1b|1|P1', 'w2b|1|-']],
  ['u-two-one-w2', 'the same with the one port at w2b: the contact w1b carries no port',
    () => call('u-two-one-w2', monos(2), [gport('P1', 1)]), ['w1b|1|-', 'w2b|1|P1']],
  ['u-three-two', 'M2 with a third earthed monopole at (−3, 2), ports at w1b and w2b: a third contact behind two ports',
    () => call('u-three-two', monos(3), [gport('P1', 0), gport('P2', 1)]), ['w1b|1|P1', 'w2b|1|P2', 'w3b|1|-']],
  ['u-four-two', 'M2 with earthed monopoles at (−3, 2) and (1, −4), ports at w1b and w2b: third and fourth contacts behind two ports',
    () => call('u-four-two', monos(4), [gport('P1', 0), gport('P2', 1)]), ['w1b|1|P1', 'w2b|1|P2', 'w3b|1|-', 'w4b|1|-']],
  ['u-four-one', 'the same four monopoles with one port, at w1b: three contacts behind one port',
    () => call('u-four-one', monos(4), [gport('P1', 0)]), ['w1b|1|P1', 'w2b|1|-', 'w3b|1|-', 'w4b|1|-']],
  ['u-band', 'one wire from (0, 0, 0) to (5, 0, 9e-5) m, port at w1b: every node is a contact, nine of them inside the wire with two segments each, and w1e carries no port',
    () => call('u-band', [band()], [{ id: 'P1', at: 'w1b', point: [0, 0, 0] }]), INNER.concat(['w1b|1|P1', 'w1e|1|-'])],
  ['u-band-rev', 'the same wire written from (5, 0, 9e-5) to (0, 0, 0), port at w1e',
    () => call('u-band-rev', [band(true)], [{ id: 'P1', at: 'w1e', point: [0, 0, 0] }]), INNER.concat(['w1b|1|-', 'w1e|1|P1'])]
].map(([id, what, input, contacts]) => ({ id, what, input, want: { qualified: false, envelope: null, codes: [CODE], contacts } }));

/* ---------- the S2-1 controls: one or two contacts, each the single-segment end of a wire with its own port ---------- */
const PORTED = [
  ['p-M1', 'the S2 fixture M1-A-15: one monopole, its contact the one port', () => fromFixture('p-M1', S2.byId('M1-A-15')), ['w1b|1|P1']],
  ['p-M2', 'the S2 fixture M2-A-15: two monopoles, each contact its own port', () => fromFixture('p-M2', S2.byId('M2-A-15')), ['w1b|1|P1', 'w2b|1|P2']]
].map(([id, what, input, contacts]) => ({ id, what, input, want: { qualified: true, envelope: 'S2-1', codes: [], contacts } }));

/* ---------- an undeclared contact against the same contact declared as a shorted port ----------
 * the declared call's label is the existing rules': S2-1 for two contacts, ground-ports-3 (and many-ports-pec) beyond */
const DECLARED = [
  ['k-two', 'two contacts: one declared (u-two-one) against both declared (M2-A-15)', 'u-two-one', () => byId('p-M2').input(),
    { qualified: true, envelope: 'S2-1', codes: [] }],
  ['k-three', 'three contacts: two declared (u-three-two) against all three declared as shorted ports', 'u-three-two',
    () => call('k-three-all', monos(3), [0, 1, 2].map(k => gport('P' + (k + 1), k))), { qualified: false, envelope: null, codes: ['ground-ports-3'] }],
  ['k-four', 'four contacts: one declared (u-four-one) against all four declared', 'u-four-one',
    () => call('k-four-all', monos(4), [0, 1, 2, 3].map(k => gport('P' + (k + 1), k))), { qualified: false, envelope: null, codes: ['ground-ports-3', 'many-ports-pec'] }]
].map(([id, what, undeclared, declared, want]) => ({ id, what, undeclared, declared, want }));

/* ---------- wire order, wire direction and port order ----------
 * each family: its wires as [ground end, other end, segments, radius], the base wire of each port, and the label every
 * variant must have. Variants: every permutation of the wire list, every direction of every wire (a ground-contact port
 * at w<k>b where the ground end is the wire's start, else w<k>e; point declared, no dir), and with two ports both orders
 * of the ports array (ids kept). */
const asEnds = ws => ws.map(w => [[w.x1, w.y1, w.z1], [w.x2, w.y2, w.z2], w.seg, w.r]);
const UNQ = { qualified: false, envelope: null, codes: [CODE] };
const FAMILIES = [
  { id: 'o-M2', base: 'p-M2', wires: () => asEnds(monos(2)), ports: [0, 1], count: 16, want: { qualified: true, envelope: 'S2-1', codes: [] } },
  { id: 'o-two-one', base: 'u-two-one', wires: () => asEnds(monos(2)), ports: [0], count: 8, want: UNQ },
  { id: 'o-three-two', base: 'u-three-two', wires: () => asEnds(monos(3)), ports: [0, 1], count: 96, want: UNQ },
  { id: 'o-four-one', base: 'u-four-one', wires: () => asEnds(monos(4)), ports: [0], count: 384, want: UNQ },
  { id: 'o-band', base: 'u-band', wires: () => asEnds([band()]), ports: [0], count: 2, want: UNQ }
];
const perms = a => (a.length <= 1 ? [a] : a.flatMap((x, i) => perms(a.slice(0, i).concat(a.slice(i + 1))).map(p => [x].concat(p))));
function variants(fam) {
  const W = fam.wires(), n = W.length, out = [];
  for (const order of perms([...Array(n).keys()]))
    for (let mask = 0; mask < (1 << n); mask++)
      for (const flip of fam.ports.length > 1 ? [false, true] : [false]) {
        const down = i => ((mask >> i) & 1) === 1;
        const wires = order.map(i => { const [g, o, seg, r] = W[i]; return down(i) ? wire(o, g, seg, r) : wire(g, o, seg, r); });
        const ports = fam.ports.map((i, j) => ({ id: 'P' + (j + 1), at: 'w' + (order.indexOf(i) + 1) + (down(i) ? 'e' : 'b'), point: W[i][0].slice() }));
        out.push({ key: order.join('') + ':' + mask.toString(2).padStart(n, '0') + (flip ? ':ports-reversed' : ''), input: call(fam.id, wires, flip ? ports.reverse() : ports) });
      }
  return out;
}

/* ---------- the refusal the bound must not mask ---------- */
const BAND_BOTH = { id: 'r-band-both', what: 'the F1b wire with both ends declared as ports (P1 w1b, P2 w1e): a provably non-passive port network', stage: 'matrix', code: 'non-passive',
  input: () => call('r-band-both', [band()], [{ id: 'P1', at: 'w1b' }, { id: 'P2', at: 'w1e' }]) };

/* ---------- the review's archived geometries ----------
 * The 41 rows of the independent review's geometry probe (sw-s2-pr-review, probes/geometry-probe.js sha256 ce58269d…),
 * its CASES copied verbatim (call/model renamed rcall/rmodel), with the /3 label and the Z11 (5 significant digits) of
 * its archived log (logs/geometry-probe.log, cba3f65c…) as `was` and `z11`, and the /4 label as `want`. The review flagged
 * A1, A1r, A3b, A4, A5, A8, A9, A11 (qualified S2-1 with a contact that carries no port); /4 labels them
 * ground-contact-unported, and C1, C2, C5 (already unqualified) gain the same code. The rest keep their /3 label or
 * refusal. B1, B1b and B2 stay S1 by the inherited rules (README: S1 has no height bound; the contact flag belongs to the
 * merged mesh node); A6 and A7 stay S2-1 by the stock contact tolerance. */
const rmodel = (wires, type = 1, height = 0, extra = {}) => Object.assign({ name: 'p', freq: 15, wires, sources: [], loads: [], tls: [], boom: null, ins: null, seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 },
  ground: { type, height, eps: 13, sigma: 0.005, nf: 'sommerfeld' }, material: 0, z0: 50 }, extra);
const rcall = (m, ats, opts = {}, f = 15) => { const ports = ats.map((at, i) => ({ id: 'P' + (i + 1), at })); return { id: null, f, model: m, ports, states: LF.states(ports), opts }; };
const MONO = (x = 0, y = 0, up = true, n = 10) => (up ? wire([x, y, 0], [x, y, 5], n) : wire([x, y, 5], [x, y, 0], n));
const REVIEW = [
  // ---- A: a ground-contact port plus other earthed geometry (nG > 0, nC = 0) ----
  ['A0-mono', 'control: one monopole, port at its ground contact (S2-1 fixture class)', () => rcall(rmodel([MONO()]), ['w1b']),
    {'qualified':true,'envelope':'S2-1','codes':[]}, {'qualified':true,'envelope':'S2-1','codes':[]}, '39.233,21.138'],
  ['A1-extra-earthed', 'ground port on w1 + a separate unported earthed monopole w2', () => rcall(rmodel([MONO(), MONO(3, 4)]), ['w1b']),
    {'qualified':true,'envelope':'S2-1','codes':[]}, {'qualified':false,'envelope':null,'codes':['ground-contact-unported']}, '43.181,36.398'],
  ['A1r-extra-earthed-rev', 'same, w2 written top down', () => rcall(rmodel([MONO(), MONO(3, 4, false)]), ['w1b']),
    {'qualified':true,'envelope':'S2-1','codes':[]}, {'qualified':false,'envelope':null,'codes':['ground-contact-unported']}, '43.181,36.398'],
  ['A2-extra-lying', 'ground port on w1 + an unported wire lying in the ground plane (z = 0)', () => rcall(rmodel([MONO(), wire([2, -3, 0], [2, 3, 0], 10)]), ['w1b']),
    {'refused':'matrix/singular'}, {'refused':'matrix/singular'}, null],
  ['A2b-extra-lying-5e-5', 'ground port on w1 + an unported horizontal wire 5e-5 m up (inside the tolerance)', () => rcall(rmodel([MONO(), wire([2, -3, 5e-5], [2, 3, 5e-5], 10)]), ['w1b']),
    {'refused':'matrix/ill-conditioned'}, {'refused':'matrix/ill-conditioned'}, null],
  ['A3-port-on-lying', 'the port wire itself lies in the ground plane; port at its end w1b', () => rcall(rmodel([wire([0, 0, 0], [5, 0, 0], 10)]), ['w1b']),
    {'refused':'matrix/singular'}, {'refused':'matrix/singular'}, null],
  ['A3b-port-on-sloped-in-band', 'port wire sloped from z = 0 to z = 9e-5 over 5 m (all nodes inside the tolerance)', () => rcall(rmodel([wire([0, 0, 0], [5, 0, 9e-5], 10)]), ['w1b']),
    {'qualified':true,'envelope':'S2-1','codes':[]}, {'qualified':false,'envelope':null,'codes':['ground-contact-unported']}, '0.000022587,-0.00035146'],
  ['A4-loop-to-ground', 'ground port on w1b; inverted U: w1 up, w2 across, w3 down to the ground (unported second contact through junctions)', () => rcall(rmodel([MONO(), wire([0, 0, 5], [4, 0, 5], 8), wire([4, 0, 5], [4, 0, 0], 10)]), ['w1b']),
    {'qualified':true,'envelope':'S2-1','codes':[]}, {'qualified':false,'envelope':null,'codes':['ground-contact-unported']}, '819.54,557.46'],
  ['A5-both-ends', 'one wire with both ends on the ground (half loop as a bent pair), port at w1b only', () => rcall(rmodel([wire([0, 0, 0], [2, 0, 4], 10), wire([2, 0, 4], [4, 0, 0], 10)]), ['w1b']),
    {'qualified':true,'envelope':'S2-1','codes':[]}, {'qualified':false,'envelope':null,'codes':['ground-contact-unported']}, '80.316,-222.87'],
  ['A6-port-tol', 'port wire starts 5e-5 m above the ground (kind ground by tolerance)', () => rcall(rmodel([wire([0, 0, 5e-5], [0, 0, 5], 10)]), ['w1b']),
    {'qualified':true,'envelope':'S2-1','codes':[]}, {'qualified':true,'envelope':'S2-1','codes':[]}, '38.929,20.954'],
  ['A7-port-below', 'port wire starts 5e-5 m below the ground', () => rcall(rmodel([wire([0, 0, -5e-5], [0, 0, 5], 10)]), ['w1b']),
    {'qualified':true,'envelope':'S2-1','codes':[]}, {'qualified':true,'envelope':'S2-1','codes':[]}, '39.537,21.321'],
  ['A8-two-ports-plus-earthed', 'two ground ports + a third unported earthed monopole', () => rcall(rmodel([MONO(), MONO(3, 4), MONO(-3, 2)]), ['w1b', 'w2b']),
    {'qualified':true,'envelope':'S2-1','codes':[]}, {'qualified':false,'envelope':null,'codes':['ground-contact-unported']}, '20.812,45.884'],
  ['A9-port-e-reversed', 'reversed monopole, ground port at w1e, + unported earthed w2', () => rcall(rmodel([MONO(0, 0, false), MONO(3, 4)]), ['w1e']),
    {'qualified':true,'envelope':'S2-1','codes':[]}, {'qualified':false,'envelope':null,'codes':['ground-contact-unported']}, '43.181,36.398'],
  ['A10-top-hat-elevated', 'ground port + elevated passive dipole (no extra contact)', () => rcall(rmodel([MONO(), wire([-3, 3, 6], [3, 3, 6], 10)]), ['w1b']),
    {'qualified':true,'envelope':'S2-1','codes':[]}, {'qualified':true,'envelope':'S2-1','codes':[]}, '39.251,21.164'],
  ['A11-offset', 'ground height 1.5: port wire from z = -1.5, extra earthed wire from z = -1.5', () => rcall(rmodel([wire([0, 0, -1.5], [0, 0, 3.5], 10), wire([3, 4, -1.5], [3, 4, 3.5], 10)], 1, 1.5), ['w1b']),
    {'qualified':true,'envelope':'S2-1','codes':[]}, {'qualified':false,'envelope':null,'codes':['ground-contact-unported']}, '43.181,36.398'],
  // ---- B: centre ports only (nG = 0) ----
  ['B0-control', 'control: centre port on an earthed monopole (the /3 defect row)', () => rcall(rmodel([MONO()]), ['w1c']),
    {'qualified':false,'envelope':null,'codes':['ground-contact-centre']}, {'qualified':false,'envelope':null,'codes':['ground-contact-centre']}, '74.711,41.616'],
  ['B1-at-tol', 'wire starts exactly 1e-4 m above the ground (|z| < 1e-4 is false)', () => rcall(rmodel([wire([0, 0, 1e-4], [0, 0, 5], 10)]), ['w1c']),
    {'qualified':true,'envelope':'S1','codes':[]}, {'qualified':true,'envelope':'S1','codes':[]}, '24.118,-775.24'],
  ['B1b-just-out', 'wire starts 1.00001e-4 m above the ground', () => rcall(rmodel([wire([0, 0, 1.00001e-4], [0, 0, 5], 10)]), ['w1c']),
    {'qualified':true,'envelope':'S1','codes':[]}, {'qualified':true,'envelope':'S1','codes':[]}, '24.118,-775.24'],
  ['B1c-just-in', 'wire starts 0.99999e-4 m above the ground', () => rcall(rmodel([wire([0, 0, 0.99999e-4], [0, 0, 5], 10)]), ['w1c']),
    {'qualified':false,'envelope':null,'codes':['ground-contact-centre']}, {'qualified':false,'envelope':null,'codes':['ground-contact-centre']}, '74.788,41.578'],
  ['B2-merge-nonground-first', 'w1 ends at z = 1.04e-4 (not a contact, node made first); w2 starts at z = 9.6e-5 at the same x, y (inside the tolerance) and merges into that node (1e-5 grid); port at w2c', () => rcall(rmodel([wire([0, 0, 1.04e-4], [4, 0, 3], 10), wire([0, 0, 9.6e-5], [0, 0, 5], 10)]), ['w2c']),
    {'qualified':true,'envelope':'S1','codes':[]}, {'qualified':true,'envelope':'S1','codes':[]}, '16.488,-133.31'],
  ['B2r-merge-ground-first', 'the same two wires in the other order; port on the same physical wire (now w1c)', () => rcall(rmodel([wire([0, 0, 9.6e-5], [0, 0, 5], 10), wire([0, 0, 1.04e-4], [4, 0, 3], 10)]), ['w1c']),
    {'qualified':false,'envelope':null,'codes':['ground-contact-centre']}, {'qualified':false,'envelope':null,'codes':['ground-contact-centre']}, '280.12,-19.086'],
  ['B3-lying-centre', 'centre port on a wire lying in the ground plane', () => rcall(rmodel([wire([-2.5, 0, 0], [2.5, 0, 0], 10)]), ['w1c']),
    {'refused':'mesh/junction'}, {'refused':'mesh/junction'}, null],
  ['B4-lying-other', 'centre port on an elevated dipole; another wire lies in the ground plane', () => rcall(rmodel([wire([-5, 0, 5], [5, 0, 5], 14), wire([2, -3, 0], [2, 3, 0], 10)]), ['w1c']),
    {'refused':'matrix/singular'}, {'refused':'matrix/singular'}, null],
  ['B5-mid-contact', 'centre port on an elevated dipole; a V of two wires touches the ground at their junction only (contact at a junction, no free end)', () => rcall(rmodel([wire([-5, 0, 5], [5, 0, 5], 14), wire([1, 3, 3], [2, 3, 0], 6), wire([2, 3, 0], [3, 3, 3], 6)]), ['w1c']),
    {'qualified':false,'envelope':null,'codes':['ground-contact-centre']}, {'qualified':false,'envelope':null,'codes':['ground-contact-centre']}, '94.711,73.409'],
  ['B6-reversed-other', 'centre port on an elevated dipole; a separate earthed wire written top down', () => rcall(rmodel([wire([-5, 0, 5], [5, 0, 5], 14), MONO(3, 4, false)]), ['w1c']),
    {'qualified':false,'envelope':null,'codes':['ground-contact-centre']}, {'qualified':false,'envelope':null,'codes':['ground-contact-centre']}, '94.176,67.843'],
  ['B7-below-in-tol', 'centre port; the wire starts 9.9e-5 m below the ground', () => rcall(rmodel([wire([0, 0, -9.9e-5], [0, 0, 5], 10)]), ['w1c']),
    {'qualified':false,'envelope':null,'codes':['ground-contact-centre']}, {'qualified':false,'envelope':null,'codes':['ground-contact-centre']}, '74.638,41.651'],
  ['B8-offset-neg', 'ground height -2: a dipole at z = 2 comes to lie in the ground plane; centre port on another dipole at z = 7', () => rcall(rmodel([wire([-5, 0, 7], [5, 0, 7], 14), wire([-2, 3, 2], [2, 3, 2], 8)], 1, -2), ['w1c']),
    {'refused':'matrix/singular'}, {'refused':'matrix/singular'}, null],
  ['B9-free-space-z0', 'free space, a wire at z = 0 (no ground: no contact)', () => rcall(rmodel([wire([-5, 0, 0], [5, 0, 0], 14)], 0), ['w1c']),
    {'qualified':true,'envelope':'S1','codes':[]}, {'qualified':true,'envelope':'S1','codes':[]}, '77.960,42.005'],
  ['B10-height-string', 'ground height given as the string "0"', () => { const c = rcall(rmodel([MONO()]), ['w1c']); c.model.ground.height = '0'; return c; },
    {'refused':'admission/non-finite'}, {'refused':'admission/non-finite'}, null],
  ['B11-height-absent', 'ground height absent', () => { const c = rcall(rmodel([MONO()]), ['w1c']); delete c.model.ground.height; return c; },
    {'qualified':false,'envelope':null,'codes':['ground-contact-centre']}, {'qualified':false,'envelope':null,'codes':['ground-contact-centre']}, '74.711,41.616'],
  ['B12-type-true', 'ground.type true', () => { const c = rcall(rmodel([MONO()]), ['w1c']); c.model.ground.type = true; return c; },
    {'refused':'admission/bad-input'}, {'refused':'admission/bad-input'}, null],
  ['B13-ground-absent-z0', 'no ground field at all (free space by default)', () => { const c = rcall(rmodel([MONO()]), ['w1c']); delete c.model.ground; return c; },
    {'qualified':true,'envelope':'S1','codes':[]}, {'qualified':true,'envelope':'S1','codes':[]}, '13.102,-810.95'],
  ['B14-three-centre-contact', 'three centre ports, one earthed wire', () => rcall(rmodel([wire([-5, 0, 5], [5, 0, 5], 14), wire([-5, 3, 6], [5, 3, 6], 14), MONO(3, 8)]), ['w1c', 'w2c', 'w3c']),
    {'qualified':false,'envelope':null,'codes':['ground-contact-centre']}, {'qualified':false,'envelope':null,'codes':['ground-contact-centre']}, '32.836,93.285'],
  ['B15-auto-seg', 'auto segmentation (seg 0) on an earthed wire with a centre port', () => rcall(rmodel([wire([0, 0, 0], [0, 0, 5], 0)]), ['w1c']),
    {'refused':'mesh/remesh'}, {'refused':'mesh/remesh'}, null],
  ['B16-auto-seg-other', 'elevated dipole seg -1 with a centre port; separate earthed wire seg 0', () => rcall(rmodel([wire([-5, 0, 5], [5, 0, 5], -1), wire([3, 4, 0], [3, 4, 5], 0)]), ['w1c']),
    {'refused':'mesh/remesh'}, {'refused':'mesh/remesh'}, null],
  // ---- C: simultaneous conditions ----
  ['C1-mixed-plus-earthed', 'ground port + centre port + extra earthed wire', () => rcall(rmodel([MONO(), wire([-5, 3, 6], [5, 3, 6], 14), MONO(3, 8)]), ['w1b', 'w2c']),
    {'qualified':false,'envelope':null,'codes':['ground-centre-mixed']}, {'qualified':false,'envelope':null,'codes':['ground-centre-mixed','ground-contact-unported']}, '46.449,16.762'],
  ['C2-real-ground-port', 'real ground (unqualified opt) with a ground port + extra earthed', () => rcall(rmodel([MONO(), MONO(3, 4)], 2), ['w1b'], { unqualified: true }),
    {'qualified':false,'envelope':null,'codes':['real-ground','ground-port-real']}, {'qualified':false,'envelope':null,'codes':['real-ground','ground-port-real','ground-contact-unported']}, '43.181,36.398'],
  ['C3-real-centre-contact', 'real ground (unqualified opt), centre port, earthed wire', () => rcall(rmodel([MONO()], 2), ['w1c'], { unqualified: true }),
    {'qualified':false,'envelope':null,'codes':['real-ground','ground-contact-centre']}, {'qualified':false,'envelope':null,'codes':['real-ground','ground-contact-centre']}, '74.711,41.616'],
  ['C4-fixed-load-contact', 'PEC, centre port on a dipole, fixed load on an earthed passive wire', () => { const c = rcall(rmodel([wire([-5, 0, 5], [5, 0, 5], 14), MONO(3, 4)]), ['w1c']); c.model.loads = [{ pos: 'w2c', type: 1, R: 50, X: 0 }]; return c; },
    {'qualified':false,'envelope':null,'codes':['ground-contact-centre','fixed-load-pec']}, {'qualified':false,'envelope':null,'codes':['ground-contact-centre','fixed-load-pec']}, '94.874,69.709'],
  ['C5-fixed-load-at-contact', 'PEC, ground port on w1; fixed load at the contact of an unported earthed wire (w2b)', () => { const c = rcall(rmodel([MONO(), MONO(3, 4)]), ['w1b']); c.model.loads = [{ pos: 'w2b', type: 1, R: 50, X: 0 }]; return c; },
    {'qualified':false,'envelope':null,'codes':['fixed-load-pec','fixed-load-ground-port','fixed-load-position','fixed-load-junction']}, {'qualified':false,'envelope':null,'codes':['ground-contact-unported','fixed-load-pec','fixed-load-ground-port','fixed-load-position','fixed-load-junction']}, '38.770,28.720'],
  ['C6-four-centre-contact', 'PEC, four centre ports + earthed wire', () => rcall(rmodel([wire([-5, 0, 5], [5, 0, 5], 14), wire([-5, 3, 6], [5, 3, 6], 14), wire([-5, 6, 7], [5, 6, 7], 14), wire([-5, 9, 8], [5, 9, 8], 14), MONO(3, 12)]), ['w1c', 'w2c', 'w3c', 'w4c']),
    {'qualified':false,'envelope':null,'codes':['ground-contact-centre','many-ports-pec']}, {'qualified':false,'envelope':null,'codes':['ground-contact-centre','many-ports-pec']}, '32.562,93.127'],
].map(([id, what, input, was, want, z11]) => ({ id: 'rv-' + id, what, input: () => Object.assign(input(), { id: 'rv-' + id }), was,
  want: want.refused ? null : want, refused: want.refused || null, z11 }));

// the cases the parity tests carry through the page, the share codec, .maa and the MCP server, and through real Chromium
const PARITY = ['u-three-two', 'u-band'];
const BROWSER = ['u-three-two', 'u-band'];
const byId = id => UNPORTED.concat(PORTED).find(c => c.id === id) || null;

module.exports = { EXPECTED_VERSION, CODE, UNPORTED, PORTED, DECLARED, FAMILIES, variants, BAND_BOTH, REVIEW, PARITY, BROWSER, byId };
