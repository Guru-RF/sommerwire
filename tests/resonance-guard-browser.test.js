// Delay only delivery: a real worker reply, or the real job timer scheduled by the click without Worker.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { launch } = require('./chromium.js');
require('../engine.js');
require('../share.js');

let browser;
test.before(async () => { browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });

const f = 14;
const model = { name: 'Guard dipole', freq: f, bands: [f, 15],
  wires: [{ x1: '0', y1: '-5', z1: '0', x2: '0', y2: '5', z2: '0', r: '1', seg: '11' }],
  sources: [{ pos: 'w1c', mag: 1, phase: 0 }], loads: [], ground: { type: 0 }, z0: 50 };

function installGate(mode) {
  const held = [];
  if (mode === 'worker') {
    window.Worker = class extends Worker {
      searches = new Set();
      postMessage(msg, ...args) {
        if (msg.kind === 'res') this.searches.add(msg.id);
        super.postMessage(msg, ...args);
      }
      set onmessage(receive) {
        super.onmessage = e => {
          if (this.searches.delete(e.data.id)) held.push(() => receive.call(this, e));
          else receive.call(this, e);
        };
      }
    };
  } else window.Worker = undefined;

  const el = id => document.getElementById(id);
  window.startSearch = () => {
    document.querySelector('[data-tab="sweep"]').click();
    const timer = window.setTimeout;
    try {
      if (mode === 'fallback') window.setTimeout = fn => { held.push(fn); return 0; };
      el('resBtn').click();
    } finally { window.setTimeout = timer; }
  };
  window.holds = () => held.length;
  window.release = i => held[i]();
  window.edit = (id, value, event = 'input') => {
    const field = el(id);
    field.value = value;
    field.dispatchEvent(new Event(event, { bubbles: true }));
  };
  window.state = () => ({
    frequency: el('cFreq').value, sweep: el('swStatus').textContent, calculate: el('status').textContent,
    result: el('roF').textContent, impedance: el('roZ').textContent, history: el('resTbl').tBodies[0].textContent
  });
}

async function start(p, count = 1) {
  await p.evaluate('startSearch()');
  await p.until('holds() === ' + count);
  assert.match((await p.evaluate('state()')).sweep, /Searching/);
}

// A checkpoint in the same browser task, after the awaiting click handler has consumed the reply.
async function unchanged(p, action = '') {
  const [before, after] = await p.evaluate(`(async () => {
    ${action}
    const before = state(); release(0); await Promise.resolve();
    return [before, state()];
  })()`);
  assert.deepEqual(after, before);
  return before;
}

