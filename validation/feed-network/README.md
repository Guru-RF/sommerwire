# Measured one-port termination (load type 3): analytic controls

> **What this is.** Controls for the optional load type 3, a measured series impedance R(f) + jX(f) in a wire gap.
> Everything here is computed: analytic impedances of ideal parts, transmission-line theory and the solver's own
> results. **Nothing here is a measurement, and no real part or antenna is modelled.** The controls show that the
> table is placed in the model correctly and that power is accounted for. They do not show that a model with a
> measured part matches a built antenna: that needs the field workflow in [validation/field](../field/README.md).

Reproduce from the repository root (Node.js only, under a second):

    node validation/feed-network/control.js            # runs the controls and checks them against the gates
    node validation/feed-network/control.js --write    # also rewrites results.json
    node --test validation/feed-network/               # pins the gates, the stored results and the figures below

## What load type 3 is

A load with `type: 3` carries `zf`, rows of `[frequency MHz, R Ω, X Ω]`, and optionally `plane`, a description of the
reference plane in the user's words. The solver puts R(f) + jX(f) in series in the gap at the load's position, exactly
where a fixed R + jX load (type 1) goes. Legacy loads and saved links are not changed by it.

| | |
|---|---|
| Units | frequency in MHz, R and X in Ω. A file is converted on import (Touchstone `.s1p` in S, Z or Y, any stated unit and reference resistance, or a table headed `MHz,R,X`); data that does not state its units is refused. |
| Convention | e^{jωt}: an inductive reactance is positive. Series form: R + jX between the two terminals. |
| Reference plane | The two terminals where the part joins the wire, leads included as installed. What was between the instrument and those terminals must be calibrated out or de-embedded **before** the data comes here. The model keeps the user's description (`plane`); it is shown as given and not checked. |
| Port orientation | None. A two-terminal series element is the same either way round (tested). |
| Interpolation | Between rows R and X each follow a straight line in frequency. Two passive rows stay passive in between. Rows must be dense enough to follow a resonance: see "Row density" below. |
| Out of range | Nothing is extrapolated. A frequency below the first row or above the last is refused with the load, its range and the frequency named. A relative 1e-9 at the two end rows is rounding and takes the end row unchanged. |
| Passivity | A row with R < 0, a reflection coefficient above 1 or a negative conductance is refused. Measured data is never repaired, clipped or smoothed. |
| Limits | 1001 rows per table; 0.01 to 10000 MHz; \|R\|, \|X\| ≤ 1e9 Ω. A file with more rows is reduced on import to an even selection of its own rows, both ends kept, and the largest departure of the rows left out is reported. |
| Common-mode boundary | On a drawn feed-line shield wire the table is the series common-mode impedance of that one conductor. It is **not** a mixed-mode choke: it has no differential-mode loss or delay, no conversion between modes, and no capacitance to another conductor. The common-mode path is whatever the model draws as wires. |
| Not covered | It is a one-port. It is not a transformer and does not replace the ideal source ratio. See "Deferred" below. |

## Controls and results

Stored in [results.json](results.json). Gates are in `GATES` in [control.js](control.js); the test fails outside them.

### 1. Exact: the loaded solve is the two-port reduction of the unloaded wires

Two solves that never use load type 3 (a second source in the termination gap) give the admittances Y11, Y12, Y21
and Y22 of the wires between the feed gap and the termination gap. A series impedance Z_L in gap 2 is V2 = −Z_L·I2,
so the feed admittance must be Y11 − Y12·Y21·Z_L/(1 + Y22·Z_L) and the load current Y21·V1/(1 + Y22·Z_L). This is
linear algebra on the solver's own matrix, with no line theory in it.

On the two-wire line below, at 16 frequencies from 1.8 to 28.5 MHz, 6 of them between table rows: the feed impedance
agrees to **1.2 × 10⁻¹⁴** and the complex load current to **5.8 × 10⁻¹⁵** (relative; gate 10⁻⁹). At its own rows the
table solves to **the same doubles** as the legacy fixed R + jX of that row, for the feed and every segment current
(largest difference 0; gate 0).

