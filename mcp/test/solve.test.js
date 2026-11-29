// solve: parity with the app's own pipeline and the repository's pinned figures, warnings and fallback flags,
// labels, the time budget (the worker is killed) and the concurrency limit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { connect, call, appForParity, dipole } from './helpers.js';
import { loadApp, plain } from '../src/app.js';

const P = appForParity();
const EFOC = 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, flat top';
// tests/efoc29.test.js: modelled SWR on the 50 ohm side of the ideal 4:1 (model figures, not measurements)
const SWR = { 3.6: 2.871, 7.1: 2.395, 10.125: 13.624, 14.175: 2.888, 18.118: 1.614, 21.225: 2.775, 24.94: 14.052, 28.5: 1.213 };
const close = (a, b, what) => assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), what + ': ' + a + ' vs ' + b);

let S;
test.before(async () => { S = await connect(); });
test.after(async () => { await S.close(); });

test('EFOC29 (the app\'s default example): eight bands match the pinned SWRs and the app pipeline exactly', async () => {
  const { isError, data } = await call(S.client, 'solve', { example: EFOC });
  assert.equal(isError, false);
  assert.deepEqual(data.frequencies, Object.keys(SWR).map(Number));
  assert.deepEqual(data.results.map(r => r.f), data.frequencies);
  const ex = P.EXAMPLES.find(e => e.name === EFOC), num = P.numeric(P.build(ex));
  for (const r of data.results) {
    assert.ok(Math.abs(r.swr - SWR[r.f]) < 0.01, r.f + ' MHz SWR ' + r.swr);
    assert.equal(r.flags.perfect_mirror_fallback, false); assert.equal(r.approx, false);
    // the same solve, analyze and summary the page runs (engine + index.html, loaded independently of mcp/src)
    const a = P.MM.analyze(num, r.f), sum = P.MM.patternSummary(a, num);
    for (const k of ['R', 'X', 'swr', 'gain', 'gainH', 'gainV', 'fb', 'el', 'az']) close(r[k], a[k], r.f + ' ' + k);
    assert.equal(r.pol, a.pol); assert.equal(r.N, a.res.N); assert.equal(r.nseg, a.res.mesh.segs.length);
    assert.deepEqual(r.warnings, a.res.warnings);
    close(r.sum.rdf.sky.rdf, sum.rdf.sky.rdf, 'RDF'); assert.equal(r.sum.uncertain, sum.uncertain);
    assert.equal(r.sources[0].ratio ?? 4, 4);
  }
  assert.match(data.notice, /^Simulation, not measurement/);
  assert.ok(data.assumptions.some(a => /ideal lossless 4:1 impedance transformer/.test(a)));
  assert.ok(data.assumptions.some(a => /permittivity 5, conductivity 0.001/.test(a)));
  assert.match(data.model_comment, /No measured SWR or match is implied/);
});

test('EFOC17 flat top: the canonical name solves five bands and identifies the radiator and return', async () => {
  const example = 'RF.Guru EFOC17 end-fed off-centre, 40/20/17/15/10 m, 4:1, flat top';
  const frequencies = [7.1, 14.175, 18.118, 21.225, 28.5];
  const { isError, data } = await call(S.client, 'solve', { example });
  assert.equal(isError, false, JSON.stringify(data));
  assert.deepEqual(data.frequencies, frequencies);
  assert.deepEqual(data.results.map(r => r.f), frequencies);
  assert.deepEqual(data.results.map(r => Number(r.swr.toFixed(3))), [2.113, 2.435, 11.827, 2.232, 2.089]);
  assert.ok(data.results.every(r => !r.approx && !r.flags.perfect_mirror_fallback));
  assert.deepEqual(data.geometry.wires.map(w => [w.id, w.role, w.len.toFixed(2)]), [
    ['w1', 'radiator', '16.80'], ['w2', 'return', '4.20']
  ]);
  assert.equal(data.geometry.radiatorLength, 16.8);
  assert.deepEqual(data.geometry.ports.map(p => [p.spec, p.height]), [['w1b', 8]]);
});

test('EFOC29 sloper: the canonical preset solves all eight bands in order', async () => {
  const example = 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, sloper';
  const validation = await call(S.client, 'validate_model', { example });
  assert.equal(validation.isError, false, JSON.stringify(validation.data));
  assert.equal(validation.data.calc_frequency, 3.6);
  const frequencies = Object.keys(SWR).map(Number);
  assert.deepEqual(validation.data.bands, frequencies);
  const { isError, data } = await call(S.client, 'solve', { example });
  assert.equal(isError, false, JSON.stringify(data));
  assert.deepEqual(data.frequencies, frequencies);
  assert.deepEqual(data.results.map(r => r.f), frequencies);
  assert.deepEqual(data.results.map(r => +r.swr.toFixed(3)),
    [2.754, 2.648, 14.733, 2.967, 1.517, 2.933, 12.812, 1.347]);
  assert.ok(data.results.every(r => !r.approx && !r.flags.perfect_mirror_fallback && r.warnings.length === 0));
});

