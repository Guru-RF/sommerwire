/* Sommerwire — by ON9PK Koen Van den Heuvel. Upstream material: Unlicense. Original RF.Guru fork contributions: Apache-2.0. See repository LICENSE for scope and earlier grants. */
/* Field-validation workflow: capture files for calibrated measurements, the registered holdouts, and the comparison
 * of a model with a capture at the capture's own reference plane. See README.md in this directory.
 *
 *   node validation/field/fieldwork.js check <capture.json>...                     # is the capture complete, and are its files the ones it names?
 *   node validation/field/fieldwork.js compare <capture.json> [--freeze <file>] [--points N]
 *   node validation/field/fieldwork.js lock                                        # the holdouts against holdouts/LOCK.json
 *   node validation/field/fieldwork.js hash <file>...                              # sha256 of files, for a capture's "sha256" fields
 *   node --test validation/field/                                                  # the tool's own tests
 *
 * No measurement exists in this repository: it holds templates and holdout registrations only. The tool makes no
 * measurement and repairs none. It reads what a capture names, refuses a capture that is incomplete or contradicts
 * itself, and compares complex quantities: the reflection coefficient at the declared reference plane, and the complex
 * ratio of branch currents. SWR is not compared. A capture labelled "synthetic-self-test" (computed data that drive
 * the tool's own tests) is never reported as evidence. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const ROOT = path.join(__dirname, '..', '..');
['engine.js', 'structgen.js', 'hexgen.js', 'efhwgen.js', 'share.js', 'feednet.js'].forEach(f => require(path.join(ROOT, f)));
const { MM, SWShare, SWFeed } = globalThis;
const C = SWFeed.net.C;

class FieldError extends Error {
  constructor(problems) { const list = [].concat(problems); super(list.join('\n')); this.name = 'FieldError'; this.problems = list; }
}
const fail = p => { throw new FieldError(p); };
const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');
const short = h => String(h).slice(0, 12) + '…';
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const num = v => typeof v === 'number' && Number.isFinite(v);
const sig = (x, n) => +x.toPrecision(n);

const ANTENNAS = ['termiloop', 'dx-commander'];
const KINDS = ['vna-s11', 'branch-current'];
const ORIGINS = ['instrument', 'synthetic-self-test'];
const TRANSFORMERS = ['none', 'ideal-ratio-in-model', 'in-fixture'];
// the fields a capture answers in words; a field that does not apply says so and why
const TEXT = {
  installation: ['site', 'date', 'operator', 'geometry', 'feedline', 'choke', 'termination', 'transformer', 'ground', 'surroundings', 'weather'],
  instrument: ['make', 'model', 'serial', 'firmware', 'settings'],
  calibration: ['method', 'kit', 'standards', 'date', 'verification'],
  probe: ['type', 'make', 'model', 'serial', 'transfer_calibration', 'insertion_impedance', 'balance_check']
};
const DATES = ['installation.date', 'calibration.date'];
// the separate contributions to the measurement uncertainty, each a standard uncertainty (k = 1)
const COMPONENTS = { 'vna-s11': ['calibration', 'connector_repeatability', 'installation_repeatability', 'noise_and_drift'], 'branch-current': ['probe_transfer', 'probe_insertion', 'positioning', 'repeatability'] };
const FIELDS = { common: ['format', 'version', 'id', 'status', 'origin', 'antenna', 'kind', 'role', 'holdout_case', 'guide', 'model', 'installation', 'instrument', 'calibration', 'uncertainty', 'raw'],
  'vna-s11': ['reference_plane'], 'branch-current': ['probe', 'reference', 'branches', 'reduced'] };
const MIN_REPEATS = 3;
const TABLE_HEAD = 'MHz,branch,repeat,ratio,phase_deg';
const NO_VALUES = ': a template carries no values. Copy the template, set "status": "measured" in the copy and fill the copy in.';

/* ---------- the app's model, as the page gives it to the solver ---------- */
let appCtx = null;
function app() {
  if (appCtx) return appCtx;
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const section = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i + a.length); if (i < 0 || j < 0) throw new Error('index.html no longer has the section "' + a + '"; validation/field/fieldwork.js needs updating.'); return html.slice(i, j); };
  // the sandbox of tests/: the page's examples, normalize() and numericModel(), nothing of the DOM
  appCtx = vm.createContext({ MM, WMStruct: globalThis.WMStruct, hexbeamFromTable: globalThis.hexbeamFromTable, rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL, rfGuruEfoc29: globalThis.rfGuruEfoc29,
    clone: o => JSON.parse(JSON.stringify(o)), $: () => ({ appendChild() {} }), document: { createElement: () => ({}) } });
  vm.runInContext(section('const NF_MODES', '/* ---------------- worker') + section('// G3TXQ dimension table', "$('#exampleSel').onchange"), appCtx);
  return appCtx;
}
// the solver input of an edit model (share-link schema): the page's own normalize() and numericModel()
function numeric(model) {
  const ctx = app();
  ctx.__m = JSON.parse(JSON.stringify(model));
  return JSON.parse(JSON.stringify(vm.runInContext('S.model = normalize(__m); numericModel()', ctx)));
}
// the model a capture names: a text file holding one Sommerwire share link
async function readModel(file) {
  const text = fs.readFileSync(file, 'utf8').trim(), i = text.indexOf(SWShare.PREFIX);
  if (i < 0) fail('model.share (' + path.basename(file) + '): the file holds no Sommerwire share link (…#sw=…).');
  try { return (await SWShare.decode(text.slice(i))).model; } catch (e) { return fail('model.share (' + path.basename(file) + '): ' + ((e && e.message) || e)); }
}

