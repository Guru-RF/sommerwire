/* Electrical topology diagnostics (topology.js: SWTopology), on hand-built models with known answers.
 * Run from the repository root:  node --test tests/
 * 1. The parity-dependent T of the accuracy study (a branch that starts on the inside of an unbroken wire): the mesh
 *    connects it for 20 and 22 segments and not for 21, the solver says nothing, and the diagnostics name it each time.
 * 2. Junction listing: every electrical node where wire elements meet, with its degree, read from the mesh the solver
 *    builds; open ends and ground contacts apart.
 * 3. Near misses (wire ends closer than the wire radii or 0.5 mm that are not connected) are warnings; open ends and
 *    gaps wider than that are advisories; nothing is joined by the diagnostics.
 * 4. The signature: the same text and hash for the same electrical graph whatever the segmentation, a different one as
 *    soon as a connection appears or disappears, with a comparison that names the difference. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const ROOT = path.join(__dirname, '..');
require(path.join(ROOT, 'engine.js'));
require(path.join(ROOT, 'topology.js'));
const { MM, SWTopology: T } = globalThis;

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ' got ' + a + ', expected ' + b + ' ± ' + tol);
const w = (x1, y1, z1, x2, y2, z2, seg = 0, r = 0.001) => ({ x1, y1, z1, x2, y2, z2, r, seg });
const FREE = { type: 0, height: 0 }, REAL = { type: 2, height: 0, eps: 13, sigma: 0.005 };
const M = (wires, sources = ['w1c'], extra = {}) => Object.assign({ wires, ground: FREE, sources: sources.map(pos => ({ pos, phase: 0, mag: 1, ratio: 1 })), loads: [], tls: [], material: 0,
  seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 } }, extra);
const codes = list => list.map(x => x.code);
const byCode = (list, code) => list.filter(x => x.code === code);
const junctionAt = (rep, p) => rep.junctions.find(j => j.at.every((v, i) => Math.abs(v - p[i]) < 1e-6));

/* Astra's free-space T (accuracy study, astra/junctions.mjs): a 2 m source wire, an unbroken 10 m main wire, and a
 * branch from (0, 0, 0), the middle of the main wire, to (1, 2, 3). Only the main wire's segment count changes. */
const tee = (n, extra) => M([w(-7, 0, 0, -5, 0, 0, 4), w(-5, 0, 0, 5, 0, 0, n), w(0, 0, 0, 1, 2, 3, 12)], ['w1c'], extra);
// the same conductors with the main wire split at the branch: three wire ends meet, an explicit T
const teeSplit = (n, extra) => M([w(-7, 0, 0, -5, 0, 0, 4), w(-5, 0, 0, 0, 0, 0, n), w(0, 0, 0, 1, 2, 3, 12), w(0, 0, 0, 5, 0, 0, n)], ['w1c'], extra);
const F = 14.175;

/* ---------- 1. the parity-dependent T ---------- */
test('reproduction: the solver connects the T for 20 and 22 segments, not for 21, and warns about nothing', () => {
  for (const [n, degree, X, branchUa] of [[20, 3, -2563.15, 169.4], [21, 1, -2517.79, 0], [22, 3, -2563.36, 170.2]]) {
    const r = MM.solve(tee(n), F), node = r.mesh.nodes.find(nd => nd.p.every(v => Math.abs(v) < 1e-8));
    assert.equal(node.inc.length, degree, n + ' segments: degree at the branch');
    near(r.sources[0].X, X, 0.01, n + ' segments: X');
    const h = 2 * r.mesh.wireSegs[2][0];
    near(1e6 * Math.hypot(r.halfRe[h], r.halfIm[h]), branchUa, 0.1, n + ' segments: branch current, µA');
    assert.deepEqual(r.warnings, [], 'the solve itself is silent');
  }
});

test('the diagnostics name the mesh-dependent T at every segment count, connected or not', () => {
  for (const [n, connected] of [[20, true], [21, false], [22, true]]) {
    const rep = T.analyze(tee(n), F);
    assert.equal(rep.mode, 'legacy');
    const mj = byCode(rep.warnings, 'mesh-junction');
    assert.equal(mj.length, 1, n + ' segments: ' + JSON.stringify(codes(rep.warnings)));
    assert.equal(mj[0].connected, connected, n + ' segments');
    assert.deepEqual(mj[0].ends, ['w3b']); assert.deepEqual(mj[0].wires, ['w2', 'w3']);
    assert.match(mj[0].text, /w3b lies on w2/);
    assert.match(mj[0].text, connected ? /is connected/ : /is not connected/);
    assert.match(mj[0].text, /Split w2/);
    near(mj[0].along, 5, 1e-9, 'distance along w2 from its begin');
    const j = junctionAt(rep, [0, 0, 0]);
    if (connected) {
      assert.equal(j.degree, 3); assert.equal(j.kind, 'mesh');
      assert.deepEqual(j.ends, ['w3b']); assert.deepEqual(j.through, ['w2']);
      assert.ok(!rep.openEnds.some(o => o.end === 'w3b'));
    } else {
      assert.equal(j, undefined, 'no junction at the branch point');
      assert.ok(rep.openEnds.some(o => o.end === 'w3b'), 'the branch start is an open end');
    }
  }
});

test('the reported degree is the degree of the mesh the solver built', () => {
  for (const n of [20, 21, 22]) {
    const m = tee(n), r = MM.solve(m, F), rep = T.ofMesh(m, r.mesh);
    for (const j of rep.junctions) {
      const node = r.mesh.nodes.find(nd => nd.p.every((v, i) => Math.abs(v - j.at[i]) < 1e-12));
      assert.equal(j.degree, node.inc.length, j.id);
    }
    assert.deepEqual(T.analyze(m, F), rep, 'analyze() builds that same mesh');
  }
});

