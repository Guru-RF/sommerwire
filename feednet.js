/* Sommerwire — by ON9PK Koen Van den Heuvel. Upstream material: Unlicense. Original RF.Guru fork contributions: Apache-2.0. See repository LICENSE for scope and earlier grants. */
/* Measured component data for the model: what a table may hold, how a file becomes a table, and the two-port algebra
 * that moves an impedance between reference planes. Needs MM (engine.js). No dependencies.
 *
 * 1. MEASURED TERMINATION (load type 3, solved by engine.js: measuredZ)
 *    zf = [[f MHz, R ohm, X ohm], ...]: the series impedance R + jX between the two terminals of the gap at the load's
 *    position, with the e^{jwt} convention (an inductive reactance is positive).
 *    - Reference plane: the two terminals where the part joins the wire, leads included as they are installed. What was
 *      between the instrument and those terminals must have been calibrated out or de-embedded before the data comes
 *      here. The model keeps the user's own description of that plane (plane, text, shown as given and not checked).
 *    - Orientation: none. A two-terminal series element is the same either way round.
 *    - Between rows R and X are each interpolated linearly in frequency, so passive rows stay passive in between; the
 *      rows must be dense enough to follow a resonance. Outside the first and last row nothing is extrapolated: the
 *      solver refuses that frequency.
 *    - Malformed rows and rows with R < 0 are refused, never repaired.
 *    - Common-mode boundary: on a drawn feed-line shield wire the table is the series common-mode impedance of that one
 *      conductor. It is NOT a mixed-mode choke: no differential-mode loss or delay, no conversion between the modes, no
 *      winding capacitance to another conductor. Whatever common-mode path exists is the one the model draws as wires.
 *
 * 2. IMPORT (fromText): a Touchstone version 1 one-port file (.s1p; S, Z or Y; RI, MA or DB; Hz to GHz; any reference
 *    resistance) or a plain table whose header names the frequency unit (MHz,R,X). Data that does not state its units is
 *    refused. A reflection coefficient above 1, a negative resistance or conductance and an open circuit are refused.
 *    Values are kept to six significant figures and frequencies to whole hertz. Too many rows: an even selection of
 *    the measured rows (both ends kept, no value altered), with the largest departure of the rows left out reported.
 *
 * 3. TWO-PORTS (net): reading a .s2p, passivity (largest singular value of S), reciprocity (|S12 - S21|) and embedding
 *    a model impedance behind a measured two-port, so a model can be compared at the plane where the instrument was
 *    calibrated. This is circuit algebra on the differential quantities of one port pair. It is used by the field
 *    validation workflow (validation/field); the solver does not take a two-port, and no common-mode path is added or
 *    removed by it (see validation/feed-network/README.md for what is deferred and why). */