test('EFOC29 flat top: explicit 30 m and 12 m solves remain available', async () => {
  for (const [frequency, swr] of [[10.125, 13.624], [24.94, 14.052]]) {
    const { isError, data } = await call(S.client, 'solve', { example: EFOC, frequency, include_bands: false });
    assert.equal(isError, false, JSON.stringify(data));
    assert.deepEqual(data.frequencies, [frequency]);
    assert.equal(data.results[0].f, frequency);
    assert.ok(Math.abs(data.results[0].swr - swr) < 0.01);
  }
});

test('EFOC8: canonical preset validates and solves the two default bands and a manual frequency', async () => {
  const example = 'RF.Guru EFOC8 end-fed off-centre, 20/10 m, 4:1, flat top';
  const frequencies = [14.175, 28.5];
  const validation = await call(S.client, 'validate_model', { example });
  assert.equal(validation.isError, false, JSON.stringify(validation.data));
  assert.equal(validation.data.calc_frequency, 14.175);
  assert.deepEqual(validation.data.bands, frequencies);
  assert.deepEqual(validation.data.view, { pol: 'hv' });
  const num = P.numeric(validation.data.model);
  assert.deepEqual(num.sources, [{ pos: 'w1b', phase: 0, mag: 1, ratio: 4 }]);
  assert.deepEqual(num.seg, { dm1: 400, dm2: 40, sc: 2, ec: 1 });
  assert.deepEqual(num.ground, { type: 2, height: 0, eps: 5, sigma: 0.001, nf: 'sommerfeld' });
  assert.deepEqual([num.material, num.z0, num.ins, num.boom], [1, 50, null, null]);

  const { isError, data } = await call(S.client, 'solve', { example });
  assert.equal(isError, false, JSON.stringify(data));
  assert.deepEqual(data.frequencies, frequencies);
  assert.deepEqual(data.results.map(r => r.f), frequencies);
  assert.deepEqual(data.geometry.wires.map(w => [w.id, +w.len.toFixed(2), w.role, w.orientation]), [
    ['w1', 8.4, 'radiator', 'horizontal'], ['w2', 2.1, 'return', undefined]
  ]);
  assert.equal(data.geometry.radiatorLength, 8.4);
  assert.equal(+data.geometry.total.toFixed(2), 10.5);
  const swrs = [1.6455263479431181, 2.7381243289555197];
  data.results.forEach((r, i) => {
    close(r.swr, swrs[i], r.f + ' MHz SWR');
    assert.equal(r.feed.h, 8);
    assert.equal(r.top.h, 8);
    assert.equal(r.flags.perfect_mirror_fallback, false);
    assert.deepEqual(r.warnings, []);
  });
  assert.match(data.notice, /^Simulation, not measurement/);

  const manual = await call(S.client, 'solve', { example, frequency: 18.118, include_bands: false });
  assert.equal(manual.isError, false, JSON.stringify(manual.data));
  assert.deepEqual(manual.data.frequencies, [18.118]);
  close(manual.data.results[0].swr, 17.14922246067482, 'manual SWR');
});