test('an explicit T (the main wire split at the branch) is an ordinary junction of three wire ends at every count', () => {
  for (const n of [10, 11, 12, 21]) {
    const rep = T.analyze(teeSplit(n), F), j = junctionAt(rep, [0, 0, 0]);
    assert.equal(j.degree, 3); assert.equal(j.kind, 'ends');
    assert.deepEqual(j.ends, ['w2e', 'w3b', 'w4b']); assert.deepEqual(j.through, []);
    assert.deepEqual(rep.warnings, [], JSON.stringify(rep.warnings));
  }
});

/* ---------- 4. signature ---------- */
test('signature: equal for 20 and 22 segments, different for 21, and the comparison names the junction', () => {
  const s20 = T.analyze(tee(20), F), s21 = T.analyze(tee(21), F), s22 = T.analyze(tee(22), F);
  assert.match(s20.signature, /^swt1-[0-9a-f]{16}$/);
  assert.equal(s20.signature, s22.signature);
  assert.equal(s20.canonical, s22.canonical);
  assert.notEqual(s20.signature, s21.signature);
  assert.equal(T.signature(tee(20), F), s20.signature);
  const same = T.compare(s20, s22);
  assert.deepEqual(same, { same: true, onlyA: [], onlyB: [] });
  const d = T.compare(s20, s21);
  assert.equal(d.same, false);
  assert.deepEqual(d.onlyA, ['N|w2*+w3b|3']);
  assert.deepEqual(d.onlyB, ['N|w3b|1|O']);
  // canonical strings compare as well as reports
  assert.deepEqual(T.compare(s20.canonical, s21.canonical), d);
});

test('signature: the text form is the documented one and the hash is pinned', () => {
  const rep = T.analyze(teeSplit(10), F);
  assert.equal(rep.canonical, ['swt1', 'N|w1b|1|O', 'N|w1e+w2b|2', 'N|w2e+w3b+w4b|3', 'N|w3e|1|O', 'N|w4e|1|O'].join('\n'));
  assert.equal(rep.signature, T.hash(rep.canonical));
  // FNV-1a, 64 bit: the published test vectors
  assert.equal(T.hash(''), 'swt1-cbf29ce484222325'); assert.equal(T.hash('a'), 'swt1-af63dc4c8601ec8c'); assert.equal(T.hash('foobar'), 'swt1-85944171f73967e8');
  assert.equal(rep.signature, 'swt1-' + (() => { let h = 0xcbf29ce484222325n; for (const b of Buffer.from(rep.canonical, 'utf8')) h = BigInt.asUintN(64, (h ^ BigInt(b)) * 0x100000001b3n); return h.toString(16).padStart(16, '0'); })());
  // refinement of every wire, tapered or uniform, and another frequency leave an explicit graph's signature alone
  for (const [n, f] of [[11, F], [40, F], [-1, F], [10, 3.6], [10, 50.2]]) assert.equal(T.signature(teeSplit(n), f), rep.signature, n + ' @ ' + f);
});

/* ---------- 2. junction listing ---------- */
test('junction listing: ends, bends, a ground contact and open ends of a small ground-mounted model', () => {
  // a vertical from the ground (w1) with two radials from its foot... lifted: w2, w3 start at the top of w1, w4 continues w3
  const m = M([w(0, 0, 0, 0, 0, 5), w(0, 0, 5, 4, 0, 5), w(0, 0, 5, 0, 4, 5), w(0, 4, 5, 0, 8, 6)], ['w1b'], { ground: REAL });
  const rep = T.analyze(m, 7.1);
  assert.deepEqual(rep.junctions.map(j => [j.id, j.degree, j.kind, j.ground]), [['w1b', 1, 'ground', true], ['w1e+w2b+w3b', 3, 'ends', false], ['w3e+w4b', 2, 'ends', false]]);
  assert.deepEqual(rep.junctions[1].at, [0, 0, 5]); assert.deepEqual(rep.junctions[1].ends, ['w1e', 'w2b', 'w3b']);
  assert.deepEqual(rep.openEnds.map(o => o.end), ['w2e', 'w4e']); assert.deepEqual(rep.openEnds[1].at, [0, 8, 6]);
  assert.deepEqual(rep.counts, { junctions: 3, openEnds: 2, warnings: 0, advisories: 0, houseJunctions: 0, houseOpenEnds: 0 });
  assert.equal(rep.canonical, ['swt1', 'N|w1b|1|G', 'N|w1e+w2b+w3b|3', 'N|w2e|1|O', 'N|w3e+w4b|2', 'N|w4e|1|O'].join('\n'));
  assert.equal(rep.tolerance, 1e-5); assert.equal(rep.f, 7.1);
  // the height offset moves the antenna off the ground: the foot is then an open end, and "at" stays in model coordinates
  const up = T.analyze(Object.assign({}, m, { ground: Object.assign({}, REAL, { height: 3 }) }), 7.1);
  assert.deepEqual(up.openEnds.map(o => o.end), ['w1b', 'w2e', 'w4e']); assert.deepEqual(up.openEnds[0].at, [0, 0, 0]);
  assert.deepEqual(up.junctions.map(j => j.id), ['w1e+w2b+w3b', 'w3e+w4b']);
  // house wires (the wires after opts.userWires) are marked
  const h = T.analyze(m, 7.1, { userWires: 3 });
  assert.deepEqual(h.openEnds.map(o => [o.end, o.house]), [['w2e', false], ['w4e', true]]);
  assert.deepEqual(h.junctions.map(j => j.house), [false, false, false]);
  // and counted apart: w4 alone is a house wire, so its free end is the one house open end; with two house wires
  // (w3, w4) their own joint w3e+w4b is a house junction, and the branch on the user's w1 and w2 is not
  assert.deepEqual([h.counts.junctions, h.counts.houseJunctions, h.counts.openEnds, h.counts.houseOpenEnds], [3, 0, 2, 1]);
  const h2 = T.analyze(m, 7.1, { userWires: 2 });
  assert.deepEqual(h2.junctions.map(j => [j.id, j.house]), [['w1b', false], ['w1e+w2b+w3b', false], ['w3e+w4b', true]]);
  assert.deepEqual([h2.counts.junctions, h2.counts.houseJunctions, h2.counts.openEnds, h2.counts.houseOpenEnds], [3, 1, 2, 1]);
});

