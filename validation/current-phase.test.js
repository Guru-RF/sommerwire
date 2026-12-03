// Multi-source solved antenna-gap current phase in Calculate (index.html, help.html):
// angle wrapping, negative-zero policy, scale-aware near-null rule, order-independent physical
// default reference, no silent reference switching, physical identity & orientation tracing,
// same-gap/same-junction disambiguation, TL & coax network boundaries, coarsened passive wires,
// conservative unverified/old-result handling, zero extra solves, and Help wording.
'use strict';
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = f => readFileSync(path.join(ROOT, f), 'utf8');
['engine.js', 'hexgen.js', 'structgen.js'].forEach(f => require(path.join(ROOT, f)));
const { MM } = globalThis;

const html = read('index.html');
const help = read('help.html');

function section(start, end, src = html) {
  const i = src.indexOf(start);
  assert.ok(i >= 0, 'missing start marker: ' + start);
  const j = src.indexOf(end, i + start.length);
  assert.ok(j > i, 'missing end marker: ' + end);
  return src.slice(i, j);
}

// Independent angle reference arithmetic (never calls app helpers)
function indepWrap(deg) {
  let a = deg % 360;
  if (a <= -180) a += 360;
  if (a > 180) a -= 360;
  return a === 0 ? 0 : a;
}
function indepAbsDeg(s) {
  return indepWrap(Math.atan2(s.Ii, s.Ir) * 180 / Math.PI);
}
function indepRelDeg(s, ref) {
  return indepWrap(indepAbsDeg(s) - indepAbsDeg(ref));
}
function indepFmt1(deg) {
  let r = Math.round(indepWrap(deg) * 10) / 10;
  if (r <= -180) r = 180;
  if (r === 0) r = 0;
  return r.toFixed(1);
}

function loadPhaseCtx() {
  const nodes = {};
  const makeNode = id => {
    const classes = new Set();
    return {
      id, innerHTML: '', textContent: '', title: '', value: '', hidden: false,
      firstChild: null,
      classList: {
        toggle(c, on) { if (on) classes.add(c); else classes.delete(c); },
        contains(c) { return classes.has(c); }
      },
      appendChild() {},
      querySelector() { return null; },
      focus() { this._focused = true; }
    };
  };
  const $ = id => (nodes[id] ||= makeNode(id));
  const ctx = vm.createContext({
    MM,
    WMStruct: globalThis.WMStruct,
    hexbeamFromTable: globalThis.hexbeamFromTable,
    fmt: (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : '–'),
    $,
    document: { createElement: () => ({}) }
  });
  const appPart = section('const NF_MODES', '/* ---------------- worker');
  const workerPart = section('const WORKER_SRC =', 'let worker =');
  const stalePart = section('function syncSrcStale()', 'function setStatus(');
  const phasePart = section('/* Multi-source solved antenna-gap current phase', 'function renderResults()');
  vm.runInContext(appPart + '\n' + workerPart + '\n' + stalePart + '\n' + phasePart + `
const __packSelf = { postMessage() {} };
const __pack = new Function('self', 'MM', WORKER_SRC + '; return pack;')(__packSelf, MM);
globalThis.__phaseApi = {
  EXAMPLES, normalize, numericModel, clone, S, RSRC,
  PHASE_ABS_FLOOR, PHASE_REL_FLOOR,
  wrapAngleDeg, fmtAngleDeg, dirLabel,
  traceSourcePlanes, analyzeSourcePhases, renderSrcRes, syncSrcStale,
  pack: __pack, $
};`, ctx, { filename: 'index.html (phase helpers)' });
  return ctx.__phaseApi;
}

const w = (x1, y1, z1, x2, y2, z2, r = 1, seg = -1) => ({
  x1: String(x1), y1: String(y1), z1: String(z1),
  x2: String(x2), y2: String(y2), z2: String(z2),
  r: String(r), seg: String(seg)
});

function numericOf(api, m) {
  api.S.model = api.normalize(api.clone(m));
  return api.numericModel();
}

function fourSquare(api) {
  const ex = api.EXAMPLES.find(e => e.name.startsWith('4-square'));
  assert.ok(ex, 'bundled 4-square example must exist');
  return { ex, num: numericOf(api, ex) };
}

function fourSquareY(num, f) {
  const order = ['w1b', 'w2b', 'w3b', 'w4b'];
  const Y = Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => [0, 0]));
  for (let col = 0; col < 4; col++) {
    const m = JSON.parse(JSON.stringify(num));
    m.sources = order.map((pos, k) => ({ pos, phase: 0, mag: k === col ? 1 : 0, ratio: 1 }));
    const r = MM.solve(m, f);
    for (let row = 0; row < 4; row++) {
      const s = r.sources.find(x => x.spec === order[row]);
      Y[row][col] = [s.Ir, s.Ii];
    }
  }
  return Y;
}

