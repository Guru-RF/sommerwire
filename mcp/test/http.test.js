import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { deflateRawSync } from 'node:zlib';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { call, connect, dipole } from './helpers.js';
import { createHttpServer, httpConfig } from '../src/http-server.js';

const protocol = '2025-11-25';
const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': protocol };
const example = 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, flat top';
const message = (name, args) => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });

async function listen(t, config = httpConfig({}), clock) {
  const server = createHttpServer(config, clock);
  server.listen(0, config.bind);
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  return { server, base, url: new URL('/mcp', base), post: (body, options = {}) => fetch(base + '/mcp', {
    method: 'POST', body: typeof body === 'string' || body instanceof ReadableStream ? body : JSON.stringify(body), ...options,
    headers: { ...headers, ...options.headers }
  }) };
}

// Fetch can drop an explicit Host. Send authority tests over HTTP/1.1 with the headers supplied by the test.
async function wireRequest(url, { method = 'GET', headers: requestHeaders = {}, json } = {}) {
  const body = json === undefined ? undefined : JSON.stringify(json);
  const req = request(url, { method, agent: false, headers: {
    ...(body === undefined ? {} : { ...headers, 'content-length': Buffer.byteLength(body) }),
    ...requestHeaders
  } });
  const received = once(req, 'response');
  req.end(body);
  const [res] = await received;
  res.setEncoding('utf8');
  let text = '';
  for await (const chunk of res) text += chunk;
  return { status: res.statusCode, headers: res.headers, text };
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
});

test('public edge accepts only the canonical authority and throttles aggregate intake before parsing', async t => {
  const env = { SOMMERWIRE_MCP_BIND: '0.0.0.0', SOMMERWIRE_MCP_ACCESS: 'public-edge' };
  assert.throws(() => httpConfig({ ...env, SOMMERWIRE_MCP_PROXY_HOST: 'alternate.a.run.app' }), /canonical Host/);
  assert.throws(() => httpConfig({ SOMMERWIRE_MCP_ACCESS: 'public-edge' }), /cloud bind/);
  let now = 0;
  const server = await listen(t, httpConfig(env), () => now);
  const ping = { jsonrpc: '2.0', id: 1, method: 'ping' };
  const host = 'mcp.sommerwire.app';
  const post = headers => wireRequest(server.url, { method: 'POST', headers, json: ping });
  assert.equal((await post({ host: 'alternate.a.run.app', 'x-forwarded-host': host })).status, 403);
  assert.equal((await post({ host, origin: 'null' })).status, 403);
  assert.equal((await wireRequest(new URL('/healthz', server.url))).status, 200);
  for (let i = 0; i < 12; i++) {
    const response = await post({ host: host + ':443', origin: 'https://' + host });
    assert.equal(response.status, 200);
    assert.equal(response.headers['access-control-allow-origin'], undefined);
  }
  const limited = await wireRequest(server.url, { method: 'POST', headers: { host, 'content-type': 'text/plain' } });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers['retry-after'], '1');
  now += 1000;
  assert.equal((await post({ host })).status, 200);
});

test('public-native enforces canonical authority, hides public healthz, throttles burst of 8, and runs SDK solve', async t => {
  const env = { SOMMERWIRE_MCP_BIND: '0.0.0.0', SOMMERWIRE_MCP_ACCESS: 'public-native' };
  assert.throws(() => httpConfig({ ...env, SOMMERWIRE_MCP_PROXY_HOST: 'sommerwire-mcp-abcd1234-ew.a.run.app' }), /canonical Host/);
  assert.throws(() => httpConfig({ SOMMERWIRE_MCP_ACCESS: 'public-native' }), /cloud bind/);
  let now = 0;
  const server = await listen(t, httpConfig(env), () => now);
  const ping = { jsonrpc: '2.0', id: 1, method: 'ping' };
  const host = 'mcp.sommerwire.app';
  const post = headers => wireRequest(server.url, { method: 'POST', headers, json: ping });
  assert.equal((await post({ host: 'sommerwire-mcp-abcd1234-ew.a.run.app', 'x-forwarded-host': host })).status, 403);
  assert.equal((await post({ host, origin: 'null' })).status, 403);
  assert.equal((await post({ host, origin: 'https://sommerwire.app' })).status, 403);
  assert.equal((await wireRequest(new URL('/healthz', server.url))).status, 200);
  assert.equal((await wireRequest(new URL('/healthz', server.url), { headers: { host } })).status, 404);
  assert.equal((await wireRequest(server.url, { headers: { host } })).status, 405);
  assert.equal((await wireRequest(new URL('/mcp?probe=1', server.url), { method: 'POST', headers: { host }, json: ping })).status, 404);
  for (let i = 0; i < 8; i++) {
    const response = await post({ host: host + ':443', origin: 'https://' + host });
    assert.equal(response.status, 200);
    assert.equal(response.headers['access-control-allow-origin'], undefined);
    assert.equal(response.headers['mcp-session-id'], undefined);
  }
  const limited = await wireRequest(server.url, { method: 'POST', headers: { host, 'content-type': 'text/plain' } });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers['retry-after'], '1');
  now += 8000;
  const client = await sdk(t, server.url, protocol, async (url, init = {}) => {
    const target = new URL(url);
    const body = init.body;
    const req = request(target, {
      method: init.method,
      agent: false,
      headers: { ...Object.fromEntries(new Headers(init.headers)), host, ...(body ? { 'content-length': Buffer.byteLength(body) } : {}) }
    });
    const pending = once(req, 'response');
    req.end(body);
    const [res] = await pending;
    const chunks = [];
    for await (const c of res) chunks.push(c);
    return new Response(res.statusCode === 204 ? null : Buffer.concat(chunks), { status: res.statusCode, headers: res.headers });
  });
  assert.deepEqual((await client.listTools()).tools.map(tool => tool.name).sort(), ['export_maa', 'export_touchstone_band', 'share_link', 'solve', 'validate_model']);
  const solved = await call(client, 'solve', { model: dipole(), include_bands: false });
  assert.equal(solved.isError, false);
  assert.equal(solved.data.results[0].f, 14.15);
});