test('a wire lying on the ground is one ground entry, whatever its segment count', () => {
  const m = n => M([w(0, 0, 0, 0, 0, 5), w(0, 0, 0, 6, 0, 0, n)], ['w1b'], { ground: REAL });
  const a = T.analyze(m(6), 7.1), b = T.analyze(m(11), 7.1);
  assert.equal(a.canonical, ['swt1', 'N|w1b+w2b|2|G', 'N|w1e|1|O', 'N|w2e|1|G', 'N|w2*|G'].join('\n'));
  assert.equal(a.signature, b.signature);
  assert.deepEqual(a.junctions.find(j => j.id === 'w2*'), { id: 'w2*', at: a.junctions.find(j => j.id === 'w2*').at, degree: 2, kind: 'ground', ends: [], through: ['w2'], ground: true, house: false, nodes: 5 });
  assert.equal(b.junctions.find(j => j.id === 'w2*').nodes, 10);
  assert.deepEqual(a.warnings, []);
  // also with a single segment, where the wire has no mesh node inside: it lies on the ground all the same
  const one = T.analyze(m(1), 7.1);
  assert.equal(one.canonical, a.canonical); assert.equal(one.signature, a.signature);
  assert.deepEqual(one.junctions.find(j => j.id === 'w2*'), { id: 'w2*', at: [0, 0, 0], degree: 2, kind: 'ground', ends: [], through: ['w2'], ground: true, house: false, nodes: 0 });
  // so automatic segmentation, which gives a short wire on the ground one segment at 1.9 MHz and more at 28.5 MHz,
  // does not make the graph change with the frequency
  const auto = M([w(0, 0, 0, 0, 0, 5), w(0, 0, 0, 1.5, 0, 0, 0)], ['w1b'], { ground: REAL });
  assert.deepEqual([MM.buildMesh(auto, 1.9).wireSegs[1].length, MM.buildMesh(auto, 28.5).wireSegs[1].length > 1], [1, true]);
  assert.equal(T.across(auto, [1.9, 28.5]).same, true);
  const rep = T.analyze(auto, 1.9, { freqs: [1.9, 28.5] });
  assert.equal(rep.stable, true); assert.deepEqual(rep.warnings, []);
  // a wire that only touches the ground with one end is not such a wire
  const foot = T.analyze(M([w(0, 0, 0, 0, 0, 5, 1)], ['w1b'], { ground: REAL }), 7.1);
  assert.equal(foot.canonical, ['swt1', 'N|w1b|1|G', 'N|w1e|1|O'].join('\n'));
  // in free space there is no ground to lie on
  assert.ok(!T.analyze(Object.assign(m(1), { ground: FREE }), 7.1).canonical.includes('|G'));
});

/* ---------- 3. near misses, gaps, crossings, ground, ports ---------- */
// two collinear wires end to end, a gap g between w1e and w2b
const gapModel = (g, r, extra) => M([w(-5, 0, 0, 0, 0, 0, 0, r), w(g, 0, 0, 5, 0, 0, 0, r)], ['w1c'], extra);
test('wire ends: joined within the 10 µm grid, a near miss up to the radii (0.5 to 5 mm), a gap up to 5 mm or the radii, then nothing', () => {
  const cases = [[4e-6, 0.001, 'joined'], [6e-6, 0.001, 'near'], [5e-5, 0.001, 'near'], [0.001, 0.001, 'near'], [0.0019, 0.001, 'near'], [0.003, 0.001, 'gap'], [0.0049, 0.001, 'gap'], [0.0051, 0.001, 'none'], [0.01, 0.001, 'none'],
    [4e-4, 1e-4, 'near'], [6e-4, 1e-4, 'gap'], [0.004, 0.012, 'near'], [0.006, 0.012, 'gap'], [0.023, 0.012, 'gap'], [0.025, 0.012, 'none']];
  for (const junctions of [undefined, 'explicit']) for (const [g, r, kind] of cases) {
    const rep = T.analyze(gapModel(g, r, junctions ? { junctions } : {}), F), what = g + ' m, r ' + r + ', ' + (junctions || 'legacy');
    if (kind === 'joined') {
      assert.deepEqual(rep.junctions.map(j => j.id), ['w1e+w2b'], what); assert.deepEqual(rep.warnings, [], what); assert.deepEqual(rep.advisories, [], what);
      continue;
    }
    assert.deepEqual(rep.openEnds.map(o => o.end), ['w1b', 'w1e', 'w2b', 'w2e'], what + ': never joined');
    assert.deepEqual(codes(rep.warnings), kind === 'near' ? ['near-miss'] : [], what);
    assert.deepEqual(codes(rep.advisories), kind === 'gap' ? ['gap'] : [], what);
    const x = kind === 'near' ? rep.warnings[0] : kind === 'gap' ? rep.advisories[0] : null;
    if (x) { assert.equal(x.kind, 'ends'); assert.deepEqual(x.ends, ['w1e', 'w2b']); assert.deepEqual(x.wires, ['w1', 'w2']); near(x.distance, g, 1e-12); assert.match(x.text, /^w1e and w2b are [\d.]+ mm apart and not connected/); }
  }
  const dx = T.analyze(gapModel(5e-5, 0.0008), F).warnings[0];
  assert.equal(dx.text, 'w1e and w2b are 0.050 mm apart and not connected (closer than their radii together, 1.60 mm). If they should join, give them the same coordinates.');
  assert.equal(dx.short, 'w1e – w2b, 0.050 mm apart');
  assert.match(T.analyze(gapModel(4e-4, 1e-4), F).warnings[0].text, /\(closer than 0\.500 mm\)/);
  assert.equal(T.analyze(gapModel(0.003, 0.001), F).advisories[0].text, 'w1e and w2b are 3.00 mm apart and not connected: taken as an intentional gap.');
  // an open gap is the same graph whatever its width
  assert.equal(T.signature(gapModel(5e-5, 0.001), F), T.signature(gapModel(0.01, 0.001), F));
  assert.notEqual(T.signature(gapModel(5e-5, 0.001), F), T.signature(gapModel(4e-6, 0.001), F));
});

