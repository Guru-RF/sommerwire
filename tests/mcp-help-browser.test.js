// "Add MCP to your AI agent" in a real headless Chromium: the header link opens Help in the app at the MCP section,
// which starts with the hosted endpoint as selectable code (not a link to open), on desktop and phone, on the
// standalone Help page, and hidden in ?embed=1. Run:  node --test tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { launch, skip } = require('./chromium.js');

const options = { skip: skip(), timeout: 120000 };
const ENDPOINT = 'https://mcp.sommerwire.app/mcp';
// what a user can read and copy from the hosted block, wherever the Help document is shown
const endpointState = root => `(() => {
  const root = ${root};
  const code = root.querySelector('#mcp-hosted + pre.mcp-endpoint > code');
  const sel = getSelection(); sel.removeAllRanges();
  const range = document.createRange(); range.selectNodeContents(code); sel.addRange(range);
  const copied = sel.toString(); sel.removeAllRanges();
  const pre = code.parentElement, r = pre.getBoundingClientRect();
  return {
    text: code.textContent, copied, inLink: !!code.closest('a'),
    links: [...root.querySelectorAll('a[href]')].filter(a => /mcp\\.sommerwire\\.app/.test(a.href)).length,
    clipped: pre.scrollWidth > pre.clientWidth, onScreen: r.top >= 0 && r.bottom <= innerHeight,
    pageOverflow: document.documentElement.scrollWidth > innerWidth,
    hostedFirst: root.querySelector('#h-mcp ~ h3').id
  };
})()`;

let browser;
test.before(async () => { if (!skip()) browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });

for (const [label, viewport] of [['desktop', { width: 1280, height: 800 }], ['phone', { width: 390, height: 844, mobile: true }]]) {
  test(`${label}: the header link opens Help at the MCP section with the hosted endpoint to copy`, options, async () => {
    const p = await browser.page({ ...viewport, fresh: true });
    try {
      // the app has run its start-up (band pickers drawn), so the link's click handler is attached
      await p.until(`document.querySelector('.mcp-link')?.offsetParent !== null && !!document.querySelector('#bandRes [data-band]')`);
      assert.equal(await p.evaluate(`document.querySelector('.mcp-link').getAttribute('href')`), 'help.html#h-mcp');
      const height = await p.evaluate(`document.querySelector('.mcp-link').getBoundingClientRect().height`);
      if (viewport.mobile) assert.ok(height >= 44, 'touch-sized: ' + height);
      await p.evaluate(`document.querySelector('.mcp-link').click()`);
      await p.until(`!!document.querySelector('#helpBox #mcp-hosted')`);
      await p.until(`Math.abs(document.querySelector('#helpBox #h-mcp').getBoundingClientRect().top) < innerHeight`);
      assert.equal(await p.evaluate(`location.pathname + location.hash`), '/', 'the page stays in the app');
      assert.equal(await p.evaluate(`document.querySelector('.tab[data-tab="help"]').getAttribute('aria-selected')`), 'true');
      const s = await p.evaluate(endpointState(`document.querySelector('#helpBox')`));
      assert.equal(s.hostedFirst, 'mcp-hosted');
      assert.equal(s.text, ENDPOINT);
      assert.equal(s.copied, ENDPOINT);
      assert.equal(s.inLink, false, 'the endpoint is code, not a link');
      assert.equal(s.links, 0, 'nothing in Help navigates to the MCP endpoint');
      assert.equal(s.clipped, false, 'the endpoint fits its block');
      assert.equal(s.pageOverflow, false, 'no sideways page scroll');
      // the endpoint comes right after the short intro, so it is on screen once the section is scrolled to
      await p.evaluate(`document.querySelector('#helpBox #h-mcp').scrollIntoView({ block: 'start' })`);
      assert.equal((await p.evaluate(endpointState(`document.querySelector('#helpBox')`))).onScreen, true);
    } finally { await p.close(); }
  });
}

test('the standalone Help page shows the same endpoint at #h-mcp, also on a phone', options, async () => {
  const p = await browser.page({ width: 390, height: 844, mobile: true, url: 'help.html#h-mcp', fresh: true });
  try {
    await p.until(`document.readyState === 'complete' && !!document.querySelector('#mcp-hosted')`);
    const s = await p.evaluate(endpointState(`document.querySelector('#helpdoc')`));
    assert.equal(s.text, ENDPOINT); assert.equal(s.copied, ENDPOINT);
    assert.equal(s.inLink, false); assert.equal(s.links, 0);
    assert.equal(s.clipped, false); assert.equal(s.pageOverflow, false);
  } finally { await p.close(); }
});

test('?embed=1 hides the MCP link and keeps its band pickers', options, async () => {
  const p = await browser.page({ width: 720, height: 600, url: '?embed=1', fresh: true });
  try {
    await p.until(`!!document.querySelector('#bandRes [data-band]')`);
    assert.equal(await p.evaluate(`getComputedStyle(document.querySelector('.mcp-link')).display === 'none' || document.querySelector('.mcp-link').offsetParent === null`), true);
  } finally { await p.close(); }
});
