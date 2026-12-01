// The Bands strip stays on screen while either editor is scrolled, so a wire can be changed with its band results in
// view; checked in a real headless Chromium (desktop, two phones, a short window, the ?embed=1 presentation).
// Run from the repository root:  node --test tests/   (skips without Chromium; see tests/chromium.js)
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { launch, skip } = require('./chromium.js');

let browser;
test.before(async () => { if (!skip()) browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });

// every band in (the bands arrive one by one; aria-busy marks the strip while some are still on their way)
const READY = `(() => { const b = document.querySelector('#bandRes'); return !!b && !b.hidden && !!b.querySelector('[data-band]') && !/Not calculated/.test(b.textContent) && /SWR/.test(b.textContent) && !b.querySelector('[aria-busy="true"]'); })()`;
async function open(o, tab) {
  const p = await browser.page(o);
  await p.until(READY, 90000);
  if (tab) await p.evaluate(`document.querySelector('.tab[data-tab="${tab}"]').click()`);
  return p;
}
// where the strip is, whether its first and selected buttons are really on top at their centre (not covered), and the tabs
const MEASURE = `(() => {
  const b = document.querySelector('#bandRes'), r = b.getBoundingClientRect(), n = document.querySelector('nav.tabs').getBoundingClientRect();
  const onTop = el => { if (!el) return false; const q = el.getBoundingClientRect(); const x = Math.min(Math.max(q.left + Math.min(q.width / 2, 40), 1), innerWidth - 1), y = (q.top + q.bottom) / 2;
    if (y < 0 || y > innerHeight || x < 0 || x > innerWidth) return false; const hit = document.elementFromPoint(x, y); return !!hit && el.contains(hit); };
  return { y: scrollY, top: r.top, bottom: r.bottom, h: r.height, vh: innerHeight, vw: innerWidth, sw: document.documentElement.scrollWidth,
    position: getComputedStyle(b).position,
    first: onTop(b.querySelector('[data-band]')), on: onTop(b.querySelector('[data-band].on')), navTop: n.top, navBottom: n.bottom,
    navOnTop: (() => { const h = document.elementFromPoint(n.left + 20, (n.top + n.bottom) / 2); return !!h && !!h.closest('nav.tabs'); })() };
})()`;
const GEO = `(() => { const g = document.querySelector('[data-panel="geometry"]').getBoundingClientRect(); return { top: g.top + scrollY, bottom: g.bottom + scrollY }; })()`;
const scrollTo = (p, y) => p.evaluate(`(window.scrollTo(0, ${y}), new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))`);

function checkPinned(m, label, phone) {
  const at = label + ' at scrollY ' + m.y + ': ' + JSON.stringify(m);
  const expectedTop = phone ? m.navBottom : 10;
  assert.ok(Math.abs(m.top - expectedTop) <= 1 && m.bottom <= m.vh, 'the Bands strip stays at its pinned offset: ' + at);
  assert.ok(m.first && m.on, 'the first and the selected band button are visible and on top: ' + at);
  assert.ok(m.h <= m.vh * (phone ? 0.36 : 0.45), 'the pinned strip leaves most of the window to the editor: ' + at);
  assert.ok(m.sw <= m.vw, 'no sideways page scroll: ' + at);
  if (phone) {
    assert.ok(m.navOnTop && Math.abs(m.navTop) <= 1, 'the pinned tab bar stays above the strip, uncovered: ' + at);
  }
}

async function scrollCheck(p, label, phone) {
  const g = await p.evaluate(GEO), vh = await p.evaluate('innerHeight');
  const end = await p.evaluate('document.documentElement.scrollHeight - innerHeight');
  const ys = [g.top + 100, (g.top + g.bottom) / 2, g.bottom - vh * 0.6, end].map(Math.round);
  for (const y of ys) {
    await scrollTo(p, y);
    const m = await p.evaluate(MEASURE);
    assert.ok(m.y > 300, 'the page really scrolled: ' + JSON.stringify(m));
    checkPinned(m, label, phone);
  }
}

