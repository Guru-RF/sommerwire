# Offline qualification v1, 2026-12-09 UTC

Freeze before the first whip, primary, rotated, frequency or held-out solve. The code at freeze is a working spectral Galerkin implementation with a horizontal Gaussian transverse current model, analytic panel integrals, overlapping source and test functions, a distributed air-side voltage gap, two independent directions of transmission, local field and reciprocal radiation postprocessing. Synthetic 40 MHz two-arm development and dipole controls have been exercised. These are development observations. The evidence freeze pins this document, executable source, case files, reference decks and source documents. Retain all v1 outputs if any successor changes an assumption.

The soil occupies z < 0. For exp(+i omega t), use eps0 eps_r - i sigma/omega, outgoing exp(-ikr), source first and observer second in the spectral path routine. Air is index 0. Local directions are global upward vertical and outward horizontal arms. Testing includes complex conjugation for the constrained basis. Input current is the voltage-weighted average in a fixed air-side gap. All geometry is in metres. The conductor has infinite metal conductivity.

## Cases and comparisons

| File in cases/ | Purpose | Frequency | Panels in air / stake / each radial at M1 |
|---|---|---:|---|
| whip.json | Published 5 m whip and 0.2 m stake interpretation, center 0.25 m, width 0.25 m | 5 MHz | 10/6/0 |
| whip-narrow.json | Width 0.125 m at original 0.25 m plane to isolate width sensitivity | 5 MHz | 10/6/0 |
| whip-feed-eighth.json | Lower feed center 0.125 m and narrower width 0.125 m, otherwise identical | 5 MHz | 10/6/0 |
| primary.json | 3 m vertical, four 0.8 m arms at 0.24 m depth, soil 12 and 0.012 S/m | 14 MHz | 8/3/4 |
| primary-frequency.json | Same antenna and port at a second frequency | 14.4 MHz | 8/3/4 |
| primary-rotated.json | Entire primary rotated by 27 degrees around z | 14 MHz | 8/3/4 |
| holdout.json | Separately frozen 2.4 m vertical, three 0.6 m arms, 19-degree bearing, depth 0.18 m, soil 6 and 0.003 S/m | 21 MHz | 8/3/4 |

Treat each as a separate case. No soil, source, radius, length, feed or reference choice may be estimated from a result. In all whip interpretations the 1 V peak ideal applied field is uniform across the specified width. These are possible discretizations of an unknown feed. Frequency, radius, water and wire dimensions come from Burke 2011 p. 2. Source plane, impressed-field shape, metal, other options and field normalization are unreported. Compare resistance and reactance against both GN values on the published segmentation and separately on the finest mesh. Context bands of 10% R and 5% X are coarse engineering discrepancies, about twice the mesh budgets. Even agreement provides no exact-replay credit. Figs. 1–4 are plots of field magnitudes. Save complex Ex, Ez, Hy at the stated cuts, with no numerical reference residual or digitized uncertainty claimed. No physical measurement was supplied.

## Experiment

Run M1, M2 and M4 at integration Q2, doubling every panel count without moving the gap edges, interface or hub. At fixed M2 run Q0/Q1/Q2. The order and terminal decisions are in reference.py. Save both adjacent differences. The last step of each ladder decides admission, subject to all absolute invariant gates on every sample. These are finite refinement checks, not bounds on continuum error. Very short final stake panels are part of the test; stop below 1.5 radii. Stop if |k|a > 0.15. Regularization widths stay fixed in metres.

Q0/Q1/Q2 use 6/8/10 point Gauss panels, split about the air light line with real normal spectral variables, matrix cutoff at 5/6/7 inverse vertical Gaussian widths, azimuth order depending on maximum pair separation (exact grid() and assemble() expressions pinned). Probe cutoffs are 7/8/9 inverse source widths. Sky integration is Gauss in cos(theta) with 12/16/20 points and 16/20/24 uniform azimuths. Sample theta from +z at 15,45,75 degrees and phi at arm bearing and bearing+32; emit both complex polarizations and both accepted-power-normalized partial gains. A planted factor-of-two error in R must fail. A planted medium normalization error must fail the dipole reciprocity test.

For complex currents compare at the fixed hub, mid-stake, crossing, +/-3 radii, feed center and 0,1/8,1/2,7/8 of every arm length, normalized by finer terminal current magnitude. Field probes at horizontal offset 6 radii beside the hub and on both sides of the crossing stay fixed; store all Cartesian components. Compare complex-vector norm relative to the finer vector at each location. For the whip also sample the two cuts in the paper. All returned impedances, currents, powers and fields must be finite.

| Quantity | Last mesh step | Last integration step |
|---|---:|---:|
| R, X (1 ohm denominator floor for X) | 5%, 2.5% | 0.1% each |
| Terminal current / other fixed location currents | 4% / 5% | 0.1% |
| Integrated air-side power | 6% | 0.2% |
| Complex far E / each resolved partial gain | 5% / 0.3 dB | 0.1% / 0.01 dB |
| Local E and H including hub and crossing | 10% | 0.2% |

The integration budget is materially smaller than the engineering mesh budget. The looser local field budget acknowledges spatial derivatives near the wire ends and hub. The 0.3 dB budget corresponds to about 7% in gain. Gains more than 80 dB below the strongest polarization at that direction retain their complex field and linear gain, and are excluded only from the dB ratio. Fixed rotations are coordinate changes and must reproduce all comparisons within 2e-6 in their respective units. Report frequency sensitivity directly without requiring invariance under frequency change.

Hard checks are positive accepted and air-side power, excess sky power <= 2e-6 of accepted, work equality 1e-8, raw matrix reciprocity 1e-9, condition times machine epsilon <=1e-7, solve and KCL residual <=1e-9, scaled penetration derivative error <=1e-8 and equal-arm current spread <=1e-7 relative to terminal current. These residuals check algebra and numerical cancellation, not model accuracy. No repair of the matrix, power or field is allowed.

Homogeneous E/H against the closed dipole, all four placement cases: relative Frobenius 2e-8. Off-wire tangential E/H, normal complex D and B continuity: 2e-8. Source/observer reversal: 2e-9. A distinct four-boundary-equation mode solve and direct periodic-angle / mapped midpoint integration: 5e-5, appropriate for second-order midpoint integration. Check full-sphere power of an imposed synthetic current against matrix work to 2e-7. Compare outgoing stationary spectral rays and reciprocal far field for mixed and buried-only currents to 2e-9. Independent controls use near-axis, oblique, near-interface and both source sides. Exact control coordinates live in controls.py.

## Decision

An independent radial result must match antenna, feed plane and extent, soil, frequency, conductor, explicit crossing and terminal normalization. Require primary AND untouched holdout. Compare R within 5%, X within 3% (1 ohm floor), terminal and mapped complex wire currents within 10% of terminal current, resolved co/cross gain within 0.5 dB at each specified ray, co-polar phase within 5 degrees with a shared origin and excitation. These tolerances allow independent thin-wire discretizations and are coarser than quadrature targets. Document any discretization mismatch and resolve it before credit. Absent results are missing gates. Measurements, analytical identities, independent kernel calculations, self-refinement and licensed solver outputs are separate evidence classes. Any failed numerical gate refuses that solution. READY requires all gates including external and isolation. A working subset earns PARTIAL. The scope of every verdict is offline research.