test('one report per pair of electrical nodes: an end beside a junction of three is one near miss', () => {
  // three wires meet at the origin; a fourth starts 50 µm above it (the grounded DX Commander's slip, in small)
  const m = M([w(-1, 0, 0, 0, 0, 0), w(0, 0, 0, 1, 0, 0), w(0, 0, 0, 0, 1, 0), w(0, 0, 5e-5, 0, 0, 2.5)], ['w1c']);
  const rep = T.analyze(m, 28.5);
  assert.equal(rep.warnings.length, 1);
  assert.deepEqual(rep.warnings[0].ends, ['w1e', 'w2b', 'w3b', 'w4b']);
  assert.match(rep.warnings[0].text, /^w1e\+w2b\+w3b and w4b are 0\.050 mm apart and not connected/);
  assert.equal(junctionAt(rep, [0, 0, 0]).degree, 3);
  assert.ok(rep.openEnds.some(o => o.end === 'w4b'));
});

test('a short wire between two junctions is not a gap, and wires that leave one point at a small angle are not near misses', () => {
  // w2 is a 4 mm jumper between the end of w1 and the begin of w3
  const jumper = M([w(-5, 0, 0, 0, 0, 0), w(0, 0, 0, 0.004, 0, 0, 1), w(0.004, 0, 0, 5, 0, 0)], ['w1c']);
  const a = T.analyze(jumper, F);
  assert.deepEqual(a.warnings, []); assert.deepEqual(a.advisories, []);
  // a narrow V from the origin: the far ends are 3 mm apart (an advisory), the ends are not "beside" the other leg
  const vee = M([w(0, 0, 0, 1, 0.0015, 0), w(0, 0, 0, 1, -0.0015, 0)], ['w1b']);
  const b = T.analyze(vee, F);
  assert.deepEqual(b.warnings, []); assert.deepEqual(codes(b.advisories), ['gap']); assert.deepEqual(b.advisories[0].ends, ['w1e', 'w2e']);
});

test('an end beside the inside of another wire: a mesh matter only where the mesh can join it, else a near miss or a gap', () => {
  // the T with the branch start moved sideways off the main wire by d
  const off = (d, n) => M([w(-7, 0, 0, -5, 0, 0, 4), w(-5, 0, 0, 5, 0, 0, n), w(0, d, 0, 1, 2, 3, 12)], ['w1c']);
  // 4 µm: the same 10 µm cell as the mesh node at the origin, so the mesh still decides
  for (const [n, connected] of [[20, true], [21, false]]) {
    const rep = T.analyze(off(4e-6, n), F);
    assert.deepEqual(codes(rep.warnings), ['mesh-junction']); assert.equal(rep.warnings[0].connected, connected);
    assert.equal(MM.buildMesh(off(4e-6, n), F).nodes.some(nd => nd.inc.length === 3), connected);
  }
  // 15 µm: no mesh node of w2 can share its cell: never joined, at any segment count, and said as a near miss
  for (const n of [20, 21, 22, 40]) {
    const rep = T.analyze(off(1.5e-5, n), F);
    assert.ok(!MM.buildMesh(off(1.5e-5, n), F).nodes.some(nd => nd.inc.length === 3));
    assert.deepEqual(codes(rep.warnings), ['near-miss']);
    assert.equal(rep.warnings[0].kind, 'end-on-wire'); assert.deepEqual(rep.warnings[0].ends, ['w3b']); assert.deepEqual(rep.warnings[0].wires, ['w2', 'w3']);
    near(rep.warnings[0].distance, 1.5e-5, 1e-12); near(rep.warnings[0].along, 5, 1e-9);
  }
  assert.equal(T.analyze(off(0.001, 21), F).warnings[0].text, 'w3b ends 1.00 mm from w2, 5 m from w2b, without touching it: not connected (closer than their radii together, 2.00 mm).');
  const gap = T.analyze(off(0.003, 21), F);
  assert.deepEqual(gap.warnings, []); assert.deepEqual(codes(gap.advisories), ['gap']);
  assert.equal(gap.advisories[0].text, 'w3b ends 3.00 mm from w2, 5 m from w2b, and is not connected: taken as an intentional gap.');
  const far = T.analyze(off(0.006, 21), F);
  assert.deepEqual(far.warnings, []); assert.deepEqual(far.advisories, []);
});

