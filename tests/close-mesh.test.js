// Close parallel wires whose segment ends do not line up (closemesh.js, SWCloseMesh): the warning reads the mesh the
// solver solves and changes nothing. Its predicate is upstream's (KoenVdH/sommerwire 95fa500, engine.js buildMesh),
// ported below as the oracle, made independent of the order and direction of the two wires.
// Run from the repository root:  node --test tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
['engine.js', 'structgen.js', 'closemesh.js'].forEach(f => require(path.join(ROOT, f)));
const { MM, WMStruct, SWCloseMesh: CM } = globalThis;

const F = 14.175;   // the published case: λ 21.15 m
const W = (x1, y1, z1, x2, y2, z2, seg, r = 0.001) => ({ x1, y1, z1, x2, y2, z2, r, seg });
const M = (wires, extra) => Object.assign({ wires, sources: [{ pos: 'w1c', mag: 1, phase: 0 }], loads: [], material: 0, z0: 50, ground: { type: 0 } }, extra || {});
// two 10 m wires side by side, gap apart (validation/close-wire-regression: 0.05 m, 20 and 80 segments)
const pair = (a, b, gap, extra) => M([W(-5, 0, 0, 5, 0, 0, a), W(-5, gap, 0, 5, gap, 0, b)], extra);
const ids = rep => rep.pairs.map(p => (p.a + 1) + '-' + (p.b + 1));
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, what + ': ' + a + ' vs ' + b);

// upstream 95fa500, engine.js buildMesh, as published (MIT); only the mesh fields are read from the mesh here
function upstream(mesh) {
  const { segs, wireSegs, lambda } = mesh;
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], scl = (a, s) => [a[0] * s, a[1] * s, a[2] * s], len = a => Math.hypot(a[0], a[1], a[2]);
  const close = [];
  const ends = list => list.map(k => segs[k].p1).slice(0, -1);
  for (let i = 0; i < wireSegs.length && close.length < 8; i++) {
    const si = wireSegs[i]; if (!si.length) continue;
    const a0 = segs[si[0]].p0, u = segs[si[0]].dir, La = dot(sub(segs[si[si.length - 1]].p1, a0), u);
    for (let j = i + 1; j < wireSegs.length && close.length < 8; j++) {
      const sj = wireSegs[j]; if (!sj.length || Math.abs(dot(u, segs[sj[0]].dir)) < 0.995) continue;
      const b0 = segs[sj[0]].p0, b1 = segs[sj[sj.length - 1]].p1;
      const perp = q => { const d = sub(q, a0); return len(sub(d, scl(u, dot(d, u)))); };
      const gap = Math.max(perp(b0), perp(b1));
      const tb = [dot(sub(b0, a0), u), dot(sub(b1, a0), u)].sort((x, y) => x - y);
      const lo = Math.max(0, tb[0]), hi = Math.min(La, tb[1]);
      if (hi - lo <= 0) continue;
      const seg = (si.reduce((t, k) => t + segs[k].len, 0) + sj.reduce((t, k) => t + segs[k].len, 0)) / (si.length + sj.length);
      if (!(gap > 0) || gap >= 0.5 * seg || gap >= lambda / 50) continue;
      const along = list => ends(list).map(q => dot(sub(q, a0), u)).filter(t => t > lo + 1e-9 && t < hi - 1e-9);
      const ba = along(si), bb = along(sj), tol = 0.1 * seg;
      if (ba.some(x => !bb.some(y => Math.abs(x - y) < tol)) || bb.some(y => !ba.some(x => Math.abs(x - y) < tol))) close.push((i + 1) + '-' + (j + 1));
    }
  }
  return close;
}

