/* Sommerwire — by ON9PK Koen Van den Heuvel. Upstream material: Unlicense. Original RF.Guru fork contributions: Apache-2.0. See repository LICENSE for scope and earlier grants. */
/* RF.Guru low-band EFHW inverted-L examples (EFHW16080 and EFHW8040) and the EFOC29 flat top (further down).
 *
 * Sourced (RF.Guru pages, retrieved 2026-11-26):
 *   EFHW16080: integrated 68:1 unun, ~82 m 2 mm wire, "~18–20 m vertical + remainder horizontal",
 *              horizontal >= 15 m above ground, feedpoint >= 1 m, "the coax shield forms the counterpoise",
 *              high-CMR choke ~8 m from the feedpoint.
 *   EFHW8040:  integrated 70:1 unun, 41 m 2 mm wire, horizontal 10–15 m above ground, feedpoint >= 1 m
 *              (best 2–5 m), common-mode choke ~4 m from the feedpoint.
 * Band frequencies (bands, MHz): the app calculates every listed band after each full calculation.
 * Soil (eps, sigma): both use lower-conductivity soil, εr 5, 1 mS/m (Sommerfeld).
 * EFHW8040 horizontal trim (horiz): with the vertical (12.5 m, feedpoint 1 m, bend 13.5 m), the 4 m shield ending at
 *   1 m and 70:1 fixed, length alone cannot centre both SWR dips (the 40 m dip sits at about 2.06 times the 80 m dip).
 *   28.36 m minimises the larger SWR at 3.65 and 7.1 MHz at 1 cm steps (2.45 / 2.45; dips 3.522 and 7.260 MHz on
 *   a 1 kHz scan). The supplied 41 m (28.5 m horizontal) gives 2.66 / 2.22.
 * EFHW16080 heights (feed, bend): 82 m total, 8 m shield ending at 0.5 m and 68:1 fixed; engine grid search of
 *   feedpoint 1–4 m and bend 10–16 m (0.5 m coarse, then 0.1 m fine around the best) for the lowest larger SWR at
 *   1.85 and 3.65 MHz: feedpoint 3.7 m, bend 16 m gives 4.43 / 1.87 (dips 1.740 and 3.594 MHz). The bend is on the
 *   16 m cap; the 1.85 MHz SWR spans only 4.43–4.53 over the grid, so the fixed length dominates. The former
 *   feedpoint 1 m, bend 17 m gave 4.44 / 1.87 on this soil and 6.02 / 2.26 on average soil (εr 13, 5 mS/m).
 * Representative (chosen inside the sourced ranges, adjustable): feedpoint height, bend height, the
 * coax route, the shield radius and the soil. Not modelled: XLPE insulation (thickness not published),
 * transformer loss and parasitics (ideal n:1 impedance transformer), the optional ground stake (a wire
 * into the soil would switch the impedance solve to the perfect mirror), the choke's finite impedance
 * (an ideal choke = open end of the shield wire), sag and nearby objects.
 *
 * Wires: 1 vertical radiator (feed -> bend), 2 horizontal radiator (+X), 3 coax shield exterior from the
 * feedpoint to the choke (-Y, sloping down, all above the soil). Source at w1b = the gap between the
 * transformer's antenna terminal (radiator) and its return terminal (shield).
 */
