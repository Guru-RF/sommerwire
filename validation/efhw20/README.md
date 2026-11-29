# RF.Guru EFHW20 flat top, 20 m, 49:1: half the EFHW4020 radiator, then trimmed

> **Result.** A 10.07 m horizontal radiator, 0.185 m shorter than half the EFHW4020's 20.51 m. Everything else is
> the EFHW4020's: 15.90 m height, end feed, ideal lossless 49:1, 4 m coax-shield return. In the model it keeps the
> whole Belgian 20 m allocation, 14.000–14.350 MHz, at SWR 1.35 or less, with the dip at 14.169 MHz. These are
> simulated figures, not measurements and not a field guarantee. The solver was not modified.

Reproduce from the repository root (Node.js only; under a minute on 32 cores):

    node validation/efhw20/sweep.js            # the study, writes results.json
    node validation/efhw20/sweep.js --share    # writes tests/fixtures/efhw20.share from the preset
    node --test tests/efhw20.test.js           # pins the derivation, the stored study and the app registration

## Derivation

The parent is the materialized RF.Guru EFHW4020 flat-top preset, `rfGuruEfhw4020()` in
[efhwgen.js](../../efhwgen.js) ([study](../efhw4020/README.md)). The baseline is **exactly half its radiator
length: 20.51 / 2 = 10.255 m**. The height, feed and return are not halved.

Held at the parent's values, and checked by the test: the flat-top topology; the 15.90 m height of the feed and
radiator; the feed at the radiator end (w1b); the return wire, 4 m of coax-shield exterior from (0,0,15.9) to
(0,−3.4641,13.9) ending at an ideal choke, radius 5 mm; the ideal 49:1; 1 mm copper radiator; soil εr 5, 1 mS/m
(Sommerfeld); segmentation. The only variable is the radiator's far end. The preset has one band.

## Objective and search

On the 20 m allocation, 14.000–14.350 MHz (BIPT decision of 24 May 2019, as the parent), SWR at 50 Ω:

1. maximise the widest contiguous part of the allocation with SWR ≤ 2;
2. among lengths within 1 kHz of that, take the lowest worst in-band SWR;
3. among those within 0.005 SWR, take the smallest change from the 10.255 m baseline.

The lengths searched are 0.9–1.1 times the baseline (9.23–11.28 m): 5 cm steps over the whole range, then 1 cm
steps within 0.1 m of every length within 10 kHz of the best. The band evaluation is the EFHW4020 study's own: a
10 kHz grid over 13.3–15.1 MHz plus both edges, crossings bisected to 0.001 kHz, dips refined to 0.01 kHz. The
winner, its ±1 cm neighbours and the baseline were solved again on a 1 kHz grid, and the edges, dip and crossings
were solved again exactly.

## Results

| | Baseline, exactly half: 10.255 m | Preset: 10.07 m |
|---|---:|---:|
| SWR ≤ 2 inside the allocation | 350.0 kHz, the whole band | 350.0 kHz, the whole band |
| SWR ≤ 2 window, not clipped | 1024.2 kHz, 13.4120–14.4363 MHz | 1059.9 kHz, 13.6500–14.7099 MHz |
| SWR ≤ 3 window, not clipped | runs below the 13.3 MHz scan, up to 14.8036 MHz | 1775.2 kHz, 13.3115–15.0867 MHz |
| SWR at 14.000 / 14.350 MHz | 1.26 / 1.81 | 1.34 / 1.35 |
| Worst SWR inside the allocation | 1.81 at 14.35 MHz | 1.35 at 14.35 MHz |
| Dip | 13.9135 MHz, SWR 1.23, **below the allocation** | 14.1688 MHz, SWR 1.216 |
| Impedance at the dip, 50 Ω side | 61.30 + j1.69 Ω | 60.67 + j1.52 Ω |

**Final length against half, and why.** The trim **does not widen** the in-band SWR ≤ 2 coverage, because every
length from 9.82 to 10.31 m already covers the whole 350 kHz. The half-length baseline was kept as the starting point
and the radiator was trimmed by 0.185 m (1.8 %) because rule 2 of the objective applies. The trim lowers the worst
in-band SWR from 1.81 to 1.35. It also moves the dip from 13.9135 MHz, below the allocation, to 14.169 MHz, inside
it, so the preset's single default frequency is a validated in-band 20 m dip. The baseline has no dip inside the
band, so it could not open at one.

The half-length wire is resonant low because of the harmonic offset in the parent. The parent's 20 m dip is at 2.04
times its 40 m dip. A wire half as long, run on its fundamental, therefore sits about 2 % below 20 m. The trim
removes that offset: 10.07 m is 0.952 half-waves at the dip.

**Default frequency.** 14.169 MHz, the dip on the 1 kHz grid (14.16883 MHz), rounded to the kHz. Simulated SWR
1.216.

**Length landscape** (every length from 9.82 to 10.31 m covers the whole allocation; worst in-band SWR, dip):

| Length | 9.95 | 10.00 | 10.05 | 10.07 | 10.10 | 10.15 | 10.20 | 10.255 | 10.30 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Worst SWR | 1.60 | 1.48 | 1.38 | 1.35 | 1.41 | 1.53 | 1.65 | 1.81 | 1.95 |
| Dip, MHz | 14.340 | 14.269 | 14.198 | 14.169 | 14.127 | 14.057 | 13.988 | 13.914 | 13.853 |

The dip moves by about 14 kHz per cm. The runner-up 10.06 m (worst 1.357) is outside the 0.005 tie. The winner is
not on a search bound.

## Checks

| Check | Result |
|---|---|
| 1 kHz grid, same winner | yes; dip within 0.6 kHz, width and worst SWR identical |
| Exact solves at the 2:1 crossings | SWR 2.000 at both |
| Segmentation ×2 / ×4 | whole band; worst 1.36 / 1.37; dip 14.159 / 14.150 MHz |
| Average / good / poor soil | whole band; worst 1.38 / 1.40 / 1.35; dip 14.148 / 14.131 / 14.181 MHz |
| Return 2 / 3 / 5 / 6 / 8 m | whole band; worst 1.39 / 1.34 / 1.41 / 1.48 / 1.68 |
| Return 4 m vertical / horizontal | whole band; worst 1.35 / 1.35 |
| Perfect-mirror fallback, solver warnings | none |

The 20 m allocation is narrow next to this antenna's SWR 2 window, so coverage is robust to every assumption
tested. The return length matters more than the soil.

## Limits

As the [parent study](../efhw4020/README.md#limits): simulation only; an ideal lossless 49:1 unun at every
frequency; an ideal choke; no insulation, sag, supports or surroundings; homogeneous soil. Only the radiator length
was searched. Height, feed, return, ratio and wire stay at the parent's values by design, so this is not a global
optimum for a 20 m-only antenna. RF.Guru has not published this geometry.

## Files

    sweep.js        the study (uses validation/efhw4020/sweep.js for the band evaluation)
    results.json    the stored run: baseline, winner, runners-up, every length solved, checks and the winner's 5 kHz curve
