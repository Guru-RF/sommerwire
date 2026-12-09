/* Sommerwire MCP — Copyright (c) 2026 ON6URE Joeri Van Dooren (RF.Guru). It runs the Sommerwire app, Copyright (c) 2026 ON9PK Koen Van den Heuvel. MIT License (see the repository LICENSE). */
import { createRequire } from 'node:module';
import * as z from 'zod';
import { McpServer } from '@modelcontextprotocol/server';
import { BUDGET, InputError, SourceShape, FreqArg, POLS, SIMULATION_NOTICE, resolveSource, prepare, meshCheck, geometry, topology,
  assumptions, flags, shareLink, exportMaa, jsonSafe, MAX_UNKNOWNS, refusal, requireCovered } from './core.js';
import { cases as touchstoneCases } from '../../touchstone/catalog.mjs';
import { exportTouchstone } from './touchstone.js';
import { solveInWorker } from './solver.js';

export const VERSION = createRequire(import.meta.url)('../package.json').version;
export const log = (...a) => process.stderr.write('[sommerwire-mcp] ' + a.join(' ') + '\n');

/* ---------- results ---------- */
const ok = data => { const d = jsonSafe(data); return { content: [{ type: 'text', text: JSON.stringify(d, null, 2) }], structuredContent: d }; };
const refused = (msg, extra) => { const d = jsonSafe(Object.assign({ ok: false, error: msg }, extra)); return { isError: true, content: [{ type: 'text', text: JSON.stringify(d, null, 2) }], structuredContent: d }; };
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
// [power] what the account in each solve result is, and what it is not
const POWER_HELP = ' Each result also has power: where the power the sources accept goes in this solve (each load, wire and insulation loss, each line, the far field), as watts for the source voltages given and as shares.'
  + ' Ground loss is never a figure of its own: over real ground the remainder is "ground and unresolved", by difference; in free space or over perfect ground it is numerical error; with mirror currents it is not an energy balance.'
  + ' Anything the model does not hold is null with a reason. With several sources the power per source is signed and only the total decides: a result whose total is not positive is flagged non-passive and has no shares, and where sources.why is given the split between the sources is not to be relied on.';
