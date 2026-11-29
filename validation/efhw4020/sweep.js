/* Sommerwire — by ON9PK Koen Van den Heuvel. Upstream material: Unlicense. Original RF.Guru fork contributions: Apache-2.0. See repository LICENSE for scope and earlier grants. */
/* RF.Guru EFHW4020 flat top, 40/20 m, ideal 49:1: radiator length and height for the widest SWR 2 windows on both bands.
 * See README.md here for the method, bounds, limits and results.
 *
 * Run from the repository root:   node validation/efhw4020/sweep.js            (full study, writes results.json)
 *                                  node validation/efhw4020/sweep.js --quick    (coarse stage only, prints, writes nothing)
 *                                  node validation/efhw4020/sweep.js --share    (writes tests/fixtures/efhw4020.share from the preset)
 *
 * The geometry is efhwgen.js rfGuruEfhw4020.wires(): a horizontal radiator of length L at height h, fed at its end
 * (w1b) through an ideal 49:1 unun, with the coax shield exterior as the return to an ideal choke. The study varies
 * L and h only. Return length, route, radii, copper, soil and segmentation are fixed assumptions; their influence is
 * reported as sensitivity, never optimised into the preset. Only MM.solve() from engine.js is used; no solver change.
 *
 * Objective over the two Belgian allocations (BANDS), SWR at 50 ohm:
 *   1. maximise the weaker band's covered fraction, min(w40 / 200 kHz, w20 / 350 kHz), where w is the widest contiguous
 *      SWR <= 2 window inside the allocation;
 *   2. among candidates within FRAC_TIE of that, maximise the combined coverage, the mean of the two fractions;
 *   3. among those within FRAC_TIE, minimise the worst SWR over both full allocations;
 *   4. among those within SWR_TIE, the lower height, then the shorter radiator (less support, less wire).
 * The 3:1 windows, unclipped windows, dips and edge SWRs are reported, not optimised. */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { Worker, isMainThread, parentPort } = require('worker_threads');
const ROOT = path.join(__dirname, '../..');
require(path.join(ROOT, 'engine.js'));
require(path.join(ROOT, 'efhwgen.js'));
const MM = globalThis.MM;

// Belgian amateur allocation edges, MHz: BIPT Council decision of 24 May 2019, annex 2 (class A table), as used by the
// earlier RF.Guru Belgian presets (validation/efhw-monoband). 40 m: 7.0-7.1 primary exclusive, 7.1-7.2 secondary;
// 20 m: 14.00-14.35 primary exclusive. Allocation edges, not IARU Region 1 band-plan segments.
const BANDS = { '40 m': [7.0, 7.2], '20 m': [14.0, 14.35] };
// scan: the frequency span solved per band (wide enough that every window that touches the band closes inside it)
const SCAN = { '40 m': [6.5, 7.7], '20 m': [13.3, 15.1] };
const STEP = 0.01;            // MHz coarse frequency grid; crossings are then bisected on the solver
const DENSE = 0.001;          // MHz, the 1 kHz cross-check grid
// search bounds: L around a 40 m fundamental half-wave (C / 7.1 MHz / 2 = 21.1 m, shortened by end effect); h up to the
// confirmed 16 m maximum. The lower height bound keeps the sloping return (2 m drop) well above the soil.
const BOUNDS = { length: [18.5, 22.5], height: [4, 16] };
const COARSE = { length: 0.1, height: 1 };
const FINE = [{ length: 0.02, height: 0.25, span: { length: 0.1, height: 1 } }, { length: 0.01, height: 0.1, span: { length: 0.03, height: 0.3 } }];
const PRECISION = { length: 0.01, height: 0.1 };   // m: the preset's resolution
const F_TOL = 1e-6;           // MHz: crossings bisected to 0.001 kHz
const DIP_TOL = 1e-5;         // MHz: dips refined to 0.01 kHz
const FRAC_TIE = 0.002;       // coverage fraction ties: 0.4 kHz of 40 m, 0.7 kHz of 20 m
const SWR_TIE = 0.005;
const SOILS = { average: [13, 0.005], good: [20, 0.03], poor: [3, 0.0005] };
const SEG = { normal: { dm1: 400, dm2: 40, sc: 2, ec: 1 }, x2: { dm1: 800, dm2: 80, sc: 2, ec: 1 }, x4: { dm1: 1600, dm2: 160, sc: 2, ec: 1 } };
// return-path sensitivity: length (m) and route (slope below horizontal, degrees; 90 = straight down the support)
const RETURNS = [{ ret: 2 }, { ret: 3 }, { ret: 5 }, { ret: 6 }, { ret: 8 }, { ret: 4, slope: 90 }, { ret: 4, slope: 0 }];
const HEIGHTS = [6, 8, 10, 12, 14];
const C = 299.792458;