test('loopback defaults and explicit private cloud bind with exact proxy Host and Origin', async t => {
  assert.deepEqual(httpConfig({ PORT: '8081' }).bind, '127.0.0.1');
  assert.throws(() => httpConfig({ PORT: 'invalid' }), /PORT/);
  assert.throws(() => httpConfig({ SOMMERWIRE_MCP_BIND: '0.0.0.0' }), /private-preview/);
  assert.throws(() => httpConfig({ SOMMERWIRE_MCP_PROXY_HOST: '*.run.app' }), /PROXY_HOST/);
  const local = await listen(t);
  const health = await wireRequest(local.base + '/healthz');
  assert.equal(health.status, 200);
  assert.equal(health.text, 'ok\n');
  assert.equal((await wireRequest(local.url)).status, 405);
  assert.equal((await wireRequest(local.url, { method: 'DELETE' })).status, 405);
  assert.equal((await wireRequest(local.url + '?unexpected=1')).status, 404);
  const msg = { jsonrpc: '2.0', id: 3, method: 'ping' };
  assert.equal((await wireRequest(local.url, { method: 'POST', json: msg,
    headers: { origin: local.url.origin } })).status, 200);
  assert.equal((await wireRequest(local.url, { method: 'POST', json: msg,
    headers: { origin: 'https://mcp.sommerwire.app' } })).status, 403);

  const cloud = await listen(t, httpConfig({ SOMMERWIRE_MCP_BIND: '0.0.0.0', SOMMERWIRE_MCP_ACCESS: 'private-preview',
    SOMMERWIRE_MCP_PROXY_HOST: 'preview-123.a.run.app' }));
  let authority;
  cloud.server.on('request', req => {
    authority = { host: req.headersDistinct.host, origin: req.headersDistinct.origin };
  });
  const post = requestHeaders => wireRequest(cloud.url, { method: 'POST', headers: requestHeaders, json: msg });
  const expectedOrigin = 'https://mcp.sommerwire.app';
  for (const host of ['mcp.sommerwire.app', 'mcp.sommerwire.app:443', 'preview-123.a.run.app']) {
    const res = await post({ host, origin: expectedOrigin, 'x-forwarded-proto': 'https' });
    assert.deepEqual(authority, { host: [host], origin: [expectedOrigin] });
    assert.equal(res.status, 200, host);
    assert.match(res.text, /"id":3/);
    assert.equal(res.headers['access-control-allow-origin'], undefined);
    assert.equal(res.headers['mcp-session-id'], undefined);
    assert.equal(res.headers['cache-control'], 'no-store');
  }
  const host = 'mcp.sommerwire.app';
  assert.equal((await post({ host })).status, 200);
  assert.deepEqual(authority, { host: [host], origin: undefined });
  assert.equal((await post({ host: 'mcp.sommerwire.app.evil', 'x-forwarded-host': host })).status, 403);
  assert.equal((await post({ host: 'other.a.run.app' })).status, 403);
  for (const origin of ['null', 'https://mcp.sommerwire.app.evil', 'https://mcp.sommerwire.app/path', 'http://mcp.sommerwire.app']) {
    assert.equal((await post({ host, origin })).status, 403, origin);
  }
  assert.equal((await post({ host, origin: [expectedOrigin, expectedOrigin] })).status, 403);
  assert.deepEqual(authority.origin, [expectedOrigin, expectedOrigin]);
  assert.equal((await wireRequest(cloud.url, { method: 'OPTIONS', headers: { host } })).status, 405);
});