test('the published case: 20 and 80 segments 50 mm apart are a pair; aligned 20/20, 80/80 and automatic meshes are not', () => {
  const rep = CM.analyze(pair(20, 80, 0.05), F);
  assert.deepEqual(ids(rep), ['1-2']);
  const p = rep.pairs[0];
  assert.equal(rep.count, 1); assert.equal(rep.complete, true); assert.equal(rep.approximate, false);
  assert.deepEqual([p.segsA, p.segsB, p.house], [20, 80, false]);
  near(p.gap, 0.05, 1e-12, 'gap'); near(p.overlap, 10, 1e-9, 'overlap'); near(p.seg, 0.2, 1e-12, 'mean segment');
  near(p.offset, 0.375, 1e-9, 'the farthest end: the 0.125 m ends of the 80 against the 0.5 m ends of the 20');
  for (const [a, b] of [[20, 20], [80, 80], [-1, -1]]) assert.deepEqual(ids(CM.analyze(pair(a, b, 0.05), F)), [], a + '/' + b + ' line up');
  // as solved, not as entered: the centre source makes the count of w1 even, so 21 and 21 are 22 and 21, and the
  // automatic counts (0) are 20 and 19
  for (const [a, b, sa, sb] of [[21, 21, 22, 21], [0, 0, 20, 19]]) {
    const r = CM.analyze(pair(a, b, 0.05), F);
    assert.deepEqual(ids(r), ['1-2'], a + '/' + b); assert.deepEqual([r.pairs[0].segsA, r.pairs[0].segsB], [sa, sb], a + '/' + b + ' as solved');
  }
  assert.deepEqual(ids(CM.analyze(pair(22, 22, 0.05), F)), [], '22/22');
  assert.deepEqual(ids(CM.analyze(pair(40, 80, 0.05), F)), ['1-2'], '40/80: every other end of the 80 has no partner');
  // far enough apart: half the mean segment (20/80: 0.1 m) and λ/50 (0.42 m) bound the gap
  assert.deepEqual(ids(CM.analyze(pair(20, 80, 0.099), F)), ['1-2']);
  assert.deepEqual(ids(CM.analyze(pair(20, 80, 0.1), F)), [], 'at half the mean segment: no longer close');
  assert.deepEqual(ids(CM.analyze(pair(20, 80, 0.5), F)), []);
  assert.deepEqual(ids(CM.analyze(pair(80, 160, 0.05), F)), [], '80/160: half the mean segment is 42 mm');
  assert.deepEqual(ids(CM.analyze(pair(4, 6, 0.3), 1.8)), ['1-2'], 'at 1.8 MHz λ/50 is 3.3 m');
  assert.deepEqual(ids(CM.analyze(pair(4, 6, 0.3), 50)), [], 'at 50 MHz λ/50 is 0.12 m');
  // the same pair turned 45° in its plane: the boxes of the two wires overlap, so the quick test on the boxes passes it
  // and the λ/50 limit of the check itself must keep it out at 50 MHz
  const h = 5 / Math.SQRT2, d = 0.3 / Math.SQRT2, turned = M([W(-h, -h, 0, h, h, 0, 4), W(-h - d, -h + d, 0, h - d, h + d, 0, 6)]);
  assert.deepEqual(ids(CM.analyze(turned, 1.8)), ['1-2'], 'turned 45°, at 1.8 MHz');
  assert.deepEqual(ids(CM.analyze(turned, 50)), [], 'turned 45°, at 50 MHz λ/50 is 0.12 m');
});

test('words: the pairs, their gap and segments, and that the result is as solved; nothing when there is nothing', () => {
  const rep = CM.analyze(pair(20, 80, 0.05), F), text = CM.warning(rep);
  assert.match(text, /^Close parallel wires: w1 and w2 \(0\.05 m apart, 20 and 80 segments\) run side by side closer than half a segment, and their segment ends do not line up there\./);
  assert.match(text, /can come out wrong, even negative\./);
  assert.match(text, /This is a warning about the mesh, not an error: the result is as solved and nothing was changed\./);
  assert.match(text, /\(Seg on the Geometry tab\)\.$/);
  assert.doesNotMatch(text, /fix|repair|corrected/i, 'it claims no repair');
  assert.equal(CM.note(rep), '');
  const none = CM.analyze(pair(20, 20, 0.05), F);
  assert.equal(CM.warning(none), ''); assert.equal(CM.note(none), '');
  assert.equal(CM.warning(null), ''); assert.equal(CM.note(null), '');
});

