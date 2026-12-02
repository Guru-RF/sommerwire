/* DX Commander catalogue (index.html: dxCommanderModel and the DX Commander menu group; validation/dx-commander).
 * Run from the repository root:  node --test tests/dx-commander.test.js   (SW_REQUIRE_CHROMIUM=1: the browser part too)
 * Pins: the guides' cut lengths as copper, with every foldback and every return over the pole top a conductor of its
 * own; the hub, feed, radial field and the other labelled assumptions; stable IDs 51-56 in a DX Commander group between
 * the RF.Guru groups and 160 m, with the two older DX Commander verticals (IDs 31 and 32) moved there unchanged; old
 * links and the EFOC29 default; one solve per band holding every conductor, against the stored study; a coupling
 * diagnostic. All figures are simulated, not measured. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const { launch, skip } = require('./chromium.js');
const ROOT = path.join(__dirname, '..');
for (const f of ['engine.js', 'hexgen.js', 'structgen.js', 'efhwgen.js', 'share.js', 'topology.js']) require(path.join(ROOT, f));
const { MM, SWShare, SWTopology } = globalThis;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const html = read('index.html');
const plain = v => JSON.parse(JSON.stringify(v));
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ': got ' + a + ', expected ' + b + ' ± ' + tol);
const results = () => JSON.parse(read('validation/dx-commander/results.json'));

const B = { 80: 3.6, 60: 5.36, 40: 7.1, 30: 10.125, 20: 14.175, 17: 18.118, 15: 21.225, 12: 24.94, 10: 28.5 };
const HF7 = [40, 30, 20, 17, 15, 12, 10].map(b => B[b]);
// The guides' figures (sources and pages in validation/dx-commander/README.md). Per element: [band, plate hole in degrees
// counterclockwise from +x, cut length in m (all of the copper, foldback included), foldback in m], or
// [band, hole, cut, 'over', pole top in m, end loop in m] for an element taken over the pole top and down the other side.
const PRESETS = [
  { id: 51, name: 'DX Commander Classic, 40–10 m', hole: 0.06, radials: [24, 3], bands: HF7,
    el: [[12, 0, 2.84, 0.06], [40, 60, 11.15, 'over', 9.2, 0], [17, 120, 3.89, 0.06], [10, 180, 2.5, 0.06], [30, 240, 6.8, 0.06], [20, 300, 5.02, 0.2]] },
  { id: 52, name: 'DX Commander Signature 9, 40–10 m', hole: 0.06, radials: [24, 3], bands: HF7,
    el: [[12, 0, 2.83, 0.06], [40, 60, 11.55, 'over', 9.2, 0], [17, 120, 3.86, 0.06], [10, 180, 2.5, 0.06], [30, 240, 7.47, 0.78], [20, 300, 5.78, 1.04]] },
  { id: 53, name: 'DX Commander Expedition, 40–10 m', hole: 0.06, radials: [24, 3], bands: HF7,
    el: [[12, 30, 2.88, 0.06], [40, 90, 11.2, 'over', 9.46, 0], [10, 150, 2.6, 0.06], [20, 210, 5.02, 0.2], [30, 270, 6.8, 0.06], [17, 330, 3.9, 0.06]] },
  { id: 54, name: 'DX Commander Expedition speed build, 40/20/15/10 m', hole: 0.06, radials: [24, 3], bands: [40, 20, 15, 10].map(b => B[b]),
    el: [[40, 90, 11.65, 2.29], [20, 210, 5.02, 0.06], [10, 330, 2.53, 0.14]] },
  { id: 55, name: 'DX Commander Rapide, 30–10 m', hole: 0.06, radials: [24, 3], bands: [30, 20, 17, 15, 12, 10].map(b => B[b]),
    el: [[17, 0, 3.85, 0.06], [10, 60, 2.5, 0.06], [20, 120, 4.95, 0.06], [15, 180, 3.29, 0.06], [12, 240, 2.81, 0.06], [30, 300, 7.99, 'over', 6.6, 0]] },
  { id: 56, name: 'DX Commander Nebula 18 m, 80–17 m', hole: 0.075, radials: [30, 10], bands: [80, 60, 40, 30, 20, 17, 15].map(b => B[b]),
    el: [[30, 0, 6.88, 0.06], [60, 60, 12.92, 0.06], [20, 120, 4.97, 0.11], [80, 180, 22.13, 'over', 17.3, 0.1], [17, 240, 3.86, 0.05], [40, 300, 9.87, 0.06]] }
];
// labelled assumptions, not from the guides: driven plate and radial hub heights, fold spacing (centre to centre),
// conductor and PVC from the DX10 wire listing (permittivity and loss the app's PVC defaults), soil
const ZP = 0.1, ZG = 0.05, FOLD = 0.006;
const LEGACY = { 31: 'DX Commander vertical, fed against the ground', 32: 'DX Commander vertical, 16 × 5 m radials' };
const LEGACY_SHARES = { 31: 'topology-dx-commander-grounded.share', 32: 'dx-commander-16-radials.share' };
const GROUPS = ['RF.Guru Monoband', 'RF.Guru Dualband', 'RF.Guru Multiband', 'RF.Guru Rigid Multiband Verticals', 'DX Commander', '160 m', '80 m', '40 m', '20 m', 'Multi-band HF', 'VHF / UHF'];
const DX_IDS = [31, 32, 51, 52, 53, 54, 55, 56];
const EFOC29_FLAT = 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, flat top';

function appSandbox() {
  const section = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); assert.ok(i >= 0 && j > i, 'section ' + a); return html.slice(i, j); };
  const nodes = {}, log = [];
  const makeElement = () => ({ children: [], appendChild(child) { this.children.push(child); } });
  const ctx = vm.createContext({
    MM, WMStruct: globalThis.WMStruct, hexbeamFromTable: globalThis.hexbeamFromTable, rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL,
    rfGuruEfoc29: globalThis.rfGuruEfoc29, clone: plain, $: q => (nodes[q] = nodes[q] || { value: 'tot' }), loadModel: m => log.push(m),
    drawPatterns() {}, document: { createElement: makeElement }
  });
  nodes['#exampleSel'] = makeElement();
  vm.runInContext(section('const NF_MODES', '/* ---------------- worker') + section('/* amateur HF bands per IARU region', '/* Naming of the high-angle window') +
    section('// G3TXQ dimension table', "$('#exampleSel').onchange") + section('const RETIRED_EXAMPLE_ID', '// G3TXQ dimension table'), ctx);
  const run = c => vm.runInContext(c, ctx);
  const build = id => plain(run('(ex => ex.build === "hextable" ? hexTableModel(ex.centre, ex.tuned) : ex.maa ? modelFromMAA(ex.maa) : clone(ex))(EXAMPLES[EXAMPLE_INDEX_BY_ID.get(' + id + ')])'));
  const numeric = m => { ctx.__m = plain(m); return plain(run('S.model = normalize(__m); numericModel()')); };
  return { nodes, log, run, build, numeric };
}
const APP = appSandbox();

/* ---------- catalogue and menu ---------- */
test('catalogue: IDs 51-56 are the six DX Commander presets; every older ID and name is unchanged; 29 and 37 stay retired', () => {
  const ids = plain(APP.run('[...EXAMPLE_INDEX_BY_ID].map(([id, i]) => [id, EXAMPLES[i].name])'));
  assert.deepEqual(ids.map(([id]) => id).sort((a, b) => a - b), Array.from({ length: 67 }, (_, i) => i).filter(i => i !== 29 && i !== 37));
  assert.equal(new Set(ids.map(([, n]) => n)).size, ids.length, 'names are unique (MCP takes them as identifiers)');
  const byId = new Map(ids);
  for (const p of PRESETS) assert.equal(byId.get(p.id), p.name);
  for (const [id, name] of Object.entries(LEGACY)) assert.equal(byId.get(+id), name);
  assert.equal(byId.get(50), 'RF.Guru EFHW20 flat top, 20 m, 49:1');
  assert.equal(byId.get(33), 'Dual-band Yagi pair, 2 m and 70 cm, on a mast');
});