for (const mode of ['worker', 'fallback']) {
  function scenario(name, run) {
    test(mode + ': ' + name, { timeout: 90000 }, async () => {
      const p = await browser.page({ width: 1280, height: 900, fresh: true,
        url: await SWShare.encode({ model, calcFreq: f, view: {} }),
        setup: send => send('Page.addScriptToEvaluateOnNewDocument', { source: '(' + installGate + ')("' + mode + '")' }) });
      try {
        await p.until(`document.querySelector('#mName').value === 'Guard dipole' &&
          document.querySelector('[data-band="15"]').textContent.includes('SWR') && document.querySelector('#status .ok')`);
        await p.evaluate("document.getElementById('autoCalc').checked = false");
        await run(p);
      } finally { await p.close(); }
    });
  }

  for (const [name, action] of [
    ['frequency edit', "edit('cFreq', 16)"],
    ['frequency A → B → A', "edit('cFreq', 16); edit('cFreq', 14)"],
    ['unfinished frequency input', "edit('cFreq', '')"],
    ['wire table edit', "edit('w0y2', '6')"],
    ['design name edit', "edit('mName', 'Renamed dipole')"],
    ['model open', "edit('exampleSel', '0', 'change')"],
    ['newer sweep validation banner', "edit('swMode', 'custom', 'change'); edit('swFrom', 20); edit('swTo', 10); document.getElementById('swRun').click()"]
  ]) scenario('old success after ' + name, async p => {
    await start(p);
    const before = await unchanged(p, action);
    if (name === 'model open') assert.match(await p.evaluate("document.getElementById('mName').value"), /Yagi/);
    if (name.includes('sweep')) assert.match(before.sweep, /below the end/);
  });

  scenario('failed file open keeps its error banner', async p => {
    await start(p);
    await p.evaluate(`(() => {
      const dt = new DataTransfer(), input = document.getElementById('fileIn');
      dt.items.add(new File([''], 'empty.maa'));
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await p.until("state().calculate.includes('Could not read empty.maa')");
    await unchanged(p);
  });

  scenario('geometry drag before pointer release', async p => {
    await start(p);
    const [x, y] = await p.evaluate(`(() => {
      document.querySelector('[data-tab="view"]').click();
      document.querySelector('[data-mode="select"]').click();
      const box = document.getElementById('viewBox');
      box.scrollIntoView({ block: 'center' });
      const r = box.getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2];   // midpoint of the fitted single wire
    })()`);
    await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', x, y, clickCount: 1 });
    await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', buttons: 1, x: x + 50, y });
    const before = await unchanged(p);
    assert.match(before.calculate, /Model changed/);
    await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', x: x + 50, y });
  });

  scenario('Calculate completed at the same frequency', async p => {
    await start(p);
    const rows = await p.evaluate("document.querySelectorAll('#resTbl tbody tr').length");
    // The band is already solved. Calculate can add its result even with the search reply outstanding.
    const before = await unchanged(p, "document.getElementById('calcBtn').click()");
    assert.match(before.calculate, /Calculated/);
    assert.equal(await p.evaluate("document.querySelectorAll('#resTbl tbody tr').length"), rows + 1);
  });

  scenario('Calculate busy at the same frequency', async p => {
    await p.evaluate("edit('cFreq', 14.2)");   // outside the cached bands
    await start(p);
    const before = await unchanged(p, "document.getElementById('calcBtn').click()");
    assert.match(before.calculate, /Solving/);
    await p.until("state().calculate.startsWith('Calculated') && state().result.includes('14.2')");
  });

  scenario('old solver error after a table repair and a newer sweep banner', async p => {
    await p.evaluate("edit('s0pos', 'w99c')");
    await start(p);
    const before = await unchanged(p, "edit('s0pos', 'w1c'); edit('swFrom', 22); edit('swTo', 10); document.getElementById('swRun').click()");
    assert.match(before.sweep, /below the end/);
  });

  scenario('second click at identical inputs owns the search', async p => {
    await start(p);
    await start(p, 2);
    await unchanged(p);
    await p.evaluate('release(1)');
    await p.until("state().sweep.startsWith('Resonant at') && state().calculate.startsWith('Calculated')");
    assert.notEqual(+(await p.evaluate('state()')).frequency, f);
  });

  scenario('an earlier auto-calculate timer can finish during a newer search', async p => {
    await p.evaluate(`(() => {
      document.getElementById('autoCalc').checked = true;
      const timer = window.setTimeout;
      try {
        window.setTimeout = fn => { window.runDebounced = fn; return 0; };
        edit('cFreq', 15);
      } finally { window.setTimeout = timer; }
    })()`);
    await start(p);
    await p.evaluate('runDebounced()');   // Calculate the already cached 15 MHz band from the earlier edit
    assert.match((await p.evaluate('state()')).sweep, /Searching/);
    await p.evaluate('release(0)');
    await p.until("state().sweep.startsWith('Resonant at') && state().calculate.startsWith('Calculated')");
    assert.notEqual(+(await p.evaluate('state()')).frequency, 15);
  });

  scenario('unchanged search succeeds with auto-calculate on', async p => {
    await p.evaluate("document.getElementById('autoCalc').checked = true");
    await start(p);
    await p.evaluate('release(0)');
    await p.until("state().sweep.startsWith('Resonant at') && state().calculate.startsWith('Calculated') && state().result.includes(Number(state().frequency).toFixed(3))");
    const s = await p.evaluate('state()');
    assert.equal(+s.frequency, +s.sweep.match(/Resonant at ([\d.]+)/)[1]);
    assert.match(s.impedance, /j0\.0/);
  });

  scenario('unchanged search reports the solver error', async p => {
    await p.evaluate("edit('s0pos', 'w99c')");
    await start(p);
    await p.evaluate('release(0)');
    const s = await p.evaluate('state()');
    assert.match(s.sweep, /^No valid source/);
    assert.equal(+s.frequency, f);
    assert.match(s.calculate, /Model changed/);
  });
}
