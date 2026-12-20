# Method: Finite Wire-Tip / Flat PEC End-Cap Closure and Coaxial Cylindrical-Shell Field Reconstruction

## 1. Exact 3-D End Geometry and Causal Diagnosis of Frozen `D11`

In the open-volume 3-D wave FEM witness (`work/wb_fem4.py`, lines 56–90), the `200 mm` symmetric level/ramp/level DX-FS2 wire terminates flush at $x = \pm L/2 = \pm 100.0\text{ mm}$:
- The PEC conductor core (radius $a = 0.762\text{ mm}$) closes in a **flat circular PEC disk** $D_a$ of radius $a$ facing air at $x = \pm 100.0\text{ mm}$ (tagged `pec`).
- On coated cards, the XLPE dielectric jacket ($\varepsilon_j = 2.3(1 - j 0.0005)$, $a \le r \le b = 1.575\text{ mm}$) terminates flush as a **flat dielectric annulus** at $x = \pm 100.0\text{ mm}$ (no overhang, no spherical cap).

In the predecessor dipole lane (`On-ground-slope-dipole.yb0cHc`, `SW_SLOPE_DIPOLE_PARTIAL`, `52/54`), the exterior polarization dipole (`work/dip_efield.py`) cleared all `22/22` primary & control matched field gates, yet froze two `UNIT` failures:
1. `D11_panel_conv_near` = `2.96047%` (`> 2.0%` cap) exclusively at near-tip probe `p6 = [105, 0, 1.975] mm` (`5 mm` beyond the open end), while `p0..p5` converged to `0.001%–0.024%`.
2. `D7_far_decay` = `0.7114` (`> 0.25` cap) due to applying a free-space decay ratio over high-$K$ wet soil (`|1 - K| = 0.0365`).

Pre-freeze causal isolation (`explore/repro_d11.json`, `explore/FEM-S-p2-tip{1,2}.json`, `explore/FEM-SB-p2-tip1.json`, `explore/test_ring_and_tip.json`, `explore/test_flat_endcap.json`) separated **two distinct, parameter-free finite-tip mechanisms**:

- **Mechanism 1 (Axis-filament vs coaxial cylindrical-shell monopole field ahead of the tip):**
  `oc_solver.efield` places `100%` of the axisymmetric ($n=0$) panel charge $q_p$ on the 1-D axis ($r = 0$). By cross-section Gauss's law (`sp_modal.py` / `ogr_section.py`), the true $n=0$ effective charge of a coated cylinder resides on two coaxial cylindrical surfaces:
  $$q_a = \frac{1}{\varepsilon_j}\,q_{\text{free}} \;\text{ on } r = a, \qquad q_b = \left(1 - \frac{1}{\varepsilon_j}\right)q_{\text{free}} \;\text{ on } r = b$$
  (for bare wires, $\varepsilon_j = 1 \implies q_a = q_{\text{free}},\, q_b = 0$). Abreast of an infinite uniform cylinder, 2-D Gauss's law makes this identical to an axis filament (`0.0` monopole double-counting); **ahead of a finite wire end** (`dx = 3.5..15 mm`), a ring of radius $R_s$ reduces axial $E_x$ by $(1 + R_s^2/\Delta x^2)^{-3/2}$ (`~9%` at `dx = 5 mm` for $b = 1.575\text{ mm}$).
