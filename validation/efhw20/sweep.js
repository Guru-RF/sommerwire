/* Sommerwire — by ON9PK Koen Van den Heuvel. Upstream material: Unlicense. Original RF.Guru fork contributions: Apache-2.0. See repository LICENSE for scope and earlier grants. */
/* RF.Guru EFHW20 flat top, 20 m, ideal 49:1: derived from the EFHW4020 flat top with half its radiator length as the
 * starting point, then the radiator length alone trimmed for the widest SWR 2 window in 14.000-14.350 MHz.
 * See README.md here for the method, bounds, limits and results.
 *
 * Run from the repository root:   node validation/efhw20/sweep.js            (full study, writes results.json)
 *                                  node validation/efhw20/sweep.js --share    (writes tests/fixtures/efhw20.share from the preset)
 *
 * Fixed at the EFHW4020 parent's values (read from the materialized preset, efhwgen.js rfGuruEfhw4020()): the flat-top
 * topology, the height (feed and radiator), the feed at the radiator end (w1b), the 4 m coax-shield return at 30 degrees
 * to the ideal choke, the ideal 49:1, wire radii, copper, soil and segmentation. Only the radiator length varies.
 * The band evaluation is the EFHW4020 study's own (validation/efhw4020/sweep.js), on the 20 m allocation only.
 *
 * Objective on 14.000-14.350 MHz (BIPT allocation), SWR at 50 ohm:
 *   1. maximise the widest contiguous part of the band with SWR <= 2;
 *   2. among lengths within WIDTH_TIE of that, the lowest worst in-band SWR;
 *   3. among those within SWR_TIE, the smallest change from the exact half-length baseline. */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { Worker, isMainThread, parentPort } = require('worker_threads');
const ROOT = path.join(__dirname, '../..');
require(path.join(ROOT, 'engine.js'));
require(path.join(ROOT, 'efhwgen.js'));
const P = require(path.join(ROOT, 'validation/efhw4020/sweep.js'));
const MM = globalThis.MM;

const BAND = '20 m', EDGES = P.BANDS[BAND];
const WIDTH_TIE = 0.001, SWR_TIE = 0.005;     // MHz (1 kHz) and SWR, as the monoband EFHW study
const SPAN = [0.9, 1.1];                       // the length search, as a fraction of the half-length baseline
const COARSE = 0.05, MID = 0.01;               // m; then 1 cm everywhere within 0.1 m of a lead candidate
const r2 = x => Math.round(x * 100) / 100, r4 = x => Math.round(x * 1e4) / 1e4, r6 = x => Math.round(x * 1e6) / 1e6, r7 = x => Math.round(x * 1e7) / 1e7;
// the parent as built by the generator: length and height straight from its wire table
function parent() {
  const m = globalThis.rfGuruEfhw4020(), w = m.wires[0];
  return { length: +w.x2 - +w.x1, height: +w.z1, model: m };
}
const half = () => parent().length / 2;   // exact, not rounded

function evaluate(job) {
  const p = parent(), m = P.model({ length: job.length, height: p.height }, job), cache = new Map();
  let mirror = false, warnings = 0;
  const at = f => {
    const k = r7(f);
    if (!cache.has(k)) {
      const r = MM.solve(m, k), s = r.sources[0];
      mirror = mirror || !!r.mirrorMix; warnings = Math.max(warnings, r.warnings.length);
      cache.set(k, { f: k, R: s.R, X: s.X, swr: P.swrOf(s.R, s.X) });
    }
    return cache.get(k);
  };
  const b = P.bandOf(at, BAND, job.step || P.STEP);
  Object.assign(b, P.inBandStats(cache, EDGES));
  if (job.keepCurve) b.curve = [...cache.values()].filter(q => q.f >= EDGES[0] - 1e-9 && q.f <= EDGES[1] + 1e-9 && Math.abs(q.f * 1000 / job.keepCurve - Math.round(q.f * 1000 / job.keepCurve)) < 1e-6)
    .sort((a, c) => a.f - c.f).map(q => [q.f, r4(q.swr)]);
  const C = 299.792458;
  return Object.assign({ length: job.length, height: p.height, soil: job.soil || 'base', seg: job.seg || 'normal', geom: job.geom || null, step: job.step || P.STEP,
    halfWaves: b.dip ? r4(job.length / (C / b.dip.f / 2)) : null, mirrorMix: mirror, warnings, solves: cache.size }, { b20: b });
}
function rank(list, ref) {
  const top = Math.max(...list.map(e => e.b20.w2.width));
  const tied = list.filter(e => e.b20.w2.width >= top - WIDTH_TIE);
  const low = Math.min(...tied.map(e => e.b20.worst));
  const first = tied.filter(e => e.b20.worst <= low + SWR_TIE).sort((a, b) => Math.abs(a.length - ref) - Math.abs(b.length - ref));
  return first.concat(list.filter(e => !first.includes(e)).sort((a, b) => b.b20.w2.width - a.b20.w2.width || a.b20.worst - b.b20.worst));
}

module.exports = { BAND, EDGES, WIDTH_TIE, SWR_TIE, SPAN, parent, half, evaluate, rank };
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
const strip = e => { const o = JSON.parse(JSON.stringify(e)); delete o.b20.curve; return o; };
const summary = e => ({ length: e.length, height: e.height, soil: e.soil, seg: e.seg, geom: e.geom, w2: e.b20.w2.width, w2lo: e.b20.w2.lo, w2hi: e.b20.w2.hi,
  w3: e.b20.w3.width, worst: e.b20.worst, edges: [e.b20.edgeLo, e.b20.edgeHi], dip: e.b20.dip, halfWaves: e.halfWaves, mirrorMix: e.mirrorMix, warnings: e.warnings });
