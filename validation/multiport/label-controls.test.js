// Multiport qualification /3: the label controls (label-fixtures.js). Validation only; the stock glob
// validation/*.test.js does not pick it up, the folder replay does:
//   SW_REQUIRE_CHROMIUM=1 node --test validation/multiport/
// This file: the candidate version; the ground-contact correction (a wire-centre port with a wire touching the ground is
// labelled unqualified, ground-contact-centre) against the stock mesh it is read from; the no-contact controls; the two
// codes S2 implemented without a row (lossy, fixed-load-junction), each with the stock facts it rests on and stock
// parity of its answer. A label says what the qualification evidence covers; it never changes a number.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('./fixtures.js');
const Cmp = require('./compare.js');
const { recorder } = require('./s2-compare.js');
const ref = require('./reference.js');
const core = require('./core.js');
const LF = require('./label-fixtures.js');
const MM = ref.MM;
const G = F.GATES;
const LONG = { timeout: 600000 };
const TOL = 1e-4;   // engine.js GROUND_CONTACT_TOL, the contact predicate the label reads (checked below, not assumed)

const solveOf = c => core.solve({ model: c.model, f: c.f, ports: c.ports, states: c.states, opts: Object.assign({ flux: false }, c.opts) });
const refusalOf = out => (out && out.refused ? out.refused.stage + '/' + out.refused.code + ': ' + out.refused.why : 'no answer');
const sorted = a => a.slice().sort();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const bitwise = (a, b) => a.length === b.length && a.every((x, i) => Object.is(x, b[i]));

// the label, exactly: qualified, envelope, the set of codes (no duplicate), one reason per code
function labelGate(rec, id, out, want) {
  if (!out || !out.ok) return rec.gate('L3', id, false, refusalOf(out), 'accepted');
  const codes = Array.isArray(out.unqualifiedCodes) ? out.unqualifiedCodes : null;
  const ok = out.qualified === want.qualified && out.envelope === want.envelope && !!codes && codes.length === want.codes.length &&
    want.codes.every(k => codes.includes(k)) && new Set(codes).size === codes.length && Array.isArray(out.unqualifiedWhy) && out.unqualifiedWhy.length === codes.length &&
    out.states.every(s => s.qualified === (want.qualified && !s.terms.some(t => t.kind === 'open')));
  return rec.gate('L3', id, ok, { qualified: out.qualified, envelope: out.envelope, codes, why: out.unqualifiedWhy }, { qualified: want.qualified, envelope: want.envelope, codes: want.codes }, 'the label');
}

// the stock mesh the label is read from, read again here from the unmodified engine: every node with the contact flag,
// its point, the wires at it and the wire ends on it (w<k>b: a wire's first node, w<k>e: its last); /4: its segment
// count and the declared port whose w<k>b / w<k>e node it is (none here but on the S2-1 rows)
const SPEC = /^w([1-9]\d*)([bce])$/;
function stockContact(c) {
  const mesh = MM.solvedMesh(F.stockModel(c, c.ports.map(() => F.SHORT)), c.f);
  const firstNode = mesh.wireSegs.map(l => (l.length ? mesh.segs[l[0]].n0 : -1)), lastNode = mesh.wireSegs.map(l => (l.length ? mesh.segs[l[l.length - 1]].n1 : -1));
  const nodeOf = p => { const m = SPEC.exec(p.at); if (!m) return -1; const w = +m[1] - 1; return m[2] === 'b' ? firstNode[w] : m[2] === 'e' ? lastNode[w] : -1; };
  const contact = [];
  mesh.nodes.forEach((nd, i) => {
    if (!nd.ground) return;
    const wires = [...new Set(nd.inc.map(e => mesh.segs[e.seg].wire))].sort((a, b) => a - b);
    const ends = [];
    wires.forEach(w => { if (firstNode[w] === i) ends.push('w' + (w + 1) + 'b'); if (lastNode[w] === i) ends.push('w' + (w + 1) + 'e'); });
    const p = c.ports.find(q => nodeOf(q) === i);
    contact.push({ node: i, point: nd.p.slice(), wires, ends, segments: nd.inc.length, port: p ? p.id : null });
  });
  const hasGround = ((c.model.ground || {}).type | 0) > 0;
  // the predicate, checked on every node: the flag is exactly |z| < 1e-4 m on the mesh coordinates (the height offset
  // included) whenever there is a ground, and never set in free space
  const predicate = mesh.nodes.every(nd => nd.ground === (hasGround && Math.abs(nd.p[2]) < TOL));
  return { mesh, contact, predicate };
}
function contactGate(rec, c, out, want) {
  const s = stockContact(c);
  rec.gate('M3', c.id + ':predicate', s.predicate, s.predicate, true, 'engine node.ground = (ground present and |z + H| < 1e-4 m) on every node');
  const ends = sorted(s.contact.flatMap(x => x.ends));
  rec.gate('M3', c.id + ':ends', same(ends, sorted(want.ends)), ends, sorted(want.ends), 'the wire ends the stock mesh puts on the ground');
  if (!out || !out.ok) return rec.gate('M3', c.id + ':answer', false, refusalOf(out), 'accepted');
  rec.gate('M3', c.id + ':groundContact', same(out.groundContact, s.contact), out.groundContact === undefined ? 'absent' : out.groundContact, s.contact,
    'the answer\'s groundContact = the stock mesh read here (node, point, wires, ends; /4: segments, port)');
  return s;
}

