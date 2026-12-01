// Geometry summary in a real headless Chromium: directly under the readout on the desktop and a phone (no sideways
// scroll), the default start, a share link (the 4 m feed model with a sloping return, and an array with a line), dimmed
// with the readout after an edit and updated by the next calculation, and absent from ?embed=1.
// Run from the repository root:  node --test tests/   (skips without Chromium; see tests/chromium.js)
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('path');
const { launch, skip } = require('./chromium.js');
require(path.join(__dirname, '..', 'engine.js'));
require(path.join(__dirname, '..', 'efhwgen.js'));
require(path.join(__dirname, '..', 'share.js'));
const { SWShare, rfGuruEfoc29 } = globalThis;

let browser;
test.before(async () => { if (!skip()) browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });

const w = (x1, y1, z1, x2, y2, z2) => ({ x1: String(x1), y1: String(y1), z1: String(z1), x2: String(x2), y2: String(y2), z2: String(z2), r: '1', seg: '-1' });
const FEED4 = { name: '4 m feed, sloping return', freq: 3.6, wires: [w(0, 0, 4, 0, 0, 12), w(0, 0, 4, 21, 0, 4), w(0, 0, 4, -3, 0, 0)],
  sources: [{ pos: 'w1b', phase: 0, mag: 1 }], loads: [], tls: [], ground: { type: 2, height: 0, eps: 13, sigma: 0.005 }, material: 1, z0: 50 };
const ARRAY = { name: 'Two dipoles and a line', freq: 14.15, wires: [w(0, -5, 10, 0, 5, 10), w(6.2, -3.5, 12, 6.2, 6.5, 12)],
  sources: [{ pos: 'w1c', phase: 0, mag: 1 }], loads: [], tls: [{ p1: 'w1c', p2: 'w2c', z0: 50, vf: 0.66, len: '7.5', rev: false }],
  ground: { type: 2, height: 0, eps: 13, sigma: 0.005 }, material: 1, z0: 50 };
const link = (model, f) => SWShare.encode({ model, calcFreq: f, view: {} });

const READY = `(() => /m/.test(document.querySelector('#roFH').textContent) && /w1/.test(document.querySelector('#geomSum').textContent))()`;
const BOX = `(() => { const ro = document.querySelector('.readout').getBoundingClientRect(), g = document.querySelector('#geomSum'), b = g.getBoundingClientRect();
  return { roBottom: Math.round(ro.bottom), roLeft: Math.round(ro.left), roW: Math.round(ro.width), top: Math.round(b.top), left: Math.round(b.left), w: Math.round(b.width), sw: document.documentElement.scrollWidth, vw: innerWidth,
    gsw: g.scrollWidth, gcw: g.clientWidth, prev: g.previousElementSibling.className, text: g.textContent.replace(/\\s+/g, ' ').trim(), stale: g.classList.contains('stale') }; })()`;

test('desktop: the box is directly under the readout, full width, on the default start', { skip: skip(), timeout: 180000 }, async () => {
  const p = await browser.page({ width: 1440, height: 900 });
  await p.until(READY, 90000);
  const b = await p.evaluate(BOX);
  assert.equal(b.prev, 'readout');
  assert.ok(b.top >= b.roBottom && b.top - b.roBottom <= 16, JSON.stringify(b));
  assert.equal(b.left, b.roLeft); assert.equal(b.w, b.roW);
  assert.match(b.text, /^Geometry/); assert.match(b.text, /Total of \d+ modelled wires? [\d.]+ m/);
  assert.ok(b.sw <= b.vw && b.gsw <= b.gcw, 'no overflow');
  await p.close();
});

