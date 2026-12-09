// The page side of the opt-in convergence check (convergence-ui.js): the controller that starts a run only on
// request, cancels it, drops the messages of a run it has given up and marks a result stale when the model
// changes; the worker bundle; and what the check must not touch (shares, embed, the hosted MCP).
// Run: node --test tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { evidenceLink, evidenceFileExists } = require('./evidence-links');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
require(path.join(ROOT, 'engine.js'));
require(path.join(ROOT, 'convergence.js'));
require(path.join(ROOT, 'convergence-ui.js'));
const UI = globalThis.SWConvergenceUI, SC = globalThis.SWConvergence;
const FX = require('./fixtures/convergence-fixtures.js');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const MIB = 1024 * 1024;

function rig(over) {
  const jobs = [], renders = [], timers = [];
  const world = { model: { wires: [{ x1: 0 }] }, f: 14.2, fail: null };
  const ctl = UI.createController(Object.assign({
    input: () => { if (world.fail) throw new Error(world.fail); return { model: world.model, f: world.f }; },
    options: () => ({ policy: 'uniform', window: null, budget: { timeMs: 120000 } }),
    runner: (job, deliver) => { const j = { job, deliver, cancels: 0, cancel() { this.cancels++; } }; jobs.push(j); return j; },
    render: st => renders.push(JSON.parse(JSON.stringify(st))),
    setTimer: (fn, ms) => { timers.push({ fn, ms, cleared: false }); return timers.length - 1; },
    clearTimer: h => { if (timers[h]) timers[h].cleared = true; }
  }, over));
  return { ctl, jobs, renders, timers, world };
}
const report = (verdict, extra) => Object.assign({ kind: 'sommerwire-convergence', verdict, reasons: ['r'], notes: [], levels: [], plan: { levels: [] } }, extra);

test('opt-in: nothing runs until start() is called; a model edit never starts a run', () => {
  const r = rig();
  assert.equal(r.ctl.state().phase, 'idle');
  r.ctl.invalidate(); r.ctl.cancel();
  assert.equal(r.jobs.length, 0, 'no runner was started');
  assert.equal(r.ctl.start(), true);
  assert.equal(r.jobs.length, 1);
  assert.deepEqual(r.jobs[0].job, { kind: 'convergence', run: 1, model: r.world.model, f: 14.2, options: { policy: 'uniform', window: null, budget: { timeMs: 120000 } } });
  assert.equal(r.ctl.state().phase, 'running');
  assert.equal(r.ctl.start(), false, 'one run at a time');
  assert.equal(r.jobs.length, 1);
});

test('progress and the final report of the current run are shown, and the runner is released at the end', () => {
  const r = rig();
  r.ctl.start();
  assert.equal(r.ctl.state().where, null);
  r.jobs[0].deliver({ run: 1, where: 'worker' });
  assert.equal(r.ctl.state().where, 'worker', 'the runner says where the check runs: in a worker, or in the page itself');
  r.jobs[0].deliver({ run: 1, progress: 'plan', report: report('unavailable', { plan: { levels: [{ unknowns: 5 }] } }) });
  assert.equal(r.ctl.state().phase, 'running');
  assert.deepEqual(r.ctl.state().progress, { type: 'plan' });
  assert.equal(r.ctl.state().report.plan.levels[0].unknowns, 5);
  r.jobs[0].deliver({ run: 1, progress: 'solving', index: 1, report: report('unavailable') });
  assert.deepEqual(r.ctl.state().progress, { type: 'solving', index: 1 });
  r.jobs[0].deliver({ run: 1, done: true, report: report('converged') });
  const st = r.ctl.state();
  assert.equal(st.phase, 'done'); assert.equal(st.report.verdict, 'converged'); assert.equal(st.stale, false);
  assert.equal(r.jobs[0].cancels, 1, 'the worker is let go, and its matrices with it');
  assert.equal(r.timers[0].cleared, true);
  assert.ok(r.renders.length >= 4);
  assert.equal(r.ctl.start(), true, 'a finished check can be run again');
});