test('upstream\'s predicate, exactly parallel: the same pairs over segment counts, gaps, shifts and lengths', () => {
  const counts = [-1, 1, 3, 7, 10, 19, 20, 21, 40, 80], gaps = [0.001, 0.02, 0.05, 0.12, 0.3], shifts = [0, 0.03, 0.25, 0.5, 2.5, 7.5, 10, 12];
  let n = 0, warned = 0;
  for (const a of counts) for (const b of counts) for (const g of gaps) for (const s of [0, 0.25]) {
    const m = M([W(-5, 0, 0, 5, 0, 0, a), W(-5 + s, g, 0, 5 + s, g, 0, b)]), mesh = MM.solvedMesh(m, F), rep = CM.check(mesh);
    assert.deepEqual(ids(rep), upstream(mesh), JSON.stringify([a, b, g, s])); n++; warned += rep.count;
  }
  for (const s of shifts) for (const L of [3, 10]) {
    const m = M([W(-5, 0, 0, 5, 0, 0, 20), W(-5 + s, 0.05, 0, -5 + s + L, 0.05, 0, 20 * L / 10)]), mesh = MM.solvedMesh(m, F);
    assert.deepEqual(ids(CM.check(mesh)), upstream(mesh), JSON.stringify([s, L])); n++;
  }
  assert.ok(n > 1000 && warned > 300, n + ' cases, ' + warned + ' warned');
});

test('reversed wires and reversed order: the same pair, gap, overlap and offset, also for wires not exactly parallel', () => {
  // w2 slightly skewed (0.06°): upstream measures from the first wire's line, here neither wire comes first
  const a = W(-5, 0, 0, 5, 0, 0, 20), b = W(-5, 0.045, 0, 5, 0.055, 0, 80), flip = w => Object.assign({}, w, { x1: w.x2, y1: w.y2, z1: w.z2, x2: w.x1, y2: w.y1, z2: w.z1 });
  const base = CM.analyze(M([a, b]), F).pairs[0];
  assert.ok(base, 'a pair');
  for (const [name, wires, swapped] of [['w1 reversed', [flip(a), b], false], ['w2 reversed', [a, flip(b)], false], ['both reversed', [flip(a), flip(b)], false],
    ['order swapped', [b, a], true], ['order swapped, both reversed', [flip(b), flip(a)], true]]) {
    const rep = CM.analyze(M(wires), F), p = rep.pairs[0];
    assert.deepEqual(ids(rep), ['1-2'], name);
    assert.deepEqual([p.segsA, p.segsB], swapped ? [80, 20] : [20, 80], name);
    for (const k of ['gap', 'overlap', 'seg', 'offset']) near(p[k], base[k], 1e-12, name + ' ' + k);
  }
  near(base.gap, 0.055, 1e-6, 'the largest distance over the overlap, at the far end');
  // where upstream's answer depends on the order (it measures from the first wire's line and projects on its
  // direction): one of the cases a random search finds, both counts even so the mesh is the same in either order
  const s1 = W(-1.882, 0, 0, 1.882, 0, 0, 10), s2 = W(-1.943, 0.097, 0, 3.77, 0.174, 0, 20);
  assert.deepEqual([upstream(MM.solvedMesh(M([s1, s2]), F)).length, upstream(MM.solvedMesh(M([s2, s1]), F)).length], [0, 1], 'upstream: one order warns, the other not');
  const fwd = CM.analyze(M([s1, s2]), F), back = CM.analyze(M([s2, s1]), F), backFlipped = CM.analyze(M([flip(s2), flip(s1)]), F);
  assert.deepEqual([fwd.count, back.count, backFlipped.count], [1, 1, 1], 'here: the same pair in every order and direction');
  for (const k of ['gap', 'overlap', 'seg', 'offset']) { near(back.pairs[0][k], fwd.pairs[0][k], 1e-12, k); near(backFlipped.pairs[0][k], fwd.pairs[0][k], 1e-12, k); }
});

test('shifted equal meshes: ends a whole segment apart line up, a part of one does not; within a tenth of a segment they line up', () => {
  const shifted = (s, a = 20, b = 20) => M([W(-5, 0, 0, 5, 0, 0, a), W(-5 + s, 0.05, 0, 5 + s, 0.05, 0, b)]);
  assert.deepEqual(ids(CM.analyze(shifted(0.5), F)), [], 'one segment along: every end inside the overlap has a partner');
  assert.deepEqual(ids(CM.analyze(shifted(2.5), F)), [], 'five segments along');
  assert.deepEqual(ids(CM.analyze(shifted(0.25), F)), ['1-2'], 'half a segment along');
  assert.deepEqual(ids(CM.analyze(shifted(0.04), F)), [], '0.04 m: within 0.1 of the 0.5 m segment');
  assert.deepEqual(ids(CM.analyze(shifted(0.06), F)), ['1-2'], '0.06 m: beyond it');
  near(CM.analyze(shifted(0.25), F).pairs[0].offset, 0.25, 1e-9, 'offset');
  // a shorter wire beside a longer one: only the ends inside the overlap count
  assert.deepEqual(ids(CM.analyze(M([W(-5, 0, 0, 5, 0, 0, 20), W(-2, 0.05, 0, 3, 0.05, 0, 10)]), F)), [], 'a 5 m wire on the 0.5 m grid of the 10 m wire');
  assert.deepEqual(ids(CM.analyze(M([W(-5, 0, 0, 5, 0, 0, 20), W(-2.2, 0.05, 0, 2.8, 0.05, 0, 10)]), F)), ['1-2'], 'the same, 0.2 m off the grid');
});

