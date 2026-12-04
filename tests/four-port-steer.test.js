// The steering readout of the four-port study (fourport.js steer()) in Node: the unit half currents the study carries
// against fresh unmodified unit solves, bit for bit; every direction the readout evaluates against the pattern of a
// fresh unmodified solve of the same drive (Calculate's own normalization); its figures against a dense reference of
// that pattern (0.01° scan, refined to 1e-7°); the classifier (no drive, not passive, no field, no single heading,
// bounds below 40 dB, tied nulls, refused elevations); quarter turns; controls the page does not admit (an off-axis
// detuned and a lengthened array, a tilted array, a low dipole whose power cap engages, other grounds); the preserved
// failures; the size of the data; determinism; what the readout gives makePattern; and the check of the data.
// Thresholds: the lane's preregistration, frozen before the product change
// (/home/ure/.hermes/cache/scratch/sw-steering-preview/PREREG.md, gates N1–N11 and H1–H15).
// Run from the repository root:  node --test tests/four-port-steer.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const v8 = require('node:v8');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
['engine.js', 'structgen.js', 'hexgen.js', 'efhwgen.js'].forEach(f => require(path.join(ROOT, f)));
require(path.join(ROOT, 'fourport.js'));
const { MM } = globalThis;          // the plain engine: every reference is a fresh, unmodified MM.solve and MM.makePattern
const FP = globalThis.SWFourPort;   // the page's copy of fourport.js: its steer() calls the page's own MM.makePattern
// the worker's copy: engine.js with the study's tap, then fourport.js, in a context of their own
const W = vm.createContext({ performance });
vm.runInContext(read('fourport.js'), W, { filename: 'fourport.js' });
vm.runInContext(W.SWFourPort.instrument(read('engine.js')), W, { filename: 'engine.js (instrumented)' });
const FPW = W.SWFourPort;
const plain = x => JSON.parse(JSON.stringify(x));

// the bundled four-square as the page's numericModel() gives it
const html = read('index.html');
const section = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return html.slice(i, j); };
const appCtx = vm.createContext({
  MM, WMStruct: globalThis.WMStruct, hexbeamFromTable: globalThis.hexbeamFromTable,
  rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL, rfGuruEfoc29: globalThis.rfGuruEfoc29,
  clone: o => JSON.parse(JSON.stringify(o)), $: () => ({ appendChild() {} }), document: { createElement: () => ({}) }
});
vm.runInContext(section('const NF_MODES', '/* ---------------- worker') + '\nglobalThis.__app = { EXAMPLES, normalize, numericModel, clone, S };', appCtx);
const APP = appCtx.__app;
APP.S.model = APP.normalize(APP.clone(APP.EXAMPLES.find(e => e.name.startsWith('4-square'))));
const P = plain(APP.numericModel());
const PORTS = ['w1b', 'w2b', 'w3b', 'w4b'], F = 7.1, E = [1, 10, 24.5, 25, 40, 60, 80];

/* ---------- drives, in physical port order, [volts peak, degrees] (the physics review's frozen drives) ---------- */
const D = {
  D0: [[1, 0], [3.0118, -50.89], [3.0118, -50.89], [5.0628, -81.42]],
  D90: [[3.0118, -50.89], [1, 0], [5.0628, -81.42], [3.0118, -50.89]],
  D180: [[5.0628, -81.42], [3.0118, -50.89], [3.0118, -50.89], [1, 0]],
  D270: [[3.0118, -50.89], [5.0628, -81.42], [1, 0], [3.0118, -50.89]],
  D15: [[1, 0], [3.0118, -50.89], [3.0118, -50.89], [5.0628, -66.42]],
  DZ: [[0, 0], [0, 0], [0, 0], [0, 0]],
  DB: [[1, 0], [1, 0], [1, 0], [1, 0]],
  DT1: [[1e-14, 0], [3.0118e-14, -50.89], [3.0118e-14, -50.89], [5.0628e-14, -81.42]],
  DT2: [[1e-11, 0], [3.0118e-11, -50.89], [3.0118e-11, -50.89], [5.0628e-11, -81.42]],
  DC: [[0.49891764607552297, -20.988036398463006], [1, 0], [0, 0], [0, 0]],
  DN: [[1.1494034768718038, 6.327186429624706], [2.8977670427517745, -51.18190871919099], [2.897767042751775, -51.18190871919102], [5.1562595925018755, -81.50283730713532]],
  DN2: [[1.1492479874544075, 6.321692111154997], [2.8978810366615924, -51.181605336524164], [2.897881036661593, -51.181605336524186], [5.156166127623209, -81.50275596984672]],
  DH: [[3.0118, -50.89], [1, 0], [4.303379999999999, -71.42], [3.0118, -50.89]]
};
D.L05 = D.D0.map((r, i) => (i === 1 ? [r[0] * 0.5, r[1]] : r));   // w2 at half its voltage
D.Z3 = D.D0.map((r, i) => (i === 2 ? [0, r[1]] : r));              // w3 at 0 V
PORTS.forEach((_, q) => { D['U' + (q + 1)] = PORTS.map((__, k) => (k === q ? [1, 0] : [0, 0])); });
const N2_DRIVES = ['D0', 'D90', 'D180', 'D270', 'D15', 'DC', 'DB', 'DN', 'DN2', 'DT2', 'L05', 'Z3'];

