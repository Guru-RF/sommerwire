# Multiport qualification, bounded slices S1 and S2 (validation only)

A candidate core that solves one Sommerwire model for several independent port states with one stock matrix fill and one
stock factorization, and a harness that qualifies it against the ordinary solver. Nothing in the app, the embed, the share
format or the MCP server loads or links anything in this folder; no production file is changed. It is not a feature,
has no public API and is not meant for the website. Whether the site serves it depends on how the site is published:
when GitHub Pages serves the root of `main` as is (`.nojekyll`), every tracked file outside `.github/` is published,
this folder included (`/validation/multiport/…`); when the site is published from a GitHub Actions artifact, the
folder is served only if that artifact includes it. Status, evidence and the exact go/no-go are in the lanes' handoffs
and preregistrations, which are kept outside this repository.

```js
const core = require('./validation/multiport/core.js');
const out = core.solve({ model, f, ports, states, opts });   // { ok: true, ... } or { ok: false, refused: { stage, code, why, detail } }
```

`model` is the page's numeric model (`numericModel()` shape) with no sources; `f` in MHz; `ports` `[{ id, at, point?, dir? }]`;
`states` `[{ id, terms: [one termination per port] }]`; `opts` `{ dirs?: [[elevation°, azimuth°]], flux?: false, unqualified?: true }`.

## Port contract (v1, unchanged in S2, /3, /4 and /5)

- **Port.** The series delta gap stock `engine.js` places for a source at `w<k><b|c|e>` (strict lower case, k ≥ 1):
  `locate()` picks the gap half, `partSign()` the basis functions across it. A port must have exactly one unknown across
  its gap, and that unknown belongs to it alone.
- **Attachment.** `w<k>c`: an interior node of one wire with exactly two segments of that wire (the stock centre rule
  must already give an even segment count: the mesh without the port and with it must be identical, segment by
  segment, or the call is refused as `remesh`; nothing is ever remeshed). `w<k>b` / `w<k>e`: only a ground contact
  (perfect ground) with one segment. Refused: a free wire end (`free-end`), a node shared with another wire or with
  more than one unknown (`junction`), two ports on one gap (`coincident`).
- **Polarity and place.** Positive current flows along the port segment's direction, which is the wire's own direction
  from (x1, y1, z1) to (x2, y2, z2). A declared `dir` (unit vector) must satisfy dir·resolved ≥ 1 − 1e-12, else
  `port-polarity`. A declared `point` (metres, mesh coordinates, ground height offset included) must lie within 1e-9 m
  of the resolved gap node, else `port-point`. Reversing a wire therefore reverses the port: the same physical drive
  needs the opposite voltage (checked, A3).
- **Phasors.** Peak volts and amperes, exp(+jωt), phase in degrees; a drive is mag∠phase formed exactly as stock forms
  a source (`mag·cos`, `mag·sin`).
- **Reference plane.** The gap terminals of the series source. A fixed model load in the same gap sits inside the plane,
  in series (`ports[k].fixedLoadInGap`, `plane`).
- **Terminations** (one per port and state):
  - `drive {mag, phase}`: an ideal voltage source V across the gap.
  - `short`: zero terminal voltage, V = 0. This is not an open and not a match.
  - `open`: I = 0 through the declared gap. That is not the same as an unexcited continuous wire, which is a short.
    It has no stock representation, so open states are **unqualified**: the gates are their own constraints and
    independent circuit checks, not Calculate parity.
  - `load {R, X}`: a passive series R + jX (R ≥ 0) across the gap: V = −Z_L·I.
- **Signed work** (watts, mean):
  - port work w_p = ½ Re(V_p I_p*), positive into the antenna;
  - source work W_src = Σ w_p over driven ports;
  - load work W_L,p = ½ R |I_p|² ≥ 0, equal to −w_p;
  - fixed model loads ½ R |I_half|²;
  - apparent A = Σ ½ |V_p||I_p|.
  - Source work and load work are kept apart and never netted silently.
- **Impedances.**
  - Drive impedance Z_p = V_p / I_p (stock formula), only for a driven port with |V| above the floor and |I| above
    floor_I = max(1e-12 A, 1e-10 × the largest port current). Otherwise it is `null` with the reason, for example a
    cancelled current (near-zero active Z).
  - Terminal impedance `Zth_p`: 1 V at p; every other drive and short at 0 V; opens and loads as in the state.
