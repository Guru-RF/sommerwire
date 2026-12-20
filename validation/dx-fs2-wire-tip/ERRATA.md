# Errata

## Erratum 1 (Pure test-harness typos in `work/tip_tasks.py::run_unit`; zero solver or judge changes)

In the initial frozen campaign (`campaign/`, 10/10 jobs `rc=0`, adjudicated in `JUDGE.json` at `78/80` with ALL `18/18 PRIMARY_CAP`, `24/24 CONTROL_CAP`, `5/5 D7_PROSP`, `9/9 REF`, `5/5 ISOL`, and `1/1 CUSTODY` gates passing), two unit-harness rows in `work/tip_tasks.frozen-v1.py::run_unit` failed due to two test-setup typos (not bugs in `work/tip_solver.py`):

1. **`T5_orient_reversal` (`1.999999999999995`):** `solve_cap(c_th, sb, bb_)` drove the `reverse=True` polyline with `+hat_feed` (exciting `-1 V` along physical `+x` instead of `+1 V`), producing `E_rev = -E_orig` to `2.5e-15` (meanwhile `orient_rev_Y_cap_rel = 5.46e-15`). Fixed `run_unit` to negate the reversed-tangent current (`-sb_s['I_int']`, `-sb_s['I_full']`) so both orientations represent the same physical `+1 V` excitation in `+x`.
2. **`T8_validity_refusal` (`4/6`):** `inside_core` and `inside_jacket` tested `[0.05, 0.0, 0.001975]` and `[0.05, 0.0012, 0.001975]` on sloped card `S-h2`, where at `x = 50 mm` the ramp axis is at `z = 3.975 mm` (`2.0 mm` above the probe, i.e., in open air outside the `1.575 mm` jacket!). Fixed `run_unit` to test the low tail `x = 0.085 m` where the `S-h2` axis actually lies at `z = 1.975 mm`.

- **Custody:** Original `work/tip_tasks.frozen-v1.py`, `campaign/tip-unit-checks.json`, and `JUDGE.json` (`78/80`) are preserved unaltered. `work/tip_solver.py`, `work/dip_efield.py`, `work/wb_fem4_tip.py`, `work/tip_judge.py`, `METHOD.md`, `PROTOCOL.md`, all 11 cards, and all 80 gates/floors remain **byte-identical** to `FREEZE.json`. Fresh sequential rerun `e-tip-unit-checks` writes to `campaign-erratum/tip-unit-checks.json`, adjudicated alongside the 9 untouched `campaign/` outputs in `JUDGE-ERRATUM.json`.
