/* Sommerwire MCP — Copyright (c) 2026 ON6URE Joeri Van Dooren (RF.Guru). It runs the Sommerwire app, Copyright (c) 2026 ON9PK Koen Van den Heuvel. MIT License (see the repository LICENSE). */
/* What the MCP tools do, without the protocol: strict argument schemas, one model source turned into the app's
 * editable model, validation with the share-link bounds, assumptions and labels, share links and .maa export.
 * Solving runs in an isolated worker (see solver.js); everything here is bounded and synchronous or nearly so. */
import * as z from 'zod';
import { loadApp, plain } from './app.js';

const { MM, SWShare, SWTopology, app } = loadApp();
export { MM, SWShare, SWTopology, app };
const { LIMITS } = SWShare;
export const SHARE_BASE = 'https://sommerwire.app/';
export const MAX_UNKNOWNS = 2500;   // the engine's own limit (engine.js)

/* ---------- budgets ---------- */
const envInt = (name, def, lo, hi) => {
  const v = process.env[name];
  if (v === undefined || v === '') return def;
  const n = Number(v);
  if (!Number.isInteger(n) || n < lo || n > hi) throw new Error(name + ' must be an integer from ' + lo + ' to ' + hi + '.');
  return n;
};
export const BUDGET = {
  messageBytes: 1024 * 1024,                    // one JSON-RPC line on stdin
  modelBytes: LIMITS.json,                       // the model argument as JSON, as a share link's payload
  maaBytes: LIMITS.json,                         // .maa text
  linkChars: LIMITS.fragment + 256,              // a share link (URL plus fragment)
  segments: LIMITS.segments, houseWires: LIMITS.houseWires, unknowns: MAX_UNKNOWNS,
  frequencies: 1 + LIMITS.bands,                 // the calculation frequency and the model's bands
  solveMs: envInt('SOMMERWIRE_MCP_SOLVE_TIMEOUT_MS', 120000, 1000, 600000),
  concurrency: envInt('SOMMERWIRE_MCP_MAX_SOLVES', 1, 1, 4),
  workerHeapMb: envInt('SOMMERWIRE_MCP_WORKER_HEAP_MB', 512, 64, 4096)
};

/* ---------- schemas (the share-link whitelist, strict: unknown keys are refused, not dropped) ---------- */
const Cell = z.union([z.number().finite(), z.string().max(LIMITS.cell)]).describe('A number, or the text of a table cell (number or expression such as R/4; R = wavelength, I = inch, F = foot).');
const Pos = z.string().max(LIMITS.pos).describe('Position on a wire: w<number> then b (begin), c (centre) or e (end), e.g. w1c.');
const Freq = z.union([z.number(), z.string().max(32)]);
const Wire = z.strictObject({ x1: Cell, y1: Cell, z1: Cell, x2: Cell, y2: Cell, z2: Cell, r: Cell.describe('Radius in mm.'), seg: Cell.describe('Segments: -1 automatic taper, 0 uniform, N fixed.') });
const Source = z.strictObject({ pos: Pos, phase: Cell.optional().describe('Degrees; default 0.'), mag: Cell.optional().describe('Volts; default 1.'), ratio: Cell.optional().describe('Ideal lossless transformer ratio (Balun) on the source, e.g. 4 or 49.') });
// [feed-network lane] load type 3: a measured one-port series impedance table (zf), with the description of its reference plane
const ZfRow = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]);
const Load = z.strictObject({ pos: Pos, type: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional().describe('0 series LC, 1 R + jX, 2 parallel LC (trap), 3 measured Z(f) table (needs zf), 4 ferrite choke (needs core, mix, stack, N and Cs).'),
  L: Cell.optional(), C: Cell.optional(), Q: Cell.optional(), Qc: Cell.optional(), Cp: Cell.optional(), R: Cell.optional(), X: Cell.optional(),
  zf: z.array(ZfRow).min(1).max(LIMITS.zfRows).optional().describe('Load type 3 only. Measured series impedance of the part between the two terminals of the gap, as rows [frequency MHz, R ohm, X ohm] (an inductive X is positive), frequencies increasing, R not negative. R and X are interpolated linearly between rows; a frequency outside the rows is refused, never extrapolated; non-passive rows are refused, never repaired. It is a one-port: not a transformer, and on a feed-line shield wire only that conductor\'s series common-mode impedance, not a mixed-mode choke.'),
  plane: z.string().max(LIMITS.plane).optional().describe('Load type 3 only. The reference plane of the measurement in words (where the two terminals are, how it was calibrated). Shown as given; not checked.') ,
  // [system lane] load type 4: a ferrite choke wound on a Fair-Rite toroid (upstream's model); type 3 stays the measured table
  core: z.enum(Object.keys(MM.TOROIDS)).optional().describe('Load type 4 only. Toroid: ' + Object.keys(MM.TOROIDS).join(', ') + '.'),
  mix: z.enum(Object.keys(MM.FERRITE)).optional().describe('Load type 4 only. Fair-Rite material, as text: ' + Object.keys(MM.FERRITE).join(', ') + '.'),
  stack: z.number().int().min(1).max(20).optional().describe('Load type 4 only. Cores stacked.'),
  N: z.number().gt(0).max(200).optional().describe('Load type 4 only. Turns through the core(s).'),
  Cs: z.number().min(0).max(1000).optional().describe('Load type 4 only. Winding capacitance across the choke, pF (3 is typical for a single-layer winding).') });
