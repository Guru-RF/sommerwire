// Real Chromium checks for the read-only presentation and cross-origin iframe permissions.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { launch, skip } = require('./chromium');
require('../engine');
require('../share');

const options = { skip: skip(), timeout: 120000 };
const result = "document.querySelector('#embedBandResult')";
const expand = "document.querySelector('#embedExpand')";
const bandButton = f => `document.querySelector('#bandRes [data-band="${f}"]')`;
const ready = f => `${result}?.textContent.startsWith('${f} MHz · SWR ')`;
const sharedModel = bands => ({
  name: 'Shared dipole', freq: 14.15, bands,
  wires: [{ x1: 0, y1: '-R/4', z1: 0, x2: 0, y2: 'R/4', z2: 0, r: 1, seg: -1 }],
  sources: [{ pos: 'w1c', phase: 0, mag: 1 }]
});

let browser;
test.before(async () => { if (!skip()) browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });

test('default embed at 247px and 720px wraps only when needed and matches the normal Bands results', options, async () => {
  const normal = await browser.page({ width: 720, height: 600 });
  const expected = {};
  try {
    await normal.until(`/SWR/.test(${bandButton(7.1)}?.textContent) && !${expand}.getClientRects().length`);
    assert.equal(await normal.evaluate(`getComputedStyle(document.querySelector('nav.tabs')).display`), 'flex');
    assert.equal(await normal.evaluate(`${result}.getClientRects().length`), 0);
    for (const f of [3.6, 7.1]) {
      expected[f] = await normal.evaluate(`[${bandButton(f)}.innerHTML, getComputedStyle(${bandButton(f)}.querySelector('span')).color]`);
    }
  } finally { await normal.close(); }

  for (const width of [247, 720]) {
    const p = await browser.page({ width, height: 280, url: '?embed=1' });
    try {
      await p.until(ready(3.6));
      const layout = await p.evaluate(`(() => {
        const r = ${result}, rect = r.getBoundingClientRect(), canvas = document.querySelector('#view3d').getBoundingClientRect();
        const control = ${expand}.getBoundingClientRect(), grid = document.querySelector('#bandRes .bandgrid');
        return { overflow: document.documentElement.scrollWidth > innerWidth || r.scrollWidth > r.clientWidth,
          pageHeight: document.documentElement.scrollHeight, pickerWrap: getComputedStyle(grid).flexWrap,
          pickers: grid.children.length, canvasHeight: canvas.height, canvasBottom: canvas.bottom, canvasTop: canvas.top,
          resultHeight: rect.height, resultBottom: rect.bottom, controlRight: control.right, controlTop: control.top,
          color: getComputedStyle(r).borderTopColor,
          viewMode: document.querySelector('[data-mode="rotate"]').getAttribute('aria-pressed'),
          spin: document.querySelector('#edSpin').checked, tabs: getComputedStyle(document.querySelector('nav.tabs')).display };
      })()`);
      assert.equal(layout.overflow, false);
      assert.equal(layout.pageHeight, 280);
      assert.equal(layout.pickerWrap, 'nowrap');
      assert.equal(layout.pickers, 8);
      assert.ok(layout.canvasHeight > 150 && layout.canvasTop >= layout.resultBottom && layout.canvasBottom <= 280);
      assert.equal(layout.resultHeight > 30, width === 247);
      assert.ok(layout.controlRight > width - 10 && layout.controlRight <= width && layout.controlTop < 8);
      assert.equal(layout.color, 'rgb(236, 195, 74)');
      assert.equal(layout.viewMode, 'true');
      assert.equal(layout.spin, true);
      assert.equal(layout.tabs, 'none');
      assert.deepEqual(await p.evaluate(`[${result}.innerHTML, getComputedStyle(${result}.querySelector('span')).color]`), expected[3.6]);
      if (width === 720) {
        const canvas = "document.querySelector('#view3d').toDataURL()";
        const before = await p.evaluate(canvas);
        await p.until(`${canvas} !== ${JSON.stringify(before)}`, 12000);
      }
      await p.evaluate(`${bandButton(7.1)}.focus()`);
      await p.key('Enter', 'Enter', 13);
      await p.until(ready(7.1));
      assert.deepEqual(await p.evaluate(`[${result}.innerHTML, getComputedStyle(${result}.querySelector('span')).color]`), expected[7.1]);
      assert.equal(await p.evaluate(`document.activeElement === ${bandButton(7.1)} && ${bandButton(7.1)}.getAttribute('aria-pressed')`), 'true');
    } finally { await p.close(); }
  }
});

