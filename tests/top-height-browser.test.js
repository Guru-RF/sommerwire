// Top height in a real headless Chromium: beside Feed height on the desktop, paired with it on a phone with no half-empty
// readout row, following an example chosen from the menu, and ?embed=1 unchanged (no readout there).
// Run from the repository root:  node --test tests/   (skips without Chromium; see tests/chromium.js)
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { launch, skip } = require('./chromium.js');

let browser;
test.before(async () => { if (!skip()) browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });

const READY = `(() => /m/.test(document.querySelector('#roTH').textContent) && /m/.test(document.querySelector('#roFH').textContent))()`;
// the visible tiles (the radio-end tile shows only with a radio side)
const TILES = `(() => [...document.querySelectorAll('.readout > .ro')].filter(t => !t.hidden).map(t => { const r = t.getBoundingClientRect();
  return { k: t.querySelector('.k').textContent, top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width), v: (t.querySelector('.v') || {}).textContent, s: ((t.querySelector('.s') || {}).textContent) || '' }; }))()`;
const ROW = `(() => { const r = document.querySelector('.readout').getBoundingClientRect(); return { w: Math.round(r.width), sw: document.documentElement.scrollWidth, vw: innerWidth }; })()`;
const choose = name => `(() => { const s = document.querySelector('#exampleSel'); const o = [...s.options].find(o => o.textContent === ${JSON.stringify(name)});
  s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`;

test('desktop: Top height right after Feed height; the default flat top reads 8.00 m on w1; the inverted U 12.00 m above a 6.00 m feed; the feed-end L 12.00 m above a 4.00 m feed', { skip: skip(), timeout: 180000 }, async () => {
  const p = await browser.page({ width: 1440, height: 900 });
  await p.until(READY, 90000);
  let t = await p.evaluate(TILES);
  assert.deepEqual(t.slice(0, 4).map(x => x.k), ['Frequency', 'Feed height', 'Top height', 'Impedance (Ω)']);
  const fh = t[1], th = t[2];
  assert.equal(th.top, fh.top, 'same row'); assert.ok(th.left > fh.left, 'to the right of Feed height');
  assert.equal(th.v.replace(/\s+/g, ' ').trim(), '8.00 m'); assert.equal(th.s, 'w1');
  await p.evaluate(choose('EFOC29 end-fed off-centre, 80–10 m, 4:1, inverted U'));
  await p.until(`(() => /12\\.00/.test(document.querySelector('#roTH').textContent) && /6\\.00/.test(document.querySelector('#roFH').textContent))()`, 90000);
  t = await p.evaluate(TILES);
  assert.equal(t[2].v.replace(/\s+/g, ' ').trim(), '12.00 m'); assert.equal(t[1].v.replace(/\s+/g, ' ').trim(), '6.00 m');
  assert.equal(t[2].s, 'w1'); assert.match(t[1].s, /w1b/);
  assert.deepEqual(await p.evaluate(`[...document.querySelector('#geomSum .gl').querySelectorAll('.n')].map(n => n.textContent)`),
    ['w1 6.00', 'w2 16.00', 'w3 7.00', 'w4 13.00']);
  assert.match(await p.evaluate(`document.querySelector('#geomSum').textContent`), /Total of 4 modelled wires 42\.00 m/);
  const invertedUBands = [
    [3.6, '3.44'], [7.1, '2.12'], [10.125, '32.83'], [14.175, '1.85'],
    [18.118, '1.11'], [21.225, '6.38'], [24.94, '2.88'], [28.5, '1.48']
  ];
  await p.until(`document.querySelectorAll('#bandRes [data-band] span').length === ${invertedUBands.length}`, 90000);
  assert.deepEqual(await p.evaluate(`[...document.querySelectorAll('#bandRes [data-band]')].map(b => [+b.dataset.band, b.querySelector('span').textContent])`),
    invertedUBands);
  // the feed-end inverted L: the vertical rises from the 4 m feedpoint to the 12 m horizontal
  await p.evaluate(choose('EFOC29 end-fed off-centre, 80–10 m, 4:1, inverted L'));
  await p.until(`(() => /12\\.00/.test(document.querySelector('#roTH').textContent) && /4\\.00/.test(document.querySelector('#roFH').textContent))()`, 90000);
  t = await p.evaluate(TILES);
  assert.equal(t[2].v.replace(/\s+/g, ' ').trim(), '12.00 m'); assert.equal(t[1].v.replace(/\s+/g, ' ').trim(), '4.00 m');
  await p.close();
});

test('desktop: EFHW16080 shows its 26 m mast, 3.70 m feed and both solved SWRs', { skip: skip(), timeout: 180000 }, async () => {
  const p = await browser.page({ width: 1440, height: 900 });
  await p.until(READY, 90000);
  await p.evaluate(choose('EFHW16080 inverted-L, 160/80 m, 68:1'));
  const bandRows = `Array.from(document.querySelectorAll('#bandRes [data-band]'), b => b.textContent)`;
  await p.until(`${bandRows}.length === 2 && ${bandRows}.every(t => t.includes('SWR'))`, 90000);
  assert.deepEqual(await p.evaluate(`${bandRows}.map(t => t.split(' · ').slice(0, 2))`), [
    ['1.85 MHz', 'SWR 3.87'], ['3.65 MHz', 'SWR 1.47']
  ]);
  const readout = `['#roF', '#roFH', '#roTH', '#roSWR'].map(id => document.querySelector(id).textContent.trim())`;
  assert.deepEqual(await p.evaluate(readout), ['1.850 MHz', '3.70 m', '26.00 m', '3.87']);
  assert.equal(await p.evaluate(`document.querySelector('#polSel').value`), 'hv');
  await p.evaluate(`document.querySelector('#bandRes [data-band="3.65"]').click()`);
  await p.until(`document.querySelector('#roF').textContent.startsWith('3.650')`, 90000);
  assert.deepEqual(await p.evaluate(readout), ['3.650 MHz', '3.70 m', '26.00 m', '1.47']);
  await p.close();
});

test('phone: Feed and Top height share a row under the impedance; every row full; no sideways scroll', { skip: skip(), timeout: 180000 }, async () => {
  const p = await browser.page({ width: 390, height: 844, mobile: true });
  await p.until(READY, 90000);
  const t = await p.evaluate(TILES), box = await p.evaluate(ROW);
  assert.ok(box.sw <= box.vw, JSON.stringify(box));
  const rows = new Map(); for (const x of t) rows.set(x.top, (rows.get(x.top) || []).concat(x));
  const ordered = [...rows.entries()].sort((a, b) => a[0] - b[0]).map(e => e[1].sort((a, b) => a.left - b.left));
  assert.deepEqual(ordered.slice(0, 3).map(r => r.map(x => x.k)), [['Frequency', 'SWR 50 Ω'], ['Impedance (Ω)'], ['Feed height', 'Top height']]);
  for (const r of ordered) {
    const width = r.reduce((a, x) => a + x.w, 0);
    assert.ok(width >= box.w - 4, 'row filled: ' + r.map(x => x.k).join(' + ') + ' ' + width + ' of ' + box.w);
  }
  await p.close();
});

test('?embed=1: the readout stays hidden, as before', { skip: skip(), timeout: 120000 }, async () => {
  const p = await browser.page({ width: 600, height: 247, url: '?embed=1' });
  await p.until(`!!document.querySelector('#roTH') && /m/.test(document.querySelector('#roFH').textContent)`, 90000);
  assert.equal(await p.evaluate(`getComputedStyle(document.querySelector('.readout')).display`), 'none');
  await p.close();
});
