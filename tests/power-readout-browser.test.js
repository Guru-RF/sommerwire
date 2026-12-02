// The power box in a real headless Chromium: directly under the geometry box on the desktop and a phone (no sideways
// scroll), the figures of the TermiLoop share link, a two-source model, dimmed with the readout after an edit and
// redrawn by the next calculation, the readout strip untouched, and absent from ?embed=1.
// Run from the repository root:  node --test tests/   (skips without Chromium; see tests/chromium.js)
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('path');
const { launch, skip } = require('./chromium.js');
require(path.join(__dirname, '..', 'engine.js'));
require(path.join(__dirname, '..', 'share.js'));
const { SWShare } = globalThis;

let browser;
test.before(async () => { if (!skip()) browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });

const w = (x1, y1, z1, x2, y2, z2, seg = '-1') => ({ x1: String(x1), y1: String(y1), z1: String(z1), x2: String(x2), y2: String(y2), z2: String(z2), r: '1', seg: String(seg) });
const PAIR = { name: 'Two phased dipoles', freq: 14.175, wires: [w(0, -5.05, 0, 0, 5.05, 0, 40), w(2.6, -5.05, 0, 2.6, 5.05, 0, 40)],
  sources: [{ pos: 'w1c', phase: 0, mag: 1 }, { pos: 'w2c', phase: 135, mag: 1 }], loads: [], tls: [], ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 0, z0: 50 };