/* ---------- holdouts and their lock ---------- */
const HOLDOUT_DIR = path.join(__dirname, 'holdouts');
// content counts, layout does not: the hash is of the JSON text written without spaces, keys in the file's order
const lockHash = obj => sha256(JSON.stringify(obj));
function loadHoldouts() {
  const out = {};
  for (const f of fs.readdirSync(HOLDOUT_DIR).filter(x => x.endsWith('.holdout.json')).sort()) {
    const h = JSON.parse(fs.readFileSync(path.join(HOLDOUT_DIR, f), 'utf8'));
    if (h.format !== 'sommerwire-field-holdout' || h.version !== 1 || !ANTENNAS.includes(h.antenna) || !Array.isArray(h.cases)) fail('holdouts/' + f + ': not a holdout registration (format "sommerwire-field-holdout", version 1).');
    if (f !== h.antenna + '.holdout.json') fail('holdouts/' + f + ': the file name must be ' + h.antenna + '.holdout.json.');
    out[h.antenna] = h;
  }
  return out;
}
// the registered text of every holdout against the lock (default: holdouts/LOCK.json). -> { file: hash }
function checkLock(lock) {
  if (!lock) lock = JSON.parse(fs.readFileSync(path.join(HOLDOUT_DIR, 'LOCK.json'), 'utf8'));
  const now = {}, bad = [];
  for (const f of fs.readdirSync(HOLDOUT_DIR).filter(x => x.endsWith('.holdout.json')).sort()) now[f] = lockHash(JSON.parse(fs.readFileSync(path.join(HOLDOUT_DIR, f), 'utf8')));
  for (const f of Object.keys(now)) {
    if (!(lock.files && f in lock.files)) bad.push('holdouts/' + f + ' is not in the lock. A holdout is registered together with its hash in holdouts/LOCK.json.');
    else if (lock.files[f] !== now[f]) bad.push('holdouts/' + f + ' was changed after it was registered (' + short(lock.files[f]) + ' locked, ' + short(now[f]) + ' now). A registration is never edited: openings are recorded in holdouts/OPENED.json, and a different holdout is a new registration with its own lock entry.');
  }
  for (const f of Object.keys((lock && lock.files) || {})) if (!(f in now)) bad.push('holdouts/' + f + ' is in the lock but missing.');
  if (bad.length) fail(bad);
  return now;
}
// The record of openings (holdouts/OPENED.json): which case was judged, when, with which capture and which frozen model.
// A registration itself never changes; a case with an opening is fit data for every later model.
// The tool reads it and never writes it: an entry is added by hand, in the same change as the capture it names.
function checkOpenings(o) {
  const hs = loadHoldouts();
  if (!isObj(o) || o.format !== 'sommerwire-field-holdout-openings' || o.version !== 1 || !Array.isArray(o.openings)) fail('holdouts/OPENED.json: not a record of openings (format "sommerwire-field-holdout-openings", version 1, a list "openings").');
  o.openings.forEach((x, i) => {
    const who = 'holdouts/OPENED.json: openings[' + i + ']';
    if (!isObj(x) || !Object.hasOwn(hs, x.antenna) || !hs[x.antenna].cases.some(k => k.id === x.case)) fail(who + ' must name a registered antenna and case.');
    if (typeof x.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x.date) || typeof x.capture !== 'string' || !x.capture || typeof x.model_sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(x.model_sha256)) fail(who + ' must give date (YYYY-MM-DD), capture (its id) and model_sha256.');
    const first = o.openings.findIndex(y => isObj(y) && y.antenna === x.antenna && y.case === x.case);
    if (first !== i) fail(who + ': case ' + x.case + ' of ' + x.antenna + ' is already on record (openings[' + first + ']). A case is opened once.');
  });
  return o.openings;
}
const loadOpenings = () => checkOpenings(JSON.parse(fs.readFileSync(path.join(HOLDOUT_DIR, 'OPENED.json'), 'utf8')));
// the id of the frequency case that holds f MHz back, or null
function heldOut(h, f) {
  for (const c of h.cases) if (c.kind === 'frequency' && (c.bands_mhz || []).some(b => f >= b[0] && f <= b[1])) return c.id;
  return null;
}

/* ---------- captures ---------- */
const isEvidence = c => !!c && c.status === 'measured' && c.origin === 'instrument';

// a file a capture names: a plain name beside the capture, present, with the recorded sha256. -> its bytes, or null (problem pushed)
function fileRef(P, dir, label, file, hash, missing) {
  if (typeof file !== 'string' || !file.trim()) { P.push(missing); return null; }
  if (!/^[A-Za-z0-9][A-Za-z0-9._ -]*$/.test(file) || file.includes('..')) { P.push(label + ': file must be the name of a file beside the capture (no folders).'); return null; }
  const full = path.join(dir, file);
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) { P.push(label + ' (' + file + '): the file is missing.'); return null; }
  const data = fs.readFileSync(full), now = sha256(data);
  if (typeof hash !== 'string' || !hash) { P.push(label + ' (' + file + '): sha256 is missing; this file\'s is ' + now + '.'); return null; }
  if (hash !== now) { P.push(label + ' (' + file + '): the file is not the one the capture names (sha256 ' + short(now) + ' now, ' + short(hash) + ' recorded).'); return null; }
  return data;
}
const gammaOf = (z, z0) => C.div(C.sub(z, [z0, 0]), C.add(z, [z0, 0]));
const zOfGamma = (g, z0) => C.scale(C.div(C.add([1, 0], g), C.sub([1, 0], g)), z0);
const deg = c => Math.atan2(c[1], c[0]) * 180 / Math.PI;
const wrap = d => { d = ((d + 180) % 360 + 360) % 360 - 180; return d === -180 ? 180 : d; };

