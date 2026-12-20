# Protocol: Finite Wire-Tip / End-Cap Isolation and Verification (`On-ground-slope-tip.pT46EO`)

## 1. Custody, Execution Discipline, and Strict Holdout Seal

- **Workspace:** All new code, outputs, receipts, and logs live strictly inside `<source-lane>/` (science code under `work/`).
- **Visible Sequential Foreground Execution:** Every simulation and test runs synchronously and sequentially in the foreground (concurrency `= 1`, zero detached/background subprocesses, zero subagents, zero watchers) through lane-local `work/sp_run.py` enforcing `10 GiB` measured whole-process-group RSS, `900 s` wall clock, and `1` BLAS/OpenMP thread per solve, using `<python-venv>/bin/python`. All actual receipts (including any failed/capped attempts) are preserved in `RUNS.jsonl` and `*.run.json`.
- **Pinned Read-Only Repository & Baselines:**
  - Repo `<pinned-repo-checkout>` pinned at `11f994ecab207d8c18ab88053f58f4c8253ccb50`, clean (`git status --porcelain --ignored` empty, `git diff --check` clean), stock `validation/buried-wires.test.js` `14/14` pass.
  - Dipole baseline `On-ground-slope-dipole.yb0cHc` (`HANDOFF.md` sha256 `4b5379ad5ad61b3319aa2af51387703efc07002477db1818df2ee876cf3a14d1`, `203/203` verified) and all prior lanes strictly read-only.
- **Strict Holdout Seal:** All three existing holdouts (two slope holdouts and one long coated-soil holdout) remain **strictly unopened** throughout — never copied, parsed, enumerated, tuned on, or run. Predecessor manifests are verified excluding holdout paths (`verification/predecessors-no-holdout.txt`).

## 2. Pre-Freeze Exploration Disclosure

Before freezing `FREEZE.json`, five sequential foreground exploration runs were executed in `explore/` (retained with full receipts in `RUNS.jsonl`):
1. `x-repro-d11` (`788.5 s`, `0.57 GiB`, `rc=0`): exact reproduction of `D11 = 2.96047%` and `D7 = 0.711427`, `80/160/320/480` coated & bare ladders, fixed-current re-projection (`0.034%`), tightened 48-pt GL quadrature (`0.256%`), physical window decomposition, equal-budget tip-focused (`1.6e-6` vs `N=320`) vs misplaced (`6.2e-9` vs `N=160`) refinement, and bare `Z0`-only vs `S_mid`.
2. `x-FEM-S-p2-tip1` (`54.6 s`, `4.90 GiB`, `rc=0`), `x-FEM-S-p2-tip2` (`70.7 s`, `5.93 GiB`, `rc=0`), `x-FEM-SB-p2-tip1` (`45.1 s`, `4.56 GiB`, `rc=0`): converged 3-D tip-refined order-2 FEM references (`tip1 -> tip2`: `0.066%` on `p6`, `0.0002 mm` on `xbar95`), conserved `Q(x>x0)`, and flat end-face flux measurements.
3. `x-test-ring-tip` (`308.0 s`, `0.37 GiB`, `rc=0`): tested field-only `coax_ring` on `S-h2` (`p6`: `8.57% -> 2.39%`, drift `2.74%`) and `SB-h2` (`-11.56%` missing PEC cap).
4. `x-test-flat-endcap` (`53.1 s`, `rc=1`, retained: lower disk edge `zeta = 2.43 mm < tab.lim[1] = 2.94 mm`) and `x-test-flat-endcap2` (`315.4 s`, `0.35 GiB`, `rc=0`): tested exact Galerkin flat PEC end-cap `S_mid_cap` on `S-h2` (`160->320`: `1.36%`, `p6`: `1.59%`) and `SB-h2` (`160->320`: `0.257%`, `p6`: `2.90%`).
- **Untested prior to freeze:** Neither `LV-low-h2` nor `LV-raised-v2-h2` nor `S-h2(480)` `S_mid_cap` nor the fresh `LV-low-p2-tip1` / `LV-raised-v2-tip1` FEMs were run before `FREEZE.json`.

## 3. Frozen Sequential Campaign Matrix (`work/tip_campaign.py`)