/* ---------- fixtures ---------- */
const withDrive = (model, ports, rows) => { const m = plain(model); m.sources = ports.map((pos, i) => ({ pos, mag: rows[i][0], phase: rows[i][1], ratio: 1 })); return m; };
const pec = n => { const m = plain(P); m.material = 0; m.ground.type = 1; m.wires.forEach(w => { w.seg = n; }); return m; };
const X1 = plain(P); X1.wires[2].z2 = 10.53;      // off-axis detuned: w3 lengthened (test only; the page refuses it)
const H1 = plain(P); H1.wires[1].z2 = 10.53;      // w2 lengthened, with its own drive DH
const T = pec(20); T.wires.forEach(w => { w.x2 += 0.6 * Math.sign(w.x1 - 5.28); w.y2 += 0.6 * Math.sign(w.y1 - 5.28); });
const GV = { sig001: { sigma: 0.001 }, sig03: { sigma: 0.03 }, eps5: { eps: 5 }, eps30: { eps: 30 } };
const CLOSE = { freq: 14.175, wires: [{ x1: -5, y1: 0, z1: 0, x2: 5, y2: 0, z2: 0, r: 0.001, seg: 20 }, { x1: -5, y1: 0.05, z1: 0, x2: 5, y2: 0.05, z2: 0, r: 0.001, seg: 80 }],
  sources: [], loads: [], tls: [], boom: null, ins: null, seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 }, ground: { type: 0, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' }, material: 0, z0: 50 };
const CLOSE_WEAK = [[0.7184189766827317, -0.6285055412146667], [0.695610648238033, 180]];
// a horizontal half-wave dipole 1 m over real ground, solved over the perfect mirror: Calculate's power cap engages
const DIPOLE = { freq: 14.1, wires: [{ x1: 0, y1: -5.3, z1: 1, x2: 0, y2: 5.3, z2: 1, r: 0.001, seg: -1 }], sources: [], loads: [], tls: [], boom: null, ins: null,
  seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 }, ground: { type: 2, height: 0, eps: 13, sigma: 0.005, nf: 'perfect' }, material: 0, z0: 50 };

const studies = new Map();
function studyOf(name, model, f = F, ports = PORTS) {
  if (!studies.has(name)) studies.set(name, name === 'P' ? FPW.study(withDrive(model, ports, D.D0), f) : FPW.core(withDrive(model, ports, ports.map(() => [1, 0])), f, ports));
  return studies.get(name);
}
const directs = new Map();
function direct(model, f, ports, rows, key) {
  const k = key && key + JSON.stringify(rows);
  if (k && directs.has(k)) return directs.get(k);
  const m = withDrive(model, ports, rows), res = MM.solve(m, f), out = { m, res, pat: MM.makePattern(res, m) };
  if (k) directs.set(k, out);
  return out;
}
const phasors = rows => rows.map(([mag, ph]) => FP.phasor(mag, ph));
// the readout, with every direction it evaluates and what it gave makePattern
function readout(s, rows, e, fn = FP.steer) {
  const pts = [], made = [], orig = MM.makePattern;
  MM.makePattern = function (res, model) { made.push({ res, model }); return orig.call(this, res, model); };
  try { return { r: fn(s, phasors(rows), e, (el, az, G) => pts.push([el, az, G])), pts, made }; } finally { MM.makePattern = orig; }
}

