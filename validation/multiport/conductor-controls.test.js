// Multiport qualification /5: two ground-contact ports on one conductor (conductor-fixtures.js). Validation only; the
// stock glob validation/*.test.js does not pick it up, the folder replay does:
//   SW_REQUIRE_CHROMIUM=1 node --test validation/multiport/
// This file: the candidate version; N1 (two ground-contact ports at the two ends of one wire) and the same conductor
// written as two or three wires, each unqualified (ground-ports-one-conductor) against the conductors of the stock mesh
// the label is read from, with stock parity and the numbers before /5; wire order, wire direction, port order and port
// ids; the controls (M1, M2 and the /4 M2 order family stay S2-1, the prior F1 rows and a half loop with one port keep
// ground-contact-unported only, two conductors of which one has two wires stay S2-1); the refusals kept; and the
// conductor invariant over every label table, derived from the stock mesh without the candidate's labels: each port's
// node from the engine's own port resolution (MM.locate), each conductor walked along the nodes' own segment lists.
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
const CO = require('./conductor-fixtures.js');
const MM = ref.MM;
const G = F.GATES;
const LONG = { timeout: 900000 };

const solveOf = c => core.solve({ model: c.model, f: c.f, ports: c.ports, states: c.states, opts: Object.assign({ flux: false }, c.opts) });
const refusalOf = out => (out && out.refused ? out.refused.stage + '/' + out.refused.code + ': ' + out.refused.why : 'no answer');
const sorted = a => a.slice().sort();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const bitwise = (a, b) => a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
const p5 = x => x.toPrecision(5);
const labelOf = o => (o && o.ok ? { qualified: o.qualified, envelope: o.envelope, codes: o.unqualifiedCodes } : { refused: o && o.refused ? o.refused.stage + '/' + o.refused.code : 'none' });
// the label, exactly: qualified, envelope, the set of codes (no duplicate), one reason per code; every state follows it
const sameLabel = (out, want) => !!out && out.ok === true && out.qualified === want.qualified && out.envelope === want.envelope && Array.isArray(out.unqualifiedCodes) &&
  same(sorted(out.unqualifiedCodes), sorted(want.codes)) && new Set(out.unqualifiedCodes).size === out.unqualifiedCodes.length &&
  Array.isArray(out.unqualifiedWhy) && out.unqualifiedWhy.length === out.unqualifiedCodes.length &&
  out.states.every(s => s.qualified === (want.qualified && !s.terms.some(t => t.kind === 'open')));
function labelGate(rec, id, out, want) {
  if (!out || !out.ok) return rec.gate('L5', id, false, refusalOf(out), 'accepted');
  return rec.gate('L5', id, sameLabel(out, want), { qualified: out.qualified, envelope: out.envelope, codes: out.unqualifiedCodes, why: out.unqualifiedWhy },
    { qualified: want.qualified, envelope: want.envelope, codes: want.codes }, 'the label');
}

// the stock mesh of the call, read here from the unmodified engine: each declared port's node as the engine itself
// resolves it (MM.locate: the port's segment and gap half), whether that node is a ground contact and its segment count;
// each such ground-contact port's conductor, walked from its node along the nodes' own segment lists (the ground plane
// joins nothing); and every conductor that carries two or more of them, with its ports and its wires. Nothing here reads
// a wire, an end or a conductor from a port's name.
function stockConductors(c) {
  const mesh = MM.solvedMesh(F.stockModel(c, c.ports.map(() => F.SHORT)), c.f);
  const at = c.ports.map(p => {
    const loc = MM.locate(mesh, p.at);
    if (!loc) return null;
    const s = mesh.segs[loc.seg], node = loc.half % 2 ? s.n1 : s.n0, nd = mesh.nodes[node];
    return { id: p.id, node, ground: !!nd.ground, segments: nd.inc.length };
  });
  const comp = new Array(mesh.nodes.length).fill(-1), wiresOf = [];
  const walk = (start, k) => {
    const stack = [start], wires = new Set();
    comp[start] = k;
    while (stack.length) {
      const i = stack.pop();
      for (const e of mesh.nodes[i].inc) {
        const s = mesh.segs[e.seg], j = s.n0 === i ? s.n1 : s.n0;
        wires.add(s.wire);
        if (comp[j] < 0) { comp[j] = k; stack.push(j); }
      }
    }
    return [...wires].sort((a, b) => a - b);
  };
  at.forEach(q => { if (q && q.ground && comp[q.node] < 0) { const k = wiresOf.length; wiresOf.push(walk(q.node, k)); } });
  const shared = [];
  wiresOf.forEach((wires, k) => {
    const ports = at.filter(q => q && q.ground && comp[q.node] === k).map(q => q.id);
    if (ports.length > 1) shared.push({ ports: sorted(ports), wires });
  });
  return { mesh, at, shared };
}
const describe = s => sorted(s.shared.map(x => x.ports.join('+') + '|' + x.wires.map(w => 'w' + (w + 1)).join('+')));
// the reason of the code names every port and every wire (w<k>) of every conductor that carries two ground-contact ports
const token = (text, n) => new RegExp('(^|[^\\w])' + n + '(?![\\w])').test(text);
const named = (why, shared) => shared.every(x => x.ports.every(p => token(why, p)) && x.wires.every(w => token(why, 'w' + (w + 1))));