// two wires that cross at the origin, each at its own middle, the second lifted by dz. The source is at the centre of
// w2, which therefore always has a mesh node on the crossing; w1 has one for an even segment count only.
const cross = (n1, n2, dz = 0, extra) => M([w(-5, 0, 0, 5, 0, 0, n1), w(0, -4, dz, 0, 4, dz, n2)], ['w2c'], extra);
test('crossing wires: joined only where both have a mesh node on the crossing, and named either way; nothing is joined by the report', () => {
  for (const [n1, n2, connected] of [[10, 8, true], [9, 8, false], [11, 8, false], [20, 16, true]]) {
    const m = cross(n1, n2), mesh = MM.buildMesh(m, F), rep = T.analyze(m, F);
    assert.equal(mesh.nodes.some(nd => nd.inc.length === 4), connected, n1 + '/' + n2);
    assert.deepEqual(codes(rep.warnings), ['mesh-crossing'], n1 + '/' + n2);
    assert.equal(rep.warnings[0].connected, connected); assert.deepEqual(rep.warnings[0].wires, ['w1', 'w2']);
    assert.deepEqual(rep.warnings[0].at.map(v => +v.toFixed(9)), [0, 0, 0]);
    assert.match(rep.warnings[0].text, connected ? /^w1 and w2 cross at x 0, y 0, z 0 and are connected there only because/ : /^w1 and w2 cross at x 0, y 0, z 0 and are not connected/);
    assert.match(rep.warnings[0].text, /split both wires at the crossing\.$/);
    const j = rep.junctions.find(x => x.kind === 'mesh');
    if (connected) { assert.equal(j.id, 'w1*+w2*'); assert.equal(j.degree, 4); assert.deepEqual(j.through, ['w1', 'w2']); assert.deepEqual(j.ends, []); assert.deepEqual(j.at, [0, 0, 0]); }
    else assert.equal(j, undefined);
  }
  assert.equal(T.signature(cross(10, 8), F), T.signature(cross(20, 16), F));
  assert.deepEqual(T.compare(T.analyze(cross(10, 8), F), T.analyze(cross(11, 8), F)), { same: false, onlyA: ['N|w1*+w2*|4'], onlyB: [] });
  // lifted clear of the axis: 1 mm is inside the radii (a near miss), 3 mm a gap, 6 mm nothing; never joined
  const lifted = dz => T.analyze(cross(10, 8, dz), F);
  assert.deepEqual(codes(lifted(0.001).warnings), ['near-miss']); assert.equal(lifted(0.001).warnings[0].kind, 'crossing');
  assert.equal(lifted(0.001).warnings[0].text, 'w1 and w2 pass 1.00 mm apart at x 0, y 0, z 0.0005 without a junction: not connected (closer than their radii together, 2.00 mm).');
  assert.deepEqual(codes(lifted(0.003).advisories), ['gap']); assert.deepEqual(lifted(0.003).warnings, []);
  assert.deepEqual(lifted(0.006).warnings.concat(lifted(0.006).advisories), []);
  for (const dz of [0.001, 0.003, 0.006]) assert.ok(!MM.buildMesh(cross(10, 8, dz), F).nodes.some(nd => nd.inc.length > 2));
});

test('ground: a foot on the ground is earthed; just above it (within the radius, 0.5 to 5 mm) it is not, and that is a warning', () => {
  const foot = (z, r = 0.001) => M([w(0, 0, z, 0, 0, 10, 0, r)], ['w1b'], { ground: REAL });
  assert.deepEqual(T.analyze(foot(0), 7.1).junctions.map(j => [j.id, j.kind]), [['w1b', 'ground']]);
  assert.deepEqual(T.analyze(foot(5e-5), 7.1).junctions.map(j => [j.id, j.kind]), [['w1b', 'ground']], 'within the 0.1 mm contact tolerance');
  for (const [z, r, warn] of [[2e-4, 0.001, true], [8e-4, 0.001, true], [1.2e-3, 0.001, false], [4e-4, 1e-4, true], [6e-4, 1e-4, false], [0.004, 0.02, true], [0.006, 0.02, false], [0.05, 0.001, false]]) {
    const rep = T.analyze(foot(z, r), 7.1), g = byCode(rep.warnings, 'near-ground');
    assert.deepEqual(rep.openEnds.map(o => o.end), ['w1b', 'w1e'], z + ': not earthed');
    assert.equal(g.length, warn ? 1 : 0, z + ' m, r ' + r);
    if (warn) { assert.deepEqual(g[0].ends, ['w1b']); near(g[0].distance, z, 1e-12); }
  }
  assert.equal(byCode(T.analyze(foot(2e-4), 7.1).warnings, 'near-ground')[0].text, 'w1b is 0.200 mm above the ground and does not touch it: not earthed. A wire end is earthed within 0.100 mm of the ground.');
  // free space has no ground to miss
  assert.deepEqual(byCode(T.analyze(Object.assign(foot(2e-4), { ground: FREE }), 7.1).warnings, 'near-ground'), []);
});