const base = () => globalThis.RFGURU_EFHW4020;
// the app's numericModel() for this plain model (as validation/efhw-monoband does)
function model(p, opt = {}) {
  const b = base(), lam = MM.lambdaOf(7.1), ev = v => MM.evalExpr(v, lam);
  const wires = globalThis.rfGuruEfhw4020.wires(Object.assign({}, p, opt.geom || {}));
  return {
    name: b.name, freq: 7.1, z0: 50, material: 1,
    wires: wires.map(w => ({ x1: ev(w.x1), y1: ev(w.y1), z1: ev(w.z1), x2: ev(w.x2), y2: ev(w.y2), z2: ev(w.z2), r: ev(w.r) / 1000, seg: Math.round(ev(w.seg)) || 0 })),
    sources: [{ pos: 'w1b', phase: 0, mag: 1, ratio: b.ratio }], loads: [], tls: [], ins: null,
    seg: Object.assign({}, SEG[opt.seg || 'normal']),
    ground: { type: 2, height: 0, eps: opt.soil ? SOILS[opt.soil][0] : b.eps, sigma: opt.soil ? SOILS[opt.soil][1] : b.sigma, nf: 'sommerfeld' }
  };
}
const swrOf = (R, X, z0 = 50) => { const g = Math.sqrt(((R - z0) ** 2 + X * X) / ((R + z0) ** 2 + X * X)); return g >= 1 ? Infinity : (1 + g) / (1 - g); };
const r6 = x => Math.round(x * 1e6) / 1e6, r7 = x => Math.round(x * 1e7) / 1e7, r4 = x => Math.round(x * 1e4) / 1e4, r2 = x => Math.round(x * 100) / 100;

