/* Electrical topology of the built-in examples and bundled .maa files (topology.js: SWTopology).
 * Run from the repository root:  node --test tests/
 * 1. Reproduction: the built-in "DX Commander vertical, fed against the ground" starts its 2.49 m (10 m band) element
 *    50 µm above the hub corner. It is not connected, carries no current at its foot, and the solver says nothing. The
 *    report names it. The built-in is left as it is; what the connection would change is pinned beside it.
 * 2. The external "DX Commander 16 radials.maa" is a separate matter: all six elements are on their corners, no near miss.
 * 3. Every built-in and bundled file: what the report says today, so a new slip in a preset is seen.
 * 4. Saved links made before this work (tests/fixtures/topology-*.share): the same bytes back, the same solve. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const zlib = require('node:zlib');
const ROOT = path.join(__dirname, '..');
['engine.js', 'hexgen.js', 'structgen.js', 'efhwgen.js', 'share.js', 'topology.js'].forEach(f => require(path.join(ROOT, f)));
const { MM, WMStruct, SWShare, SWTopology: T } = globalThis;
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
function section(start, end) {
  const i = html.indexOf(start), j = html.indexOf(end, i);
  assert.ok(i >= 0 && j > i, 'section ' + start);
  return html.slice(i, j);
}
const plain = v => JSON.parse(JSON.stringify(v));
const app = vm.createContext({ MM, WMStruct, hexbeamFromTable: globalThis.hexbeamFromTable, rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL, rfGuruEfoc29: globalThis.rfGuruEfoc29, clone: o => JSON.parse(JSON.stringify(o)), $: () => ({ appendChild() {} }), document: { createElement: () => ({}) } });
vm.runInContext(section('const NF_MODES', '/* ---------------- worker') + section('// G3TXQ dimension table', "$('#exampleSel').onchange"), app);
const EXAMPLES = vm.runInContext('EXAMPLES', app);
const build = ex => plain(vm.runInContext('(ex => ex.build === "hextable" ? hexTableModel(ex.centre, ex.tuned) : ex.maa ? modelFromMAA(ex.maa) : clone(ex))', app)(ex));
const numeric = m => { app.__m = plain(m); return plain(vm.runInContext('S.model = normalize(__m); numericModel()', app)); };
const fromFile = f => plain(vm.runInContext('modelFromMAA', app)(fs.readFileSync(path.join(ROOT, 'models', f), 'utf8')));
const example = name => { const ex = EXAMPLES.find(e => e.name === name); assert.ok(ex, name); return ex; };
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ' got ' + a + ', expected ' + b + ' ± ' + tol);
const codes = list => list.map(x => x.code);
// |current at the foot (begin) of a wire| / |feed current|
const footCurrent = (r, wire) => { const h = 2 * r.mesh.wireSegs[wire][0], s = r.sources[0]; return Math.hypot(r.halfRe[h], r.halfIm[h]) / Math.hypot(s.Ir, s.Ii); };
const degrees = mesh => { const d = {}; mesh.nodes.forEach(n => { d[n.inc.length] = (d[n.inc.length] || 0) + 1; }); return d; };

const GROUNDED = 'DX Commander vertical, fed against the ground', RADIALS = 'DX Commander vertical, 16 × 5 m radials';

/* ---------- 1. the grounded DX Commander ---------- */
test('reproduction: the grounded DX Commander leaves its 10 m element 50 µm off the hub corner, with no current at its foot and no solver warning', () => {
  const m = numeric(build(example(GROUNDED)));
  assert.equal(m.wires.length, 19);
  // the corner shared by w1 (end), w2 (begin) and w8 (begin), and the foot of w12, the 2.49 m element
  for (const [i, e] of [[0, 2], [1, 1], [7, 1]]) assert.deepEqual([m.wires[i]['x' + e], m.wires[i]['y' + e], m.wires[i]['z' + e]], [0.06, 0.1, 0.00995], 'w' + (i + 1));
  assert.deepEqual([m.wires[11].x1, m.wires[11].y1, m.wires[11].z1, m.wires[11].z2], [0.06, 0.1, 0.01, 2.5]);
  assert.equal(m.wires[11].r, 0.0008);
  for (const [f, R, X] of [[7.15, 40.888, 10.385], [28.5, 32.658, -118.794]]) {
    const r = MM.solve(m, f);
    near(r.sources[0].R, R, 0.002, f + ' MHz R'); near(r.sources[0].X, X, 0.002, f + ' MHz X');
    assert.equal(footCurrent(r, 11), 0, f + ' MHz: the foot of w12 is a free end');
    assert.ok(footCurrent(r, 10) > 0.01, 'its neighbour w11 is connected');
    // the solver's one warning is about the wires that touch the ground; it does not name w12 or any junction
    assert.equal(r.warnings.length, 1); assert.match(r.warnings[0], /^Wires touching the ground \(w1, w2, w3, w4, w5, w6 …\)/); assert.doesNotMatch(r.warnings[0], /w12|junction|apart/);
    // five corners join four wires, this one three
    assert.equal(degrees(r.mesh)[4], 5); assert.equal(degrees(r.mesh)[3], 1);
  }
});

