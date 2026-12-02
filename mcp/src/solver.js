/* Sommerwire MCP — Copyright (c) 2026 ON6URE Joeri Van Dooren (RF.Guru). It runs the Sommerwire app, Copyright (c) 2026 ON9PK Koen Van den Heuvel. MIT License (see the repository LICENSE). */
/* Solves run in a worker thread each, at most BUDGET.concurrency at a time (further calls are refused, not queued),
 * under a wall-time budget and a heap limit. A job that runs out of time, or whose request is cancelled, is stopped
 * by terminating its thread, so no runaway factorization outlives its request. */
import { Worker } from 'node:worker_threads';
import { BUDGET, InputError } from './core.js';

let running = 0;
export const activeSolves = () => running;

// branches ([power], opt-in): { userWires } to have the worker add branch_currents to each result; null for none
export function solveInWorker(model, freqs, { signal, timeoutMs = BUDGET.solveMs, heapMb = BUDGET.workerHeapMb, branches = null } = {}) {
  const cancelled = () => new InputError('The solve was cancelled.');
  if (signal?.aborted) return Promise.reject(cancelled());
  if (running >= BUDGET.concurrency) return Promise.reject(new InputError('The server is already running ' + running + ' solve(s), its limit; try again when it finishes.'));
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./solve-worker.js', import.meta.url), {
      workerData: { model, freqs, branches }, stdout: true, stderr: true,
      resourceLimits: { maxOldGenerationSizeMb: heapMb, maxYoungGenerationSizeMb: 64 }
    });
    running++;
    // the worker's own output must never reach stdout, which carries the protocol
    w.stdout.resume(); w.stderr.resume();
    let settled = false;
    const end = async (fn, v) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      // Own the slot until the thread has actually stopped, even after a client disconnect.
      await w.terminate().catch(() => {});
      running--;
      fn(v);
    };
    const timer = setTimeout(() => end(reject, new InputError('The solve took longer than its ' + timeoutMs / 1000 + ' s budget and was stopped. Solve fewer frequencies (include_bands: false) or use coarser segmentation.')), timeoutMs);
    const onAbort = () => end(reject, cancelled());
    signal?.addEventListener('abort', onAbort, { once: true });
    w.on('message', m => { if (m && m.done) end(resolve, m.results); });
    w.on('error', e => end(reject, new Error('The solver stopped: ' + ((e && e.message) || e))));
    w.on('exit', code => end(reject, new Error('The solver thread ended early (code ' + code + ').')));
  });
}
