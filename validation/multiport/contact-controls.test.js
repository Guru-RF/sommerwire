// Multiport qualification /4: the S2-1 contact bound (contact-fixtures.js). Validation only; the stock glob
// validation/*.test.js does not pick it up, the folder replay does:
//   SW_REQUIRE_CHROMIUM=1 node --test validation/multiport/
// This file: the candidate version; calls with a ground-contact port and a further contact (unqualified,
// ground-contact-unported) and the S2-1 controls, each against the stock mesh the label is read from; an undeclared
// contact against the same contact declared as a shorted port (bitwise the same currents, a different label); wire order,
// wire direction and port order; the review's archived geometries; the refusal the bound must not mask; and the contact
// invariant over every label table, derived from the stock mesh and the port positions without the candidate's labels.
// A label says what the qualification evidence covers; it never changes a number.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('./fixtures.js');
const S2 = require('./s2-fixtures.js');
const Cmp = require('./compare.js');
const { recorder } = require('./s2-compare.js');
const ref = require('./reference.js');
const core = require('./core.js');
const LF = require('./label-fixtures.js');
const CF = require('./contact-fixtures.js');
const MM = ref.MM;
const G = F.GATES;
const LONG = { timeout: 600000 };

const solveOf = c => core.solve({ model: c.model, f: c.f, ports: c.ports, states: c.states, opts: Object.assign({ flux: false }, c.opts) });
const refusalOf = out => (out && out.refused ? out.refused.stage + '/' + out.refused.code + ': ' + out.refused.why : 'no answer');
const sorted = a => a.slice().sort();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const bitwise = (a, b) => a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
const labelOf = o => (o && o.ok ? { qualified: o.qualified, envelope: o.envelope, codes: o.unqualifiedCodes } : { refused: o && o.refused ? o.refused.stage + '/' + o.refused.code : 'none' });
// the label, exactly: qualified, envelope, the set of codes (no duplicate), one reason per code
const sameLabel = (out, want) => !!out && out.ok === true && out.qualified === want.qualified && out.envelope === want.envelope && Array.isArray(out.unqualifiedCodes) &&
  same(sorted(out.unqualifiedCodes), sorted(want.codes)) && new Set(out.unqualifiedCodes).size === out.unqualifiedCodes.length &&
  Array.isArray(out.unqualifiedWhy) && out.unqualifiedWhy.length === out.unqualifiedCodes.length;
function labelGate(rec, id, out, want) {
  if (!out || !out.ok) return rec.gate('L4', id, false, refusalOf(out), 'accepted');
  const ok = sameLabel(out, want) && out.states.every(s => s.qualified === (want.qualified && !s.terms.some(t => t.kind === 'open')));
  return rec.gate('L4', id, ok, { qualified: out.qualified, envelope: out.envelope, codes: out.unqualifiedCodes, why: out.unqualifiedWhy },
    { qualified: want.qualified, envelope: want.envelope, codes: want.codes }, 'the label');
}

// the stock mesh the label is read from, read again here from the unmodified engine: every node with the contact flag,
// its point, the wires at it, the wire ends on it (w<k>b: a wire's first node, w<k>e: its last), its segment count, and
// the declared port whose w<k>b / w<k>e node it is (a centre port w<k>c is never on a contact in an answered call)
const SPEC = /^w([1-9]\d*)([bce])$/;
function stockRead(c) {
  const mesh = MM.solvedMesh(F.stockModel(c, c.ports.map(() => F.SHORT)), c.f);
  const firstNode = mesh.wireSegs.map(l => (l.length ? mesh.segs[l[0]].n0 : -1)), lastNode = mesh.wireSegs.map(l => (l.length ? mesh.segs[l[l.length - 1]].n1 : -1));
  const nodeOf = p => { const m = SPEC.exec(p.at); if (!m) return -1; const w = +m[1] - 1; return m[2] === 'b' ? firstNode[w] : m[2] === 'e' ? lastNode[w] : -1; };
  const contact = [];
  mesh.nodes.forEach((nd, i) => {
    if (!nd.ground) return;
    const wires = [...new Set(nd.inc.map(e => mesh.segs[e.seg].wire))].sort((a, b) => a - b), ends = [];
    wires.forEach(w => { if (firstNode[w] === i) ends.push('w' + (w + 1) + 'b'); if (lastNode[w] === i) ends.push('w' + (w + 1) + 'e'); });
    const p = c.ports.find(q => nodeOf(q) === i);
    contact.push({ node: i, point: nd.p.slice(), wires, ends, segments: nd.inc.length, port: p ? p.id : null });
  });
  const isEnd = i => firstNode.includes(i) || lastNode.includes(i);
  return { mesh, contact, nodeOf, isEnd };
}
const describe = contact => sorted(contact.map(x => (x.ends.length ? x.ends.join('+') : '-') + '|' + x.segments + '|' + (x.port || '-')));
function contactGates(rec, id, c, out, wantContacts) {
  const s = stockRead(c);
  if (wantContacts) rec.gate('M4', id + ':contacts', same(describe(s.contact), sorted(wantContacts)), describe(s.contact), sorted(wantContacts),
    'the contacts of the stock mesh: wire ends (- inside a wire) | segments | declared port');
  if (!out || !out.ok) { rec.gate('M4', id + ':groundContact', false, refusalOf(out), 'accepted'); return s; }
  rec.gate('M4', id + ':groundContact', same(out.groundContact, s.contact), out.groundContact === undefined ? 'absent' : out.groundContact, s.contact,
    'the answer\'s groundContact = the stock mesh read here (node, point, wires, ends, segments, port)');
  return s;
}