test('the report names the grounded DX Commander near miss, once, and joins nothing', () => {
  const m = numeric(build(example(GROUNDED)));
  for (const f of [7.15, 28.5]) {
    const rep = T.analyze(m, f, { userWires: 19 });
    assert.equal(rep.mode, 'legacy');
    assert.deepEqual(codes(rep.warnings), ['near-miss']); assert.deepEqual(rep.advisories, []);
    const x = rep.warnings[0];
    assert.equal(x.kind, 'ends'); assert.deepEqual(x.ends, ['w1e', 'w2b', 'w8b', 'w12b']); assert.deepEqual(x.wires, ['w1', 'w2', 'w8', 'w12']);
    near(x.distance, 5e-5, 1e-12);
    assert.equal(x.text, 'w1e+w2b+w8b and w12b are 0.050 mm apart and not connected (closer than their radii together, 1.60 mm). If they should join, give them the same coordinates.');
    assert.equal(x.short, 'w1e+w2b+w8b – w12b, 0.050 mm apart');
    const corner = rep.junctions.find(j => j.id === 'w1e+w2b+w8b');
    assert.deepEqual([corner.degree, corner.kind, corner.at], [3, 'ends', [0.06, 0.1, 0.00995]]);
    assert.equal(rep.junctions.filter(j => j.degree === 4).length, 5);
    assert.ok(rep.openEnds.some(o => o.end === 'w12b'), 'w12b is an open end');
    assert.deepEqual(rep.junctions.filter(j => j.kind === 'ground').map(j => j.id), ['w19e'], 'the feed wire meets the ground');
    assert.ok(rep.canonical.includes('\nN|w12b|1|O\n') && rep.canonical.includes('\nN|w1e+w2b+w8b|3\n'));
  }
  assert.equal(T.across(m, [7.15, 10.125, 14.175, 18.1, 21.2, 24.94, 28.5], { userWires: 19 }).same, true, 'the same graph on every band');
});

test('the intended connection, documented and not applied: w12 on the corner would change every band', () => {
  const stock = numeric(build(example(GROUNDED)));
  // the one-coordinate repair: the foot of w12 on the corner its neighbours share
  const fixed = plain(stock); fixed.wires[11].z1 = 0.00995;
  const rep = T.analyze(fixed, 28.5, { userWires: 19 });
  assert.deepEqual(rep.warnings, []); assert.deepEqual(rep.advisories, []);
  assert.deepEqual(rep.junctions.find(j => j.id === 'w1e+w2b+w8b+w12b').degree, 4);
  assert.equal(rep.junctions.filter(j => j.degree === 4).length, 6);
  assert.deepEqual(T.compare(T.analyze(stock, 28.5), rep), { same: false, onlyA: ['N|w1e+w2b+w8b|3', 'N|w12b|1|O'], onlyB: ['N|w1e+w2b+w8b+w12b|4'] });
  const a = MM.solve(stock, 28.5), b = MM.solve(fixed, 28.5);
  near(a.sources[0].R, 32.658, 0.002); near(a.sources[0].X, -118.794, 0.002);
  near(b.sources[0].R, 5.954, 0.002); near(b.sources[0].X, -81.387, 0.002);       // SWR 10.73 -> 30.74 at 50 Ω
  near(footCurrent(b, 11), 1.2763, 0.0005, 'foot current of the connected w12 over the feed current');
  // 40 m moves too (0.18 Ω): a repair is not a change that leaves the built-in's results alone on any band
  const a40 = MM.solve(stock, 7.15).sources[0], b40 = MM.solve(fixed, 7.15).sources[0];
  near(b40.R, 40.986, 0.002); near(b40.X, 10.236, 0.002);
  near(Math.hypot(a40.R - b40.R, a40.X - b40.X), 0.178, 0.002);
});

