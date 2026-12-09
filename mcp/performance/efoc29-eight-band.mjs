// Standalone performance regression. Run as documented in README.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { call, connect, dipole } from '../test/helpers.js';
import { createHttpServer, httpConfig } from '../src/http-server.js';

const protocol = '2025-11-25';
const example = 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, flat top';
async function listen(t) {
  const config = httpConfig({});
  const server = createHttpServer(config);
  server.listen(0, config.bind);
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  return { url: new URL('http://127.0.0.1:' + server.address().port + '/mcp') };
}

async function sdk(t, url, version = protocol, fetcher) {
  const client = new Client({ name: 'sommerwire-http-test', version: '1.0.0' }, {
    versionNegotiation: { mode: version === protocol ? 'legacy' : { pin: version } }
  });
  const transport = new StreamableHTTPClientTransport(url, { fetch: fetcher });
  await client.connect(transport);
  t.after(() => client.close());
  assert.equal(client.getNegotiatedProtocolVersion(), version);
  assert.equal(transport.sessionId, undefined);
  return client;
}

const untimed = ({ elapsed_ms, results, ...data }) => ({ ...data, results: results.map(({ ms, ...result }) => result) });

// All requests go through the SDK and the actual HTTP listener. Client A intentionally switches
// to a second server for its later requests, which has never received its initialize request.
test('independent clients, replica switch, and real four-tool parity with stdio', { timeout: 30000 }, async t => {
  const a = await listen(t), b = await listen(t);
  let backend = a.url;
  const first = await sdk(t, a.url, protocol, (_url, init) => fetch(backend, init));
  const second = await sdk(t, b.url, '2026-07-28');
  backend = b.url;
  const local = await connect();
  t.after(() => local.close());
  const tools = await first.listTools(), localTools = await local.client.listTools();
  assert.equal(tools.tools.length, 5);
  for (const tool of tools.tools) {
    const localTool = localTools.tools.find(candidate => candidate.name === tool.name);
    if (tool.name === 'share_link') {
      assert.match(tool.description, /encoded in memory/);
      assert.match(localTool.description, /Made locally/);
    }
    assert.deepEqual({ ...tool, description: localTool.description }, localTool);
  }
  assert.deepEqual((await second.listTools()).tools.map(tool => tool.name).sort(), ['export_maa', 'export_touchstone_band', 'share_link', 'solve', 'validate_model']);
  const model = dipole({ name: 'Private test model', comment: 'Private test comment' });
  for (const name of ['validate_model', 'share_link', 'export_maa']) {
    const localResult = await call(local.client, name, { model });
    const remote = await call(second, name, { model });
    assert.equal(remote.isError, false);
    assert.deepEqual(remote.data, localResult.data);
  }
  const link = (await call(first, 'share_link', { model })).data.url;
  const foreignUrl = 'https://example.invalid/never-fetched' + new URL(link).hash;
  assert.equal((await call(second, 'validate_model', { share_link: foreignUrl })).data.name, model.name);
  const args = { example };
  const localSolve = await call(local.client, 'solve', args), remoteSolve = await call(first, 'solve', args);
  assert.equal(remoteSolve.isError, false, JSON.stringify(remoteSolve.data));
  assert.equal(remoteSolve.data.results.length, 8);
  assert.deepEqual(untimed(remoteSolve.data), untimed(localSolve.data));
  const frequencies = [3.6, 7.1, 10.125, 14.175, 18.118, 21.225, 24.94, 28.5];
  assert.deepEqual(remoteSolve.data.frequencies, frequencies);
  assert.deepEqual(remoteSolve.data.results.map(row => row.f), frequencies);
  assert.equal(createHash('sha256').update(JSON.stringify(untimed(remoteSolve.data))).digest('hex'),
    '60c0d4c1065b7dd76226bd00302c6b69de06112a771e9505418cf475ccebbe39');
});
