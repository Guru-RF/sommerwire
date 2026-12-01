# RF.Guru VertX D, 20–10 m

**RF.Guru VertX D, 20–10 m** (menu label **VertX D, 20–10 m**, ID 60) follows VertX C in the
**RF.Guru Rigid Multiband Verticals** group of **Antennas…**. Unlike A, B and C it is not a supplied link: it was
designed and tuned in Sommerwire for this edition, from VertX C's mechanical model. It covers exactly five bands, 20, 17, 15, 12 and 10 m.
The results are simulated, not measured: no built VertX D exists to compare with them. The parameters are the best
point a bounded search found, not a proven optimum.

| File | What it is |
|---|---|
| [geometry.json](geometry.json) | the design parameters, the hole mapping, the search bounds, the objective and the untuned baseline |
| [model.mjs](model.mjs) | turns geometry.json into the wires of `VERTX_D` in [index.html](../../index.html) (`node validation/vertx-d/model.mjs` prints them) |
| [search.json](search.json) | the record of the search: stages, solve counts, restarts, checkpoints, the best points, the choice and the bound probes |
| [study.mjs](study.mjs) → [results.json](results.json) | the study of the final preset: centres, allocation sweeps, currents, sensitivity, mesh, baseline |
| [tests/fixtures/vertx-d.share](../../tests/fixtures/vertx-d.share) | its Sommerwire share link, made from the preset by `SWShare.encode` (Node v26.12.0, system zlib). The MCP `share_link` and the app's Share make links that decode to the same model, frequency and view; their compressed characters depend on the runtime's zlib |

## The design

VertX C's tube, clamp, feed lead, radials, soil and junction rule stay as they are. The 35 mm tube is the 20 m
radiator. The 17 and 15 m wires run straight up beside it, and the 12 and 10 m wires slope up and out from their own
clamp holes. There is no 30, 40 or 80 m element.

**Hole mapping (a design assumption).** The clamp has four holes 108.2 mm from the tube axis, as in A, B and C:

| Band | Hole | Wire | In A and B | In C | Form in D |
|---|---:|---|---|---|---|
| 17 m | 0° (+x) | w9 | 80 m | empty | straight up |
| 12 m | 90° (+y) | w11 | 40 m | empty | slopes up and out toward +y |
| 15 m | 180° (−x) | w10 | 15 m | 15 m, sloped out | straight up |
| 10 m | 270° (−y) | w12 | 10 m | 10 m, sloped out toward −y | slopes up and out toward −y, C's direction |

The 15 and 10 m wires keep their holes, and the 10 m wire keeps C's outward direction. The 12 m wire slopes out from a
hole of its own in the opposite direction, so the two sloped wires do not meet. The 17 m wire goes straight up from the
remaining hole. The two upright wires stand on opposite sides of the tube.

**Final geometry** (heights above the radial plate are model z − 0.05 m; the model puts the plate at z 0.05 m and the
clamp at z 0.35 m):

| Element | Length | Top (model z) | Below the tube top | Tip offset | From vertical |
|---|---:|---:|---:|---:|---:|
| Tube, 35 mm (r 17.5 mm), 22 segments | 4.22 m above the clamp, 0.25 m below | 4.57 m | — | — | 0° |
| 17 m wire, straight up | 4.092 m | 4.442 m | 0.128 m | — | 0° |
| 15 m wire, straight up | 3.432 m | 3.782 m | 0.788 m | — | 0° |
| 12 m wire, sloped | 2.98 m | 3.234 m | — | 0.75 m (tip 0.8582 m from the axis) | 14.6° |
| 10 m wire, sloped | 2.517 m | 2.753 m | — | 0.75 m (tip 0.8582 m from the axis) | 17.3° |

Lengths run from the hole to the tip. A sloped wire's tip offset is horizontal, straight out from the hole. The upright
wires keep the same x and y at both ends, 89.9 mm clear of the tube surface (108.2 − 17.5 − 0.8 mm) and 216.4 mm
apart. Both upright tips stay below the tube top, which holds them, so no other support is assumed.

