import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { cases, lookup, verifyPair } from '../../touchstone/catalog.mjs';

const root = new URL('../../touchstone/', import.meta.url);

test('the four numeric separations own four exact pairs', async () => {
  assert.deepEqual(cases.map(c => c.separation_m), [1, 1.5, 1.75, 2]);
  for (const descriptor of cases) {
    assert.equal(lookup({ separation_m: descriptor.separation_m }), descriptor);
    const dir = new URL(descriptor.directory + '/', root);
    assert.deepEqual((await readdir(dir)).sort(), ['antenna.json', 'antenna.s2p']);
    assert.deepEqual(descriptor.files.map(f => f.name), ['antenna.s2p', 'antenna.json']);
    const pair = await Promise.all(descriptor.files.map(f => readFile(new URL(f.name, dir))));
    await verifyPair(descriptor, pair);
    const sidecar = JSON.parse(pair[1]);
    assert.equal(sidecar.separation_m, descriptor.separation_m);
    const other = cases.find(c => c !== descriptor);
    await assert.rejects(verifyPair(other, pair));
    await assert.rejects(verifyPair({ ...descriptor }, pair));
    await assert.rejects(verifyPair(descriptor, [pair[0]]));
    for (const i of [0, 1]) {
      const bad = pair.map(b => Buffer.from(b));
      bad[i][0] ^= 1;
      await assert.rejects(verifyPair(descriptor, bad));
    }
  }
});

test('refuse unsupported values, inherited inputs and additional keys', () => {
  for (const value of ['1', '1.50', null, false, 1.501, 1.7, Infinity, NaN, [1], { valueOf: () => 1 }]) {
    assert.throws(() => lookup({ separation_m: value }));
  }
  for (const args of [{}, null, 1, [1], Object.create({ separation_m: 1 }), { separation_m: 1, path: 'example' }]) {
    assert.throws(() => lookup(args));
  }
});