// stock parity of every unit state: the candidate's port currents and half-segment currents are the fresh stock unit
// drive's, bit for bit (README: a unit state is one exact product)
function unitParity(rec, id, c, out) {
  c.ports.forEach((p, j) => {
    const k = out.states.findIndex(s => s.id === 'U' + (j + 1)), terms = c.states[k].terms, rs = ref.solveState(c, terms), cs = out.states[k];
    const I = cs.I.every((z, q) => Object.is(z[0], rs.ports[q].I[0]) && Object.is(z[1], rs.ports[q].I[1]));
    const H = bitwise(Array.from(cs.halves.re), Array.from(rs.halves.re)) && bitwise(Array.from(cs.halves.im), Array.from(rs.halves.im));
    rec.gate('S5', id + ':U' + (j + 1), I && H, { ports: I, halves: H }, 'bitwise', 'the unit state against a fresh stock solve');
  });
}

test('/5 version: the one-conductor label, with the S1 caps, limits, floors, engine and tap unchanged', () => {
  const rec = recorder('v5-version');
  rec.gate('V5', 'version', core.VERSION === CO.EXPECTED_VERSION, core.VERSION, CO.EXPECTED_VERSION, 'labels only; the numerics of /1');
  rec.gate('V5', 'caps', same(Object.assign({}, core.CAPS), Object.assign({}, F.FROZEN_CAPS)), core.CAPS, F.FROZEN_CAPS);
  rec.gate('V5', 'limits', Object.entries(F.FROZEN_LIMITS).every(([k, v]) => core.LIMITS[k] === v), core.LIMITS, F.FROZEN_LIMITS);
  rec.gate('V5', 'floors', same(Object.assign({}, core.FLOORS), Object.assign({}, G.floors)), core.FLOORS, G.floors);
  const pv = core.provenance();
  rec.gate('V5', 'engine', pv.engineSha256 === '0cdfae715828496bfc4bb35313fd0ccb2e2b6ff3e3f8f25f8bacb2784d65e75a' && pv.fourportSha256 === '2d90952d519353ffd525b3a220a1b4579a242c18f83ab0cf1f64071af9200969' && pv.anchors === 2,
    pv, 'engine.js 0cdfae71…, fourport.js 2d90952d…, two anchors');
  Cmp.write(rec.fixture, rec);
  assert.equal(Cmp.failures(rec).length, 0, Cmp.summary(rec));
});