// [system lane] the radio side (upstream's fields): a feed line, a real unun or balun at the first source, a tuner
const Num = (lo, hi) => z.number().min(lo).max(hi);
const Feed = z.strictObject({ cable: z.string().max(40).optional().describe('Cable: ' + MM.CABLES.map(c => c.id).join(', ') + ', or a name of your own with custom true and z0, vf, k1 and k2.'),
  len: Num(0, 10000).optional().describe('Length in metres (0 or absent: no feed line).'), z0: Num(1, 1000).optional(), vf: Num(0.1, 1).optional(),
  k1: Num(0, 1000).optional().describe('Matched loss in dB/100 m = k1 sqrt(f) + k2 f, f in MHz.'), k2: Num(0, 1000).optional(), custom: z.boolean().optional(),
  pw: Num(0, 1e6).optional().describe('Transmit power in W, 0 to 1e6 (default 100 when absent; 0 is 0 W: nothing heats): the watts of system.shares and the heating of ferrite cores. Kept with or without a feed line.'), duty: z.number().gt(0).max(1).optional().describe('Duty cycle of the mode, 0 to 1 (default 1, key down).'),
  amb: Num(-50, 150).optional().describe('Air temperature around the cores, °C (default 50).') }).describe('Feed line from the radio and the transmit conditions.');
const Xfmr = z.strictObject({ topo: z.enum(MM.XFMR_TOPOS).describe('auto: a transformer with primary and secondary windings (Np, Ns); ruthroff or guanella: transmission-line windings (N turns of line z0).'),
  core: z.enum(Object.keys(MM.TOROIDS)), mix: z.enum(Object.keys(MM.FERRITE)), stack: z.number().int().min(1).max(20),
  Np: Num(0, 100).optional(), Ns: Num(0, 400).optional(), N: Num(0, 200).optional(), lleak: Num(0, 1e4).optional().describe('Leakage inductance, nH per turn squared.'),
  cs: Num(0, 1e4).optional().describe('Secondary capacitance, pF.'), ccomp: z.union([z.literal('auto'), Num(0, 1e5)]).optional().describe('Input compensation capacitor in pF, or auto.'),
  wire: Num(0.05, 10).optional().describe('Wire diameter, mm.'), z0: Num(1, 1000).optional(), vf: Num(0.1, 1).optional(),
  lineLoss: Num(0, 100).optional().describe('Matched loss of the winding line in dB per metre at 10 MHz, scaled with the square root of the frequency (default 0.05, which is 5 dB per 100 m).'), len: Num(0, 100).optional(),
  id: z.string().max(80).optional() }).describe('A real unun or balun with losses at the first source, in place of its ideal ratio. The page\'s presets: ' + MM.XFMR_PRESETS.map(x => x.id).join('; ') + '.');
const Tuner = z.strictObject({ type: z.enum(MM.TUNER_TYPES).describe('none: a radio of the model\'s reference impedance z0 (default 50 ohm) without a tuner (the mismatch is taken at the radio); ideal: a lossless match; L or T: a network with lossy parts.'),
  at: z.enum(['radio', 'antenna']).optional(), qL: Num(1, 1e9).optional(), qC: Num(1, 1e9).optional(), cmax: z.number().gt(0).max(1e6).optional().describe('Largest capacitor, pF.'),
  lmax: z.number().gt(0).max(1e4).optional().describe('Largest coil, µH.') }).describe('The tuner, or the radio without one. Absent: not modelled (no mismatch is taken).');
const Line = z.strictObject({ p1: Pos, p2: Pos, z0: Cell.optional(), vf: Cell.optional(), len: Cell.optional(), loss: Cell.optional(), lossF: Cell.optional(), rev: z.boolean().optional() });
const House = z.strictObject({ type: z.literal('house').optional(), x: Cell.optional(), y: Cell.optional(), len: Cell.optional(), wid: Cell.optional(), eave: Cell.optional(), ridge: Cell.optional(),
  rot: Cell.optional(), grid: Cell.optional(), rEarth: Cell.optional(), roof: z.enum(['metal', 'none']).optional(), gutters: z.enum(['metal', 'none']).optional(),
  pipes: z.union([z.literal(0), z.literal(2), z.literal(4)]).optional() });
