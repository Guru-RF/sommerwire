# RF.Guru EFHW4020 flat top, 40/20 m, 49:1: radiator length and height

> **Result.** A 20.51 m horizontal radiator at 15.90 m, fed at its end through an ideal lossless 49:1 unun, with a
> 4 m coax-shield return. In the model it keeps both whole Belgian allocations, 7.0–7.2 and 14.0–14.35 MHz, at
> SWR 2 or less, with a worst SWR of 1.80. These are simulated figures from an idealised model. They are not
> measurements and not a field guarantee, and RF.Guru has not published this geometry. The solver was not modified.

Reproduce from the repository root (Node.js only; about 11 minutes on 32 cores):

    node validation/efhw4020/sweep.js            # the study, writes results.json
    node validation/efhw4020/sweep.js --quick    # coarse stage only, prints, writes nothing
    node validation/efhw4020/sweep.js --share    # writes tests/fixtures/efhw4020.share from the preset
    node --test tests/efhw4020.test.js           # pins the preset, the stored study and the app registration

## What is confirmed and what is assumed

Confirmed for this preset: 40 and 20 m; a flat horizontal radiator fed at its end; an ideal lossless 49:1 unun
(an impedance ratio, ideal turns ratio 7:1); every radiator, end and support point at most 16 m above ground. No
measured values were provided, and no RF.Guru EFHW4020 product geometry is used. Everything else is a labelled,
adjustable modelling assumption:

| Item | Assumption | Why |
|---|---|---|
| Radiator wire | radius 1 mm (2 mm wire), copper | the RF.Guru EFHW presets in this repository use 2 mm wire |
| Return path | outside of the coax shield, 4 m from the feedpoint to an ideal choke (open end), radius 5 mm | the EFHW8040 preset uses a 4 m shield and 5 mm radius; the choke is ideal |
| Return route | perpendicular to the radiator (−Y), sloping 30° down: (0,0,h) to (0,−3.4641,h−2) | the route the RF.Guru flat-top presets use |
| Soil | εr 5, 1 mS/m, Sommerfeld | the earlier Belgian RF.Guru presets |
| Segmentation | automatic, DM1 400, DM2 40, SC 2, EC 1 | the app default |
| Reference | 50 Ω on the coax side of the unun | |

No buried wire, ground stake, compensation coil, capacitor or other load is modelled. The return length and route
are not optimised. The sensitivity section shows how much they matter.

## Objective

