// Koen's five VHF/UHF examples (upstream d0676f6, IDs 61-65 in the app; tests/upstream-sync.test.js) over MCP: every tool
// takes their full names, the default and the older names are unchanged, a stdio solve gives the app's figures at each
// design frequency, share_link carries the model as it is, and the hosted guard lets them through (they are small).
// Simulated figures, not measurements.
import test from 'node:test';
import assert from 'node:assert/strict';
import { connect, call } from './helpers.js';
import { checkMesh } from '../src/http-budget.js';
import { resolveSource, prepare, EXAMPLE_NAMES, DEFAULT_EXAMPLE_NAME, SWShare } from '../src/core.js';

const plain = v => JSON.parse(JSON.stringify(v));
// name, design frequency, R and X from tests/upstream-sync.test.js (the same doubles as upstream's engine at eb1df17)
const VHF = [
  ['6 m, 3-element Yagi, 10 m up', 50.2, 44.95274604854576, -1.0078202691665714],
  ['2 m, quarter-wave ground plane, 45° radials', 145, 49.98967960378, -0.03247094339047055],
  ['2 m, 5/8-wave vertical with base coil', 145, 49.99663727690429, -0.06517327161594039],
  ['2 m, 6-element Yagi, direct 50 Ω feed', 145, 53.2060464787936, 4.348379593191855],
  ['70 cm, 9-element Yagi, direct 50 Ω feed', 435, 53.35811503863692, 6.050523300944719]
];

let S;
test.before(async () => { S = await connect(); });
test.after(async () => { await S.close(); });

test('built-ins: the five follow every older example, each tool takes their names, the default is unchanged', async () => {
  // after them only upstream's EFOC29 with 25 m of RG-58 (ID 66, test/system-chain.test.js)
  assert.deepEqual(plain(EXAMPLE_NAMES.slice(-6, -1)), VHF.map(v => v[0]));
  assert.equal(EXAMPLE_NAMES.at(-1), 'EFOC29 end-fed, flat top at 8 m, with 25 m of RG-58 to the radio');
  assert.equal(EXAMPLE_NAMES.indexOf('RF.Guru VertX D, 20–10 m'), EXAMPLE_NAMES.length - 7, 'VertX D right before them');
  assert.equal(DEFAULT_EXAMPLE_NAME, 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, flat top');
  const { tools } = await S.client.listTools();
  for (const t of tools.filter(t => t.name !== 'export_touchstone_band')) for (const [name] of VHF) assert.ok(t.inputSchema.properties.example.enum.includes(name), t.name + ': ' + name);
});

test('stdio solve (simulation): each at its design frequency gives the app\'s figures, without warnings', async () => {
  for (const [name, f, R, X] of VHF) {
    const { isError, data } = await call(S.client, 'solve', { example: name, include_bands: false });
    assert.equal(isError, false, JSON.stringify(data.error));
    assert.deepEqual([data.kind, data.name, data.frequencies], ['simulation', name, [f]]);
    const r = data.results[0];
    assert.ok(Math.abs(r.R - R) <= 1e-9 && Math.abs(r.X - X) <= 1e-9, name + ': ' + r.R + ' j' + r.X);
    assert.deepEqual(r.warnings, [], name);
  }
});

test('share_link and the hosted guard: the model travels as it is; the hosted budget solves them', async () => {
  for (const [name, f] of VHF) {
    const { isError, data } = await call(S.client, 'share_link', { example: name });
    assert.equal(isError, false);
    assert.match(data.url, /^https:\/\/sommerwire\.app\/#sw=1\.[a-z]\.[A-Za-z0-9_-]+$/);
    const back = await SWShare.decode(data.fragment), src = await resolveSource({ example: name });
    assert.deepEqual(plain(back.model), plain(src.model), name);
    assert.equal(back.calcFreq, f, name);
    assert.doesNotThrow(() => checkMesh(prepare(src).num, [f], { solve: true }), name);
  }
});