const line = e => 'L ' + e.length.toFixed(4) + '  2:1 ' + (e.b20.w2.width * 1000).toFixed(1) + ' kHz  3:1 ' + (e.b20.w3.width * 1000).toFixed(1) + ' kHz  worst ' + e.b20.worst.toFixed(3) +
  '  edges ' + e.b20.edgeLo.toFixed(3) + '/' + e.b20.edgeHi.toFixed(3) + '  dip ' + (e.b20.dip ? e.b20.dip.f.toFixed(4) + ' MHz SWR ' + e.b20.dip.swr.toFixed(3) : '—');

async function share() {
  require(path.join(ROOT, 'share.js'));
  const m = globalThis.rfGuruEfhw20();
  const url = 'https://sommerwire.app/' + await globalThis.SWShare.encode({ model: m, calcFreq: m.freq, view: { pol: 'hv' } });
  fs.writeFileSync(path.join(ROOT, 'tests/fixtures/efhw20.share'), url + '\n');
  console.log(url);
}

async function main() {
  if (process.argv.includes('--share')) return share();
  const t0 = Date.now(), p = parent(), H = half(), seen = new Map();
  const key = L => L.toFixed(4);
  const run = async Ls => { const todo = [...new Set(Ls.map(key))].filter(k => !seen.has(k)).map(k => ({ length: +k })); for (const e of await pool(todo)) seen.set(key(e.length), e); return Ls.map(L => seen.get(key(L))); };
  console.log('parent ' + p.length + ' m at ' + p.height + ' m; half-length baseline ' + H + ' m');
  const [baseline] = await run([H]);
  console.log('baseline ' + line(baseline));
  const lo = r2(H * SPAN[0]), hi = r2(H * SPAN[1]), grid = (a, b, s) => { const o = []; for (let x = a; x <= b + 1e-9; x += s) o.push(r2(x)); return o; };
  await run(grid(lo, hi, COARSE));
  let lead = rank([...seen.values()].filter(e => e !== baseline), H)[0];
  const near = rank([...seen.values()], H).filter(e => e.b20.w2.width >= lead.b20.w2.width - 0.01);
  await run(near.flatMap(e => grid(r2(e.length - 0.1), r2(e.length + 0.1), MID)));
  // the competing set: the 1 cm lengths only (the preset's resolution); the exact half is reported as the baseline
  const cm = [...seen.values()].filter(e => Math.abs(e.length * 100 - Math.round(e.length * 100)) < 1e-6);
  const ranked = rank(cm, H), W = ranked[0];
  console.log('winner ' + line(W));
  const onBound = Math.abs(W.length - lo) < 1e-9 || Math.abs(W.length - hi) < 1e-9;
  // dense 1 kHz check of the winner, its 1 cm neighbours and the baseline
  const dense = await pool([W.length, r2(W.length - 0.01), r2(W.length + 0.01)].map((L, i) => ({ length: L, step: P.DENSE, keepCurve: i === 0 ? 5 : 0 })).concat([{ length: H, step: P.DENSE }]));
  const denseAgrees = rank(dense.slice(0, 3), H)[0].length === W.length;
  const m = P.model({ length: W.length, height: p.height }), exact = {}, b = dense[0].b20;
  const fsx = { edgeLo: EDGES[0], edgeHi: EDGES[1], dip: b.dip.f };
  if (b.w2.unclipped) { fsx.cross2Lo = b.w2.unclipped.lo; fsx.cross2Hi = b.w2.unclipped.hi; }
  if (b.w3.unclipped) { fsx.cross3Lo = b.w3.unclipped.lo; fsx.cross3Hi = b.w3.unclipped.hi; }
  for (const [k, f] of Object.entries(fsx)) { const s = MM.solve(m, f).sources[0]; exact[k] = { f, R: r4(s.R), X: r4(s.X), swr: r4(P.swrOf(s.R, s.X)) }; }
  const sens = await pool([
    ...['x2', 'x4'].map(seg => ({ length: W.length, seg })),
    ...Object.keys(P.SOILS).map(soil => ({ length: W.length, soil })),
    ...P.RETURNS.map(geom => ({ length: W.length, geom }))
  ]);
  const sweep = [...seen.values()].sort((a, c) => a.length - c.length).map(e => [e.length, r6(e.b20.w2.width), r4(e.b20.worst), e.b20.dip ? r6(e.b20.dip.f) : null]);
  const results = {
    generated: new Date().toISOString().slice(0, 10), node: process.version, band: BAND, edges: EDGES,
    parent: { name: p.model.name, length: p.length, height: p.height, wires: p.model.wires, ratio: p.model.sources[0].ratio },
    half: H, bounds: [lo, hi], steps: { coarse: COARSE, fine: MID }, scan: P.SCAN[BAND], step: P.STEP, dense: P.DENSE,
    tolerances: { crossingMHz: P.F_TOL, dipMHz: P.DIP_TOL, widthTieMHz: WIDTH_TIE, swrTie: SWR_TIE },
    baseline: strip(baseline), denseBaseline: summary(dense[3]),
    winner: strip(W), onBound, trim: r4(W.length - H),
    runnersUp: ranked.slice(1, 12).map(summary),
    sweepColumns: ['length', 'w2MHz', 'worst', 'dip'], sweep,
    denseCheck: { winner: dense[0], neighbours: dense.slice(1, 3).map(summary), agrees: denseAgrees },
    exact, sensitivity: sens.map(summary),
    seconds: Math.round((Date.now() - t0) / 1000)
  };
  fs.writeFileSync(path.join(__dirname, 'results.json'), JSON.stringify(results, null, 1) + '\n');
  console.log('wrote results.json, ' + results.seconds + ' s');
}
main().catch(e => { console.error(e); process.exit(1); });
