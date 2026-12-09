# Spectral thin-wire formulation

## Coordinates and branches

Use peak phasors with time factor exp(+jωt). The air is z>0 (code index 0), soil is z<0 (index 1). The inverse transverse Fourier transform has kernel exp(+j **q**·(**ρ**−**ρ**′)) and measure q dq dφ/(2π)². A primed coordinate belongs to the source. Both media have permeability μ₀. Set k²=ω²μ₀(ε−jσ/ω) and γ=√(q²−k²). Take positive real part for evanescence and positive imaginary part on the lossless propagating interval. Thus exp(−γh) decays with positive distance h or has outward phase exp(−j k_z h). The positive square root of the air light line is an explicit integration break. The source and test are physical electric current elements in A m in either medium.

Burke's Part II §5.1.1, printed pp. 33–35 (PDF pp. 41–43), Fig. 5-1, Eqs. 5-1 through 5-7, fixes the material convention and source-first order. In that text medium 1 denotes soil and 2 denotes the upper medium. Same-side scattered paths use the sum of depths. Across the surface, Eq. 5-3 contains separate factors exp(+γ₁z′−γ₂z) for a buried source observed in air. Appendix F pp. 120–122 gives all source configurations. Appendix G pp. 123–124, especially G-1 through G-10, makes explicit the direct radiating solution and signs on reversing mixed cylindrical components. The 1984 Burke–Miller abstract describes the EFIE, Sommerfeld treatment and penetration charge discontinuity. We derive a plane-wave reaction matrix directly from Maxwell boundary conditions. [Part II theory](https://kirkmcd.princeton.edu/examples/NEC_Manuals/NEC4TheoryMan.pdf) · [1984 abstract, DOI 10.1109/TAP.1984.1143220](https://www.osti.gov/biblio/5750035)

## Angular spectrum of the electric Green tensor

Let p point along **q** and s=z×p. Write E=−jωμ₀ D J for electric current moment J. The scalar outgoing direct Green function in transverse Fourier space is g=exp(−γ|z−z′|)/(2γ). In a homogeneous medium D=(1+∇∇/k²)g, where 1 is the identity dyad. For a wave traveling away in vertical direction d=±1 the derivative vector is (jq,0,−dγ) in (p,s,z) axes. The direct pp multiplier is −γ/(2k²), ss is 1/(2γ), and the z-source to p-source longitudinal multiplier ratio is jdq/γ. The zz entry contains a contact term −δ(z−z′)/k² from differentiating |z−z′| twice. Retain the term when testing overlapping wire panels or probing a vertical current distribution. Away from the contact, zz is q²g/k².

For incidence from medium m on the other medium n use tangential electric reflection amplitudes

```
r_s = (γ_m − γ_n)/(γ_m + γ_n)
r_p = (k_m² γ_n − k_n² γ_m)/(k_m² γ_n + k_n² γ_m)
t_s = 2 γ_m/(γ_m + γ_n)
t_p = 2 k_m² γ_n/(k_m² γ_n + k_n² γ_m)
```

These follow from continuity of tangential E and H in each mode. They weight the entire propagating and evanescent spectrum. For a scattered path use C=r on the same side and C=t across the interface. Define d_i toward the interface in source medium m and d_o away from it into observer medium o. Before multiplying by its height factor, the dyad has entries

```
Dss = Cs/(2γ_m)                      Dpp = −γ_m Cp/(2k_m²)
Dpz = Dpp (jq d_i/γ_m)                Dzp = (jq d_o/γ_o) Dpp
Dzz = (jq d_o/γ_o) Dpp (jq d_i/γ_m)
```

Multiply by exp(−γ_m |z′|−γ_o |z|). Add the direct term in its own material only for m=o. For example, from soil to air Dzz=q²/(k_soil² γ_air+k_air² γ_soil) before its height factor. Angular integration gives the λ³ J₀ integrand and normalization in Burke Eq. 5-7b. Interchanging m and o applies their own source and observer amplitudes. Reversing the Fourier vector also reverses p, which supplies the sign in the mixed cylindrical components. The code evaluates both orderings. No matrix triangle is mirrored to manufacture reciprocity. Equal on-panel analytic integrals follow from the integration identity.

## Wire model and singular terms

The trial current is piecewise linear along each wire. A regularized transverse Fourier form factor exp(−b²q²/2) is applied per source and per Galerkin test. Physically this spreads a line laterally with a normalized 2D Gaussian, retaining the exact source height of every differential element. There is no penetration of a radial sheet into the other medium. The model approximates the logarithmic self interaction of a thin round PEC wire. It does not impose azimuthally resolved PEC surface fields on a cylinder.

For two independent Gaussian samples of width b each, the transverse difference has per-axis variance 2b². On a vertical wire its geometric mean separation is 2b exp(−γ_E/2), with γ_E Euler's constant. Equate that distance to the wire radius a, the logarithmic radius of a conducting circular shell. On a long horizontal wire the axial displacement drops out of the infinite-line logarithm. The single perpendicular horizontal coordinate then has geometric mean absolute separation b exp(−γ_E/2). This gives b_v=a exp(γ_E/2)/2 and b_h=2b_v. These values follow from integrating the logarithm against Rayleigh and half-normal densities. They stay fixed on mesh refinement. The radial sheet spreads axially as well as laterally near endpoints. The two widths differ at the hub. Point KCL holds for integrated branch currents; the local spread at a junction, wire-end capacitance, and circular-surface current variation are modeling uncertainties. Gain or field tests at a few radii probe that approximation.

