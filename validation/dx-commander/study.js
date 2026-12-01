/* Sommerwire — by ON9PK Koen Van den Heuvel. Upstream material: Unlicense. Original RF.Guru fork contributions: Apache-2.0. See repository LICENSE for scope and earlier grants. */
/* DX Commander catalogue study (README.md here). Solves each preset of the DX Commander group (IDs 51-56) at each of its
 * bands exactly as the app builds it (index.html: dxCommanderModel, DX_COMMANDER_SPECS), with the energy account, the
 * current at the foot of every element, a coupling check and the sensitivity to the fold spacing, the hole circle and
 * one difference between two guides. Nothing is tuned: the
 * presets are the guides' cut lengths and the labelled assumptions. Simulated figures, not measurements.
 * Solve times for the MCP budgets: hosted-timing.mjs here (needs `npm --prefix mcp ci`).
 *
 * Run from the repository root:   node validation/dx-commander/study.js           (writes results.json; a minute or two)
 *                                  node validation/dx-commander/study.js --share   (writes tests/fixtures/dx-commander-expedition-speed.share) */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os'), vm = require('vm');
const { Worker, isMainThread, parentPort } = require('worker_threads');
const ROOT = path.join(__dirname, '../..');
for (const f of ['engine.js', 'hexgen.js', 'structgen.js', 'efhwgen.js', 'share.js']) require(path.join(ROOT, f));
const MM = globalThis.MM;
const plain = v => JSON.parse(JSON.stringify(v));
const IDS = [51, 52, 53, 54, 55, 56];
const FOLDS = [0.006, 0.01, 0.02];                                   // m, centre to centre; the presets use 0.006
const FOLD_CASES = [[52, [14.175, 21.225]], [54, [7.1, 21.225]]];   // the longest close folds: Signature 9 (78 and 104 cm), speed build (2.29 m)
// the hole circle is not in any guide (60 mm assumed, 75 mm on the Nebula; Koen's original DX Commander model has about 120 mm):
// it sets how far apart the elements run, so how strongly they couple
const HOLES = [0.045, 0.06, 0.075, 0.09, 0.12], HOLE_CASES = [[51, [14.175, 28.5]], [52, [14.175]], [56, [3.6]]];
const COUPLING = { id: 51, f: 14.175, band: 20 };                   // the Classic's 20 m element with and without the other five
// two guides, one Classic: its 10 m foldback is 5 cm in the 2022 Classic guide (p. 8) and 6 cm in the V1.30 chart, the same 2.50 m
// of wire. Solved either side of 28.5 MHz, and at 28.5 MHz with every segment half as long (FINE), to show how steep the result is there.
const VARIANTS = [{ id: 51, band: 10, fold: 0.06, label: 'V1.30 chart, 10 m foldback 6 cm (the preset)' },
  { id: 51, band: 10, fold: 0.05, label: '2022 Classic guide, 10 m foldback 5 cm' }];
const VARIANT_F = [28, 28.5, 29], FINE = { dm1: 800, dm2: 80, sc: 2, ec: 1 };

// the app's catalogue, normalize() and numericModel() from index.html, with the page stubbed
function app() {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const section = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); if (i < 0 || j < i) throw new Error('index.html section ' + a); return html.slice(i, j); };
  const makeElement = () => ({ children: [], appendChild(child) { this.children.push(child); } });
  const sel = makeElement();
  const ctx = vm.createContext({ MM, WMStruct: globalThis.WMStruct, hexbeamFromTable: globalThis.hexbeamFromTable, rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL,
    rfGuruEfoc29: globalThis.rfGuruEfoc29, clone: plain, $: () => sel, document: { createElement: makeElement } });
  vm.runInContext(section('const NF_MODES', '/* ---------------- worker') + section('const RETIRED_EXAMPLE_ID', '// G3TXQ dimension table'), ctx);
  const run = c => vm.runInContext(c, ctx);
  return {
    preset: id => plain(run('EXAMPLES[EXAMPLE_INDEX_BY_ID.get(' + id + ')]')),
    spec: id => plain(run('DX_COMMANDER_SPECS')).find(s => s.name === plain(run('EXAMPLES[EXAMPLE_INDEX_BY_ID.get(' + id + ')].name'))),
    build: (spec, opt) => { ctx.__s = spec; ctx.__o = opt || null; return plain(run('dxCommanderModel(__s, __o)')); },
    numeric: m => { ctx.__m = plain(m); return plain(run('S.model = normalize(__m); numericModel()')); }
  };
}

