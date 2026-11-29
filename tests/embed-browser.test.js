// Real Chromium checks for the read-only presentation and its link to the full app.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { launch, skip } = require('./chromium');
require('../engine');
require('../efhwgen');
require('../share');

const options = { skip: skip(), timeout: 120000 };
const result = "document.querySelector('#embedBandResult')";
const appLink = "document.querySelector('#embedOpenApp')";
const bandButton = f => `document.querySelector('#bandRes [data-band="${f}"]')`;
const ready = f => `${result}?.textContent.startsWith('${f} MHz · SWR ')`;
const pickers = `[...document.querySelectorAll('#bandRes [data-band]')].map(b => Number(b.dataset.band))`;
const selectedBand = `Number(document.querySelector('#bandRes [data-band][aria-pressed="true"]').dataset.band)`;
const EIGHT_BANDS = [3.6, 7.1, 10.125, 14.175, 18.118, 21.225, 24.94, 28.5];
const EFOC17_LAYOUT_BANDS = [7.1, 10.125, 14.175, 18.118, 21.225, 24.94, 28.5];
const tuner = "document.querySelector('#swrTuner')";
const tunerOptions = `[...${tuner}.options].map(o => [o.value, o.textContent.trim()])`;
const displayProfiles = [['none', 'No tuner'], ['internal', 'Internal tuner']];
const heights = "['#embedFeedHeight', '#embedTopHeight'].map(id => document.querySelector(id).textContent)";
const readSWR = selector => `(() => {
  const el = ${selector};
  return { ratio: Number(el.textContent), color: getComputedStyle(el).color };
})()`;
const green = 'rgb(92, 194, 138)', red = 'rgb(248, 113, 113)';

let browser;
test.before(async () => { if (!skip()) browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });

