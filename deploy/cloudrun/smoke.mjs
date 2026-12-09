// Deployment smoke test. Uses the repo's pinned SDK without adding it to the image.
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { createRequire } from 'node:module';
import { Readable } from 'node:stream';
import { parseArgs } from 'node:util';

const DOMAIN = 'mcp.sommerwire.app';
const TOOLS = ['export_maa', 'export_touchstone_band', 'share_link', 'solve', 'validate_model'];
const ping = JSON.stringify({ jsonrpc: '2.0', method: 'ping', id: 1 });
const protocolHeaders = { accept: 'application/json, text/event-stream', 'content-type': 'application/json' };

class SmokeError extends Error {}

function requireCheck(condition, message) {
  if (!condition) throw new SmokeError(message);
}

async function identityToken() {
  let text = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    text += chunk;
    requireCheck(text.length <= 8192, 'Identity token exceeds the input limit.');
  }
  const token = text.trim();
  requireCheck(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token), 'Expected one identity token on stdin.');
  return token;
}

async function main() {
  let options;
  try {
    ({ values: options } = parseArgs({ options: {
      url: { type: 'string' }, 'auth-stdin': { type: 'boolean' },
      'expect-direct-denied': { type: 'boolean' }, 'public-native': { type: 'boolean' }
    } }));
  } catch {
    throw new SmokeError('Invalid smoke-test arguments. See check.sh --help.');
  }
  let base;
  try { base = new URL(options.url); } catch { throw new SmokeError('A valid --url is required.'); }
  requireCheck(!base.username && !base.password && !base.search && !base.hash && base.pathname === '/',
    'Provide a base URL without user information, query, fragment or path.');
  const local = base.protocol === 'http:' && base.hostname === '127.0.0.1';
  const runHost = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+run\.app$/;
  const remote = base.protocol === 'https:' && !base.port && (base.hostname === DOMAIN || runHost.test(base.hostname));
  const publicMode = Boolean(options['public-native']);
  const denyDirect = Boolean(options['expect-direct-denied']);
  const validPublic = publicMode && !options['auth-stdin'] && (local || (remote &&
    (denyDirect ? runHost.test(base.hostname) : base.hostname === DOMAIN)));
  const validPrivate = !publicMode && ((local && !options['auth-stdin']) || (remote && options['auth-stdin']));
  requireCheck(validPublic || validPrivate, 'Use loopback or the approved HTTPS endpoint and select its access mode.');
  requireCheck(!denyDirect || (remote && runHost.test(base.hostname)), 'Direct denial checks require an HTTPS run.app URL.');
  const token = options['auth-stdin'] ? await identityToken() : undefined;
  const authorization = token ? { authorization: 'Bearer ' + token } : {};
  const host = local ? DOMAIN : base.host;
  const endpoint = new URL('/mcp', base);
  const require = createRequire(new URL('../../mcp/package.json', import.meta.url));
  const { Client, StreamableHTTPClientTransport } = require('@modelcontextprotocol/client');

  // Use the HTTP client directly so the local TCP connection still sends the hosted Host.
  // Pin each request to the chosen origin and never follow redirects with a token.
  async function send(url, init = {}) {
    const target = new URL(url);
    requireCheck(target.origin === base.origin && !target.username && !target.password, 'Unexpected smoke request destination.');
    const headers = Object.fromEntries(new Headers(init.headers));
    headers.host ??= host;
    if (init.body !== undefined) headers['content-length'] = Buffer.byteLength(init.body);
    const req = (local ? httpRequest : httpsRequest)(target, {
      method: init.method, headers, agent: false, rejectUnauthorized: true,
      signal: init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000)
    });
    const pending = once(req, 'response');
    req.end(init.body);
    const [res] = await pending;
    const noBody = [204, 304].includes(res.statusCode);
    if (noBody) res.resume();
    return new Response(noBody ? null : Readable.toWeb(res), { status: res.statusCode, headers: res.headers });
  }

  const health = await send(new URL('/healthz', base), { headers: local ? { host: base.host } : authorization });
  if (denyDirect) {
    await health.body?.cancel();
    requireCheck([403, 404].includes(health.status), 'Expected direct-origin ingress to deny the health request.');
    const directMcp = await send(endpoint, { method: 'POST', headers: { ...protocolHeaders, ...authorization }, body: ping });
    await directMcp.body?.cancel();
    requireCheck([403, 404].includes(directMcp.status), 'Expected direct-origin ingress to deny POST /mcp.');
    process.stdout.write('Direct origin denied health and /mcp requests.\n');
    return;
  }
  if (remote && publicMode) {
    await health.body?.cancel();
    requireCheck(health.status === 404, 'The public endpoint must hide the internal health route.');
  } else {
    requireCheck(health.status === 200 && await health.text() === 'ok\n', 'Health probe failed.');
    if (local && publicMode) {
      const publicHealth = await send(new URL('/healthz', base), { headers: { host: DOMAIN } });
      await publicHealth.body?.cancel();
      requireCheck(publicHealth.status === 404, 'public-native must hide /healthz on the canonical Host.');
    }
  }
  const get = await send(endpoint, { headers: authorization });
  await get.body?.cancel();
  requireCheck(get.status === 405, 'GET /mcp was not rejected as expected.');

  async function expectDenied(headers, codes, message) {
    const res = await send(endpoint, { method: 'POST', headers: { ...protocolHeaders, ...headers }, body: ping });
    await res.body?.cancel();
    requireCheck(codes.includes(res.status), message);
  }
  if (remote && !publicMode) await expectDenied({}, [401, 403], 'Ingress did not deny unauthenticated access.');
  if (local) await expectDenied({ host: 'untrusted.invalid', 'x-forwarded-host': DOMAIN }, [403], 'Expected an untrusted Host to be denied.');
  if (publicMode) {
    const query = await send(new URL('/mcp?probe=1', base), { method: 'POST', headers: protocolHeaders, body: ping });
    await query.body?.cancel();
    requireCheck(query.status === 404, 'Expected query strings on /mcp to be denied with 404.');
  }
  await expectDenied({ ...authorization, origin: 'https://untrusted.invalid' }, [403], 'Expected an untrusted Origin to be denied.');

  const client = new Client({ name: 'sommerwire-deployment-smoke', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(endpoint, {
    requestInit: { headers: authorization },
    fetch: async (url, init) => {
      const res = await send(url, init);
      requireCheck(!res.headers.has('mcp-session-id') && !res.headers.has('access-control-allow-origin'),
        'Unexpected MCP session or CORS response header.');
      return res;
    }
  });
  try {
    await client.connect(transport, { timeout: 30000 });
    requireCheck(client.getServerVersion()?.name === 'sommerwire' && !transport.sessionId, 'Unexpected server identity or session.');
    const { tools } = await client.listTools();
    requireCheck(JSON.stringify(tools.map(tool => tool.name).sort()) === JSON.stringify(TOOLS), 'Unexpected tools/list response.');
    const result = await client.callTool({ name: 'solve', arguments: { include_bands: false, model: {
      name: 'Deployment smoke dipole', freq: 14.15, material: 1,
      wires: [{ x1: 0, y1: '-R/4*0.95', z1: 10, x2: 0, y2: 'R/4*0.95', z2: 10, r: 1, seg: -1 }],
      sources: [{ pos: 'w1c' }], ground: { type: 2, eps: 13, sigma: 0.005 }
    } } }, { timeout: 30000 });
    const data = result.structuredContent;
    const entry = data?.results?.[0];
    requireCheck(!result.isError && data?.ok && data?.kind === 'simulation' && entry?.f === 14.15 &&
      ['R', 'X', 'swr', 'gain'].every(key => Number.isFinite(entry[key])), 'The SDK solve did not return finite simulation results.');
    process.stdout.write(`SDK solve passed at ${entry.f} MHz (SWR ${entry.swr.toFixed(3)}).\n`);
  } finally {
    await client.close();
  }
}

await main().catch(error => {
  // SDK/network errors can carry untrusted response bodies. Emit a fixed message for them.
  const message = error instanceof SmokeError ? error.message : 'Check endpoint, SDK install and ingress settings.';
  process.stderr.write('Smoke test failed. ' + message + '\n');
  process.exitCode = 1;
});