const swrOf = (R, X, z0 = 50) => { const g = Math.hypot(R - z0, X) / Math.hypot(R + z0, X); return (1 + g) / (1 - g); };
// the foot of each element: the wire that leaves its plate hole upwards (the hub is wires 1-13)
function feet(spec, num) {
  const ZP = 0.1;
  return spec.elements.map(e => {
    const x = spec.hole * Math.cos(e.deg * Math.PI / 180), y = spec.hole * Math.sin(e.deg * Math.PI / 180);
    const i = num.wires.findIndex(w => Math.hypot(w.x1 - x, w.y1 - y, w.z1 - ZP) < 2e-5 && w.z2 > w.z1);
    if (i < 0) throw new Error(spec.name + ': no foot for ' + e.band + ' m');
    return { band: e.band, wire: 'w' + (i + 1) };
  });
}
function currents(res, num, spec) {
  const bc = MM.power.branchCurrents(res, num, { max: num.wires.length });
  return feet(spec, num).map(({ band, wire }) => { const b = bc.wires.find(x => x.id === wire).begin; return { band, wire, rel: b.rel, phase: b.phase }; });
}

function job(A, j) {
  if (j.kind === 'band') {
    const spec = A.spec(j.id), num = A.numeric(A.preset(j.id)), res = MM.solve(num, j.f), s = res.sources[0];
    const a = MM.analyzeSolved(res, num), pw = MM.power.budget(res, num, { pat: a.pat });
    return { f: j.f, segments: res.mesh.segs.length, R: s.R, X: s.X, swr: swrOf(s.R, s.X), gain_dbi: a.gain, takeoff_deg: a.el,
      warnings: res.warnings.slice(), power: { flags: pw.flags, radiated: pw.radiated.share, remainder: pw.remainder.share, remainder_kind: pw.remainder.kind },
      elements: currents(res, num, spec) };
  }
  if (j.kind === 'alone') {
    const spec = A.spec(j.id), only = Object.assign({}, spec, { elements: spec.elements.filter(e => e.band === j.band) });
    const s = MM.solve(A.numeric(A.build(only)), j.f).sources[0];
    return { R: s.R, X: s.X };
  }
  if (j.kind === 'variant') {
    const spec = A.spec(j.id), m = (spec.elements.find(e => e.band === j.band).fold = j.fold, A.build(spec));
    if (j.fine) m.seg = FINE;
    const res = MM.solve(A.numeric(m), j.f), s = res.sources[0];
    return { f: j.f, mesh: j.fine ? 'segments halved' : 'default', segments: res.mesh.segs.length, R: s.R, X: s.X, swr: swrOf(s.R, s.X) };
  }
  if (j.kind === 'hole') {
    const spec = Object.assign(A.spec(j.id), { hole: j.hole }), s = MM.solve(A.numeric(A.build(spec)), j.f).sources[0];
    return { hole: j.hole, R: s.R, X: s.X, swr: swrOf(s.R, s.X) };
  }
  if (j.kind === 'fold') {
    const s = MM.solve(A.numeric(A.build(A.spec(j.id), { fold: j.fold })), j.f).sources[0];
    return { fold: j.fold, R: s.R, X: s.X, swr: swrOf(s.R, s.X) };
  }
  throw new Error('unknown job ' + j.kind);
}

function pool(jobs, n) {
  return new Promise((resolve, reject) => {
    const out = new Array(jobs.length), workers = [];
    let next = 0, done = 0;
    const feed = w => {
      if (next >= jobs.length) return;
      const i = next++;
      w.once('message', r => { out[i] = r; if (++done === jobs.length) { workers.forEach(x => x.terminate()); resolve(out); } else feed(w); });
      w.postMessage(jobs[i]);
    };
    for (let k = 0; k < n; k++) { const w = new Worker(__filename); w.on('error', reject); workers.push(w); feed(w); }
  });
}

