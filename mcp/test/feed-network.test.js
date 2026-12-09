// Measured terminations (load type 3) through the MCP tools: the existing four tools take them in the model, a share
// link or .maa text; no tool was added. Local stdio first: validate_model names what the table is and is not, solve
// gives the engine's own figures, a frequency outside the table is refused by name and never extrapolated, malformed
// and non-passive tables are refused, share_link and export_maa carry the table (with what MMANA loses). Then the
// hosted HTTP entry point: the same results, its request bounds unchanged and bounding measured data too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { connect, call, appForParity } from './helpers.js';
import { createHttpServer, httpConfig } from '../src/http-server.js';
import { HTTP_BUDGET } from '../src/http-budget.js';

const P = appForParity();
let S;
test.before(async () => { S = await connect(); });
test.after(async () => { await S.close(); });

const TABLE = [[3.5, 480, 12], [7, 400, -50], [8, 600, 50], [14, 510, -140], [30, 300, -220]];
const PLANE = 'At the two resistor leads, SOL at the fixture';
const w = (x1, y1, x2, y2, seg) => ({ x1, y1, z1: 0, x2, y2, z2: 0, r: 1, seg });
// the balanced terminated line of the accuracy study, free space
const line = (loads, extra) => Object.assign({ name: 'Terminated line', freq: 7.1,
  wires: [w(0, 0, 13.4, 0, -1), w(0, 0.2, 13.4, 0.2, -1), w(0, 0, 0, 0.2, 2), w(13.4, 0, 13.4, 0.2, 2)],
  sources: [{ pos: 'w3c', phase: 0, mag: 1 }], loads, ground: { type: 0 } }, extra);
const measured = (zf = TABLE, extra) => Object.assign({ pos: 'w4c', type: 3, zf }, extra);
const refused = async (tool, args, re) => { const r = await call(S.client, tool, args); assert.equal(r.isError, true, tool + ' should refuse'); assert.match(r.data.error, re); return r; };

test('the tool list includes the reference export, and the model schema describes the measured load', async () => {
  const { tools } = await S.client.listTools();
  assert.deepEqual(tools.map(t => t.name).sort(), ['export_maa', 'export_touchstone_band', 'share_link', 'solve', 'validate_model']);
  const load = tools.find(t => t.name === 'solve').inputSchema.properties.model.properties.loads.items;
  // [system lane] plus the five fields of a ferrite choke, load type 4 (test/system-chain.test.js); type 3 stays the table
  assert.deepEqual(Object.keys(load.properties).sort(), ['C', 'Cp', 'Cs', 'L', 'N', 'Q', 'Qc', 'R', 'X', 'core', 'mix', 'plane', 'pos', 'stack', 'type', 'zf']);
  assert.equal(load.additionalProperties, false);
  assert.equal(load.properties.zf.maxItems, 1001);
  assert.match(load.properties.zf.description, /\[frequency MHz, R ohm, X ohm\].*never extrapolated.*not a transformer.*not a mixed-mode choke/);
  assert.equal(load.properties.plane.maxLength, 200);
});

test('validate_model: a measured load is accepted and described for what it is', async () => {
  const { isError, data } = await call(S.client, 'validate_model', { model: line([measured(TABLE, { plane: PLANE })]) });
  assert.equal(isError, false, JSON.stringify(data));
  assert.equal(data.counts.loads, 1);
  assert.deepEqual(data.model.loads[0].zf, TABLE); assert.equal(data.model.loads[0].plane, PLANE); assert.equal(data.model.loads[0].type, 3);
  const a = data.assumptions.find(x => /measured Z\(f\) table/.test(x));
  assert.ok(a, data.assumptions.join(' | '));
  assert.match(a, /^Load 1 \(w4c\) is a measured Z\(f\) table as given: 5 rows, 3\.5 to 30 MHz/);
  assert.match(a, /reference plane as described: "At the two resistor leads, SOL at the fixture"/);
  assert.match(a, /not verified/); assert.match(a, /interpolated linearly/); assert.match(a, /nothing is extrapolated/);
  assert.match(a, /one-port.*not a transformer.*not a mixed-mode choke/);
  assert.ok(!data.assumptions.some(x => /lumped load\(s\) as entered/.test(x)), 'no ideal-component line for a model with only a measured load');
  assert.deepEqual(data.notes, []);
  // no plane given: said so
  const bare = await call(S.client, 'validate_model', { model: line([measured()]) });
  assert.match(bare.data.assumptions.find(x => /measured Z\(f\) table/.test(x)), /no reference plane was described/);
});