const link = (model, f) => SWShare.encode({ model, calcFreq: f, view: {} });
const TERMILOOP = fs.readFileSync(path.join(__dirname, 'fixtures', 'termiloop-12m.share'), 'utf8').trim().replace(/^[^#]*/, '');

// the box's rows as one line of text (textContent alone runs the rows together)
const TEXT = `[...document.querySelector('#powerSum').children].map(c => c.textContent).join(' ').replace(/\\s+/g, ' ').trim()`;
const READY = `/%|Not passive/.test(document.querySelector('#powerSum').textContent)`;
const BOX = `(() => { const g = document.querySelector('#geomSum').getBoundingClientRect(), el = document.querySelector('#powerSum'), b = el.getBoundingClientRect(), ro = document.querySelector('.readout');
  return { geomBottom: Math.round(g.bottom), geomLeft: Math.round(g.left), geomW: Math.round(g.width), top: Math.round(b.top), left: Math.round(b.left), w: Math.round(b.width), h: Math.round(b.height),
    sw: document.documentElement.scrollWidth, vw: innerWidth, psw: el.scrollWidth, pcw: el.clientWidth, prev: el.previousElementSibling.id, next: el.nextElementSibling.id,
    after: el.nextElementSibling.nextElementSibling.id, sysHidden: el.nextElementSibling.hidden, tiles: [...ro.querySelectorAll('.ro')].filter(t => !t.hidden).length, inStrip: !!ro.querySelector('#powerSum'), text: ${TEXT}, stale: el.classList.contains('stale'), title: el.title }; })()`;

test('desktop: the box is directly under the geometry box, full width, on the default start; the strip keeps its 14 tiles', { skip: skip(), timeout: 180000 }, async () => {
  const p = await browser.page({ width: 1440, height: 900 });
  await p.until(READY, 90000);
  const b = await p.evaluate(BOX);
  // the radio side's box follows it, empty and hidden for a model without one (the radio-end tile too)
  assert.equal(b.prev, 'geomSum'); assert.deepEqual([b.next, b.sysHidden, b.after], ['systemSum', true, 'embedHeader']);
  assert.ok(b.top >= b.geomBottom && b.top - b.geomBottom <= 16, JSON.stringify(b));
  assert.equal(b.left, b.geomLeft); assert.equal(b.w, b.geomW);
  assert.match(b.text, /^Power · share of the power the sources accept Radiated to the sky \d+\.\d\d? % \(−\d+\.\d\d dB\)/);
  assert.match(b.text, /Ground and unresolved \d+\.\d\d? % \(by difference\)/);
  assert.equal(b.tiles, 14); assert.equal(b.inStrip, false);
  assert.ok(b.sw <= b.vw && b.psw <= b.pcw, 'no overflow');
  assert.ok(b.h < 90, 'compact: ' + b.h + ' px');
  assert.equal(b.stale, false);
  await p.close();
});

test('TermiLoop share link: the resistor, the copper and the sky are named; ground only by difference; dims after an edit', { skip: skip(), timeout: 180000 }, async () => {
  const p = await browser.page({ width: 1280, height: 900, url: TERMILOOP });
  await p.until(`${READY} && /Load w5c/.test(${TEXT})`, 90000);
  let b = await p.evaluate(BOX);
  assert.match(b.text, /Radiated to the sky 45\.1 % \(−3\.46 dB\) · Load w5c 28\.7 % · Wire 0\.81 % · Ground and unresolved 25\.3 % \(by difference\)/);
  assert.match(b.text, /Feed transformer: ideal in this model, its loss is not included\./);
  assert.equal(b.stale, false); assert.equal(b.title, '');
  // an edit: the figures stay and are dimmed with the readout until the next calculation
  await p.evaluate(`(() => { document.querySelector('#autoCalc').checked = false; const c = document.querySelector('#w1z2'); c.value = '10'; c.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await p.until(`document.querySelector('#powerSum').classList.contains('stale')`, 10000);
  b = await p.evaluate(BOX);
  assert.match(b.text, /Load w5c 28\.7 %/); assert.match(b.title, /last calculation/);
  assert.equal(await p.evaluate(`document.querySelector('.readout').classList.contains('stale')`), true);
  await p.evaluate(`document.querySelector('#calcBtn').click() || true`);
  await p.until(`!document.querySelector('#powerSum').classList.contains('stale') && !/Load w5c 28\\.7 %/.test(${TEXT}) && /Load w5c/.test(${TEXT})`, 90000);
  b = await p.evaluate(BOX);
  assert.match(b.text, /Load w5c \d+\.\d %/); assert.equal(b.stale, false);
  await p.close();
});

test('two sources: both are listed with their sign, and the note says the second one takes power', { skip: skip(), timeout: 180000 }, async () => {
  const p = await browser.page({ width: 1280, height: 900, url: await link(PAIR, 14.175) });
  await p.until(`${READY} && /Sources/.test(${TEXT})`, 90000);
  const b = await p.evaluate(BOX);
  assert.match(b.text, /Radiated 100\.0 % \(−0\.00 dB\) · Unresolved 0\.04 % \(numerical\)/);
  assert.match(b.text, /Sources w1c 100\.6 % · w2c −0\.64 % \(takes power\)/);
  assert.match(b.text, /Source w2c takes power out of the system instead of supplying it\./);
  await p.close();
});

test('phone: under the geometry box, inside the page width, no sideways scroll', { skip: skip(), timeout: 180000 }, async () => {
  for (const url of ['', TERMILOOP, await link(PAIR, 14.175)]) {
    const p = await browser.page({ width: 360, height: 780, mobile: true, url });
    await p.until(READY, 90000);
    const b = await p.evaluate(BOX);
    assert.equal(b.prev, 'geomSum');
    assert.ok(b.top >= b.geomBottom && b.top - b.geomBottom <= 16, JSON.stringify(b));
    assert.ok(b.sw <= b.vw, 'page ' + b.sw + ' > ' + b.vw);
    assert.ok(b.psw <= b.pcw, 'box ' + b.psw + ' > ' + b.pcw);
    assert.ok(b.left >= 0 && b.left + b.w <= b.vw);
    assert.equal(b.tiles, 14);
    await p.close();
  }
});

test('?embed=1: no power box', { skip: skip(), timeout: 120000 }, async () => {
  const p = await browser.page({ width: 600, height: 247, url: '?embed=1' });
  await p.until(`!!document.querySelector('#embedBandResult') && /MHz/.test(document.querySelector('#embedBandResult').textContent) && !/Calculating/.test(document.querySelector('#embedBandResult').textContent)`, 90000);
  assert.equal(await p.evaluate(`getComputedStyle(document.querySelector('#powerSum')).display`), 'none');
  assert.equal(await p.evaluate(`getComputedStyle(document.querySelector('#geomSum')).display`), 'none');
  await p.close();
});
