# Close-wire passivity: a replay of a known stock defect

This folder records a known defect of the stock solver. It does not repair it.

Two parallel lossless 10 m wires, 50 mm apart in free space at 14.175 MHz, each have a feed gap at the centre.
Meshed with 20 segments (wire A) and 80 segments (wire B), they give a two-port whose Hermitian part has a negative
eigenvalue. Under the frozen historical drive, the solver's total accepted power is **negative** while the currents it
solved radiate a **positive** power. A lossless structure cannot do that. These are simulations of an idealised
geometry, not measurements.

```
node validation/close-wire-regression/replay.js [--out <record.json>] [--diagnose]
```

Run it from the repository root. It needs only Node and the files of this repository, and takes about 10 s.

| exit | status | meaning |
| --- | --- | --- |
| 0 | `KNOWN-DEFECT-REPRODUCED` | A completed replay in which every gate passed: the defect is present, exactly as recorded. **Green does not mean the result is right.** Nothing else exits 0. |
| 1 | `GATE-FAILURE` | A gate failed while every pinned input is unchanged. That is not a fix: look at the runtime, the platform or this harness. |
| 2 | — | Usage, IO or internal error: an unknown argument, `--help` (it prints the usage line and runs nothing), an `--out` file that cannot be written, or an exception. The record is written before the report is printed, so a failed write prints no STATUS line. |
| 3 | `PROVENANCE-REFUSED` | `engine.js`, `fourport.js` or `fixture.json` differs from its pinned sha256. The record does not apply, so nothing is compared. |

`--diagnose` matters only when exit 3 refuses. It then computes every case and gate anyway and still exits 3. That
output is a diagnosis of the changed input, never a reproduction: the STATUS line reads
`PROVENANCE-REFUSED (diagnosis only)` and the record has `status.diagnose: true`. With unchanged inputs, `--diagnose`
changes nothing.

It is an explicit command, run on purpose, for example after a change to `engine.js` or `fourport.js`. Its file names
are not test-file names, so `node --test`, `node --test tests/` and `node --test validation/` never collect it, and a
legitimate engine update cannot make the default suites fail through it. Do not name it in a `node --test` command
either: the runner would show exit 0 as a passing test, a green mark that means the defect is still there, and exit 3
after an engine change as a failing one.

`--out` writes the whole record as JSON. It holds:
- the raw terminal V and I per port, the signed work per port and its total;
- Y from two stock unit solves, the Hermitian eigenvalues, and the reciprocity numerator and denominator;
- the matrix residual and the conditioning;
- the independent and the native far-field power;
- the solver's warnings and its account flags;
- every gate with its value and limit;
- the run: Node and V8 versions, the platform, the arguments, the start time and the checkout's absolute path
  (`run.root`; remove it before sharing a record).

Run-times are kept apart, under `timing`, and are never gated.

## What is frozen

`fixture.json` holds everything that is frozen, each item with its source:
- the geometry of `validation/power/fixtures.js` `closeWires(d, segs)`;
- the drive;
- the cases;
- the conventions (reference plane, phasor, signed work, Y, reciprocity, flux, residual);
- the bands and the comparators.

`replay.js` pins the sha256 of `engine.js`, `fourport.js` and `fixture.json`.

The drive is V_A = 0.7183757535339199 − j0.007880532496986769 V and V_B = −0.695610648238033 V (peak, 1 V norm). It is
the weakest Hermitian mode of the stock 20/80 two-port, frozen once. These are the same digits as the local MomWire
comparison runner (not in this repository). `tests/four-port.test.js` holds the same drive in polar form at full
precision, and `tests/power-budget.test.js` and `tests/power-readout.test.js` round it to 10 digits. The replay checks
that this run's weakest eigenvector still equals the frozen drive (gate D11).

## Cases and recorded figures

Figures are rounded here. The record keeps every bit. P is ½ Re(V conj I) in W.

| case | N | P_A W | P_B W | total W | flux W | λmin S | reciprocity |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| RCW-BAD, 50 mm, 20/80 (both wire orders) | 98 | +1.177e-5 | −1.334e-5 | **−1.570e-6** | +3.332e-6 | **−3.140e-6** | 2.997e-2 |
| SAFE, 50 mm, 80/80 (both orders) | 158 | −3.418e-6 | +5.318e-6 | +1.900e-6 | +1.884e-6 | +1.813e-6 | 5.4e-15 |
| MOD, 1 m, 20/80 (both orders) | 98 | +7.109e-5 | +1.297e-4 | +2.008e-4 | +2.008e-4 | +4.011e-4 | 1.491e-3 |
| ISO, wire A alone, 20 segments, 1 V | 19 | +5.477e-3 | | +5.477e-3 | +5.474e-3 | +1.095e-2 | |
| ISO, wire B alone, 80 segments, 1 V | 79 | | +5.616e-3 | +5.616e-3 | +5.615e-3 | +1.123e-2 | |

