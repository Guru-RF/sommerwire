/* Sommerwire — by ON9PK Koen Van den Heuvel. Upstream material: Unlicense. Original RF.Guru fork contributions: Apache-2.0. See repository LICENSE for scope and earlier grants. */
/* RF.Guru monoband inverted-L EFHW study: where to put the SWR dip for the widest usable in-band window.
 * See README.md here for the method, bounds, limits and results.
 *
 * Run from the repository root:   node validation/efhw-monoband/sweep.js            (full study, writes results.json)
 *                                  node validation/efhw-monoband/sweep.js --quick    (coarse stage only, prints, writes nothing)
 *                                  node validation/efhw-monoband/sweep.js --share    (writes the winners' share fragments
 *                                                                                    from the built-in presets, once they exist)
 *
 * Each case starts from a materialized parent preset (efhwgen.js: rfGuruEfhwInvL('16080') or ('8040')) and changes ONE
 * number: the X end of wire 2, the horizontal radiator length. The ideal unun ratio, feed and bend heights, the
 * inverted-L shape, the coax-shield return to the ideal choke, wire radii, copper, soil and segmentation are the
 * parent's. Only MM.solve() from engine.js is used; the solver is not modified.
 *
 * Objective, per band [lo, hi] (BIPT allocation edges, see BANDS):
 *   1. maximise the widest contiguous part of [lo, hi] with SWR <= 2 at 50 ohm (the "2:1 width");
 *   2. among candidates within WIDTH_TIE of that maximum, the lowest worst in-band SWR (largest SWR on [lo, hi]);
 *   3. among those within SWR_TIE, the smallest change of the horizontal length from the parent.
 *   If no candidate has any 2:1 width, minimise the worst in-band SWR instead and flag zeroWidth.
 * The 3:1 width, the unclipped windows, the dip and the edge SWRs are reported, not optimised. */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { Worker, isMainThread, parentPort } = require('worker_threads');
const ROOT = path.join(__dirname, '../..');
require(path.join(ROOT, 'engine.js'));
require(path.join(ROOT, 'efhwgen.js'));
const MM = globalThis.MM;

// Belgian amateur allocation edges, MHz: BIPT Council decision of 24 May 2019, annex 2 (class A table), read 2026-11-29.
// 160 m is 1.81-1.83 (secondary), 1.83-1.85 (primary exclusive) and 1.85-2.00 (secondary, 150 W for class A); the
// allocation is contiguous, so the band edge used here is 1.81-2.00. These are allocation edges, not the IARU Region 1
// band plan's mode segments, which are recommendations inside the allocation and are not used by the objective.
const BANDS = { '160 m': [1.81, 2.0], '80 m': [3.5, 3.8], '40 m': [7.0, 7.2] };
// horiz: [min, max] of the horizontal wire, m. max = the supplied wire (82 m and 41 m) minus the parent's vertical:
// trimming removes wire, it cannot add any. min: far enough that the dip has left the top of the band (checked: the
// study records the dip at both bounds). scan: the frequency span solved, MHz, wide enough for the unclipped windows.
// step: the coarse frequency step, MHz. The 40 m case scans every length from a short fundamental half-wave to the
// parent's harmonic-size wire, so the two modes are compared by the same objective and reported separately.
const CASES = {
  '160': { parent: '16080', band: '160 m', horiz: [40, 59.7], scan: [1.55, 2.3], step: 0.005, coarse: 0.5 },
  '80': { parent: '8040', band: '80 m', horiz: [18, 28.5], scan: [3.1, 4.3], step: 0.01, coarse: 0.25 },
  '40': { parent: '8040', band: '40 m', horiz: [3, 28.5], scan: [6.4, 7.8], step: 0.01, coarse: 0.25,
    // radiator length in half-waves at the dip: below 1.5 the fundamental half-wave, above it the harmonic-size wire
    modes: { fundamental: [3, 15], harmonic: [22, 28.5] } }
};
// beyond the supplied wire: a labelled comparator only, never a winner (it needs more wire than the product ships)
const EXTENDED = { '40': { horiz: [28.5, 31], label: 'harmonic-size wire, longer than the supplied 41 m' } };
const SOILS = { parent: null, average: [13, 0.005], good: [20, 0.03] };
const SEG = { normal: { dm1: 400, dm2: 40, sc: 2, ec: 1 }, x2: { dm1: 800, dm2: 80, sc: 2, ec: 1 }, x4: { dm1: 1600, dm2: 160, sc: 2, ec: 1 } };
const THRESHOLDS = [2, 3];
const F_TOL = 1e-6;          // MHz: threshold crossings are bisected on the solver to 0.001 kHz, far finer than a 1 cm
                             // step changes the width (about 0.02 kHz), so the tie rule does not depend on the grid
