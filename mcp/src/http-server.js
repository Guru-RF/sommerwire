/* Sommerwire MCP — Copyright (c) 2026 ON6URE Joeri Van Dooren (RF.Guru). MIT License (see the repository LICENSE). */
import { createServer } from 'node:http';
import { performance } from 'node:perf_hooks';
import { pipeline } from 'node:stream/promises';
import { createMcpHandler, isJsonContentType } from '@modelcontextprotocol/server';
import { BUDGET } from './core.js';
import { HTTP_BUDGET, checkInput, checkMesh } from './http-budget.js';
import { activeSolves } from './solver.js';
import { createToolServer } from './tools.js';

const HOSTED_HOST = 'mcp.sommerwire.app';
const PUBLIC_MODES = new Set(['public-edge', 'public-native']);
const METHODS = new Set(['initialize', 'notifications/initialized', 'notifications/cancelled', 'server/discover', 'ping', 'tools/list', 'tools/call']);
const TOOLS = new Set(['validate_model', 'solve', 'share_link', 'export_maa', 'export_touchstone_band']);

export function httpConfig(env = process.env) {
  const bind = env.SOMMERWIRE_MCP_BIND ?? '127.0.0.1';
  const access = env.SOMMERWIRE_MCP_ACCESS;
  const port = Number(env.PORT ?? '8080');
  const proxyHost = env.SOMMERWIRE_MCP_PROXY_HOST?.toLowerCase();
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer from 1 to 65535.');
  if (bind !== '127.0.0.1' && bind !== '0.0.0.0') throw new Error('SOMMERWIRE_MCP_BIND must be 127.0.0.1 or 0.0.0.0.');
  if (bind === '0.0.0.0' && access !== 'private-preview' && !PUBLIC_MODES.has(access)) {
    throw new Error('Cloud bind requires SOMMERWIRE_MCP_ACCESS=private-preview, public-edge, or public-native.');
  }
  const publicAccess = PUBLIC_MODES.has(access);
  if (publicAccess && (bind !== '0.0.0.0' || proxyHost !== undefined)) {
    throw new Error(access + ' requires cloud bind and the canonical Host only.');
  }
  if (proxyHost !== undefined && !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+run\.app$/.test(proxyHost)) {
    throw new Error('SOMMERWIRE_MCP_PROXY_HOST must be one exact Cloud Run service hostname.');
  }
  return {
    bind,
    port,
    proxyHost,
    publicEdge: access === 'public-edge',
    publicNative: access === 'public-native',
    publicAccess,
    solveTimeoutMs: HTTP_BUDGET.solveMs
  };
}

function isCanonicalHost(host) {
  return host === HOSTED_HOST || host === HOSTED_HOST + ':443';
}

function trustedAuthority(req, config) {
  const hosts = req.headersDistinct.host ?? [];
  const origins = req.headersDistinct.origin ?? [];
  if (hosts.length !== 1 || origins.length > 1) return false;
  const host = hosts[0].toLowerCase();
  if (config.bind === '0.0.0.0') {
    return (isCanonicalHost(host) || (!config.publicAccess && host === config.proxyHost))
      && (!origins.length || origins[0] === 'https://' + HOSTED_HOST);
  }
  const port = req.socket.localPort ?? config.port;
  const suffix = port === 80 ? '' : ':' + port;
  return (host === '127.0.0.1' + suffix || host === 'localhost' + suffix)
    && (!origins.length || origins[0] === 'http://' + host);
}

function fail(res, status, message, { code = -32000, headers = {} } = {}) {
  if (res.destroyed || res.headersSent) return;
  res.writeHead(status, { 'content-type': 'application/json', connection: 'close', ...headers });
  res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code, message } }));
}

// Limit breadth and depth before the SDK or Zod traverses untrusted JSON. Recurse only to the limit.
function boundedJson(body) {
  let remaining = 48000;
  function visit(value, depth) {
    if (--remaining < 0 || depth > 24) return false;
    return value === null || typeof value !== 'object' || Object.values(value).every(child => visit(child, depth + 1));
  }
  return body !== null && typeof body === 'object' && !Array.isArray(body) && visit(body, 0);
}

async function readJson(req, res, signal) {
  const chunks = [];
  let bytes = 0;
  try {
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      if (signal.aborted || res.writableEnded) return;
      bytes += chunk.length;
      if (bytes > BUDGET.messageBytes) {
        fail(res, 413, 'Request body exceeds 1 MiB.');
        return;
      }
      chunks.push(chunk);
    }
    if (res.writableEnded || signal.aborted) return;
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, bytes)));
  } catch {
    if (!signal.aborted) fail(res, 400, 'Invalid JSON request body.', { code: -32700 });
  }
}

async function readBody(req, res, signal) {
  if (!isJsonContentType(req.headers['content-type'])) return fail(res, 415, 'Content-Type must be application/json.');
  if (req.headers['content-encoding'] !== undefined && req.headers['content-encoding'].toLowerCase() !== 'identity') {
    return fail(res, 415, 'Compressed HTTP request bodies are unsupported.');
  }
  if (Number(req.headers['content-length']) > BUDGET.messageBytes) return fail(res, 413, 'Request body exceeds 1 MiB.');
  let timer;
  const expired = new Promise(resolve => {
    timer = setTimeout(() => {
      fail(res, 408, 'Request body was not received in time.');
      resolve();
    }, HTTP_BUDGET.bodyMs);
  });
  try {
    return await Promise.race([readJson(req, res, signal), expired]);
  } finally {
    clearTimeout(timer);
  }
}