The pairs use the frozen drive and the isolated wires use 1 V. Reciprocity is |Y_AB − Y_BA| / mean(|Y_AB|, |Y_BA|). For
RCW-BAD that is 3.646e-4 S / 1.217e-2 S.

- **Solve accuracy.** In every case but SAFE (above the four-port tap's cap of 120 unknowns), the matrix residual is at
  most 4.7e-16 and κ₁ of the impedance matrix at most 2.5e4. The linear solve is accurate to rounding for the matrix
  as filled, so the defect lies in the filled matrix, not in the solve.
- **Mesh and spacing.** With equal meshes the two-port is reciprocal and passive. At 1 m spacing it is passive, though
  still not reciprocal (1.5e-3).
- **Isolated wires.** Their accepted power matches the independent flux to 5.8e-4 (A) and 3.2e-5 (B) relative, so the
  integrator and the engine agree where nothing is wrong.

## One port returning power is not the defect

Signed work per port is P_k = ½ Re(V_k conj I_k):
- **positive:** source k supplies the antenna;
- **negative:** the antenna returns power into source k.

A passive network allows a negative port. Power then passes from one port to the other through the coupling.

- **SAFE under the very same drive.** Port A returns 3.418e-6 W, the total is +1.900e-6 W, and that total leaves as
  radiation (flux 1.884e-6 W, 0.85 % apart).
- **A constructed drive on SAFE.** It makes port B return 5.398e-3 W while the total stays +5.399e-3 W, again matching
  the flux (3.9e-5 apart). That drive is V_A = 1 V and V_B = −s Y_BA/|Y_BA| with s = |Y_BA| / (2 Re Y_BB).

The defect is the **total**. For lossless wires in free space, the total must equal the outgoing radiation. RCW-BAD has
a total of −1.570e-6 W while its currents radiate +3.332e-6 W, so it creates power.

The solver's own warning ("Negative feed resistance: this result is not physical") looks at single ports. It fires on
RCW-BAD, on SAFE and on the constructed drive alike, so it cannot tell the two situations apart. The account
(`MM.power.budget`) can: it flags RCW-BAD `non-passive` and SAFE `source-absorbs`.

## Relation to other records

- **In the suite.** `validation/power-close-wire.test.js`, `tests/power-budget.test.js`, `tests/power-readout.test.js`
  and `tests/four-port.test.js` already pin this defect: its unknowns, eigenvalues, reciprocity and negative total work
  (also through the four-port tap, whose refusal rules bound the residual and the conditioning), and what the account
  says about it. The replay re-checks some of the same figures, as fixed comparators with the same bands, and leaves
  those tests as they are. What it adds:
  - both wire orders;
  - an independent far-field integral, so "the currents radiate outward" does not rest on the engine's own far field;
  - the same frozen drive on the equal-mesh and 1 m controls, and a constructed drive under which one port returns
    power on a passive pair;
  - the raw terminal record (V, I, signed work, Y, eigenvalues, the reciprocity numerator and denominator, residuals and
    κ₁ for both orders and the controls);
  - a fail-closed engine pin that tells a changed engine (exit 3) from a changed reproduction (exit 1).
- **The multiport qualification slices (S1, S2; recorded outside this folder).** These refuse the 20/80
  two-port at the matrix stage, with `non-passive` and λmin = −3.140461e-6 S. That refusal never solves a drive. The
  negative accepted power reproduced here comes from the plain stock solve, and is a separate observation.

## When `engine.js` changes

Exit 3 is intended. Do not update a pin or a comparator to make the replay pass.

A change meant to fix this defect needs its own qualification before this record is touched. It must define its gates
before any result, and cover:
- the frozen cross-work under this drive, against an independent reference;
- passivity and closure against an independent far field;
- refinement;
- a held-out case with unequal radii.

Earlier remedies failed at least one of these, so all of them are needed. The change must pass them without clipping,
output symmetrization or compensating normalization. Only after such a qualification may the record be redone
deliberately:
- a new `format` version;
- new comparators, each with its reason;
- the old figures kept in the history.
