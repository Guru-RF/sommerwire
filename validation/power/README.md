# Energy account: reference fixtures

Fixtures for `MM.power` (the energy account in `engine.js`): where the power the sources accept goes in one solve.
Everything here is theory or a comparison between programs for the same idealised geometry. **None of it is measured
data**, and no figure below is a calibrated value.

| File | What it holds |
|---|---|
| `fixtures.js` | Shared helper (not a test): model builders, line theory, the two-port diagnostics, nec2c deck writer and output reader. |
| `../power-closure.test.js` | Free space with known losses, a lossy mismatched line, perfect ground under angular refinement. |
| `../power-line.test.js` | Terminated two-wire line against line theory; TermiLoop approximations (presets 38 and 39); branch currents. |
| `../power-close-wire.test.js` | A recorded solver defect: two close wires with unequal segments are not reciprocal, and can be non-passive. |
| `../power-reference.test.js` | The same structures in nec2c, raw and normalised, with the feed at the same point in both programs. |
| `nec2c-reference.js` | Writes `reference/` (decks and `results.json`) with a nec2c binary. The tests do not need nec2c. |
| `reference/` | Pinned nec2c decks and results for the two-wire line and the matched-feed TermiLoop. |

Run: `node --test validation/` from the repository root.

## The account in one paragraph