// the repeat sweeps of a VNA capture: one frequency list, the reference resistance, each repeat's Γ and their mean
function readSweeps(P, c, dir) {
  const raw = Array.isArray(c.raw) ? c.raw : [], sweeps = [];
  if (raw.length < MIN_REPEATS) P.push('raw: at least ' + MIN_REPEATS + ' repeat sweeps are needed, each after the connection was made again; ' + raw.length + ' given.');
  raw.forEach((r, i) => {
    const label = 'raw[' + i + ']';
    if (!isObj(r)) { P.push(label + ': must be { file, sha256, repeat, note }.'); return; }
    if (!(Number.isInteger(r.repeat) && r.repeat >= 1)) P.push(label + ': repeat must be a whole number, 1 or more.');
    const data = fileRef(P, dir, label, r.file, r.sha256, label + ': file is missing (the sweep as the instrument saved it, Touchstone .s1p).');
    if (!data) return;
    let got;
    try {
      got = SWFeed.fromText(data.toString('utf8'));
      if (got.report.kind !== 'touchstone') throw new Error('it is a plain table; the sweep is needed as the instrument saved it.');
    } catch (e) { P.push(label + ' (' + r.file + '): not a Touchstone one-port sweep of complex data: ' + ((e && e.message) || e)); return; }
    const z0 = got.report.z0, s = { file: r.file, z0, f: got.zf.map(p => p[0]), g: got.zf.map(p => gammaOf([p[1], p[2]], z0)), decimated: got.report.decimated };
    const a = sweeps[0];
    if (a && (a.f.length !== s.f.length || a.f.some((f, k) => f !== s.f[k]) || a.z0 !== s.z0)) {
      P.push(label + ' (' + r.file + '): the repeat sweeps must share one frequency list and reference resistance (' + s.f.length + ' rows from ' + s.f[0] + ' to ' + s.f[s.f.length - 1] + ' MHz against ' + s.z0 + ' ohm here, ' +
        a.f.length + ' rows from ' + a.f[0] + ' to ' + a.f[a.f.length - 1] + ' MHz against ' + a.z0 + ' ohm in ' + a.file + ').');
      return;
    }
    sweeps.push(s);
  });
  if (!sweeps.length) return null;
  const n = sweeps.length, mean = sweeps[0].f.map((_, k) => C.scale(sweeps.reduce((s, w) => C.add(s, w.g[k]), [0, 0]), 1 / n));
  let spread = 0, at = null;
  mean.forEach((m, k) => sweeps.forEach(w => { const d = C.abs(C.sub(w.g[k], m)); if (d > spread) { spread = d; at = sweeps[0].f[k]; } }));
  return { z0: sweeps[0].z0, f: sweeps[0].f, mean, repeats: n, spread, at, decimated: sweeps[0].decimated };
}

// the reduced table of a branch-current capture -> [{ f, branch, ratio, phase }] means over the repeats, in the capture's branch order
function readTable(P, c, dir) {
  const red = isObj(c.reduced) ? c.reduced : {}, branches = Array.isArray(c.branches) ? c.branches.filter(isObj) : [], U = isObj(c.uncertainty) ? c.uncertainty : {};
  const data = fileRef(P, dir, 'reduced', red.file, red.sha256, 'reduced.file: the reduced table is missing (' + TABLE_HEAD + ').');
  if (!data) return null;
  const who = 'reduced (' + red.file + ')', lines = data.toString('utf8').split(/\r?\n/), withPhase = U.phase_deg !== null && U.phase_deg !== undefined;
  if (lines[0].trim() !== TABLE_HEAD) { P.push(who + ': the first line must be ' + TABLE_HEAD + '.'); return null; }
  const groups = new Map(), before = P.length;
  lines.forEach((line, i) => {
    if (!i || !line.trim()) return;
    const v = line.split(',').map(x => x.trim()), bad = m => P.push(who + ' line ' + (i + 1) + ': ' + m);
    if (v.length !== 5) return bad('must have five fields: ' + TABLE_HEAD + '.');
    const f = +v[0], rep = +v[2], ratio = v[3] === '' ? NaN : +v[3], phase = v[4] === '' ? null : +v[4];
    if (!(v[0] !== '' && Number.isFinite(f) && f > 0)) return bad('MHz must be a number above 0.');
    if (!branches.some(b => b.id === v[1])) return bad('"' + v[1] + '" is not a branch of this capture.');
    if (v[1] === c.reference) return bad('"' + v[1] + '" is the reference branch; its ratio to itself is not data.');
    if (!(Number.isInteger(rep) && rep >= 1)) return bad('repeat must be a whole number, 1 or more.');
    if (!(Number.isFinite(ratio) && ratio >= 0)) return bad('ratio must be a number, 0 or more.');
    if (phase !== null && !Number.isFinite(phase)) return bad('phase_deg must be a number of degrees.');
    if (withPhase && phase === null) return bad('phase_deg is empty, but the capture declares a phase uncertainty (uncertainty.phase_deg).');
    if (!withPhase && phase !== null) return bad('phase_deg is given, but the capture declares no phase uncertainty (set uncertainty.phase_deg, or leave the column empty).');
    const key = f + ' ' + v[1];
    if (!groups.has(key)) groups.set(key, { f, branch: v[1], reps: [] });
    groups.get(key).reps.push({ ratio, phase });
  });
  if (P.length > before) return null;
  const rows = [];
  for (const g of groups.values()) {
    const at = g.branch + ' at ' + g.f + ' MHz', n = g.reps.length;
    if (n < MIN_REPEATS) { P.push(who + ': ' + at + ' has ' + n + ' repeat' + (n === 1 ? '' : 's') + '; at least ' + MIN_REPEATS + ' are needed.'); continue; }
    let ratio, phase = null;
    if (withPhase) {
      const m = C.scale(g.reps.reduce((s, r) => C.add(s, [r.ratio * Math.cos(r.phase * Math.PI / 180), r.ratio * Math.sin(r.phase * Math.PI / 180)]), [0, 0]), 1 / n);
      ratio = C.abs(m); phase = deg(m);
    } else ratio = g.reps.reduce((s, r) => s + r.ratio, 0) / n;
    const dB = Math.max(...g.reps.map(r => Math.abs(20 * Math.log10(r.ratio / ratio)))), dPh = withPhase ? Math.max(...g.reps.map(r => Math.abs(wrap(r.phase - phase)))) : 0;
    if (num(U.ratio_db) && dB > U.ratio_db) P.push(who + ': ' + at + ': the repeats differ by ' + sig(dB, 3) + ' dB from their mean, more than the declared uncertainty ' + U.ratio_db + ' dB. The declared uncertainty does not cover the repeatability that was measured.');
    if (withPhase && num(U.phase_deg) && dPh > U.phase_deg) P.push(who + ': ' + at + ': the repeats differ by ' + sig(dPh, 3) + ' degrees from their mean, more than the declared uncertainty ' + U.phase_deg + ' degrees. The declared uncertainty does not cover the repeatability that was measured.');
    rows.push({ f: g.f, branch: g.branch, ratio, phase });
  }
  const order = branches.map(b => b.id);
  return rows.sort((a, b) => a.f - b.f || order.indexOf(a.branch) - order.indexOf(b.branch));
}