// [system lane] the radio side and the ferrite chokes in each result, and what they are
const SYSTEM_HELP = ' A model with a radio side (feed, xfmr, tuner) also gets system: the impedance at each plane (antenna terminals, feed point on the coax side, radio end of the feed line, radio), the stages from the radio with their loss, and shares: where the radio\'s power goes (reflected at the radio, tuner, feed line inside the coax, unun or balun, chokes, wires, radiated, and the remainder as in power), with pw, the transmit power in W the watts are for. A mismatch is taken once, at the radio, and only when a tuner (or none, a radio of the model\'s z0, 50 ohm by default) is given.'
  + ' The result\'s R, X and swr are at system.feedpoint: the input of a real unun or balun when there is one. With several sources each has its own line in system.feedline.lines, with the power at both ends signed (Pa at the antenna end, Pr at the radio end, W for the source voltages given, positive towards the antenna), lost = Pr - Pa (what the line dissipates at the source\'s current, also for a source of no real power of its own: 0 V, a reactive load), flow, and eta and lossDb in the direction the power flows (eta 0 and lossDb null when none reaches the antenna; both null when power goes in at both ends or none flows).'
  + ' A model with a radio side or ferrite chokes (load type 4) also gets heat: each ferrite core\'s temperature at the transmit power, duty and air temperature of feed (100 W key down at 50 °C when not given; 0 W heats nothing). Modelled with upstream Sommerwire\'s ferrite, cable and tuner models, not measured.';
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
    description: 'Check a model without solving it: schema, share-link bounds, expressions, wire positions, ground, and the mesh the solver would build at each frequency (segments, unknowns, mesh warnings), with the junction report of that mesh (topology: which wire ends are joined and how many conductors meet there, open ends, near misses and joints that depend on the segmentation).' + SOURCE_HELP,
    inputSchema: z.strictObject(Object.assign({}, SourceShape, { frequency: FreqArg.optional().describe('Calculation frequency in MHz; default: the link\'s, else the design frequency.') })),
    annotations: READ_ONLY
  }, guarded(async args => {
    const r = await resolveSource(args), p = prepare(r);
    requireCovered(p, r.calcFreq);   // [feed-network lane] a measured table that does not reach the calculation frequency
    hosted?.checkMesh(p.num, p.freqs);
    const mesh = meshCheck(p.num, p.freqs);
    const tooBig = mesh.filter(m => !m.fits);
    return ok({ ok: true, source: r.source, name: p.edit.name, design_frequency: +p.edit.freq, calc_frequency: r.calcFreq, bands: p.edit.bands, frequencies: p.freqs, view: r.view,
      counts: { wires: p.userWires, house_wires: p.houseWires, sources: p.num.sources.length, loads: p.num.loads.length, lines: p.num.tls.length },
      estimate: r.estimate, mesh,
      // the electrical graph of that mesh: junctions, open ends, near misses and mesh-made joints (topology.js)
      topology: topology(p, r.calcFreq, p.freqs, !!hosted),
      notes: (tooBig.length ? ['At ' + tooBig.map(m => m.f + ' MHz').join(', ') + ' the mesh has more than ' + MAX_UNKNOWNS + ' unknowns: the solver will cut long passive wires coarser, or refuse the model if that is not enough.'] : [])
        .concat(p.uncovered.map(u => u.error + ' That frequency will not be solved.')),   // [feed-network lane] bands outside a measured table
      assumptions: assumptions(p.edit, p.num), model: r.model });
  }));

  server.registerTool('solve', {
    title: 'Solve a Sommerwire model',
    description: 'Solve the model at the calculation frequency and, unless include_bands is false, at each of its band frequencies: feed impedance, SWR, gain, F/B, take-off angle, polarization the page\'s angle summary and the page\'s geometry summary (wire lengths with IDs, feed points, line lengths from the line entries, feed-point spacing; no wire roles inferred), with every solver warning and the approximation flags, and the junction report of the solved mesh (topology: junctions, open ends, near misses and joints that depend on the segmentation). Simulation, not measurement.' + POWER_HELP + SOURCE_HELP + SYSTEM_HELP,
    inputSchema: z.strictObject(Object.assign({}, SourceShape, {
      frequency: FreqArg.optional().describe('Calculation frequency in MHz; default: the link\'s, else the design frequency.'),
      include_bands: z.boolean().optional().describe('Also solve the model\'s band frequencies (default true).'),
      // [power] optional diagnostics, off by default
      include_branch_currents: z.boolean().optional().describe('Also return branch_currents with each result: the current at both ends of each wire and its largest current, relative to the first source, for at most 32 of the model\'s own wires (default false).')
    })),
    annotations: READ_ONLY
  }, guarded(async (args, ctx) => {
    const r = await resolveSource(args), p = prepare(r);
    requireCovered(p, r.calcFreq);   // [feed-network lane] a measured table that does not reach the calculation frequency
    const freqs = args.include_bands === false ? [r.calcFreq] : p.freqs.slice(0, BUDGET.frequencies);
    hosted?.checkMesh(p.num, freqs, { solve: true });
    const t0 = Date.now();
    const results = await solveInWorker(p.num, freqs, { ...hosted?.worker, signal: hosted?.signal ?? ctx?.mcpReq?.signal,
      branches: args.include_branch_currents === true ? { userWires: p.userWires } : null });   // [power] opt-in
    // [power] in each account, a load on a house wire is an earth resistor the numeric model put at a downpipe
    for (const x of results) for (const l of x.power?.loads?.items ?? []) if (+(/^\s*w\s*(\d+)/i.exec(l.pos) || [0, 0])[1] > p.userWires) l.house_earth = true;
    return ok({ ok: true, kind: 'simulation', notice: SIMULATION_NOTICE, source: r.source, name: p.edit.name, calc_frequency: r.calcFreq, frequencies: freqs,
      assumptions: assumptions(p.edit, p.num), model_comment: p.edit.comment || null,
      // the solved model's wire lengths, feed points, lines and spacing, as the page's geometry box shows them
      geometry: geometry(p, r.calcFreq),
      // the electrical graph of the solved mesh: junctions, open ends, near misses and mesh-made joints (topology.js)
      topology: topology(p, r.calcFreq, freqs, !!hosted),
      // [feed-network lane] a band outside a measured table is the caller's own input: its refusal is named, hosted too
      results: results.map(x => (x.error ? { f: x.f, error: refusal(p, x.f) ?? (hosted ? 'The solver could not complete this frequency.' : x.error) } : Object.assign({ flags: flags(x) }, x))),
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
    description: 'Return the model as MMANA-GAL .maa text, exactly as the app\'s Save .maa writes it, with a report of what the .maa format loses (bands, calculation frequency, expressions) and of what travels in Sommerwire comment lines that MMANA-GAL ignores (the real-ground soil and method, Sommerwire-only extensions). A real ground no .maa file can hold (εr not above 0, a conductivity below 0) is refused, as Save .maa refuses it. Returns text only; writes no file.' + SOURCE_HELP,
    inputSchema: z.strictObject(Object.assign({}, SourceShape, { frequency: FreqArg.optional().describe('Calculation frequency in MHz (reported as lost when it differs from the design frequency).') })),
    annotations: READ_ONLY
  }, guarded(async args => {
    const r = await resolveSource(args);
    return ok(Object.assign({ ok: true, source: r.source }, exportMaa(r)));
  }));

  server.registerTool('export_touchstone_band', {
    title: 'Export a qualified 20 m Touchstone reference pair',
    description: 'Return the previously solved reference .s2p and JSON sidecar as UTF-8 text with SHA-256 digests. Select one of four ideal parallel 10 m dipole pairs of 1 mm wire radius in lossless free space. Each pair has 36 solved rows at 14.000–14.350 MHz on a 10 kHz grid. Ports 1 and 2 have positive terminals toward +x and 50 Ω real reference impedance at their centre gaps.',
    inputSchema: z.strictObject({
      separation_m: z.literal(touchstoneCases.map(entry => entry.separation_m)).describe('Spacing between the two dipoles, in metres. Each choice selects a distinct reference model.')
    }),
    annotations: READ_ONLY
  }, async (args, ctx) => {
    try {
      const result = ok(await exportTouchstone(args, hosted?.signal ?? ctx?.mcpReq?.signal));
      // Leave space for the transport envelope inside the existing 1 MiB message budget.
      if (Buffer.byteLength(JSON.stringify(result)) <= 128 * 1024) return result;
    } catch { /* Use the same fixed refusal on both transports. */ }
    return refused('The qualified reference pair is unavailable.');
  });

  return server;
}