### 2. Physics: a two-wire line terminated in a complex table, against line theory

The balanced line of the accuracy study: two 13.4 m wires 0.2 m apart, 1 mm radius, free space, lossless,
Z0 = (η/π)·acosh(D/2a) = 635.4 Ω. The termination is the table of an ideal 500 Ω resistor across 5 pF (the study's
termination sensitivity case), one row per frequency below. Reference: Zin = Z0·(Z_L + jZ0·tan βl)/(Z0 + jZ_L·tan βl)
with the free-space wavelength.

| f MHz | Z termination Ω | Zin solver Ω | Zin line theory Ω | \|ΔZ\|/\|Z\| | \|ΔΓ\| (635 Ω) | radiated share |
|---:|---:|---:|---:|---:|---:|---:|
| 1.8 | 499.60 − j14.13 | 536.95 + j99.19 | 537.52 + j102.33 | 0.58 % | 0.0029 | 0.00 % |
| 3.5 | 498.49 − j27.41 | 643.04 + j154.22 | 643.29 + j158.36 | 0.63 % | 0.0032 | 0.00 % |
| 5.3 | 496.56 − j41.34 | 790.16 + j89.25 | 790.30 + j96.81 | 0.95 % | 0.0047 | 0.00 % |
| 7.1 | 493.86 − j55.08 | 802.07 − j102.58 | 806.60 − j91.26 | 1.50 % | 0.0074 | 0.01 % |
| 10.1 | 487.72 − j77.38 | 535.83 − j156.19 | 545.25 − j151.46 | 1.86 % | 0.0095 | 0.02 % |
| 14.2 | 476.30 − j106.24 | 514.05 + j153.64 | 508.87 + j151.94 | 1.03 % | 0.0052 | 0.03 % |
| 18.1 | 462.61 − j131.53 | 952.46 − j50.43 | 945.58 + j10.89 | 6.53 % | 0.0312 | 0.06 % |
| 21.2 | 450.09 − j149.88 | 518.21 − j256.59 | 556.12 − j252.76 | 6.24 % | 0.0336 | 0.09 % |
| 24.9 | 433.66 − j169.62 | 411.21 + j130.13 | 406.30 + j112.26 | 4.40 % | 0.0213 | 0.11 % |
| 28.5 | 416.52 − j186.47 | 1046.66 + j207.17 | 946.71 + j301.55 | 13.84 % | 0.0640 | 0.16 % |

**Up to 14.2 MHz the complex feed impedance is within 2 % of line theory: the largest difference is 1.86 %.** (2 % is
the gate.) Above 14.2 MHz the two part,
up to 13.84 % at 28.5 MHz. That range is reported and **not** claimed: the wires and the uniform-line formula are no
longer the same structure there (0.2 m end jumpers, 0.2 m spacing, a line 1.3 wavelengths long), and this lane did
not establish which of the two is closer to a real line. The departure is the same with a legacy fixed R + jX of the
same value (control 1), so it does not come from the measured table.

### 3. Power balance on a radiating wire

A 10.2 m dipole in free space, lossless wire, fed at the centre, with the part under test a quarter of the way along.
What enters at the feed must be dissipated in the part, R(f)·|I|²/2 with the solved gap current, or radiated (the far
field integrated over the sphere on a 2° by 5° grid).