/* ---------- the dense reference: rules R5–R9 on a 0.01° scan of the direct pattern, refined to 1e-7° ---------- */
const { wrap360, adist } = FP;
function golden(fn, a, b, tol, wantMax) {
  const r = (Math.sqrt(5) - 1) / 2; let c = b - r * (b - a), d = a + r * (b - a), fc = fn(c), fd = fn(d);
  while (b - a > tol) {
    if (wantMax ? fc > fd : fc < fd) { b = d; d = c; fd = fc; c = b - r * (b - a); fc = fn(c); }
    else { a = c; c = d; fc = fd; d = a + r * (b - a); fd = fn(d); }
  }
  const x = (a + b) / 2; return { x, f: fn(x) };
}
function dense(pat, e) {
  const Pf = a => pat.gain(e, wrap360(a)).tot, N = 36000, g = new Float64Array(N);
  for (let i = 0; i < N; i++) g[i] = Pf(i / 100);
  const ext = wantMax => { const o = []; for (let i = 0; i < N; i++) { const a = g[(i + N - 1) % N], b = g[i], c = g[(i + 1) % N]; if (wantMax ? b >= a && b > c : b <= a && b < c) o.push(i); } return o; };
  const maxima = ext(true).map(i => golden(Pf, i / 100 - 0.01, i / 100 + 0.01, 1e-7, true)).map(r => ({ az: wrap360(r.x), p: r.f }));
  const minima = ext(false).map(i => golden(Pf, i / 100 - 0.01, i / 100 + 0.01, 1e-7, false)).map(r => ({ az: wrap360(r.x), p: r.f }));
  if (!maxima.length) return { state: 'no-heading' };
  const head = maxima.reduce((a, b) => (b.p > a.p ? b : a)), deep = minima.reduce((a, b) => (b.p < a.p ? b : a));
  const q = x => x.p / head.p;
  if (q(deep) > Math.pow(10, -0.1) || maxima.some(x => x !== head && adist(x.az, head.az) >= 30 && q(x) >= Math.pow(10, -0.05))) return { state: 'no-heading' };
  const back = Pf(head.az + 180);
  const set = minima.filter(x => x === deep || (adist(x.az, deep.az) >= 30 && q(x) <= Math.pow(10, 0.05) * q(deep)) || (q(x) <= 1e-4 && q(deep) <= 1e-4));
  return { state: 'figures', heading: head.az, fbDb: back <= 1e-4 * head.p ? null : 10 * Math.log10(head.p / back),
    nullDepthDb: q(deep) <= 1e-4 ? null : 10 * Math.log10(head.p / deep.p), nullAz: set.length <= 2 ? set.map(x => x.az).sort((a, b) => a - b) : 'several', nullCount: set.length };
}
// N3: heading 0.01°, F/B 0.01 dB, null depth 0.05 dB, the same number of null azimuths each within 0.01° (H15)
function sameFigures(label, r, ref) {
  assert.equal(r.state, ref.state, label + ': classification');
  if (ref.state !== 'figures') return;
  assert.ok(adist(r.heading, ref.heading) <= 0.01, label + ': heading ' + r.heading + ' vs ' + ref.heading);
  if (ref.fbDb === null || r.fbDb === null) assert.equal(r.fbDb, ref.fbDb, label + ': F/B bound');
  else assert.ok(Math.abs(r.fbDb - ref.fbDb) <= 0.01, label + ': F/B ' + r.fbDb + ' vs ' + ref.fbDb);
  if (ref.nullDepthDb === null || r.nullDepthDb === null) assert.equal(r.nullDepthDb, ref.nullDepthDb, label + ': null bound');
  else assert.ok(Math.abs(r.nullDepthDb - ref.nullDepthDb) <= 0.05, label + ': null ' + r.nullDepthDb + ' vs ' + ref.nullDepthDb);
  if (ref.nullAz === 'several') { assert.equal(r.nullAz, 'several', label); return; }
  assert.ok(Array.isArray(r.nullAz) && r.nullAz.length === ref.nullAz.length, label + ': null azimuths ' + JSON.stringify(r.nullAz) + ' vs ' + JSON.stringify(ref.nullAz));
  r.nullAz.forEach((a, i) => assert.ok(adist(a, ref.nullAz[i]) <= 0.01, label + ': null azimuth ' + a + ' vs ' + ref.nullAz[i]));
}
// N2: every evaluated direction within 1e-12 of the reference cut's peak; the currents given to makePattern within
// 1e-12 A + 1e-10 max|I| of the direct solve's (scaled back by the drive's largest voltage)
function parity(label, s, model, f, ports, rows, e, key) {
  const { r, pts, made } = readout(s, rows, e);
  const ref = direct(model, f, ports, rows, key);
  assert.equal(made.length, 1, label + ': one makePattern call');
  const peak = Math.max(...pts.slice(0, 360).map(([el, az]) => ref.pat.gain(el, az).tot));
  let worst = 0;
  for (const [el, az, G] of pts) worst = Math.max(worst, Math.abs(G - ref.pat.gain(el, az).tot));
  assert.ok(worst <= 1e-12 * peak, label + ': |ΔG| ' + worst + ' against ' + 1e-12 * peak);
  const vmax = Math.max(...phasors(rows).map(z => Math.hypot(z[0], z[1]))), res = made[0].res;
  let imax = 0, err = 0;
  for (let h = 0; h < res.halfRe.length; h++) {
    imax = Math.max(imax, Math.hypot(ref.res.halfRe[h], ref.res.halfIm[h]));
    err = Math.max(err, Math.hypot(res.halfRe[h] * vmax - ref.res.halfRe[h], res.halfIm[h] * vmax - ref.res.halfIm[h]));
  }
  assert.ok(err <= 1e-12 + 1e-10 * imax, label + ': currents ' + err);
  // H13: at most 360 samples, 16 per local extreme and the opposite azimuth
  if (r.maxima) assert.ok(r.evals <= 360 + 16 * (r.maxima.length + r.minima.length) + 2, label + ': ' + r.evals + ' evaluations');
  assert.equal(r.evals, pts.length);
  return { r, ref, pts, made };
}

