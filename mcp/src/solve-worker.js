/* Sommerwire MCP — Copyright (c) 2026 ON6URE Joeri Van Dooren (RF.Guru). It runs the Sommerwire app, Copyright (c) 2026 ON9PK Koen Van den Heuvel. MIT License (see the repository LICENSE). */
/* One solve job in its own thread: the app's numeric model at each frequency, through the engine and the page's own
 * result payload (packZ + finish from index.html). The parent kills the thread when the time budget runs out. */
import { parentPort, workerData } from 'node:worker_threads';
import { loadApp } from './app.js';

// a plain copy of a vm-context object; Infinity (an SWR of a total mismatch) and NaN kept as text, not lost to null
const copy = v => JSON.parse(JSON.stringify(v, (k, x) => (typeof x === 'number' && !Number.isFinite(x) ? (Number.isNaN(x) ? 'NaN' : x > 0 ? 'Infinity' : '-Infinity') : x)));

const { MM, app } = loadApp();
const { model, freqs, branches } = workerData;
const results = [];
for (const f of freqs) {
  const t0 = Date.now();
  try {
    const res = MM.solve(model, f), z = app.packZ(res, model, f);
    const out = copy(app.finish(z, res, model, null, null));
    delete out.segs;    // per-segment currents for the 3D view: large, and not needed here
    // [power] only on request: wire-end currents of the user's wires from this same solve, a bounded list (MM.power.LIST)
    if (branches) out.branch_currents = copy(MM.power.branchCurrents(res, model, { userWires: branches.userWires }));
    out.ms = Date.now() - t0;
    results.push(out);
  } catch (e) {
    results.push({ f, error: String((e && e.message) || e) });
  }
  parentPort.postMessage({ progress: results.length, of: freqs.length });
}
parentPort.postMessage({ done: true, results });
