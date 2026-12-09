# Buried radial offline reference

This executable solves a one-port thin-wire electric field integral equation in two half-spaces. Its restricted geometry is an air-side vertical, its normal continuation through the interface and a stake ending at a star of level, equally spaced buried arms. Zero arms gives an open stake. The air-side gap is an impressed longitudinal field of finite width. The gap edges, amplitude, wire endpoints and soil surface are fixed in physical coordinates on every mesh.

From this directory, use the installed system Python 3, NumPy with LAPACK, and Linux libm. No setup or network access is required on the qualification host.

```sh
./reference.py controls kernel
./reference.py controls power
./reference.py controls far
./reference.py controls guards
./reference.py solve cases/primary.json
./study.py /absolute/path/to/new-evidence-directory
```

The controls are individually selectable. A solve emits every discretization and gate as JSON. Exit 2 refuses a solution if a decision gate fails. A single diagnostic sample such as `./reference.py sample cases/whip.json 1 2` emits the finite-mesh estimate and its invariant checks. It has no mesh-convergence status. The study also tests rotation, the deliberate corruptions, the published-impedance discrepancies and the deck mappings. It returns 2 if a numerical gate refuses any case. The handoff records external qualification separately.

For a radial star, `solve` uses junction-graded panels and checks two successive refinements, their enclosing doubling and independent fixed-current fields. The finest accepted result is under `samples.m4q2`. Inspect `status`, `gates` and `component_deltas` before using its impedance, currents or sky pattern. The default wire model and physical probes are documented in [CONVERGENCE.md](CONVERGENCE.md). `./reference.py solve cases/refuse-coated.json` exercises the input refusal. `study.py` reproduces the earlier uniform-mesh ladder.

## What to read in the output

- Each complex value is a pair [real, imaginary]. Lengths are metres, frequency is Hz, wire currents are peak amperes in the positive path direction and input voltage is 1 V peak. The vertical runs upward from the buried endpoint. Each radial points outward. All currents, including terminal current, retain their phase relative to that voltage.
- The mesh consists of the vertical z coordinates at x=y=0 and the stated radial distances along the emitted bearings at the bottom z coordinate. Corresponding arrays include physical endpoints. The wire radius is common. The hub is an ideal electrical junction at one point with zero added impedance and zero physical extent.
- Each sky record gives theta from +z and phi from +x towards +y in degrees, with complex theta and phi electric field amplitudes after removing exp(-ikR)/R. The two linear gains use accepted power. Their sum gives total gain. Near fields are in Cartesian order x,y,z at the listed coordinates.
- Accepted, integrated sky and unresolved powers are in watts. The last is a subtraction. This computation does not resolve a volume integral of soil dissipation. Metal is a perfect conductor. The boundary and current controls have their raw values beside the errors.
- Each reported terminal plane is the center of the stated impressed-field interval. The comparator current is its spatial average. Keep both plane and width when reproducing a case. Consult the method for finite-radius, feed and junction approximations.

The closed JSON grammar only represents the topology above. It rejects extra geometry, coatings, multiple ports, layers and production requests. Model and mesh limits are checked in geometry.py. Embedded-solver admission is outside the scope of this directory. The equations, freeze and independent-run procedure are in [METHOD.md](METHOD.md), [PREREGISTRATION.md](PREREGISTRATION.md) and [REFERENCE.md](REFERENCE.md).

Two supplementary controls have their own dated evidence freezes. Run `./selfcheck.py` for the independent real-space complex wire calculation. Its spatial formulation integrates exp(−ikR)/(4πR) against the lateral radius distribution and solves the weak scalar-potential EFIE on an unsplit homogeneous vertical. It also checks a horizontal current self reaction. To reproduce the additional uniform doubling on a radial case, run `./extend_mesh.py cases/primary.json /path/to/study/primary.stdout` (or use holdout for both arguments). That extra interval retains the original frozen decision. To reproduce the exact-tree Pages, guard and package checks, run `./isolation.sh /absolute/path/to/new-isolation-directory` in the designated uncommitted base worktree.

The default executable includes the locally conserved hub-current basis in [HUB-SUCCESSOR.md](HUB-SUCCESSOR.md). Its new prospective two-arm case is holdout-v3. The optional process-separated comparison uses an official MomWire 0.102.0 Python wheel and a private comparator interpreter. Run `./momwire_study.py /absolute/path/to/comparator-venv/bin/python /absolute/path/to/core-study-output /absolute/path/to/new-comparator-output --include-new-holdout`. The external process receives geometry and never receives candidate currents or impedances. The core solver and the analytical/spatial controls require only system NumPy.