test('the study carries the unit half currents of its four solves, bit for bit, and 16,320 bytes of them (N1, H1, H2)', () => {
  const s = studyOf('P', P);
  assert.equal(FP.steerReadable(s), true);
  assert.equal(s.steer.n, 136); assert.equal(s.segments, 68);
  PORTS.forEach((_, q) => {
    const u = direct(P, F, PORTS, D['U' + (q + 1)], 'P');
    for (let h = 0; h < 136; h++) assert.ok(Object.is(s.steer.re[q][h], u.res.halfRe[h]) && Object.is(s.steer.im[q][h], u.res.halfIm[h]), 'port ' + q + ' half ' + h);
    if (q === 0) {
      u.res.mesh.halves.forEach((hv, h) => {
        const g = s.steer.geom.subarray(7 * h, 7 * h + 7);
        [hv.mid[0], hv.mid[1], hv.mid[2], hv.len, hv.seg.dir[0], hv.seg.dir[1], hv.seg.dir[2]].forEach((x, c) => assert.ok(Object.is(g[c], x), 'geometry ' + h + '.' + c));
      });
      assert.ok(Object.is(s.steer.k, u.res.k) && Object.is(s.steer.lambda, u.res.lambda) && Object.is(s.lambda, u.res.lambda));
    }
  });
  // H2: the added data, raw and as the worker's message carries it
  const raw = s.steer.geom.byteLength + s.steer.re.concat(s.steer.im).reduce((a, x) => a + x.byteLength, 0);
  assert.equal(raw, 136 * 15 * 8);
  assert.equal(raw, 16320);
  const without = Object.assign({}, s); delete without.steer;
  const added = v8.serialize(s).length - v8.serialize(without).length;
  assert.ok(added <= 17000, 'serialized steering data ' + added + ' bytes');
  assert.ok(2 * (FP.CAPS.unknowns + FP.CAPS.wires) * 15 * 8 === 29760, 'the general bound');
});