const DIP_TOL = 1e-5;        // MHz: the dip is refined to 0.01 kHz (the SWR is flat there)
const WIDTH_TIE = 0.001;     // MHz: 2:1 widths within 1 kHz are a tie
const SWR_TIE = 0.005;       // worst in-band SWRs within 0.005 are a tie
const C = 299.792458;

// the app's numericModel() for these plain models (tests/efhw-invl.test.js does the same)
function numeric(m) {
  const lam = MM.lambdaOf(+m.freq), ev = v => MM.evalExpr(v, lam);
  return {
    name: m.name, freq: +m.freq, z0: m.z0, material: m.material,
    wires: m.wires.map(w => ({ x1: ev(w.x1), y1: ev(w.y1), z1: ev(w.z1), x2: ev(w.x2), y2: ev(w.y2), z2: ev(w.z2), r: ev(w.r) / 1000, seg: Math.round(ev(w.seg)) || 0 })),
    sources: m.sources.map(s => ({ pos: s.pos, phase: +s.phase || 0, mag: +s.mag, ratio: +s.ratio })),
    loads: [], tls: [], ins: null,
    seg: Object.assign({}, SEG.normal, m.seg || {}),
    ground: Object.assign({ nf: 'sommerfeld' }, m.ground)
  };
}
const parentModel = key => numeric(globalThis.rfGuruEfhwInvL(key));
// the parent with the horizontal wire (wire 2) ending at x = horiz; nothing else changes unless opt asks for it
function model(caseId, horiz, opt = {}) {
  const m = parentModel(CASES[caseId].parent);
  m.wires[1].x2 = horiz;
  if (opt.seg) m.seg = Object.assign({}, SEG[opt.seg]);
  if (opt.soil && SOILS[opt.soil]) { m.ground.eps = SOILS[opt.soil][0]; m.ground.sigma = SOILS[opt.soil][1]; }
  return m;
}
const swrOf = (R, X, z0 = 50) => { const g = Math.sqrt(((R - z0) ** 2 + X * X) / ((R + z0) ** 2 + X * X)); return g >= 1 ? Infinity : (1 + g) / (1 - g); };
const r6 = x => Math.round(x * 1e6) / 1e6, r7 = x => Math.round(x * 1e7) / 1e7, r4 = x => Math.round(x * 1e4) / 1e4;