// change a coordinate of the last wire with the keyboard deep in the table; the pinned strip clears and fills again
async function editCheck(p, label) {
  await p.evaluate(`(() => { const ins = document.querySelectorAll('#wireTbl input[data-c="z2"]'); const el = ins[ins.length - 1];
    el.scrollIntoView({ block: 'center' }); return true; })()`);
  const before = await p.evaluate(`document.querySelector('#bandRes .bandgrid').textContent`);
  await p.evaluate(`(() => { const ins = document.querySelectorAll('#wireTbl input[data-c="z2"]'); const el = ins[ins.length - 1]; el.focus(); el.select(); return el.value; })()`);
  const old = await p.evaluate(`document.activeElement.value`);
  await p.type(String(Math.round((parseFloat(old) || 10) + 1.5)));
  await p.key('Tab', 'Tab', 9);
  await p.until(`document.querySelector('#bandRes .bandgrid').textContent !== ${JSON.stringify(before)}`, 30000);
  await p.until(READY, 90000);
  const after = await p.evaluate(`document.querySelector('#bandRes .bandgrid').textContent`);
  assert.notEqual(after, before, label + ': the band results were recalculated');
  const m = await p.evaluate(MEASURE);
  assert.ok(m.y > 300 && m.top >= 0 && m.bottom <= m.vh && m.first, label + ': the updated strip is still in view: ' + JSON.stringify(m));
  // the field that has keyboard focus is not hidden under the strip (or the tab bar)
  const f = await p.evaluate(`(() => { const r = document.activeElement.getBoundingClientRect(); return { tag: document.activeElement.tagName, top: r.top, bottom: r.bottom }; })()`);
  assert.equal(f.tag, 'INPUT');
  assert.ok(f.top >= m.bottom - 0.5 && f.bottom <= m.vh, label + ': the focused field is not covered: ' + JSON.stringify({ f, m }));
}

async function editorEditCheck(p, label, phone) {
  for (const selector of ['#edFit', '#edPlane', '#view3d', '[data-vp="side"]']) {
    const control = await p.evaluate(`(() => {
      const el = document.querySelector('${selector}');
      el.scrollIntoView({ block: 'start' });
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 80)));
    })()`);
    assert.ok(control, label + ': can reach ' + selector);
  }
  // Select an actual wire end on the canvas and edit it through the inspector.
  const point = await p.evaluate(`(() => {
    const canvas = document.querySelector('#view3d');
    const spin = document.querySelector('#edSpin');
    if (spin.checked) spin.click();
    canvas.scrollIntoView({ block: 'center' });
    const r = canvas.getBoundingClientRect(), ctx = canvas.getContext('2d');
    const ends = [], strokeRect = ctx.strokeRect;
    ctx.strokeRect = function(x, y, w, h) {
      // The editor draws a 7 px square around each wire end.
      if (w === 7 && h === 7) ends.push({ x: r.left + x + w / 2, y: r.top + y + h / 2 });
      return strokeRect.call(this, x, y, w, h);
    };
    try { document.querySelector('[data-vp="front"]').click(); }
    finally { delete ctx.strokeRect; }
    return ends.find(({ x, y }) => document.elementFromPoint(x, y) === canvas);
  })()`);
  assert.ok(point, label + ': a wire end is reachable on the canvas');
  for (const type of ['mousePressed', 'mouseReleased']) {
    await p.send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
  }
  await p.until(`!!document.querySelector('#insE2')`);
  const before = await p.evaluate(`document.querySelector('#bandRes .bandgrid').textContent`);
  const old = await p.evaluate(`(() => {
    const el = document.querySelector('#insE2');
    el.scrollIntoView({ block: 'center' });
    el.focus(); el.select();
    return el.value;
  })()`);
  await p.type(String(Number(old) + 1.5));
  await p.key('Tab', 'Tab', 9);
  await p.until(`(${READY}) && document.querySelector('#bandRes .bandgrid').textContent !== ${JSON.stringify(before)}`, 90000);
  const m = await p.evaluate(MEASURE);
  checkPinned(m, label + ' after the inspector edit', phone);
  const focus = await p.evaluate(`(() => {
    const el = document.activeElement, r = el.getBoundingClientRect();
    return { action: el.dataset.ia, top: r.top, bottom: r.bottom };
  })()`);
  assert.equal(focus.action, 'selwire');
  assert.ok(focus.top >= m.bottom && focus.bottom <= m.vh, label + ': the next inspector control is visible after Tab');
}