test('not side by side: end to end, apart along the line, touching at one point, crossing, or at an angle; side by side and joined at the ends still counts', () => {
  const none = (wires, what) => { const rep = CM.analyze(M(wires), F); assert.deepEqual(ids(rep), [], what); assert.equal(rep.complete, true); };
  none([W(-5, 0, 0, 5, 0, 0, 20), W(5, 0, 0, 15, 0, 0, 80)], 'end to end on one line (no gap)');
  none([W(-5, 0, 0, 5, 0, 0, 20), W(5.5, 0.05, 0, 15.5, 0.05, 0, 80)], 'beside the line, after its end');
  none([W(-5, 0, 0, 5, 0, 0, 20), W(5, 0.05, 0, 15, 0.05, 0, 80)], 'overlapping in one point only');
  none([W(-5, 0, 0, 5, 0, 0, 20), W(-5, 0, 0, 5, 0, 0, 80)], 'one wire on top of the other (no gap: another error, not this one)');
  none([W(-5, 0, 0, 5, 0, 0, 20), W(0, -5, 0.05, 0, 5, 0.05, 80)], 'crossing at right angles');
  none([W(-5, 0, 0, 5, 0, 0, 20), W(-5, 0, 0.05, 5, 1.2, 0.05, 80)], 'at 6.8°: not parallel');
  none([W(0, 0, 0, 5, 0, 0, 10), W(0, 0, 0, -5, 0, 0, 40)], 'opposite radials from one point');
  // a narrow V joined at one end runs side by side: 0.05 m apart at its open end
  assert.deepEqual(ids(CM.analyze(M([W(0, 0, 0, 10, 0, 0, 20), W(0, 0, 0, 10, 0.05, 0, 80)]), F)), ['1-2'], 'a narrow V');
  // a folded dipole: the two long wires joined by short ones at both ends
  const folded = (a, b) => M([W(-5, 0, 0, 5, 0, 0, a), W(5, 0, 0, 5, 0.05, 0, 1), W(5, 0.05, 0, -5, 0.05, 0, b), W(-5, 0.05, 0, -5, 0, 0, 1)]);
  assert.deepEqual(ids(CM.analyze(folded(22, 22), F)), [], 'a folded dipole with the same segments on both');
  assert.deepEqual(ids(CM.analyze(folded(22, 42), F)), ['1-3'], 'and with 22 and 42');
  assert.deepEqual(ids(CM.analyze(folded(21, 21), F)), ['1-3'], 'and with 21 and 21, which the centre source makes 22 and 21');
});

