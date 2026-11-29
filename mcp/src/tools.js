/* Sommerwire MCP — RF.Guru fork contribution, Apache-2.0. The upstream Sommerwire app by ON9PK Koen Van den Heuvel remains under the Unlicense. See the repository LICENSE for scope. */
import { createRequire } from 'node:module';
import * as z from 'zod';
import { McpServer } from '@modelcontextprotocol/server';
import { BUDGET, InputError, SourceShape, FreqArg, POLS, SIMULATION_NOTICE, resolveSource, prepare, meshCheck, geometry,
  assumptions, flags, shareLink, exportMaa, jsonSafe, MAX_UNKNOWNS } from './core.js';
import { solveInWorker } from './solver.js';

export const VERSION = createRequire(import.meta.url)('../package.json').version;
export const log = (...a) => process.stderr.write('[sommerwire-mcp] ' + a.join(' ') + '\n');

/* ---------- results ---------- */
const ok = data => { const d = jsonSafe(data); return { content: [{ type: 'text', text: JSON.stringify(d, null, 2) }], structuredContent: d }; };
const refused = (msg, extra) => { const d = jsonSafe(Object.assign({ ok: false, error: msg }, extra)); return { isError: true, content: [{ type: 'text', text: JSON.stringify(d, null, 2) }], structuredContent: d }; };
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const SOURCE_HELP = ' Give exactly one model source: model (Sommerwire model JSON, the share-link schema), share_link, maa (.maa text) or example (built-in, by name).';