// one band of one candidate: windows, crossings, dips, edges
function bandOf(at, name, step) {
  const [lo, hi] = BANDS[name], [s0, s1] = SCAN[name];
  const n = Math.round((s1 - s0) / step), fs0 = [];
  for (let i = 0; i <= n; i++) fs0.push(r6(s0 + i * step));
  for (const e of [lo, hi]) if (!fs0.includes(e)) fs0.push(e);
  fs0.sort((a, b) => a - b);
  const pts = fs0.map(at);
  const cross = (a, b, thr) => {
    let fa = a.f, fb = b.f; const below = a.swr <= thr;
    while (fb - fa > F_TOL) { const fm = (fa + fb) / 2; if ((at(fm).swr <= thr) === below) fa = fm; else fb = fm; }
    return (fa + fb) / 2;
  };
  const windows = thr => {
    const out = []; let start = pts[0].swr <= thr ? { f: pts[0].f, open: true } : null;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      if ((a.swr <= thr) === (b.swr <= thr)) continue;
      const f = cross(a, b, thr);
      if (b.swr <= thr) start = { f, open: false };
      else { out.push({ lo: start.f, hi: f, open: start.open }); start = null; }
    }
    if (start) out.push({ lo: start.f, hi: pts[pts.length - 1].f, open: true });
    return out;
  };
  const out = { edges: [lo, hi] };
  for (const thr of [2, 3]) {
    const all = windows(thr);
    const best = all.map(w => ({ w, lo: Math.max(w.lo, lo), hi: Math.min(w.hi, hi) })).filter(x => x.hi > x.lo).sort((a, b) => (b.hi - b.lo) - (a.hi - a.lo))[0];
    out['w' + thr] = best ? { width: r6(best.hi - best.lo), frac: r6((best.hi - best.lo) / (hi - lo)), lo: r6(best.lo), hi: r6(best.hi),
      unclipped: { width: r6(best.w.hi - best.w.lo), lo: r6(best.w.lo), hi: r6(best.w.hi), runsPastScan: best.w.open } } : { width: 0, frac: 0, lo: null, hi: null, unclipped: null };
    out['w' + thr].windowsInScan = all.length;
  }
  const refine = i => {
    let a = pts[Math.max(0, i - 1)].f, b = pts[Math.min(pts.length - 1, i + 1)].f;
    const g = (Math.sqrt(5) - 1) / 2; let x1 = b - g * (b - a), x2 = a + g * (b - a);
    while (b - a > DIP_TOL) { if (at(x1).swr < at(x2).swr) { b = x2; x2 = x1; x1 = b - g * (b - a); } else { a = x1; x1 = x2; x2 = a + g * (b - a); } }
    return at((a + b) / 2);
  };
  const dips = [];
  for (let i = 1; i < pts.length - 1; i++) if (pts[i].swr <= pts[i - 1].swr && pts[i].swr < pts[i + 1].swr) dips.push(refine(i));
  const dist = d => (d.f < lo ? lo - d.f : d.f > hi ? d.f - hi : 0);
  const dip = [...dips].sort((a, b) => dist(a) - dist(b) || a.swr - b.swr)[0] || null;
  out.dip = dip ? { f: r7(dip.f), swr: r4(dip.swr), R: r4(dip.R), X: r4(dip.X), inBand: dip.f >= lo && dip.f <= hi } : null;
  out.dipsInScan = dips.map(d => [r7(d.f), r4(d.swr)]);
  out.edgeLo = r4(at(lo).swr); out.edgeHi = r4(at(hi).swr);
  return out;
}
// the in-band worst and best, from every solved point inside the band (grid, edges, bisection and dip points)
function inBandStats(cache, [lo, hi]) {
  const pts = [...cache.values()].filter(p => p.f >= lo - 1e-9 && p.f <= hi + 1e-9);
  const worst = pts.reduce((a, p) => (p.swr > a.swr ? p : a)), best = pts.reduce((a, p) => (p.swr < a.swr ? p : a));
  return { worst: r4(worst.swr), worstAt: worst.f, min: r4(best.swr), minAt: best.f };
}

function evaluate(job) {
  const m = model({ length: job.length, height: job.height }, job), cache = new Map();
  let mirror = false, warnings = 0;
  const at = f => {
    const k = r7(f);
    if (!cache.has(k)) {
      const r = MM.solve(m, k), s = r.sources[0];
      mirror = mirror || !!r.mirrorMix; warnings = Math.max(warnings, r.warnings.length);
      cache.set(k, { f: k, R: s.R, X: s.X, swr: swrOf(s.R, s.X) });
    }
    return cache.get(k);
  };
  const step = job.step || STEP, out = { length: job.length, height: job.height, soil: job.soil || 'base', seg: job.seg || 'normal', geom: job.geom || null, step };
  for (const name of Object.keys(BANDS)) {
    const b = bandOf(at, name, step);
    Object.assign(b, inBandStats(cache, BANDS[name]));
    out[name === '40 m' ? 'b40' : 'b20'] = b;
    if (job.keepCurve) b.curve = [...cache.values()].filter(p => p.f >= BANDS[name][0] - 1e-9 && p.f <= BANDS[name][1] + 1e-9 && Math.abs(p.f * 1000 / job.keepCurve - Math.round(p.f * 1000 / job.keepCurve)) < 1e-6)
      .sort((a, b) => a.f - b.f).map(p => [p.f, r4(p.swr)]);
  }
  out.weaker = r6(Math.min(out.b40.w2.frac, out.b20.w2.frac));
  out.combined = r6((out.b40.w2.frac + out.b20.w2.frac) / 2);
  out.worst = Math.max(out.b40.worst, out.b20.worst);
  out.harmonicRatio = out.b40.dip && out.b20.dip ? r4(out.b20.dip.f / out.b40.dip.f) : null;
  out.halfWaves40 = out.b40.dip ? r4(job.length / (C / out.b40.dip.f / 2)) : null;
  out.mirrorMix = mirror; out.warnings = warnings; out.solves = cache.size;
  return out;
}