test('the mesh the solver solves: height over ground, the boom correction, and the coarser passive wires of a model over the size limit', () => {
  const free = CM.analyze(pair(20, 80, 0.05), F).pairs[0];
  for (const ground of [{ type: 1, height: 10 }, { type: 2, height: 12.5, eps: 13, sigma: 0.005, nf: 'sommerfeld' }, { type: 1, height: 0 }]) {
    const m = pair(20, 80, 0.05, { ground }), mesh = MM.solvedMesh(m, F), rep = CM.check(mesh);
    assert.equal(mesh.H, ground.height, 'the mesh is raised by the height');
    assert.ok(Math.abs(mesh.segs[0].p0[2] - ground.height) < 1e-12, 'the mesh read is the raised one');
    assert.deepEqual(ids(rep), ['1-2'], JSON.stringify(ground));
    for (const k of ['gap', 'overlap', 'seg', 'offset']) near(rep.pairs[0][k], free[k], 1e-9, k);
  }
  // boom correction moves the outer ends of elements square to the boom: the check reads the moved ends
  const boom = { d: 60, mount: 'bonded', axis: 'x' }, el = M([W(0, -5, 0, 0, 5, 0, 20), W(0.05, -5, 0, 0.05, 5, 0, 80)], { boom });
  const moved = MM.solvedMesh(el, F), rep = CM.check(moved);
  assert.ok(moved.segs[0].p0[1] > -5 + 1e-4, 'the element was shortened');
  assert.deepEqual(ids(rep), ['1-2']);
  near(rep.pairs[0].overlap, moved.segs[moved.wireSegs[0].slice(-1)[0]].p1[1] - moved.segs[0].p0[1], 1e-9, 'the overlap is the corrected length');
  // over 2500 unknowns the solver cuts long passive wires coarser: aligned as entered, apart as solved, and the reverse
  const big = (driven, passive, extra) => Object.assign(M([W(-5, 0, 0, 5, 0, 0, driven, 0.0005), W(-5, 0.05, 0, 5, 0.05, 0, passive, 0.0005)].concat(extra || [])));
  const fits = big(80, 2500), entered = MM.buildMesh(fits, 50), solved = MM.solvedMesh(fits, 50);
  assert.ok(entered.bases.length > 2500 && solved.bases.length <= 2500, 'the passive wire was cut coarser');
  assert.equal(solved.wireSegs[1].length, 34, 'λ/20 at 50 MHz');
  assert.deepEqual(ids(CM.check(entered)), [], 'as entered: 2500 segments, far finer than the gap');
  assert.deepEqual(ids(CM.check(solved)), ['1-2'], 'as solved: 80 and 34 segments');
  assert.deepEqual(ids(CM.analyze(fits, 50)), ['1-2'], 'analyze() reads the solved mesh');
  assert.deepEqual(CM.analyze(fits, 50).pairs[0].segsB, 34);
  const lines = big(34, 80, [W(-4, 100, 0, 4, 100, 0, 2400, 0.0005)]), e2 = MM.buildMesh(lines, 50), s2 = MM.solvedMesh(lines, 50);
  assert.deepEqual([e2.wireSegs[1].length, s2.wireSegs[1].length, s2.wireSegs[2].length], [80, 34, 2400]);
  assert.deepEqual(ids(CM.check(e2)), ['1-2'], 'as entered: 34 and 80 segments');
  assert.deepEqual(ids(CM.analyze(lines, 50)), [], 'as solved: 34 and 34 segments, lined up');
  // the mesh of solve() itself
  const res = MM.solve(pair(20, 80, 0.05), F);
  assert.deepEqual(ids(CM.check(res.mesh)), ['1-2']);
});

test('a mesh too large to fit within the check\'s limit is not checked, and says so', () => {
  const fits = M([W(-5, 0, 0, 5, 0, 0, 80, 0.0005), W(-5, 0.05, 0, 5, 0.05, 0, 2500, 0.0005)]);
  const rep = CM.analyze(fits, 50, { fitWork: 0 });
  assert.equal(rep.approximate, true); assert.equal(rep.complete, false); assert.deepEqual(rep.pairs, []); assert.equal(rep.count, 0);
  assert.equal(CM.warning(rep), '');
  assert.match(CM.note(rep), /^Close parallel wires were not checked: this model has more unknowns than the solver takes/);
  assert.deepEqual(ids(CM.analyze(fits, 50)), ['1-2'], 'with the default limit it is');
});