- **Port matrices.**
  - `Y` is the raw short-circuit admittance (Y_pq: current at p for 1 V at q, all other gaps shorted), never
    symmetrized or clipped.
  - `Zoc = Y⁻¹` only when κ₁(Y) < 1e10. It is unqualified, because an open gap has no stock form.
- **Fields.** Radiation intensity U (W/sr) of the coherent complex currents, computed by the unmodified
  `MM.makePattern` with a 1 W reference (U = gain/4π). The normalized gain 4πU/W_src is given only when
  W_src > 1e-9·A. The flux ∫U dΩ (whole sphere in free space, the sky over perfect ground) comes from `MM.power.radiated`.
  Gain or power patterns are never summed. Zero excitation, real ground and unasked directions return `null` with the
  reason.
- **Reciprocity and passivity.**
  - Reciprocity is reported, never enforced: |Y − Yᵀ|max / max|Y|, flagged above 1e-8 (the released `fourport.js`
    definition).
  - Passivity is enforced. λ_min of (Y + Yᴴ)/2 must be ≥ −1e-10 × max|λ|; a provably non-passive network is refused
    (`non-passive`) with its eigenvalues. An unconverged check is refused too (`passivity-unchecked`).

## Algorithm and work per call

1. **Admission.** Shape, caps and scope are checked before any mesh or allocation of the solver.
2. **Two stock meshes.** `MM.solvedMesh` builds the mesh without the ports and with zero-volt sources at the ports;
   the two must be identical.
3. **One tapped fill.** The released `fourport.js` `instrument()` is applied to an in-memory copy of `engine.js`. Its
   two exact anchors must each occur once, or the call is refused as `tap-unavailable`. Stock `solve()` fills and
   loads the matrix and hands it over just before stock `luFactor`. The tapped mesh must be the checked mesh.
4. **One stock factorization.** Then P unit right-hand sides (1 V at one gap, built as stock builds a source) and N
   further solves for the exact κ₁ (< 1e10). Each unit solve's residual ‖Ax − b‖∞ / (‖A‖∞‖x‖∞ + ‖b‖∞) must be ≤ 1e-11.
5. **Per state:**
   - The open and load ports are solved on the port network: the rows are equilibrated, solved with the stock LU, κ₁
     is checked (< 1e10), and the result is refined with residuals in twice the working precision.
   - The antenna currents are the superposition Σ V_q x_q, each basis current rounded once (compensated sums).
   - The state is checked against the stock matrix (residual ≤ 1e-11), the open gaps (|I| ≤ floor_I) and the load
     relations (|V + Z_L I| ≤ 1e-10 (|V| + |Z_L||I|)). Any failure refuses the whole call.
6. **Why compensated arithmetic.** The current of a near-open port is a tiny difference of large currents. At a
   1 GΩ load it is about 1e-7 of its terms, which plain double sums cannot hold to the load relation. A unit state is
   one exact product, so it is the stock unit drive bit for bit.

Counters in every answer: `meshes` 2, `taps` 1, `factorizations` 1, `unitSolves` P, `condSolves` N, plus the small
port factorizations and reductions.

## Budget and refusals

- **Caps.** These are checked before anything is allocated beyond the input:
  - ports ≤ 6, wires ≤ 16, states ≤ 64, |seg| ≤ 400 per wire;
  - an upper bound of the stock segment count ≤ 6400;
  - input values ≤ 20000, counted with an early stop;
  - then, on the stock mesh, unknowns ≤ 800.
- **Refusal codes, by stage.**
  - `tap`: `tap-unavailable`.
  - `admission` (no mesh, no tap): `bad-input`, `unresolved`, `duplicate`, `budget`, `non-finite`, `bad-term`,
    `non-passive-termination`, `model-sources`, `unsupported-network` (lines), `unsupported-model` (boom, insulation,
    radio side, the junction mode, a lossy conductor, an unknown model field), `unsupported-load` (not R + jX),
    `unqualified-ground` (real ground).
  - `mesh` (no tap): `budget`, `mesh-warning`, `remesh`, `fixed-load-unresolved`, `unresolved`, `junction`,
    `free-end`, `coincident`, `port-point`, `port-polarity`.
  - `matrix` (one tap): `solver-refused`, `remesh`, `mesh-warning`, `non-finite`, `singular`, `residual`,
    `ill-conditioned`, `non-passive`, `passivity-unchecked`.
  - `state` (the whole call): `ill-conditioned-state`, `state-residual`, `open-constraint`, `load-constraint`,
    `non-finite`.