**Kept from VertX C:** the tube's foot 0.25 m below the clamp (0.30 m on the real antenna; its foot cannot sit on the
radial hub in a thin-wire model), the four clamp arms and the arm to the feed lead, the feed lead from the plate to the
clamp at 45° with the source at its plate end (`w8b`), the 64 radials of 10 m 0.05 m above the soil with the hub link,
Sommerfeld ground over average soil (εr 13, σ 0.005 S/m), 0.8 mm element wire with automatic segments, 50 Ω reference,
and junctions at wire ends only. No load, transmission line, tuner, matching device, choke or coax is modelled.

**Material.** The real tube is aluminium. A model has one material, and C models every wire as copper, the tube
included. D keeps copper for every wire: the tube's loss in the model is copper's, slightly lower than aluminium's. That
difference is not modelled.

**Opening:** D opens at 14.175 MHz (20 m) and calculates 14.175, 18.118, 21.225, 24.94 and 28.5 MHz. Like A, B and C it
stores no pattern view, so the view on screen stays.

## Bounds and constraints

| Parameter | Search bound | Final | At a bound? |
|---|---|---:|---|
| Tube above the clamp, `Lt` | 3.90–4.90 m (C: 4.4025 m) | 4.22 m | no |
| 17 m wire, `L17` | 3.40–4.85 m, and its tip at least 0.05 m below the tube top | 4.092 m | no (0.128 m below) |
| 15 m wire, `L15` | 2.80–4.00 m, and its tip at least 0.05 m below the tube top | 3.432 m | no (0.788 m below) |
| 12 m wire, `L12` | 2.30–3.40 m | 2.98 m | no |
| 10 m wire, `L10` | 1.90–2.90 m | 2.517 m | no |
| 12 m tip offset, `d12` | 0.75–2.00 m, and at most 0.9 × `L12` | 0.75 m | **lower bound** |
| 10 m tip offset, `d10` | 0.75–2.00 m, and at most 0.9 × `L10` | 0.75 m | **lower bound** |

Together the offset and length bounds allow slopes of 12.7° to 64.2° from vertical. The 0.75 m lower offset keeps the
12 and 10 m wires clearly sloping out, as agreed, rather than near-vertical. Not searched: the clamp, the holes, the
arms, the feed lead and source, the tube's radius, foot and segments, the wire radius and the radials.

**Hard-bound optimum.** Both sloped wires end on the lower offset bound: a steeper wire lowers the 12 m SWR. Probes
beyond the bound, not adopted (in search.json), rescanned only the 12 m length: with both tips 0.50 m out, 12 m
reached 2.52 while 10 m rose to 5.10; at 0.25 m out (about 5° from vertical), 12 m reached about 2.2. Even there 12 m
did not reach SWR 2.

**Trade-off.** A taller tube helps 17 m and hurts 12 m (tube ±2 cm: 17 m 2.67 / 2.23, 12 m 2.68 / 2.74). The 17 m
upright needs the tube top well above its tip, and the 12 m wire prefers a lower tube.

## Objective and selection

All SWRs are bare-input, at the feed, against 50 Ω, with no tuner or matching device, on the full coupled model at
the exact band centres 14.175, 18.118, 21.225, 24.94 and 28.5 MHz.

1. **Primary:** the worst of the five centre SWRs, W. Lower wins.
2. **Near-ties:** every point whose W is within **0.05** of the best W found.
3. **Secondary**, among near-ties: K = the sum over the five bands of the longest contiguous stretch at or below SWR 2
   inside the Region 1 allocation, as a fraction of the allocation. It comes from a screening sweep of 5 points per band
   (8 on 10 m), with straight lines between them. Higher wins; values within **0.05** are tied.
4. **Tertiary:** T = the mean of the five centre and ten allocation-edge SWRs of the same sweep, each capped at 10. Lower
   wins.

The best W found was 2.684 (tube 4.20 m, 17 m 2.43). One other point was within 0.05: tube 4.22 m, W 2.708. K tied
(1.443 against 1.442), and T chose the 4.22 m tube (3.504 against 3.512), which gives 17 m 2.17 instead of 2.43.

## The search

