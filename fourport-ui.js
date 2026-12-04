/* Sommerwire — Copyright (c) 2026 ON9PK Koen Van den Heuvel, Copyright (c) 2026 ON6URE Joeri Van Dooren (RF.Guru). MIT License (see LICENSE). */
/* The page side of the opt-in four-port voltage-drive study (fourport.js) — RF.Guru fork contribution.
 *
 * index.html gives this module an empty card on the Calculate tab and a way to read the numeric model and the
 * calculation frequency; everything else is here. The rules it keeps:
 *   - opt-in: the study runs only from its button, never from an edit, a calculation, a band or a page load, and the
 *     card is not mounted in the presentation (?embed=1). Before the button nothing is fetched, made or solved;
 *   - one job per press, in a worker of its own (engine.js with the study's tap, and fourport.js), made for the job and
 *     closed after its answer. The page's own workers and their results are not touched. Without a worker the study
 *     is refused with the reason: it never solves on the page;
 *   - a press while a study runs, or while the study shown is current, starts nothing;
 *   - no stale numbers: every job has a number and its key (the numeric model and the frequency); an answer of another
 *     number, or one that arrives after the model or the frequency changed, is dropped, and a change clears the
 *     numbers shown at once (invalidate(), which the page calls on every change, and every drive edit checks the key);
 *   - a drive edit is I = Y·V on the page (fourport.js replay()): no solve and no message to any worker;
 *   - nothing is written: not the model, its sources, the Results list, a share link or a saved file.
 * The steering readout under the total (fourport.js steer()): one azimuth cut of the drive in the fields at the
 * elevation in its own field (24.5° with each new answer), from the answer's unit half currents and one call of
 * MM.makePattern on the page; never a solve, a worker or a message. It is computed at most once per animation frame,
 * with the fields as they are then, belongs to the study shown (cleared with it, and a frame that comes after a
 * clear, a refusal or another run does nothing), and is withheld with its reason when the answer's steering data
 * cannot be read (the study's own numbers stay).
 * In a window 640 CSS px wide or less (the page's phone layout: the media query of its CSS, never the device) the drive
 * fields and the elevation are shown, not typed: they are disabled, so they take no focus and no on-screen keyboard
 * opens over the card; the study, its numbers, the readout, Model's drive and the raw Y stay. Wider, they are fields
 * again. Crossing that width (a resize or a rotation) keeps the drive, the elevation and the readout as they are,
 * computes nothing, and takes focus off a field that had it.
 * createController() holds those rules without touching the page, so they are tested in Node
 * (tests/four-port-ui.test.js, tests/four-port-steer-ui.test.js); mount() is the markup around it
 * (tests/four-port-browser.test.js, tests/four-port-steer-browser.test.js). */
