// The accuracy features together through the MCP tools: one model with junctions at wire ends only, a fixed resistor
// and a measured Z(f) load. Each feature has its own test file here; this one holds what only the combination can
// get wrong, and what the standalone server and the container image must have to run it:
// 1. The four tools on that model, over stdio: the page's own figures, the rule in force in the solve that reads the
//    table, and the loss of that same solve on the table load.
// 2. A band or frequency outside the table is refused by name, with either junction rule; the junction report of that
//    frequency is still made.
// 3. share_link and export_maa carry both fields, and a model opened from either solves to the same figures.
// 4. The hosted entry point gives the same results, with the same tools and the same bounds; the convergence check is
//    not a tool and no code of it is on the server.
// 5. Runtime files: what the loader reads is what the Dockerfile copies, .dockerignore lets through and the deploy
//    check lists, and a tree of only those files serves the same answers as this checkout.
import { cases as touchstoneCases } from '../../touchstone/catalog.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { connect, call, appForParity, ROOT, MCP_DIR } from './helpers.js';
import { createHttpServer, httpConfig } from '../src/http-server.js';
import { HTTP_BUDGET } from '../src/http-budget.js';
import { BUDGET } from '../src/core.js';

const P = appForParity();
createRequire(import.meta.url)(path.join(ROOT, 'topology.js'));
const { MM } = P, T = globalThis.SWTopology;
const plain = v => JSON.parse(JSON.stringify(v));
let S;
test.before(async () => { S = await connect(); });
test.after(async () => { await S.close(); });

const F = 14.175;
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ': got ' + a + ', expected ' + b + ' ± ' + tol);
const w = (x1, y1, z1, x2, y2, z2, seg) => ({ x1, y1, z1, x2, y2, z2, r: 1, seg });
const ZF = [[13.9, 4, -160], [14.0, 5, -110], [14.1, 6, -55], [14.2, 8, 10], [14.3, 11, 70], [14.4, 15, 140]];
const PLANE = 'At the two leads, SOL at the fixture';
const OUTSIDE = f => 'Load 2 (w2c): the measured Z(f) table covers 13.9 to 14.4 MHz; ' + f + ' MHz is outside it. Measured data is not extrapolated.';
// A dipole of two wires fed where they meet, a fixed resistor in one arm and a measured part in the other, and a
// stub whose begin rests on a mesh node inside w2: joined by the default rule, open with wire ends only.
// Free space, lossless wire. The band 14.6 MHz is outside the table.
const MIXED = extra => Object.assign({ name: 'Mixed', freq: F, wires: [w(-5.1, 0, 10, 0, 0, 10, 10), w(0, 0, 10, 5.1, 0, 10, 10), w(1.02, 0, 10, 1.02, 0, 8, 6)],
  sources: [{ pos: 'w1e', phase: 0, mag: 1 }], loads: [{ pos: 'w1c', type: 1, R: 12, X: 0 }, { pos: 'w2c', type: 3, zf: ZF, plane: PLANE }],
  ground: { type: 0 }, junctions: 'explicit', bands: [14.05, 14.2, 14.6] }, extra);
const LEGACY = () => { const m = MIXED(); delete m.junctions; return m; };
// what leaves a tool, without the times it took
const steady = v => JSON.parse(JSON.stringify(v, (k, x) => (k === 'ms' || k === 'elapsed_ms' ? undefined : x)));
const i2 = (res, pos) => { const h = MM.locate(res.mesh, pos).half; return res.halfRe[h] * res.halfRe[h] + res.halfIm[h] * res.halfIm[h]; };

/* ---------- 1. the four tools on the mixed model ---------- */
test('validate_model: the rule, the table and the band the table does not cover, without a solve', async () => {
  const { isError, data } = await call(S.client, 'validate_model', { model: MIXED() });
  assert.equal(isError, false, JSON.stringify(data).slice(0, 300));
  assert.deepEqual(data.frequencies, [F, 14.05, 14.2, 14.6]);
  assert.equal(data.model.junctions, 'explicit');
  assert.deepEqual(data.model.loads[1], { pos: 'w2c', type: 3, zf: ZF, plane: PLANE });
  assert.ok(!('zf' in data.model.loads[0]) && !('plane' in data.model.loads[0]));
  // the junction report is the browser file's own, on the solver input the page would make
  const num = P.numeric(MIXED()), report = T.analyze(num, F);
  assert.equal(num.junctions, 'explicit'); assert.deepEqual(num.loads[1].zf, ZF);
  assert.equal(data.topology.rule, 'explicit');
  assert.equal(data.topology.signature, report.signature);
  assert.deepEqual(data.topology.counts, { junctions: 1, open_ends: 4, warnings: 0, advisories: 1, house_junctions: 0, house_open_ends: 0 });
  assert.deepEqual(data.topology.advisories.map(a => [a.code, a.short]), [['open-tee', 'w3b on w2, open']]);
  assert.deepEqual(data.notes.filter(n => /measured Z\(f\) table covers/.test(n)), [OUTSIDE(14.6) + ' That frequency will not be solved.']);
});