Every solve was impedance only, at one frequency, through the same path as study.mjs: model.mjs builds the model, the
app's `normalize()` and `numericModel()` make the solver input, and `MM.solve()` of engine.js solves it on the
production mesh. Up to 31 persistent worker threads ran the solves, cached by parameters and frequency. At the chosen
point the harness's five centre impedances equal those of the MCP solve worker in results.json exactly (difference 0).

| Stage | What |
|---|---|
| Baseline | untuned start: C's tube, A's 15 m length, 17 m scaled from it, C's sloped 10 m wire and 1.5 m offset, 12 m scaled from it. Worst 9.23 (12 m) |
| scan1 | one-dimensional scans of every parameter around the baseline (74 solves) |
| J1 | coordinate scans of the lengths; stopped in round 2: 12 m was limited by its resistance (about 20 Ω), not by its length |
| E1, E2 | grids over the 12 m offset, the tube, the 10 m offset and 15 m: a steeper 12 m wire and a lower tube help 12 m |
| J2 | coordinate scans from a 4.13 m tube: 17 m stuck near 3.4, its match needs a taller tube |
| MJ1 | four restarts, tube 4.20, 4.25, 4.30 and 4.35 m, wide 17 m window: best W 2.775 (4.20 m) |
| P1 | compass search on W over all seven parameters: five small moves (−0.028) that traded 15 or 10 m for under 0.01 on 12 m; stopped |
| MJ2 | three restarts with the 10 m offset at 0.75 m, tube 4.18, 4.20 and 4.22 m: best W 2.684 (4.20 m) |
| Select | near-tie rule above: tube 4.22 m, W 2.708 |

In all, 1,825 solves (32 of them informational probes after the choice) at 1,590 distinct points, in about 50
minutes on a shared 32-thread machine. search.json has every checkpoint and the twelve best complete points.

## Results of the final model

From [results.json](results.json) (`node validation/vertx-d/study.mjs`, about 3 minutes on 31 threads). The centres
went through the MCP's own solve worker. Gain is the peak total gain and its elevation.

| MHz | Z, Ω | SWR | Gain | Unknowns |
|---:|---|---:|---|---:|
| 14.175 | 27.1 + j0.1 | 1.85 | 1.86 dBi at 30.75° | 1368 |
| 18.118 | 87.6 + j36.7 | 2.17 | 0.79 dBi at 30° | 1375 |
| 21.225 | 28.8 + j12.0 | 1.88 | 2.48 dBi at 42.25° | 1383 |
| 24.94 | 20.3 + j14.7 | 2.71 | 3.68 dBi at 55.5° | 1389 |
| 28.5 | 25.7 − j3.2 | 1.96 | 3.77 dBi at 86.25° | 1395 |

No solver warning on any band. The junction report finds 8 joints, no warning and no advisory, and the same graph on
every band. **12 m (2.71) and 17 m (2.17) stay above SWR 2 at their centres.** No tube height, length or slope within
the bounds brought the worst, 12 m, lower. On 20, 15, 12 and 10 m the feed sees 20–29 Ω: the elements in parallel load
one another, so even at resonance the SWR is near 50/R, about 1.7–2.5.

**Untuned baseline against final** (exact solver, the same path):

| MHz | Baseline Z, Ω | Baseline SWR | Final Z, Ω | Final SWR |
|---:|---|---:|---|---:|
| 14.175 | 28.4 + j9.7 | 1.86 | 27.1 + j0.1 | 1.85 |
| 18.118 | 196.9 + j125.5 | 5.61 | 87.6 + j36.7 | 2.17 |
| 21.225 | 22.6 + j12.2 | 2.38 | 28.8 + j12.0 | 1.88 |
| 24.94 | 16.1 − j69.0 | 9.23 | 20.3 + j14.7 | 2.71 |
| 28.5 | 65.5 + j2.9 | 1.32 | 25.7 − j3.2 | 1.96 |

The worst SWR falls from 9.23 to 2.71. 10 m gives up some of its baseline match (1.32 to 1.96) for 12 and 17 m.

**The tube carries 20 m.** At 14.175 MHz the current at the base of the tube is 0.52 of the feed current. The 17, 15,
12 and 10 m wires carry 0.16, 0.08, 0.12 and 0.10 (results.json `currents_14175`).