test('feed-end L example on a phone: roles and totals stay with the solved geometry after an edit', { skip: skip(), timeout: 180000 }, async () => {
  const p = await browser.page({ width: 360, height: 780, mobile: true });
  await p.until(READY, 90000);
  const label = rfGuruEfoc29.feedEndL().name.replace(/^RF\.Guru /, '');
  assert.equal(await p.evaluate(`(() => {
    const select = document.querySelector('#exampleSel');
    select.value = [...select.options].find(o => o.textContent === ${JSON.stringify(label)}).value;
    select.dispatchEvent(new Event('change'));
    return true;
  })()`), true);
  const boxText = "document.querySelector('#geomSum').textContent";
  await p.until(`${boxText}.includes('Counterpoise')`, 90000);
  const b = await p.evaluate(BOX);
  assert.match(b.text, /w1 8\.00 m Vertical radiator/);
  assert.match(b.text, /w2 21\.00 m Horizontal radiator/);
  assert.match(b.text, /w3 12\.84 m Counterpoise \(modeled coax shield return\)/);
  assert.match(b.text, /Modeled radiator length 29\.00 m/);
  assert.match(b.text, /Total of 3 modelled wires 41\.84 m/);
  assert.ok(b.sw <= b.vw && b.gsw <= b.gcw, 'no overflow');

  await p.evaluate(`(() => {
    document.querySelector('#autoCalc').checked = false;
    const c = document.querySelector('#w2y2');
    c.value = '-12.65'; c.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await p.until(`document.querySelector('#geomSum').classList.contains('stale')`, 10000);
  assert.equal((await p.evaluate(BOX)).text, b.text);
  await p.evaluate(`document.querySelector('#calcBtn').click() || true`);
  await p.until(`${boxText}.includes('w3 13.00') && !document.querySelector('#geomSum').classList.contains('stale')`, 90000);
  assert.doesNotMatch((await p.evaluate(BOX)).text, /radiator|counterpoise/i);
  await p.close();
});

test('share link, 4 m feed: 8.00, 21.00 and the measured 5.00 m return by ID, no sides, never 13.00', { skip: skip(), timeout: 180000 }, async () => {
  const p = await browser.page({ width: 1440, height: 900, url: await link(FEED4, 3.6) });
  await p.until(`/w3 5\\.00/.test(document.querySelector('#geomSum').textContent) && /4\\.00/.test(document.querySelector('#roFH').textContent)`, 90000);
  const t = (await p.evaluate(BOX)).text;
  assert.match(t, /w1 8\.00/); assert.match(t, /w2 21\.00/); assert.match(t, /w3 5\.00/);
  assert.match(t, /Total of 3 modelled wires 34\.00 m/);
  assert.match(t, /3 wires meet at the feed point w1b/);
  assert.doesNotMatch(t, /13\.00|arm|shield|radiator/i);
  await p.close();
});

test('share link, array: line length from its entry, ports and spacing; an edit dims the box, Calculate updates it', { skip: skip(), timeout: 180000 }, async () => {
  const p = await browser.page({ width: 1440, height: 900, url: await link(ARRAY, 14.15) });
  await p.until(`/TL1/.test(document.querySelector('#geomSum').textContent) && /m/.test(document.querySelector('#roFH').textContent)`, 90000);
  let b = await p.evaluate(BOX);
  assert.match(b.text, /TL1 w1c–w2c 7\.50 m \(Length\)/);
  assert.match(b.text, /w1c–w2c plan 6\.38 · 3D 6\.69 m/);
  assert.match(b.text, /w2c TL1 end 2 x 6\.20 y 1\.50 h 12\.00/);
  assert.equal(b.stale, false);
  // edit: w2 moved to y2 = 8.5 (length 12); the old summary stays, dimmed, until the next calculation
  await p.evaluate(`(() => { const c = document.querySelector('#w1y2'); c.value = '8.5'; c.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await p.until(`document.querySelector('#geomSum').classList.contains('stale')`, 10000);
  b = await p.evaluate(BOX);
  assert.match(b.text, /w2 10\.00/, 'still the solved geometry');
  await p.evaluate(`document.querySelector('#calcBtn').click() || true`);
  await p.until(`/w2 12\\.00/.test(document.querySelector('#geomSum').textContent) && !document.querySelector('#geomSum').classList.contains('stale')`, 90000);
  await p.close();
});

test('a pre-removal far-end L share link still opens and solves its own geometry', { skip: skip(), timeout: 180000 }, async () => {
  const url = fs.readFileSync(path.join(__dirname, 'fixtures', 'efoc29-far-end-l.share'), 'utf8').trim();
  const p = await browser.page({ width: 1440, height: 900, url });
  await p.until(READY, 90000);
  assert.match(await p.evaluate(`document.querySelector('#mName').value`), /far-end drop$/);
  const { text } = await p.evaluate(BOX);
  assert.match(text, /w1 20\.00 · w2 7\.00 · w3 12\.00/);
  assert.match(text, /Total of 3 modelled wires 39\.00 m/);
  assert.doesNotMatch(text, /radiator|counterpoise/i);
  await p.close();
});

test('phone: under the readout, inside the page width, no sideways scroll', { skip: skip(), timeout: 180000 }, async () => {
  for (const url of ['', await link(ARRAY, 14.15)]) {
    const p = await browser.page({ width: 360, height: 780, mobile: true, url });
    await p.until(READY, 90000);
    const b = await p.evaluate(BOX);
    assert.equal(b.prev, 'readout');
    assert.ok(b.top >= b.roBottom && b.top - b.roBottom <= 16, JSON.stringify(b));
    assert.ok(b.sw <= b.vw, 'page ' + b.sw + ' > ' + b.vw);
    assert.ok(b.gsw <= b.gcw, 'box ' + b.gsw + ' > ' + b.gcw);
    assert.ok(b.left >= 0 && b.left + b.w <= b.vw);
    await p.close();
  }
});

// A 3 mm gap between the mast and radial hub puts the same long endpoint list in a plain-text advisory.
const mast = Array.from({ length: 11 }, (_, i) => w(0, 0, 21.003 - i, 0, 0, 20.003 - i));
const radials = Array.from({ length: 64 }, (_, i) => {
  const angle = 2 * Math.PI * i / 64;
  return w(0, 0, 10, (10 * Math.cos(angle)).toFixed(6), (10 * Math.sin(angle)).toFixed(6), 10);
});
const radialModel = { ...FEED4, name: '64 radial layout test', wires: [...mast, ...radials], sources: [{ pos: 'w6c', phase: 0, mag: 1 }],
  ground: { type: 0, height: 0 }, junctions: 'explicit' };
const hub = radials.map((_, i) => 'w' + (i + 12) + 'b').join('+');

for (const width of [390, 1440]) {
  test('75 wires and a 64-endpoint junction wrap inside Geometry at ' + width + 'px', { skip: skip(), timeout: 180000 }, async () => {
    const p = await browser.page({ width, height: 900, mobile: width === 390, url: await link(radialModel, 3.6) });
    await p.until(`document.querySelector('#geomJn')?.textContent.includes('×64')`, 90000);
    const report = await p.evaluate(`(() => {
      const box = document.querySelector('#geomSum'), bounds = box.getBoundingClientRect();
      const rows = [...box.querySelectorAll('.gl')];
      const range = document.createRange();
      const spilling = rows.filter(row => {
        range.selectNodeContents(row);
        return [...range.getClientRects()].some(r => r.left < bounds.left || r.right > bounds.right);
      }).map(row => row.querySelector('b').textContent);
      range.selectNodeContents(box);
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      return { selected: selection.toString(), spilling, boxLeft: bounds.left, boxRight: bounds.right,
        boxWidth: box.clientWidth, boxScroll: box.scrollWidth, pageWidth: document.documentElement.scrollWidth };
    })()`);
    const wires = radialModel.wires.map((_, i) => 'w' + (i + 1) + (i < mast.length ? ' 1.00' : ' 10.00'));
    assert.ok(report.selected.includes(wires.join(' · ')), 'all 75 wire IDs and lengths can be copied');
    assert.ok(report.selected.includes(hub + ' ×64'), 'the entire junction and multiplicity can be copied');
    assert.ok(report.selected.includes('w11e – ' + hub + ', 3.00 mm apart'), 'the advisory can be copied');
    assert.match(report.selected, /… and 1 more/);  // first ten junctions
    assert.match(report.selected, /… and 54 more/); // first twelve open ends
    assert.deepEqual(report.spilling, [], 'row content beyond the Geometry panel at ' + width + 'px');
    assert.ok(report.boxScroll <= report.boxWidth);
    assert.ok(report.boxLeft >= 0 && report.boxRight <= width && report.pageWidth <= width);
    await p.close();
  });
}

test('?embed=1: no geometry box', { skip: skip(), timeout: 120000 }, async () => {
  const p = await browser.page({ width: 600, height: 247, url: '?embed=1' });
  await p.until(`!!document.querySelector('#embedBandResult') && /MHz/.test(document.querySelector('#embedBandResult').textContent) && !/Calculating/.test(document.querySelector('#embedBandResult').textContent)`, 90000);
  assert.equal(await p.evaluate(`getComputedStyle(document.querySelector('#geomSum')).display`), 'none');
  await p.close();
});