function templateProblems(c) {
  const P = [], fixed = ['format', 'version', 'id', 'status', 'antenna', 'kind', 'guide', 'reference'];
  const allowed = p => p === 'model.port' || p === 'uncertainty.coverage_k' || /^branches\[\d+\]\.(id|what)$/.test(p);
  (function scan(v, p) {
    if (v === null || v === undefined) return;
    if (Array.isArray(v)) { if (p === 'raw') { if (v.length) P.push(p + NO_VALUES); } else v.forEach((x, i) => scan(x, p + '[' + i + ']')); return; }
    if (typeof v === 'object') { Object.entries(v).forEach(([k, x]) => { if (p || !fixed.includes(k)) scan(x, p ? p + '.' + k : k); }); return; }
    if (!allowed(p)) P.push(p + NO_VALUES);
  })(c, '');
  // what a template must offer to be filled in
  for (const sec of ['installation', 'instrument', 'calibration'].concat(c.kind === 'branch-current' ? ['probe'] : [])) for (const k of TEXT[sec]) if (!isObj(c[sec]) || !(k in c[sec])) P.push(sec + '.' + k + ': missing from the template.');
  for (const k of ['model', 'uncertainty'].concat(FIELDS[c.kind])) if (!(k in c)) P.push(k + ': missing from the template.');
  if (!Array.isArray(c.raw)) P.push('raw: missing from the template.');
  return P;
}