// Per serving instance, ahead of body parsing. public-native uses a tighter burst (8 vs 12)
// because native Cloud Run domain mapping has no pre-origin Cloud Armor IP throttle.
function publicAdmission(clock, { burst = 12, refillMs = 1000 } = {}) {
  let tokens = burst, last = clock();
  return res => {
    const now = clock();
    tokens = Math.min(burst, tokens + (now - last) / refillMs);
    last = now;
    if (tokens < 1) {
      fail(res, 429, 'The public request rate limit was reached.', { headers: { 'retry-after': '1' } });
      return false;
    }
    tokens--;
    return true;
  };
}

export function createHttpServer(config = httpConfig(), clock = () => performance.now()) {
  const mcp = createMcpHandler(({ requestInfo }) => createToolServer({
    signal: requestInfo.signal, checkInput, checkMesh,
    worker: { timeoutMs: config.solveTimeoutMs, heapMb: HTTP_BUDGET.workerHeapMb }
  }), { legacy: 'stateless', keepAliveMs: 0 });
  let inFlight = 0, solveInFlight = false;
  let tokens = HTTP_BUDGET.solveBurst, lastRefill = performance.now();
  const admitPublic = config.publicNative
    ? publicAdmission(clock, { burst: 8, refillMs: 1000 })
    : (config.publicEdge ? publicAdmission(clock, { burst: 12, refillMs: 1000 }) : undefined);
  const requestLimit = config.publicAccess ? 4 : HTTP_BUDGET.requests;

  function admitSolve(res) {
    if (solveInFlight || activeSolves()) {
      fail(res, 503, 'The hosted solve slot is busy.', { headers: { 'retry-after': '1' } });
      return false;
    }
    const now = performance.now();
    tokens = Math.min(HTTP_BUDGET.solveBurst, tokens + (now - lastRefill) / HTTP_BUDGET.solveRefillMs);
    lastRefill = now;
    if (tokens < 1) {
      const retry = Math.ceil((1 - tokens) * HTTP_BUDGET.solveRefillMs / 1000);
      fail(res, 429, 'The hosted solve rate limit was reached.', { headers: { 'retry-after': String(retry) } });
      return false;
    }
    tokens--;
    return true;
  }

  const server = createServer({ maxHeaderSize: 8192, headersTimeout: 5000, requestTimeout: 10000,
    connectionsCheckingInterval: 1000, keepAliveTimeout: 3000 }, async (req, res) => {
    res.setHeader('cache-control', 'no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    // Cloud Run internal startup probes use container/loopback authority, never the public custom domain.
    if (req.url === '/healthz' && (req.method === 'GET' || req.method === 'HEAD')) {
      const probeHost = (req.headersDistinct.host?.[0] ?? '').toLowerCase();
      if (config.publicNative && isCanonicalHost(probeHost)) {
        return fail(res, 404, 'Not found.');
      }
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end('ok\n');
      return;
    }
    if (req.url !== '/mcp') return fail(res, 404, 'Not found.');
    if (!trustedAuthority(req, config)) return fail(res, 403, 'Host or Origin is not allowed.');
    if (req.method !== 'POST') return fail(res, 405, 'Use POST for stateless Streamable HTTP.', { headers: { allow: 'POST' } });
    if (admitPublic && !admitPublic(res)) return;
    if (inFlight >= requestLimit) {
      return fail(res, 503, 'The hosted MCP endpoint is busy.', { headers: { 'retry-after': '1' } });
    }

    inFlight++;
    const disconnect = new AbortController();
    const { signal } = disconnect;
    res.once('close', () => { if (!res.writableFinished) disconnect.abort(); });
    const deadline = setTimeout(() => res.destroy(), HTTP_BUDGET.exchangeMs);
    let ownsSolve = false;
    try {
      const body = await readBody(req, res, signal);
      if (res.writableEnded || signal.aborted) return;
      if (!boundedJson(body)) return fail(res, 400, 'Expected one JSON-RPC message within the nesting and element limits.', { code: -32600 });
      if (!METHODS.has(body.method)) return fail(res, 400, 'Unsupported MCP method.', { code: -32601 });
      if (body.method === 'tools/call' && !TOOLS.has(body.params?.name)) {
        return fail(res, 400, 'Unknown tool.', { code: -32602 });
      }
      if (body.jsonrpc === '2.0' && body.method === 'tools/call' && body.params.name === 'solve') {
        if (!admitSolve(res)) return;
        ownsSolve = solveInFlight = true;
      }
      const headers = new Headers();
      for (const name of ['accept', 'content-type', 'mcp-protocol-version', 'mcp-method', 'mcp-name']) {
        if (req.headers[name] !== undefined) headers.set(name, req.headers[name]);
      }
      // Use a fixed URL for SDK metadata. The real authority is checked above; forwarded headers are unused.
      const request = new Request('https://' + HOSTED_HOST + '/mcp', { method: 'POST', headers, signal });
      const response = await mcp.fetch(request, { parsedBody: body });
      if (signal.aborted) return;
      for (const [name, value] of response.headers) res.setHeader(name, value);
      res.setHeader('cache-control', 'no-store');
      res.writeHead(response.status);
      if (response.body) {
        res.flushHeaders();
        await pipeline(response.body, res, { signal });
      } else res.end();
    } catch {
      if (res.headersSent) res.destroy();
      else if (!signal.aborted) fail(res, 500, 'Internal MCP server error.', { code: -32603 });
    } finally {
      clearTimeout(deadline);
      if (ownsSolve) solveInFlight = false;
      inFlight--;
    }
  });
  server.maxConnections = 64;
  server.on('clientError', (_error, socket) => socket.destroy());
  const rejectExpectation = (_req, res) => fail(res, 417, 'HTTP Expect is unsupported.');
  server.on('checkContinue', rejectExpectation);
  server.on('checkExpectation', rejectExpectation);
  server.once('close', () => { void mcp.close().catch(() => {}); });
  return server;
}