test('ports on an open wire end: a load there does nothing and the solver does not say so; the report does', () => {
  // Astra's control: a 1 kΩ load on the free end w2e changes nothing at all
  const base = teeSplit(10), loaded = teeSplit(10, { loads: [{ pos: 'w4e', type: 1, R: 1000, X: 0, L: 0, C: 0, Q: 0 }] });
  const a = MM.solve(base, F), b = MM.solve(loaded, F);
  assert.equal(b.sources[0].R, a.sources[0].R); assert.equal(b.sources[0].X, a.sources[0].X);
  assert.deepEqual(b.warnings, []);
  const rep = T.analyze(loaded, F);
  assert.deepEqual(codes(rep.warnings), ['open-port']);
  assert.deepEqual([rep.warnings[0].kind, rep.warnings[0].index, rep.warnings[0].pos, rep.warnings[0].ends], ['load', 1, 'w4e', ['w4e']]);
  assert.equal(rep.warnings[0].text, 'Load 1 (w4e) is on an open wire end: no current flows there, so it has no effect.');
  // a load at a junction, at a wire centre or on a ground contact is fine
  for (const pos of ['w4b', 'w2c', 'w2e']) assert.deepEqual(T.analyze(teeSplit(10, { loads: [{ pos, type: 1, R: 50, X: 0 }] }), F).warnings, [], pos);
  // a source on an open end: the solver warns when it solves, the report says it without a solve
  const src = T.analyze(teeSplit(10, { sources: [{ pos: 'w2c', phase: 0, mag: 1, ratio: 1 }, { pos: 'w1b', phase: 0, mag: 1, ratio: 1 }] }), F);
  assert.deepEqual(src.warnings.map(x => [x.code, x.kind, x.index, x.text]), [['open-port', 'source', 2, 'Source 2 (w1b) is on an open wire end and cannot be fed.']]);
  // solverWarns: the solver gives that one itself ("Source w1b sits on a free wire end ..."), so a display that shows
  // the solver's warnings beside the report can leave it out. Never for a load: the solver says nothing there.
  const two = teeSplit(10, { sources: [{ pos: 'w2c', phase: 0, mag: 1, ratio: 1 }, { pos: 'w1b', phase: 0, mag: 1, ratio: 1 }] });
  assert.equal(src.warnings[0].solverWarns, true);
  assert.deepEqual(MM.solve(two, F).warnings, ['Source w1b sits on a free wire end and cannot be fed.']);
  assert.ok(!('solverWarns' in rep.warnings[0]), 'a load');
  // a transmission line on that free end changes nothing in that: the solver leaves the line out and warns of both
  const line = teeSplit(10, { sources: [{ pos: 'w2c', phase: 0, mag: 1, ratio: 1 }, { pos: 'w1b', phase: 0, mag: 1, ratio: 1 }], tls: [{ p1: 'w1b', p2: 'w3e', z0: 50, vf: 1, len: 3 }] });
  assert.deepEqual(T.analyze(line, F).warnings.filter(x => x.code === 'open-port').map(x => [x.kind, x.pos, x.solverWarns]), [['source', 'w1b', true]]);
  assert.deepEqual(MM.solve(line, F).warnings, ['Transmission line 1 (w1b to w3e) needs two different points on wires, not free wire ends. It was left out.', 'Source w1b sits on a free wire end and cannot be fed.']);
});

test('nothing is changed by the report: the model and the mesh are left as they were', () => {
  const m = tee(20), before = JSON.stringify(m), mesh = MM.buildMesh(m, F);
  const shape = JSON.stringify({ n: mesh.nodes.map(nd => [nd.p, nd.inc, nd.ground]), s: mesh.segs.map(s => [s.n0, s.n1, s.wire]), b: mesh.bases.length });
  T.ofMesh(m, mesh); T.scan(m); T.analyze(m, F);
  assert.equal(JSON.stringify(m), before);
  assert.equal(JSON.stringify({ n: mesh.nodes.map(nd => [nd.p, nd.inc, nd.ground]), s: mesh.segs.map(s => [s.n0, s.n1, s.wire]), b: mesh.bases.length }), shape);
});

test('across frequencies: automatic segmentation joins the T at one frequency and not at another, and the report names it', () => {
  // the same T with automatic uniform segmentation (Seg 0) on the main wire: its count follows the frequency
  const m = M([w(-7, 0, 0, -5, 0, 0, 4), w(-5, 0, 0, 5, 0, 0, 0), w(0, 0, 0, 1, 2, 3, 12)], ['w1c']);
  const counts = f => MM.buildMesh(m, f).wireSegs[1].length;
  const even = 14.9, odd = 14.175, freqs = [14.9, 14.175, 22.4, 50.2];
  assert.deepEqual(freqs.map(counts), [20, 19, 30, 67]);
  const ac = T.across(m, [even, odd]);
  assert.equal(ac.same, false);
  assert.deepEqual(ac.signatures.map(s => s.f), [even, odd]); assert.notEqual(ac.signatures[0].signature, ac.signatures[1].signature);
  assert.deepEqual(ac.diff, { a: even, b: odd, onlyA: ['N|w2*+w3b|3'], onlyB: ['N|w3b|1|O'] });
  assert.equal(ac.text, 'The wires are joined differently at ' + even + ' MHz and ' + odd + ' MHz: w3b on w2 only at ' + even + ' MHz. Results at these frequencies are for different antennas.');
  const same = T.across(teeSplit(0), freqs);
  assert.deepEqual([same.same, same.diff, same.text], [true, null, '']);
  assert.equal(new Set(same.signatures.map(s => s.signature)).size, 1);
});

