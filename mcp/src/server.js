#!/usr/bin/env node
/* Sommerwire MCP — Copyright (c) 2026 ON6URE Joeri Van Dooren (RF.Guru). It runs the Sommerwire app, Copyright (c) 2026 ON9PK Koen Van den Heuvel. MIT License (see the repository LICENSE). */
/* Sommerwire MCP server: local, stdio, read-only. Four tools: validate_model, solve,
 * share_link and export_maa. No network, no files written, no paths or commands taken from a client.
 * Run:  node mcp/src/server.js   (an MCP client starts it; it speaks JSON-RPC on stdin/stdout, logs on stderr). */
import { Transform } from 'node:stream';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { BUDGET, DEFAULT_EXAMPLE_NAME } from './core.js';
import { createToolServer, log, VERSION } from './tools.js';

/* ---------- stdio, with a cap on one message ---------- */
// Only complete lines reach the transport. A line longer than BUDGET.messageBytes is dropped as it streams in (never
// buffered past the cap) and answered with a JSON-RPC error; the session stays open.
function lineCap(max, onDrop) {
  let held = [], len = 0, dropping = false;
  return new Transform({
    transform(chunk, enc, cb) {
      const out = [];
      let start = 0;
      for (let i = 0; i < chunk.length; i++) {
        if (chunk[i] !== 10) continue;
        if (dropping) onDrop();
        else if (len + i + 1 - start > max) onDrop();
        else { held.push(chunk.subarray(start, i + 1)); out.push(Buffer.concat(held)); }
        held = []; len = 0; dropping = false; start = i + 1;
      }
      const rest = chunk.subarray(start);
      if (!dropping && rest.length) {
        if (len + rest.length > max) { dropping = true; held = []; len = 0; }
        else { held.push(Buffer.from(rest)); len += rest.length; }
      }
      cb(null, out.length ? Buffer.concat(out) : undefined);
    }
  });
}
const stdin = process.stdin.pipe(lineCap(BUDGET.messageBytes, () => {
  log('dropped a message larger than ' + BUDGET.messageBytes + ' bytes');
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Message larger than ' + BUDGET.messageBytes + ' bytes; it was dropped.' } }) + '\n');
}));
const transport = new StdioServerTransport(stdin, process.stdout, { maxBufferSize: BUDGET.messageBytes * 2 });
transport.onerror = () => log('stdio transport error');
process.on('uncaughtException', () => log('uncaught stdio error'));
process.on('unhandledRejection', () => log('unhandled stdio rejection'));
await createToolServer().connect(transport);
process.stdin.on('end', () => process.exit(0));
log('ready (v' + VERSION + ', default example "' + DEFAULT_EXAMPLE_NAME + '", solve budget ' + BUDGET.solveMs / 1000 + ' s, ' + BUDGET.concurrency + ' at a time)');
