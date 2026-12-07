/* Runtime files of the accuracy features, for the static site (the repository root is the site), the workers of the
 * page and the MCP server. Run from the repository root:  node --test tests/
 *
 * 1. Every script the page loads is a file of the repository root, loaded in the order its code needs.
 * 2. The worker of the convergence card is built from files the page also loads, with the junction report's file
 *    before the check: with it the check reads the junction report's graph, without it its own stand-in.
 * 3. The solve worker is engine.js and the worker code of index.html, nothing else, also for a model with the
 *    junction rule and a measured load.
 * 4. The MCP server reads a subset of the page's files, and no package was added anywhere. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const A = require('./fixtures/integration-app');
const FX = require('./fixtures/convergence-fixtures');

const ROOT = A.ROOT, html = A.html;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SCRIPTS = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
const SOURCES = JSON.parse(/SWConvergenceUI\.mount\(\{[^\n]*sources: (\[[^\]]*\])/.exec(html)[1].replace(/'/g, '"'));
const F = 14.175;
const ZF = [[13.9, 4, -160], [14.0, 5, -110], [14.1, 6, -55], [14.2, 8, 10], [14.3, 11, 70], [14.4, 15, 140]];
// the numeric model of tests/integration-mixed-model.test.js: wire ends only, a fixed resistor and a measured load
const MIXED = () => Object.assign(FX.freeSpace([FX.wire(-5.1, 0, 10, 0, 0, 10, 10), FX.wire(0, 0, 10, 5.1, 0, 10, 10), FX.wire(1.02, 0, 10, 1.02, 0, 8, 6)], [{ pos: 'w1e', phase: 0, mag: 1 }]),
  { loads: [{ pos: 'w1c', type: 1, L: 0, C: 0, Q: 0, Qc: 0, Cp: 0, R: 12, X: 0 }, { pos: 'w2c', type: 3, L: 0, C: 0, Q: 0, Qc: 0, Cp: 0, R: 0, X: 0, zf: ZF }], junctions: 'explicit' });

test('every script the page loads is a file of the repository root, in the order its code needs', () => {
  assert.deepEqual(SCRIPTS, ['engine.js', 'topology.js', 'closemesh.js', 'feednet.js', 'hexgen.js', 'structgen.js', 'efhwgen.js', 'share.js', 'convergence.js', 'convergence-ui.js', 'fourport.js', 'fourport-ui.js']);
  for (const f of SCRIPTS) {
    assert.ok(/^[a-z-]+\.js$/.test(f), f + ' is a file beside index.html, on the same origin');
    const st = fs.lstatSync(path.join(ROOT, f));
    assert.ok(st.isFile() && !st.isSymbolicLink() && st.size > 0, f);
  }
  // no script of another origin, and no module or importScripts that would fetch one
  assert.doesNotMatch(html, /<script[^>]+src="(?:https?:)?\/\//);
  for (const f of SCRIPTS) assert.doesNotMatch(read(f), /importScripts\(|\bimport\s*\(|^\s*import\s/m, f);
  // each file finds what it needs already loaded: engine first, the junction report before the check, the card last
  const at = f => SCRIPTS.indexOf(f);
  assert.equal(at('engine.js'), 0);
  assert.ok(at('topology.js') < at('convergence.js') && at('convergence.js') < at('convergence-ui.js'));
  assert.ok(at('fourport.js') < at('fourport-ui.js'), 'the four-port study before its card');
  assert.ok(at('engine.js') < at('closemesh.js'), 'the close-wire warning reads the mesh the engine builds');
  assert.ok(at('feednet.js') < at('share.js'), 'the measured-table import is there when a link is opened');
  // the only requests the new scripts make are for the page's own files: each card fetches its worker's sources
  const fetches = SCRIPTS.filter(f => /\bfetch\(/.test(read(f)));
  assert.deepEqual(fetches, ['convergence-ui.js', 'fourport-ui.js']);
  for (const f of fetches) assert.match(read(f), /sources\.map\(src => fetch\(src\)/, f);
  assert.doesNotMatch(SCRIPTS.map(read).join('\n'), /XMLHttpRequest|WebSocket|sendBeacon|EventSource/);
});

test('the worker of the convergence card: the page\'s own files, the junction report before the check; that file decides which graph is read', () => {
  assert.deepEqual(SOURCES, ['engine.js', 'topology.js', 'convergence.js']);
  assert.ok(SOURCES.every(f => SCRIPTS.includes(f)), 'every source is a script of the page, so the fallback in the page computes the same');
  // the worker as the card builds it, in a context of its own, given one job
  const serve = sources => {
    const out = [], self = { postMessage: m => out.push(m) }, ctx = vm.createContext({ self, performance });
    vm.runInContext(A.SWConvergenceUI.workerSource.apply(null, sources.map(read)), ctx, { filename: 'convergence worker' });
    return job => { out.length = 0; self.onmessage({ data: Object.assign({ kind: 'convergence', run: 1 }, job) }); return A.plain(out[out.length - 1]); };
  };
  const tee = FX.tee({ main: -1, feed: -1, branch: -1 });
  const withReport = serve(SOURCES)({ model: tee, f: F, options: {} });
  assert.equal(withReport.done, true); assert.equal(withReport.error, undefined);
  assert.equal(withReport.report.graph, 'topology');
  assert.equal(withReport.report.verdict, 'topology-changed');
  assert.deepEqual(withReport.report.levels[1].diff, ['level 1 only: w3b on w2', 'level 2 only: w3b open']);
  // the same job in this process, where all the page's scripts are loaded: the same report
  const here = A.SWConvergence.run(tee, F);
  assert.deepEqual(withReport.report.levels.map(l => [l.unknowns, l.equivalent, l.signature, l.sources[0].R, l.sources[0].X]), here.levels.map(l => [l.unknowns, l.equivalent, l.signature, l.sources[0].R, l.sources[0].X]));
  // without topology.js the worker would fall back to the check's stand-in: other words, and no junction report behind them
  const alone = serve(['engine.js', 'convergence.js'])({ model: tee, f: F, options: {} });
  assert.equal(alone.report.graph, 'provisional');
  assert.equal(alone.report.verdict, 'topology-changed');
  assert.match(alone.report.levels[1].diff.join(' '), /level 1 only: w2 interior \+ w3 start/);
  // the worker keeps the junction rule and the table of a mixed model, and refuses a targeted run it cannot keep them in
  const mixed = serve(SOURCES)({ model: MIXED(), f: F, options: { window: { from: 13.8, to: 14.3 } } });
  assert.equal(mixed.report.verdict, 'converged');
  assert.ok(mixed.report.levels.every(l => l.equivalent && l.signature.includes('\nN|w3b|1|O')));
  assert.deepEqual(mixed.report.resonance.reasons, ['Load 2 (w2c): the measured Z(f) table covers 13.9 to 14.4 MHz; 13.8 MHz is outside it. Measured data is not extrapolated. The resonance window must lie inside the table.']);
  const pieces = serve(SOURCES)({ model: Object.assign(FX.tee({ main: 20, feed: -1, branch: -1 }), { junctions: 'explicit' }), f: F, options: { policy: 'targeted' } });
  assert.equal(pieces.report.verdict, 'unavailable'); assert.equal(pieces.report.piecesFault, true); assert.equal(pieces.report.levels.length, 1);
});

test('the solve worker is engine.js and the worker code of index.html alone, also for the junction rule and a measured load', () => {
  assert.match(html, /const src = await \(await fetch\('engine\.js'\)\)\.text\(\);\n\s*workerUrl = URL\.createObjectURL\(new Blob\(\[src \+ '\\n' \+ WORKER_SRC\]/);
  const workerSrc = A.section('const WORKER_SRC = `', '`;\nlet worker').slice('const WORKER_SRC = `'.length);
  assert.doesNotMatch(workerSrc, /SWTopology|SWFeed|SWConvergence|SWShare/, 'the worker code names no other file\'s API');
  // engine.js and that code in a context of their own, answering one calculation as the page asks for it
  const out = [], self = { postMessage: m => out.push(m) }, ctx = vm.createContext({ self, performance });
  vm.runInContext(read('engine.js') + '\n' + new Function('return `' + workerSrc + '`;')(), ctx, { filename: 'solve worker' });
  const ask = (model, f) => { out.length = 0; self.onmessage({ data: { id: 1, kind: 'calc', model, f, want: { cuts: false, grid: false } } }); return A.plain(out[out.length - 1]); };
  const done = ask(MIXED(), F);
  assert.equal(done.ok, true, JSON.stringify(done).slice(0, 300));
  const z = A.MM.solve(MIXED(), F).sources[0], legacy = Object.assign(MIXED(), { junctions: undefined });
  assert.deepEqual([done.data.R, done.data.X], [z.R, z.X], 'the rule and the table, as the engine solves them here');
  assert.ok(Math.abs(A.MM.solve(legacy, F).sources[0].X - z.X) > 5, 'the rule was in force');
  assert.deepEqual(done.data.power.loads.items.map(l => [l.index, l.pos, l.connected]), [[0, 'w1c', true], [1, 'w2c', true]]);
  assert.deepEqual(done.data.power, A.result(MIXED(), F).out.power, 'the account the page shows');
  // outside the table the worker answers with the solver's refusal
  const refused = ask(MIXED(), 14.6);
  assert.equal(refused.ok, false);
  assert.equal(refused.error, 'Load 2 (w2c): the measured Z(f) table covers 13.9 to 14.4 MHz; 14.6 MHz is outside it. Measured data is not extrapolated.');
});

test('the MCP server reads a subset of the page\'s files, and no package was added anywhere', () => {
  const loader = JSON.parse(/const FILES = (\[[^\]]*\]);/.exec(read('mcp/src/app.js'))[1].replace(/'/g, '"'));
  assert.ok(loader.every(f => SCRIPTS.includes(f)), 'the server loads only what the page loads');
  assert.deepEqual(SCRIPTS.filter(f => !loader.includes(f)), ['closemesh.js', 'feednet.js', 'convergence.js', 'convergence-ui.js', 'fourport.js', 'fourport-ui.js'], 'the close-wire warning, the table import dialog, the convergence check and the four-port study are of the page only');
  // the measured load itself is in engine.js and share.js, which the server has
  assert.match(read('engine.js'), /measuredZ, checkZf/);
  assert.match(read('share.js'), /MMx\(\)\.checkZf\(/);
  const pkg = JSON.parse(read('mcp/package.json')), lock = JSON.parse(read('mcp/package-lock.json'));
  assert.deepEqual(pkg.dependencies, { '@modelcontextprotocol/server': '2.4.0', zod: '4.6.7' });
  assert.deepEqual(pkg.devDependencies, { '@modelcontextprotocol/client': '2.4.0' });
  assert.deepEqual(lock.packages[''].dependencies, pkg.dependencies);
  assert.deepEqual(lock.packages[''].devDependencies, pkg.devDependencies);
  assert.ok(!fs.existsSync(path.join(ROOT, 'package.json')) && !fs.existsSync(path.join(ROOT, 'node_modules')), 'the page has no packages');
  // the page's scripts stand alone: nothing is required at run time (the export guards for tests aside)
  for (const f of SCRIPTS) assert.doesNotMatch(read(f), /\brequire\(/, f);
});
