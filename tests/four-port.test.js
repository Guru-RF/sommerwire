// The opt-in four-port voltage-drive study (fourport.js) in Node: the admission of the one supported snapshot (the
// bundled 40 m four-square at 7.1 MHz), the tap in the worker's copy of engine.js and that copy's parity without it,
// unit columns bit for bit against fresh unmodified solves, every drive of the protocol against fresh solves, the
// diagnostics (conditioning, residual, reciprocity, passivity), controls the page does not admit, the guards, the
// display rules shared with the per-source current phase of Calculate, and the page wiring outside the MCP loader.
// Thresholds: /home/ure/.hermes/cache/scratch/sw-four-port-study/PROTOCOL.md (frozen before any result).
// Run from the repository root:  node --test tests/four-port.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
['engine.js', 'structgen.js', 'hexgen.js', 'efhwgen.js', 'share.js'].forEach(f => require(path.join(ROOT, f)));
const { MM } = globalThis;   // the plain engine: every reference below is a fresh, unmodified MM.solve
const ENGINE = read('engine.js');
const html = read('index.html');
const help = read('help.html');
const plain = x => JSON.parse(JSON.stringify(x));   // values from another context, as plain data

// the study as its worker runs it: engine.js with the tap, then fourport.js, in a context of their own
function studyCtx(engineSrc = ENGINE, extra = {}) {
  const ctx = vm.createContext(Object.assign({ performance }, extra));
  vm.runInContext(read('fourport.js'), ctx, { filename: 'fourport.js' });
  if (engineSrc !== null) vm.runInContext(ctx.SWFourPort.instrument(engineSrc), ctx, { filename: 'engine.js (instrumented)' });
  return ctx;
}
const W = studyCtx();
const FP = W.SWFourPort;

// the page's own model helpers and current-phase helpers (index.html), as the four-square is solved there
function section(start, end, src = html) {
  const i = src.indexOf(start);
  assert.ok(i >= 0, 'missing start marker: ' + start);
  const j = src.indexOf(end, i + start.length);
  assert.ok(j > i, 'missing end marker: ' + end);
  return src.slice(i, j);
}
const appCtx = vm.createContext({
  MM, WMStruct: globalThis.WMStruct, hexbeamFromTable: globalThis.hexbeamFromTable,
  rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL, rfGuruEfoc29: globalThis.rfGuruEfoc29,
  clone: o => JSON.parse(JSON.stringify(o)), $: () => ({ appendChild() {} }), document: { createElement: () => ({}) }
});
vm.runInContext(section('const NF_MODES', '/* ---------------- worker') + '\n' + section('// [current phase] Multi-source', 'function renderResults()') +
  '\nglobalThis.__app = { EXAMPLES, normalize, numericModel, clone, S, wrapAngleDeg, fmtAngleDeg, angleDegOf, relAngleDeg, PHASE_ABS_FLOOR, PHASE_REL_FLOOR };', appCtx);
const APP = appCtx.__app;
const numeric = m => { APP.S.model = APP.normalize(APP.clone(m)); return plain(APP.numericModel()); };
const FOUR_SQ_EX = APP.EXAMPLES.find(e => e.name.startsWith('4-square'));
const FOUR_SQ = numeric(FOUR_SQ_EX);
const PORTS = ['w1b', 'w2b', 'w3b', 'w4b'];
const F = 7.1;
const DEG = Math.PI / 180;
const polar = (mag, ph) => [mag * Math.cos(ph * DEG), mag * Math.sin(ph * DEG)];
const cabs = z => Math.hypot(z[0], z[1]);
const cmul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const cdiv = (a, b) => { const d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; };

// a fresh, unmodified solve of a drive V (physical order of ports), its source rows in the given order
function fresh(model, f, ports, V, rows = ports) {
  const m = plain(model);
  m.sources = rows.map(pos => { const k = ports.indexOf(pos), z = V[k]; return { pos, mag: Math.hypot(z[0], z[1]), phase: Math.atan2(z[1], z[0]) / DEG, ratio: 1 }; });
  const r = MM.solve(m, f);
  return { r, src: ports.map(pos => r.sources.find(s => s.spec === pos)) };
}
// the protocol's drive gate: |YV − I| ≤ 1e-12 A + 1e-10 peak |I|; work, per port and total, ≤ 1e-12 W + 1e-10 peak |P|
function gate(label, rp, ref) {
  const peakI = Math.max(...ref.src.map(s => Math.hypot(s.Ir, s.Ii)));
  const peakP = Math.max(...ref.src.map(s => Math.abs(s.P)));
  const tolI = 1e-12 + 1e-10 * peakI, tolP = 1e-12 + 1e-10 * peakP;
  let worstI = 0, worstP = 0;
  ref.src.forEach((s, k) => {
    worstI = Math.max(worstI, Math.hypot(rp.I[k][0] - s.Ir, rp.I[k][1] - s.Ii));
    worstP = Math.max(worstP, Math.abs(rp.P[k] - s.P));
  });
  const worstT = Math.abs(rp.total - ref.r.Pin);
  assert.ok(worstI <= tolI, label + ': current error ' + worstI + ' > ' + tolI);
  assert.ok(worstP <= tolP, label + ': work error ' + worstP + ' > ' + tolP);
  assert.ok(worstT <= tolP, label + ': total error ' + worstT + ' > ' + tolP);
  return { worstI, worstP, worstT, peakI, peakP };
}
// every number bit for bit (Object.is), typed arrays and nested objects included
function bitSame(a, b, where = '') {
  if (typeof a === 'number' || typeof b === 'number') { assert.ok(Object.is(a, b), where + ': ' + a + ' vs ' + b); return; }
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') { assert.equal(a, b, where); return; }
  if (ArrayBuffer.isView(a) || ArrayBuffer.isView(b)) {
    assert.equal(a.length, b.length, where + '.length');
    for (let i = 0; i < a.length; i++) assert.ok(Object.is(a[i], b[i]), where + '[' + i + ']: ' + a[i] + ' vs ' + b[i]);
    return;
  }
  const ka = Object.keys(a).sort(), kb = Object.keys(b).sort();
  assert.deepEqual(ka, kb, where + ' keys');
  for (const k of ka) {
    if (typeof a[k] === 'function' || typeof b[k] === 'function') { assert.equal(typeof a[k], typeof b[k], where + '.' + k); continue; }
    bitSame(a[k], b[k], where + '.' + k);
  }
}
const withVoltages = (model, V, ports = PORTS) => { const m = plain(model); m.sources = ports.map((pos, k) => ({ pos, mag: cabs(V[k]), phase: Math.atan2(V[k][1], V[k][0]) / DEG, ratio: 1 })); return m; };