async function main() {
  const A = app();
  if (process.argv.includes('--share')) {
    const m = A.preset(54), hash = await globalThis.SWShare.encode({ model: m, calcFreq: m.freq, view: {} });
    const file = path.join(ROOT, 'tests/fixtures/dx-commander-expedition-speed.share');
    fs.writeFileSync(file, 'https://sommerwire.app/' + hash + '\n');
    console.log('wrote ' + path.relative(ROOT, file));
    return;
  }
  const presets = IDS.map(id => ({ id, model: A.preset(id) }));
  const jobs = [];
  for (const p of presets) for (const f of p.model.bands) jobs.push({ kind: 'band', id: p.id, f });
  jobs.push(Object.assign({ kind: 'alone' }, COUPLING));
  for (const [id, fs_] of FOLD_CASES) for (const f of fs_) for (const fold of FOLDS) jobs.push({ kind: 'fold', id, f, fold });
  for (const [id, fs_] of HOLE_CASES) for (const f of fs_) for (const hole of HOLES) jobs.push({ kind: 'hole', id, f, hole });
  VARIANTS.forEach((v, k) => { for (const f of VARIANT_F) jobs.push(Object.assign({ kind: 'variant', k, f }, v)); jobs.push(Object.assign({ kind: 'variant', k, f: 28.5, fine: true }, v)); });
  const t0 = Date.now(), out = await pool(jobs, Math.max(1, Math.min(os.cpus().length, jobs.length)));
  const take = pred => out.filter((_, i) => pred(jobs[i]));
  const results = {
    generated: '2026-12-01', node: process.version, kind: 'simulation',
    note: 'Sommerwire engine.js figures for the presets as built by index.html; simulated, not measured.',
    assumptions: { plate_height_m: 0.1, radial_hub_height_m: 0.05, fold_spacing_m: 0.006, wire_radius_mm: 0.57,
      pvc: { t_mm: 0.65, er: 3.5, tand: 0.02 }, soil: { eps: 13, sigma: 0.005, model: 'sommerfeld' }, z0: 50 },
    presets: presets.map(p => ({ id: p.id, name: p.model.name, wires: p.model.wires.length, bands: take(j => j.kind === 'band' && j.id === p.id) })),
    coupling: null, foldSpacing: FOLD_CASES.flatMap(([id, list]) => list.map(f => ({ id, f, cases: take(j => j.kind === 'fold' && j.id === id && j.f === f) }))),
    holeCircle: HOLE_CASES.flatMap(([id, list]) => list.map(f => ({ id, f, cases: take(j => j.kind === 'hole' && j.id === id && j.f === f) }))),
    variants: VARIANTS.map((v, k) => ({ id: v.id, label: v.label, band: v.band, fold: v.fold, cases: take(j => j.kind === 'variant' && j.k === k) }))
  };
  const full = results.presets.find(p => p.id === COUPLING.id).bands.find(b => b.f === COUPLING.f);
  results.coupling = Object.assign({}, COUPLING, { full: { R: full.R, X: full.X }, alone: take(j => j.kind === 'alone')[0], elements: full.elements });
  fs.writeFileSync(path.join(__dirname, 'results.json'), JSON.stringify(results, null, 1) + '\n');
  for (const p of results.presets) {
    console.log(p.id + ' ' + p.name + ' (' + p.wires + ' wires)');
    for (const b of p.bands) console.log('  ' + b.f.toFixed(3).padStart(7) + ' MHz  segs ' + String(b.segments).padStart(4) + '  Z ' + b.R.toFixed(1) + (b.X < 0 ? ' − j' : ' + j') + Math.abs(b.X).toFixed(1) +
      '  SWR ' + b.swr.toFixed(2) + '  G ' + b.gain_dbi.toFixed(2) + ' dBi at ' + b.takeoff_deg + '°  radiated ' + (100 * b.power.radiated).toFixed(1) + ' %' + (b.power.flags.length ? '  flags ' + b.power.flags.join(',') : ''));
  }
  const c = results.coupling;
  console.log('coupling ' + c.f + ' MHz, ' + c.band + ' m element: full fan ' + c.full.R.toFixed(2) + ', ' + c.full.X.toFixed(2) + '  alone ' + c.alone.R.toFixed(2) + ', ' + c.alone.X.toFixed(2));
  for (const s of results.foldSpacing) console.log('fold spacing ID ' + s.id + ' at ' + s.f + ' MHz: ' + s.cases.map(x => (1000 * x.fold) + ' mm SWR ' + x.swr.toFixed(2)).join('; '));
  for (const s of results.holeCircle) console.log('hole circle ID ' + s.id + ' at ' + s.f + ' MHz: ' + s.cases.map(x => (1000 * x.hole) + ' mm SWR ' + x.swr.toFixed(2)).join('; '));
  for (const v of results.variants) console.log(v.label + ': ' + v.cases.map(x => x.f + ' MHz ' + (x.mesh === 'default' ? '' : '(' + x.mesh + ') ') + x.R.toFixed(1) + (x.X < 0 ? ' − j' : ' + j') + Math.abs(x.X).toFixed(1) + ' SWR ' + x.swr.toFixed(2)).join('; '));
  console.log('wrote validation/dx-commander/results.json in ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s');
}

if (isMainThread) main().catch(e => { console.error(e); process.exit(1); });
else { const A = app(); parentPort.on('message', j => parentPort.postMessage(job(A, j))); }