test('house wires: a wire of the model beside a house wire is a pair; house wires among themselves are not checked', () => {
  const house = { type: 'house', x: 0, y: 0, len: 10, wid: 8, eave: 5, ridge: 8, rot: 0, roof: 'metal', grid: 1, gutters: 'metal', pipes: 0, rEarth: 0 };
  const exp = WMStruct.expandObjects([house]);
  const eaves = exp.wires.map((w, i) => ({ w, i })).filter(({ w }) => Math.abs(w.y1 - w.y2) < 1e-9 && Math.abs(w.z1 - w.z2) < 1e-9 && Math.abs(w.x2 - w.x1) > 9);
  assert.ok(eaves.length, 'a horizontal house wire along the house');
  const e = eaves[0].w, z = e.z1 + 0.05;
  const user = [W(e.x1, e.y1, z, e.x2, e.y2, z, 7)];
  const m = M(user.concat(exp.wires.map(w => ({ x1: w.x1, y1: w.y1, z1: w.z1, x2: w.x2, y2: w.y2, z2: w.z2, r: w.r, seg: w.seg }))), { ground: { type: 1, height: 0 } });
  const rep = CM.analyze(m, F, { userWires: 1 });
  assert.ok(rep.count >= 1 && rep.pairs.every(p => p.a === 0 && p.house), JSON.stringify(rep.pairs));
  assert.equal(rep.of, m.wires.length - 1, 'pairs of the one wire of the model with each house wire');
  assert.ok(rep.complete && rep.checked === rep.of, 'only those pairs were looked at: ' + rep.checked + ' of ' + rep.of);
  assert.match(CM.warning(rep), /w1 and w\d+, a house wire, \(/);
  const all = CM.analyze(m, F);
  assert.ok(all.of > rep.of && all.count >= rep.count, 'all wires as the user\'s: the house wires are checked against each other too');
});

test('bounded: every pair counted, eight listed; past the work limit it stops and says how far it got', () => {
  // 30 wires 1 cm apart, 10 m long, 7 and 9 segments in turn: every odd-even pair within half a segment is a pair
  const many = M(Array.from({ length: 30 }, (_, k) => W(-5, 0.01 * k, 0, 5, 0.01 * k, 0, k % 2 ? 9 : 7)));
  const rep = CM.analyze(many, F);
  assert.equal(rep.pairs.length, CM.PAIRS_MAX); assert.ok(rep.count > CM.PAIRS_MAX, rep.count + ' pairs');
  assert.equal(rep.complete, true); assert.equal(rep.checked, 30 * 29 / 2); assert.equal(rep.of, rep.checked);
  assert.match(CM.warning(rep), new RegExp(' and ' + (rep.count - 8) + ' more pairs each run side by side'));
  assert.deepEqual(ids(rep), upstream(MM.solvedMesh(many, F)), 'the first eight are upstream\'s eight');
  const cut = CM.analyze(many, F, { workMax: 50 });
  assert.equal(cut.complete, false); assert.ok(cut.work <= 50, 'work ' + cut.work); assert.ok(cut.checked < cut.of);
  assert.ok(cut.count <= rep.count && cut.pairs.every((p, i) => p.a === rep.pairs[i].a && p.b === rep.pairs[i].b), 'the pairs found until then stand');
  assert.match(CM.note(cut), /^The check for close parallel wires stopped at its work limit after \d+ of 435 pairs of wires; the other pairs were not checked\.$/);
  // a large radial field: 400 radials, one pair of wires per pair looked at, nothing found, within the default limit
  const radials = M(Array.from({ length: 400 }, (_, k) => { const a = 2 * Math.PI * k / 400; return W(0, 0, 0.1, 10 * Math.cos(a), 10 * Math.sin(a), 0.1, 10); }), { ground: { type: 1, height: 0 } });
  const t = performance.now(), rr = CM.analyze(radials, 7.1), ms = performance.now() - t;
  assert.equal(rr.complete, true); assert.equal(rr.checked, 400 * 399 / 2); assert.ok(rr.work <= CM.WORK_MAX);
  assert.ok(ms < 5000, ms + ' ms');
  // 2400 parallel two-segment rods in a 1 cm grid (2400 unknowns, 2.9 million pairs of wires): stops at the default limit
  const rods = M(Array.from({ length: 2400 }, (_, k) => W(0, 0.01 * (k % 60), 0.01 * Math.floor(k / 60), 1, 0.01 * (k % 60), 0.01 * Math.floor(k / 60), 2)));
  const t2 = performance.now(), big = CM.analyze(rods, F), ms2 = performance.now() - t2;
  assert.equal(big.complete, false); assert.ok(big.work <= CM.WORK_MAX && big.work > CM.WORK_MAX - 3, 'work ' + big.work); assert.equal(big.of, 2400 * 2399 / 2); assert.ok(big.checked < big.of);
  assert.match(CM.note(big), /stopped at its work limit after \d+ of 2878800 pairs of wires/);
  assert.ok(ms2 < 5000, ms2 + ' ms');
});

test('it changes nothing: the model and the mesh it reads are as they were, and so is the solve', () => {
  const m = pair(20, 80, 0.05, { ground: { type: 2, height: 3, eps: 13, sigma: 0.005, nf: 'sommerfeld' } });
  const before = JSON.stringify(m), res0 = MM.solve(m, F);
  const mesh = MM.solvedMesh(m, F), meshBefore = JSON.stringify(mesh);
  CM.check(mesh); CM.analyze(m, F);
  assert.equal(JSON.stringify(m), before, 'the model');
  assert.equal(JSON.stringify(mesh), meshBefore, 'the mesh');
  const res1 = MM.solve(m, F), out = r => JSON.stringify([r.N, r.sources, r.Pin, r.warnings, Array.from(r.halfRe), Array.from(r.halfIm), r.segCur, r.powerTerms, r.mirrorMix, r.earthed]);
  assert.equal(out(res1), out(res0));
  assert.ok(!res1.warnings.some(w => /Close parallel|segment ends/.test(w)), 'the solver\'s own warnings are not touched');
});

test('the engine and the solve worker know nothing of it; the page asks it beside the junction report and shows it as one warning', () => {
  const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8'), html = read('index.html');
  assert.doesNotMatch(read('engine.js'), /SWCloseMesh|closemesh/);
  const worker = html.slice(html.indexOf('const WORKER_SRC = `'), html.indexOf('`;\nlet worker'));
  assert.ok(worker.length > 1000); assert.doesNotMatch(worker, /SWCloseMesh|closeMesh/);
  assert.match(html, /<script src="topology\.js"><\/script>\n<script src="closemesh\.js"><\/script>/);
  const calc = html.slice(html.indexOf('async function calculate('), html.indexOf('function showWarnings'));
  assert.match(calc, /if \(!embed\) \{[\s\S]*try \{ close = closeMeshOf\(model, f, source\.wires\.length\); \} catch \(e\) \{/, 'not in the embed, and a failure of it never stops the solve');
  assert.match(calc, /z\.close = close;/); assert.match(calc, /r\.close = close;/);
  assert.match(calc, /\+ \(close && close\.text \? 1 : 0\);/, 'counted with the warnings in the status line');
  assert.equal((calc.match(/showWarnings\([zr]\.warnings\.concat\(bandWhy\(key\)\), topo, close\)/g) || []).length, 2, 'the impedance first and the full result both show it');
  assert.match(html, /showWarnings\(r\.warnings\.concat\(res\.notDone\), r\.topo, r\.close\)/, 'and so do the band notes');
  assert.match(html, /function closeMeshOf\(model, f, userWires\) \{\n  const c = SWCloseMesh\.analyze\(model, f, \{ userWires \}\);/);
  const show = html.slice(html.indexOf('function showWarnings'), html.indexOf('/* The cuts and the 3D grid'));
  assert.match(show, /<li class="mesh">/);
  assert.match(show, /list\.concat\(tw, cw, notes\)/, 'after the solver\'s and the junction warnings, before the notes');
});

test('every bundled example at each of its bands: the pairs upstream\'s predicate finds on the mesh solve() uses', () => {
  const A = require('./fixtures/integration-app');
  let cases = 0, warned = 0;
  const seen = new Set();
  for (const ex of A.EXAMPLES) {
    const m = A.build(ex), num = A.numeric(m);
    for (const f of m.bands && m.bands.length ? m.bands : [m.freq]) {
      const mesh = MM.solvedMesh(num, f), rep = CM.check(mesh, { userWires: m.wires.length });
      assert.deepEqual(ids(rep), upstream(mesh), ex.name + ' at ' + f + ' MHz');
      assert.equal(rep.complete, true); assert.equal(rep.approximate, false);
      cases++; if (rep.count) { warned++; seen.add(ex.name); }
    }
  }
  assert.ok(cases > 150, cases + ' cases');
  const first = A.build(A.EXAMPLES[A.DEFAULT_EXAMPLE]);
  assert.match(first.name, /^RF\.Guru EFOC29/);
  for (const f of first.bands.length ? first.bands : [first.freq]) assert.equal(CM.analyze(A.numeric(first), f, { userWires: first.wires.length }).count, 0, 'the example the page opens with: none at ' + f + ' MHz');
  assert.ok(seen.has('DX Commander vertical, fed against the ground') && seen.has('RF.Guru VertX D, 20–10 m'), [...seen].join(' | '));
  assert.ok(warned < cases / 2, warned + ' of ' + cases);
});
