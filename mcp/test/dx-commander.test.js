// DX Commander catalogue over MCP (validation/dx-commander): the six presets and the two older DX Commander verticals by
// name, an old saved link, the stdio solve against the stored study, a share link, and the hosted guard on one frequency
// at a time. The guard (src/http-budget.js) is not changed: every band of every preset fits except the Nebula from
// 7.1 MHz up, which the hosted service refuses before solving (documented). Simulated figures, not measurements.
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { connect, call, ROOT } from './helpers.js';
import { createHttpServer, httpConfig } from '../src/http-server.js';
import { checkMesh } from '../src/http-budget.js';
import { resolveSource, prepare, SWShare, app } from '../src/core.js';

const plain = v => JSON.parse(JSON.stringify(v));
const study = JSON.parse(readFileSync(path.join(ROOT, 'validation/dx-commander/results.json'), 'utf8'));
const NAMES = ['DX Commander Classic, 40–10 m', 'DX Commander Signature 9, 40–10 m', 'DX Commander Expedition, 40–10 m',
  'DX Commander Expedition speed build, 40/20/15/10 m', 'DX Commander Rapide, 30–10 m', 'DX Commander Nebula 18 m, 80–17 m'];
const LEGACY = ['DX Commander vertical, fed against the ground', 'DX Commander vertical, 16 × 5 m radials'];
const SPEED = NAMES[3], NEBULA = NAMES[5];
const REFUSED = { [NEBULA]: [7.1, 10.125, 14.175, 18.118, 21.225] };
const fixture = f => readFileSync(path.join(ROOT, 'tests', 'fixtures', f), 'utf8').trim();
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, what + ': ' + a + ' vs ' + b);
const band = (name, f) => study.presets.find(p => p.name === name).bands.find(b => b.f === f);

let S;
test.before(async () => { S = await connect(); });
test.after(async () => { await S.close(); });

test('the stored study is the catalogue: six presets, IDs 51-56, in order', () => {
  assert.deepEqual(study.presets.map(p => [p.id, p.name]), NAMES.map((n, i) => [51 + i, n]));
});

test('tools: every model tool takes the six presets and both older DX Commander verticals by name', async () => {
  const { tools } = await S.client.listTools();
  for (const t of tools.filter(t => t.name !== 'export_touchstone_band')) for (const n of NAMES.concat(LEGACY)) assert.ok(t.inputSchema.properties.example.enum.includes(n), t.name + ': ' + n);
});

test('stdio solve (simulation): each preset at its lowest band matches the stored study; no warnings', async () => {
  for (const name of NAMES) {
    const f = study.presets.find(p => p.name === name).bands[0].f;
    const { isError, data } = await call(S.client, 'solve', { example: name, include_bands: false });
    assert.equal(isError, false, name);
    assert.equal(data.kind, 'simulation');
    assert.deepEqual(data.frequencies, [f], name + ': opens on its lowest band');
    const r = data.results[0], b = band(name, f);
    near(r.R, b.R, 1e-6, name + ' R'); near(r.X, b.X, 1e-6, name + ' X'); near(r.swr, b.swr, 1e-6, name + ' SWR');
    assert.deepEqual(r.warnings, [], name);
    assert.equal(r.flags.perfect_mirror_fallback, false);
    assert.deepEqual(data.topology.warnings, [], name + ': junction report');
  }
});

test('legacy: the ID 32 link saved before the catalogue and the built-in name give the same model and solve', async () => {
  const link = fixture('dx-commander-16-radials.share');
  const a = await call(S.client, 'solve', { share_link: link, include_bands: false });
  const b = await call(S.client, 'solve', { example: LEGACY[1], include_bands: false });
  assert.equal(a.isError, false); assert.equal(b.isError, false);
  assert.deepEqual([a.data.results[0].R, a.data.results[0].X], [b.data.results[0].R, b.data.results[0].X]);
  const fromLink = prepare(await resolveSource({ share_link: link })), fromName = prepare(await resolveSource({ example: LEGACY[1] }));
  assert.deepEqual(fromLink.num, fromName.num, 'the same solver input');
  const grounded = prepare(await resolveSource({ share_link: fixture('topology-dx-commander-grounded.share') }));
  assert.deepEqual(grounded.num, prepare(await resolveSource({ example: LEGACY[0] })).num, 'ID 31 too');
});

test('share_link: a DX Commander preset link carries the preset and its bands', async () => {
  const { isError, data } = await call(S.client, 'share_link', { example: SPEED });
  assert.equal(isError, false);
  const s = await SWShare.decode(data.fragment), ex = app.EXAMPLES.find(e => e.name === SPEED);
  assert.deepEqual(plain(s.model), plain(SWShare.sanitize({ model: plain(app.buildExample(ex)) }).model));
  assert.deepEqual(plain(s.model.bands), [7.1, 14.175, 21.225, 28.5]); assert.equal(s.calcFreq, 7.1);
});

test('hosted guard, one frequency at a time: every preset and band fits except the Nebula from 7.1 MHz up', async () => {
  for (const p of study.presets) {
    const q = prepare(await resolveSource({ example: p.name }));
    for (const { f } of p.bands) {
      const refused = (REFUSED[p.name] || []).includes(f);
      if (refused) assert.throws(() => checkMesh(q.num, [f], { solve: true }), /work budget/, p.name + ' ' + f);
      else assert.doesNotThrow(() => checkMesh(q.num, [f], { solve: true }), p.name + ' ' + f);
    }
    assert.throws(() => checkMesh(q.num, p.bands.map(b => b.f), { solve: true }), /work budget/, p.name + ': all bands in one hosted call are refused');
  }
});

async function hosted(t) {
  const config = httpConfig({});
  const server = createHttpServer(config);
  server.listen(0, config.bind);
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  const client = new Client({ name: 'sommerwire-dx-test', version: '1.0.0' }, { versionNegotiation: { mode: 'legacy' } });
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', `http://127.0.0.1:${server.address().port}`)));
  t.after(() => client.close());
  return client;
}

test('hosted HTTP: the speed build at 14.175 MHz and the Nebula at 3.6 MHz solve; the Nebula at 7.1 MHz is refused', { timeout: 60000 }, async t => {
  const client = await hosted(t);
  for (const [name, f] of [[SPEED, 14.175], [NEBULA, 3.6]]) {
    const r = await call(client, 'solve', { example: name, frequency: f, include_bands: false });
    assert.equal(r.isError, false, name + ' ' + f + ': ' + JSON.stringify(r.data.error));
    near(r.data.results[0].R, band(name, f).R, 1e-6, name + ' hosted R'); near(r.data.results[0].X, band(name, f).X, 1e-6, name + ' hosted X');
  }
  const refused = await call(client, 'solve', { example: NEBULA, frequency: 7.1, include_bands: false });
  assert.equal(refused.isError, true);
  assert.match(refused.data.error, /hosted solve work budget[^]*local stdio/);
});