SWR on the 50 Ω side, over the Belgian allocations from the
[BIPT Council decision of 24 May 2019](https://www.bipt.be/gebruikers/publicatie/besluit-van-24-mei-2019-betreffende-de-frequenties-vermogens-en-transmissiemodi-die-mogen-worden-gebruikt-door-de-radioamateurs)
(annex 2, class A): 7.000–7.200 and 14.000–14.350 MHz. These are the edges the monoband EFHW study used. They are
allocation edges, not IARU Region 1 band-plan segments.

1. Maximise the weaker band's covered fraction, min(w40 / 200 kHz, w20 / 350 kHz). Here w is the widest contiguous
   SWR ≤ 2 window inside the allocation.
2. Among candidates within 0.002 of that fraction, maximise the combined coverage (the mean of the two fractions).
3. Among those within 0.002, minimise the worst SWR over both full allocations. With one dip per band, that is the
   larger of the four edge SWRs.
4. Among those within 0.005 SWR, take the lower height, then the shorter radiator (less support, less wire).

Tie precision: 0.002 of a band is 0.4 kHz on 40 m and 0.7 kHz on 20 m. The SWR tie is 0.005. The SWR ≤ 3 windows,
unclipped windows, dips and edge SWRs are reported, not optimised.

## Search

| | |
|---|---|
| Bounds | length 18.5–22.5 m (around a 40 m fundamental half-wave, C / 7.1 MHz / 2 = 21.1 m less end effect); height 4–16 m (the 16 m cap; the low bound keeps the return end 2 m above ground) |
| Coarse | 0.1 m length × 1 m height, 533 candidates |
| Fine | 2 cm × 0.25 m within ±0.1 m / ±1 m of the six leading candidates, then 1 cm × 0.1 m within ±3 cm / ±0.3 m; 811 candidates in all |
| Preset resolution | 1 cm length, 0.1 m height |
| Frequency grid | 10 kHz over 6.5–7.7 and 13.3–15.1 MHz plus all four allocation edges. Every SWR 2 and 3 crossing is bisected on the solver to 0.001 kHz, and every dip is refined by golden section to 0.01 kHz |
| Dense cross-check | the winner and its ±1 cm and ±0.1 m neighbours solved again on a 1 kHz grid |
| Exact points | fresh solves at both edges, the dip and every 2:1 and 3:1 crossing of both bands (`exact` in results.json) |

## Results

| | 40 m | 20 m |
|---|---:|---:|
| SWR ≤ 2 inside the allocation | 200.0 kHz, the whole band | 350.0 kHz, the whole band |
| SWR ≤ 2 window, not clipped | 536.9 kHz, 6.7068–7.2437 MHz | 596.5 kHz, 13.9522–14.5487 MHz |
| SWR ≤ 3 window, not clipped | 879.3 kHz, 6.5367–7.4160 MHz | 976.4 kHz, 13.7666–14.7431 MHz |
| SWR at the lower / upper edge | 1.11 / 1.80 | 1.79 / 1.27 |
| Dip | 6.9746 MHz, SWR 1.09, **below the allocation** | 14.2477 MHz, SWR 1.004 |
| Impedance at the dip, 50 Ω side | 53.87 + j2.14 Ω | 49.79 − j0.03 Ω |
| Preset frequency | 7.1 MHz, SWR 1.40 | 14.248 MHz, SWR 1.004 |

Worst SWR over both allocations: 1.796, at 7.2 MHz. The 20 m dip sits at 2.043 times the 40 m dip. That is the
usual harmonic offset of an end-fed wire, so the two dips cannot both be centred by length alone. The winner
balances the 7.2 MHz and 14.0 MHz edges (1.80 and 1.79). The radiator is 0.954 half-waves at the 40 m dip.

**Default frequencies.** The preset opens on 40 m. The 40 m dip is below the allocation, and inside the band the SWR
rises from 1.11 at 7.0 to 1.80 at 7.2 MHz. The lowest in-band point would be the band edge, so the preset uses the
allocation centre, **7.1 MHz**. The 20 m dip is inside the allocation, so the preset uses it, rounded to the kHz:
**14.248 MHz** (the 1 kHz grid gives 14.24765 MHz).

**Winner on a boundary.** The winner is not on a search bound, but the height is clipped by the 16 m cap. Worst SWR
falls with height across the whole box, so the strict minimum is at the cap: 20.51 m at 16.0 m gives 1.793. Rule 4
takes 15.90 m (1.796) because the two are within the 0.005 SWR tie. That leaves 0.1 m below the cap for supports.
The difference is not physically meaningful.

**Baseline.** A plain 20.0 m wire at 16 m, about the textbook 0.95 × λ/2 at 7.1 MHz, covers all of 40 m (dip
7.159 MHz). On 20 m it covers only 13.7 % (48 kHz), because its harmonic dip is at 14.608 MHz, above the band. The
length landscape at 16 m, as the share of each band covered (worst SWR):

| Length at 16 m | 20.3 | 20.4 | 20.5 | 20.6 | 20.7 |
|---|---:|---:|---:|---:|---:|
| 40 m covered | 100 % (1.49) | 100 % (1.63) | 100 % (1.78) | 100 % (1.94) | 88 % (2.12) |
| 20 m covered | 73 % (2.45) | 93 % (2.12) | 100 % (1.82) | 100 % (1.55) | 100 % (1.73) |

About 0.1 m of length either side of the winner keeps both bands whole. A longer wire moves the 40 m dip down by
about 35 kHz per 10 cm and the 20 m dip down by about 69 kHz per 10 cm.

**Height** (best length at each height, 2 cm steps, everything else fixed):

| Height | 6 m | 8 m | 10 m | 12 m | 14 m | 15.9 m |
|---|---:|---:|---:|---:|---:|---:|
| Best length | 20.35 | 20.39 | 20.45 | 20.49 | 20.51 | 20.51 |
| 40 m / 20 m covered | 95 / 95 % | 93 / 94 % | 95 / 95 % | 100 / 99 % | 100 / 100 % | 100 / 100 % |
| Worst SWR | 2.07 | 2.09 | 2.08 | 2.01 | 1.88 | 1.80 |

The re-trim uses a 2 cm grid on odd centimetres (20.49, 20.51 m, …). The coarse grid's 20.50 m at 12 m covers
both whole allocations (worst 1.995, at the 2:1 limit), so both bands fit from about 12 m up with this return.
Below about 11 m, length alone leaves the edges of both bands slightly above 2.

## Checks

| Check | Result |
|---|---|
| 1 kHz grid, same winner | yes; weaker and combined fractions and worst SWR identical, dips within 0.2 kHz |
| Exact solves at the 2:1 crossings | SWR 2.000 at all four |
| Segmentation ×2 / ×4 | whole bands; worst 1.80 / 1.81; dips 6.9739 / 6.9717 and 14.2484 / 14.2456 MHz |
| Average soil (εr 13, 5 mS/m) | whole bands, worst 1.78 |
| Good soil (εr 20, 30 mS/m) | whole bands, worst 1.77 |
| Poor soil (εr 3, 0.5 mS/m) | whole bands, worst 1.84 |
| Perfect-mirror fallback, solver warnings | none |

**Return-path sensitivity.** The return is the assumption that matters most. With the same 20.51 m at 15.9 m:

| Return | 2 m | 3 m | 4 m (preset) | 5 m | 6 m | 8 m | 4 m vertical | 4 m horizontal |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 40 m covered | 85 % | 100 % | 100 % | 100 % | 100 % | 100 % | 100 % | 100 % |
| Worst SWR | 2.17 | 1.91 | 1.80 | 1.79 | 1.79 | 1.80 | 1.80 | 1.80 |
| Re-trimmed length, worst SWR | 20.45 m, 2.04 | 20.49 m, 1.88 | — | 20.53 m, 1.76 | 20.53 m, 1.74 | 20.55 m, 1.73 | — | — |

The return length moves the harmonic ratio, from 2.051 at 2 m to 2.034 at 8 m, and so it works as an extra degree
of freedom. A 5–8 m return would lower the worst SWR to about 1.73–1.76 after re-trimming. That is a different
design with a different, unconfirmed choke position, so it is reported here and **not** included in the preset. The
route (30°, vertical or horizontal) hardly matters at 4 m. A compensation coil or capacitor could also move the
harmonic ratio. None is modelled or included.

## Limits

- Simulation only. No measured SWR, loss or bandwidth is implied.
- The 49:1 unun is ideal and lossless at every frequency. A real unun has loss, leakage inductance and stray
  capacitance, which lower and widen the measured SWR curve and shift the dips.
- The choke is an ideal open end of the shield wire. The station-side coax and any current past the choke are not
  modelled.
- Not modelled: insulation, sag, supports, the mast and nearby objects. The soil is homogeneous.
- The search covers length and height only. All other quantities are the fixed assumptions above.
- Stored values come from Node.js on one machine. The tests pin them with tolerances.

## Files

    sweep.js        the study: model, objective, coarse-to-fine search, dense and exact checks, sensitivity
    results.json    the stored run: the coarse grid (compact rows), the winner, runners-up, checks and the winner's
                    5 kHz in-band curves

The saved share model is `tests/fixtures/efhw4020.share`. The derived 20 m monoband preset is in
[../efhw20](../efhw20/README.md).
