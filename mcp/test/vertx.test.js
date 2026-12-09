// RF.Guru VertX presets over MCP (validation/vertx): the three built-in names on every tool, the same model, calculation
// frequency, view and solver input as the three supplied share links (tests/fixtures/vertx-a.share, vertx-b.share,
// vertx-c.share), a share_link that carries the link's payload under the preset's name, one stdio solve against the
// stored study, and the hosted guard. The guard (src/http-budget.js) is not changed: it refuses every band of all three,
// one frequency at a time too, before solving (documented). The models have 75-79 wires and about 1,400 segments, so
// only one band is solved here. Simulated figures, not measurements.
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { connect, call, ROOT } from './helpers.js';
import { createHttpServer, httpConfig } from '../src/http-server.js';
import { checkMesh } from '../src/http-budget.js';
import { resolveSource, prepare, meshCheck, EXAMPLE_NAMES, SWShare } from '../src/core.js';

const plain = v => JSON.parse(JSON.stringify(v));
const study = JSON.parse(readFileSync(path.join(ROOT, 'validation/vertx/results.json'), 'utf8'));
const PRESETS = [
  { name: 'RF.Guru VertX A, original layout', file: 'vertx-a.share', link: 'VertX 80/40/20/15/10, tuned (A: wires beside the tube)' },
  { name: 'RF.Guru VertX B, 10 m wire sloped out', file: 'vertx-b.share', link: 'VertX 80/40/20/15/10, tuned (B: 10 m wire sloped out)' },
  { name: 'RF.Guru VertX C, no 40/80 m wires, 15 and 10 m wires sloped out', file: 'vertx-c.share',
    link: 'VertX 20/15/10, tuned (C: no 40/80 m wires, 15 and 10 m wires sloped out)' }
];
const F0 = 14.175;
const fixture = f => readFileSync(path.join(ROOT, 'tests', 'fixtures', f), 'utf8').trim();
const payloadOf = hash => {
  const m = /#sw=1\.([a-z])\.(.*)$/.exec(hash), bytes = Buffer.from(m[2], 'base64url');
  return (m[1] === 'd' ? zlib.inflateRawSync(bytes) : bytes).toString('utf8');
};
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, what + ': ' + a + ' vs ' + b);
const row = (name, f) => study.presets.find(p => p.name === name).results.find(r => r.f === f);

let S;
test.before(async () => { S = await connect(); });
test.after(async () => { await S.close(); });

test('built-ins: the three VertX names, in order, and every model tool takes them by name', async () => {
  const at = EXAMPLE_NAMES.indexOf(PRESETS[0].name);
  assert.ok(at >= 0, 'VertX A is a built-in');
  assert.deepEqual(Array.from(EXAMPLE_NAMES.slice(at, at + 3)), PRESETS.map(p => p.name), 'A, B, C in this order');
  const { tools } = await S.client.listTools();
  assert.deepEqual(tools.map(t => t.name).sort(), ['export_maa', 'export_touchstone_band', 'share_link', 'solve', 'validate_model']);
  for (const t of tools.filter(t => t.name !== 'export_touchstone_band')) for (const p of PRESETS) assert.ok(t.inputSchema.properties.example.enum.includes(p.name), t.name + ': ' + p.name);
});

test('parity: by name and by its supplied link, the same model (name aside), frequency, view, estimate and solver input', async () => {
  for (const p of PRESETS) {
    const byName = await resolveSource({ example: p.name }), byLink = await resolveSource({ share_link: fixture(p.file) });
    assert.equal(byName.model.name, p.name); assert.equal(byLink.model.name, p.link);
    assert.deepEqual(byName.model, Object.assign(plain(byLink.model), { name: p.name }), p.name + ': model');
    assert.deepEqual([byName.calcFreq, byName.view, byName.estimate], [byLink.calcFreq, byLink.view, byLink.estimate], p.name);
    assert.deepEqual([byName.calcFreq, byName.view], [F0, {}], p.name + ': opens at 14.175 MHz with no view of its own');
    const a = prepare(byName), b = prepare(byLink);
    assert.deepEqual(a.num, Object.assign(plain(b.num), { name: p.name }), p.name + ': solver input');
    assert.deepEqual([a.freqs, a.userWires], [b.freqs, b.userWires], p.name);
  }
});