test('N1 and the same conductor as two or three wires: unqualified (ground-ports-one-conductor), numbers unchanged', LONG, () => {
  const rec = recorder('v5-one-conductor');
  for (const row of CO.ROWS) {
    const c = row.input(), out = solveOf(c), s = stockConductors(c);
    labelGate(rec, row.id, out, row.want);
    rec.gate('M5', row.id + ':conductors', same(describe(s), sorted(row.want.conductors)) && s.at.every(q => q && q.ground && q.segments === 1),
      { conductors: describe(s), ports: s.at }, sorted(row.want.conductors), 'the stock mesh: ports|wires of each conductor with two ground-contact ports; each port node a contact with one segment');
    if (!out || !out.ok) continue;
    const k = out.unqualifiedCodes.indexOf(CO.CODE), why = k >= 0 ? out.unqualifiedWhy[k] : '';
    rec.gate('L5', row.id + ':why', k >= 0 && s.shared.length > 0 && named(why, s.shared), k >= 0 ? why : out.unqualifiedWhy, describe(s), 'the reason names the ports and the wires of the conductor');
    const [a, b] = out.Y[0][0], d = a * a + b * b;
    const got = { z11: [a / d, -b / d].map(p5).join(','), cond1A: p5(out.diag.cond1A), min: p5(out.diag.passivity.min) };
    rec.gate('H5', row.id, same(got, row.before), got, row.before, 'the numbers before /5 (5 significant digits): Z11, κ₁, the smallest eigenvalue of (Y + Yᴴ)/2');
    unitParity(rec, row.id, c, out);
  }
  Cmp.write(rec.fixture, Object.assign(rec, { cases: CO.ROWS.map(r => ({ id: r.id, what: r.what, f: r.f, wires: r.wires, before: r.before })) }));
  assert.equal(Cmp.failures(rec).length, 0, Cmp.summary(rec));
});

test('wire order, wire direction, port order and port ids: every spelling is ground-ports-one-conductor; every M2 spelling stays S2-1', LONG, () => {
  const rec = recorder('v5-order');
  for (const row of CO.ROWS) {
    const vs = CO.variants(row), bad = [], seen = new Map();
    for (const v of vs) {
      const out = solveOf(v.input), key = JSON.stringify(labelOf(out)), s = stockConductors(v.input);
      seen.set(key, (seen.get(key) || 0) + 1);
      const k = out && out.ok ? out.unqualifiedCodes.indexOf(CO.CODE) : -1;
      if (!sameLabel(out, row.want) || s.shared.length !== 1 || k < 0 || !named(out.unqualifiedWhy[k], s.shared)) bad.push({ variant: v.key, label: labelOf(out), conductors: describe(s) });
    }
    rec.gate('O5', row.id, bad.length === 0 && vs.length === row.count, { variants: vs.length, labels: [...seen].map(([l, n]) => ({ label: JSON.parse(l), n })), mismatches: bad.length, first: bad.slice(0, 5) },
      { variants: row.count, label: row.want }, 'every order and direction of the wires (one wire: alone or with an elevated dipole before or after it), both port orders, both id assignments');
  }
  const fam = CO.M2_FAMILY, vs = CF.variants(fam), bad = [];
  for (const v of vs) { const out = solveOf(v.input); if (!sameLabel(out, fam.want) || (out.unqualifiedCodes || []).includes(CO.CODE)) bad.push({ variant: v.key, label: labelOf(out) }); }
  rec.gate('O5', fam.id, bad.length === 0 && vs.length === fam.count, { variants: vs.length, mismatches: bad.length, first: bad.slice(0, 5) }, { variants: fam.count, label: fam.want },
    'the /4 S2-1 order family: two monopoles, each with its own port, in every order and direction');
  Cmp.write(rec.fixture, Object.assign(rec, { cases: CO.ROWS.map(r => ({ id: r.id, variants: r.count })).concat([{ id: fam.id, base: fam.base, variants: fam.count }]) }));
  assert.equal(Cmp.failures(rec).length, 0, Cmp.summary(rec));
});

test('controls: M1 and M2 stay S2-1, F1 and a one-port half loop keep ground-contact-unported only, two conductors stay S2-1', LONG, () => {
  const rec = recorder('v5-controls');
  for (const ctl of CO.CONTROLS) {
    const c = ctl.input(), out = solveOf(c), s = stockConductors(c);
    labelGate(rec, ctl.id, out, ctl.want);
    rec.gate('M5', ctl.id + ':conductors', s.shared.length === 0, { conductors: describe(s) }, [], 'no conductor of the stock mesh carries two ground-contact ports');
    if (!out || !out.ok) continue;
    unitParity(rec, ctl.id, c, out);
  }
  Cmp.write(rec.fixture, Object.assign(rec, { cases: CO.CONTROLS.map(r => ({ id: r.id, what: r.what, want: r.want })) }));
  assert.equal(Cmp.failures(rec).length, 0, Cmp.summary(rec));
});

