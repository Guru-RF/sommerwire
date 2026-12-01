# RF.Guru VertX rigid multiband verticals

The **RF.Guru Rigid Multiband Verticals** group of **Antennas…** holds three layouts of the RF.Guru VertX. Each is the
model of a Sommerwire share link supplied for this release, as it is, under a catalogue name. The results are
simulated, not measured: no built antenna has been compared with them.

| Full name (MCP, links, `.maa`) | Menu label | ID | Link | Name in the link |
|---|---|---:|---|---|
| RF.Guru VertX A, original layout | VertX A, original layout | 57 | [vertx-a.share](../../tests/fixtures/vertx-a.share) | VertX 80/40/20/15/10, tuned (A: wires beside the tube) |
| RF.Guru VertX B, 10 m wire sloped out | VertX B, 10 m wire sloped out | 58 | [vertx-b.share](../../tests/fixtures/vertx-b.share) | VertX 80/40/20/15/10, tuned (B: 10 m wire sloped out) |
| RF.Guru VertX C, no 40/80 m wires, 15 and 10 m wires sloped out | VertX C, no 40/80 m wires, 15 and 10 m wires sloped out | 59 | [vertx-c.share](../../tests/fixtures/vertx-c.share) | VertX 20/15/10, tuned (C: no 40/80 m wires, 15 and 10 m wires sloped out) |

## What is kept

The three files in `tests/fixtures` are the supplied links byte for byte, one per file in A, B, C order. `share.js`
decodes each one, and the preset (`VERTX_A`, `VERTX_B`, `VERTX_C` in [index.html](../../index.html)) is that model
with only `name` changed. The link's description stays as its comment. [tests/vertx.test.js](../../tests/vertx.test.js)
checks this field by field and by the solver input. Under its link's name, each preset encodes back to its link's
payload, byte for byte. [mcp/test/vertx.test.js](../../mcp/test/vertx.test.js) checks the same over MCP.

- **Wires:** 79 in A and B, 75 in C, all given as plain numbers.
  - A 35 mm tube (radius 17.5 mm) is the radiator and the mast. It runs 5.0725 m (A), 5.0675 m (B) or 4.4025 m (C)
    above the feed clamp, and 0.25 m below it.
  - Five clamp arms (radius 4 mm, one segment each) reach four element holes 108.2 mm from the tube axis, and the top
    of the feed lead.
  - The feed lead (radius 1 mm) rises from the radial plate to the clamp at 45°. The source is at its plate end
    (`w8b`).
- **Elements:** radius 0.8 mm, automatic segmentation.
  - A and B: 80 m and 40 m wires up beside the tube, then sloping toward the top of a 16 m mast, plus 15 m and 10 m
    wires. In B the 10 m wire slopes out.
  - C: only the 15 m and 10 m wires, both sloping out. The clamp arms to the two empty holes are kept.
- **Radials:** 64 of 10 m (radius 0.8 mm, 20 segments each), 0.05 m above the soil, the same 65 wires in all three.
  - 63 start at the hub.
  - The 45° radial starts at the foot of the feed lead, which a one-segment wire joins to the hub.
  - The tube's foot stops 0.05 m above the hub, so the tube is fed only through the feed lead.
- **Ground and conductors:** Sommerfeld ground over average soil (εr 13, σ 0.005 S/m). Copper (material 1) for every
  wire. Bare wire. The app's default segmentation (`seg: {}`), with each wire's own segment count. No loads,
  transmission lines or houses.
- **Junctions at wire ends only** (`junctions: 'explicit'`). There are 10 joints in A and B and 6 in C. The junction
  report has no warning or advisory, and its graph is the same on every band.
- **Frequencies:**
  - Design and calculation frequency 14.175 MHz.
  - Bands: 3.65, 7.1, 10.125, 14.175, 18.118, 21.225, 24.94 and 28.5 MHz. C has no 3.65 or 7.1 MHz band.
  - The presets open at 14.175 MHz, as the links do, not on their first band.
- **Pattern view:** none. The links store `view: {}`, so a link opened in the page keeps the view on screen. The
  presets store no `pol` and do the same, unlike the other RF.Guru presets, which open in Horizontal + vertical.

## What the links assume

From the links' own descriptions, not checked here:

- Each wire length was tuned in Sommerwire for minimum SWR at the band centres the description names.
- The wire is bare 1.6 mm copper, and the radials are raised 5 cm because the solver cannot model wire on the soil.
- The soil is average, and the mast and ropes are non-conductive.
- No coax or choke is modelled.
- The tube's foot is 0.25 m below the clamp in the model, 0.30 m in reality.