test('validate_model by name: every band meshes within the 2500-unknown limit; junctions at wire ends only, no warning', async () => {
  for (const p of PRESETS) {
    const { isError, data } = await call(S.client, 'validate_model', { example: p.name });
    assert.equal(isError, false, p.name);
    assert.deepEqual([data.name, data.calc_frequency, data.view], [p.name, F0, {}], p.name);
    const st = study.presets.find(x => x.name === p.name);
    assert.deepEqual(data.bands, st.bands, p.name + ': bands');
    const mesh = meshCheck(prepare(await resolveSource({ example: p.name })).num, st.bands);
    assert.ok(mesh.every(m => m.fits), p.name + ': fits');
    assert.deepEqual(mesh.map(m => [m.f, m.unknowns]), st.bands.map(f => [f, row(p.name, f).unknowns]), p.name + ': unknowns as stored');
    assert.equal(data.topology.rule, 'explicit', p.name);
    assert.deepEqual([data.topology.warnings, data.topology.advisories], [[], []], p.name);
  }
});

test('share_link by name: the link carries the supplied payload, with only the name changed and no view', async () => {
  for (const p of PRESETS) {
    const { isError, data } = await call(S.client, 'share_link', { example: p.name });
    assert.equal(isError, false, p.name);
    assert.match(data.url, /^https:\/\/sommerwire\.app\/#sw=1\.d\./);
    const mine = payloadOf(data.fragment), theirs = payloadOf(fixture(p.file));
    assert.equal(JSON.parse(mine).model.name, p.name);
    assert.equal(mine.split(JSON.stringify(p.name)).length, 2, p.name + ': the name once');
    assert.equal(mine.replace(JSON.stringify(p.name), JSON.stringify(p.link)), theirs, p.name + ': the same JSON text, byte for byte');
  }
});

test('stdio solve (simulation): VertX A by name at 14.175 MHz matches the stored study of its link; no warning', async () => {
  const p = PRESETS[0], { isError, data } = await call(S.client, 'solve', { example: p.name, include_bands: false });
  assert.equal(isError, false, JSON.stringify(data.error));
  assert.deepEqual([data.kind, data.name, data.frequencies], ['simulation', p.name, [F0]]);
  const r = data.results[0], b = row(p.name, F0);
  near(r.R, b.R, 1e-6, 'R'); near(r.X, b.X, 1e-6, 'X'); near(r.swr, b.swr, 1e-6, 'SWR');
  assert.deepEqual(r.warnings, []);
  assert.equal(r.flags.perfect_mirror_fallback, false);
  assert.deepEqual([data.topology.rule, data.topology.warnings], ['explicit', []]);
});

test('hosted guard (unchanged): every band of all three is refused, alone and together, before any solve', async () => {
  for (const p of PRESETS) {
    const q = prepare(await resolveSource({ example: p.name })), bands = study.presets.find(x => x.name === p.name).bands;
    for (const f of bands) assert.throws(() => checkMesh(q.num, [f], { solve: true }), /hosted solve work budget/, p.name + ' ' + f);
    assert.throws(() => checkMesh(q.num, bands, { solve: true }), /hosted solve work budget/, p.name + ': all bands');
    assert.doesNotThrow(() => checkMesh(q.num, bands), p.name + ': validation fits the hosted mesh budget');
  }
});

test('hosted HTTP: solve of a VertX preset is refused with the work-budget message; validate_model, share_link and export_maa work', { timeout: 60000 }, async t => {
  const config = httpConfig({});
  const server = createHttpServer(config);
  server.listen(0, config.bind);
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  const client = new Client({ name: 'sommerwire-vertx-test', version: '1.0.0' }, { versionNegotiation: { mode: 'legacy' } });
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', `http://127.0.0.1:${server.address().port}`)));
  t.after(() => client.close());
  for (const p of PRESETS) {
    const refused = await call(client, 'solve', { example: p.name, frequency: F0, include_bands: false });
    assert.equal(refused.isError, true, p.name);
    assert.match(refused.data.error, /hosted solve work budget[^]*local stdio/, p.name);
  }
  const v = await call(client, 'validate_model', { example: PRESETS[2].name });
  assert.equal(v.isError, false, JSON.stringify(v.data.error));
  const s = await call(client, 'share_link', { example: PRESETS[2].name });
  assert.equal(s.isError, false);
  const back = await SWShare.decode(s.data.fragment);
  assert.equal(back.model.wires.length, 75);
  const e = await call(client, 'export_maa', { example: PRESETS[2].name });
  assert.equal(e.isError, false, JSON.stringify(e.data.error));
  assert.equal((e.data.maa.match(/^Sommerwire JUNCTIONS: explicit\r?$/gm) || []).length, 1, 'the junction rule travels in the file');
});