const VIEWPORTS = [
  { name: 'desktop 1280×800', width: 1280, height: 800, phone: false },
  { name: 'desktop short 1024×560', width: 1024, height: 560, phone: false },
  { name: 'phone 390×844', width: 390, height: 844, phone: true, mobile: true },
  { name: 'phone 320×568', width: 320, height: 568, phone: true, mobile: true },
];
for (const v of VIEWPORTS) {
  test('Bands stays pinned on a fresh load in the default 3D editor: ' + v.name, { skip: skip(), timeout: 240000 }, async () => {
    const p = await open({ ...v, fresh: true });
    try {
      const range = await p.evaluate(`(() => {
        const selected = document.querySelector('.tab[aria-selected="true"]').dataset.tab;
        const canvas = document.querySelector('#view3d').getBoundingClientRect();
        return { selected, canvasTop: canvas.top + scrollY, canvasHeight: canvas.height,
          end: document.documentElement.scrollHeight - innerHeight };
      })()`);
      assert.equal(range.selected, 'view');
      assert.ok(range.canvasHeight > 0);
      const start = Math.min(range.canvasTop, range.end - 100);
      const offsets = [start, (start + range.end) / 2, range.end].map(Math.round);
      const samples = [];
      for (const y of offsets) {
        await scrollTo(p, y);
        samples.push(await p.evaluate(MEASURE));
      }
      assert.deepEqual(samples.map(m => m.y), offsets);
      assert.ok(offsets[0] > 300 && new Set(offsets).size === 3);
      for (const m of samples) checkPinned(m, v.name + ' ' + JSON.stringify(samples.map(s => [s.y, s.top, s.position])), v.phone);
      await editorEditCheck(p, v.name, v.phone);
    } finally { await p.close(); }
  });
}

for (const v of VIEWPORTS) {
  test('Bands stays in view while the geometry editor scrolls, and follows an edit: ' + v.name, { skip: skip(), timeout: 240000 }, async () => {
    const p = await open(v, 'geometry');
    try {
      await scrollCheck(p, v.name, v.phone);
      await editCheck(p, v.name);
      await scrollCheck(p, v.name + ' after the edit', v.phone);
    } finally { await p.close(); }
  });
}

test('Enter on a band keeps keyboard focus on that band and selects it', { skip: skip(), timeout: 240000 }, async () => {
  for (const [v, tab] of [[VIEWPORTS[0], 'geometry'], [VIEWPORTS[3], 'view']]) {
    const p = await open(v, tab);
    try {
      await scrollTo(p, 'document.documentElement.scrollHeight');
      const f = await p.evaluate(`(() => { const bs = [...document.querySelectorAll('#bandRes [data-band]')]; const t = bs.find(b => !b.classList.contains('on')); t.focus(); return t.dataset.band; })()`);
      await p.key('Enter', 'Enter', 13);
      await p.until(`document.querySelector('#bandRes [data-band="${f}"]').getAttribute('aria-pressed') === 'true'`);
      const a = await p.evaluate(`(() => { const a = document.activeElement; return { band: a && a.dataset ? a.dataset.band : null, freq: document.querySelector('#cFreq').value }; })()`);
      assert.equal(a.band, f, v.name + ': focus stays on the chosen band');
      assert.equal(+a.freq, +f, v.name + ': the calculation frequency is the chosen band');
      await p.until(READY, 90000);
      const m = await p.evaluate(MEASURE);
      assert.ok(m.top >= 0 && m.bottom <= m.vh && m.on, v.name + ': still pinned and the new choice is visible: ' + JSON.stringify(m));
    } finally { await p.close(); }
  }
});

test('switching tabs on a scrolled phone reveals the start of both editors', { skip: skip(), timeout: 240000 }, async () => {
  const p = await open(VIEWPORTS[3], 'view');
  try {
    for (const tab of ['geometry', 'view', 'calc']) {
      await scrollTo(p, 'document.documentElement.scrollHeight');
      await p.evaluate(`document.querySelector('.tab[data-tab="${tab}"]').click()`);
      const m = await p.evaluate(`(() => {
        const panel = document.querySelector('[data-panel="${tab}"]'), tabs = document.querySelector('nav.tabs');
        const bands = document.querySelector('#bandRes');
        return { top: panel.getBoundingClientRect().top, navBottom: tabs.getBoundingClientRect().bottom,
          bandsBottom: bands.getBoundingClientRect().bottom, height: innerHeight, selected: !panel.hidden };
      })()`);
      assert.ok(m.selected && m.top >= Math.max(m.navBottom, m.bandsBottom) && m.top < m.height / 2, tab + ': ' + JSON.stringify(m));
    }
  } finally { await p.close(); }
});