test('EFOC8040: canonical name, former alias and original share preserve both solves', async () => {
  const example = 'RF.Guru EFOC8040 sloper, 80/40 m, 4:1, centre stub';
  const alias = 'RF.Guru EFOC sloper, 80/40 m, 4:1, centre stub';
  const fixture = readFileSync(new URL('../../tests/fixtures/efoc-centre-stub-sloper-original.share', import.meta.url));
  assert.equal(createHash('sha256').update(fixture).digest('hex'), 'c8823e5068516203bee2a0d8a5e6d4b81e13462efb754e74da1e360d0ee52d83');
  const share_link = fixture.toString('utf8').trim();
  const { SWShare } = loadApp();
  const original = plain(await SWShare.decode(new URL(share_link).hash));
  const frequencies = [3.6, 7.1];
  const swrs = [1.4614638880813957, 1.6400313941081508];
  assert.equal(original.model.name, 'EFOC sloper, 80/40 m optimised, 4:1, centre stub');
  assert.equal(original.calcFreq, 3.6);
  assert.deepEqual(original.view, {});
  const solutions = [];
  for (const source of [{ share_link }, { example }, { example: alias }]) {
    const validation = await call(S.client, 'validate_model', source);
    assert.equal(validation.isError, false, JSON.stringify(validation.data));
    assert.equal(validation.data.calc_frequency, original.calcFreq);
    assert.deepEqual(validation.data.view, original.view);
    assert.deepEqual(validation.data.model, { ...original.model, name: source.example ? example : original.model.name });

    const { isError, data } = await call(S.client, 'solve', source);
    assert.equal(isError, false, JSON.stringify(data));
    assert.equal(data.calc_frequency, 3.6);
    assert.deepEqual(data.frequencies, frequencies);
    assert.deepEqual(data.results.map(r => r.f), frequencies);
    data.results.forEach((r, i) => {
      assert.equal(r.stage, 'done');
      close(r.swr, swrs[i], r.f + ' MHz SWR');
      assert.deepEqual([r.feed.h, r.top.h], [10, 10]);
      assert.equal(r.approx, false);
      assert.equal(r.flags.perfect_mirror_fallback, false);
      assert.deepEqual(r.warnings, []);
    });
    solutions.push(data.results.map(({ ms, ...result }) => result));
  }
  assert.deepEqual(solutions[1], solutions[0]);
  assert.deepEqual(solutions[2], solutions[0]);
});

for (const { key, label, bands, swrs, sha256 } of [
  {
    key: 'efoc30', label: 'EFOC30 end-fed off-centre, 30 m, 4:1, flat top',
    bands: [10.125], swrs: [1.0352297574271518],
    sha256: '4faf67679728dc2f97c93641fe25d087a3ef3f985f4f990d3157a652d2f72679'
  },
  {
    key: 'efoc1712', label: 'EFOC1712 end-fed off-centre, 17/12 m, 4:1, flat top, 2.5 m stub',
    bands: [18.118, 24.94], swrs: [1.017210955016457, 1.2434783412368473],
    sha256: '5b74f53465fb7f52872feb0589cc20c97e14aa02285353d92e2109bbd4fdeb02'
  },
  {
    key: 'efoc1712-sloper', label: 'EFOC1712 end-fed off-centre, 17/12 m, 4:1, sloper, 2.62 m stub',
    bands: [18.118, 24.94], swrs: [1.08705043190526, 1.1782048393977724],
    sha256: 'f1c337a00c7b5ba4609b74d4c2551e1a90715294dda9840b82b91ef1401cbb5b'
  }
]) {
  test(label + ' matches its original share through validation and the solver', async () => {
    const example = 'RF.Guru ' + label;
    const fixture = readFileSync(new URL('../../tests/fixtures/' + key + '-original.share', import.meta.url));
    assert.equal(createHash('sha256').update(fixture).digest('hex'), sha256);
    const share_link = fixture.toString('utf8').trim();
    const original = await P.SWShare.decode(new URL(share_link).hash);
    assert.equal(original.calcFreq, bands[0]);
    assert.deepEqual(original.model.bands, bands);
    assert.deepEqual(original.view, {});
    const { comment: originalComment, ...originalModel } = original.model;
    const numeric = P.numeric(original.model);
    const independent = bands.map(f => P.MM.analyze(numeric, f));
    const solutions = [];
    for (const source of [{ share_link }, { example }]) {
      const validation = await call(S.client, 'validate_model', source);
      assert.equal(validation.isError, false, JSON.stringify(validation.data));
      assert.equal(validation.data.calc_frequency, bands[0]);
      assert.deepEqual(validation.data.bands, bands);
      assert.deepEqual(validation.data.view, {});
      const { comment, ...model } = validation.data.model;
      assert.deepEqual(model, { ...originalModel, name: source.example ?? originalModel.name });
      if (!source.example) assert.equal(comment, originalComment);

      const { isError, data } = await call(S.client, 'solve', source);
      assert.equal(isError, false, JSON.stringify(data));
      assert.equal(data.calc_frequency, bands[0]);
      assert.deepEqual(data.frequencies, bands);
      assert.deepEqual(data.results.map(r => r.f), bands);
      data.results.forEach((r, i) => {
        assert.equal(r.stage, 'done');
        close(r.swr, swrs[i], r.f + ' MHz SWR');
        close(r.swr, independent[i].swr, r.f + ' MHz standalone app SWR');
        assert.deepEqual([r.feed.h, r.top.h], [8, 8]);
        assert.equal(r.approx, false);
        assert.equal(r.flags.perfect_mirror_fallback, false);
        assert.deepEqual(r.warnings, []);
      });
      solutions.push(data.results.map(({ ms, ...result }) => result));
    }
    assert.deepEqual(solutions[0], solutions[1]);
  });
}

