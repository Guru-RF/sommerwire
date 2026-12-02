/* Sommerwire MCP — Copyright (c) 2026 ON6URE Joeri Van Dooren (RF.Guru). MIT License (see the repository LICENSE). */
import { InputError, MM, BUDGET } from './core.js';

export const HTTP_BUDGET = Object.freeze({
  requests: 8,
  bodyMs: 5000,
  exchangeMs: 25000,
  solveMs: 15000,
  workerHeapMb: 192,
  solveBurst: 4,
  solveRefillMs: 5000,
  solveSegments: 1200,
  solveWork: 2_000_000_000,
  validateSegments: 32000,
  validateTotalSegments: 100000
});

export function checkInput(args) {
  const text = args?.maa;
  if (typeof text !== 'string') return;
  if (Buffer.byteLength(text) > BUDGET.maaBytes) {
    throw new InputError('The .maa text exceeds the hosted limit of 512 KiB.');
  }
  let lines = 1;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10 && ++lines > 16000) throw new InputError('The .maa text exceeds the hosted limit of 16,000 lines.');
  }
}

// Bound the mesh before it is allocated, including actual generated roof and gutter wire lengths.
// Use both tapers and round up for a possible split at a center feed or load.
function segmentBound(num, f) {
  const lambda = MM.lambdaOf(f);
  const dmax = lambda / num.seg.dm2;
  const min = lambda / (num.seg.sc * num.seg.dm1);
  return num.wires.reduce((total, w) => {
    const length = Math.hypot(w.x2 - w.x1, w.y2 - w.y1, w.z2 - w.z1);
    if (!length) return total;
    if (w.seg > 0) return total + w.seg + 1;
    const taper = w.seg < 0 ? Math.max(0, Math.ceil(Math.log2(dmax / Math.max(min, 2 * Math.abs(w.r))))) : 0;
    return total + Math.ceil(length / dmax) + 2 + 2 * taper;
  }, 0);
}

export function checkMesh(num, frequencies, { solve = false } = {}) {
  let work = 0;
  for (const f of frequencies) {
    const segments = segmentBound(num, f);
    if (solve) {
      work += segments ** 3;
      if (segments > HTTP_BUDGET.solveSegments || work > HTTP_BUDGET.solveWork) {
        throw new InputError('The model exceeds the hosted solve work budget. Try coarser segmentation, include_bands: false, or local stdio.');
      }
    } else {
      work += segments;
      if (segments > HTTP_BUDGET.validateSegments || work > HTTP_BUDGET.validateTotalSegments) {
        throw new InputError('The model exceeds the hosted validation mesh budget. Try coarser segmentation or local stdio.');
      }
    }
  }
}