- **`{ unqualified: true }`.** This option admits real ground and lossy conductors for regression only. The answer is
  marked `qualified: false`, and patterns, flux and the energy closure are unavailable.
- **Labels (`sw-multiport-candidate/5`).** `qualified`, `envelope`, `unqualifiedCodes` and `unqualifiedWhy` (one
  reason per code) say what the qualification evidence covers. They change no number: the numerics are those of `/1`.
  `/3` is the S2 labels plus one correction (`ground-contact-centre`); `/4` adds the S2-1 contact bound
  (`ground-contact-unported`); `/5` adds the S2-1 conductor bound (`ground-ports-one-conductor`). All three are
  described below.
  - `S1`: free space, or perfect ground with every wire clear of the ground; a lossless conductor, one to three ports
    at wire centres, no fixed load.
  - `S2-1`: perfect ground, one or two ports, each at a ground contact (`w<k>b` / `w<k>e`) of a conductor of its own
    (`/5`), and no other ground contact (`/4`), no fixed load.
  - `S2-2`: free space, four or five ports at wire centres, no fixed load.
  - `S2-3`: free space, one to three ports at wire centres, exactly one fixed type-1 load (R ≥ 0, any X) at the strict
    centre `w<k>c` of a wire without a port, at an interior node of that wire only.
  - Answered but labelled unqualified (`envelope: null`), each with its code: `real-ground`, `lossy`, `ports-6`,
    `ground-port-real`, `ground-ports-3`, `ground-centre-mixed`, `ground-contact-centre`, `ground-contact-unported`,
    `ground-ports-one-conductor`, `many-ports-pec`, `fixed-loads-2`, `fixed-load-pec`, `fixed-load-ground-port`,
    `fixed-load-many-ports`, `fixed-load-in-port-gap`, `fixed-load-on-port-wire`, `fixed-load-position`,
    `fixed-load-junction`.
  - `ground-contact-centre` (`/3`): a wire touches the ground and every port is a wire-centre port. S2 labelled this
    `S1`, but the S1 ground fixtures are 5 to 6.5 m above perfect ground and no S1 or S2 fixture has a wire on the
    ground with centre ports (S2-1 qualifies ports at the contacts themselves). The contact is read from the checked
    stock mesh, not from the port kinds or the order a wire is written in: a node the engine marks as a ground contact
    (`node.ground`, within 1e-4 m of the ground after the height offset), at either end of a wire, over perfect or real
    ground. With a ground-contact port present, `ground-centre-mixed` already covers any centre port.
  - `ground-contact-unported` (`/4`): the call has a ground-contact port, and some ground contact is not the
    single-segment end of a wire with its own declared port. Examples are another earthed wire, the far end of a wire
    led back to the ground, and a wire that lies inside the contact tolerance (its interior nodes, two segments each,
    and its other end).
    - S2 and `/3` labelled such a call `S2-1` when no other code applied: they counted the ports at contacts, not the
      contacts. The S2-1 evidence (M1, M2) is one or two contacts, each the single-segment end of a wire with its own
      declared port.
    - Declaring each hidden contact as a ground-contact port held shorted gives bitwise the same currents (checked with
      two, three and four contacts) and the label of the existing rules: `S2-1` with two contacts, `ground-ports-3`
      with three or more (and `many-ports-pec` from four ports). An undeclared contact is not qualified by that
      equivalence.
    - A wire inside the band with both ends declared stays refused (`non-passive`).
    - Without a ground-contact port, `ground-contact-centre` names every contact, so the two codes never meet. With
      mixed ports the code is added next to `ground-centre-mixed`.
  - `ground-ports-one-conductor` (`/5`): two or more ground-contact ports sit on one conductor. A conductor is read
    from the checked stock mesh: its nodes joined by its segments (the ground plane joins nothing). Each port's
    conductor is that of the mesh node the port resolves to, not one read from the port's name or from the order or
    direction the wires are written in.
    - S2, `/3` and `/4` labelled such a call `S2-1` when no other code applied. The S2-1 evidence (M1, M2) puts each
      ground-contact port on a conductor of its own, one monopole each.
    - The smallest case is N1 of the publication review: a one-segment wire inside the contact tolerance with a port
      at each end. Both of its contacts are single-segment ends with their own ports, so `/4` passes it. Example: a
      5 m wire of 1 mm radius 1e-5 m above perfect ground at 50 MHz, one segment, ports `w1b` and `w1e`: κ₁ ≈ 1.2,
      Z11 ≈ 1.1e-8 + j0.014 Ω, the stock solve bit for bit. The wire crossing the plane (−5e-5 to +5e-5 m, 15 MHz)
      and the wire wholly below it within the tolerance (−9e-5 m, 30 MHz) are the same case.
    - A conductor of two or three wires with a port at both feet is the same case: N1's wire written as two wires with
      its middle raised to 1e-3 m (0.9 mm above the tolerance band), a half loop, an inverted U. A rule on the two ends
      of one wire would leave them `S2-1`.
    - The numbers do not change. Z11, κ₁ and the smallest eigenvalue of (Y + Yᴴ)/2 of every such row are those
      before `/5` (`H5`), and every unit state is the stock solve bit for bit (`S5`). The two-segment N1 wire and the
      band wire with both ends declared stay refused (`non-passive`).
    - A conductor with one ground-contact port and a further, unported contact is `ground-contact-unported`'s (`/4`);
      a call can carry both codes.
  - `groundContact` (`/3`, `/4`) lists those nodes for every answer (`[]` when nothing touches the ground):
    `{ node, point, wires, ends, segments, port }`.
    - `point` is in mesh coordinates, and `wires` is 0-based as `ports[].wire`.
    - `ends` are the wire ends on the node (`w<k>b`: a wire's first node, `w<k>e`: its last; none for a node inside a
      wire).
    - `segments` is the stock node's segment count, and `port` the id of the declared ground-contact port on the node,
      or `null` (both `/4`).
  - An open termination is labelled at the state level (`states[k].qualified`), and a terminal impedance with another
    port open is labelled per port (`ZthQualified`).
  - An envelope covers the preregistered tested combinations of its slice (geometry class, frequencies, meshes, states)
    only; it is not a claim about any other model.
  - The envelopes are structural. They read what kind of call it is (the medium, the kind and number of ports, the
    ground contacts and the conductors that carry them, the fixed loads), not how far a wire is from the ground, its
    radius against that height, or its mesh. A structural envelope is not a physical accuracy certificate:
    `qualified: true` says that the call is of a kind the qualification fixtures exercise and that the candidate
    reproduces the stock solver on the stock mesh, not that the model is physically valid, converged or measured.
  - **Inherited limits.** These are stated here; `/3`, `/4` and `/5` do not change them, except the one marked as
    corrected.
    - **No height bound for S1, nor for the other wires of an S2-1 call.** S1 has no evidence near the ground: its
      ground fixtures are 5 to 6.5 m up, and a wire just outside the 1e-4 m contact tolerance is labelled `S1`. Row
      `nc-gap` of `label-fixtures.js` pins that label rule; it is not coverage. The answer steps at the tolerance: a
      monopole starting 1.0e-4 m up is `S1` with Z ≈ 24 − j775 Ω, and at 0.99999e-4 m it is a contact
      (`ground-contact-centre`) with Z ≈ 75 + j42 Ω (review rows `B1`, `B1c` in `contact-fixtures.js`). The same holds
      beside a ported monopole: a passive wire whose lower end is 1.0e-4 m up gives `S2-1` with Z ≈ 38.6 + j20.9 Ω, and
      at 0.99999e-4 m that end is a contact (`ground-contact-unported`) with Z ≈ 43.2 + j36.4 Ω. This is an inherited
      engineering and fixture-coverage limit: no S1 or S2 fixture has a wire near the ground other than the ported
      monopoles rising from their contacts, so no height bound has evidence behind it, and none is set.
    - **The contact is the stock predicate.** Every node less than 1e-4 m from the ground after the height offset
      counts. The S2-1 fixtures sit at z = 0 exactly; a ported wire end 5e-5 m above or below the ground is labelled
      `S2-1` without a fixture of its own (review rows `A6`, `A7`).
    - **Corrected in `/5`: a one-segment wire inside the tolerance with a port at each end.** S2, `/3` and `/4`
      labelled it `S2-1` whenever it passed the passivity check (N1 of the publication review); `/5` labels it
      `ground-ports-one-conductor` (above). With two or more segments its interior nodes are contacts, which `/4`
      catches.
    - **The contact flag belongs to the merged mesh node.** Mesh points that round to the same point of the engine's
      1e-5 m grid become one node, which keeps the point of the wire written first. Within 0.5e-5 m of the tolerance
      the flag can therefore depend on the wire order: wire ends 1.04e-4 and 9.6e-5 m up give `S1` one way and
      `ground-contact-centre` the other, with Z ≈ 16.5 − j133 Ω and 280 − j19 Ω (review rows `B2`, `B2r`). The labels
      follow the solver.
    - **`M3 :predicate` is not independent evidence of contact.** It re-evaluates the engine's own formula on the
      engine's node points, which pins the tolerance and the height offset. `Q4` checks the contact codes and `S2-1`
      against the stock mesh and the declared port positions, without the candidate's label code, on the same stock
      flag. `Q5` checks the conductor code the same way, with each port's node from the engine's own port resolution
      (`MM.locate`) and each conductor walked along the nodes' own segment lists.
    - **External records.** The preregistrations and handoffs cited in comments are kept outside the repository. `D4`
      (last-bit differences between the page and Node) is reported and gates nothing.

