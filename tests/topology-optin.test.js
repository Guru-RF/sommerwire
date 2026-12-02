/* The junction opt-in through the app: the model field "junctions" (only ever 'explicit'), kept by normalize(), given
 * to the solver by numericModel(), carried by share links and .maa files, and chosen on the Calculate tab.
 * Run from the repository root:  node --test tests/
 * A model without the field is untouched everywhere: the same solver input, the same link payload, the same .maa text. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const zlib = require('node:zlib');
const ROOT = path.join(__dirname, '..');
['engine.js', 'hexgen.js', 'structgen.js', 'efhwgen.js', 'share.js', 'topology.js'].forEach(f => require(path.join(ROOT, f)));
const { MM, WMStruct, SWShare, SWTopology: T } = globalThis;
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
function section(start, end) {
  const i = html.indexOf(start), j = html.indexOf(end, i);
  assert.ok(i >= 0 && j > i, 'section ' + start);
  return html.slice(i, j);
}
const plain = v => JSON.parse(JSON.stringify(v));
const app = vm.createContext({ MM, WMStruct, hexbeamFromTable: globalThis.hexbeamFromTable, rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL, rfGuruEfoc29: globalThis.rfGuruEfoc29, clone: o => JSON.parse(JSON.stringify(o)), $: () => ({ appendChild() {} }), document: { createElement: () => ({}) } });
vm.runInContext(section('const NF_MODES', '/* ---------------- worker') + section('// G3TXQ dimension table', "$('#exampleSel').onchange") + section('function maaFile()', 'function downloadMaa'), app);
const EXAMPLES = vm.runInContext('EXAMPLES', app);
const build = ex => plain(vm.runInContext('(ex => ex.build === "hextable" ? hexTableModel(ex.centre, ex.tuned) : ex.maa ? modelFromMAA(ex.maa) : clone(ex))', app)(ex));
const normalize = m => { app.__m = plain(m); return plain(vm.runInContext('normalize(__m)', app)); };
const numeric = m => { app.__m = plain(m); return plain(vm.runInContext('S.model = normalize(__m); numericModel()', app)); };
const maa = m => { app.__m = plain(m); return plain(vm.runInContext('S.model = normalize(__m); maaFile()', app)).text; };
const fromMaa = text => plain(vm.runInContext('modelFromMAA', app)(text));
const payloadOf = hash => JSON.parse(zlib.inflateRawSync(Buffer.from(hash.slice('#sw=1.d.'.length), 'base64url')).toString('utf8'));
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ' got ' + a + ', expected ' + b + ' ± ' + tol);

const W = (x1, y1, z1, x2, y2, z2, seg) => ({ x1: String(x1), y1: String(y1), z1: String(z1), x2: String(x2), y2: String(y2), z2: String(z2), r: '1', seg: String(seg) });
// the T on an unbroken wire as the app edits it (radius in mm), 20 segments on the main wire
const TEE = extra => Object.assign({ name: 'T on an unbroken wire', freq: 14.175, comment: 'A branch from the middle of w2.', wires: [W(-7, 0, 0, -5, 0, 0, 4), W(-5, 0, 0, 5, 0, 0, 20), W(0, 0, 0, 1, 2, 3, 12)],
  sources: [{ pos: 'w1c', phase: 0, mag: 1 }], loads: [], tls: [], ground: { type: 0, height: 0 }, material: 0, z0: 50 }, extra);
const LEGACY_KEYS = ['name', 'freq', 'comment', 'wires', 'sources', 'loads', 'tls', 'objects', 'seg', 'ground', 'material', 'z0', 'ins', 'boom', 'bands'];
// the RF.Guru VertX presets are three supplied links as they are, and those use the opt-in (tests/vertx.test.js)
// the built-ins with the opt-in: the three VertX links (A, B, C) and VertX D, designed from C (validation/vertx-d)
const VERTX = new Set(['RF.Guru VertX A, original layout', 'RF.Guru VertX B, 10 m wire sloped out', 'RF.Guru VertX C, no 40/80 m wires, 15 and 10 m wires sloped out', 'RF.Guru VertX D, 20–10 m']);

test('normalize and numericModel: the field is there only when it is "explicit"; a model without it gets the solver input it always got', () => {
  assert.ok(!('junctions' in normalize(TEE())));
  assert.equal(normalize(TEE({ junctions: 'explicit' })).junctions, 'explicit');
  for (const v of ['legacy', '', null, 'EXPLICIT', 1, true]) assert.ok(!('junctions' in normalize(TEE({ junctions: v }))), String(v));
  const legacy = numeric(TEE()), explicit = numeric(TEE({ junctions: 'explicit' }));
  assert.ok(!('junctions' in legacy));
  assert.equal(explicit.junctions, 'explicit');
  const rest = Object.assign({}, explicit); delete rest.junctions;
  assert.deepEqual(rest, legacy, 'nothing else changes');
  assert.deepEqual(Object.keys(explicit).filter(k => k !== 'junctions'), Object.keys(legacy), 'the key order of the solver input is kept');
  // the solve: joined by the mesh at 20 segments without the field, open with it
  const zl = MM.solve(legacy, 14.175).sources[0], ze = MM.solve(explicit, 14.175).sources[0];
  near(zl.R, 708.8276, 1e-3); near(zl.X, -2563.1546, 1e-3);
  near(ze.R, 743.9133, 1e-3); near(ze.X, -2517.0212, 1e-3);
  assert.equal(T.analyze(explicit, 14.175).mode, 'explicit');
});

test('no built-in example but the VertX presets (the three links and D) and no bundled .maa uses the opt-in: every other one keeps the legacy rule', () => {
  assert.deepEqual(Array.from(EXAMPLES.filter(ex => VERTX.has(ex.name)), ex => ex.name), [...VERTX]);
  for (const ex of EXAMPLES) {
    const m = build(ex);
    if (VERTX.has(ex.name)) assert.deepEqual([m.junctions, numeric(m).junctions], ['explicit', 'explicit'], ex.name);
    else assert.ok(!('junctions' in m) && !('junctions' in numeric(m)), ex.name);
  }
  for (const f of fs.readdirSync(path.join(ROOT, 'models')).filter(f => f.endsWith('.maa'))) {
    const m = fromMaa(fs.readFileSync(path.join(ROOT, 'models', f), 'utf8'));
    assert.ok(!('junctions' in m) && !('junctions' in numeric(m)), f);
  }
});

test('share links: the opt-in travels as one more model field; a link without it has the payload it always had', async () => {
  const legacy = payloadOf(await SWShare.encode({ model: normalize(TEE()), calcFreq: 14.175, view: {} }));
  assert.deepEqual(Object.keys(legacy), ['app', 'v', 'f', 'view', 'model']); assert.equal(legacy.v, 1);
  assert.deepEqual(Object.keys(legacy.model), LEGACY_KEYS);
  const hash = await SWShare.encode({ model: normalize(TEE({ junctions: 'explicit' })), calcFreq: 14.175, view: {} });
  assert.match(hash, /^#sw=1\.d\./, 'the link version is unchanged');
  const p = payloadOf(hash);
  assert.deepEqual(Object.keys(p.model), LEGACY_KEYS.concat('junctions')); assert.equal(p.model.junctions, 'explicit');
  const rest = Object.assign({}, p.model); delete rest.junctions;
  assert.deepEqual(rest, legacy.model);
  const back = await SWShare.decode(hash);
  assert.equal(back.model.junctions, 'explicit');
  assert.deepEqual(numeric(back.model), numeric(TEE({ junctions: 'explicit' })));
  // every example but the VertX presets: no junctions key in the payload; Koen's EFOC29 with RG-58 (ID 66) carries its feed line
  for (const ex of EXAMPLES) {
    const m = build(ex);
    assert.deepEqual(Object.keys(payloadOf(await SWShare.encode({ model: m, calcFreq: +m.freq, view: {} })).model),
      VERTX.has(ex.name) ? LEGACY_KEYS.concat('junctions') : ex.name === 'EFOC29 end-fed, flat top at 8 m, with 25 m of RG-58 to the radio' ? LEGACY_KEYS.concat('feed') : LEGACY_KEYS, ex.name);
  }
});

test('share links: "legacy" is accepted and dropped, anything else is refused before anything is loaded', async () => {
  const raw = model => '#sw=1.j.' + Buffer.from(JSON.stringify({ app: 'sommerwire', v: 1, f: 14.175, view: {}, model })).toString('base64url');
  assert.ok(!('junctions' in (await SWShare.decode(raw(TEE({ junctions: 'legacy' })))).model));
  assert.ok(!('junctions' in (await SWShare.decode(raw(TEE()))).model));
  assert.equal((await SWShare.decode(raw(TEE({ junctions: 'explicit' })))).model.junctions, 'explicit');
  for (const v of ['auto', 'EXPLICIT', '', 1, true, {}, ['explicit']]) {
    await assert.rejects(SWShare.decode(raw(TEE({ junctions: v }))), e => { assert.ok(e instanceof SWShare.ShareError, String(e)); assert.match(e.message, /Junctions has an unsupported value/); return true; }, JSON.stringify(v));
  }
});

test('.maa files: one "Sommerwire JUNCTIONS: explicit" comment line, read back; a model without the opt-in has the text it always had', () => {
  const legacy = maa(TEE()), explicit = maa(TEE({ junctions: 'explicit' }));
  assert.doesNotMatch(legacy, /JUNCTIONS/);
  assert.equal(explicit, legacy.replace('A branch from the middle of w2.', 'A branch from the middle of w2.\r\nSommerwire JUNCTIONS: explicit'));
  const back = fromMaa(explicit);
  assert.equal(back.junctions, 'explicit');
  assert.equal(back.comment, 'A branch from the middle of w2.', 'the line is not left in the comment');
  assert.deepEqual(numeric(back), numeric(TEE({ junctions: 'explicit' })));
  assert.ok(!('junctions' in fromMaa(legacy)));
  // other spellings of the value are not the opt-in
  for (const line of ['Sommerwire JUNCTIONS: legacy', 'Sommerwire JUNCTIONS: auto', 'Sommerwire JUNCTIONS:']) assert.ok(!('junctions' in fromMaa(legacy.replace('A branch from the middle of w2.', line))), line);
  assert.equal(fromMaa(legacy.replace('A branch from the middle of w2.', 'sommerwire junctions: Explicit')).junctions, 'explicit', 'case does not matter, as for the other lines');
  // every bundled example text is written as before; the VertX presets carry their rule
  for (const ex of EXAMPLES) {
    if (VERTX.has(ex.name)) assert.equal((maa(build(ex)).match(/^Sommerwire JUNCTIONS: explicit\r?$/gm) || []).length, 1, ex.name);
    else assert.doesNotMatch(maa(build(ex)), /JUNCTIONS/, ex.name);
  }
});

test('the Calculate tab offers the rule: a select beside the segmentation, legacy first, wired to the model', () => {
  const m = /<label class="fld"><span>Junctions<\/span><select id="sJn"[^>]*>(.*?)<\/select><\/label>/.exec(html);
  assert.ok(m, 'the select');
  assert.deepEqual([...m[1].matchAll(/<option value="([^"]+)">([^<]+)<\/option>/g)].map(x => [x[1], x[2]]), [['legacy', 'Mesh nodes (default)'], ['explicit', 'Wire ends only']]);
  assert.ok(html.indexOf('id="sJn"') > html.indexOf('id="sSc"') && html.indexOf('id="sJn"') < html.indexOf('id="autoCalc"'), 'after SC, before the recalculate box');
  assert.match(html, /\$\('#sJn'\)\.value = m\.junctions === 'explicit' \? 'explicit' : 'legacy';/);
  assert.match(html, /\$\('#sJn'\)\.onchange = e => \{ if \(e\.target\.value === 'explicit'\) S\.model\.junctions = 'explicit'; else delete S\.model\.junctions; changed\(\); \};/);
  assert.match(html, /<script src="engine\.js"><\/script>\n<script src="topology\.js"><\/script>/);
});