test('menu: the DX Commander group sits between the RF.Guru groups and 160 m and holds IDs 31, 32 and 51-56 under their full names', () => {
  const groups = APP.nodes['#exampleSel'].children;
  assert.deepEqual(groups.map(g => g.label), GROUPS);
  const ids = label => groups.find(g => g.label === label).children.map(o => o.value);
  assert.deepEqual(ids('DX Commander'), DX_IDS);
  assert.deepEqual(groups.find(g => g.label === 'DX Commander').children.map(o => o.textContent),
    [LEGACY[31], LEGACY[32], ...PRESETS.map(p => p.name)], 'labels are the model names');
  assert.deepEqual(ids('Multi-band HF'), [7, 8, 9, 10, 11, 16, 17, 21, 23, 24, 66], 'only 31 and 32 left this group; Koen\'s EFOC29 with RG-58 (66) joined it');
  assert.deepEqual(ids('RF.Guru Monoband'), [43, 46, 47, 48, 50]);
  assert.deepEqual(ids('RF.Guru Dualband'), [25, 26, 36, 42, 44, 45, 49]);
  assert.deepEqual(ids('RF.Guru Multiband'), [34, 27, 28, 30, 35, 40, 41, 38, 39]);
  for (const [label, want] of [['160 m', [18, 22]], ['80 m', [13]], ['40 m', [3, 4, 6, 12, 19]], ['20 m', [0, 1, 2, 5, 14, 15, 20]], ['VHF / UHF', [33, 61, 62, 63, 64, 65]]]) assert.deepEqual(ids(label), want, label);
  assert.equal(groups.flatMap(g => g.children).length, APP.run('EXAMPLES.length'), 'every preset is in exactly one group');
});