- **Mechanism 2 (Missing flat PEC end-cap disk in the hollow-tube current solver `S_mid`):**
  Fixed-current re-projection (`I_160 -> N=320`: `0.034%` vs `2.96%`), tightened 48-pt GL quadrature (`0.256%`), and equal-budget refinement (`tip_focused [80,100] mm` matches `N=320` to `1.6e-6`, `misplaced [0,20] mm` stays at `N=160` to `6.2e-9`) proved that **`99.0%` of `D11` comes from the solved tip charge $q_N(x)$ on `[95, 100] mm`**. Because `Z0 + ZS` replaces the reduced thin-wire kernel with the exact tubular logarithmic kernel $-\frac{1}{\varepsilon_j\pi a}\ln|s - s'|$ while imposing the open-tube boundary $I(\pm L/2) = 0$:
  1. The open-tube charge exhibits an integrable $q(x) \sim (L/2 - x)^{-1/2}$ rim singularity whose uniform-panel piecewise-constant discretization converges slowly at $O(N^{-1/2})$ (`2.96%` coated / `2.24%` bare from `160 -> 320`).
  2. Comparing conserved 3-D FEM cumulative tip charge $Q_{\text{free}}(x > x_0) = I_{\text{shell}}(x_0)/(j\omega)$ across `x0 = 85..99.4 mm` (`S-p2-tip1 -> tip2` converged to `0.066%` at `p6` and `0.0002 mm` on axial centroid `xbar95`) directly proved that bare `S_mid` misses a constant **`+0.0065 ± 0.0003 pC`** localized at $x = 100.0\text{ mm}$ — matching the directly integrated air-side flat PEC cap flux `Q_pec_cap_air = +0.0072..0.0082 pC` (`+0.0067 pC` coated)! On bare `SB-h2`, applying field-only `coax_ring` alone therefore exposed a `-11.56%` deficit and left `160 -> 320` drift at `2.74%` (coated) / `2.17%` (bare), proving that closing the current solver with the physical flat PEC end-cap is indispensable.

## 2. Two Strictly Separated, Parameter-Free Implementations (`work/tip_solver.py`)

### A. Field-Only Coaxial Cylindrical-Shell Readout (`efield_field_only`, unchanged `Z, I, Y`)
- Keeps the current/port solve (`Z_int = Z0 + ZS`, `I_int`, `Y_int`) bit-identical (`0.0` ON-vs-OFF diff).
- Adds the exact analytic gradient of $[\Phi_{\text{coax\_ring}}(q) - \Phi_{\text{axis}}(q)]$ (`8`-point uniform azimuthal ring on $r = a$ with weight $1/\varepsilon_j$ and $r = b$ with weight $1 - 1/\varepsilon_j$; verified `< 1e-3` against `16`-point azimuth, zero finite-difference step error).
- Exact add-back: `use_ring=False` or `fault='disable_ring'` returns `dip_efield.efield_dipole` bit-identically (`0.0`).
- Preserves exact 2-D Gauss shell theorem abreast of an infinite uniform wire, vanishes as $a, b \to 0$, and is invariant under path reversal (`reverse=True`).

### B. Clearly Separated Current-Solver Closure (`assemble_cap`, `efield_cap`)
- Augments the `N-1` interior hat basis functions with **two exact variational Galerkin end-cap basis functions** (left `index 0` at $x = -L/2$, right `index N` at $x = +L/2$), enlarging the system from `(N-1)×(N-1)` to `(N+1)×(N+1)` with unknowns `[I_L, I_1, ..., I_{N-1}, I_R]`:
  - Right basis: rising half-hat $f_R(s) = u$ on panel $N-1$ (current $I_R$ entering disk $D_R$) + uniform charge $Q_R = +I_R/(j\omega)$ on flat circular PEC disk $D_R$ of radius $a$ at $x = +L/2$.
  - Left basis: falling half-hat $f_L(s) = 1 - u$ on panel $0$ (current $I_L$ leaving disk $D_L$ into panel $0$) + uniform charge $Q_L = -I_L/(j\omega)$ on flat circular PEC disk $D_L$ of radius $a$ at $x = -L/2$.
  - **Exact continuity & global charge neutrality:** $\sum_p q_p L_p + Q_L + Q_R \equiv 0$ identically; air-side current for $|x| > L/2$ is identically zero.
