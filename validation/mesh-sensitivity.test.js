const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
require('../engine.js');
require('../mesh-sensitivity.js');

const f = 14.15;
const dipole = { x1: 0, y1: -5, z1: 1, x2: 0, y2: 5, z2: 1, r: 0.001, seg: 8 };
const base = { wires: [dipole], sources: [{ pos: 'w1c', ratio: 4 }], ground: { type: 0 }, material: 1 };

function frozen(obj) {
  Object.values(obj).forEach(v => { if (v && typeof v === 'object') frozen(v); });
  return Object.freeze(obj);
}
function withheld(t, model, reason, opts, freq = f) {
  const solve = t.mock.method(MM, 'solve');
  const r = SWMeshSensitivity.compare(model, freq, opts);
  assert.match(r.reason, reason);
  assert.equal(r.differences, null);
  assert.equal(solve.mock.callCount(), 0, 'both meshes are screened before either solve');
  return r;
}

test('two actual solves at one frequency, antenna-terminal R and X for every source', t => {
  const model = frozen({ ...base, wires: [dipole, { ...dipole, x1: 2, x2: 2 }],
    sources: [...base.sources, { pos: 'w2c', phase: 35, mag: 0.8, ratio: 9 }],
    loads: [{ pos: 'w1c', type: 1, R: 2, X: 4 }], tls: [{ p1: 'w1c', p2: 'w2c', len: 1, z0: 75 }],
    feed: { cable: 'RG-58', len: 20 }, tuner: { type: 'ideal' } });
  const expected = [8, 16].map(n => MM.solve({ ...model, wires: model.wires.map(w => ({ ...w, seg: n })) }, f));
  const solve = t.mock.method(MM, 'solve');
  const r = SWMeshSensitivity.compare(model, f);
  assert.equal(r.reason, null);
  assert.equal(r.frequencyMHz, f);
  assert.match(r.referencePlane, /antenna/i);
  assert.deepEqual(solve.mock.calls.map(c => c.arguments[1]), [f, f]);
  for (const [i, level] of r.levels.entries()) {
    assert.equal(level.unknowns, expected[i].N);
    assert.deepEqual(level.wireSegments, i ? [16, 16] : [8, 8]);
    assert.deepEqual(level.sources, expected[i].sources.map(({ spec, Rant, Xant }) => ({ spec, Rant, Xant })));
    assert.deepEqual(level.warnings, expected[i].warnings);
  }
  assert.deepEqual(r.differences, expected[1].sources.map((s, j) => ({ spec: s.spec,
    dR: s.Rant - expected[0].sources[j].Rant, dX: s.Xant - expected[0].sources[j].Xant })));
});

test('10 m dipole reproduces the 8 and 16 segment reference at 14.15 MHz', () => {
  const r = SWMeshSensitivity.compare(base, f);
  assert.equal(r.reason, null);
  assert.deepEqual(r.levels.map(l => [l.sources[0].Rant, l.sources[0].Xant].map(v => +v.toFixed(2))),
    [[64.80, -41.30], [65.94, -43.74]]);
});

test('uniform refinement preserves taper modes and SC and includes boom correction and zero-count slots', t => {
  const seg = { dm1: 200, dm2: 25, sc: 1.6, ec: 2 };
  const tracked = t.mock.method(MM, 'solve');
  const m = { ...base, seg, boom: { mount: 'bonded', axis: 'x', d: 60 },
    wires: [{ ...dipole, seg: -1 }, { ...dipole, x1: 4, x2: 4, y2: -5 }] };
  const r = SWMeshSensitivity.compare(m, f);
  assert.equal(r.reason, null);
  assert.deepEqual(tracked.mock.calls[1].arguments[0].seg, { ...seg, dm1: 400, dm2: 50 });
  for (const [i, level] of r.levels.entries()) {
    assert.deepEqual(level.wireSegments, tracked.mock.calls[i].result.mesh.wireSegs.map(list => list.length));
    assert.equal(tracked.mock.calls[i].arguments[0].wires[0].seg, -1);
    assert.ok(level.warnings.some(w => w.includes('Boom correction')));
    assert.ok(level.warnings.some(w => w.includes('zero length')));
  }
});

