// Native Antennas groups, preset IDs and loading behavior in Chromium (see tests/chromium.js).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { launch, skip } = require('./chromium.js');
const vm = require('node:vm');
const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
require(path.join(ROOT, 'engine.js')); require(path.join(ROOT, 'structgen.js')); require(path.join(ROOT, 'efhwgen.js')); require(path.join(ROOT, 'share.js'));
// the examples as the page defines them, to know each option's canonical name and wires (the page keeps EXAMPLES private)
const ctx = vm.createContext({ MM: globalThis.MM, WMStruct: globalThis.WMStruct, rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL, rfGuruEfoc29: globalThis.rfGuruEfoc29, clone: o => JSON.parse(JSON.stringify(o)) });
vm.runInContext(html.slice(html.indexOf('const NF_MODES'), html.indexOf('/* ---------------- worker')), ctx);
vm.runInContext(html.slice(html.indexOf('const RETIRED_EXAMPLE_ID'), html.indexOf('// RF.Guru menu labels omit')), ctx);
const EXAMPLES = vm.runInContext('EXAMPLES', ctx);
const INDEX_BY_ID = vm.runInContext('EXAMPLE_INDEX_BY_ID', ctx);
const byId = value => EXAMPLES[INDEX_BY_ID.get(+value)];
const WC = ['x1', 'y1', 'z1', 'x2', 'y2', 'z2', 'r', 'seg'];
const EFOC17 = 'RF.Guru EFOC17 end-fed off-centre, 40/20/17/15/10 m, 4:1, flat top';
const EFOC17_BANDS = [7.1, 14.175, 18.118, 21.225, 28.5];
const EFOC17_LAYOUT_BANDS = [7.1, 10.125, 14.175, 18.118, 21.225, 24.94, 28.5];
const EFOC17_SLOPER = 'RF.Guru EFOC17 end-fed off-center, 40/20/15/10 m, 4:1, sloper';
const EFOC17_INVERTED_L = 'RF.Guru EFOC17 end-fed off-center, 40/20/15/10 m, 4:1, inverted L';
const EFOC8 = 'RF.Guru EFOC8 end-fed off-centre, 20/10 m, 4:1, flat top';
const TERMILOOP = 'RF.Guru TermiLoop approximation';
const TERMILOOP_12M = 'RF.Guru TermiLoop far end terminated, allband, flat top loop';
const TERMILOOP_12M_FEED_END = 'RF.Guru TermiLoop cold side terminated, allband, flat top loop';
const TERMILOOP_BANDS = [1.85, 3.6, 5.36, 7.1, 10.125, 14.175, 18.118, 21.225, 24.94, 28.5, 50.15];
const CENTRE_STUB = 'RF.Guru EFOC8040 sloper, 80/40 m, 4:1, centre stub';
const CENTRE_STUB_BANDS = [3.6, 7.1];
const EFOC30 = 'EFOC30 end-fed off-centre, 30 m, 4:1, flat top';
const EFOC1712 = 'EFOC1712 end-fed off-centre, 17/12 m, 4:1, flat top, 2.5 m stub';

const EFOC1712_SLOPER = 'EFOC1712 end-fed off-centre, 17/12 m, 4:1, sloper, 2.62 m stub';
// monoband variants of the two EFHW inverted-Ls (IDs 46 to 48), each at its own modelled dip
// the EFHW4020 flat top, 40/20 m, 49:1 (ID 49, last in RF.Guru Dualband)
const EFHW4020 = 'EFHW4020 flat top, 40/20 m, 49:1';
const EFHW4020_BANDS = [7.1, 14.248];
// the EFHW20 flat top, 20 m, 49:1 (ID 50, last in RF.Guru Monoband)
const EFHW20 = 'EFHW20 flat top, 20 m, 49:1';
// the DX Commander catalogue (IDs 51 to 56, in the DX Commander group with 31 and 32; tests/dx-commander.test.js)
const DX_COMMANDER = ['DX Commander Classic, 40–10 m', 'DX Commander Signature 9, 40–10 m', 'DX Commander Expedition, 40–10 m',
  'DX Commander Expedition speed build, 40/20/15/10 m', 'DX Commander Rapide, 30–10 m', 'DX Commander Nebula 18 m, 80–17 m'];