const STUDY = FP.study(FOUR_SQ, F);
const Y = STUDY.Y;
// the model's own drive, each phasor written as engine.js solve() forms it from mag and phase: (phase × π) / 180
const NOMINAL = PORTS.map(pos => { const s = FOUR_SQ.sources.find(x => x.pos === pos), ph = s.phase * Math.PI / 180; return [s.mag * Math.cos(ph), s.mag * Math.sin(ph)]; });

/* ---------- the supported snapshot ---------- */
test('the supported snapshot is the bundled 40 m four-square as the page solves it, at 7.1 MHz', () => {
  assert.ok(FOUR_SQ_EX, 'the bundled four-square exists');
  const snap = FP.SNAPSHOTS[0];
  assert.equal(snap.f, 7.1);
  const strip = m => { const o = plain(m); delete o.name; o.sources = o.sources.map(s => ({ pos: s.pos, ratio: s.ratio })).sort((a, b) => (a.pos < b.pos ? -1 : 1)); return o; };
  assert.ok(FP.same(strip(FOUR_SQ), snap.model), 'the pinned snapshot is the bundled example, apart from its name and source voltages');
  const adm = FP.admit(FOUR_SQ, F);
  assert.equal(adm.ok, true, JSON.stringify(adm.why));
  assert.deepEqual(plain(adm.ports), PORTS);
  // the bundled example lists its sources in another order than the wires: the ports follow the wires
  assert.notDeepEqual(FOUR_SQ.sources.map(s => s.pos), PORTS);
  // the name, the voltages and the order of the rows are free
  const m = plain(FOUR_SQ);
  m.name = 'renamed'; m.sources = [m.sources[3], m.sources[2], m.sources[0], m.sources[1]];
  m.sources.forEach((s, k) => { s.mag = [0, 2.5, 1e-3, 1][k]; s.phase = [0, -400, 33.3, 180][k]; });
  const adm2 = FP.admit(m, F);
  assert.equal(adm2.ok, true);
  assert.deepEqual(plain(adm2.ports), PORTS);
});

test('the admission refuses every other model before any solve, and names the reason', () => {
  const cases = [
    ['frequency', m => [m, 7.0], /calculation frequency is 7 MHz, not 7.1 MHz/],
    ['frequency NaN', m => [m, NaN], /not a number/],
    ['asymmetric w4', m => { m.wires[3].z2 = 9.63; return [m, F]; }, /wires differ/],
    ['radius', m => { m.wires[0].r = 0.01; return [m, F]; }, /wires differ/],
    ['segments', m => { m.wires[1].seg = 20; return [m, F]; }, /wires differ/],
    ['fifth wire', m => { m.wires.push({ x1: 20, y1: 0, z1: 1, x2: 21, y2: 0, z2: 1, r: 0.001, seg: 3 }); return [m, F]; }, /wires differ/],
    ['load', m => { m.loads[2].R = 11; return [m, F]; }, /loads differ/],
    ['ratio', m => { m.sources[0].ratio = 4; return [m, F]; }, /sources are not exactly four/],
    ['three sources', m => { m.sources.pop(); return [m, F]; }, /sources are not exactly four/],
    ['five sources', m => { m.sources.push({ pos: 'w1e', mag: 1, phase: 0, ratio: 1 }); return [m, F]; }, /sources are not exactly four/],
    ['duplicate source', m => { m.sources[1].pos = m.sources[0].pos; return [m, F]; }, /sources are not exactly four/],
    ['centre feed', m => { m.sources.find(s => s.pos === 'w2b').pos = 'w2c'; return [m, F]; }, /sources are not exactly four/],
    ['NaN voltage', m => { m.sources[2].mag = NaN; return [m, F]; }, /not a finite number/],
    ['infinite phase', m => { m.sources[2].phase = Infinity; return [m, F]; }, /not a finite number/],
    ['ground constants', m => { m.ground.eps = 5; return [m, F]; }, /ground differs/],
    ['ground model', m => { m.ground.nf = 'complex'; return [m, F]; }, /ground differs/],
    ['add height', m => { m.ground.height = 1; return [m, F]; }, /ground differs/],
    ['perfect ground', m => { m.ground.type = 1; return [m, F]; }, /ground differs/],
    ['material', m => { m.material = 0; return [m, F]; }, /wire material differs/],
    ['SWR reference', m => { m.z0 = 75; return [m, F]; }, /SWR reference impedance differs/],
    ['segment settings', m => { m.seg.dm1 = 800; return [m, F]; }, /segment settings differ/],
    ['design frequency', m => { m.freq = 7.0; return [m, F]; }, /design frequency differs/],
    ['line', m => { m.tls = [{ p1: 'w1b', p2: 'w2b', z0: 50, vf: 0.66, len: 10, rev: false, loss: 0, lossF: 0 }]; return [m, F]; }, /transmission lines are present/],
    ['boom', m => { m.boom = { d: 50, mount: 'bonded', axis: 'x' }; return [m, F]; }, /boom correction/],
    ['insulation', m => { m.ins = { t: 1, er: 2.3, tand: 0, wires: null }; return [m, F]; }, /insulation/],
    ['radio side', m => { m.feed = { len: 20, z0: 50, vf: 0.66 }; return [m, F]; }, /radio side \(feed line or radio settings\)/],
    ['unun', m => { m.xfmr = { topo: 'unun' }; return [m, F]; }, /unun or balun/],
    ['tuner', m => { m.tuner = { type: 'ideal' }; return [m, F]; }, /tuner/],
    ['junction mode', m => { m.junctions = 'explicit'; return [m, F]; }, /wire-ends-only junction mode/],
    ['not a model', () => [null, F], /could not be read/]
  ];
  let solves = 0;
  const realSolve = W.MM.solve;
  W.MM.solve = (...a) => { solves++; return realSolve(...a); };
  try {
    for (const [label, edit, why] of cases) {
      const [m, f] = edit(plain(FOUR_SQ));
      const adm = FP.admit(m, f);
      assert.equal(adm.ok, false, label);
      assert.match(adm.why.join('; '), why, label + ': ' + adm.why.join('; '));
      assert.throws(() => FP.study(m, f), e => e.refused === true && /^Not the supported model: /.test(e.message), label);
    }
  } finally { W.MM.solve = realSolve; }
  assert.equal(solves, 0, 'nothing is solved for a refused model');
});