test('angle wrap policy: (-180, +180] and no negative zero', () => {
  const api = loadPhaseCtx();
  assert.equal(api.PHASE_ABS_FLOOR, 1e-12);
  assert.equal(api.PHASE_REL_FLOOR, 1e-10);
  assert.equal(Object.is(api.wrapAngleDeg(-0), 0), true);
  assert.equal(Object.is(api.wrapAngleDeg(0), 0), true);
  assert.equal(Object.is(api.wrapAngleDeg(360), 0), true);
  assert.equal(Object.is(api.wrapAngleDeg(-360), 0), true);
  assert.equal(api.fmtAngleDeg(-0), '0.0');
  assert.equal(api.fmtAngleDeg(-0.04), '0.0');
  assert.equal(api.fmtAngleDeg(-1e-15), '0.0');
  assert.equal(api.fmtAngleDeg(-0.06), '-0.1');
  assert.equal(api.wrapAngleDeg(-180), 180);
  assert.equal(api.wrapAngleDeg(180), 180);
  assert.equal(api.wrapAngleDeg(540), 180);
  assert.equal(api.wrapAngleDeg(-540), 180);
  assert.equal(api.fmtAngleDeg(-180), '180.0');
  assert.equal(api.fmtAngleDeg(180), '180.0');
  assert.equal(api.fmtAngleDeg(-179.9981), '180.0');
  assert.equal(api.fmtAngleDeg(179.9981), '180.0');
  assert.equal(api.fmtAngleDeg(-179.94), '-179.9');
  assert.equal(api.fmtAngleDeg(179.94), '179.9');
  assert.equal(api.fmtAngleDeg(180.1), '-179.9');
  assert.equal(api.fmtAngleDeg(-180.1), '179.9');
  assert.equal(Number.isNaN(api.wrapAngleDeg(NaN)), true);
  assert.equal(api.fmtAngleDeg(NaN), '–');
  assert.equal(api.fmtAngleDeg(Infinity), '–');
});

test('bundled 4-square: order-independent default w1b, matches independent atan2 on packed and raw solve, zero extra solves on ref switch', () => {
  const api = loadPhaseCtx();
  const { ex, num } = fourSquare(api);
  const packed = api.pack(num, ex.freq);
  const raw = MM.solve(num, ex.freq);

  for (const res of [packed, raw]) {
    const a = api.analyzeSourcePhases(res, num, null);
    assert.ok(a);
    // Preserves source row order w2b, w1b, w3b, w4b
    assert.deepEqual(a.rows.map(r => r.canon), ['w2b', 'w1b', 'w3b', 'w4b']);
    assert.equal(a.refState, 'ok');
    assert.equal(a.refName, 'w1b');
    assert.equal(a.refExplicit, false);
    assert.equal(a.rows[1].isRef, true);
    assert.equal(a.rows[1].relText, '0.0');
    assert.ok(a.rows.every(r => r.dirText === '+Z'));

    const refRaw = raw.sources[1];
    for (let i = 0; i < 4; i++) {
      assert.equal(a.rows[i].status, 'ok');
      assert.equal(a.rows[i].absText, indepFmt1(indepAbsDeg(raw.sources[i])));
      assert.equal(a.rows[i].relText, indepFmt1(indepRelDeg(raw.sources[i], refRaw)));
      assert.ok(Math.abs(indepWrap(a.rows[i].absDeg - indepAbsDeg(raw.sources[i]))) < 1e-11);
      assert.ok(Math.abs(indepWrap(a.rows[i].relDeg - indepRelDeg(raw.sources[i], refRaw))) < 1e-11);
    }
  }

  // Permuting input source order still picks w1b as default reference
  const perm = JSON.parse(JSON.stringify(num));
  perm.sources = [num.sources[3], num.sources[2], num.sources[0], num.sources[1]];
  const permPack = api.pack(perm, ex.freq);
  const permA = api.analyzeSourcePhases(permPack, perm, null);
  assert.equal(permA.refName, 'w1b');
  assert.deepEqual(permA.rows.map(r => r.canon), ['w4b', 'w3b', 'w2b', 'w1b']);
  assert.equal(permA.rows[3].relText, '0.0');

  // Reference switching uses zero MM.solve / MM.analyze calls
  const origSolve = MM.solve, origAnalyze = MM.analyze;
  let solves = 0;
  MM.solve = (...args) => { solves++; return origSolve(...args); };
  MM.analyze = (...args) => { solves++; return origAnalyze(...args); };
  try {
    for (const [refName, idx] of [['w2b', 0], ['w3b', 2], ['w4b', 3]]) {
      const b = api.analyzeSourcePhases(packed, num, refName);
      assert.equal(b.refState, 'ok');
      assert.equal(b.refName, refName);
      assert.equal(b.refExplicit, true);
      assert.equal(b.rows[idx].isRef, true);
      assert.equal(b.rows[idx].relText, '0.0');
      for (let i = 0; i < 4; i++) {
        assert.equal(b.rows[i].relText, indepFmt1(indepRelDeg(raw.sources[i], raw.sources[idx])));
        assert.equal(b.rows[i].absText, indepFmt1(indepAbsDeg(raw.sources[i])));
      }
    }
    assert.equal(solves, 0, 'switching phase reference must perform zero solves');
  } finally {
    MM.solve = origSolve;
    MM.analyze = origAnalyze;
  }
});