(function (root) {
  const LIMITS = {
    rows: 1001,              // rows of one measured table in a model
    text: 2 * 1024 * 1024,   // characters of a file handed to fromText or net.fromTouchstone
    ohm: 1e9,                // largest |R| and |X| of a row
    fMin: 0.01, fMax: 10000, // MHz, as everywhere in the program
    plane: 200               // characters of the reference-plane description
  };
  const ROUND = 1e-9;        // what double rounding of a value on the unit circle may add; the data itself is never changed beyond it
  const NOT_REPAIRED = ' That is not passive; measured data is not repaired here: correct it or measure again.';
  const UNSTATED = 'The data does not state its units. Start with a Touchstone option line (for example "# MHz S RI R 50") or with a table header that names the frequency unit (MHz,R,X).';

  class FeedError extends Error {}
  const fail = msg => { throw new FeedError(msg); };
  const MMx = () => root.MM || fail('The engine is not loaded.');
  const viaEngine = fn => { try { return fn(); } catch (e) { if (e instanceof FeedError) throw e; fail(e.message || String(e)); } };
  const sig = (v, n) => +v.toPrecision(n);

  /* ---------- tables ---------- */
  // the solver's own rules (MM.checkZf: shape, finite numbers, increasing frequency, R >= 0), then the bounds of a model
  function bounded(zf, who, rowLimit) {
    const label = who || 'This load', n = viaEngine(() => MMx().checkZf(zf, label));
    if (n > rowLimit) fail(label + ': the measured Z(f) table has ' + n + ' rows; a model carries at most ' + rowLimit + '. Import the file to have an even selection made, or leave rows out.');
    zf.forEach((p, k) => {
      const row = label + ': measured Z(f) table row ' + (k + 1);
      if (!(p[0] >= LIMITS.fMin && p[0] <= LIMITS.fMax)) fail(row + ': the frequency must be from ' + LIMITS.fMin + ' to ' + LIMITS.fMax + ' MHz.');
      if (!(Math.abs(p[1]) <= LIMITS.ohm && Math.abs(p[2]) <= LIMITS.ohm)) fail(row + ': R and X must stay within ' + LIMITS.ohm.toExponential() + ' ohm.');
    });
    return { rows: n, fMin: zf[0][0], fMax: zf[n - 1][0] };
  }
  const checkTable = (zf, who) => bounded(zf, who, LIMITS.rows);
  const zAt = (zf, f, who) => viaEngine(() => MMx().measuredZ({ zf }, f, 0, who || 'The measured data'));
  function covers(zf, f) { try { MMx().measuredZ({ zf }, f, 0, ''); return true; } catch (e) { return false; } }
  const span = (a, b) => (a === b ? a + ' MHz only' : a + ' to ' + b + ' MHz');
  // a frequency in a message: to the hertz (a computed 3.4495999999999998 reads 3.4496), unless that would put it inside lo..hi
  const mhz = (f, lo, hi) => { const r = +(+f).toFixed(6); return r >= lo && r <= hi ? f : r; };
  function describe(zf) { const t = checkTable(zf); return t.rows + (t.rows === 1 ? ' row, ' : ' rows, ') + span(t.fMin, t.fMax); }
  // which measured loads (type 3) do not reach which of the frequencies; a table that is not valid is reported elsewhere
  function gaps(loads, freqs) {
    const out = [];
    (loads || []).forEach((l, load) => {
      if (!l || +l.type !== 3) return;
      let t; try { t = checkTable(l.zf); } catch (e) { return; }
      freqs.forEach(f => { if (!covers(l.zf, f)) out.push({ load, pos: l.pos, f, range: [t.fMin, t.fMax] }); });
    });
    return out;
  }
  const gapText = g => 'Load ' + (g.load + 1) + ' (' + g.pos + '): the measured Z(f) table covers ' + span(g.range[0], g.range[1]) + '; ' + mhz(g.f, g.range[0], g.range[1]) + ' MHz is outside it. Measured data is not extrapolated.';
  // the editable text form of a table; fromText reads it back to the same rows
  const toText = zf => 'MHz,R,X\n' + zf.map(p => p.join(',')).join('\n') + '\n';

  // An even selection of at most max rows with both ends kept; no value is altered. dev: the largest distance (ohm, in
  // the complex plane) of a row left out from the straight lines of the kept rows, at: its frequency.
  function decimate(zf, max) {
    const n = zf.length;
    if (!(max >= 2)) fail('A selection keeps at least the first and the last row.');
    if (n <= max) return { zf, kept: n, of: n, dev: 0, at: null };
    const keep = Array.from({ length: max }, (_, k) => Math.round(k * (n - 1) / (max - 1))), out = keep.map(i => zf[i]);
    let dev = 0, at = null, k = 0;
    for (let i = 0; i < n; i++) {
      while (k < max - 2 && keep[k + 1] < i) k++;
      if (i === keep[k] || i === keep[k + 1]) continue;
      const a = zf[keep[k]], b = zf[keep[k + 1]], t = (zf[i][0] - a[0]) / (b[0] - a[0]);
      const d = Math.hypot(a[1] + (b[1] - a[1]) * t - zf[i][1], a[2] + (b[2] - a[2]) * t - zf[i][2]);
      if (d > dev) { dev = d; at = zf[i][0]; }
    }
    return { zf: out, kept: max, of: n, dev, at };
  }

  /* ---------- reading text: Touchstone version 1 and plain tables ---------- */
  const UNIT = { hz: ['Hz', 1e-6], khz: ['kHz', 1e-3], mhz: ['MHz', 1], ghz: ['GHz', 1e3] };   // name, factor to MHz
  const NUM = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;
  function optionLine(line) {
    const o = { unit: null, param: null, format: null, z0: null }, t = line.slice(1).trim().split(/\s+/).filter(Boolean);
    const once = (key, v, what) => { if (o[key] !== null) fail('The Touchstone option line names two ' + what + ' (' + o[key] + ' and ' + v + ').'); o[key] = v; };
    for (let i = 0; i < t.length; i++) {
      const w = t[i].toLowerCase();
      if (UNIT[w]) once('unit', UNIT[w][0], 'frequency units');
      else if (w === 's' || w === 'y' || w === 'z') once('param', w.toUpperCase(), 'parameters');
      else if (w === 'h' || w === 'g') fail('The Touchstone option line asks for ' + w.toUpperCase() + ' parameters: ' + w.toUpperCase() + ' parameters are not supported (S, Z or Y only).');
      else if (w === 'db' || w === 'ma' || w === 'ri') once('format', w.toUpperCase(), 'number formats');
      else if (w === 'r') {
        const v = t[++i];
        if (v === undefined || !NUM.test(v) || !(+v > 0)) fail('The Touchstone option line is not complete: R must be followed by a reference resistance above 0 ohm.');
        once('z0', +v, 'reference resistances');
      } else fail('The Touchstone option line cannot be read: "' + t[i] + '" is not a frequency unit, parameter or number format.');
    }
    // the standard's defaults for what the line leaves out
    return { unit: o.unit || 'GHz', param: o.param || 'S', format: o.format || 'MA', z0: o.z0 === null ? 50 : o.z0 };
  }
  function headerUnit(line) {
    const cols = /[,;\t]/.test(line) ? line.split(/[,;\t]/).map(s => s.trim()) : line.split(/\s+/);
    if (cols.length !== 3) return null;
    const f = /^(?:f|freq|frequency)?[\s_(\[]*(hz|khz|mhz|ghz)[\s)\]]*$/i.exec(cols[0]);
    const col = c => new RegExp('^' + c + '(?:[\\s_(\\[]*(?:ohms?|Ω))?[\\s)\\]]*$', 'i');
    return f && col('r').test(cols[1]) && col('x').test(cols[2]) ? UNIT[f[1].toLowerCase()][0] : null;
  }
  const numbers = (cols, n) => cols.map(c => { if (!NUM.test(c)) fail('The data cannot be read at row ' + n + ': "' + c + '" is not a number.'); return +c; });
  // -> { kind: 'touchstone' | 'table', opt, unit, rows: [[numbers]] }
  function scan(text) {
    if (typeof text !== 'string') fail('The data must be text.');
    if (text.length > LIMITS.text) fail('The data is longer than ' + LIMITS.text + ' characters.');
    let kind = null, opt = null, unit = null;
    const rows = [];
    for (const raw of text.replace(/^﻿/, '').split(/\r\n|\n|\r/)) {
      const line = raw.replace(/!.*$/, '').trim();
      if (!line) continue;
      if (line[0] === '[') fail('Touchstone version 2 keywords ("' + line.slice(0, 24) + '") are not supported; export a version 1 file (.s1p or .s2p).');
      if (line[0] === '#') {
        if (kind === 'table') fail('The data cannot be read at row ' + (rows.length + 1) + ': a Touchstone option line inside a table.');
        if (!opt) { opt = optionLine(line); kind = 'touchstone'; unit = opt.unit; }   // later option lines are ignored, as the standard says
        continue;
      }
      if (!kind) { unit = headerUnit(line); if (!unit) fail(UNSTATED); kind = 'table'; continue; }
      const n = rows.length + 1;
      if (kind === 'table') {
        const cols = /[,;\t]/.test(line) ? line.split(/[,;\t]/).map(s => s.trim()) : line.split(/\s+/);
        if (cols.length !== 3) fail('The data cannot be read at row ' + n + ': row ' + n + ' has ' + cols.length + ' values; a table row is frequency, R, X (write a decimal point, not a decimal comma).');
        rows.push(numbers(cols, n));
      } else rows.push(numbers(line.split(/\s+/), n));
    }
    if (!rows.length) fail('The text holds no data rows.');
    return { kind, opt, unit, rows };
  }
  // one complex value of a Touchstone file as [re, im, |value|]
  function complexOf(a, b, format) {
    if (format === 'RI') return [a, b, Math.hypot(a, b)];
    const mag = format === 'DB' ? Math.pow(10, a / 20) : a, th = b * Math.PI / 180;
    return [mag * Math.cos(th), mag * Math.sin(th), mag];
  }
  const rowFreq = (v, unit, n, prev) => {
    const f = v * UNIT[unit.toLowerCase()][1];
    if (!(f > 0)) fail('The imported data: measured Z(f) table row ' + n + ': the frequency must be above 0 MHz.');
    if (prev !== null && !(f > prev)) fail('The imported data: measured Z(f) table row ' + n + ': frequencies must increase (' + f + ' MHz after ' + prev + ' MHz).');
    return f;
  };

  // text -> { zf, report }; opts.maxRows: rows the result may have (default LIMITS.rows; Infinity keeps every row)
  function fromText(text, opts) {
    const s = scan(text), max = opts && opts.maxRows !== undefined ? opts.maxRows : LIMITS.rows;
    const who = 'The imported data', notes = [], o = s.opt;
    let prev = null, last = null, onCircle = 0;
    const all = s.rows.map((v, i) => {
      const n = i + 1, at = f => who + ': row ' + n + ' (' + sig(f, 9) + ' MHz)';
      if (s.kind === 'touchstone' && v.length === 9) fail('This is a two-port file (.s2p); a one-port file (.s1p) is needed for a termination.');
      if (v.length !== 3) fail(who + ': row ' + n + ' has ' + v.length + ' values; a one-port row is frequency and one complex value (3 numbers).');
      const f = rowFreq(v[0], s.unit, n, prev); prev = f;
      let R, X;
      if (s.kind === 'table') { R = v[1]; X = v[2]; }
      else {
        const [re, im, mag] = complexOf(v[1], v[2], o.format);
        if (o.param === 'S') {
          // Z = R0 (1 + G)/(1 - G) = R0 (1 - |G|^2 + 2j Im G) / |1 - G|^2
          const g2 = o.format === 'RI' ? re * re + im * im : mag * mag, den = (1 - re) * (1 - re) + im * im;
          if (g2 > 1 + 2 * ROUND) fail(at(f) + ': the reflection coefficient is ' + sig(Math.sqrt(g2), 4) + ', above 1.' + NOT_REPAIRED);
          if (!(den > 0)) fail(at(f) + ' is an open circuit: it has no finite series impedance. Leave the gap out of the model instead.');
          if (g2 > 1) onCircle++;
          R = g2 > 1 ? 0 : o.z0 * (1 - g2) / den; X = o.z0 * 2 * im / den;
        } else if (o.param === 'Z') { R = o.z0 * re; X = o.z0 * im; }   // version 1 files normalise Z and Y to the reference resistance
        else {
          const d = re * re + im * im;
          if (re < 0) fail(at(f) + ': the conductance is negative (' + sig(re / o.z0, 4) + ' S).' + NOT_REPAIRED);
          if (!(d > 0)) fail(at(f) + ' is an open circuit: it has no finite series impedance. Leave the gap out of the model instead.');
          R = o.z0 * re / d; X = -o.z0 * im / d;
        }
      }
      if (!Number.isFinite(R) || !Number.isFinite(X)) fail(at(f) + ': R and X must stay within ' + LIMITS.ohm.toExponential() + ' ohm.');
      // six significant figures, nothing finer than a nano-ohm; whole hertz
      const r6 = x => (Math.abs(x) < 1e-9 ? 0 : sig(x, 6)), fr = +f.toFixed(6);
      if (last !== null && !(fr > last)) fail(at(f) + ' is closer than 1 Hz to the row before it; frequencies are kept to whole hertz.');
      last = fr;
      return [fr, r6(R), r6(X)];
    });
    bounded(all, who, Infinity);
    notes.push('R and X are kept to six significant figures and frequencies to whole hertz.');
    if (onCircle) notes.push(onCircle + (onCircle === 1 ? ' row lies' : ' rows lie') + ' on the unit circle within double rounding (1e-9); R is 0 there.');
    const d = decimate(all, max);
    if (d.kept < d.of) notes.push('Too many rows for a model: kept ' + d.kept + ' of ' + d.of + ' rows, evenly spread with both ends; the rows left out differ from the kept table\'s straight lines by at most ' + sig(d.dev, 3) + ' ohm, at ' + d.at + ' MHz.');
    const report = { kind: s.kind, unit: s.unit, rows: d.kept, of: d.of, fMin: d.zf[0][0], fMax: d.zf[d.zf.length - 1][0], decimated: d.kept < d.of ? { kept: d.kept, of: d.of, dev: d.dev, at: d.at } : null, notes };
    if (o) Object.assign(report, { param: o.param, format: o.format, z0: o.z0 });
    return { zf: d.zf, report };
  }

  /* ---------- two-ports: reference-plane algebra on [re, im] numbers ---------- */
  const C = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1]], sub: (a, b) => [a[0] - b[0], a[1] - b[1]],
    mul: (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]],
    div: (a, b) => { const d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; },
    conj: a => [a[0], -a[1]], abs: a => Math.hypot(a[0], a[1]), scale: (a, k) => [a[0] * k, a[1] * k],
    exp: a => { const m = Math.exp(a[0]); return [m * Math.cos(a[1]), m * Math.sin(a[1])]; }
  };
  const ONE = [1, 0], ZERO = [0, 0];
  // ABCD matrices [[A, B], [C, D]]: V1 = A V2 + B I2, I1 = C V2 + D I2, with I2 flowing out of port 2 into the load
  const series = z => [[ONE, z], [ZERO, ONE]];
  const shunt = z => [[ONE, ZERO], [C.div(ONE, z), ONE]];
  // an ideal lossless transformer of impedance ratio n:1 seen from port 1: Zin = Zload / n, as the source ratio (Balun n:1) of the app
  const transformer = n => [[[1 / Math.sqrt(n), 0], ZERO], [ZERO, [Math.sqrt(n), 0]]];
  // a line of characteristic impedance z0 (ohm, real) and gamma l = [nepers, radians]
  function line(z0, gl) {
    const [a, b] = gl, ch = [Math.cosh(a) * Math.cos(b), Math.sinh(a) * Math.sin(b)], sh = [Math.sinh(a) * Math.cos(b), Math.cosh(a) * Math.sin(b)];
    return [[ch, C.scale(sh, z0)], [C.scale(sh, 1 / z0), ch]];
  }
  const cascade = (P, Q) => [[C.add(C.mul(P[0][0], Q[0][0]), C.mul(P[0][1], Q[1][0])), C.add(C.mul(P[0][0], Q[0][1]), C.mul(P[0][1], Q[1][1]))],
    [C.add(C.mul(P[1][0], Q[0][0]), C.mul(P[1][1], Q[1][0])), C.add(C.mul(P[1][0], Q[0][1]), C.mul(P[1][1], Q[1][1]))]];
  // impedance seen at port 1 with zl across port 2
  const zin = (A, zl) => C.div(C.add(C.mul(A[0][0], zl), A[0][1]), C.add(C.mul(A[1][0], zl), A[1][1]));
  // power reaching zl over power entering port 1 (NaN when no power enters: a lossless network into a pure reactance)
  function efficiency(A, zl) {
    const v1 = C.add(C.mul(A[0][0], zl), A[0][1]), i1 = C.add(C.mul(A[1][0], zl), A[1][1]), pin = C.mul(v1, C.conj(i1))[0];
    return pin > 0 ? zl[0] / pin : NaN;
  }
  function abcdToS(A, z0) {
    const a = A[0][0], b = C.scale(A[0][1], 1 / z0), c = C.scale(A[1][0], z0), d = A[1][1], den = C.add(C.add(a, b), C.add(c, d));
    const det = C.sub(C.mul(A[0][0], A[1][1]), C.mul(A[0][1], A[1][0]));
    return [[C.div(C.sub(C.add(a, b), C.add(c, d)), den), C.div(C.scale(det, 2), den)],
      [C.div([2, 0], den), C.div(C.sub(C.add(b, d), C.add(a, c)), den)]];
  }
  function sToAbcd(S, z0) {
    const [[s11, s12], [s21, s22]] = S, two = C.scale(s21, 2), x = C.mul(s12, s21);
    if (!(C.abs(s21) > 0)) fail('A two-port with no transmission from port 1 to port 2 has no ABCD form.');
    const p1 = C.add(ONE, s11), m1 = C.sub(ONE, s11), p2 = C.add(ONE, s22), m2 = C.sub(ONE, s22);
    return [[C.div(C.add(C.mul(p1, m2), x), two), C.scale(C.div(C.sub(C.mul(p1, p2), x), two), z0)],
      [C.scale(C.div(C.sub(C.mul(m1, m2), x), two), 1 / z0), C.div(C.add(C.mul(m1, p2), x), two)]];
  }
  // input reflection coefficient with reflection gl at port 2 (both against the reference resistance of S)
  const gammaIn = (S, gl) => C.add(S[0][0], C.div(C.mul(C.mul(S[0][1], S[1][0]), gl), C.sub(ONE, C.mul(S[1][1], gl))));
  // largest singular value of S: a passive network never exceeds 1
  function passivity(S) {
    const sq = c => c[0] * c[0] + c[1] * c[1], h11 = sq(S[0][0]) + sq(S[1][0]), h22 = sq(S[0][1]) + sq(S[1][1]);
    const h12 = C.add(C.mul(C.conj(S[0][0]), S[0][1]), C.mul(C.conj(S[1][0]), S[1][1]));
    return Math.sqrt((h11 + h22) / 2 + Math.sqrt((h11 - h22) * (h11 - h22) / 4 + sq(h12)));
  }
  const reciprocity = S => C.abs(C.sub(S[0][1], S[1][0]));

  // a Touchstone version 1 two-port file (.s2p, S parameters) -> { z0, unit, format, rows: [{ f MHz, S }], report }
  function fromTouchstone(text) {
    const s = scan(text);
    if (s.kind !== 'touchstone') fail('Two-port data needs a Touchstone option line (for example "# MHz S RI R 50") and nine numbers per row.');
    if (s.rows.every(v => v.length === 3)) fail('This is a one-port file (.s1p); a two-port file (.s2p) is needed here.');
    if (s.opt.param !== 'S') fail('Two-port files must hold S parameters; this one holds ' + s.opt.param + '.');
    let prev = null, worst = 0, rec = 0;
    const rows = s.rows.map((v, i) => {
      const n = i + 1;
      if (v.length !== 9) fail('The two-port data: row ' + n + ' has ' + v.length + ' values; a two-port row is frequency and four complex values (9 numbers); noise data is not supported.');
      const f = rowFreq(v[0], s.unit, n, prev); prev = f;
      const c = k => complexOf(v[k], v[k + 1], s.opt.format).slice(0, 2);
      const S = [[c(1), c(5)], [c(3), c(7)]];                    // the file's order is S11 S21 S12 S22
      const sv = passivity(S);
      if (!(sv <= 1 + ROUND)) fail('The two-port data: row ' + n + ' (' + sig(f, 9) + ' MHz): S has largest singular value ' + sig(sv, 4) + ', above 1.' + NOT_REPAIRED);
      worst = Math.max(worst, sv); rec = Math.max(rec, reciprocity(S));
      return { f, S };
    });
    return { z0: s.opt.z0, unit: s.unit, format: s.opt.format, rows,
      report: { rows: rows.length, fMin: rows[0].f, fMax: rows[rows.length - 1].f, passivity: worst, reciprocity: rec } };
  }
  // S at f: straight lines on each S parameter between rows (two passive rows stay passive in between), nothing outside
  function at(tp, f) {
    const r = tp.rows, n = r.length, a = r[0], b = r[n - 1];
    if (!(f >= a.f * (1 - ROUND) && f <= b.f * (1 + ROUND))) fail('The two-port data covers ' + span(a.f, b.f) + '; ' + mhz(f, a.f, b.f) + ' MHz is outside it. Measured data is not extrapolated.');
    if (f <= a.f) return a.S;
    if (f >= b.f) return b.S;
    let k = 1; while (r[k].f < f) k++;
    if (r[k].f === f) return r[k].S;
    const lo = r[k - 1], hi = r[k], t = (f - lo.f) / (hi.f - lo.f), mix = (p, q) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    return [[mix(lo.S[0][0], hi.S[0][0]), mix(lo.S[0][1], hi.S[0][1])], [mix(lo.S[1][0], hi.S[1][0]), mix(lo.S[1][1], hi.S[1][1])]];
  }
  // What port 1 shows with the impedance zl (ohm) across port 2: z (ohm), gamma (against tp.z0) and the share of the
  // power entering port 1 that reaches zl. Differential quantities only: no common-mode path is added or removed.
  function embed(tp, f, zl) {
    const S = at(tp, f), z0 = tp.z0, gl = C.div(C.sub(zl, [z0, 0]), C.add(zl, [z0, 0])), g = gammaIn(S, gl);
    const sq = c => c[0] * c[0] + c[1] * c[1], pin = 1 - sq(g), pl = sq(S[1][0]) * (1 - sq(gl)) / sq(C.sub(ONE, C.mul(S[1][1], gl)));
    return { z: C.scale(C.div(C.add(ONE, g), C.sub(ONE, g)), z0), gamma: g, z0, efficiency: pin > 0 ? pl / pin : NaN };
  }

  root.SWFeed = { LIMITS, FeedError, checkTable, zAt, covers, describe, gaps, gapText, toText, fromText, decimate,
    net: { C, series, shunt, transformer, line, cascade, zin, efficiency, abcdToS, sToAbcd, gammaIn, passivity, reciprocity, fromTouchstone, at, embed } };
})(typeof globalThis !== 'undefined' ? globalThis : self);