test('benign invalid input, encoding, HTTP body limits and capped share decompression', async t => {
  const s = await listen(t);
  const malformed = await s.post('{private-marker');
  assert.equal(malformed.status, 400);
  assert.doesNotMatch(await malformed.text(), /private-marker/);
  assert.equal((await s.post([message('validate_model', {})])).status, 400);
  assert.equal((await s.post('{"params":' + '['.repeat(80) + '0' + ']'.repeat(80) + '}')).status, 400);
  assert.equal((await s.post('{}', { headers: { 'content-encoding': 'gzip' } })).status, 415);
  assert.equal((await s.post('{}', { headers: { 'content-type': 'text/plain' } })).status, 415);
  const oversized = ' '.repeat(1024 * 1024 + 1);
  assert.equal((await s.post(oversized)).status, 413);
  const chunks = new ReadableStream({ start(controller) {
    controller.enqueue(Buffer.alloc(700 * 1024, ' '));
    controller.enqueue(Buffer.alloc(400 * 1024, ' '));
    controller.close();
  } });
  assert.equal((await s.post(chunks, { duplex: 'half' })).status, 413);
  const client = await sdk(t, s.url);
  const invalid = await call(client, 'validate_model', { model: dipole({ sources: [] }) });
  assert.equal(invalid.isError, true);
  assert.match(invalid.data.error, /no source/);
  const inflated = deflateRawSync(Buffer.alloc(512 * 1024 + 1, ' ')).toString('base64url');
  const share = await call(client, 'validate_model', { share_link: '#sw=1.d.' + inflated });
  assert.equal(share.isError, true);
  assert.match(share.data.error, /unpacks to more than 512 KiB/);
  const maa = await call(client, 'export_maa', { maa: 'é'.repeat(300000) });
  assert.equal(maa.isError, true);
  assert.match(maa.data.error, /512 KiB/);
  const truncated = await call(client, 'export_maa', { maa: 'Truncated model\n14.15\n***Wires***\n10000\n' });
  assert.equal(truncated.isError, true);
  assert.match(truncated.data.error, /declared row count/);
});

test('incomplete uploads use a bounded number of slots and expire', { timeout: 10000 }, async t => {
  const s = await listen(t);
  const abort = new AbortController();
  const streams = [];
  t.after(() => {
    abort.abort();
    for (const stream of streams) {
      try { stream.close(); } catch { /* fetch may have cancelled it */ }
    }
  });
  const uploads = Array.from({ length: 8 }, () => s.post(new ReadableStream({
    start(controller) { streams.push(controller); controller.enqueue(Buffer.from('{')); }
  }), { duplex: 'half', signal: abort.signal }).catch(error => {
    if (!abort.signal.aborted) throw error;
  }));
  const ping = { jsonrpc: '2.0', method: 'ping', id: 1 };
  let busy;
  for (let i = 0; i < 50; i++) {
    busy = await s.post(ping);
    await busy.text();
    if (busy.status === 503) break;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.equal(busy.status, 503);
  assert.equal((await fetch(s.base + '/healthz')).status, 200);
  const expired = await Promise.all(uploads);
  assert.ok(expired.every(response => response.status === 408));
  await Promise.all(expired.map(response => response.text()));
  const next = await s.post(ping);
  assert.equal(next.status, 200);
  await next.text();
});

test('solve work budget, immediate overload, disconnect recovery, quota, and worker deadline', { timeout: 15000 }, async t => {
  const s = await listen(t);
  const client = await sdk(t, s.url);
  const fixed = dipole();
  fixed.wires[0].seg = 2300;
  const limited = await call(client, 'solve', { model: fixed });
  assert.equal(limited.isError, true);
  assert.match(limited.data.error, /work budget/);
  const abort = new AbortController();
  const running = await s.post(message('solve', { example }), { signal: abort.signal });
  assert.equal(running.status, 200);
  assert.equal((await s.post(message('solve', { example }))).status, 503);
  assert.equal((await fetch(s.base + '/healthz')).status, 200);
  abort.abort();
  await running.body.cancel().catch(() => {});
  let next;
  for (let i = 0; i < 30; i++) {
    next = await s.post(message('solve', {}));
    if (next.status !== 503) break;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  assert.equal(next.status, 200);
  assert.match(await next.text(), /exactly one model source/);
  await (await s.post(message('solve', {}))).text();
  const rate = await s.post(message('solve', {}));
  assert.equal(rate.status, 429);
  assert.match(rate.headers.get('retry-after'), /^\d+$/);
  const fastDeadline = await listen(t, { ...httpConfig({}), solveTimeoutMs: 100 });
  const deadlineClient = await sdk(t, fastDeadline.url);
  const timed = await call(deadlineClient, 'solve', { example });
  assert.equal(timed.isError, true);
  assert.match(timed.data.error, /budget and was stopped/);
});