function measuredProblems(c, dir) {
  const P = [], vna = c.kind === 'vna-s11';
  if (!ORIGINS.includes(c.origin)) P.push('origin: must be "instrument" (or "synthetic-self-test" for the tool\'s own tests).');
  if (c.role !== 'fit' && c.role !== 'holdout') P.push('role: must be "fit" or "holdout".');
  const cases = (loadHoldouts()[c.antenna] || { cases: [] }).cases.map(x => x.id);
  if (c.role === 'holdout') { if (!cases.includes(c.holdout_case)) P.push('holdout_case: must be one of the registered ' + c.antenna + ' cases: ' + cases.join(', ') + '.'); }
  else if (c.holdout_case !== null && c.holdout_case !== undefined) P.push('holdout_case: belongs to a capture with "role": "holdout"; other captures have none.');
  // the as-built model
  const model = isObj(c.model) ? c.model : {};
  fileRef(P, dir, 'model.share', model.share, model.sha256, 'model.share: the as-built model is missing: a text file holding its Sommerwire share link, beside the capture.');
  if (vna && !(Number.isInteger(model.port) && model.port >= 1)) P.push('model.port: must be the number of the model source the plane belongs to, 1 or more.');
  // the answers in words
  for (const sec of ['installation', 'instrument', 'calibration'].concat(vna ? [] : ['probe'])) {
    const o = isObj(c[sec]) ? c[sec] : {};
    for (const k of TEXT[sec]) {
      const v = o[k];
      if (DATES.includes(sec + '.' + k)) { if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) P.push(sec + '.' + k + ': must be a date, YYYY-MM-DD.'); }
      else if (typeof v !== 'string' || !v.trim()) P.push(sec + '.' + k + ': missing.');
    }
  }
  const U = isObj(c.uncertainty) ? c.uncertainty : {}, comp = isObj(U.components) ? U.components : {};
  if (U.coverage_k !== 2) P.push('uncertainty.coverage_k: must be 2 (an expanded uncertainty, about 95 % coverage).');
  if (typeof U.basis !== 'string' || !U.basis.trim()) P.push('uncertainty.basis: missing.');
  if (vna) {
    const rp = isObj(c.reference_plane) ? c.reference_plane : {};
    if (typeof rp.description !== 'string' || !rp.description.trim()) P.push('reference_plane.description: missing.');
    if (!TRANSFORMERS.includes(rp.transformer)) P.push('reference_plane.transformer: must be "none", "ideal-ratio-in-model" or "in-fixture".');
    if (rp.fixture === null || rp.fixture === undefined) { if (rp.transformer === 'in-fixture') P.push('reference_plane.fixture: "in-fixture" needs the two-port file of the fixture (.s2p) and its sha256.'); }
    else {
      const fx = isObj(rp.fixture) ? rp.fixture : {}, data = fileRef(P, dir, 'reference_plane.fixture', fx.file, fx.sha256, 'reference_plane.fixture: must be null or { file, sha256 }: the two-port file of the fixture (.s2p), port 1 at the instrument plane, port 2 at the model source.');
      if (data) try { SWFeed.net.fromTouchstone(data.toString('utf8')); } catch (e) { P.push('reference_plane.fixture (' + fx.file + '): ' + ((e && e.message) || e)); }
    }
    const okG = num(U.gamma) && U.gamma > 0 && U.gamma <= 1;
    if (!okG) P.push('uncertainty.gamma: the expanded uncertainty of the complex reflection coefficient (k = 2) must be a number above 0 and at most 1.');
    let okC = true;
    for (const k of COMPONENTS[c.kind]) if (!(num(comp[k]) && comp[k] >= 0)) { okC = false; P.push('uncertainty.components.' + k + ': must be a number, 0 or more (a standard uncertainty, k = 1).'); }
    if (okG && okC) { const need = 2 * Math.hypot(...COMPONENTS[c.kind].map(k => comp[k])); if (U.gamma < need * (1 - 1e-9)) P.push('uncertainty.gamma: ' + U.gamma + ' is less than its own components combine to (k = 2: ' + sig(need, 4) + ').'); }
    const s = readSweeps(P, c, dir);
    if (s && okG && s.repeats >= MIN_REPEATS && s.spread > U.gamma) P.push('raw: the repeat sweeps differ by ' + sig(s.spread, 4) + ' in the reflection coefficient at ' + s.at + ' MHz, more than the declared uncertainty ' + U.gamma + '. The declared uncertainty does not cover the repeatability that was measured.');
  } else {
    const branches = Array.isArray(c.branches) ? c.branches : [], ids = [];
    if (branches.length < 2) P.push('branches: at least two are needed, the reference and one more.');
    branches.forEach((b, i) => {
      if (!isObj(b) || typeof b.id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(b.id)) { P.push('branches[' + i + ']: id must be a short name in lower-case letters, digits and hyphens.'); return; }
      const who = 'branches[' + i + '] (' + b.id + ')';
      if (ids.includes(b.id)) P.push(who + ': the id is used twice.');
      ids.push(b.id);
      if (typeof b.what !== 'string' || !b.what.trim()) P.push(who + ': what is missing (which conductor, and where on it).');
      if (!(Number.isInteger(b.wire) && b.wire >= 1)) P.push(who + ': wire must be a wire number of the as-built model, 1 or more.');
      if (!(num(b.from_end_1_m) && b.from_end_1_m >= 0)) P.push(who + ': from_end_1_m must be the distance from the wire\'s end 1 in metres, 0 or more.');
      if (b.sense !== '1to2' && b.sense !== '2to1') P.push(who + ': sense must be "1to2" or "2to1": which way the probe\'s arrow pointed along the wire.');
    });
    if (!ids.includes(c.reference)) P.push('reference: must be the id of one of the branches.');
    if (!(num(U.ratio_db) && U.ratio_db > 0)) P.push('uncertainty.ratio_db: the expanded uncertainty of the current ratio in dB (k = 2) must be a number above 0.');
    const withPhase = U.phase_deg !== null && U.phase_deg !== undefined;
    if (withPhase && !(num(U.phase_deg) && U.phase_deg > 0)) P.push('uncertainty.phase_deg: must be a number above 0 (degrees, k = 2), or null when only magnitudes were measured.');
    let okC = true;
    for (const k of COMPONENTS[c.kind]) {
      const o = isObj(comp[k]) ? comp[k] : {};
      if (!(num(o.ratio_db) && o.ratio_db >= 0)) { okC = false; P.push('uncertainty.components.' + k + '.ratio_db: must be a number, 0 or more (a standard uncertainty, k = 1).'); }
      if (withPhase && !(num(o.phase_deg) && o.phase_deg >= 0)) { okC = false; P.push('uncertainty.components.' + k + '.phase_deg: must be a number, 0 or more (a standard uncertainty, k = 1).'); }
    }
    if (okC) for (const q of ['ratio_db'].concat(withPhase ? ['phase_deg'] : [])) {
      const need = 2 * Math.hypot(...COMPONENTS[c.kind].map(k => comp[k][q]));
      if (num(U[q]) && U[q] < need * (1 - 1e-9)) P.push('uncertainty.' + q + ': ' + U[q] + ' is less than its own components combine to (k = 2: ' + sig(need, 4) + ').');
    }
    const red = isObj(c.reduced) ? c.reduced : {};
    if (red.file && (typeof red.method !== 'string' || !red.method.trim())) P.push('reduced.method: missing (how the table was made from the raw files).');
    const raw = Array.isArray(c.raw) ? c.raw : [];
    if (!raw.length) P.push('raw: the instrument\'s own files are missing; at least 1 is needed.');
    raw.forEach((r, i) => { if (!isObj(r)) P.push('raw[' + i + ']: must be { file, sha256, repeat, note }.'); else fileRef(P, dir, 'raw[' + i + ']', r.file, r.sha256, 'raw[' + i + ']: file is missing (the instrument\'s own file).'); });
    readTable(P, c, dir);
  }
  return P;
}