/* ---------- 2. the external 16-radial file ---------- */
test('the external "DX Commander 16 radials.maa" has no near miss: six elements on six corners, sixteen radials on one node', () => {
  const edit = fromFile('DX Commander 16 radials.maa'), m = numeric(edit);
  assert.equal(m.wires.length, 35);
  const rep = T.analyze(m, 7.15, { userWires: 35 });
  assert.deepEqual(rep.warnings, []); assert.deepEqual(rep.advisories, []);
  assert.deepEqual(rep.counts, { junctions: 8, openEnds: 22, warnings: 0, advisories: 0, houseJunctions: 0, houseOpenEnds: 0 });
  assert.deepEqual(rep.junctions.map(j => j.degree).sort((a, b) => a - b), [4, 4, 4, 4, 4, 4, 7, 17]);
  assert.ok(rep.junctions.every(j => j.kind === 'ends'), 'every junction is made of wire ends');
  // the six elements start on the six hub corners: each corner joins two hub sides, one spoke and one element
  const mesh = MM.buildMesh(m, 7.15);
  assert.deepEqual(degrees(mesh), { 1: 22, 2: 379, 4: 6, 7: 1, 17: 1 });
  // no two distinct wire ends closer than the feed stub is long
  const ends = m.wires.flatMap(w => [[w.x1, w.y1, w.z1], [w.x2, w.y2, w.z2]]);
  let least = Infinity;
  for (let a = 0; a < ends.length; a++) for (let b = a + 1; b < ends.length; b++) { const d = Math.hypot(ends[a][0] - ends[b][0], ends[a][1] - ends[b][1], ends[a][2] - ends[b][2]); if (d > 0 && d < least) least = d; }
  near(least, 0.06, 1e-9);
  assert.equal(T.across(m, [7.15, 14.175, 28.5]).same, true);
  for (const [f, R, X] of [[7.15, 48.525, -17.562], [14.175, 41.726, 5.899], [28.5, 21.264, -80.526]]) {
    const s = MM.solve(m, f).sources[0];
    near(s.R, R, 0.002, f + ' MHz R'); near(s.X, X, 0.002, f + ' MHz X');
  }
  // the built-in of the same antenna has the same graph; the grounded built-in is a different model with the slip
  const builtin = numeric(build(example(RADIALS)));
  assert.equal(T.signature(builtin, 7.15), rep.signature);
  assert.notEqual(T.signature(numeric(build(example(GROUNDED))), 7.15), rep.signature);
});

/* ---------- 3. every built-in and bundled file ---------- */
const CROSS = (a, list) => list.map(b => (a < b ? 'w' + a + ' × w' + b : 'w' + b + ' × w' + a) + ' cross, not joined');
const YAGI = CROSS(10, [1, 2, 4, 5, 6, 7, 8]).concat(CROSS(13, [14, 15, 17, 18, 19, 20, 21, 22]));
// name -> the short lines of its warnings; everything else has none. The only advisories are gaps (the dual-band
// Yagi's driven element 10 mm off the boom axis and its boom end 15 mm from an element): open, and taken as meant.
// the RF.Guru VertX presets join at wire ends only: A, B and C as their supplied links are, and D (designed here) the same
const VERTX = new Set(['RF.Guru VertX A, original layout', 'RF.Guru VertX B, 10 m wire sloped out', 'RF.Guru VertX C, no 40/80 m wires, 15 and 10 m wires sloped out', 'RF.Guru VertX D, 20–10 m']);
const KNOWN = new Map([
  [GROUNDED, ['w1e+w2b+w8b – w12b, 0.050 mm apart']],
  // w1 (below the transformer) and w3 (the radiator) cross beside the 0.2 m link w4 that carries the loads
  ['EFHW-8010 end-fed half-wave, 80–10 m, inverted V', ['w1 × w3 cross, not joined']],
  ['file EFHW-8010.maa', ['w1 × w3 cross, not joined']],
  // the parasitic elements run through the axis of the boom wires w10 and w13
  ['Dual-band Yagi pair, 2 m and 70 cm, on a mast', YAGI],
  ['file Dual-band Yagi pair 2 m 70 cm.maa', YAGI]
]);
test('every built-in example and bundled .maa: three known findings, silence elsewhere, one graph on all of a model\'s bands', () => {
  const items = EXAMPLES.map(ex => ({ name: ex.name, edit: build(ex) })).concat(fs.readdirSync(path.join(ROOT, 'models')).filter(f => f.endsWith('.maa')).map(f => ({ name: 'file ' + f, edit: fromFile(f) })));
  assert.ok(items.length >= 50);
  const seen = new Set();
  for (const it of items) {
    const m = numeric(it.edit), user = it.edit.wires.length, freqs = [+it.edit.freq].concat(it.edit.bands || []).filter((f, i, a) => a.indexOf(f) === i);
    const sc = T.scan(m, { userWires: user }), rep = T.analyze(m, freqs[0], { userWires: user, scan: sc });
    assert.equal(rep.mode, VERTX.has(it.name) ? 'explicit' : 'legacy', it.name);
    assert.deepEqual(rep.warnings.map(x => x.short), KNOWN.get(it.name) || [], it.name);
    assert.ok(rep.advisories.every(x => x.code === 'gap') && rep.advisories.length <= (/Yagi pair/.test(it.name) ? 4 : 0), it.name + ': ' + rep.advisories.map(x => x.short).join('; '));
    assert.ok(!rep.warnings.some(x => x.connected), it.name + ': nothing is joined by the mesh alone');
    assert.ok(rep.junctions.every(j => j.kind !== 'mesh'), it.name);
    assert.equal(T.across(m, freqs, { userWires: user, scan: sc }).same, true, it.name + ' at ' + freqs.join(', ') + ' MHz');
    // with no joint made by the mesh, the opt-in rule ("junctions at wire ends only") builds the very same mesh
    const ends = Object.assign(plain(m), { junctions: 'explicit' }), shape = mesh => JSON.stringify([mesh.nodes.length, mesh.segs.map(s => [s.n0, s.n1, s.wire])]);
    for (const f of freqs) assert.equal(shape(MM.solvedMesh(ends, f)), shape(MM.solvedMesh(m, f)), it.name + ': the mesh at wire ends only, ' + f + ' MHz');
    if (KNOWN.has(it.name)) seen.add(it.name);
  }
  assert.deepEqual([...seen].sort(), [...KNOWN.keys()].sort());
});

