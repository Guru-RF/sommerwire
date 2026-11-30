// The junction report (topology.js) in the tool output: validate_model and solve return, beside what they returned
// before, the electrical graph of the mesh the solver uses, with its warnings (a near miss, a joint made by the mesh
// alone, a graph that changes with the frequency) and advisories. An added field only: no new tool, no new required
// argument, the same defaults. The opt-in junction rule is an optional model field.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { connect, call, appForParity, dipole, ROOT } from './helpers.js';

const P = appForParity();
createRequire(import.meta.url)(path.join(ROOT, 'topology.js'));
const T = globalThis.SWTopology;
const plain = v => JSON.parse(JSON.stringify(v));
let S;
test.before(async () => { S = await connect(); });
test.after(async () => { await S.close(); });

const GROUNDED = 'DX Commander vertical, fed against the ground';
const w = (x1, y1, z1, x2, y2, z2, seg) => ({ x1, y1, z1, x2, y2, z2, r: 1, seg });
const TEE = extra => Object.assign({ name: 'T on an unbroken wire', freq: 14.175, wires: [w(-7, 0, 0, -5, 0, 0, 4), w(-5, 0, 0, 5, 0, 0, 20), w(0, 0, 0, 1, 2, 3, 12)],
  sources: [{ pos: 'w1c', phase: 0, mag: 1 }], ground: { type: 0 } }, extra);
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ' got ' + a + ', expected ' + b + ' ± ' + tol);

test('validate_model names the grounded DX Commander near miss without solving, and keeps every field it had', async () => {
  const { isError, data } = await call(S.client, 'validate_model', { example: GROUNDED });
  assert.equal(isError, false, JSON.stringify(data));
  assert.deepEqual(Object.keys(data), ['ok', 'source', 'name', 'design_frequency', 'calc_frequency', 'bands', 'frequencies', 'view', 'counts', 'estimate', 'mesh', 'topology', 'notes', 'assumptions', 'model']);
  const t = data.topology;
  assert.deepEqual(Object.keys(t), ['rule', 'frequency', 'signature', 'stable', 'signatures', 'counts', 'junctions', 'open_ends', 'warnings', 'advisories', 'truncated', 'approximate', 'notes']);
  assert.equal(t.rule, 'legacy'); assert.equal(t.frequency, 7.15); assert.equal(t.stable, true); assert.equal(t.truncated, false); assert.equal(t.approximate, false);
  assert.deepEqual(t.counts, { junctions: 8, open_ends: 7, warnings: 1, advisories: 0, house_junctions: 0, house_open_ends: 0 });
  assert.match(t.signature, /^swt1-[0-9a-f]{16}$/);
  assert.deepEqual(t.signatures, [{ f: 7.15, signature: t.signature }]);
  assert.deepEqual(t.warnings.map(x => [x.code, x.ends, x.short]), [['near-miss', ['w1e', 'w2b', 'w8b', 'w12b'], 'w1e+w2b+w8b – w12b, 0.050 mm apart']]);
  assert.equal(t.warnings[0].text, 'w1e+w2b+w8b and w12b are 0.050 mm apart and not connected (closer than their radii together, 1.60 mm). If they should join, give them the same coordinates.');
  near(t.warnings[0].distance, 5e-5, 1e-12);
  assert.deepEqual(t.junctions.map(j => [j.id, j.degree, j.kind]), [['w1b+w6e+w7b+w11b', 4, 'ends'], ['w1e+w2b+w8b', 3, 'ends'], ['w2e+w3b+w9b+w13b', 4, 'ends'], ['w3e+w4b+w14b+w16b', 4, 'ends'],
    ['w4e+w5b+w15b+w17b', 4, 'ends'], ['w5e+w6b+w10b+w18b', 4, 'ends'], ['w7e+w8e+w9e+w16e+w17e+w18e+w19b', 7, 'ends'], ['w19e', 1, 'ground']]);
  assert.deepEqual(t.open_ends.map(o => o.end), ['w10e', 'w11e', 'w12b', 'w12e', 'w13e', 'w14e', 'w15e']);
  assert.ok(t.notes.some(n => /nothing is joined, moved or split/.test(n)));
  // the same report as the module gives for the app's numeric model
  const ex = P.EXAMPLES.find(e => e.name === GROUNDED), num = P.numeric(P.build(ex)), want = plain(T.analyze(num, 7.15, { userWires: 19, freqs: [7.15] }));
  assert.equal(t.signature, want.signature); assert.deepEqual(t.warnings, want.warnings); assert.deepEqual(t.junctions, want.junctions);
});