const SegNum = z.union([z.number(), z.string().max(32)]).optional();
export const ModelSchema = z.strictObject({
  name: z.string().max(LIMITS.name).optional(),
  freq: Freq.describe('Design frequency in MHz (' + LIMITS.fMin + ' to ' + LIMITS.fMax + '); expressions with R use its wavelength.'),
  comment: z.string().max(LIMITS.comment).optional(),
  wires: z.array(Wire).min(1).max(LIMITS.wires),
  sources: z.array(Source).max(LIMITS.sources).optional(),
  loads: z.array(Load).max(LIMITS.loads).optional(),
  tls: z.array(Line).max(LIMITS.tls).optional(),
  objects: z.array(House).max(LIMITS.objects).optional(),
  seg: z.strictObject({ dm1: SegNum, dm2: SegNum, sc: SegNum, ec: SegNum }).optional(),
  ground: z.strictObject({ type: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional().describe('0 free space, 1 perfect ground, 2 real ground.'),
    height: Cell.optional(), eps: Cell.optional(), sigma: Cell.optional(), nf: z.enum(['sommerfeld', 'complex', 'perfect']).optional().describe('Real-ground method for the impedance.') }).optional(),
  material: z.number().int().min(0).max(MM.MATERIALS.length - 1).optional().describe('Wire material: ' + MM.MATERIALS.map((m, i) => i + ' ' + m.name).join(', ') + '.'),
  z0: Cell.optional().describe('Reference impedance for SWR, ohm.'),
  ins: z.strictObject({ t: Cell.optional(), er: Cell.optional(), tand: Cell.optional(), wires: z.string().max(LIMITS.insWires).optional() }).optional(),
  boom: z.strictObject({ d: Cell.optional(), mount: z.enum(['none', 'bonded', 'insulated']).optional(), axis: z.enum(['x', 'y', 'z']).optional() }).optional(),
  bands: z.array(Freq).max(LIMITS.bands).optional(),
  // the junction opt-in (topology.js); absent or 'legacy' is the rule every model had before
  feed: Feed.optional(), xfmr: Xfmr.optional(), tuner: Tuner.optional(),   // [system lane]
  junctions: z.enum(['legacy', 'explicit']).optional().describe('Where wires are joined. legacy (default): wherever two mesh nodes fall on one point, which for a wire end on the inside of another wire, or for wires that cross, depends on the segment count. explicit: at wire ends only, at every segmentation.')
}).describe('A Sommerwire model as the app edits it (the share-link model schema).');

export const EXAMPLE_NAMES = app.EXAMPLES.map(e => e.name);
export const DEFAULT_EXAMPLE_NAME = EXAMPLE_NAMES[app.DEFAULT_EXAMPLE];
const EXAMPLE_ALIASES = new Map([
  ['RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, inverted L, feed-end vertical', app.RFGURU_EFOC29_FEED_END_L.name],
  ['RF.Guru EFOC17 sloper', app.EFOC17_SLOPER.name],
  ['RF.Guru EFOC17 inverted L', app.EFOC17_INVERTED_L.name],
  ['RF.Guru EFOC sloper, 80/40 m, 4:1, centre stub', app.EFOC_CENTRE_STUB_SLOPER.name],
  ['RF.Guru TermiLoop approximation, 12 m high', app.TERMILOOP_APPROXIMATION_12M.name],
  ['RF.Guru TermiLoop approximation, 12 m high, feed-end termination', app.TERMILOOP_APPROXIMATION_12M_FEED_END.name],
  ['RF.Guru EFHW4020 flat top', app.EFHW4020_FLAT_TOP.name],
  ['RF.Guru EFHW20 flat top', app.EFHW20_FLAT_TOP.name]
]);
export const SourceShape = {
  model: ModelSchema.optional(),
  share_link: z.string().max(BUDGET.linkChars).optional().describe('A Sommerwire share link (https://…/#sw=1.…) or just its #sw= fragment.'),
  maa: z.string().max(BUDGET.maaBytes).optional().describe('The text of an MMANA-GAL .maa file.'),
  example: z.enum([...EXAMPLE_NAMES, ...EXAMPLE_ALIASES.keys()]).optional().describe('A built-in example by name. The app opens with "' + DEFAULT_EXAMPLE_NAME + '".')
};
export const FreqArg = z.number().min(LIMITS.fMin).max(LIMITS.fMax);
export const POLS = ['tot', 'h', 'v', 'hv', 'all'];

export class InputError extends Error {}
const fail = m => { throw new InputError(m); };