(function (root) {
  const fm = v => String(+v.toFixed(4));
  const SRC = {
    article: 'https://shop.rf.guru/pages/why-rf-guru-recommends-only-inverted-l-for-160-80m-and-80m-40m-with-68-70-1-transformers-for-end-fed-antennas',
    p16080: 'https://shop.rf.guru/products/2024-efhw16080-4000',
    o16080: 'https://shop.rf.guru/pages/efhw16080-inverted-l-technical-overview',
    p8040: 'https://shop.rf.guru/products/2024-efhw8040-4000'
  };
  // total: sourced radiator wire length; horiz: modelled horizontal length when trimmed (else total minus the vertical);
  // feed/bend: heights (m); choke: shield length to the choke; chokeZ: its height; bands: default calculation frequencies (MHz)
  const RFGURU_EFHW = {
    '16080': { name: 'RF.Guru EFHW16080 inverted-L, 160/80 m, 68:1', freq: 1.85, bands: [1.85, 3.65], ratio: 68, total: 82, feed: 3.7, bend: 16, choke: 8, chokeZ: 0.5, eps: 5, sigma: 0.001,
      sourced: '68:1 unun, ~82 m 2 mm wire, ~18–20 m vertical with the remainder horizontal and high (horizontal at least 15 m), feedpoint at least 1 m, coax shield as the counterpoise with a high-CMR choke about 8 m from the feedpoint (' + SRC.p16080 + ', ' + SRC.o16080 + ')',
      chosen: 'feedpoint 3.7 m and bend 16 m (12.3 m vertical, 69.7 m horizontal at 16 m, the mast height cap); this custom vertical length is below the published ~18–20 m range',
      trim: 'the full supplied 82 m is kept. The feedpoint (1–4 m) and bend (10–16 m) heights were searched on this soil for the lowest larger SWR at 1.85 and 3.65 MHz: 3.7 m and 16 m give 4.43 at 1.85 and 1.87 at 3.65 MHz (dips near 1.740 and 3.594 MHz). The bend sits on the 16 m cap and the 160 m SWR hardly moves with height (4.43–4.53 over the searched range), so the wire length, not the heights, keeps the 160 m dip below the band' },
    '8040': { name: 'RF.Guru EFHW8040 inverted-L, 80/40 m, 70:1', freq: 3.65, bands: [3.65, 7.1], ratio: 70, total: 41, horiz: 28.36, feed: 1, bend: 13.5, choke: 4, chokeZ: 1, eps: 5, sigma: 0.001,
      sourced: '70:1 unun, 41 m 2 mm wire, horizontal 10–15 m above ground, feedpoint at least 1 m and best 2–5 m, common-mode choke about 4 m from the feedpoint (' + SRC.p8040 + ')',
      chosen: 'feedpoint 1 m and bend 13.5 m (12.5 m vertical, 28.36 m horizontal at 13.5 m, inside the published 10–15 m range)',
      trim: 'the horizontal wire is set to 28.36 m (40.86 m in all, 14 cm less than the supplied 41 m): the length alone cannot put both SWR dips on 3.65 and 7.1 MHz (the 40 m dip sits at about 2.06 times the 80 m dip), so 28.36 m is the compromise that minimises the larger SWR at both (about 2.45; dips near 3.522 and 7.260 MHz). With the supplied 41 m the SWR is 2.66 at 3.65 and 2.22 at 7.1 MHz. No reactive components were added' }
  };
  function rfGuruEfhwInvL(key) {
    const d = RFGURU_EFHW[key];
    if (!d) throw new Error('Unknown RF.Guru EFHW example: ' + key);
    const vert = d.bend - d.feed, horiz = d.horiz != null ? d.horiz : d.total - vert;
    const dy = Math.sqrt(d.choke * d.choke - (d.feed - d.chokeZ) ** 2);
    const w = (a, b, r) => ({ x1: fm(a[0]), y1: fm(a[1]), z1: fm(a[2]), x2: fm(b[0]), y2: fm(b[1]), z2: fm(b[2]), r: String(r), seg: '-1' });
    return {
      name: d.name, freq: d.freq, bands: d.bands.slice(),
      wires: [w([0, 0, d.feed], [0, 0, d.bend], 1), w([0, 0, d.bend], [horiz, 0, d.bend], 1), w([0, 0, d.feed], [0, -dy, d.chokeZ], 5)],
      sources: [{ pos: 'w1b', phase: 0, mag: 1, ratio: d.ratio }], loads: [],
      ground: { type: 2, height: 0, eps: d.eps, sigma: d.sigma }, material: 1, z0: 50,
      comment: 'Sourced from RF.Guru: ' + d.sourced + '. Background: ' + SRC.article + ' (ratio follows the installed load; ' + d.ratio + ':1 is an impedance ratio, ideal turns ratio about ' + Math.sqrt(d.ratio).toFixed(2) + ':1). ' +
        'Representative, adjustable: ' + d.chosen + '; wire 3 is the outside of the coax shield, ' + d.choke + ' m from the feedpoint down to ' + d.chokeZ + ' m at the choke, which is modelled as an ideal choke (open end); shield radius 5 mm, lower-conductivity soil (εr ' + d.eps + ', ' + d.sigma * 1000 + ' mS/m). ' +
        'Balun ' + d.ratio + ':1 is an ideal lossless transformer: the SWR is the 50 Ω side, "At the antenna" is the wire end. Not modelled: XLPE insulation, transformer loss, choke impedance, the optional ground stake (it would touch the soil and switch the impedance to the perfect mirror), sag and nearby objects. RF.Guru advises measuring and fine-tuning on site (trim wire 2 to move the dips): ' + d.trim + '. Calculated by default at ' + d.bands.join(' and ') + ' MHz. No measured SWR or loss is implied.'
    };
  }
  // wire roles, for tests and documentation only (kept out of the model so editing wires cannot desync it)
  rfGuruEfhwInvL.ROLES = ['radiator', 'radiator', 'return'];
  root.RFGURU_EFHW = RFGURU_EFHW;
  root.rfGuruEfhwInvL = rfGuruEfhwInvL;

  /* RF.Guru EFOC29 end-fed off-centre wire, 80-10 m, integrated 4:1 unun, coax-counterpoise version, flat top.
   * Sourced (RF.Guru product page and installation guide, retrieved 2026-11-27):
   *   29 m radiator starting dimension (the wire is supplied longer for fold-back tuning); integrated 4:1 unun;
   *   flat top: the 29 m in a straight horizontal span, feedpoint about 7-18 m; a "7-8 m reference installation";
   *   about the first 12 m of coax exterior is the intended return path, ended by the first choke at about 12 m;
   *   near-resonant on 80, 40, 20, 17, 12 and 10 m; 60 m needs a tuner, 30 and 15 m may need one;
   *   typical installed VSWR below 2.5:1 on the supported bands and below about 3:1 on 80 m (setup targets).
   * Assumed (not published on those pages, labelled in the comment, adjustable): feedpoint and flat top 8 m (the
   *   reference height), the coax route (straight, perpendicular to the radiator, sloping down to 2 m at the
   *   choke), wire radius 1 mm, shield radius 3.6 mm, the soil (εr 5, 1 mS/m, as the EFHW examples), copper.
   * Modelled geometry (2026-11-28, from the maintainer's model; literal endpoints, as the editor shows them):
   *   wire 1 (0,0,8) to (29.7,0,8), radius 1 mm; wire 2 (0,0,8) to (0,-10.3923,2), radius 3.6 mm; both seg -1.
   *   The 29.7 m radiator is the modelled length, not the nominal 29 m product figure; the choke is ideal (open end
   *   of the shield wire); no matching to a measurement.
   * Wires: 1 radiator (+X), 2 coax shield exterior from the feedpoint to the choke (-Y). Source at w1b. */
  const EFOC_SRC = { product: 'https://shop.rf.guru/products/efoc29', guide: 'https://shop.rf.guru/pages/efoc29-antenna-installation-guide' };
  // bands: one calculation frequency per band 80-10 m except 60 m (MHz): 80 m at the guide's 3.6 MHz target, the others
  // at IARU Region 1 band midpoints except 10 m (28.5 MHz, the lower part where the guide places its resonance). 30 m
  // (10.125 MHz) and 15 m are included although RF.Guru says they may need a tuner; 60 m needs one and is left out.
  // total: the nominal 29 m starting dimension RF.Guru publishes; modelled: the radiator length actually in the model
  // (29.7 m, the maintainer's modelled geometry). dy: the literal shield run (10.3923 m, with the 6 m drop ~12 m of shield).
  const RFGURU_EFOC29 = { name: 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, flat top', ratio: 4, total: 29, modelled: '29.7', feed: 8, choke: 12, chokeZ: 2,
    dy: '10.3923', rWire: 1, rShield: 3.6, eps: 5, sigma: 0.001, bands: [3.6, 7.1, 10.125, 14.175, 18.118, 21.225, 24.94, 28.5] };
  function rfGuruEfoc29() {
    const d = RFGURU_EFOC29, f = String(d.feed), z = String(d.chokeZ);
    // literal endpoint strings, exactly as the editor shows them
    const w = (x1, y1, z1, x2, y2, z2, r) => ({ x1, y1, z1, x2, y2, z2, r: String(r), seg: '-1' });
    return {
      name: d.name, freq: d.bands[0], bands: d.bands.slice(),
      wires: [w('0', '0', f, d.modelled, '0', f, d.rWire), w('0', '0', f, '0', '-' + d.dy, z, d.rShield)],
      sources: [{ pos: 'w1b', phase: 0, mag: 1, ratio: d.ratio }], loads: [],
      ground: { type: 2, height: 0, eps: d.eps, sigma: d.sigma }, material: 1, z0: 50,
      comment: 'Sourced from RF.Guru (' + EFOC_SRC.product + ', ' + EFOC_SRC.guide + '): ' + d.total + ' m radiator starting dimension (nominal product figure; the wire is supplied longer for fold-back tuning), integrated 4:1 unun, flat top in one straight horizontal span with the feedpoint about 7-18 m up (7-8 m reference installation), and in the coax-counterpoise version about the first 12 m of coax exterior as the return path, ended by the first choke at about 12 m. ' +
        'Modelled geometry, not the nominal product figure: wire 1 is ' + d.modelled + ' m long (0,0,' + f + ') to (' + d.modelled + ',0,' + f + '). Assumed, not published there (adjustable): feedpoint and flat top at ' + d.feed + ' m; wire 2 is the outside of the coax shield, (0,0,' + f + ') to (0,-' + d.dy + ',' + z + '), about ' + d.choke + ' m straight from the feedpoint, perpendicular to the radiator and sloping down to ' + d.chokeZ + ' m at the choke, which is an ideal boundary (open end of the shield wire, no finite choke impedance and no coax beyond it); wire radius ' + d.rWire + ' mm, shield radius ' + d.rShield + ' mm, copper, lower-conductivity soil (εr ' + d.eps + ', ' + d.sigma * 1000 + ' mS/m). ' +
        'Balun 4:1 is an ideal lossless transformer: the SWR is the 50 Ω side, "At the antenna" is the wire end. The ' + d.modelled + ' m is not trimmed to any measured target. Not modelled: XLPE insulation, transformer loss and parasitics, the choke impedance, the station-side coax, the zig-zag or near-ground coax routes, the separate 13 m wire counterpoise version, the inverted-L and inverted-U layouts (the sloper is a separate example), sag and nearby objects. ' +
        'RF.Guru gives near resonance on 80, 40, 20, 17, 12 and 10 m (60 m needs a tuner, 30 and 15 m may), and a typical installed SWR below 2.5 (below about 3 on 80 m) as a setup target, not a guarantee; RF.Guru advises measuring and tuning the installed antenna by folding back the surplus wire. ' +
        'Calculated by default at ' + d.bands.join(', ').replace(/, (?=[^,]*$)/, ' and ') + ' MHz (80 m at the guide\'s 3.6 MHz target, 10 m in its lower part, the others at band centre). No measured SWR or match is implied.'
    };
  }
  /* RF.Guru EFOC29 sloper: a separate example, same wire, unun, soil, bands and view as the flat top. Modelling assumptions
   * (not an installation prescription): feedpoint 10 m up, the 29.7 m modelled radiator sloping straight down in +X to
   * 4 m at its far end (horizontal projection sqrt(29.7^2 - 6^2) = 29.087626 m), radius 1 mm; the coax-shield return
   * follows the flat top's convention: perpendicular to the radiator (-Y), 12 m long, from the 10 m feedpoint down to an
   * ideal choke boundary at 2 m (horizontal run sqrt(12^2 - 8^2) = 8.944272 m), radius 3.6 mm. Literal endpoints. */
  const RFGURU_EFOC29_SLOPER = { name: 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, sloper', feed: 10, far: 4, dx: '29.087626', dy: '8.944272' };
  function rfGuruEfoc29Sloper() {
    const d = RFGURU_EFOC29, s = RFGURU_EFOC29_SLOPER, f = String(s.feed), z = String(d.chokeZ);
    const w = (x1, y1, z1, x2, y2, z2, r) => ({ x1, y1, z1, x2, y2, z2, r: String(r), seg: '-1' });
    const flat = rfGuruEfoc29();
    return Object.assign(flat, {
      name: s.name,
      wires: [w('0', '0', f, s.dx, '0', String(s.far), d.rWire), w('0', '0', f, '0', '-' + s.dy, z, d.rShield)],
      comment: 'RF.Guru EFOC29 as a sloper, sourced as the flat top (' + EFOC_SRC.product + ', ' + EFOC_SRC.guide + '): nominal ' + d.total + ' m radiator starting dimension, integrated 4:1 unun, about the first 12 m of coax exterior as the return path up to the first choke; RF.Guru lists a sloper among the layouts. ' +
        'Modelling assumptions, not an installation prescription (adjustable): feedpoint at ' + f + ' m; wire 1 is the ' + d.modelled + ' m modelled radiator (not the nominal figure), (0,0,' + f + ') to (' + s.dx + ',0,' + s.far + '), sloping straight down to ' + s.far + ' m at the far end, radius ' + d.rWire + ' mm; ' +
        'wire 2 is the outside of the coax shield, ' + d.choke + ' m from the feedpoint, (0,0,' + f + ') to (0,-' + s.dy + ',' + z + '), perpendicular to the radiator and sloping down to ' + z + ' m at the choke, which is an ideal boundary (open end of the shield wire), radius ' + d.rShield + ' mm; copper, lower-conductivity soil (εr ' + d.eps + ', ' + d.sigma * 1000 + ' mS/m). ' +
        'Balun 4:1 is an ideal lossless transformer: the SWR is the 50 Ω side, "At the antenna" is the wire end. Not modelled: XLPE insulation, transformer loss and parasitics, the choke impedance, the station-side coax, the support, sag and nearby objects. ' +
        'Calculated by default at the same eight frequencies as the flat top, ' + d.bands.join(', ').replace(/, (?=[^,]*$)/, ' and ') + ' MHz. No measured SWR or match is implied.'
    });
  }
  rfGuruEfoc29.ROLES = ['radiator', 'return'];
  /* RF.Guru EFOC29 inverted-L with the vertical drop at the FAR end: a separate example beside the flat top and the
   * sloper. Sourced (RF.Guru installation guide, retrieved 2026-11-28): inverted-L with a 26-28 m radiator, about
   * 7-12 m vertical and 15-20 m horizontal, the bottom roughly 3-5 m up. Model assumption (not optimized, not measured
   * installation guidance): feedpoint and horizontal wire at 10 m, 20 m horizontal (0,0,10) to (20,0,10), then the 7 m
   * vertical at the far end (not the feed end) down to (20,0,3): 27 m radiator, 1 mm. The return is the sloper's 12 m
   * coax shield, (0,0,10) to (0,-8.944272,2), 3.6 mm. Source w1b: the feedpoint, the radiator/return junction, not the
   * bend. Same 4:1, soil, H + V view and eight bands as the flat top. Literal endpoints. */
  const RFGURU_EFOC29_FAR_END_L = { name: 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, inverted L, far-end drop', feed: 10, horiz: 20, bottom: 3, vert: 7, total: 27 };
  function rfGuruEfoc29FarEndL() {
    const d = RFGURU_EFOC29, s = RFGURU_EFOC29_SLOPER, L = RFGURU_EFOC29_FAR_END_L, f = String(L.feed), h = String(L.horiz), b = String(L.bottom), z = String(d.chokeZ);
    const w = (x1, y1, z1, x2, y2, z2, r) => ({ x1, y1, z1, x2, y2, z2, r: String(r), seg: '-1' });
    return Object.assign(rfGuruEfoc29(), {
      name: L.name,
      wires: [w('0', '0', f, h, '0', f, d.rWire), w(h, '0', f, h, '0', b, d.rWire), w('0', '0', f, '0', '-' + s.dy, z, d.rShield)],
      comment: 'RF.Guru EFOC29 as an inverted L with the vertical section at the far end, not at the feed end, sourced as the flat top (' + EFOC_SRC.product + ', ' + EFOC_SRC.guide + '): integrated 4:1 unun, about the first 12 m of coax exterior as the return path up to the first choke; the guide gives the inverted L as a 26-28 m radiator, about 7-12 m vertical and 15-20 m horizontal, the bottom about 3-5 m up. ' +
        'Model assumption, not optimized and not measured installation guidance (adjustable): feedpoint and horizontal wire at ' + f + ' m; wire 1 is the ' + h + ' m horizontal, (0,0,' + f + ') to (' + h + ',0,' + f + '); wire 2 is the ' + L.vert + ' m vertical at the far end, (' + h + ',0,' + f + ') to (' + h + ',0,' + b + '), so the radiator is ' + L.total + ' m, radius ' + d.rWire + ' mm; ' +
        'wire 3 is the outside of the coax shield, as in the sloper, ' + d.choke + ' m from the feedpoint, (0,0,' + f + ') to (0,-' + s.dy + ',' + z + '), perpendicular to the horizontal wire and sloping down to ' + z + ' m at the choke, which is an ideal boundary (open end of the shield wire), radius ' + d.rShield + ' mm; source at the feedpoint (the radiator/return junction), not at the bend; copper, lower-conductivity soil (εr ' + d.eps + ', ' + d.sigma * 1000 + ' mS/m). ' +
        'Balun 4:1 is an ideal lossless transformer: the SWR is the 50 Ω side, "At the antenna" is the wire end. No length was trimmed or optimized. Not modelled: XLPE insulation, transformer loss and parasitics, the choke impedance, the station-side coax, the supports, sag and nearby objects. ' +
        'Calculated by default at the same eight frequencies as the flat top, ' + d.bands.join(', ').replace(/, (?=[^,]*$)/, ' and ') + ' MHz. No measured SWR or match is implied.'
    });
  }
  rfGuruEfoc29FarEndL.ROLES = ['radiator', 'radiator', 'return'];
  rfGuruEfoc29.farEndL = rfGuruEfoc29FarEndL;
  root.RFGURU_EFOC29_FAR_END_L = RFGURU_EFOC29_FAR_END_L;
  /* RF.Guru EFOC29 inverted U: a separate example beside the flat top, the sloper and the far-end inverted L. Sourced
   * (RF.Guru installation guide, retrieved 2026-11-28): inverted U with a 25-28 m radiator, about 6-10 m on each
   * vertical side, 10-16 m across the top, feedpoint about 5-7 m up. Explicit starting model, not optimized and not
   * measured installation guidance: (0,0,6) -> (0,0,12) -> (14,0,12) -> (14,0,6), 6 + 14 + 6 = 26 m, 1 mm; fed at the
   * bottom of the first leg (w1b); the 12 m coax-shield return perpendicular to the span (-Y) from the 6 m feedpoint
   * down to the ideal choke boundary at 2 m, horizontal run sqrt(12^2 - 4^2) = 11.313708 m, 3.6 mm. Same 4:1, soil,
   * H + V view and eight bands as the flat top. Literal endpoints. */
  const RFGURU_EFOC29_INV_U = { name: 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, inverted U', feed: 6, top: 12, span: 14, total: 26, dy: '11.313708' };
  function rfGuruEfoc29InvertedU() {
    const d = RFGURU_EFOC29, U = RFGURU_EFOC29_INV_U, f = String(U.feed), t = String(U.top), x = String(U.span), z = String(d.chokeZ), leg = U.top - U.feed;
    const w = (x1, y1, z1, x2, y2, z2, r) => ({ x1, y1, z1, x2, y2, z2, r: String(r), seg: '-1' });
    return Object.assign(rfGuruEfoc29(), {
      name: U.name,
      wires: [w('0', '0', f, '0', '0', t, d.rWire), w('0', '0', t, x, '0', t, d.rWire), w(x, '0', t, x, '0', f, d.rWire), w('0', '0', f, '0', '-' + U.dy, z, d.rShield)],
      comment: 'RF.Guru EFOC29 as an inverted U, sourced as the flat top (' + EFOC_SRC.product + ', ' + EFOC_SRC.guide + '): integrated 4:1 unun, about the first 12 m of coax exterior as the return path up to the first choke; the guide gives the inverted U as a 25-28 m radiator, about 6-10 m on each vertical side, 10-16 m across the top and the feedpoint about 5-7 m up. ' +
        'Explicit starting model, not optimized and not measured installation guidance (adjustable): fed at the bottom of the first leg, ' + f + ' m up; wire 1 is the first leg, (0,0,' + f + ') to (0,0,' + t + '), ' + leg + ' m; wire 2 the ' + x + ' m top, (0,0,' + t + ') to (' + x + ',0,' + t + '); wire 3 the second leg, (' + x + ',0,' + t + ') to (' + x + ',0,' + f + '), ' + leg + ' m; so the radiator is ' + U.total + ' m, radius ' + d.rWire + ' mm; ' +
        'wire 4 is the outside of the coax shield, ' + d.choke + ' m from the feedpoint, (0,0,' + f + ') to (0,-' + U.dy + ',' + z + '), perpendicular to the span and sloping down to ' + z + ' m at the choke (horizontal run √(12² − 4²)), which is an ideal boundary (open end of the shield wire), radius ' + d.rShield + ' mm; copper, lower-conductivity soil (εr ' + d.eps + ', ' + d.sigma * 1000 + ' mS/m). ' +
        'Balun 4:1 is an ideal lossless transformer: the SWR is the 50 Ω side, "At the antenna" is the wire end. No length was trimmed or optimized. Not modelled: XLPE insulation, transformer loss and parasitics, the choke impedance, the station-side coax, the supports, sag and nearby objects. ' +
        'Calculated by default at the same eight frequencies as the flat top, ' + d.bands.join(', ').replace(/, (?=[^,]*$)/, ' and ') + ' MHz. No measured SWR or match is implied.'
    });
  }
  rfGuruEfoc29InvertedU.ROLES = ['radiator', 'radiator', 'radiator', 'return'];
  rfGuruEfoc29.invertedU = rfGuruEfoc29InvertedU;
  root.RFGURU_EFOC29_INV_U = RFGURU_EFOC29_INV_U;
  /* RF.Guru EFOC29 inverted-L with the vertical at the FEED end: a separate example beside the flat top, the sloper, the
   * far-end inverted L and the inverted U (it replaces none of them). The geometry is the user-confirmed linked model,
   * kept with its literal endpoints, a model assumption and not a measurement: the 8 m vertical rises from the feedpoint,
   * (0,0,4) to (0,0,12), then the 21 m horizontal (0,0,12) to (21,0,12): 29 m radiator, 1 mm; the coax-shield return
   * (0,0,4) to (0,-12.65,1), 3.6 mm, about 13.0 m as linked (not the 12 m of the other presets), ending at an ideal choke
   * boundary 1 m up. Source w1b: the 4 m feedpoint, the radiator/return junction. Same 4:1, soil (type 2, εr 5,
   * 1 mS/m), copper, 50 Ω, H + V view and eight bands as the flat top; no loads, lines, objects, insulation or boom. */
  const RFGURU_EFOC29_FEED_END_L = { name: 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, inverted L, feed-end vertical', feed: 4, top: 12, horiz: 21, vert: 8, total: 29,
    dy: '12.65', chokeZ: 1 };
  function rfGuruEfoc29FeedEndL() {
    const d = RFGURU_EFOC29, L = RFGURU_EFOC29_FEED_END_L, f = String(L.feed), t = String(L.top), h = String(L.horiz), z = String(L.chokeZ);
    const w = (x1, y1, z1, x2, y2, z2, r) => ({ x1, y1, z1, x2, y2, z2, r: String(r), seg: '-1' });
    const shield = Math.hypot(+L.dy, L.feed - L.chokeZ).toFixed(2);
    return Object.assign(rfGuruEfoc29(), {
      name: L.name,
      wires: [w('0', '0', f, '0', '0', t, d.rWire), w('0', '0', t, h, '0', t, d.rWire), w('0', '0', f, '0', '-' + L.dy, z, d.rShield)],
      comment: 'RF.Guru EFOC29 as an inverted L with the vertical section at the feed end, rising from the feedpoint to the horizontal (the far-end drop is a separate example), sourced as the flat top (' + EFOC_SRC.product + ', ' + EFOC_SRC.guide + '): integrated 4:1 unun, the coax exterior as the return path up to the first choke; the guide lists the inverted L among the layouts. ' +
        'Linked model geometry, literal endpoints, model assumptions and not measured installation guidance (adjustable): wire 1 is the ' + L.vert + ' m vertical at the feed end, (0,0,' + f + ') to (0,0,' + t + '); wire 2 the ' + h + ' m horizontal, (0,0,' + t + ') to (' + h + ',0,' + t + '); so the radiator is ' + L.total + ' m, radius ' + d.rWire + ' mm; ' +
        'wire 3 is the outside of the coax shield, (0,0,' + f + ') to (0,-' + L.dy + ',' + z + '), about ' + shield + ' m as linked, perpendicular to the horizontal wire and sloping down to ' + z + ' m at the choke, which is an ideal boundary (open end of the shield wire), radius ' + d.rShield + ' mm; source at the ' + f + ' m feedpoint (the bottom of the vertical, the radiator/return junction); copper, real Sommerfeld lower-conductivity soil (εr ' + d.eps + ', ' + d.sigma * 1000 + ' mS/m). ' +
        'Balun 4:1 is an ideal lossless transformer: the SWR is the 50 Ω side, "At the antenna" is the wire end. No length was trimmed or optimized. Not modelled: XLPE insulation, transformer loss and parasitics, the choke impedance, the station-side coax, the supports, sag and nearby objects. ' +
        'Calculated by default at the same eight frequencies as the flat top, ' + d.bands.join(', ').replace(/, (?=[^,]*$)/, ' and ') + ' MHz. No measured SWR or match is implied.'
    });
  }
  rfGuruEfoc29FeedEndL.ROLES = ['radiator', 'radiator', 'return'];
  rfGuruEfoc29.feedEndL = rfGuruEfoc29FeedEndL;
  root.RFGURU_EFOC29_FEED_END_L = RFGURU_EFOC29_FEED_END_L;
  // reached through rfGuruEfoc29 so every page context that has the flat top also has the sloper
  rfGuruEfoc29.sloper = rfGuruEfoc29Sloper;
  root.RFGURU_EFOC29_SLOPER = RFGURU_EFOC29_SLOPER;
  root.RFGURU_EFOC29 = RFGURU_EFOC29;
  root.rfGuruEfoc29 = rfGuruEfoc29;
})(typeof globalThis !== 'undefined' ? globalThis : self);
