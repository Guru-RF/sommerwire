<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/logo-dark.svg">
    <img src="brand/logo-light.svg" alt="Sommerwire, Wire Antenna Modeler" width="300">
  </picture>
</p>

# Sommerwire

A wire antenna modeler that runs in your browser. Sommerwire calculates feed impedance, SWR, gain and radiation
patterns of wire antennas with the method of moments, over free space, perfect ground or real soil, and reads and
writes MMANA-GAL `.maa` files.

Its distinguishing feature is the real-ground model: the impedance over lossy soil is solved with Sommerfeld
integrals, as NEC-2 does, so radials a few centimetres above the ground, low dipoles and feed lines near the soil
agree with NEC-2, ground loss included. That is where the name comes from.

This RF.Guru edition of Sommerwire was made by **ON9PK Koen Van den Heuvel** and
**[ON6URE](https://on6ure.be) Joeri Van Dooren** ([RF.Guru](https://shop.rf.guru)).

Joeri developed the RF.Guru 20 m Touchstone preview for four previously solved ideal dipole pairs. The browser
offers each pair as a ZIP and the local MCP catalog returns the same network and sidecar. [PR #117](https://github.com/Guru-RF/sommerwire/pull/117)

Joeri checked four model/frequency pairs in the offline Touchstone V10 benchmark. Two Node versions produced identical
export files and sidecars. After a correction to the test data, the checker accepted all 16 corrected controls and still
detected all 207 deliberate corruptions. The historical N-SERIES comparison still failed. [Touchstone V10 benchmark](help.html#v-touchstone-v10)

Joeri checked the feed reactance of one dipole over perfect ground against nec2c. Both finer meshes passed the offline
comparison. The original real-soil benchmark remains PARTIAL. [Perfect-ground control C8-P2](help.html#v-pec-refinement)

Koen created Sommerwire with Claude Opus 5.5 in November 2026 and maintains the
[upstream project](https://github.com/KoenVdH/sommerwire). Joeri contributed the upstream fixes for stale sweep results
and unsupported buried wires, and reported issues Koen addressed separately. [Upstream PR #2](https://github.com/KoenVdH/sommerwire/pull/2) ·
[Upstream PR #6](https://github.com/KoenVdH/sommerwire/pull/6) · [Upstream reports and outcomes](CONTRIBUTION-HISTORY.md#joeris-upstream-reports-and-fixes)

Koen wrote the original app and solver. Joeri fixed a Calculate crash for ferrite choke wire loads above 120 MHz. Calculate now returns a solution with the existing data-limit warning. The fix preserves the solver numerics, the 120 MHz data limit and the warning wording. [PR #111](https://github.com/Guru-RF/sommerwire/pull/111) · [What changed](help.html#change-ferrite-choke)

Joeri adapted Koen's [warning for close parallel wires](https://github.com/KoenVdH/sommerwire/commit/95fa500454c179a2e81cfd93896944081d603569) for the full app’s Calculate tab. When the solved segment ends do not line up along a close pair, its power balance can be wrong. The warning names the pair so you can review its segmentation. [PR #108](https://github.com/Guru-RF/sommerwire/pull/108) · [What changed](help.html#change-close-mesh) · [Close parallel wires](help.html#m-close)

Joeri adapted Koen's [real-ground line for .maa files](https://github.com/KoenVdH/sommerwire/commit/352ac1b20c03b780eadd352ade02072883d77c40) for the RF.Guru edition: **Save .maa** and **Open .maa** keep a real ground's εr, conductivity and impedance method, Koen's own files open over their soil, and a soil no `.maa` file can hold is refused with its value named before anything is written. [PR #106](https://github.com/Guru-RF/sommerwire/pull/106) · [What changed](help.html#change-maa-ground) · [.maa files](help.html#m-maa)

Joeri adapted Koen's [Find resonance guard](https://github.com/KoenVdH/sommerwire/commit/cf58d1b392e3dd4ca742ce22d168438ddb6f524d) for the RF.Guru edition: a late search no longer changes a newer frequency selection. [PR #104](https://github.com/Guru-RF/sommerwire/pull/104)

Koen's solver turns the currents of every solve into the radiation pattern that Calculate shows. Joeri added a
**steering readout** to the four-port drive study below, for the same bundled four-square at 7.1 MHz: for the drive
in the study's table, one line gives, at an elevation you type from 1° to 80° (24.5° to start, where Calculate finds
the bundled drive's strongest direction), the azimuth of the strongest direction in that one azimuth cut, the
front-to-back ratio against the opposite azimuth at the same elevation, and the deepest null and its azimuth, without
solving again. The currents of the drive are the sum of the study's four unit solutions, and Koen's unchanged
pattern code draws them as Calculate does, with the same ground: currents over the perfect mirror and real-ground
reflection in the pattern, the same approximation as Calculate's marked gain. The figures are ratios within that cut,
not a gain: no dBi, the strongest direction of the cut is not necessarily the strongest in 3D, and azimuth is in the
model frame (0° along +X, counter-clockwise seen from above), not a compass bearing. A ratio deeper than 40 dB is
given only as a bound, a null is named by the direction of a dip at its bottom rather than by a centre, and the line
gives its reason instead of figures whenever it cannot give them, for example when the strongest direction is ambiguous.
They are simulated, not measured; the solver, Calculate, every result, saved models and links, the `?embed=1`
presentation and the MCP server are unchanged.
[Steering PR #98](https://github.com/Guru-RF/sommerwire/pull/98) ·
[What changed](help.html#change-four-port-steer) · [Steering readout](help.html#m-fourport-steer) ·
[Readout coverage](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/four-port-steer.test.js) · [Browser coverage](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/four-port-steer-browser.test.js)

Koen's bundled 40 m four-square feeds its four verticals with source voltages chosen for equal currents, and his
solver builds and factors one impedance matrix for each frequency it solves. Joeri added an opt-in **four-port drive
study** for that example alone (its source voltages may change), at exactly 7.1 MHz and on the mesh of a normal
calculation; any other model, frequency or setting is refused before anything is solved. **Run the study** on the
Calculate tab factors that matrix once, in a background worker, and solves it for +1 V across each base gap in turn
with 0 V across the other three: the raw 4 × 4 terminal admittance Y, with its conditioning, reciprocity and
passivity, never symmetrized or clamped. Any four drive voltages then give the four feed currents and the signed
work at each feed as I = YV, without solving again. A port at 0 V is an ideal short across its gap, not an open,
matched or detuned element. The ports are the modelled base gaps with their 10 Ω loads in series, before any feed
line, phasing network or balun, and because the elements touch the ground the whole matrix is solved over a perfect
mirror, so the numbers hold no soil loss. They are simulated, not measured; the solver, every result, saved models
and links, the `?embed=1` presentation and the MCP server are unchanged.
[Four-port PR #96](https://github.com/Guru-RF/sommerwire/pull/96) ·
[What changed](help.html#change-four-port) · [Four-port drive study](help.html#m-fourport) ·
[Study coverage](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/four-port.test.js) · [Browser coverage](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/four-port-browser.test.js)

Koen's solver already gives the complex current of every source, and the per-source table under **Results** showed its
magnitude. Joeri added its **current phase** to that table for a calculation with several sources, read from the same
solve: **∠I vs** a named feed and **∠I** against the common 0° of the solve, wrapped to (−180°, +180°], at the modelled
antenna gap (a series load in that gap included, before an ideal balun ratio or a radio-side feed line), with positive
current from a wire's begin to its end. The reference is the lowest-numbered feed whose phase is defined, whatever the
order of the sources; **Current phase reference** picks another without solving again, and a feed you pick stays the
reference while it is in the result, with dashes when its phase cannot be given. A dash gives the reason wherever a
phase would be undefined or a guess: zero or negligible current, two sources on one gap or on both sides of a two-wire
junction, a source that shares its gap with a modelled transmission line (the solver's current there includes the
line's), or sources the page cannot match to the solved mesh. On the bundled 40 m four-square the four feeds carry
equal currents at −90°, 0°, −90° and 180° against w1b. With one source nothing is added; the solver, every result,
saved models and links, the `?embed=1` presentation and the MCP server are unchanged.
[Phase PR #94](https://github.com/Guru-RF/sommerwire/pull/94) ·
[What changed](help.html#change-current-phase) · [Calculate tab](help.html#h-calc) ·
[Phase coverage](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/feed-current-phase.test.js) · [Browser coverage](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/feed-current-phase-browser.test.js)

Koen's solver gives the segment counts of long passive wires it cuts coarser and says how to check a finer mesh.
Joeri added readouts of the mesh actually solved, as a diagnostic, not a fix. After a calculation, **Solved segments
per user wire** on the Calculate tab lists the segments of every wire of the result on screen, numbered as in
Geometry, skipped wires included. It names the model, frequency and result, solves nothing when opened, and an edit,
a frequency change, a new calculation or an error clears it. The optional mesh convergence check gives the counts of
each level, names the source whose R and jX it shows at the antenna terminals, labels a check kept after an edit
**Previous check** and withholds the changes between levels it cannot compare. Six bundled examples, the G5RV among
them, are therefore **Unavailable** where the check said **Converged**: their transmission line ends at the centre of
a wire, and on an odd segment count the solver attaches that end up to half a segment off the centre, so the line
moves as the mesh is refined. A check that its time estimate stops before level 3 keeps the change from level 1 to
level 2 when those two levels can be compared. With comparable levels its verdicts and limits are as before. The
solver, every result, saved models and links, the `?embed=1` presentation and the MCP server are unchanged.
[Readouts PR #92](https://github.com/Guru-RF/sommerwire/pull/92) ·
[What changed](help.html#change-mesh-diagnostics) · [Mesh convergence check](help.html#m-conv) ·
[Line ends at a wire centre](help.html#m-conv-lines) · [Readout coverage](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/convergence-browser.test.js) ·
[Comparison coverage](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/convergence-run.test.js)

This edition now follows Koen's upstream changes up to [eb1df17](https://github.com/KoenVdH/sommerwire/commit/eb1df17a1692713c21fd96f8b940c72fb79e7916) where they fit as they
are, and Sommerwire is free software under the **MIT License**, as Koen's upstream is. Koen's **New** button
starts a design from a dipole, a vertical, a loop or nothing. His 3D editor zooms toward the pointer, turns around a
double-clicked wire and zooms in on the **Feed point**. Band sweeps run a little past the band edges. His five VHF/UHF
examples (6 m and 2 m Yagis, a 2 m ground plane and 5/8-wave vertical, a 70 cm Yagi) join the **VHF / UHF** group as
IDs 61 to 65. Every earlier ID, name and share link and the `?embed=1` presentation are unchanged.

Koen's radio side is in this edition too, his models function for function: the coax library and feed line, real ununs
and baluns with core, copper and line loss, ferrite chokes on the antenna wires, L and T tuners at the radio or at the
antenna, and the heat in each ferrite core at your power, mode and air temperature (Curie limit included). Joeri fitted
it to this edition: a ferrite choke is load **type 4** here, because type 3 already is the measured Z(f) table, and
upstream's `.maa` files open with their chokes as type 4 only when each `Sommerwire CHOKE` line belongs to its row
(anything else is refused with the load named), so old files, links and models keep their meaning. The page keeps each
plane apart (antenna terminals, feed point on the coax side, radio end of the line, radio), takes a mismatch once, at
the radio, and shows where the radio's power goes below the power box, with the remainder still named ground and
unresolved. Koen's EFOC29 with 25 m of RG-58 is example ID 66. Modelled, not measured.
[Integration PR #90](https://github.com/Guru-RF/sommerwire/pull/90) · [What changed](help.html#change-upstream-sync) · [Licence](#licence)

Joeri added **RF.Guru VertX D, 20–10 m**, designed in Sommerwire rather than taken from a link: VertX C's 35 mm tube
is the 20 m radiator, the 17 and 15 m wires run straight up beside it, and the 12 and 10 m wires slope up and out from
their own clamp holes, over VertX C's 64 radials. The tube height, the wire lengths and the slopes were tuned on the
whole model for the lowest worst SWR at the five band centres, with no tuner or matching device: 1.85, 2.17, 1.88,
2.71 and 1.96 on 20, 17, 15, 12 and 10 m. Within the agreed geometry 12 m stays at 2.71 and 17 m at 2.17. D follows
VertX C in the **RF.Guru Rigid Multiband Verticals** group (ID 60) and is a local MCP built-in; the hosted MCP service
cannot solve it. Its results are simulated, not measured.
[VertX D PR #88](https://github.com/Guru-RF/sommerwire/pull/88) · [What changed](help.html#change-vertx-d) · [Design, search and results](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/validation/vertx-d/README.md)

Joeri added the **RF.Guru VertX** in three layouts, each the model of a supplied Sommerwire share link: VertX A, the
original layout; VertX B, with the 10 m wire sloped out; and VertX C, without the 40 and 80 m wires and with the 15
and 10 m wires sloped out. A 35 mm tube is radiator and mast, with wire elements beside it and 64 radials of 10 m. The
three form the **RF.Guru Rigid Multiband Verticals** group of the Antennas menu and are local MCP built-ins. Each keeps its
link's model with only the name changed and opens at 14.175 MHz, as its link does. Their results are simulated, not
measured. The hosted MCP service cannot solve them; local stdio can, one band per call.
[VertX PR #86](https://github.com/Guru-RF/sommerwire/pull/86) · [What changed](help.html#change-vertx) · [Links, results and limits](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/validation/vertx/README.md)

Joeri's browser performance release brings the band results of a multiband model sooner, in the browser itself. The
selected band still comes first, impedance before far field. Then, on a computer with cores to spare, a small pool of
extra browser workers solves the other bands side by side, and each band appears in its own place as soon as it is
solved. Edits discard stale results and rapid band changes keep only the latest waiting choice. A band that cannot be
solved, such as one that needs more than 2,500 unknowns, says why while the other bands stay. The numbers are the same
as with one worker. Phones and tablets use at most two extra workers; small devices, the embed and `?workers=1` keep
one worker, as before. Nothing is sent to a server. How much sooner depends on the device.
[What changed](help.html#change-browser-performance) · [Browser performance PR #84](https://github.com/Guru-RF/sommerwire/pull/84)

Beside Koen's two original DX Commander verticals, which are unchanged, Joeri added six **DX Commander** starting
models to the RF.Guru edition: Classic, Signature 9, Expedition, Expedition speed build, Rapide and Nebula 18 m. They
are rebuilt from the manufacturer's public guides, and their results are simulated, not measured.
[DX Commander presets #81](https://github.com/Guru-RF/sommerwire/pull/81) · [Sources and coverage](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/validation/dx-commander/README.md)

Joeri co-developed the RF.Guru edition, including its antenna presets, polarization readouts, faster calculations,
editable model links and read-only hosted MCP on Cloud Run alongside local stdio. The fork added SWR colour profiles
including External tuner, then removed that profile. No tuner and Internal tuner remain, with Internal tuner the
default and always used in embeds.
[Hosted MCP #72](https://github.com/Guru-RF/sommerwire/pull/72) · [Tuner colours #8](https://github.com/Guru-RF/sommerwire/pull/8) ·
[Tuner options #74](https://github.com/Guru-RF/sommerwire/pull/74)

The fork added junction diagnostics, power accounting, opt-in browser mesh convergence and support for measured
one-port Z(f) loads. The evidence includes reproducible simulations, analytic controls and NEC-2 reference
comparisons. The field protocol includes capture templates and registered holdouts awaiting measurements.
[Modelling accuracy #78](https://github.com/Guru-RF/sommerwire/pull/78) · [Field protocol](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/validation/field/README.md)

The [contribution history](CONTRIBUTION-HISTORY.md) documents the original app, upstream fixes and RF.Guru additions.
GitHub lists [every pull request merged into RF.Guru main](https://github.com/Guru-RF/sommerwire/pulls?q=is%3Apr+is%3Amerged+base%3Amain).
Sommerwire, this edition included, is free software under the [MIT License](LICENSE). See [Licence](#licence) for the copyright notices and earlier terms.

## Features

- **Geometry** as editable tables (with expressions such as `R/4` or `33*F`) or drawn in a **3D editor** with snapping,
  wire splitting, undo/redo and live recalculation while you drag. The editor zooms toward the pointer, turns around a
  double-clicked wire and zooms in on the feed point. **New** starts a design from a half-wave dipole, a quarter-wave
  vertical, a full-wave square loop or nothing.
- **Sources** with an optional ideal balun or unun (4:1, 49:1…), **loads** (series L–C or parallel L–C traps with coil and
  capacitor loss and coil self-capacitance, or R + jX) and **transmission lines** across feed gaps, like NEC's TL card, with
  velocity factor and cable loss, for example a coax centre line in a hexbeam. With several sources, Calculate gives the
  solved current phase of each against a feed you choose and against the common 0° of the solve ([Help](help.html#h-calc)).
- **Insulated wire** (thin-sheath approximation, as NEC-4) and wire materials from copper to magnetic steel.
- **Tube elements**: build telescoping Yagi elements from their sections; steps in diameter are solved directly (no
  NEC-2-style substitution needed), and the DL6WU/G3SEK boom correction handles elements through a metal boom.
- **Ground**: free space, perfect ground, or real ground with εr and conductivity. Impedance over real ground with
  **Sommerfeld integrals** (default), a complex image (fast approximation) or a perfect mirror (as MININEC/MMANA-GAL);
  far field with Fresnel reflection. **Save .maa** keeps a real ground's εr, conductivity and method in a
  `Sommerwire GND: 81, 5000, complex` comment line (conductivity in mS/m), the line Koen's upstream writes since its
  version 1.14.0 ([352ac1b](https://github.com/KoenVdH/sommerwire/commit/352ac1b20c03b780eadd352ade02072883d77c40)),
  and **Open .maa** reads it back; MMANA-GAL ignores it. Average ground with Sommerfeld, free space and perfect ground
  are written without it, as before; a damaged line is refused with the line named, and a soil no file can hold (εr
  not above 0, a conductivity below 0) is refused with its value named before anything is saved ([Help](help.html#m-maa)).
- **Buildings**: a house beside the antenna with a metal roof as a wire grid, rain gutters and downpipes to earth.
- **Far field**: azimuth and elevation plots, horizontal/vertical/total polarization, a rotatable 3D pattern, and an angle summary (low-angle V and H, high-angle total, RDF). The readout shows the H and V peak gains, each over the whole pattern with its own elevation and azimuth and apart from the total-field Max gain, plus the H and V peaks side by side in a stated 5–30° low-angle (DX) window and in a 60–90° high-angle window, with the component of the antenna's own modelled polarization at that frequency highlighted (H for mostly-H, V for mostly-V, neither for *Mixed H+V*) and no propagation or dominance claim; the high-angle window is called NVIS only inside the amateur bands from 160 m to 30 m and is a high-angle antenna figure, not a propagation prediction, ground-wave figure or coverage promise; it also shows RDF beside F/B and names the polarization from the whole pattern (for example *Mixed H+V*), apart from the components toward the maximum; the 3D editor can draw the total, H, V or H + V far field on one scale. SWR always comes from the feedpoint of the coupled solve of all wires, never from the pattern.
- **HF, VHF and UHF**: the same solver from 160 m to 23 cm; long passive wires such as masts are coarsened automatically
  when a VHF/UHF model would otherwise exceed the 2500-unknown limit.
- **Frequency sweep** over a custom range, one HF or VHF/UHF amateur band (with a margin past its edges), both 2 m and 70 cm at once (split axis), or the whole
  HF range (IARU Region 1, 2 or 3), with SWR,
  R/jX, gain and F/B charts, a Smith chart and a per-band summary. Runs on all processor cores.
- **Optimizer** (bounded Nelder–Mead) for lengths, positions and load values against SWR, jX, gain, F/B and
  elevation goals over several frequencies.
- **Examples**: Yagi, a 20 m Yagi of telescoping tubes on a metal boom, dipoles, inverted V, ground plane, quad loop, loaded dipole, 80/40 m trap dipole, fan dipole, OCF dipole, G5RV, ZS6BKW, delta loop, horizontal loop, Moxon,
  two-element quad, spiderbeam-style tri-band wire Yagi, 14–30 MHz LPDA, 160 m inverted-L, 40 m 4-square, 20 m magnetic loop, 40/20 m trap vertical, 160 m Beverage, a G3TXQ 5-band hexbeam tuned per band,
  an EFHW-8010 end-fed half-wave for 80–10 m, RF.Guru EFHW16080 (160/80 m, 68:1) and EFHW8040 (80/40 m, 70:1) end-fed inverted-Ls, an RF.Guru EFOC29 (80–10 m, 4:1) flat top with its coax return section and the same EFOC29 as a sloper (10 m feed, 4 m far end), as an inverted U and as an inverted L with the vertical at the feed end (4 m feed, 12 m top), the [RF.Guru VertX](#rfguru-vertx-rigid-multiband-verticals) tube vertical in three supplied layouts and as the 20–10 m VertX D, the DX Commander vertical fed against the ground and with 16 radials, the [DX Commander catalogue](#dx-commander-catalogue) (Classic, Signature 9, Expedition and its speed build, Rapide, Nebula), a dual-band 2 m/70 cm Yagi pair
  on a mast, and Koen's VHF/UHF set: a 6 m 3-element Yagi, a 2 m ground plane, a 2 m 5/8-wave vertical, a 2 m 6-element
  Yagi and a 70 cm 9-element Yagi. The [RF.Guru EFOC17 flat top](#rfguru-efoc17-flat-top) covers 40, 20, 17, 15 and 10 m. The supplied
  [EFOC17 sloper and inverted L](#rfguru-efoc17-sloper-and-inverted-l) each have seven. The **Antennas** menu lists
  **RF.Guru Monoband**, **RF.Guru Dualband**, **RF.Guru Multiband** and **RF.Guru Rigid Multiband Verticals** in
  that order. Monoband contains EFOC30 and
  the three [monoband EFHW inverted-Ls](#rfguru-monoband-efhw-inverted-ls) for 160, 80 and 40 m.
  Dualband contains the two EFHW inverted-L presets, the [EFOC8 flat top](#rfguru-efoc8-flat-top), the
  [EFOC8040 centre-stub sloper](#rfguru-80-and-40-m-centre-stub-sloper), the EFOC1712 flat top and the
  [EFOC1712 sloper](#rfguru-efoc1712-sloper).
  [EFOC30 and EFOC1712 model notes](#rfguru-efoc30-and-efoc1712-flat-tops)
  Multiband contains the rest of the RF.Guru catalog but the four
  [VertX layouts](#rfguru-vertx-rigid-multiband-verticals), which are the fourth group. Menu labels omit the leading brand. **DX Commander** comes next,
  before the band groups, with the two original DX Commander verticals and the six
  [catalogue presets](#dx-commander-catalogue) under their full names.
  Share links, `.maa` files and MCP use the full model names.
- **Share link**: copies a link with the editable model in its `#` fragment (no server, no upload): opening it in any
  browser loads the same model and calculates it again; results are not stored in it. Anyone with the link can read the
  model. Links are validated and bounded before anything loads; models too large for a link go through **Save .maa**.
- A complete **Help** tab: how to use everything, the physics behind each model, sources, validation, limitations
  and open questions.

- **RF.Guru theme**: the only look of this edition, in the app and the standalone Help page: dark, RF.Guru gold
  actions and links, the Sommerwire mark in RF.Guru colours and a GitHub link in the header. There is no theme switch.
- **Opens on the RF.Guru EFOC29**: an ordinary visit loads and calculates the eight-band RF.Guru EFOC29 flat top at 3.6 MHz (80 m), the
  same model as in the **Antennas** menu. A share link, an opened `.maa` file or another example replaces it.
- **Feed height** tile beside Frequency in the readout: metres above the ground of the first source the solve used (the
  one the impedance and SWR come from), at its position on its wire (begin, end or centre, sloping wires included, from
  the solved mesh via `MM.portPoint`), plus the ground height offset. It works for imported and shared models and after
  edits, names the source when there are several, and shows n/a in free space or with no placeable source, never a
  guessed 0. The EFOC29 flat top shows 8 m, the sloper 10 m. It arrives with the impedance, before the far field.
- **Top height** tile beside Feed height: metres above the ground of the highest point of the modelled wires, the
  largest wire-end z of the solved mesh of the result on show (`topOf` in the worker payload), with the same ground
  height offset as Feed height, and the wire that reaches it named under it. It is not the feed height, a preset's
  nominal height or an elevation angle; free space, no placeable wire point or a non-finite value show n/a, no result
  shows the dash. The EFOC29 inverted U shows a 6 m feed and a 12 m top, the feed-end inverted L a 4 m feed and a 12 m top. On a phone, Feed and Top height share a row.
  The MCP `solve` results carry the same `top` object as `feed`. Checked by
  [tests/top-height.test.js](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/top-height.test.js) and, in Chromium, [tests/top-height-browser.test.js](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/top-height-browser.test.js).
- **Geometry box** directly under the readout (full app only; not in `?embed=1`): what the wires of the calculated
  model measure, in metres, from the same numeric model that result solved (`MM.geometrySummary` in
  [engine.js](engine.js), attached to the result in `calculate()`), never from a preset's name or comment. After an edit it
  dims with the readout and keeps the solved figures until the next calculation. It lists every wire's straight 3D length
  with its ID (`w1 8.00`), the **total of the modelled wires** (all of them, so it includes any wire that models a
  feedline exterior or a return; house wires are left out and counted), and the longest and shortest wire when each is
  unique. When the numeric endpoints and source match the EFOC17 or EFOC8 flat top or the feed-end EFOC29 inverted L, the box
  labels the radiator and coax shield return wires and shows the **modeled radiator length** separately.
  Models without that match show lengths by wire ID. **Each side of a feed point, along the wire** is given only for a feed point inside a wire (`wNc`), when both
  sides run through unbranched wires to free ends; it is not given at a wire end where two or more wires meet (`wNb`,
  `wNe`), where either wire may model a feedline exterior, nor for a side that reaches the ground, branches or closes a
  loop, and the box says why. **Feed points** are the sources and
  line ends with x, y and height (z in free space) where the solver puts the gap, ground height offset included.
  **Lines** give each line entry's physical length: its Length, or for an empty Length the straight distance between its
  ports, which is what the solver uses (labelled so); no velocity factor or electrical degrees. **Spacing between feed
  points** (plan, from x and y, and 3D, between gap points) appears only when the feed points lie on two or more
  separate wire groups, for the pairs a line joins and for consecutive sources; disjoint wires without a feed point
  (parasitic elements) are never used. With several sources each shows its phase. The MCP `solve` tool returns the
  same object as `geometry`. Checked by [tests/geometry-summary.test.js](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/geometry-summary.test.js), in Chromium by
  [tests/geometry-summary-browser.test.js](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/geometry-summary-browser.test.js), and for MCP parity by
  [mcp/test/geometry.test.js](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/mcp/test/geometry.test.js).
- **Junction report** in the Geometry box (full app only): which wires the solver actually joined, read from the mesh
  of the calculated model ([topology.js](topology.js)). **Junctions** lists every electrical node with the number of
  conductors that meet on it (`w1e+w2b+w8b ×3`), **Open ends** the wire ends joined to nothing, and **Junction
  warnings** what is probably a slip: wire ends closer than their radii that are not connected, a wire end or a
  crossing that is joined only where a mesh node happens to fall, a wire end just above the ground, a source or load
  on an open end, and wires joined differently on another band of the model. Gaps wide enough to be meant are notes
  under **Open, taken as intended**. The warnings are in full on the Calculate tab. Nothing is joined, moved or
  split. **Calculate → Junctions → Wire ends only** is an opt-in rule that joins wires at wire ends only; the default
  and every saved link are unchanged. The MCP `validate_model` and `solve` tools return the same report as
  `topology`. See [Electrical topology and junction diagnostics](#electrical-topology-and-junction-diagnostics).
- **Close parallel wires** (full app only): nearly parallel wires closer together than half a segment whose segment
  ends do not line up are one warning in the warning list of the Calculate tab, with the pairs, their spacing and their
  solved segment counts ([closemesh.js](closemesh.js)). The current that runs between such wires as on a transmission
  line can lose its power balance (the case [validation/close-wire-regression](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/validation/close-wire-regression/README.md)
  replays). The check reads the mesh that is solved (boom correction, ground height, the even count of a centre-fed
  wire and the coarser long passive wires included), does not depend on the order or direction of the wires, and is
  bounded for large models. It is a warning, not an error: nothing is re-segmented, and impedance, currents, power
  account and field are as solved. Adapted from Koen's upstream check
  ([95fa500](https://github.com/KoenVdH/sommerwire/commit/95fa500454c179a2e81cfd93896944081d603569)). The MCP server
  does not report it. Checked by [tests/close-mesh.test.js](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/close-mesh.test.js) and, in Chromium, by
  [tests/close-mesh-browser.test.js](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/close-mesh-browser.test.js). See [Close parallel wires](help.html#m-close).
- **Band strip**: under the readout, the antenna name, then **Bands** and one button per band with SWR, impedance,
  F/B and RDF. A button makes that band the calculation frequency. In the 3D editor and on the Geometry tab, the
  strip stays pinned while you scroll through the model and wire controls. On a phone it pins under the tab bar
  as a single row that scrolls sideways. In the other tabs it scrolls with the page.
- The **SWR tuner display** menu beside **Calculate** colours the readout, band buttons and sweep’s Best SWR column
  using the unrounded SWR. **Internal tuner** is selected by default, with green below 3:1 and red from 3:1 up.
  **No tuner** shows green through 1.5:1, yellow above 1.5:1 through 2.5:1, and red above 2.5:1.
- **Embeddable 3D view**: `?embed=1` shows the solved feedpoint and top heights, band pickers, selected band result and a turning 3D view
  with a **Sommerwire** link to the full app. See [Embedding](#embedding).
- **Phone layout**: up to 640 px wide the same app is laid out in one column: **Antennas**, the file and share buttons
  and **Calculate** at the top, a two-column readout led by frequency and SWR, a tab bar that stays on screen (the
  arrow keys, Home and End also move between tabs), a larger 3D view placed straight after the mode buttons, and
  touch-sized controls. A finger on empty space turns the 3D view in Select mode; two fingers zoom. Wide tables
  scroll inside their own frame, never the page. Nothing is removed, and larger screens and the `?embed=1`
  presentation are laid out as before.
- **Callsign plates**: two Belgian-style callsign plates sit immediately to the left of GitHub in the header. They are
  drawn locally in HTML, CSS and inline SVG. ON9PK Koen Van den Heuvel links to his [QRZ.com page](https://www.qrz.com/db/ON9PK),
  and ON6URE Joeri Van Dooren links to [on6ure.be](https://on6ure.be/).
- **App footer**: the credits come first, left-aligned, and link both contributors' full names and callsigns with
  their roles and the licence terms. Below them, the RF.Guru logo (a link to https://rf.guru) with the Sommerwire
  name sits beside the navigation; all share the OpenX6X00 footer width and gutters. Below 640 px, the links wrap
  in centred rows beneath the logo.
- **Buy me a coffee** appears after GitHub in the header and in the footer navigation. Both links go to the
  [ON6URE support page](https://buymeacoffee.com/on6ure). The header and footer are hidden in `?embed=1` mode.
- **Add MCP to your AI agent**: a link at the top of the app, after Buy me a coffee, opens the
  [MCP setup section of Help](https://sommerwire.app/help.html#h-mcp) (`help.html#h-mcp`) in the Help tab. It starts
  with the hosted server address `https://mcp.sommerwire.app/mcp` to copy, and explains how to add it to Claude Code,
  Claude (web, Desktop, mobile) and OpenAI Codex. It also covers what the hosted server receives, its public limits,
  plan-dependent ChatGPT support, and local stdio as the offline and private option. It is hidden in `?embed=1` mode.
- **Mesh convergence check** (opt-in, at the end of the Calculate tab): solves the model on three meshes in your
  browser, as modelled and with segments half and a quarter as long, and reports **Converged**, **Not converged**,
  **Topology changed**, **Unstable** or **Unavailable** for the antenna-terminal impedance (magnitude and phase) and
  the peak gain, and for the resonance when you tick a frequency window. Converged means the same wire connections on
  all three levels and, at the last refinement, under 2 % in |Z|, under 2° in its phase and under 0.15 dB in gain, with
  the change shrinking (at least a tenth smaller than at the refinement before) or too small for a trend to be judged.
  Levels that connect the wires differently are never called converged, and a model whose wires cannot be cut finer is
  refused, because a level that is no finer than the one before compares a mesh with itself. Levels that attach a
  source, load or line at different points are not compared either: a transmission line that ends at the centre of a
  wire sits up to half a segment off it where the wire has an odd segment count, so it moves from level to level
  ([Help](help.html#m-conv-lines)). It runs only when you
  press **Check convergence**: unknowns and matrix memory are checked against a budget before anything is solved, the
  solves run in a worker that **Cancel** stops, and a model or frequency edit stops the check or marks its result as
  belonging to the earlier model and withdraws its verdict. A normal calculation is unchanged; nothing is added to the
  results list, the model or a share link; the card is absent from `?embed=1` and the check is not part of the MCP
  server. **Targeted** refines only the feed, the wires that carry current and wires that run close together, and says
  which wires it left alone: on the DX Commander at 14.175 MHz its level 3 (1044 unknowns) is 0.06 Ω from the
  all-wires level 3, where the all-wires level 2 (1102 unknowns) is 0.57 Ω away. The levels are compared on the
  connection graph of the junction report, and a difference is named as that report names it (`w3b on w2`). With
  **Junctions → Wire ends only** that rule holds on every level; where the wire pieces of Targeted would join what the
  rule keeps apart, Targeted is **Unavailable** after one solve and says to use the check on all wires. A measured
  Z(f) load is read from its table at the frequency of every solve, and a resonance window that leaves the table is
  not searched. Level 3 is a fine comparison of the same solver, not ground truth. Controls and figures:
  [validation/convergence](https://github.com/Guru-RF/sommerwire/tree/24889655981b72931a61b065402b0bb7c26d42e6/validation/convergence); code: [convergence.js](convergence.js) and
  [convergence-ui.js](convergence-ui.js).
- **Four-port drive study** (opt-in, after the convergence check, for the bundled 40 m four-square at 7.1 MHz only):
  one factorization in a background worker gives the raw terminal admittance of its four base gaps, then drive
  voltages you type give the four feed currents and the signed work at each feed as I = YV, without solving again; a
  port at 0 V is an ideal short. Its steering readout gives, for that drive and an elevation you type, the strongest
  azimuth of one azimuth cut, the front-to-back and the deepest null, as ratios from the same four solves, with no dBi.
  In a window 640 CSS px wide or less, such as a phone held upright, the drive and the elevation are shown, not typed.
  Nothing is stored in the model or a link, and the card is absent from `?embed=1`
  ([Help](help.html#m-fourport); code: [fourport.js](fourport.js) and [fourport-ui.js](fourport-ui.js)).
- **What changed**: dated change notes in Help (linked under the name and from the footer). The edition carries no
  version number.

## Source and upstream

- [Try the RF.Guru edition online](https://sommerwire.app/).
- This RF.Guru edition: <https://github.com/Guru-RF/sommerwire>
  ([merged pull requests](https://github.com/Guru-RF/sommerwire/pulls?q=is%3Apr+is%3Amerged+base%3Amain),
  [contribution history](CONTRIBUTION-HISTORY.md)).
- Koen’s upstream project: <https://github.com/KoenVdH/sommerwire>.
  [Try Koen’s upstream app online](https://koenvdh.github.io/sommerwire/).
- Koen's upstream changes up to [eb1df17](https://github.com/KoenVdH/sommerwire/commit/eb1df17a1692713c21fd96f8b940c72fb79e7916) are in this edition, his radio side included;
  [What changed](help.html#change-upstream-sync) lists them, how they were fitted and what stays as it was here.
- Koen's later warning for close parallel wires whose segment ends do not line up
  ([95fa500](https://github.com/KoenVdH/sommerwire/commit/95fa500454c179a2e81cfd93896944081d603569)) is adapted here
  beside the solver, on the solved mesh, with the solver left as it is ([closemesh.js](closemesh.js)).

## Running it

Sommerwire is plain HTML and JavaScript with no build step and no dependencies. It loads its engine into Web
Workers, so it must be served over HTTP rather than opened as a file:

```bash
python3 -m http.server 8000
```

from the repository folder, then open <http://localhost:8000>. Any static web host works too, for example GitHub
Pages serving the repository root.

## Embedding

Add `?embed=1` to the address and Sommerwire shows a read-only presentation for another web page, with a **Bands** header,
one row of compact band pickers (`80m`, `40m` …; the frequency is in each picker's tooltip and accessible name, for
example "80 m, 3.6 MHz") and the existing 3D view of the antenna with its currents and far field, turning slowly.
Choosing a picker calculates that frequency and updates the 3D view and the result row below the pickers. The row
shows the frequency, colour-coded SWR, impedance, F/B and RDF, as in the app's Bands strip. Drag to turn the view.
The mouse wheel and vertical swipes scroll the host page. A pointer over the view pauses the turning for a few seconds.
With *reduce motion* set in the visitor's system the view stands still.

The header shows **Feedpoint height** and **Top height** between **Bands** and the **Sommerwire** link. Both come from
the displayed band's calculation and include the ground height offset. They give the height of the first solved
source and the highest point of the modelled wires in metres above ground. A dash appears while the result is
pending or if the calculation fails. A solved height with no ground reference or no usable point reads **n/a**.
The default EFOC29 flat top shows 8 m for both heights. A shared EFOC29 inverted U shows a 6 m feedpoint and a 12 m top.

The embed always uses the **Internal tuner** SWR colours, including for shared models. SWR below 3:1 is green
and SWR at or above 3:1 is red.

Without a share link it opens the eight-band **RF.Guru EFOC29 flat top** at 3.6 MHz (80 m), the same model as the app's default. This responsive
iframe fits a product page's side column (about 250 px wide and up; all six default pickers fit at 250 px):

```html
<iframe src="https://sommerwire.app/?embed=1"
        title="RF.Guru EFOC29 antenna in 3D, Sommerwire" loading="lazy"
        style="display:block;width:100%;aspect-ratio:1/1;min-height:280px;border:0"></iframe>
```

The frame fills the column, with the 3D view taking the space below the bands. Use an `aspect-ratio` of `4/5` for a
taller view. In narrow frames the heights and result can wrap, and the pickers can scroll sideways within their row.

The **Sommerwire** link in the upper right opens the full app in a new tab on the site serving the widget.
A shared antenna opens with the model and calculation frequency saved in the share link.

**Any model**: make a share link in the app (**Share link**) and put `?embed=1` in front of its `#`:

```text
https://sommerwire.app/#sw=1.d.…          the share link
https://sommerwire.app/?embed=1#sw=1.d.…  the same model, embedded
```

The fragment is the unchanged share format: the same validation and limits apply, and the same link still opens the
full app without `?embed=1`. The pickers are the model's bands; a model without bands, or a link whose calculation
frequency is not one of them, also gets a picker for that frequency. A link that cannot be opened shows the reason
above the view and falls back to the EFOC29.

The presentation is made to work inside a frame from another site. It reads and writes no browser storage (a
cross-site frame is often denied it, and it does not need it), sends nothing to the embedding page and listens to
nothing from it (no `postMessage`), and changes no security setting of either page. It solves only the frequency on
show, in a Web Worker, as the app does. The site sets no `X-Frame-Options` or `frame-ancestors` rule; a host page
with its own Content Security Policy must allow `https://sommerwire.app` in `frame-src`.

## Local 20 m Touchstone preview

In **Calculate**, open **20 m Touchstone reference pairs** to choose a physical spacing of 1, 1.5, 1.75 or 2 m. Each spacing identifies a previously solved pair of ideal 10 m parallel dipoles in free space. The ZIP contains the original Touchstone network and its matching JSON sidecar. The 36 simulated frequencies span 14.000–14.350 MHz at 10 kHz intervals, referenced to 50 Ω at the two centre gaps.

To try the allowlisted Pages artifact from this checkout, choose a new output directory and run the following from the repository root. Open `http://127.0.0.1:8000/` and select Calculate.

```bash
validation/touchstone-band/build-preview.sh preview-output
python3 -m http.server 8000 --bind 127.0.0.1 --directory preview-output/site
```

The eight files come from the frozen two-port band experiment at base commit `24889655981b72931a61b065402b0bb7c26d42e6`. Each sidecar records the 80-segment wire mesh, positive gap terminals, complex S and Y matrices and the SHA-256 of its network file. Both interfaces verify the two file digests from the bundled catalog before returning the pair.

The local MCP candidate provides the same reference pairs through `export_touchstone_band`. [Local MCP invocation](mcp/README.md#local-20-m-touchstone-reference-export)

## MCP server

`mcp/` holds a read-only [Model Context Protocol](https://modelcontextprotocol.io) server, so an MCP client such as
Claude Code, Claude or OpenAI Codex can use Sommerwire as a tool. It uses the same engine and model code as the page
and offers four model tools: `validate_model`, `solve`, `share_link` (a `https://sommerwire.app/#sw=…` link) and
`export_maa` (the `.maa` text, with what the format loses). The tools write no files and fetch no URLs, and `solve`
labels its figures as simulation, not measurement, with the model's assumptions, every solver warning and, per
result, where the accepted power goes (`power`). The app
itself is unchanged and still has no dependencies.

**Hosted:** `https://mcp.sommerwire.app/mcp`, Streamable HTTP, no login. It is an MCP address, not a web page: a
browser GET gets HTTP 405. The hosted server receives every tool argument, including whole models, `.maa` text and
share-link fragments. It processes them in memory and does not store or log them. Google Cloud can record request
metadata. It is one small shared public instance, with no availability guarantee, rate limits (HTTP 429/503 with
`Retry-After`), and one solve at a time with a 15 s limit and about 1,200 segments per frequency. An eight-band
EFOC29 solve in one call exceeds that, so solve one band per call (`include_bands: false`). The four VertX presets
exceed it on every band; solve them on local stdio. Keep private models and
large solves on local stdio. [Privacy and limits](mcp/README.md#hosted-server)

```bash
claude mcp add --transport http --scope user sommerwire https://mcp.sommerwire.app/mcp   # Claude Code
codex mcp add sommerwire --url https://mcp.sommerwire.app/mcp                             # OpenAI Codex
```

**Local stdio** runs the same server on your own computer, offline and private, with larger limits:

```bash
cd mcp && npm ci && npm test
claude mcp add sommerwire -- node /path/to/sommerwire/mcp/src/server.js   # Claude Code
codex mcp add sommerwire -- node /path/to/sommerwire/mcp/src/server.js    # OpenAI Codex
```

Which agents can use it (the same text, for people rather than developers, is in
[Help: Add MCP to your AI agent](https://sommerwire.app/help.html#h-mcp)):

| agent | hosted | local stdio |
|---|---|---|
| Claude Code | yes: `claude mcp add --transport http`, or `"type": "http"` with `url` in `.mcp.json` | yes: `claude mcp add … -- node …`, or `command`/`args` in `.mcp.json` |
| Claude (claude.ai, Desktop, mobile) | yes: a custom connector with **No sign in**, reached from Anthropic's cloud. Free plans can add one custom connector. On Team and Enterprise an owner adds it first | Claude Desktop only: `mcpServers` in `claude_desktop_config.json` |
| OpenAI Codex CLI and IDE extension | yes: `codex mcp add sommerwire --url …`, or `url` under `[mcp_servers.sommerwire]` in `~/.codex/config.toml` | yes: `codex mcp add`, or `command`/`args` there |
| ChatGPT | depends on plan and workspace settings (OpenAI lists full MCP for Business, Enterprise and Edu, and read/fetch for Pro). Not tested with Sommerwire | no: ChatGPT does not connect to `localhost` |

`sommerwire.app` itself is not an MCP endpoint. Sources, checked
2026-11-29: [Claude Code MCP](https://code.claude.com/docs/en/mcp),
[connect local servers (Claude Desktop)](https://modelcontextprotocol.io/docs/develop/connect-local-servers),
[claude.ai custom connectors](https://support.claude.com/en/articles/11175166-getting-started-with-custom-connectors-using-remote-mcp),
[Codex MCP](https://developers.openai.com/codex/mcp),
[ChatGPT: connect a plugin](https://developers.openai.com/apps-sdk/deploy/connect-chatgpt),
[ChatGPT Help: MCP](https://help.openai.com/en/articles/12584461). Cloud Run deployment:
[deploy/cloudrun/RUNBOOK.md](deploy/cloudrun/RUNBOOK.md).

## RF.Guru EFHW inverted-L examples: provenance and assumptions

Built by [efhwgen.js](efhwgen.js); checked by `node --test tests/`. Sources (RF.Guru, retrieved 2026-11-26):
[low-band inverted-L and 68:1 / 70:1 ratios](https://shop.rf.guru/pages/why-rf-guru-recommends-only-inverted-l-for-160-80m-and-80m-40m-with-68-70-1-transformers-for-end-fed-antennas),
[EFHW16080 product](https://shop.rf.guru/products/2024-efhw16080-4000),
[EFHW16080 technical overview](https://shop.rf.guru/pages/efhw16080-inverted-l-technical-overview),
[EFHW8040 product](https://shop.rf.guru/products/2024-efhw8040-4000).

| | EFHW16080, 160/80 m | EFHW8040, 80/40 m |
|---|---|---|
| Transformer (sourced) | 68:1 | 70:1 |
| Wire (sourced) | ~82 m, 2 mm | 41 m, 2 mm |
| Layout (sourced) | ~18–20 m vertical, rest horizontal, horizontal ≥ 15 m, feed ≥ 1 m | horizontal 10–15 m, feed ≥ 1 m (best 2–5 m) |
| Return (sourced) | coax shield as counterpoise, choke ~8 m from the feed | choke ~4 m from the feed |
| Modelled (representative) | user-selected 26.00 m mast, with the bend and horizontal wire 26.00 m above ground and the feed at 3.70 m. The 82 m radiator has a 22.30 m vertical (above the published ~18–20 m range) and a 59.70 m horizontal | feed 1 m, bend 13.5 m: 12.5 m vertical + 28.36 m horizontal (horizontal inside the published 10–15 m range) |
| Return wire (representative) | 8 m shield exterior, feed down to 0.5 m, 5 mm radius | 4 m shield exterior, feed down to 1 m, 5 mm radius |

The 68:1 and 70:1 values are impedance ratios, entered as the source's ideal *Balun n:1* (the ideal turns ratios,
about 8.25:1 and 8.37:1, are not what the solver takes). The choke is ideal (open end of the shield wire). Lower-
conductivity soil (εr 5, 1 mS/m), Sommerfeld ground; every wire is above the soil so the perfect-mirror fallback is not
triggered, which is why the optional ground stake is left out. Not modelled: XLPE insulation (thickness not published),
transformer loss and parasitics, choke impedance, sag and surroundings. The EFHW8040 uses 40.86 m total as a modelled
compromise: with the rest of the geometry fixed, the horizontal length alone does not align both SWR dips, so 28.36 m
minimises the larger SWR at the two band frequencies (2.45 at 3.65 MHz and 2.45 at 7.10 MHz; a 1 kHz scan places the
dips at 3.522 and 7.260 MHz, SWR 1.08 and 1.50). With the heights fixed for the user-selected EFHW16080 layout, the
50 Ω side SWR is 3.87 at 1.85 MHz and 1.47 at 3.65 MHz. RF.Guru advises fine-tuning on site.

In the earlier EFHW16080 height study, an engine grid search (feed 1–4 m, bend 10–16 m, 0.5 m then 0.1 m steps)
minimised the larger SWR at 1.85 and 3.65 MHz. The 3.7 m feed and 16 m bend gave SWRs of 4.43 and 1.87, with dips at
1.740 and 3.594 MHz. The bend reached the search cap and the 1.85 MHz SWR spanned only 4.43–4.53 across the grid,
indicating that the fixed length dominated the position of the 160 m dip over the heights studied.

The examples calculate both listed band frequencies by default (the strip under the readout shows SWR and
impedance at each), and open the Pattern tab in *Horizontal + vertical*: the H and V polarization components of
the same azimuth and elevation cuts, against one 0 dB reference (the total-field maximum).

Under the cuts, a table gives an angle summary per band: mean and peak V and H gain at low angles (5–30°, all azimuths),
mean and peak total gain at high angles (60–90°; a figure for how much goes up, not a propagation prediction, and called an
NVIS candidate only for frequencies inside the amateur bands 160, 80, 60, 40 and 30 m of the chosen band plan), and RDF toward the total-field maximum for two stated noise assumptions (whole visible sky with the published
4π convention, and 0–30° elevation only). Means are linear power weighted by solid angle. “Dominant” or “favoured” is
printed only for a difference of 3 dB or more. In the model, on the lower band of each example the high angles are
favoured (by 8.1 dB at 1.85 MHz and 7.4 dB at 3.65 MHz) and low-angle H exceeds V by 4.0 and 3.2 dB; on the upper band
neither holds (high minus low 0.4 and 0.8 dB, V minus H −2.2 and −0.7 dB). The vertical section does not make either
example V-dominant at low angles on this soil. Max gain and F/B keep their meaning (total-field maximum, and that maximum
against the opposite azimuth at the same elevation) and are now labelled as such.
These are model results, not measurements; no SWR, loss or gain figure from RF.Guru is reproduced.

## RF.Guru monoband EFHW inverted-Ls

Three presets in **Antennas → RF.Guru Monoband**, below EFOC30. Each is one of the two EFHW inverted-L presets above
with **only the horizontal wire shortened**, so that one band gets the widest SWR window the length alone can give.
They are model variants, not separate RF.Guru products, and every figure is simulated.

| Preset (menu label) | ID | From | Horizontal | Radiator | Opens at (dip) | SWR at the dip |
|---|---:|---|---:|---:|---:|---:|
| EFHW16080 monoband inverted-L, 160 m, 68:1 | 46 | EFHW16080, 59.70 m horizontal | 52.13 m | 74.43 m | 1.932 MHz | 1.32 |
| EFHW8040 monoband inverted-L, 80 m, 70:1 | 47 | EFHW8040, 28.36 m horizontal | 26.66 m | 39.16 m | 3.681 MHz | 1.08 |
| EFHW8040 monoband inverted-L, 40 m, 70:1 | 48 | EFHW8040, 28.36 m horizontal | 8.13 m | 20.63 m | 7.102 MHz | 1.06 |

Each preset opens at its own modelled SWR dip and lists only that one frequency, so the band strip shows one band.
The ideal 68:1 or 70:1 unun, the feed and bend heights, the inverted-L shape, the coax-shield return to the ideal
choke, the wire radii, copper and the soil (εr 5, 1 mS/m, Sommerfeld) are the parent's. Both dual-band parents keep
their IDs (25 and 26), names, lengths and bands.

**Band edges.** The objective uses the Belgian allocation edges from the
[BIPT Council decision of 24 May 2019](https://www.bipt.be/gebruikers/publicatie/besluit-van-24-mei-2019-betreffende-de-frequenties-vermogens-en-transmissiemodi-die-mogen-worden-gebruikt-door-de-radioamateurs)
(annex 2, class A table, read 2026-11-29): 1.81–2.00, 3.5–3.8 and 7.0–7.2 MHz. They equal the app's IARU Region 1
edges. These are allocation edges. The IARU Region 1 band plan's mode segments are recommendations inside the
allocation and play no part in the objective. Later amendments to the decision were not checked.

**Objective.** Maximise the widest contiguous part of the band with SWR 2 or less at 50 Ω. Among lengths within
1 kHz of that maximum, take the lowest worst in-band SWR, then the smallest change from the parent.

| | 160 m (ID 46) | 80 m (ID 47) | 40 m (ID 48) |
|---|---:|---:|---:|
| SWR ≤ 2 inside the band | 103.9 kHz, 1.8800–1.9839 MHz | 204.7 kHz, 3.5776–3.7823 MHz | 200.0 kHz, the whole band |
| SWR ≤ 2 window, not clipped to the band | the same | the same | 411.0 kHz, 6.8915–7.3025 MHz |
| SWR ≤ 3 inside the band | 158.1 kHz, 1.8419–2.0000 MHz | 289.2 kHz, 3.5108–3.8000 MHz | 200.0 kHz, the whole band |
| SWR ≤ 3 window, not clipped to the band | 179.9 kHz, 1.8419–2.0218 MHz | 336.8 kHz, 3.5108–3.8476 MHz | 673.8 kHz, 6.7521–7.4259 MHz |
| SWR at the lower / upper band edge | 4.11 / 2.38 | 3.19 / 2.24 | 1.42 / 1.41 |
| Worst SWR inside the band | 4.11 at 1.81 MHz | 3.19 at 3.5 MHz | 1.42 at 7.0 MHz |
| Dip | 1.9320 MHz, SWR 1.32 | 3.6806 MHz, SWR 1.08 | 7.1018 MHz, SWR 1.06 |
| Unchanged parent, SWR ≤ 2 inside the band | none (dip at 1.7477 MHz) | 119.5 kHz (dip at 3.5223 MHz) | 49.8 kHz (dip at 7.2597 MHz) |

The 160 and 80 m bands are wider than the SWR 2 window this antenna can give, so part of each band stays above 2.
On 160 m the window covers 1.880–1.984 MHz and leaves 1.81–1.84 MHz above SWR 3. On 80 m it covers
3.578–3.782 MHz and leaves 3.5 MHz at 3.19. The window width changes little with length (about 100–105 kHz on
160 m between 51.5 and 54.5 m, about 200–206 kHz on 80 m between 26.5 and 27.5 m), so a longer wire moves the window
down the band at a small cost in width: about 2.7 kHz per 10 cm on 160 m and 9.8 kHz per 10 cm on 80 m.

**40 m: fundamental half-wave against the harmonic-size wire.** The 40 m preset is a different operating mode from
the 80/40 m parent. The parent works 40 m on the second harmonic of its 41 m wire. The preset cuts the horizontal to
8.13 m, so the 20.63 m radiator is a fundamental half-wave (0.98 half-waves at the dip) and most of it is the 12.5 m
vertical. The harmonic-size wire was kept as a comparator under the same objective, limited to the supplied 41 m:
28.5 m horizontal gives 74.9 kHz of SWR 2 inside the band, 7.1251–7.2 MHz, with the dip above the band at 7.234 MHz
(SWR 1.49) and SWR 3.33 at 7.0 MHz. Only a wire longer than supplied brings the harmonic dip into the band: 29.25 m
horizontal (41.75 m) keeps the whole band at 1.95 or less. That case is a comparator and not a preset.

**Sensitivity of the winners** (same length, one thing changed):

| | 160 m | 80 m | 40 m |
|---|---|---|---|
| Segmentation ×2 / ×4: dip | 1.9313 / 1.9308 MHz | 3.6788 / 3.6775 MHz | 7.0973 / 7.0930 MHz |
| Segmentation ×2 / ×4: SWR ≤ 2 inside the band | 104.0 / 104.0 kHz | 204.6 / 204.3 kHz | whole band / whole band |
| Average soil (εr 13, 5 mS/m): dip, SWR ≤ 2 inside the band, worst | 1.9250 MHz (1.54), 81.7 kHz, 4.48 | 3.6575 MHz (1.24), 185.2 kHz, 3.05 | 7.0817 MHz (1.012), whole band, 1.47 |
| Good soil (εr 20, 30 mS/m): dip, SWR ≤ 2 inside the band, worst | 1.9226 MHz (1.75), 58.5 kHz, 4.96 | 3.6485 MHz (1.44), 154.4 kHz, 3.24 | 7.0648 MHz (1.005), whole band, 1.54 |

The soil moves the dip by 7 to 37 kHz and changes the 160 and 80 m window by up to half, far more than the 1 cm
length step resolves. The lengths are a starting point for trimming on site, not a guarantee. Not modelled: transformer
loss, bandwidth and parasitics, the choke's finite impedance, the coax beyond the choke, insulation, sag and
surroundings. The method, bounds, sampling limits and the full data are in
[validation/efhw-monoband](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/validation/efhw-monoband/README.md).

Saved share models, one per preset:
[160 m](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/fixtures/efhw-monoband-160.share), [80 m](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/fixtures/efhw-monoband-80.share),
[40 m](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/fixtures/efhw-monoband-40.share).

## RF.Guru EFHW4020 and EFHW20 flat tops, 49:1

Two presets built by `rfGuruEfhw4020()` and `rfGuruEfhw20()` in [efhwgen.js](efhwgen.js), checked by
[tests/efhw4020.test.js](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/efhw4020.test.js) and [tests/efhw20.test.js](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/efhw20.test.js). Both are simulated
models, not published RF.Guru builds, and no figure is a measurement.

| Preset (menu label) | ID | Group | Radiator, height | Bands (opens at) | Simulated SWR there |
|---|---:|---|---|---|---|
| EFHW4020 flat top, 40/20 m, 49:1 | 49 | RF.Guru Dualband, last | 20.51 m at 15.9 m | 7.1 and 14.248 MHz (7.1) | 1.40 and 1.004 |
| EFHW20 flat top, 20 m, 49:1 | 50 | RF.Guru Monoband, last | 10.07 m at 15.9 m | 14.169 MHz | 1.216 |

**Confirmed:** 40/20 m (EFHW4020), a flat horizontal radiator fed at its end, an ideal lossless 49:1 unun, and every
point at most 16 m above ground. **Assumed** (labelled, adjustable): 1 mm copper radiator; return over 4 m of the coax
shield exterior, perpendicular and 30° down from the feedpoint to an ideal choke, (0,0,15.9) to (0,−3.4641,13.9),
5 mm radius; soil εr 5, 1 mS/m, Sommerfeld, as the earlier Belgian presets. No buried wire, ground stake,
compensation coil or capacitor.

**EFHW4020.** A coarse-to-fine sweep over length 18.5–22.5 m and height 4–16 m used the Belgian allocations from the
BIPT decision of 24 May 2019, 7.000–7.200 and 14.000–14.350 MHz. It ranked candidates on four rules in turn: the
weaker band's SWR ≤ 2 coverage, then the combined coverage, then the worst SWR over both allocations, then the lower
height. The result is 20.51 m at 15.9 m. It covers **both whole allocations** at SWR ≤ 2, with 1.11 / 1.80 at
7.0 / 7.2 MHz and 1.79 / 1.27 at 14.0 / 14.35 MHz. The unclipped SWR 2 windows are 536.9 kHz (6.7068–7.2437 MHz)
and 596.5 kHz (13.9522–14.5487 MHz).

The 20 m dip (14.2477 MHz) sits at 2.043 times the 40 m dip (6.9746 MHz, below the band), so length balances the
7.2 and 14.0 MHz edges. The preset opens at the 40 m allocation centre, 7.1 MHz, because the 40 m dip lies outside
the allocation, and uses the in-band 20 m dip, 14.248 MHz. The strict worst-SWR minimum sits on the 16 m cap (1.793
against 1.796), inside the tie. Both bands fit from about 12 m up. The return length is the most sensitive
assumption: a 2 m return loses 15 % of 40 m, and longer returns would lower the worst SWR by about 0.05 after
re-trimming. That would be an extra degree of freedom, so it was not added.

**EFHW20.** Derived from the EFHW4020 with **exactly half its radiator, 10.255 m**, as the baseline. Height, feed,
return, 49:1, wire and soil are the parent's and fixed. The baseline already covers the whole 20 m allocation at
SWR ≤ 2, but its dip is at 13.9135 MHz, below the band, and its worst SWR is 1.81. Trimming the radiator to **10.07 m**
(0.185 m shorter than half) keeps the whole band. It does not widen the coverage, which is already 100 %, but it
lowers the worst in-band SWR to 1.35 (1.34 / 1.35 at the edges) and puts the dip at 14.169 MHz, the preset's one
frequency. The unclipped SWR 2 window is 1059.9 kHz, 13.6500–14.7099 MHz.

Method, bounds, ties, dense and exact cross-checks, height, soil, segmentation and return sensitivity:
[validation/efhw4020](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/validation/efhw4020/README.md) and [validation/efhw20](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/validation/efhw20/README.md).
Saved share models: [EFHW4020](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/fixtures/efhw4020.share), [EFHW20](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/fixtures/efhw20.share).

## RF.Guru EFOC17 flat top

In MCP, use the canonical name `RF.Guru EFOC17 end-fed off-centre, 40/20/17/15/10 m, 4:1, flat top`. The preset
opens at 7.1 MHz in *Horizontal + vertical* and uses the supplied Sommerwire share geometry. The 16.8 m radiator
runs from (0, 0, 8) to (16.8, 0, 8) with a 1 mm radius and an 8 m feed and top. The 3.6 mm radius wire from
(0, 0, 8) to (0, −3.637, 5.9) represents about 4.2 m of coax shield exterior up to an ideal choke. Both wires use
copper over Sommerfeld ground with relative permittivity 5 and conductivity 0.001 S/m.

| Default band | Frequency (MHz) | Simulated SWR on the 50 Ω side of the ideal 4:1 unun |
|---|---:|---:|
| 40 m | 7.1 | 2.113 |
| 20 m | 14.175 | 2.435 |
| 17 m | 18.118 | 11.827 |
| 15 m | 21.225 | 2.232 |
| 10 m | 28.5 | 2.089 |

## RF.Guru EFOC17 sloper and inverted L

In **Antennas → RF.Guru Multiband**, the EFOC17 flat top is immediately followed by:

- **EFOC17 end-fed off-center, 40/20/15/10 m, 4:1, sloper** (ID 40)
- **EFOC17 end-fed off-center, 40/20/15/10 m, 4:1, inverted L** (ID 41)

Both open at 7.1 MHz in Horizontal + vertical and calculate all seven frequencies in the table, including
30, 17 and 12 m. For MCP, prefix the menu label with `RF.Guru `. The former names `RF.Guru EFOC17 sloper`
and `RF.Guru EFOC17 inverted L` remain aliases.

The sloper runs from (0, 0, 4) to (12.042, 0, 16) for about 17 m of radiator. Its coax shield runs from the feed
to (0, −3.464, 2), about 4 m to the ideal choke. The inverted L rises 10 m from the 4 m feed and runs 8 m
horizontally at 14 m. Its coax shield runs from the feed to (0, −2.598, 2.5), about 3 m to the ideal choke.
Both models use copper, a 1 mm radiator radius, a 3.6 mm coax shield radius and an ideal 4:1 unun.
The Sommerfeld ground has relative permittivity 5 and conductivity 0.001 S/m.

| Default band | Frequency (MHz) | Sloper simulated SWR | Inverted L simulated SWR |
|---|---:|---:|---:|
| 40 m | 7.1 | 2.101 | 1.684 |
| 30 m | 10.125 | 30.061 | 75.244 |
| 20 m | 14.175 | 2.181 | 1.563 |
| 17 m | 18.118 | 12.545 | 10.533 |
| 15 m | 21.225 | 2.102 | 1.702 |
| 12 m | 24.94 | 10.928 | 8.140 |
| 10 m | 28.5 | 1.478 | 1.621 |

SWR is simulated on the 50 Ω side of the ideal unun. [Original sloper share](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/fixtures/efoc17-sloper-original.share)
· [Original inverted L share](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/fixtures/efoc17-inverted-l-original.share)

## RF.Guru EFOC8 flat top

In **Antennas → RF.Guru Dualband**, choose **EFOC8 end-fed off-centre, 20/10 m, 4:1, flat top** (ID 36). MCP uses the full name
`RF.Guru EFOC8 end-fed off-centre, 20/10 m, 4:1, flat top`. The preset opens at 14.175 MHz in Horizontal + vertical
and calculates 14.175 and 28.5 MHz. The simulated 50 Ω SWRs are 1.65 and 2.74, respectively.

The geometry comes from the [supplied public share](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/fixtures/efoc8-original.share). The 8.4 m horizontal radiator
runs from (0, 0, 8) to (8.4, 0, 8), with a 1 mm radius. The 3.6 mm radius coax shield runs about 2.1 m from the feedpoint
to (0, −1.819, 6.95), where it ends at an ideal choke. Feed and top height are both 8 m. The model uses copper,
an ideal 4:1 unun and Sommerfeld soil with relative permittivity 5 and conductivity 0.001 S/m.

The original link opens with all six saved frequencies (14.175, 18.118, 21.225, 24.94, 28.5 and 50.15 MHz).
Use the calculation frequency field for manual solves with either model.

## RF.Guru EFOC30 and EFOC1712 flat tops

- **RF.Guru Monoband** has **EFOC30 end-fed off-centre, 30 m, 4:1, flat top** (ID 43). It opens and solves at
  10.125 MHz. The 11.7 m horizontal radiator (`w1`) runs from (0, 0, 8) to (11.7, 0, 8). The coax shield
  return (`w2`) runs about 2.50 m from the feedpoint to the ideal choke at (0, −2.165, 6.75).
  [Original EFOC30 share](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/fixtures/efoc30-original.share)
- **RF.Guru Dualband** has **EFOC1712 end-fed off-centre, 17/12 m, 4:1, flat top, 2.5 m stub** (ID 44). It opens
  at 18.118 MHz and also solves at 24.94 MHz. Its 6.75 m horizontal radiator (`w1` and `w3`) runs from (0, 0, 8)
  through (3, 0, 8) to (6.75, 0, 8). The 2.5 m vertical stub (`w4`) hangs from the junction 3 m from the
  feedpoint and ends at (3, 0, 5.5). The coax shield return (`w2`) runs about 1.20 m from the feedpoint to the
  ideal choke at (0, −1.039, 7.4). [Original EFOC1712 share](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/fixtures/efoc1712-original.share)

Both show 8 m feed and top heights and keep the current polarization view. The supplied copper models use
an ideal 4:1 unun at `w1b` and Sommerfeld soil with relative permittivity 5 and conductivity 0.001 S/m.
The simulated SWRs on the 50 Ω side are 1.0352 at 10.125 MHz for EFOC30 and 1.0172 at 18.118 MHz and
1.2435 at 24.94 MHz for EFOC1712. MCP uses the menu labels with the `RF.Guru ` prefix.

## RF.Guru EFOC1712 sloper

In **Antennas → RF.Guru Dualband**, **EFOC1712 end-fed off-centre, 17/12 m, 4:1, sloper, 2.62 m stub**
(ID 45) sits immediately below the EFOC1712 flat top (ID 44). It opens at 18.118 MHz and also solves
24.94 MHz. The simulated SWRs on the 50 Ω side of the ideal 4:1 unun are 1.0871 and 1.1782, respectively.

| Wire | Endpoints (m) | Length (m) | Radius (mm) |
| --- | --- | ---: | ---: |
| Radiator from feed (`w1`) | (0, 0, 8) → (2.417, 0, 6.222) | 3.000529 | 1 |
| Shield return to ideal choke (`w2`) | (0, 0, 8) → (0, −1.039, 7.4) | 1.199800 | 3.6 |
| Radiator beyond stub (`w3`) | (2.417, 0, 6.222) → (5.437, 0, 4) | 3.749358 | 1 |
| Vertical stub (`w4`) | (2.417, 0, 6.222) → (2.417, 0, 3.602) | 2.62 | 1 |

The copper model has an 8 m feed and top, with 6.749887 m of radiator and 10.569687 m of total wire.
The source is at `w1b`. Sommerfeld soil uses relative permittivity 5 and conductivity 0.001 S/m.
The share leaves the polarization view unspecified, so picking the preset keeps the current view.
[Original EFOC1712 sloper share](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/fixtures/efoc1712-sloper-original.share)

## RF.Guru 80 and 40 m centre-stub sloper

In **Antennas → RF.Guru Dualband**, choose **EFOC8040 sloper, 80/40 m, 4:1, centre stub** (preset ID 42).
MCP uses `RF.Guru EFOC8040 sloper, 80/40 m, 4:1, centre stub`. The preset opens at 3.6 MHz, solves 3.6 and
7.1 MHz, and keeps the current polarization view.

The [original share](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/fixtures/efoc-centre-stub-sloper-original.share) models a 34.6 m sloping radiator,
a 2.5 m stub and about 5.4 m of coax shield return up to the ideal choke. Feed and top height are both 10 m.
Simulated SWR on the 50 Ω side of the ideal 4:1 unun is 1.46 at 3.6 MHz and 1.64 at 7.1 MHz.

## RF.Guru TermiLoop approximation

The original 8 m TermiLoop (preset ID 37) has been retired from the Antennas menu and MCP built-in lookup.
Its saved share still opens at **7.1 MHz** in **Horizontal + vertical** and calculates all eleven saved
band frequencies in the full app and in MCP when passed as a `share_link`.

The supplied model approximates the TermiLoop with five copper wires, including two 13.4 m runs spaced
0.2 m apart at 8 m height. It uses an ideal 4:1 unun at `w1b`, a 500 Ω load at `w5c`, and Sommerfeld
ground with relative permittivity 5 and conductivity 0.001 S/m. The layout and termination placement are
model assumptions. The SWRs below are simulated at a 50 Ω reference impedance.
[Original public share URL](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/fixtures/termiloop-original.share)

| Frequency (MHz) | 1.85 | 3.6 | 5.36 | 7.1 | 10.125 | 14.175 | 18.118 | 21.225 | 24.94 | 28.5 | 50.15 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SWR | 2.88 | 3.59 | 3.98 | 1.17 | 2.43 | 2.27 | 3.47 | 2.33 | 2.88 | 1.85 | 2.64 |

### TermiLoop approximations at 12 m

Choose **TermiLoop far end terminated, allband, flat top loop** under **Antennas → RF.Guru Multiband** (preset ID 38).
This model has two 13.4 m copper runs level at 12 m and a 500 Ω load at the far-end join (`w5c`).
[Far-end termination share URL](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/fixtures/termiloop-12m.share)

Choose **TermiLoop cold side terminated, allband, flat top loop** in the same menu (preset ID 39).
This six-wire model has two 8.3 m copper runs level at 12 m, joined at the far end, with a 500 Ω load
on the cold side near the feed (`w4c`). [Feed-end termination share URL](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/fixtures/termiloop-12m-feed-end.share)

For local MCP, prefix either menu label with `RF.Guru `. The former names `RF.Guru TermiLoop approximation, 12 m high`
and `RF.Guru TermiLoop approximation, 12 m high, feed-end termination` remain aliases.
Both presets are simulations of the supplied approximate geometry and termination placement. They open at **7.1 MHz** in
**Horizontal + vertical** and keep all eleven saved frequencies. Both use 0.2 m spacing between
the runs, an ideal 4:1 unun at `w1b`, and a modeled coax shield ending at (0, −6.928, 8) m.
The models use Sommerfeld ground with relative permittivity 5 and conductivity 0.001 S/m. The feed
and top heights both read **12.00 m** across the bands. The table gives simulated SWRs at 50 Ω.

| Termination / MHz | 1.85 | 3.6 | 5.36 | 7.1 | 10.125 | 14.175 | 18.118 | 21.225 | 24.94 | 28.5 | 50.15 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Far end | 2.882 | 3.593 | 3.978 | 1.078 | 2.419 | 2.196 | 3.506 | 2.338 | 2.869 | 1.900 | 2.621 |
| Feed end | 2.702 | 3.324 | 4.272 | 4.507 | 4.180 | 3.204 | 2.163 | 2.672 | 4.268 | 4.363 | 2.168 |

## RF.Guru EFOC29 example: provenance and assumptions

Built by `rfGuruEfoc29()` in [efhwgen.js](efhwgen.js); checked by `node --test tests/` ([tests/efoc29.test.js](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/efoc29.test.js)).
Sources (RF.Guru, retrieved 2026-11-27): [EFOC29 product page](https://shop.rf.guru/products/efoc29),
[EFOC29 installation guide](https://shop.rf.guru/pages/efoc29-antenna-installation-guide). The separate, non-RF.Guru
*EFOC29 end-fed, flat top at 8 m* example was removed from the **Antennas** menu on 2026-11-28 (share links
and `.maa` files made from it carry their own model and still open).

Modelled geometry (literal endpoints, as the wire editor shows them): wire 1 (0, 0, 8) → (29.7, 0, 8), radius 1 mm,
segments −1; wire 2 (0, 0, 8) → (0, −10.3923, 2), radius 3.6 mm, segments −1; source at the start of wire 1 through the
ideal 4:1. The **29.7 m** radiator is the modelled length; the **29 m** in the table is RF.Guru's nominal product figure.

| | Sourced | Modelled |
|---|---|---|
| Radiator | 29 m starting dimension (nominal), supplied longer for fold-back tuning | 29.7 m straight (modelled length), not trimmed to a measurement, 1 mm radius (assumed; gauge not published) |
| Transformer | integrated 4:1 unun | ideal lossless 4:1 (*Balun n:1* = 4) |
| Layout | flat top, feedpoint about 7–18 m; 7–8 m reference installation | flat top at 8 m (assumed) |
| Return path | coax-counterpoise version: about the first 12 m of coax exterior, ended by the first choke at about 12 m | about 12 m (11.99999 m) shield exterior, straight, ending at (0, −10.3923, 2), perpendicular to the radiator, from 8 m down to 2 m at the choke (route assumed), 3.6 mm radius (assumed) |
| Choke | six turns through the supplied ferrite core | ideal boundary: open end of the shield wire, no coax beyond it |
| Ground | — | Sommerfeld, lower-conductivity soil εr 5, 1 mS/m (assumed, as the EFHW examples) |

All four layouts calculate the same eight frequencies in order, from 80 m to 10 m. The **RF.Guru Multiband** menu
starts with inverted L, flat top, sloper and inverted U. The app and embed open the flat top at 3.6 MHz (80 m, the
guide's tuning target). The SWRs below use the 50 Ω side of the ideal 4:1 unun.

| Band | 80 m | 40 m | 30 m | 20 m | 17 m | 15 m | 12 m | 10 m |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Frequency (MHz) | 3.6 | 7.1 | 10.125 | 14.175 | 18.118 | 21.225 | 24.94 | 28.5 |
| Flat top SWR | 2.87 | 2.39 | 13.62 | 2.89 | 1.61 | 2.78 | 14.05 | 1.21 |
| Sloper SWR | 2.75 | 2.65 | 14.73 | 2.97 | 1.52 | 2.93 | 12.81 | 1.35 |
| Inverted U SWR | 3.44 | 2.12 | 32.83 | 1.85 | 1.11 | 6.38 | 2.88 | 1.48 |
| Inverted L SWR | 3.00 | 1.62 | 25.18 | 1.87 | 1.35 | 5.87 | 2.99 | 1.57 |

On 30 m the flat top presents about 1815 − j1280 Ω at the feedpoint, or 454 − j320 Ω on the 50 Ω side of the 4:1.
Doubling the segment density moves the flat-top SWRs by 3 % or less.
Existing share links keep their saved bands, calculation frequency and geometry.
(Before 2026-11-28 the preset used a 29 m radiator and a computed shield end, with SWRs 2.58, 2.86, 17.50, 3.13, 1.53, 5.88,
8.94 and 2.84; those figures are historical.) These are model figures for the stated assumptions. They are not
measurements and are not compared with RF.Guru's typical installed VSWR (below 2.5:1, below about 3:1 on 80 m), which
RF.Guru gives as a setup target for a tuned installation, not a guarantee. No length was trimmed to approach it. Not modelled: XLPE
insulation, transformer loss and parasitics, the choke's finite impedance, the station-side coax and second choke, other
coax routes (zig-zag, near the ground), the 13 m wire-counterpoise version, the inverted-L and inverted-U layouts (the sloper is a separate example, below),
sag and nearby objects. RF.Guru advises measuring the installed antenna and tuning it by folding back the surplus wire.
Like the EFHW examples, it opens the Pattern tab in *Horizontal + vertical*.

**RF.Guru EFOC29 sloper** (`rfGuruEfoc29.sloper()`, checked by [tests/efoc29-sloper.test.js](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/efoc29-sloper.test.js))
runs from the 10 m feedpoint to a 4 m far end, (0, 0, 10) → (29.0, 0, 4), with a 1 mm radius. The 29.0 m X-run and
6 m drop give a physical radiator length of 29.61 m. The 12 m coax shield return runs from (0, 0, 10) to the ideal choke
boundary at (0, −8.944272, 2), with a 3.6 mm radius. It uses the flat top's 4:1, soil and *Horizontal + vertical* view.

**RF.Guru EFOC29 inverted U** (`rfGuruEfoc29.invertedU()`) uses the supplied Sommerwire share geometry.
The three 1 mm radius radiator wires run (0, 0, 6) → (0, 0, 12) → (16, 0, 12) → (16, 0, 5), for 6 + 16 + 7 = 29 m.
The 3.6 mm radius coax shield counterpoise runs (0, 0, 6) → (0, −12, 1), giving 13 m to the ideal choke boundary and
42 m across all four wires. The readout shows a 6 m feed at w1b and a 12 m top. The model uses an ideal 4:1 transformer,
copper, 50 Ω, Sommerfeld soil (εr 5, 1 mS/m) and automatic segmentation. It opens at 3.6 MHz in *Horizontal + vertical*.
Existing links open their saved geometry.

**RF.Guru EFOC29 inverted L** (`rfGuruEfoc29.feedEndL()`, checked by
[tests/efoc29-feed-end-l.test.js](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/efoc29-feed-end-l.test.js)) models an 8 m vertical from the 4 m feedpoint,
(0, 0, 4) → (0, 0, 12), and a 21 m horizontal, (0, 0, 12) → (21, 0, 12), both with 1 mm radius. The modeled coax
shield counterpoise runs (0, 0, 4) → (0, −12.48, 1), with 3.3 mm radius and an ideal choke boundary 1 m up. The
Geometry box measures 12.84 m for the counterpoise, 29.00 m for the radiator and 41.84 m across all three wires.
The source at w1b uses the same ideal 4:1, real Sommerfeld soil (εr 5, 1 mS/m), copper, 50 Ω, *Horizontal + vertical*
view as the flat top. The readout shows a 4 m feed and 12 m top. Existing links for the retired far-end drop still open their saved models.

**10 m mast with a buried coax return: study, no preset.** A separate study,
[validation/efoc29-mast](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/validation/efoc29-mast/README.md), asks for the feed height that minimises the worst SWR across
eight study frequencies including 10.125 MHz, with a 29 m wire (the earlier nominal length, not the 29.7 m preset) rising from the feedpoint to a 10 m mast top and then running horizontally (an
assumed inverted-L), and the 12 m coax return running down the mast and then buried to the choke. Neither Sommerwire nor
NEC-2 can model a buried wire (both reject it), so the study sweeps explicitly labelled above-soil proxies and a truncated
bound instead. It finds no defensible buried optimum: 30 m decides the worst SWR (12.6–18.7 at the best feed height of
every proxy and soil), that best height sits on an edge of the searched 0.75–9 m range for every above-soil proxy and
flips between the two edges with the proxy height, and the truncated bound gives a different antenna altogether. No mast preset was added
for that reason.

## RF.Guru VertX rigid multiband verticals

The **RF.Guru Rigid Multiband Verticals** group in **Antennas** follows **RF.Guru Multiband** and comes before
**DX Commander**. It holds four layouts of the RF.Guru VertX. A, B and C are each the model of a supplied Sommerwire
share link, kept as it is under a new name. D was designed in Sommerwire for this edition
([VertX D](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/validation/vertx-d/README.md#the-design)). Their results are simulated, not measured, and no built antenna has been
compared with them.

| Preset (full name) | Menu label | ID | Bands, MHz | Simulated SWR there |
|---|---|---:|---|---|
| RF.Guru VertX A, original layout | VertX A, original layout | 57 | 3.65, 7.1, 10.125, 14.175, 18.118, 21.225, 24.94, 28.5 | 1.28, 1.49, 9.12, 1.70, 1.65, 1.97, 3.74, 2.23 |
| RF.Guru VertX B, 10 m wire sloped out | VertX B, 10 m wire sloped out | 58 | the same eight | 1.29, 1.50, 8.68, 1.85, 1.35, 2.35, 1.87, 2.03 |
| RF.Guru VertX C, no 40/80 m wires, 15 and 10 m wires sloped out | VertX C, no 40/80 m wires, 15 and 10 m wires sloped out | 59 | 10.125, 14.175, 18.118, 21.225, 24.94, 28.5 | 25.36, 1.92, 4.17, 2.27, 8.61, 1.98 |
| RF.Guru VertX D, 20–10 m | VertX D, 20–10 m | 60 | 14.175, 18.118, 21.225, 24.94, 28.5 | 1.85, 2.17, 1.88, 2.71, 1.96 |

**A, B and C, from the links, unchanged:**

- A 35 mm tube is radiator and mast. A lead from the radial plate feeds it at a clamp 0.30 m up, with the source at
  the plate.
- Wire elements leave the clamp through holes 108.2 mm from the tube axis.
  - A and B: the 80 and 40 m wires go up beside the tube and slope toward a 16 m mast. The 15 and 10 m wires run
    beside the tube, except that B slopes its 10 m wire out.
  - C: only the 15 and 10 m wires, both sloped out.
- 64 radials of 10 m lie 0.05 m above average soil (Sommerfeld).
- Every wire is copper, the tube included, although the links' descriptions call the tube aluminium.
- Wires join at their ends only, as in the links.
- Each link's description is the preset's comment. Its lengths were tuned in Sommerwire, not on a built antenna. The
  30, 17 and 12 m bands have no element of their own.

**Opening:** each preset opens at 14.175 MHz, as its link does, not on its first band, and calculates all its bands.
The links store no pattern view, so each preset keeps the view on screen, as its link does.

The hosted MCP service refuses every band of these presets, one band at a time too: the 64 radials alone exceed its
segments per frequency. Local stdio solves each band in about 20 s. All bands in one call can take longer than its
120 s budget, so solve one band per call there (`include_bands: false`).

[validation/vertx](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/validation/vertx/README.md) has the links, the per-band impedances and the timings. Saved share
links: [VertX A](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/fixtures/vertx-a.share) · [VertX B](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/fixtures/vertx-b.share) ·
[VertX C](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/fixtures/vertx-c.share).

## DX Commander catalogue

The **DX Commander** group in **Antennas** comes after **RF.Guru Multiband** and **RF.Guru Rigid Multiband Verticals**
and before the 160 m group. It holds
Koen's two original DX Commander verticals, IDs 31 and 32, with geometry, names, results and saved links unchanged. It
also holds six presets that `dxCommanderModel()` in [index.html](index.html) rebuilds from the cut lengths in the
manufacturer's public guides. They are starting models: their results are simulated, not measured, and no built
antenna has been compared with them.

| Preset (full name and menu label) | ID | Source | Bands, MHz (opens at the first) | Simulated SWR there |
|---|---:|---|---|---|
| DX Commander Classic, 40–10 m | 51 | Unified guide, April 2024 (V1.30), pp. 8, 13, 20 | 7.1, 10.125, 14.175, 18.118, 21.225, 24.94, 28.5 | 1.45, 6.85, 9.46, 5.89, 3.21, 3.73, 1.66 |
| DX Commander Signature 9, 40–10 m | 52 | V1.30 pp. 8, 13, 21–22; 20 m foldback 104 cm from the V1.31 note | the same seven | 1.17, 3.61, 1.34, 11.99, 7.48, 7.64, 1.77 |
| DX Commander Expedition, 40–10 m | 53 | V1.30 pp. 8, 13, 16 | the same seven | 1.19, 7.14, 9.56, 4.55, 3.95, 1.94, 7.48 |
| DX Commander Expedition speed build, 40/20/15/10 m | 54 | 2024 Expedition Build for 3 elements, pp. 2–4 | 7.1, 14.175, 21.225, 28.5 | 2.98, 1.67, 1.24, 2.76 |
| DX Commander Rapide, 30–10 m | 55 | Rapide guide V1.2 (June 2021), pp. 1–3 | 10.125, 14.175, 18.118, 21.225, 24.94, 28.5 | 1.59, 2.81, 8.18, 15.85, 22.26, 2.42 |
| DX Commander Nebula 18 m, 80–17 m | 56 | Nebula guide V1.0 (November 2020), pp. 2–9 | 3.6, 5.36, 7.1, 10.125, 14.175, 18.118, 21.225 | 1.68, 4.38, 6.72, 9.50, 12.77, 16.03, 5.74 |

**From the guides:** each element's wire is the guide's cut length with its foldback included, at its plate hole.
The guides also give the pole lengths and, except for the Rapide, the radial lengths. They take the long element to
the top of the pole and back down: 40 m on the Classic, Signature 9 and Expedition, 30 m on the Rapide and 80 m on
the Nebula. The DX10 wire is 0.57 mm in conductor radius under 0.65 mm of PVC. A foldback or a return is a wire of its
own beside the element, so folded wire is not counted as height. One solve holds every element, fold, the driven
plate and the radials, so each result includes the coupling between the elements; nothing is added for it.

**Assumed** (labelled): the elements on a circle of 60 mm radius (75 mm on the Nebula) and the feed at the plate
centre. The plate is 0.10 m and the radials 0.05 m above the soil, and each fold is 6 mm from its element. The return
over the top comes down on the other side of the pole, as the Signature 9, Rapide and Nebula guides say; the Classic
and Expedition guides do not give the side. The PVC's permittivity and loss are the app's defaults. All but the Nebula
have 24 radials of 3 m; the Nebula has its guide's 30 of 10 m. The soil is average, and no coax or choke is modelled.
The guides say to tune each element on site, by its foldback or its length. Nothing is trimmed here, so several bands
show a high SWR.

The hosted MCP service refuses all bands of a preset in one call, and the Nebula from 7.1 MHz up. One frequency per
call of the others fits its work budget, but the higher bands may reach its 15 s deadline. Local stdio solves them
all.

[validation/dx-commander](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/validation/dx-commander/README.md) has the sources with pages and archive captures and the
coverage of the whole range: Signature 12.4, POTA Venture, the arrays, Rapide PLUS, the Signature 9 MK2 and the resale
names. It also has the results, the coupling diagnostic and the sensitivities. Saved share model:
[Expedition speed build](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/fixtures/dx-commander-expedition-speed.share).

## Measured loads and field validation

A load can carry the measured impedance of a real part in place of ideal component values: **load type 3**, a table
of `[frequency MHz, R Ω, X Ω]` rows with the series impedance between the part's two terminals (an inductive
reactance is positive), plus a line of the user's own words about the reference plane. It is optional; every other
load, every saved link and every `.maa` file works as before.

- In the app: Loads, type **Measured Z(f) table**, then **Table…** to paste or open a Touchstone `.s1p` file (S, Z or
  Y, any stated unit and reference resistance) or a table headed `MHz,R,X`. [feednet.js](feednet.js) holds the import
  and its limits; the solver part is in [engine.js](engine.js).
- Between rows R and X follow straight lines. Outside the rows the data is never extrapolated: the solve is refused
  with the load, its range and the frequency named. Rows that are not passive (R < 0, |Γ| > 1) are refused and never
  repaired. A table holds at most 1001 rows.
- It is a one-port. It is not a transformer and does not replace the ideal balun ratio, and on a drawn feed-line
  shield wire it is that conductor's series common-mode impedance, not a mixed-mode choke. A solver element for real
  transformers and chokes is deferred, with the interface proposed in
  [validation/feed-network/INTERFACE-PROPOSAL.md](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/validation/feed-network/INTERFACE-PROPOSAL.md).
- Share links and Save .maa carry the table. A copy of the app from before this change refuses a link that holds one,
  with a message. MMANA-GAL gets a fixed R + jX at the design frequency.
- The MCP tools take the same load (`type: 3`, `zf`, `plane`) with no new tool and unchanged hosted limits.
- The power box, and `power` in the MCP output, list a measured load like any other load, with the loss of that same
  solve: half the table's resistance at that frequency times the squared current through the gap. The junction rule
  of the model applies to that solve as to any other, and a share link or `.maa` file carries the rule and the table
  together ([tests/integration-mixed-model.test.js](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/integration-mixed-model.test.js),
  [mcp/test/integration.test.js](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/mcp/test/integration.test.js)).

How the table is placed in the model is checked against analytic controls in
[validation/feed-network/README.md](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/validation/feed-network/README.md): the loaded solve equals the two-port
reduction of the unloaded wires to 1.2 × 10⁻¹⁴, a two-wire line ended in a complex table stays within 2 % of line
theory up to 14.2 MHz (largest difference 1.86 %; above that the difference grows to 13.8 % and is reported, not
claimed), and the power balance of a loaded dipole closes within 0.11 %. Those controls use formulas for ideal
parts.

**No measurement exists in this repository.** Whether a model agrees with a built antenna can only be shown by
calibrated measurements. [validation/field/README.md](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/validation/field/README.md) holds the protocol for that, capture
templates for calibrated complex S11 sweeps and for branch currents, registered and untouched holdouts for the
TermiLoop and the DX Commander, and a tool that compares a model with a capture in complex quantities at the
capture's reference plane. It reports a synthetic self-test as what it is and never as evidence.

## How it works

- **Wires**: thin-wire method of moments in the MININEC style: pulse currents at the nodes, constant charge per
  segment, reduced kernel, point matching, k − 1 unknowns at a k-wire junction, tapered segmentation as in
  MMANA-GAL.
- **Real ground**: the reflected field is split into a quasi-static image (the perfect mirror scaled by
  (εc − 1)/(εc + 1), integrated with the same reduced kernel as the wires) and a smooth remainder from the Sommerfeld half-space
  integrals, tabulated once per frequency and interpolated during the matrix fill: the same organisation as NEC-2,
  with the formulas derived independently and written without numerical cancellation.
- **Far field**: sum over all segments with Fresnel reflection; gain relative to input power, so wire, load and
  ground losses lower it.
- **Where the power goes**: a power box under the geometry box gives the shares of the power the sources accept:
  each load, the wire and its insulation, each lossy line, and the far field. What is left is named for what it is:
  numerical error in free space and over perfect ground, "ground and unresolved" over real ground (ground loss is
  never computed on its own), and no energy balance at all with mirror currents. With several sources the power per
  source is signed and only the total decides; a result that is not passive shows no shares. Nothing is clamped. <!-- [power] energy account -->
- **.maa files**: `engine.js` keeps the MMANA-GAL codec (`MM.parseMAA`, `MM.toMAA`) as it was. The page's `.maa`
  format layer (`maaFormat` in `index.html`) reads and writes the `Sommerwire GND` soil line over it, and every `.maa`
  file the page or the MCP server opens or writes goes through that layer: **Open .maa**, **Save .maa**, the `maa`
  input of every MCP tool and `export_maa`. The layer refuses what no file can hold; it changes no number the codec
  reads or writes.

The Help tab describes every model in detail, with references.

## Electrical topology and junction diagnostics

Which wires are joined is part of the model, and the solver decides it in the mesh: mesh nodes that fall in the same
0.01 mm grid cell are one node ([engine.js](engine.js) `buildMesh`). A wire end is always a mesh node, so wire ends
that share a point are always joined. A point inside a wire is a mesh node only where a segment boundary happens to
fall, so a wire end that rests on the inside of another wire, and two wires that cross, are joined at one segment
count and not at the next, and the solve says nothing either way. [topology.js](topology.js) (`SWTopology`) reads
the graph the solver built and reports it. It never joins, moves or splits anything.

**Two reproductions**, each pinned by a test:

- *The parity-dependent T.* A 10 m wire with a branch from its middle, fed on a 2 m wire in line with it, in free
  space at 14.175 MHz, lossless. With 20 segments on the 10 m wire the branch is joined (three conductors on that
  node): 708.83 − j2563.15 Ω. With 21 it is open, with no current at its foot: 743.50 − j2517.79 Ω. With 22 it is
  joined again: 709.62 − j2563.36 Ω. The solver gives no warning in any of the three.
- *The grounded DX Commander built-in.* Its 2.49 m (10 m band) element w12 starts at z 0.01 m; the hub corner its
  neighbours share (w1e, w2b, w8b) is at z 0.00995 m. The 0.050 mm between them is less than the two radii together
  (1.60 mm) and more than the grid, so w12 is not connected and carries no current at its foot: 40.89 + j10.39 Ω at
  7.15 MHz, 32.66 − j118.79 Ω at 28.5 MHz. The external file
  [models/DX Commander 16 radials.maa](models/DX%20Commander%2016%20radials.maa) is a separate model and has no such
  slip: all six elements start on their corners (six junctions of four conductors, the sixteen radials on one
  node of seventeen), no warning, 48.53 − j17.56 Ω at 7.15 MHz.

**The report** (in the Geometry box, and as `topology` in the MCP `validate_model` and `solve` output): every
junction with the number of conductors that meet on it (`w1e+w2b+w8b ×3`; a wire that passes through counts twice),
the open ends, and:

| code | level | what it means |
|---|---|---|
| `mesh-junction` | warning | a wire end on the inside of another wire, where the mesh can put a node: joined (`connected: true`) or not at this segmentation, and another segment count or frequency can change it |
| `mesh-crossing` | warning | two wire axes that meet inside both wires: the same, for a node of each |
| `near-miss` | warning | not connected, and closer than the two wire radii together (at least 0.5 mm, at most 5 mm): a slip in a coordinate far more often than a design |
| `near-ground` | warning | a wire end above the ground by no more than its radius (at least 0.5 mm, at most 5 mm), outside the 0.1 mm ground contact: not earthed |
| `open-port` | warning | a source or load on an open wire end (the solver warns of the source itself; a load there silently does nothing) |
| `frequency-dependent` | warning | the wires are joined differently at two frequencies of the model: those results are for different antennas |
| `gap` | advisory | not connected, wider than a near miss, up to 5 mm or the two radii together: taken as intended |
| `open-tee`, `open-crossing` | advisory | with the opt-in below: a wire end on another wire, or wires that cross, open by the rule the model asked for |

Warnings are probable slips or joints that depend on the mesh. Advisories are open and taken as meant: intentional
gaps are told apart from near misses by their width. Wider gaps are not listed. A junction made on the centre of a
wire that has a source or load at its centre is kind `centre`, not a warning: the solver gives such a wire an even
segment count, so that node is there at every segmentation (a feed line drawn from the middle of a centre-fed
dipole). House wires count with radius zero and are not searched against each other; their junctions and open ends
carry `house: true` in the report, and the Geometry box and the MCP output count them without listing them.

**The opt-in: junctions at wire ends only.** `junctions: 'explicit'` in the model (**Calculate → Junctions → Wire
ends only**; a share link carries the field, a `.maa` file a `Sommerwire JUNCTIONS: explicit` comment line, the MCP
`model` an optional `junctions`). Only wire ends then go through the node grid; a mesh node inside a wire is always
a node of its own. Tested properties:

- *Closed.* A junction made of wire ends is meshed and solved bit for bit as before.
- *Open.* A gap stays open, and the T on an unbroken wire is open at every count: 743.91 − j2517.02 Ω (20),
  743.50 − j2517.79 Ω (21), 743.85 − j2517.18 Ω (22), 740.82 − j2516.19 Ω (40), 740.46 − j2516.39 Ω (41). That is the
  ordinary drift of a finer mesh, without the steps of 35 Ω in resistance and 45 Ω in reactance between 20 and 21.
- *No auto-weld.* Crossing wires whose mesh nodes coincide are not joined, whichever wire comes first.
- *Refinement.* One signature from 4 to 80 segments and from 3.5 to 50 MHz, and one graph on three bands for each of
  400 random models with tees, crossings and wires on the ground (the default rule changes its graph on some of them).
- *It only removes joints the mesh made.* A model without them has the very same mesh under both rules; that holds
  for every built-in example and bundled `.maa`.

The default is unchanged: a model without the field has the solver input, link payload and `.maa` text it always
had, and links saved before this work decode, re-encode and solve the same
([tests/fixtures/topology-tee-legacy.share](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/fixtures/topology-tee-legacy.share),
[tests/fixtures/topology-dx-commander-grounded.share](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/fixtures/topology-dx-commander-grounded.share)). Under
the opt-in a branch needs wire ends: split the wire where another one should join it. That includes the centre
node of a centre-fed wire.

**Built-ins.** Of the 58 built-in examples and bundled `.maa` files, 53 raise nothing. The grounded DX Commander
has the near miss above. The EFHW-8010 inverted V (example and file) has w1 and w3 crossing beside the 0.2 m link
that carries its loads, not joined. The dual-band Yagi pair (example and file) has 15 crossings where the parasitic
elements pass through the axis of the boom wires, not joined, and two gaps of 10 and 15 mm as advisories. No
built-in changes its graph across its own bands, and none gets another mesh from the opt-in. **No built-in is changed.** For the DX Commander the connection is probable (its five other
elements are on their corners, and so are all six in the 16-radial file) but the file alone does not prove it, and
the repair is not isolated: w12 on the corner (z1 0.01 → 0.00995) moves every band, by 0.18 Ω at 7.15 MHz and 46 Ω
at 28.5 MHz (32.66 − j118.79 Ω → 5.95 − j81.39 Ω, SWR 10.7 → 30.7). The built-in keeps its geometry, default results
and saved links, and shows the warning.

**API** (for other code, such as a convergence check; plain JSON results; `model` is the numeric model given to
`MM.solve`):

| call | returns |
|---|---|
| `SWTopology.analyze(model, f, opts)` | the report for the mesh `MM.solve(model, f)` uses: `{ mode, f, tolerance, junctions, openEnds, warnings, advisories, counts, canonical, signature, approximate }`; with `opts.freqs` also `stable` and `frequencies: [{ f, signature }]` |
| `SWTopology.ofMesh(model, mesh, opts)` | the same report for a mesh already built: `MM.solve(model, f).mesh` or `MM.solvedMesh(model, f)` |
| `SWTopology.signature(model, f, opts)` | `report.signature` only |
| `SWTopology.graph(mesh, wireMap)` | `{ canonical, signature }` of a mesh alone, without the report. With `wireMap` (one `{ wire, first, last }` per wire of the mesh) the pieces of a wire that was cut are named as that wire, so a mesh of wire pieces compares with the model's own |
| `SWTopology.compare(a, b)` | `{ same, onlyA, onlyB }` for two reports or canonical texts: the nodes that differ |
| `SWTopology.across(model, freqs, opts)` | `{ same, signatures, diff, text, approximate }`: one model at several frequencies |
| `MM.solvedMesh(model, f, budget)` | the mesh `solve()` builds (boom correction and the coarser cut of long passive wires included), without solving |

`canonical` is the text `swt1` followed by one line per electrical node, in wire order:
`N|<members>|<conductors>[|G][|O]`, with members `w3b` (begin of wire 3), `w3e` (its end) and `w2*` (inside wire 2),
`G` for a ground contact and `O` for an open end. Two wire ends joined: `N|w1e+w2b|2`; the T joined by the mesh:
`N|w2*+w3b|3`; a wire lying on the ground: `N|w2*|G`, once, however it is cut. `signature` is `swt1-` and the 64-bit FNV-1a hash of that text as 16 hex digits. It depends on which
conductors are joined and on nothing else: not on segment counts, frequency, coordinates or the junction rule.
Equal signatures mean the same electrical graph of the same wire list (reordering or splitting wires renames them).
Compare electrical results of two meshes or two frequencies only when their signatures are equal:

```js
require('./engine.js'); require('./topology.js');
const { SWTopology } = globalThis;
const coarse = SWTopology.analyze(model, f), fine = SWTopology.analyze(refined, f);
if (coarse.signature !== fine.signature) console.log(SWTopology.compare(coarse, fine));   // not one antenna
```

**Limits.** Distances are between wire axes and wire ends, and the widths above are a judgement: a deliberate gap
narrower than the two radii is reported as a near miss. Parallel wires that overlap along their length are seen
only where a wire end rests on the other wire; an overlap with no end near is not reported. Nothing is split or
joined for you. For a model with more than 2500 unknowns the solver cuts long passive wires coarser, one whole mesh
per wire it tries; the report repeats that only within a work bound and otherwise describes the mesh before the
cut, marked `approximate` (wire ends are joined the same way in both). The solver's worker and `?embed=1` are
untouched: the page makes the report beside the geometry summary.

Checked by [tests/topology.test.js](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/topology.test.js) (the T, the report, distances, signature),
[tests/topology-explicit.test.js](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/topology-explicit.test.js) (closed, open, no auto-weld, refinement),
[tests/topology-builtins.test.js](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/topology-builtins.test.js) (DX Commander, the 16-radial file, every
built-in, saved links), [tests/topology-optin.test.js](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/topology-optin.test.js) (share, `.maa`, app fields),
in Chromium by [tests/topology-browser.test.js](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/topology-browser.test.js), for the MCP output by
[mcp/test/topology.test.js](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/mcp/test/topology.test.js), and for the file lists and these notes by
[tests/topology-docs.test.js](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/topology-docs.test.js).

## Validation

Compared with nec2c (the C translation of the public-domain NEC-2), same geometry and comparable segmentation (NEC-2
feeds the centre of an odd segment, Sommerwire a node between even ones), average ground (εr 13, 5 mS/m), Sommerfeld
ground in both. The gains are the peaks of one elevation cut:

| Case | nec2c | Sommerwire |
|---|---|---|
| 20 m dipole at 0.3 m | 100.3 + j55.0 Ω, −5.77 dBi | 100.1 + j53.4 Ω, −5.78 dBi |
| 20 m dipole at 1 m | 63.9 + j8.5 Ω, −0.76 dBi | 63.7 + j7.0 Ω, −0.77 dBi |
| 20 m dipole at 10 m | 71.2 − j12.7 Ω, 7.06 dBi | 71.0 − j14.2 Ω, 7.06 dBi |
| Vertical dipole, bottom at 0.5 m | 89.6 − j2.9 Ω, 0.27 dBi | 89.3 − j4.6 Ω, 0.27 dBi |
| λ/4 vertical, 16 × 5 m radials at 5 cm, 7.1 MHz | 44.9 − j35.9 Ω, −1.21 dBi | 44.2 − j38.5 Ω, −1.18 dBi |

Resistance agrees within 1–3 %, gain within 0.1 dB; the reactance offset of 1–4 Ω is the usual difference between
MININEC- and NEC-style current expansions. On the DX Commander's small, crowded hub the codes differ more; a power
balance over perfect ground shows NEC-2 losing about 20 % of the input power there while Sommerwire conserves it,
which points to NEC-2 but does not prove either result. These are comparisons between programs, not measurements.
The decks, outputs and scripts are in [validation/nec2c](https://github.com/Guru-RF/sommerwire/tree/24889655981b72931a61b065402b0bb7c26d42e6/validation/nec2c).

<!-- [power] energy account -->
The power box has its own fixtures in [validation/power](https://github.com/Guru-RF/sommerwire/tree/24889655981b72931a61b065402b0bb7c26d42e6/validation/power): free-space controls with known losses
close within 0.07 % (resistor, copper, steel, lossy insulation, a lossy mismatched line against the textbook
formula); a lossless antenna over perfect ground approaches 100 % in the far field as the angular grid is refined; a
terminated two-wire line agrees with line theory within 1 % in resistance; the TermiLoop approximations are pinned
as shipped and close within 0.05 % in free space. nec2c is compared both raw and normalised by its own power balance,
with the feed at the same point in both programs. Two things the fixtures record rather than hide: two wires 50 mm
apart with 20 and 80 segments give a two-port that is 3 % non-reciprocal and returns power under one drive (the box
then shows no shares), and a power balance that closes does not show that the segmentation is fine enough.
<!-- [power] end -->

**Mesh convergence.** The opt-in check on the Calculate tab compares three meshes of one model. Its controls are in
[validation/convergence](https://github.com/Guru-RF/sommerwire/tree/24889655981b72931a61b065402b0bb7c26d42e6/validation/convergence): a feed point where five wires meet converges (0.06 Ω at the last
refinement); a branch that ends on an unbroken wire is reported as a changed topology, although its last
refinement alone (0.83 %, 0.12°, 0.002 dB) would pass every gate; the weakly radiating mode of two wires 50 mm
apart on unequal meshes is reported as unstable; a sixteen-sided loop whose sides stay one segment at any density
is refused (its three meshes would be identical, at j64.32 Ω where sixteen segments per side give j66.01 Ω); an
evenly divided dipole whose impedance moves by 1.099 Ω and then by 1.065 Ω is not called converged, although both
steps are inside the gates. These compare meshes of the same solver. They show whether a result still depends on
the segmentation, not whether it is right.

With the junction rule and measured loads ([tests/integration-convergence.test.js](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/integration-convergence.test.js),
in Chromium [tests/integration-browser.test.js](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/tests/integration-browser.test.js)): with Junctions at wire ends only
the same branch is open on all three levels, so the check compares one antenna and gives its verdict on it. Targeted
refinement on that model, where a mesh node of the unbroken wire lies at the branch, is reported as unavailable after
one solve: its finer levels are meshes of wire pieces, and the solver joins the ends of pieces wherever they meet. A
dipole with a measured part in one arm is resonant at 14.203 MHz on all three levels with the table read at every
solve; the same part held at its value at 14.175 MHz (7.5 − j6.25 Ω) would give 14.293 to 14.295 MHz. A window that leaves the
table is not searched and costs no solve. On a quarter-wave vertical over sixteen radials the share of a measured
load in the power account is 12.05 %, 11.99 % and 11.98 % on the three levels, each account closing within 0.15 %.

## Limitations

Thin wires only; a wire touching the ground switches the impedance to the perfect mirror, and the gain is then
approximate (marked ≈, and limited so the pattern never holds more power than the feed supplies); no buried wires, layered
soil or ground wave; walls and other dielectrics apart from wire insulation are not modelled; baluns are ideal
transformers; wires are joined only where their mesh nodes coincide, which the junction report lists and warns of
but never repairs; close parallel wires whose segment ends do not line up can get the power and loss of the current
between them wrong, even negative, which a warning names but nothing repairs; at most 2500 unknowns. Ground loss is not computed on its own: the power box gives it only together
with the numerical error, by difference. The
Help tab lists these and the open questions in full.

The mesh convergence check shares all of these limits: every level uses the same thin-wire kernel, source and ground
model, so its finest level is a fine comparison, not ground truth.

## Repository layout

```
index.html           the application, with engine.js, topology.js, structgen.js, hexgen.js, efhwgen.js, feednet.js and help.html beside it
closemesh.js         the warning for close parallel wires whose segment ends do not line up, on the solved mesh (loaded by index.html only, not by the MCP server)
convergence.js       the opt-in mesh-convergence check, with convergence-ui.js for its card (loaded by index.html only, not by the MCP server)
fourport.js          the opt-in four-port drive study of the bundled 40 m four-square, with fourport-ui.js for its card (loaded by index.html only, not by the MCP server)
brand/               logo and icon (light, dark and auto-switching SVG)
tools/               make_logo.py, which generates the logo files
models/              example model files (.maa)
tests/               node --test regression tests (embedded presentation and band strip layout, RF.Guru presets and Antennas menu groups, feed and top height tiles, geometry box, junction report, power box and energy account, the accuracy features together in tests/integration-*.test.js, and far-field and polarization results)
mcp/                 read-only MCP server (local stdio and hosted Streamable HTTP) over the same engine and model code, with its own node --test tests
deploy/cloudrun/     container checks, native Cloud Run deployment, smoke test and runbook for mcp.sommerwire.app
Dockerfile           the hosted MCP container image (.dockerignore keeps it to the runtime files)
validation/nec2c/    comparison with NEC-2: decks, outputs, scripts
validation/efoc29-mast/  EFOC29 on a 10 m mast with a buried return: feed-height study on above-soil proxies, with a nec2c check
validation/efhw-monoband/  monoband EFHW inverted-Ls for 160, 80 and 40 m: horizontal-length sweep for the widest in-band SWR 2 window
validation/power/    energy account fixtures: closure controls, two-wire line, TermiLoop, the close-wire defect, nec2c raw and normalised
validation/convergence/  opt-in mesh-convergence check: junction, close-pair and DX Commander controls, targeted against all-wires refinement
validation/dx-commander/  DX Commander catalogue: sources and coverage matrix, the study of the six presets (results.json), MCP timing
validation/vertx/    RF.Guru VertX A, B and C: the supplied links, their per-band study (results.json), assumptions and MCP limits
validation/vertx-d/  RF.Guru VertX D, 20–10 m: the design (geometry.json, model.mjs), the search, the study of the final model (results.json), limits
validation/feed-network/  measured Z(f) load (type 3): analytic controls with stored results, and the deferred multiport interface proposal
validation/field/    field-validation protocol, capture templates, registered holdouts and the comparison tool (no measured data)
validation/multiport/  opt-in multiport candidate (validation only, not loaded by the app or the MCP server): several port states from one stock fill and factorization, qualified against the ordinary solver, with its labels
```

## Acknowledgements

Sommerwire was written from published methods; no code from MMANA-GAL, MININEC or NEC was used. It builds on the
work behind MININEC (Julian, Logan and Rockway), NEC-2 (Burke and Poggio), Sommerfeld's half-space solution, and
MMANA-GAL, whose `.maa` format it shares. The hexbeam example follows Steve Hunt G3TXQ's broadband design.

[ON6URE](https://on6ure.be) Joeri Van Dooren ([RF.Guru](https://shop.rf.guru)) modelled and contributed the original
RF.Guru EFHW inverted-L and EFOC29 examples from published dimensions. Later fork additions included simulated
160, 80 and 40 m EFHW inverted-L variants and flat tops for 40/20 m (EFHW4020) and 20 m (EFHW20) using ideal
49:1 ununs. The presets are in the app and MCP, with reproducible simulated SWR sweeps.
[Provenance and assumptions](#rfguru-efhw-inverted-l-examples-provenance-and-assumptions) ·
[The EFOC29 example](#rfguru-efoc29-example-provenance-and-assumptions) ·
[Monoband inverted-Ls #70](https://github.com/Guru-RF/sommerwire/pull/70) · [49:1 flat tops #76](https://github.com/Guru-RF/sommerwire/pull/76)

The fork restored all eight bands across the four EFOC29 layouts and added EFOC17 and EFOC8, EFOC30, EFOC1712
flat top and sloper, and the EFOC8040 centre-stub sloper. The TermiLoop approximations gained two 12 m termination
layouts, and the original 8 m built-in was later retired while its saved shares remained usable. The DX Commander
group adds a catalogue rebuilt from the manufacturer's public guides beside Koen's original DX Commander verticals
([sources and coverage](https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/validation/dx-commander/README.md)).
[EFOC29 and EFOC8 grouping #66](https://github.com/Guru-RF/sommerwire/pull/66) ·
[EFOC17 and EFOC8 flat tops #52](https://github.com/Guru-RF/sommerwire/pull/52) · [EFOC17 layouts #56](https://github.com/Guru-RF/sommerwire/pull/56) ·
[Centre-stub sloper #60](https://github.com/Guru-RF/sommerwire/pull/60) · [EFOC30, EFOC1712 and EFOC8040 #64](https://github.com/Guru-RF/sommerwire/pull/64) ·
[EFOC1712 sloper #68](https://github.com/Guru-RF/sommerwire/pull/68) ·
[12 m TermiLoops #58](https://github.com/Guru-RF/sommerwire/pull/58) · [8 m retirement #62](https://github.com/Guru-RF/sommerwire/pull/62)

## Licence

Sommerwire, this edition included, is free software under the [MIT License](LICENSE):
Copyright (c) 2026 ON9PK Koen Van den Heuvel, and Copyright (c) 2026 ON6URE Joeri Van Dooren (RF.Guru) for the RF.Guru
edition. Anyone may use, copy, modify, merge, publish, distribute, sublicense or sell it, for any purpose, as long as
the copyright notices and the licence text are kept with it. It comes without any warranty.

Copies published earlier keep the terms they came with. Koen released upstream versions up to 1.10.0 under the
Unlicense and moved to the MIT License from 1.11.0 ([8aed595](https://github.com/KoenVdH/sommerwire/commit/8aed595468871c4ae8d850bc44c6ffb24a3b6a23)). Earlier
copies of this edition offered upstream material under the Unlicense and original RF.Guru contributions under
Apache-2.0, after earlier Unlicense grants ([last licence before MIT](https://github.com/Guru-RF/sommerwire/blob/905ab997f80efd0dabbde6aba1ebefcf7ced3037/LICENSE)).
nec2c, used for the NEC-2 comparison in `validation/nec2c`, is not included and keeps its own licence (GPL-3.0); the MCP
server's npm dependencies keep theirs.
