/* Sommerwire — by ON9PK Koen Van den Heuvel. Upstream material: Unlicense. Original RF.Guru fork contributions: Apache-2.0. See repository LICENSE for scope and earlier grants. */
/* RF.Guru low-band EFHW inverted-L examples (EFHW16080 and EFHW8040), their monoband variants for 160, 80 and 40 m,
 * and the EFOC29 flat top (further down).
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
 * EFHW16080 current layout: user-selected 26.00 m mast, with a 3.70 m feedpoint, 22.30 m vertical and
 *   59.70 m horizontal. The feedpoint and full 82 m radiator are retained from the previous layout.
 * EFHW16080 historical height study: 82 m total, 8 m shield ending at 0.5 m and 68:1 fixed; engine grid search of
 *   feedpoint 1–4 m and bend 10–16 m (0.5 m coarse, then 0.1 m fine around the best) for the lowest larger SWR at
 *   1.85 and 3.65 MHz: feedpoint 3.7 m, bend 16 m gives 4.43 / 1.87 (dips 1.740 and 3.594 MHz). The bend is on the
 *   16 m cap; the 1.85 MHz SWR spans only 4.43–4.53 over the grid, so the fixed length dominates. The former
 *   feedpoint 1 m, bend 17 m gave 4.44 / 1.87 on this soil and 6.02 / 2.26 on average soil (εr 13, 5 mS/m).
 * Representative and adjustable: feedpoint height, bend height, the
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
    '16080': { name: 'RF.Guru EFHW16080 inverted-L, 160/80 m, 68:1', freq: 1.85, bands: [1.85, 3.65], ratio: 68, total: 82, feed: 3.7, bend: 26, choke: 8, chokeZ: 0.5, eps: 5, sigma: 0.001,
      sourced: '68:1 unun, ~82 m 2 mm wire, ~18–20 m vertical with the remainder horizontal and high (horizontal at least 15 m), feedpoint at least 1 m, coax shield as the counterpoise with a high-CMR choke about 8 m from the feedpoint (' + SRC.p16080 + ', ' + SRC.o16080 + ')',
      chosen: 'user-selected 26.00 m mast with the bend and horizontal wire at 26.00 m above ground, feedpoint at 3.70 m, and 22.30 m vertical plus 59.70 m horizontal. The vertical exceeds the published ~18–20 m range',
      trim: 'the full supplied 82 m is kept. For this fixed layout the model gives SWR 3.87 at 1.85 MHz and 1.47 at 3.65 MHz' },
    '8040': { name: 'RF.Guru EFHW8040 inverted-L, 80/40 m, 70:1', freq: 3.65, bands: [3.65, 7.1], ratio: 70, total: 41, horiz: 28.36, feed: 1, bend: 13.5, choke: 4, chokeZ: 1, eps: 5, sigma: 0.001,
      sourced: '70:1 unun, 41 m 2 mm wire, horizontal 10–15 m above ground, feedpoint at least 1 m and best 2–5 m, common-mode choke about 4 m from the feedpoint (' + SRC.p8040 + ')',
      chosen: 'feedpoint 1 m and bend 13.5 m (12.5 m vertical, 28.36 m horizontal at 13.5 m, inside the published 10–15 m range)',
      trim: 'the horizontal wire is set to 28.36 m (40.86 m in all, 14 cm less than the supplied 41 m): the length alone cannot put both SWR dips on 3.65 and 7.1 MHz (the 40 m dip sits at about 2.06 times the 80 m dip), so 28.36 m is the compromise that minimises the larger SWR at both (about 2.45; dips near 3.522 and 7.260 MHz). With the supplied 41 m the SWR is 2.66 at 3.65 and 2.22 at 7.1 MHz. No reactive components were added' },
    /* Monoband variants (validation/efhw-monoband): each is one of the two presets above with ONLY the horizontal wire
     * shortened, so that the widest contiguous part of the band has SWR <= 2 at 50 ohm (ties: the lower worst in-band
     * SWR, then the smaller change). Band edges: the Belgian allocation (BIPT decision of 24 May 2019): 1.81-2.00,
     * 3.5-3.8 and 7.0-7.2 MHz. freq and bands are the modelled SWR dip, to the kHz. These are model variants, not
     * separate RF.Guru products, and the figures are simulated. */
    '160': { name: 'RF.Guru EFHW16080 monoband inverted-L, 160 m, 68:1', freq: 1.932, bands: [1.932], ratio: 68, total: 82, horiz: 52.13, feed: 3.7, bend: 26, choke: 8, chokeZ: 0.5, eps: 5, sigma: 0.001,
      derived: 'Monoband model variant of the RF.Guru EFHW16080 inverted-L preset, not a separate RF.Guru product: only the horizontal wire is shortened, for 160 m alone.',
      sourced: '68:1 unun, ~82 m 2 mm wire, ~18–20 m vertical with the remainder horizontal and high (horizontal at least 15 m), feedpoint at least 1 m, coax shield as the counterpoise with a high-CMR choke about 8 m from the feedpoint (' + SRC.p16080 + ', ' + SRC.o16080 + ')',
      chosen: 'the EFHW16080 preset layout, a 26.00 m mast with the bend and horizontal wire at 26.00 m, feedpoint at 3.70 m, 22.30 m vertical, and a 52.13 m horizontal (74.43 m in all, 7.57 m cut from the supplied 82 m)',
      trim: 'the 52.13 m horizontal is the 1 cm step with the widest contiguous SWR 2 window inside the Belgian 160 m allocation, 1.81-2.00 MHz: about 104 kHz, 1.880 to 1.984 MHz, with the dip at 1.932 MHz (SWR 1.32). The band is wider than the window: the SWR is 4.11 at 1.81 and 2.38 at 2.00 MHz, and 3 or less from 1.842 MHz up. A longer wire moves the window down by about 2.7 kHz per 10 cm. The unchanged 82 m preset has no SWR 2 window in the band (dip at 1.748 MHz)' },
    '80': { name: 'RF.Guru EFHW8040 monoband inverted-L, 80 m, 70:1', freq: 3.681, bands: [3.681], ratio: 70, total: 41, horiz: 26.66, feed: 1, bend: 13.5, choke: 4, chokeZ: 1, eps: 5, sigma: 0.001,
      derived: 'Monoband model variant of the RF.Guru EFHW8040 inverted-L preset, not a separate RF.Guru product: only the horizontal wire is shortened, for 80 m alone.',
      sourced: '70:1 unun, 41 m 2 mm wire, horizontal 10–15 m above ground, feedpoint at least 1 m and best 2–5 m, common-mode choke about 4 m from the feedpoint (' + SRC.p8040 + ')',
      chosen: 'the EFHW8040 preset layout, feedpoint 1 m and bend 13.5 m (12.5 m vertical), and a 26.66 m horizontal at 13.5 m (39.16 m in all, 1.84 m cut from the supplied 41 m)',
      trim: 'the 26.66 m horizontal is the 1 cm step with the widest contiguous SWR 2 window inside the Belgian 80 m allocation, 3.5-3.8 MHz: about 205 kHz, 3.578 to 3.782 MHz, with the dip at 3.681 MHz (SWR 1.08). The band is wider than the window: the SWR is 3.19 at 3.5 and 2.24 at 3.8 MHz, and 3 or less from 3.511 MHz up. A longer wire moves the window down by about 9.8 kHz per 10 cm. The 28.36 m of the 80/40 m preset gives about 119 kHz inside the band (dip at 3.522 MHz)' },
    '40': { name: 'RF.Guru EFHW8040 monoband inverted-L, 40 m, 70:1', freq: 7.102, bands: [7.102], ratio: 70, total: 41, horiz: 8.13, feed: 1, bend: 13.5, choke: 4, chokeZ: 1, eps: 5, sigma: 0.001,
      derived: 'Monoband model variant of the RF.Guru EFHW8040 inverted-L preset, not a separate RF.Guru product: the horizontal wire is cut to a fundamental half-wave for 40 m alone, so this is a different operating mode from the 80/40 m preset, where 40 m is the second harmonic of the 41 m wire.',
      sourced: '70:1 unun, 41 m 2 mm wire, horizontal 10–15 m above ground, feedpoint at least 1 m and best 2–5 m, common-mode choke about 4 m from the feedpoint (' + SRC.p8040 + ')',
      chosen: 'the EFHW8040 preset layout, feedpoint 1 m and bend 13.5 m (12.5 m vertical), and an 8.13 m horizontal at 13.5 m (20.63 m in all, about half a wavelength on 40 m; 20.37 m cut from the supplied 41 m, so most of this radiator is vertical)',
      trim: 'the 8.13 m horizontal keeps the whole Belgian 40 m allocation, 7.0-7.2 MHz, at SWR 2 or less and is the 1 cm step with the lowest worst in-band SWR: 1.42 at 7.0 and 1.41 at 7.2 MHz, with the dip at 7.102 MHz (SWR 1.06). The SWR 2 window runs past the band, about 6.892 to 7.303 MHz. A longer wire moves the dip down by about 35 kHz per 10 cm. For comparison, the harmonic-size wire at the full supplied 41 m (28.5 m horizontal) has about 75 kHz of SWR 2 inside the band (dip at 7.234 MHz, above the band)' }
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
      comment: (d.derived ? d.derived + ' ' : '') + 'Sourced from RF.Guru: ' + d.sourced + '. Background: ' + SRC.article + ' (ratio follows the installed load; ' + d.ratio + ':1 is an impedance ratio, ideal turns ratio about ' + Math.sqrt(d.ratio).toFixed(2) + ':1). ' +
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
  // All four layouts use the same eight frequencies (MHz), starting at the guide's 3.6 MHz target.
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
  /* RF.Guru EFOC29 sloper: a separate example with the flat top's unun, soil, bands and view. The radiator runs
   * 29.0 m in +X from the 10 m feedpoint to a 4 m far end, 29.61 m end to end, radius 1 mm. The coax-shield return
   * follows the flat top's convention: perpendicular to the radiator (-Y), 12 m long, from the 10 m feedpoint down to an
   * ideal choke boundary at 2 m (horizontal run sqrt(12^2 - 8^2) = 8.944272 m), radius 3.6 mm. Literal endpoints. */
  const RFGURU_EFOC29_SLOPER = { name: 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, sloper', feed: 10, far: 4, dx: '29.0', dy: '8.944272' };
  function rfGuruEfoc29Sloper() {
    const d = RFGURU_EFOC29, s = RFGURU_EFOC29_SLOPER, f = String(s.feed), z = String(d.chokeZ);
    const w = (x1, y1, z1, x2, y2, z2, r) => ({ x1, y1, z1, x2, y2, z2, r: String(r), seg: '-1' });
    const flat = rfGuruEfoc29();
    const radiatorLength = Math.hypot(+s.dx, s.feed - s.far).toFixed(2);
    return Object.assign(flat, {
      name: s.name,
      wires: [w('0', '0', f, s.dx, '0', String(s.far), d.rWire), w('0', '0', f, '0', '-' + s.dy, z, d.rShield)],
      comment: 'RF.Guru EFOC29 as a sloper, sourced as the flat top (' + EFOC_SRC.product + ', ' + EFOC_SRC.guide + '): nominal ' + d.total + ' m radiator starting dimension, integrated 4:1 unun, about the first 12 m of coax exterior as the return path up to the first choke; RF.Guru lists a sloper among the layouts. ' +
        'Modelling assumptions, not an installation prescription (adjustable): feedpoint at ' + f + ' m; wire 1 runs from (0,0,' + f + ') to (' + s.dx + ',0,' + s.far + '), a ' + s.dx + ' m X-run and ' + radiatorLength + ' m end to end, radius ' + d.rWire + ' mm; ' +
        'wire 2 is the outside of the coax shield, ' + d.choke + ' m from the feedpoint, (0,0,' + f + ') to (0,-' + s.dy + ',' + z + '), perpendicular to the radiator and sloping down to ' + z + ' m at the choke, which is an ideal boundary (open end of the shield wire), radius ' + d.rShield + ' mm; copper, lower-conductivity soil (εr ' + d.eps + ', ' + d.sigma * 1000 + ' mS/m). ' +
        'Balun 4:1 is an ideal lossless transformer: the SWR is the 50 Ω side, "At the antenna" is the wire end. Not modelled: XLPE insulation, transformer loss and parasitics, the choke impedance, the station-side coax, the support, sag and nearby objects. ' +
        'Calculated by default at the same frequencies as the flat top, ' + d.bands.join(', ').replace(/, (?=[^,]*$)/, ' and ') + ' MHz. No measured SWR or match is implied.'
    });
  }
  rfGuruEfoc29.ROLES = ['radiator', 'return'];
  // RF.Guru EFOC29 inverted U from the supplied share model. Lengths are 6 + 16 + 7 m for the radiator
  // and 13 m for the coax shield counterpoise, from the feedpoint to the ideal choke boundary.
  const RFGURU_EFOC29_INV_U = { name: 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, inverted U', feed: 6, top: 12, span: 16, far: 5, total: 29,
    dy: '12', choke: 13, chokeZ: 1 };
  function rfGuruEfoc29InvertedU() {
    const d = RFGURU_EFOC29, U = RFGURU_EFOC29_INV_U, f = String(U.feed), t = String(U.top), x = String(U.span), z = String(U.chokeZ);
    const w = (x1, y1, z1, x2, y2, z2, r) => ({ x1, y1, z1, x2, y2, z2, r: String(r), seg: '-1' });
    const flat = rfGuruEfoc29();
    return Object.assign(flat, {
      name: U.name,
      wires: [w('0', '0', f, '0', '0', t, d.rWire), w('0', '0', t, x, '0', t, d.rWire), w(x, '0', t, x, '0', String(U.far), d.rWire), w('0', '0', f, '0', '-' + U.dy, z, d.rShield)],
      ground: { ...flat.ground, nf: 'sommerfeld' }, tls: [], objects: [],
      comment: 'RF.Guru EFOC29 inverted U. Geometry follows the supplied Sommerwire share model. Product and layout background: ' + EFOC_SRC.product + ', ' + EFOC_SRC.guide + '. ' +
        'The ' + U.total + ' m radiator uses three wires of ' + d.rWire + ' mm radius: a ' + (U.top - U.feed) + ' m rise from the ' + f + ' m feedpoint at w1b, a ' + x + ' m span at ' + t + ' m, and a ' + (U.top - U.far) + ' m drop to ' + U.far + ' m. ' +
        'Wire 4 models ' + U.choke + ' m of coax shield as the counterpoise, (0,0,' + f + ') to (0,-' + U.dy + ',' + z + '), radius ' + d.rShield + ' mm. Its open end represents an ideal choke boundary at ' + z + ' m. The model uses copper and Sommerfeld soil (εr ' + d.eps + ', ' + d.sigma * 1000 + ' mS/m). ' +
        'The ideal lossless 4:1 transformer refers SWR to its 50 Ω side. ' +
        'Calculated by default at ' + d.bands.join(', ').replace(/, (?=[^,]*$)/, ' and ') + ' MHz. No measured SWR or match is implied.'
    });
  }
  rfGuruEfoc29InvertedU.ROLES = ['radiator', 'radiator', 'radiator', 'return'];
  rfGuruEfoc29.invertedU = rfGuruEfoc29InvertedU;
  root.RFGURU_EFOC29_INV_U = RFGURU_EFOC29_INV_U;
  /* RF.Guru EFOC29 inverted-L with the vertical at the FEED end: a separate example beside the flat top, sloper and
   * inverted U. The literal endpoints are model assumptions: the 8 m vertical rises from the feedpoint,
   * (0,0,4) to (0,0,12), then the 21 m horizontal (0,0,12) to (21,0,12): 29 m radiator, 1 mm; the coax-shield return
   * (0,0,4) to (0,-12.48,1), 3.3 mm, about 12.84 m, ending at an ideal choke
   * boundary 1 m up. Source w1b: the 4 m feedpoint, the radiator/return junction. Same 4:1, soil (type 2, εr 5,
   * 1 mS/m), copper, 50 Ω and H + V view as the flat top. Eight bands; no loads, lines, objects, insulation or boom. */
  const RFGURU_EFOC29_FEED_END_L = { name: 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, inverted L', feed: 4, top: 12, horiz: 21, vert: 8, total: 29,
    dy: '12.48', chokeZ: 1, rShield: '3.3' };
  function rfGuruEfoc29FeedEndL() {
    const d = RFGURU_EFOC29, L = RFGURU_EFOC29_FEED_END_L, f = String(L.feed), t = String(L.top), h = String(L.horiz), z = String(L.chokeZ);
    const w = (x1, y1, z1, x2, y2, z2, r) => ({ x1, y1, z1, x2, y2, z2, r: String(r), seg: '-1' });
    const shield = Math.hypot(+L.dy, L.feed - L.chokeZ).toFixed(2);
    return Object.assign(rfGuruEfoc29(), {
      name: L.name,
      wires: [w('0', '0', f, '0', '0', t, d.rWire), w('0', '0', t, h, '0', t, d.rWire), w('0', '0', f, '0', '-' + L.dy, z, L.rShield)],
      comment: 'RF.Guru EFOC29 as an inverted L with the vertical section at the feed end, rising from the feedpoint to the horizontal, sourced as the flat top (' + EFOC_SRC.product + ', ' + EFOC_SRC.guide + '): integrated 4:1 unun, the coax exterior as the return path up to the first choke; the guide lists the inverted L among the layouts. ' +
        'Model assumptions with literal endpoints, not measured installation guidance (adjustable): wire 1 is the ' + L.vert + ' m vertical at the feed end, (0,0,' + f + ') to (0,0,' + t + '); wire 2 the ' + h + ' m horizontal, (0,0,' + t + ') to (' + h + ',0,' + t + '); so the radiator is ' + L.total + ' m, radius ' + d.rWire + ' mm; ' +
        'wire 3 is the outside of the coax shield, (0,0,' + f + ') to (0,-' + L.dy + ',' + z + '), about ' + shield + ' m, perpendicular to the horizontal wire and sloping down to ' + z + ' m at the choke, which is an ideal boundary (open end of the shield wire), radius ' + L.rShield + ' mm; source at the ' + f + ' m feedpoint (the bottom of the vertical, the radiator/return junction); copper, real Sommerfeld lower-conductivity soil (εr ' + d.eps + ', ' + d.sigma * 1000 + ' mS/m). ' +
        'Balun 4:1 is an ideal lossless transformer: the SWR is the 50 Ω side, "At the antenna" is the wire end. No length was trimmed or optimized. Not modelled: XLPE insulation, transformer loss and parasitics, the choke impedance, the station-side coax, the supports, sag and nearby objects. ' +
        'Calculated by default at ' + d.bands.join(', ').replace(/, (?=[^,]*$)/, ' and ') + ' MHz. No measured SWR or match is implied.'
    });
  }
  rfGuruEfoc29FeedEndL.ROLES = ['radiator', 'radiator', 'return'];
  rfGuruEfoc29.feedEndL = rfGuruEfoc29FeedEndL;
  root.RFGURU_EFOC29_FEED_END_L = RFGURU_EFOC29_FEED_END_L;
  /* RF.Guru EFHW4020 flat top, 40/20 m, ideal 49:1 unun (validation/efhw4020 has the study that set length and height).
   * Confirmed for this preset: 40/20 m, 49:1, a flat horizontal radiator fed at its end, every support at most 16 m above
   * ground. Nothing else about the product is published here, so the rest are labelled modelling assumptions:
   *   radiator radius 1 mm (2 mm wire, as the RF.Guru EFHW presets above), copper;
   *   return path: the outside of the coax shield, RET m from the feedpoint, perpendicular to the radiator (-Y) and
   *   sloping SLOPE degrees below horizontal to an ideal choke (open end of the shield wire), radius 5 mm, as the EFHW
   *   presets above; the perpendicular 30 degree route is the one the RF.Guru flat-top presets use;
   *   soil εr 5, 1 mS/m, Sommerfeld, as the earlier Belgian RF.Guru presets; automatic segmentation.
   * length and height are the study winner; freq and bands are the representative in-band frequencies it chose.
   * Wires: 1 radiator (+X, at the feed height), 2 coax shield exterior (-Y, down). Source w1b. */
  const RFGURU_EFHW4020 = { name: 'RF.Guru EFHW4020 flat top, 40/20 m, 49:1', ratio: 49, length: 20.51, height: 15.9, ret: 4, slope: 30,
    rWire: 1, rShield: 5, eps: 5, sigma: 0.001, maxHeight: 16, bands: [7.1, 14.248] };
  // the geometry for any length, height and return (the study varies these; the preset is the winner)
  function efhw4020Wires(p) {
    const d = Object.assign({}, RFGURU_EFHW4020, p), a = d.slope * Math.PI / 180;
    const h = fm(d.height), chokeZ = fm(d.height - d.ret * Math.sin(a)), dy = fm(d.ret * Math.cos(a));
    const w = (x1, y1, z1, x2, y2, z2, r) => ({ x1, y1, z1, x2, y2, z2, r: String(r), seg: '-1' });
    return [w('0', '0', h, fm(d.length), '0', h, d.rWire), w('0', '0', h, '0', dy === '0' ? '0' : '-' + dy, chokeZ, d.rShield)];
  }
  function rfGuruEfhw4020() {
    const d = RFGURU_EFHW4020, wires = efhw4020Wires({});
    const sh = wires[1], at = 'the ' + d.bands[0] + ' and ' + d.bands[1] + ' MHz';
    return {
      name: d.name, freq: d.bands[0], bands: d.bands.slice(),
      wires, sources: [{ pos: 'w1b', phase: 0, mag: 1, ratio: d.ratio }], loads: [],
      ground: { type: 2, height: 0, eps: d.eps, sigma: d.sigma }, material: 1, z0: 50,
      comment: 'RF.Guru EFHW4020 end-fed half-wave for 40 and 20 m as a flat top: one horizontal radiator fed at its end through an ideal lossless 49:1 unun (impedance ratio; ideal turns ratio 7:1), every support at most ' + d.maxHeight + ' m above ground. ' +
        'Simulated model, not a published RF.Guru build: wire 1 is the ' + d.length + ' m radiator at ' + d.height + ' m, (0,0,' + wires[0].z1 + ') to (' + wires[0].x2 + ',0,' + wires[0].z2 + '), radius ' + d.rWire + ' mm. Length and height were chosen by a simulated sweep (validation/efhw4020) for the widest SWR 2 window in the weaker of the two Belgian allocations, 7.0–7.2 and 14.0–14.35 MHz; 20 m is the second harmonic of the 40 m half-wave. ' +
        'Assumed and adjustable: wire 2 is the outside of the coax shield, ' + d.ret + ' m from the feedpoint, (0,0,' + sh.z1 + ') to (0,' + sh.y2 + ',' + sh.z2 + '), perpendicular to the radiator and sloping ' + d.slope + '° down to an ideal choke (open end of the shield wire), radius ' + d.rShield + ' mm; copper; lower-conductivity soil (εr ' + d.eps + ', ' + d.sigma * 1000 + ' mS/m, Sommerfeld). ' +
        'The SWR is the 50 Ω side of the unun; "At the antenna" is the wire end. Not modelled: transformer loss and parasitics, the choke impedance, the station-side coax, insulation, sag, supports and nearby objects. No compensation coil or capacitor. Calculated by default at ' + at + ' MHz. No measured SWR or loss is implied.'
    };
  }
  rfGuruEfhw4020.ROLES = ['radiator', 'return'];
  rfGuruEfhw4020.wires = efhw4020Wires;
  // reached through rfGuruEfhwInvL too, so every page or test context that has the EFHW inverted-Ls also has this one
  rfGuruEfhwInvL.flatTop4020 = rfGuruEfhw4020;
  /* RF.Guru EFHW20 flat top, 20 m, ideal 49:1: derived from the EFHW4020 above (validation/efhw20). Baseline: exactly half
   * the parent radiator, 20.51 / 2 = 10.255 m. Everything else is the parent's and fixed: height, feed at the radiator end,
   * the 4 m shield return at 30 degrees to the ideal choke, 49:1, radii, copper, soil. Only the radiator was trimmed:
   * 10.07 m (0.185 m shorter than half). The SWR 2 coverage of 14.000-14.350 MHz is the whole band from 9.82 to 10.31 m,
   * so the trim does not widen it; it is the study's tie rule (the lowest worst in-band SWR, 1.81 -> 1.35) and it moves
   * the dip from 13.914 MHz, below the band, to 14.169 MHz, the preset's one frequency. */
  const RFGURU_EFHW20 = { name: 'RF.Guru EFHW20 flat top, 20 m, 49:1', length: 10.07, half: 10.255, bands: [14.169] };
  function rfGuruEfhw20() {
    const d = RFGURU_EFHW20, p = RFGURU_EFHW4020, parent = rfGuruEfhw4020(), wires = efhw4020Wires({ length: d.length }), sh = wires[1];
    return Object.assign(parent, {
      name: d.name, freq: d.bands[0], bands: d.bands.slice(), wires,
      comment: 'RF.Guru EFHW20 end-fed half-wave for 20 m as a flat top, derived from the RF.Guru EFHW4020 flat-top model: the same topology, height, feed, return, ideal lossless 49:1 unun (impedance ratio; ideal turns ratio 7:1), wire and soil, with only the radiator changed. Every support is at most ' + p.maxHeight + ' m above ground. ' +
        'Simulated model, not a published RF.Guru build: wire 1 is the ' + d.length + ' m radiator at ' + p.height + ' m, (0,0,' + wires[0].z1 + ') to (' + wires[0].x2 + ',0,' + wires[0].z2 + '), radius ' + p.rWire + ' mm. ' +
        'Baseline: exactly half the EFHW4020 radiator, ' + d.half + ' m, already keeps the whole Belgian 20 m allocation, 14.0–14.35 MHz, at SWR 2 or less but has its dip below the band (13.914 MHz) and SWR 1.81 at 14.35 MHz. The radiator was trimmed by ' + (d.half - d.length).toFixed(3) + ' m to ' + d.length + ' m (validation/efhw20): the SWR 2 coverage stays the whole band, the worst in-band SWR falls to 1.35 and the dip moves into the band at ' + d.bands[0] + ' MHz. ' +
        'Assumed and adjustable, as the parent: wire 2 is the outside of the coax shield, ' + p.ret + ' m from the feedpoint, (0,0,' + sh.z1 + ') to (0,' + sh.y2 + ',' + sh.z2 + '), perpendicular to the radiator and sloping ' + p.slope + '° down to an ideal choke (open end of the shield wire), radius ' + p.rShield + ' mm; copper; lower-conductivity soil (εr ' + p.eps + ', ' + p.sigma * 1000 + ' mS/m, Sommerfeld). ' +
        'The SWR is the 50 Ω side of the unun; "At the antenna" is the wire end. Not modelled: transformer loss and parasitics, the choke impedance, the station-side coax, insulation, sag, supports and nearby objects. No compensation coil or capacitor. Calculated by default at ' + d.bands[0] + ' MHz only. No measured SWR or loss is implied.'
    });
  }
  rfGuruEfhw20.ROLES = ['radiator', 'return'];
  rfGuruEfhwInvL.flatTop20 = rfGuruEfhw20;
  root.RFGURU_EFHW20 = RFGURU_EFHW20;
  root.rfGuruEfhw20 = rfGuruEfhw20;
  root.RFGURU_EFHW4020 = RFGURU_EFHW4020;
  root.rfGuruEfhw4020 = rfGuruEfhw4020;
  // reached through rfGuruEfoc29 so every page context that has the flat top also has the sloper
  rfGuruEfoc29.sloper = rfGuruEfoc29Sloper;
  root.RFGURU_EFOC29_SLOPER = RFGURU_EFOC29_SLOPER;
  root.RFGURU_EFOC29 = RFGURU_EFOC29;
  root.rfGuruEfoc29 = rfGuruEfoc29;
})(typeof globalThis !== 'undefined' ? globalThis : self);
