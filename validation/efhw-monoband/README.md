# Monoband EFHW inverted-Ls for 160, 80 and 40 m: where to put the SWR dip

> **Result.** Three presets, each a dual-band RF.Guru EFHW inverted-L preset with only its horizontal wire shortened:
> 52.13 m for 160 m, 26.66 m for 80 m and 8.13 m for 40 m. These are simulated figures from an idealised model, not
> measurements and not a field guarantee. The solver was not modified.

Reproduce from the repository root (Node.js only; about 10 minutes on 32 cores):

    node validation/efhw-monoband/sweep.js            # the study, writes results.json
    node validation/efhw-monoband/sweep.js --quick    # coarse stage only, prints, writes nothing
    node validation/efhw-monoband/sweep.js --share    # writes tests/fixtures/efhw-monoband-*.share from the presets
    node --test tests/                                # tests/efhw-monoband.test.js pins the claims

## Question

For each band, which horizontal wire length gives the most usable bandwidth inside the band? The dip is placed by
that objective. It is not placed on a chosen centre frequency, and the lowest dip SWR is not the goal.

**Objective**, on the band [lo, hi], with SWR on the 50 Ω side of the ideal unun:

1. Maximise the widest contiguous part of [lo, hi] with SWR ≤ 2.
2. Among lengths within 1 kHz of that maximum, take the lowest worst in-band SWR (the largest SWR on [lo, hi]).
3. Among those within 0.005 of that SWR, take the smallest change of the horizontal length from the parent.

If no length has any SWR ≤ 2 width, the study minimises the worst in-band SWR and flags `zeroWidth`. That did not
happen: all three winners have a non-zero width. The SWR ≤ 3 width, the windows not clipped to the band, the dip and
the edge SWRs are reported but not optimised.

The 1 kHz tie in step 2 matters on 160 and 80 m. The width is nearly flat over several metres of wire, so a strict
maximum would sit where the window touches the top of the band, with a high SWR at the bottom. The tie lets step 2
choose among widths that differ by less than the frequency grid resolves. The strict maxima are listed below.

## Band edges

| Band | Edges used | Source | Segments in the Belgian class A table |
|---|---|---|---|
| 160 m | 1.81–2.00 MHz | BIPT | 1.81–1.83 secondary, 1.83–1.85 primary exclusive, 1.85–2.00 secondary at 150 W |
| 80 m | 3.5–3.8 MHz | BIPT | primary |
| 40 m | 7.0–7.2 MHz | BIPT | 7.0–7.1 primary exclusive, 7.1–7.2 secondary |

