/* Multiport qualification /3: the label cases of the ground-contact correction and of the two S2 codes that had no row
 * (lossy, fixed-load-junction), shared by label-controls.test.js, label-parity.test.js and
 * label-parity-browser.test.js. Validation only: nothing here is loaded by the app, the embed or the MCP server.
 *
 * The defect corrected by /3: S2 labelled a wire-centre port `qualified: true, envelope: 'S1'` whenever no port sat at a
 * ground contact, even when a wire of the model touched the ground. The S1 ground fixtures are 5–6.5 m above perfect
 * ground and no S1 or S2 fixture combines a wire touching the ground with a centre port, so that label claimed evidence
 * that does not exist. /3 reads the contact from the checked stock mesh (engine.js buildMesh: node.ground, the node within
 * 1e-4 m of the ground after the height offset, whichever end of the wire it is) and labels the call unqualified with
 * the code ground-contact-centre.
 *
 * Gate ids of /3 (distinct from every S1 and S2 id): V3 version, L3 label, M3 the stock-mesh contact facts, O3 wire
 * orientation, S3 stock parity, J3 the fixed-load stamp at a junction, R3 the lossy refusal (label-controls.test.js);
 * I3 the label on the effective inputs (label-parity.test.js); CL3 the same in real Chromium (label-parity-browser;
 * not C3, which is an S1 Chromium case id).
 *
 * /4 (contact-fixtures.js) keeps every row here and adds the S2-1 contact bound; its groundContact entries also carry
 * each contact's segment count and declared port, which the stock read of label-controls.test.js derives too. */
'use strict';
const F = require('./fixtures.js');
const S2 = require('./s2-fixtures.js');
const { wire, model, port, drv, SHORT, st } = F;

const EXPECTED_VERSION = 'sw-multiport-candidate/5';   // /4: the /3 labels plus the S2-1 contact bound (contact-fixtures.js); /5: plus
                                                       // ground-ports-one-conductor (conductor-fixtures.js)