test('solve returns the same report beside the results, and the results are those of the legacy rule', async () => {
  const { isError, data } = await call(S.client, 'solve', { example: GROUNDED, frequency: 28.5, include_bands: false });
  assert.equal(isError, false, JSON.stringify(data));
  assert.deepEqual(Object.keys(data), ['ok', 'kind', 'notice', 'source', 'name', 'calc_frequency', 'frequencies', 'assumptions', 'model_comment', 'geometry', 'topology', 'results', 'elapsed_ms']);
  assert.equal(data.topology.rule, 'legacy');
  assert.deepEqual(data.topology.warnings.map(x => x.short), ['w1e+w2b+w8b – w12b, 0.050 mm apart']);
  near(data.results[0].R, 32.658, 0.002); near(data.results[0].X, -118.794, 0.002);
  // the external 16-radial model is a separate matter: clean
  const clean = (await call(S.client, 'validate_model', { maa: fs.readFileSync(path.join(ROOT, 'models', 'DX Commander 16 radials.maa'), 'utf8') })).data.topology;
  assert.deepEqual(clean.warnings, []); assert.deepEqual(clean.advisories, []);
  assert.deepEqual(clean.junctions.map(j => j.degree).sort((a, b) => a - b), [4, 4, 4, 4, 4, 4, 7, 17]);
});

test('the parity-dependent T: joined by the mesh at 20 segments and said so, open at 21; the opt-in keeps it open at both', async () => {
  const zOf = async model => { const { isError, data } = await call(S.client, 'solve', { model, include_bands: false }); assert.equal(isError, false, JSON.stringify(data)); return data; };
  const a = await zOf(TEE());
  near(a.results[0].R, 708.8276, 1e-3); near(a.results[0].X, -2563.1546, 1e-3);
  assert.deepEqual(a.topology.warnings.map(x => [x.code, x.connected, x.short]), [['mesh-junction', true, 'w3b on w2, joined by the mesh only']]);
  assert.deepEqual(a.topology.junctions.map(j => [j.id, j.degree, j.kind]), [['w1e+w2b', 2, 'ends'], ['w2*+w3b', 3, 'mesh']]);
  const odd = TEE(); odd.wires[1].seg = 21;
  const b = await zOf(odd);
  near(b.results[0].X, -2517.7904, 1e-3);
  assert.deepEqual(b.topology.warnings.map(x => [x.code, x.connected]), [['mesh-junction', false]]);
  assert.notEqual(b.topology.signature, a.topology.signature);
  // the opt-in: an optional model field; the default stays the legacy rule
  const c = await zOf(TEE({ junctions: 'explicit' }));
  assert.equal(c.topology.rule, 'explicit');
  near(c.results[0].R, 743.9133, 1e-3); near(c.results[0].X, -2517.0212, 1e-3);
  assert.deepEqual(c.topology.warnings, []);
  assert.deepEqual(c.topology.advisories.map(x => [x.code, x.short]), [['open-tee', 'w3b on w2, open']]);
  assert.equal(c.topology.signature, b.topology.signature, 'the explicit graph is the open graph, at every segmentation');
  assert.ok(c.assumptions.some(x => /Junctions at wire ends only/.test(x)), 'said among the assumptions');
  assert.ok(!a.assumptions.some(x => /Junctions/.test(x)), 'nothing added for the default rule');
  const same = await zOf(TEE({ junctions: 'legacy' }));
  near(same.results[0].X, -2563.1546, 1e-3); assert.equal(same.topology.rule, 'legacy');
  // any other value is refused by the schema
  const bad = await call(S.client, 'solve', { model: TEE({ junctions: 'auto' }), include_bands: false });
  assert.equal(bad.isError, true);
});

test('a graph that changes with the frequency is the first warning, with the signature at every frequency', async () => {
  const model = TEE({ freq: 14.9, bands: [14.9, 14.175] }); model.wires[1].seg = 0;      // automatic count: 20 at 14.9 MHz, 19 at 14.175 MHz
  const { data } = await call(S.client, 'validate_model', { model });
  const t = data.topology;
  assert.equal(t.stable, false);
  assert.deepEqual(t.signatures.map(x => x.f), [14.9, 14.175]); assert.notEqual(t.signatures[0].signature, t.signatures[1].signature);
  assert.deepEqual(t.warnings.map(x => x.code), ['frequency-dependent', 'mesh-junction']);
  assert.equal(t.warnings[0].text, 'The wires are joined differently at 14.9 MHz and 14.175 MHz: w3b on w2 only at 14.9 MHz. Results at these frequencies are for different antennas.');
  // with the opt-in: one graph
  const ex = (await call(S.client, 'validate_model', { model: Object.assign({}, model, { junctions: 'explicit' }) })).data.topology;
  assert.equal(ex.stable, true); assert.equal(ex.signatures[0].signature, ex.signatures[1].signature);
});

