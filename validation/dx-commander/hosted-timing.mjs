/* Sommerwire — by ON9PK Koen Van den Heuvel. Upstream material: Unlicense. Original RF.Guru fork contributions: Apache-2.0. See repository LICENSE for scope and earlier grants. */
/* DX Commander presets against the MCP budgets (README.md here, "Hosted MCP"). For each preset and band: the hosted
 * guard's verdict for one frequency (mcp/src/http-budget.js, unchanged) and the time of that one-frequency solve through
 * the MCP worker (mcp/src/solver.js), the path both the local and the hosted server take. The times are those of the
 * machine running this, not of the hosted instance (1 vCPU, 15 s deadline). Run one at a time on an idle machine.
 *
 * From the repository root, after `npm --prefix mcp ci`:   node validation/dx-commander/hosted-timing.mjs */
import { resolveSource, prepare } from '../../mcp/src/core.js';
import { solveInWorker } from '../../mcp/src/solver.js';
import { checkMesh, HTTP_BUDGET } from '../../mcp/src/http-budget.js';

const NAMES = ['DX Commander Classic, 40–10 m', 'DX Commander Signature 9, 40–10 m', 'DX Commander Expedition, 40–10 m',
  'DX Commander Expedition speed build, 40/20/15/10 m', 'DX Commander Rapide, 30–10 m', 'DX Commander Nebula 18 m, 80–17 m'];
const verdict = (num, freqs) => { try { checkMesh(num, freqs, { solve: true }); return 'fits'; } catch (e) { return 'refused'; } };

console.log('hosted deadline ' + HTTP_BUDGET.solveMs / 1000 + ' s; times below are this machine (' + process.version + ')');
for (const name of NAMES) {
  const p = prepare(await resolveSource({ example: name }));
  console.log(name + ': all ' + p.edit.bands.length + ' bands in one hosted call ' + verdict(p.num, p.edit.bands));
  for (const f of p.edit.bands) {
    const r = await solveInWorker(p.num, [f], { timeoutMs: 600000 });
    console.log('  ' + String(f).padStart(7) + ' MHz  hosted guard ' + verdict(p.num, [f]).padEnd(8) + ' solve ' + (r[0].ms / 1000).toFixed(1) + ' s');
  }
}
