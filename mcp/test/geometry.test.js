// Solve returns the page's geometry summary on the same numeric model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { connect, call, appForParity, dipole } from './helpers.js';

const P = appForParity();
const plain = v => JSON.parse(JSON.stringify(v));
let S;
test.before(async () => { S = await connect(); });
test.after(async () => { await S.close(); });

const FEED4 = { name: '4 m feed, sloping return', freq: 3.6, wires: [
  { x1: 0, y1: 0, z1: 4, x2: 0, y2: 0, z2: 12, r: 1, seg: -1 },
  { x1: 0, y1: 0, z1: 4, x2: 21, y2: 0, z2: 4, r: 1, seg: -1 },
  { x1: 0, y1: 0, z1: 4, x2: -3, y2: 0, z2: 0, r: 1, seg: -1 }], sources: [{ pos: 'w1b', phase: 0, mag: 1 }], ground: { type: 2, eps: 13, sigma: 0.005 } };

test('solve returns the page\'s geometry summary for the model it solved', async () => {
  for (const [model, f] of [[dipole(), 14.15], [FEED4, 3.6]]) {
    const { isError, data } = await call(S.client, 'solve', { model, include_bands: false });
    assert.equal(isError, false, JSON.stringify(data));
    const num = P.numeric(model), want = plain(P.MM.geometrySummary(num, f, { userWires: model.wires.length }));
    assert.deepEqual(data.geometry, want);
  }
});

test('the 4 m feed model: 8 m, 21 m and the measured 5 m return; no sides claimed', async () => {
  const { data } = await call(S.client, 'solve', { model: FEED4, include_bands: false });
  assert.deepEqual(data.geometry.wires.map(w => [w.id, +w.len.toFixed(6)]), [['w1', 8], ['w2', 21], ['w3', 5]]);
  assert.deepEqual(data.geometry.sides, []);
  assert.equal(data.geometry.radiatorLength, undefined);
  assert.ok(data.geometry.wires.every(w => w.role === undefined));
});

test('feed-end L roles survive a renamed, reordered v1 share link with the source remapped', async () => {
  const example = P.EXAMPLES.find(e => e.name === 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, inverted L');
  const model = P.build(example);
  model.name = 'Renamed share';
  model.comment = '';
  model.wires.unshift(model.wires.pop());
  model.sources[0].pos = 'w2b';
  const share_link = await P.SWShare.encode({ model, calcFreq: model.freq, view: {} });
  assert.match(share_link, /^#sw=1\./);
  const { isError, data } = await call(S.client, 'solve', { share_link, include_bands: false });
  assert.equal(isError, false, JSON.stringify(data));
  assert.deepEqual(data.geometry.wires.map(w => [w.id, +w.len.toFixed(2), w.role, w.orientation]), [
    ['w1', 12.84, 'return', undefined], ['w2', 8, 'radiator', 'vertical'], ['w3', 21, 'radiator', 'horizontal']
  ]);
  assert.equal(data.geometry.radiatorLength, 29);
  assert.equal(+data.geometry.total.toFixed(2), 41.84);
});

test('a house: its wires are not in the geometry summary', async () => {
  const model = dipole({ objects: [{ x: 30, y: 0, len: 10, wid: 8, eave: 5, ridge: 7, rot: 0, roof: 'metal', grid: 2, gutters: 'none', pipes: 0 }] });
  const { data } = await call(S.client, 'solve', { model, include_bands: false });
  assert.equal(data.geometry.wires.length, 1); assert.ok(data.geometry.houseWires > 0);
});