test('solve: the page\'s figures for the rule and the table together, and on the table load the loss of that same solve', async () => {
  const { isError, data } = await call(S.client, 'solve', { model: MIXED() });
  assert.equal(isError, false, JSON.stringify(data).slice(0, 300));
  assert.deepEqual(data.frequencies, [F, 14.05, 14.2, 14.6]);
  const num = P.numeric(MIXED());
  for (const [k, f, R] of [[0, F, 7.5], [1, 14.05, 5.5], [2, 14.2, 8]]) {
    const r = data.results[k], res = MM.solve(num, f), z = res.sources[0];
    assert.equal(r.f, f);
    assert.equal(r.R, z.R, 'R at ' + f); assert.equal(r.X, z.X, 'X at ' + f);
    assert.deepEqual(r.warnings, res.warnings);
    // the account is the page's, of this solve
    const a = MM.analyzeSolved(res, num), sum = MM.patternSummary(a, num);
    assert.deepEqual(r.power, plain(MM.power.budget(res, num, { sky: sum.skyPower, pat: a.pat })), 'the account at ' + f);
    assert.deepEqual(r.power.loads.items.map(l => [l.index, l.pos, l.connected]), [[0, 'w1c', true], [1, 'w2c', true]]);
    near(r.power.loads.items[0].power / (0.5 * 12 * i2(res, 'w1c')), 1, 1e-12, 'the fixed resistor at ' + f);
    near(r.power.loads.items[1].power / (0.5 * R * i2(res, 'w2c')), 1, 1e-12, 'the measured load at ' + f + ' with R = ' + R);
    near(r.power.loads.share + r.power.radiated.share, 1, 0.005, 'closure at ' + f);
    assert.deepEqual(r.power.flags, []);
  }
  // the rule was in force in these solves: the default rule joins the stub and gives another antenna
  const legacy = await call(S.client, 'solve', { model: LEGACY(), include_bands: false });
  assert.equal(legacy.data.topology.rule, 'legacy');
  assert.deepEqual(legacy.data.topology.warnings.map(x => x.code), ['mesh-junction']);
  assert.ok(Math.hypot(legacy.data.results[0].R - data.results[0].R, legacy.data.results[0].X - data.results[0].X) > 5, 'two antennas');
  const zl = MM.solve(P.numeric(LEGACY()), F).sources[0];
  assert.equal(legacy.data.results[0].R, zl.R); assert.equal(legacy.data.results[0].X, zl.X);
  // the wire-end currents say the same: nothing enters the stub where the rule keeps it open, and the mesh joint carries current
  const ends = async model => (await call(S.client, 'solve', { model, include_bands: false, include_branch_currents: true })).data.results[0].branch_currents.wires.find(x => x.id === 'w3');
  const open = await ends(MIXED()), joined = await ends(LEGACY());
  assert.deepEqual([open.begin.amps, open.end.amps], [0, 0]);
  assert.ok(joined.begin.amps > 1e-3 && joined.end.amps === 0, JSON.stringify(joined));
  // what is assumed is said for both
  assert.ok(data.assumptions.some(a => /^Load 2 \(w2c\) is a measured Z\(f\) table as given: 6 rows, 13\.9 to 14\.4 MHz/.test(a) && /not a transformer and not a mixed-mode choke/.test(a)), JSON.stringify(data.assumptions));
  assert.ok(data.assumptions.some(a => /^Junctions at wire ends only \("junctions": "explicit"\)/.test(a)));
  assert.ok(data.assumptions.includes('1 lumped load(s) as entered (ideal components with the stated Q).'));
});