const EFOC17_LAYOUT_BANDS = [7.1, 10.125, 14.175, 18.118, 21.225, 24.94, 28.5];
for (const [layout, fixture, top, swrs] of [
  ['sloper', 'efoc17-sloper-original.share', 16, [2.101, 30.061, 2.181, 12.545, 2.102, 10.928, 1.478]],
  ['inverted L', 'efoc17-inverted-l-original.share', 14, [1.684, 75.244, 1.563, 10.533, 1.702, 8.140, 1.621]]
]) {
  test(`EFOC17 ${layout}: the built-in matches the decoded original and all seven solves`, async () => {
    const example = 'RF.Guru EFOC17 end-fed off-center, 40/20/15/10 m, 4:1, ' + layout;
    const alias = 'RF.Guru EFOC17 ' + layout;
    const share_link = readFileSync(new URL('../../tests/fixtures/' + fixture, import.meta.url), 'utf8').trim();
    const { SWShare } = loadApp();
    const original = plain(await SWShare.decode(new URL(share_link).hash));
    const validation = await call(S.client, 'validate_model', { example });
    assert.equal(validation.isError, false, JSON.stringify(validation.data));
    assert.equal(validation.data.source, 'example');
    const legacy = await call(S.client, 'validate_model', { example: alias });
    assert.equal(legacy.isError, false, JSON.stringify(legacy.data));
    assert.deepEqual(legacy.data, validation.data);
    assert.equal(validation.data.name, example);
    assert.equal(validation.data.calc_frequency, 7.1);
    assert.equal(validation.data.calc_frequency, original.calcFreq);
    assert.deepEqual(validation.data.view, { pol: 'hv' });
    assert.deepEqual(validation.data.view, original.view);
    assert.deepEqual(validation.data.bands, EFOC17_LAYOUT_BANDS);
    assert.match(validation.data.model.comment, /SWR on the 50 Ω side is simulated/);
    assert.deepEqual(validation.data.model, {
      ...original.model, name: example, comment: validation.data.model.comment
    });

    const preset = await call(S.client, 'solve', { example });
    const legacySolve = await call(S.client, 'solve', { example: alias });
    const shared = await call(S.client, 'solve', { share_link });
    for (const { isError, data } of [preset, legacySolve, shared]) {
      assert.equal(isError, false, JSON.stringify(data));
      assert.equal(data.calc_frequency, 7.1);
      assert.deepEqual(data.frequencies, EFOC17_LAYOUT_BANDS);
      assert.deepEqual(data.results.map(r => r.f), EFOC17_LAYOUT_BANDS);
      assert.match(data.notice, /^Simulation, not measurement/);
      for (const r of data.results) {
        assert.equal(r.stage, 'done');
        assert.equal(r.approx, false);
        assert.equal(r.flags.perfect_mirror_fallback, false);
        assert.deepEqual(r.warnings, []);
        assert.deepEqual([r.feed.h, r.top.h], [4, top]);
      }
    }
    const results = data => data.results.map(({ ms, ...r }) => r);
    assert.deepEqual(results(preset.data), results(shared.data));
    assert.deepEqual(results(preset.data), results(legacySolve.data));
    assert.deepEqual(preset.data.results.map(r => +r.swr.toFixed(3)), swrs);
  });
}

