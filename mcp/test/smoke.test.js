// The deployment smoke test (deploy/cloudrun/smoke.mjs --public-native) against a loopback public-native server:
// the same checks verify-container.sh runs in the image and check.sh runs against https://mcp.sommerwire.app.
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHttpServer, httpConfig } from '../src/http-server.js';

const SMOKE = fileURLToPath(new URL('../../deploy/cloudrun/smoke.mjs', import.meta.url));
const env = { ...process.env };
for (const name of ['NODE_OPTIONS', 'NODE_DEBUG', 'NODE_TLS_REJECT_UNAUTHORIZED', 'NODE_TEST_CONTEXT']) delete env[name];

async function serve(t, access) {
  const server = createHttpServer(httpConfig({ SOMMERWIRE_MCP_BIND: '0.0.0.0', SOMMERWIRE_MCP_ACCESS: access }));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  return `http://127.0.0.1:${server.address().port}`;
}

// The server runs in this process, so the smoke runner must not block it.
const smoke = (...args) => new Promise(resolve => {
  execFile(process.execPath, [SMOKE, ...args], { env, timeout: 60000 }, (error, stdout, stderr) =>
    resolve({ code: error ? error.code ?? 1 : 0, stdout, stderr }));
});

test('native smoke passes against a loopback public-native server', { timeout: 90000 }, async t => {
  const base = await serve(t, 'public-native');
  const run = await smoke('--public-native', '--url', base);
  assert.equal(run.code, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /^SDK solve passed at 14\.15 MHz \(SWR \d+\.\d{3}\)\.$/m);
  assert.equal(run.stderr, '');
});

test('native smoke fails when the server is not public-native (health on the canonical Host)', { timeout: 90000 }, async t => {
  const base = await serve(t, 'private-preview');
  const run = await smoke('--public-native', '--url', base);
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /public-native must hide \/healthz on the canonical Host/);
});

test('native smoke refuses removed load-balancer options and non-canonical public URLs before any request', { timeout: 30000 }, async () => {
  for (const args of [['--public-edge', '--url', 'https://mcp.sommerwire.app'],
    ['--public-native', '--url', 'https://mcp.sommerwire.app', '--resolve-ip', '192.0.2.1'],
    ['--public-native', '--url', 'https://mcp.sommerwire.app/mcp'],
    ['--public-native', '--url', 'https://sommerwire.app'],
    ['--public-native', '--url', 'http://mcp.sommerwire.app']]) {
    const run = await smoke(...args);
    assert.notEqual(run.code, 0, args.join(' '));
    assert.match(run.stderr, /^Smoke test failed\. (Invalid smoke-test arguments|Use loopback or the approved HTTPS endpoint|Provide a base URL)/, args.join(' '));
  }
});