## Replay (the test entry of this folder)

This folder is an opt-in suite, like the other nested validations: `node --test tests/` and the stock
`validation/*.test.js` glob do not run it, and nothing deploys from it. Run it from the repository root:

```sh
npm --prefix mcp ci --ignore-scripts      # once: the MCP parity test uses the server's locked dependencies
TMPDIR=<short dir> SW_REQUIRE_CHROMIUM=1 SW_REQUIRE_MCP=1 \
  SW_MOMWIRE_LOAD_GROUND=<MomWire load+ground lane folder> SW_REQUIRE_MOMWIRE=1 \
  SW_MULTIPORT_RESULTS=<dir> node --test validation/multiport/
```

- `SW_REQUIRE_CHROMIUM=1` fails the browser tests instead of skipping them when no Chromium is found (`SW_CHROMIUM`
  names the binary; see `tests/chromium.js`). A short `TMPDIR` keeps Chromium's profile path short.
- `SW_REQUIRE_MCP=1` fails the MCP part of `label-parity.test.js` instead of skipping it when `mcp/node_modules` is
  missing.
- `SW_MOMWIRE_LOAD_GROUND` names the folder of the MomWire load+ground benchmark lane (the one holding `runs/load` and
  `runs/ground`). The B1–B5 benchmark test reads its two analysis reports, whose bytes are pinned by sha256 in
  `fixtures.js`. MomWire and its output are not part of this repository: without the folder that test is skipped with
  the reason, and `SW_REQUIRE_MOMWIRE=1` makes it a failure.