test('cancel stops the runner at once; messages of a run that was given up are dropped', () => {
  const r = rig();
  r.ctl.start();
  r.jobs[0].deliver({ run: 1, progress: 'level', index: 0, report: report('unavailable', { levels: [{ ok: true }] }) });
  r.ctl.cancel();
  assert.equal(r.jobs[0].cancels, 1);
  let st = r.ctl.state();
  assert.equal(st.phase, 'done'); assert.equal(st.cancelled, true); assert.match(st.message, /cancel/i);
  assert.equal(st.report.levels.length, 1, 'what was solved before the cancel stays visible');
  r.jobs[0].deliver({ run: 1, done: true, report: report('converged') });
  assert.equal(r.ctl.state().cancelled, true, 'a late result of the cancelled run is not shown');
  assert.notEqual(r.ctl.state().report.verdict, 'converged');
  // a second run: the first run's late messages must not touch it
  r.ctl.start();
  r.jobs[0].deliver({ run: 1, done: true, report: report('converged') });
  r.jobs[1].deliver({ run: 1, done: true, report: report('converged') });
  st = r.ctl.state();
  assert.equal(st.phase, 'running'); assert.equal(st.run, 2); assert.equal(st.report, null);
  r.jobs[1].deliver({ run: 2, done: true, report: report('unconverged') });
  assert.equal(r.ctl.state().report.verdict, 'unconverged');
});

test('stale-result protection: a model change stops a running check and marks a finished one', () => {
  const r = rig();
  r.ctl.start();
  r.world.model = { wires: [{ x1: 1 }] };
  r.ctl.invalidate();
  let st = r.ctl.state();
  assert.equal(st.phase, 'idle'); assert.equal(st.report, null); assert.match(st.message, /model changed/i);
  assert.equal(r.jobs[0].cancels, 1);
  r.jobs[0].deliver({ run: 1, done: true, report: report('converged') });
  assert.equal(r.ctl.state().report, null, 'the result for the old model never appears');
  assert.equal(r.jobs.length, 1, 'and no new run is started');
  // finished, then edited
  r.ctl.start();
  r.jobs[1].deliver({ run: 2, done: true, report: report('converged') });
  r.ctl.invalidate();
  assert.equal(r.ctl.state().stale, false, 'an edit that leaves the solved model as it was is not a change');
  r.world.f = 14.3;
  r.ctl.invalidate();
  st = r.ctl.state();
  assert.equal(st.phase, 'done'); assert.equal(st.stale, true); assert.equal(st.report.verdict, 'converged');
  // a model that changed without a notice is caught when the result arrives
  r.ctl.start();
  r.world.model = { wires: [{ x1: 2 }] };
  r.jobs[2].deliver({ run: 3, done: true, report: report('converged') });
  assert.equal(r.ctl.state().stale, true);
  // a model that no longer evaluates counts as changed
  r.ctl.start();
  r.jobs[3].deliver({ run: 4, done: true, report: report('converged') });
  r.world.fail = 'Wire 1 has a value that is not a number or valid expression.';
  r.ctl.invalidate();
  assert.equal(r.ctl.state().stale, true);
});

test('a new name is not a new model: it neither stops a running check nor marks a result stale', () => {
  const r = rig();
  r.world.model = { name: 'Dipole', wires: [{ x1: 0 }] };
  r.ctl.start();
  r.world.model = { name: 'Dipole for the garden', wires: [{ x1: 0 }] };
  r.ctl.invalidate();
  assert.equal(r.ctl.state().phase, 'running'); assert.equal(r.jobs[0].cancels, 0);
  r.jobs[0].deliver({ run: 1, done: true, report: report('converged') });
  assert.equal(r.ctl.state().stale, false);
  r.world.model = { name: 'Another name', wires: [{ x1: 0 }] };
  r.ctl.invalidate();
  assert.equal(r.ctl.state().stale, false);
  r.world.model = { name: 'Another name', wires: [{ x1: 0.5 }] };
  r.ctl.invalidate();
  assert.equal(r.ctl.state().stale, true, 'a wire that moved is a new model');
});

test('a run past its hard time limit is stopped; a model that cannot be read, or a runner error, is an error', () => {
  const r = rig();
  r.ctl.start();
  assert.equal(r.timers.length, 1);
  assert.ok(r.timers[0].ms > 120000 && r.timers[0].ms <= 200000, 'a margin over the time budget: ' + r.timers[0].ms);
  r.timers[0].fn();
  let st = r.ctl.state();
  assert.equal(st.phase, 'done'); assert.equal(st.timedOut, true); assert.match(st.message, /time limit/i);
  assert.equal(r.jobs[0].cancels, 1);
  r.timers[0].fn();
  assert.equal(r.jobs[0].cancels, 1, 'the timer of an ended run does nothing');
  const bad = rig(); bad.world.fail = 'Wire 3 has a value that is not a number or valid expression.';
  assert.equal(bad.ctl.start(), false);
  assert.equal(bad.jobs.length, 0); assert.equal(bad.ctl.state().phase, 'error'); assert.match(bad.ctl.state().message, /Wire 3/);
  const err = rig();
  err.ctl.start();
  err.jobs[0].deliver({ run: 1, done: true, error: 'Array buffer allocation failed' });
  assert.equal(err.ctl.state().phase, 'error'); assert.match(err.ctl.state().message, /allocation failed/);
});