Source: the [BIPT Council decision of 24 May 2019](https://www.bipt.be/gebruikers/publicatie/besluit-van-24-mei-2019-betreffende-de-frequenties-vermogens-en-transmissiemodi-die-mogen-worden-gebruikt-door-de-radioamateurs)
on the frequencies, powers and transmission modes for radio amateurs, annex 2, read 2026-11-29. The
[UBA table](https://www.uba.be/nl/info/frequentie-vermogens) gives the same edges. Amendments after that decision
were not checked. The edges equal the app's IARU Region 1 table.

These are **allocation** edges: where transmitting is permitted. The IARU Region 1 **band plan** divides each
allocation into mode segments (CW, narrow-band, all modes). Those are recommendations inside the allocation and play
no part in the objective. A different target, such as the CW end of a band, needs a different length.

## What is fixed and what varies

The study starts from the materialized presets on `origin/main`, `rfGuruEfhwInvL('16080')` and
`rfGuruEfhwInvL('8040')` in [efhwgen.js](../../efhwgen.js), and reads their actual wire tables. Only the X end of
wire 2, the horizontal radiator, changes.

| | From EFHW16080 (160 m) | From EFHW8040 (80 and 40 m) |
|---|---|---|
| Unun | ideal lossless 68:1 | ideal lossless 70:1 |
| Feed / bend height | 3.70 m / 26.00 m (22.30 m vertical) | 1.00 m / 13.50 m (12.50 m vertical) |
| Parent horizontal | 59.70 m (82 m radiator) | 28.36 m (40.86 m radiator) |
| Return | 8 m coax shield from the feed down to 0.5 m, 5 mm radius, ideal choke (open end) | 4 m coax shield at 1 m, 5 mm radius, ideal choke (open end) |
| Radiator radius, material | 1 mm, copper | 1 mm, copper |
| Soil | εr 5, 1 mS/m, Sommerfeld | εr 5, 1 mS/m, Sommerfeld |
| Segmentation | automatic taper, DM1 400, DM2 40, SC 2, EC 1 | the same |
| Reference | 50 Ω | 50 Ω |

**Bounds on the horizontal length.** The upper bound is the supplied wire (82 m and 41 m) less the vertical: 59.70 m
and 28.50 m. Trimming removes wire and cannot add any. The lower bounds are 40 m (160 m), 18 m (80 m) and 3 m (40 m).
At each lower bound the dip has left the top of the scan. At the upper bound the dip is below the band on 160 m
(1.748 MHz) and at its bottom edge on 80 m (3.510 MHz). No winner sits on a bound.

**Precision and sampling.** Lengths are in metres to 1 cm. The search is coarse to fine: 0.5 m steps on 160 m and
0.25 m on 80 and 40 m over the whole range, then 5 cm around every candidate within 10 kHz of the best width, then
1 cm around every candidate within 2 kHz. Each candidate is solved on a frequency grid of 5 kHz (160 m) or 10 kHz
(80 and 40 m) across 1.55–2.30, 3.10–4.30 or 6.40–7.80 MHz, plus both band edges. Every threshold crossing is then
bisected on the solver to 0.001 kHz and the dip is refined by golden section to 0.01 kHz. A 1 cm step changes the
width by about 0.02 kHz, so the crossings are resolved finer than the tie rule needs. The worst in-band SWR is the
largest of the solved points in the band, so a narrow in-band peak between grid points could be missed. None was
seen: every candidate near the winners has a single dip. The winner and its neighbours at ±1 and ±2 cm are solved
again on a 1 kHz grid.

The dip frequency is less precise than its 0.01 kHz bracket suggests. The automatic segmentation changes with
frequency, which puts small steps in the SWR curve. Two runs with different crossing tolerances moved the winners'
dips by 0.02 to 0.03 kHz and the shallow harmonic dip on 40 m by 0.3 kHz. Dips are therefore quoted to 0.1 kHz, and
the presets open at the dip rounded to 1 kHz.

The 160 m winner sits 0.005 kHz inside the 1 kHz tie: 52.13 m is tied with the widest candidate and 52.12 m is not
by a similar margin. The choice between those two lengths is not physically meaningful. They differ by 0.27 kHz in
dip frequency and 0.01 in worst SWR. The 80 m winner clears the tie by 0.05 kHz.

## Results

| | 160 m | 80 m | 40 m |
|---|---:|---:|---:|
| Horizontal / radiator | 52.13 m / 74.43 m | 26.66 m / 39.16 m | 8.13 m / 20.63 m |
| Cut from the supplied wire | 7.57 m | 1.84 m | 20.37 m |
| Dip | 1.9320 MHz, SWR 1.3204 | 3.6806 MHz, SWR 1.0845 | 7.1018 MHz, SWR 1.0631 |
| Impedance at the dip, 50 Ω side | 61.08 + j10.71 Ω | 53.33 + j2.55 Ω | 52.91 + j1.19 Ω |
| Radiator length at the dip | 0.96 half-waves | 0.96 half-waves | 0.98 half-waves |
| SWR ≤ 2 inside the band | 103.9 kHz, 1.880025–1.983891 | 204.7 kHz, 3.577555–3.782281 | 200.0 kHz, 7.0–7.2 |
| SWR ≤ 2, not clipped | the same | the same | 411.0 kHz, 6.891534–7.302525 |
| SWR ≤ 3 inside the band | 158.1 kHz, 1.841919–2.0 | 289.2 kHz, 3.510780–3.8 | 200.0 kHz, 7.0–7.2 |
| SWR ≤ 3, not clipped | 179.9 kHz, 1.841919–2.021805 | 336.8 kHz, 3.510780–3.847570 | 673.8 kHz, 6.752120–7.425880 |
| SWR at lo / hi | 4.1136 / 2.3811 | 3.1905 / 2.2402 | 1.4177 / 1.4108 |
| Worst in-band SWR | 4.1136 at 1.81 MHz | 3.1905 at 3.5 MHz | 1.4177 at 7.0 MHz |
| Preset start frequency | 1.932 MHz (SWR 1.3204) | 3.681 MHz (SWR 1.0846) | 7.102 MHz (SWR 1.0631) |

**Baseline: the unchanged parents on the same bands.**

| | 160 m, EFHW16080 59.70 m | 80 m, EFHW8040 28.36 m | 40 m, EFHW8040 28.36 m |
|---|---:|---:|---:|
| Dip | 1.7477 MHz, SWR 1.33, below the band | 3.5223 MHz, SWR 1.08 | 7.2597 MHz, SWR 1.50, above the band |
| SWR ≤ 2 inside the band | none | 119.5 kHz, 3.5–3.6195 | 49.8 kHz, 7.1502–7.2 |
| SWR ≤ 3 inside the band | 17.4 kHz, 1.81–1.8274 | 182.2 kHz, 3.5–3.6822 | 149.5 kHz, 7.0505–7.2 |
| Worst in-band SWR | 13.09 at 2.0 MHz | 5.78 at 3.8 MHz | 3.65 at 7.0 MHz |

**The width is nearly flat on 160 and 80 m.** Coarse stage, SWR ≤ 2 width inside the band / worst in-band SWR:

| 160 m horizontal | 51.0 | 51.5 | 52.0 | 52.5 | 53.0 | 53.5 | 54.0 | 54.5 | 55.0 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Width, kHz | 90 | 103 | 104 | 103 | 102 | 102 | 101 | 100 | 97 |
| Worst SWR | 5.30 | 4.75 | 4.24 | 3.77 | 3.33 | 3.55 | 4.07 | 4.64 | 5.26 |
| Dip, MHz | 1.963 | 1.949 | 1.936 | 1.922 | 1.909 | 1.896 | 1.883 | 1.870 | 1.858 |

| 80 m horizontal | 26.25 | 26.50 | 26.75 | 27.00 | 27.25 | 27.50 | 27.75 |
|---|---:|---:|---:|---:|---:|---:|---:|
| Width, kHz | 183 | 206 | 204 | 203 | 201 | 200 | 176 |
| Worst SWR | 3.92 | 3.46 | 3.04 | 2.77 | 3.21 | 3.71 | 4.25 |
| Dip, MHz | 3.721 | 3.696 | 3.672 | 3.647 | 3.624 | 3.600 | 3.577 |

The strict width maxima are 104.9 kHz at 51.56 m (worst SWR 4.69) on 160 m and 205.7 kHz at 26.49 m (worst SWR
3.48) on 80 m. The winners give up about 1 kHz of width for a lower worst SWR, as the 1 kHz tie allows. A length
near 53.0 m (160 m) or 27.0 m (80 m) balances the two band edges instead, at 2 kHz less width. The dip moves by
2.7 kHz per 10 cm on 160 m, 9.8 kHz per 10 cm on 80 m and 35 kHz per 10 cm on 40 m.

## 40 m: fundamental half-wave against the harmonic-size wire

The 80/40 m parent works 40 m on the second harmonic of its 41 m wire. A 40 m monoband antenna can instead be a
fundamental half-wave, about 20 m of wire. The study scanned every horizontal length from 3 m to 28.5 m with the
same objective and sorted the candidates by mode, from the radiator length in half-waves at the dip.

| | Fundamental half-wave (the preset) | Harmonic-size wire, supplied 41 m | Harmonic-size wire, longer than supplied |
|---|---:|---:|---:|
| Horizontal / radiator | 8.13 m / 20.63 m | 28.50 m / 41.00 m | 29.25 m / 41.75 m |
| Half-waves at the dip | 0.98 | 1.98 | 1.98 |
| Dip | 7.1018 MHz, SWR 1.06 | 7.234 MHz, SWR 1.49, above the band | 7.103 MHz, SWR 1.47 |
| SWR ≤ 2 inside the band | 200.0 kHz, whole band | 74.9 kHz, 7.1251–7.2 | 200.0 kHz, whole band |
| SWR ≤ 2, not clipped | 411.0 kHz, 6.8915–7.3025 | 214.2 kHz, 7.1251–7.3393 | 212.5 kHz, 6.9944–7.2069 |
| SWR ≤ 3 inside the band | 200.0 kHz | 173.9 kHz, 7.0261–7.2 | 200.0 kHz |
| SWR at 7.0 / 7.2 MHz | 1.42 / 1.41 | 3.33 / 1.56 | 1.95 / 1.94 |
| Status | winner | comparator, on the upper bound | comparator only, 5 cm steps, needs added wire |

The fundamental wins on the objective. It is a different antenna from the parent on 40 m: most of the radiator is the
12.5 m vertical, so its pattern and polarization differ from the harmonic-size wire. The preset says so in its
comment. Between the two modes, horizontal lengths from 9.25 m to 28 m have no SWR ≤ 2 width inside the band.

## Checks on the winners

| | 160 m | 80 m | 40 m |
|---|---|---|---|
| 1 kHz grid, same winner | yes | yes | yes |
| Segmentation ×2 (DM1 800, DM2 80): dip, width, worst | 1.9313 MHz, 104.0 kHz, 4.08 | 3.6788 MHz, 204.6 kHz, 3.16 | 7.0973 MHz, whole band, 1.43 |
| Segmentation ×4 (DM1 1600, DM2 160): dip, width, worst | 1.9308 MHz, 104.0 kHz, 4.07 | 3.6775 MHz, 204.3 kHz, 3.15 | 7.0930 MHz, whole band, 1.45 |
| Average soil (εr 13, 5 mS/m): dip, width, worst | 1.9250 MHz (SWR 1.54), 81.7 kHz, 4.48 | 3.6575 MHz (SWR 1.24), 185.2 kHz, 3.05 | 7.0817 MHz (SWR 1.012), whole band, 1.47 |
| Good soil (εr 20, 30 mS/m): dip, width, worst | 1.9226 MHz (SWR 1.75), 58.5 kHz, 4.96 | 3.6485 MHz (SWR 1.44), 154.4 kHz, 3.24 | 7.0648 MHz (SWR 1.005), whole band, 1.54 |

Finer segmentation moves the dip down by 1.2 kHz (160 m), 3.1 kHz (80 m) and 8.9 kHz (40 m) at ×4, which equals
about 4, 3 and 3 cm of wire. The 1 cm step is therefore finer than the mesh resolves. The soil matters more: on
better soil the dips move down by 7 to 37 kHz and the 160 m window shrinks from 104 to 58 kHz. The lengths were
optimised for the parents' soil only.

## Limits and assumptions

- Simulation only. No measured SWR, loss or bandwidth is implied, and RF.Guru publishes none that is reproduced here.
- The unun is an ideal lossless transformer with a fixed ratio at every frequency. A real 68:1 or 70:1 unun has loss,
  leakage inductance and stray capacitance. Loss lowers and widens the measured SWR curve.
- The choke is an ideal open end of the shield wire. The coax beyond it, and any common-mode current past it, are
  not modelled.
- Not modelled: wire insulation, sag, the mast, supports and nearby objects. The soil is homogeneous.
- The optimum was searched in one variable, the horizontal length. Feed height, bend height, the shield route and
  the ratio were held at the parents' values, so this is not a global optimum of the layout.
- The presets are model variants. RF.Guru does not sell them as separate products.
- The 160 and 80 m bands are wider than the window. A length for another part of the band is a different answer.
- Stored values come from Node.js on one machine. The tests pin them with tolerances.

## Files

    sweep.js        the study: model, objective, coarse-to-fine search, checks
    results.json    the stored run: every coarse point, the winners, runners-up, checks and the winners' 1 kHz curves
    README.md       this page

One saved share model per winner is in `tests/fixtures/efhw-monoband-160.share`, `-80.share` and `-40.share`.