// one candidate: the SWR curve over the scan, refined crossings of each threshold, the dip, the in-band figures
function evaluate(job) {
  const c = CASES[job.case], [lo, hi] = BANDS[c.band], m = model(job.case, job.horiz, job);
  const step = job.step || c.step, cache = new Map();
  let mirror = false, warnings = 0, N = 0;
  const at = f => {
    const k = r7(f);
    if (!cache.has(k)) {
      const r = MM.solve(m, k), s = r.sources[0];
      mirror = mirror || !!r.mirrorMix; warnings = Math.max(warnings, r.warnings.length); N = Math.max(N, r.N || 0);
      cache.set(k, { f: k, R: s.R, X: s.X, swr: swrOf(s.R, s.X) });
    }
    return cache.get(k);
  };
  const n = Math.round((c.scan[1] - c.scan[0]) / step), fs0 = [];
  for (let i = 0; i <= n; i++) fs0.push(r6(c.scan[0] + i * step));
  for (const e of [lo, hi]) if (!fs0.includes(e)) fs0.push(e);
  fs0.sort((a, b) => a - b);
  const pts = fs0.map(at);

  // bisection on the solver between two samples on either side of the threshold
  const cross = (a, b, thr) => {
    let fa = a.f, fb = b.f, below = a.swr <= thr;
    while (fb - fa > F_TOL) { const fm = (fa + fb) / 2; if ((at(fm).swr <= thr) === below) fa = fm; else fb = fm; }
    return (fa + fb) / 2;
  };
  // every interval of the scan with SWR <= thr; open ends mean the window runs past the scan
  const windows = thr => {
    const out = []; let start = pts[0].swr <= thr ? { f: pts[0].f, open: true } : null;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      if ((a.swr <= thr) === (b.swr <= thr)) continue;
      const f = cross(a, b, thr);
      if (b.swr <= thr) start = { f, open: false };
      else { out.push({ lo: start.f, hi: f, openLo: start.open, openHi: false }); start = null; }
    }
    if (start) out.push({ lo: start.f, hi: pts[pts.length - 1].f, openLo: start.open, openHi: true });
    return out;
  };
  const band = {};
  for (const thr of THRESHOLDS) {
    const clipped = windows(thr).map(w => ({ w, lo: Math.max(w.lo, lo), hi: Math.min(w.hi, hi) })).filter(x => x.hi > x.lo)
      .sort((a, b) => (b.hi - b.lo) - (a.hi - a.lo))[0];
    band[thr] = clipped ? { width: r6(clipped.hi - clipped.lo), lo: r6(clipped.lo), hi: r6(clipped.hi),
      unclipped: { width: r6(clipped.w.hi - clipped.w.lo), lo: r6(clipped.w.lo), hi: r6(clipped.w.hi), runsPastScan: clipped.w.openLo || clipped.w.openHi },
      windowsInScan: windows(thr).length } : { width: 0, lo: null, hi: null, unclipped: null, windowsInScan: windows(thr).length };
  }
  // golden-section refinement of a sampled local minimum
  const refine = i => {
    let a = pts[Math.max(0, i - 1)].f, b = pts[Math.min(pts.length - 1, i + 1)].f;
    const g = (Math.sqrt(5) - 1) / 2;
    let x1 = b - g * (b - a), x2 = a + g * (b - a);
    while (b - a > DIP_TOL) { if (at(x1).swr < at(x2).swr) { b = x2; x2 = x1; x1 = b - g * (b - a); } else { a = x1; x1 = x2; x2 = a + g * (b - a); } }
    return at((a + b) / 2);
  };
  const dips = [];
  for (let i = 1; i < pts.length - 1; i++) if (pts[i].swr <= pts[i - 1].swr && pts[i].swr < pts[i + 1].swr) dips.push(refine(i));
  // the dip that matters: the lowest one inside the band, else the dip nearest the band
  const inside = dips.filter(d => d.f >= lo && d.f <= hi).sort((a, b) => a.swr - b.swr)[0];
  const dist = d => (d.f < lo ? lo - d.f : d.f > hi ? d.f - hi : 0);
  const dip = inside || [...dips].sort((a, b) => dist(a) - dist(b))[0] || null;
  const inBand = [...cache.values()].filter(p => p.f >= lo - 1e-9 && p.f <= hi + 1e-9);
  const worst = inBand.reduce((a, p) => (p.swr > a.swr ? p : a));
  const best = inBand.reduce((a, p) => (p.swr < a.swr ? p : a));
  const vert = m.wires[0].z2 - m.wires[0].z1, radiator = vert + job.horiz;
  return {
    case: job.case, horiz: job.horiz, soil: job.soil || 'parent', seg: job.seg || 'normal', step,
    radiator: r4(radiator), w2: band[2], w3: band[3],
    worstInBand: r4(worst.swr), worstAt: worst.f, edgeLo: r4(at(lo).swr), edgeHi: r4(at(hi).swr),
    minInBand: r4(best.swr), minInBandAt: best.f,
    dip: dip ? { f: dip.f, swr: r4(dip.swr), R: r4(dip.R), X: r4(dip.X), inBand: dip.f >= lo && dip.f <= hi,
      halfWaves: r4(radiator / (C / dip.f / 2)) } : null,
    dipsInScan: dips.map(d => [d.f, r4(d.swr)]), solves: cache.size, unknowns: N, mirrorMix: mirror, warnings,
    curve: job.keepCurve ? pts.map(p => [p.f, r4(p.swr)]) : undefined
  };
}

