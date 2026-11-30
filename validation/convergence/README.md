# Opt-in mesh-convergence check: controlled cases and the DX Commander

> **Result.** The check solves a model on three meshes (as modelled, then twice and four times as fine) and says
> whether the feed impedance and the peak gain have stopped moving. On the controls below it calls a well-formed
> junction converged, refuses to call a junction converged when refinement changes how the wires connect, marks
> the weakly radiating mode of two close wires on unequal meshes as unstable, and refuses a model whose wires
> cannot be cut finer instead of comparing three identical meshes. On the DX Commander, refining only the feed,
> the wires that carry current and the wires that run close together comes about seven times (40 m) and ten
> times (20 m) closer to the fine comparison than refining every wire, for the same number of unknowns. The fine
> comparison is a finer mesh of the same solver, not ground truth: one more targeted doubling moves the 20 m
> result on by 0.453 Ω. These are simulated figures, not measurements. The solver was not modified, and a normal
> calculation is unchanged.

Reproduce from the repository root (Node.js only):

    node validation/convergence/study.js          # the study, writes results.json (about 20 s)
    node --test tests/convergence-study.test.js   # solves it again and compares with results.json and these notes
    node --test tests/                            # everything, including the page tests when Chromium is installed

## What is compared

Three levels at 1×, 2× and 4× the model's own segmentation density: the two automatic densities (DM1, DM2) are
multiplied and so is a fixed segment count, so tapers stay tapers. Level 1 is the model object itself, bit for bit
the mesh of a normal calculation. For every level the check records the complex feed impedance of every source,
the peak gain, the gain in the direction of the level 1 peak, and the connection graph of the solved mesh. The
resonant frequency is compared only when a frequency window is given (see below).

Gates at the last refinement, level 2 to level 3:

| Quantity | Gate | Origin |
|---|---|---|
| Impedance magnitude | 2 % | proposed gate of the model-accuracy study |
| Impedance phase | 2° | proposed gate of the model-accuracy study |
| Peak gain, and gain in the level 1 peak direction | 0.15 dB | proposed gate of the model-accuracy study |
| Resonant frequency (window only) | 0.1 % | this module's own choice |
| Settled floor | a quarter of a gate | this module's own choice |
| Shrink margin | the last change at most 0.9 of the one before | this module's own choice |

The gates are engineering gates for the named controls. They are not a guarantee for an arbitrary model.

The trend is judged on the two refinements. Above the settled floor a change counts as shrinking only when it is
at least a tenth smaller than the one before, and as growing when it is larger by the same margin (1 / 0.9); in
between it is neither. Under the floor (an impedance change under 0.5 % of the impedance, a gain change under
0.0375 dB) the trend is not judged, and the reason says so instead of calling the change settled. See
[the trend rule on one dipole](#the-trend-rule-on-one-dipole).

| Verdict | Meaning |
|---|---|
| converged | same connection graph on all levels, every gate met at the last refinement, and the change shrinking (or under the settled floor, where a trend is not judged) |
| unconverged | same graph, but a gate is exceeded, or the change is inside the gates, above the settled floor, and does not shrink |
| topology-changed | the levels connect the wires differently: they are different antennas, so there is no convergence series, whatever the numbers say |
| unstable | a level is not physical (no net input power, negative feed resistance of a single source), a feed resistance changes sign between levels, or a gate is exceeded while the change grows |
| unavailable | the check could not be made: over budget, a level that is no finer than the one before, a level that failed, levels that report different sources, cancelled, or the solver would have coarsened the mesh |

The order of that table is not the order of precedence: a changed topology comes first, then unstable, then
unavailable, then unconverged, and converged is what is left.

## Connection graph: the provisional signature, and how to replace it

Every level's solved mesh is reduced to a signature: its structural nodes (ground connections, wire ends, and
nodes where different wires meet), each written as its sorted incidences `w<wire><b|e|i>` for the begin, the end
or the interior of that wire, with `G:` in front of a ground node. Plain interior nodes of a wire are left out, so
refining a wire does not change the signature, and it holds no coordinates. Equal signatures mean the same graph;
nothing else is read from one. It is built from the actual solver mesh (`MM.buildMesh` / the mesh a solve
returns), not from the wire table.