(function (root) {
  'use strict';
  const FP = () => root.SWFourPort;
  const TIME_LIMIT_MS = 20000;
  const NO_WORKER = 'This browser could not start a background worker for the study, and the study does not run on the page itself. Nothing was computed or changed.';

  /* ---------- the worker: engine.js with the study's tap, then fourport.js; one worker per job ---------- */
  function makeRunner(sources) {
    let url = null;   // the made script (a blob: URL), kept for the session once made
    const bundle = async () => {
      if (url) return url;
      const texts = await Promise.all(sources.map(src => fetch(src).then(r => { if (!r.ok) throw new Error(src + ' could not be loaded (HTTP ' + r.status + ')'); return r.text(); })));
      const [engine, ...rest] = texts;
      url = URL.createObjectURL(new Blob([FP().instrument(engine) + '\n' + rest.join('\n') + '\nSWFourPort.serve(self);\n'], { type: 'text/javascript' }));
      return url;
    };
    return function runner(job, deliver) {
      let stop = false, studyWorker = null;
      const end = () => { if (studyWorker) { const w = studyWorker; studyWorker = null; try { w.terminate(); } catch (e) { /* already gone */ } } };
      const refuse = (why, extra) => { if (!stop) deliver(Object.assign({ run: job.run, done: true, ok: false, refused: true, error: why }, extra)); };
      if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
        Promise.resolve().then(() => refuse(NO_WORKER, { unavailable: true }));
        return { cancel() { stop = true; } };
      }
      bundle().then(u => {
        if (stop) return;
        try { studyWorker = new Worker(u); } catch (e) { studyWorker = null; refuse(NO_WORKER, { unavailable: true }); return; }
        studyWorker.onmessage = e => { end(); if (!stop) deliver(e.data); };
        studyWorker.onerror = studyWorker.onmessageerror = ev => {
          if (ev && ev.preventDefault) ev.preventDefault();
          end();
          // a script that failed is not kept: the next press fetches and makes it again
          if (url === u) { url = null; try { URL.revokeObjectURL(u); } catch (e) { /* already gone */ } }
          if (!stop) deliver({ run: job.run, done: true, ok: false, lost: true, error: 'The study’s background worker stopped before it answered. Nothing was changed; run the study again.' });
        };
        studyWorker.postMessage(job);
      }, err => refuse('The study could not be prepared: ' + String((err && err.message) || err), { unavailable: true }));
      return { cancel() { stop = true; end(); } };
    };
  }

  /* ---------- the controller ----------
   * env: input() -> { model, f } (throws when the model cannot be evaluated), runner(job, deliver) -> { cancel() },
   * render(state), setTimer / clearTimer, frame / cancelFrame (the steering readout; requestAnimationFrame). */
  const num = s => { const t = String(s == null ? '' : s).trim(); return t === '' ? NaN : Number(t); };
  function keyOf(input) {
    const m = Object.assign({}, input.model); delete m.name;
    return JSON.stringify([FP().canon(m), input.f]);
  }
  function createController(env) {
    const st = { phase: 'idle', run: 0, jobs: 0, result: null, inputs: null, bad: [], replay: null, message: '', refused: false, lost: false, cleared: false,
      elev: '', steer: null, steerOk: false, steerPending: false };
    const setT = env.setTimer || ((fn, ms) => setTimeout(fn, ms)), clearT = env.clearTimer || (h => clearTimeout(h));
    const frame = env.frame || (typeof root.requestAnimationFrame === 'function' ? fn => root.requestAnimationFrame(fn) : fn => { fn(); return null; });
    const cancelFrame = env.cancelFrame || (typeof root.cancelAnimationFrame === 'function' ? h => root.cancelAnimationFrame(h) : () => {});
    let job = null, timer = null, key = null, model = null, ports = null, frameH = null, frameTok = 0;
    const paint = () => { if (env.render) env.render(st); };
    const keyNow = () => { try { return keyOf(env.input()); } catch (e) { return null; } };
    const release = () => {
      if (timer !== null) { clearT(timer); timer = null; }
      if (job) { const j = job; job = null; try { j.cancel(); } catch (e) { /* already gone */ } }
    };
    const dropFrame = () => { frameTok++; if (frameH !== null) { const h = frameH; frameH = null; try { cancelFrame(h); } catch (e) { /* already run */ } } };
    const clear = () => { st.result = null; st.inputs = null; st.bad = []; st.replay = null; st.elev = ''; st.steer = null; st.steerOk = false; st.steerPending = false; dropFrame(); };
    /* the steering readout: marked pending at once, computed in the next frame with the fields and the elevation as
     * they are then; a burst of edits is one computation */
    function steerLater() {
      if (!st.steerOk) return;
      st.steerPending = true;
      if (frameH !== null) return;
      const tok = frameTok, run = st.run;
      frameH = frame(() => {
        frameH = null;
        if (tok !== frameTok || run !== st.run || st.phase !== 'done' || !st.result || !st.steerPending) return;
        if (keyNow() !== key) { invalidate(); return; }
        steerNow(); paint();
      });
    }
    function steerNow() {
      st.steerPending = false;
      const stamp = { inputs: st.inputs.map(x => [x.mag, x.ph]), elev: st.elev };
      let r;
      if (!st.replay) r = { state: 'bad-drive', el: num(st.elev), evals: 0 };
      else {
        try { r = FP().steer(st.result, st.replay.V, num(st.elev)); } catch (e) { r = { state: 'unavailable', error: String((e && e.message) || e), evals: 0 }; }
      }
      st.steer = Object.assign(r, { stamp });
    }
    function replayNow() {
      const vals = st.inputs.map(x => [num(x.mag), num(x.ph)]);
      st.bad = [];
      // any finite number, as the source table and the solver take them (a negative voltage is the same as +180°)
      vals.forEach(([m, p], k) => { if (!Number.isFinite(m)) st.bad.push([k, 'mag']); if (!Number.isFinite(p)) st.bad.push([k, 'ph']); });
      st.replay = st.bad.length ? null : FP().replay(st.result.Y, vals.map(([m, p]) => FP().phasor(m, p)));
    }
    // an answer of the worker: the shape is checked before anything of it is shown
    function readable(s) {
      const fin = z => Array.isArray(z) && z.length === 2 && Number.isFinite(z[0]) && Number.isFinite(z[1]);
      const nums = a => Array.isArray(a) && a.every(Number.isFinite);
      return !!s && Array.isArray(s.ports) && s.ports.length === 4 && s.ports.every((p, k) => p && p.spec === ports[k] && nums(p.pt) && nums(p.dir) && Number.isInteger(p.wire)) &&
        Array.isArray(s.Y) && s.Y.length === 4 && s.Y.every(r => Array.isArray(r) && r.length === 4 && r.every(fin)) &&
        Array.isArray(s.drive) && s.drive.length === 4 && s.drive.every(fin) && Number.isFinite(s.N) && Number.isFinite(s.lambda) && nums(s.wireSegments) &&
        Array.isArray(s.loads) && s.loads.every(l => l && Number.isFinite(l.R) && Number.isFinite(l.X)) && !!s.ground && Array.isArray(s.ground.earthed) &&
        !!s.diag && Number.isFinite(s.diag.cond1A) && Number.isFinite(s.diag.cond1Y) && nums(s.diag.residual) && !!s.diag.reciprocity && Number.isFinite(s.diag.reciprocity.rel) &&
        !!s.diag.passivity && nums(s.diag.passivity.eig) && Number.isFinite(s.diag.passivity.min);
    }
    function deliver(run, msg) {
      // an answer to a job that was replaced, stopped or cleared is not shown
      if (!msg || !msg.done || run !== st.run || st.phase !== 'running' || (msg.run !== undefined && msg.run !== run)) return;
      release();
      if (keyNow() !== key) { clear(); st.phase = 'idle'; st.cleared = true; st.message = 'The model or the calculation frequency changed while the study ran, so its answer was dropped. Run it again for the model as it is now.'; paint(); return; }
      if (msg.ok && readable(msg.study)) {
        st.result = msg.study; st.phase = 'done'; st.message = '';
        st.inputs = ports.map(spec => { const s = model.sources.find(x => x.pos === spec); return { mag: String(s.mag), ph: String(s.phase) }; });
        replayNow();
        // the steering readout: its data checked on its own; without it the study's numbers still stand
        st.elev = String(FP().STEER.el);
        try { st.steerOk = FP().steerReadable(msg.study); } catch (e) { st.steerOk = false; }
        if (st.steerOk) steerLater(); else st.steer = { state: 'unavailable', evals: 0 };
      } else {
        clear(); st.phase = 'error'; st.refused = !!msg.refused; st.lost = !!msg.lost;
        st.message = msg.ok ? 'The study’s answer could not be read, so nothing is shown.' : String(msg.error || 'The study failed.');
      }
      paint();
    }
    function start() {
      if (st.phase === 'running') return false;
      if (st.phase === 'done' && keyNow() === key) return false;   // the study shown is current: nothing to do
      let input;
      try { input = env.input(); } catch (e) { clear(); Object.assign(st, { phase: 'error', refused: true, lost: false, cleared: false, message: 'The model could not be read: ' + String((e && e.message) || e) }); paint(); return false; }
      const adm = FP().admit(input.model, input.f);
      if (!adm.ok) {
        clear(); Object.assign(st, { phase: 'error', refused: true, lost: false, cleared: false, message: 'Not available for this model: ' + adm.why.join('; ') + '. The study takes only ' + FP().SNAPSHOTS[0].title + ', with any source voltages and in any row order.' });
        paint(); return false;
      }
      release(); clear();
      const run = ++st.run;
      Object.assign(st, { phase: 'running', message: '', refused: false, lost: false, cleared: false });
      key = keyOf(input); model = JSON.parse(JSON.stringify(input.model)); ports = adm.ports;
      st.jobs++;
      paint();
      job = env.runner({ kind: 'four-port', run, model, f: input.f }, msg => deliver(run, msg));
      timer = setT(() => {
        if (st.run !== run || st.phase !== 'running') return;
        timer = null; release(); clear();
        Object.assign(st, { phase: 'error', lost: true, message: 'Stopped: the study’s worker gave no answer within ' + TIME_LIMIT_MS / 1000 + ' s. Nothing was changed.' });
        paint();
      }, TIME_LIMIT_MS);
      return true;
    }
    /* The model or the calculation frequency may have changed (the page calls this on every change). */
    function invalidate() {
      if (st.phase !== 'running' && st.phase !== 'done') return;
      if (keyNow() === key) return;
      const was = st.phase;
      release(); clear();
      Object.assign(st, { phase: 'idle', cleared: true, message: was === 'running'
        ? 'The model or the calculation frequency changed, so the study was stopped. Run it again for the model as it is now.'
        : 'The model or the calculation frequency changed, so the study’s numbers were cleared. Run it again for the model as it is now.' });
      paint();
    }
    // a drive field: k is the port in physical order, field 'mag' (volts peak, signed as in the source table) or 'ph' (degrees)
    function setInput(k, field, text) {
      if (st.phase !== 'done' || !st.result || !st.inputs[k] || (field !== 'mag' && field !== 'ph')) return false;
      if (keyNow() !== key) { invalidate(); return false; }
      st.inputs[k] = Object.assign({}, st.inputs[k], { [field]: String(text) });
      replayNow(); steerLater(); paint();
      return true;
    }
    // the elevation of the steering readout, degrees above the horizon, as typed
    function setElevation(text) {
      if (st.phase !== 'done' || !st.result || !st.steerOk) return false;
      if (keyNow() !== key) { invalidate(); return false; }
      st.elev = String(text);
      steerLater(); paint();
      return true;
    }
    function resetDrive() {
      if (st.phase !== 'done' || !st.result) return false;
      if (keyNow() !== key) { invalidate(); return false; }
      st.inputs = ports.map(spec => { const s = model.sources.find(x => x.pos === spec); return { mag: String(s.mag), ph: String(s.phase) }; });
      st.resetAt = (st.resetAt || 0) + 1;
      replayNow(); steerLater(); paint();
      return true;
    }
    return { state: () => st, start, invalidate, setInput, setElevation, resetDrive, keyOf };
  }

  /* ---------- numbers as the card shows them ---------- */
  // fixed decimals, as the per-source table of Calculate (the full value is in each cell's title); no −0.000
  const fixed3 = x => { const t = x.toFixed(3); return /^-0\.0+$/.test(t) ? t.slice(1) : t; };
  const mA = z => fixed3(Math.hypot(z[0], z[1]) * 1000);
  const mW = p => fixed3(p * 1000);
  const mS = z => (z[0] * 1000).toFixed(6) + (z[1] < 0 ? ' − j' : ' + j') + Math.abs(z[1] * 1000).toFixed(6);
  const sci = x => (Number.isFinite(x) ? x.toExponential(1).replace(/e([+-])(\d+)$/, (s, g, d) => ' × 10' + (g === '-' ? '⁻' : '') + d.split('').map(c => '⁰¹²³⁴⁵⁶⁷⁸⁹'[c]).join('')) : '–');
  const kappa = x => (!Number.isFinite(x) ? '–' : x < 1000 ? x.toFixed(2) : Math.round(x).toLocaleString('en-US'));
  const xyz = p => '(' + p.map(v => (Math.abs(v) < 5e-7 ? 0 : v).toFixed(2)).join(', ') + ') m';
  const dirText = d => (d[2] > 0.999 ? '+Z, up from the base' : d[2] < -0.999 ? '−Z, down from the begin' : '(' + d.map(v => v.toFixed(2)).join(', ') + ')');
  // the steering readout: azimuths 0.0–359.9° in the model frame (a value that rounds to 360.0 is 0.0), dB to 0.1
  const azText = a => { let r = Math.round(FP().wrap360(a) * 10) / 10; if (r >= 360) r -= 360; return r.toFixed(1) + '°'; };
  const db1 = x => { const t = x.toFixed(1); return t === '-0.0' ? '0.0' : t; };
  function steerText(r) {
    const at = 'At ' + r.el + '° elevation, in this azimuth cut: ';
    switch (r.state) {
      case 'figures': {
        const fb = r.fbDb === null ? 'more than 40 dB' : db1(r.fbDb) + ' dB', nd = r.nullDepthDb === null ? 'more than 40 dB' : db1(r.nullDepthDb) + ' dB';
        const where = r.nullAz === 'several' ? 'in several directions' : 'at ' + r.nullAz.map(azText).join(' and ');
        return at + 'strongest at azimuth ' + azText(r.heading) + '; front-to-back ' + fb + ' against ' + azText(r.backAz) + '; deepest null ' + nd + ' below the strongest, ' + where + '.';
      }
      case 'no-heading': return at + (r.why === 'flat'
        ? 'no single strongest direction, the cut varies by less than 1 dB all round; no front-to-back or null is given.'
        : 'no single strongest direction, two or more directions at least 30° apart are within 0.5 dB of the strongest; no front-to-back or null is given.');
      case 'no-field': return 'At ' + r.el + '° elevation this drive gives practically no field in any direction of the cut, so there is nothing to compare.';
      case 'no-drive': return 'No drive: all four ports at 0 V, so there is no field to read.';
      case 'not-passive': return 'No steering readout: the total work of this drive is not positive as solved, so its pattern cannot be normalized.';
      case 'nonfinite': return 'No steering readout: the pattern of this drive did not come out as finite numbers.';
      case 'bad-drive': return 'Enter a number in every drive field for the steering readout.';
      case 'bad-elevation': return 'Enter an elevation from 1 to 80 degrees above the horizon for the steering readout.';
      default: return 'The steering readout is not available for this answer: its current data could not be read. The study’s numbers above are not affected.';
    }
  }

  /* ---------- the card ---------- */
  const TEMPLATE =
    '<h2>Four-port drive study</h2>' +
    '<p class="hint">For the bundled 40 m four-square at 7.1 MHz: one solve, in a background worker of this browser, gives the raw terminal admittance Y of its four base gaps. ' +
    'Then any four drive voltages give the four feed currents and the work at each feed as I = YV, on the page, without solving again. Nothing runs until you press the button, ' +
    'and the model, its sources, the Results list and share links stay as they are. <a href="help.html#m-fourport" target="_blank" rel="noopener">How it works and its limits</a></p>' +
    '<div class="row"><button type="button" id="fpRun">Run the study</button></div>' +
    '<div id="fpStatus" class="fpstatus" role="status"></div>' +
    '<div id="fpOut"></div>';
  // the drive and the elevation in a narrow window: shown, not typed (see the top of this file)
  const NARROW = '(max-width: 640px)';
  const CAPTION = 'Drive and response at the four ports (peak phasors).';
  const TEXT = {
    wide: { caption: CAPTION + ' Edit the volts and the phase of any port.', status: 'Change a drive below: the currents and the work follow at once, from Y alone.' },
    narrow: { caption: CAPTION, status: 'The currents and the work of the drive below, from Y alone. In a window 640 px wide or less the drive and the elevation are shown but cannot be typed; a wider window, as on a tablet or a computer, has the fields.' }
  };

  function renderInto(card, st, built) {
    const q = sel => card.querySelector(sel), doc = card.ownerDocument;
    const el = (tag, text, cls) => { const e = doc.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
    const running = st.phase === 'running', current = st.phase === 'done' && !!st.result;
    card.dataset.phase = st.phase;
    const run = q('#fpRun');
    run.disabled = running || current;
    run.textContent = running ? 'Studying…' : current ? 'Study is up to date' : st.phase === 'error' && st.lost ? 'Try again' : st.run && !st.refused ? 'Run the study again' : 'Run the study';

    // status line
    const status = q('#fpStatus'); status.textContent = '';
    let pill = null, text = st.message || '';
    if (running) { pill = ['busy', 'Studying']; text = 'One assembly, one factorization and four solves in a background worker…'; }
    else if (st.phase === 'error') pill = ['err', st.refused ? 'Not available' : 'Stopped'];
    else if (current) { pill = ['ok', 'Studied']; text = (built.narrow ? TEXT.narrow : TEXT.wide).status; }
    else if (st.cleared) pill = ['stale', 'Cleared'];
    if (pill) status.appendChild(el('span', pill[1], 'pill ' + pill[0]));
    if (text) status.appendChild(el('span', text));

    // the result: built once per study, then only its numbers change (an input keeps its focus while typing)
    const out = q('#fpOut');
    if (!current) { if (out.firstChild) out.textContent = ''; built.run = 0; built.reset = 0; return; }
    const r = st.result;
    if (built.run !== st.run) { buildResult(out, r, st, el, doc); built.run = st.run; built.reset = st.resetAt || 0; built.locked = null; }
    else if ((st.resetAt || 0) !== built.reset) {   // the model's drive back in the fields
      built.reset = st.resetAt || 0;
      out.querySelectorAll('tr[data-port]').forEach((tr, k) => { tr.querySelector('[data-k="vmag"]').value = st.inputs[k].mag; tr.querySelector('[data-k="vph"]').value = st.inputs[k].ph; });
    }
    if (built.locked !== built.narrow) { lockFields(out, built.narrow); built.locked = built.narrow; }
    fillNumbers(out, r, st, el);
    fillSteer(out, st, built.narrow);
  }
  // the drive fields for a narrow window or a wide one (the elevation follows in fillSteer): only when the study is
  // built or the width crosses 640 px, never per edit. A field with focus lets it go before it is disabled, so
  // neither focus nor the keyboard stays on a field that takes no input.
  function lockFields(out, narrow) {
    const a = out.ownerDocument.activeElement;
    if (narrow && a && out.contains(a) && a.matches('#fpTbl input, #fpElev')) a.blur();
    out.querySelectorAll('#fpTbl input').forEach(inp => { inp.disabled = narrow; });
    out.querySelector('#fpTbl caption').textContent = (narrow ? TEXT.narrow : TEXT.wide).caption;
  }

  function buildResult(out, r, st, el, doc) {
    out.textContent = '';
    const f = r.f, g = r.ground, req = g.requested || {};
    const facts = el('ul', undefined, 'hint fpfacts');
    const segs = r.wireSegments.every(n => n === r.wireSegments[0]) ? r.wireSegments[0] + ' segments on each element' : r.wireSegments.join(', ') + ' segments';
    [
      'Solved at ' + f + ' MHz (λ = ' + r.lambda.toFixed(2) + ' m) on the mesh of a normal calculation: ' + r.N + ' unknowns, ' + segs + '. The numbers belong to this mesh.',
      'Ports in wire order, whatever the order of the source rows: the modelled voltage gap at the base of each element, in series with its ' +
        r.loads.map(l => +l.R.toFixed(3) + (l.X ? (l.X < 0 ? ' − j' : ' + j') + Math.abs(l.X) : '') + ' Ω').filter((v, i, a) => a.indexOf(v) === i).join(' / ') +
        ' base load, which stays in place for every drive. No feed line, phasing network, balun or radials. Positive current flows up each element from its base.',
      'Peak phasors, exp(+jωt): the drive in volts peak (as in the source table, a negative value is the same as +180°), |I| in mA peak, phases in degrees against the common 0° of the four drive voltages. Work = ½ Re(V·I*) at each port, signed: positive is taken from that port’s source into the array, negative goes back into that source. The total is the sum of the four.',
      '0 V at a port is an ideal short across its gap, with its load still in series: the element carries the current the others induce in it and takes no work. It is not an open (disconnected) port, a matched termination or a passive detuned element.',
      (req.type === 2 ? 'Real ground was asked for (εr ' + req.eps + ', σ ' + req.sigma + ' S/m)' : 'Ground: ' + (req.type === 1 ? 'perfect' : 'none')) +
        (g.mirrorMix && g.matrix === 'perfect mirror' ? ', but because ' + g.earthed.map(w => 'w' + (w + 1)).join(', ') + ' touch the ground the whole impedance matrix is solved over a perfect mirror, as in a normal calculation. These terminal numbers therefore include no soil loss: the only ground loss is the base loads. The study infers nothing about soil loss and nothing about the far field.' : '.')
    ].forEach(t => facts.appendChild(el('li', t)));
    out.appendChild(facts);

    // ports, drive and response
    const wrap = el('div', undefined, 'tscroll'), tbl = el('table', undefined, 'results fptbl'); tbl.id = 'fpTbl';
    tbl.appendChild(el('caption', TEXT.wide.caption));
    const head = el('tr');
    [['Port', 'Physical port: the gap at the base of the element, positive current up from the base'], ['Volts', 'Drive voltage, volts peak, as in the source table (a negative value is the same as +180°)'], ['Phase °', 'Drive voltage phase, degrees'],
      ['|I| mA', 'Current through the gap, mA peak'], ['∠I vs ' + r.ports[0].spec + ' °', 'Current phase relative to the current at ' + r.ports[0].spec],
      ['∠I °', 'Current phase against the common 0° of the drive'], ['Work mW', 'Signed mean work ½ Re(V·I*) taken from this port’s source']].forEach(([h, t]) => { const th = el('th', h); th.title = t; head.appendChild(th); });
    const thead = el('thead'); thead.appendChild(head); tbl.appendChild(thead);
    const body = el('tbody');
    r.ports.forEach((p, k) => {
      const tr = el('tr'); tr.dataset.port = p.spec; tr.dataset.index = String(k);
      const name = el('td', p.spec); name.title = 'Port ' + (k + 1) + ': base gap of w' + (p.wire + 1) + ' at ' + xyz(p.pt) + '; positive current along w' + (p.wire + 1) + ' from its begin to its end (' + dirText(p.dir) + ').';
      tr.appendChild(name);
      for (const [fk, label] of [['mag', 'Volts at ' + p.spec + ', peak'], ['ph', 'Phase of the voltage at ' + p.spec + ', degrees']]) {
        const td = el('td', undefined, 'fpin'), inp = doc.createElement('input');
        inp.dataset.k = fk === 'mag' ? 'vmag' : 'vph'; inp.inputMode = 'decimal'; inp.autocomplete = 'off'; inp.spellcheck = false;
        inp.value = st.inputs[k][fk]; inp.setAttribute('aria-label', label);
        td.appendChild(inp); tr.appendChild(td);
      }
      for (const ck of ['imag', 'irel', 'iph', 'work']) { const td = el('td'); td.dataset.k = ck; tr.appendChild(td); }
      body.appendChild(tr);
    });
    tbl.appendChild(body); wrap.appendChild(tbl); out.appendChild(wrap);
    const row = el('div', undefined, 'row fptotal');
    const total = el('p', '', 'fpsum'); total.id = 'fpTotal';
    const reset = el('button', 'Model’s drive'); reset.type = 'button'; reset.id = 'fpReset'; reset.className = 'ghost';
    reset.title = 'Put the source voltages of the model, as studied, back in the fields';
    row.appendChild(total); row.appendChild(reset); out.appendChild(row);
    // the steering readout of the drive in the fields: its elevation, its line, what it is
    const sb = el('div', undefined, 'fpsteer'); sb.id = 'fpSteer';
    const lab = el('label', undefined, 'fld'), ei = doc.createElement('input');
    lab.appendChild(el('span', 'Elevation of the cut, ° above the horizon'));
    ei.id = 'fpElev'; ei.inputMode = 'decimal'; ei.autocomplete = 'off'; ei.spellcheck = false; ei.value = st.elev;
    ei.setAttribute('aria-describedby', 'fpSteerNote');
    lab.appendChild(ei); sb.appendChild(lab);
    const so = el('p', '', 'fpsum fpsteerout'); so.id = 'fpSteerOut'; sb.appendChild(so);
    const sn = el('p', 'One azimuth cut of the drive in the table, at the elevation above (1° to 80°; it starts at 24.5°, where Calculate finds the strongest direction of the bundled drive): ' +
      'the strongest azimuth of that cut, the front-to-back against the opposite azimuth at the same elevation and the deepest null, relative to each other. No absolute gain, and not the strongest direction in 3D. ' +
      'Azimuth in the model frame: 0° along +X, counter-clockwise seen from above (90° is +Y), not a compass bearing. Below 40 dB only a bound is given. ' +
      'The currents are the study’s, over the perfect mirror its matrix was solved on, and the pattern adds the real-ground reflection of εr and σ, as Calculate does: the same approximation.', 'hint');
    sn.id = 'fpSteerNote'; sb.appendChild(sn);
    out.appendChild(sb);
    const notes = el('ul', undefined, 'hint fpnotes'); notes.id = 'fpNotes'; out.appendChild(notes);

    // the matrix and its checks
    const d = r.diag, pas = d.passivity, rec = d.reciprocity;
    const diag = el('ul', undefined, 'hint fpdiag'); diag.id = 'fpDiag';
    [
      'Conditioning: κ₁(A) = ' + kappa(d.cond1A) + ' for the ' + r.N + ' × ' + r.N + ' impedance matrix and κ₁(Y) = ' + kappa(d.cond1Y) + ' for Y (1-norm condition numbers, exact: ‖A‖₁ ‖A⁻¹‖₁ from ' + r.N + ' back-solves). The study is refused from ' + sci(FP().LIMITS.cond) + ' on.',
      'Residual of the four solves: at most ' + sci(Math.max(...d.residual)) + ' (‖Ax − b‖∞ relative to ‖A‖∞‖x‖∞ + ‖b‖∞).',
      'Reciprocity: max |Yij − Yji| / max |Y| = ' + sci(rec.rel) + (rec.flagged ? ', above ' + sci(FP().LIMITS.reciprocity) + ': this model is not reciprocal as solved (wires cut into different segment lengths can do this).' : '.') + ' Y is used as solved, never made symmetric.',
      pas.pass
        ? 'Passivity: the Hermitian part (Y + Yᴴ)/2 has eigenvalues ' + pas.eig.map(x => (x * 1000).toFixed(3)).join(', ') + ' mS, all positive, so every drive puts positive total work into the array: at least ½ λmin Σ|Vk|², here ½ × ' + (pas.min * 1000).toFixed(3) + ' mW per V². One port can still return work to its source.'
        : 'Not passive: the Hermitian part (Y + Yᴴ)/2 has the eigenvalue ' + (pas.min * 1000).toFixed(3) + ' mS, so some drives give a negative total work, which a passive antenna cannot. Such a total is shown as it is and flagged; it points to the model or its mesh (for example close wires cut differently), not to a power source in the antenna.',
      g.warning ? 'Ground: ' + g.warning : 'Ground: no ground warning for this model.'
    ].forEach(t => diag.appendChild(el('li', t)));
    out.appendChild(diag);
    const det = el('details'); det.id = 'fpY';
    det.appendChild(el('summary', 'Raw terminal admittance Y, mS (as solved)'));
    const yw = el('div', undefined, 'tscroll'), yt = el('table', undefined, 'results');
    const yh = el('tr'); yh.appendChild(el('th', 'I \\ V')); r.ports.forEach(p => yh.appendChild(el('th', p.spec)));
    const yth = el('thead'); yth.appendChild(yh); yt.appendChild(yth);
    const yb = el('tbody');
    r.Y.forEach((rowY, i) => { const tr = el('tr'); tr.appendChild(el('td', r.ports[i].spec)); rowY.forEach(z => tr.appendChild(el('td', mS(z)))); yb.appendChild(tr); });
    yt.appendChild(yb); yw.appendChild(yt); det.appendChild(yw);
    det.appendChild(el('p', 'Row: the current through that port; column: +1 V at that port and 0 V at the other three. Entries that look equal are separate solved values; none is averaged.', 'hint'));
    out.appendChild(det);
  }
  function fillNumbers(out, r, st, el) {
    const rows = out.querySelectorAll('tr[data-port]'), rp = st.replay;
    const badSet = new Set(st.bad.map(([k, f]) => k + ':' + f));
    rows.forEach((tr, k) => {
      tr.querySelector('[data-k="vmag"]').classList.toggle('bad', badSet.has(k + ':mag'));
      tr.querySelector('[data-k="vph"]').classList.toggle('bad', badSet.has(k + ':ph'));
    });
    const notes = out.querySelector('#fpNotes'); notes.textContent = '';
    const total = out.querySelector('#fpTotal');
    const set = (td, text, why, cls) => { td.textContent = text; td.title = why || ''; if (why) td.setAttribute('aria-label', why); else td.removeAttribute('aria-label'); td.className = cls || ''; };
    if (!rp) {
      rows.forEach(tr => ['imag', 'irel', 'iph', 'work'].forEach(ck => { const td = tr.querySelector('[data-k="' + ck + '"]'); set(td, '–', 'Enter a number in every drive field: volts peak and the phase in degrees.', 'phasedash'); delete td.dataset.re; delete td.dataset.im; delete td.dataset.w; }));
      total.textContent = 'Enter a number in every drive field (volts peak, phase in degrees).'; total.className = 'fpsum bad'; delete total.dataset.w;
      return;
    }
    const ref = rp.I[0], refOk = Math.hypot(ref[0], ref[1]) > rp.floorI;
    const workFloor = Math.max(1e-15, 1e-10 * rp.apparent);
    const list = [];
    r.ports.forEach((p, k) => {
      const tr = rows[k], I = rp.I[k], V = rp.V[k], P = rp.P[k], aI = Math.hypot(I[0], I[1]);
      const short = V[0] === 0 && V[1] === 0;
      const tdI = tr.querySelector('[data-k="imag"]');
      tdI.dataset.re = String(I[0]); tdI.dataset.im = String(I[1]);
      set(tdI, mA(I), 'I at ' + p.spec + ' = ' + (I[0] * 1000).toPrecision(9) + (I[1] < 0 ? ' − j' : ' + j') + Math.abs(I[1] * 1000).toPrecision(9) + ' mA peak');
      let phaseWhy = '';
      if (aI === 0) phaseWhy = 'No current at ' + p.spec + ': its phase is undefined, not 0°.';
      else if (aI <= rp.floorI) phaseWhy = 'Negligible current at ' + p.spec + ' (' + aI.toExponential(2) + ' A, at or below ' + rp.floorI.toExponential(1) + ' A): its phase is withheld.';
      const abs = phaseWhy ? NaN : FP().angleOf(I), rel = phaseWhy || !refOk ? NaN : k === 0 ? 0 : FP().relAngle(I, ref);
      set(tr.querySelector('[data-k="iph"]'), phaseWhy ? '–' : FP().fmtDeg(abs, 1), phaseWhy || 'Phase of I at ' + p.spec + ' against the common 0° of the drive: ' + FP().fmtDeg(abs, 1) + '°', phaseWhy ? 'phasedash' : '');
      set(tr.querySelector('[data-k="irel"]'), Number.isFinite(rel) ? FP().fmtDeg(rel, 1) : '–',
        phaseWhy || (!refOk ? 'No reference: the current at ' + r.ports[0].spec + ' is zero or negligible.' : k === 0 ? 'Reference port: 0° by definition.' : 'Phase of I at ' + p.spec + ' relative to I at ' + r.ports[0].spec + ': ' + FP().fmtDeg(rel, 1) + '°'),
        Number.isFinite(rel) ? (k === 0 ? 'phaseref' : '') : 'phasedash');
      const tdW = tr.querySelector('[data-k="work"]'); tdW.dataset.w = String(P);
      const returns = P < 0 && -P > workFloor;
      const full = (P * 1000).toPrecision(9) + ' mW';
      set(tdW, mW(P), returns ? p.spec + ' returns ' + mW(-P) + ' mW to its source (work ' + full + '): the other ports drive it harder than its own voltage does.' : 'Work taken from the source at ' + p.spec + ': ' + full, returns ? 'fpneg' : '');
      if (short) list.push(p.spec + ': 0 V, an ideal short across its gap (its load stays in series). It carries ' + mA(I) + ' mA induced by the other elements and takes no work. It is not an open, matched or detuned port.');
      else if (aI === 0) list.push(p.spec + ': no current at all, so its phase is undefined.');
      else if (aI <= rp.floorI) list.push(p.spec + ': negligible current, so its phase is withheld.');
      if (returns) list.push(p.spec + ' returns ' + mW(-P) + ' mW to its source: power flows back into that port while the array as a whole still takes the total below. A returned power at one port is not a negative total.');
    });
    const allZero = rp.V.every(v => v[0] === 0 && v[1] === 0);
    total.dataset.w = String(rp.total);
    if (allZero) { total.textContent = 'No drive: all four ports at 0 V, so no current and no work.'; total.className = 'fpsum'; }
    else if (rp.total < 0 && -rp.total > workFloor) { total.textContent = 'Total accepted work: ' + mW(rp.total) + ' mW. Negative: the array would give back more than it takes, which a passive antenna cannot; see Passivity below.'; total.className = 'fpsum bad'; }
    else { total.textContent = 'Total accepted work: ' + mW(rp.total) + ' mW (the sum of the four ports).'; total.className = 'fpsum'; }
    list.forEach(t => notes.appendChild(el('li', t)));
    notes.hidden = !list.length;
  }

  function fillSteer(out, st, narrow) {
    const so = out.querySelector('#fpSteerOut'), ei = out.querySelector('#fpElev');
    if (!so || !ei) return;
    ei.disabled = !st.steerOk || !!narrow;
    // an edit marks it at once; the next frame computes it, before anything is painted
    if (st.steerPending) { so.dataset.state = 'pending'; so.setAttribute('aria-busy', 'true'); return; }
    so.removeAttribute('aria-busy');
    const r = st.steer;
    if (!r) { so.dataset.state = 'none'; so.textContent = ''; delete so.dataset.raw; delete so.dataset.stamp; return; }
    so.dataset.state = r.state;
    so.dataset.raw = JSON.stringify({ state: r.state, why: r.why, el: r.el, heading: r.heading, backAz: r.backAz, fbDb: r.fbDb, nullDepthDb: r.nullDepthDb, nullAz: r.nullAz, nullCount: r.nullCount, evals: r.evals });
    if (r.stamp) so.dataset.stamp = JSON.stringify(r.stamp); else delete so.dataset.stamp;
    so.textContent = steerText(r);
    so.classList.toggle('bad', ['bad-elevation', 'bad-drive', 'not-passive', 'nonfinite', 'unavailable'].includes(r.state));
    ei.classList.toggle('bad', r.state === 'bad-elevation');
  }

  let mounted = null;
  /* env: card (the empty element), input() -> { model, f }, sources (default engine.js and fourport.js), runner (tests). */
  function mount(env) {
    const card = env.card;
    if (!card || !root.SWFourPort) return null;
    card.innerHTML = TEMPLATE;
    card.hidden = false;
    // the window's width as the page's CSS reads it; a resize or a rotation across 640 px redraws the card from the
    // state as it is (no controller call: nothing is solved, evaluated or posted)
    const mq = typeof root.matchMedia === 'function' ? root.matchMedia(NARROW) : null;
    const built = { run: 0, reset: 0, narrow: !!(mq && mq.matches), locked: null };
    const ctl = createController({ input: env.input, runner: env.runner || makeRunner(env.sources || ['engine.js', 'fourport.js']), render: st => renderInto(card, st, built),
      setTimer: env.setTimer, clearTimer: env.clearTimer });
    if (mq) {
      const width = () => { if (built.narrow === mq.matches) return; built.narrow = mq.matches; renderInto(card, ctl.state(), built); };
      if (typeof mq.addEventListener === 'function') mq.addEventListener('change', width); else if (typeof mq.addListener === 'function') mq.addListener(width);
    }
    card.querySelector('#fpRun').onclick = () => { ctl.start(); };
    card.addEventListener('input', e => {
      const t = e.target;
      if (t && t.id === 'fpElev') { ctl.setElevation(t.value); return; }
      const tr = t && t.closest && t.closest('tr[data-port]');
      if (!tr || !t.dataset || (t.dataset.k !== 'vmag' && t.dataset.k !== 'vph')) return;
      ctl.setInput(+tr.dataset.index, t.dataset.k === 'vmag' ? 'mag' : 'ph', t.value);
    });
    card.addEventListener('click', e => { if (e.target && e.target.id === 'fpReset') ctl.resetDrive(); });
    mounted = ctl;
    renderInto(card, ctl.state(), built);
    return ctl;
  }

  root.SWFourPortUI = { makeRunner, createController, keyOf, mount, TIME_LIMIT_MS, NO_WORKER, steerText,
    /* called by the page whenever the model or the calculation frequency may have changed */
    invalidate() { if (mounted) mounted.invalidate(); },
    state() { return mounted ? mounted.state() : null; } };
})(typeof globalThis !== 'undefined' ? globalThis : self);