// Is this a capture, and is it complete? -> { status, evidence }; throws FieldError with every problem found.
// opts.dir: the directory of the capture file (its model, raw files and tables lie beside it).
function checkCapture(c, opts) {
  const dir = (opts && opts.dir) || '.';
  if (!isObj(c) || c.format !== 'sommerwire-field-capture' || c.version !== 1) fail('format: must be "sommerwire-field-capture", version 1.');
  const P = [];
  if (typeof c.id !== 'string' || !/^[a-z0-9][a-z0-9-]{2,63}$/.test(c.id)) P.push('id: must be a short name in lower-case letters, digits and hyphens.');
  if (!ANTENNAS.includes(c.antenna)) P.push('antenna: must be "termiloop" or "dx-commander".');
  if (!KINDS.includes(c.kind)) P.push('kind: must be "vna-s11" or "branch-current".');
  if (c.status !== 'template' && c.status !== 'measured') P.push('status: must be "template" or "measured".');
  if (P.length) fail(P);
  const known = FIELDS.common.concat(FIELDS[c.kind]);
  Object.keys(c).forEach(k => { if (!known.includes(k)) P.push(k + ': not a field of a ' + c.kind + ' capture.'); });
  P.push(...(c.status === 'template' ? templateProblems(c) : measuredProblems(c, dir)));
  if (P.length) fail(P);
  return { status: c.status, evidence: isEvidence(c) };
}