// stock parity of a unit state: the candidate's port currents and half-segment currents are the fresh stock unit drive's,
// bit for bit (README: a unit state is one exact product); `first`: U1 only
function unitParity(rec, id, c, out, first) {
  c.ports.forEach((p, j) => {
    if (first && j > 0) return;
    const k = out.states.findIndex(s => s.id === 'U' + (j + 1)), terms = c.states[k].terms, rs = ref.solveState(c, terms), cs = out.states[k];
    const I = cs.I.every((z, q) => Object.is(z[0], rs.ports[q].I[0]) && Object.is(z[1], rs.ports[q].I[1]));
    const H = bitwise(Array.from(cs.halves.re), Array.from(rs.halves.re)) && bitwise(Array.from(cs.halves.im), Array.from(rs.halves.im));
    rec.gate('S4', id + ':U' + (j + 1), I && H, { ports: I, halves: H }, 'bitwise', 'the unit state against a fresh stock solve');
  });
}

test('/4 version: the S2-1 contact bound, with the S1 caps, limits, floors, engine and tap unchanged', () => {
  const rec = recorder('v4-version');
  rec.gate('V4', 'version', core.VERSION === CF.EXPECTED_VERSION, core.VERSION, CF.EXPECTED_VERSION, 'labels only; the numerics of /1');
  rec.gate('V4', 'caps', same(Object.assign({}, core.CAPS), Object.assign({}, F.FROZEN_CAPS)), core.CAPS, F.FROZEN_CAPS);
  rec.gate('V4', 'limits', Object.entries(F.FROZEN_LIMITS).every(([k, v]) => core.LIMITS[k] === v), core.LIMITS, F.FROZEN_LIMITS);
  rec.gate('V4', 'floors', same(Object.assign({}, core.FLOORS), Object.assign({}, G.floors)), core.FLOORS, G.floors);
  const pv = core.provenance();
  rec.gate('V4', 'engine', pv.engineSha256 === '0cdfae715828496bfc4bb35313fd0ccb2e2b6ff3e3f8f25f8bacb2784d65e75a' && pv.fourportSha256 === '2d90952d519353ffd525b3a220a1b4579a242c18f83ab0cf1f64071af9200969' && pv.anchors === 2,
    pv, 'engine.js 0cdfae71…, fourport.js 2d90952d…, two anchors');
  Cmp.write(rec.fixture, rec);
  assert.equal(Cmp.failures(rec).length, 0, Cmp.summary(rec));
});

test('a ground-contact port with a further contact: unqualified (ground-contact-unported), read from the stock mesh', LONG, () => {
  const rec = recorder('v4-unported');
  for (const lc of CF.UNPORTED) {
    const c = lc.input(), out = solveOf(c);
    labelGate(rec, lc.id, out, lc.want);
    const s = contactGates(rec, lc.id, c, out, lc.want.contacts);
    if (!out || !out.ok) continue;
    // the reason names every contact that is not a declared single-segment wire end: its wire ends, or its mesh node
    const k = out.unqualifiedCodes.indexOf(CF.CODE), why = k >= 0 ? out.unqualifiedWhy[k] : '';
    const loose = s.contact.filter(x => !(x.port !== null && x.segments === 1 && x.ends.length === 1)).map(x => (x.ends.length ? x.ends : ['mesh node ' + x.node]));
    const named = loose.every(names => names.every(n => new RegExp('(^|[^\\w])' + n + '(?![\\w])').test(why)));
    rec.gate('L4', lc.id + ':why', k >= 0 && loose.length > 0 && named, k >= 0 ? why : out.unqualifiedWhy, loose, 'the reason names every contact without a declared port');
    unitParity(rec, lc.id, c, out);
  }
  Cmp.write(rec.fixture, Object.assign(rec, { cases: CF.UNPORTED.map(l => ({ id: l.id, what: l.what })) }));
  assert.equal(Cmp.failures(rec).length, 0, Cmp.summary(rec));
});