test('other tabs keep the strip in its place in the page', { skip: skip(), timeout: 240000 }, async () => {
  const p = await open(VIEWPORTS[0], 'geometry');
  try {
    for (const t of ['calc', 'pattern', 'sweep', 'opt', 'help']) {
      await p.evaluate(`document.querySelector('.tab[data-tab="${t}"]').click()`);
      assert.notEqual(await p.evaluate(`getComputedStyle(document.querySelector('#bandRes')).position`), 'sticky', t);
    }
    await p.evaluate(`document.querySelector('.tab[data-tab="geometry"]').click()`);
    assert.equal(await p.evaluate(`getComputedStyle(document.querySelector('#bandRes')).position`), 'sticky');
  } finally { await p.close(); }
});

test('the ?embed=1 presentation at 247 px has a header above one row of pickers with no pinned overlay or page scroll', { skip: skip(), timeout: 240000 }, async () => {
  const p = await browser.page({ width: 247, height: 280, url: '?embed=1' });
  try {
    await p.until(`!!document.querySelector('#bandRes [data-band]') && !!document.querySelector('#viewBox canvas, #viewBox svg, .view3d')`, 90000);
    const m = await p.evaluate(`(() => { const b = document.querySelector('#bandRes'), r = b.getBoundingClientRect(), cs = getComputedStyle(b), g = getComputedStyle(b.querySelector('.bandgrid'));
      const v = document.querySelector('[data-panel="view"]').getBoundingClientRect(), header = document.querySelector('#embedHeader').getBoundingClientRect();
      return { pos: cs.position, bg: cs.backgroundColor, shadow: cs.boxShadow, top: r.top, h: r.height, grid: g.display, wrap: g.flexWrap, sh: document.documentElement.scrollHeight, ih: innerHeight, sw: document.documentElement.scrollWidth, iw: innerWidth, viewTop: v.top, viewBottom: v.bottom,
        headerTop: header.top, headerBottom: header.bottom,
        geoShown: getComputedStyle(document.querySelector('[data-panel="geometry"]')).display, navShown: getComputedStyle(document.querySelector('nav.tabs')).display }; })()`);
    const at = JSON.stringify(m);
    assert.equal(m.pos, 'static', at);
    assert.equal(m.shadow, 'none', at);
    assert.equal(m.bg, 'rgba(0, 0, 0, 0)', at);
    assert.equal(m.grid, 'flex', at); assert.equal(m.wrap, 'nowrap', at);
    assert.ok(Math.abs(m.headerTop - 4) < 1 && m.headerBottom <= m.top, 'pickers directly below the header: ' + at);
    assert.ok(m.h < 50, at);
    assert.ok(m.sh <= m.ih && m.sw <= m.iw, 'the frame does not scroll: ' + at);
    assert.ok(m.viewTop >= m.top + m.h && m.viewBottom <= m.ih + 0.5, 'the 3D view fills the rest: ' + at);
    assert.equal(m.geoShown, 'none'); assert.equal(m.navShown, 'none');
  } finally { await p.close(); }
});

test('docs: Help describes the pinned Bands row and What changed has a dated entry', () => {
  const help = require('fs').readFileSync(require('path').join(__dirname, '..', 'help.html'), 'utf8');
  const geo = help.slice(help.indexOf('<h3 id="h-geometry">'), help.indexOf('<h3 id="h-editor">'));
  assert.match(geo, /<b>Bands<\/b> row of a multiband model stays pinned.*tables or the 3D editor/);
  const editor = help.slice(help.indexOf('<h3 id="h-editor">'));
  assert.match(editor, /<b>Bands<\/b> stays pinned while you scroll through the 3D editor and its wire inspector/);
  const changes = help.slice(help.indexOf('<h2 id="h-changes">'));
  assert.match(changes, /<h3>\d{4}-\d{2}-\d{2} · Bands stay in view while editing geometry<\/h3>/);
});