test('defaults: a fresh visit still opens the EFOC29 flat top; each DX Commander option opens its own preset as defined', () => {
  assert.equal(APP.run('EXAMPLES[DEFAULT_EXAMPLE].name'), EFOC29_FLAT);
  for (const p of PRESETS) {
    APP.log.length = 0;
    APP.run('loadExample(EXAMPLE_INDEX_BY_ID.get(' + p.id + '))');
    const m = plain(APP.log[0]);
    assert.equal(m.name, p.name);
    assert.deepEqual(m, APP.build(p.id), 'the registry entry itself');
    assert.equal(m.pol, undefined, 'like IDs 31 and 32, the presets keep the current pattern view');
    assert.deepEqual(m.bands, p.bands, 'band frequencies'); assert.equal(m.freq, p.bands[0], 'opens on its lowest band');
  }
});

test('legacy: IDs 31 and 32 build exactly the models of links saved before this catalogue', async () => {
  for (const [id, file] of Object.entries(LEGACY_SHARES)) {
    const url = new URL(read('tests/fixtures/' + file).trim());
    assert.equal(url.origin + url.pathname, 'https://sommerwire.app/');
    const s = await SWShare.decode(url.hash);
    assert.deepEqual(APP.numeric(s.model), APP.numeric(APP.build(+id)), 'ID ' + id + ': the solver input of the old link is the built-in\'s');
    assert.ok(!('bands' in APP.build(+id)) || !APP.build(+id).bands.length, 'ID ' + id + ' still has no band list');
  }
});

/* ---------- geometry ---------- */
const P1 = w => [w.x1, w.y1, w.z1], P2 = w => [w.x2, w.y2, w.z2];
const at = (deg, rad, z) => [rad * Math.cos(deg * Math.PI / 180), rad * Math.sin(deg * Math.PI / 180), z];
const same = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 2e-5;
const len = w => Math.hypot(w.x2 - w.x1, w.y2 - w.y1, w.z2 - w.z1);
const radius = p => Math.hypot(p[0], p[1]);
// an element from its plate hole: the wire going up from the hole, then each wire that begins where the last one ended
function chain(wires, hole) {
  const out = []; let p = hole;
  for (;;) {
    const next = wires.find(w => !out.includes(w) && same(P1(w), p) && (out.length > 0 || w.z2 > w.z1 + 1e-9));
    if (!next) return out;
    out.push(next); p = P2(next);
  }
}

