/* topology.js ships wherever the app's browser files ship, and what it does is written down where a user or another
 * lane looks for it: the page, the MCP loader, the hosted container image and its deploy bundle; the README (the
 * SWTopology API and signature for the convergence lane), the Help tab and the MCP README.
 * Run from the repository root:  node --test tests/ */
const test = require('node:test');
const assert = require('node:assert/strict');
const { evidenceLink } = require('./evidence-links');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
function section(text, start, end) {
  const i = text.indexOf(start), j = text.indexOf(end, i + start.length);
  assert.ok(i >= 0 && j > i, 'section ' + start);
  return text.slice(i, j);
}

test('topology.js is one of the app\'s browser files: same licence line, no dependency, loaded by the page after the engine', () => {
  const src = read('topology.js');
  assert.equal(src.split('\n')[0], read('engine.js').split('\n')[0], 'the licence line of the other browser files');
  assert.match(src.split('\n')[0], /Copyright \(c\) 2026 ON9PK Koen Van den Heuvel, Copyright \(c\) 2026 ON6URE Joeri Van Dooren \(RF\.Guru\)\. MIT License/);
  assert.doesNotMatch(src, /\brequire\(|\bimport\s|\bfetch\(|XMLHttpRequest|localStorage|document\.|window\./, 'no dependency, no network, no storage, no DOM');
  assert.match(read('index.html'), /<script src="engine\.js"><\/script>\n<script src="topology\.js"><\/script>/);
  // the solver worker is the engine alone, as before: the report is made on the page, beside the geometry summary
  assert.doesNotMatch(section(read('index.html'), 'function startWorker', 'function job'), /topology/);
});

test('wherever share.js is listed as a runtime file, topology.js is listed too: MCP loader, container image, deploy bundle, runbook', () => {
  assert.match(read('mcp/src/app.js'), /const FILES = \['engine\.js', 'structgen\.js', 'hexgen\.js', 'efhwgen\.js', 'share\.js', 'topology\.js'\];/);
  assert.match(read('Dockerfile'), /^COPY --chown=root:root index\.html engine\.js structgen\.js hexgen\.js efhwgen\.js share\.js topology\.js \.\/$/m);
  assert.match(read('.dockerignore'), /^!share\.js\n!topology\.js$/m);
  assert.match(read('deploy/cloudrun/lib.sh'), /index\.html engine\.js structgen\.js hexgen\.js efhwgen\.js share\.js topology\.js mcp\/package\.json/);
  assert.match(read('deploy/cloudrun/RUNBOOK.md'), /`efhwgen\.js`, `share\.js` and `topology\.js`/);
  assert.match(read('mcp/README.md'), /`efhwgen\.js`, `share\.js` and `topology\.js` unchanged into a `vm`/);
  // every file the loader names exists in the repository root
  const files = /const FILES = \[([^\]]+)\]/.exec(read('mcp/src/app.js'))[1].split(',').map(s => s.trim().replace(/'/g, ''));
  for (const f of files) assert.ok(fs.existsSync(path.join(ROOT, f)), f);
  // Check the existing hosted limits and the exact tool list for this checkout.
  assert.match(read('mcp/src/http-budget.js'), /requests: 8,\s+bodyMs: 5000,\s+exchangeMs: 25000,\s+solveMs: 15000,\s+workerHeapMb: 192,\s+solveBurst: 4,\s+solveRefillMs: 5000,\s+solveSegments: 1200,\s+solveWork: 2_000_000_000,\s+validateSegments: 32000,\s+validateTotalSegments: 100000/);
  assert.deepEqual([...read('mcp/src/tools.js').matchAll(/server\.registerTool\('([a-z_]+)'/g)].map(m => m[1]), ['validate_model', 'solve', 'share_link', 'export_maa', 'export_touchstone_band']);
});

test('README: the feature, the section with the two reproductions, the opt-in, the built-in decision and the SWTopology API', () => {
  const readme = read('README.md');
  assert.match(readme, /^- \*\*Junction report\*\*/m);
  const sec = section(readme, '## Electrical topology and junction diagnostics', '\n## ');
  // the API the convergence lane uses, by name
  for (const name of ['SWTopology.analyze(model, f, opts)', 'SWTopology.ofMesh(model, mesh, opts)', 'SWTopology.signature(model, f', 'SWTopology.compare(a, b)', 'SWTopology.across(model, freqs', 'MM.solvedMesh(model, f'])
    assert.ok(sec.includes(name), name);
  assert.match(sec, /swt1/); assert.match(sec, /N\|w1e\+w2b\|2/); assert.match(sec, /FNV-1a/);
  // the numbers of the two reproductions
  assert.match(sec, /708\.83 − j2563\.15/); assert.match(sec, /743\.50 − j2517\.79/);
  assert.match(sec, /0\.050 mm/); assert.match(sec, /32\.66 − j118\.79/); assert.match(sec, /5\.95 − j81\.39/);
  assert.match(sec, /`junctions: 'explicit'`/); assert.match(sec, /Sommerwire JUNCTIONS: explicit/);
  assert.match(sec, /not changed|left as it is|unchanged/i);
  for (const f of ['tests/topology.test.js', 'tests/topology-explicit.test.js', 'tests/topology-builtins.test.js', 'tests/topology-optin.test.js', 'tests/topology-browser.test.js', 'mcp/test/topology.test.js'])
    assert.ok(sec.includes('(' + evidenceLink(f) + ')'), f);
  assert.match(section(readme, '## Repository layout', '## Acknowledgements'), /engine\.js, topology\.js,/);
  assert.match(section(readme, '## Limitations', '## Repository layout') + sec, /overlap/i, 'the parallel-overlap limit is said');
});

test('Help: the Geometry box rows, the Calculate-tab choice, the Junctions section, the DX Commander note and a dated What changed entry', () => {
  const help = read('help.html');
  const box = section(help, '<h3 id="h-geomsum">', '<h3 id="h-geometry">');
  assert.match(box, /<li><b>Junctions<\/b>:/); assert.match(box, /<li><b>Open ends<\/b>:/); assert.match(box, /<b>Junction warnings<\/b>/);
  assert.match(section(help, '<h3 id="h-calc">', '<h3 id="h-pattern">'), /<li><b>Junctions<\/b>: where wires are joined\. <b>Mesh nodes \(default\)<\/b>.*<b>Wire ends only<\/b>.*<a href="#m-junctions">/);
  const m = section(help, '<h3 id="m-junctions">', '<h3 id="m-ground">');
  assert.match(m, /0\.01 mm/); assert.match(m, /never joins, moves or splits/); assert.match(m, /<b>Wire ends only<\/b>/); assert.match(m, /Sommerwire JUNCTIONS: explicit/);
  assert.match(section(help, '<h2 id="h-open">', '<h2 id="h-refs">'), /<b>DX Commander file<\/b>[^<]*\(the built-in fed against the ground\).*near miss.*left as it was/);
  const changes = section(help, '<h2 id="h-changes">', '<h2 id="h-licence">');
  assert.match(changes, /<h3 id="change-junctions">\d{4}-\d{2}-\d{2} · Junction report and junctions at wire ends only<\/h3>/);
  assert.ok(changes.indexOf('id="change-junctions"') < changes.indexOf('id="change-efhw4020"'), 'newest first');
  // the page's own words for the choice are the ones Help uses
  const html = read('index.html');
  assert.match(html, /<option value="legacy">Mesh nodes \(default\)<\/option><option value="explicit">Wire ends only<\/option>/);
});

test('MCP README: the optional model field and the topology output of validate_model and solve', () => {
  const doc = read('mcp/README.md');
  assert.match(doc, /`boom`, `bands`, `comment`, `junctions`\)/);
  assert.match(doc, /\| `validate_model` \|[^\n]*`topology`/); assert.match(doc, /\| `solve` \|[^\n]*`topology`/);
  for (const k of ['`rule`', '`signature`', '`stable`', '`signatures`', '`junctions`', '`open_ends`', '`warnings`', '`advisories`', '`truncated`', '`approximate`'])
    assert.ok(doc.includes(k), k);
  assert.match(doc, /"junctions": "explicit"/);
});