test('the opt-in travels: share_link carries it, export_maa writes its line and reopens without loss; a model without it is written as before', async () => {
  const link = (await call(S.client, 'share_link', { model: TEE({ junctions: 'explicit' }) })).data;
  assert.equal((await P.SWShare.decode(link.fragment)).model.junctions, 'explicit');
  assert.equal((await call(S.client, 'validate_model', { share_link: link.url })).data.topology.rule, 'explicit');
  assert.equal((await call(S.client, 'validate_model', { share_link: link.url })).data.model.junctions, 'explicit');
  const plainLink = (await call(S.client, 'share_link', { model: TEE() })).data;
  assert.ok(!('junctions' in (await P.SWShare.decode(plainLink.fragment)).model));
  assert.ok(!('junctions' in (await call(S.client, 'validate_model', { model: TEE() })).data.model));
  const maa = (await call(S.client, 'export_maa', { model: TEE({ junctions: 'explicit' }) })).data;
  assert.match(maa.maa, /^Sommerwire JUNCTIONS: explicit\r?$/m);
  assert.ok(!maa.format_loss.some(x => /Reopening the file changes/.test(x)), maa.format_loss.join(' | '));
  assert.ok(maa.format_loss.some(x => /junction rule/i.test(x)), 'MMANA-GAL does not read the line: said');
  assert.equal((await call(S.client, 'validate_model', { maa: maa.maa })).data.topology.rule, 'explicit');
  const before = (await call(S.client, 'export_maa', { model: TEE() })).data;
  assert.doesNotMatch(before.maa, /JUNCTIONS/); assert.equal(before.lossless, true);
});

test('long lists are cut, with the totals kept: house wires are counted and not listed', async () => {
  const model = dipole({ objects: [{ x: 30, y: 0, len: 10, wid: 8, eave: 5, ridge: 7, rot: 0, roof: 'metal', grid: 1, gutters: 'metal', pipes: 2 }] });
  const { isError, data } = await call(S.client, 'validate_model', { model });
  assert.equal(isError, false, JSON.stringify(data));
  const t = data.topology;
  assert.deepEqual(t.junctions, []); assert.deepEqual(t.open_ends.map(o => o.end), ['w1b', 'w1e']);
  assert.ok(t.counts.house_junctions > 50, JSON.stringify(t.counts));
  assert.equal(t.counts.junctions, 0); assert.equal(t.counts.open_ends, 2);
  assert.ok(JSON.stringify(t).length < 4000, 'a house does not swell the report: ' + JSON.stringify(t).length + ' bytes');
  // many user junctions: the first 60 listed, the total in counts, truncated said
  const zig = Array.from({ length: 150 }, (_, i) => w(i * 0.1, i % 2, 10, (i + 1) * 0.1, (i + 1) % 2, 10, 1));
  const big = (await call(S.client, 'validate_model', { model: { name: 'zigzag', freq: 14.15, wires: zig, sources: [{ pos: 'w1c' }], ground: { type: 0 } } })).data.topology;
  assert.equal(big.counts.junctions, 149); assert.equal(big.junctions.length, 60); assert.equal(big.truncated, true);
});

test('the report is an addition: if it cannot be made, the output says so in its place and the tool does not fail', async () => {
  const { topology } = await import('../src/core.js');
  // no model at all is the one input that cannot be meshed here; a tool never gets this far with it
  const t = topology({ num: null, userWires: 0 }, 14.175, [14.175]);
  assert.deepEqual(Object.keys(t), ['unavailable']);
  assert.match(t.unavailable, /^The junction report could not be made for this model: \S/);
  // the hosted server does not pass internal error texts on, here as for a failed solve
  assert.deepEqual(topology({ num: null, userWires: 0 }, 14.175, [14.175], true), { unavailable: 'The junction report could not be made for this model.' });
  const tools = fs.readFileSync(path.join(ROOT, 'mcp', 'src', 'tools.js'), 'utf8');
  assert.equal((tools.match(/topology: topology\(p, r\.calcFreq, (?:p\.)?freqs, !!hosted\)/g) || []).length, 2, 'both tools tell the report whether they are hosted');
  // and a model that can be meshed gets the report
  const model = dipole();
  const ok = (await call(S.client, 'validate_model', { model })).data.topology;
  assert.ok(!('unavailable' in ok)); assert.equal(ok.rule, 'legacy');
});