const CODE = 'ground-contact-centre';
const copy = o => JSON.parse(JSON.stringify(o));
const REAL = Object.freeze({ type: 2, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' });

// one call: the model, the frequency, the ports, and a unit state per port (U<k>) plus a short-everything state (Z)
const states = ports => ports.map((_, j) => st('U' + (j + 1), ports.map((__, k) => (k === j ? drv(1, 0) : SHORT)))).concat([st('Z', ports.map(() => SHORT))]);
const call = (id, f, wires, medium, ports, extra = {}) => Object.assign({ id, f, model: model(id, f, wires, medium), ports, states: states(ports), opts: {} }, extra);
// the S2 class 1 monopole w1 (origin, r 1 mm, 5 m, mesh A: 10 segments), bottom up or top down
const MONO = (up = true) => S2.monoWire(0, 10, up);
const fromS2Row = id => { const lc = S2.LABELS.find(l => l.id === id); const o = lc.input(); return { id: 'row-' + id, f: o.f, model: o.model, ports: o.ports, states: states(o.ports), opts: o.opts || {} }; };
const fromFixture = (fx, mutate) => { const o = { id: fx.id, f: fx.f, model: copy(fx.model), ports: copy(fx.ports), states: states(fx.ports), opts: Object.assign({}, fx.opts || {}) }; if (mutate) mutate(o); return o; };

/* ---------- ground contact with wire-centre ports only: labelled unqualified, ground-contact-centre ----------
 * want: the label, and the wire ends the engine marks as in contact (w<k>b: the wire's first node, w<k>e: its last). */
const CONTACT = [
  ['gc-row', 'the S2 label row mono-centre-port: two earthed monopoles, one centre port on w1', () => fromS2Row('mono-centre-port'),
    { codes: [CODE], ends: ['w1b', 'w2b'] }],
  ['gc-forward', 'one monopole written bottom up, port at its centre', () => call('gc-forward', 15, [MONO(true)], 'pec', [port('P1', 'w1c', [0, 0, 2.5], [0, 0, 1])]),
    { codes: [CODE], ends: ['w1b'] }],
  ['gc-reversed', 'the same monopole written top down: the contact is the wire\'s last node, the port direction is reversed',
    () => call('gc-reversed', 15, [MONO(false)], 'pec', [port('P1', 'w1c', [0, 0, 2.5], [0, 0, -1])]), { codes: [CODE], ends: ['w1e'] }],
  ['gc-offset', 'ground height 1.5 m, the wire from z = −1.5 m: in contact only after the height offset',
    () => { const o = call('gc-offset', 15, [wire([0, 0, -1.5], [0, 0, 3.5], 10)], 'pec', [port('P1', 'w1c', [0, 0, 2.5], [0, 0, 1])]); o.model.ground.height = 1.5; return o; },
    { codes: [CODE], ends: ['w1b'] }],
  ['gc-tolerance', 'the wire starts 5e-5 m above the ground: inside the engine\'s 1e-4 m contact tolerance',
    () => call('gc-tolerance', 15, [wire([0, 0, 5e-5], [0, 0, 5], 10)], 'pec', [port('P1', 'w1c', undefined, [0, 0, 1])]), { codes: [CODE], ends: ['w1b'] }],
  ['gc-inverted-l', 'an inverted L: the port is at the centre of the top wire, which is clear of the ground; the vertical touches it',
    () => call('gc-inverted-l', 15, [MONO(true), wire([0, 0, 5], [6, 0, 5], 12)], 'pec', [port('P1', 'w2c', [3, 0, 5], [1, 0, 0])]), { codes: [CODE], ends: ['w1b'] }],
  ['gc-separate', 'the S1 dipole F1P-A-14.175, 5 m above perfect ground, with a separate earthed monopole that carries no port',
    () => fromFixture(F.byId('F1P-A-14.175'), o => { o.id = 'gc-separate'; o.model.wires.push(wire([3, 4, 0], [3, 4, 5], 10)); }), { codes: [CODE], ends: ['w2b'] }],
  ['gc-two-centre', 'the two S2 monopoles, each with a port at its centre',
    () => call('gc-two-centre', 15, [S2.monoWire(0, 10), S2.monoWire(1, 10)], 'pec', [port('P1', 'w1c', [0, 0, 2.5], [0, 0, 1]), port('P2', 'w2c', [3, 4, 2.5], [0, 0, 1])]),
    { codes: [CODE], ends: ['w1b', 'w2b'] }],
  ['gc-real', 'the forward monopole over real ground (opts.unqualified): real-ground and the contact code',
    () => { const o = call('gc-real', 15, [MONO(true)], 'pec', [port('P1', 'w1c', [0, 0, 2.5], [0, 0, 1])], { opts: { unqualified: true } }); o.model.ground = Object.assign({}, REAL); return o; },
    { codes: ['real-ground', CODE], ends: ['w1b'] }]
].map(([id, what, input, want]) => ({ id, what, input, want: Object.assign({ qualified: false, envelope: null }, want) }));

/* ---------- no contact code: nothing touches the ground, or a ground-contact port is present ---------- */
const NO_CONTACT = [
  ['nc-lifted', 'the forward monopole with ground height 0.5 m: its lowest node is 0.5 m up (no contact)',
    () => { const o = call('nc-lifted', 15, [MONO(true)], 'pec', [port('P1', 'w1c', [0, 0, 3], [0, 0, 1])]); o.model.ground.height = 0.5; return o; },
    { qualified: true, envelope: 'S1', codes: [], ends: [] }],
  ['nc-gap', 'the wire starts 2e-4 m above the ground: outside the 1e-4 m contact tolerance, so no contact code, and the other rules give S1. This pins the label rule only: S1 has no height bound and no evidence near the ground (its ground fixtures are 5–6.5 m up), an inherited limit (README)',
    () => call('nc-gap', 15, [wire([0, 0, 2e-4], [0, 0, 5], 10)], 'pec', [port('P1', 'w1c', undefined, [0, 0, 1])]), { qualified: true, envelope: 'S1', codes: [], ends: [] }],
  ['nc-free', 'the forward monopole in free space', () => call('nc-free', 15, [MONO(true)], 'free', [port('P1', 'w1c', [0, 0, 2.5], [0, 0, 1])]),
    { qualified: true, envelope: 'S1', codes: [], ends: [] }],
  ['nc-F1P', 'the S1 fixture F1P-A-14.175 (a dipole 5 m above perfect ground)', () => fromFixture(F.byId('F1P-A-14.175')), { qualified: true, envelope: 'S1', codes: [], ends: [] }],
  ['nc-M2', 'the S2 class 1 fixture M2-A-15: ports at the ground contacts (S2-1), contacts present, no contact code',
    () => fromFixture(S2.byId('M2-A-15')), { qualified: true, envelope: 'S2-1', codes: [], ends: ['w1b', 'w2b'] }],
  ['nc-mixed', 'the S2 label row mono-mixed: a ground-contact port with a centre port is ground-centre-mixed only',
    () => fromS2Row('mono-mixed'), { qualified: false, envelope: null, codes: ['ground-centre-mixed'], ends: ['w1b', 'w2b'] }]
].map(([id, what, input, want]) => ({ id, what, input, want }));

/* ---------- the two S2 codes without a row ---------- */
// lossy: a finite-conductivity material, admitted only with opts.unqualified (without it: refused at admission)
const LOSSY = [
  ['lossy-copper', 'F1-A-14.175 in copper (material 1)', () => fromFixture(F.byId('F1-A-14.175'), o => { o.id = 'lossy-copper'; o.model.material = 1; o.opts = { unqualified: true }; })],
  ['lossy-steel', 'F2-A-14.175 in galvanised steel (material 4, µr 100)', () => fromFixture(F.byId('F2-A-14.175'), o => { o.id = 'lossy-steel'; o.model.material = 4; o.opts = { unqualified: true }; })]
].map(([id, what, input]) => ({ id, what, input, want: { qualified: false, envelope: null, codes: ['lossy'], ends: [] } }));
const LOSSY_REFUSED = { id: 'lossy-copper-no-flag', what: 'lossy-copper without opts.unqualified', stage: 'admission', code: 'unsupported-model',
  input: () => { const o = LOSSY[0].input(); o.opts = {}; return o; } };
// fixed-load-junction: the S2 class 3 fixture with a fifth, passive wire meeting w4 at its centre, where the fixed load is
const F3L = () => S2.byId('F3L-A-14.175');
const JUNCTION = [
  ['flj-tee', 'F3L-A-14.175 with a passive wire from the load node up 2 m (w5, 4 segments): three segments meet at the load',
    () => fromFixture(F3L(), o => { o.id = 'flj-tee'; o.model.wires.push(wire(S2.W4_CENTRE, [0.5, -2.25, 2.25], 4)); }), 3],
  ['flj-cross', 'F3L-A-14.175 with a passive wire crossing w4 at the load node (w5, 8 segments): four segments meet there',
    () => fromFixture(F3L(), o => { o.id = 'flj-cross'; o.model.wires.push(wire([0.5, -2.25, -1.75], [0.5, -2.25, 2.25], 8)); }), 4]
].map(([id, what, input, incident]) => ({ id, what, input, incident, want: { qualified: false, envelope: null, codes: ['fixed-load-junction'], ends: [] } }));

// the cases the parity tests carry through the page, the share codec, .maa and the MCP server
const PARITY = ['gc-forward', 'gc-reversed', 'gc-inverted-l'];
const BROWSER = ['gc-forward', 'gc-reversed', 'gc-inverted-l'];
const byId = id => CONTACT.concat(NO_CONTACT, LOSSY, JUNCTION).find(c => c.id === id) || null;

module.exports = { EXPECTED_VERSION, CODE, CONTACT, NO_CONTACT, LOSSY, LOSSY_REFUSED, JUNCTION, PARITY, BROWSER, byId, states, copy };