export function createToolServer(hosted) {
  const guarded = fn => async (args, ctx) => {
    try {
      hosted?.checkInput(args);
      return await fn(args || {}, ctx);
    } catch (e) {
      if (e instanceof InputError) return refused(e.message);
      if (hosted) return refused('Internal error while processing the tool call.');
      log('unexpected tool error');
      return refused('Internal error: ' + ((e && e.message) || String(e)));
    }
  };

  const server = new McpServer({ name: 'sommerwire', title: 'Sommerwire antenna modeller', version: VERSION }, {
    instructions: 'Sommerwire models wire antennas with a thin-wire method-of-moments solver. Results are simulations for the model as given, not measurements: report the warnings, flags and assumptions with any figure. ' +
      (hosted ? 'The hosted tools receive model arguments over HTTP and process them in memory. The tools are read-only. ' : 'The tools are read-only and run locally; nothing is published or written. ') +
      'Preview links: validate_model and solve return no link. When you recommend an antenna model, call share_link for each model you actually recommend and give the exact url it returns, unchanged, in your final answer as a clickable Sommerwire preview. Never write, guess or edit a link yourself; if share_link fails for a model, say so and give the error instead of a link.'
  });

  server.registerTool('validate_model', {
    title: 'Validate a Sommerwire model',
    description: 'Check a model without solving it: schema, share-link bounds, expressions, wire positions, ground, and the mesh the solver would build at each frequency (segments, unknowns, mesh warnings).' + SOURCE_HELP,
    inputSchema: z.strictObject(Object.assign({}, SourceShape, { frequency: FreqArg.optional().describe('Calculation frequency in MHz; default: the link\'s, else the design frequency.') })),
    annotations: READ_ONLY
  }, guarded(async args => {
    const r = await resolveSource(args), p = prepare(r);
    hosted?.checkMesh(p.num, p.freqs);
    const mesh = meshCheck(p.num, p.freqs);
    const tooBig = mesh.filter(m => !m.fits);
    return ok({ ok: true, source: r.source, name: p.edit.name, design_frequency: +p.edit.freq, calc_frequency: r.calcFreq, bands: p.edit.bands, frequencies: p.freqs, view: r.view,
      counts: { wires: p.userWires, house_wires: p.houseWires, sources: p.num.sources.length, loads: p.num.loads.length, lines: p.num.tls.length },
      estimate: r.estimate, mesh,
      notes: tooBig.length ? ['At ' + tooBig.map(m => m.f + ' MHz').join(', ') + ' the mesh has more than ' + MAX_UNKNOWNS + ' unknowns: the solver will cut long passive wires coarser, or refuse the model if that is not enough.'] : [],
      assumptions: assumptions(p.edit, p.num), model: r.model });
  }));

  server.registerTool('solve', {
    title: 'Solve a Sommerwire model',
    description: 'Solve the model at the calculation frequency and, unless include_bands is false, at each of its band frequencies: feed impedance, SWR, gain, F/B, take-off angle, polarization the page\'s angle summary and the page\'s geometry summary (wire lengths with IDs, feed points, line lengths from the line entries, feed-point spacing; no wire roles inferred), with every solver warning and the approximation flags. Simulation, not measurement.' + SOURCE_HELP,
    inputSchema: z.strictObject(Object.assign({}, SourceShape, {
      frequency: FreqArg.optional().describe('Calculation frequency in MHz; default: the link\'s, else the design frequency.'),
      include_bands: z.boolean().optional().describe('Also solve the model\'s band frequencies (default true).')
    })),
    annotations: READ_ONLY
  }, guarded(async (args, ctx) => {
    const r = await resolveSource(args), p = prepare(r);
    const freqs = args.include_bands === false ? [r.calcFreq] : p.freqs.slice(0, BUDGET.frequencies);
    hosted?.checkMesh(p.num, freqs, { solve: true });
    const t0 = Date.now();
    const results = await solveInWorker(p.num, freqs, { ...hosted?.worker, signal: hosted?.signal ?? ctx?.mcpReq?.signal });
    return ok({ ok: true, kind: 'simulation', notice: SIMULATION_NOTICE, source: r.source, name: p.edit.name, calc_frequency: r.calcFreq, frequencies: freqs,
      assumptions: assumptions(p.edit, p.num), model_comment: p.edit.comment || null,
      // the solved model's wire lengths, feed points, lines and spacing, as the page's geometry box shows them
      geometry: geometry(p, r.calcFreq),
      results: results.map(x => (x.error ? { f: x.f, error: hosted ? 'The solver could not complete this frequency.' : x.error } : Object.assign({ flags: flags(x) }, x))),
      elapsed_ms: Date.now() - t0 });
  }));

  server.registerTool('share_link', {
    title: 'Make a Sommerwire share link',
    description: 'Encode the model, the calculation frequency and the pattern view as a https://sommerwire.app/#sw=… link that opens the model in the browser app. ' + (hosted ? 'The model is encoded in memory.' : 'Made locally; nothing is uploaded.') + SOURCE_HELP,
    inputSchema: z.strictObject(Object.assign({}, SourceShape, {
      frequency: FreqArg.optional().describe('Calculation frequency in MHz the link opens with; default: the link\'s, else the design frequency.'),
      pol: z.enum(POLS).optional().describe('Pattern view the link opens with (tot, h, v, hv, all).')
    })),
    annotations: READ_ONLY
  }, guarded(async args => {
    const r = await resolveSource(args);
    prepare(r);
    return ok(Object.assign({ ok: true, source: r.source }, await shareLink(r, args.pol)));
  }));

  server.registerTool('export_maa', {
    title: 'Export a Sommerwire model as .maa',
    description: 'Return the model as MMANA-GAL .maa text, exactly as the app\'s Save .maa writes it, with a report of what the .maa format loses (soil, ground method, bands, expressions, Sommerwire-only extensions). Returns text only; writes no file.' + SOURCE_HELP,
    inputSchema: z.strictObject(Object.assign({}, SourceShape, { frequency: FreqArg.optional().describe('Calculation frequency in MHz (reported as lost when it differs from the design frequency).') })),
    annotations: READ_ONLY
  }, guarded(async args => {
    const r = await resolveSource(args);
    return ok(Object.assign({ ok: true, source: r.source }, exportMaa(r)));
  }));

  return server;
}