test('default EFOC29 flat top has eight pickers and selects 80 m in the app and embed', options, async () => {
  for (const url of ['', '?embed=1']) {
    const p = await browser.page({ width: 720, height: 600, url, fresh: true });
    try {
      await p.until(`${bandButton(3.6)}?.getAttribute('aria-pressed') === 'true'`);
      assert.equal(await p.evaluate(`document.querySelector('#mName').value`), 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, flat top');
      assert.equal(await p.evaluate(selectedBand), 3.6);
      assert.deepEqual(await p.evaluate(pickers), EIGHT_BANDS);
      await p.until(url ? ready(3.6) : `[...document.querySelectorAll('#bandRes [data-band]')].every(b => /SWR/.test(b.textContent))`);
      for (const [f, swr] of [[10.125, '13.62'], [24.94, '14.05']]) {
        await p.evaluate(`${bandButton(f)}.click()`);
        assert.equal(await p.evaluate(selectedBand), f);
        await p.until(url ? `${result}?.textContent.startsWith('${f} MHz · SWR ${swr}')` :
          `document.querySelector('#roSWR').textContent === '${swr}'`);
      }
    } finally { await p.close(); }
  }
});

test('the full app still solves 30 and 12 m entered manually for the flat top', options, async () => {
  const p = await browser.page({ width: 720, height: 600, fresh: true });
  try {
    await p.until(`/SWR/.test(${bandButton(3.6)}?.textContent)`);
    for (const [f, swr] of [[10.125, 13.624], [24.94, 14.052]]) {
      await p.evaluate(`(() => {
        const input = document.querySelector('#cFreq');
        input.value = '${f}';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        document.querySelector('#calcBtn').click();
      })()`);
      const ratio = `Number(document.querySelector('#roSWR').textContent)`;
      await p.until(`Math.abs(${ratio} - ${swr}) < 0.02`);
      assert.deepEqual(await p.evaluate(pickers), EIGHT_BANDS);
    }
  } finally { await p.close(); }
});

test('saved EFOC29 shares retain their eight pickers and saved frequency', options, async () => {
  for (const [fixture, f] of [['eight-band-flat', 24.94], ['eight-band-sloper', 10.125], ['original-u', 3.6], ['far-end-l', 3.6]]) {
    const saved = fs.readFileSync(path.join(__dirname, 'fixtures', `efoc29-${fixture}.share`), 'utf8').trim();
    const { hash } = new URL(saved, 'https://sommerwire.rf.guru/');
    const { model } = await SWShare.decode(hash);
    for (const query of ['', '?embed=1']) {
      const p = await browser.page({ width: 720, height: 600, url: query + hash, fresh: true });
      try {
        await p.until(query ? ready(f) : `/SWR/.test(${bandButton(f)}?.textContent)`);
        assert.equal(await p.evaluate(`document.querySelector('#mName').value`), model.name);
        assert.equal(await p.evaluate(selectedBand), f);
        assert.deepEqual(await p.evaluate(pickers), EIGHT_BANDS);
      } finally { await p.close(); }
    }
  }
});

test('the original centre-stub sloper share embeds both bands with 10 m feed and top', options, async () => {
  const fixture = fs.readFileSync(path.join(__dirname, 'fixtures', 'efoc-centre-stub-sloper-original.share'), 'utf8').trim();
  const { hash } = new URL(fixture);
  const { model, view } = await SWShare.decode(hash);
  assert.deepEqual(view, {});
  const p = await browser.page({ width: 247, height: 280, url: '?embed=1' + hash, fresh: true });
  try {
    await p.until(ready(3.6));
    assert.equal(await p.evaluate(`${tuner}.getClientRects().length`), 0);
    assert.deepEqual(await p.evaluate(tunerOptions), displayProfiles);
    assert.equal(await p.evaluate(`${tuner}.value`), 'internal');
    assert.deepEqual(await p.evaluate(pickers), [3.6, 7.1]);
    assert.equal(await p.evaluate("document.querySelector('#mName').value"), model.name);
    assert.equal(await p.evaluate("document.querySelector('#edPol').value"), 'tot');
    for (const [band, swr] of [[3.6, 1.46], [7.1, 1.64]]) {
      if (band !== 3.6) await p.evaluate(`(() => {
        ${tuner}.value = 'none';
        ${bandButton(band)}.click();
      })()`);
      await p.until(ready(band));
      assert.equal(await p.evaluate(selectedBand), band);
      assert.deepEqual(await p.evaluate(readSWR(`${result}.querySelector('span')`)), { ratio: swr, color: green });
      assert.deepEqual(await p.evaluate(heights), ['10.00 m', '10.00 m']);
      assert.equal(new URL(await p.evaluate(`${appLink}.href`)).hash, hash);
    }
  } finally { await p.close(); }
});

for (const [id, fixture, label, bands, swrs] of [
  [43, 'efoc30-original.share', 'EFOC30 end-fed off-centre, 30 m, 4:1, flat top', [10.125], [1.04]],
  [44, 'efoc1712-original.share', 'EFOC1712 end-fed off-centre, 17/12 m, 4:1, flat top, 2.5 m stub', [18.118, 24.94], [1.02, 1.24]],
  [45, 'efoc1712-sloper-original.share', 'EFOC1712 end-fed off-centre, 17/12 m, 4:1, sloper, 2.62 m stub', [18.118, 24.94], [1.09, 1.18]]
]) {
  test(label + ' solves in the app and both shares embed the exact band list', options, async () => {
    const fixtureLink = fs.readFileSync(path.join(__dirname, 'fixtures', fixture), 'utf8').trim();
    const originalHash = new URL(fixtureLink).hash;
    const original = await SWShare.decode(originalHash);
    const title = 'RF.Guru ' + label, start = bands[0];
    const full = await browser.page({ width: 720, height: 600, fresh: true });
    let hash;
    try {
      const name = "document.querySelector('#mName').value";
      const freq = "document.querySelector('#cFreq').value";
      await full.until(`${name}.startsWith('RF.Guru EFOC29') && /SWR/.test(${bandButton(3.6)}?.textContent)`);
      await full.evaluate(`(() => {
        document.querySelector('#polSel').value = 'v';
        document.querySelector('#edPol').value = 'v';
        const menu = document.querySelector('#exampleSel');
        menu.value = '${id}';
        menu.dispatchEvent(new Event('change', { bubbles: true }));
        document.querySelector('#shareBtn').click();
        document.querySelector('#shareDlg').close();
        document.querySelector('#calcBtn').click();
      })()`);
      assert.equal(await full.evaluate(name), title);
      assert.equal(await full.evaluate(freq), String(start));
      assert.deepEqual(await full.evaluate(pickers), bands);
      assert.equal(await full.evaluate(selectedBand), start);
      assert.deepEqual(await full.evaluate(`['#polSel', '#edPol'].map(id => document.querySelector(id).value)`), ['v', 'v']);
      await full.until("document.querySelector('#shareLink').value.includes('#sw=')");
      hash = new URL(await full.evaluate("document.querySelector('#shareLink').value")).hash;
      const shared = await SWShare.decode(hash);
      assert.equal(shared.calcFreq, start);
      assert.deepEqual(shared.model.bands, bands);
      assert.deepEqual(shared.view, { pol: 'v' });
      for (const [i, f] of bands.entries()) {
        await full.until(`/SWR/.test(${bandButton(f)}?.textContent)`);
        assert.equal((await full.evaluate(readSWR(`${bandButton(f)}.querySelector('span')`))).ratio, swrs[i]);
        if (i) await full.evaluate(`${bandButton(f)}.click()`);
        await full.until(`${freq} === '${f}' && Number(document.querySelector('#roSWR').textContent) === ${swrs[i]}`);
        assert.equal(await full.evaluate(selectedBand), f);
        assert.deepEqual(await full.evaluate(`['#roFH', '#roTH'].map(id => document.querySelector(id).textContent)`), ['8.00 m', '8.00 m']);
        assert.equal(await full.evaluate("document.querySelector('#roG').title"), '');
      }
    } finally { await full.close(); }

    for (const [fragment, name, pol] of [[originalHash, original.model.name, 'tot'], [hash, title, 'v']]) {
      const embed = await browser.page({ width: 247, height: 280, url: '?embed=1' + fragment, fresh: true });
      try {
        await embed.until(ready(start));
        assert.equal(await embed.evaluate("document.querySelector('#mName').value"), name);
        assert.equal(await embed.evaluate("document.querySelector('#edPol').value"), pol);
        assert.deepEqual(await embed.evaluate(pickers), bands);
        assert.equal(await embed.evaluate("getComputedStyle(document.querySelector('nav.tabs')).display"), 'none');
        for (const [i, f] of bands.entries()) {
          if (i) await embed.evaluate(`${bandButton(f)}.click()`);
          await embed.until(ready(f));
          assert.equal(await embed.evaluate(selectedBand), f);
          assert.equal((await embed.evaluate(readSWR(`${result}.querySelector('span')`))).ratio, swrs[i]);
          assert.deepEqual(await embed.evaluate(heights), ['8.00 m', '8.00 m']);
          assert.equal(new URL(await embed.evaluate(`${appLink}.href`)).hash, fragment);
        }
      } finally { await embed.close(); }
    }
  });
}

test('default embed at 247px, 390px and 720px shows both heights and matches the full app’s band results', options, async () => {
  const other = 10.125, headline = "document.querySelector('#roSWR')";
  const normal = await browser.page({ width: 390, height: 700, url: '?band=' + other, fresh: true });
  const expected = {};
  try {
    await normal.until(`/SWR/.test(${bandButton(other)}?.textContent) && !${appLink}.getClientRects().length`);
    assert.equal(await normal.evaluate(`getComputedStyle(document.querySelector('nav.tabs')).display`), 'flex');
    assert.equal(await normal.evaluate(`${result}.getClientRects().length`), 0);
    assert.equal(await normal.evaluate(`document.querySelector('#embedHeader').getClientRects().length`), 0);
    assert.equal(await normal.evaluate(`document.querySelector('#cFreq').value`), '3.6');
    assert.ok(await normal.evaluate(`(() => {
      const rect = ${tuner}.getBoundingClientRect();
      return rect.width > 0 && rect.left >= 0 && rect.right <= innerWidth;
    })()`));
    assert.deepEqual(await normal.evaluate(tunerOptions), displayProfiles);
    const lowSWR = await normal.evaluate(readSWR(headline));
    assert.ok(lowSWR.ratio > 2.5 && lowSWR.ratio < 3);
    assert.equal(lowSWR.color, green);
    assert.equal(await normal.evaluate(`${tuner}.value`), 'internal');
    for (const f of [3.6, other]) {
      expected[f] = await normal.evaluate(`[${bandButton(f)}.innerHTML, getComputedStyle(${bandButton(f)}.querySelector('span')).color]`);
    }
    assert.equal(expected[3.6][1], green);
    assert.equal(expected[other][1], red);
    const readout = `document.querySelector('.readout').textContent`;
    const baseline = await normal.evaluate(readout);
    const shareHash = async () => {
      const link = "document.querySelector('#shareLink').value";
      await normal.evaluate("document.querySelector('#shareBtn').click()");
      await normal.until(`${link}.includes('#sw=')`);
      const hash = await normal.evaluate(`new URL(${link}).hash`);
      await normal.evaluate("document.querySelector('#shareDlg').close()");
      return hash;
    };
    const hash = await shareHash();
    assert.match(hash, /^#sw=/);
    for (const [mode, selected, color] of [['none', 'none', red], ['external', 'internal', green], ['internal', 'internal', green]]) {
      await normal.evaluate(`(() => {
        const select = ${tuner};
        select.value = '${mode}';
        select.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      assert.equal(await normal.evaluate(`${tuner}.value`), selected);
      assert.deepEqual(await normal.evaluate(readSWR(headline)), { ratio: lowSWR.ratio, color });
      assert.deepEqual(await normal.evaluate(readSWR(`${bandButton(3.6)}.querySelector('span')`)), { ratio: lowSWR.ratio, color });
      assert.equal(await normal.evaluate(readout), baseline);
      assert.equal(await shareHash(), hash);
    }
  } finally { await normal.close(); }

  for (const width of [247, 390, 720]) {
    const p = await browser.page({ width, height: 280, url: '?embed=1' });
    try {
      await p.until(ready(3.6));
      assert.deepEqual(await p.evaluate(heights), ['8.00 m', '8.00 m']);
      const layout = await p.evaluate(`(() => {
        const r = ${result}, rect = r.getBoundingClientRect(), canvas = document.querySelector('#view3d').getBoundingClientRect();
        const link = ${appLink}, control = link.getBoundingClientRect(), grid = document.querySelector('#bandRes .bandgrid');
        const bands = document.querySelector('#embedBandsK').getBoundingClientRect();
        const group = document.querySelector('.embedHeights'), heading = group.parentElement.getBoundingClientRect();
        const metrics = [...group.querySelectorAll('span, strong')].map(el => el.getBoundingClientRect());
        const picker = grid.getBoundingClientRect();
        return { overflow: document.documentElement.scrollWidth > innerWidth || r.scrollWidth > r.clientWidth,
          heightsFit: group.scrollWidth <= group.clientWidth && metrics.every(m =>
            m.left >= bands.right && m.right <= control.left && m.top >= heading.top && m.bottom <= picker.top),
          valuesBelowLabels: metrics[1].top - metrics[0].top > 8 && metrics[3].top - metrics[2].top > 8,
          linkHit: document.elementFromPoint(control.x + control.width / 2, control.y + control.height / 2)?.closest('a') === link,
          controlWidth: control.width, controlHeight: control.height,
          pageHeight: document.documentElement.scrollHeight, pickerWrap: getComputedStyle(grid).flexWrap,
          pickers: grid.children.length, canvasHeight: canvas.height, canvasBottom: canvas.bottom, canvasTop: canvas.top,
          resultHeight: rect.height, resultBottom: rect.bottom, controlRight: control.right, controlTop: control.top,
          controlBottom: control.bottom, pickerTop: grid.getBoundingClientRect().top,
          linkText: link.textContent.trim(), href: link.href, home: location.origin + '/',
          color: getComputedStyle(r).borderTopColor,
          viewMode: document.querySelector('[data-mode="rotate"]').getAttribute('aria-pressed'),
          spin: document.querySelector('#edSpin').checked, tabs: getComputedStyle(document.querySelector('nav.tabs')).display };
      })()`);
      assert.equal(layout.overflow, false);
      assert.equal(layout.heightsFit, true);
      assert.equal(layout.valuesBelowLabels, width === 247);
      assert.equal(layout.linkHit, true);
      assert.ok(layout.controlWidth >= 90 && layout.controlHeight >= 21);
      assert.equal(layout.pageHeight, 280);
      assert.equal(layout.pickerWrap, 'nowrap');
      assert.equal(layout.pickers, EIGHT_BANDS.length);
      assert.ok(layout.canvasHeight > (width === 247 ? 130 : 150) && layout.canvasTop >= layout.resultBottom && layout.canvasBottom <= 280,
        JSON.stringify({ width, ...layout }));
      if (width === 247) assert.ok(layout.resultHeight > 30);
      assert.ok(layout.controlRight > width - 10 && layout.controlRight <= width && layout.controlTop < 8);
      assert.ok(layout.controlBottom <= layout.pickerTop);
      assert.equal(layout.linkText, 'Sommerwire');
      assert.equal(layout.href, layout.home);
      assert.equal(layout.color, 'rgb(236, 195, 74)');
      assert.equal(layout.viewMode, 'true');
      assert.equal(layout.spin, true);
      assert.equal(layout.tabs, 'none');
      assert.equal(await p.evaluate(`${tuner}.getClientRects().length`), 0);
      assert.equal(await p.evaluate(`${tuner}.value`), 'internal');
      assert.deepEqual(await p.evaluate(`[${result}.innerHTML, getComputedStyle(${result}.querySelector('span')).color]`), expected[3.6]);
      if (width === 720) {
        const canvas = "document.querySelector('#view3d').toDataURL()";
        const before = await p.evaluate(canvas);
        await p.until(`${canvas} !== ${JSON.stringify(before)}`, 12000);
      }
      await p.evaluate(`${bandButton(other)}.focus()`);
      await p.key('Enter', 'Enter', 13);
      await p.until(ready(other));
      assert.deepEqual(await p.evaluate(heights), ['8.00 m', '8.00 m']);
      assert.deepEqual(await p.evaluate(`[${result}.innerHTML, getComputedStyle(${result}.querySelector('span')).color]`), expected[other]);
      assert.equal(await p.evaluate(`document.activeElement === ${bandButton(other)} && ${bandButton(other)}.getAttribute('aria-pressed')`), 'true');
    } finally { await p.close(); }
  }
});

for (const [id, layout, top] of [[40, 'sloper', '16.00 m'], [41, 'inverted L', '14.00 m']]) {
  test(`EFOC17 ${layout} opens at 7.1 MHz and its share keeps both heights in the embed`, options, async () => {
    const name = 'RF.Guru EFOC17 end-fed off-center, 40/20/15/10 m, 4:1, ' + layout;
    const full = await browser.page({ width: 720, height: 600, fresh: true });
    let hash;
    try {
      await full.until(`document.querySelector('#mName').value.startsWith('RF.Guru EFOC29')`);
      await full.evaluate(`(() => {
        const menu = document.querySelector('#exampleSel');
        menu.value = '${id}';
        menu.dispatchEvent(new Event('change', { bubbles: true }));
        document.querySelector('#shareBtn').click();
      })()`);
      assert.equal(await full.evaluate("document.querySelector('#mName').value"), name);
      assert.equal(await full.evaluate("document.querySelector('#cFreq').value"), '7.1');
      assert.equal(await full.evaluate("document.querySelector('#polSel').value"), 'hv');
      assert.equal(await full.evaluate(selectedBand), 7.1);
      await full.until("document.querySelector('#shareLink').value.includes('#sw=')");
      hash = new URL(await full.evaluate("document.querySelector('#shareLink').value")).hash;
    } finally { await full.close(); }

    const embed = await browser.page({ width: 247, height: 280, url: '?embed=1' + hash, fresh: true });
    try {
      await embed.until(ready(7.1));
      assert.equal(await embed.evaluate("document.querySelector('#mName').value"), name);
      assert.equal(await embed.evaluate("document.querySelector('#edPol').value"), 'hv');
      assert.equal(await embed.evaluate(selectedBand), 7.1);
      assert.deepEqual(await embed.evaluate(pickers), EFOC17_LAYOUT_BANDS);
      assert.equal(new URL(await embed.evaluate(`${appLink}.href`)).hash, hash);
      assert.deepEqual(await embed.evaluate(heights), ['4.00 m', top]);
      await embed.evaluate(`${bandButton(28.5)}.click()`);
      await embed.until(ready(28.5));
      assert.deepEqual(await embed.evaluate(heights), ['4.00 m', top]);
    } finally { await embed.close(); }
  });
}

test('shared TermiLoop embed at 247 px keeps its initial band, scrolls to 6 m and preserves heights and link', options, async () => {
  const hash = new URL(fs.readFileSync(path.join(__dirname, 'fixtures', 'termiloop-original.share'), 'utf8').trim()).hash;
  const p = await browser.page({ width: 247, height: 280, url: '?embed=1' + hash, fresh: true });
  try {
    await p.until(ready(7.1));
    assert.deepEqual(await p.evaluate(pickers), [1.85, 3.6, 5.36, 7.1, 10.125, 14.175, 18.118, 21.225, 24.94, 28.5, 50.15]);
    assert.equal(await p.evaluate(selectedBand), 7.1);
    assert.equal(await p.evaluate("document.querySelector('#edPol').value"), 'hv');
    assert.match(await p.evaluate(`${result}.textContent`), /^7\.1 MHz · SWR 1\.17/);
    const checkHeader = async () => {
      assert.deepEqual(await p.evaluate(heights), ['8.00 m', '8.00 m']);
      assert.equal(await p.evaluate(`${appLink}.href`), await p.evaluate('location.origin') + '/' + hash);
      assert.equal(await p.evaluate('location.hash'), hash);
      assert.ok(await p.evaluate(`(() => {
        const group = document.querySelector('.embedHeights');
        const link = ${appLink}.getBoundingClientRect();
        const canvas = document.querySelector('#view3d').getBoundingClientRect();
        return group.scrollWidth <= group.clientWidth && group.getBoundingClientRect().right <= link.left &&
          document.documentElement.scrollWidth <= innerWidth && canvas.bottom <= 280 && canvas.height > 130;
      })()`));
    };
    await checkHeader();
    const scrollLeft = `document.querySelector('#bandRes .bandgrid').scrollLeft`;
    const before = await p.evaluate(scrollLeft);
    await p.evaluate(`${bandButton(50.15)}.focus()`);
    await p.until(`${scrollLeft} > ${before}`);
    await p.key('Enter', 'Enter', 13);
    await p.until(ready(50.15));
    assert.equal(await p.evaluate(selectedBand), 50.15);
    assert.equal(await p.evaluate(`document.activeElement === ${bandButton(50.15)}`), true);
    assert.ok(await p.evaluate(`${scrollLeft} > ${before}`));
    assert.match(await p.evaluate(`${result}.textContent`), /^50\.15 MHz · SWR 2\.64/);
    await checkHeader();
  } finally { await p.close(); }
});

for (const [termination, fixture, startSWR] of [
  ['far-end', 'termiloop-12m.share', '1.08'],
  ['feed-end', 'termiloop-12m-feed-end.share', '4.51']
]) {
  test('shared 12 m TermiLoop with ' + termination + ' termination preserves both heights and its link on all eleven bands', options, async () => {
    const hash = new URL(fs.readFileSync(path.join(__dirname, 'fixtures', fixture), 'utf8').trim()).hash;
    const bands = [1.85, 3.6, 5.36, 7.1, 10.125, 14.175, 18.118, 21.225, 24.94, 28.5, 50.15];
    const p = await browser.page({ width: 247, height: 280, url: '?embed=1' + hash, fresh: true });
    try {
      await p.until(ready(7.1));
      assert.deepEqual(await p.evaluate(pickers), bands);
      assert.equal(await p.evaluate(selectedBand), 7.1);
      assert.equal(await p.evaluate("document.querySelector('#edPol').value"), 'hv');
      assert.ok((await p.evaluate(`${result}.textContent`)).startsWith('7.1 MHz · SWR ' + startSWR));
      const href = await p.evaluate('location.origin') + '/' + hash;
      for (const f of [7.1, ...bands.filter(f => f !== 7.1)]) {
        if (f !== 7.1) await p.evaluate(`${bandButton(f)}.click()`);
        await p.until(ready(f));
        assert.equal(await p.evaluate(selectedBand), f);
        assert.deepEqual(await p.evaluate(heights), ['12.00 m', '12.00 m'], f + ' MHz');
        assert.equal(await p.evaluate('location.hash'), hash);
        assert.equal(await p.evaluate(`${appLink}.href`), href);
      }
    } finally { await p.close(); }
  });
}

test('shared embed with no band list shows its own frequency and respects reduced motion', options, async () => {
  const model = { ...rfGuruEfoc29(), name: 'Shared EFOC29', bands: [] };
  const hash = await SWShare.encode({ model, calcFreq: 3.6, view: {} });
  const p = await browser.page({ width: 247, height: 280 });
  try {
    await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    const url = await p.evaluate(`new URL('?embed=1${hash}', location.href).href`);
    await p.send('Page.navigate', { url });
    await p.until(ready(3.6));
    assert.deepEqual(await p.evaluate(`[...document.querySelectorAll('#bandRes [data-band]')].map(b => b.dataset.band)`), ['3.6']);
    assert.equal(await p.evaluate(`document.querySelector('#mName').value`), model.name);
    const swr = await p.evaluate(readSWR(`${result}.querySelector('span')`));
    assert.ok(swr.ratio > 2.5 && swr.ratio < 3);
    assert.equal(swr.color, green);
    assert.equal(await p.evaluate(`${tuner}.getClientRects().length`), 0);
    assert.equal(await p.evaluate(`document.querySelector('#edSpin').checked`), false);
    assert.equal(await p.evaluate(`matchMedia('(prefers-reduced-motion: reduce)').matches`), true);
    assert.equal(await p.evaluate(`(async () => {
      const canvas = document.querySelector('#view3d'), before = canvas.toDataURL();
      await new Promise(resolve => setTimeout(resolve, 150));
      return canvas.toDataURL() === before;
    })()`), true);
  } finally { await p.close(); }
});

test('a real inverted U share shows 6 m and 12 m across band switches and opens the full app', options, async () => {
  const hash = fs.readFileSync(path.join(__dirname, 'fixtures/efoc29-original-u.share'), 'utf8').trim();
  const { model, calcFreq } = await SWShare.decode(hash);
  const p = await browser.page({ width: 1024, height: 720 });
  const home = await p.evaluate('location.origin + "/"');
  const host = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.end(`<!doctype html><iframe title="Sommerwire" src="${home}index.html?embed=1${hash}"
      style="display:block;width:247px;aspect-ratio:1/1;min-height:280px;border:0"></iframe>`);
  });
  await new Promise(resolve => host.listen(0, '127.0.0.1', resolve));
  try {
    await p.send('Page.navigate', { url: `http://127.0.0.1:${host.address().port}/` });
    await p.until(`document.querySelector('iframe')?.contentWindow && document.querySelector('iframe').contentDocument === null`);
    const frameOrigin = await p.evaluate(`(() => {
      const rect = document.querySelector('iframe').getBoundingClientRect();
      return { x: rect.left, y: rect.top };
    })()`);
    const { frameTree } = await p.send('Page.getFrameTree');
    const { frame } = frameTree.childFrames[0];
    const { executionContextId } = await p.send('Page.createIsolatedWorld', { frameId: frame.id });
    const inFrame = async expression => {
      const reply = await p.send('Runtime.evaluate', { expression, contextId: executionContextId, returnByValue: true });
      if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception.description);
      return reply.result.value;
    };
    const until = async (check, description) => {
      const timeout = Date.now() + 30000;
      for (;;) {
        const value = await check();
        if (value) return value;
        assert.ok(Date.now() < timeout, 'timed out waiting for ' + description);
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    };
    await until(() => inFrame(ready(calcFreq)), 'initial shared band');
    assert.deepEqual(await inFrame(heights), ['6.00 m', '12.00 m']);
    assert.ok(await inFrame(`(() => {
      const group = document.querySelector('.embedHeights');
      return group.scrollWidth <= group.clientWidth &&
        group.getBoundingClientRect().right <= ${appLink}.getBoundingClientRect().left;
    })()`));
    await inFrame(`${bandButton(21.225)}.click()`);
    await until(() => inFrame(ready(21.225)), 'switched embed band');
    assert.deepEqual(await inFrame(heights), ['6.00 m', '12.00 m']);
    const href = home + hash;
    assert.equal(await inFrame(`${appLink}.href`), href, 'link preserves the validated hash and drops the query');
    const link = await inFrame(`(() => {
      const el = ${appLink}, icon = el.querySelector('svg'), rect = el.getBoundingClientRect();
      return { label: el.getAttribute('aria-label'), noopener: el.relList.contains('noopener'),
        decorative: icon?.getAttribute('aria-hidden'), iconFocusable: icon?.getAttribute('focusable'),
        x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    })()`);
    assert.equal(link.label, 'Sommerwire (opens in a new tab)');
    assert.equal(link.noopener, true);
    assert.equal(link.decorative, 'true');
    assert.equal(link.iconFocusable, 'false');
    const x = frameOrigin.x + link.x, y = frameOrigin.y + link.y;
    await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, x, y });
    await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, x, y });
    const opened = await until(async () => {
      const { targetInfos } = await p.send('Target.getTargets');
      return targetInfos.find(target => target.type === 'page' && target.url === href);
    }, 'the opened full app tab');
    const full = await browser.attach(opened.targetId);
    try {
      await full.until(`document.querySelector('#mName')?.value === ${JSON.stringify(model.name)} && document.querySelector('#roTH').textContent === '12.00 m'`);
      assert.deepEqual(await full.evaluate(`[
        location.href, window.opener === null, !document.documentElement.classList.contains('embed'),
        !!document.querySelector('#exampleSel').getClientRects().length,
        !!document.querySelector('nav.tabs').getClientRects().length,
        !!document.querySelector('#embedHeader').getClientRects().length,
        document.querySelector('#roFH').textContent,
        document.querySelector('#cFreq').value
      ]`), [href, true, true, true, true, false, '6.00 m', String(calcFreq)]);
    } finally { await full.close(); }
  } finally {
    await p.close();
    host.close();
  }
});