test('brief: each kind in full up to three, then one line for the rest; describe: junction ids in words', () => {
  // a boom along x crossed at its axis by seven elements
  const wires = [w(-1, 0, 0, 7, 0, 0, 0, 0.01)];
  for (let k = 0; k < 7; k++) wires.push(w(k, -0.5, 0, k, 0.5, 0, 0, 0.002));
  const rep = T.analyze(M(wires, ['w2c']), 144.3);
  assert.deepEqual(codes(rep.warnings), new Array(7).fill('mesh-crossing'));
  const lines = T.brief(rep.warnings);
  assert.equal(lines.length, 4);
  assert.deepEqual(lines.slice(0, 3), rep.warnings.slice(0, 3).map(x => x.text));
  assert.match(lines[3], /^… and 4 more of that kind: w1 × w5 cross, (not joined|joined by the mesh only); w1 × w6 cross, .*; w1 × w7 cross, .*; w1 × w8 cross, .*\.$/);
  assert.equal(T.brief(rep.warnings, 10).length, 7);
  assert.deepEqual(T.brief([]), []);
  assert.equal(T.describe('w2*+w3b'), 'w3b on w2'); assert.equal(T.describe('w1*+w2*'), 'w1 across w2'); assert.equal(T.describe('w1e+w2b'), 'w1e+w2b');
});

test('large models stay fast: 3000 wires in a grid are searched in well under a second', () => {
  const wires = [];
  for (let i = 0; i < 39; i++) for (let j = 0; j < 39; j++) { wires.push(w(i, j, 5, i + 1, j, 5, 1)); wires.push(w(i, j, 5, i, j + 1, 5, 1)); }
  const m = M(wires.slice(0, 3000), ['w1c']), t0 = process.hrtime.bigint();
  const sc = T.scan(m), mesh = MM.buildMesh(m, 3.6), rep = T.ofMesh(m, mesh, { scan: sc });
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.equal(sc.capped, false);
  assert.deepEqual(rep.warnings, []); assert.deepEqual(rep.advisories, []);
  assert.ok(rep.counts.junctions > 1400 && rep.junctions.length === T.LIST_MAX, 'lists are capped, counts are not: ' + JSON.stringify(rep.counts));
  assert.ok(ms < 1500, ms + ' ms');
});

test('analyze with opts.freqs: a graph that changes over the model\'s frequencies is the first warning, with every signature', () => {
  const m = M([w(-7, 0, 0, -5, 0, 0, 4), w(-5, 0, 0, 5, 0, 0, 0), w(0, 0, 0, 1, 2, 3, 12)], ['w1c']);
  const rep = T.analyze(m, 14.9, { freqs: [14.175, 14.9, 22.4] });
  assert.equal(rep.stable, false);
  assert.deepEqual(rep.frequencies.map(x => x.f), [14.9, 14.175, 22.4], 'the analysed frequency first, then the others once');
  assert.equal(rep.frequencies[0].signature, rep.signature); assert.equal(rep.frequencies[2].signature, rep.signature); assert.notEqual(rep.frequencies[1].signature, rep.signature);
  assert.deepEqual(codes(rep.warnings), ['frequency-dependent', 'mesh-junction']);
  assert.equal(rep.counts.warnings, 2);
  const x = rep.warnings[0];
  assert.equal(x.text, 'The wires are joined differently at 14.9 MHz and 14.175 MHz: w3b on w2 only at 14.9 MHz. Results at these frequencies are for different antennas.');
  assert.equal(x.short, 'joined differently at 14.9 and 14.175 MHz');
  assert.deepEqual([x.a, x.b, x.onlyA, x.onlyB], [14.9, 14.175, ['N|w2*+w3b|3'], ['N|w3b|1|O']]);
  // one graph on every frequency: stable, no such warning; without opts.freqs the report has neither field
  const ok = T.analyze(teeSplit(0), 14.9, { freqs: [14.175, 22.4] });
  assert.equal(ok.stable, true); assert.equal(ok.frequencies.length, 3); assert.deepEqual(ok.warnings, []);
  const plainRep = T.analyze(m, 14.9);
  assert.ok(!('stable' in plainRep) && !('frequencies' in plainRep));
  // the explicit rule keeps the graph: stable, and only the advisory
  const ex = T.analyze(Object.assign({}, m, { junctions: 'explicit' }), 14.9, { freqs: [14.175, 22.4] });
  assert.equal(ex.stable, true); assert.deepEqual(ex.warnings, []); assert.deepEqual(codes(ex.advisories), ['open-tee']);
});

test('analyze with opts.freqs builds one mesh per frequency: the analysed frequency is not meshed a second time', () => {
  const m = M([w(-7, 0, 0, -5, 0, 0, 4), w(-5, 0, 0, 5, 0, 0, 0), w(0, 0, 0, 1, 2, 3, 12)], ['w1c']);
  const real = MM.solvedMesh, seen = [];
  MM.solvedMesh = (model, f, budget) => { seen.push(f); return real(model, f, budget); };
  try {
    const rep = T.analyze(m, 14.9, { freqs: [14.175, 14.9, 22.4, 14.175] });
    assert.deepEqual(seen, [14.9, 14.175, 22.4]);
    assert.deepEqual(rep.frequencies.map(x => x.f), [14.9, 14.175, 22.4]);
    assert.equal(rep.frequencies[0].signature, rep.signature);
    seen.length = 0;
    // across on its own meshes every frequency it is given, once
    assert.equal(T.across(m, [14.9, 22.4]).same, true);
    assert.deepEqual(seen, [14.9, 22.4]);
  } finally { MM.solvedMesh = real; }
});

/* A wire with a source or load at its centre always has a mesh node at its exact centre (engine.js buildMesh forces an
 * even segment count there). A wire end on that node, e.g. a feed line drawn from the middle of a centre-fed dipole,
 * is joined at every segmentation: a junction, kind 'centre', and not a warning. */