test('memory budget follows the device, within 256 MiB and 1 GiB', () => {
  assert.equal(UI.memoryBudget(undefined), 512 * MIB);
  assert.equal(UI.memoryBudget(8), 1024 * MIB);
  assert.equal(UI.memoryBudget(4), 512 * MIB);
  assert.equal(UI.memoryBudget(2), 256 * MIB);
  assert.equal(UI.memoryBudget(0.5), 256 * MIB);
  assert.equal(UI.memoryBudget(64), 1024 * MIB);
});

test('worker bundle: engine.js, convergence.js and the serve call run a check in a bare worker scope', () => {
  const src = UI.workerSource(fs.readFileSync(path.join(ROOT, 'engine.js'), 'utf8'), fs.readFileSync(path.join(ROOT, 'convergence.js'), 'utf8'));
  // a worker's global scope is `self`; the bundle needs nothing else from it than postMessage
  const out = [], scope = vm.createContext({ performance, postMessage: m => out.push(m) });
  vm.runInContext('var self = globalThis;\n' + src, scope);
  assert.equal(typeof scope.onmessage, 'function');
  scope.onmessage({ data: { kind: 'convergence', run: 3, model: FX.teeSplit(), f: 14.175, options: { policy: 'uniform' } } });
  const last = out[out.length - 1];
  assert.equal(last.done, true); assert.equal(last.run, 3); assert.equal(last.report.verdict, 'unconverged');
  assert.equal(last.report.levels.length, 3);
  // further sources (the topology lane's signature and the line that installs it) go in before the serve call
  const adapter = "SWConvergence.use({ signature: function () { return { key: 'stable' }; } });";
  const src2 = UI.workerSource(fs.readFileSync(path.join(ROOT, 'engine.js'), 'utf8'), fs.readFileSync(path.join(ROOT, 'convergence.js'), 'utf8'), adapter);
  assert.ok(src2.indexOf(adapter) > 0 && src2.indexOf(adapter) < src2.lastIndexOf('SWConvergence.serve(self);'));
  const out2 = [], scope2 = vm.createContext({ performance, postMessage: m => out2.push(m) });
  vm.runInContext('var self = globalThis;\n' + src2, scope2);
  scope2.onmessage({ data: { kind: 'convergence', run: 4, model: FX.tee({ main: -1, feed: -1, branch: -1 }), f: 14.175, options: {} } });
  const rep2 = out2[out2.length - 1].report;
  assert.equal(rep2.levels.map(l => l.signature).join(), 'stable,stable,stable');
  assert.notEqual(rep2.verdict, 'topology-changed', 'the installed signature decides, also inside the worker');
});

test('main-thread fallback: the same job runs without a worker and stops between solves on cancel', async () => {
  const msgs = [];
  await new Promise(done => UI.inlineRunner({ kind: 'convergence', run: 5, model: FX.teeSplit(), f: 14.175, options: {} }, m => { msgs.push(m); if (m.done) done(); }));
  assert.equal(msgs[msgs.length - 1].report.verdict, 'unconverged');
  assert.ok(msgs.every(m => m.run === 5));
  assert.deepEqual(msgs[0], { run: 5, where: 'page' });
  const seen = [];
  await new Promise(done => {
    const job = UI.inlineRunner({ kind: 'convergence', run: 6, model: FX.teeSplit(), f: 14.175, options: {} }, m => {
      seen.push(m);
      if (m.progress === 'level' && m.index === 0) job.cancel();
      if (m.done) done();
    });
  });
  const end = seen[seen.length - 1];
  assert.equal(end.report.cancelled, true);
  assert.equal(end.report.levels.length, 1, 'no solve after the cancel');
});