for (const p of PRESETS) {
  test(p.name + ': guide cut lengths as copper, foldbacks and returns as their own conductors, hub, feed and radials', () => {
    const edit = APP.build(p.id), m = APP.numeric(edit), W = m.wires;
    const rot = Math.min(...p.el.map(e => e[1] % 60));   // the six holes, 60 degrees apart, whichever are used
    const H = [0, 1, 2, 3, 4, 5].map(k => at(rot + 60 * k, p.hole, ZP));
    // hub: six spokes from the centre of the driven plate, its rim between the holes, the flying lead down to the radial hub
    for (let k = 0; k < 6; k++) {
      assert.ok(same(P1(W[k]), [0, 0, ZP]) && same(P2(W[k]), H[k]), 'spoke w' + (k + 1));
      assert.ok(same(P1(W[6 + k]), H[k]) && same(P2(W[6 + k]), H[(k + 1) % 6]), 'rim w' + (7 + k));
    }
    assert.ok(same(P1(W[12]), [0, 0, ZP]) && same(P2(W[12]), [0, 0, ZG]), 'w13 is the flying lead');
    assert.deepEqual(plain(edit.sources), [{ pos: 'w13b', phase: 0, mag: 1 }], 'one source, at the plate end of the lead');
    assert.deepEqual([edit.loads, edit.tls, edit.objects].map(a => a.length), [0, 0, 0], 'no loads, lines (no modelled coax) or objects');
    let used = 13;
    for (const [band, deg, cut, a, b, c] of p.el) {
      const ws = chain(W, at(deg, p.hole, ZP)), what = band + ' m element';
      used += ws.length;
      near(ws.reduce((t, w) => t + len(w), 0), cut, 1e-4, what + ': copper is the guide cut');
      const top = Math.max(...ws.map(w => Math.max(w.z1, w.z2)));
      if (a === 'over') {
        near(top, b, 1e-6, what + ': goes to the pole top');
        const across = ws.find(w => Math.abs(w.z1 - b) < 1e-9 && Math.abs(w.z2 - b) < 1e-9);
        assert.ok(across, what + ': crosses the pole top'); near(len(across), 2 * p.hole, 1e-4, what + ': across the top');
        const back = ws.slice(ws.indexOf(across) + 1);
        assert.ok(same(P1(back[0]), at(deg + 180, p.hole, b)), what + ': comes back down the other side, opposite itself');
        const loop = c > 0 ? back.at(-1) : null;
        if (loop) { assert.ok(loop.z2 > loop.z1, what + ': a small loop up at the end'); near(len(loop), c - FOLD, 1e-4, what + ': loop'); }
        else assert.ok(back.every(w => w.z2 < w.z1), what + ': the return goes down');
      } else {
        near(top - ZP, cut - a, 1e-4, what + ': vertical extent is the cut less the foldback');
        const ret = ws.at(-1), jump = ws.at(-2);
        assert.ok(ret.z2 < ret.z1 && Math.abs(ret.x2 - ret.x1) < 1e-9 && Math.abs(ret.y2 - ret.y1) < 1e-9, what + ': the foldback runs back down');
        near(radius(P1(ret)) - p.hole, FOLD, 1e-5, what + ': beside the element');
        near(len(ret), a - FOLD, 1e-4, what + ': foldback'); near(len(jump), FOLD, 1e-5, what + ': the bend');
        // the run beside the foldback is its own wire of the same length, so the two have the same segments
        assert.ok(ws.some(w => Math.abs(len(w) - len(ret)) < 1e-6 && Math.abs(w.x1 - w.x2) < 1e-9 && w.z2 > w.z1 && Math.abs(w.z2 - top) < 1e-9), what + ': matched run');
      }
    }
    const [n, L] = p.radials, rads = W.slice(used);
    assert.equal(rads.length, n, 'radials');
    rads.forEach((w, k) => {
      assert.ok(same(P1(w), [0, 0, ZG]) && same(P2(w), at(360 * k / n, L, ZG)), 'radial ' + (k + 1) + ' from the hub, raised ' + ZG + ' m');
    });
    assert.ok(W.every(w => Math.abs(w.r - 0.00057) < 1e-12), 'DX10 conductor radius 0.57 mm');
    assert.deepEqual(plain(edit.ins), { t: 0.65, er: 3.5, tand: 0.02, wires: '14-' + W.length }, 'DX10 PVC on the elements and radials');
    assert.deepEqual(plain(edit.ground), { type: 2, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' });
    assert.deepEqual([edit.material, edit.z0], [1, 50]);
    assert.ok(W.every(w => w.seg === -1), 'default tapered segmentation everywhere');
    for (const s of ['simulat', 'assum', 'validation/dx-commander']) assert.match(edit.comment, new RegExp(s, 'i'), 'comment says ' + s);
  });
}

/* ---------- solves ---------- */
const SOLVED = new Map();
function solved(p, f) {
  const k = p.id + '@' + f;
  if (!SOLVED.has(k)) { const m = APP.numeric(APP.build(p.id)); SOLVED.set(k, { m, res: MM.solve(m, f) }); }
  return SOLVED.get(k);
}
const swrOf = (R, X, z0 = 50) => { const g = Math.hypot(R - z0, X) / Math.hypot(R + z0, X); return (1 + g) / (1 - g); };

for (const p of PRESETS) {
  test(p.name + ' (simulation): one solve per band with every element, fold, the plate and the radials; matches the stored study', () => {
    const study = results().presets.find(x => x.id === p.id);
    assert.ok(study, 'stored study'); assert.equal(study.name, p.name);
    assert.deepEqual(study.bands.map(b => b.f), p.bands);
    for (const b of study.bands) {
      const { m, res } = solved(p, b.f), s = res.sources[0];
      assert.deepEqual(res.warnings, [], b.f + ' MHz: no solver warning');
      assert.equal(res.mirrorMix, false, b.f + ' MHz: Sommerfeld throughout');
      assert.equal(new Set(res.mesh.segs.map(g => g.wire)).size, m.wires.length, b.f + ' MHz: every wire is in the one mesh');
      assert.equal(res.mesh.segs.length, b.segments, b.f + ' MHz segments');
      near(s.R, b.R, 1e-3, b.f + ' MHz R'); near(s.X, b.X, 1e-3, b.f + ' MHz X');
      near(swrOf(s.R, s.X), b.swr, 1e-4, b.f + ' MHz SWR');
      const pw = MM.power.budget(res, m, {});
      assert.equal(pw.passive, true, b.f + ' MHz: passive');
      assert.deepEqual(pw.flags, ['not-integrated'], b.f + ' MHz: no power flag beyond the far field left out here');
      assert.deepEqual(b.power.flags, [], b.f + ' MHz: and none in the study, far field included');
      const rep = SWTopology.analyze(m, b.f, { userWires: m.wires.length });
      assert.deepEqual([rep.warnings, rep.advisories], [[], []], b.f + ' MHz: junction report silent');
    }
  });
}

test('coupling (simulation): off-band elements carry current in the same solve, and the fan moves the feed impedance', () => {
  const classic = PRESETS[0], f = 14.175, { m, res } = solved(classic, f), s = res.sources[0];
  const c = results().coupling;
  assert.deepEqual([c.id, c.f], [classic.id, f]);
  const bc = MM.power.branchCurrents(res, m, { max: m.wires.length });
  const base = classic.el.map(([band, deg]) => {
    const i = m.wires.findIndex(w => same(P1(w), at(deg, classic.hole, ZP)) && w.z2 > w.z1);
    return Object.assign({ band }, bc.wires.find(x => x.id === 'w' + (i + 1)).begin);
  });
  // Kirchhoff at the hub: the element feet carry the lead current between them (the source current runs down the lead),
  // less the few per cent the plate wires themselves take
  const sum = base.reduce((t, e) => [t[0] + e.rel * Math.cos(e.phase * Math.PI / 180), t[1] + e.rel * Math.sin(e.phase * Math.PI / 180)], [0, 0]);
  near(Math.hypot(sum[0] + 1, sum[1]), 0, 0.05, 'element feet sum to the lead current');
  const by = Object.fromEntries(base.map(e => [e.band, e]));
  assert.ok(by[20].rel > 1, '20 m element carries more than the lead current: ' + by[20].rel);
  for (const band of [30, 40]) assert.ok(by[band].rel > 0.3, band + ' m element, off band, carries ' + by[band].rel + ' of the lead current');
  for (const e of base) { near(e.rel, c.elements.find(x => x.band === e.band).rel, 1e-6, e.band + ' m'); near(e.phase, c.elements.find(x => x.band === e.band).phase, 1e-4, e.band + ' m phase'); }
  // the same 20 m element on the same plate and radials, the other five elements removed
  const keep = new Set(chain(m.wires, at(300, classic.hole, ZP))), edit = APP.build(classic.id);
  const alone = Object.assign(plain(edit), { wires: edit.wires.filter((w, i) => i < 13 || keep.has(m.wires[i]) || i >= m.wires.length - classic.radials[0]) });
  alone.ins.wires = '14-' + alone.wires.length;
  assert.equal(alone.wires.length, 13 + keep.size + classic.radials[0]);
  const z = MM.solve(APP.numeric(alone), f).sources[0];
  near(z.R, c.alone.R, 1e-3, '20 m element alone R'); near(z.X, c.alone.X, 1e-3, '20 m element alone X');
  near(s.R, c.full.R, 1e-3, 'full fan R'); near(s.X, c.full.X, 1e-3, 'full fan X');
  assert.ok(Math.hypot(z.R - s.R, z.X - s.X) > 20, 'the other elements move the feed impedance by more than 20 ohm');
});

/* ---------- links ---------- */
test('share fixture: the saved Expedition speed build opens as the preset at 7.1 MHz with its four bands', async () => {
  const url = new URL(read('tests/fixtures/dx-commander-expedition-speed.share').trim());
  assert.equal(url.origin + url.pathname, 'https://sommerwire.app/');
  const s = await SWShare.decode(url.hash), want = SWShare.sanitize({ model: APP.build(54), calcFreq: 7.1, view: {} });
  assert.deepEqual(plain(s.model), plain(want.model));
  assert.equal(s.calcFreq, 7.1); assert.deepEqual(s.model.bands, [7.1, 14.175, 21.225, 28.5]);
  for (const p of PRESETS) {
    const back = await SWShare.decode(await SWShare.encode({ model: APP.build(p.id), calcFreq: p.bands[0], view: {} }));
    assert.deepEqual(APP.numeric(back.model), APP.numeric(APP.build(p.id)), p.name + ': a share round-trips to the same solver input');
  }
});

/* ---------- docs ---------- */
test('docs: README, Help, MCP README and the validation matrix name the group, the presets and the limits', () => {
  const readme = read('README.md'), help = read('help.html'), mcp = read('mcp/README.md'), ev = read('validation/dx-commander/README.md');
  for (const p of PRESETS) for (const doc of [readme, help, mcp, ev]) assert.ok(doc.includes(p.name), p.name);
  assert.match(help, /<b>DX Commander<\/b>[^]*RF\.Guru Multiband[^]*160 m/);
  assert.match(readme, /DX Commander[^.]*RF\.Guru Multiband/);
  for (const doc of [readme, help, ev]) assert.match(doc, /simulat/i);
  for (const s of ['Signature 12.4', 'POTA Venture', '4-square', 'Rapide PLUS', 'MK2', 'Unified', 'web.archive.org', '104 cm', '0.57 mm', '6 mm']) assert.ok(ev.includes(s), 'matrix mentions ' + s);
  assert.match(ev, /hosted/i); assert.match(ev, /not measured/i);
  assert.match(mcp, /DX Commander Nebula 18 m, 80–17 m[^]*hosted/);
  const footer = html.slice(html.indexOf('ON9PK Koen Van den Heuvel · Original app'), html.indexOf('</footer>'));
  assert.ok(footer.indexOf('ON9PK Koen') < footer.indexOf('ON6URE Joeri Van Dooren · RF.Guru development'), 'Koen first');
  assert.match(footer.slice(0, footer.indexOf('ON6URE Joeri')), /DX Commander group/);
  assert.match(footer.slice(footer.indexOf('ON6URE Joeri')), /DX Commander[^<]*(Classic|catalogue)/);
});

/* ---------- browser ---------- */
let browser;
test.before(async () => { if (!skip()) browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });
const WC = ['x1', 'y1', 'z1', 'x2', 'y2', 'z2', 'r', 'seg'];
const READY = `(() => document.querySelectorAll('#exampleSel option').length > 1 && !!document.querySelector('#mName').value && !!document.querySelector('#w0x1'))()`;
const LOADED = `(() => ({ name: document.querySelector('#mName').value,
  wires: [...document.querySelectorAll('#wireTbl tr')].filter(r => r.querySelector('[data-t="w"]')).map(r => ${JSON.stringify(WC)}.map(c => r.querySelector('[data-c="' + c + '"]').value)) }))()`;
const choose = id => `(() => { const s = document.querySelector('#exampleSel'); s.value = '${id}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`;
const rowsOf = m => m.wires.map(w => WC.map(c => String(w[c])));

test('Chromium: the DX Commander optgroup, the presets and IDs 31/32 load as defined; the speed build solves its four bands', { skip: skip(), timeout: 240000 }, async () => {
  const p = await browser.page({ width: 1280, height: 900, fresh: true });
  try {
    await p.until(READY, 60000);
    assert.equal((await p.evaluate(LOADED)).name, EFOC29_FLAT, 'a fresh visit opens the EFOC29 flat top');
    const groups = await p.evaluate(`[...document.querySelectorAll('#exampleSel > optgroup')].map(g => [g.label, [...g.children].map(o => [+o.value, o.textContent])])`);
    assert.deepEqual(groups.map(g => g[0]), GROUPS);
    assert.deepEqual(groups[4][1], [[31, LEGACY[31]], [32, LEGACY[32]], ...PRESETS.map(x => [x.id, x.name])]);
    for (const id of [31, 32]) {
      const old = await SWShare.decode(new URL(read('tests/fixtures/' + LEGACY_SHARES[id]).trim()).hash);
      await p.evaluate(choose(id));
      assert.deepEqual((await p.evaluate(LOADED)).wires, rowsOf(old.model), 'ID ' + id + ' opens the wires of the old link');
    }
    for (const x of PRESETS) {
      await p.evaluate(choose(x.id));
      assert.deepEqual(await p.evaluate(LOADED), { name: x.name, wires: rowsOf(APP.build(x.id)) }, x.name);
      assert.deepEqual(await p.evaluate(`[...document.querySelectorAll('#bandRes [data-band]')].map(b => Number(b.dataset.band))`), x.bands, x.name + ' band pickers');
    }
    await p.evaluate(choose(54));
    await p.evaluate(`document.querySelector('#calcBtn').click()`);
    await p.until(`[...document.querySelectorAll('#bandRes [data-band]')].filter(b => /SWR/.test(b.textContent)).length === 4`, 180000);
    const want = results().presets.find(x => x.id === 54).bands.map(b => b.swr.toFixed(2));
    assert.deepEqual(await p.evaluate(`[...document.querySelectorAll('#bandRes [data-band] > span')].map(s => s.textContent)`), want, 'browser SWR = stored study');
  } finally { await p.close(); }
});

test('Chromium: a link to ID 32 saved before this catalogue opens unchanged', { skip: skip(), timeout: 120000 }, async () => {
  const url = new URL(read('tests/fixtures/' + LEGACY_SHARES[32]).trim()), old = await SWShare.decode(url.hash);
  const p = await browser.page({ width: 1280, height: 900, url: url.hash, fresh: true });
  try {
    await p.until(READY, 60000);
    assert.deepEqual(await p.evaluate(LOADED), { name: old.model.name, wires: rowsOf(old.model) });
    assert.equal(await p.evaluate(`document.querySelector('#cFreq').value`), String(old.calcFreq));
  } finally { await p.close(); }
});