test('a T on the centre of a centre-fed wire is joined at every segmentation: a junction of kind "centre", no warning', () => {
  const dip = (n, extra, src = ['w1c']) => M([w(-5, 0, 10, 5, 0, 10, n), w(0, 0, 10, 0, 0, 2, 8)], src, extra);
  const sigs = new Set();
  for (const n of [0, -1, 7, 8, 21, 40]) for (const f of [3.6, 14.175, 28.5]) {
    const m = dip(n), mesh = MM.buildMesh(m, f);
    assert.equal(mesh.wireSegs[0].length % 2, 0, 'an even count on the fed wire, also when ' + n + ' was asked');
    const rep = T.ofMesh(m, mesh);
    assert.deepEqual(rep.warnings, [], n + ' segments, ' + f + ' MHz'); assert.deepEqual(rep.advisories, []);
    assert.deepEqual(rep.junctions.map(j => [j.id, j.degree, j.kind, j.ends, j.through]), [['w1*+w2b', 3, 'centre', ['w2b'], ['w1']]]);
    sigs.add(rep.signature);
  }
  assert.equal(sigs.size, 1);
  assert.equal(T.across(dip(0), [1.9, 3.6, 7.1, 14.175, 28.5, 50.2]).same, true);
  // a load at the centre holds the node as well
  const loaded = M([w(-5, 0, 10, 5, 0, 10, 7), w(0, 0, 10, 0, 0, 2, 8)], ['w2c'], { loads: [{ pos: 'w1c', type: 'R', R: 50, X: 0 }] });
  assert.deepEqual(T.analyze(loaded, F).junctions.map(j => [j.id, j.kind]), [['w1*+w2b', 'centre']]);
  assert.deepEqual(T.analyze(loaded, F).warnings, []);
});

test('the centre is held only by a source or load there: a line end, a one-sided taper or another point on the wire still depend on the mesh', () => {
  const dip = (n, src, extra) => M([w(-5, 0, 10, 5, 0, 10, n), w(0, 0, 10, 0, 0, 2, 8)], src, extra);
  // no port at the centre of w1: joined for an even count only
  assert.deepEqual(byCode(T.analyze(dip(8, ['w2c']), F).warnings, 'mesh-junction').map(x => [x.connected, x.short]), [[true, 'w2b on w1, joined by the mesh only']]);
  assert.deepEqual(byCode(T.analyze(dip(7, ['w2c']), F).warnings, 'mesh-junction').map(x => x.connected), [false]);
  assert.equal(T.analyze(dip(8, ['w2c']), F).junctions[0].kind, 'mesh');
  // a transmission line end at the centre does not force the node (engine.js: sources and loads only)
  const line = M([w(-5, 0, 10, 5, 0, 10, 7), w(0, 0, 10, 0, 0, 2, 8), w(-5, 3, 10, 5, 3, 10, 0)], ['w3c'], { tls: [{ p1: 'w3c', p2: 'w1c', z0: 50, vf: 1, len: 3 }] });
  assert.deepEqual(codes(T.analyze(line, F).warnings), ['mesh-junction']);
  // taper at one end only (segment modes -2 and -3): no node at the centre is promised
  for (const mode of [-2, -3]) {
    const rep = T.analyze(dip(mode, ['w1c']), F);
    assert.ok(rep.junctions.every(j => j.kind !== 'centre'), 'mode ' + mode);
    assert.deepEqual(codes(rep.warnings), ['mesh-junction'], 'mode ' + mode);
  }
  // a branch elsewhere on a centre-fed wire is as mesh-dependent as on any wire
  const off = n => M([w(-5, 0, 10, 5, 0, 10, n), w(2.5, 0, 10, 2.5, 0, 2, 8)], ['w1c']);
  assert.deepEqual(byCode(T.analyze(off(8), F).warnings, 'mesh-junction').map(x => x.connected), [true]);
  assert.deepEqual(byCode(T.analyze(off(10), F).warnings, 'mesh-junction').map(x => x.connected), [false]);
  assert.equal(T.analyze(off(8), F).junctions[0].kind, 'mesh');
  // the explicit rule joins wire ends only: the centre T is open there too, and said as an advisory
  const ex = T.analyze(dip(8, ['w1c'], { junctions: 'explicit' }), F);
  assert.deepEqual(ex.junctions, []); assert.deepEqual(ex.warnings, []); assert.deepEqual(codes(ex.advisories), ['open-tee']);
});

test('two centre-fed wires that cross at their centres are joined at every segmentation; with one of them unfed it depends on the mesh', () => {
  const X = (n1, n2, src) => M([w(-5, 0, 10, 5, 0, 10, n1), w(0, -5, 10, 0, 5, 10, n2)], src);
  for (const [n1, n2] of [[0, 0], [7, 9], [8, 10], [-1, 21]]) {
    const rep = T.analyze(X(n1, n2, ['w1c', 'w2c']), F);
    assert.deepEqual(rep.junctions.map(j => [j.id, j.degree, j.kind]), [['w1*+w2*', 4, 'centre']], n1 + ', ' + n2);
    assert.deepEqual(rep.warnings, []);
  }
  assert.deepEqual(byCode(T.analyze(X(8, 10, ['w2c']), F).warnings, 'mesh-crossing').map(x => x.connected), [true]);
  assert.deepEqual(byCode(T.analyze(X(7, 10, ['w2c']), F).warnings, 'mesh-crossing').map(x => x.connected), [false]);
  assert.equal(T.analyze(X(8, 10, ['w2c']), F).junctions[0].kind, 'mesh');
});