test('every direction the readout evaluates equals the pattern of a fresh solve of the same drive (N2, H3a, H13)', () => {
  const s = studyOf('P', P);
  for (const name of N2_DRIVES) for (const e of E) {
    const { r, ref } = parity(name + ' at ' + e + '°', s, P, F, PORTS, D[name], e, 'P');
    assert.equal(ref.pat.scale, 1, 'Calculate does not cap this drive');
    if (r.maxima) assert.ok(r.evals <= 600, name + ' ' + e + ': ' + r.evals);
  }
  // the unit drives: the same currents and Pin bits as the fresh unit solves, so the same gain bits
  for (let q = 1; q <= 4; q++) for (const e of E) {
    const { pts, made } = readout(s, D['U' + q], e), ref = direct(P, F, PORTS, D['U' + q], 'P');
    assert.ok(Object.is(made[0].res.Pin, ref.res.Pin), 'U' + q + ' Pin');
    for (const [el, az, G] of pts) assert.ok(G === ref.pat.gain(el, az).tot, 'U' + q + ' at ' + el + '/' + az);
  }
});

test('the figures against a dense reference of the direct pattern (N3)', () => {
  const s = studyOf('P', P);
  for (const name of ['D0', 'D15', 'DC', 'DN', 'DN2', 'L05', 'Z3', 'DB']) for (const e of [10, 24.5, 25, 60]) {
    sameFigures(name + ' at ' + e + '°', FP.steer(s, phasors(D[name]), e), dense(direct(P, F, PORTS, D[name], 'P').pat, e));
  }
});

test('anchor: the bundled drive at 24.5° is where Calculate finds its strongest direction, with its front-to-back (N4, H11)', () => {
  assert.equal(FP.STEER.el, 24.5);
  const m = withDrive(P, PORTS, D.D0);
  assert.deepEqual(PORTS.map(pos => { const x = P.sources.find(y => y.pos === pos); return [x.mag, x.phase]; }), D.D0, 'D0 is the bundled drive');
  const an = MM.analyzeSolved(MM.solve(m, F), m);
  assert.equal(an.el, 24.5); assert.equal(an.az, 45);
  const r = FP.steer(studyOf('P', P), phasors(D.D0), 24.5);
  assert.equal(r.state, 'figures');
  assert.ok(Math.abs(r.heading - 45) <= 1e-6, 'heading ' + r.heading);
  assert.ok(Math.abs(r.fbDb - an.fb) <= 1e-9, 'F/B ' + r.fbDb + ' vs ' + an.fb);
  assert.equal(r.backAz, 225);
});