test('S2-1 controls: one or two contacts, each the single-segment end of a wire with its own port, stay qualified', LONG, () => {
  const rec = recorder('v4-ported');
  for (const lc of CF.PORTED) {
    const c = lc.input(), out = solveOf(c);
    labelGate(rec, lc.id, out, lc.want);
    contactGates(rec, lc.id, c, out, lc.want.contacts);
  }
  Cmp.write(rec.fixture, Object.assign(rec, { cases: CF.PORTED.map(l => ({ id: l.id, what: l.what })) }));
  assert.equal(Cmp.failures(rec).length, 0, Cmp.summary(rec));
});

test('an undeclared contact against the same contact declared as a shorted port: bitwise the same currents, a different label', LONG, () => {
  const rec = recorder('v4-declared-short');
  const UNQ = { qualified: false, envelope: null, codes: [CF.CODE] };
  for (const k of CF.DECLARED) {
    const u = CF.byId(k.undeclared).input(), d = k.declared(), ou = solveOf(u), od = solveOf(d);
    if (!ou || !ou.ok || !od || !od.ok) { rec.gate('K4', k.id + ':currents', false, { undeclared: refusalOf(ou), declared: refusalOf(od) }, 'both accepted'); continue; }
    // U1 in both calls: P1 (the same physical port) at 1 V, every other declared port shorted
    const su = ou.states.find(s => s.id === 'U1'), sd = od.states.find(s => s.id === 'U1');
    const I = Object.is(su.I[0][0], sd.I[0][0]) && Object.is(su.I[0][1], sd.I[0][1]);
    const H = bitwise(Array.from(su.halves.re), Array.from(sd.halves.re)) && bitwise(Array.from(su.halves.im), Array.from(sd.halves.im));
    rec.gate('K4', k.id + ':currents', I && H, { port1: I, halves: H, N: [ou.N, od.N], ports: [u.ports.length, d.ports.length] }, 'bitwise',
      'U1: P1\'s current and every half-segment current, undeclared against declared');
    rec.gate('K4', k.id + ':labels', sameLabel(ou, UNQ) && sameLabel(od, k.want), { undeclared: labelOf(ou), declared: labelOf(od) }, { undeclared: UNQ, declared: k.want },
      'the same solve, two labels: the undeclared contact is not qualified by the declared one');
  }
  Cmp.write(rec.fixture, Object.assign(rec, { cases: CF.DECLARED.map(k => ({ id: k.id, what: k.what })) }));
  assert.equal(Cmp.failures(rec).length, 0, Cmp.summary(rec));
});

test('wire order, wire direction and port order: every variant of a family has the family\'s label', LONG, () => {
  const rec = recorder('v4-order');
  for (const fam of CF.FAMILIES) {
    const vs = CF.variants(fam), bad = [], seen = new Map();
    for (const v of vs) {
      const out = solveOf(v.input), key = JSON.stringify(labelOf(out));
      seen.set(key, (seen.get(key) || 0) + 1);
      if (!sameLabel(out, fam.want)) bad.push({ variant: v.key, label: labelOf(out) });
    }
    rec.gate('O4', fam.id, bad.length === 0 && vs.length === fam.count, { variants: vs.length, labels: [...seen].map(([l, n]) => ({ label: JSON.parse(l), n })), mismatches: bad.length, first: bad.slice(0, 5) },
      { variants: fam.count, label: fam.want }, 'every permutation of the wires, every wire direction and (two ports) both port orders');
  }
  Cmp.write(rec.fixture, Object.assign(rec, { cases: CF.FAMILIES.map(f => ({ id: f.id, base: f.base, variants: f.count })) }));
  assert.equal(Cmp.failures(rec).length, 0, Cmp.summary(rec));
});

test('the review\'s archived geometries: the /4 label, the stock contacts, stock parity, the archived Z11 or refusal', LONG, () => {
  const rec = recorder('v4-review');
  for (const r of CF.REVIEW) {
    const c = r.input(), out = solveOf(c);
    if (r.refused) {
      rec.gate('R4', r.id, !!out && !out.ok && out.refused.stage + '/' + out.refused.code === r.refused, out && !out.ok ? out.refused.stage + '/' + out.refused.code : labelOf(out), r.refused,
        'the archived refusal, kept');
      continue;
    }
    labelGate(rec, r.id, out, r.want);
    contactGates(rec, r.id, c, out, null);
    if (!out || !out.ok) continue;
    const [a, b] = out.Y[0][0], d = a * a + b * b, z = [a / d, -b / d].map(x => x.toPrecision(5)).join(',');
    rec.gate('H4', r.id, z === r.z11, { z11: z, was: r.was }, r.z11, 'the archived Z11 (5 significant digits): the reviewed geometry, reproduced');
    unitParity(rec, r.id, c, out, true);
  }
  Cmp.write(rec.fixture, Object.assign(rec, { cases: CF.REVIEW.map(r => ({ id: r.id, what: r.what, was: r.was, want: r.want || { refused: r.refused } })) }));
  assert.equal(Cmp.failures(rec).length, 0, Cmp.summary(rec));
});