/* ---------- one source -> the app's editable model ---------- */
function fragmentOf(link) {
  const t = link.trim(), i = t.indexOf('#sw=');
  if (i < 0) fail('share_link holds no #sw= fragment.');
  if (i > 0 && !/^https?:\/\/[^\s#]+$/.test(t.slice(0, i))) fail('share_link must be a link (http or https) or a bare #sw= fragment.');
  return t.slice(i);
}
const shareFail = e => { if (e instanceof SWShare.ShareError || (e && e.constructor && e.constructor.name === 'ShareError')) fail(e.message); throw e; };

// -> { model, calcFreq, view, estimate, source }
export async function resolveSource(args) {
  const given = ['model', 'share_link', 'maa', 'example'].filter(k => args[k] !== undefined);
  if (given.length !== 1) fail('Give exactly one model source: model, share_link, maa or example' + (given.length ? ' (got ' + given.join(', ') + ').' : '.'));
  const kind = given[0];
  let snap;
  try {
    if (kind === 'share_link') {
      const s = await SWShare.decode(fragmentOf(args.share_link));
      snap = { model: s.model, calcFreq: s.calcFreq, view: s.view };
    } else if (kind === 'model') {
      if (Buffer.byteLength(JSON.stringify(args.model)) > BUDGET.modelBytes) fail('The model is larger than ' + BUDGET.modelBytes / 1024 + ' KiB as JSON.');
      // [feed-network lane] the share whitelist would drop a table left on another load type; here unknown data is refused, not dropped
      (args.model.loads || []).forEach((l, i) => { if ((l.type ?? 0) !== 3 && (l.zf !== undefined || l.plane !== undefined)) fail('Load ' + (i + 1) + ': zf and plane belong to load type 3 (a measured Z(f) table); this load has type ' + (l.type ?? 0) + '.'); });
      // [system lane] the same for a ferrite choke's fields, which belong to load type 4 (type 3 is the measured table)
      (args.model.loads || []).forEach((l, i) => { const k = MM.CHOKE_KEYS.filter(x => l[x] !== undefined); if ((l.type ?? 0) !== 4 && k.length) fail('Load ' + (i + 1) + ': ' + k.join(', ') + ' belong to load type 4 (a ferrite choke); this load has type ' + (l.type ?? 0) + (l.type === 3 ? ', a measured Z(f) table' : '') + '.'); });
      // the app always writes phase and magnitude on a source; absent here, they get the app's defaults (0°, 1 V)
      snap = { model: Object.assign({}, args.model, args.model.sources ? { sources: args.model.sources.map(s => Object.assign({ phase: 0, mag: 1 }, s)) } : {}) };
    } else if (kind === 'maa') {
      let m;
      try { m = app.modelFromMAA(args.maa); } catch (e) { fail('The .maa text could not be read: ' + (e.message || e)); }
      snap = { model: plain(m) };
    } else {
      const name = EXAMPLE_ALIASES.get(args.example) ?? args.example;
      const ex = app.EXAMPLES[EXAMPLE_NAMES.indexOf(name)];
      snap = { model: plain(app.buildExample(ex)), view: ex.pol ? { pol: ex.pol } : {} };
    }
    if (args.frequency !== undefined) snap.calcFreq = args.frequency;
    // the share bounds: whitelist, lengths, ranges, coordinates, segment and house-wire estimate at every frequency
    const s = SWShare.sanitize(snap);
    return { model: plain(s.model), calcFreq: s.calcFreq, view: plain(s.view), estimate: plain(s.estimate), source: kind };
  } catch (e) { return shareFail(e); }
}

/* ---------- validation beyond the share bounds: what the solver would refuse or ignore ---------- */
const POS_RE = /^\s*w\s*(\d+)\s*([bce])\s*$/i;
export function prepare(r) {
  const edit = app.normalize(plain(r.model));
  let num;
  try { num = plain(app.numericModel(edit)); } catch (e) { fail(e.message || String(e)); }
  const total = num.wires.length, user = edit.wires.length;
  const posOk = (p, what) => {
    const m = POS_RE.exec(String(p));
    if (!m) fail(what + ' "' + p + '" is not a wire position such as w1c.');
    if (+m[1] < 1 || +m[1] > total) fail(what + ' "' + p + '" names wire ' + m[1] + ', but the model has ' + total + ' wires.');
  };
  edit.sources.forEach((s, i) => posOk(s.pos, 'Source ' + (i + 1)));
  edit.loads.forEach((l, i) => posOk(l.pos, 'Load ' + (i + 1)));
  edit.tls.forEach((t, i) => { posOk(t.p1, 'Line ' + (i + 1) + ' end 1'); posOk(t.p2, 'Line ' + (i + 1) + ' end 2'); });
  if (!edit.sources.length) fail('The model has no source, so there is no feed impedance to solve for.');
  num.wires.forEach((w, i) => { if (!(Math.abs(w.r) > 0)) fail('Wire ' + (i + 1) + ' has no radius.'); });
  // every number the solver takes must be finite (the page's own fields always are; a link or argument may not be)
  // (num is a JSON copy: a NaN or Infinity there has become null)
  const finite = (o, what) => Object.keys(o).forEach(k => { if (o[k] === null || (typeof o[k] === 'number' && !Number.isFinite(o[k]))) fail(what + ' ' + k + ' is not a finite number.'); });
  num.sources.forEach((x, i) => finite(x, 'Source ' + (i + 1)));
  num.loads.forEach((x, i) => finite(x, 'Load ' + (i + 1)));
  num.tls.forEach((x, i) => finite(x, 'Line ' + (i + 1)));
  finite(num.ground, 'Ground'); finite(num.seg, 'Segmentation');
  if (num.ins) finite(num.ins, 'Insulation');
  if (num.boom) finite(num.boom, 'Boom');
  // [system lane] the ferrite chokes and the radio side as the engine checks them, before any work (validate_model too)
  try {
    num.loads.forEach((l, i) => { if (l.type === 4) MM.checkChoke(l, 'Load ' + (i + 1) + ' (' + l.pos + ')'); });
    MM.checkSystem(num);
  } catch (e) { fail(e.message || String(e)); }
  // buried wires: the engine refuses them; say so before any work
  if (num.ground.type > 0) {
    const h = num.ground.height, b = num.wires.findIndex(w => w.z1 + h <= -1e-4 || w.z2 + h <= -1e-4);
    if (b >= 0) fail('Wire ' + (b + 1) + ' extends below ground after the height offset. Buried wires and wires crossing the ground plane are not supported.');
  }
  const freqs = [r.calcFreq].concat(edit.bands.filter(f => Math.abs(f - r.calcFreq) > 1e-9));
  const uniq = freqs.filter((f, i) => freqs.findIndex(g => Math.abs(g - f) < 1e-9) === i);
  return { edit, num, freqs: uniq, userWires: user, houseWires: total - user, uncovered: uncovered(num, uniq) };
}

// [feed-network lane] Frequencies a measured Z(f) table (load type 3) does not cover, in the solver's own words: the
// solver refuses them, because measured data is never extrapolated. -> [{ f, error }], the first load that refuses each.
function uncovered(num, freqs) {
  const out = [];
  freqs.forEach(f => {
    for (let i = 0; i < num.loads.length; i++) {
      if (num.loads[i].type !== 3) continue;
      try { MM.measuredZ(num.loads[i], f, i); } catch (e) { out.push({ f, error: e.message || String(e) }); break; }
    }
  });
  return out;
}
// what the solver would say for frequency f of a prepared model, or null when its measured tables cover it
export const refusal = (p, f) => { const u = p.uncovered.find(x => Math.abs(x.f - f) < 1e-9); return u ? u.error : null; };
// a tool that solves or checks at the calculation frequency stops here when a measured table does not reach it
export function requireCovered(p, f) { const e = refusal(p, f); if (e) fail(e); }

// The page's geometry box on the same numeric model.
export function geometry(p, f) { return plain(app.geometryOf(p.num, f, p.userWires)); }

/* ---------- junction report (topology.js) ----------
 * The electrical graph of the mesh the solver uses at frequency f: junctions with the number of conductors on each,
 * open ends, warnings (a near miss, a joint made by the mesh alone, a graph that changes over freqs) and advisories
 * (open, and taken as intended), with the signature of the graph at every frequency. Read only: nothing is joined.
 * Bounded: one mesh per frequency plus the module's own allowance for fitting an over-size model; the lists hold the
 * user's wires only, at most TOPO_LIST entries each, with the totals in counts. */
const TOPO_LIST = 60;
const TOPO_NOTES = ['Junctions and open ends are read from the mesh the solver uses at the calculation frequency; nothing is joined, moved or split.',
  'degree: the conductors that meet on a junction (a wire that passes through counts twice). kind: ends = wire ends; mesh = made by a mesh node inside a wire, which depends on the segmentation; centre = on the centre node of a wire with a source or load at its centre, present at every segmentation; ground = a contact with the ground.',
  'Warnings are probable slips or joints that depend on the mesh; advisories are open and taken as intended. Equal signatures mean the same electrical graph: compare results of two meshes or frequencies only when they are equal.'];
export function topology(p, f, freqs, hosted) {
  let t;
  // an addition to the tool output: if the report cannot be made, say so in its place and leave the rest as it is
  // (the hosted server gives no internal error text, as for a frequency that could not be solved)
  try { t = plain(SWTopology.analyze(p.num, f, { userWires: p.userWires, freqs })); }
  catch (e) { return { unavailable: 'The junction report could not be made for this model' + (hosted ? '.' : ': ' + ((e && e.message) || String(e))) }; }
  const own = list => list.filter(x => !x.house), cut = list => list.slice(0, TOPO_LIST);
  const junctions = own(t.junctions), open = own(t.openEnds), c = t.counts;
  const counts = { junctions: c.junctions - c.houseJunctions, open_ends: c.openEnds - c.houseOpenEnds, warnings: c.warnings, advisories: c.advisories, house_junctions: c.houseJunctions, house_open_ends: c.houseOpenEnds };
  const notes = TOPO_NOTES.slice();
  if (t.mode === 'legacy' && t.warnings.some(x => /^mesh-|^frequency-/.test(x.code))) notes.push('To join wires at wire ends only, at every segmentation, set "junctions": "explicit" in the model (and split a wire where another one should join it).');
  if (t.approximate) notes.push(SWTopology.APPROXIMATE);
  return { rule: t.mode, frequency: t.f, signature: t.signature, stable: t.stable, signatures: t.frequencies, counts,
    junctions: cut(junctions), open_ends: cut(open), warnings: cut(t.warnings), advisories: cut(t.advisories),
    truncated: counts.junctions > TOPO_LIST || counts.open_ends > TOPO_LIST || c.warnings > TOPO_LIST || c.advisories > TOPO_LIST,
    approximate: t.approximate, notes };
}

// the mesh the solver would build at each frequency (cheap: bounded by the share estimate), no matrix
export function meshCheck(num, freqs) {
  return freqs.map(f => {
    const mesh = MM.buildMesh(num, f);
    return { f, segments: mesh.segs.length, unknowns: mesh.bases.length, warnings: mesh.warnings.slice(),
      fits: mesh.bases.length <= MAX_UNKNOWNS };
  });
}

/* ---------- labels: what the figures are, and what they assume ---------- */
export const SIMULATION_NOTICE = 'Simulation, not measurement: figures from Sommerwire\'s thin-wire method-of-moments model (MININEC style, Sommerfeld/complex-image/perfect-mirror ground as chosen) for the model as given. Real antennas differ with construction, surroundings, feed line and soil; verify with measurement before relying on them.';
export function assumptions(edit, num) {
  const g = num.ground, out = [];
  out.push(g.type === 0 ? 'Free space: no ground.' : g.type === 1 ? 'Perfect ground (lossless mirror) at height offset ' + g.height + ' m.'
    : 'Real ground: relative permittivity ' + g.eps + ', conductivity ' + g.sigma + ' S/m, height offset ' + g.height + ' m; impedance method ' + g.nf + ' (homogeneous soil assumed).');
  out.push('Wire material: ' + MM.MATERIALS[num.material].name + '.');
  out.push('Feed impedance and SWR are those of the first source, against ' + num.z0 + ' ohm.');
  num.sources.forEach((s, i) => { if (s.ratio !== 1) out.push('Source ' + (i + 1) + ' (' + s.pos + ') has an ideal lossless ' + s.ratio + ':1 impedance transformer (Balun ' + s.ratio + '): its own loss, bandwidth and stray coupling are not modelled.'); });
  // [feed-network lane] measured loads are named one by one for what they are; the others keep their line
  const lumped = num.loads.filter(l => l.type !== 3 && l.type !== 4).length;
  if (lumped) out.push(lumped + ' lumped load(s) as entered (ideal components with the stated Q).');
  num.loads.forEach((l, i) => {
    if (l.type !== 3) return;
    const n = l.zf.length, plane = edit.loads[i] && edit.loads[i].plane;
    out.push('Load ' + (i + 1) + ' (' + l.pos + ') is a measured Z(f) table as given: ' + n + (n === 1 ? ' row, ' + l.zf[0][0] + ' MHz only' : ' rows, ' + l.zf[0][0] + ' to ' + l.zf[n - 1][0] + ' MHz') +
      (plane ? ', reference plane as described: "' + plane + '"' : ', no reference plane was described') +
      '. The data and how it was measured are not verified here. R and X are interpolated linearly between rows and nothing is extrapolated outside them. It is a one-port series impedance in that gap: not a transformer and not a mixed-mode choke (no differential-mode loss, no mode conversion).');
  });
  // [system lane] ferrite chokes and the radio side: upstream's models, with what they are and are not
  num.loads.forEach((l, i) => { if (l.type === 4) out.push('Load ' + (i + 1) + ' (' + l.pos + ') is a ferrite choke: ' + l.N + ' turns on ' + (l.stack > 1 ? l.stack + ' stacked ' : 'one ') + l.core + ' core' + (l.stack > 1 ? 's' : '') + ' of Fair-Rite ' + l.mix + ' material with ' + l.Cs + ' pF across it, as a series impedance in that gap from the small-signal Fair-Rite permeability (the tables stop at 120 MHz). It is a one-port impedance: the current through the core is that of the wire.'); });
  if (num.xfmr) out.push('A real unun or balun (' + (num.xfmr.id || num.xfmr.topo) + ') with core, winding and line loss replaces the ideal ratio of the first source: the feed impedance and SWR are at its input, the coax side.' + (num.sources.length > 1 ? ' It is left out: the model has several sources.' : ''));
  if (num.tuner) out.push(num.tuner.type === 'none' ? 'A ' + num.z0 + ' ohm radio without a tuner: what it reflects is taken once, at the radio.' : (num.tuner.type === 'ideal' ? 'An ideal (lossless) tuner' : 'An ' + num.tuner.type + '-network tuner with coil Q ' + num.tuner.qL + ' and capacitor Q ' + num.tuner.qC) + ' at the ' + (num.tuner.at === 'antenna' ? 'antenna' : 'radio') + '; a tuner that cannot match is left out of circuit and the mismatch is taken at the radio.');
  if (num.feed && +num.feed.len > 0) out.push('Feed line: ' + num.feed.len + ' m of ' + num.feed.cable + ' (matched loss from a fit to published tables; its differential mode only: current on the outside of a shield is a wire of the model when drawn).');
  if (num.tls.length) out.push(num.tls.length + ' transmission line(s) as ideal network elements: they do not radiate and their outside (shield) current is not modelled.');
  if (num.ins) out.push('Insulation ' + num.ins.t + ' mm, er ' + num.ins.er + ' (thin-sheath approximation).');
  if (num.boom) out.push('Boom correction (' + num.boom.mount + ', ' + num.boom.d + ' mm): DL6WU/G3SEK curve fit; the boom itself is not modelled.');
  if (edit.objects.length) out.push(edit.objects.length + ' house(s) as wire grids (metal roof, gutters, downpipes as entered).');
  out.push('Segmentation dm1 ' + num.seg.dm1 + ', dm2 ' + num.seg.dm2 + ', sc ' + num.seg.sc + ', ec ' + num.seg.ec + '.');
  if (num.junctions === 'explicit') out.push('Junctions at wire ends only ("junctions": "explicit"): a wire end on the inside of another wire, and wires that cross, are not connected, at any segmentation.');
  out.push('The model comment, when present, is the model author\'s description; it is shown as given and not checked.');
  return out;
}
// the flags that make figures approximate, from one result payload
export function flags(r) {
  const s = r.sum || {};
  return {
    perfect_mirror_fallback: !!r.approx,
    gain_capped_db: r.capDb > 0 ? r.capDb : 0,
    earthed_wires: (r.earthed || []).map(w => 'w' + (w + 1)),
    negative_resistance: r.R < 0,
    non_finite_result: ![r.R, r.X, r.gain].every(Number.isFinite),
    coarse_sky_grid: !!s.coarse, over_unity: !!s.overUnity,
    uncertain: !!(r.approx || s.uncertain || r.R < 0 || ![r.R, r.X, r.gain].every(Number.isFinite)),
    warnings: (r.warnings || []).length
  };
}

/* ---------- share link ---------- */
export async function shareLink(r, pol) {
  const view = pol ? { pol } : r.view;
  let hash;
  try { hash = await SWShare.encode({ model: r.model, calcFreq: r.calcFreq, view }); } catch (e) { shareFail(e); }
  const url = SHARE_BASE + hash;
  if (url.length > LIMITS.link) fail('This model needs a link of ' + url.length + ' characters, more than the ' + LIMITS.link + ' a link can safely carry. Use export_maa instead.');
  return { url, fragment: hash, length: url.length, calc_frequency: r.calcFreq, view,
    notes: ['The link carries the editable model, the calculation frequency and the pattern view; never results. Opening it solves the model again in the browser.',
      'Anyone with the link can read the model (it is in the URL fragment, which browsers do not send to the server).'] };
}

/* ---------- .maa export with a format-loss report ---------- */
const isPlainNumber = v => typeof v === 'number' || (typeof v === 'string' && /^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$/.test(v));
function diffNumeric(a, b, at, out, lim = 40) {
  if (out.length >= lim) return;
  if (typeof a === 'number' && typeof b === 'number') {
    if (!(a === b || (Number.isNaN(a) && Number.isNaN(b)) || Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a)))) out.push(at + ': ' + a + ' -> ' + b);
    return;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) { out.push(at + ': ' + (Array.isArray(a) ? a.length : typeof a) + ' entries -> ' + (Array.isArray(b) ? b.length : typeof b)); return; }
    a.forEach((x, i) => diffNumeric(x, b[i], at + '[' + i + ']', out, lim)); return;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    new Set(Object.keys(a).concat(Object.keys(b))).forEach(k => { if (k !== 'name') diffNumeric(a[k], b[k], at ? at + '.' + k : k, out, lim); });
    return;
  }
  if (a !== b) out.push(at + ': ' + JSON.stringify(a) + ' -> ' + JSON.stringify(b));
}
export function exportMaa(r) {
  const { edit, num } = prepare(r);
  // [real ground] the page's .maa format layer (index.html maaFormat): over real ground, a soil or method other than
  // average ground with Sommerfeld travels in upstream's GND comment line; a real ground no .maa file can hold (εr not
  // above 0 or not finite, a conductivity below 0 or too large to write in mS/m) is refused before anything is written,
  // as Save .maa refuses it
  let gnd;
  try { gnd = app.maaFormat.groundLine(edit); } catch (e) { fail('The .maa file could not be written: ' + (e.message || e)); }
  const f = plain(app.maaFile(edit));
  const loss = [];
  if (gnd) loss.push('The soil and the real-ground method travel as a "' + gnd + '" comment line (εr, conductivity in mS/m, method): Sommerwire reads it back, MMANA-GAL ignores it.');
  // [real ground] comment text that would read as that line (kept from before Sommerwire read it, as in an older link) is left out
  const staleGnd = plain(app.maaFormat.staleLines(edit.comment));
  if (staleGnd.length) loss.push('The comment holds ' + (staleGnd.length === 1 ? 'a line' : staleGnd.length + ' lines') + ' that would read as the soil line (' + staleGnd.map(l => '"' + l.trim().slice(0, 80) + '"').join(', ') + '): the file leaves ' + (staleGnd.length === 1 ? 'it' : 'them') + ' out, so it holds the model\'s own soil and method.');
  // not in the .maa format at all
  if (edit.bands.length) loss.push('Band list (' + edit.bands.join(', ') + ' MHz) is not stored.');
  if (Math.abs(r.calcFreq - +edit.freq) > 1e-9) loss.push('Calculation frequency ' + r.calcFreq + ' MHz is not stored; the file opens at its design frequency ' + (+edit.freq) + ' MHz.');
  if (r.view && r.view.pol) loss.push('Pattern view "' + r.view.pol + '" is not stored.');
  // expressions are written as their values
  const exprCells = [];
  edit.wires.forEach((w, i) => ['x1', 'y1', 'z1', 'x2', 'y2', 'z2', 'r', 'seg'].forEach(k => { if (!isPlainNumber(w[k])) exprCells.push('w' + (i + 1) + '.' + k + ' = ' + w[k]); }));
  if (exprCells.length) loss.push('Expressions are written as numbers at ' + (+edit.freq) + ' MHz: ' + exprCells.slice(0, 12).join(', ') + (exprCells.length > 12 ? ' …' : '') + '.');
  // [feed-network lane] MMANA has no frequency-dependent load: say what it gets instead of each measured table
  const ohms = (R, X) => R + (X < 0 ? ' − j' : ' + j') + Math.abs(X) + ' ohm';
  num.loads.forEach((l, i) => {
    if (l.type !== 3) return;
    const fd = +edit.freq, n = l.zf.length, inside = fd >= l.zf[0][0] && fd <= l.zf[n - 1][0], end = l.zf[fd < l.zf[0][0] ? 0 : n - 1];
    const z = (inside ? MM.measuredZ(l, fd, i) : [end[1], end[2]]).map(v => +v.toPrecision(9));
    loss.push('Load ' + (i + 1) + ' (' + l.pos + '): MMANA-GAL has no measured Z(f) table. The file gives it a fixed ' + ohms(z[0], z[1]) + ', ' +
      (inside ? 'the table\'s value at the design frequency ' + fd + ' MHz' : 'the table\'s nearest row (' + end[0] + ' MHz), because the design frequency ' + fd + ' MHz is outside the table') +
      ', which is right at that one frequency only. The table and its reference-plane text travel in "Sommerwire ZF" comment lines: Sommerwire reads them back, MMANA-GAL ignores them.');
  });
  if (num.material > 3) loss.push('MMANA-GAL reads material ' + MM.MATERIALS[num.material].name + ' as its nearest own material; a "Sommerwire MAT" comment line keeps it for Sommerwire.');
  if (edit.objects.length || num.tls.length || num.ins || num.boom || num.sources.some(s => s.ratio !== 1) || num.loads.some(l => l.Qc || l.Cp))
    loss.push('Transformer ratios, trap extras, lines, insulation, boom and houses travel as "Sommerwire …" comment lines: Sommerwire reads them back, MMANA-GAL ignores them.');
  // [system lane] MMANA has no ferrite choke and no radio side: what it gets instead
  num.loads.forEach((l, i) => { if (l.type === 4) { const z = MM.chokeZ(l, +edit.freq * 1e6).map(v => +v.toFixed(3)); loss.push('Load ' + (i + 1) + ' (' + l.pos + '): MMANA-GAL has no ferrite choke. The file gives it a fixed ' + ohms(z[0], z[1]) + ', the choke\'s impedance at the design frequency ' + (+edit.freq) + ' MHz only. The choke travels in a "Sommerwire CHOKE" comment line: Sommerwire reads it back, MMANA-GAL ignores it.'); } });
  if (num.feed || num.xfmr || num.tuner) loss.push('The feed line, unun or balun, tuner and transmit conditions travel as "Sommerwire FEED", "XFMR", "TUNER" and "DUTY" comment lines: Sommerwire reads them back, MMANA-GAL ignores them.');
  if (num.junctions === 'explicit') loss.push('The junction rule "explicit" (wires joined at wire ends only) travels as a "Sommerwire JUNCTIONS" comment line: Sommerwire reads it back, MMANA-GAL ignores it.');
  // what actually changes when the file is opened again: numeric solver input before and after
  let changed = [];
  try {
    const back = app.normalize(plain(app.modelFromMAA(f.text)));
    // [real ground] the soil and the method are compared as the file gives them back; they are used, and written, over
    // real ground only, so free space and perfect ground compare the ground type and height
    const soil = g => (g.type === 2 ? g : { type: g.type, height: g.height });
    // [feed-network lane] the L, C, R and X cells of a measured load are not used by the solver and are not stored
    // [system lane] the transmit conditions as the account uses them: an unset duty, air temperature or power is its default
    // (key down, 50 °C, 100 W), so a default written out is no change; any other value is compared as it is
    const cond = fd => (fd ? Object.assign({ duty: 1, amb: 50, pw: 100 }, fd) : fd);
    const used = m => Object.assign({}, m, { ground: soil(m.ground), loads: m.loads.map(l => (l.type === 3 ? { pos: l.pos, type: 3, zf: l.zf } : l)) }, m.feed ? { feed: cond(m.feed) } : {});
    diffNumeric(used(num), used(plain(app.numericModel(back))), '', changed);
  } catch (e) { changed = null; loss.push('The exported file does not reopen in Sommerwire: ' + (e.message || e)); }   // the reader's own words
  if (changed && changed.length) loss.push('Reopening the file changes the solver input: ' + changed.join('; ') + (changed.length >= 40 ? ' …' : '') + '.');
  return { file_name: f.name, maa: f.text, bytes: Buffer.byteLength(f.text), format_loss: loss, lossless: !loss.length,
    notes: ['The text is returned only; nothing is written to disk.'] };
}

/* ---------- JSON out: no Infinity or NaN surprises ---------- */
export const jsonSafe = v => JSON.parse(JSON.stringify(v, (k, x) => (typeof x === 'number' && !Number.isFinite(x) ? (Number.isNaN(x) ? null : x > 0 ? 'Infinity' : '-Infinity') : x)));