test('bundled Dual-band Yagi pair 2 m 70 cm.maa (2 sources + passive wire coarsening): verified via existing solve evidence', () => {
  const api = loadPhaseCtx();
  const parsed = MM.parseMAA(read('models/Dual-band Yagi pair 2 m 70 cm.maa'));
  const lam = MM.lambdaOf(parsed.freq);
  const model = api.normalize(Object.assign({}, parsed, {
    wires: parsed.wires.map(wr => {
      const r = MM.evalExpr(wr.r, lam);
      return { x1: wr.x1, y1: wr.y1, z1: wr.z1, x2: wr.x2, y2: wr.y2, z2: wr.z2, r: String(+(Math.abs(r) * 1000).toFixed(4)), seg: String(wr.seg) };
    })
  }));
  const num = numericOf(api, model);
  const packed = api.pack(num, num.freq);
  assert.ok(packed.warnings.some(msg => msg.startsWith('To stay within 2500 unknowns') && msg.includes('w12:')));
  const a = api.analyzeSourcePhases(packed, num, null);
  assert.ok(a);
  assert.equal(a.refState, 'ok');
  assert.equal(a.refName, 'w3c');
  assert.deepEqual(a.rows.map(r => r.canon), ['w3c', 'w16c']);
  assert.deepEqual(a.rows.map(r => r.dirText), ['−Z', '−Z']);
  for (let i = 0; i < 2; i++) {
    assert.equal(a.rows[i].status, 'ok');
    assert.equal(a.rows[i].absText, indepFmt1(indepAbsDeg(packed.sources[i])));
    assert.equal(a.rows[i].relText, indepFmt1(indepRelDeg(packed.sources[i], packed.sources[0])));
    assert.notEqual(a.rows[i].relText, '-0.0');
  }
});

test('global phase rotation & asymmetric drive: relative phase invariant under rotation and crosses ±180° cleanly', () => {
  const api = loadPhaseCtx();
  const { ex, num } = fourSquare(api);
  const baseRes = api.pack(num, ex.freq);
  const base = api.analyzeSourcePhases(baseRes, num, null);

  const rotModel = JSON.parse(JSON.stringify(num));
  rotModel.sources.forEach(s => { s.phase += 140; });
  const rotRes = api.pack(rotModel, ex.freq);
  const rot = api.analyzeSourcePhases(rotRes, rotModel, null);
  for (let i = 0; i < 4; i++) {
    assert.ok(Math.abs(indepWrap(rot.rows[i].relDeg - base.rows[i].relDeg)) < 1e-10);
    assert.equal(rot.rows[i].relText, base.rows[i].relText);
    assert.ok(Math.abs(indepWrap(rot.rows[i].absDeg - (base.rows[i].absDeg + 140))) < 1e-10);
    assert.equal(rot.rows[i].absText, indepFmt1(indepAbsDeg(rotRes.sources[i])));
  }

  const asymModel = JSON.parse(JSON.stringify(num));
  asymModel.sources.find(s => s.pos === 'w4b').phase += 15;
  const asymRes = api.pack(asymModel, ex.freq);
  const asym = api.analyzeSourcePhases(asymRes, asymModel, null);
  const refRaw = asymRes.sources.find(s => s.spec === 'w1b');
  for (let i = 0; i < 4; i++) {
    assert.equal(asym.rows[i].relText, indepFmt1(indepRelDeg(asymRes.sources[i], refRaw)));
    assert.equal(asym.rows[i].absText, indepFmt1(indepAbsDeg(asymRes.sources[i])));
  }
  assert.ok(Math.abs(indepWrap(asym.rows[3].relDeg - (-140))) < 5);
});

test('orientation polarity: reversing wire 2 flips solved current by 180° and reports differing directions', () => {
  const api = loadPhaseCtx();
  const { ex, num } = fourSquare(api);
  const rev = JSON.parse(JSON.stringify(num));
  const w2 = rev.wires[1];
  [w2.z1, w2.z2] = [w2.z2, w2.z1];
  rev.sources[0].pos = 'w2e';
  rev.loads[1].pos = 'w2e';
  const res = api.pack(rev, ex.freq);
  const a = api.analyzeSourcePhases(res, rev, null);
  assert.equal(a.rows[0].canon, 'w2e');
  assert.equal(a.rows[0].dirText, '−Z');
  assert.equal(a.rows[1].dirText, '+Z');
  assert.match(a.note, /directions differ/i);
  assert.match(a.note, /polarity/i);
  assert.match(a.note, /reference direction/i);
  assert.match(a.note, /without adjusting/i);
  assert.equal(a.rows[0].relText, indepFmt1(indepRelDeg(res.sources[0], res.sources[1])));
});