// RF.Guru VertX A, B and C (IDs 57 to 59, the fourth RF.Guru group; tests/vertx.test.js), from the three supplied links,
// and VertX D (ID 60, after C; tests/vertx-d.test.js), designed in Sommerwire for 20 to 10 m
const VERTX = ['VertX A, original layout', 'VertX B, 10 m wire sloped out', 'VertX C, no 40/80 m wires, 15 and 10 m wires sloped out', 'VertX D, 20–10 m'];
const VERTX_BANDS = [3.65, 7.1, 10.125, 14.175, 18.118, 21.225, 24.94, 28.5];
const EFHW_MONO = ['EFHW16080 monoband inverted-L, 160 m, 68:1', 'EFHW8040 monoband inverted-L, 80 m, 70:1', 'EFHW8040 monoband inverted-L, 40 m, 70:1'];

const GURU = ['RF.Guru EFHW16080 inverted-L, 160/80 m, 68:1', 'RF.Guru EFHW8040 inverted-L, 80/40 m, 70:1',
  'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, flat top', 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, sloper',
  'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, inverted U',
  'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, inverted L', EFOC17, EFOC17_SLOPER, EFOC17_INVERTED_L,
  EFOC8, TERMILOOP_12M, TERMILOOP_12M_FEED_END];
const FLAT = GURU[2];
const EFOC29_BANDS = [3.6, 7.1, 10.125, 14.175, 18.118, 21.225, 24.94, 28.5];
const GURU_BANDS = { 25: [1.85, 3.65], 26: [3.65, 7.1], 27: EFOC29_BANDS, 28: EFOC29_BANDS, 30: EFOC29_BANDS, 34: EFOC29_BANDS,
  35: EFOC17_BANDS, 36: [14.175, 28.5], 38: TERMILOOP_BANDS, 39: TERMILOOP_BANDS,
  40: EFOC17_LAYOUT_BANDS, 41: EFOC17_LAYOUT_BANDS, 42: CENTRE_STUB_BANDS, 43: [10.125], 44: [18.118, 24.94], 45: [18.118, 24.94],
  46: [1.932], 47: [3.681], 48: [7.102], 49: EFHW4020_BANDS, 50: [14.169], 57: VERTX_BANDS, 58: VERTX_BANDS, 59: VERTX_BANDS.slice(2), 60: VERTX_BANDS.slice(3) };
const GURU_GROUPS = ['RF.Guru Monoband', 'RF.Guru Dualband', 'RF.Guru Multiband', 'RF.Guru Rigid Multiband Verticals'];
const GROUP_IDS = [
  [GURU_GROUPS[0], [43, 46, 47, 48, 50]],
  [GURU_GROUPS[1], [25, 26, 36, 42, 44, 45, 49]],
  [GURU_GROUPS[2], [34, 27, 28, 30, 35, 40, 41, 38, 39]],
  [GURU_GROUPS[3], [57, 58, 59, 60]],
  ['DX Commander', [31, 32, 51, 52, 53, 54, 55, 56]],
  ['160 m', [18, 22]],
  ['80 m', [13]],
  ['40 m', [3, 4, 6, 12, 19]],
  ['20 m', [0, 1, 2, 5, 14, 15, 20]],
  ['Multi-band HF', [7, 8, 9, 10, 11, 16, 17, 21, 23, 24, 66]],   // 66: upstream's EFOC29 with 25 m of RG-58 (tests/system-chain.test.js)
  ['VHF / UHF', [33, 61, 62, 63, 64, 65]]
];

test('preset registry excludes retired TermiLoop ID 37 and its built-in name', () => {
  assert.equal(INDEX_BY_ID.has(37), false);
  assert.ok(!EXAMPLES.some(ex => ex.name === TERMILOOP));
});

let browser;
test.before(async () => { if (!skip()) browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });
const READY = `(() => document.querySelectorAll('#exampleSel option').length > 1 && !!document.querySelector('#mName').value && !!document.querySelector('#w0x1'))()`;
// the loaded model as the editor shows it: name and wire table
const LOADED = `(() => ({ name: document.querySelector('#mName').value,
  wires: [...document.querySelectorAll('#wireTbl tr')].filter(r => r.querySelector('[data-t="w"]')).map(r => ${JSON.stringify(WC)}.map(c => r.querySelector('[data-c="' + c + '"]').value)) }))()`;