- `SW_MULTIPORT_RESULTS` (optional) writes one JSON record per fixture: every gate with its value and limit.

A skipped test is reported as skipped, never as passed. The whole folder takes several minutes on a desktop.

### Ferrite warning engine successor

The original records used engine SHA-256 `0cdfae715828496bfc4bb35313fd0ccb2e2b6ff3e3f8f25f8bacb2784d65e75a` at `f17cd6155abc5a38044000b4a7fa15c3d1e583ee`. Its strict gates correctly refuse the ferrite warning fix. The replay now pins the separately tested successor, `37d72c408b8e1cd99050d9f794ab3c0dbf6f3e75981cb4ccd3e04b28832bf67d`, which fixes the warning receiver without changing the numerical model. The replay changed no numerical results, fixtures, limits or MomWire report pins; the close-wire defect and the historical B5 miss remain. A one-byte change to the successor still fails the provenance checks.

### MomWire report pair (2026-12-07)

The B1–B5 benchmark reuse test in `validation/multiport/qualification.test.js` reads these paths relative to
`SW_MOMWIRE_LOAD_GROUND`. B0 checks the SHA-256 of each file as supplied.

| Test input | SHA-256 | Report source |
| --- | --- | --- |
| `runs/load/analysis/report.json` | `811e11fb6fac2b4cc0c97616cf1818fa5b3638b008e4d288bb429633b47a77f0` | The original analyzer regenerated the report from the surviving 2026-12-04 raw load data. Its bytes match the original pin. |
| `runs/ground/analysis/report.json` | `654119014bb5b3db8bdd27c59a2098a3907a8c5714c1c8e0bd93ce5f9d859368` | Copied as-is from the first full PEC ground run of the 2026-12-07 successor lane, recorded at 10:26:53 UTC before either repeat. |