/* ---------- the tap ---------- */
test('the tap: two exact anchors, each once in engine.js; the copy without the tap solves exactly as engine.js does', () => {
  for (const [from] of FP.TAP) assert.equal(ENGINE.split(from).length, 2, 'anchor occurs once: ' + JSON.stringify(from));
  const inst = FP.instrument(ENGINE);
  // the copy is engine.js plus the tap: taking the two insertions out gives engine.js back, byte for byte
  let back = inst;
  for (const [from, to] of FP.TAP) back = back.split(to).join(from);
  assert.equal(back, ENGINE);
  assert.equal(inst.length - ENGINE.length, FP.TAP.reduce((s, [a, b]) => s + b.length - a.length, 0));
  // a missing or repeated anchor: refused, nothing offered
  assert.throws(() => FP.instrument(ENGINE.replace(FP.TAP[1][0], '    const fac = luFactor(N,Zr,Zi);\n')), /not one the four-port study knows/);
  assert.throws(() => FP.instrument(ENGINE + '\n' + FP.TAP[0][0]), /not one the four-port study knows/);
  assert.throws(() => FP.instrument(undefined), /could not be read/);
  // without the tap the copy gives every number of the ordinary solve bit for bit: the four-square, a free-space
  // dipole, a raised dipole over Sommerfeld ground, a model with a line, and the asymmetric four-square
  const dipole = { freq: 14.1, wires: [{ x1: 0, y1: -5.1, z1: 10, x2: 0, y2: 5.1, z2: 10, r: 0.001, seg: -1 }], sources: [{ pos: 'w1c', mag: 1, phase: 0, ratio: 1 }],
    loads: [], tls: [], boom: null, ins: null, seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 }, ground: { type: 0, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' }, material: 1, z0: 50 };
  const overGround = Object.assign(plain(dipole), { ground: { type: 2, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' } });
  const withLine = Object.assign(plain(dipole), { wires: [dipole.wires[0], { x1: 0, y1: -5.1, z1: 6, x2: 0, y2: 5.1, z2: 6, r: 0.001, seg: -1 }],
    tls: [{ p1: 'w1c', p2: 'w2c', z0: 450, vf: 0.9, len: '', rev: false, loss: 0, lossF: 0 }] });
  const asym = plain(FOUR_SQ); asym.wires[3].z2 = 9.63;
  for (const [label, m, f] of [['four-square', FOUR_SQ, F], ['dipole', dipole, 14.1], ['Sommerfeld', overGround, 14.1], ['line', withLine, 14.1], ['asymmetric', asym, F]]) {
    const a = MM.solve(plain(m), f), b = W.MM.solve(plain(m), f);
    bitSame(plain(Object.assign({}, b, { mesh: undefined })), plain(Object.assign({}, a, { mesh: undefined })), label);
    for (const k of ['halfRe', 'halfIm']) bitSame(b[k], a[k], label + '.' + k);
    assert.equal(b.N, a.N, label);
  }
});

/* ---------- the snapshot: Y, ports, loads, ground ---------- */
test('unit columns of Y are bit for bit the currents and work of fresh unmodified solves; ports, loads and ground as solved', () => {
  assert.equal(STUDY.snapshot, 'four-square-40m');
  assert.deepEqual(STUDY.ports.map(p => p.spec), PORTS);
  for (let q = 0; q < 4; q++) {
    const V = PORTS.map((_, k) => (k === q ? [1, 0] : [0, 0]));
    const ref = fresh(FOUR_SQ, F, PORTS, V);
    const rp = FP.replay(Y, V);
    ref.src.forEach((s, p) => {
      assert.ok(Object.is(Y[p][q][0], s.Ir) && Object.is(Y[p][q][1], s.Ii), 'Y[' + p + '][' + q + '] is the fresh current bit for bit');
      assert.ok(Object.is(rp.I[p][0], s.Ir) && Object.is(rp.I[p][1], s.Ii), 'replayed unit current ' + p + ',' + q);
      assert.ok(Object.is(rp.P[p], s.P), 'replayed unit work ' + p + ',' + q + ': ' + rp.P[p] + ' vs ' + s.P);
    });
  }
  const nominal = MM.solve(plain(FOUR_SQ), F);
  assert.equal(STUDY.N, nominal.N);
  assert.equal(STUDY.N, 68);
  assert.equal(STUDY.lambda, nominal.lambda);
  assert.equal(STUDY.segments, 68);
  assert.deepEqual(plain(STUDY.wireSegments), [17, 17, 17, 17]);
  STUDY.ports.forEach((p, k) => {
    const w = FOUR_SQ.wires[k];
    assert.equal(p.wire, k); assert.equal(p.where, 'b');
    assert.deepEqual(plain(p.pt), [w.x1, w.y1, 0]);
    assert.deepEqual(plain(p.dir), [0, 0, 1], 'positive current up from the base');
    assert.equal(p.basis.length, 1, 'one unknown across each base gap');
  });
  assert.deepEqual(plain(STUDY.loads.map(l => [l.port, l.R, l.X, l.on])), PORTS.map(pos => [pos, 10, 0, true]));
  assert.equal(STUDY.ground.mirrorMix, nominal.mirrorMix);
  assert.equal(STUDY.ground.mirrorMix, true);
  assert.equal(STUDY.ground.matrix, 'perfect mirror');
  assert.deepEqual(plain(STUDY.ground.earthed), plain(nominal.earthed));
  assert.deepEqual(plain(STUDY.ground.earthed), [0, 1, 2, 3]);
  assert.equal(STUDY.ground.warning, nominal.warnings.find(w => /^Wires touching the ground/.test(w)));
  assert.deepEqual(plain(STUDY.ground.requested), plain(FOUR_SQ.ground));
  assert.deepEqual(plain(STUDY.drive), NOMINAL, 'the model’s own drive, in port order, bit for bit as the solver forms it');
  for (const k of ['fillToFactorMs', 'factorMs', 'columnsMs', 'diagnosticsMs', 'prepMs', 'totalMs']) assert.ok(Number.isFinite(STUDY.timing[k]) && STUDY.timing[k] >= 0, k);
});

test('diagnostics: exact conditioning, residuals, reciprocity and passivity, and the frozen reference values', () => {
  const d = STUDY.diag, mS = z => [z[0] * 1000, z[1] * 1000];
  // the prior proof's values (same engine bytes) to the digits it gives
  const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, what + ': ' + a + ' vs ' + b);
  near(mS(Y[0][0])[0], 23.360253, 5e-7, 'Re Y11 mS'); near(mS(Y[0][0])[1], -12.242355, 5e-7, 'Im Y11 mS');
  near(mS(Y[0][1])[0], -8.693910, 5e-7, 'Re Y12 mS'); near(mS(Y[0][1])[1], 9.877148, 5e-7, 'Im Y12 mS');
  near(mS(Y[0][3])[0], 2.811087, 5e-7, 'Re Y14 mS'); near(mS(Y[0][3])[1], -2.179664, 5e-7, 'Im Y14 mS');
  near(FP.replay(Y, NOMINAL).total * 1000, 289.176737, 5e-7, 'preset total mW');
  [8.784, 20.549, 20.549, 43.559].forEach((x, i) => near(d.passivity.eig[i] * 1000, x, 5e-4, 'λ' + (i + 1) + ' mS'));
  near(d.cond1A, 14858.6, 0.05, 'κ₁(A)');
  near(d.cond1Y, 6.201, 5e-4, 'κ₁(Y)');
  // the gates of the protocol
  assert.ok(d.cond1A < FP.LIMITS.cond && d.cond1Y < FP.LIMITS.cond);
  assert.equal(d.residual.length, 4);
  d.residual.forEach(r => assert.ok(r <= 1e-11, 'residual ' + r));
  assert.equal(d.reciprocity.flagged, false); assert.ok(d.reciprocity.rel <= 1e-8);
  assert.equal(d.passivity.pass, true); assert.equal(d.passivity.checked, true);
  // κ₁(Y) again, from an inverse of Y by Gauss-Jordan here
  const n = 4, A = Y.map((row, i) => row.map(z => z.slice()).concat(PORTS.map((_, j) => (i === j ? [1, 0] : [0, 0]))));
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (cabs(A[r][c]) > cabs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    const piv = A[c][c]; A[c] = A[c].map(z => cdiv(z, piv));
    for (let r = 0; r < n; r++) if (r !== c) { const fct = A[r][c]; A[r] = A[r].map((z, j) => { const t = cmul(fct, A[c][j]); return [z[0] - t[0], z[1] - t[1]]; }); }
  }
  const inv = A.map(row => row.slice(n)), col1 = M => Math.max(...[0, 1, 2, 3].map(j => M.reduce((s, row) => s + cabs(row[j]), 0)));
  near(col1(Y) * col1(inv), d.cond1Y, 1e-12 * d.cond1Y, 'κ₁(Y) by an independent inverse');
  // the eigenvalues of H = (Y + Yᴴ)/2 against two invariants: the trace and the Frobenius norm
  const H = Y.map((row, i) => row.map((z, j) => [(z[0] + Y[j][i][0]) / 2, (z[1] - Y[j][i][1]) / 2]));
  const tr = H.reduce((s, row, i) => s + row[i][0], 0), fro = H.reduce((s, row) => s + row.reduce((t, z) => t + z[0] * z[0] + z[1] * z[1], 0), 0);
  near(d.passivity.eig.reduce((s, x) => s + x, 0), tr, 1e-14, 'Σλ = tr H');
  near(d.passivity.eig.reduce((s, x) => s + x * x, 0), fro, 1e-15, 'Σλ² = ‖H‖F²');
  // and no unit drive takes less work than ½ λmin
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  for (let t = 0; t < 200; t++) {
    const V = PORTS.map(() => [rnd(), rnd()]), nv = Math.sqrt(V.reduce((s, z) => s + z[0] * z[0] + z[1] * z[1], 0));
    const rp = FP.replay(Y, V.map(z => [z[0] / nv, z[1] / nv]));
    assert.ok(rp.total >= d.passivity.min / 2 - 1e-15, 'Rayleigh bound');
  }
});

/* ---------- drives against fresh solves ---------- */
test('every protocol drive: I = Y·V and the signed work match fresh unmodified solves within the frozen gate', () => {
  const Y11 = Y[0][0], Y12 = Y[0][1];
  const a = Math.min(0.1, cabs(Y12) / (2 * Math.abs(Y11[0])));
  const anti = [-Y12[0] / cabs(Y12) * a, -Y12[1] / cabs(Y12) * a];
  const nullV1 = cdiv([-Y12[0], -Y12[1]], Y11);
  const edited = NOMINAL.slice(); edited[3] = cmul(NOMINAL[3], polar(1, 15));
  const level = NOMINAL.slice(); level[1] = [NOMINAL[1][0] * 0.5, NOMINAL[1][1] * 0.5];
  const shortW3 = NOMINAL.slice(); shortW3[2] = [0, 0];
  const drives = [
    ['nominal', NOMINAL], ['w4 +15°', edited], ['w2 × 0.5', level], ['all zero', PORTS.map(() => [0, 0])],
    ['w3 at 0 V (induced)', shortW3], ['reverse work at w1', [anti, [1, 0], [0, 0], [0, 0]]], ['current null at w1', [nullV1, [1, 0], [0, 0], [0, 0]]],
    ['one port', [[0, 0], [0, 0], [0, 0], [2, -1]]], ['negative magnitude row', [[-1, 0], [0, 1], [0, 0], [1, 1]]]
  ];
  let seed = 11; const rnd = () => { seed = (seed * 48271) % 2147483647; return 2 * seed / 2147483647 - 1; };
  for (let t = 0; t < 6; t++) drives.push(['random ' + t, PORTS.map(() => [rnd() * 3, rnd() * 3])]);
  const results = {};
  for (const [label, V] of drives) {
    const rp = FP.replay(Y, V);
    results[label] = { rp, g: gate(label, rp, fresh(FOUR_SQ, F, PORTS, V)) };
    // the same drive with the source rows in another order
    gate(label + ' (rows w4b, w3b, w1b, w2b)', rp, fresh(FOUR_SQ, F, PORTS, V, ['w4b', 'w3b', 'w1b', 'w2b']));
  }
  // all zero: no current and no work, exactly
  const z = results['all zero'].rp;
  assert.ok(z.I.every(c => c[0] === 0 && c[1] === 0) && z.P.every(p => p === 0) && z.total === 0);
  // a port at 0 V: an ideal short with induced current and no work
  const s = results['w3 at 0 V (induced)'].rp;
  assert.ok(cabs(s.I[2]) > 1e-3, 'the shorted element carries induced current');
  assert.equal(s.P[2], 0);
  // reverse: w1 returns work to its source while the array takes positive total work (the prior proof's figures)
  const r = results['reverse work at w1'].rp;
  assert.ok(r.P[0] < 0 && r.total > 0, 'returned power at one port is not a negative total');
  assert.ok(Math.abs(Math.atan2(anti[1], anti[0]) / DEG - -48.646) < 5e-4 && Math.abs(a - 0.1) < 1e-15);
  assert.ok(Math.abs(r.P[0] * 1000 - -0.541116) < 5e-7 && Math.abs(r.P[1] * 1000 - 11.763625) < 5e-7 && Math.abs(r.total * 1000 - 11.222508) < 5e-7);
  // current null at w1: at or below the display floor, so its phase is withheld
  const nl = results['current null at w1'].rp;
  assert.ok(cabs(nl.I[0]) <= nl.floorI, 'null current ' + cabs(nl.I[0]) + ' vs floor ' + nl.floorI);
  assert.equal(nl.floorI, Math.max(1e-12, 1e-10 * nl.peakI));
});

test('port-reordered rows: the same physical ports, the same Y bit for bit, labels never from the row order', () => {
  const m = plain(FOUR_SQ);
  m.sources = ['w4b', 'w3b', 'w1b', 'w2b'].map(pos => FOUR_SQ.sources.find(s => s.pos === pos));
  const r = FP.study(m, F);
  assert.deepEqual(r.ports.map(p => p.spec), PORTS);
  bitSame(plain(r.Y), plain(Y), 'Y');
  bitSame(plain(r.drive), plain(STUDY.drive), 'drive');
  gate('reordered nominal', FP.replay(r.Y, r.drive), fresh(m, F, PORTS, NOMINAL, ['w4b', 'w3b', 'w1b', 'w2b']));
});

/* ---------- controls the page does not admit ---------- */
function controls() {
  const clone = plain(FOUR_SQ);
  const asym = plain(clone); asym.wires[3].z2 = 9.63;
  const pec = n => { const m = plain(clone); m.material = 0; m.ground.type = 1; m.wires.forEach(w => { w.seg = n; }); return m; };
  const tilt = pec(20);
  tilt.wires.forEach(w => { w.x2 += 0.6 * Math.sign(w.x1 - 5.28); w.y2 += 0.6 * Math.sign(w.y1 - 5.28); });
  const close = (s1, s2) => ({ freq: 14.175, wires: [{ x1: -5, y1: 0, z1: 0, x2: 5, y2: 0, z2: 0, r: 0.001, seg: s1 }, { x1: -5, y1: 0.05, z1: 0, x2: 5, y2: 0.05, z2: 0, r: 0.001, seg: s2 }],
    sources: [{ pos: 'w1c', mag: 1, phase: 0, ratio: 1 }, { pos: 'w2c', mag: 0, phase: 0, ratio: 1 }], loads: [], tls: [], boom: null, ins: null,
    seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 }, ground: { type: 0, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' }, material: 0, z0: 50 });
  return { asym, pec20: pec(20), tilt20: tilt, close2080: close(20, 80), close8080: close(80, 80) };
}
function unitColumnsBitIdentical(label, model, f, ports, r) {
  ports.forEach((q, j) => {
    const ref = fresh(model, f, ports, ports.map((_, k) => (k === j ? [1, 0] : [0, 0])));
    ref.src.forEach((s, i) => assert.ok(Object.is(r.Y[i][j][0], s.Ir) && Object.is(r.Y[i][j][1], s.Ii), label + ' Y[' + i + '][' + j + ']'));
  });
}
test('controls the page does not admit: the core is exact on them and shows their cautions, never repairs them', () => {
  const c = controls();
  // asymmetric four-square (w4 9.63 m): refused by the page, exact in the core; its unequal mesh is not reciprocal
  assert.match(FP.admit(c.asym, F).why.join(), /wires differ/);
  const asym = FP.core(c.asym, F, PORTS);
  unitColumnsBitIdentical('asym', c.asym, F, PORTS, asym);
  gate('asym nominal', FP.replay(asym.Y, NOMINAL), fresh(c.asym, F, PORTS, NOMINAL));
  assert.equal(asym.diag.reciprocity.flagged, true, 'w4 is cut into other segment lengths: Y12 ≠ Y21 as solved');
  assert.ok(asym.diag.reciprocity.rel > 1e-8 && asym.diag.reciprocity.rel < 1e-3);
  assert.equal(asym.diag.passivity.pass, true);
  // PEC20 control: lossless, perfect ground, 20 segments each: reciprocal and passive
  const pec = FP.core(c.pec20, F, PORTS);
  unitColumnsBitIdentical('pec20', c.pec20, F, PORTS, pec);
  assert.equal(pec.ground.mirrorMix, false); assert.equal(pec.ground.matrix, 'perfect mirror'); assert.equal(pec.ground.warning, null);
  assert.equal(pec.diag.reciprocity.flagged, false); assert.equal(pec.diag.passivity.pass, true);
  // tilted PEC20 square: a quadrature branch differs between rotated partners (prior proof), so strict symmetry is not
  // claimed; the study flags the reciprocity residual and shows it as it is
  const tilt = FP.core(c.tilt20, F, PORTS);
  unitColumnsBitIdentical('tilt20', c.tilt20, F, PORTS, tilt);
  assert.equal(tilt.diag.reciprocity.flagged, true);
  assert.equal(tilt.diag.passivity.pass, true);
  // close unequal two-wire pair (50 mm, 20/80 segments, 14.175 MHz): not passive, as the prior proof froze it
  const close = FP.core(c.close2080, 14.175, ['w1c', 'w2c']);
  unitColumnsBitIdentical('close2080', c.close2080, 14.175, ['w1c', 'w2c'], close);
  assert.equal(close.N, 98);
  assert.equal(close.diag.passivity.pass, false);
  assert.ok(Math.abs(close.diag.passivity.min * 1e6 - -3.140461) < 5e-7, 'λmin µS ' + close.diag.passivity.min * 1e6);
  assert.ok(Math.abs(close.diag.passivity.eig[1] * 1e6 - 6820.248) < 5e-4);
  assert.equal(close.diag.reciprocity.flagged, true);
  const weak = [polar(0.7184189766827317, -0.6285055412146667), polar(0.695610648238033, 180)];
  const rp = FP.replay(close.Y, weak);
  assert.ok(Math.abs(rp.total * 1e6 - -1.570230533) < 1e-8, 'negative total work, as frozen: ' + rp.total * 1e6 + ' µW');
  gate('close weak drive', rp, fresh(c.close2080, 14.175, ['w1c', 'w2c'], weak));
  // its refined equal mesh is over the cap: refused before the matrix is built
  assert.throws(() => FP.core(c.close8080, 14.175, ['w1c', 'w2c']), e => e.refused && /158 unknowns; the study takes at most 120/.test(e.message));
});

/* ---------- guards ---------- */
// MM.solve of the study's context with the tap's context changed first: to show each refusal of compute()
function tampered(change, fn) {
  const real = W.MM.solve;
  W.MM.solve = (m, f, tap) => real(m, f, tap && (ctx => { change(ctx); return tap(ctx); }));
  try { return fn(); } finally { W.MM.solve = real; }
}
test('guards: refused, never approximated', () => {
  const study = () => FP.study(plain(FOUR_SQ), F);
  const refused = (fn, re, label) => assert.throws(fn, e => e.refused === true && re.test(e.message), label);
  refused(() => tampered(ctx => { ctx.Zr[5] = NaN; }, study), /impedance matrix has a non-finite entry/, 'non-finite matrix');
  refused(() => tampered(ctx => { const N = ctx.N; for (let j = 0; j < N; j++) { ctx.Zr[N + j] = ctx.Zr[j]; ctx.Zi[N + j] = ctx.Zi[j]; } }, study), /Singular|ill-conditioned/, 'singular');
  refused(() => tampered(ctx => { const N = ctx.N; for (let j = 0; j < N; j++) { ctx.Zr[N + j] = ctx.Zr[j] + 1e-13 * ctx.Zr[2 * N + j]; ctx.Zi[N + j] = ctx.Zi[j] + 1e-13 * ctx.Zi[2 * N + j]; } }, study), /ill-conditioned/, 'ill-conditioned');
  refused(() => tampered(ctx => { const s = ctx.luSolve; ctx.luSolve = (fac, br, bi) => { const [xr, xi] = s(fac, br, bi); return [xr.map(x => x * (1 + 1e-7)), xi]; }; }, study), /residual/, 'residual');
  refused(() => tampered(ctx => { ctx.mesh.warnings.push('Some other solver warning.'); }, study), /The solver warned: Some other solver warning/, 'solver warning');
  // the mesh before the matrix: a warning there, or a mesh that is not the solved one
  const realMesh = W.MM.solvedMesh;
  try {
    W.MM.solvedMesh = (m, f) => Object.assign(realMesh(m, f), { warnings: ['Long passive wires were cut coarser.'] });
    refused(study, /mesh came with a warning/, 'mesh warning');
    W.MM.solvedMesh = (m, f) => Object.assign(realMesh(m, f), { unfitted: true });
    refused(study, /could not be built/, 'unfitted mesh');
    W.MM.solvedMesh = (m, f) => { const x = realMesh(m, f); x.segs = x.segs.slice(1); return x; };
    refused(study, /solved mesh differs/, 'other mesh');
  } finally { W.MM.solvedMesh = realMesh; }
  // ports the core cannot take
  const free = { freq: 14.1, wires: [{ x1: -5, y1: 0, z1: 10, x2: 0, y2: 0, z2: 10, r: 0.001, seg: 9 }, { x1: 0, y1: 0, z1: 10, x2: 5, y2: 0, z2: 10, r: 0.001, seg: 9 }],
    sources: [{ pos: 'w1e', mag: 1, phase: 0, ratio: 1 }], loads: [], tls: [], boom: null, ins: null, seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 },
    ground: { type: 0, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' }, material: 0, z0: 50 };
  refused(() => FP.core(free, 14.1, ['w1b']), /free wire end/, 'free end');
  refused(() => FP.core(free, 14.1, ['w1e', 'w2b']), /share/, 'one junction');
  refused(() => FP.core(free, 14.1, ['w9b']), /not a point on a wire/, 'unresolved');
  refused(() => FP.core(free, 14.1, ['w1c', 'w1c']), /listed twice/, 'duplicate');
  refused(() => FP.core(free, 14.1, []), /one to 4 ports/, 'no port');
  refused(() => FP.core(free, 14.1, ['w1c', 'w2c', 'w1b', 'w2e', 'w1e']), /one to 4 ports/, 'five ports');
  refused(() => FP.core(free, 14.1, ['W1c']), /one to 4 ports/, 'spelling');
  refused(() => FP.core(Object.assign(plain(free), { tls: [{ p1: 'w1c', p2: 'w2c', z0: 50, vf: 1, len: '', rev: false, loss: 0, lossF: 0 }] }), 14.1, ['w2c']), /transmission line ends at port w2c/, 'line at a port');
  refused(() => FP.core(free, NaN, ['w1c']), /frequency/, 'frequency');
  const five = plain(FOUR_SQ); five.wires.push({ x1: 30, y1: 0, z1: 2, x2: 31, y2: 0, z2: 2, r: 0.001, seg: 3 });
  refused(() => FP.core(five, F, PORTS), /at most 4 wires/, 'five wires');
  // a copy of the solver without the tap, or no solver
  const untapped = vm.createContext({ performance });
  vm.runInContext(ENGINE, untapped); vm.runInContext(read('fourport.js'), untapped);
  refused(() => untapped.SWFourPort.study(plain(FOUR_SQ), F), /no study tap/, 'untapped solver');
  const none = studyCtx(null);
  refused(() => none.SWFourPort.study(plain(FOUR_SQ), F), /solver is not loaded/, 'no solver');
  // the replay takes four finite complex voltages, nothing else
  assert.throws(() => FP.replay(Y, NOMINAL.slice(0, 3)), /Four finite complex voltages/);
  assert.throws(() => FP.replay(Y, [[NaN, 0], [0, 0], [0, 0], [0, 0]]), /Four finite complex voltages/);
  assert.throws(() => FP.replay(Y, [[Infinity, 0], [0, 0], [0, 0], [0, 0]]), /Four finite complex voltages/);
});

test('passivity, reciprocity and the eigenvalue solver on known matrices; nothing is symmetrized or clamped', () => {
  assert.deepEqual(plain(FP.symEigen([[2, 1], [1, 2]])).map(x => +x.toFixed(14)), [1, 3]);
  assert.deepEqual(plain(FP.symEigen([[0, 0], [0, 0]])), [0, 0]);
  assert.deepEqual(plain(FP.symEigen([[5, 0, 0], [0, -1, 0], [0, 0, 2]])), [-1, 2, 5]);
  const z = (re, im = 0) => [re, im];
  const passive = FP.passivity([[z(1), z(0)], [z(0), z(2)]]);
  assert.deepEqual(plain(passive.eig).map(x => +x.toFixed(14)), [1, 2]); assert.equal(passive.pass, true); assert.equal(passive.checked, true);
  const active = FP.passivity([[z(1), z(3)], [z(3), z(1)]]);
  assert.equal(active.pass, false); assert.ok(Math.abs(active.min - -2) < 1e-14);
  // a complex Hermitian part [[1, j], [−j, 1]]: eigenvalues 0 and 2 (0 is passive: no drive takes negative work)
  const herm = FP.passivity([[z(1), z(0, 2)], [z(0, 0), z(1)]]);
  assert.ok(Math.abs(herm.eig[0]) < 1e-14 && Math.abs(herm.eig[1] - 2) < 1e-14 && herm.pass);
  assert.deepEqual(plain(FP.reciprocity([[z(1), z(2, 1)], [z(2, 1), z(3)]])), { abs: 0, rel: 0, flagged: false });
  const nonrec = FP.reciprocity([[z(1), z(2, 1)], [z(2, 1.001), z(3)]]);
  assert.equal(nonrec.flagged, true); assert.ok(Math.abs(nonrec.abs - 0.001) < 1e-15);
  // the study hands Y on as solved: its two off-diagonal halves are separate solved values (no averaging)
  let differ = 0;
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) if (!Object.is(Y[i][j][0], Y[j][i][0]) || !Object.is(Y[i][j][1], Y[j][i][1])) differ++;
  assert.ok(differ > 0, 'at least one Yij differs from Yji in its last bits: nothing was made symmetric');
});

/* ---------- display rules shared with Calculate ---------- */
test('floors and angles follow the per-source current phase of Calculate exactly', () => {
  assert.equal(FP.FLOORS.absI, APP.PHASE_ABS_FLOOR);
  assert.equal(FP.FLOORS.relI, APP.PHASE_REL_FLOOR);
  const degs = [-720, -540, -360.04, -360, -180.05, -180, -179.96, -179.95, -179.94, -0.06, -0.05, -0.04, -1e-15, -0, 0, 1e-15, 0.04, 0.05, 0.06,
    179.94, 179.95, 179.96, 180, 180.04, 359.96, 360, 540, 1e6 + 0.05, NaN, Infinity, -Infinity];
  for (const d of degs) {
    assert.ok(Object.is(FP.wrapDeg(d), APP.wrapAngleDeg(d)), 'wrap ' + d);
    for (const p of [0, 1, 2]) assert.equal(FP.fmtDeg(d, p), APP.fmtAngleDeg(d, p), 'fmt ' + d + ' ' + p);
  }
  let seed = 5; const rnd = () => { seed = (seed * 16807) % 2147483647; return 2 * seed / 2147483647 - 1; };
  for (let t = 0; t < 500; t++) {
    const a = [rnd() * Math.pow(10, 3 * rnd()), rnd() * Math.pow(10, 3 * rnd())], b = [rnd(), rnd()];
    if (t % 50 === 0) a[1] = t % 100 === 0 ? -0 : 0;
    assert.ok(Object.is(FP.angleOf(a), APP.angleDegOf(a[0], a[1])), 'angle ' + a);
    const r1 = FP.relAngle(a, b), r2 = APP.relAngleDeg(a[0], a[1], b[0], b[1]);
    assert.ok(Object.is(r1, r2), 'relative ' + a + ' ' + b + ': ' + r1 + ' vs ' + r2);
  }
  assert.ok(Number.isNaN(FP.relAngle([0, 0], [1, 0])) && Number.isNaN(FP.relAngle([1, 0], [0, 0])));
  const rp = FP.replay(Y, NOMINAL);
  assert.equal(rp.floorI, Math.max(1e-12, 1e-10 * rp.peakI));
  assert.equal(rp.floorV, Math.max(1e-12, 1e-10 * rp.peakV));
  assert.equal(FP.replay(Y, PORTS.map(() => [0, 0])).floorI, 1e-12);
  // a source's phasor exactly as engine.js forms it (the default magnitude 1 for an empty field included)
  assert.deepEqual(plain(FP.phasor(2, 30)), [2 * Math.cos(30 * Math.PI / 180), 2 * Math.sin(30 * Math.PI / 180)]);
  assert.deepEqual(plain(FP.phasor('', 0)), [1, 0]);
});

/* ---------- the page ---------- */
test('the page: the study is wired outside the MCP loader, the ordinary worker and engine.js; the presentation leaves it out', () => {
  const mcp = [
    section('const NF_MODES', '/* ---------------- worker'),
    section('const WORKER_SRC = `', '`;\nlet worker'),
    section('// G3TXQ dimension table', "$('#exampleSel').onchange"),
    section('function maaFile()', 'function downloadMaa')
  ].join('\n');
  assert.doesNotMatch(mcp, /four-?port|SWFourPort|fourPortCard|fpRun/i);
  assert.doesNotMatch(ENGINE, /four-?port|fourPortTap/i, 'engine.js has no tap: only the worker’s copy has');
  const app = read('mcp/src/app.js');
  assert.doesNotMatch(app, /fourport/i, 'the MCP server does not load the study');
  assert.match(html, /<script src="fourport\.js"><\/script>\s*<script src="fourport-ui\.js"><\/script>/);
  assert.match(html, /<div class="card" id="fourPortCard" hidden><\/div>/);
  assert.match(html, /if \(typeof SWFourPortUI !== 'undefined' && !isEmbed\(\)\) SWFourPortUI\.mount\(\{ card: \$\('#fourPortCard'\), input: \(\) => \(\{ model: numericModel\(\), f: S\.calcFreq \}\), sources: \['engine\.js', 'fourport\.js'\] \}\);/);
  // every change of the model or the frequency invalidates it, as it does the convergence check
  const changed = section('function changed(', '\n}\n');
  assert.match(changed, /SWFourPortUI\.invalidate\(\)/);
  const drag = section('function dragMoved(d) {', '\n}\n');
  assert.match(drag, /SWFourPortUI\.invalidate\(\)/);
  // its worker is its own: the study module never touches the page's workers or their messages
  const ui = read('fourport-ui.js');
  assert.doesNotMatch(ui, /onWorkerMsg|WORKER_SRC|pending\.|startWorker|SOLVED_BY|mainReleased|workerUrl|\bworker\s*=|\bworker\./);
  assert.doesNotMatch(ui + read('fourport.js'), /localStorage|sessionStorage|location\.hash|SWShare|history\.(push|replace)State/, 'nothing is stored or shared');
});

test('the study stays out of the MCP image, and its two files carry the MIT header of the sources', () => {
  // the container copies an allowlist; the study's files are page-only and are not in it
  const docker = read('Dockerfile'), ignore = read('.dockerignore');
  assert.doesNotMatch(docker + ignore, /fourport/i);
  assert.match(ignore, /^\*$/m, 'the image starts from nothing and allows files one by one');
  for (const f of ['fourport.js', 'fourport-ui.js']) {
    const head = read(f).split('\n').slice(0, 2).join('\n');
    assert.match(head, /Copyright \(c\) 2026 ON(9PK Koen Van den Heuvel|6URE Joeri Van Dooren \(RF\.Guru\))[^\n]*MIT License/, f);
    assert.doesNotMatch(head, /Apache|Unlicense/, f);
  }
});

test('Help documents the study: its plane, units, the 0 V short, returned work, the ground and its limits', () => {
  const sec = section('<h3 id="m-fourport">', '<h3 id=', help);
  for (const re of [/7\.1 MHz/, /base gap/i, /10 Ω/, /peak/i, /exp\(\+jωt\)/, /½ Re\(V·I\*\)/, /ideal short/i, /not an open/i, /returns? (work|power)/i,
    /negative total/i, /never (made )?symmetric|not symmetri[sz]ed/i, /perfect mirror/i, /soil loss/i, /κ₁/, /reciprocity/i, /passiv/i, /10⁻¹¹|1e-11/,
    /background worker/i, /no (further|extra) solve|without solving again/i, /\?embed=1/, /MCP/, /share link/i, /Results/, /120 unknowns/]) {
    assert.match(sec, re, 'Help: ' + re);
  }
  const calcTab = section('<h3 id="h-calc">', '</ul>', help);
  assert.match(calcTab, /Four-port drive study/);
  assert.match(calcTab, /href="#m-fourport"/);
});