test('quarter-span branch acquires an electrical junction only on the finer mesh', t => {
  withheld(t, { ...base, wires: [{ ...dipole, y1: 0, y2: 4, seg: 2 }, { ...dipole, y1: 1, y2: 1, x2: 2, seg: 2 }] }, /junction|connect/i);
});
test('refinement adds ground contacts even with the same ground-connected wire IDs', t => {
  withheld(t, { ...base, ground: { type: 2 }, wires: [{ ...dipole, z1: 0, z2: 0.0003, seg: 2 }] }, /ground contact/i);
});
test('a centre feed can move into an adjacent mesh cell by less than 10 micrometres', t => {
  const m = { ...base, wires: [{ ...dipole, y1: 0, y2: 5.82625, seg: -2 }],
    seg: { dm1: 50, dm2: 25, sc: 2 } };
  // The chosen feed nodes lie at 2.860165648 m and 2.860162180 m.
  withheld(t, m, /source.*w1c.*contact/i);
});
for (const kind of ['source', 'load', 'line']) {
  test(kind + ' on an asymmetrically tapered wire moves at the finer level', t => {
    const m = { ...base, wires: [dipole, { ...dipole, x1: 2, x2: 2, seg: -2 }] };
    if (kind === 'source') m.sources = [...base.sources, { pos: 'w2c' }];
    if (kind === 'load') m.loads = [{ pos: 'w2c', type: 1, R: 5 }];
    if (kind === 'line') m.tls = [{ p1: 'w1c', p2: 'w2c' }];
    withheld(t, m, new RegExp(kind + '.*w2c', 'i'));
  });
}
test('an unconnected line end and an ignored load withhold a comparison', t => {
  withheld(t, { ...base, tls: [{ p1: 'w1c', p2: 'w1b' }] }, /line.*w1b/i);
  withheld(t, { ...base, loads: [{ pos: 'w9c', type: 1, R: 1 }] }, /load.*w9c/i);
});
test('odd centre count already rounds to the finer mesh', t => {
  withheld(t, { ...base, wires: [{ ...dipole, seg: 1 }] }, /no effective refinement/i);
});
test('bundled 435 MHz Yagi would need coarsening before a baseline solve', t => {
  const m = MM.parseMAA(readFileSync(require.resolve('../models/Dual-band Yagi pair 2 m 70 cm.maa'), 'utf8'));
  const lam = MM.lambdaOf(m.freq);
  m.wires = m.wires.map(w => Object.fromEntries(Object.entries(w).map(([k, v]) => [k, MM.evalExpr(v, lam)])));
  const r = withheld(t, m, /3667.*unknowns.*512/i, undefined, m.freq);
  assert.equal(r.levels[0].unknowns, 3667);
});
test('fine unknown limit and fixed, automatic and tapered segment allocation limits', t => {
  withheld(t, { ...base, wires: [{ ...dipole, seg: 300 }] }, /599.*unknowns.*512/i);
  for (const seg of [2000000000, 0, -1]) {
    const m = { ...base, seg: { dm1: 1e15, dm2: 1e12, sc: 2 }, wires: [{ ...dipole, r: 1e-14, seg }] };
    withheld(t, m, /segment.*budget/i);
  }
});
test('Sommerfeld preflight charges the participating halves, plus its field table for wide geometry', t => {
  const ground = { type: 2, height: 2, nf: 'sommerfeld' };
  const r = withheld(t, { ...base, ground }, /memory|bytes|MiB/i, { maxMatrixBytes: 16 * 7 * 7 + 16 * 14 * 14 - 1 });
  assert.ok(r.levels[0].matrixBytes >= 16 * 7 * 7 + 16 * 14 * 14);
  withheld(t, { ...base, ground, wires: [dipole, { ...dipole, x1: 1e9, x2: 1e9 }] }, /memory|bytes|MiB/i);
});
test('impedance ground fallback and warnings accompany each solved mesh', () => {
  const m = { ...base, ground: { type: 2, nf: 'complex' }, wires: [{ ...dipole, z1: 0, z2: 5 }] };
  const r = SWMeshSensitivity.compare(m, f);
  assert.equal(r.reason, null);
  for (const level of r.levels) {
    assert.match(level.ground, /perfect mirror/i);
    assert.ok(level.warnings.some(w => w.includes('touching the ground')));
  }
});
test('failed solve, changed accepted sources and unexpected fitted counts withhold differences', t => {
  const actual = MM.solve;
  for (const fault of ['failed', 'source', 'coarsened']) {
    const mock = t.mock.method(MM, 'solve', (m, freq) => {
      if (fault === 'failed') throw new Error('test singular matrix');
      const res = actual(m, freq);
      if (fault === 'source') res.sources[0].spec = 'w9c';
      if (fault === 'coarsened') res.mesh.wireSegs[0].pop();
      return res;
    });
    const r = SWMeshSensitivity.compare(base, f);
    assert.match(r.reason, /singular matrix|source|coarsen|solved mesh/i);
    assert.equal(r.differences, null);
    assert.equal(mock.mock.callCount(), 1);
    mock.mock.restore();
  }
});

test('actual ground method and the wall-clock budget are checked after a solve', t => {
  let now = 0;
  t.mock.method(Date, 'now', () => now);
  const solve = MM.solve;
  const slower = t.mock.method(MM, 'solve', (...args) => { now += 16000; return solve(...args); });
  assert.match(SWMeshSensitivity.compare(base, f).reason, /seconds|time/i);
  assert.equal(slower.mock.callCount(), 1);
  slower.mock.restore();

  const changed = t.mock.method(MM, 'solve', (m, freq) => {
    const res = solve(m, freq);
    if (m.wires[0].seg === 16) res.mirrorMix = true;
    return res;
  });
  const result = SWMeshSensitivity.compare(base, f);
  assert.equal(result.differences, null);
  assert.match(result.reason, /ground/i);
  assert.equal(changed.mock.callCount(), 2);
});
test('bounded geometry construction protects each segmentation mode before solving', () => {
  for (const seg of [7, 0, -1, -2, -3]) {
    const m = { ...base, wires: [{ ...dipole, seg }] };
    assert.throws(() => MM.buildMesh(m, f, 5), /segment.*budget/i);
  }
  assert.throws(() => MM.buildMesh({ ...base, wires: [dipole, { ...dipole, x1: 2, x2: 2 }] }, f, 12), /segment.*budget/i);
});