const MENU = `(() => [...document.querySelectorAll('#exampleSel > *')].map(n => n.tagName === 'OPTGROUP'
  ? { group: n.label, options: [...n.children].map(o => ({ tag: o.tagName, value: o.value, text: o.textContent })) }
  : { option: n.textContent, value: n.value }))()`;

test('DOM: native RF.Guru groups, stable option IDs, other groups and EFOC29 flat-top default', { skip: skip(), timeout: 180000 }, async () => {
  const p = await browser.page({ width: 1280, height: 900 });
  await p.until(READY, 60000);
  const menu = await p.evaluate(MENU);
  assert.deepEqual(menu[0], { option: 'Antennas…', value: '' });
  assert.equal(await p.evaluate(`document.querySelector('#exampleSel').getAttribute('aria-label')`), 'Antennas');
  const groups = menu.slice(1);
  assert.deepEqual(groups.map(g => [g.group, g.options?.map(o => o.value)]),
    GROUP_IDS.map(([label, ids]) => [label, ids.map(String)]));
  const openPicker = async () => {
    const point = await p.evaluate(`(() => {
      const r = document.querySelector('#exampleSel').getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point });
    await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...point });
  };
  assert.equal((await p.evaluate(LOADED)).name, FLAT, 'an ordinary visit still opens the flat top');
  await openPicker();
  const { nodes } = await p.send('Accessibility.getFullAXTree');
  const groupLabels = GROUP_IDS.map(([label]) => label);
  const accessibleGroups = nodes.filter(n => n.role.value === 'group' && !n.ignored && groupLabels.includes(n.name?.value));
  assert.deepEqual(accessibleGroups.map(n => n.name.value), groupLabels);
  const accessibleOptions = new Set(nodes.filter(n => n.role.value === 'option' && !n.ignored).map(n => n.name.value));
  for (const g of groups.slice(0, 4)) for (const o of g.options) assert.ok(accessibleOptions.has(o.text), o.text);
  for (const g of groups) for (const o of g.options) o.name = byId(o.value).name;
  const guru = groups.slice(0, 4).flatMap(g => g.options);
  assert.deepEqual(guru.map(o => o.name), [
    'RF.Guru ' + EFOC30, ...EFHW_MONO.map(n => 'RF.Guru ' + n), 'RF.Guru ' + EFHW20, ...GURU.slice(0, 2), EFOC8, CENTRE_STUB, 'RF.Guru ' + EFOC1712, 'RF.Guru ' + EFOC1712_SLOPER, 'RF.Guru ' + EFHW4020,
    GURU[5], ...GURU.slice(2, 5), ...GURU.slice(6, 9), TERMILOOP_12M, TERMILOOP_12M_FEED_END, ...VERTX.map(n => 'RF.Guru ' + n)
  ]);
  for (const o of guru) {
    assert.equal(o.tag, 'OPTION');
    assert.equal(o.text, o.name.replace(/^RF\.Guru /, ''), 'label without the brand');
    assert.doesNotMatch(o.text, /^RF\.Guru/);
  }
  for (const g of groups.slice(4)) for (const o of g.options) {
    assert.equal(o.tag, 'OPTION');
    assert.doesNotMatch(o.name, /^RF\.Guru/, g.group + ' holds no RF.Guru preset');
    assert.equal(o.text, o.name, 'other labels unchanged');
  }
  const options = groups.flatMap(g => g.options).sort((a, b) => +a.value - +b.value);
  assert.deepEqual(options.map(o => +o.value), Array.from({ length: 67 }, (_, i) => i).filter(i => i !== 29 && i !== 37));   // 66: the EFOC29 with RG-58
  assert.deepEqual(options.filter(o => +o.value >= 30).map(o => o.text), [
    GURU[4].replace(/^RF\.Guru /, ''), 'DX Commander vertical, fed against the ground',
    'DX Commander vertical, 16 × 5 m radials', 'Dual-band Yagi pair, 2 m and 70 cm, on a mast',
    GURU[5].replace(/^RF\.Guru /, ''), EFOC17.replace(/^RF\.Guru /, ''),
    EFOC8.replace(/^RF\.Guru /, ''), TERMILOOP_12M.replace(/^RF\.Guru /, ''),
    TERMILOOP_12M_FEED_END.replace(/^RF\.Guru /, ''),
    EFOC17_SLOPER.replace(/^RF\.Guru /, ''), EFOC17_INVERTED_L.replace(/^RF\.Guru /, ''),
    'EFOC8040 sloper, 80/40 m, 4:1, centre stub', EFOC30, EFOC1712, EFOC1712_SLOPER, ...EFHW_MONO, EFHW4020, EFHW20, ...DX_COMMANDER, ...VERTX,
    // IDs 61-65: Koen's VHF/UHF examples from upstream (tests/upstream-sync.test.js)
    '6 m, 3-element Yagi, 10 m up', '2 m, quarter-wave ground plane, 45° radials', '2 m, 5/8-wave vertical with base coil',
    '2 m, 6-element Yagi, direct 50 Ω feed', '70 cm, 9-element Yagi, direct 50 Ω feed',
    // ID 66: Koen's EFOC29 with 25 m of RG-58 to the radio (upstream eb1df17; tests/system-chain.test.js)
    'EFOC29 end-fed, flat top at 8 m, with 25 m of RG-58 to the radio'
  ]);
  await p.key('Escape', 'Escape', 27);
  for (const [steps, name] of [[1, 'RF.Guru ' + EFOC30], [2, 'RF.Guru ' + EFHW_MONO[0]], [4, 'RF.Guru ' + EFHW_MONO[2]], [5, 'RF.Guru ' + EFHW20], [6, GURU[0]], [8, EFOC8], [11, 'RF.Guru ' + EFOC1712_SLOPER], [12, 'RF.Guru ' + EFHW4020], [13, GURU[5]], [14, FLAT]]) {
    await openPicker();
    for (let i = 0; i < steps; i++) await p.key('ArrowDown', 'ArrowDown', 40);
    await p.key('Enter', 'Enter', 13);
    assert.equal((await p.evaluate(LOADED)).name, name, 'keyboard selection in the native picker');
  }
  // choosing each RF.Guru option loads that preset under its canonical (branded) name, with its own wires
  for (const o of guru) {
    const reset = await p.evaluate(`(() => { const s = document.querySelector('#exampleSel'); s.value = '${o.value}';
      s.dispatchEvent(new Event('change', { bubbles: true })); return s.value; })()`);
    assert.equal(reset, '', 'the menu returns to Antennas…');
    const got = await p.evaluate(LOADED), ex = byId(o.value);
    assert.equal(got.name, o.name, 'canonical, branded model name: ' + o.text);
    assert.deepEqual(got.wires, Array.from(ex.wires, w => WC.map(c => String(w[c]))), 'wires of ' + o.text);
    assert.deepEqual(await p.evaluate(`[...document.querySelectorAll('#bandRes [data-band]')].map(b => Number(b.dataset.band))`), GURU_BANDS[o.value], 'band pickers of ' + o.text);
  }
  // Reopen EFOC17 (35) to check its defaults and solve.
  await p.evaluate(`(() => { const s = document.querySelector('#exampleSel'); s.value = '35'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  assert.equal((await p.evaluate(LOADED)).name, EFOC17);
  assert.equal(await p.evaluate(`document.querySelector('#cFreq').value`), '7.1');
  assert.equal(await p.evaluate(`document.querySelector('#polSel').value`), 'hv');
  assert.equal(await p.evaluate(`document.querySelector('#bandRes [aria-pressed="true"]').dataset.band`), '7.1');
  await p.evaluate(`document.querySelector('#calcBtn').click()`);
  await p.until(`[...document.querySelectorAll('#bandRes [data-band]')].filter(b => /SWR/.test(b.textContent)).length === 5`, 90000);
  assert.deepEqual(await p.evaluate(`[...document.querySelectorAll('#bandRes [data-band]')].map(b => Number(b.dataset.band))`), EFOC17_BANDS);
  assert.match(await p.evaluate(`document.querySelector('#geomSum').textContent`), /Modeled radiator length\s*16\.80 m/);
  assert.deepEqual(await p.evaluate(`['#roFH', '#roTH'].map(id => document.querySelector(id).textContent)`), ['8.00 m', '8.00 m']);
  await p.evaluate(`document.querySelector('#bandRes [data-band="18.118"]').click()`);
  await p.until(`document.querySelector('#roSWR').textContent === '11.83'`);
  assert.equal(await p.evaluate(`document.querySelector('#cFreq').value`), '18.118');
  await p.close();
});

test('DOM: ?embed=1 still opens the RF.Guru EFOC29 flat top', { skip: skip(), timeout: 120000 }, async () => {
  const p = await browser.page({ width: 600, height: 247, url: '?embed=1' });
  await p.until(READY, 60000);
  assert.equal((await p.evaluate(LOADED)).name, FLAT);
  assert.deepEqual((await p.evaluate(MENU)).slice(1, 5).map(g => g.group), GURU_GROUPS);
  await p.close();
});

test('DOM: a saved inverted-U link still opens its original wire table', { skip: skip(), timeout: 120000 }, async () => {
  const url = fs.readFileSync(path.join(__dirname, 'fixtures', 'efoc29-original-u.share'), 'utf8').trim();
  const p = await browser.page({ width: 1280, height: 900, url });
  await p.until(READY, 60000);
  assert.deepEqual(await p.evaluate(LOADED), {
    name: GURU[4],
    wires: [
      ['0', '0', '6', '0', '0', '12', '1', '-1'],
      ['0', '0', '12', '14', '0', '12', '1', '-1'],
      ['14', '0', '12', '14', '0', '6', '1', '-1'],
      ['0', '0', '6', '0', '-11.313708', '2', '3.6', '-1']
    ]
  });
  await p.close();
});

const EFOC8_WIRES = [
  ['0', '0', '8', '8.4', '0', '8', '1', '-1'],
  ['0', '0', '8', '0', '-1.819', '6.95', '3.6', '-1']
];
const EFOC8_HASH = new URL(fs.readFileSync(path.join(__dirname, 'fixtures', 'efoc8-original.share'), 'utf8').trim()).hash;
const PICKER_BANDS = `[...document.querySelectorAll('#bandRes [data-band]')].map(b => Number(b.dataset.band))`;
const SOLVED_BANDS = `[...document.querySelectorAll('#bandRes [data-band]')].filter(b => b.textContent.includes('SWR')).length`;

test('DOM: centre-stub sloper preset and original share solve the same two bands and keep the current view', { skip: skip(), timeout: 120000 }, async () => {
  const link = fs.readFileSync(path.join(__dirname, 'fixtures', 'efoc-centre-stub-sloper-original.share'), 'utf8').trim();
  const { hash } = new URL(link);
  const { model, calcFreq, view } = await SWShare.decode(hash);
  assert.equal(calcFreq, 3.6);
  assert.deepEqual(view, {});
  const expected = { ...model, name: CENTRE_STUB };
  assert.deepEqual(JSON.parse(JSON.stringify(byId(42))), expected);

  for (const url of [hash, '']) {
    const p = await browser.page({ width: 1280, height: 900, url, fresh: true });
    try {
      await p.until(READY, 60000);
      if (!url) {
        await p.evaluate(`(() => {
          document.querySelector('#polSel').value = 'v';
          document.querySelector('#edPol').value = 'v';
          const menu = document.querySelector('#exampleSel');
          menu.value = '42';
          menu.dispatchEvent(new Event('change', { bubbles: true }));
          document.querySelector('#calcBtn').click();
        })()`);
      }
      assert.deepEqual(await p.evaluate(LOADED), {
        name: url ? model.name : CENTRE_STUB,
        wires: model.wires.map(w => WC.map(k => String(w[k])))
      });
      assert.equal(await p.evaluate("document.querySelector('#cFreq').value"), '3.6');
      assert.deepEqual(await p.evaluate(`['#polSel', '#edPol'].map(id => document.querySelector(id).value)`),
        url ? ['tot', 'tot'] : ['v', 'v']);
      assert.deepEqual(await p.evaluate(PICKER_BANDS), CENTRE_STUB_BANDS);
      await p.until(`${SOLVED_BANDS} === 2`, 60000);
      assert.deepEqual(await p.evaluate(`[...document.querySelectorAll('#bandRes [data-band] > span')].map(s => s.textContent)`),
        ['1.46', '1.64']);
      for (const [band, swr] of [[3.6, '1.46'], [7.1, '1.64']]) {
        if (band !== 3.6) await p.evaluate(`document.querySelector('#bandRes [data-band="${band}"]').click()`);
        await p.until(`document.querySelector('#roSWR').textContent === '${swr}'`);
        assert.deepEqual(await p.evaluate(`['#roFH', '#roTH'].map(id => document.querySelector(id).textContent)`), ['10.00 m', '10.00 m']);
      }
    } finally { await p.close(); }
  }
});

for (const [id, name, fixture, startSWR] of [
  [null, TERMILOOP, 'termiloop-original.share', '1.17'],
  [38, TERMILOOP_12M, 'termiloop-12m.share', '1.08'],
  [39, TERMILOOP_12M_FEED_END, 'termiloop-12m-feed-end.share', '4.51']
]) {
  test('DOM: ' + name + (id === null ? ' saved share solves eleven bands and starts at 7.1 MHz'
    : ' and its share solve the same eleven bands and start at 7.1 MHz'), { skip: skip(), timeout: 180000 }, async () => {
    const hash = new URL(fs.readFileSync(path.join(__dirname, 'fixtures', fixture), 'utf8').trim()).hash;
    const { model } = await globalThis.SWShare.decode(hash);
    const rows = `[...document.querySelectorAll('#bandRes [data-band]')].map(b => b.textContent)`;
    let sharedResults;
    for (const url of id === null ? [hash] : [hash, '']) {
      const p = await browser.page({ width: 1280, height: 900, url, fresh: true });
      try {
        await p.until(READY, 60000);
        if (!url) {
          await p.evaluate(`(() => {
            const menu = document.querySelector('#exampleSel');
            menu.value = '${id}';
            menu.dispatchEvent(new Event('change', { bubbles: true }));
            document.querySelector('#calcBtn').click();
          })()`);
        }
        assert.deepEqual(await p.evaluate(LOADED), {
          name: url ? model.name : name,
          wires: model.wires.map(w => WC.map(k => String(w[k])))
        });
        assert.equal(await p.evaluate('location.hash'), url);
        assert.equal(await p.evaluate("document.querySelector('#cFreq').value"), '7.1');
        assert.equal(await p.evaluate("document.querySelector('#polSel').value"), 'hv');
        assert.equal(await p.evaluate(`document.querySelector('#bandRes [aria-pressed="true"]').dataset.band`), '7.1');
        assert.deepEqual(await p.evaluate(PICKER_BANDS), TERMILOOP_BANDS);
        await p.until(`${SOLVED_BANDS} === 11`, 90000);
        assert.equal(await p.evaluate("document.querySelector('#roSWR').textContent"), startSWR);
        const results = await p.evaluate(rows);
        if (url) sharedResults = results;
        else assert.deepEqual(results, sharedResults);
      } finally { await p.close(); }
    }
  });
}

test('EFOC8 uses the decoded share wires, source and normalized settings', async () => {
  const { model, calcFreq, view } = await globalThis.SWShare.decode(EFOC8_HASH);
  const normalize = vm.runInContext('normalize', ctx);
  const preset = normalize(JSON.parse(JSON.stringify(byId(36))));
  const shared = normalize(model);
  for (const k of ['freq', 'sources', 'loads', 'tls', 'objects', 'seg', 'ground', 'material', 'z0', 'ins', 'boom']) {
    assert.deepEqual(JSON.parse(JSON.stringify(preset[k])), JSON.parse(JSON.stringify(shared[k])), k);
  }
  const wireValues = wires => wires.map(w => WC.map(k => String(w[k])));
  assert.deepEqual(wireValues(preset.wires), EFOC8_WIRES);
  assert.deepEqual(wireValues(model.wires), EFOC8_WIRES);
  assert.equal(preset.pol, view.pol);
  assert.equal(preset.freq, calcFreq);
});

async function manualSolve(p, frequency) {
  await p.evaluate(`(() => {
    document.querySelector('#autoCalc').checked = false;
    const input = document.querySelector('#cFreq');
    input.value = ${frequency};
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('#calcBtn').click();
  })()`);
  await p.until(`document.querySelector('#status .ok') && Number.parseFloat(document.querySelector('#roF').textContent) === ${frequency}`, 60000);
}

test('DOM: EFOC8 preset solves two bands, labels matching wires and supports a manual solve', { skip: skip(), timeout: 120000 }, async () => {
  const p = await browser.page({ width: 1280, height: 900, fresh: true });
  try {
    await p.until(READY, 60000);
    await p.evaluate(`(() => {
      const menu = document.querySelector('#exampleSel');
      menu.value = '36';
      menu.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await p.until(`${SOLVED_BANDS} === 2`, 60000);
    assert.deepEqual(await p.evaluate(LOADED), { name: EFOC8, wires: EFOC8_WIRES });
    assert.equal(await p.evaluate(`document.querySelector('#polSel').value`), 'hv');
    assert.equal(await p.evaluate(`document.querySelector('#cFreq').value`), '14.175');
    assert.deepEqual(await p.evaluate(`[...document.querySelectorAll('#bandRes .on[data-band]')].map(b => Number(b.dataset.band))`), [14.175]);
    assert.deepEqual(await p.evaluate(PICKER_BANDS), [14.175, 28.5]);
    assert.deepEqual(await p.evaluate(`[...document.querySelectorAll('#bandRes [data-band] > span')].map(s => s.textContent)`),
      ['1.65', '2.74']);
    assert.deepEqual(await p.evaluate(`['#roFH', '#roTH'].map(id => document.querySelector(id).textContent)`), ['8.00 m', '8.00 m']);
    const geometry = await p.evaluate(`document.querySelector('#geomSum').textContent`);
    assert.match(geometry, /w1 8\.40 m Horizontal radiator/);
    assert.match(geometry, /w2 2\.10 m Counterpoise \(modeled coax shield return\)/);
    assert.match(geometry, /Modeled radiator length 8\.40 m/);
    await manualSolve(p, 18.118);
    assert.equal(await p.evaluate(`document.querySelector('#roSWR').textContent`), '17.15');
    assert.deepEqual(await p.evaluate(PICKER_BANDS), [14.175, 28.5]);

    await p.evaluate(`(() => {
      const input = document.querySelector('#w0x2');
      input.value = '8.5';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#calcBtn').click();
    })()`);
    await p.until(`${SOLVED_BANDS} === 2 && !document.querySelector('#geomSum').classList.contains('stale')`, 60000);
    assert.match(await p.evaluate(`document.querySelector('#geomSum').textContent`), /w1 8\.50 m/);
    assert.doesNotMatch(await p.evaluate(`document.querySelector('#geomSum').textContent`), /radiator|counterpoise/i);
  } finally {
    await p.close();
  }
});

test('DOM: the supplied EFOC8 link keeps its six bands and supports a manual solve', { skip: skip(), timeout: 120000 }, async () => {
  const p = await browser.page({ width: 1280, height: 900, url: EFOC8_HASH, fresh: true });
  try {
    await p.until(`${SOLVED_BANDS} === 6`, 60000);
    const original = 'EFOC8 end-fed off-centre, 20/10 m, 4:1, flat top (8.4 m radiator, 2.1 m coax to choke, 8 m high)';
    const bands = [14.175, 18.118, 21.225, 24.94, 28.5, 50.15];
    assert.deepEqual(await p.evaluate(LOADED), { name: original, wires: EFOC8_WIRES });
    assert.equal(await p.evaluate(`document.querySelector('#polSel').value`), 'hv');
    assert.equal(await p.evaluate(`document.querySelector('#cFreq').value`), '14.175');
    assert.deepEqual(await p.evaluate(PICKER_BANDS), bands);
    await manualSolve(p, 18.2);
    assert.equal(await p.evaluate(`document.querySelector('#roSWR').textContent`), '17.52');
    assert.deepEqual(await p.evaluate(PICKER_BANDS), bands);
    assert.equal(await p.evaluate('location.hash'), EFOC8_HASH);
  } finally {
    await p.close();
  }
});