This signature is a stand-in, local to [convergence.js](../../convergence.js) (`graphSignature`,
`signatureDiff`). It is what runs where `convergence.js` is loaded without [topology.js](../../topology.js), as in
this study and in the check's own tests. Where `topology.js` is loaded, the topology lane's stable signature takes
its place without an adapter: the check reads the graph of the junction report, `SWTopology.graph(mesh, wireMap)`,
whose canonical text is the key of a level and whose hash is the `swt1-…` signature the Geometry box and the MCP
tools show, and words a difference as that report does (`w3b on w2`, `w1 across w2`, `w3b open`, `w2 on the
ground`). The page loads `topology.js` before `convergence.js`, and the worker of the card gets the same three files
(`SWConvergenceUI.mount({ card, input, sources: ['engine.js', 'topology.js', 'convergence.js'] })`), so the worker
and the fallback without a worker read the same graph. A report says which one it read in `graph`: `topology`,
`provisional` (the stand-in) or `custom`. The two differ in one known case: a wire lying on the ground is one entry
of the junction report's graph however it is cut, where the stand-in counts its ground nodes and so sees a change
between levels.

Another signature can still be given:

- for one call: `SWConvergence.run(model, f, { signature, signatureDiff })` (also `plan` and `steps`);
- for every call: `SWConvergence.use({ signature, signatureDiff })`, once, after `convergence.js` has loaded.
  In a worker this is the form to use, because functions do not travel in a message: list the script that holds
  the signature and a one-line script that calls `use` in the `sources` of the mount call, and load the same two
  scripts in the page for the fallback without a worker.

`signature(mesh, wireMap, model)` returns `{ key }`, a string that is equal exactly when the graphs are; it may
return more for its own use. `wireMap` is `null`, or for a targeted level it maps each wire of the mesh to
`{ wire, first, last }`, the model wire it is a piece of, because a targeted mesh is built from one-segment wires.
`signatureDiff(a, b, labels)` returns the differences in words; without it a difference reads "the connection
graphs differ". Whether two graphs differ is decided by their keys alone, at the calculation frequency and at
every frequency of a resonance window; the words are only shown, and a function that returns none still leaves a
line saying which level differs. `use()` with no argument restores the default: the junction report's graph where
`topology.js` is loaded, the stand-in otherwise. Both forms are tested in
[tests/convergence-core.test.js](../../tests/convergence-core.test.js) and
[tests/convergence-ui.test.js](../../tests/convergence-ui.test.js), the junction report's graph in
[tests/integration-convergence.test.js](../../tests/integration-convergence.test.js).

## Budget: measured before anything is allocated

The plan is made from the mesh geometry alone (`MM.buildMesh`, no matrices): unknowns N and matrix memory per
level, 16 N² bytes for the impedance matrix plus 16 M² bytes for the Sommerfeld remainder over the M half segments
that carry a basis function. A model with a wire that touches the ground has no remainder matrix, because the
solver then uses the perfect image for the whole model. [tests/convergence-core.test.js](../../tests/convergence-core.test.js)
holds this estimate against the arrays the solver really allocates: equal for the DX Commander (elevated radials,
two N² and two M² arrays) and for a model with a ground rod (two N² arrays). A level over the solver's 2500
unknowns is never accepted, because the solver would coarsen that mesh or refuse it and it would not be a
refinement; that limit cannot be raised. Defaults: 2500 unknowns, 512 MiB per level, 120 s in total. The page sets
the memory budget to an eighth of the device memory the browser reports, within 256 MiB and 1 GiB, and offers 1,
2, 5 and 15 minutes. With a resonance window the budget applies to the largest mesh of the window, and a refusal
names the frequency of that mesh.