/* ---------- 2. outside the table ---------- */
test('a band outside the table is refused by name while the others are solved; the junction report still covers it', async () => {
  for (const model of [MIXED(), LEGACY()]) {
    const { isError, data } = await call(S.client, 'solve', { model });
    assert.equal(isError, false);
    assert.deepEqual(data.results[3], { f: 14.6, error: OUTSIDE(14.6) });
    assert.ok(data.results.slice(0, 3).every(r => Number.isFinite(r.R) && r.power.passive === true));
    assert.deepEqual(data.topology.signatures.map(s => s.f), [F, 14.05, 14.2, 14.6]);
    assert.equal(data.topology.stable, true);
    const alone = await call(S.client, 'solve', { model, frequency: 14.6 });
    assert.equal(alone.isError, true); assert.deepEqual(alone.data, { ok: false, error: OUTSIDE(14.6) });
  }
});

/* ---------- 3. links and files ---------- */
test('share_link and export_maa carry the rule and the table together, and what is opened from either solves to the same figures', async () => {
  const direct = (await call(S.client, 'solve', { model: MIXED(), include_bands: false })).data.results[0];
  const link = await call(S.client, 'share_link', { model: MIXED() });
  assert.equal(link.isError, false, JSON.stringify(link.data).slice(0, 300));
  assert.ok(link.data.url.startsWith('https://sommerwire.app/#sw=1.') && link.data.url.endsWith(link.data.fragment));
  const opened = (await P.SWShare.decode(link.data.fragment)).model;
  assert.equal(opened.junctions, 'explicit'); assert.deepEqual(opened.loads[1].zf, ZF); assert.equal(opened.loads[1].plane, PLANE);
  const viaLink = await call(S.client, 'solve', { share_link: link.data.url, include_bands: false });
  assert.equal(viaLink.isError, false, JSON.stringify(viaLink.data).slice(0, 300));
  assert.equal(viaLink.data.topology.rule, 'explicit');
  assert.deepEqual([viaLink.data.results[0].R, viaLink.data.results[0].X], [direct.R, direct.X]);
  assert.deepEqual(viaLink.data.results[0].power.loads, direct.power.loads);

  const file = await call(S.client, 'export_maa', { model: MIXED() });
  assert.equal(file.isError, false, JSON.stringify(file.data).slice(0, 300));
  const lines = file.data.maa.split(/\r?\n/);
  assert.equal(lines.filter(l => /Sommerwire JUNCTIONS: explicit/.test(l)).length, 1);
  assert.equal(lines.filter(l => /Sommerwire ZF: 2, /.test(l)).length, ZF.length);
  assert.equal(lines.filter(l => l.includes('Sommerwire ZFPLANE: 2, ' + PLANE)).length, 1);
  assert.equal(file.data.lossless, false);
  assert.ok(file.data.format_loss.some(x => /^Load 2 \(w2c\): MMANA-GAL has no measured Z\(f\) table\. The file gives it a fixed 7\.5 − j6\.25 ohm/.test(x)), JSON.stringify(file.data.format_loss));
  assert.ok(file.data.format_loss.some(x => /^The junction rule "explicit" \(wires joined at wire ends only\) travels as a "Sommerwire JUNCTIONS" comment line/.test(x)));
  const viaFile = await call(S.client, 'solve', { maa: file.data.maa, include_bands: false });
  assert.equal(viaFile.isError, false, JSON.stringify(viaFile.data).slice(0, 300));
  assert.equal(viaFile.data.topology.rule, 'explicit');
  near(viaFile.data.results[0].R, direct.R, 1e-9, 'R from the .maa'); near(viaFile.data.results[0].X, direct.X, 1e-9, 'X from the .maa');
  near(viaFile.data.results[0].power.loads.items[1].power / direct.power.loads.items[1].power, 1, 1e-9, 'the table load from the .maa');
  // the same file without its Sommerwire lines is what MMANA reads: the default rule and a fixed load
  const bare = await call(S.client, 'validate_model', { maa: lines.filter(l => !/Sommerwire (ZF|ZFPLANE|JUNCTIONS)/.test(l)).join('\n') });
  assert.equal(bare.data.topology.rule, 'legacy'); assert.equal(bare.data.model.loads[1].type, 1); assert.ok(!('junctions' in bare.data.model));
});

/* ---------- 4. hosted ---------- */
const hosted = async t => {
  const config = httpConfig({}), server = createHttpServer(config);
  server.listen(0, config.bind);
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  const client = new Client({ name: 'sommerwire-integration-test', version: '1.0.0' }, { versionNegotiation: { mode: 'legacy' } });
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', `http://127.0.0.1:${server.address().port}`)));
  t.after(() => client.close());
  return client;
};