test('/3 version: the label correction, with the S1 caps, limits, floors, engine and tap unchanged', () => {
  const rec = recorder('v3-version');
  rec.gate('V3', 'version', core.VERSION === LF.EXPECTED_VERSION, core.VERSION, LF.EXPECTED_VERSION, 'labels only; the numerics of /1');
  rec.gate('V3', 'caps', same(Object.assign({}, core.CAPS), Object.assign({}, F.FROZEN_CAPS)), core.CAPS, F.FROZEN_CAPS);
  rec.gate('V3', 'limits', Object.entries(F.FROZEN_LIMITS).every(([k, v]) => core.LIMITS[k] === v), core.LIMITS, F.FROZEN_LIMITS);
  rec.gate('V3', 'floors', same(Object.assign({}, core.FLOORS), Object.assign({}, G.floors)), core.FLOORS, G.floors);
  const pv = core.provenance();
  rec.gate('V3', 'engine', pv.engineSha256 === '0cdfae715828496bfc4bb35313fd0ccb2e2b6ff3e3f8f25f8bacb2784d65e75a' && pv.fourportSha256 === '2d90952d519353ffd525b3a220a1b4579a242c18f83ab0cf1f64071af9200969' && pv.anchors === 2,
    pv, 'engine.js 0cdfae71…, fourport.js 2d90952d…, two anchors');
  Cmp.write(rec.fixture, rec);
  assert.equal(Cmp.failures(rec).length, 0, Cmp.summary(rec));
});

test('ground contact with wire-centre ports: unqualified (ground-contact-centre), read from the stock mesh, either wire orientation', LONG, () => {
  const rec = recorder('v3-ground-contact');
  const facts = {};
  for (const lc of LF.CONTACT) {
    const c = lc.input(), out = solveOf(c);
    labelGate(rec, lc.id, out, lc.want);
    facts[lc.id] = contactGate(rec, c, out, lc.want);
    if (out && out.ok) rec.gate('L3', lc.id + ':why', out.unqualifiedCodes.indexOf(LF.CODE) >= 0 && lc.want.ends.every(e => out.unqualifiedWhy[out.unqualifiedCodes.indexOf(LF.CODE)].includes(e)),
      out.unqualifiedWhy, 'the reason names every contact', 'the reason names the wire ends on the ground');
  }
  // orientation: the same monopole written both ways; the contact is its first node one way and its last node the other,
  // and the label is the same
  const fw = facts['gc-forward'], rv = facts['gc-reversed'];
  const fwMesh = fw.mesh, rvMesh = rv.mesh;
  const fwFirst = fwMesh.segs[fwMesh.wireSegs[0][0]].n0, rvLast = rvMesh.segs[rvMesh.wireSegs[0][rvMesh.wireSegs[0].length - 1]].n1;
  rec.gate('O3', 'contact-node', fw.contact.length === 1 && rv.contact.length === 1 && fw.contact[0].node === fwFirst && rv.contact[0].node === rvLast && fwFirst !== rvLast,
    { forward: fw.contact, reversed: rv.contact, fwFirst, rvLast }, 'forward: the first node of w1; reversed: its last node', 'orientation is exercised, not assumed');
  Cmp.write(rec.fixture, Object.assign(rec, { cases: LF.CONTACT.map(l => ({ id: l.id, what: l.what })) }));
  assert.equal(Cmp.failures(rec).length, 0, Cmp.summary(rec));
});

test('no contact code: nothing on the ground, or a ground-contact port present (the S2 partition)', LONG, () => {
  const rec = recorder('v3-no-contact');
  for (const lc of LF.NO_CONTACT) {
    const c = lc.input(), out = solveOf(c);
    labelGate(rec, lc.id, out, lc.want);
    contactGate(rec, c, out, lc.want);
  }
  Cmp.write(rec.fixture, Object.assign(rec, { cases: LF.NO_CONTACT.map(l => ({ id: l.id, what: l.what })) }));
  assert.equal(Cmp.failures(rec).length, 0, Cmp.summary(rec));
});

