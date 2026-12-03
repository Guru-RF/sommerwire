/* Sommerwire — Copyright (c) 2026 ON9PK Koen Van den Heuvel, Copyright (c) 2026 ON6URE Joeri Van Dooren (RF.Guru). MIT License (see LICENSE). */
/* The page side of the opt-in mesh-convergence check (convergence.js) — RF.Guru fork contribution.
 *
 * index.html gives this module an empty card on the Calculate tab and a way to read the numeric model; everything
 * else is here. The rules it keeps:
 *   - opt-in: a check starts only from its button, never from an edit, a calculation or a page load, and the
 *     card is not mounted in the presentation (?embed=1);
 *   - local: the check runs in a worker of this browser (engine.js + convergence.js), or between page tasks when a
 *     worker cannot be made; nothing is sent anywhere and nothing is written into the model or a share link;
 *   - cancellable: Cancel terminates the worker at once (without a worker: before the next solve);
 *   - no stale results: every run has a number and messages of a run that was given up are dropped; a model or
 *     frequency change stops a running check and marks a finished one as belonging to the earlier model;
 *   - bounded: the plan is checked against the budget before anything is solved (convergence.js), and a run past
 *     its time limit is stopped here.
 * createController() holds those rules without touching the page, so they are tested in Node
 * (tests/convergence-ui.test.js); mount() is the markup around it (tests/convergence-browser.test.js). */