test('hosted: the mixed model gives the stdio results, inside the bounds and with the tools the server had', { timeout: 60000 }, async t => {
  assert.deepEqual({ ...HTTP_BUDGET }, { requests: 8, bodyMs: 5000, exchangeMs: 25000, solveMs: 15000, workerHeapMb: 192, solveBurst: 4, solveRefillMs: 5000, solveSegments: 1200, solveWork: 2_000_000_000,
    validateSegments: 32000, validateTotalSegments: 100000 });
  assert.deepEqual([BUDGET.frequencies, BUDGET.unknowns, BUDGET.messageBytes], [17, 2500, 1024 * 1024]);
  const client = await hosted(t), names = x => x.tools.map(tool => tool.name).sort();
  assert.deepEqual(names(await client.listTools()), ['export_maa', 'export_touchstone_band', 'share_link', 'solve', 'validate_model']);
  assert.deepEqual(names(await S.client.listTools()), ['export_maa', 'export_touchstone_band', 'share_link', 'solve', 'validate_model']);
  assert.deepEqual(Object.keys((await S.client.listTools()).tools.find(x => x.name === 'solve').inputSchema.properties), ['model', 'share_link', 'maa', 'example', 'frequency', 'include_bands', 'include_branch_currents']);
  for (const [tool, args] of [['validate_model', { model: MIXED() }], ['solve', { model: MIXED() }], ['share_link', { model: MIXED() }], ['export_maa', { model: MIXED() }]]) {
    const a = await call(client, tool, args), b = await call(S.client, tool, args);
    assert.equal(a.isError, false, tool + ': ' + JSON.stringify(a.data).slice(0, 300));
    assert.deepEqual(steady(a.data), steady(b.data), tool + ': hosted and stdio');
  }
  const out = await call(client, 'solve', { model: MIXED(), frequency: 14.6 });
  assert.equal(out.isError, true); assert.equal(out.data.error, OUTSIDE(14.6));
});

test('the convergence check is not on the server: no tool, no argument and no code of it; it stays in the browser', () => {
  const dir = path.join(MCP_DIR, 'src'), src = fs.readdirSync(dir).filter(f => f.endsWith('.js')).map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  assert.doesNotMatch(src, /convergence|SWConvergence|feednet\.js/i);
  for (const f of ['convergence.js', 'convergence-ui.js', 'feednet.js']) assert.ok(fs.existsSync(path.join(ROOT, f)), f + ' is a file of the page');
  // the page loads them; the server's loader does not
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  for (const f of ['engine.js', 'topology.js', 'feednet.js', 'share.js', 'convergence.js', 'convergence-ui.js']) assert.ok(html.includes('<script src="' + f + '"></script>'), 'index.html loads ' + f);
});

/* ---------- 5. runtime files ---------- */
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
function runtimeFiles() {
  const loader = JSON.parse(/const FILES = (\[[^\]]*\]);/.exec(read('mcp/src/app.js'))[1].replace(/'/g, '"'));
  const copy = /^COPY --chown=root:root (index\.html[^\n]*) \.\/$/m.exec(read('Dockerfile'))[1].split(/\s+/);
  const ignore = read('.dockerignore').split('\n').filter(l => l.startsWith('!')).map(l => l.slice(1));
  const bundle = /local files=\(([^)]*)\)/.exec(read('deploy/cloudrun/lib.sh'))[1].split(/\s+/).filter(Boolean);
  const brace = /^mcp\/src\/\{([^}]*)\}\.js$/.exec(bundle.find(x => x.startsWith('mcp/src/{')))[1].split(',').map(x => 'mcp/src/' + x + '.js');
  return { loader, copy, ignore, bundle: bundle.filter(x => !x.startsWith('mcp/src/{')).concat(brace) };
}