The plan also refuses a level that is no finer than the one before (see
[levels that are not finer](#levels-that-are-not-finer)).

Time is not known before level 1 is solved, so it is checked in two places. After level 1 the finer levels are
estimated from its measured time, between quadratic and cubic growth in N, and the check stops if the lower
estimate does not fit. Before level 3 the exponent measured between levels 1 and 2 (held between 2 and 3) is
used. A check stopped that way is unavailable and says which levels were not run. The page also stops a run that
has gone half as long again as its limit.

DX Commander with 16 radials: 419, 651 and 1119 unknowns at 7.15 MHz (13, 31 and 93 MiB); 651, 1102 and 1968
unknowns at 14.175 MHz (31, 91 and 292 MiB). The dual-band Yagi pair on its mast needs 3667 unknowns as modelled
at 435 MHz, where a normal calculation already coarsens the mast: the check refuses it before solving anything.

## Controlled cases at 14.175 MHz, free space

`|ΔZ|`, the change of `|Z|` and of its phase are from the level above. With two sources the changes are the larger
of the two.

### Connected junction

A 5.05 m vertical with four sloping radials, all five wires ending on the feed point; and a tee: a 10 m wire
with a 3.74 m branch from its middle, fed at the centre of a 2 m wire on one end, once with the long wire split
at the branch and twice unbroken.

| Case | Level | Unknowns | Z (Ω) | Gain (dBi) | Change | Verdict |
|---|---|---|---|---|---|---|
| Ground plane, five wires on one node | 1 | 84 | 52.57 − j0.57 | 1.89 | | |
| | 2 | 134 | 52.69 − j0.92 | 1.89 | 0.37 Ω, 0.24 %, 0.38° | |
| | 3 | 229 | 52.74 − j0.94 | 1.89 | 0.06 Ω, 0.09 %, 0.03° | **converged** |
| Tee, long wire split at the branch | 1 | 59 | 689.73 − j2509.96 | 2.17 | | |
| | 2 | 89 | 681.75 − j2492.59 | 2.17 | 19.11 Ω, 0.72 %, 0.07° | |
| | 3 | 149 | 671.39 − j2473.43 | 2.17 | 21.78 Ω, 0.82 %, 0.11° | **unconverged** |
| Tee, long wire unbroken, tapered | 1 | 51 | 685.73 − j2510.89 | 2.19 | | |
| | 2 | 81 | 702.74 − j2451.38 | 2.11 | 61.89 Ω, 2.03 %, 0.72° | |
| | 3 | 141 | 691.75 − j2432.40 | 2.12 | 21.93 Ω, 0.83 %, 0.12° | **topology-changed** |
| Tee, long wire unbroken, 21 segments | 1 | 35 | 743.50 − j2517.79 | 2.11 | | |
| | 2 | 73 | 692.42 − j2519.49 | 2.17 | 51.11 Ω, 0.47 %, 1.08° | |
| | 3 | 147 | 676.75 − j2486.81 | 2.17 | 36.24 Ω, 1.36 %, 0.14° | **topology-changed** |

- The split tee keeps its graph (`w2e+w3b+w4b` on all levels) and is inside every gate, but the change grows from
  19.11 to 21.78 Ω. Three levels that do not settle are not evidence of convergence, so it is unconverged. Its
  feed sees 2.6 kΩ, far from resonance.
- The unbroken tapered tee is connected at level 1 only (`w2 interior + w3 start`); at levels 2 and 3 the branch
  hangs free, because the long wire no longer has a node where the branch ends. Its last refinement alone, 0.83 %,
  0.12° and 0.002 dB, would pass every gate. The check reports topology-changed and marks no value as passed.
- With 21 fixed segments it is the other way round: loose at level 1, connected at 42 and 84.

For a junction on the length of a wire the check adds what to do: split the other wire at the meeting point.

### Levels that are not finer

The density ladder cannot cut every wire. A wire with Seg 0 (even segments) that is shorter than the longest
segment is one segment at any density, and a wire too short or too thick for a taper stays as it is. A loop of
sixteen straight sides, 1 m across, 5 mm radius, fed at the centre of one side, at 3.6 MHz:

| Segmentation | Level 1 | Level 2 | Level 3 | Verdict |
|---|---|---|---|---|
| Seg 0 on every side | 17 unknowns | 17, the same mesh | 17, the same mesh | **unavailable**: level 2 is no finer than level 1 |
| Tapered (Seg −1) | 17 unknowns, j64.32 Ω | 49, j65.71 Ω | 79, j65.88 Ω | **converged** |

Three identical meshes agree with each other to the last digit and say nothing: with Seg 0 this loop gives
j64.32 Ω, against j65.77 Ω with 4 and j66.01 Ω with 16 segments per side. The check refuses before solving
anything and says which setting to change. A level is refused when no wire has more segments than on the level
before.

When only some wires cannot be cut finer, the check runs and names them: a tapered 10 m dipole with a 10 cm wire
on Seg 0 a metre away is converged, with the note that w2 keeps the same segments on every level and is not
tested.

### The trend rule on one dipole

A 10 m centre-fed dipole, 1 mm radius, free space, 14.2 MHz, with four segmentations. `|ΔZ|` is the change from
the level above.

| Segmentation | Unknowns | Z at level 3 (Ω) | \|ΔZ\| level 1 to 2 | \|ΔZ\| level 2 to 3 | Verdict |
|---|---|---|---|---|---|
| Even (Seg 0) | 19, 37, 75 | 66.62 − j36.38 | 1.099 Ω | 1.065 Ω | **unconverged** |
| 21 fixed segments | 21, 41, 83 | 66.64 − j36.26 | 1.130 Ω | 1.018 Ω | **unconverged** |
| 41 fixed segments | 41, 81, 163 | 66.73 − j35.60 | 0.987 Ω | 0.692 Ω | **converged** |
| Tapered (Seg −1) | 25, 45, 83 | 66.87 − j34.67 | 0.286 Ω | 0.083 Ω | **converged** |

All four are inside the gates at the last refinement (at most 0.44 % and 0.76°). The evenly divided dipole moves
by about an ohm at each doubling, almost all of it reactance, and by nearly the same amount the second time: its
last step is 1.40 % of the impedance, above the settled floor, and 0.97 of the step before. That is the drift of
the gap source with segment length, and it is not called converged. With 41 segments the second step is 0.70 of
the first and counts as shrinking. The tapered dipole is under the floor at the last step. The 21-segment case
sits at the margin (0.90 of the step before, just over it): any margin has such an edge, and this one is the
module's own choice, not a result of the study.

### Close pair

Two parallel 10 m wires 50 mm apart, 1 mm radius, with 20 and 80 segments or 80 and 80. "Opposed feeds" drives
both centres so that the currents nearly cancel (0.718419 at −0.6285° and 0.695611 at 180°), which leaves the
weakly radiating mode; "one feed" drives the first wire only.

| Case | Level | Unknowns | Z (Ω) | Gain (dBi) | Change | Verdict |
|---|---|---|---|---|---|---|
| Opposed feeds, 20 and 80 segments | 1 | 98 | 0.07 − j40.11 and −0.08 − j38.91 | none | | |
| | 2 | 198 | −0.08 − j40.31 and 0.08 − j39.00 | 12.44 | 0.25 Ω, 0.50 %, 0.24° | |
| | 3 | 398 | −0.11 − j40.21 and 0.12 − j38.88 | 8.31 | 0.13 Ω, 0.32 %, 0.05° | **unstable** |
| Opposed feeds, 80 and 80 segments | 1 | 158 | −0.02 − j40.38 and 0.03 − j39.07 | 7.17 | | |
| | 2 | 318 | −0.02 − j40.20 and 0.03 − j38.90 | 7.21 | 0.17 Ω, 0.44 %, 0.00° | |
| | 3 | 638 | −0.02 − j40.02 and 0.03 − j38.72 | 7.21 | 0.18 Ω, 0.46 %, 0.00° | **converged** |
| One feed, 20 and 80 segments | 1 | 98 | 16.78 − j69.33 | 2.56 | | |
| | 2 | 198 | 17.08 − j69.80 | 2.44 | 0.56 Ω, 0.74 %, 0.14° | |
| | 3 | 398 | 17.27 − j69.68 | 2.37 | 0.22 Ω, 0.09 %, 0.17° | **converged** |
| One feed, 80 and 80 segments | 1 | 158 | 17.65 − j69.58 | 2.33 | | |
| | 2 | 318 | 17.65 − j69.46 | 2.34 | 0.12 Ω, 0.16 %, 0.02° | |
| | 3 | 638 | 17.58 − j69.27 | 2.34 | 0.20 Ω, 0.28 %, 0.02° | **converged** |

- On unequal meshes the weak mode takes a net −1.57 µW from its sources at level 1, so there is no gain to
  state, and both feed resistances change sign between levels. The impedance steps alone, 0.50 % and 0.32 %, are
  inside the gates. The check reports unstable.
- On equal meshes the same drive gives a steady 7.2 dBi and is called converged. Its impedance change does not
  shrink (0.17 then 0.18 Ω) but stays under the settled floor of 0.5 %. The negative 0.02 Ω of source 1 is power
  passing from one source to the other; the net input power is positive.
- With one feed the unequal pair is inside the gates, yet its gain is still falling toward the equal-mesh value:
  2.56, 2.44, 2.37 dBi against 2.33 to 2.34. Converged by the gates is not the same as right.

Whatever the verdict, a pair of wires that runs closer than one segment length alongside each other, over at
least a quarter of either wire, is named in a note, with the gap and whether the two are cut differently. Wires
that continue each other in one line are not such a pair, and neither are wires that part at a junction at more
than ten degrees. The check does not test reciprocity or passivity; see
[what is not covered](#what-is-not-covered).

## Resonance, only inside an explicit window

Without a window the check solves three times, all at the calculation frequency, and reports no resonance. With
`window: { from, to }` in MHz it evaluates the reactance of source 1 at five evenly spaced frequencies per level
and, if it changes sign exactly once, refines that crossing in at most six regula falsi steps: at most eleven
extra solves per level, each on a mesh no larger than the plan allowed for the window. Several crossings, none, or
one that is not resolved are reported as such and the resonance is not compared. Every one of those solves meshes
for its own frequency, as a sweep does, and its connection graph is checked too.

| Model | Window (MHz) | Level 1 | Level 2 | Level 3 | Steps | Solves in the window |
|---|---|---|---|---|---|---|
| 10 m dipole, free space | 13.5 to 15 | 14.5423 MHz | 14.5431 MHz | 14.5424 MHz | +0.0053 %, −0.0045 % | 7, 6, 6 |
| DX Commander, targeted | 7.0 to 7.8 | 7.2943 MHz | 7.2871 MHz | 7.2853 MHz | −0.098 %, −0.024 % | 9, 9, 9 |

## DX Commander: targeted against uniform at comparable cost

[models/DX Commander 16 radials.maa](../../models/DX%20Commander%2016%20radials.maa), 35 wires, average ground
(εr 13, 5 mS/m) with Sommerfeld integrals. "All wires" refines every wire. "Targeted" refines a wire when it
carries a source, load or line, when its peak current at level 1 is at least 10 % of the model's peak, or when at
least a quarter of it runs closer than one segment length alongside another wire; the other wires keep the mesh
of the model. It needs level 1 solved before it can plan its finer levels, and it says which wires it left alone:
those are not tested by the check. It also names the quiet wires that run beside a refined wire over a short part
of their length (here every radial: its first decimetre lies 6 cm under the hub): there the two are cut
differently on levels 2 and 3. Min seg is the shortest segment in wire radii.

The solver has no per-wire density, so a targeted level is handed to it as one-segment wires through its public
interface. Ports are moved to the piece that holds them; a port on a wire the model does not have, which the
solver ignores, stays ignored. Solver warnings of such a level are given in the model's own wire numbers.

### 7.15 MHz

| Refine | Level | Unknowns | MiB | Z (Ω) | Gain (dBi) | Change | Min seg |
|---|---|---|---|---|---|---|---|
| All wires | 1 | 419 | 13 | 48.52 − j17.56 | −1.120 | | 32.8 |
| | 2 | 651 | 31 | 48.57 − j16.68 | −1.119 | 0.882 Ω, 0.49 %, 0.94° | 16.4 |
| | 3 | 1119 | 93 | 48.60 − j16.46 | −1.119 | 0.218 Ω, 0.08 %, 0.24° | 8.2 |
| Targeted | 1 | 419 | 13 | 48.52 − j17.56 | −1.120 | | 32.8 |
| | 2 | 505 | 18 | 48.58 − j16.70 | −1.120 | 0.868 Ω, 0.46 %, 0.93° | 16.4 |
| | 3 | 651 | 31 | 48.62 − j16.49 | −1.120 | 0.213 Ω, 0.06 %, 0.23° | 8.2 |

Targeted refines w1–w8 and w10–w19 (the elements, the feed wire and the hub) and leaves as modelled w9, the hub
spoke of the 7.44 m element, which carries 7 % of the peak current and has under a quarter of its length within a
segment length of a radial, and the sixteen radials w20–w35. Both are converged.

| At comparable cost | Unknowns | Distance from the fine comparison (all wires, level 3, 1119 unknowns) |
|---|---|---|
| All wires, level 2 | 651 | 0.218 Ω |
| Targeted, level 3 | 651 | 0.030 Ω |

### 14.175 MHz

| Refine | Level | Unknowns | MiB | Z (Ω) | Gain (dBi) | Change | Min seg |
|---|---|---|---|---|---|---|---|
| All wires | 1 | 651 | 31 | 41.73 + j5.90 | −0.180 | | 16.5 |
| | 2 | 1102 | 91 | 42.18 + j6.93 | −0.178 | 1.126 Ω, 1.44 %, 1.28° | 8.3 |
| | 3 | 1968 | 292 | 42.43 + j7.44 | −0.178 | 0.569 Ω, 0.76 %, 0.62° | 4.1 |
| Targeted | 1 | 651 | 31 | 41.73 + j5.90 | −0.180 | | 16.5 |
| | 2 | 790 | 46 | 42.19 + j6.90 | −0.177 | 1.099 Ω, 1.44 %, 1.24° | 8.3 |
| | 3 | 1044 | 81 | 42.43 + j7.39 | −0.175 | 0.550 Ω, 0.76 %, 0.59° | 4.1 |

Targeted refines w1–w6, w10–w17 and w19 and leaves w7–w9, w18 and the radials w20–w35 as modelled. Both are
converged.

| At comparable cost | Unknowns | Distance from the fine comparison (all wires, level 3, 1968 unknowns) |
|---|---|---|
| All wires, level 2 | 1102 | 0.569 Ω |
| Targeted, level 3 | 1044 | 0.056 Ω |

At both frequencies the targeted level 3 costs what the uniform level 2 costs and lands much closer to the
uniform level 3, by a factor of 7.2 at 7.15 MHz and 10.2 at 14.175 MHz: the radials carry little of what the
refinement changes. At 14.175 MHz the targeted level 3 also needs 81 MiB where the uniform level 3 needs 292 MiB.

## A fine comparison is not ground truth

"Distance from the fine comparison" compares two meshes of one solver. Continuing the targeted ladder one more
doubling, to 8×, shows what that reference is worth:

| Frequency | Targeted 8× | Unknowns | Min seg | From targeted level 3 | From the fine comparison |
|---|---|---|---|---|---|
| 7.15 MHz | 48.64 − j16.39 Ω | 919 | 4.1 radii | 0.098 Ω | 0.085 Ω |
| 14.175 MHz | 42.65 + j7.79 Ω | 1554 | 2.1 radii | 0.453 Ω | 0.411 Ω |

At 14.175 MHz the result is still moving by 0.453 Ω per doubling, eight times the 0.056 Ω by which targeted level 3
differed from the fine comparison, and the shortest segments are down to twice the wire radius, where the solver's
automatic taper stops (a fixed segment count can go below that). All levels share the thin-wire reduced kernel, the
gap source and the ground model, so the series can agree with itself and still be wrong in the same way at every
level. That is why the report calls level 3 a fine comparison, says how many wire radii the shortest segments of the
finest level are when that is under 8, and why converged stays a statement about this solver on these meshes. The
nec2c comparison in [validation/nec2c](../nec2c) is the independent check for this antenna, and it is a comparison
between programs.

## With junctions at wire ends only and with measured loads

Two optional model fields change what a level is, and every level keeps them
([tests/integration-convergence.test.js](../../tests/integration-convergence.test.js); these cases are pinned by
that test and are not in `results.json`).

**Junctions at wire ends only** (`junctions: 'explicit'`). Every level of the check on all wires is the scaled model
meshed by that rule, so a wire end on the inside of another wire is open on all three. The branch on an unbroken
wire, which under the default rule is the changed topology of the case above, is then one graph on three levels,
and the check gives its verdict on that antenna: not converged, because the impedance change does not shrink
(18.750 Ω, then 21.933 Ω on the tapered mesh; 24.567 Ω, then 26.049 Ω with 20 segments on the unbroken wire).

A targeted level is different. It is a mesh of one-segment wire pieces, cut at the nodes of the meshes it stands
for, and the solver joins the ends of pieces wherever they meet, as it joins any wire ends. Where a piece ends on
a point that the rule keeps open, the pieces would connect it. The check reads the graph of the pieces in the
model's own wire numbers, sees the difference before anything finer is solved, and reports **Unavailable** with
the reason and the advice to use the check on all wires. It is not reported as a changed topology: the model's own
graph does not change, the transform cannot keep it. With 20 segments on the unbroken wire (a mesh node at the
branch on every level) this stops after one solve; with a tapered mesh, whose finer levels have no node there, the
targeted levels are solved on the same graph. The same test is made at every frequency of a resonance window.

**Measured Z(f) loads** (load type 3). The table is read at the frequency of every solve, on every level and on
wire pieces, by the solver itself. A dipole of two 5.1 m wires with the table 4 − j160 Ω at 13.9 MHz to
15 + j140 Ω at 14.4 MHz in one arm is resonant at 14.2028, 14.2033 and 14.2031 MHz on the three levels; the same
part held at its value at 14.175 MHz (7.5 − j6.25 Ω) gives 14.2929, 14.2952 and 14.2945 MHz. A calculation
frequency outside the table leaves level 1 unsolved and the check unavailable, with the solver's refusal. A
resonance window that leaves the table is not searched and costs no solve; the verdict on the impedance stands and
the note names the load, its range and the frequency. Measured data is never extrapolated.

**The power account** is not part of a verdict. Level 1 is the normal calculation, so its accepted power is that of
the power box. On a quarter-wave vertical over sixteen radials with a measured part in the vertical, the share of
that load is 12.051 %, 11.995 % and 11.978 % on the three levels, half the table's resistance at that frequency
times the squared current of that level, and each account closes within 0.15 %. Targeted, its level 3 (135
unknowns) is 0.16 Ω from the level 3 of the check on all wires (423 unknowns).

## In the page

The card is at the end of the Calculate tab. It solves nothing until **Check convergence** is pressed, runs in a
worker of the browser (or in the page itself when a worker cannot be made, and says so), can be cancelled, and is
stopped when the model or the calculation frequency changes; a finished result is then marked as belonging to the
earlier model, and its verdict is withdrawn. Values are marked green or red against their gates only for a current
result that is converged or not converged: under a changed topology, an unstable or unavailable result, or a result of
an earlier model, the numbers are shown without marks. It adds no row to the results list, writes nothing into the
model or a share link, is absent from `?embed=1`, and is not part of the MCP server, hosted or local. Changing the
junction rule or a measured table is a model edit like any other: a running check stops, a finished one is marked.
Measured in
Chromium on the development machine, with the check in its worker: DX Commander, all wires, 2.1 s at 7.15 MHz (0.29,
0.43 and 1.30 s per level) and 6.6 s at 14.175 MHz (0.54, 1.28 and 4.67 s; after level 1 the finer levels were
estimated at 6.5 to 17.6 s); targeted, 1.1 s at 7.15 MHz (0.28, 0.28 and 0.48 s). Those times depend on the machine
and are not in `results.json`.

## What is not covered

- **The kernel.** No exact or extended thin-wire kernel: results get less reliable as segments approach the wire
  radius, and the check can only say so.
- **The source.** The gap source's reactance drifts with segment length; the check sees the drift, not its cause.
- **Close wires.** The pairs are named, and a non-physical result is caught when it shows as negative input power
  or a sign change. A reciprocity or passivity probe of the multi-port admittance is not made, and meshes of close
  parallel wires are not aligned.
- **The pattern.** Peak gain and the gain in the level 1 peak direction are compared; nulls, side lobes and
  front-to-back are not.
- **Quiet wires.** A targeted check does not test the wires it leaves alone, and is not available with a boom
  correction, because the solver corrects whole elements and pieces cannot stand in for them. Where a quiet wire
  runs beside a refined one, the two are cut differently on the finer levels.
- **Wires that cannot be cut finer.** A wire that keeps its segments on every level is named and not tested; the
  check does not change a Seg setting to make it finer.
- **The trend.** Three levels give one ratio of two steps. A change that shrinks slowly passes the shrink margin
  and can still be far from its limit.
- **Ground.** Every level uses the same ground model; refinement says nothing about it.
- **Targeted with junctions at wire ends only.** Unavailable where a wire piece would end on a point that the rule
  keeps open. The check does not cut the pieces around such a point; the check on all wires is the way through.
- **Measured loads.** The table is used as given. Refinement says nothing about the data or about what the part is:
  a one-port series impedance in a gap, not a transformer and not a mixed-mode choke. No level has a measured
  ground loss, and no case here is compared with a built antenna.

## Files

- [study.js](study.js): the cases above, from the fixtures in
  [tests/fixtures/convergence-fixtures.js](../../tests/fixtures/convergence-fixtures.js).
- [results.json](results.json): what it wrote. Impedances, gains and steps to nine digits; no times.
- [convergence.js](../../convergence.js): the check. [convergence-ui.js](../../convergence-ui.js): the card.
- Tests: `tests/convergence-core`, `-run`, `-resonance`, `-targeted`, `-ui`, `-study` and, in Chromium,
  `-browser`; with the junction rule, measured loads and the power account, `tests/integration-convergence` and, in
  Chromium, `tests/integration-browser`.