(function (root) {
  'use strict';
  const MIB = 1024 * 1024;

  /* Matrix memory allowed for one level: an eighth of the device memory the browser reports, within 256 MiB and 1 GiB. */
  function memoryBudget(deviceMemoryGiB) {
    if (!(deviceMemoryGiB > 0)) return 512 * MIB;
    return Math.min(1024, Math.max(256, Math.round(deviceMemoryGiB * 1024 / 8))) * MIB;
  }

  /* The script of the check's worker: the solver, the check, any further sources (such as the script that installs
   * the topology lane's signature with SWConvergence.use), and the message handler. */
  function workerSource(engineSrc, convergenceSrc) {
    return Array.prototype.slice.call(arguments).join('\n') + '\nSWConvergence.serve(self);\n';
  }

  const copy = v => (typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v)));

  /* Without a worker: the same job in this thread, giving the page a turn between the solves. */
  function inlineRunner(job, deliver) {
    let stop = false;
    deliver({ run: job.run, where: 'page' });
    root.SWConvergence.runAsync(job.model, job.f, Object.assign({}, job.options, {
      cancelled: () => stop,
      onProgress: ev => deliver({ run: job.run, progress: ev.type, index: ev.index, report: copy(ev.report) })
    })).then(report => deliver({ run: job.run, done: true, report: copy(report) }),
      err => deliver({ run: job.run, done: true, error: String((err && err.message) || err) }));
    return { cancel() { stop = true; } };
  }

  /* A runner that prefers a worker made from the given script URLs and falls back to this thread. */
  function makeRunner(sources) {
    let url;                                   // undefined: not tried, null: no worker here
    const bundle = async () => {
      if (url !== undefined) return url;
      try {
        const texts = await Promise.all(sources.map(src => fetch(src).then(r => { if (!r.ok) throw new Error(src); return r.text(); })));
        url = URL.createObjectURL(new Blob([workerSource.apply(null, texts)], { type: 'text/javascript' }));
      } catch (e) { url = null; }
      return url;
    };
    return function runner(job, deliver) {
      let stop = false, worker = null, inline = null;
      bundle().then(u => {
        if (stop) return;
        if (u) {
          try {
            worker = new Worker(u);
            worker.onmessage = e => deliver(e.data);
            worker.onerror = e => deliver({ run: job.run, done: true, error: (e && e.message) || 'The check stopped unexpectedly.' });
            worker.postMessage(job);
            deliver({ run: job.run, where: 'worker' });
            return;
          } catch (e) { worker = null; }
        }
        inline = inlineRunner(job, deliver);
      });
      return { cancel() { stop = true; if (worker) { worker.terminate(); worker = null; } if (inline) inline.cancel(); } };
    };
  }

  /* ---------- the controller: when a check starts, stops, and whose result is shown ----------
   * env: input() -> { model, f } (throws when the model cannot be evaluated), options() -> options of
   * SWConvergence.steps, runner(job, deliver) -> { cancel() }, render(state), setTimer / clearTimer. */
  function createController(env) {
    const st = { phase: 'idle', run: 0, report: null, progress: null, where: null, stale: false, cancelled: false, timedOut: false, message: '', options: null, f: null };
    const setT = env.setTimer || ((fn, ms) => setTimeout(fn, ms)), clearT = env.clearTimer || (h => clearTimeout(h));
    let job = null, timer = null, key = null;
    const paint = () => { if (env.render) env.render(st); };
    // what a result belongs to: the numeric model and the frequency; the model's name is not part of the antenna
    const keyOf = input => JSON.stringify([Object.assign({}, input.model, { name: undefined }), input.f, input.userWires]);
    const keyNow = () => { try { return keyOf(env.input()); } catch (e) { return null; } };
    const release = () => {
      if (timer !== null) { clearT(timer); timer = null; }
      if (job) { const j = job; job = null; try { j.cancel(); } catch (e) { /* already gone */ } }
    };
    function deliver(run, msg) {
      // a message of a run that was cancelled, stopped by an edit or replaced is not shown
      if (!msg || run !== st.run || st.phase !== 'running' || (msg.run !== undefined && msg.run !== run)) return;
      if (msg.where) st.where = msg.where;
      if (msg.report) st.report = msg.report;
      if (msg.progress) st.progress = msg.index === undefined ? { type: msg.progress } : { type: msg.progress, index: msg.index };
      if (msg.done) {
        release();
        if (msg.error) { st.phase = 'error'; st.message = msg.error; }
        else { st.phase = 'done'; st.stale = keyNow() !== key; }
      }
      paint();
    }
    function start() {
      if (st.phase === 'running') return false;
      let input, options;
      try { input = env.input(); options = env.options ? env.options() : {}; }
      catch (e) { st.phase = 'error'; st.report = null; st.message = String((e && e.message) || e); paint(); return false; }
      const run = ++st.run;
      Object.assign(st, { phase: 'running', report: null, progress: null, where: null, stale: false, cancelled: false, timedOut: false, message: '', options, f: input.f, name: input.model.name, userWires: input.userWires });
      key = keyOf(input);
      paint();
      const limit = options && options.budget && options.budget.timeMs > 0 ? options.budget.timeMs : 120000;
      job = env.runner({ kind: 'convergence', run, model: input.model, f: input.f, options }, msg => deliver(run, msg));
      timer = setT(() => {
        if (st.run !== run || st.phase !== 'running') return;
        timer = null; release();
        st.phase = 'done'; st.timedOut = true; st.message = 'Stopped: the check ran past its time limit.';
        paint();
      }, limit * 1.5 + 2000);
      return true;
    }
    function cancel() {
      if (st.phase !== 'running') return;
      release();
      st.phase = 'done'; st.cancelled = true; st.message = 'Cancelled.';
      paint();
    }
    /* The model or the calculation frequency may have changed. */
    function invalidate() {
      if (st.phase === 'running') {
        if (keyNow() === key) return;
        release();
        st.phase = 'idle'; st.report = null; st.progress = null; st.message = 'The model changed, so the check was stopped. Run it again for the model as it is now.';
        paint();
      } else if (st.phase === 'done' && !st.stale && keyNow() !== key) { st.stale = true; paint(); }
    }
    return { state: () => st, start, cancel, invalidate };
  }

  /* ---------- the card ---------- */
  const TEMPLATE =
    '<h2>Mesh convergence check</h2>' +
    '<p class="hint">Compare the modelled mesh and two refinements in this browser. Expand a solved segment total for the count on each wire. ' +
    'The check compares antenna-terminal impedance and peak gain. Converged means the wire connections match and the last step meets the limits ' +
    'of 2 % in impedance magnitude, 2° in phase and 0.15 dB in gain, with a shrinking change or one below the trend threshold. ' +
    'These steps measure sensitivity on the tested meshes.</p>' +
    '<div class="row">' +
    // no widths of its own: the page sizes its fields, also where it puts them two to a row on a narrow screen
    '<label class="fld"><span>Refine</span><select id="convPolicy" title="Targeted refines the feed, the wires that carry current and wires that run close together; the other wires keep their mesh">' +
    '<option value="uniform">All wires</option><option value="targeted">Targeted</option></select></label>' +
    '<label class="fld"><span>Time limit</span><select id="convTime"><option value="60">1 minute</option><option value="120" selected>2 minutes</option><option value="300">5 minutes</option><option value="900">15 minutes</option></select></label>' +
    // on a narrow screen the tick box takes a row of its own, so that the two ends of the window share the next one
    '<label class="fld chk" style="grid-column:1/-1"><input type="checkbox" id="convWin"><span>Compare resonance in a window</span></label>' +
    '<label class="fld"><span>From (MHz)</span><input id="convFrom" inputmode="decimal" disabled></label>' +
    '<label class="fld"><span>To (MHz)</span><input id="convTo" inputmode="decimal" disabled></label>' +
    '<button type="button" id="convRun">Check convergence</button>' +
    '<button type="button" id="convCancel" class="ghost" hidden>Cancel</button>' +
    '</div>' +
    '<div id="convStatus" role="status" style="display:flex;flex-wrap:wrap;gap:6px 10px;align-items:baseline;font-size:13px"></div>' +
    '<div class="tscroll" id="convWrap" hidden><table class="results" id="convTbl"></table></div>' +
    '<ul class="hint" id="convNotes" style="padding-left:18px" hidden></ul>';

  const VERDICT = { converged: ['ok', 'Converged'], unconverged: ['stale', 'Not converged'], 'topology-changed': ['err', 'Topology changed'], unstable: ['err', 'Unstable'], unavailable: ['stale', 'Unavailable'] };
  const fx = (v, d) => (Number.isFinite(v) ? v.toFixed(d).replace(/^-(0(?:\.0+)?)$/, '$1') : '–');
  const ohm = v => (Number.isFinite(v) ? v.toFixed(Math.abs(v) >= 1000 ? 1 : Math.abs(v) >= 100 ? 2 : 3) : '–');
  const secs = ms => (Number.isFinite(ms) ? (ms < 50 ? '<0.1' : ms < 9950 ? (ms / 1000).toFixed(1) : String(Math.round(ms / 1000))) : '–');
  const mib = bytes => (bytes > 0 && bytes < MIB / 2 ? '<1' : String(Math.round(bytes / MIB)));
  /* A level that takes no net power from its sources has no gain: the solver's figure for it is a placeholder. */
  const hasGain = l => !!l && Number.isFinite(l.gain) && l.gain > -200 && !(Number.isFinite(l.pin) && l.pin <= 0);

  const sourceName = src => src.spec ? 'Source ' + (src.index + 1) + ' · ' + src.spec : 'Source unidentified';

  // Text is built on disclosure from this result alone. Opening it needs no job or model lookup.
  function showMesh(box, title, counts, userWires = counts?.length, sources = []) {
    if (!box || (!counts && box.hidden)) return;
    box.hidden = !counts;
    box.querySelector('summary').textContent = title;
    const body = box.querySelector('p');
    box.ontoggle = null;
    body.textContent = '';
    if (!counts) { box.open = false; return; }
    const fill = () => {
      if (box.open && !body.textContent) {
        const scope = counts.length > userWires ? 'Generated wires follow the ' + userWires + ' user wires. ' : '';
        const ports = sources.length > 1 ? 'Driven terminals · ' + sources.map(sourceName).join(', ') + '. ' : '';
        body.textContent = ports + scope + Array.from(counts, (n, i) => 'w' + (i + 1) + ' · ' + (n || '0 (skipped)')).join('  /  ');
      }
    };
    box.ontoggle = fill;
    fill();
  }

  function progressText(st) {
    const p = st.progress, rep = st.report, n = rep && rep.scales ? rep.scales.length : 3;
    if (!p || p.type === 'plan') return 'Planning the three meshes…';
    const lv = rep && rep.plan && rep.plan.levels[p.index];
    if (p.type === 'solving') return 'Level ' + (p.index + 1) + ' of ' + n + ': solving' + (lv && lv.unknowns ? ' ' + lv.unknowns + ' unknowns, about ' + mib(lv.bytes) + ' MiB' : '') + '…';
    if (p.type === 'window') return 'Level ' + (p.index + 1) + ' of ' + n + ': looking for the resonance…';
    const est = rep && rep.estimate;
    return 'Level ' + (rep ? rep.levels.length : 1) + ' of ' + n + ' done.' + (est && rep.levels.length === 1 ? ' The finer levels are estimated at ' + secs(est.lowMs) + ' to ' + secs(est.highMs) + ' s.' : '');
  }

  function renderInto(card, st) {
    const q = sel => card.querySelector(sel), doc = card.ownerDocument;
    const el = (tag, text, cls) => { const e = doc.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
    const running = st.phase === 'running', rep = st.cancelled || st.timedOut || st.phase === 'error' ? null : st.report;
    q('#convRun').disabled = running;
    q('#convRun').textContent = st.phase === 'done' || st.phase === 'error' ? 'Check again' : 'Check convergence';
    q('#convCancel').hidden = !running;
    card.dataset.phase = st.phase;
    // a verdict is shown only for a finished check of the model as it is now
    const current = st.phase === 'done' && !!rep && !st.cancelled && !st.timedOut && !st.stale;
    card.dataset.verdict = current ? rep.verdict : '';
    card.dataset.stale = st.stale ? '1' : '';

    // status line
    const status = q('#convStatus'); status.textContent = '';
    let pill = null, text = st.message || '';
    if (running) { pill = ['busy', 'Checking']; text = progressText(st) + (st.where === 'page' ? ' Running in the page itself: it does not respond while a level is solved.' : ''); }
    else if (st.phase === 'error') pill = ['err', 'Error'];
    else if (st.phase === 'done' && st.stale && rep) { pill = ['stale', 'Model changed']; text = 'These numbers belong to the model as it was. Run the check again for the model as it is now.'; }
    else if (st.phase === 'done' && (st.cancelled || st.timedOut)) pill = ['stale', st.cancelled ? 'Cancelled' : 'Stopped'];
    else if (st.phase === 'done' && rep) { pill = VERDICT[rep.verdict] || ['stale', rep.verdict]; text = (rep.verdict === 'converged' ? 'Small change on the tested meshes. ' :
      rep.verdict === 'unconverged' ? 'Results changed with mesh. ' : '') + rep.reasons.join(' '); }
    if (pill) status.appendChild(el('span', pill[1], 'pill ' + pill[0]));
    if (text) status.appendChild(el('span', text));

    // levels
    const wrap = q('#convWrap'), tbl = q('#convTbl'); tbl.textContent = '';
    const planned = rep && rep.plan ? rep.plan.levels : [];
    wrap.hidden = !planned.length;
    wrap.style.opacity = st.stale ? '0.55' : '';
    if (planned.length) {
      tbl.appendChild(el('caption', (st.stale ? 'Previous check ' : 'Check ') + st.run + ' · ' + (st.name || 'Untitled antenna') + ' · ' + rep.f +
        ' MHz. R and jX at the antenna terminals. Changes are from the preceding level.'));
      const rz = rep.resonance && rep.resonance.window ? rep.resonance : null, showRz = !!rz || !!(st.options && st.options.window);
      const head = ['Level', 'Segments', 'Unknowns', 'Memory MiB', 'R Ω', 'jX Ω', '|ΔZ| Ω', 'Δ|Z| %', 'Δ phase °', 'Gain dBi', 'Δ gain dB'].concat(showRz ? ['Resonance MHz', 'Δf %'] : [], ['Time s']);
      const hr = el('tr'); head.forEach(h => hr.appendChild(el('th', h)));
      const thead = el('thead'); thead.appendChild(hr); tbl.appendChild(thead);
      const body = el('tbody'), g = rep.gates || {}, wait = running ? '…' : '–';
      const judged = current && (rep.verdict === 'converged' || rep.verdict === 'unconverged');
      planned.forEach((pl, k) => {
        const lv = rep.levels[k], step = !running && lv && lv.ok ? (rep.steps || []).find(s => s.to === k) : null, tr = el('tr');
        const live = lv && lv.ok ? lv : null, other = live && live.equivalent === false;
        tr.appendChild(el('td', (k + 1) + (k === 0 ? ' · as modelled' : ' · ×' + (rep.scales ? rep.scales[k] : pl.scale)) + (other ? ' · connected differently' : ''), other ? 'bad' : ''));
        const src = live && live.sources[0];
        if (src) tr.firstChild.appendChild(el('div', sourceName(src)));
        const mesh = el('td');
        if (live && live.wireSegments && !running) {
          const box = el('details', undefined, 'meshCounts');
          box.append(el('summary'), el('p', '', 'hint'));
          showMesh(box, live.segments + ' solved', live.wireSegments, st.userWires, live.sources);
          box.querySelector('summary').setAttribute('aria-label', 'Level ' + (k + 1) + ', ' + live.segments + ' solved segments. Show counts by wire');
          mesh.appendChild(box);
        } else mesh.textContent = live ? String(live.segments) : pl.segments !== undefined ? pl.segments + ' planned' : wait;
        tr.appendChild(mesh);
        tr.appendChild(el('td', live ? String(live.unknowns) : pl.unknowns !== undefined ? String(pl.unknowns) : wait));
        tr.appendChild(el('td', live ? mib(live.bytes) : pl.bytes !== undefined ? mib(pl.bytes) : wait));
        if (lv && !lv.ok) {
          const td = el('td', 'Not solved: ' + lv.error, 'bad'); td.colSpan = head.length - 4; tr.appendChild(td);
        } else {
          const gate = (v, lim) => (!judged || !step || !Number.isFinite(v) || k < planned.length - 1 ? '' : Math.abs(v) <= lim ? 'good' : 'bad');
          const gains = step && hasGain(live) && hasGain(rep.levels[step.from]);
          tr.appendChild(el('td', src && src.spec && live.physical ? ohm(src.R) : wait));
          tr.appendChild(el('td', src && src.spec && live.physical ? ohm(src.X) : wait));
          for (const [key, limit] of [['dZ', null], ['magPct', g.magPct], ['phaseDeg', g.phaseDeg]]) {
            const change = step ? step[key] : null;
            const td = el('td', step ? (key === 'dZ' ? ohm(change) : fx(change, 2)) : k === 0 && live ? '' : wait,
              limit != null ? gate(change, limit) : '');
            if (step && live.sources.length > 1) {
              const i = step.sources.findIndex(s => s[key] === change);
              if (i >= 0) td.appendChild(el('small', sourceName(live.sources[i])));
            }
            tr.appendChild(td);
          }
          tr.appendChild(el('td', live ? (hasGain(live) ? fx(live.gain, 2) : '–') : wait));
          tr.appendChild(el('td', step ? (gains ? fx(step.gainDb, 3) : '–') : k === 0 && live ? '' : wait, gains ? gate(Math.max(Math.abs(step.gainDb), Math.abs(step.gainRefDb)), g.gainDb) : ''));
          if (showRz) {
            const r = !running && rep.steps.length && live && live.resonance, rs = rz && rz.steps ? rz.steps.find(s => s.to === k) : null;
            tr.appendChild(el('td', r ? (r.status === 'ok' ? fx(r.f, 4) : r.status === 'none' ? 'none' : r.status) : wait));
            tr.appendChild(el('td', rs ? fx(rs.pct, 3) : k === 0 && r ? '' : wait, judged && rs && k === planned.length - 1 ? (Math.abs(rs.pct) <= g.resonancePct ? 'good' : 'bad') : ''));
          }
          tr.appendChild(el('td', live ? secs(live.ms) : wait));
        }
        if (other) tr.title = 'Connected differently than level 1: ' + (lv.diff || []).join('; ');
        body.appendChild(tr);
      });
      tbl.appendChild(body);
    }

    // notes
    const notes = q('#convNotes'); notes.textContent = '';
    const list = [];
    if (rep && !running) {
      rep.levels.forEach(lv => { if (lv.ok && lv.equivalent === false && lv.diff && lv.diff.length) list.push('Level ' + (lv.index + 1) + ' is connected differently — ' + lv.diff.join('; ') + '.'); });
      (rep.notes || []).forEach(n => list.push(n));
      if (rep.levels.some(lv => lv.ok && lv.sources.length > 1)) list.push('R and jX are for the source named in each row. Impedance changes are the largest over all sources.');
      if (rep.levels.some(lv => lv.ok) && !rep.steps.length) list.push('Electrical changes are withheld for this series.');
    }
    list.forEach(n => notes.appendChild(el('li', n)));
    notes.hidden = !list.length;
  }

  let mounted = null, calculatedMesh = null;
  function calculated(r) {
    const counts = r?.stage === 'done' && r.wireSegments;
    const title = counts ? 'Solved segments per user wire · ' + (r.name || 'Untitled antenna') + ' · ' + r.f + ' MHz · result ' + r.ref : '';
    showMesh(calculatedMesh, title, counts);
  }
  /* env: card (the empty element), input() -> { model, f }, sources (the scripts of the worker, in order; default
   * engine.js and convergence.js; a script listed after them must also be loaded by the page, for the fallback). */
  function mount(env) {
    const card = env.card;
    if (!card || !root.SWConvergence) return null;
    card.innerHTML = TEMPLATE;
    card.hidden = false;
    const q = sel => card.querySelector(sel);
    const options = () => {
      // the fields are read as the page reads its own number fields: "13,8" is not a number, and is not taken as 13
      const mhz = id => { const v = q(id).value.trim(); return v === '' ? NaN : Number(v); };
      const win = q('#convWin').checked ? { from: mhz('#convFrom'), to: mhz('#convTo') } : null;
      const nav = typeof navigator !== 'undefined' ? navigator : {};
      return { policy: q('#convPolicy').value, meshDetails: true, window: win, budget: { memoryBytes: memoryBudget(nav.deviceMemory), timeMs: (+q('#convTime').value || 120) * 1000 } };
    };
    const ctl = createController({ input: env.input, options, runner: env.runner || makeRunner(env.sources || ['engine.js', 'convergence.js']), render: st => renderInto(card, st) });
    q('#convRun').onclick = () => { ctl.start(); };
    q('#convCancel').onclick = () => { ctl.cancel(); };
    q('#convWin').onchange = () => {
      const on = q('#convWin').checked, from = q('#convFrom'), to = q('#convTo');
      from.disabled = to.disabled = !on;
      if (on && !from.value && !to.value) { try { const f = env.input().f; from.value = (f * 0.97).toFixed(3); to.value = (f * 1.03).toFixed(3); } catch (e) { /* the model does not evaluate: leave the window empty */ } }
    };
    calculatedMesh = env.mesh;
    mounted = ctl;
    renderInto(card, ctl.state());
    return ctl;
  }

  root.SWConvergenceUI = { memoryBudget, workerSource, inlineRunner, makeRunner, createController, mount, calculated,
    /* called by the page whenever the model or the calculation frequency may have changed */
    invalidate() { calculated(null); if (mounted) mounted.invalidate(); },
    state() { return mounted ? mounted.state() : null; } };
})(typeof globalThis !== 'undefined' ? globalThis : self);