for (const [example, alias, fixture, expectedSWRs, startSWR] of [
  [null, null, 'termiloop-original.share',
    [1.170, 2.882, 3.591, 3.979, 2.426, 2.275, 3.469, 2.332, 2.880, 1.852, 2.638]],
  ['RF.Guru TermiLoop far end terminated, allband, flat top loop', 'RF.Guru TermiLoop approximation, 12 m high', 'termiloop-12m.share',
    [1.078, 2.882, 3.593, 3.978, 2.419, 2.196, 3.506, 2.338, 2.869, 1.900, 2.621], 1.077884873269439],
  ['RF.Guru TermiLoop cold side terminated, allband, flat top loop', 'RF.Guru TermiLoop approximation, 12 m high, feed-end termination', 'termiloop-12m-feed-end.share',
    [4.507, 2.702, 3.324, 4.272, 4.180, 3.204, 2.163, 2.672, 4.268, 4.363, 2.168], 4.50673332993195]
]) {
  test(example ? example + ': preset, alias and share agree on all eleven solves'
    : 'retired TermiLoop rejects built-in lookup and its saved share still solves eleven bands', async () => {
    const share_link = readFileSync(new URL(`../../tests/fixtures/${fixture}`, import.meta.url), 'utf8').trim();
    const { app, SWShare } = loadApp();
    const original = await SWShare.decode(new URL(share_link).hash);
    const bands = [1.85, 3.6, 5.36, 7.1, 10.125, 14.175, 18.118, 21.225, 24.94, 28.5, 50.15];
    if (!example) {
      for (const tool of ['validate_model', 'solve']) {
        const retired = await call(S.client, tool, { example: 'RF.Guru TermiLoop approximation' });
        assert.equal(retired.isError, true);
        assert.match(retired.data.error, /Input validation error/);
      }
    }
    const validation = await call(S.client, 'validate_model', example ? { example } : { share_link });
    assert.equal(validation.isError, false, JSON.stringify(validation.data));
    assert.equal(validation.data.name, example ?? original.model.name);
    if (alias) {
      const legacy = await call(S.client, 'validate_model', { example: alias });
      assert.equal(legacy.isError, false, JSON.stringify(legacy.data));
      assert.deepEqual(legacy.data, validation.data);
      assert.match(validation.data.model.comment, /Model approximation/);
    }
    assert.equal(validation.data.calc_frequency, 7.1);
    assert.equal(validation.data.calc_frequency, original.calcFreq);
    assert.deepEqual(validation.data.view, { pol: 'hv' });
    assert.deepEqual(validation.data.view, plain(original.view));
    assert.deepEqual(validation.data.bands, bands);

    const normalized = model => {
      const { name, comment, ...settings } = plain(app.normalize(app.clone(model)));
      settings.wires = settings.wires.map(w => Object.fromEntries(Object.entries(w).map(([k, v]) => [k, String(v)])));
      return settings;
    };
    assert.deepEqual(normalized(validation.data.model), normalized(original.model));

    const frequencies = [7.1, ...bands.filter(f => f !== 7.1)];
    const shared = await call(S.client, 'solve', { share_link });
    const solves = [shared];
    if (example) {
      solves.push(await call(S.client, 'solve', { example }), await call(S.client, 'solve', { example: alias }));
    }
    for (const { isError, data } of solves) {
      assert.equal(isError, false, JSON.stringify(data));
      assert.equal(data.calc_frequency, 7.1);
      assert.deepEqual(data.frequencies, frequencies);
      assert.deepEqual(data.results.map(r => r.f), frequencies);
      assert.ok(data.results.every(r => r.stage === 'done' && !r.approx && !r.flags.perfect_mirror_fallback && !r.warnings.length));
      assert.match(data.notice, /^Simulation, not measurement/);
      assert.ok(data.geometry.wires.every(w => !Object.hasOwn(w, 'role')));
    }
    const results = data => data.results.map(({ ms, ...r }) => r);
    for (const solve of solves.slice(1)) assert.deepEqual(results(solve.data), results(shared.data));
    assert.deepEqual(shared.data.results.map(r => +r.swr.toFixed(3)), expectedSWRs);
    if (startSWR !== undefined) close(shared.data.results[0].swr, startSWR, '7.1 MHz SWR');
  });
}

test('EFOC29 inverted U: the canonical preset validates and solves eight bands with the linked geometry', async () => {
  const example = 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, inverted U';
  const swr = { 3.6: 3.439, 7.1: 2.119, 10.125: 32.831, 14.175: 1.850, 18.118: 1.111, 21.225: 6.375, 24.94: 2.882, 28.5: 1.479 };
  const frequencies = Object.keys(swr).map(Number);
  const validation = await call(S.client, 'validate_model', { example });
  assert.equal(validation.isError, false, JSON.stringify(validation.data));
  assert.equal(validation.data.calc_frequency, 3.6);
  assert.deepEqual(validation.data.view, { pol: 'hv' });
  assert.deepEqual(validation.data.bands, frequencies);
  const num = P.numeric(validation.data.model);
  assert.deepEqual(num.wires.map(w => [w.x1, w.y1, w.z1, w.x2, w.y2, w.z2, w.r, w.seg]), [
    [0, 0, 6, 0, 0, 12, 0.001, -1], [0, 0, 12, 16, 0, 12, 0.001, -1],
    [16, 0, 12, 16, 0, 5, 0.001, -1], [0, 0, 6, 0, -12, 1, 0.0036, -1]
  ]);
  assert.equal(Math.max(...num.wires.flatMap(w => [w.z1, w.z2])) + num.ground.height, 12);

  const { isError, data } = await call(S.client, 'solve', { example });
  assert.equal(isError, false, JSON.stringify(data));
  assert.deepEqual(data.frequencies, frequencies);
  assert.deepEqual(data.results.map(r => r.f), frequencies);
  assert.deepEqual(data.geometry.wires.map(w => [w.id, w.len]), [['w1', 6], ['w2', 16], ['w3', 7], ['w4', 13]]);
  assert.equal(data.geometry.total, 42);
  assert.deepEqual(data.geometry.ports.map(p => [p.spec, p.height]), [['w1b', 6]]);
  for (const r of data.results) {
    assert.ok(Math.abs(r.swr - swr[r.f]) < 0.0005, r.f + ' MHz SWR ' + r.swr);
    assert.equal(r.flags.perfect_mirror_fallback, false);
    assert.equal(r.approx, false);
    assert.deepEqual(r.warnings, []);
    const a = P.MM.analyze(num, r.f);
    for (const k of ['R', 'X', 'swr']) close(r[k], a[k], r.f + ' ' + k);
  }
  assert.match(data.notice, /^Simulation, not measurement/);
});