test('runtime files: the loader, the Dockerfile, .dockerignore and the deploy check name the same files', () => {
  const { loader, copy, ignore, bundle } = runtimeFiles(), sorted = a => a.slice().sort();
  const page = ['index.html'].concat(loader);
  assert.deepEqual(sorted(copy), sorted(page), 'the Dockerfile copies what the loader reads');
  assert.deepEqual(sorted(ignore.filter(x => !x.includes('/') && !['LICENSE', 'mcp', 'touchstone'].includes(x))), sorted(page), '.dockerignore lets through what the loader reads');
  assert.deepEqual(sorted(bundle.filter(x => !x.includes('/') && !['Dockerfile', '.dockerignore', 'LICENSE'].includes(x))), sorted(page), 'the deploy check lists what the loader reads');
  const catalog = ['touchstone/catalog.mjs', ...touchstoneCases.flatMap(entry =>
    entry.files.map(file => 'touchstone/' + entry.directory + '/' + file.name))];
  const directories = touchstoneCases.map(entry => 'touchstone/' + entry.directory);
  assert.deepEqual(sorted(ignore.filter(x => x.startsWith('touchstone/'))), sorted(catalog.concat(directories)));
  assert.deepEqual(sorted(bundle.filter(x => x.startsWith('touchstone/'))), sorted(catalog));
  assert.match(read('Dockerfile'), /^COPY --chown=root:root touchstone \.\/touchstone$/m);
  const src = fs.readdirSync(path.join(MCP_DIR, 'src')).filter(f => f.endsWith('.js')).map(f => 'mcp/src/' + f);
  assert.deepEqual(sorted(ignore.filter(x => x.startsWith('mcp/src/'))), sorted(src), '.dockerignore lets through every server file');
  assert.deepEqual(sorted(bundle.filter(x => x.startsWith('mcp/src/'))), sorted(src), 'the deploy check lists every server file');
  // the page's other scripts are not on the server, and nothing the server loads needs them
  for (const f of ['feednet.js', 'convergence.js', 'convergence-ui.js']) assert.ok(!copy.includes(f) && !ignore.includes(f) && !bundle.includes(f) && !loader.includes(f), f);
  assert.ok(loader.includes('topology.js'), 'the junction report is on the server');
});

test('a tree of only the runtime files serves the mixed model exactly as this checkout does', { timeout: 120000 }, async t => {
  const { copy, ignore } = runtimeFiles();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sommerwire-image-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // what the image holds: the files .dockerignore lets through, and the installed dependencies. Each path it lets through
  // exists (a stale entry, such as a licence folder the MIT move removed, is a packaging error), LICENSE among them
  assert.deepEqual(ignore.filter(x => !fs.existsSync(path.join(ROOT, x))), [], '.dockerignore lets through only paths that exist');
  const files = ignore.filter(x => fs.statSync(path.join(ROOT, x)).isFile());
  assert.ok(files.includes('LICENSE'), 'the image carries the MIT licence text');
  for (const f of files) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.copyFileSync(path.join(ROOT, f), path.join(dir, f)); }
  fs.symlinkSync(path.join(MCP_DIR, 'node_modules'), path.join(dir, 'mcp', 'node_modules'), 'dir');
  assert.deepEqual(fs.readdirSync(dir).filter(f => f.endsWith('.js') || f.endsWith('.html')).sort(), copy.slice().sort(), 'no other script of the page is in the tree');
  // the hosted entry point's modules resolve inside it
  const hostedMods = spawnSync(process.execPath, ['--input-type=module', '-e', 'await import(process.argv[1]); await import(process.argv[2]);', path.join(dir, 'mcp', 'src', 'http-server.js'), path.join(dir, 'mcp', 'src', 'http-budget.js')],
    { cwd: path.join(dir, 'mcp'), env: { PATH: process.env.PATH }, encoding: 'utf8' });
  assert.equal(hostedMods.status, 0, hostedMods.stderr.slice(0, 600));
  // its stdio server against this checkout's, tool by tool
  const client = new Client({ name: 'sommerwire-image-test', version: '0.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(dir, 'mcp', 'src', 'server.js')], cwd: path.join(dir, 'mcp'), env: { PATH: process.env.PATH }, stderr: 'pipe' }));
  t.after(() => client.close());
  const cases = [['export_touchstone_band', { separation_m: 1.75 }], ['validate_model', { model: MIXED() }], ['solve', { model: MIXED() }], ['solve', { model: LEGACY(), include_bands: false }], ['share_link', { model: MIXED() }], ['export_maa', { model: MIXED() }],
    ['solve', { example: 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, flat top', include_bands: false }], ['solve', { model: MIXED(), frequency: 14.6 }]];
  for (const [tool, args] of cases) {
    const a = await call(client, tool, args), b = await call(S.client, tool, args);
    assert.equal(a.isError, b.isError, tool);
    assert.deepEqual(steady(a.data), steady(b.data), tool + ' ' + Object.keys(args).join(',') + ': the tree and the checkout');
  }
  const solved = await call(client, 'solve', { model: MIXED(), include_bands: false });
  assert.equal(solved.data.topology.rule, 'explicit'); assert.equal(solved.data.results[0].power.loads.items[1].pos, 'w2c');
});
