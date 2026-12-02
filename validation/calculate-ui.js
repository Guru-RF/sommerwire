// The inline UI, with a controllable job queue. Each completion is a separate worker turn.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
function section(start, end) {
  const i = html.indexOf(start), j = html.indexOf(end, i);
  assert.ok(i >= 0 && j > i);
  return html.slice(i, j);
}
function ui(cores = 2) {
  const S = { model: { name: 'Dipole', wires: [{}] }, calcFreq: 7, dirty: true, history: [] };
  const nodes = {}, jobs = [], workers = [], timers = new Map(), statuses = [];
  let tid = 0;
  const node = () => ({ value: '', contains: () => false, replaceChildren() {}, setAttribute() {},
    insertRow: node, insertCell: node, appendChild() {} });
  const $ = id => nodes[id] ||= node();
  const main = {};
  const ctx = { S, $, ED: {}, document: { createElement: node }, performance, fmt: (n, d) => n.toFixed(d), navigator: { hardwareConcurrency: cores },
    pageWorkerBusy: () => false, cancelModelJobs() {}, worker: main, workerUrl: 'blob:engine', numericModel: () => structuredClone(S.model),
    makeWorker() { const w = { terminate() { w.closed = true; } }; workers.push(w); return w; },
    job(msg, progress, w = main) { return new Promise((ok, fail) => jobs.push({ msg, progress, w, ok, fail })); },
    setTimeout(fn) { timers.set(++tid, fn); return tid; }, clearTimeout(id) { timers.delete(id); },
    setStatus(k, text) { statuses.push([k, text]); },
    invalidateSweep() {}, validateCells() {}, drawView() {}, drawPatterns() {}, drawSmith() {}, drawEdPolar() {},
    renderResults() {}, renderReadout() {}, renderVars() {}, setSweepDefaults() {} };
  vm.runInNewContext(section('function swrClass', 'function renderReadout') + section('let calcTimer', "document.addEventListener('input'") +
    section("$('#cFreq').oninput", "$('#cGround').onchange") +
    section('/* ---------------- calculate ---------------- */', 'const GNAME') +
    section("$('#resBtn').onclick", '/* ---------------- help'), ctx);
  const type = f => { $('#cFreq').value = f; $('#cFreq').oninput({ target: { value: f } }); };
  const select = f => { type(f); $('#calcBtn').onclick(); };
  const result = j => ({ f: j.msg.f, N: 2, nseg: 3, grid: {}, warnings: [] });
  const flush = () => new Promise(ok => setImmediate(ok));
  return { ctx, S, $, jobs, workers, timers, statuses, type, select, result, flush, main };
}
module.exports = { ui };
