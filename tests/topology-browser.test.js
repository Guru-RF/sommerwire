// Junction report (topology.js) in a real headless Chromium: the Geometry box lists the junctions of the solved model
// with the number of conductors on each, and its open ends; a near miss or a mesh-made joint is a warning there and,
// in full, in the warnings of the Calculate tab; an intended open is a note. A saved link keeps its solve; the opt-in
// "Wire ends only" changes it only when chosen, and travels in the next link. Nothing of it in ?embed=1.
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

const fixture = name => new URL(fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8').trim()).hash;
// a finished calculation: the final status line (segments and unknowns), the junction rows drawn, nothing dimmed
const READY = `(() => / segments, \\d+ unknowns/.test(document.querySelector('#status').textContent) && /Open ends/.test(document.querySelector('#geomSum').textContent) && !document.querySelector('#geomSum').classList.contains('stale'))()`;
const row = id => `(document.querySelector('#${id}') ? document.querySelector('#${id}').textContent.replace(/\\s+/g, ' ').trim() : null)`;
const STATE = `(() => { const g = document.querySelector('#geomSum'), t = e => e.textContent.replace(/\\s+/g, ' ').trim(), li = c => [...document.querySelectorAll('#warnList li' + c)].map(t);
  return { j: ${row('geomJn')}, o: ${row('geomOpen')}, w: ${row('geomJw')}, a: ${row('geomJa')}, warn: li(':not(.note)'), topo: li('.topo'), notes: li('.note'), status: t(document.querySelector('#status')),
    z: t(document.querySelector('#roZ')), sw: document.documentElement.scrollWidth, vw: innerWidth, gsw: g.scrollWidth, gcw: g.clientWidth, rule: document.querySelector('#sJn').value }; })()`;
const pick = name => `(() => { const s = document.querySelector('#exampleSel'); s.value = [...s.options].find(o => o.textContent === ${JSON.stringify(name)}).value; s.dispatchEvent(new Event('change')); return true; })()`;
const NEAR_MISS = 'w1e+w2b+w8b and w12b are 0.050 mm apart and not connected (closer than their radii together, 1.60 mm). If they should join, give them the same coordinates.';

test('desktop, default start: the Geometry box lists the junction with its conductor count and the open ends; no junction warning', { skip: skip(), timeout: 180000 }, async () => {
  const p = await browser.page({ width: 1440, height: 900 });
  await p.until(READY, 90000);
  const s = await p.evaluate(STATE);
  assert.equal(s.j, 'Junctions w1b+w2b ×2');
  assert.equal(s.o, 'Open ends w1e · w2e');
  assert.equal(s.w, null); assert.equal(s.a, null);
  assert.deepEqual(s.topo, []); assert.deepEqual(s.notes, []);
  assert.equal(s.rule, 'legacy');
  assert.ok(s.sw <= s.vw && s.gsw <= s.gcw, 'no overflow');
  await p.close();
});

test('grounded DX Commander built-in: the near miss is a warning in the Geometry box and, in full, on the Calculate tab; counted in the status', { skip: skip(), timeout: 180000 }, async () => {
  const p = await browser.page({ width: 1440, height: 900 });
  await p.until(READY, 90000);
  await p.evaluate(pick('DX Commander vertical, fed against the ground'));
  await p.until(`/w12b/.test(document.querySelector('#geomSum').textContent) && ${READY}`, 90000);
  const s = await p.evaluate(STATE);
  assert.equal(s.j, 'Junctions w1b+w6e+w7b+w11b ×4 · w1e+w2b+w8b ×3 · w2e+w3b+w9b+w13b ×4 · w3e+w4b+w14b+w16b ×4 · w4e+w5b+w15b+w17b ×4 · w5e+w6b+w10b+w18b ×4 · w7e+w8e+w9e+w16e+w17e+w18e+w19b ×7 · w19e ×1 ground');
  assert.equal(s.o, 'Open ends w10e · w11e · w12b · w12e · w13e · w14e · w15e');
  assert.equal(s.w, 'Junction warnings w1e+w2b+w8b – w12b, 0.050 mm apart · in full on the Calculate tab');
  assert.equal(s.a, null);
  assert.deepEqual(s.topo, [NEAR_MISS]);
  // after the solver's own two (the ground contact and the approximate gain over it), neither of which names w12, and
  // before the close parallel wires of this built-in (closemesh.js), which come last
  assert.equal(s.warn.length, 4);
  assert.match(s.warn[0], /^Wires touching the ground/); assert.match(s.warn[1], /^Gain is approximate/); assert.equal(s.warn[2], NEAR_MISS);
  assert.match(s.warn[3], /^Close parallel wires: w10 and w11 \(/);
  assert.ok(!/w12|apart/.test(s.warn[0] + s.warn[1]));
  assert.match(s.status, /4 warning\(s\) on the Calculate tab/);
  assert.match(s.z, /^40\.9 \+ j10\.4$/, 'the built-in solves as it did');
  // the warning list is on the Calculate tab, in the warning colour of the solver warnings
  await p.evaluate(`document.querySelector('[data-tab="calc"]').click() || true`);
  const shown = await p.evaluate(`(() => { const li = document.querySelector('#warnList li.topo'), b = li.getBoundingClientRect(), jw = document.querySelector('#geomJw');
    return { visible: b.width > 0 && b.height > 0, colour: getComputedStyle(li).color, solver: getComputedStyle(document.querySelector('#warnList li')).color, box: getComputedStyle(jw).color, muted: getComputedStyle(document.querySelector('#geomOpen')).color }; })()`);
  assert.equal(shown.visible, true); assert.equal(shown.colour, shown.solver); assert.equal(shown.box, shown.solver); assert.notEqual(shown.box, shown.muted);
  await p.close();
});

test('phone: the junction rows and the junction rule stay inside the page width', { skip: skip(), timeout: 180000 }, async () => {
  const p = await browser.page({ width: 360, height: 780, mobile: true });
  await p.until(READY, 90000);
  await p.evaluate(pick('DX Commander vertical, fed against the ground'));
  await p.until(`/w12b/.test(document.querySelector('#geomSum').textContent) && ${READY}`, 90000);
  let s = await p.evaluate(STATE);
  assert.match(s.w, /^Junction warnings w1e\+w2b\+w8b – w12b, 0\.050 mm apart/);
  assert.ok(s.sw <= s.vw, 'page ' + s.sw + ' > ' + s.vw); assert.ok(s.gsw <= s.gcw, 'box ' + s.gsw + ' > ' + s.gcw);
  await p.evaluate(`document.querySelector('[data-tab="calc"]').click() || true`);
  const c = await p.evaluate(`(() => { const b = document.querySelector('#sJn').getBoundingClientRect(), l = document.querySelector('#warnList').getBoundingClientRect();
    return { left: b.left, right: b.right, w: b.width, sw: document.documentElement.scrollWidth, vw: innerWidth, listRight: l.right }; })()`);
  assert.ok(c.w > 0 && c.left >= 0 && c.right <= c.vw, JSON.stringify(c));
  assert.ok(c.sw <= c.vw && c.listRight <= c.vw, JSON.stringify(c));
  await p.close();
});

test('a saved link of a T on an unbroken wire keeps its solve and says how it is joined; "Wire ends only" opens it, as a note, and travels in the next link', { skip: skip(), timeout: 240000 }, async () => {
  const p = await browser.page({ width: 1440, height: 900, url: fixture('topology-tee-legacy.share') });
  await p.until(`/w3b on w2/.test(document.querySelector('#geomSum').textContent) && ${READY}`, 90000);
  let s = await p.evaluate(STATE);
  assert.equal(s.rule, 'legacy');
  assert.equal(s.z, '708.8 − j2563.2', 'the link solves as it did before');
  assert.equal(s.j, 'Junctions w3b on w2 ×3 mesh only · w1e+w2b ×2');
  assert.equal(s.o, 'Open ends w1b · w2e · w3e');
  assert.equal(s.w, 'Junction warnings w3b on w2, joined by the mesh only · in full on the Calculate tab');
  assert.equal(s.topo.length, 1);
  assert.match(s.topo[0], /^w3b lies on w2, 5 m from w2b, and is connected to it only because a mesh node of w2 falls there at this segmentation; another segment count or frequency can leave it open\. Split w2 at that point so the junction is made of wire ends\.$/);
  assert.match(s.status, /1 warning\(s\) on the Calculate tab/);

  // the opt-in: junctions at wire ends only
  await p.evaluate(`(() => { const e = document.querySelector('#sJn'); e.value = 'explicit'; e.dispatchEvent(new Event('change')); return true; })()`);
  await p.until(`/743\\.9/.test(document.querySelector('#roZ').textContent) && ${READY}`, 90000);
  s = await p.evaluate(STATE);
  assert.equal(s.z, '743.9 − j2517.0');
  assert.equal(s.j, 'Junctions (at wire ends only) w1e+w2b ×2');
  assert.equal(s.o, 'Open ends w1b · w2e · w3b · w3e');
  assert.equal(s.w, null, 'open by the rule the model asked for: not a warning');
  assert.equal(s.a, 'Open, taken as intended w3b on w2, open');
  assert.deepEqual(s.topo, []);
  assert.deepEqual(s.notes, ['Note: w3b lies on w2, 5 m from w2b, and is not connected: junctions are at wire ends only. Split w2 at that point to connect it.']);
  assert.doesNotMatch(s.status, /warning\(s\)/);

  // the next link carries the choice, and opens with it
  await p.evaluate(`document.querySelector('#shareBtn').click() || true`);
  await p.until(`/#sw=/.test(document.querySelector('#shareLink').value)`, 20000);
  const hash = new URL(await p.evaluate(`document.querySelector('#shareLink').value`)).hash;
  assert.equal((await SWShare.decode(hash)).model.junctions, 'explicit');
  await p.close();
  const q = await browser.page({ width: 1440, height: 900, url: hash });
  await q.until(`/743\\.9/.test(document.querySelector('#roZ').textContent) && ${READY}`, 90000);
  s = await q.evaluate(STATE);
  assert.equal(s.rule, 'explicit'); assert.equal(s.z, '743.9 − j2517.0'); assert.equal(s.a, 'Open, taken as intended w3b on w2, open');
  // back to the default rule: the legacy solve again
  await q.evaluate(`(() => { const e = document.querySelector('#sJn'); e.value = 'legacy'; e.dispatchEvent(new Event('change')); return true; })()`);
  await q.until(`/708\\.8/.test(document.querySelector('#roZ').textContent) && ${READY}`, 90000);
  assert.equal((await q.evaluate(STATE)).w, 'Junction warnings w3b on w2, joined by the mesh only · in full on the Calculate tab');
  await q.close();
});

test('a junction that changes with the band is the first warning: a T joined on one band of the model and open on the next', { skip: skip(), timeout: 240000 }, async () => {
  const w = (x1, y1, z1, x2, y2, z2, seg) => ({ x1: String(x1), y1: String(y1), z1: String(z1), x2: String(x2), y2: String(y2), z2: String(z2), r: '1', seg: String(seg) });
  // automatic segmentation (0) on the main wire: 20 segments at 14.9 MHz (joined), 19 at 14.175 MHz (open)
  const model = { name: 'T, automatic segments', freq: 14.9, wires: [w(-7, 0, 0, -5, 0, 0, 4), w(-5, 0, 0, 5, 0, 0, 0), w(0, 0, 0, 1, 2, 3, 12)], sources: [{ pos: 'w1c', phase: 0, mag: 1 }], loads: [], tls: [],
    ground: { type: 0, height: 0 }, material: 0, z0: 50, bands: [14.9, 14.175] };
  const p = await browser.page({ width: 1440, height: 900, url: await SWShare.encode({ model, calcFreq: 14.9, view: {} }) });
  await p.until(`/w3b on w2/.test(document.querySelector('#geomSum').textContent) && ${READY}`, 90000);
  const s = await p.evaluate(STATE);
  assert.equal(s.w, 'Junction warnings joined differently at 14.9 and 14.175 MHz · w3b on w2, joined by the mesh only · in full on the Calculate tab');
  assert.equal(s.topo[0], 'The wires are joined differently at 14.9 MHz and 14.175 MHz: w3b on w2 only at 14.9 MHz. Results at these frequencies are for different antennas.');
  assert.equal(s.topo.length, 2);
  await p.close();
});

test('?embed=1: no junction rows, no junction warnings, the band result as before', { skip: skip(), timeout: 120000 }, async () => {
  const p = await browser.page({ width: 600, height: 247, url: '?embed=1' + fixture('topology-dx-commander-grounded.share') });
  await p.until(`!!document.querySelector('#embedBandResult') && /MHz/.test(document.querySelector('#embedBandResult').textContent) && !/Calculating/.test(document.querySelector('#embedBandResult').textContent)`, 90000);
  const s = await p.evaluate(`(() => ({ box: getComputedStyle(document.querySelector('#geomSum')).display, rows: document.querySelectorAll('#geomJn, #geomOpen, #geomJw, #geomJa').length,
    topo: document.querySelectorAll('#warnList li.topo, #warnList li.note').length, rule: getComputedStyle(document.querySelector('#sJn')).display !== 'none' && document.querySelector('#sJn').getBoundingClientRect().width > 0,
    result: document.querySelector('#embedBandResult').textContent.replace(/\\s+/g, ' ').trim() }))()`);
  assert.equal(s.box, 'none'); assert.equal(s.rows, 0); assert.equal(s.topo, 0); assert.equal(s.rule, false, 'the junction rule is not shown in the presentation');
  assert.match(s.result, /28\.5\d* MHz/);
  await p.close();
});