test('the classifier: no drive, no single heading, bounds below 40 dB, tied nulls, refused elevations (N5, H14)', () => {
  const s = studyOf('P', P), at = (name, e) => FP.steer(s, phasors(D[name]), e);
  assert.equal(at('DZ', 24.5).state, 'no-drive');
  assert.equal(at('DT1', 24.5).state, 'no-drive');
  for (const e of E) { const r = at('DB', e); assert.equal(r.state, 'no-heading', 'DB at ' + e); assert.equal(r.fbDb, undefined); assert.equal(r.nullAz, undefined); }
  const dn = at('DN', 25);
  assert.equal(dn.state, 'figures'); assert.equal(dn.nullDepthDb, null); assert.equal(dn.fbDb, null); assert.equal(dn.nullAz.length, 1);
  assert.equal(Math.round(dn.nullAz[0] * 10) / 10, 225);
  const d0 = at('D0', 25);
  assert.deepEqual(d0.nullAz.map(a => (Math.round(a * 10) / 10).toFixed(1)), ['187.4', '262.6']);
  // D15: two tied nulls up to 25°; from 40° on its one minimum at 225° (the PREREG's E2 range was 1–25°)
  for (const e of [1, 10, 24.5, 25]) assert.equal(at('D15', e).nullAz.length, 2, 'D15 at ' + e);
  for (const e of [40, 60, 80]) assert.deepEqual(at('D15', e).nullAz, [225], 'D15 at ' + e);
  for (const e of E) assert.equal(at('DC', e).nullCount, 1, 'DC at ' + e);
  // H14: below the floor every minimum ties, however close; DN has only one
  const dn2 = at('DN2', 25);
  assert.equal(dn2.nullDepthDb, null); assert.equal(dn2.nullAz.length, 2);
  assert.ok(Math.abs(dn2.nullAz[1] - dn2.nullAz[0] - 2.236) < 0.01, JSON.stringify(dn2.nullAz));
  assert.equal(at('DN', 10).nullAz, 'several');
  // DT2 = D0 scaled by 1e-11
  for (const e of E) {
    const a = at('DT2', e), b = at('D0', e);
    assert.ok(adist(a.heading, b.heading) <= 1e-9 && Math.abs(a.fbDb - b.fbDb) <= 1e-9 && Math.abs(a.nullDepthDb - b.nullDepthDb) <= 1e-9, 'DT2 at ' + e);
  }
  // elevations outside 1–80° (or not a number) are refused before anything is computed
  const num = t => { const x = String(t).trim(); return x === '' ? NaN : Number(x); };
  for (const t of ['0', '0.5', '80.5', 'NaN', '', 'abc', '-10', 'Infinity']) {
    const { r, made, pts } = readout(s, D.D0, num(t));
    assert.equal(r.state, 'bad-elevation', JSON.stringify(t)); assert.equal(made.length, 0); assert.equal(pts.length, 0);
  }
  for (const t of ['1', '80', ' 1e1 ']) assert.equal(FP.steer(s, phasors(D.D0), num(t)).state, 'figures', t);
});

test('not passive and no field: nothing is normalized by a negative work, nothing is read from no field (N6)', () => {
  const sw = studyOf('W', CLOSE, 14.175, ['w1c', 'w2c']);
  const want = -1.570230533e-6, total = FP.replay(sw.Y, phasors(CLOSE_WEAK)).total;
  assert.ok(Math.abs(total - want) <= 2e-6 * Math.abs(want), 'the frozen weak drive: ' + total);
  const { r, made } = readout(sw, CLOSE_WEAK, 24.5);
  assert.equal(r.state, 'not-passive'); assert.equal(made.length, 0);
  const vmax = Math.max(...phasors(CLOSE_WEAK).map(z => Math.hypot(z[0], z[1])));
  assert.ok(Math.abs(r.Pin * vmax * vmax - total) <= 1e-12 * Math.abs(total));
  // at the horizon the real-ground reflection cancels a vertical array's field: the function itself, past the range check
  const z = readout(studyOf('P', P), D.D0, 0, FP.steerAt);
  assert.equal(z.r.state, 'no-field'); assert.equal(z.pts.length, 360);
  assert.ok(z.pts.every(p => p[2] === 0));
});

test('quarter turns rotate the figures exactly on the vertical snapshot (N7)', () => {
  const s = studyOf('P', P);
  for (const e of E) {
    const b = FP.steer(s, phasors(D.D0), e);
    ['D90', 'D180', 'D270'].forEach((name, t) => {
      const r = FP.steer(s, phasors(D[name]), e), turn = 90 * (t + 1);
      assert.ok(adist(r.heading, b.heading + turn) <= 1e-6, name + ' at ' + e);
      assert.ok(Math.abs(r.fbDb - b.fbDb) <= 1e-6 && Math.abs(r.nullDepthDb - b.nullDepthDb) <= 1e-6, name + ' at ' + e);
      const rot = b.nullAz.map(a => wrap360(a + turn)).sort((x, y) => x - y);
      assert.equal(r.nullAz.length, rot.length);
      r.nullAz.forEach((a, i) => assert.ok(adist(a, rot[i]) <= 1e-6, name + ' null at ' + e));
    });
  }
});