The original PEC report and its raw outputs were lost. Its SHA-256 was
`616c569f6623104055ea32a8f0ee3151f6f34813dafe201f18ca61fef6048d63`. The successor reran the original model
with Sommerwire `5e98a1811da80b7d3444e7e26098f8d30906dc14` and MomWire BS2 `5cc9f3d65821fc4502f07dd197773cbacab9d949`.
Each report embeds the hashes of both raw solver files, which include run times. The repeat therefore supplies new
report bytes even when its benchmark values reproduce the archived values exactly.

`qualification.test.js` holds the frozen constants, the primary fixtures, the controls, the refusals, the benchmark
reuse and the regressions. `holdout.test.js` holds the holdouts, and `calculate-browser.test.js` real Chromium
Calculate. The gates, tolerances and fixtures are preregistered in the S1 lane's `PREREG.md`, with its deviations in
`PREREG-DEVIATIONS.md`. The second slice is `s2-fixtures.js` and `s2-compare.js` with `s2-qualification.test.js`,
`s2-holdout.test.js` and `s2-calculate-browser.test.js`, preregistered in the S2 lane's `PREREG-S2.md`;
`s2-d4-browser.test.js` is a report-only diagnostic of the last-bit differences between the page and Node (it gates
nothing). The `/3` correction is `label-fixtures.js` with `label-controls.test.js` (the ground-contact rows in either
wire orientation, the no-contact controls, and rows for the two S2 codes that had none, `lossy` and
`fixed-load-junction`, each with its stock facts and stock parity), `label-parity.test.js` (the label on the model
the share codec, the page's `.maa` writer and reader and the MCP server's `resolveSource()` and `prepare()` hand to the
solver) and `label-parity-browser.test.js` (real Chromium: Calculate after a share link, `?embed=1`, and the page's
Save .maa bytes loaded through Open .maa).

The `/4` bound is `contact-fixtures.js` with `contact-controls.test.js`, which covers:
- calls with a ground-contact port and a further contact: two contacts with one declared; three and four contacts
  behind fewer ports; a wire inside the contact band, with its interior contact nodes, in either direction;
- the S2-1 controls (M1, M2);
- the declared-short pairs (bitwise the same currents, a different label);
- wire order, wire direction and port order (506 variants);
- the independent review's 41 archived geometries, each with its archived Z11 (five significant digits) or refusal
  (stage and code) reproduced;
- the non-passive refusal, kept;
- `Q4`, the contact invariant over every label table.

Its `PARITY` and `BROWSER` cases run through `label-parity.test.js` (`I4`) and `label-parity-browser.test.js` (`CL4`).

The `/5` bound is `conductor-fixtures.js` with `conductor-controls.test.js`, which covers:
- N1 (a one-segment wire inside the contact band with a port at each end, in three placements) and the same conductor
  written as two or three wires, each with the stock mesh's conductors, the numbers before `/5` and stock parity;
- wire order, wire direction, port order and port ids (328 spellings), and the `/4` M2 order family, kept `S2-1`;
- the controls: M1 and M2, the review's F1 rows, a half loop with one port, and two conductors of which one has two
  wires;
- the two non-passive refusals, kept;
- `Q5`, the conductor invariant over every label table.

Its `PARITY` and `BROWSER` cases run through `label-parity.test.js` (`I5`) and `label-parity-browser.test.js` (`CL5`).

Fresh-solve parity shows that the candidate reproduces the ordinary solver on the same fixed stock mesh. It does not
prove physical validity or mesh convergence.