/* ---------- 4. saved links ---------- */
const payloadOf = hash => zlib.inflateRawSync(Buffer.from(hash.slice('#sw=1.d.'.length), 'base64url')).toString('utf8');
const fixture = name => new URL(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', name), 'utf8').trim()).hash;
test('a link saved from the grounded DX Commander before this work: the same payload back, the same model, the same solve and now the warning', async () => {
  const hash = fixture('topology-dx-commander-grounded.share');
  assert.match(hash, /^#sw=1\.d\.[A-Za-z0-9_-]+$/);
  const s = await SWShare.decode(hash);
  assert.equal(s.calcFreq, 28.5);
  assert.ok(!('junctions' in s.model), 'an old link carries no junction rule');
  // the bytes a fresh Share makes of it are the bytes of the old link's payload
  assert.equal(payloadOf(await SWShare.encode({ model: s.model, calcFreq: s.calcFreq, view: s.view })), payloadOf(hash));
  assert.deepEqual(Object.keys(JSON.parse(payloadOf(hash)).model), ['name', 'freq', 'comment', 'wires', 'sources', 'loads', 'tls', 'objects', 'seg', 'ground', 'material', 'z0', 'ins', 'boom', 'bands']);
  const m = numeric(s.model), stock = numeric(build(example(GROUNDED)));
  assert.deepEqual(m, stock, 'the solver input of the link is the built-in\'s');
  assert.ok(!('junctions' in m), 'and it is solved with the legacy rule');
  const z = MM.solve(m, 28.5).sources[0];
  near(z.R, 32.658, 0.002); near(z.X, -118.794, 0.002);
  assert.deepEqual(T.analyze(m, 28.5).warnings.map(x => x.short), ['w1e+w2b+w8b – w12b, 0.050 mm apart']);
});

test('a saved link of a T on an unbroken wire keeps the solve it had: joined by the mesh at its 20 segments, and now said so', async () => {
  const hash = fixture('topology-tee-legacy.share'), s = await SWShare.decode(hash);
  assert.equal(payloadOf(await SWShare.encode({ model: s.model, calcFreq: s.calcFreq, view: s.view })), payloadOf(hash));
  const m = numeric(s.model);
  assert.ok(!('junctions' in m));
  const r = MM.solve(m, 14.175);
  near(r.sources[0].R, 708.8276, 1e-3); near(r.sources[0].X, -2563.1546, 1e-3);
  assert.equal(r.mesh.nodes.filter(n => n.inc.length === 3).length, 1);
  const rep = T.ofMesh(m, r.mesh);
  assert.deepEqual(rep.warnings.map(x => [x.code, x.connected, x.short]), [['mesh-junction', true, 'w3b on w2, joined by the mesh only']]);
});