test('index.html: the check is wired in three narrow, labelled places and nowhere the MCP loader or a share reads', () => {
  assert.match(html, /<script src="convergence\.js"><\/script>\s*<script src="convergence-ui\.js"><\/script>/);
  assert.match(html, /<div class="card" id="convCard" hidden><\/div>/, 'an empty, hidden card: the module fills it, and the presentation never shows it');
  const hook = html.split('\n').filter(l => l.includes('SWConvergenceUI'));
  assert.equal(hook.filter(l => l.includes('.invalidate()')).length, 2, 'edits and 3D drag moves');
  assert.equal(hook.filter(l => l.includes('.calculated(')).length, 1, 'accepted Calculate status');
  assert.ok(hook.every(l => l.includes("typeof SWConvergenceUI !== 'undefined'")), 'both guarded, so page sections still run where the module is not loaded');
  assert.ok(hook.some(l => /isEmbed\(\)/.test(l) && /mount\(/.test(l)), 'not mounted in the presentation');
  // the sections the hosted MCP server loads from the page do not mention the check
  const section = (start, end) => { const i = html.indexOf(start), j = html.indexOf(end, i + start.length); assert.ok(i >= 0 && j > i, start); return html.slice(i, j); };
  const mcp = [section('const NF_MODES', '/* ---------------- worker'), section('const WORKER_SRC = `', '`;\nlet worker'),
    section('// G3TXQ dimension table', "$('#exampleSel').onchange"), section('function maaFile()', 'function downloadMaa')].join('\n');
  assert.doesNotMatch(mcp, /onvergence/);
  const loader = fs.readFileSync(path.join(ROOT, 'mcp', 'src', 'app.js'), 'utf8');
  assert.doesNotMatch(loader, /convergence/, 'the MCP loader does not load the module');
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'Dockerfile'), 'utf8'), /convergence/, 'and the hosted image does not ship it');
  // nothing of the check is written into a share or the solver
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'share.js'), 'utf8'), /onvergence/);
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'engine.js'), 'utf8'), /SWConvergence/);
  const first = f => fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n')[0];
  assert.equal(first('convergence.js'), first('engine.js'), 'the licence line of the root scripts');
  assert.equal(first('convergence-ui.js'), first('engine.js'));
});