The descriptions call the tube aluminium, but a model has one material, and the links use copper for every wire, the
tube included. The tube's loss is therefore copper's. The presets keep this as the links have it. The 30, 17 and 12 m
bands (10.125, 18.118 and 24.94 MHz) have no element of their own. They are listed to show the feed impedance an
external tuner has to match.

## Results

[solve.mjs](solve.mjs) decodes each link and makes its solver input with the app's `normalize()` and `numericModel()`.
It solves every band with the MCP's solve worker (`MM.solve`, then the page's `packZ` and `finish`) and writes
[results.json](results.json). The table gives SWR against 50 Ω, the feed impedance and the number of unknowns. No band
needs more than 1,502 unknowns, under the engine's 2,500, and no band gives a solver warning. `results.json` also has
the peak gain and its elevation.

| MHz | VertX A: SWR, R ± jX Ω, unknowns | VertX B: SWR, R ± jX Ω, unknowns | VertX C: SWR, R ± jX Ω, unknowns |
|---:|---|---|---|
| 3.65 | 1.28, 39.1 + j2.0, 1372 | 1.29, 39.1 + j2.4, 1372 | no band |
| 7.1 | 1.49, 34.5 + j5.8, 1392 | 1.50, 34.4 + j6.7, 1392 | no band |
| 10.125 | 9.12, 39.5 − j119.1, 1409 | 8.68, 33.5 − j105.5, 1409 | 25.36, 8.8 − j92.5, 1336 |
| 14.175 | 1.70, 30.6 + j8.2, 1430 | 1.85, 28.7 + j10.7, 1430 | 1.92, 27.9 + j11.3, 1340 |
| 18.118 | 1.65, 72.9 − j20.4, 1451 | 1.35, 61.2 − j12.4, 1450 | 4.17, 108.9 + j98.3, 1342 |
| 21.225 | 1.97, 27.4 + j12.0, 1467 | 2.35, 22.9 + j12.3, 1466 | 2.27, 22.0 + j1.4, 1347 |
| 24.94 | 3.74, 86.4 − j85.8, 1485 | 1.87, 41.3 − j27.4, 1484 | 8.61, 206.5 + j212.1, 1349 |
| 28.5 | 2.23, 22.4 + j0.9, 1502 | 2.03, 24.6 − j1.4, 1501 | 1.98, 25.2 − j0.3, 1353 |

## Solving them

- **In the page:** each band is solved in a browser worker, the selected band first, with no time limit. With
  about 1,340 to 1,500 segments per band, each band takes noticeably longer than in most examples.
- **Local stdio MCP:** these timings come from one server on an AMD Ryzen AI Max+ PRO 395 desktop, with nothing else
  running.
  - One band per call (`include_bands: false`) took 18.6 to 23.2 s.
  - All bands in one call (the default) took longer than the 120 s solve budget for VertX A and B. The call was
    stopped at 120.0 s with: "The solve took longer than its 120 s budget and was stopped. Solve fewer frequencies
    (include_bands: false) or use coarser segmentation."
  - VertX C finished all six bands in 119.3 s, at the edge of the budget. A slower computer will not.
  - Solve one band per call, or raise `SOMMERWIRE_MCP_SOLVE_TIMEOUT_MS` (up to 600000) for all bands at once. The
    budget is unchanged.
- **Hosted MCP:** every band of all three is refused before any solve, alone or together, with: "The model exceeds
  the hosted solve work budget. Try coarser segmentation, include_bands: false, or local stdio."
  - Its bound on the segments of one frequency is 1,200.
  - The 64 radials alone count 1,344 (20 segments each, counted as 21).
  - To validate, export or share a model via hosted MCP, pass its supplied share link rather than its preset name.
    The VertX built-in names are available in the website and local stdio; the hosted deployment is separate.

## Reproduce

From the repository root:

```bash
node validation/vertx/solve.mjs                      # writes results.json here (about 40 s on 32 threads)
SW_REQUIRE_CHROMIUM=1 node --test tests/vertx.test.js
npm --prefix mcp test                                 # includes mcp/test/vertx.test.js
```

SHA-256 of the links as supplied, one line each:

```
5712ad4581ab607d91a822012c53e2880c1f420edd575e739dcefe2003f01cc1  tests/fixtures/vertx-a.share
4bc2fe49f96a00c7407f6bda5164b2677f70d1ec52547755a3f72abdef2552d8  tests/fixtures/vertx-b.share
c06ac15c2058cc0c79585590f6f22ca4f4bb7c2e64268b75b689b0fa370e54aa  tests/fixtures/vertx-c.share
```