test('controls the page does not admit, through core(): an off-axis detuned and a lengthened array (N8)', () => {
  assert.equal(FP.admit(withDrive(X1, PORTS, D.D0), F).ok, false, 'the page refuses X1');
  assert.equal(FP.admit(withDrive(H1, PORTS, D.DH), F).ok, false);
  for (const [name, model, rows] of [['X1', X1, D.D0], ['H1', H1, D.DH]]) {
    const s = studyOf(name, model);
    PORTS.forEach((_, q) => {
      const u = direct(model, F, PORTS, D['U' + (q + 1)], name);
      for (let h = 0; h < s.steer.n; h++) assert.ok(Object.is(s.steer.re[q][h], u.res.halfRe[h]) && Object.is(s.steer.im[q][h], u.res.halfIm[h]), name + ' port ' + q + ' half ' + h);
    });
    for (const e of E) {
      const { r, ref } = parity(name + ' at ' + e + '°', s, model, F, PORTS, rows, e, name);
      sameFigures(name + ' at ' + e + '°', r, dense(ref.pat, e));
      if (name === 'X1' && e <= 60 && r.state === 'figures') assert.ok(adist(r.heading, 45) > 1, 'X1 at ' + e + ' steers off the diagonal: ' + r.heading);
    }
  }
});

test('a tilted array: the horizontal part of the pattern is in the readout (N9)', () => {
  const s = studyOf('T', T);
  PORTS.forEach((_, q) => {
    const u = direct(T, F, PORTS, D['U' + (q + 1)], 'T');
    for (let h = 0; h < s.steer.n; h++) assert.ok(Object.is(s.steer.re[q][h], u.res.halfRe[h]) && Object.is(s.steer.im[q][h], u.res.halfIm[h]), 'T port ' + q + ' half ' + h);
  });
  let hmax = 0, tmax = 0;
  for (const e of E) {
    const { ref, pts } = parity('T at ' + e + '°', s, T, F, PORTS, D.D0, e, 'T');
    for (const [el, az] of pts.slice(0, 360)) { const g = ref.pat.gain(el, az); hmax = Math.max(hmax, g.h); tmax = Math.max(tmax, g.tot); }
  }
  assert.ok(Math.sqrt(hmax / tmax) > 1e-4, 'max|Fφ| / max|F| = ' + Math.sqrt(hmax / tmax));
});

test('preserved failures: the tilted rotations and the close pair stay as they were (N10)', () => {
  // quarter turns on the tilted array are not exact in the solver (quadrature thresholds hit exactly), and stay so
  const NEXT = [1, 3, 0, 2];
  const cur = rows => { const { res } = direct(T, F, PORTS, rows, 'T'); return PORTS.map(p => { const x = res.sources.find(y => y.spec === p); return [x.Ir, x.Ii]; }); };
  const I0 = cur(D.D0);
  let worst = 0;
  ['D90', 'D180', 'D270'].forEach((name, t) => {
    let ref = I0.slice();
    for (let k = 0; k <= t; k++) { const nx = new Array(4); NEXT.forEach((dst, src) => { nx[dst] = ref[src]; }); ref = nx; }
    const I = cur(D[name]), err = Math.max(...I.map((z, p) => Math.hypot(z[0] - ref[p][0], z[1] - ref[p][1]))), tol = 1e-12 + 1e-9 * Math.max(...ref.map(z => Math.hypot(z[0], z[1])));
    assert.ok(err > tol, name + ': ' + err + ' still exceeds ' + tol);
    worst = Math.max(worst, err);
  });
  assert.ok(Math.abs(worst - 3.77e-7) <= 0.01 * 3.77e-7, 'worst ' + worst);
  // the close pair's frozen weak drive still has a negative work as solved directly
  const { res } = direct(CLOSE, 14.175, ['w1c', 'w2c'], CLOSE_WEAK);
  assert.ok(Math.abs(res.Pin + 1.570230533e-6) <= 2e-6 * 1.570230533e-6, 'Pin ' + res.Pin);
});

test('the ground: Y is the same for εr and σ, the readout is not (N11)', () => {
  const s = studyOf('P', P), base = FP.steer(s, phasors(D.D0), 25);
  let moved = 0;
  for (const [name, g] of Object.entries(GV)) {
    const m = plain(P); Object.assign(m.ground, g);
    const sg = studyOf('G.' + name, m);
    sg.Y.forEach((row, i) => row.forEach((z, j) => assert.ok(Object.is(z[0], s.Y[i][j][0]) && Object.is(z[1], s.Y[i][j][1]), name + ' Y')));
    assert.deepEqual(plain(sg.ground.requested), plain(m.ground));
    const { r } = parity(name + ' at 25°', sg, m, F, PORTS, D.D0, 25, 'G.' + name);
    moved = Math.max(moved, Math.abs(r.fbDb - base.fbDb));
  }
  assert.ok(moved > 0.01, 'F/B moves by ' + moved + ' dB');
});