test('a legacy model is described exactly as before', async () => {
  const { data } = await call(S.client, 'validate_model', { model: line([{ pos: 'w4c', type: 1, R: 500, X: 0 }]) });
  assert.ok(data.assumptions.includes('1 lumped load(s) as entered (ideal components with the stated Q).'));
  assert.ok(!data.assumptions.some(x => /measured/.test(x)));
  assert.deepEqual(Object.keys(data.model.loads[0]).sort(), ['R', 'X', 'pos', 'type']);
  // both kinds together: each is counted for what it is
  const mix = await call(S.client, 'validate_model', { model: line([{ pos: 'w3c', type: 1, R: 5, X: 0 }, measured()]) });
  assert.ok(mix.data.assumptions.includes('1 lumped load(s) as entered (ideal components with the stated Q).'));
  assert.ok(mix.data.assumptions.some(x => /^Load 2 \(w4c\) is a measured Z\(f\) table/.test(x)));
});

test('solve: the engine\'s own figures, and at a row frequency those of the fixed R + jX the row holds', async () => {
  const m = line([measured()]);
  const { isError, data } = await call(S.client, 'solve', { model: m, frequency: 7.1 });
  assert.equal(isError, false, JSON.stringify(data).slice(0, 400));
  const want = P.MM.solve(P.numeric(m), 7.1).sources[0], got = data.results[0];
  assert.equal(got.f, 7.1);
  assert.ok(Math.abs(got.R - want.R) <= 1e-9 * Math.abs(want.R) && Math.abs(got.X - want.X) <= 1e-9 * Math.abs(want.X), got.R + ' ' + got.X);
  assert.ok(data.assumptions.some(x => /measured Z\(f\) table/.test(x)));
  assert.match(data.notice, /Simulation, not measurement/);
  const row = await call(S.client, 'solve', { model: m, frequency: 14 }), fix = await call(S.client, 'solve', { model: line([{ pos: 'w4c', type: 1, R: 510, X: -140 }]), frequency: 14 });
  assert.equal(row.data.results[0].R, fix.data.results[0].R); assert.equal(row.data.results[0].X, fix.data.results[0].X);
});

test('a frequency outside the table is refused by name, never extrapolated', async () => {
  const m = line([measured()]);
  for (const tool of ['validate_model', 'solve', 'share_link', 'export_maa'].slice(0, 2))
    await refused(tool, { model: m, frequency: 50 }, /^Load 1 \(w4c\): the measured Z\(f\) table covers 3\.5 to 30 MHz; 50 MHz is outside it\. Measured data is not extrapolated\./);
  await refused('solve', { model: m, frequency: 1.8 }, /1\.8 MHz is outside it/);
  // a band outside the table: the bands inside are solved, the one outside says why it was not
  const banded = line([measured()], { bands: [7.1, 14.2, 50.15] });
  const v = await call(S.client, 'validate_model', { model: banded });
  assert.equal(v.isError, false);
  assert.deepEqual(v.data.notes, ['Load 1 (w4c): the measured Z(f) table covers 3.5 to 30 MHz; 50.15 MHz is outside it. Measured data is not extrapolated. That frequency will not be solved.']);
  const s = await call(S.client, 'solve', { model: banded });
  assert.equal(s.isError, false);
  assert.deepEqual(s.data.results.map(r => r.f), [7.1, 14.2, 50.15]);
  assert.ok(Number.isFinite(s.data.results[0].R) && Number.isFinite(s.data.results[1].R));
  assert.deepEqual(s.data.results[2], { f: 50.15, error: 'Load 1 (w4c): the measured Z(f) table covers 3.5 to 30 MHz; 50.15 MHz is outside it. Measured data is not extrapolated.' });
  // a link may open at a frequency outside the table; making the link is not a solve
  const l = await call(S.client, 'share_link', { model: m, frequency: 50 });
  assert.equal(l.isError, false, JSON.stringify(l.data));
  assert.equal((await P.SWShare.decode(l.data.fragment)).calcFreq, 50);
});