test('zero, scale-aware near-null target, explicitly chosen null reference, 0 V induced current, and non-finite current', () => {
  const api = loadPhaseCtx();
  const { ex, num } = fourSquare(api);

  // 1. All-zero drive
  const zeroModel = JSON.parse(JSON.stringify(num));
  zeroModel.sources.forEach(s => { s.mag = 0; });
  const zeroRes = MM.solve(zeroModel, ex.freq);
  const zA = api.analyzeSourcePhases(zeroRes, zeroModel, null);
  assert.equal(zA.refState, 'none');
  assert.equal(zA.refName, null);
  assert.ok(zA.rows.every(r => r.status === 'null' && r.code === 'zero' && r.relText === '–' && r.absText === '–' && !r.isRef));

  // 2. Global 1e-14 V scale (< 1 pA floor)
  const tinyModel = JSON.parse(JSON.stringify(num));
  tinyModel.sources.forEach(s => { s.mag *= 1e-14; });
  const tinyRes = MM.solve(tinyModel, ex.freq);
  const tA = api.analyzeSourcePhases(tinyRes, tinyModel, null);
  assert.equal(tA.refState, 'none');
  assert.ok(tA.rows.every(r => r.status === 'null' && r.code === 'near-null' && r.relText === '–' && r.absText === '–'));

  // 3. Exact current-cancellation near-null on w1b + 0 V induced currents on w3b, w4b
  const Y = fourSquareY(num, ex.freq);
  const [y11r, y11i] = Y[0][0], [y12r, y12i] = Y[0][1];
  const d = y11r * y11r + y11i * y11i;
  const v1r = -(y12r * y11r + y12i * y11i) / d, v1i = -(y12i * y11r - y12r * y11i) / d;
  const nullModel = JSON.parse(JSON.stringify(num));
  nullModel.sources = [
    { pos: 'w2b', phase: 0, mag: 1, ratio: 1 },
    { pos: 'w1b', phase: Math.atan2(v1i, v1r) * 180 / Math.PI, mag: Math.hypot(v1r, v1i), ratio: 1 },
    { pos: 'w3b', phase: 0, mag: 0, ratio: 1 },
    { pos: 'w4b', phase: 0, mag: 0, ratio: 1 }
  ];
  const nullRes = api.pack(nullModel, ex.freq);
  assert.ok(Math.hypot(nullRes.sources[1].Ir, nullRes.sources[1].Ii) < 1e-13);
  assert.ok(Math.hypot(nullRes.sources[2].Ir, nullRes.sources[2].Ii) > 1e-3);

  const nAuto = api.analyzeSourcePhases(nullRes, nullModel, null);
  assert.equal(nAuto.refState, 'ok');
  assert.equal(nAuto.refName, 'w2b');
  assert.equal(nAuto.rows[0].relText, '0.0');
  assert.equal(nAuto.rows[1].status, 'null');
  assert.equal(nAuto.rows[1].relText, '–');
  assert.equal(nAuto.rows[1].absText, '–');
  assert.equal(nAuto.rows[2].status, 'ok');
  assert.equal(nAuto.rows[2].relText, indepFmt1(indepRelDeg(nullRes.sources[2], nullRes.sources[0])));
  assert.equal(nAuto.rows[3].status, 'ok');
  assert.equal(nAuto.rows[3].relText, indepFmt1(indepRelDeg(nullRes.sources[3], nullRes.sources[0])));

  // 0 V induced feed w3b is selectable as reference
  const nZeroVRef = api.analyzeSourcePhases(nullRes, nullModel, 'w3b');
  assert.equal(nZeroVRef.refState, 'ok');
  assert.equal(nZeroVRef.refName, 'w3b');
  assert.equal(nZeroVRef.rows[2].relText, '0.0');
  assert.equal(nZeroVRef.rows[0].relText, indepFmt1(indepRelDeg(nullRes.sources[0], nullRes.sources[2])));

  // Explicitly chosen near-null w1b: NEVER silently switched, NEVER 0.0
  const nExplicit = api.analyzeSourcePhases(nullRes, nullModel, 'w1b');
  assert.equal(nExplicit.refState, 'invalid-chosen');
  assert.equal(nExplicit.refName, 'w1b');
  assert.equal(nExplicit.refExplicit, true);
  assert.equal(nExplicit.staleRef, false);
  assert.ok(nExplicit.rows.every(r => r.relText === '–' && !r.isRef));
  assert.equal(nExplicit.rows[0].absText, indepFmt1(indepAbsDeg(nullRes.sources[0])));
  assert.equal(nExplicit.rows[1].absText, '–');

  // 4. Relative near-null floor (1e-10 * peakI)
  const synthRes = JSON.parse(JSON.stringify(nullRes));
  synthRes.sources[0].Ir = 1e4; synthRes.sources[0].Ii = 0;
  synthRes.sources[1].Ir = 5e-7; synthRes.sources[1].Ii = 0;
  const sA = api.analyzeSourcePhases(synthRes, nullModel, null);
  assert.equal(sA.rows[1].status, 'null');
  assert.equal(sA.rows[1].code, 'near-null');
  assert.equal(sA.rows[1].relText, '–');

  // 5. Non-finite current does not poison peakI for other feeds
  const nanRes = JSON.parse(JSON.stringify(api.pack(num, ex.freq)));
  nanRes.sources[0].Ir = NaN;
  const nanA = api.analyzeSourcePhases(nanRes, num, null);
  assert.equal(nanA.rows[0].status, 'nonfinite');
  assert.equal(nanA.rows[0].relText, '–');
  assert.equal(nanA.rows[0].absText, '–');
  assert.equal(nanA.refState, 'ok');
  assert.equal(nanA.refName, 'w1b');
  assert.equal(nanA.rows[2].status, 'ok');
});