// tests/efoc29-feed-end-l.test.js: the feed-end inverted L (8 m vertical from the 4 m feedpoint to a 21 m top at
// 12 m), modelled SWR on the 50 ohm side of the ideal 4:1 (model figures, not measurements)
const FEED_END_L = 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, inverted L';
const FEL_SWR = { 3.6: 2.995, 7.1: 1.624, 10.125: 25.178, 14.175: 1.875, 18.118: 1.351, 21.225: 5.874, 24.94: 2.990, 28.5: 1.566 };
test('EFOC29 feed-end inverted L: found by its canonical name, eight bands match the pinned SWRs and the app pipeline exactly', async () => {
  const { isError, data } = await call(S.client, 'solve', { example: FEED_END_L });
  assert.equal(isError, false);
  assert.deepEqual(data.frequencies, Object.keys(FEL_SWR).map(Number));
  assert.deepEqual(data.results.map(r => r.f), data.frequencies);
  const ex = P.EXAMPLES.find(e => e.name === FEED_END_L), num = P.numeric(P.build(ex));
  assert.deepEqual(num.wires.map(w => [w.x1, w.y1, w.z1, w.x2, w.y2, w.z2]), [[0, 0, 4, 0, 0, 12], [0, 0, 12, 21, 0, 12], [0, 0, 4, 0, -12.48, 1]]);
  for (const r of data.results) {
    assert.ok(Math.abs(r.swr - FEL_SWR[r.f]) < 0.01, r.f + ' MHz SWR ' + r.swr);
    assert.equal(r.flags.perfect_mirror_fallback, false); assert.equal(r.approx, false);
    const a = P.MM.analyze(num, r.f);
    for (const k of ['R', 'X', 'swr', 'gain', 'gainH', 'gainV', 'fb', 'el', 'az']) close(r[k], a[k], r.f + ' ' + k);
    assert.equal(r.N, a.res.N); assert.equal(r.nseg, a.res.mesh.segs.length);
    assert.deepEqual(r.warnings, a.res.warnings);
  }
  assert.match(data.model_comment, /vertical section at the feed end/);
  assert.match(data.model_comment, /No measured SWR or match is implied/);
});

test('EFHW16080: the named example solves both bands for the user-selected 26 m mast', async () => {
  const example = 'RF.Guru EFHW16080 inverted-L, 160/80 m, 68:1';
  const { isError, data } = await call(S.client, 'solve', { example });
  assert.equal(isError, false, JSON.stringify(data));
  assert.deepEqual(data.frequencies, [1.85, 3.65]);
  assert.deepEqual(data.geometry.wires.map(w => [w.id, w.len.toFixed(2)]), [
    ['w1', '22.30'], ['w2', '59.70'], ['w3', '8.00']
  ]);
  assert.deepEqual(data.results.map(r => [r.f, r.swr.toFixed(4), r.flags.perfect_mirror_fallback]), [
    [1.85, '3.8682', false], [3.65, '1.4679', false]
  ]);
  const model = P.numeric(P.build(P.EXAMPLES.find(e => e.name === example)));
  for (const r of data.results) close(r.swr, P.MM.analyze(model, r.f).swr, r.f + ' MHz SWR');
  assert.match(data.model_comment, /user-selected 26\.00 m mast/);
});