### The European allocations

Each IARU Region 1 allocation from the app's band table, its edges and centre included, swept in 25 kHz steps (50 kHz
on 10 m) with a margin each side. Crossings are interpolated linearly between solved points.

| Band | Allocation, MHz | Centre | Edges, low / high | Worst in band | Lowest in the sweep | SWR 2 crossings, MHz | SWR ≤ 2 in band, MHz | Share |
|---|---|---:|---|---:|---|---|---|---:|
| 20 m | 14.000–14.350 | 1.85 | 1.96 / 1.77 | 1.96 | 1.74 at 14.5 (sweep end) | 13.951 | 14.000–14.350 | 100% |
| 17 m | 18.068–18.168 | 2.17 | 4.20 / 3.04 | 4.20 | 2.17 at 18.118 | none | none | 0% |
| 15 m | 21.000–21.450 | 1.88 | 13.45 / 3.04 | 13.45 | 1.88 at 21.225 | 21.198, 21.264 | 21.198–21.264 | 15% |
| 12 m | 24.890–24.990 | 2.71 | 2.76 / 2.81 | 2.81 | 2.71 at 24.94 | none | none | 0% |
| 10 m | 28.000–29.700 | 1.96 | 5.07 / 7.34 | 7.34 | 1.96 at 28.5 | 28.454, 28.533 | 28.454–28.533 | 5% |

- **20 m** stays at or below SWR 2 across the whole allocation and keeps falling past it (1.74 at 14.5 MHz, the sweep
  end).
- **17 m** has a sharp minimum at the centre (3.57 at 18.093, 2.17 at 18.118, 2.71 at 18.143 MHz) and never reaches 2.
- **15 m** reaches 2 only over 66 kHz around the centre. The low edge is 13.45, and the band is above 3 below
  21.150 MHz.
- **12 m** is flat but stays at 2.71 to 2.81.
- **10 m**, over its broad 1.7 MHz allocation, reaches 2 only from 28.454 to 28.533 MHz. It is 3.10 at 28.25, 3.05 at
  28.75 and above 4 from 28.9 MHz up, 7.34 at 29.7 MHz.

High-SWR bands: 17 and 12 m everywhere, the lower part of 15 m, and most of 10 m. The bandwidth is narrow because the
centre SWRs sit close to 2 (the 20–29 Ω above). Widening it would need a matching device, which this design excludes.

### Sensitivity

The SWR at the five centres with one parameter changed (results.json `sensitivity`):

| Change | 14.175 | 18.118 | 21.225 | 24.94 | 28.5 |
|---|---:|---:|---:|---:|---:|
| none | 1.85 | 2.17 | 1.88 | 2.71 | 1.96 |
| tube −2 cm | 1.87 | 2.67 | 1.87 | 2.68 | 1.95 |
| tube +2 cm | 1.83 | 2.23 | 1.89 | 2.74 | 1.96 |
| 17 m −1 cm | 1.85 | 4.21 | 1.88 | 2.71 | 1.96 |
| 17 m +1 cm | 1.85 | 2.98 | 1.88 | 2.71 | 1.96 |
| 15 m −1 cm | 1.85 | 2.17 | 2.42 | 2.70 | 1.96 |
| 15 m +1 cm | 1.85 | 2.17 | 2.09 | 2.72 | 1.96 |
| 12 m −1 cm | 1.85 | 2.17 | 1.88 | 2.89 | 1.93 |
| 12 m +1 cm | 1.85 | 2.17 | 1.88 | 2.84 | 1.98 |
| 10 m −1 cm | 1.85 | 2.17 | 1.88 | 2.70 | 2.15 |
| 10 m +1 cm | 1.85 | 2.17 | 1.88 | 2.71 | 2.14 |
| 12 m tip −5 cm | 1.85 | 2.17 | 1.87 | 2.73 | 1.99 |
| 12 m tip +5 cm | 1.85 | 2.17 | 1.90 | 2.76 | 1.92 |
| 10 m tip −5 cm | 1.85 | 2.17 | 1.87 | 2.69 | 2.12 |
| 10 m tip +5 cm | 1.85 | 2.17 | 1.89 | 2.73 | 2.02 |

