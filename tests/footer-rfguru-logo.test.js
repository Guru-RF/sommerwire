// The footer: the credits block first, left-aligned; below it the bottom row with the official RF.Guru logo as a link
// to https://rf.guru beside the unchanged Sommerwire wordmark, and the footer navigation without a separate RF.Guru
// apps link. Static checks plus a real headless Chromium (desktop, phone, ?embed=1). Run:  node --test tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { launch, skip } = require('./chromium.js');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const html = read('index.html'), help = read('help.html'), readme = read('README.md');
const section = (a, b, src = html) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return src.slice(i, j + b.length); };
const footer = section('<footer>', '</footer>'), header = section('<header class="top">', '</header>');
const LOGO = 'brand/rfguru-logo-gold.svg';

test('the logo file is the official RF.Guru SVG, vendored unchanged and inert', () => {
  const svg = read(LOGO);
  // LOGO-GOLD-BLACK3.svg?v=1742842470 from shop.rf.guru, the first image (alt "RF.Guru Logo") on https://rf.guru
  assert.equal(crypto.createHash('sha256').update(svg).digest('hex'), '7fe75e0bc911e3b7e61de8100e0efd3559f3d98148407e772f83fcf872808205');
  assert.match(svg, /<svg width="500" height="500" viewBox="0 0 500 500"/);
  assert.doesNotMatch(svg, /<script|<foreignObject|<image|<use|\bon[a-z]+=|href=|url\(|@import|<style/i);
  assert.equal((svg.match(/<path\b/g) || []).length, 1);
  assert.match(svg, /fill="#e9b61d"/);
  assert.notEqual(svg, read('brand/icon-rfguru.svg'), 'not the Sommerwire mark');
});

test('footer markup: credits before the bottom row, logo link to exactly https://rf.guru, no RF.Guru apps item', () => {
  assert.ok(footer.indexOf('<div class="footer-credits">') < footer.indexOf('<div class="footer-top">'), 'credits first');
  const brand = section('<div class="footer-brand">', '</p>\n        </div>', footer);
  assert.match(brand, /^<div class="footer-brand">\s*<a class="footer-logo" href="https:\/\/rf\.guru"><img src="brand\/rfguru-logo-gold\.svg" alt="RF\.Guru" width="36" height="36"><\/a>/);
  assert.doesNotMatch(footer, /icon-rfguru\.svg/);
  assert.match(brand, /<p class="footer-name">Sommer<b>wire<\/b><\/p>\s*<p>Model wire antennas over real ground\.<\/p>/);
  const nav = section('<nav class="footer-links" aria-label="Footer">', '</nav>', footer);
  assert.doesNotMatch(nav, /RF\.Guru apps|rfguru\.app/);
  assert.doesNotMatch(html, /rfguru\.app/);
  // the header keeps its own branding
  assert.match(header, /brand\/icon-rfguru\.svg|<h1>Sommer<b>wire<\/b><\/h1>/);
  assert.doesNotMatch(header, /rfguru-logo-gold/);
});

test('docs: README and a dated What changed entry describe the footer', () => {
  assert.match(readme, /\*\*App footer\*\*:[^\n]*credits[\s\S]{0,400}RF\.Guru logo/);
  const changes = help.slice(help.indexOf('<h2 id="h-changes">'));
  assert.match(changes, /<h3>\d{4}-\d{2}-\d{2} · RF\.Guru logo in the footer<\/h3>/);
});

let browser;
test.before(async () => { if (!skip()) browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });

const FOOT = `(() => {
  const f = document.querySelector('footer'), cr = f.querySelector('.footer-credits'), top = f.querySelector('.footer-top');
  const a = f.querySelector('.footer-brand a.footer-logo'), img = a && a.querySelector('img');
  const fr = f.getBoundingClientRect(), crr = cr.getBoundingClientRect(), tr = top.getBoundingClientRect();
  const ps = [...cr.children].filter(e => e.tagName === 'P' || e.tagName === 'DETAILS');
  const lefts = ps.map(e => e.getBoundingClientRect().left), aligns = ps.map(e => getComputedStyle(e).textAlign);
  // the first line of each paragraph starts at the left edge of its box
  const firstLine = ps.filter(e => e.tagName === 'P').map(e => { const r = document.createRange(); r.selectNodeContents(e); return r.getClientRects()[0].left - e.getBoundingClientRect().left; });
  const navText = [...f.querySelectorAll('.footer-links a')].map(x => x.textContent.trim());
  a && a.focus();
  return { creditsBottom: crr.bottom, topTop: tr.top, footLeft: fr.left, crLeft: crr.left, lefts, aligns, firstLine, navText,
    href: a && a.getAttribute('href'), name: img && img.alt, loaded: !!img && img.complete && img.naturalWidth > 0, iw: img && img.getBoundingClientRect().width,
    focused: document.activeElement === a, outline: a && getComputedStyle(a).outlineStyle, summaries: [...cr.querySelectorAll('summary')].map(s => s.textContent.trim()),
    sw: document.documentElement.scrollWidth, vw: innerWidth };
})()`;

for (const v of [{ name: 'desktop 1280×800', width: 1280, height: 800 }, { name: 'phone 390×844', width: 390, height: 844, mobile: true }, { name: 'phone 320×568', width: 320, height: 568, mobile: true }]) {
  test('rendered footer: ' + v.name, { skip: skip(), timeout: 120000 }, async () => {
    const p = await browser.page(v);
    try {
      await p.until(`!!document.querySelector('footer .footer-brand img') && document.readyState === 'complete'`);
      await p.until(`(() => { const i = document.querySelector('footer .footer-brand img'); return i.complete && i.naturalWidth > 0; })()`);
      const m = await p.evaluate(FOOT), at = v.name + ' ' + JSON.stringify(m);
      assert.ok(m.creditsBottom <= m.topTop, 'credits above the brand and navigation row: ' + at);
      assert.equal(m.href, 'https://rf.guru', at);
      assert.equal(m.name, 'RF.Guru', at);
      assert.ok(m.loaded && m.iw >= 30, 'the logo image renders: ' + at);
      assert.ok(m.focused, 'the logo link takes keyboard focus: ' + at);
      assert.deepEqual(m.navText, ['Help', 'What changed', 'Issues', 'Shop', 'Support', 'Buy me a coffee'], at);
      assert.ok(m.aligns.every(x => x === 'start' || x === 'left'), 'credits text left-aligned: ' + at);
      assert.ok(m.lefts.every(l => Math.abs(l - m.footLeft) < 1), 'credits start at the footer gutter: ' + at);
      assert.ok(m.firstLine.every(d => d < 1), 'credit lines start at the left edge: ' + at);
      assert.ok(m.summaries[0].startsWith('ON9PK Koen') && m.summaries[1].startsWith('ON6URE Joeri'), 'Koen first: ' + at);
      assert.ok(m.sw <= m.vw, 'no sideways scroll: ' + at);
    } finally { await p.close(); }
  });
}

test('rendered footer: the ?embed=1 presentation still shows no footer', { skip: skip(), timeout: 120000 }, async () => {
  const p = await browser.page({ width: 600, height: 247, url: '?embed=1' });
  try {
    await p.until(`!!document.querySelector('#bandRes [data-band]')`, 90000);
    const m = await p.evaluate(`({ foot: getComputedStyle(document.querySelector('footer')).display, head: getComputedStyle(document.querySelector('header.top')).display, sh: document.documentElement.scrollHeight, ih: innerHeight })`);
    assert.equal(m.foot, 'none'); assert.equal(m.head, 'none');
    assert.ok(m.sh <= m.ih, JSON.stringify(m));
  } finally { await p.close(); }
});
