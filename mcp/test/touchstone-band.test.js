import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { connect } from './helpers.js';

test('SDK lists a strict read-only reference export and returns both original files', async t => {
  const { client, close } = await connect();
  t.after(close);
  const tool = (await client.listTools()).tools.find(tool => tool.name === 'export_touchstone_band');
  assert.ok(tool, 'dedicated reference export is listed');
  assert.equal(tool.annotations.readOnlyHint, true);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['separation_m']);
  assert.equal(tool.inputSchema.additionalProperties, false);
  assert.deepEqual(tool.inputSchema.required, ['separation_m']);
  assert.deepEqual(tool.inputSchema.properties.separation_m.enum, [1, 1.5, 1.75, 2]);
  for (const separation_m of [1, 1.5, 1.75, 2]) {
    const result = await client.callTool({ name: tool.name, arguments: { separation_m } });
    assert.ok(!result.isError);
    const data = result.structuredContent;
    assert.equal(data.kind, 'qualified_reference_export');
    assert.equal(data.separation_m, separation_m);
    assert.deepEqual(data.files.map(file => file.name), ['antenna.s2p', 'antenna.json']);
    const [network, sidecar] = data.files;
    for (const file of data.files) {
      assert.equal(Buffer.byteLength(file.text), file.bytes);
      assert.equal(createHash('sha256').update(file.text).digest('hex'), file.sha256);
    }
    const meta = JSON.parse(sidecar.text);
    assert.equal(meta.separation_m, separation_m);
    assert.equal(meta.text_sha256, network.sha256);
  }
  for (const args of [{}, { separation_m: '1' }, { separation_m: 1.6 }, { separation_m: 1, frequency: 14 }]) {
    const result = await client.callTool({ name: tool.name, arguments: args });
    assert.equal(result.isError, true);
    assert.equal(result.structuredContent?.files, undefined);
  }
});
