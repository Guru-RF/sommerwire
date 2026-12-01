/* Sommerwire — by ON9PK Koen Van den Heuvel. Upstream material: Unlicense. Original RF.Guru fork contributions: Apache-2.0. See repository LICENSE for scope and earlier grants. */
/* RF.Guru VertX D, 20–10 m (README.md here): the study of the final model, written to results.json.
 *  1. The preset VERTX_D (by name, from index.html) must be the model of geometry.json (model.mjs), wire for wire.
 *  2. The five band centres through the MCP's own solve worker (mcp/src/solve-worker.js: MM.solve, then the page's
 *     packZ and finish), as validation/vertx/solve.mjs does for A, B and C: impedance, SWR, gain, unknowns, warnings.
 *  3. A sweep of each European (IARU Region 1) allocation from the app's band table (index.html HF_COMMON), its exact
 *     edges and centre included, with a margin either side: the dip, the edge and worst SWR, the SWR 2 crossings and
 *     the stretches at or below SWR 2. Impedance only (MM.solve), the same solver input as 2.
 *  4. Sensitivity: each element ±1 cm, the tube ±2 cm, each tip offset ±5 cm, at the five centres.
 *  5. Mesh: the antenna's automatic segments twice as fine and the tube in 44 segments; and half as fine with the tube
 *     in 11. The radials keep their 20 segments: 40 each would need more than the engine's 2,500 unknowns.
 *  6. The branch currents at 14.175 MHz (the tube carries the 20 m band), and the untuned baseline of the search.
 * Each solve runs in a thread of its own, a few at a time. Nothing is tuned here. Simulated, not measured.
 *   From the repository root:  node validation/vertx-d/study.mjs        (writes results.json here) */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { loadApp, plain, ROOT } from '../../mcp/src/app.js';
import { GEOMETRY, BANDS, dModel, radialsOf } from './model.mjs';

const NAME = 'RF.Guru VertX D, 20–10 m', ID = 60, FIXTURE = 'tests/fixtures/vertx-d.share', Z0 = 50;
const swrOf = (R, X) => { const g = Math.hypot(R - Z0, X) / Math.hypot(R + Z0, X); return g >= 1 ? Infinity : (1 + g) / (1 - g); };