// the objective, best first
function rank(list) {
  const top = Math.max(...list.map(e => e.weaker));
  const t1 = list.filter(e => e.weaker >= top - FRAC_TIE);
  const topC = Math.max(...t1.map(e => e.combined));
  const t2 = t1.filter(e => e.combined >= topC - FRAC_TIE);
  const low = Math.min(...t2.map(e => e.worst));
  const first = t2.filter(e => e.worst <= low + SWR_TIE).sort((a, b) => a.height - b.height || a.length - b.length || a.worst - b.worst);
  const rest = list.filter(e => !first.includes(e)).sort((a, b) => b.weaker - a.weaker || b.combined - a.combined || a.worst - b.worst);
  return first.concat(rest);
}

module.exports = { bandOf, inBandStats, BANDS, SCAN, STEP, DENSE, BOUNDS, COARSE, FINE, PRECISION, F_TOL, DIP_TOL, FRAC_TIE, SWR_TIE, SOILS, SEG, RETURNS, HEIGHTS, model, evaluate, rank, swrOf };
if (require.main !== module) return;
// a worker runs this file as its entry script and only evaluates candidates
if (!isMainThread) {
  parentPort.on('message', jobs => parentPort.postMessage(jobs.map(evaluate)));
  return;
}

function pool(jobs) {
  if (!jobs.length) return Promise.resolve([]);
  const n = Math.min(Math.max(1, os.cpus().length - 1), jobs.length), chunks = Array.from({ length: n }, () => []);
  jobs.forEach((j, i) => chunks[i % n].push(j));
  return Promise.all(chunks.map(c => new Promise((res, rej) => {
    const w = new Worker(__filename); w.once('message', r => { res(r); w.terminate(); }); w.once('error', rej); w.postMessage(c);
  }))).then(r => r.flat());
}
const grid = (a, b, s) => { const o = []; for (let i = 0; a + i * s <= b + 1e-9; i++) o.push(r2(a + i * s)); if (o[o.length - 1] < b - 1e-9) o.push(r2(b)); return o; };
const kHz = x => (x == null ? '—' : (x * 1000).toFixed(1));
const line = e => 'L ' + e.length.toFixed(2) + ' h ' + e.height.toFixed(2).padStart(5) + '  2:1 40 ' + kHz(e.b40.w2.width).padStart(5) + ' 20 ' + kHz(e.b20.w2.width).padStart(5) +
  '  weaker ' + e.weaker.toFixed(4) + ' comb ' + e.combined.toFixed(4) + ' worst ' + e.worst.toFixed(3) +
  '  dips ' + (e.b40.dip ? e.b40.dip.f.toFixed(4) + '/' + e.b40.dip.swr.toFixed(2) : '—') + ' ' + (e.b20.dip ? e.b20.dip.f.toFixed(4) + '/' + e.b20.dip.swr.toFixed(2) : '—') +
  '  edges ' + [e.b40.edgeLo, e.b40.edgeHi, e.b20.edgeLo, e.b20.edgeHi].map(x => x.toFixed(2)).join('/');
const strip = e => { const o = JSON.parse(JSON.stringify(e)); for (const b of ['b40', 'b20']) delete o[b].curve; return o; };
const compact = e => [e.length, e.height, r4(e.b40.w2.frac), r4(e.b20.w2.frac), r4(e.b40.worst), r4(e.b20.worst),
  e.b40.dip ? r6(e.b40.dip.f) : null, e.b20.dip ? r6(e.b20.dip.f) : null];
const key = e => e.length.toFixed(2) + '@' + e.height.toFixed(2);

async function share() {
  require(path.join(ROOT, 'share.js'));
  const m = globalThis.rfGuruEfhw4020();
  const url = 'https://sommerwire.app/' + await globalThis.SWShare.encode({ model: m, calcFreq: m.freq, view: { pol: 'hv' } });
  fs.writeFileSync(path.join(ROOT, 'tests/fixtures/efhw4020.share'), url + '\n');
  console.log(url);
}