| table | f MHz | Z of the part Ω | Zin Ω | dissipated share | radiated share | sum |
|---|---:|---:|---:|---:|---:|---:|
| lossy | 7 | 120.00 − j300.00 | 36.83 − j1037.64 | 0.69741 | 0.30199 | 0.99940 |
| lossy | 10.6 | 210.00 − j75.00 | 95.28 − j436.70 | 0.68449 | 0.31508 | 0.99957 |
| lossy | 14.2 | 300.00 + j150.00 | 264.19 − j14.22 | 0.72555 | 0.27388 | 0.99944 |
| lossy | 17.75 | 500.00 + j95.00 | 406.90 + j114.28 | 0.70776 | 0.29158 | 0.99934 |
| lossy | 21.3 | 700.00 + j40.00 | 475.19 + j295.46 | 0.57426 | 0.42499 | 0.99925 |
| lossy | 28.4 | 90.00 + j400.00 | 2556.87 − j832.58 | 0.01800 | 0.98133 | 0.99932 |
| reactive (R = 0) | 7 | 0.00 − j300.00 | 11.15 − j1036.08 | 0.00000 | 0.99896 | 0.99896 |
| reactive (R = 0) | 10.6 | 0.00 − j75.00 | 30.41 − j424.08 | 0.00000 | 0.99950 | 0.99950 |
| reactive (R = 0) | 14.2 | 0.00 + j150.00 | 80.36 + j88.30 | 0.00000 | 0.99956 | 0.99956 |
| reactive (R = 0) | 17.75 | 0.00 + j95.00 | 180.19 + j480.90 | 0.00000 | 0.99958 | 0.99958 |
| reactive (R = 0) | 21.3 | 0.00 + j40.00 | 446.18 + j991.49 | 0.00000 | 0.99970 | 0.99970 |
| reactive (R = 0) | 28.4 | 0.00 + j400.00 | 2517.56 − j803.23 | 0.00000 | 0.99929 | 0.99929 |

**The balance closes within 0.11 % in every case (worst 0.99896; gate 0.2 %).** The frequencies 10.6 and 17.75 MHz are
between rows, where the table is interpolated. A table with R = 0 dissipates nothing and the whole input is radiated.
The residual is the same size with and without dissipation, so it is the wire model's and the sphere integration's
own closure, not a loss in the part.

### 4. Row density: straight lines cut the corners of a resonance

A parallel RLC with Q = 100 at 14.2 MHz (2 µH, 3 dB bandwidth 142 kHz) in the same dipole, tabulated from 13.2 to
15.2 MHz at three row spacings, against the same impedance given exactly at six frequencies within 52.5 kHz of
resonance that are not rows.

| row spacing | rows | rows per 3 dB bandwidth | largest error of the interpolated Z | largest error of the feed impedance |
|---|---:|---:|---:|---:|
| 100 kHz | 21 | 1.42 | 28.73 % | 1.939 % |
| 20 kHz | 101 | 7.1 | 1.79 % | 0.086 % |
| 5 kHz | 401 | 28.4 | 0.12 % | 0.006 % |

Once the rows resolve the resonance the interpolation error falls roughly with the square of the spacing. **For a resonant part, measure at least about ten rows
per 3 dB bandwidth** (gate: 0.5 % at 28 rows per bandwidth). The program cannot know whether a table is dense enough:
it only has the rows. A sparse sweep across a sharp resonance is an input error that no check here can catch.

## What these controls do not show

- No part was measured. The tables are formulas for ideal components.
- Agreement with line theory is shown for one line up to 14.2 MHz. Above that it is reported, not explained.
- Real ground, wire loss and insulation do not enter these controls.
- The side observation that Y12 and Y21 of the unloaded line differ by up to 2.3 × 10⁻⁵ (relative) from 7.1 MHz upward,
  and by 10⁻¹² below, is stored in results.json (`reciprocity`). It is a property of the wire solver, not of load
  type 3, and was not investigated here.

## Deferred: transformers and mixed-mode chokes

A feed transformer or a common-mode choke is a multiport: differential mode in, differential mode out, and the
common-mode path across it, with conversion between them. Load type 3 is not that, and the ideal source ratio is not
that either. A solver element for it is **deferred**, with the interface proposed in
[INTERFACE-PROPOSAL.md](INTERFACE-PROPOSAL.md), because its physics could not be validated here: there is no measured
multiport data in this repository, and the fixture, de-embedding and winding-geometry rules it depends on are not
settled.

What exists today is circuit algebra outside the solver: `SWFeed.net` in [feednet.js](../../feednet.js) reads a
Touchstone two-port (`.s2p`), checks passivity and reciprocity, and moves a model impedance through it to the plane
where an instrument was calibrated. The field workflow uses it to compare like with like. It acts on the
differential quantities of one port pair only and adds or removes no common-mode path. This is not a measurement and
not a claim about any hardware.
