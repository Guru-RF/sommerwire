# Perfect-ground feed reactance (C8-P2)

Joeri checked the perfect-ground control from the real-soil benchmark offline. Both preregistered refinements passed for this dipole. The original benchmark remains **PARTIAL**. Its ten soil checks passed at 161 current unknowns. This follow-up used no soil cases or antenna measurements.

The model is a perfectly conducting horizontal dipole from (−5, 0, 1) to (5, 0, 1) m, with a 1 mm wire radius and a perfectly conducting plane at z = 0. The centre feed supplies 1 + j0 V peak at 14.175 MHz. With peak phasors and the exp(+jωt) convention, current is positive along +x and X is the imaginary part of the centre-feed impedance V/I, in ohms. The historical Sommerwire engine was pinned to `5e98a1811da80b7d3444e7e26098f8d30906dc14`. The reference was nec2c 1.3.1 with `GN 1`. Both codes had U current unknowns, using U segments in NEC and U + 1 in Sommerwire. [Fixture](fixture.json)

## Frozen rule and results

For each step A → B, the cross-code cap T is 3% of the smaller of the NEC perfect-ground impedance magnitudes at B and at the archived U = 161. Missing or non-finite data give ERROR. If either code’s absolute change in X exceeds T/2, the step is UNRESOLVED. Otherwise it passes if the absolute difference between codes at B is ≤ T and fails if it exceeds T. Both new steps had to pass independently.

All numerical entries are in ohms and retain the recorded digits. At the archived step, Sommerwire exceeded the per-code cap even though the two codes agreed within T. At both finer steps the finer NEC impedance set the cap. [Paired results](paired-results.json)

| Feed reactance check | 81 → 161 (archived) | 161 → 321 | 321 → 641 |
|---|---:|---:|---:|
| Sommerwire absolute change | 0.6487885543799266 | 0.42086557569834326387 | 0.27436565481132646482 |
| NEC absolute change | 0.18900000000000006 | 0.130 | 0.094 |
| Per-code cap T/2 | 0.6135804671996982 | 0.61164144655508753383 | 0.61023946885812785815 |
| Absolute cross-code difference at B | 0.8525124115642555 | 0.56164683586591280573 | 0.38128118105458634091 |
| Cross-code cap T | 1.2271609343993963 | 1.2232828931101750677 | 1.2204789377162557163 |
| C8-P2 | **UNRESOLVED** | **PASS** | **PASS** |

Two deterministic offline runs produced byte-identical numerical analyses. Independent recomputation from raw outputs checked 1,372 values in each run with zero mismatches. Of 39 artifacts compared, 34 matched byte for byte and five matched after the preregistered exclusions for CPU times or sandbox paths.

At U = 641, NEC segments were about 0.00074 wavelengths long, below the NEC-2 guide’s advised minimum of about 0.001. The mesh, power closure, gain and symmetry checks passed there, and the preceding refinement passed within the guide’s range. The result establishes agreement only for this simulated geometry, frequency and pair of refinements.