/* ---------- model predictions ---------- */
// The complex current [re, im] in wire number `wire` at d metres from its end 1, positive from end 1 to end 2:
// the half segment the distance falls in (the solver's current is constant over a half segment).
function currentAt(res, wire, d, who) {
  const list = res.mesh.wireSegs[wire - 1], pre = who ? who + ': ' : '';
  if (!list || !list.length) fail(pre + 'the model has no wire ' + wire + '.');
  const total = list.reduce((s, si) => s + res.mesh.segs[si].len, 0);
  if (!(d >= 0 && d <= total * (1 + 1e-9))) fail(pre + d + ' m from end 1 is beyond wire ' + wire + ' of the model, which is ' + +total.toFixed(3) + ' m long.');
  let t = 0;
  for (let k = 0; k < list.length; k++) {
    const si = list[k], len = res.mesh.segs[si].len;
    if (d <= t + len * (1 + 1e-12) || k === list.length - 1) { const half = 2 * si + (d - t > len / 2 ? 1 : 0); return [res.halfRe[half], res.halfIm[half]]; }
    t += len;
  }
  return null;
}
const solveAt = (numModel, f) => { try { return MM.solve(numModel, f); } catch (e) { return fail('The model could not be solved at ' + f + ' MHz: ' + ((e && e.message) || e)); } };
// up to n of the rows, evenly through the list, both ends kept
function pick(rows, n) {
  if (!(n >= 2) || rows.length <= n) return rows;
  const out = [], seen = new Set();
  for (let k = 0; k < n; k++) { const i = Math.round(k * (rows.length - 1) / (n - 1)); if (!seen.has(i)) { seen.add(i); out.push(rows[i]); } }
  return out;
}
const median = v => { const s = v.slice().sort((a, b) => a - b), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const pct = x => +(x * 100).toFixed(1);
// what a result may be called. x: { evidence, role, share }; registered: the share of points the holdout registration asks for
function verdict(x, registered) {
  if (!x.evidence) return 'self-test: computed data, not a measurement and not evidence';
  if (x.role !== 'holdout') return 'fit data: not a validation result';
  return x.share >= registered ? 'holdout: within the declared measurement uncertainty at ' + pct(x.share) + ' % of the points (registered: at least ' + pct(registered) + ' %)'
    : 'holdout: outside the declared measurement uncertainty at ' + pct(1 - x.share) + ' % of the points (registered: at most ' + pct(1 - registered) + ' %)';
}
// What a comparison is, in one note. x: { kase: the id of the holdout case or null (fit data), evidence, prior: the
// opening of that case on record (with this same model) or null, antenna, capture, model_sha256, masked }
function roleNote(x) {
  if (!x.kase) return 'Fit data: this comparison is not a validation result.' + (x.masked ? ' ' + x.masked + ' measured rows in held-out bands were left out and stay unseen until the model is frozen.' : '');
  if (x.prior) return 'Holdout case ' + x.kase + ' of ' + x.antenna + ' was opened on ' + x.prior.date + ' with this same model: this is a repeat of that comparison and opens nothing.';
  if (!x.evidence) return 'A self-test opens no holdout: the registered holdouts stay untouched.';
  return 'This comparison opens holdout case ' + x.kase + ' of ' + x.antenna + '. Add { "antenna": "' + x.antenna + '", "case": "' + x.kase + '", "date": "<the date, YYYY-MM-DD>", "capture": "' + x.capture + '", "model_sha256": "' + x.model_sha256 +
    '" } to "openings" in holdouts/OPENED.json, in the same change as the capture. From then on the case is fit data for every later model.';
}
function checkFreeze(fr, c) {
  const P = [];
  if (!isObj(fr) || fr.format !== 'sommerwire-field-freeze' || fr.version !== 1) fail('The freeze record: format must be "sommerwire-field-freeze", version 1.');
  if (fr.antenna !== c.antenna) P.push('The freeze record is for ' + fr.antenna + ', the capture for ' + c.antenna + '.');
  if (typeof fr.frozen !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(fr.frozen)) P.push('The freeze record: frozen must be a date, YYYY-MM-DD.');
  const sha = isObj(fr.model) ? fr.model.sha256 : null;
  if (sha !== c.model.sha256) P.push('The freeze record is for another model (sha256 ' + short(sha) + ') than the one this capture names (' + short(c.model.sha256) + '). A holdout is compared with the frozen model only.');
  if (!Array.isArray(fr.fit_captures) || !fr.fit_captures.every(x => typeof x === 'string')) P.push('The freeze record: fit_captures must list the ids of the captures the model was fitted to (an empty list when nothing was fitted).');
  else if (fr.fit_captures.includes(c.id)) P.push('The freeze record lists this holdout capture among the data the model was fitted to.');
  if (typeof fr.statement !== 'string' || !fr.statement.trim()) P.push('The freeze record: statement: missing.');
  if (P.length) fail(P);
  return fr;
}

// Compare a model with a measured capture. opts: { freeze: path of the freeze record (holdout data), points: how many
// rows of a sweep to solve (default 41), openings: the record of openings to use in place of holdouts/OPENED.json }.
// -> the report (plain data).
async function compare(file, opts) {
  opts = opts || {};
  const dir = path.dirname(file), c = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (checkCapture(c, { dir }).status === 'template') fail(path.basename(file) + ' is a template: it holds no data to compare.');
  checkLock();
  const h = loadHoldouts()[c.antenna], kase = c.role === 'holdout' ? h.cases.find(x => x.id === c.holdout_case) : null, evidence = isEvidence(c), notes = [];
  let prior = null;
  if (kase) {
    if (!opts.freeze) fail(c.id + ' is holdout data (case ' + kase.id + '). A holdout is compared with a frozen model only: give the freeze record (--freeze), made from templates/model.freeze.json before any held-out row was looked at.');
    checkFreeze(JSON.parse(fs.readFileSync(opts.freeze, 'utf8')), c);
    // a case is opened once: afterwards it is fit data, and no other model is judged on it
    prior = (opts.openings || loadOpenings()).find(o => o.antenna === c.antenna && o.case === kase.id) || null;
    if (prior && prior.model_sha256 !== c.model.sha256) fail('Holdout case ' + kase.id + ' of ' + c.antenna + ' was opened on ' + prior.date + ' with another model (sha256 ' + short(prior.model_sha256) + '). It is fit data for every later model: a new holdout has to be registered before this model can be judged.');
  }
  const numModel = numeric(await readModel(path.join(dir, c.model.share)));
  // fit data never shows a held-out frequency; a held-out frequency case shows nothing else
  const shown = f => { const held = heldOut(h, f) !== null; return kase ? (kase.kind === 'frequency' ? held : true) : !held; };
  const report = { kind: c.kind, capture: c.id, antenna: c.antenna, role: c.role, holdout_case: kase ? kase.id : null, evidence, verdict: null };
  const P = [];
  let masked = 0, points, summary;
  if (c.kind === 'vna-s11') {
    const s = readSweeps(P, c, dir), port = c.model.port, src = numModel.sources[port - 1], rp = c.reference_plane;
    if (!src) fail('model.port: the model has no source ' + port + '.');
    const ratio = +src.ratio > 0 ? +src.ratio : 1;
    if (ratio !== 1 && rp.transformer === 'none') fail('The capture says no transformer lies between the plane and the wires, but source ' + port + ' of the model carries an ideal ' + ratio + ':1 ratio. Set the ratio to 1 in the as-built model, or describe the plane as "ideal-ratio-in-model".');
    if (ratio !== 1 && rp.transformer === 'in-fixture') fail('The capture says the transformer is in the fixture, but source ' + port + ' of the model also carries an ideal ' + ratio + ':1 ratio: the transformer would be counted twice. Set the ratio to 1 in the as-built model.');
    if (ratio === 1 && rp.transformer === 'ideal-ratio-in-model') fail('The capture says the model carries an ideal ratio at the plane, but source ' + port + ' of the model has none (1:1).');
    if (ratio !== 1) notes.push('Source ' + port + ' of the model carries an ideal ' + ratio + ':1 ratio and the plane is on the feeder side of the real transformer: a difference here is not attributable to the wires or to the transformer separately.');
    const tp = rp.fixture ? SWFeed.net.fromTouchstone(fs.readFileSync(path.join(dir, rp.fixture.file), 'utf8')) : null;
    if (tp) notes.push('The model was moved through the fixture ' + rp.fixture.file + ' to the instrument plane (' + tp.report.rows + ' rows, ' + tp.report.fMin + ' to ' + tp.report.fMax + ' MHz, straight lines between rows, nothing outside them). Differential quantities only: the fixture adds or removes no common-mode path in the model.');
    if (s.decimated) notes.push('The sweeps hold ' + s.decimated.of + ' rows; ' + s.decimated.kept + ' of them, evenly chosen, were read.');
    const rows = s.f.map((f, k) => ({ f, g: s.mean[k] })), mine = rows.filter(r => shown(r.f));
    masked = kase ? 0 : rows.length - mine.length;
    if (!mine.length) fail('No measured row is left to compare: ' + (kase ? 'none lies in the held-out bands of case ' + kase.id + '.' : 'all lie in held-out bands.'));
    points = pick(mine, opts.points || 41).map(r => {
      const res = solveAt(numModel, r.f), sr = res.sources[port - 1];
      let z = [sr.R, sr.X];
      if (tp) try { z = SWFeed.net.embed(tp, r.f, z).z; } catch (e) { fail('The fixture ' + rp.fixture.file + ' at ' + r.f + ' MHz: ' + ((e && e.message) || e)); }
      const gm = gammaOf(z, s.z0), d = C.abs(C.sub(gm, r.g));
      return { f: r.f, z_measured: zOfGamma(r.g, s.z0), z_model: z, gamma_measured: r.g, gamma_model: gm, distance: d, within: d <= c.uncertainty.gamma };
    });
    const ds = points.map(p => p.distance), within = points.filter(p => p.within).length;
    summary = { points: points.length, within, share: within / points.length, median: median(ds), max: Math.max(...ds) };
    Object.assign(report, { reference_ohm: s.z0, uncertainty: c.uncertainty.gamma });
  } else {
    const rows = readTable(P, c, dir), by = Object.fromEntries(c.branches.map(b => [b.id, b])), ref = by[c.reference], withPhase = c.uncertainty.phase_deg !== null && c.uncertainty.phase_deg !== undefined;
    const mine = rows.filter(r => shown(r.f));
    masked = kase ? 0 : rows.length - mine.length;
    if (!mine.length) fail('No measured row is left to compare: ' + (kase ? 'none lies in the held-out bands of case ' + kase.id + '.' : 'all lie in held-out bands.'));
    if (!withPhase) notes.push('Magnitude only: no phase was measured, so the comparison is of current magnitudes and says nothing about phase.');
    const signed = (res, b) => C.scale(currentAt(res, b.wire, b.from_end_1_m, 'Branch ' + b.id), b.sense === '2to1' ? -1 : 1);
    const solved = new Map();
    points = mine.map(r => {
      if (!solved.has(r.f)) solved.set(r.f, solveAt(numModel, r.f));
      const res = solved.get(r.f), iref = signed(res, ref);
      if (!(C.abs(iref) > 0)) fail('Branch ' + ref.id + ': the model carries no current at the reference position at ' + r.f + ' MHz; a ratio to it has no meaning.');
      const q = C.div(signed(res, by[r.branch]), iref), mag = C.abs(q), ph = deg(q);
      const dDb = 20 * Math.log10(mag / r.ratio), dDeg = withPhase ? wrap(ph - r.phase) : null;
      return { f: r.f, branch: r.branch, ratio_measured: r.ratio, phase_measured_deg: withPhase ? r.phase : null, ratio_model: mag, phase_model_deg: ph, difference_db: dDb, difference_deg: dDeg,
        within: Math.abs(dDb) <= c.uncertainty.ratio_db && (!withPhase || Math.abs(dDeg) <= c.uncertainty.phase_deg) };
    });
    const within = points.filter(p => p.within).length;
    summary = { points: points.length, within, share: within / points.length, max_db: Math.max(...points.map(p => Math.abs(p.difference_db))), max_deg: withPhase ? Math.max(...points.map(p => Math.abs(p.difference_deg))) : null };
    Object.assign(report, { reference: c.reference, uncertainty: { ratio_db: c.uncertainty.ratio_db, phase_deg: withPhase ? c.uncertainty.phase_deg : null } });
  }
  if (P.length) fail(P);
  notes.push(roleNote({ kase: kase ? kase.id : null, evidence, prior, antenna: c.antenna, capture: c.id, model_sha256: c.model.sha256, masked }));
  if (!evidence) notes.push('The capture is labelled synthetic-self-test: computed data that drive the tool. It says nothing about any antenna.');
  notes.push('A simulation compared with ' + (evidence ? 'a measurement' : 'computed data') + ' at the declared plane, in complex quantities. Agreement within the measurement uncertainty does not show that the model is right elsewhere, and SWR was not compared.');
  report.verdict = verdict({ evidence, role: c.role, share: summary.share }, h.acceptance.share);
  return Object.assign(report, { model_sha256: c.model.sha256, engine_sha256: sha256(fs.readFileSync(path.join(ROOT, 'engine.js'))), held_out_masked: masked, points, summary, notes });
}

module.exports = { FieldError, ANTENNAS, KINDS, MIN_REPEATS, sha256, lockHash, loadHoldouts, checkOpenings, loadOpenings, checkLock, heldOut, isEvidence, checkCapture, numeric, currentAt, verdict, roleNote, compare };

if (require.main === module) {
  const [cmd, ...args] = process.argv.slice(2);
  const opt = name => { const i = args.indexOf(name); return i < 0 ? null : args.splice(i, 2)[1]; };
  (async () => {
    if (cmd === 'check' && args.length) {
      for (const f of args) { const c = JSON.parse(fs.readFileSync(f, 'utf8')), r = checkCapture(c, { dir: path.dirname(f) }); console.log(f + ': ' + r.status + (r.status === 'measured' ? (r.evidence ? ', complete' : ', complete; synthetic self-test, not evidence') : ', no values')); }
    } else if (cmd === 'compare' && args.length) {
      const freeze = opt('--freeze'), points = +opt('--points') || undefined;
      console.log(JSON.stringify(await compare(args[0], { freeze, points }), null, 2));
    } else if (cmd === 'lock') {
      console.log(JSON.stringify({ registrations: checkLock(), openings: loadOpenings() }, null, 2));
    } else if (cmd === 'hash' && args.length) {
      for (const f of args) console.log(sha256(fs.readFileSync(f)) + '  ' + f);
    } else {
      console.log('usage: node validation/field/fieldwork.js check <capture.json>... | compare <capture.json> [--freeze <file>] [--points N] | lock | hash <file>...');
      process.exitCode = 2;
    }
  })().catch(e => { console.error(e instanceof FieldError ? e.problems.join('\n') : (e && e.stack) || e); process.exitCode = 1; });
}