// the objective, as a sort: best first
function rank(list, parentHoriz) {
  const any = list.some(e => e.w2.width > 0);
  if (!any) return [...list].sort((a, b) => a.worstInBand - b.worstInBand || Math.abs(a.horiz - parentHoriz) - Math.abs(b.horiz - parentHoriz));
  const top = Math.max(...list.map(e => e.w2.width));
  const tied = list.filter(e => e.w2.width >= top - WIDTH_TIE);
  const low = Math.min(...tied.map(e => e.worstInBand));
  const first = tied.filter(e => e.worstInBand <= low + SWR_TIE).sort((a, b) => Math.abs(a.horiz - parentHoriz) - Math.abs(b.horiz - parentHoriz));
  const rest = list.filter(e => !first.includes(e)).sort((a, b) => b.w2.width - a.w2.width || a.worstInBand - b.worstInBand);
  return first.concat(rest);
}

if (!isMainThread) {
  parentPort.on('message', jobs => parentPort.postMessage(jobs.map(evaluate)));
  return;
}
module.exports = { BANDS, CASES, EXTENDED, SOILS, SEG, THRESHOLDS, WIDTH_TIE, SWR_TIE, F_TOL, DIP_TOL, numeric, parentModel, model, evaluate, rank, swrOf };
if (require.main !== module) return;

function pool(jobs) {
  if (!jobs.length) return Promise.resolve([]);
  const n = Math.min(Math.max(1, os.cpus().length - 1), jobs.length), chunks = Array.from({ length: n }, () => []);
  jobs.forEach((j, i) => chunks[i % n].push(j));
  return Promise.all(chunks.map(c => new Promise((res, rej) => {
    const w = new Worker(__filename); w.once('message', r => { res(r); w.terminate(); }); w.once('error', rej); w.postMessage(c);
  }))).then(r => r.flat());
}
const r2 = x => Math.round(x * 100) / 100;
const grid = (a, b, s) => { const o = []; for (let i = 0; a + i * s <= b + 1e-9; i++) o.push(r2(a + i * s)); if (o[o.length - 1] < b - 1e-9) o.push(r2(b)); return o; };
const kHz = x => (x == null ? '—' : (x * 1000).toFixed(1));
const line = e => 'horiz ' + e.horiz.toFixed(2).padStart(6) + ' m  2:1 ' + kHz(e.w2.width).padStart(6) + ' kHz  3:1 ' + kHz(e.w3.width).padStart(6) +
  ' kHz  worst ' + e.worstInBand.toFixed(3) + '  edges ' + e.edgeLo.toFixed(3) + '/' + e.edgeHi.toFixed(3) +
  '  dip ' + (e.dip ? e.dip.f.toFixed(4) + ' MHz SWR ' + e.dip.swr.toFixed(3) + ' (' + e.dip.halfWaves.toFixed(2) + ' half-waves)' : 'none');