17 m is the most sensitive band: a centimetre of its wire takes the centre SWR from 2.17 to 4.21 (shorter) or 2.98
(longer), and its sweep has a narrow minimum (3.57 at 18.093, 2.17 at 18.118, 2.71 at 18.143 MHz). Its upright wire
runs 89.9 mm beside the tube. 15 m is next (2.42 a centimetre shorter). A built antenna would need its 17 and 15 m
wires trimmed in millimetre steps.

### Mesh

The same model with the antenna's automatic segments twice as fine (λ/80 to λ/1600, tube 44 segments) and half as fine
(λ/20 to λ/400, tube 11 segments). The radials keep their 20 segments. No variant gave a solver warning.

| Mesh | 14.175 | 18.118 | 21.225 | 24.94 | 28.5 | Unknowns |
|---|---:|---:|---:|---:|---:|---|
| production (preset) | 1.85 | 2.17 | 1.88 | 2.71 | 1.96 | 1368–1395 |
| twice as fine | 1.84 | 2.54 | 1.89 | 2.72 | 1.96 | 1417–1470 |
| half as fine | 1.88 | 3.78 | 2.25 | 2.73 | 1.99 | 1341–1357 |

20, 12 and 10 m move by less than 0.04. 15 m moves to 2.25 on the half-as-fine mesh. 17 m moves most: 2.54 on the fine
mesh and 3.78 on the half-as-fine one, against 2.17. On the fine mesh the 17 m match moved to a shorter wire rather
than vanishing: a scan of its length in 4 mm steps (4.080–4.104 m, probe in search.json) is lowest at 4.084 m, 8 mm
shorter than the preset, with 1.88 at 18.118 MHz. The half-as-fine mesh was not re-trimmed. The 17 m figure therefore
depends on the mesh as well as on the wire length. Radials of 40 segments would need 2,648–2,675 unknowns, more than
the engine's 2,500, so that variant was not solved; the limit was not relaxed.

## Limits

- Simulated, not measured. No VertX D has been built or measured.
- Not an absolute optimum: the best point of a bounded search with local methods and restarts.
- 12 m (2.71) and 17 m (2.17) stay above SWR 2 at their centres within the agreed geometry and bounds, and 15 and 10 m
  reach 2 only near their centres. The geometry was not changed and no matching device was added to hide that.
- Both sloped wires sit on the lower tip-offset bound (0.75 m). Steeper wires were probed, not adopted.
- 17 m depends on the mesh as well as on its wire: 2.17 on the preset's mesh, 2.54 twice as fine (1.88 with the wire
  8 mm shorter) and 3.78 half as fine. 15 m reaches 2.25 on the half-as-fine mesh.
- Mixed material: the aluminium tube is copper in the model, as in C.
- Real ground: average soil under 64 radials raised 5 cm, as in C. Another soil, or radials on or in the ground, will
  shift the impedances. Spacers, ropes, the clamp and the coax are not modelled.
- MCP: the hosted service refuses every band, alone or together, because the 64 radials alone count 1,344 segments
  against its 1,200 per frequency (the guard is unchanged). Local stdio solves one band in about 20 s (19.4 s at
  14.175 MHz and 20.5 s at 28.5 MHz on a desktop machine), so solve one band per call (`include_bands: false`).

## Tests

[tests/vertx-d.test.js](../../tests/vertx-d.test.js) checks the catalogue, the menu, the opening, the geometry against
geometry.json and C, the model, the junction report, the link, results.json against the preset, one exact solve, the
docs, and real Chromium at 1280 and 390 px. [mcp/test/vertx-d.test.js](../../mcp/test/vertx-d.test.js) checks every
MCP tool by name, parity with the link, a `share_link` that decodes to the stored link's payload, one stdio solve and
the hosted guard. Neither compares freshly compressed link characters with the stored link: deflate output depends on
the runtime's zlib (Node v26.12.0 with the system zlib and v26.13.1 with its bundled zlib give different characters
for the same payload).
