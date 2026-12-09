// RF.Guru VertX D, 20–10 m over MCP (validation/vertx-d): the built-in name on every tool, the same model, calculation
// frequency, view and solver input as its share link (tests/fixtures/vertx-d.share), a share_link that decodes to that
// link's payload (its deflate bytes depend on the runtime's zlib, so they are not compared), one stdio solve against the
// stored study, and the hosted guard. The guard (src/http-budget.js) is not
// changed: like A, B and C, D's 64 radials exceed its segments per frequency, so every band is refused before solving
// (documented). The model has about 1,400 segments, so only one band is solved here. Simulated figures, not measurements.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { connect, call, ROOT } from './helpers.js';
import { checkMesh } from '../src/http-budget.js';
import { resolveSource, prepare, meshCheck, EXAMPLE_NAMES, DEFAULT_EXAMPLE_NAME, SWShare } from '../src/core.js';

const plain = v => JSON.parse(JSON.stringify(v));
const study = JSON.parse(readFileSync(path.join(ROOT, 'validation/vertx-d/results.json'), 'utf8'));
const NAME = 'RF.Guru VertX D, 20–10 m', C = 'RF.Guru VertX C, no 40/80 m wires, 15 and 10 m wires sloped out';
const F0 = 14.175, BANDS = [14.175, 18.118, 21.225, 24.94, 28.5];
const LINK = readFileSync(path.join(ROOT, 'tests', 'fixtures', 'vertx-d.share'), 'utf8').trim();
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, what + ': ' + a + ' vs ' + b);
const row = f => study.centres.find(r => r.f === f);
const payloadOf = hash => {
  const m = /#sw=1\.([a-z])\.(.*)$/.exec(hash), bytes = Buffer.from(m[2], 'base64url');
  return JSON.parse((m[1] === 'd' ? zlib.inflateRawSync(bytes) : bytes).toString('utf8'));
};

let S;
test.before(async () => { S = await connect(); });
test.after(async () => { await S.close(); });

test('built-in: VertX D follows VertX C, every model tool takes it by name, and the default is still the EFOC29 flat top', async () => {
  assert.equal(EXAMPLE_NAMES.indexOf(NAME), EXAMPLE_NAMES.indexOf(C) + 1, 'D right after C');
  assert.equal(DEFAULT_EXAMPLE_NAME, 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, flat top');
  const { tools } = await S.client.listTools();
  for (const t of tools.filter(t => t.name !== 'export_touchstone_band')) assert.ok(t.inputSchema.properties.example.enum.includes(NAME), t.name);
});

test('parity: by name and by its link, the same model, frequency, view, estimate and solver input', async () => {
  const byName = await resolveSource({ example: NAME }), byLink = await resolveSource({ share_link: LINK });
  assert.deepEqual(byName.model, byLink.model, 'model, name included');
  assert.deepEqual([byName.calcFreq, byName.view, byName.estimate], [byLink.calcFreq, byLink.view, byLink.estimate]);
  assert.deepEqual([byName.calcFreq, byName.view, byName.model.bands], [F0, {}, BANDS], 'opens at 14.175 MHz, five bands, no view');
  const a = prepare(byName), b = prepare(byLink);
  assert.deepEqual(a.num, plain(b.num), 'solver input');
  assert.deepEqual([a.freqs, a.userWires], [b.freqs, b.userWires]);
});

test('share_link by name: a link that decodes to the stored link\'s payload: the model, its name included, 14.175 MHz and no view', async () => {
  const { isError, data } = await call(S.client, 'share_link', { example: NAME });
  assert.equal(isError, false);
  assert.match(data.url, /^https:\/\/sommerwire\.app\/#sw=1\.d\.[A-Za-z0-9_-]+$/);
  assert.equal(data.url, 'https://sommerwire.app/' + data.fragment);
  assert.match(LINK, /^https:\/\/sommerwire\.app\/#sw=1\.d\.[A-Za-z0-9_-]+$/, 'the stored link, one line');
  // the deflate bytes of a fresh link depend on the runtime's zlib (Node builds differ): compare what it decodes to
  assert.deepEqual(payloadOf(data.fragment), payloadOf(LINK), 'the same decoded payload');
  const mine = await SWShare.decode(data.fragment), theirs = await SWShare.decode(new URL(LINK).hash);
  assert.deepEqual([plain(mine.model), mine.calcFreq, plain(mine.view)], [plain(theirs.model), theirs.calcFreq, plain(theirs.view)]);
  assert.deepEqual([mine.calcFreq, plain(mine.view), mine.model.name], [F0, {}, NAME]);
  assert.deepEqual([data.calc_frequency, data.view], [F0, {}]);
});

test('validate_model by name: every band meshes within 2500 unknowns as stored; wire ends only, no warning', async () => {
  const { isError, data } = await call(S.client, 'validate_model', { example: NAME });
  assert.equal(isError, false);
  assert.deepEqual([data.name, data.calc_frequency, data.bands], [NAME, F0, BANDS]);
  const mesh = meshCheck(prepare(await resolveSource({ example: NAME })).num, BANDS);
  assert.ok(mesh.every(m => m.fits));
  assert.deepEqual(mesh.map(m => [m.f, m.unknowns]), BANDS.map(f => [f, row(f).unknowns]), 'unknowns as stored');
  assert.equal(data.topology.rule, 'explicit');
  assert.deepEqual([data.topology.warnings, data.topology.advisories], [[], []]);
});

test('stdio solve (simulation): D by name at 14.175 MHz matches the stored study; no warning', async () => {
  const { isError, data } = await call(S.client, 'solve', { example: NAME, include_bands: false });
  assert.equal(isError, false, JSON.stringify(data.error));
  assert.deepEqual([data.kind, data.name, data.frequencies], ['simulation', NAME, [F0]]);
  const r = data.results[0], b = row(F0);
  near(r.R, b.R, 1e-6, 'R'); near(r.X, b.X, 1e-6, 'X'); near(r.swr, b.swr, 1e-6, 'SWR');
  assert.deepEqual(r.warnings, []);
  assert.equal(r.flags.perfect_mirror_fallback, false);
});

test('hosted guard (unchanged): every band of D is refused, alone and together, before any solve; validation fits', async () => {
  const q = prepare(await resolveSource({ example: NAME }));
  for (const f of BANDS) assert.throws(() => checkMesh(q.num, [f], { solve: true }), /hosted solve work budget/, String(f));
  assert.throws(() => checkMesh(q.num, BANDS, { solve: true }), /hosted solve work budget/);
  assert.doesNotThrow(() => checkMesh(q.num, BANDS));
});
