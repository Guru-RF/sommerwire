# Close-wire passivity diagnostic

Run `node validation/close-wire-passivity.js` from the repository root. The script uses Node and the local `engine.js`.

Two bare, perfectly conducting wires run from x = −5 m to +5 m at z = 0 in free space. A lies at y = 0 and B at y = 0.05 m. Both have a 1 mm radius and a centre gap driven at 14.175 MHz. The fixed peak voltages in volts are A = 0.7183757535339199 − j0.007880532496986769 and B = −0.695610648238033. Reversing the wire list preserves each physical wire's mesh and voltage. The equal-mesh control uses the same drive. The isolated control drives A with 1 V peak.

## Simulated power

These values come from the simulation at `eb1df17a1692713c21fd96f8b940c72fb79e7916`. No physical measurements were used. All powers below are time averages in µW.

| Effective segments in input order | Unknowns | Total terminal work | Radiated power |
| --- | ---: | ---: | ---: |
| A 20, B 80 | 98 | −1.5702305332 | 3.3315184473 |
| B 80, A 20 | 98 | −1.5702305332 | 3.3315184473 |
| A 20, B 20 | 38 | 1.7786999228 | 1.8888526119 |
| A 20 alone | 19 | 5477.2730570407 | 5474.1143409293 |

The script sums ½ Re(V conj(I)) over the driven ports using the signed complex gap currents and cross-checks the sum against the direct solve's `Pin`. A source at one port can absorb power supplied by the other. In steady state, the **sum** delivered by the sources to these lossless wires must equal the outward radiated power. A negative sum alongside positive radiation violates that balance.

The field integral uses each solved half-segment's peak current times its length at its midpoint. It sums those moments with their propagation phases and integrates the squared transverse component over the sphere with the absolute factor ηk²/(32π²). The 16 × 32 and 32 × 64 polar/azimuth grids agree to the digits shown for both pair orders. On the isolated dipole, terminal and radiated power agree within 0.06%.

This standalone diagnostic runs outside the `*.test.js` suite. It exits successfully for either sign of the unequal pair's total and reports whether both orders reproduce the observation. A failed mesh, port, power or wire-order check exits nonzero. The equal-mesh control checks the sign of total work, and the isolated dipole checks power balance to 0.2%.
