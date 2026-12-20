# DX-FS2 Finite Wire-Tip Benchmark (Offline Validation Only)

GitHub-only offline validation package for the bounded positive-gap DX-FS2 finite wire-tip / flat PEC end-cap benchmark. Nothing in this directory is published to `sommerwire.app` (`.github/pages/manifest.txt` is unchanged), and the browser solver, UI, embeds, MCP server, buried-wire guard, and app dependencies are untouched.

## Attribution and Provenance

- **Original project and upstream maintainer:** **ON9PK Koen Van den Heuvel** (`KoenVdH`), creator and maintainer of [Sommerwire](https://github.com/KoenVdH/sommerwire).
- **Upstream PR #33:** [KoenVdH/sommerwire#33](https://github.com/KoenVdH/sommerwire/pull/33) is tracked separately on Koen's upstream repository.
- **Fork offline validation:** **ON6URE Joeri Van Dooren (RF.Guru)** in [Guru-RF/sommerwire](https://github.com/Guru-RF/sommerwire), which packages this standalone offline Python benchmark under `validation/dx-fs2-wire-tip/`.
- **Clean-room provenance:** All Python modules under `science/` are standalone synthetic offline validation code derived from public electromagnetics (`METHOD.md`). No code is copied from Koen's JavaScript engine, upstream PR #33, MomWire, or licensed NEC/LLNL sources. Exact source SHA-256 digests and every mechanical portability edit are recorded in [PROVENANCE.json](PROVENANCE.json).

## Benchmark Scope and Qualification Status

- **Synthetic fixture:** Symmetric `200 mm` level/ramp/level DX-FS2 gap-fed wire (`0.1` rise/run, `5.4 -> 0.4 mm` positive jacket clearance above flat soil, `7.10 MHz`, wet soil `eps_r = 20`, `sigma = 0.02 S/m`, PEC core `a = 0.762 mm`, XLPE jacket `b = 1.575 mm`, `eps_j = 2.3`, `tan_delta = 0.0005`), plus matched bare sloped (`SB-h2`) and blind uniform coated low (`LV-low-h2`, `0.4 mm` gap) and raised (`LV-raised-v2-h2`, `5.4 mm` gap) controls.
- **Frozen v1 adjudication (`data/adjudications/judge-v1-78of80.json`):** **`78/80` PASS**. All `18/18` primary, `24/24` control, `5/5` prospective `D7`, `9/9` FEM reference, `5/5` causal-isolation, and `1/1` custody gates passed; `T5_orient_reversal` and `T8_validity_refusal` failed solely due to two unit-harness setup typos in `tip_tasks.frozen-v1.py::run_unit` (see [ERRATA.md](ERRATA.md)). Preserved unaltered.
- **Erratum 1 adjudication (`data/adjudications/judge-erratum1-80of80.json`):** **`80/80` PASS** using byte-identical solver (`science/tip_solver.py`) and adjudicator (`science/tip_judge.py`) over the nine untouched `data/campaign/` FEM/candidate results plus `data/campaign-erratum/tip-unit-checks.json`.

## Preserved Historical Failures and Causal Isolation

Historical failures from predecessor lanes are preserved unaltered and never rescored:

| Preserved record | Value / Status | Meaning in this benchmark |
|---|---|---|
| Historical `D11` (`S-h2`, `dipole_k`, `160->320` near patch) | `2.96047%` (`> 2.0%` fail) | Reproduced to `9.6e-11` (`I1_repro_D11`); localized strictly to near-tip probe `p6 = [105, 0, 1.975] mm`. |
| Historical `D7` (`LV-low`, `100 mm / 7 mm` wet soil) | `0.711427` (`> 0.25` fail) | Reproduced to `3.8e-9` (`I2_repro_D7`); wet-soil dipole crossover lies at `z_* = 2h/|1-K| ~ 110 mm`. |
| Predecessor dipole lane (`On-ground-slope-dipole.yb0cHc`) | `52/54` (`SW_SLOPE_DIPOLE_PARTIAL`) | Retained as history in `data/anchors/predecessor-history.json`. |
| Predecessor coated-slope lane (`On-ground-coated-slope.YzTA0b`) | `17/77` red (`SW_ON_GROUND_COATED_SLOPE_PARTIAL`) | Retained as history in `data/anchors/predecessor-history.json`. |

Causal isolation on `S-h2` (`S_mid` + `dipole_k`):
- Fixed-current re-projection (`I_160` projected onto `N=320`): `0.034%` shift (`I3_fixed_I_reproj`, vs `2.96%` solved drift), proving `D11` is solved tip charge rather than basis interpolation.
- Equal-budget refinement (`192` panels / `191` unknowns): tip-focused `[80, 100] mm` matches uniform `N=320` `p6` to `1.60e-6` (`I4_equal_budget_tip`), while misplaced `[0, 20] mm` stays at `N=160` to `6.18e-9` (`I4_equal_budget_misplaced`).
- Converged 3-D order-2 wave FEM tip reference (`S-p2-tip1 -> S-p2-tip2`, ~`5.99 GiB` peak RSS): `dY = 4.31e-6`, `p6` drift `0.066%` patch / `0.090%` point, conserved cumulative tip charge `Q(x > x0) = I_shell(x0)/(j w)` `<= 0.345%`, axial centroid `xbar95 = 97.8118 -> 97.8120 mm`, direct air-side PEC end-cap flux `Q_cap_air = 0.00610 pC`.

## Comparison: Field-Only Readout vs Separated Current-Solver End-Cap Closure

Two parameter-free mechanisms are kept strictly separate (`science/tip_solver.py`, zero calibration to FEM):

1. **Field-only `coax_ring` (unchanged `Z, I, Y`, `0.0` port/current diff):** distributes axis monopole charge onto `r = a` (`q/eps_j`) and `r = b` (`q(1 - 1/eps_j)`). Cuts coated `S-h2(320)` `p6` error from `8.57%` to `2.39%`, but leaves `160->320` drift at `2.74%` (`> 2.0%`) and exposes a `11.56%` missing flat-PEC-cap deficit on bare `SB-h2`.
2. **Separated current-solver flat PEC end-cap closure (`S_mid_cap`):** adds two variational Galerkin end-cap DOFs (`Q_cap = +/- I_cap/(j w)`, closed-form circular disk self-potential `16/(3 pi a)/(4 pi eps0)`, transpose reciprocity `Z = Z^T` to `~3.8e-15`). On `S-h2(320)`, `Q_cap_R = 0.00610 pC` matches the 3-D FEM air-side cap flux `0.00610 pC`.

All field errors below are complex vector errors vs converged 3-D order-2 FEM (`E_floor_near = 1.0 V/m`, `E_floor_far = 0.05 V/m`; point and fixed small patch evaluated separately):

| Case (`N=320`) | Model | `160->320` patch drift (cap `2.0%`) | `p6` patch vs FEM (cap `5.0%`) | Off-tip `dx=3.5..15 mm` max patch (cap `5.0%`) | All-7 near patch (cap `10.0%`) | Far patch (cap `10.0%`) | Port `dY` (cap `5.0%`) |
|---|---|---|---|---|---|---|---|
| `S-h2` (coated slope) | `S_mid` + `dipole_k` (historical) | `2.960%` (FAIL) | `8.57%` | — | — | — | `0.06%` |
| `S-h2` (coated slope) | `S_mid` + `field_only_ring` (unchanged `Z,I,Y`) | `2.744%` (FAIL) | `2.39%` | `5.05%` (`dx=3.5`) | — | — | `0.06%` (`0.0` diff) |
| **`S-h2` (coated slope)** | **`S_mid_cap` + `cap_ring`** | **`1.364%`** (`320->480`: `0.501%`) | **`1.59%`** (pt `1.61%`, `N=480`: `2.07%`) | **`2.13%`** (`dx=3.5`: `0.89%`) | **`2.58%`** (pt `2.72%`) | **`1.19%`** (unfloored) | **`0.12%`** (`dG=0.06%`) |
| `SB-h2` (bare slope) | `S_mid` + `field_only_ring` (unchanged `Z,I,Y`) | `2.169%` (FAIL) | `11.56%` (FAIL) | — | — | — | — |
| **`SB-h2` (bare slope)** | **`S_mid_cap` + `cap_ring`** | **`0.257%`** | **`2.90%`** | **`3.20%`** | **`2.90%`** | **`0.95%`** | `0.28%` |
| **`LV-low-h2` (blind coated, `0.4 mm` gap)** | **`S_mid_cap` + `cap_ring`** | **`1.369%`** | **`1.56%`** | **`2.07%`** | **`2.23%`** | **`4.61%`** | `0.13%` |
| **`LV-raised-v2-h2` (blind coated, `5.4 mm` gap)** | **`S_mid_cap` + `cap_ring`** | **`0.987%`** | **`1.36%`** | **`1.62%`** | **`1.36%`** | **`2.01%`** | `0.20%` |

### Separate Prospective Wet-Soil Control (`D7_wet_soil`, `5/5 PASS`)

Evaluated separately without replacing historical `D7`:
- Intermediate wet-soil height-shift asymptote (`z = 15..30 mm` vs `|d_perp|/h = 0.2015`): `7.91%` (`<= 15%`).
- Absolute dipole field decay `|E_dip(100 mm)| / |E_dip(7 mm)|`: `0.00270` (`<= 0.01`).
- Far-beyond-crossover relative decay (`z = 800 mm >> z_*` vs `z = 7 mm`): `0.298` (`<= 0.35`).
- Planted image-sign fault shift at `z = 30 mm`: `86.6%` (`>= 50%`).
- Weak-soil / near-free-space limit (`eps_r = 1.2, sigma = 0`, `z_* = 4.3 mm`) at `100 mm / 7 mm`: `0.124` (`<= 0.25`).

## Measured `A6` Passivity Limitation and Bare Gram Control Distinction

**Do not read this benchmark as establishing arbitrary-lossless-coating passivity.** In `A6 = -min_eig(H) / max_eig(H)`, `A6 <= 0` indicates a positive-semidefinite Hermitian part and `A6 > 0` indicates a negative Hermitian eigenvalue:

| Case (`N=320`) | Operator | Measured `A6` | Interpretation |
|---|---|---|---|
| `S-h2` (coated XLPE, `tan_delta=0.0005`) | `S_mid_cap` | `-1.33e-5` | Passive on this lossy XLPE card only; does **not** prove passivity for arbitrary or lossless coatings. |
| `LV-low-h2` (coated XLPE, `0.4 mm` gap) | `S_mid_cap` | `-1.53e-5` | Passive on this lossy XLPE card only. |
| `LV-raised-v2-h2` (coated XLPE, `5.4 mm` gap) | `S_mid_cap` | `+1.32e-5` | Residual positive `A6` (`> 1e-5`) persists on the raised coated control. |
| `SB-h2` (bare slope) | `S_mid_cap` | `+1.39e-5` | Retains the known convex-bend Weyl-midpoint `C6a` non-passivity (`S_mid`: `+1.39e-5`). |
| **`SB-h2` (bare slope, isolated control)** | **`S_gram_zavg_cap`** | **`+1.07e-15`** | **Isolated bare Gram-factorized control** (`W_gram_zavg`) eliminates bare `C6a` to machine precision while matching `p6` to `2.90%` (`K_gram_cap_bare_A6`, `K_gram_cap_bare_p6`). |
| `S-h2` (coated XLPE, isolated control) | `S_gram_zavg_cap` | `-1.33e-5` | Separate coated control (`K_gram_cap_coated_p6`, `1.59%`); still relies on XLPE loss and does not establish arbitrary lossless-coating passivity. |

## Explicit Non-Claims and Sealed Holdouts

- **Sealed holdouts:** All three existing holdouts (two slope holdouts and one long coated-soil holdout) remain strictly unopened and excluded from this repository.
- **No extrapolation:** Results apply solely to the offline synthetic positive-gap `200 mm` DX-FS2 fixture at `7.10 MHz` over uniform wet soil. This package makes no claim of browser/production release, soil contact or burial, long radials, multi-arm hubs, or real physical installations.

## Requirements and Offline Reproduction

- **Core adjudication (`--mode judge`):** Python 3 + NumPy only (`< 1 s`).
- **Core fresh candidate & unit solves (`--mode primary`, `--mode decisive`, `--mode all-candidates`):** Python 3 + NumPy + SciPy only (offline, single-threaded BLAS enforced automatically, `< 0.6 GiB` peak RSS).
- **Optional 3-D order-2 FEM witnesses (`--mode fem`):** Requires NGSolve + Netgen + Intel oneMKL LP64 PARDISO (`TRANSITION_MKL_RT=/path/to/libmkl_rt.so`, up to `~6 GiB` RAM). Cleanly refuses with exit code `2` if absent.
- **Archive/replay scope:** Raw campaign results (`data/campaign/`, `data/campaign-erratum/`, ~`445 KB`) and compact adjudication summaries (`data/adjudications/`, ~`50 KB`) are archived without the two `1.06 MB` derived per-probe `tables` blobs; `--mode judge` regenerates both full judge JSONs (`78/80` and `80/80`) locally. All runner outputs default to a fresh temporary directory outside the repository tree, and `--out` refuses any path inside the repository.

Run from the repository root (or from `validation/dx-fs2-wire-tip/`):

```sh
# 1. Verify package checksums
(cd validation/dx-fs2-wire-tip && sha256sum -c SHA256SUMS)

# 2. Fast local re-adjudication of BOTH v1 (78/80) and Erratum 1 (80/80) (~0.5 s, NumPy only)
python3 validation/dx-fs2-wire-tip/run_repro.py --mode judge

# 3. Fresh decisive offline reproduction: coated S-h2 + bare SB-h2 + tip-unit-checks (~14 min, NumPy+SciPy)
python3 validation/dx-fs2-wire-tip/run_repro.py --mode decisive

# 4. Faster primary-only fresh reproduction: coated S-h2 + tip-unit-checks (~10 min, NumPy+SciPy)
python3 validation/dx-fs2-wire-tip/run_repro.py --mode primary

# 5. Full candidate suite: all 4 candidate cards + tip-unit-checks (~19 min, NumPy+SciPy)
python3 validation/dx-fs2-wire-tip/run_repro.py --mode all-candidates

# 6. Optional 3-D order-2 FEM witness (requires NGSolve + TRANSITION_MKL_RT, ~70 s, ~6 GiB RAM)
TRANSITION_MKL_RT=/path/to/libmkl_rt.so \
  python3 validation/dx-fs2-wire-tip/run_repro.py --mode fem --fem-case S-p2-tip2

# 7. Stock repository buried-wire guard test (unchanged, 14/14 pass)
node --test validation/buried-wires.test.js
```

## Directory Layout

- `README.md`, [METHOD.md](METHOD.md), [PROTOCOL.md](PROTOCOL.md), [ERRATA.md](ERRATA.md) — status, mathematical formulation, execution protocol, and Erratum 1 custody record.
- `PROVENANCE.json`, `SHA256SUMS` — traceable original freeze/manifest digests, auditable mechanical portability diff log, and package checksums.
- `run_repro.py` — portable offline CLI runner (writes strictly outside the repository tree).
- `science/` — 14 Python modules (12 byte-identical to the frozen qualification lane; `tip_tasks.py` and `tip_judge.py` have minimal path-portability edits only; `wb_fem4.py`, `wb_fem4_tip.py`, and `pardiso_local.py` are optional FEM witnesses).
- `cards/` — allowlist of 9 public synthetic JSON cards (4 candidate + 5 optional FEM tip witnesses).
- `data/campaign/`, `data/campaign-erratum/` — byte-identical raw FEM, candidate, and unit JSON outputs plus path-sanitized `.run.json` receipts.
- `data/anchors/` — two small allowlisted synthetic anchors (`N=160` dipole-lane `E_patch` add-back vector; preserved predecessor frozen failure IDs).
- `data/adjudications/` — compact `78/80` (v1), `80/80` (Erratum 1), and `verdict.json` records.