test('shared embed with no band list shows its own frequency and respects reduced motion', options, async () => {
  const hash = await SWShare.encode({ model: sharedModel([]), calcFreq: 14.2, view: {} });
  const p = await browser.page({ width: 247, height: 280 });
  try {
    await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    const url = await p.evaluate(`new URL('?embed=1${hash}', location.href).href`);
    await p.send('Page.navigate', { url });
    await p.until(ready(14.2));
    assert.deepEqual(await p.evaluate(`[...document.querySelectorAll('#bandRes [data-band]')].map(b => b.dataset.band)`), ['14.2']);
    assert.equal(await p.evaluate(`document.querySelector('#mName').value`), 'Shared dipole');
    assert.equal(await p.evaluate(`document.querySelector('#edSpin').checked`), false);
    assert.equal(await p.evaluate(`matchMedia('(prefers-reduced-motion: reduce)').matches`), true);
    assert.equal(await p.evaluate(`(async () => {
      const canvas = document.querySelector('#view3d'), before = canvas.toDataURL();
      await new Promise(resolve => setTimeout(resolve, 150));
      return canvas.toDataURL() === before;
    })()`), true);
  } finally { await p.close(); }
});

test('cross-origin iframes expand with permission and open the same model and band without permission', options, async () => {
  const hash = await SWShare.encode({ model: sharedModel([14.15, 21.225]), calcFreq: 14.15, view: {} });
  const p = await browser.page({ width: 1024, height: 720 });
  const embedUrl = await p.evaluate(`new URL('?embed=1${hash}', location.href).href`);
  const host = http.createServer((req, res) => {
    const permission = req.url === '/allowed' ? 'allowfullscreen' : '';
    res.setHeader('Content-Type', 'text/html');
    res.end(`<!doctype html><iframe title="Sommerwire" src="${embedUrl}" ${permission}
      style="display:block;width:247px;aspect-ratio:1/1;min-height:280px;border:0"></iframe>`);
  });
  await new Promise(resolve => host.listen(0, '127.0.0.1', resolve));
  try {
    for (const allowed of [true, false]) {
      await p.send('Page.navigate', { url: `http://127.0.0.1:${host.address().port}/${allowed ? 'allowed' : 'denied'}` });
      await p.until(`document.querySelector('iframe')?.contentWindow && document.querySelector('iframe').contentDocument === null`);
      const { frameTree } = await p.send('Page.getFrameTree');
      const { frame } = frameTree.childFrames[0];
      const { executionContextId } = await p.send('Page.createIsolatedWorld', { frameId: frame.id });
      const inFrame = async expression => {
        const reply = await p.send('Runtime.evaluate', { expression, contextId: executionContextId, returnByValue: true });
        if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception.description);
        return reply.result.value;
      };
      const untilInFrame = async expression => {
        const timeout = Date.now() + 30000;
        while (!await inFrame(expression)) {
          assert.ok(Date.now() < timeout, expression);
          await new Promise(resolve => setTimeout(resolve, 100));
        }
      };
      await untilInFrame(ready(14.15));
      assert.equal(await inFrame('document.fullscreenEnabled'), allowed);
      await inFrame(`${bandButton(21.225)}.click()`);
      await untilInFrame(ready(21.225));
      await inFrame(`${expand}.focus()`);
      await p.key('Enter', 'Enter', 13);
      if (allowed) {
        await p.until(`document.fullscreenElement === document.querySelector('iframe')`);
        await untilInFrame(`${expand}.textContent === 'Exit fullscreen'`);
        assert.equal(await inFrame(`${result}.textContent.startsWith('21.225 MHz · SWR ')`), true);
        assert.ok(await inFrame(`document.querySelector('#view3d').getBoundingClientRect().width > 247`));
        await p.key('Enter', 'Enter', 13);
        await untilInFrame(`${expand}.textContent === 'Expand'`);
        assert.equal(await p.evaluate('document.fullscreenElement'), null);
        await p.key('Enter', 'Enter', 13);
        await untilInFrame(`${expand}.textContent === 'Exit fullscreen'`);
        await p.key('Escape', 'Escape', 27);
        await untilInFrame(`${expand}.textContent === 'Expand'`);
        assert.equal(await p.evaluate('document.fullscreenElement'), null);
        await p.key('Enter', 'Enter', 13);
        await untilInFrame(`${expand}.textContent === 'Exit fullscreen'`);
        await inFrame('document.exitFullscreen()');
        await untilInFrame(`${expand}.textContent === 'Expand'`);
      } else {
        const href = await inFrame(`${expand}.href`), url = new URL(href);
        assert.equal(url.hash, hash);
        assert.equal(url.searchParams.get('embed'), '1');
        assert.equal(url.searchParams.get('band'), '21.225');
        assert.equal(await p.evaluate('document.fullscreenElement'), null);
        const { targetInfos } = await p.send('Target.getTargets');
        assert.ok(targetInfos.some(target => target.type === 'page' && target.url === href), 'opened a real fallback tab');
        const fallback = await browser.page({ width: 720, height: 480, url: url.search + url.hash });
        try {
          await fallback.until(ready(21.225));
          assert.equal(await fallback.evaluate(`document.querySelector('#mName').value`), 'Shared dipole');
        } finally { await fallback.close(); }
      }
    }
  } finally {
    await p.close();
    host.close();
  }
});