test('disambiguation: duplicates, case/space aliases, center-parity seg=1 vs 1-seg TL collision, 2-wire vs 3-wire/grounded junctions, skipped free-end', () => {
  const api = loadPhaseCtx();

  // Case A: textual alias w1c and " W01C " alongside distinct w2c
  const aliasModel = numericOf(api, {
    name: 'Alias gap', freq: 14.175,
    wires: [w(0, -5, 0, 0, 5, 0), w(3, -5, 0, 3, 5, 0)],
    sources: [{ pos: 'w1c', phase: 0, mag: 1 }, { pos: ' W01C ', phase: 90, mag: 1 }, { pos: 'w2c', phase: 0, mag: 1 }],
    loads: [], tls: [], ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50
  });
  const aliasRes = api.pack(aliasModel, 14.175);
  const aA = api.analyzeSourcePhases(aliasRes, aliasModel, null);
  assert.equal(aA.rows[0].code, 'same-gap');
  assert.equal(aA.rows[1].code, 'same-gap');
  assert.equal(aA.rows[0].selectable, false);
  assert.equal(aA.rows[1].selectable, false);
  assert.equal(aA.rows[0].key, null);
  assert.equal(aA.rows[1].key, null);
  assert.notEqual(aA.rows[0].displaySpec, aA.rows[1].displaySpec);
  assert.equal(aA.refName, 'w2c');
  // Row-index key rejected, never retained
  const aRowKey = api.analyzeSourcePhases(aliasRes, aliasModel, 'row:0:w1c');
  assert.equal(aRowKey.staleRef, true);
  assert.equal(aRowKey.refName, 'w2c');
  // Explicit w1c preserved as ambiguous-chosen, never silently switched to w2c
  const aChosen = api.analyzeSourcePhases(aliasRes, aliasModel, 'w1c');
  assert.equal(aChosen.refState, 'ambiguous-chosen');
  assert.equal(aChosen.refName, 'w1c');
  assert.equal(aChosen.staleRef, false);
  assert.equal(aChosen.refTag, 'ambiguous: shared gap');
  assert.ok(aChosen.rows.every(r => r.relText === '–'));

  // Case B: exact duplicate specs
  const exactDup = numericOf(api, {
    name: 'Exact dup', freq: 14.175,
    wires: [w(0, -5, 0, 0, 5, 0)],
    sources: [{ pos: 'w1c', phase: 0, mag: 1 }, { pos: 'w1c', phase: 90, mag: 1 }],
    loads: [], tls: [], ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50
  });
  const dupRes = api.pack(exactDup, 14.175);
  const dA = api.analyzeSourcePhases(dupRes, exactDup, null);
  assert.equal(dA.refState, 'none');
  assert.deepEqual(dA.rows.map(r => r.displaySpec), ['w1c (#1)', 'w1c (#2)']);

  // Case B2: seg=1 with w1b and w1c -> engine bumps to 2 segments -> distinct and valid
  const bumpedSeg = numericOf(api, {
    name: 'Bumped center parity', freq: 14.175,
    wires: [w(0, 0, 0, 0, 0, 5, 1, 1)],
    sources: [{ pos: 'w1b', phase: 0, mag: 1 }, { pos: 'w1c', phase: 90, mag: 1 }],
    loads: [], tls: [], ground: { type: 1, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50
  });
  const bumpedRes = api.pack(bumpedSeg, 14.175);
  const bA = api.analyzeSourcePhases(bumpedRes, bumpedSeg, null);
  assert.equal(bA.refState, 'ok');
  assert.equal(bA.refName, 'w1b');
  assert.equal(bA.rows[1].relText, indepFmt1(indepRelDeg(bumpedRes.sources[1], bumpedRes.sources[0])));

  // Case B3: 1-segment wire (seg=1) with source at w1b and TL at w1c (tls do not trigger centerWires):
  // locate() maps both w1b and w1c to the exact same half, so TL1 shares w1b's port and w1b must be withheld!
  const oneSegTl = numericOf(api, {
    name: '1-seg TL-source collision', freq: 14.175,
    wires: [w(0, 0, 0, 0, 0, 0.3, 1, 1), w(0, 0, 0.3, 0, 0, 5, 1, 10), w(3, -5, 1, 3, 5, 1, 1, 20)],
    sources: [{ pos: 'w1b', phase: 0, mag: 1 }, { pos: 'w3c', phase: 90, mag: 1 }],
    loads: [], tls: [{ p1: 'w1c', p2: 'w2c', z0: 50, vf: 0.66, len: '5', rev: false }],
    ground: { type: 1, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50
  });
  const oneRes = api.pack(oneSegTl, 14.175);
  assert.equal(MM.buildMesh(oneSegTl, 14.175).wireSegs[0].length, 1, 'wire 1 has 1 segment');
  const oA = api.analyzeSourcePhases(oneRes, oneSegTl, null);
  assert.equal(oA.rows[0].code, 'tl-port', 'w1b collides with TL1 at w1c on a 1-segment wire');
  assert.equal(oA.rows[0].relText, '–');
  assert.equal(oA.rows[1].status, 'ok');
  assert.equal(oA.refName, 'w3c');

  // Case C: unbranched two-wire junction + explicit w1e preserved when differently named w2b collides, even with valid w3c
  const twoWireWithThird = numericOf(api, {
    name: 'Two-wire junction + third', freq: 14.175,
    wires: [w(0, -5, 0, 0, 0, 0, 1, 10), w(0, 0, 0, 0, 5, 0, 1, 10), w(3, -5, 0, 3, 5, 0, 1, 20)],
    sources: [{ pos: 'w1e', phase: 0, mag: 1 }, { pos: 'w2b', phase: 45, mag: 1 }, { pos: 'w3c', phase: 0, mag: 1 }],
    loads: [], tls: [], ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50
  });
  const j3Res = api.pack(twoWireWithThird, 14.175);
  const j3Explicit = api.analyzeSourcePhases(j3Res, twoWireWithThird, 'w1e');
  assert.equal(j3Explicit.refState, 'ambiguous-chosen');
  assert.equal(j3Explicit.refName, 'w1e');
  assert.equal(j3Explicit.selectedKey, 'w1e');
  assert.equal(j3Explicit.staleRef, false);
  assert.equal(j3Explicit.refTag, 'ambiguous: shared junction');
  assert.ok(j3Explicit.rows.every(r => r.relText === '–' && !r.isRef));
  assert.equal(j3Explicit.rows[0].selectable, false);
  assert.equal(j3Explicit.rows[1].selectable, false);
  assert.equal(j3Explicit.rows[2].selectable, true);
  assert.equal(j3Explicit.rows[2].absText, indepFmt1(indepAbsDeg(j3Res.sources[2])));

  // Case D: 3-wire tee junction -> distinct branch bases -> valid
  const tee = numericOf(api, {
    name: 'Three-wire tee', freq: 14.175,
    wires: [w(-5, 0, 0, 0, 0, 0, 1, 10), w(0, 0, 0, 5, 0, 0, 1, 10), w(0, 0, 0, 0, 5, 0, 1, 10)],
    sources: [{ pos: 'w1e', phase: 0, mag: 1 }, { pos: 'w2b', phase: 90, mag: 1 }],
    loads: [], tls: [], ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50
  });
  const teeRes = api.pack(tee, 14.175);
  const tA = api.analyzeSourcePhases(teeRes, tee, null);
  assert.equal(tA.refState, 'ok');
  assert.equal(tA.rows[1].relText, indepFmt1(indepRelDeg(teeRes.sources[1], teeRes.sources[0])));

  // Case E: grounded two-wire meeting at Z=0 -> distinct ground bases -> valid
  const gndPair = numericOf(api, {
    name: 'Grounded pair', freq: 7.1,
    wires: [w(0, 0, 0, 0, 0, 10, 5, 20), w(0, 0, 0, 2, 0, 10, 5, 20)],
    sources: [{ pos: 'w1b', phase: 0, mag: 1 }, { pos: 'w2b', phase: 90, mag: 1 }],
    loads: [], tls: [], ground: { type: 1, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50
  });
  const gndRes = api.pack(gndPair, 7.1);
  const gA = api.analyzeSourcePhases(gndRes, gndPair, null);
  assert.equal(gA.refState, 'ok');
  assert.equal(gA.rows[1].relText, indepFmt1(indepRelDeg(gndRes.sources[1], gndRes.sources[0])));

  // Case F: skipped free-end source alongside two valid sources -> remaining 2 sources map 1-to-1
  const skipped = numericOf(api, {
    name: 'Skipped free end', freq: 14.175,
    wires: [w(0, -5, 0, 0, 5, 0, 1, 20), w(3, -5, 0, 3, 5, 0, 1, 20)],
    sources: [{ pos: 'w1e', phase: 0, mag: 1 }, { pos: 'w1c', phase: 0, mag: 1 }, { pos: 'w2c', phase: 90, mag: 1 }],
    loads: [], tls: [], ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50
  });
  const skipRes = api.pack(skipped, 14.175);
  assert.equal(skipRes.sources.length, 2);
  const sA = api.analyzeSourcePhases(skipRes, skipped, null);
  assert.equal(sA.refState, 'ok');
  assert.equal(sA.refName, 'w1c');
  assert.equal(sA.rows[1].relText, indepFmt1(indepRelDeg(skipRes.sources[1], skipRes.sources[0])));
});

test('network boundaries: active TL port rejected, junction-adjacent TL rejected, passive TL allowed, feed line & balun noted', () => {
  const api = loadPhaseCtx();

  // 1. Active TL on source gaps
  const tlOnSrc = numericOf(api, {
    name: 'TL on source ports', freq: 14.175,
    wires: [w(0, -5, 0, 0, 5, 0, 1, 20), w(3, -5, 0, 3, 5, 0, 1, 20)],
    sources: [{ pos: 'w1c', phase: 0, mag: 1 }, { pos: 'w2c', phase: 90, mag: 1 }],
    loads: [], tls: [{ p1: 'w1c', p2: 'w2c', z0: 50, vf: 0.66, len: '5', rev: false }],
    ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50
  });
  const tlRes = api.pack(tlOnSrc, 14.175);
  const tlA = api.analyzeSourcePhases(tlRes, tlOnSrc, null);
  assert.equal(tlA.refState, 'none');
  assert.ok(tlA.rows.every(r => r.status === 'unsupported' && r.code === 'tl-port' && r.relText === '–' && r.absText === '–'));
  assert.match(tlA.rows[0].why, /TL1/);

  // 2. Mixed TL: bare w1c, w2c valid; TL-attached w3c withheld; explicit w3c preserved as invalid-chosen
  const tlMixed = numericOf(api, {
    name: 'Mixed TL', freq: 14.175,
    wires: [w(0, -5, 0, 0, 5, 0, 1, 20), w(3, -5, 0, 3, 5, 0, 1, 20), w(6, -5, 0, 6, 5, 0, 1, 20), w(9, -5, 0, 9, 5, 0, 1, 20)],
    sources: [{ pos: 'w1c', phase: 0, mag: 1 }, { pos: 'w2c', phase: 90, mag: 1 }, { pos: 'w3c', phase: 45, mag: 1 }],
    loads: [], tls: [{ p1: 'w3c', p2: 'w4c', z0: 50, vf: 0.66, len: '5', rev: false }],
    ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50
  });
  const mixRes = api.pack(tlMixed, 14.175);
  const mA = api.analyzeSourcePhases(mixRes, tlMixed, null);
  assert.equal(mA.refState, 'ok');
  assert.equal(mA.refName, 'w1c');
  assert.equal(mA.rows[1].relText, indepFmt1(indepRelDeg(mixRes.sources[1], mixRes.sources[0])));
  assert.equal(mA.rows[2].code, 'tl-port');
  assert.equal(mA.rows[2].relText, '–');
  const mPick = api.analyzeSourcePhases(mixRes, tlMixed, 'w3c');
  assert.equal(mPick.refState, 'invalid-chosen');
  assert.equal(mPick.refName, 'w3c');
  assert.equal(mPick.staleRef, false);
  assert.ok(mPick.rows.every(r => r.relText === '–'));

  // 3. Active TL on opposite side of unbranched two-wire junction from source (w1e TL, w2b source) -> conservatively withheld
  const tlJunction = numericOf(api, {
    name: 'TL across 2-wire junction', freq: 14.175,
    wires: [w(0, -5, 0, 0, 0, 0, 1, 10), w(0, 0, 0, 0, 5, 0, 1, 10), w(3, -5, 0, 3, 5, 0, 1, 20), w(6, -5, 0, 6, 5, 0, 1, 20)],
    sources: [{ pos: 'w2b', phase: 0, mag: 1 }, { pos: 'w4c', phase: 90, mag: 1 }],
    loads: [], tls: [{ p1: 'w1e', p2: 'w3c', z0: 50, vf: 0.66, len: '5', rev: false }],
    ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50
  });
  const tjRes = api.pack(tlJunction, 14.175);
  const tjA = api.analyzeSourcePhases(tjRes, tlJunction, null);
  assert.equal(tjA.rows[0].code, 'tl-port');
  assert.equal(tjA.rows[0].relText, '–');
  assert.equal(tjA.rows[1].status, 'ok');
  assert.equal(tjA.refName, 'w4c');

  // 4. Passive TL disjoint from sources -> valid
  const passiveTl = numericOf(api, {
    name: 'Passive TL only', freq: 14.175,
    wires: [w(0, -5, 0, 0, 5, 0, 1, 20), w(3, -5, 0, 3, 5, 0, 1, 20), w(6, -5, 0, 6, 5, 0, 1, 20), w(9, -5, 0, 9, 5, 0, 1, 20)],
    sources: [{ pos: 'w1c', phase: 0, mag: 1 }, { pos: 'w2c', phase: 90, mag: 1 }],
    loads: [], tls: [{ p1: 'w3c', p2: 'w4c', z0: 50, vf: 0.66, len: '5', rev: false }],
    ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50
  });
  const passRes = api.pack(passiveTl, 14.175);
  const pA = api.analyzeSourcePhases(passRes, passiveTl, null);
  assert.equal(pA.refState, 'ok');
  assert.equal(pA.rows[1].relText, indepFmt1(indepRelDeg(passRes.sources[1], passRes.sources[0])));

  // 5. Coax feed line (r.feed) + ideal balun (ratio=4) + left-out xfmr/tuner on multi-source model
  const radioModel = numericOf(api, {
    name: 'Two dipoles with coax and balun', freq: 14.1,
    wires: [w(0, -5.05, 0, 0, 5.05, 0, 1, 20), w(2.6, -5.05, 0, 2.6, 5.05, 0, 1, 20)],
    sources: [{ pos: 'w1c', phase: 0, mag: 1, ratio: 4 }, { pos: 'w2c', phase: 135, mag: 1, ratio: 4 }],
    loads: [], tls: [], ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50,
    feed: { cable: 'RG-213', len: 20 },
    xfmr: MM.XFMR_PRESETS[0],
    tuner: { type: 'L', at: 'radio', qL: 100, qC: 1000, cmax: 2000, lmax: 25 }
  });
  const radioRes = api.pack(radioModel, 14.1);
  assert.ok(radioRes.feed && radioRes.feed.n === 2);
  assert.equal(radioRes.xfmr, null);
  assert.equal(radioRes.tuner, null);
  assert.ok(radioRes.sources[1].P < 0, 'absorbing port signed power preserved');
  const rA = api.analyzeSourcePhases(radioRes, radioModel, null);
  assert.equal(rA.refState, 'ok');
  assert.equal(rA.rows[1].relText, indepFmt1(indepRelDeg(radioRes.sources[1], radioRes.sources[0])));
  assert.match(rA.note, /Evaluated at the modelled antenna gap/i);
  assert.match(rA.note, /ideal balun ratio/i);
  assert.match(rA.note, /before the feed line/i);
  assert.doesNotMatch(rA.note, /\bMeasured\b/i);
});

test('conservative old/unverified/boom-modified results, single-source parity, stale render, and Help wording', () => {
  const api = loadPhaseCtx();
  const { ex, num } = fourSquare(api);
  const packed = api.pack(num, ex.freq);

  // 1. Single-source parity (default 3-el Yagi and OCF dipole with 4:1 balun)
  const ocf = numericOf(api, api.EXAMPLES.find(e => e.name.includes('OCF')));
  const ocfRes = api.pack(ocf, ocf.freq);
  assert.equal(api.analyzeSourcePhases(ocfRes, ocf, null), null);
  api.S.last = ocfRes; api.S.dirty = false; api.RSRC.set(ocfRes, ocf);
  api.renderSrcRes(false);
  assert.doesNotMatch(api.$('#srcRes').innerHTML, /srcPhaseRef|∠I/);
  assert.match(api.$('#srcRes').innerHTML, /<th>Balun<\/th><th>At the antenna Ω<\/th><th>\|I\| A<\/th><th>Power W<\/th>/);

  // 2. Old / unattached Calculate result (no RSRC model): conservatively unverified, clean labels, preserves explicit ref
  const noModel = api.analyzeSourcePhases(packed, null, null);
  assert.equal(noModel.refState, 'none');
  assert.ok(noModel.rows.every(r => r.code === 'unverified' && !r.selectable && r.key === null && r.relText === '–' && r.absText === '–'));
  assert.deepEqual(noModel.rows.map(r => r.displaySpec), ['w2b', 'w1b', 'w3b', 'w4b'], 'distinct specs stay clean when unverified');
  const noModelChosen = api.analyzeSourcePhases(packed, null, 'w1b');
  assert.equal(noModelChosen.refState, 'ambiguous-chosen');
  assert.equal(noModelChosen.refName, 'w1b');
  assert.equal(noModelChosen.refTag, 'unverified');
  assert.equal(noModelChosen.staleRef, false);
  assert.ok(noModelChosen.rows.every(r => r.relText === '–' && !r.isRef));

  // 3. Mismatched model (edited geometry vs old packed result): r.segs mismatch -> unverified
  const edited = JSON.parse(JSON.stringify(num));
  edited.wires[0].z2 = 12.0;
  const mismatch = api.analyzeSourcePhases(packed, edited, null);
  assert.equal(mismatch.refState, 'none');
  assert.ok(mismatch.rows.every(r => r.code === 'unverified' && r.relText === '–'));

  // 4. Boom-modified multi-source model (applyBoom shortens elements): conservatively unverified rather than duplicating applyBoom
  const boomPair = numericOf(api, {
    name: 'Phased Yagi on metal boom', freq: 145,
    wires: [w(0, -0.5, 10, 0, 0.5, 10, 4, 20), w(0.4, -0.5, 10, 0.4, 0.5, 10, 4, 20)],
    sources: [{ pos: 'w1c', phase: 0, mag: 1 }, { pos: 'w2c', phase: 90, mag: 1 }],
    loads: [], tls: [], boom: { d: 30, mount: 'bonded', axis: 'x' },
    ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 2, z0: 50
  });
  const boomRes = api.pack(boomPair, 145);
  const boomA = api.analyzeSourcePhases(boomRes, boomPair, null);
  assert.equal(boomA.refState, 'none');
  assert.ok(boomA.rows.every(r => r.code === 'unverified' && r.relText === '–'));

  // 5. Stale banner carries solved frequency and stays pinned when rendered while dirty
  api.S.last = packed; api.S.dirty = true; api.S.phaseRef = null; api.RSRC.set(packed, num);
  api.$('#srcRes').firstChild = {};
  api.renderSrcRes(false);
  assert.match(api.$('#srcRes').innerHTML, /From the last calculation \(7\.100 MHz\) · Calculate to update/);
  assert.equal(api.$('#srcRes').classList.contains('stale'), true);
  assert.match(api.$('#srcRes').title, /7\.100 MHz/);
  assert.doesNotMatch(api.$('#srcRes').innerHTML, /value="row:/);

  // 6. Ambiguous-chosen reference renders selected disabled canonical option with zero row: keys
  const twoWire3 = numericOf(api, {
    name: 'Ambiguous render', freq: 14.175,
    wires: [w(0, -5, 0, 0, 0, 0, 1, 10), w(0, 0, 0, 0, 5, 0, 1, 10), w(3, -5, 0, 3, 5, 0, 1, 20)],
    sources: [{ pos: 'w1e', phase: 0, mag: 1 }, { pos: 'w2b', phase: 45, mag: 1 }, { pos: 'w3c', phase: 0, mag: 1 }],
    loads: [], tls: [], ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50
  });
  const twRes = api.pack(twoWire3, 14.175);
  api.S.last = twRes; api.S.dirty = false; api.S.phaseRef = 'w1e'; api.RSRC.set(twRes, twoWire3);
  api.renderSrcRes(false);
  const twHtml = api.$('#srcRes').innerHTML;
  assert.match(twHtml, /<option value="w1e" selected disabled>w1e \(ambiguous: shared junction\)<\/option>/);
  assert.match(twHtml, /<option value="w3c">w3c /);
  assert.doesNotMatch(twHtml, /value="row:/);
  assert.equal(api.S.phaseRef, 'w1e', 'explicit canonical ref is not cleared');

  // 7. Special characters in unverified/raw specs are HTML-escaped in rendered output
  const weirdRes = Object.assign({}, packed, {
    sources: packed.sources.map((s, k) => k === 0 ? Object.assign({}, s, { spec: 'w2b" onclick="x' }) : s)
  });
  api.S.last = weirdRes; api.S.dirty = false; api.S.phaseRef = null;
  api.renderSrcRes(false);
  assert.doesNotMatch(api.$('#srcRes').innerHTML, /onclick="x/);
  assert.match(api.$('#srcRes').innerHTML, /w2b&quot; onclick=&quot;x/);

  // 8. pack() performs strictly one analyze/solve call on multi-source models
  let packSolves = 0;
  const origAnalyze = MM.analyze, origSolve = MM.solve;
  MM.analyze = (...args) => { packSolves++; return origAnalyze(...args); };
  MM.solve = (...args) => { packSolves++; return origSolve(...args); };
  try { api.pack(num, ex.freq); } finally { MM.analyze = origAnalyze; MM.solve = origSolve; }
  assert.equal(packSolves, 1);

  // 9. Help phrasing under #h-calc -> Results
  const calcHelp = section('<h3 id="h-calc">', '<h3 id="h-pattern">', help);
  const resultsLi = section('<li><b>Results</b>', '</li>', calcHelp);
  assert.match(resultsLi, /antenna-gap current phase/i);
  assert.match(resultsLi, /evaluated at the modelled antenna gap/i);
  assert.doesNotMatch(resultsLi, /\bmeasured\b/i);
  assert.match(resultsLi, /polarity convention/i);
  assert.match(resultsLi, /reversing a driven wire without adjusting/i);
  assert.match(resultsLi, /−180°, \+180°\]/);
  assert.match(resultsLi, /1 pA/);
  assert.match(resultsLi, /transmission line/i);
  assert.match(resultsLi, /never silently changed/i);
});