// Monoband variants of the two EFHW inverted-Ls: the parent with only the horizontal wire shortened, opening at the
// modelled dip and solving that one frequency (validation/efhw-monoband; simulated figures).
for (const { key, example, parent, f, swr, wires, heights } of [
  { key: '160', example: 'RF.Guru EFHW16080 monoband inverted-L, 160 m, 68:1', parent: 'RF.Guru EFHW16080 inverted-L, 160/80 m, 68:1',
    f: 1.932, swr: '1.3204', wires: [['w1', '22.30'], ['w2', '52.13'], ['w3', '8.00']], heights: [3.7, 26] },
  { key: '80', example: 'RF.Guru EFHW8040 monoband inverted-L, 80 m, 70:1', parent: 'RF.Guru EFHW8040 inverted-L, 80/40 m, 70:1',
    f: 3.681, swr: '1.0846', wires: [['w1', '12.50'], ['w2', '26.66'], ['w3', '4.00']], heights: [1, 13.5] },
  { key: '40', example: 'RF.Guru EFHW8040 monoband inverted-L, 40 m, 70:1', parent: 'RF.Guru EFHW8040 inverted-L, 80/40 m, 70:1',
    f: 7.102, swr: '1.0631', wires: [['w1', '12.50'], ['w2', '8.13'], ['w3', '4.00']], heights: [1, 13.5] }
]) {
  test(example + ': the named example and its saved share solve one frequency, the dip', async () => {
    const share_link = readFileSync(new URL('../../tests/fixtures/efhw-monoband-' + key + '.share', import.meta.url), 'utf8').trim();
    const solutions = [];
    for (const source of [{ example }, { share_link }]) {
      const validation = await call(S.client, 'validate_model', source);
      assert.equal(validation.isError, false, JSON.stringify(validation.data));
      assert.equal(validation.data.calc_frequency, f);
      assert.deepEqual(validation.data.bands, [f]);
      assert.deepEqual(validation.data.view, { pol: 'hv' });
      assert.equal(validation.data.model.name, example);
      const { isError, data } = await call(S.client, 'solve', source);
      assert.equal(isError, false, JSON.stringify(data));
      assert.deepEqual(data.frequencies, [f], 'only its own band');
      assert.deepEqual(data.geometry.wires.map(w => [w.id, w.len.toFixed(2)]), wires);
      const [r] = data.results;
      assert.deepEqual([r.f, r.swr.toFixed(4), r.flags.perfect_mirror_fallback, r.approx], [f, swr, false, false]);
      assert.deepEqual([r.feed.h, r.top.h], heights);
      assert.deepEqual(r.warnings, []);
      solutions.push(data.results.map(({ ms, ...result }) => result));
    }
    assert.deepEqual(solutions[1], solutions[0], 'the share is the preset');
    // the parent is still there, with both of its bands and its own wire 2
    const ex = P.EXAMPLES.find(e => e.name === example), par = P.EXAMPLES.find(e => e.name === parent);
    assert.ok(ex && par && ex !== par);
    const model = P.numeric(P.build(ex)), parentModel = P.numeric(P.build(par));
    close(solutions[0][0].swr, P.MM.analyze(model, f).swr, f + ' MHz standalone app SWR');
    assert.equal(par.bands.length, 2);
    assert.deepEqual(model.wires.map((w, i) => i === 1 ? { ...w, x2: parentModel.wires[1].x2 } : w), parentModel.wires, 'only the horizontal length differs');
    assert.ok(model.wires[1].x2 < parentModel.wires[1].x2);
  });
}

test('EFOC29 inverted L: the previous exact name resolves to the canonical preset', async () => {
  const canonical = await call(S.client, 'validate_model', { example: FEED_END_L });
  const legacy = await call(S.client, 'validate_model', { example: FEED_END_L + ', feed-end vertical' });
  assert.equal(canonical.isError, false);
  assert.equal(legacy.isError, false);
  assert.equal(legacy.data.model.name, FEED_END_L);
  assert.deepEqual(legacy.data, canonical.data);
});

test('ground contact: the perfect-mirror fallback is flagged and its warnings are kept verbatim', async () => {
  const { data } = await call(S.client, 'solve', { example: 'Beverage receive antenna, 150 m' });
  const r = data.results[0];
  assert.equal(r.approx, true);
  assert.equal(r.flags.perfect_mirror_fallback, true); assert.equal(r.flags.uncertain, true);
  assert.deepEqual(r.flags.earthed_wires, ['w1', 'w2', 'w3'], 'the drops touch the soil; the top wire is connected to them');
  assert.ok(r.warnings.some(w => /touching the ground/.test(w)), 'ground contact warning');
  assert.ok(r.warnings.some(w => /Gain is approximate/.test(w)), 'approximate gain warning');
  assert.equal(r.flags.warnings, r.warnings.length);
});

test('complex image close to the soil: the low-height warning comes through', async () => {
  const { data } = await call(S.client, 'solve', { model: dipole({ wires: [{ x1: 0, y1: '-R/4', z1: 2, x2: 0, y2: 'R/4', z2: 2, r: 1, seg: -1 }], ground: { type: 2, nf: 'complex' } }) });
  assert.ok(data.results[0].warnings.some(w => /less than 0.2 λ/.test(w)));
  assert.ok(data.assumptions.some(a => /impedance method complex/.test(a)));
});