- **Exact Galerkin impedance matrix `Z_cap` (zero fitting parameters):**
  - Interior `(1:N, 1:N)` block is bit-identical to `sl_lib.operators` (`Z0 + ZS`, computed in a single spectral pass).
  - Disk self-potential: exact closed-form static Galerkin double integral over a uniform circular disk of radius $a$:
    $$\frac{1}{(\pi a^2)^2}\iint_{D_a\times D_a}\frac{dA\,dA'}{4\pi|\mathbf{r}-\mathbf{r}'|} = \frac{1}{4\pi}\frac{16}{3\pi a},$$
    plus smooth dynamic $(e^{-jk_0 R}-1)/(4\pi R)$, Kelvin image $-K g(R_i)$, and Sommerfeld remainder $\Delta U_p + k_0^2 W$ via `6×16` disk Gauss quadrature.
  - Disk-to-panel mutual potential `G_dp`: symmetric Gauss quadrature of $g(R) - K g(R_i) + \Delta U_p + k_0^2 W$ between disk $D_a$ and the coaxial cylindrical surface(s) of wire panel $q$.
  - **Exact transpose reciprocity** $Z_{\text{cap}} = Z_{\text{cap}}^T$ to machine precision (`~1e-15`), exact orientation-reversal invariance (`reverse=True`), and exact add-back when end-cap DOFs are omitted.
  - Isolated passive control `assemble_cap(..., gram=True)` pairs the exact same end-cap closure with `W_gram_zavg` in a separate control table.
- **Closed-cap field reconstruction (`efield_cap`):**
  $$\mathbf{E} = \mathbf{E}_{\text{wire\_axis}}(I_{\text{full}}) + \mathbf{E}_{\text{dip}}(q_{\text{wire}}) + \Delta\mathbf{E}_{\text{coax\_ring}}(q_{\text{wire}}) + \mathbf{E}_{\text{disks}}(Q_L, Q_R),$$
  with exact analytic gradients for both $\Delta\mathbf{E}_{\text{coax\_ring}}$ and $\mathbf{E}_{\text{disks}}$ (including $\nabla\Delta U_p$). Zero monopole or dipole double-counting.

### Assumptions, Omitted Terms & Explicit Non-Claims
- **Assumptions & omitted physics:** uniform (rather than edge-singular $(a^2-r^2)^{-1/2}$) charge over the flat PEC disk $D_a$; neglected $O(k_0^2 a^2) \sim 10^{-8}$ radial current on the disk; flush flat dielectric jacket end-face axial polarization bound charge ($\sim 0.005\text{ pC}$ on coated wire, partially compensated by `W_mid` extending to $x = \pm L/2$); omitted $n \ge 2$ transverse multipoles (quadrupole at `p5`/`p3`).
- **Explicit non-claims:** Strictly bounded to the offline synthetic positive-gap DX-FS2 fixture (`200 mm`, `5.4 -> 0.4 mm` clearance, `7.10 MHz`, wet soil). No claims of arbitrary-lossless-coating passivity, soil contact/burial, long radials, real installation, multi-arm hubs, or production readiness.

## 3. Separate Prospective Wet-Soil Far-Field Control (`D7_wet_soil`)

Over wet soil at `7.10 MHz` ($\varepsilon_c = 20 - j 50.6$, $K = 0.9860 - j 0.0337$, $|1 - K| = 0.0365$), the baseline wire + $-K$ image already cancels `96.4%` of its monopole into a wire-image vertical dipole $(1 + K) q h$, while the vertical polarization dipole has a constructive $+K$ image $(1 + K) q d_\perp$. Therefore, throughout the intermediate dipole-dominated zone $h \ll z \ll z_* \equiv 2h/|1 - K| \approx 110\text{ mm}$, the exact physical asymptote is the effective height shift:
$$\frac{|E_{\text{dip},z}(z)|}{|E_{\text{base},z}(z)|} \longrightarrow \frac{|d_\perp(0; h)|}{h} = 0.2015,$$
decaying as $1/z$ only for $z \gg z_*$. Our separate prospective control (never replacing historical `D7` or the dipole lane's `52/54` record) gates all five physical facets: (a) intermediate wet-soil asymptote match at `z = 15..30 mm` (`<= 15%`), (b) absolute dipole decay `|E_dip(100 mm)|/|E_dip(7 mm)| <= 0.01`, (c) far-beyond-crossover relative decay at `z = 800 mm` (`<= 0.35x` of `z = 7 mm`), (d) planted vertical image-sign fault shift (`>= 50%`), and (e) weak-soil / free-space-like limit (`eps_r = 1.2, sigma = 0`, `z_* = 4.3 mm`) recovering `<= 0.25` by `z = 100 mm`.