test('the bound masks no refusal: the F1b wire with both ends declared is still refused as non-passive', LONG, () => {
  const rec = recorder('v4-refusals');
  const r = CF.BAND_BOTH, out = solveOf(r.input());
  const ok = !!out && !out.ok && out.refused.stage === r.stage && out.refused.code === r.code && !!out.refused.detail && out.refused.detail.min < 0;
  rec.gate('R4', r.id, ok, out && !out.ok ? { stage: out.refused.stage, code: out.refused.code, min: out.refused.detail && out.refused.detail.min } : labelOf(out),
    { stage: r.stage, code: r.code, min: '< 0' }, 'the passivity refusal, at the matrix stage');
  Cmp.write(rec.fixture, Object.assign(rec, { cases: [{ id: r.id, what: r.what }] }));
  assert.equal(Cmp.failures(rec).length, 0, Cmp.summary(rec));
});

// Q4: over every label table, the label's contact codes and S2-1 against the stock mesh and the declared port positions,
// read here without the candidate's groundContact or labels. C: the contact nodes; a port's node: the first node of wire k
// for w<k>b, the last for w<k>e; bounded: one segment, a wire end, a declared port on it. Conditions: (1) qualified with
// C ≠ ∅ ⇒ S2-1, 1 ≤ |C| ≤ 2, every contact bounded; (2) S2-1 ⇒ |C| ≥ 1; (3) ground-contact-centre ⇔ C ≠ ∅ and no port on
// C; (4) ground-contact-unported ⇔ a port on C and a contact not bounded.
test('the contact invariant over every label table, read from the stock mesh without the candidate\'s labels', LONG, () => {
  const rec = recorder('v4-invariant');
  const asCall = fx => ({ id: fx.id, f: fx.f, model: fx.model, ports: fx.ports, states: LF.states(fx.ports), opts: Object.assign({}, fx.opts || {}) });
  const tables = [
    ['s1', F.all().map(asCall)], ['s2', S2.all().map(asCall)], ['s2-labels', S2.LABELS.map(l => Object.assign(l.input(), { id: l.id }))],
    ['v3', [].concat(LF.CONTACT, LF.NO_CONTACT, LF.LOSSY, LF.JUNCTION).map(l => Object.assign(l.input(), { id: l.id }))],
    ['v4', [].concat(CF.UNPORTED, CF.PORTED).map(l => l.input()).concat(CF.DECLARED.filter(k => k.id !== 'k-two').map(k => k.declared()))],
    ['review', CF.REVIEW.filter(r => !r.refused).map(r => r.input())]
  ];
  const counts = {};
  for (const [t, calls] of tables) {
    counts[t] = 0;
    for (const c of calls) {
      const out = solveOf(c);
      if (!out || !out.ok) continue;
      counts[t]++;
      const s = stockRead(c), C = s.contact, onC = c.ports.filter(p => C.some(x => x.node === s.nodeOf(p))).length;
      const bounded = x => x.segments === 1 && s.isEnd(x.node) && x.port !== null;
      const codes = out.unqualifiedCodes, q = out.qualified, env = out.envelope;
      const c1 = !(q && C.length > 0) || (env === 'S2-1' && C.length >= 1 && C.length <= 2 && C.every(bounded));
      const c2 = env !== 'S2-1' || C.length >= 1;
      const c3 = codes.includes('ground-contact-centre') === (C.length > 0 && onC === 0);
      const c4 = codes.includes(CF.CODE) === (onC > 0 && C.some(x => !bounded(x)));
      rec.gate('Q4', t + ':' + c.id, c1 && c2 && c3 && c4, { contacts: C.length, portsOnContacts: onC, notBounded: C.filter(x => !bounded(x)).length, qualified: q, envelope: env, codes, conditions: [c1, c2, c3, c4] },
        'conditions 1–4 (PREREG-REVISION §3.7)', 'the label against the stock mesh and the declared port positions');
    }
  }
  rec.notes.push({ answeredRows: counts });
  Cmp.write(rec.fixture, rec);
  assert.equal(Cmp.failures(rec).length, 0, Cmp.summary(rec));
});