// stock parity of a unit state: the candidate's port currents and half-segment currents are the fresh stock unit drive's,
// bit for bit (README: a unit state is one exact product)
function unitParity(rec, id, c, out) {
  c.ports.forEach((p, j) => {
    const k = out.states.findIndex(s => s.id === 'U' + (j + 1)), terms = c.states[k].terms, rs = ref.solveState(c, terms), cs = out.states[k];
    const I = cs.I.every((z, q) => Object.is(z[0], rs.ports[q].I[0]) && Object.is(z[1], rs.ports[q].I[1]));
    const H = bitwise(Array.from(cs.halves.re), Array.from(rs.halves.re)) && bitwise(Array.from(cs.halves.im), Array.from(rs.halves.im));
    rec.gate('S3', id + ':U' + (j + 1), I && H, { ports: I, halves: H }, 'bitwise', 'the unit state against a fresh stock solve');
  });
}

test('lossy: a finite-conductivity wire is answered only with opts.unqualified and labelled lossy; refused without it', LONG, () => {
  const rec = recorder('v3-lossy');
  for (const lc of LF.LOSSY) {
    const c = lc.input(), out = solveOf(c);
    labelGate(rec, lc.id, out, lc.want);
    contactGate(rec, c, out, lc.want);
    if (out && out.ok) unitParity(rec, lc.id, c, out);
  }
  const r = LF.LOSSY_REFUSED, out = core.solve(r.input());
  rec.gate('R3', r.id, !!out && !out.ok && out.refused.stage === r.stage && out.refused.code === r.code && out.counters.meshes === 0,
    out && !out.ok ? out.refused : 'accepted', { stage: r.stage, code: r.code }, 'the S1 admission refusal, before any mesh');
  Cmp.write(rec.fixture, Object.assign(rec, { cases: LF.LOSSY.map(l => ({ id: l.id, what: l.what })).concat([{ id: r.id, what: r.what }]) }));
  assert.equal(Cmp.failures(rec).length, 0, Cmp.summary(rec));
});

test('fixed-load-junction: the S2-3 load where another wire meets its node, the stock stamp, and stock parity', LONG, () => {
  const rec = recorder('v3-fixed-load-junction');
  const D1 = [F.drv(1, 0), F.drv(0.6, 75), F.drv(0.35, -140)];
  for (const lc of LF.JUNCTION) {
    const c = lc.input();
    c.states = c.states.concat([F.st('D1', D1)]);
    const out = solveOf(c);
    labelGate(rec, lc.id, out, lc.want);
    contactGate(rec, c, out, lc.want);
    if (!out || !out.ok) continue;
    // the stamp: the stock load at w4c (index 0), on a half of w4 whose node is the junction of w4 and w5
    const rs = ref.solveState(c, c.states[0].terms), mesh = MM.solvedMesh(F.stockModel(c, c.states[0].terms), c.f);
    const fl = out.fixedLoads[0], st = rs.fixed[0], seg = mesh.segs[fl.half >> 1], node = mesh.nodes[fl.half % 2 ? seg.n1 : seg.n0];
    const wiresAt = new Set(node.inc.map(e => mesh.segs[e.seg].wire));
    const ok = out.fixedLoads.length === 1 && fl.half === st.half && fl.R === st.R && fl.X === st.X && fl.on === true && fl.port === null &&
      seg.wire === 3 && node.inc.length === lc.incident && wiresAt.size === 2 && wiresAt.has(3) && wiresAt.has(4) && !node.ground;
    rec.gate('J3', lc.id + ':stamp', ok, { half: fl.half, stock: st, wire: seg.wire, incident: node.inc.length, wires: [...wiresAt] },
      { wire: 3, incident: lc.incident, wires: [3, 4] }, 'the stock stamp of load 1 at w4c, at the junction node');
    unitParity(rec, lc.id, c, out);
    // a drive state: port currents and works against the fresh stock solve (S1 G2 thresholds), the fixed-load work included
    const k = c.states.findIndex(s => s.id === 'D1'), r2 = ref.solveState(c, D1), cs = out.states[k];
    const Ir = r2.ports.map(p => p.I), pk = Cmp.peak(Ir), dI = Cmp.maxDiff(cs.I, Ir), limI = G.absI + G.relDrive * pk;
    const dW = Math.max(Math.abs(cs.work.source - r2.Pin), Math.abs(cs.work.fixed[0] - r2.fixedWork[0])), limW = G.absW + G.relDrive * r2.apparent;
    rec.gate('S3', lc.id + ':D1', dI <= limI && dW <= limW, { dI, dW }, { limI, limW }, 'G2 against a fresh stock solve, the fixed-load work included');
  }
  Cmp.write(rec.fixture, Object.assign(rec, { cases: LF.JUNCTION.map(l => ({ id: l.id, what: l.what })) }));
  assert.equal(Cmp.failures(rec).length, 0, Cmp.summary(rec));
});