if (!isMainThread) {
  // impedance only, at one frequency: a variant of the model (an editor model), or the final solver input itself (isNum)
  const { MM, app } = loadApp();
  parentPort.on('message', ({ i, model, f, currents, isNum }) => {
    try {
      const num = isNum ? model : plain(app.numericModel(app.normalize(plain(model)))), res = MM.solve(num, f), s = res.sources[0];
      const out = { i, f, R: s.R, X: s.X, swr: swrOf(s.R, s.X), segments: res.mesh.segs.length, unknowns: res.mesh.bases.length, warnings: res.warnings.length };
      if (currents) out.currents = plain(MM.power.branchCurrents(res, num, { userWires: 12 })).wires.map(w => ({ id: w.id, begin: w.begin.rel, peak: w.peak.rel }));
      parentPort.postMessage(out);
    } catch (e) { parentPort.postMessage({ i, f, error: String((e && e.message) || e) }); }
  });
} else {
  const { MM, SWShare, SWTopology, app } = loadApp();
  const ex = app.EXAMPLES.find(e => e.name === NAME);
  if (!ex) throw new Error('index.html has no preset named ' + NAME);
  const C = app.EXAMPLES.find(e => /^RF\.Guru VertX C,/.test(e.name)), RAD = radialsOf(C);
  const P = GEOMETRY.parameters;
  const source = dModel(P, RAD);
  if (JSON.stringify(ex.wires) !== JSON.stringify(source.wires)) throw new Error('VERTX_D in index.html is not the model of geometry.json');
  const edit = app.normalize(plain(app.buildExample(ex))), num = plain(app.numericModel(edit));
  const variant = (p, extra) => Object.assign(dModel(p, RAD), extra || {});
  const threads = Math.max(1, Math.min(+process.env.STUDY_THREADS || 64, (os.availableParallelism?.() ?? os.cpus().length) - 1));

  // a pool of persistent threads for the impedance-only solves
  const pool = (() => {
    const ws = [], idle = [], queue = [], wait = new Map(); let n = 0;
    const pump = () => { while (idle.length && queue.length) { const w = idle.pop(), j = queue.shift(); w.postMessage(j); } };
    for (let k = 0; k < threads; k++) {
      const w = new Worker(new URL(import.meta.url));
      w.on('message', m => { const cb = wait.get(m.i); wait.delete(m.i); idle.push(w); pump(); cb(m); });
      w.on('error', e => { throw e; });
      ws.push(w); idle.push(w);
    }
    return { run: (model, f, currents, isNum) => new Promise(res => { const i = n++; wait.set(i, res); queue.push({ i, model, f, currents, isNum }); pump(); }), close: () => Promise.all(ws.map(w => w.terminate())) };
  })();

  // 2. the centres through the MCP's solve worker (one thread per frequency)
  const WORKER = new URL('../../mcp/src/solve-worker.js', import.meta.url);
  const solveFull = f => new Promise((resolve, reject) => {
    const w = new Worker(WORKER, { workerData: { model: num, freqs: [f], branches: null }, stdout: true, stderr: true });
    w.stdout.resume(); w.stderr.resume();
    w.on('message', m => { if (m && m.done) { resolve(m.results[0]); w.terminate(); } });
    w.on('error', reject);
  });
  const t0 = Date.now();
  const centresP = Promise.all(BANDS.map(f => solveFull(f)));

  // 3. the sweeps: [label, centre, lo, hi, from, to, step] (allocations from the app's HF_COMMON, Region 1)
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const common = JSON.parse(html.match(/const HF_COMMON = (\[\[.*?\]\]);/)[1].replace(/'/g, '"'));
  const alloc = name => { const b = common.find(x => x[2] === name); return [b[0], b[1]]; };
  const SWEEPS = [['20 m', 14.175, ...alloc('20m'), 13.85, 14.5, 0.025], ['17 m', 18.118, ...alloc('17m'), 17.968, 18.268, 0.025],
    ['15 m', 21.225, ...alloc('15m'), 20.85, 21.6, 0.025], ['12 m', 24.94, ...alloc('12m'), 24.79, 25.09, 0.025], ['10 m', 28.5, ...alloc('10m'), 27.8, 29.9, 0.05]];
  const r6 = v => Math.round(v * 1e6) / 1e6;
  const sweepJobs = SWEEPS.map(([band, centre, lo, hi, a, b, step]) => {
    const fs_ = []; for (let k = 0; a + k * step <= b + 1e-9; k++) fs_.push(r6(a + k * step));
    for (const f of [lo, hi, centre]) if (!fs_.includes(f)) throw new Error(band + ': ' + f + ' not on the grid');
    return { band, centre, lo, hi, step, points: fs_.map(f => pool.run(num, f, false, true)) };
  });

  // 4. sensitivity, 5. mesh, 6. currents and baseline
  const PERT = [['Lt', 0.02], ['L17', 0.01], ['L15', 0.01], ['L12', 0.01], ['L10', 0.01], ['d12', 0.05], ['d10', 0.05]];
  const sens = PERT.flatMap(([k, d]) => [-d, d].map(s => ({ k, delta: s, rows: BANDS.map(f => pool.run(variant(Object.assign({}, P, { [k]: r6(P[k] + s) })), f)) })));
  const fine = variant(P, { seg: { dm1: 800, dm2: 80 } }); fine.wires[0].seg = 44;
  const coarse = variant(P, { seg: { dm1: 200, dm2: 20 } }); coarse.wires[0].seg = 11;
  const radials40 = variant(P); radials40.wires.slice(12).forEach(w => { if (w.seg === 20) w.seg = 40; });
  const meshRows = [['antenna mesh twice as fine (automatic segments λ/80 to λ/1600, tube 44 segments)', fine], ['antenna mesh half as fine (λ/20 to λ/400, tube 11 segments)', coarse]]
    .map(([what, m]) => ({ what, rows: BANDS.map(f => pool.run(m, f)) }));
  const radialMesh = BANDS.map(f => { const n = plain(app.numericModel(app.normalize(plain(radials40)))); return { f, unknowns: MM.buildMesh(n, f).bases.length }; });
  const currents = pool.run(num, 14.175, true, true);
  const base = GEOMETRY.baseline.parameters, baseline = BANDS.map(f => pool.run(variant(base), f));

  const centres = await centresP;
  const ok = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));
  const settle = async a => Promise.all(a);
  const bands = [];
  for (const s of sweepJobs) {
    const pts = (await settle(s.points)).map(r => ({ f: r.f, R: r.R, X: r.X, swr: r.swr }));
    // the sweep solves the same solver input as the centres: its centre point must be the centre solve
    const c = centres[BANDS.indexOf(s.centre)], pc = pts.find(p => p.f === s.centre);
    if (!ok(pc.R, c.R) || !ok(pc.X, c.X)) throw new Error(s.band + ': the sweep at the centre (' + pc.R + ', ' + pc.X + ') is not the centre solve (' + c.R + ', ' + c.X + ')');
    const inb = pts.filter(p => p.f >= s.lo - 1e-9 && p.f <= s.hi + 1e-9);
    const dip = pts.reduce((a, p) => (p.swr < a.swr ? p : a));
    const cross = [];
    for (let k = 1; k < pts.length; k++) { const a = pts[k - 1], b = pts[k]; if ((a.swr - 2) * (b.swr - 2) < 0) cross.push(r6(a.f + (2 - a.swr) * (b.f - a.f) / (b.swr - a.swr))); }
    // stretches at or below SWR 2 inside the allocation, between the interpolated crossings and the edges
    const marks = [s.lo, ...cross.filter(f => f > s.lo && f < s.hi), s.hi], swr2 = [];
    const at = f => { const k = pts.findIndex(p => p.f >= f - 1e-9); if (pts[k].f === f) return pts[k].swr; const a = pts[k - 1], b = pts[k]; return a.swr + (b.swr - a.swr) * (f - a.f) / (b.f - a.f); };
    for (let k = 1; k < marks.length; k++) if (at((marks[k - 1] + marks[k]) / 2) <= 2) swr2.push([marks[k - 1], marks[k]]);
    const width = s.hi - s.lo, covered = swr2.reduce((a, [x, y]) => a + (y - x), 0), longest = swr2.reduce((a, [x, y]) => Math.max(a, y - x), 0);
    bands.push({ band: s.band, centre: s.centre, lo: s.lo, hi: s.hi, step: s.step, dip: { f: dip.f, swr: dip.swr }, centre_swr: at(s.centre),
      lo_swr: at(s.lo), hi_swr: at(s.hi), worst_in_band: Math.max(...inb.map(p => p.swr)), crossings: cross, swr2_in_band: swr2,
      coverage: r6(covered / width), contiguous: r6(longest / width), points: pts });
  }
  const sensitivity = [];
  for (const s of sens) sensitivity.push({ k: s.k, delta: s.delta, swr: (await settle(s.rows)).map(r => r.swr) });
  const mesh = [];
  for (const m of meshRows) mesh.push({ what: m.what, rows: (await settle(m.rows)).map(r => ({ f: r.f, R: r.R, X: r.X, swr: r.swr, unknowns: r.unknowns, warnings: r.warnings })) });
  const cur = await currents, baseRows = await settle(baseline);
  await pool.close();

  const rep = SWTopology.analyze(num, 14.175, { userWires: edit.wires.length });
  const link = fs.readFileSync(path.join(ROOT, FIXTURE), 'utf8').trim(), s = await SWShare.decode(new URL(link).hash);
  const out = {
    note: 'Simulated, not measured. The final RF.Guru VertX D model (index.html VERTX_D = geometry.json through model.mjs), solved by ' +
      'Sommerwire\'s thin-wire method of moments over Sommerfeld ground; written by validation/vertx-d/study.mjs. R and X are the ' +
      'feed impedance in ohm, swr against 50 ohm with no tuner or matching device, gain the peak total gain in dBi at the elevation el ' +
      'in degrees. Sweep crossings are interpolated linearly between the solved points.',
    preset: { id: ID, name: NAME, fixture: FIXTURE, link_name: s.model.name, wires: edit.wires.length, calc_frequency: ex.freq, view: {},
      bands: plain(edit.bands), junctions: edit.junctions, topology: { mode: rep.mode, counts: plain(rep.counts), warnings: rep.warnings.length, advisories: rep.advisories.length } },
    geometry: plain(P),
    objective: GEOMETRY.objective,
    centres: centres.map((r, k) => { const f = BANDS[k], mesh = MM.buildMesh(num, f); return r.error ? { f, error: r.error } :
      { f, segments: mesh.segs.length, unknowns: mesh.bases.length, R: r.R, X: r.X, swr: r.swr, gain: r.gain, el: r.el, warnings: r.warnings }; }),
    bands,
    currents_14175: cur.currents,
    sensitivity,
    mesh: { variants: mesh, radials_40_segments: { unknowns: radialMesh, solved: false, why: 'more than the engine\'s 2,500 unknowns on every band; not relaxed' } },
    baseline: { parameters: plain(base), centres: baseRows.map(r => ({ f: r.f, R: r.R, X: r.X, swr: r.swr })) },
    threads
  };
  fs.writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
  console.log(NAME + ' (' + out.preset.wires + ' wires) in ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s on ' + threads + ' threads');
  for (const r of out.centres) console.log('  ' + String(r.f).padStart(7) + ' MHz  SWR ' + r.swr.toFixed(2) + '  Z ' + r.R.toFixed(1) + (r.X < 0 ? ' − j' : ' + j') + Math.abs(r.X).toFixed(1) + ' Ω  ' + r.gain.toFixed(2) + ' dBi at ' + r.el + '°  ' + r.unknowns + ' unknowns');
  for (const b of bands) console.log('  ' + b.band + ': dip ' + b.dip.f + ' MHz SWR ' + b.dip.swr.toFixed(2) + ', edges ' + b.lo_swr.toFixed(2) + ' / ' + b.hi_swr.toFixed(2) + ', worst ' + b.worst_in_band.toFixed(2) + ', SWR ≤ 2: ' + (b.swr2_in_band.map(([x, y]) => x.toFixed(3) + '–' + y.toFixed(3)).join(', ') || 'none'));
}