test('malformed, non-passive and oversized tables are refused, never repaired', async () => {
  const bad = (loads, re) => refused('validate_model', { model: line(loads) }, re);
  await bad([measured([[7, 500, 0], [9, -0.001, 3]])], /Load 1 \(w4c\): measured Z\(f\) table row 2 \(9 MHz\) has R = -0\.001 ohm.*not passive.*not repaired/);
  await bad([measured([[7, 500, 0], [7, 400, 0]])], /row 2: frequencies must increase/);
  await bad([measured([[0.001, 500, 0]])], /row 1: the frequency must be from 0\.01 to 10000 MHz/);
  await bad([measured([[7, 2e9, 0]])], /row 1: R and X must stay within 1e\+9 ohm/);
  await bad([{ pos: 'w4c', type: 3 }], /Load 1 \(w4c\) has no measured Z\(f\) table/);
  await bad([{ pos: 'w4c', type: 1, R: 500, X: 0, zf: TABLE }], /Load 1: zf and plane belong to load type 3/);
  await bad([{ pos: 'w4c', type: 0, L: 1, plane: 'x' }], /Load 1: zf and plane belong to load type 3/);
  await bad([{ pos: 'w4c', zf: TABLE }], /Load 1: zf and plane belong to load type 3/);
  // the schema itself refuses what is not three numbers, too many rows and unknown keys
  for (const loads of [[measured([[7, 500]])], [measured([[7, '500', 0]])], [measured([[7, 500, 0, 1]])], [measured([])], [measured(Array.from({ length: 1002 }, (_, i) => [1 + i * 0.01, 50, 0]))],
    [measured(TABLE, { plane: 'x'.repeat(201) })], [measured(TABLE, { table: 1 })], [{ pos: 'w4c', type: 4, zf: TABLE }]]) {
    const r = await call(S.client, 'validate_model', { model: line(loads) });
    assert.equal(r.isError, true, JSON.stringify(loads).slice(0, 80));
  }
  // 1001 rows are accepted
  const full = await call(S.client, 'validate_model', { model: line([measured(Array.from({ length: 1001 }, (_, i) => [1 + i * 0.029, 50 + i * 0.1, -i * 0.05]))]) });
  assert.equal(full.isError, false, JSON.stringify(full.data).slice(0, 300));
});