async function share() {
  require(path.join(ROOT, 'share.js'));
  const results = require('./results.json'), out = {};
  for (const id of Object.keys(CASES)) {
    const key = results.cases[id].presetKey;
    if (!globalThis.RFGURU_EFHW[key]) throw new Error('efhwgen.js has no preset "' + key + '" yet.');
    const m = globalThis.rfGuruEfhwInvL(key);
    out[id] = 'https://sommerwire.app/' + await globalThis.SWShare.encode({ model: m, calcFreq: m.freq, view: { pol: 'hv' } });
    fs.writeFileSync(path.join(ROOT, 'tests/fixtures/efhw-monoband-' + id + '.share'), out[id] + '\n');
    console.log(id + ': ' + out[id]);
  }
}

async function study() {
  const quick = process.argv.includes('--quick'), t0 = Date.now();
  const out = { generated: 'node validation/efhw-monoband/sweep.js', BANDS, CASES, EXTENDED, SOILS, SEG, THRESHOLDS,
    tolerances: { crossingMHz: F_TOL, dipMHz: DIP_TOL, widthTieMHz: WIDTH_TIE, swrTie: SWR_TIE, horizontalStepM: 0.01 }, cases: {} };
  for (const id of Object.keys(CASES)) {
    const c = CASES[id], parent = parentModel(c.parent), pH = parent.wires[1].x2, res = { presetKey: id };
    console.log('\n=== ' + c.band + ' from EFHW' + c.parent + ' (parent horizontal ' + pH + ' m) ===');
    res.parent = { horiz: pH, radiator: r4(parent.wires[0].z2 - parent.wires[0].z1 + pH), ratio: parent.sources[0].ratio,
      feed: parent.wires[0].z1, bend: parent.wires[0].z2, ground: parent.ground, seg: parent.seg, wires: parent.wires };
    // 0. the parent, unchanged, on this band
    const [base] = await pool([{ case: id, horiz: pH }]);
    res.baseline = base; console.log('parent   ' + line(base));
    // 1. coarse: every length in the bounds
    const all = new Map(), add = list => list.forEach(e => all.set(e.horiz, e));
    add(await pool(grid(c.horiz[0], c.horiz[1], c.coarse).map(horiz => ({ case: id, horiz }))));
    res.coarse = [...all.values()].sort((a, b) => a.horiz - b.horiz).map(e => [e.horiz, e.w2.width, e.w3.width, e.worstInBand, e.dip ? e.dip.f : null, e.dip ? e.dip.swr : null, e.dip ? e.dip.halfWaves : null]);
    res.bounds = { atMin: all.get(c.horiz[0]), atMax: all.get(c.horiz[1]) };
    const families = c.modes || { all: c.horiz }, fam = {}, lists = {};
    for (const [name, [a, b]] of Object.entries(families)) {
      const inFam = () => [...all.values()].filter(e => e.horiz >= a - 1e-9 && e.horiz <= b + 1e-9);
      if (!quick) {
        // 2. fine: 5 cm around every coarse candidate within 10 kHz of the best width (or the three best worst-SWRs)
        for (const [stepL, reach, margin] of [[0.05, c.coarse, 0.010], [0.01, 0.05, 0.002]]) {
          const list = inFam(), top = Math.max(...list.map(e => e.w2.width));
          const seeds = top > 0 ? list.filter(e => e.w2.width >= top - margin) : rank(list, pH).slice(0, 3);
          const want = new Set();
          for (const s of seeds) for (const h of grid(Math.max(a, s.horiz - reach), Math.min(b, s.horiz + reach), stepL)) if (!all.has(h)) want.add(h);
          add(await pool([...want].map(horiz => ({ case: id, horiz }))));
        }
      }
      const ranked = rank(inFam(), pH), win = ranked[0];
      lists[name] = inFam();
      fam[name] = { range: [a, b], winner: win, zeroWidth: !(win.w2.width > 0), atBound: win.horiz <= a + 1e-9 || win.horiz >= b - 1e-9,
        runnersUp: ranked.slice(1, 6), evaluated: inFam().length };
      console.log((name + ' winner').padEnd(9) + line(win) + (fam[name].atBound ? '  AT BOUND' : '') + (fam[name].zeroWidth ? '  ZERO 2:1 WIDTH' : ''));
    }
    res.families = fam;
    // the preset: the best family by the same objective
    const names = Object.keys(fam), best = rank(names.map(nm => fam[nm].winner), pH)[0];
    res.selected = names.find(nm => fam[nm].winner === best);
    const w = best;
    if (!quick) {
      // 3. winner check on a 1 kHz grid, with its 1 cm neighbours, and the sensitivities
      const dense = { step: 0.001 }, jobs = [];
      for (const d of [-0.02, -0.01, 0, 0.01, 0.02]) jobs.push({ case: id, horiz: r2(w.horiz + d), ...dense, keepCurve: d === 0 });
      for (const d of [-0.10, 0.10]) jobs.push({ case: id, horiz: r2(w.horiz + d) });
      for (const seg of ['x2', 'x4']) jobs.push({ case: id, horiz: w.horiz, seg });
      for (const soil of ['average', 'good']) jobs.push({ case: id, horiz: w.horiz, soil });
      const r = await pool(jobs);
      res.dense = r.slice(0, 5).map(e => Object.assign({}, e, { curve: undefined }));
      res.winnerCurve = r[2].curve;
      // the same objective over the whole family, with the 1 kHz-grid figures in place of the coarse-grid ones
      const denseAt = new Map(r.slice(0, 5).map(e => [e.horiz, e]));
      const reRanked = rank(lists[res.selected].map(e => denseAt.get(e.horiz) || e), pH)[0].horiz;
      res.denseAgrees = reRanked === w.horiz;
      res.denseMaxDiff = { widthKHz: r4(Math.max(...r.slice(0, 5).map(e => Math.abs(e.w2.width - all.get(e.horiz).w2.width))) * 1000),
        worstSwr: r4(Math.max(...r.slice(0, 5).map(e => Math.abs(e.worstInBand - all.get(e.horiz).worstInBand)))) };
      res.length = { minus10cm: r[5], plus10cm: r[6], dipShiftKHzPerCm: r4((r[5].dip.f - r[6].dip.f) * 1000 / 20) };
      res.segmentation = { x2: r[7], x4: r[8] };
      res.soil = { average: r[9], good: r[10] };
      console.log('1 kHz    ' + line(r[2]) + (res.denseAgrees ? '  (same winner on the 1 kHz grid)' : '  (1 kHz grid prefers ' + reRanked + ' m)'));
      for (const [k, e] of [['seg x2', r[7]], ['seg x4', r[8]], ['average', r[9]], ['good', r[10]]]) console.log(k.padEnd(9) + line(e));
      if (EXTENDED[id]) {
        const x = EXTENDED[id], ext = await pool(grid(x.horiz[0], x.horiz[1], 0.05).map(horiz => ({ case: id, horiz })));
        res.extended = { label: x.label, range: x.horiz, winner: rank(ext, pH)[0], note: 'comparator only: needs more wire than the product ships' };
        console.log('extended ' + line(res.extended.winner) + '  (' + x.label + ')');
      }
    }
    if ([...all.values()].some(e => e.mirrorMix || e.warnings)) throw new Error(id + ': a candidate fell back to the perfect mirror or raised a solver warning');
    out.cases[id] = res;
  }
  out.runtimeS = Math.round((Date.now() - t0) / 1000);
  console.log('\n' + out.runtimeS + ' s');
  if (!quick) fs.writeFileSync(path.join(__dirname, 'results.json'), JSON.stringify(out, null, 1) + '\n');
}
(process.argv.includes('--share') ? share() : study()).catch(e => { console.error(e); process.exit(1); });