test('frequency and include_bands choose what is solved', async () => {
  const one = await call(S.client, 'solve', { example: EFOC, frequency: 7.1, include_bands: false });
  assert.deepEqual(one.data.frequencies, [7.1]); assert.ok(Math.abs(one.data.results[0].swr - SWR[7.1]) < 0.01);
  const fs = await call(S.client, 'solve', { model: dipole(), frequency: 14.3 });
  assert.deepEqual(fs.data.frequencies, [14.3]);
});

test('time budget: a solve past it is stopped (worker killed) and the server goes on', async () => {
  const slow = await connect({ SOMMERWIRE_MCP_SOLVE_TIMEOUT_MS: '1000' });
  try {
    const t0 = Date.now();
    const r = await call(slow.client, 'solve', { example: 'Dual-band Yagi pair, 2 m and 70 cm, on a mast' });
    assert.equal(r.isError, true); assert.match(r.data.error, /longer than its 1 s budget/);
    assert.ok(Date.now() - t0 < 10000, 'stopped promptly');
    const ok = await call(slow.client, 'solve', { model: dipole() });
    assert.equal(ok.isError, false, 'next solve runs');
  } finally { await slow.close(); }
});

test('concurrency: a second solve while one runs is refused, not queued', async () => {
  const [a, b] = await Promise.all([
    call(S.client, 'solve', { example: 'G3TXQ hexbeam, tuned per band, 50 Ω coax centre' }),
    new Promise(r => setTimeout(r, 300)).then(() => call(S.client, 'solve', { model: dipole() }))
  ]);
  assert.equal(a.isError, false);
  assert.equal(b.isError, true); assert.match(b.data.error, /already running 1 solve/);
});

test('cancellation: a cancelled solve frees its worker at once', async () => {
  const ac = new AbortController();
  const t0 = Date.now();
  const slow = call(S.client, 'solve', { example: 'Dual-band Yagi pair, 2 m and 70 cm, on a mast' }, { signal: ac.signal });
  setTimeout(() => ac.abort(), 500);
  await assert.rejects(slow);
  // the 37 s solve was stopped: the next one is not refused as busy
  await new Promise(r => setTimeout(r, 100));
  const next = await call(S.client, 'solve', { model: dipole() });
  assert.equal(next.isError, false, JSON.stringify(next.data).slice(0, 200));
  assert.ok(Date.now() - t0 < 15000);
});

test('EFHW4020 and EFHW20 flat tops: canonical names and short aliases validate and solve the same pinned bands', async () => {
  const cases = [
    { example: 'RF.Guru EFHW4020 flat top, 40/20 m, 49:1', alias: 'RF.Guru EFHW4020 flat top', frequencies: [7.1, 14.248], swrs: [1.3996, 1.0043], radiator: 20.51 },
    { example: 'RF.Guru EFHW20 flat top, 20 m, 49:1', alias: 'RF.Guru EFHW20 flat top', frequencies: [14.169], swrs: [1.2158], radiator: 10.07 }
  ];
  for (const c of cases) {
    const solutions = [];
    for (const example of [c.example, c.alias]) {
      const validation = await call(S.client, 'validate_model', { example });
      assert.equal(validation.isError, false, JSON.stringify(validation.data));
      assert.equal(validation.data.calc_frequency, c.frequencies[0]);
      assert.deepEqual(validation.data.bands, c.frequencies);
      assert.deepEqual(validation.data.view, { pol: 'hv' });
      assert.equal(validation.data.model.name, c.example, 'the alias resolves to the canonical preset');
      const num = P.numeric(validation.data.model);
      assert.deepEqual(num.sources, [{ pos: 'w1b', phase: 0, mag: 1, ratio: 49 }]);
      assert.deepEqual(num.ground, { type: 2, height: 0, eps: 5, sigma: 0.001, nf: 'sommerfeld' });
      const { isError, data } = await call(S.client, 'solve', { example });
      assert.equal(isError, false, JSON.stringify(data));
      assert.deepEqual(data.frequencies, c.frequencies);
      data.results.forEach((r, i) => {
        assert.ok(Math.abs(r.swr - c.swrs[i]) < 5e-4, r.f + ' MHz SWR ' + r.swr);
        assert.deepEqual([r.feed.h, r.top.h], [15.9, 15.9]);
        assert.equal(r.flags.perfect_mirror_fallback, false);
        assert.deepEqual(r.warnings, []);
      });
      assert.ok(Math.abs(data.geometry.wires[0].len - c.radiator) < 1e-9, 'radiator length');
      solutions.push(data.results.map(({ ms, ...result }) => result));
    }
    assert.deepEqual(solutions[1], solutions[0], 'alias and canonical name solve identically');
  }
});