async function main() {
  if (process.argv.includes('--share')) return share();
  const t0 = Date.now(), quick = process.argv.includes('--quick'), seen = new Map();
  const run = async jobs => {
    const todo = jobs.filter(j => !seen.has(key(j)));
    for (const e of await pool(todo)) seen.set(key(e), e);
    return jobs.map(j => seen.get(key(j)));
  };
  // coarse: the whole box
  const coarseJobs = [];
  for (const h of grid(BOUNDS.height[0], BOUNDS.height[1], COARSE.height)) for (const L of grid(BOUNDS.length[0], BOUNDS.length[1], COARSE.length)) coarseJobs.push({ length: L, height: h });
  const coarse = await run(coarseJobs);
  let ranked = rank(coarse);
  console.log('coarse ' + coarse.length + ' candidates, ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s');
  ranked.slice(0, 12).forEach(e => console.log('  ' + line(e)));
  // per height, the best coarse length (the height landscape)
  const perHeight = grid(BOUNDS.height[0], BOUNDS.height[1], COARSE.height).map(h => rank(coarse.filter(e => e.height === h))[0]);
  perHeight.forEach(e => console.log('  best at h ' + e.height + ': ' + line(e)));
  if (quick) return;
  // fine stages: around every candidate within 0.02 of the best weaker fraction (top 6 by rank otherwise)
  let pool2 = coarse;
  for (const st of FINE) {
    ranked = rank(pool2);
    const lead = ranked[0], seeds = ranked.filter(e => e.weaker >= lead.weaker - 0.02).slice(0, 6);
    if (!seeds.includes(lead)) seeds.unshift(lead);
    const jobs = [];
    for (const s of seeds) for (const h of grid(s.height - st.span.height, s.height + st.span.height, st.height)) for (const L of grid(s.length - st.span.length, s.length + st.span.length, st.length)) {
      if (h < BOUNDS.height[0] - 1e-9 || h > BOUNDS.height[1] + 1e-9 || L < BOUNDS.length[0] - 1e-9 || L > BOUNDS.length[1] + 1e-9) continue;
      jobs.push({ length: r2(L), height: r2(h) });
    }
    pool2 = pool2.concat(await run(jobs));
    console.log('fine ' + st.length + ' m / ' + st.height + ' m: ' + jobs.length + ' jobs, ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s');
    rank(pool2).slice(0, 6).forEach(e => console.log('  ' + line(e)));
  }
  const all = [...seen.values()];
  // only candidates on the preset's resolution compete (all are: grids are 1 cm / 0.1 m multiples)
  const final = rank(all.filter(e => Math.abs(e.length * 100 - Math.round(e.length * 100)) < 1e-6 && Math.abs(e.height * 10 - Math.round(e.height * 10)) < 1e-6));
  const W = final[0];
  console.log('winner: ' + line(W));
  const onBound = { heightMax: Math.abs(W.height - BOUNDS.height[1]) < 1e-9, heightMin: Math.abs(W.height - BOUNDS.height[0]) < 1e-9,
    lengthMin: Math.abs(W.length - BOUNDS.length[0]) < 1e-9, lengthMax: Math.abs(W.length - BOUNDS.length[1]) < 1e-9 };
  // dense 1 kHz cross-check of the winner and its neighbours
  const nb = [[0, 0], [0.01, 0], [-0.01, 0], [0, 0.1], [0, -0.1]].map(([dl, dh]) => ({ length: r2(W.length + dl), height: r2(W.height + dh) }))
    .filter(j => j.height <= BOUNDS.height[1] + 1e-9);
  const dense = await pool(nb.map(j => Object.assign({ step: DENSE, keepCurve: j.length === W.length && j.height === W.height ? 5 : 0 }, j)));
  const denseW = dense[0];
  const diff = (a, b) => ({ weaker: r6(Math.abs(a.weaker - b.weaker)), combined: r6(Math.abs(a.combined - b.combined)), worst: r4(Math.abs(a.worst - b.worst)),
    dip40kHz: r4(Math.abs(a.b40.dip.f - b.b40.dip.f) * 1000), dip20kHz: r4(Math.abs(a.b20.dip.f - b.b20.dip.f) * 1000) });
  const denseDiff = dense.map(d => Object.assign({ length: d.length, height: d.height }, diff(d, seen.get(key(d)) || d)));
  const denseAgrees = rank(dense.filter(d => seen.has(key(d))))[0] === denseW;
  // exact solver points: edges, dips and crossings of the winner (fresh solves, no cache)
  const m = model(W), exact = {};
  for (const [n, b] of [['40 m', denseW.b40], ['20 m', denseW.b20]]) {
    const fsx = { edgeLo: b.edges[0], edgeHi: b.edges[1], dip: b.dip.f };
    if (b.w2.unclipped) { fsx.cross2Lo = b.w2.unclipped.lo; fsx.cross2Hi = b.w2.unclipped.hi; }
    if (b.w3.unclipped) { fsx.cross3Lo = b.w3.unclipped.lo; fsx.cross3Hi = b.w3.unclipped.hi; }
    exact[n] = {};
    for (const [k, f] of Object.entries(fsx)) { const s = MM.solve(m, f).sources[0]; exact[n][k] = { f, R: r4(s.R), X: r4(s.X), swr: r4(swrOf(s.R, s.X)) }; }
  }
  // sensitivity of the fixed winner geometry
  const sens = await pool([
    ...['x2', 'x4'].map(seg => ({ length: W.length, height: W.height, seg })),
    ...Object.keys(SOILS).map(soil => ({ length: W.length, height: W.height, soil })),
    ...RETURNS.map(geom => ({ length: W.length, height: W.height, geom })),
    ...HEIGHTS.filter(h => h !== W.height).map(h => ({ length: W.length, height: h }))
  ]);
  const summary = e => ({ length: e.length, height: e.height, soil: e.soil, seg: e.seg, geom: e.geom, weaker: e.weaker, combined: e.combined, worst: e.worst,
    w40: e.b40.w2.width, w20: e.b20.w2.width, w3_40: e.b40.w3.width, w3_20: e.b20.w3.width, dip40: e.b40.dip, dip20: e.b20.dip,
    edges: [e.b40.edgeLo, e.b40.edgeHi, e.b20.edgeLo, e.b20.edgeHi], harmonicRatio: e.harmonicRatio, mirrorMix: e.mirrorMix, warnings: e.warnings });
  // re-optimise per height and per return (length only), to show which assumptions would move the design
  const reopt = async extra => {
    const jobs = grid(W.length - 0.6, W.length + 0.6, 0.02).map(L => Object.assign({ length: L, height: W.height }, extra));
    return summary(rank(await pool(jobs))[0]);
  };
  const reoptHeights = [];
  for (const h of HEIGHTS) reoptHeights.push(await reopt({ height: h }));
  const reoptReturns = [];
  for (const g of RETURNS) reoptReturns.push(await reopt({ geom: g }));
  const reoptSoils = [];
  for (const soil of Object.keys(SOILS)) reoptSoils.push(await reopt({ soil }));

  const results = {
    generated: new Date().toISOString().slice(0, 10), node: process.version, BANDS, SCAN, STEP, DENSE, BOUNDS, COARSE, FINE, PRECISION,
    tolerances: { crossingMHz: F_TOL, dipMHz: DIP_TOL, fracTie: FRAC_TIE, swrTie: SWR_TIE },
    assumptions: (({ ratio, ret, slope, rWire, rShield, eps, sigma, maxHeight }) => ({ ratio, ret, slope, rWire, rShield, eps, sigma, maxHeight, seg: SEG.normal, material: 'copper' }))(globalThis.RFGURU_EFHW4020),
    coarseColumns: ['length', 'height', 'frac40', 'frac20', 'worst40', 'worst20', 'dip40', 'dip20'],
    coarse: coarse.map(compact),
    perHeight: perHeight.map(summary),
    evaluated: all.length,
    winner: strip(W), onBound,
    runnersUp: final.slice(1, 16).map(strip),
    dense: { winner: denseW, neighbours: dense.slice(1).map(summary), diff: denseDiff, agrees: denseAgrees },
    exact,
    sensitivity: sens.map(summary),
    reoptimised: { heights: reoptHeights, returns: reoptReturns, soils: reoptSoils },
    seconds: Math.round((Date.now() - t0) / 1000)
  };
  fs.writeFileSync(path.join(__dirname, 'results.json'), JSON.stringify(results, null, 1) + '\n');
  console.log('wrote results.json, ' + results.seconds + ' s');
}
main().catch(e => { console.error(e); process.exit(1); });