For the solved currents, `accepted = loads + conductor + insulation + lines + field` is exact algebra. The far field
is a second, independent path: the radiation intensity integrated over the sky (the whole sphere in free space).
`field - radiated` is the remainder. In free space and over perfect ground nothing can absorb it, so it is numerical
error ("unresolved"). Over real ground it is ground loss plus numerical error, not separated ("ground and
unresolved"): ground loss is never computed on its own. With mirror currents and a real-ground pattern the two paths
are not an energy balance at all. Nothing is clamped.

## 1. Controls that must close (14.175 MHz, 10 m dipole, 1 mm radius)

Shares of the accepted power, 1° × 4° grid:

| Control | Loads | Conductor | Insulation | Far field | Left over |
|---|---:|---:|---:|---:|---:|
| Lossless | 0 | 0 | 0 | 0.99935 | 0.00065 |
| 50 Ω in the feed point | 0.43005 | 0 | 0 | 0.56958 | 0.00037 |
| Copper | 0 | 0.01162 | 0 | 0.98773 | 0.00064 |
| Galvanised steel | 0 | 0.26738 | 0 | 0.73212 | 0.00050 |
| Lossy insulation (1 mm, εr 3, tan δ 0.05) | 0 | 0 | 0.01516 | 0.98421 | 0.00064 |
| Resistor, copper and insulation | 0.41483 | 0.00668 | 0.00877 | 0.56936 | 0.00037 |

The acceptance figure is closure within 1 %; these close within 0.07 %. Second routes: the resistor's share is
R / R<sub>feed</sub> exactly; the copper share agrees within 1 % with the rise of the feed resistance over the
lossless wire, and within 6 % with the textbook estimate for a sinusoidal current.

A dipole fed through a lossy line that is not matched (3 dB/100 m × 20 m at 50 Ω, 10 dB/100 m × 30 m at 50 Ω,
6 dB/100 m × 40 m at 300 Ω): line loss 0.15427, 0.54127, 0.60883 of the accepted power, equal to
`1 - (1 - |Γ|²) / (A - |Γ|²/A)` within 1 ppm.

Perfect ground, lossless, far field over accepted power as the angular grid is refined:

| Grid (elevation × azimuth) | 6° × 12° | 3° × 6° | 2° × 5° | 1° × 4° | 0.5° × 1° |
|---|---:|---:|---:|---:|---:|
| 5.1 m vertical on the ground | 0.99907 | 0.99975 | 0.99988 | 0.99996 | 0.99998 |
| 10 m dipole at 10 m | 0.99851 | 0.99913 | 0.99925 | 0.99932 | 0.99933 |
| 10 m dipole at 30 m | 0.99911 | 0.99929 | 0.99932 | 0.99934 | 0.99935 |

What is left for the dipole is the mesh, not the grid: with 11, 21, 41, 81, 161 equal segments the free-space dipole
closes to 0.99857, 0.99953, 0.99989, 0.99999, 1.00001.

## 2. Terminated two-wire line and TermiLoop

Two 13.4 m wires 0.2 m apart (1 mm radius), a jumper at each end, the source in the middle of one jumper and 500 Ω in
the middle of the other; free space, lossless. Z0 = (η/π) acosh(D/2a) = 635.4 Ω.

| MHz | Line theory | Sommerwire, 0.1 m segments | Sommerwire, automatic taper | nec2c, 0.1 m (raw; balance 1.0000) | Resistor share | Radiated share |
|---|---|---|---|---|---:|---:|
| 1.85 | 551.8 + j115.0 | 552.1 + j113.4 | 551.3 + j111.6 | 553.6 + j117.3 | 0.999999 | 1.0 · 10⁻⁶ |
| 3.6 | 688.1 + j149.8 | 689.0 + j145.8 | 687.5 + j144.3 | 694.7 + j150.8 | 0.999988 | 1.2 · 10⁻⁵ |
| 7.1 | 731.5 − j132.5 | 729.6 − j140.8 | 724.1 − j138.7 | 729.3 − j141.4 | 0.999898 | 1.0 · 10⁻⁴ |
| 14.175 | 633.6 + j152.4 | 636.2 + j137.9 | 642.1 + j141.1 | 648.1 + j151.3 | 0.999700 | 3.0 · 10⁻⁴ |
| 28.5 | 796.4 − j56.9 | 788.7 − j94.2 | 777.3 − j99.9 | 785.6 − j95.7 | 0.998581 | 1.4 · 10⁻³ |

Resistance within 1 % of line theory (automatic taper 2.5 %); the reactance differs by the two 0.2 m jumpers, which
line theory leaves out. Resistor plus far field is the accepted power within 3 ppm.

TermiLoop approximations at 12 m as shipped (copper wire, ground εr 5 and 1 mS/m, 4:1 ideal transformer), shares of
the accepted power; then the same wires in free space with lossless wire, where resistor plus far field must be
everything:

| Preset, MHz | Resistor | Copper | Sky | Ground and unresolved | Free space: resistor | Free space: far field |
|---|---:|---:|---:|---:|---:|---:|
| 38 far end, 3.6 | 0.99357 | 0.00389 | 0.00107 | 0.00147 | 0.99772 | 0.00222 |
| 38 far end, 7.1 | 0.28741 | 0.00815 | 0.45106 | 0.25338 | 0.25824 | 0.74225 |
| 38 far end, 14.175 | 0.64987 | 0.00690 | 0.19883 | 0.14440 | 0.67236 | 0.32739 |
| 38 far end, 28.5 | 0.50738 | 0.00838 | 0.31367 | 0.17057 | 0.50568 | 0.49383 |
| 39 feed end, 3.6 | 0.99449 | 0.00323 | 0.00090 | 0.00138 | 0.99801 | 0.00195 |
| 39 feed end, 7.1 | 0.90372 | 0.00663 | 0.05419 | 0.03547 | 0.92025 | 0.07989 |
| 39 feed end, 14.175 | 0.84112 | 0.00406 | 0.09576 | 0.05907 | 0.83973 | 0.16034 |
| 39 feed end, 28.5 | 0.54458 | 0.01228 | 0.28102 | 0.16211 | 0.55624 | 0.44361 |

The free-space columns close within 0.05 %. These are pinned results of this program for its own presets, not a
statement about a built antenna: the transformer is ideal, the resistor is 500 Ω at every frequency, and ground loss
is only inside the fourth column. They move when a preset or the default segmentation changes.

Branch currents (optional, `MM.power.branchCurrents`): on the balanced line the two wires carry equal and opposite
current at both ends. At the TermiLoop feed junction (far end, 7.1 MHz, as shipped) Kirchhoff holds to rounding and
the shield wire carries 1.43 times the source current, the jumper into the loop 0.45 times: the feed is not balanced.

A resistor placed on the free end of a wire (`w2e`, a "choke" at the end of the shield wire) is on no current path:
the result is bit-for-bit unchanged, the solver gives no warning, and the account flags it `load-unconnected`.

## 3. Close wires: a recorded defect

Two parallel 10 m lossless wires in free space at 14.175 MHz, a port at each centre. The two-port admittance Y is
built from two solves; reported are the transfer non-reciprocity |Y12 − Y21| / mean|Y12|, the eigenvalues of the
Hermitian part (Y + Yᴴ)/2, and the power accepted under a unit-norm drive along the weakest mode (half the smallest
eigenvalue).

| Spacing | Segments | Unknowns | Non-reciprocity | Smallest eigenvalue | Accepted, weakest mode |
|---|---|---:|---:|---:|---:|
| 50 mm | 20 / 80 | 98 | 2.9971 % | **−3.1405 µS** | **−1.5702 µW** |
| 50 mm | 80 / 160 | 238 | 0.3884 % | 1.7181 µS | 0.8590 µW |
| 50 mm | 80 / 80 | 158 | 0 | 1.8134 µS | 0.9067 µW |
| 50 mm | automatic taper | 50 | 0 | 1.6383 µS | 0.8191 µW |
| 20 mm | 20 / 80 | 98 | 2.6292 % | **−6.0159 µS** | **−3.0080 µW** |
| 0.2 m | 20 / 80 | 98 | 1.5401 % | 16.145 µS | 8.0724 µW |
| 1 m | 20 / 80 | 98 | 0.1491 % | 401.12 µS | 200.56 µW |

The non-passive drive at 50 mm, 20/80: 0.7184189767 V ∠ −0.6285055° on wire 1, 0.6956106482 V ∠ 180° on wire 2.

Passivity is a property of the whole two-port, decided by the total and by the sign of the smallest eigenvalue. The
sign of the power at one source decides nothing: in the non-passive case the solver has +11.77 µW and −13.34 µW at the
two sources, and neither figure is a power flow. The account therefore gives no shares for a result that is not
passive (`non-passive`, with `sources.why`), and where the total is positive but the far field does not confirm it
(80/160: far field 109.0 % of the accepted power) it says the split between the sources is not reliable instead of
reporting an absorbing source.

Equal segments restore reciprocity by symmetry, not accuracy: in this weakly radiating mode the far field still
differs from the accepted power by 1.8 % (80/80) and 14 % (automatic taper), and the account flags it.

With one source and the second wire passive, the far field holds 105.4 % of the accepted power with 20/80 segments
(100.00 % with 80/80, 99.93 % with the automatic taper) in free space and over perfect ground: flagged `over-unity`
and `unresolved`, while the solver itself gives no warning.

**Limitation.** Over real ground the same excess sits inside "ground and unresolved" (21.2 % instead of 25.2 % at
10 m over average ground) and nothing is flagged: with ground loss not computed on its own, the power alone cannot
show it. Detecting the cause (segment lengths of close parallel wires) belongs to the mesh and convergence checks.

## 4. nec2c: raw and normalised

nec2c 1.3, https://github.com/KJ7LNW/nec2c at commit `55be1e0e3fe5ee9dad4ce6050711450d19c562fd`; the binary that
wrote `reference/results.json` has SHA-256 `4418bd1cf215ca82a06dad7681a293a67a3e96ab51f0233fa5359a23489d060b`.
Build line: `../nec2c/README.md`. nec2c is GPL-3.0 software and is not in this repository.

For each nec2c output: **balance** = (far-field integral + structure loss) / input power, on a 2° × 5° grid. A
consistent output has balance 1. **Raw** is the impedance nec2c prints; **normalised** is raw × balance. Normalising
is a hypothesis (the currents are right, the printed input power is not), not a known correction. Both are kept.

TermiLoop far-end geometry, free space, lossless, no transformer, 0.1 m segments, fed in the middle of a 0.2 m piece
of wire 1 at (0.1, 0, 12) in both programs, 500 Ω in the middle of the far jumper:

| MHz | nec2c raw | nec2c balance | nec2c normalised | Sommerwire (closure) | ΔR vs raw | ΔR vs normalised | Resistor share: nec2c raw / over balance / Sommerwire |
|---|---|---:|---|---|---:|---:|---|
| 7.1 | 203.55 − j16.05 | 0.9276 | 188.82 − j14.88 | 187.62 + j10.89 (0.99989) | −7.83 % | −0.64 % | 0.2560 / 0.2760 / 0.2548 |
| 14.175 | 414.67 + j195.70 | 0.9703 | 402.37 + j189.89 | 376.14 + j149.73 (0.99963) | −9.29 % | −6.52 % | 0.7283 / 0.7505 / 0.6803 |

Normalising closes the resistance gap on 40 m and not on 20 m; the reactance stays 26 Ω and 40 Ω apart. Neither
nec2c column is a reference to tune against.

DX Commander with 16 radials over perfect ground, lossless, the archived decks of `../nec2c/decks/balance/`, fed at
the centre of the 60 mm wire between the two hubs (0, 0, 0.08) in both programs:

| MHz | nec2c raw | nec2c balance | nec2c normalised | Sommerwire, the deck's 0.1 m segments (closure) | Sommerwire, automatic taper 1600/160 (closure) |
|---|---|---:|---|---|---|
| 7.1 | 46.54 − j13.79 | 0.8112 | 37.75 − j11.19 | 37.33 − j13.44 (0.99996) | 37.67 − j11.09 (0.99991) |
| 14.175 | 57.99 + j22.77 | 0.7815 | 45.32 + j17.79 | 38.37 + j4.92 (0.99986) | 45.08 + j18.66 (1.00001) |

nec2c's far field holds 81 % and 78 % of its own input power here (98.5 % for the simple ground plane of the same
archive). Sommerwire's fine mesh agrees with the normalised figure within 0.6 % in resistance and 1 Ω in reactance,
and is 19 % and 22 % away from the raw one.

**Limitation.** On 20 m the deck's own 0.1 m segments give 38.4 Ω where the fine mesh gives 45.1 Ω (−14.9 %), and
the account closes within 0.02 % for both. A closing energy balance says the currents and their far field agree; it
does not say the currents are converged.

## Regenerating the nec2c side

    NEC2C=/path/to/nec2c node validation/power/nec2c-reference.js

writes the decks and `results.json` into `reference/` and the full outputs into `validation/nec2c/runs/`
(git-ignored). With `NEC2C` set, `node --test validation/power-reference.test.js` also reruns the archived decks and
checks them against the pinned results.
