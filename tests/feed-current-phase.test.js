// Multi-source solved current phase helpers (index.html): angle wrapping, negative-zero policy,
// scale-aware near-null rule, physical identity & orientation tracing, same-gap/same-junction
// disambiguation, transmission-line plane exclusion vs proved same-plane mapping, single-source parity,
// Help wording and MCP loader parity.
// Run from the repository root:  node --test tests/feed-current-phase.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { evidenceLink, evidenceFileExists } = require('./evidence-links');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
['engine.js', 'structgen.js', 'hexgen.js', 'efhwgen.js', 'share.js', 'topology.js'].forEach(f => require(path.join(ROOT, f)));
const { MM, SWTopology } = globalThis;

const html = read('index.html');
const help = read('help.html');
function section(start, end, src = html) {
  const i = src.indexOf(start);
  assert.ok(i >= 0, 'missing start marker: ' + start);
  const j = src.indexOf(end, i + start.length);
  assert.ok(j > i, 'missing end marker: ' + end);
  return src.slice(i, j);
}

// Independent reference angle arithmetic (never derived from display helpers)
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

// Load app model helpers + the new current-phase helper section from index.html (mm: the engine the helpers see)
function loadPhaseCtx(mm = MM) {
  const ctx = vm.createContext({
    MM: mm,
    WMStruct: globalThis.WMStruct,
    hexbeamFromTable: globalThis.hexbeamFromTable,
    rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL,
    rfGuruEfoc29: globalThis.rfGuruEfoc29,
    clone: o => JSON.parse(JSON.stringify(o)),
    $: () => ({ appendChild() {} }),
    document: { createElement: () => ({}) }
  });
  const appPart = section('const NF_MODES', '/* ---------------- worker');
  const phasePart = section('// [current phase] Multi-source', 'function renderResults()');
  // typeof: a page without the replay bound fails only the test that needs it, not every test of this file
  vm.runInContext(appPart + '\n' + phasePart + `
globalThis.__phaseApi = {
  EXAMPLES, normalize, numericModel, clone, S,
  PHASE_ABS_FLOOR, PHASE_REL_FLOOR, PHASE_FIT_WORK: typeof PHASE_FIT_WORK === 'undefined' ? undefined : PHASE_FIT_WORK,
  wrapAngleDeg, fmtAngleDeg, dirLabel,
  traceSourcePlanes, analyzeSourcePhases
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

// Compute raw 4x4 terminal admittance Y of the 4-square in w1b,w2b,w3b,w4b order via unit drives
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
  // negative zero eliminated in numeric and formatted outputs
  assert.equal(Object.is(api.wrapAngleDeg(-0), 0), true);
  assert.equal(Object.is(api.wrapAngleDeg(0), 0), true);
  assert.equal(Object.is(api.wrapAngleDeg(360), 0), true);
  assert.equal(Object.is(api.wrapAngleDeg(-360), 0), true);
  assert.equal(api.fmtAngleDeg(-0), '0.0');
  assert.equal(api.fmtAngleDeg(-0.04), '0.0');
  assert.equal(api.fmtAngleDeg(-1e-15), '0.0');
  assert.equal(api.fmtAngleDeg(-0.06), '-0.1');
  // branch cut at ±180°: canonicalized to +180.0 (never -180.0)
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
  // non-finite
  assert.equal(Number.isNaN(api.wrapAngleDeg(NaN)), true);
  assert.equal(api.fmtAngleDeg(NaN), '–');
  assert.equal(api.fmtAngleDeg(Infinity), '–');
});

test('bundled 4-square: default physical ref w1b, order preserved, matches independent atan2, switching ref works', () => {
  const api = loadPhaseCtx();
  const { ex, num } = fourSquare(api);
  const res = MM.solve(num, ex.freq);

  const a = api.analyzeSourcePhases(res, num, null);
  assert.ok(a);
  // Preserves source order w2b, w1b, w3b, w4b (NOT reordered)
  assert.deepEqual(a.rows.map(r => r.canon), ['w2b', 'w1b', 'w3b', 'w4b']);
  // Default reference is explicitly w1b (lowest physical feed, not array index 0 = w2b)
  assert.equal(a.refState, 'ok');
  assert.equal(a.refName, 'w1b');
  assert.equal(a.refExplicit, false);
  assert.equal(a.rows[1].isRef, true);
  assert.equal(a.rows[1].relText, '0.0');
  assert.ok(a.rows.every(r => r.dirText === '+Z'), 'all four verticals point +Z');

  // Validate against independent atan2 arithmetic on raw solver Ir, Ii
  const refRaw = res.sources[1];
  for (let i = 0; i < res.sources.length; i++) {
    const raw = res.sources[i], row = a.rows[i];
    assert.equal(row.status, 'ok');
    assert.equal(row.absText, indepFmt1(indepAbsDeg(raw)), row.canon + ' abs');
    assert.equal(row.relText, indepFmt1(indepRelDeg(raw, refRaw)), row.canon + ' rel w1b');
    assert.ok(Math.abs(indepWrap(row.absDeg - indepAbsDeg(raw))) < 1e-11);
    assert.ok(Math.abs(indepWrap(row.relDeg - indepRelDeg(raw, refRaw))) < 1e-11);
  }

  // Switching reference to w2b or w4b matches independent arithmetic
  for (const [refName, idx] of [['w2b', 0], ['w3b', 2], ['w4b', 3]]) {
    const b = api.analyzeSourcePhases(res, num, refName);
    assert.equal(b.refState, 'ok');
    assert.equal(b.refName, refName);
    assert.equal(b.refExplicit, true);
    assert.equal(b.rows[idx].isRef, true);
    assert.equal(b.rows[idx].relText, '0.0');
    for (let i = 0; i < res.sources.length; i++) {
      assert.equal(b.rows[i].relText, indepFmt1(indepRelDeg(res.sources[i], res.sources[idx])), refName + ' -> ' + b.rows[i].canon);
      assert.equal(b.rows[i].absText, a.rows[i].absText, 'abs unchanged when switching ref');
    }
  }
});

test('global phase rotation & asymmetric drive: relative phases invariant under rotation and cross ±180° cleanly', () => {
  const api = loadPhaseCtx();
  const { ex, num } = fourSquare(api);
  const baseRes = MM.solve(num, ex.freq);
  const base = api.analyzeSourcePhases(baseRes, num, null);

  // Rotate all input voltages by +140° (pushes w1b from +61° to -159° and crosses ±180°)
  const rotModel = JSON.parse(JSON.stringify(num));
  rotModel.sources.forEach(s => { s.phase += 140; });
  const rotRes = MM.solve(rotModel, ex.freq);
  const rot = api.analyzeSourcePhases(rotRes, rotModel, null);
  for (let i = 0; i < 4; i++) {
    assert.ok(Math.abs(indepWrap(rot.rows[i].relDeg - base.rows[i].relDeg)) < 1e-10, 'relative phase invariant under global rotation');
    assert.equal(rot.rows[i].relText, base.rows[i].relText);
    assert.ok(Math.abs(indepWrap(rot.rows[i].absDeg - (base.rows[i].absDeg + 140))) < 1e-10, 'absolute phase shifts by +140°');
    assert.equal(rot.rows[i].absText, indepFmt1(indepAbsDeg(rotRes.sources[i])));
  }

  // Asymmetric drive: +15° error on w4b (changes both relative and absolute current phases)
  const asymModel = JSON.parse(JSON.stringify(num));
  asymModel.sources.find(s => s.pos === 'w4b').phase += 15;
  const asymRes = MM.solve(asymModel, ex.freq);
  const asym = api.analyzeSourcePhases(asymRes, asymModel, null);
  const refRaw = asymRes.sources.find(s => s.spec === 'w1b');
  for (let i = 0; i < 4; i++) {
    assert.equal(asym.rows[i].relText, indepFmt1(indepRelDeg(asymRes.sources[i], refRaw)));
    assert.equal(asym.rows[i].absText, indepFmt1(indepAbsDeg(asymRes.sources[i])));
  }
  // w4b moved far off 180° (to around -140° per HANDOFF.md)
  assert.ok(Math.abs(indepWrap(asym.rows[3].relDeg - (-140))) < 5, 'w4b shifted to ~-140°: ' + asym.rows[3].relDeg);
});

test('orientation tracing: reversing wire 2 flips its solved current by 180° and reports differing directions', () => {
  const api = loadPhaseCtx();
  const { ex, num } = fourSquare(api);
  const rev = JSON.parse(JSON.stringify(num));
  // Flip w2 endpoints so w2 runs top-to-bottom (-Z); feed at base is now w2e!
  const w2 = rev.wires[1];
  [w2.z1, w2.z2] = [w2.z2, w2.z1];
  rev.sources[0].pos = 'w2e';
  rev.loads[1].pos = 'w2e';
  const res = MM.solve(rev, ex.freq);
  const a = api.analyzeSourcePhases(res, rev, null);
  assert.equal(a.rows[0].canon, 'w2e');
  assert.equal(a.rows[0].dirText, '−Z');
  assert.equal(a.rows[1].dirText, '+Z');
  assert.match(a.note, /directions differ/i);
  assert.match(a.note, /polarity/i);
  assert.match(a.note, /reference direction/i);
  assert.match(a.note, /without adjusting/i);
  // Independent check: because w2 runs downward, the same upward voltage drives downward-referenced current +180° shifted
  assert.equal(a.rows[0].relText, indepFmt1(indepRelDeg(res.sources[0], res.sources[1])));
});

test('zero, scale-aware near-null target, explicitly chosen null reference, and 0 V induced current', () => {
  const api = loadPhaseCtx();
  const { ex, num } = fourSquare(api);

  // 1. All-zero drive: NO row gets 0.0, no valid reference
  const zeroModel = JSON.parse(JSON.stringify(num));
  zeroModel.sources.forEach(s => { s.mag = 0; });
  const zeroRes = MM.solve(zeroModel, ex.freq);
  const zA = api.analyzeSourcePhases(zeroRes, zeroModel, null);
  assert.equal(zA.refState, 'none');
  assert.equal(zA.refName, null);
  assert.ok(zA.rows.every(r => r.status === 'null' && r.code === 'zero' && r.relText === '–' && r.absText === '–' && !r.isRef));
  assert.ok(zA.rows.every(r => /zero current/i.test(r.why)));

  // 2. Global 1e-14 V scale: all currents ~5.7e-16 A < 1e-12 A absolute floor -> all suppressed
  const tinyModel = JSON.parse(JSON.stringify(num));
  tinyModel.sources.forEach(s => { s.mag *= 1e-14; });
  const tinyRes = MM.solve(tinyModel, ex.freq);
  const tA = api.analyzeSourcePhases(tinyRes, tinyModel, null);
  assert.equal(tA.refState, 'none');
  assert.ok(tA.rows.every(r => r.status === 'null' && r.code === 'near-null' && r.relText === '–' && r.absText === '–'));

  // 3. Exact current-cancellation near-null on w1b: V2 = 1∠0, V1 = -Y12/Y11, V3 = V4 = 0
  const Y = fourSquareY(num, ex.freq);
  const [y11r, y11i] = Y[0][0], [y12r, y12i] = Y[0][1];
  const d = y11r * y11r + y11i * y11i;
  const v1r = -(y12r * y11r + y12i * y11i) / d;
  const v1i = -(y12i * y11r - y12r * y11i) / d;
  const nullModel = JSON.parse(JSON.stringify(num));
  nullModel.sources = [
    { pos: 'w2b', phase: 0, mag: 1, ratio: 1 },
    { pos: 'w1b', phase: Math.atan2(v1i, v1r) * 180 / Math.PI, mag: Math.hypot(v1r, v1i), ratio: 1 },
    { pos: 'w3b', phase: 0, mag: 0, ratio: 1 },
    { pos: 'w4b', phase: 0, mag: 0, ratio: 1 }
  ];
  const nullRes = MM.solve(nullModel, ex.freq);
  assert.ok(Math.hypot(nullRes.sources[1].Ir, nullRes.sources[1].Ii) < 1e-13, 'w1b cancelled to numerical noise');
  assert.ok(Math.hypot(nullRes.sources[2].Ir, nullRes.sources[2].Ii) > 1e-3, '0 V w3b carries real induced current');

  // Auto default skips null w1b and chooses lowest valid physical feed w2b
  const nAuto = api.analyzeSourcePhases(nullRes, nullModel, null);
  assert.equal(nAuto.refState, 'ok');
  assert.equal(nAuto.refName, 'w2b');
  assert.equal(nAuto.rows[0].relText, '0.0');
  assert.equal(nAuto.rows[1].status, 'null');
  assert.equal(nAuto.rows[1].relText, '–');
  assert.equal(nAuto.rows[1].absText, '–');
  assert.match(nAuto.rows[1].relWhy, /negligible current/i);
  // 0 V feeds w3b and w4b carry induced current -> valid phases!
  assert.equal(nAuto.rows[2].status, 'ok');
  assert.equal(nAuto.rows[2].relText, indepFmt1(indepRelDeg(nullRes.sources[2], nullRes.sources[0])));
  assert.equal(nAuto.rows[3].status, 'ok');
  assert.equal(nAuto.rows[3].relText, indepFmt1(indepRelDeg(nullRes.sources[3], nullRes.sources[0])));
  // Can even pick 0 V feed w3b as reference!
  const nZeroVRef = api.analyzeSourcePhases(nullRes, nullModel, 'w3b');
  assert.equal(nZeroVRef.refState, 'ok');
  assert.equal(nZeroVRef.refName, 'w3b');
  assert.equal(nZeroVRef.rows[2].relText, '0.0');
  assert.equal(nZeroVRef.rows[0].relText, indepFmt1(indepRelDeg(nullRes.sources[0], nullRes.sources[2])));

  // Explicitly chosen near-null reference w1b: NEVER silently switched, NEVER shows 0.0!
  const nExplicit = api.analyzeSourcePhases(nullRes, nullModel, 'w1b');
  assert.equal(nExplicit.refState, 'invalid-chosen');
  assert.equal(nExplicit.refName, 'w1b');
  assert.equal(nExplicit.refExplicit, true);
  assert.ok(nExplicit.rows.every(r => r.relText === '–' && !r.isRef));
  assert.match(nExplicit.refWhy, /w1b/);
  assert.match(nExplicit.refWhy, /negligible current/i);
  // Active rows still show valid absolute phase while w1b shows dash
  assert.equal(nExplicit.rows[0].absText, indepFmt1(indepAbsDeg(nullRes.sources[0])));
  assert.equal(nExplicit.rows[1].absText, '–');

  // 4. Scale-aware relative floor: scale peak current up by 1e6 -> residual 1e-5 * 1e-6 = 1e-11? No:
  // If peakI = 1e4 A, floor = 1e-10 * 1e4 = 1e-6 A; a synthetic 5e-7 A current (> 1e-12 A!) is still suppressed!
  const synthRes = JSON.parse(JSON.stringify(nullRes));
  synthRes.sources[0].Ir = 1e4; synthRes.sources[0].Ii = 0;
  synthRes.sources[1].Ir = 5e-7; synthRes.sources[1].Ii = 0; // above 1e-12 A abs, below 1e-6 A rel!
  const sA = api.analyzeSourcePhases(synthRes, nullModel, null);
  assert.equal(sA.rows[1].status, 'null');
  assert.equal(sA.rows[1].code, 'near-null');
  assert.equal(sA.rows[1].relText, '–');

  // 5. Nonfinite current does not poison peakI for other sources
  const nanRes = JSON.parse(JSON.stringify(resCopy(MM.solve(num, ex.freq))));
  nanRes.sources[0].Ir = NaN;
  const nanA = api.analyzeSourcePhases(nanRes, num, null);
  assert.equal(nanA.rows[0].status, 'nonfinite');
  assert.equal(nanA.rows[0].relText, '–');
  assert.equal(nanA.rows[0].absText, '–');
  assert.equal(nanA.refState, 'ok');
  assert.equal(nanA.refName, 'w1b');
  assert.equal(nanA.rows[2].status, 'ok');
});

function resCopy(r) {
  return { f: r.f, z0: 50, sources: r.sources.map(s => Object.assign({}, s)) };
}

test('disambiguation: duplicate, case/space alias, center-parity seg=1, 2-wire junction vs 3-wire junction', () => {
  const api = loadPhaseCtx();

  // Case A: textual alias w1c and " W01C " alongside distinct w2c
  const aliasModel = numericOf(api, {
    name: 'Alias gap', freq: 14.175,
    wires: [w(0, -5, 0, 0, 5, 0), w(3, -5, 0, 3, 5, 0)],
    sources: [{ pos: 'w1c', phase: 0, mag: 1 }, { pos: ' W01C ', phase: 90, mag: 1 }, { pos: 'w2c', phase: 0, mag: 1 }],
    loads: [], tls: [], ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50
  });
  const aliasRes = MM.solve(aliasModel, 14.175);
  const aA = api.analyzeSourcePhases(aliasRes, aliasModel, null);
  assert.equal(aA.rows[0].status, 'ambiguous');
  assert.equal(aA.rows[1].status, 'ambiguous');
  assert.equal(aA.rows[0].code, 'same-gap');
  assert.equal(aA.rows[1].code, 'same-gap');
  assert.equal(aA.rows[0].selectable, false, 'ambiguous same-gap rows are not selectable');
  assert.equal(aA.rows[1].selectable, false, 'ambiguous same-gap rows are not selectable');
  assert.equal(aA.rows[0].key, null, 'ambiguous rows carry no retained row-index key');
  assert.equal(aA.rows[1].key, null, 'ambiguous rows carry no retained row-index key');
  assert.notEqual(aA.rows[0].name, aA.rows[1].name, 'same-gap rows have distinct labels');
  assert.equal(aA.rows[0].relText, '–');
  assert.equal(aA.rows[1].relText, '–');
  assert.equal(aA.rows[2].status, 'ok');
  assert.equal(aA.rows[2].selectable, true);
  assert.equal(aA.refName, 'w2c');
  // Legacy/row-index keys are never retained across solves
  const aRowKey = api.analyzeSourcePhases(aliasRes, aliasModel, 'row:0:w1c');
  assert.equal(aRowKey.staleRef, true);
  assert.equal(aRowKey.refName, 'w2c');
  // If user previously chose w1c before adding duplicate, DO NOT silently switch to w2c!
  const aChosen = api.analyzeSourcePhases(aliasRes, aliasModel, 'w1c');
  assert.equal(aChosen.refState, 'ambiguous-chosen');
  assert.equal(aChosen.refName, 'w1c');
  assert.equal(aChosen.staleRef, false);
  assert.ok(aChosen.rows.every(r => r.relText === '–'));

  // Case B: exact duplicate specs ['w1c', 'w1c'] -> distinguished as #1 and #2, both same-gap ambiguous
  const exactDup = numericOf(api, {
    name: 'Exact duplicate gap', freq: 14.175,
    wires: [w(0, -5, 0, 0, 5, 0)],
    sources: [{ pos: 'w1c', phase: 0, mag: 1 }, { pos: 'w1c', phase: 90, mag: 1 }],
    loads: [], tls: [], ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50
  });
  const dupRes = MM.solve(exactDup, 14.175);
  const dA = api.analyzeSourcePhases(dupRes, exactDup, null);
  assert.equal(dA.refState, 'none');
  assert.ok(dA.rows.every(r => r.status === 'ambiguous' && r.code === 'same-gap' && r.relText === '–'));
  assert.deepEqual(dA.rows.map(r => r.displaySpec), ['w1c (#1)', 'w1c (#2)']);

  // Case B2: seg=1 wire with w1b and w1c -> engine.js needCenter bumps to 2 segments, so gaps are distinct and valid!
  const bumpedSeg = numericOf(api, {
    name: 'Bumped center parity', freq: 14.175,
    wires: [w(0, 0, 0, 0, 0, 5, 1, 1)],
    sources: [{ pos: 'w1b', phase: 0, mag: 1 }, { pos: 'w1c', phase: 90, mag: 1 }],
    loads: [], tls: [], ground: { type: 1, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50
  });
  const bumpedRes = MM.solve(bumpedSeg, 14.175);
  const bA = api.analyzeSourcePhases(bumpedRes, bumpedSeg, null);
  assert.equal(bA.refState, 'ok');
  assert.equal(bA.refName, 'w1b');
  assert.equal(bA.rows[1].relText, indepFmt1(indepRelDeg(bumpedRes.sources[1], bumpedRes.sources[0])));

  // Case C: opposite sides of an unbranched 2-wire junction (w1e and w2b share 1 single basis unknown)
  const twoWire = numericOf(api, {
    name: 'Two-wire junction', freq: 14.175,
    wires: [w(0, -5, 0, 0, 0, 0, 1, 10), w(0, 0, 0, 0, 5, 0, 1, 10)],
    sources: [{ pos: 'w1e', phase: 0, mag: 1 }, { pos: 'w2b', phase: 45, mag: 1 }],
    loads: [], tls: [], ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50
  });
  const twoWireRes = MM.solve(twoWire, 14.175);
  const jA = api.analyzeSourcePhases(twoWireRes, twoWire, null);
  assert.equal(jA.refState, 'none');
  assert.ok(jA.rows.every(r => r.status === 'ambiguous' && r.code === 'same-junction' && r.relText === '–' && r.selectable === false && r.key === null));

  // Case C2: explicitly chosen w1e becomes ambiguous with differently named w2b at same two-wire junction,
  // while a third valid feed w3c exists (canonMatches for w1e has length 1 -> MUST NOT silently fall back to w3c!)
  const twoWireWithThird = numericOf(api, {
    name: 'Two-wire junction plus third feed', freq: 14.175,
    wires: [w(0, -5, 0, 0, 0, 0, 1, 10), w(0, 0, 0, 0, 5, 0, 1, 10), w(3, -5, 0, 3, 5, 0, 1, 20)],
    sources: [{ pos: 'w1e', phase: 0, mag: 1 }, { pos: 'w2b', phase: 45, mag: 1 }, { pos: 'w3c', phase: 0, mag: 1 }],
    loads: [], tls: [], ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50
  });
  const j3Res = MM.solve(twoWireWithThird, 14.175);
  const j3Explicit = api.analyzeSourcePhases(j3Res, twoWireWithThird, 'w1e');
  assert.equal(j3Explicit.refState, 'ambiguous-chosen', 'explicit w1e preserved when ambiguous with differently named w2b');
  assert.equal(j3Explicit.refName, 'w1e');
  assert.equal(j3Explicit.selectedKey, 'w1e');
  assert.equal(j3Explicit.refExplicit, true);
  assert.equal(j3Explicit.staleRef, false, 'S.phaseRef must not be cleared');
  assert.equal(j3Explicit.refTag, 'ambiguous: shared junction');
  assert.ok(j3Explicit.rows.every(r => r.relText === '–' && !r.isRef), 'relative phase suppressed on all rows including w3c');
  assert.equal(j3Explicit.rows[2].status, 'ok');
  assert.equal(j3Explicit.rows[2].selectable, true);
  assert.equal(j3Explicit.rows[2].absText, indepFmt1(indepAbsDeg(j3Res.sources[2])));
  assert.equal(j3Explicit.rows[0].selectable, false);
  assert.equal(j3Explicit.rows[1].selectable, false);
  assert.equal(j3Explicit.rows[0].key, null);
  assert.equal(j3Explicit.rows[1].key, null);

  // Case D: 3-wire junction (w1e, w2b, w3b have distinct branch currents and distinct basis sets -> valid!)
  const tee = numericOf(api, {
    name: 'Three-wire tee', freq: 14.175,
    wires: [w(-5, 0, 0, 0, 0, 0, 1, 10), w(0, 0, 0, 5, 0, 0, 1, 10), w(0, 0, 0, 0, 5, 0, 1, 10)],
    sources: [{ pos: 'w1e', phase: 0, mag: 1 }, { pos: 'w2b', phase: 90, mag: 1 }],
    loads: [], tls: [], ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50
  });
  const teeRes = MM.solve(tee, 14.175);
  const tA = api.analyzeSourcePhases(teeRes, tee, null);
  assert.equal(tA.refState, 'ok');
  assert.equal(tA.rows[0].status, 'ok');
  assert.equal(tA.rows[1].status, 'ok');
  assert.equal(tA.rows[1].relText, indepFmt1(indepRelDeg(teeRes.sources[1], teeRes.sources[0])));
});

test('transmission-line reference plane: active TL port rejected, passive TL proved same-plane, Radio-side noted', () => {
  const api = loadPhaseCtx();

  // Case 1: Active TL connects two source gaps -> combined antenna+line current -> unsupported plane!
  const tlOnSrc = numericOf(api, {
    name: 'TL on source ports', freq: 14.175,
    wires: [w(0, -5, 0, 0, 5, 0, 1, 20), w(3, -5, 0, 3, 5, 0, 1, 20)],
    sources: [{ pos: 'w1c', phase: 0, mag: 1 }, { pos: 'w2c', phase: 90, mag: 1 }],
    loads: [], tls: [{ p1: 'w1c', p2: 'w2c', z0: 50, vf: 0.66, len: '5', rev: false }],
    ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50
  });
  const tlRes = MM.solve(tlOnSrc, 14.175);
  const tlA = api.analyzeSourcePhases(tlRes, tlOnSrc, null);
  assert.equal(tlA.refState, 'none');
  assert.ok(tlA.rows.every(r => r.status === 'unsupported' && r.code === 'tl-port' && r.relText === '–' && r.absText === '–'));
  assert.match(tlA.rows[0].why, /TL1/);
  assert.match(tlA.rows[0].why, /antenna-gap and line current/i);

  // Case 2: Mixed — w1c and w2c are bare antenna gaps, w3c has an active TL to w4c
  const tlMixed = numericOf(api, {
    name: 'Mixed TL', freq: 14.175,
    wires: [w(0, -5, 0, 0, 5, 0, 1, 20), w(3, -5, 0, 3, 5, 0, 1, 20), w(6, -5, 0, 6, 5, 0, 1, 20), w(9, -5, 0, 9, 5, 0, 1, 20)],
    sources: [{ pos: 'w1c', phase: 0, mag: 1 }, { pos: 'w2c', phase: 90, mag: 1 }, { pos: 'w3c', phase: 45, mag: 1 }],
    loads: [], tls: [{ p1: 'w3c', p2: 'w4c', z0: 50, vf: 0.66, len: '5', rev: false }],
    ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50
  });
  const mixRes = MM.solve(tlMixed, 14.175);
  const mA = api.analyzeSourcePhases(mixRes, tlMixed, null);
  assert.equal(mA.refState, 'ok');
  assert.equal(mA.refName, 'w1c');
  assert.equal(mA.rows[0].status, 'ok');
  assert.equal(mA.rows[1].status, 'ok');
  assert.equal(mA.rows[1].relText, indepFmt1(indepRelDeg(mixRes.sources[1], mixRes.sources[0])));
  assert.equal(mA.rows[2].status, 'unsupported');
  assert.equal(mA.rows[2].relText, '–');
  assert.equal(mA.rows[2].absText, '–');
  // Explicitly picking unsupported w3c stays on w3c and withholds all relative phases
  const mPick = api.analyzeSourcePhases(mixRes, tlMixed, 'w3c');
  assert.equal(mPick.refState, 'invalid-chosen');
  assert.equal(mPick.refName, 'w3c');
  assert.ok(mPick.rows.every(r => r.relText === '–'));

  // Case 3: Proved same-plane mapping — passive TL connects w3c-w4c only; sources w1c & w2c are unaffected antenna gaps!
  const passiveTl = numericOf(api, {
    name: 'Passive TL only', freq: 14.175,
    wires: [w(0, -5, 0, 0, 5, 0, 1, 20), w(3, -5, 0, 3, 5, 0, 1, 20), w(6, -5, 0, 6, 5, 0, 1, 20), w(9, -5, 0, 9, 5, 0, 1, 20)],
    sources: [{ pos: 'w1c', phase: 0, mag: 1 }, { pos: 'w2c', phase: 90, mag: 1 }],
    loads: [], tls: [{ p1: 'w3c', p2: 'w4c', z0: 50, vf: 0.66, len: '5', rev: false }],
    ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50
  });
  const passRes = MM.solve(passiveTl, 14.175);
  const pA = api.analyzeSourcePhases(passRes, passiveTl, null);
  assert.equal(pA.refState, 'ok');
  assert.equal(pA.rows[0].status, 'ok');
  assert.equal(pA.rows[1].status, 'ok');
  assert.equal(pA.rows[1].relText, indepFmt1(indepRelDeg(passRes.sources[1], passRes.sources[0])));

  // Case 4: Radio-side feed line on multi-source model keeps antenna-gap plane and states it
  const radioModel = numericOf(api, {
    name: 'Two dipoles with coax', freq: 14.1,
    wires: [w(0, -5.05, 0, 0, 5.05, 0, 1, 20), w(2.6, -5.05, 0, 2.6, 5.05, 0, 1, 20)],
    sources: [{ pos: 'w1c', phase: 0, mag: 1 }, { pos: 'w2c', phase: 135, mag: 1 }],
    loads: [], tls: [], ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50,
    feed: { cable: 'RG-58', len: 10, z0: 50, vf: 0.66, k1: 0.14, k2: 0.001 }
  });
  const radioRes = MM.solve(radioModel, 14.1);
  radioRes.system = MM.systemChain(radioRes, radioModel);
  const rA = api.analyzeSourcePhases(radioRes, radioModel, null);
  assert.equal(rA.refState, 'ok');
  assert.equal(rA.rows[1].relText, indepFmt1(indepRelDeg(radioRes.sources[1], radioRes.sources[0])));
  assert.match(rA.note, /Radio-side feed line/i);
  assert.match(rA.note, /Evaluated at the modelled antenna gap/i);
  assert.doesNotMatch(rA.note, /\bMeasured\b/i);
  assert.ok(radioRes.sources[1].P < 0, 'absorbing port signed power preserved');
});

// The page replays engine.js port registration (traceSourcePlanes) instead of asking the worker. These checks pin that
// replay to what the solver itself does: the rows it keeps, and the plane of the current it reports for each of them.
test('replay pinned to the engine: same rows as the solver, a supported row is its antenna-gap current, a line port is not', () => {
  const api = loadPhaseCtx();
  const free = { type: 0, height: 0, eps: 13, sigma: 0.005 };
  const dipole = x => w(x, -5, 0, x, 5, 0, 1, 20);
  const cases = [
    ['bundled 4-square', fourSquare(api).num, 7.1],
    ['line on both source ports', numericOf(api, { name: 'TL on source ports', freq: 14.175, wires: [dipole(0), dipole(3)],
      sources: [{ pos: 'w1c', phase: 0, mag: 1 }, { pos: 'w2c', phase: 90, mag: 1 }],
      loads: [], tls: [{ p1: 'w1c', p2: 'w2c', z0: 50, vf: 0.66, len: '5', rev: false }], ground: free, material: 0, z0: 50 }), 14.175],
    ['line on one of three source ports', numericOf(api, { name: 'Mixed TL', freq: 14.175, wires: [dipole(0), dipole(3), dipole(6), dipole(9)],
      sources: [{ pos: 'w1c', phase: 0, mag: 1 }, { pos: 'w2c', phase: 90, mag: 1 }, { pos: 'w3c', phase: 45, mag: 1 }],
      loads: [], tls: [{ p1: 'w3c', p2: 'w4c', z0: 50, vf: 0.66, len: '5', rev: false }], ground: free, material: 0, z0: 50 }), 14.175],
    ['passive line away from the sources', numericOf(api, { name: 'Passive TL only', freq: 14.175, wires: [dipole(0), dipole(3), dipole(6), dipole(9)],
      sources: [{ pos: 'w1c', phase: 0, mag: 1 }, { pos: 'w2c', phase: 90, mag: 1 }],
      loads: [], tls: [{ p1: 'w3c', p2: 'w4c', z0: 50, vf: 0.66, len: '5', rev: false }], ground: free, material: 0, z0: 50 }), 14.175],
    // the solver keeps only the first source on a line port and drops a source on a free wire end, each with a warning
    ['duplicate on a line port, source on a free end', numericOf(api, { name: 'Dropped sources', freq: 14.175,
      wires: [dipole(0), dipole(3), dipole(6), w(9, -5, 0, 9, 5, 0, 1, 20)],
      sources: [{ pos: 'w1c', phase: 0, mag: 1 }, { pos: 'w1c', phase: 30, mag: 1 }, { pos: 'w4b', phase: 0, mag: 1 }, { pos: 'w2c', phase: 90, mag: 1 }],
      loads: [], tls: [{ p1: 'w1c', p2: 'w3c', z0: 75, vf: 0.8, len: '4', rev: false }], ground: free, material: 0, z0: 50 }), 14.175]
  ];
  for (const [label, model, f] of cases) {
    const res = MM.solve(model, f), tr = api.traceSourcePlanes(res, model);
    assert.ok(tr, label + ': the replay maps every solved row');
    assert.deepEqual(Array.from(tr.accepted, a => a.spec), res.sources.map(s => s.spec), label + ': the same rows, in the same order');
    tr.accepted.forEach((a, i) => {
      const s = res.sources[i];
      assert.equal(MM.locate(res.mesh, a.spec).half, a.half, label + ': the gap of the solved mesh');
      const gr = res.halfRe[a.half], gi = res.halfIm[a.half], scale = Math.max(Math.hypot(s.Ir, s.Ii), Math.hypot(gr, gi));
      const diff = Math.hypot(s.Ir - gr, s.Ii - gi);
      if (a.tlIds.length) assert.ok(diff > 1e-3 * scale, label + ': ' + a.spec + ' on a line port reports more than its antenna-gap current');
      else assert.ok(diff <= 1e-9 * scale, label + ': ' + a.spec + ' reports exactly its antenna-gap current (' + diff + ' A)');
    });
  }
  const dropped = MM.solve(cases[4][1], 14.175);
  assert.deepEqual(dropped.sources.map(s => s.spec), ['w1c', 'w2c']);
  assert.ok(dropped.warnings.some(x => /Two sources on the same feed point w1c/.test(x)) && dropped.warnings.some(x => /w4b sits on a free wire end/.test(x)));
});

test('replay bounded on the page: an over-size model is verified within the junction report’s work bound, or withheld', () => {
  // long passive wires (> one wavelength, no source, load or line) first, so coarsening them moves the driven wires' gaps
  const model = nLong => {
    const wires = [];
    for (let i = 0; i < nLong; i++) wires.push({ x1: 30 + 2 * i, y1: -12, z1: 5, x2: 30 + 2 * i, y2: 13, z2: 5, r: 0.001, seg: -1 });
    wires.push({ x1: -5.3, y1: 0, z1: 10, x2: 5.3, y2: 0, z2: 10, r: 0.001, seg: -1 }, { x1: -5.3, y1: 5, z1: 10, x2: 5.3, y2: 5, z2: 10, r: 0.001, seg: -1 });
    return { wires, sources: [{ pos: 'w' + (nLong + 1) + 'c', mag: 1, phase: 0, ratio: 1 }, { pos: 'w' + (nLong + 2) + 'c', mag: 1, phase: 90, ratio: 1 }],
      loads: [], tls: [], ground: { type: 0, height: 0 }, seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 }, material: 0, z0: 50 };
  };
  const f = 14.1, calls = [];
  const spy = Object.assign(Object.create(MM), { solvedMesh(m, fq, budget) { calls.push(budget ? budget.left : 'none'); return MM.solvedMesh(m, fq, budget); } });
  const api = loadPhaseCtx(spy);
  const stand = (m, k) => ({ f, sources: m.sources.map((s, i) => ({ spec: s.pos, Ir: i ? 0 : k, Ii: i ? k : 0 })) });

  // 50 long wires: over 2500 unknowns as built, within 2500 once the solver has cut a few of them coarser
  const fits = model(50), fitted = MM.solvedMesh(fits, f);
  assert.ok(MM.buildMesh(fits, f).bases.length > 2500 && fitted.bases.length <= 2500);
  const r1 = stand(fits, 1e-2), t1 = api.traceSourcePlanes(r1, fits);
  assert.ok(t1, 'verified within the bound');
  t1.accepted.forEach(a => {
    assert.equal(a.half, MM.locate(fitted, a.spec).half, a.spec + ': the gap of the mesh the solver solves');
    assert.notEqual(a.half, MM.locate(MM.buildMesh(fits, f), a.spec).half, a.spec + ': not the gap of the mesh as first built');
  });
  assert.deepEqual(calls, [SWTopology.FIT_WORK], 'one replay, budgeted with the junction report’s bound');
  assert.equal(api.PHASE_FIT_WORK, SWTopology.FIT_WORK, 'the same bound as the junction report');
  api.traceSourcePlanes(r1, fits);
  assert.equal(calls.length, 1, 'cached for that result: a reference change replays nothing');
  assert.equal(api.analyzeSourcePhases(r1, fits, null).refState, 'ok');

  // 150 long wires: fitting them takes more mesh work than the bound; the feeds are withheld as unverified
  const heavy = model(150);
  assert.equal(MM.solvedMesh(heavy, f, { left: api.PHASE_FIT_WORK }).unfitted, true);
  const r2 = stand(heavy, 1e-2), t0 = Date.now();
  assert.equal(api.traceSourcePlanes(r2, heavy), null);
  const a2 = api.analyzeSourcePhases(r2, heavy, null);
  const ms = Date.now() - t0;
  assert.deepEqual(calls.slice(1), [api.PHASE_FIT_WORK], 'one budgeted replay, cached');
  assert.equal(a2.refState, 'none');
  assert.ok(a2.rows.every(r => r.code === 'unverified' && !r.selectable && r.relText === '–' && r.absText === '–'));
  assert.match(a2.rows[0].why, /cut long passive wires coarser to keep this model within 2500 unknowns/);
  assert.match(a2.rows[0].why, /suppressed instead of guessing/);
  assert.match(a2.note, /2500 unknowns/);
  const chosen = api.analyzeSourcePhases(r2, heavy, 'w151c');
  assert.equal(chosen.refState, 'ambiguous-chosen'); assert.equal(chosen.refTag, 'unverified'); assert.equal(chosen.staleRef, false);
  assert.ok(ms < 5000, 'bounded work on the page: ' + ms + ' ms');
  // without a model the reason stays the general one
  assert.match(api.analyzeSourcePhases(r2, null, null).rows[0].why, /^Physical feed identity could not be verified against the solved mesh/);
});

test('single-source parity, unverified model guard, targeted Help phrasing, and MCP boundary', () => {
  const api = loadPhaseCtx();
  const single = numericOf(api, api.EXAMPLES[0]);
  const sRes = MM.solve(single, single.freq);
  assert.equal(api.analyzeSourcePhases(sRes, single, null), null);

  // Unverified / missing model: never guesses, and preserves explicit canonical selection without clearing it
  const { ex, num } = fourSquare(api);
  const res = MM.solve(num, ex.freq);
  const noModel = api.analyzeSourcePhases(res, null, null);
  assert.equal(noModel.refState, 'none');
  assert.ok(noModel.rows.every(r => r.status === 'ambiguous' && r.selectable === false && r.key === null && r.relText === '–' && r.absText === '–'));
  const noModelChosen = api.analyzeSourcePhases(res, null, 'w1b');
  assert.equal(noModelChosen.refState, 'ambiguous-chosen');
  assert.equal(noModelChosen.refName, 'w1b');
  assert.equal(noModelChosen.selectedKey, 'w1b');
  assert.equal(noModelChosen.staleRef, false);
  assert.ok(noModelChosen.rows.every(r => r.relText === '–' && !r.isRef));

  // Help phrasing documents plane (evaluated/modelled, not measured), polarity convention, range, near-null rule, TL exclusion, and no silent switch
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
  assert.match(resultsLi, /cannot match the sources to the solved mesh, as in a model over 2500 unknowns/);
  assert.match(resultsLi, /never silently changed/i);

  // Phase helpers live strictly outside every MCP-extracted section
  const mcpSections = [
    section('const NF_MODES', '/* ---------------- worker'),
    section('const WORKER_SRC = `', '`;\nlet worker'),
    section('// G3TXQ dimension table', "$('#exampleSel').onchange"),
    section('function maaFile()', 'function downloadMaa')
  ].join('\n');
  assert.doesNotMatch(mcpSections, /analyzeSourcePhases|PHASE_ABS_FLOOR|srcPhaseRef/);
});

/* ---------- docs ---------- */
// The release names the readout in the README opening after the byline, in Joeri's footer list and in What changed,
// each right after the steering readout (tests/four-port-steer-docs.test.js) and four-port (tests/four-port-docs.test.js)
// releases. Its fork PR and the ledger row of its merge followed the merge (as #93 did for #92).
test('docs: Koen first; the current-phase release named in the README opening, Joeri’s footer list and What changed, after the steering readout and four-port releases, with the verified fork PR', () => {
  const api = loadPhaseCtx();
  const readme = read('README.md');
  const PR = 'https://github.com/Guru-RF/sommerwire/pull/94';
  const resolves = href => href === PR || (href.startsWith('help.html#') ? help.includes('id="' + href.slice('help.html#'.length) + '"') : evidenceFileExists(href));
  // the figures the docs give, from an actual solve of the bundled four-square, checked with independent arithmetic
  const { ex, num } = fourSquare(api);
  const res = MM.solve(num, ex.freq), a = api.analyzeSourcePhases(res, num, null);
  assert.equal(a.refName, 'w1b');
  assert.deepEqual(Array.from(a.rows, r => r.canon + ' ' + r.relText), ['w2b -90.0', 'w1b 0.0', 'w3b -90.0', 'w4b 180.0']);
  res.sources.forEach(s => assert.equal(indepFmt1(indepRelDeg(s, res.sources[1])), a.rows[res.sources.indexOf(s)].relText));
  const mags = res.sources.map(s => Math.hypot(s.Ir, s.Ii));
  assert.ok(Math.max(...mags) / Math.min(...mags) - 1 < 1e-3, 'equal currents: ' + mags.join(', '));
  const figures = /−90°, 0°, −90° and 180° against w1b/;

  // README: after the byline, which names Koen first, the steering readout and the four-port release, before the solved
  // mesh readouts (newest first)
  const opening = readme.slice(0, readme.indexOf('## Features'));
  const at = opening.indexOf('Koen\'s solver already gives the complex current of every source');
  const para = opening.slice(at, opening.indexOf('Koen\'s solver gives the segment counts'));
  assert.ok(opening.indexOf('ON9PK Koen Van den Heuvel') < opening.indexOf('**[ON6URE](https://on6ure.be) Joeri Van Dooren**'), 'Koen first');
  assert.ok(opening.indexOf('[Upstream reports and outcomes]') < opening.indexOf('**steering readout**'), 'the steering readout release after the byline');
  assert.ok(opening.indexOf('**steering readout**') < opening.indexOf('**four-port drive'), 'then the four-port release');
  assert.ok(opening.indexOf('**four-port drive') < at && at < opening.indexOf('Koen\'s solver gives the segment counts'), 'then the current-phase release');
  assert.match(para, /^Koen's solver already gives the complex current of every source[^]*Joeri added its \*\*current phase\*\*/);
  assert.match(para, /\*\*∠I vs\*\* a named feed and \*\*∠I\*\* against the common 0° of the solve/);
  assert.match(para, /\*\*Current phase reference\*\* picks another without solving again/);
  assert.match(para, /modelled\s+antenna gap/); assert.doesNotMatch(para, /\bmeasured\b/i);
  assert.match(para.replace(/\s+/g, ' '), figures);
  const links = [...para.matchAll(/\]\(([^)]+)\)/g)].map(m => m[1]);
  assert.deepEqual(links, [PR, 'help.html#change-current-phase', 'help.html#h-calc', evidenceLink('tests/feed-current-phase.test.js'), evidenceLink('tests/feed-current-phase-browser.test.js')]);
  for (const href of links) assert.ok(resolves(href), 'README link resolves: ' + href);
  assert.match(para, /\[Phase PR #94\]\(https:\/\/github\.com\/Guru-RF\/sommerwire\/pull\/94\) ·\s+\[What changed\]\(help\.html#change-current-phase\)/);
  // README Features: the Sources item says it too
  const sources = readme.slice(readme.indexOf('- **Sources** with'), readme.indexOf('- **Insulated wire**'));
  assert.match(sources, /With several sources, Calculate gives the\s+solved current phase of each[^]*\(\[Help\]\(help\.html#h-calc\)\)/);

  // Help: a dated entry of What changed, right after the steering readout and four-port releases; Koen's solver
  // credited, not filed under his upstream changes
  // (What changed is newest first: the dated entries of releases made since stand above these, each with a paragraph or a list)
  const changes = help.slice(help.indexOf('<h2 id="h-changes">'), help.indexOf('<h2 id="h-licence">'));
  assert.match(changes, /^<h2 id="h-changes">What changed<\/h2>\n<p>[^\n]*<\/p>\n(?:<h3 id="change-[a-z0-9-]+">\d{4}-\d{2}-\d{2} · [^\n]*<\/h3>\n(?:<p>[^\n]*<\/p>\n|<ul>\n(?:  <li>[^\n]*<\/li>\n)+<\/ul>\n)+\n?)*<h3 id="change-four-port-steer">[^\n]*<\/h3>\n<ul>\n(?:  <li>[^\n]*<\/li>\n)+<\/ul>\n<h3 id="change-four-port">[^\n]*<\/h3>\n<ul>\n(?:  <li>[^\n]*<\/li>\n)+<\/ul>\n<h3 id="change-current-phase">2026-12-03 · Current phase of each source<\/h3>\n<ul>\n/);
  const entry = changes.slice(changes.indexOf('<h3 id="change-current-phase">'), changes.indexOf('<h3 id="change-mesh-diagnostics">'));
  assert.match(entry, /Koen’s solver gives each source’s complex current, and the table showed only its magnitude/);
  assert.match(entry, /<b>Current phase reference<\/b>/);
  assert.match(entry, /nothing is solved, and the model, its share link and the Results list stay as they are/);
  assert.match(entry, figures);
  assert.match(entry, /2500 unknowns/);
  assert.doesNotMatch(entry, /\bmeasured\b/i);
  assert.doesNotMatch(entry, /pull\/\d|\bPR #\d/, 'What changed cites no PR');
  const upstream = changes.slice(changes.indexOf('<h3 id="change-upstream-sync">'), changes.indexOf('<h3 id="change-vertx-d">'));
  assert.doesNotMatch(upstream, /current phase/i, 'the fork readout is not listed under Koen’s upstream changes');

  // the footer: Koen's disclosure first; in Joeri's list the item after the steering readout and four-port releases
  // names the readout and links its evidence
  const footer = html.slice(html.indexOf('ON9PK Koen Van den Heuvel · Original app'), html.indexOf('</footer>'));
  assert.ok(footer.indexOf('ON9PK Koen') < footer.indexOf('ON6URE Joeri Van Dooren · RF.Guru development'), 'Koen first');
  const items = footer.slice(footer.indexOf('ON6URE Joeri Van Dooren · RF.Guru development')).split('<li>').slice(1).map(x => x.split('</li>')[0]);
  // releases made since stand above the steering readout in Joeri's list, newest first, each with its link
  // (tests/maa-ground-docs.test.js names the newest)
  const s = items.findIndex(x => /^Added a steering readout to the four-port drive study/.test(x));
  assert.ok(s >= 0, 'the steering readout release in Joeri’s list');
  for (const x of items.slice(0, s)) assert.match(x, /<a href="[^"]+" target="_blank" rel="noopener">/, 'a release made since: ' + x.slice(0, 60));
  assert.match(items[s + 1], /^Added an optional four-port drive study/, 'then the four-port release');
  const item = items[s + 2];
  assert.match(item, /^Added the current phase of each source to the per-source table of the Calculate tab/);
  assert.match(item, /complex currents Koen’s solver already gives/);
  assert.match(item.replace(/\s+/g, ' '), /a source that shares its gap with a modelled transmission line, or sources the page cannot match to the solved mesh\./);
  const hrefs = [...item.matchAll(/href="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(hrefs, [PR, 'help.html#change-current-phase', 'help.html#h-calc', evidenceLink('tests/feed-current-phase.test.js'), evidenceLink('tests/feed-current-phase-browser.test.js')]);
  for (const href of hrefs) assert.ok(resolves(href), 'footer link resolves: ' + href);
  assert.match(item, /href="https:\/\/github\.com\/Guru-RF\/sommerwire\/pull\/94" target="_blank" rel="noopener">Phase PR #94<\/a> ·\s+<a href="help\.html#change-current-phase"/);
  assert.doesNotMatch(item, /version \d/, 'no version');

  // the ledger: the merge of #94 (GitHub: 2026-12-03T17:32:26Z, 5b81b17), in UTC minutes like every row, right after #92's
  const ledger = read('CONTRIBUTION-HISTORY.md').split('\n');
  const row = ledger.findIndex(l => l.startsWith('| 3 Dec 2026 17:32 | [#94 Show the current phase of each source in Calculate](' + PR + ') · ' +
    '[Merge 5b81b17](https://github.com/Guru-RF/sommerwire/commit/5b81b17c2acfb57e699e66efd4a939538ec838fb) | Koen’s solver already gave the complex current of every source; Joeri added its '));
  assert.ok(row > 0 && ledger[row - 1].startsWith('| 3 Dec 2026 14:07 | [#92 '), 'the ledger row of #94 follows #92');
});