/* ---------- docs ---------- */
test('docs: Koen first; the solved mesh readouts named as a diagnostic in README, Help and the footer, with the verified fork PR', () => {
  const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
  const readme = read('README.md'), help = read('help.html');
  const PR = 'https://github.com/Guru-RF/sommerwire/pull/92';
  const resolves = href => href === PR || (href.startsWith('help.html#') ? help.includes('id="' + href.slice('help.html#'.length) + '"') : evidenceFileExists(href));
  // README: after the byline, which names Koen first, and before the upstream-sync release (newest first)
  const opening = readme.slice(0, readme.indexOf('## Features'));
  const at = opening.indexOf('Koen\'s solver gives the segment counts'), para = opening.slice(at, opening.indexOf('This edition now follows Koen\'s upstream changes'));
  assert.ok(opening.indexOf('ON9PK Koen Van den Heuvel') < opening.indexOf('**[ON6URE](https://on6ure.be) Joeri Van Dooren**'), 'Koen first');
  assert.ok(opening.indexOf('ON9PK Koen Van den Heuvel') < at && at < opening.indexOf('Koen\'s upstream changes up to [eb1df17]'), 'newest first');
  assert.match(para, /^Koen's solver[^]*Joeri added readouts of the mesh actually solved, as a diagnostic, not a fix\./);
  assert.match(para, /\*\*Solved segments\s+per user wire\*\*/);
  for (const [, href] of para.matchAll(/\]\(([^)]+)\)/g)) assert.ok(resolves(href), 'README link resolves: ' + href);
  assert.match(para, /\[What changed\]\(help\.html#change-mesh-diagnostics\)/);
  // the verdicts that change (tests/integration-convergence.test.js) and the series a time estimate stops after two levels
  assert.match(para, /Six bundled examples, the G5RV among\s+them, are therefore \*\*Unavailable\*\* where the check said \*\*Converged\*\*/);
  assert.match(para, /time estimate stops before level 3 keeps the change from level 1 to\s+level 2 when those two levels can be compared\./);
  assert.match(para, /\[Readouts PR #92\]\(https:\/\/github\.com\/Guru-RF\/sommerwire\/pull\/92\) ·\s+\[What changed\]\(help\.html#change-mesh-diagnostics\)/);
  // Help: a dated entry of What changed, after the steering readout release (tests/four-port-steer-docs.test.js), the
  // four-port release (tests/four-port-docs.test.js) and the current-phase release (tests/feed-current-phase.test.js); a
  // diagnostic, not under Koen's upstream changes, and no PR cited
  // (What changed is newest first: the dated entries of releases made since stand above these, each with a paragraph or a list)
  const changes = help.slice(help.indexOf('<h2 id="h-changes">'), help.indexOf('<h2 id="h-licence">'));
  assert.match(changes, /^<h2 id="h-changes">What changed<\/h2>\n<p>[^\n]*<\/p>\n(?:<h3 id="change-[a-z0-9-]+">\d{4}-\d{2}-\d{2} · [^\n]*<\/h3>\n(?:<p>[^\n]*<\/p>\n|<ul>\n(?:  <li>[^\n]*<\/li>\n)+<\/ul>\n)+\n?)*<h3 id="change-four-port-steer">[^\n]*<\/h3>\n<ul>\n(?:  <li>[^\n]*<\/li>\n)+<\/ul>\n<h3 id="change-four-port">[^\n]*<\/h3>\n<ul>\n(?:  <li>[^\n]*<\/li>\n)+<\/ul>\n<h3 id="change-current-phase">[^\n]*<\/h3>\n<ul>\n(?:  <li>[^\n]*<\/li>\n)+<\/ul>\n<h3 id="change-mesh-diagnostics">2026-12-03 · Solved mesh readouts<\/h3>/);
  const entry = changes.slice(changes.indexOf('<h3 id="change-mesh-diagnostics">'), changes.indexOf('<h3 id="change-upstream-sync">'));
  assert.match(entry, /<b>Solved segments per user wire<\/b>/);
  assert.match(entry, /antenna terminals, before the ideal feed ratio/);
  assert.match(entry, /diagnostics, not a fix/);
  assert.match(entry, /Six bundled examples are now <b>Unavailable<\/b> where the check said <b>Converged<\/b>: the G5RV, ZS6BKW, 40 m delta loop, Spiderbeam-style Yagi, LPDA and G3TXQ hexbeam\./);
  assert.match(entry, /time estimate stopped before level 3 keeps the change from level 1 to level 2 when those two levels can be compared[^<]*<b>Unavailable<\/b>: two levels are never called converged\./);
  assert.match(entry, /href="#m-conv-lines"/);
  assert.doesNotMatch(entry, /pull\/\d/, 'no PR is cited before it exists');
  const upstream = changes.slice(changes.indexOf('<h3 id="change-upstream-sync">'), changes.indexOf('<h3 id="change-vertx-d">'));
  assert.doesNotMatch(upstream, /Solved segments|mesh readout/i, 'the fork readouts are not listed under Koen’s upstream changes');
  // the footer: Koen's disclosure first; in Joeri's list the item after the steering readout, four-port and
  // current-phase releases names the readouts and links their evidence
  const footer = html.slice(html.indexOf('ON9PK Koen Van den Heuvel · Original app'), html.indexOf('</footer>'));
  assert.ok(footer.indexOf('ON9PK Koen') < footer.indexOf('ON6URE Joeri Van Dooren · RF.Guru development'), 'Koen first');
  const items = footer.slice(footer.indexOf('ON6URE Joeri Van Dooren · RF.Guru development')).split('<li>').slice(1).map(x => x.split('</li>')[0]);
  // releases made since stand above the steering readout in Joeri's list, newest first, each with its link
  // (tests/maa-ground-docs.test.js names the newest)
  const s = items.findIndex(x => /^Added a steering readout to the four-port drive study/.test(x));
  assert.ok(s >= 0, 'the steering readout release in Joeri’s list');
  for (const x of items.slice(0, s)) assert.match(x, /<a href="[^"]+" target="_blank" rel="noopener">/, 'a release made since: ' + x.slice(0, 60));
  assert.match(items[s + 1], /^Added an optional four-port drive study/, 'then the four-port release');
  assert.match(items[s + 2], /^Added the current phase of each source/, 'then the current-phase release');
  const item = items[s + 3];
  assert.match(item, /^Added readouts of the mesh Koen’s solver actually solved, as a diagnostic, not a fix\./);
  assert.match(item, /Six bundled examples are therefore Unavailable where the\s+check said Converged: their transmission line ends at the centre of a wire/);
  const hrefs = [...item.matchAll(/href="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(hrefs, [PR, 'help.html#change-mesh-diagnostics', 'help.html#m-conv', evidenceLink('tests/convergence-browser.test.js'), evidenceLink('tests/convergence-run.test.js')]);
  for (const href of hrefs) assert.ok(resolves(href), 'footer link resolves: ' + href);
  assert.match(item, /href="https:\/\/github\.com\/Guru-RF\/sommerwire\/pull\/92" target="_blank" rel="noopener">Readouts PR #92<\/a>/);
  assert.doesNotMatch(item, /version \d/, 'no version');
});