test('share_link and export_maa carry the table; the .maa report says what MMANA loses', async () => {
  const m = line([measured(TABLE, { plane: PLANE })]);
  const l = await call(S.client, 'share_link', { model: m });
  assert.equal(l.isError, false, JSON.stringify(l.data));
  const back = await P.SWShare.decode(l.data.fragment);
  assert.deepEqual(back.model.loads[0].zf, TABLE); assert.equal(back.model.loads[0].plane, PLANE);
  assert.deepEqual(P.numeric(back.model).loads, P.numeric(m).loads);
  const v = await call(S.client, 'validate_model', { share_link: l.data.url });
  assert.deepEqual(v.data.model.loads[0].zf, TABLE);

  const e = await call(S.client, 'export_maa', { model: m });
  assert.equal(e.isError, false, JSON.stringify(e.data));
  assert.ok(e.data.maa.includes('w4c,\t1,\t420,\t-40\r\n'));
  assert.ok(e.data.maa.includes('Sommerwire ZF: 1, 3.5, 480, 12\r\n') && e.data.maa.includes('Sommerwire ZFPLANE: 1, ' + PLANE + '\r\n'));
  assert.equal(e.data.lossless, false);
  const lost = e.data.format_loss.find(x => /measured/.test(x));
  assert.match(lost, /^Load 1 \(w4c\): MMANA-GAL has no measured Z\(f\) table\. The file gives it a fixed 420 − j40 ohm, the table's value at the design frequency 7\.1 MHz/);
  assert.match(lost, /"Sommerwire ZF" comment lines.*Sommerwire reads.*MMANA-GAL ignores/);
  assert.ok(!e.data.format_loss.some(x => /Reopening the file changes the solver input/.test(x)), e.data.format_loss.join(' | '));
  // the exported text is a model source again, with the same table
  const again = await call(S.client, 'solve', { maa: e.data.maa, frequency: 7.1 }), direct = await call(S.client, 'solve', { model: m, frequency: 7.1 });
  assert.equal(again.data.results[0].R, direct.data.results[0].R); assert.equal(again.data.results[0].X, direct.data.results[0].X);
  // a design frequency outside the table: MMANA gets the nearest end row, and the report says so
  const far = await call(S.client, 'export_maa', { model: line([measured()], { freq: 1.8 }), frequency: 7.1 });
  assert.match(far.data.format_loss.find(x => /measured/.test(x)), /a fixed 480 \+ j12 ohm, the table's nearest row \(3\.5 MHz\), because the design frequency 1\.8 MHz is outside the table/);
  // .maa text whose table is damaged is refused with the row
  await refused('validate_model', { maa: e.data.maa.replace('Sommerwire ZF: 1, 8, 600, 50', 'Sommerwire ZF: 1, 8, -600, 50') }, /row 3 \(8 MHz\) has R = -600 ohm.*not passive/);
  await refused('validate_model', { maa: e.data.maa.replace(/Sommerwire ZF: 1,/g, 'Sommerwire ZF: 3,') }, /could not be read.*measured Z\(f\) rows for load 3/);
});

/* ---------- hosted HTTP: the same results inside the same bounds ---------- */
const protocol = '2025-11-25';
const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': protocol };
async function hosted(t) {
  const config = httpConfig({}), server = createHttpServer(config);
  server.listen(0, config.bind);
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const client = new Client({ name: 'sommerwire-feed-test', version: '1.0.0' }, { versionNegotiation: { mode: 'legacy' } });
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', base)));
  t.after(() => client.close());
  return { client, post: body => fetch(base + '/mcp', { method: 'POST', headers, body: JSON.stringify(body) }) };
}

test('hosted: measured loads solve as over stdio, a refused band says why, and the request bounds are unchanged', { timeout: 30000 }, async t => {
  // the limits this lane must not move
  assert.deepEqual(HTTP_BUDGET, { requests: 8, bodyMs: 5000, exchangeMs: 25000, solveMs: 15000, workerHeapMb: 192, solveBurst: 4, solveRefillMs: 5000, solveSegments: 1200, solveWork: 2_000_000_000, validateSegments: 32000, validateTotalSegments: 100000 });
  const h = await hosted(t);
  assert.deepEqual((await h.client.listTools()).tools.map(x => x.name).sort(), ['export_maa', 'export_touchstone_band', 'share_link', 'solve', 'validate_model']);
  const banded = line([measured()], { bands: [7.1, 50.15] });
  const a = await call(h.client, 'solve', { model: banded }), b = await call(S.client, 'solve', { model: banded });
  assert.equal(a.isError, false, JSON.stringify(a.data).slice(0, 300));
  assert.equal(a.data.results[0].R, b.data.results[0].R); assert.equal(a.data.results[0].X, b.data.results[0].X);
  // the hosted server hides solver error text, but this refusal is the caller's own input and is named
  assert.deepEqual(a.data.results[1], { f: 50.15, error: 'Load 1 (w4c): the measured Z(f) table covers 3.5 to 30 MHz; 50.15 MHz is outside it. Measured data is not extrapolated.' });
  const out = await call(h.client, 'solve', { model: line([measured()]), frequency: 50 });
  assert.equal(out.isError, true); assert.match(out.data.error, /50 MHz is outside it\. Measured data is not extrapolated/);
  const neg = await call(h.client, 'validate_model', { model: line([measured([[7, -5, 0]])]) });
  assert.equal(neg.isError, true); assert.match(neg.data.error, /not passive/);
  // 48000 JSON values per request, as before: twelve full tables are more than that and are refused before any parsing of the model
  const rows = Array.from({ length: 1001 }, (_, i) => [1 + i * 0.029, 50, 0]);
  const big = line(Array.from({ length: 12 }, () => measured(rows)));
  const res = await h.post({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'validate_model', arguments: { model: big } } });
  assert.equal(res.status, 400);
  // eleven fit the request bound, and the server then answers
  const eleven = await call(h.client, 'validate_model', { model: line(Array.from({ length: 11 }, () => measured(rows))) });
  assert.equal(eleven.isError, false, JSON.stringify(eleven.data).slice(0, 300));
});
