/* Sommerwire — by ON9PK Koen Van den Heuvel. Upstream material: Unlicense. Original RF.Guru fork contributions: Apache-2.0. See repository LICENSE for scope and earlier grants. */
/* RF.Guru VertX presets (README.md here): the per-band simulated outcomes of the three supplied share links. Each link
 * (tests/fixtures/vertx-a.share, vertx-b.share, vertx-c.share) is decoded by share.js, turned into the solver input by
 * the app's normalize() and numericModel() as the MCP's prepare() does, meshed at each of its frequencies (segments and
 * unknowns; the engine refuses more than 2500) and solved at each frequency in a thread of its own by the MCP's own
 * worker (mcp/src/solve-worker.js: MM.solve, then the page's packZ and finish). Nothing is tuned, repaired or changed.
 * The figures are simulated, not measured. Solve times are not stored: they depend on the machine (README.md, MCP).
 *
 * From the repository root (no npm install needed):   node validation/vertx/solve.mjs   (writes results.json here) */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { loadApp, plain, ROOT } from '../../mcp/src/app.js';

const { MM, SWShare, SWTopology, app } = loadApp();
// the menu ID and name of each preset (index.html: VERTX_A, VERTX_B, VERTX_C), and its link
const PRESETS = [
  { id: 57, name: 'RF.Guru VertX A, original layout', fixture: 'tests/fixtures/vertx-a.share' },
  { id: 58, name: 'RF.Guru VertX B, 10 m wire sloped out', fixture: 'tests/fixtures/vertx-b.share' },
  { id: 59, name: 'RF.Guru VertX C, no 40/80 m wires, 15 and 10 m wires sloped out', fixture: 'tests/fixtures/vertx-c.share' }
];
const WORKER = new URL('../../mcp/src/solve-worker.js', import.meta.url);
const solveOne = (num, f) => new Promise((resolve, reject) => {
  const w = new Worker(WORKER, { workerData: { model: num, freqs: [f], branches: null }, stdout: true, stderr: true });
  w.stdout.resume(); w.stderr.resume();
  w.on('message', m => { if (m && m.done) { resolve(m.results[0]); w.terminate(); } });
  w.on('error', reject);
});
// a few threads at a time, each one solve
async function pool(jobs, n) {
  const out = new Array(jobs.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, jobs.length) }, async () => { while (next < jobs.length) { const i = next++; out[i] = await jobs[i](); } }));
  return out;
}

const models = [];
for (const p of PRESETS) {
  const s = await SWShare.decode(new URL(fs.readFileSync(path.join(ROOT, p.fixture), 'utf8').trim()).hash);
  const edit = app.normalize(plain(s.model)), num = plain(app.numericModel(edit));
  const freqs = edit.bands.slice().sort((a, b) => a - b);
  if (!freqs.some(f => Math.abs(f - s.calcFreq) < 1e-9)) freqs.push(s.calcFreq);
  const rep = SWTopology.analyze(num, s.calcFreq, { userWires: edit.wires.length });
  models.push({ p, s, edit, num, freqs, rep });
}
const jobs = models.flatMap(m => m.freqs.map(f => () => solveOne(m.num, f)));
const solved = await pool(jobs, Math.max(1, (os.availableParallelism?.() ?? os.cpus().length) - 1));

let k = 0;
const out = {
  note: 'Simulated, not measured. The three supplied share links as they are, solved per band by Sommerwire\'s thin-wire ' +
    'method of moments (Sommerfeld ground); written by validation/vertx/solve.mjs. R and X are the feed impedance in ohm, ' +
    'swr against 50 ohm, gain the peak total gain in dBi at the elevation el in degrees.',
  presets: models.map(({ p, s, edit, num, freqs, rep }) => ({
    id: p.id, name: p.name, fixture: p.fixture, link_name: s.model.name, wires: edit.wires.length,
    calc_frequency: s.calcFreq, view: plain(s.view), bands: plain(edit.bands), junctions: edit.junctions || 'legacy',
    topology: { mode: rep.mode, counts: plain(rep.counts), warnings: rep.warnings.length, advisories: rep.advisories.length },
    results: freqs.map(f => {
      const r = solved[k++], mesh = MM.buildMesh(num, f);
      const row = { f, segments: mesh.segs.length, unknowns: mesh.bases.length };
      if (r.error) return Object.assign(row, { error: r.error });
      return Object.assign(row, { R: r.R, X: r.X, swr: r.swr, gain: r.gain, el: r.el, warnings: r.warnings });
    })
  }))
};
fs.writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
for (const m of out.presets) {
  console.log(m.name + ' (' + m.wires + ' wires, opens at ' + m.calc_frequency + ' MHz)');
  for (const r of m.results) console.log('  ' + String(r.f).padStart(7) + ' MHz  ' + (r.error ? r.error : 'SWR ' + r.swr.toFixed(2).padStart(6) +
    '  Z ' + r.R.toFixed(1) + (r.X < 0 ? ' − j' : ' + j') + Math.abs(r.X).toFixed(1) + ' Ω  ' + r.gain.toFixed(2) + ' dBi at ' + r.el + '°  ' + r.unknowns + ' unknowns'));
}