test('the label masks no refusal: the two-segment N1 wire and the F1b band wire with both ends declared stay non-passive', LONG, () => {
  const rec = recorder('v5-refusals');
  for (const r of CO.REFUSALS) {
    const out = solveOf(r.input()), d = out && !out.ok && out.refused.detail ? out.refused.detail : null;
    const ok = !!out && !out.ok && out.refused.stage === r.stage && out.refused.code === r.code && !!d && d.min < 0 && p5(d.min) === r.min;
    rec.gate('R5', r.id, ok, out && !out.ok ? { stage: out.refused.stage, code: out.refused.code, min: d && d.min, eig: d && d.eig } : labelOf(out),
      { stage: r.stage, code: r.code, min: r.min }, 'the passivity refusal at the matrix stage, its smallest eigenvalue as exact /4 gave it (5 significant digits)');
  }
  Cmp.write(rec.fixture, Object.assign(rec, { cases: CO.REFUSALS.map(r => ({ id: r.id, what: r.what })) }));
  assert.equal(Cmp.failures(rec).length, 0, Cmp.summary(rec));
});

// Q5: over every label table, the /5 code against the conductors of the stock mesh. Conditions: (1) the code ⇔ some
// conductor carries two or more declared ground-contact ports; (2) qualified ⇒ no such conductor; (3) with the code, its
// reason names every port and every wire of every such conductor.
test('the conductor invariant over every label table, read from the stock mesh without the candidate\'s labels', LONG, () => {
  const rec = recorder('v5-invariant');
  const asCall = fx => ({ id: fx.id, f: fx.f, model: fx.model, ports: fx.ports, states: LF.states(fx.ports), opts: Object.assign({}, fx.opts || {}) });
  const tables = [
    ['s1', F.all().map(asCall)], ['s2', S2.all().map(asCall)], ['s2-labels', S2.LABELS.map(l => Object.assign(l.input(), { id: l.id }))],
    ['v3', [].concat(LF.CONTACT, LF.NO_CONTACT, LF.LOSSY, LF.JUNCTION).map(l => Object.assign(l.input(), { id: l.id }))],
    ['v4', [].concat(CF.UNPORTED, CF.PORTED).map(l => l.input()).concat(CF.DECLARED.map(k => Object.assign(k.declared(), { id: k.id + ':declared' })))],
    ['v4-order', [].concat(...CF.FAMILIES.map(fam => CF.variants(fam).map(v => Object.assign(v.input, { id: fam.id + ':' + v.key }))))],
    ['review', CF.REVIEW.filter(r => !r.refused).map(r => r.input())],
    ['v5', CO.ROWS.map(r => r.input()).concat(...CO.ROWS.map(r => CO.variants(r).map(v => Object.assign(v.input, { id: r.id + ':' + v.key }))), CO.CONTROLS.map(c => c.input()))]
  ];
  const answered = {}, coded = {};
  for (const [t, calls] of tables) {
    answered[t] = 0; coded[t] = 0;
    for (const c of calls) {
      const out = solveOf(c);
      if (!out || !out.ok) continue;
      answered[t]++;
      const s = stockConductors(c), k = out.unqualifiedCodes.indexOf(CO.CODE), has = k >= 0;
      if (has) coded[t]++;
      const c1 = has === (s.shared.length > 0), c2 = !out.qualified || s.shared.length === 0, c3 = !has || named(out.unqualifiedWhy[k], s.shared);
      rec.gate('Q5', t + ':' + c.id, c1 && c2 && c3, { conductors: describe(s), qualified: out.qualified, envelope: out.envelope, codes: out.unqualifiedCodes, conditions: [c1, c2, c3] },
        'conditions 1–3', 'the /5 code against the conductors of the stock mesh and the engine\'s own port resolution');
    }
  }
  rec.notes.push({ answeredRows: answered, rowsWithCode: coded });
  Cmp.write(rec.fixture, rec);
  assert.equal(Cmp.failures(rec).length, 0, Cmp.summary(rec));
});
