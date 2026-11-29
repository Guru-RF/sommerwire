// The Antennas menu (#exampleSel): every RF.Guru preset sits in ONE native <optgroup label="RF.Guru">, shown without the
// leading "RF.Guru " brand; everything else keeps its band groups. The retired far-end L leaves its option ID reserved.
// Static checks plus a real headless Chromium DOM check (skips without Chromium; see tests/chromium.js).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { launch, skip } = require('./chromium.js');
const vm = require('node:vm');
const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
require(path.join(ROOT, 'engine.js')); require(path.join(ROOT, 'structgen.js')); require(path.join(ROOT, 'efhwgen.js'));
// the examples as the page defines them, to know each option's canonical name and wires (the page keeps EXAMPLES private)
const ctx = vm.createContext({ MM: globalThis.MM, WMStruct: globalThis.WMStruct, rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL, rfGuruEfoc29: globalThis.rfGuruEfoc29, clone: o => JSON.parse(JSON.stringify(o)) });
vm.runInContext(html.slice(html.indexOf('const NF_MODES'), html.indexOf('/* ---------------- worker')), ctx);
const EXAMPLES = vm.runInContext('EXAMPLES', ctx);
const byId = value => EXAMPLES[+value < 29 ? +value : +value - 1];
const WC = ['x1', 'y1', 'z1', 'x2', 'y2', 'z2', 'r', 'seg'];

const GURU = ['RF.Guru EFHW16080 inverted-L, 160/80 m, 68:1', 'RF.Guru EFHW8040 inverted-L, 80/40 m, 70:1',
  'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, flat top', 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, sloper',
  'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, inverted U',
  'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, inverted L'];
const FLAT = GURU[2];
const SIX_BANDS = [3.6, 7.1, 14.175, 18.118, 21.225, 28.5];
const SEVEN_BANDS = [3.6, 7.1, 14.175, 18.118, 21.225, 24.94, 28.5];
const GURU_BANDS = { 25: [1.85, 3.65], 26: [3.65, 7.1], 27: SIX_BANDS, 28: SIX_BANDS, 30: SEVEN_BANDS, 34: SEVEN_BANDS };

test('menu code: an RF.Guru group, the brand stripped from the label only', () => {
  assert.match(html, /const EX_BANDS = \['RF\.Guru', '160 m', '80 m', '40 m', '20 m', 'Multi-band HF', 'VHF \/ UHF'\];/);
  assert.match(html, /if \(\/\^RF\\\.Guru \/\.test\(n\)\) return 'RF\.Guru';/);
  assert.match(html, /o\.textContent = exampleLabel\(ex\.name\);/);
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

test('DOM: six RF.Guru presets, stable option IDs, other groups and flat-top default', { skip: skip(), timeout: 180000 }, async () => {
  const p = await browser.page({ width: 1280, height: 900 });
  await p.until(READY, 60000);
  const menu = await p.evaluate(MENU);
  assert.deepEqual(menu[0], { option: 'Antennas…', value: '' });
  assert.equal(await p.evaluate(`document.querySelector('#exampleSel').getAttribute('aria-label')`), 'Antennas');
  const groups = menu.slice(1);
  for (const g of groups) for (const o of g.options) o.name = byId(o.value).name;
  assert.deepEqual(groups.map(g => g.group), ['RF.Guru', '160 m', '80 m', '40 m', '20 m', 'Multi-band HF', 'VHF / UHF']);
  const guru = groups.filter(g => g.group === 'RF.Guru');
  assert.equal(guru.length, 1, 'exactly one RF.Guru group');
  assert.deepEqual(guru[0].options.map(o => o.name), GURU, 'membership: every RF.Guru preset, in EXAMPLES order');
  assert.deepEqual(guru[0].options.map(o => +o.value), [25, 26, 27, 28, 30, 34]);
  for (const o of guru[0].options) {
    assert.equal(o.tag, 'OPTION');
    assert.equal(o.text, o.name.replace(/^RF\.Guru /, ''), 'label without the brand');
    assert.doesNotMatch(o.text, /^RF\.Guru/);
  }
  for (const g of groups.slice(1)) for (const o of g.options) {
    assert.doesNotMatch(o.name, /^RF\.Guru/, g.group + ' holds no RF.Guru preset');
    assert.equal(o.text, o.name, 'other labels unchanged');
  }
  const options = groups.flatMap(g => g.options).sort((a, b) => +a.value - +b.value);
  assert.deepEqual(options.map(o => +o.value), Array.from({ length: 35 }, (_, i) => i).filter(i => i !== 29));
  assert.deepEqual(options.filter(o => +o.value >= 30).map(o => o.text), [
    GURU[4].replace(/^RF\.Guru /, ''), 'DX Commander vertical, fed against the ground',
    'DX Commander vertical, 16 × 5 m radials', 'Dual-band Yagi pair, 2 m and 70 cm, on a mast',
    GURU[5].replace(/^RF\.Guru /, '')
  ]);
  assert.equal((await p.evaluate(LOADED)).name, FLAT, 'an ordinary visit still opens the flat top');
  // choosing each RF.Guru option loads that preset under its canonical (branded) name, with its own wires
  for (const o of guru[0].options) {
    const reset = await p.evaluate(`(() => { const s = document.querySelector('#exampleSel'); s.value = '${o.value}';
      s.dispatchEvent(new Event('change', { bubbles: true })); return s.value; })()`);
    assert.equal(reset, '', 'the menu returns to Antennas…');
    const got = await p.evaluate(LOADED), ex = byId(o.value);
    assert.equal(got.name, o.name, 'canonical, branded model name: ' + o.text);
    assert.deepEqual(got.wires, ex.wires.map(w => WC.map(c => String(w[c]))), 'wires of ' + o.text);
    assert.deepEqual(await p.evaluate(`[...document.querySelectorAll('#bandRes [data-band]')].map(b => Number(b.dataset.band))`), GURU_BANDS[o.value], 'band pickers of ' + o.text);
  }
  await p.close();
});

test('DOM: ?embed=1 still opens the RF.Guru EFOC29 flat top', { skip: skip(), timeout: 120000 }, async () => {
  const p = await browser.page({ width: 600, height: 247, url: '?embed=1' });
  await p.until(READY, 60000);
  assert.equal((await p.evaluate(LOADED)).name, FLAT);
  assert.equal(await p.evaluate(`document.querySelectorAll('#exampleSel optgroup[label="RF.Guru"]').length`), 1);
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