test('the power cap of Calculate is not run: it scales every direction alike, so the ratios do not change (H3b)', () => {
  const s = studyOf('dipole', DIPOLE, 14.1, ['w1c']);
  const ref = direct(DIPOLE, 14.1, ['w1c'], [[1, 0]]);
  assert.equal(ref.res.mirrorMix, true);
  assert.ok(ref.pat.scale < 1 && ref.pat.ratio > 1, 'the cap engages on this control: scale ' + ref.pat.scale);
  for (const e of [10, 30]) {
    const { r, pts } = readout(s, [[1, 0]], e);
    const head = pts.slice(0, 360).reduce((a, b) => (b[2] > a[2] ? b : a));
    const refHead = ref.pat.gain(head[0], head[1]).tot;
    let worst = 0;
    for (const [el, az, G] of pts) { const qr = G / head[2], qc = ref.pat.gain(el, az).tot / refHead; worst = Math.max(worst, Math.abs(qr - qc) / Math.max(qc, 1e-300)); }
    assert.ok(worst <= 1e-14, 'relative ratio difference ' + worst + ' at ' + e);
    assert.ok(Math.abs(pts[0][2] * ref.pat.scale - ref.pat.gain(pts[0][0], pts[0][1]).tot) <= 1e-12 * refHead, 'only the scale differs');
    assert.equal(r.state, 'no-heading', 'a dipole has two equal lobes');
  }
});

test('deterministic, and makePattern reads only what the readout gives it (H4, H5)', () => {
  const s = studyOf('P', P);
  const first = JSON.stringify(FP.steer(s, phasors(D.D15), 24.5));
  for (let i = 0; i < 20; i++) assert.equal(JSON.stringify(FP.steer(s, phasors(D.D15), 24.5)), first);
  // a guard that throws on any property the readout did not supply (a missing one would be read as undefined)
  const guard = (o, where) => (o === null || typeof o !== 'object' || ArrayBuffer.isView(o) ? o : new Proxy(o, {
    get(t, k) { if (typeof k === 'symbol') return t[k]; if (!(k in t)) throw new Error('makePattern read ' + where + '.' + String(k) + ', which the readout does not give'); return guard(t[k], where + '.' + String(k)); }
  }));
  const orig = MM.makePattern;
  MM.makePattern = (res, model) => orig(guard(res, 'res'), guard(model, 'model'));
  try { assert.equal(JSON.stringify(FP.steer(s, phasors(D.D15), 24.5)), first); } finally { MM.makePattern = orig; }
});

test('the steering data is checked before use: anything else withholds the readout, never the study (fail closed)', () => {
  const s = studyOf('P', P);
  const bad = [
    ['missing', x => { delete x.steer; }],
    ['plain arrays (a JSON round trip)', x => { x.steer = plain(x.steer); }],
    ['short geometry', x => { x.steer.geom = x.steer.geom.subarray(0, 7 * 135); }],
    ['a NaN current', x => { x.steer.re[2][5] = NaN; }],
    ['an infinite position', x => { x.steer.geom[3] = Infinity; }],
    ['three ports', x => { x.steer.re.pop(); }],
    ['another k', x => { x.steer.k *= 1 + 1e-15; }],
    ['another λ', x => { x.steer.lambda = x.lambda * 2; x.steer.k = 2 * Math.PI / x.steer.lambda; }],
    ['another n', x => { x.steer.n = 134; }],
    ['Float32 currents', x => { x.steer.im[0] = Float32Array.from(x.steer.im[0]); }],
    ['no ground', x => { delete x.ground; }]
  ];
  assert.equal(FP.steerReadable(structuredClone(s)), true, 'a structured clone, as postMessage gives it');
  for (const [label, edit] of bad) { const x = structuredClone(s); edit(x); assert.equal(FP.steerReadable(x), false, label); }
});