The direct VV interaction is especially sensitive to its δ term. On one panel of length l the diagonal mass is l/3 and the off-diagonal mass l/6. Subtract that mass divided by k². The other contribution is q²/(2γk²) times the exact double integral of exp(−γ|z−z′|) against the two linear shapes. For M_n=∫₀¹ uⁿ exp(−γl u)du the diagonal double integral is l²(2M₀−3M₁+M₃)/3 and the off-diagonal is l²(M₀−M₁) minus the diagonal. For disjoint panels the height exponentials separate and can be integrated at each endpoint without growing exponentials. Use a power series near zero argument and the exponential moment recurrence elsewhere. The same charge-bearing spectral dyad is used between every arm and the vertical, every pair of arms, and both sides of the split. Transforms of full horizontal hat functions are sinc² functions with a phase; the hub uses the transform of a half triangle. End currents at unconnected tips vanish.

## Junctions, voltage and work

At a normal crossing use I(0+)=I(0−) and I′(0+)/ε̃_air=I′(0−)/ε̃_soil with derivatives in the same upward coordinate. Continuity gives line charge λ=−I′/(jω). A pillbox beside the wire relates the radial E in either medium to λ/ε̃. Continuous tangential E at the horizontal boundary then gives the derivative condition. This is Burke Eq. 3-45, printed p. 19 (PDF p. 27). The two adjacent linear panel slopes enforce it by eliminating the crossing coefficient. That restriction affects the approximation on the whole first panel in either medium. Refinement checks its effect. At the submerged hub eliminate I_vertical(bottom) using the negative sum of all outward radial endpoint currents. A zero-arm stake has a free end. The wire extends from the upper air-side tip through the positive-height gap and the return lead to the interface and the buried hub.

For real nodal shape functions, the raw EFIE impedance matrix A is the tested +jωμ₀ D operator, balancing emitted field against impressed field on the PEC wire. The sign gives positive radiated work for a passive current. Let P collect the linear constraints, including the complex derivative constraint. Solve PᴴAP c=Pᴴ f for I=Pc. The conjugate test enables the physical power identity with this complex trial space. Reciprocity is tested on A before the complex basis change. f is the exact integral of each basis function against a uniform impressed field of 1/width in the fixed air-side gap. V=1, I_port=fᵀI and Z=1/I_port. The point reference plane is the gap center. Recompute the weights on every mesh and verify their sum and centroid. This finite distributed port is an explicit modeling choice. In the published whip the source model, position and width are unknown.

## Fields and power

For local fields integrate −jωμ₀D and curl D against solved currents. Resolve the angular dependence of vertical sources with J₀ and J₁. Split the exact vertical integral at the observer height and include the distributed direct zz contact. The horizontal source transform uses a periodic azimuth integral. Both emitted E and H include the soil and air current components. All probes are off the physical centerlines.

For an air direction (θ,φ) use q=k_air sinθ and incident unit electric θ and φ polarizations traveling from the observer toward the antenna. Reciprocity gives the coefficient of exp(−jkR)/R as −jωμ₀/(4π) times the integral of each current against the corresponding total receiving plane-wave field. In the air this includes the direct and reflected waves. For incident θ on the buried source the horizontal multiplier is t_p cosθ and the vertical one is −jq t_p cosθ/γ_soil. For φ the multiplier is t_s. The soil height factor is exp(γ_soil z) and the horizontal phase is exp(+j **q**·**ρ**). Source form factors apply. This is the radiative space wave at fixed angle above the horizon. A finite-distance grazing ground wave is outside its definition. An independently computed outgoing ray takes 2γ_air times the upgoing spectral coefficient at Fourier vector −k_air **n**_horizontal and projects onto θ,φ; tests include buried-only trial currents.

For field coefficient F, radiation intensity is (|Fθ|²+|Fφ|²)/(2η₀). Integrate over the upper hemisphere for sky power. Normalize component gains with 4π/P_acc, where P_acc=Re(V I_port*)/2. Keep P_acc minus sky power as an unresolved remainder. No dissipated-power integral or measurement is available. The standalone power control compares full-sphere far power of an imposed mixed-orientation homogeneous-space current against matrix work using separate three-dimensional spatial current integration.

## Numerical independence

The point control forms the direct homogeneous source tensor explicitly and solves a four-by-four Maxwell trace system for outgoing tangential amplitudes. Its transformed midpoint integration and direct periodic angular sum bypass the explicit reflection/transmission weights, Gauss quadrature and Bessel tensor integral. The exact free-space dipole checks all nine E entries and all H entries in each of the four placements. These controls check the field operator. The complete radial antenna still requires a matched independent result to establish accuracy of its junction, feed, finite-radius approximation and solved currents.

The v3 executable now completes the bulk-wire basis with a conserved transfer current at the submerged node. The v1/v2 endpoint distributions described above had an uncompensated local divergence despite point KCL. The separately dated derivation and experiment specify the added self reaction, mutual coupling and radiation terms. [Hub-current derivation](HUB-SUCCESSOR.md)