All code, cards, probe supports, floors, and thresholds are hash-frozen in `FREEZE.json` / `FREEZE.sha256` before launching `campaign/`:
1. **5 Fresh Tip-Refined Global Order-2 FEM Solves (`work/wb_fem4_tip.py`, exact `wb_fem4.py` formulation):**
   - `FEM-S-p2-tip1` (`tip_local=0.75 mm`) & `FEM-S-p2-tip2` (`core=0.50, jacket=0.80, tip_local=0.50 mm`) — two tip-specific mesh levels on exact `S-p2-m2` geometry.
   - `FEM-SB-p2-tip1` (bare slope), `FEM-LV-low-p2-tip1` (uniform coated `0.4 mm` gap), `FEM-LV-raised-v2-tip1` (uniform coated `5.4 mm` gap).
2. **4 Matched Candidate Cards (`work/tip_tasks.py`, `N = 80, 160, 320`, plus `N = 480` on `S-h2`):**
   - Evaluates **POINT** and **FIXED SMALL PATCH** (`2×2 mm` near, `10×10 mm` far, `4×4` Gauss-Legendre) separately on all 10 `p0..p9` probes AND the valid off-tip distance ladder (`x = 103.5, 105.0 (p6), 107.5, 110.0, 115.0 mm`), strictly separating:
     - `S_mid` `baseline` & `dipole_k` (historical `D11` anchor),
     - `S_mid` `field_only_ring` (unchanged `Z, I, Y`),
     - `S_mid_cap` `cap_ring` (separated current-solver flat PEC end-cap closure),
     - isolated `S_gram_zavg_cap` control on `S-h2(320)` and `SB-h2(320)`.
3. **`tip-unit-checks`:** add-back, free-space & zero-contrast limits, thin-radius ring limit, asymmetric orientation reversal & transpose reciprocity, 2-D Gauss zero-monopole flux & abreast null, 6 outside-validity refusals, historical `D7` reproduction, and the separate prospective 5-check `D7_wet_soil` suite.

## 4. Frozen Preregistered Floors, Gates, and Fail-Closed Decision Tree (`work/tip_judge.py`)

- **Preregistered weak-denominator floors:** `E_floor_near = 1.0 V/m`, `E_floor_far = 0.05 V/m` (both floored & unfloored vector and complex per-component metrics archived).
- **Substantive thresholds (unaltered):** `<= 2.0%` consecutive near-field mesh drift (`160->320` AND `320->480` contracting), `<= 5.0%` explicit `p6` and off-tip ladder (`dx = 3.5..15 mm`) accuracy vs converged order-2 FEM, `<= 10.0%` all-7 near & far probes (point and patch separately), `<= 6.0%` strong `p3/p5` guard, `<= 5%`/`<= 10%` port `Y`/`G`, `<= 5%` station currents & conserved tip charge `Q(x>85, 95)`, `A6 <= 1e-5` passivity on coated `S_mid_cap` and isolated bare `S_gram_zavg_cap`.
- **Independent Sequential Fresh Replay (`work/tip_replay.py`):** writes only to `replay-check/` (private verified copy of `work/`, own `RUNS.jsonl`), re-running fresh `FEM-S-p2-tip2`, `cand-S-h2`, `cand-SB-h2`, `tip-unit-checks`, and parse-only re-adjudication of `campaign/`.
- **Exact Standalone Handoff Marker Decision Tree:**
  - `SW_SLOPE_TIP_READY`: ALL frozen gated rows (`CUSTODY`, `ISOL`, `UNIT`, `D7_PROSP`, `REF`, `PRIMARY_CAP`, `CONTROL_CAP`) pass, independent fresh replay passes, `FREEZE.json` drift is zero, pinned checkout is clean with `14/14` stock tests, Gitleaks finds `0` issues, and all 3 holdouts stay unopened. Scope is strictly limited to the bounded offline positive-gap fixture (never a release claim).
  - `SW_SLOPE_TIP_DIAGNOSED`: causal isolation & reference convergence pass, but no successor fix clears all primary/control accuracy + `<= 2%` drift gates cleanly (or `S_mid_cap` fails a control/guard).
  - `SW_SLOPE_TIP_PARTIAL`: partial gate clearance or unresolved secondary failure without full qualification.
  - `SW_SLOPE_TIP_HOLD`: custody/replay/integrity failure or blocked solve.
