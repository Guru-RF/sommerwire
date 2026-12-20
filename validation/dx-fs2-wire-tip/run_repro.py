#!/usr/bin/env python3
"""Offline reproduction runner for the bounded DX-FS2 finite wire-tip benchmark.

Strictly offline, sequential foreground execution. Refuses to write inside the
repository tree by default (creates a fresh temporary directory outside the
repository when --out is omitted, and refuses any --out path inside or equal to
the repository root).

Modes:
  --mode judge           (~0.5 s, Python + NumPy)
                         Locally runs science/tip_judge.py over the packaged raw
                         campaign JSONs and verifies exact reproduction of BOTH
                         the frozen v1 adjudication (78/80) and Erratum 1 (80/80).
  --mode primary         (~10 min, Python + NumPy + SciPy)
                         Fresh decisive solve of primary coated slope S-h2
                         (80/160/320/480, field-only vs S_mid_cap, faults,
                         causal isolation, Gram control) + full tip-unit-checks
                         (incl. prospective 5-check D7_wet_soil), verified
                         against sealed numbers and re-adjudicated (80/80).
  --mode decisive        (~14 min, Python + NumPy + SciPy)
                         Same as --mode primary plus fresh bare slope SB-h2
                         (80/160/320, field-only vs S_mid_cap, bare Gram control).
  --mode all-candidates  (~19 min, Python + NumPy + SciPy)
                         Fresh solves of all 4 candidate cards (S-h2, SB-h2,
                         LV-low-h2, LV-raised-v2-h2) + tip-unit-checks,
                         verified against sealed files and re-adjudicated (80/80).
  --mode fem             (Optional: requires NGSolve + Intel oneMKL PARDISO via
                         TRANSITION_MKL_RT=/path/to/libmkl_rt.so, ~6 GiB RAM)
                         Fresh 3-D order-2 wave FEM tip witness solve
                         (--fem-case S-p2-tip2 by default, or all).
"""
import argparse
import hashlib
import importlib.util
import json
import os
import resource
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

def refuse(msg: str) -> None:
    print(f"REFUSED: {msg}", file=sys.stderr, flush=True)
    raise SystemExit(2)


try:
    import numpy as np
except ImportError as exc:
    refuse(f"NumPy is required to run this offline benchmark ({exc}).")

PKG_ROOT = Path(__file__).resolve().parent
SCIENCE_DIR = PKG_ROOT / "science"
CARDS_DIR = PKG_ROOT / "cards"
DATA_DIR = PKG_ROOT / "data"
CAMP_DIR = DATA_DIR / "campaign"
ERRATUM_DIR = DATA_DIR / "campaign-erratum"
ADJ_DIR = DATA_DIR / "adjudications"

CANDIDATE_JOBS = {
    "S-h2": ("S-h2.json", ["--extra", "--gram", "--n480"]),
    "SB-h2": ("SB-h2.json", ["--gram"]),
    "LV-low-h2": ("LV-low-h2.json", []),
    "LV-raised-v2-h2": ("LV-raised-v2-h2.json", []),
}

FEM_CASES = (
    "S-p2-tip1",
    "S-p2-tip2",
    "SB-p2-tip1",
    "LV-low-p2-tip1",
    "LV-raised-v2-tip1",
)


def find_repo_root(start: Path) -> Path:
    for p in (start, *start.parents):
        if (p / ".git").exists():
            return p.resolve()
    return start.parents[1].resolve() if len(start.parents) >= 2 else start.resolve()


def is_within(child: Path, parent: Path) -> bool:
    try:
        child.resolve().relative_to(parent.resolve())
        return True
    except ValueError:
        return False


def resolve_clean_outdir(out_arg: str | None) -> Path:
    repo_root = find_repo_root(PKG_ROOT)
    if out_arg is None:
        out = Path(tempfile.mkdtemp(prefix="sw-dx-fs2-tip-repro-")).resolve()
        if is_within(out, repo_root) or is_within(repo_root, out):
            refuse(
                f"temporary output directory {out} overlaps repository tree {repo_root}; "
                "specify --out with an explicit path outside the repository."
            )
        return out
    out = Path(out_arg).expanduser().resolve()
    if is_within(out, repo_root) or is_within(repo_root, out):
        refuse(f"--out ({out}) must be strictly outside the repository tree ({repo_root}).")
    if out.exists():
        if not out.is_dir():
            refuse(f"--out ({out}) exists and is not a directory.")
        if any(out.iterdir()):
            refuse(f"--out ({out}) already exists and is non-empty; pass a fresh path.")
    else:
        out.mkdir(parents=True, exist_ok=False)
    return out


def single_thread_env() -> dict:
    env = os.environ.copy()
    for k in (
        "OMP_NUM_THREADS",
        "OPENBLAS_NUM_THREADS",
        "MKL_NUM_THREADS",
        "NUMEXPR_NUM_THREADS",
        "VECLIB_MAXIMUM_THREADS",
        "BLIS_NUM_THREADS",
    ):
        env[k] = "1"
    env["PYTHONNOUSERSITE"] = "1"
    return env


def check_deps(mode: str):
    if mode in ("primary", "decisive", "all-candidates", "fem"):
        if importlib.util.find_spec("scipy") is None:
            refuse(
                "SciPy is required for fresh candidate/FEM solves (not installed in "
                f"{sys.executable}). Use --mode judge for NumPy-only adjudication verification, "
                "or run with a Python environment that has NumPy + SciPy."
            )
    if mode == "fem":
        if importlib.util.find_spec("ngsolve") is None:
            refuse(
                "--mode fem is optional and requires NGSolve (not installed in "
                f"{sys.executable}). The core benchmark (--mode judge / --mode primary / "
                "--mode decisive / --mode all-candidates) requires only NumPy + SciPy."
            )
        mkl = os.environ.get("TRANSITION_MKL_RT", "")
        if not mkl or not Path(mkl).is_file():
            refuse(
                "--mode fem requires Intel oneMKL LP64 PARDISO shared library "
                "pointed to by TRANSITION_MKL_RT=/path/to/libmkl_rt.so "
                f"(current TRANSITION_MKL_RT={mkl!r})."
            )


def run_fg(name: str, argv: list[str], env: dict, receipt_path: Path | None = None) -> dict:
    print(f"[repro] running {name} ...", flush=True)
    t0 = time.time()
    ru_before = resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss
    proc = subprocess.run(argv, env=env, check=False)
    elapsed = round(time.time() - t0, 2)
    ru_after = resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss
    peak_kib = int(max(ru_after, ru_before))
    rec = {
        "name": name,
        "rc": int(proc.returncode),
        "elapsed_seconds": elapsed,
        "peak_group_rss_KiB": peak_kib,
        "stop_reason": None if proc.returncode == 0 else f"rc={proc.returncode}",
        "caps": {"wall_s": 900, "rss_GiB": 10, "threads": 1},
    }
    if receipt_path is not None:
        receipt_path.write_text(json.dumps(rec, indent=1) + "\n", encoding="utf-8")
    if proc.returncode != 0:
        raise SystemExit(f"FAILED: {name} exited with code {proc.returncode} after {elapsed} s")
    print(f"[repro] done {name}: rc=0, {elapsed} s", flush=True)
    return rec


def load_json(p: Path) -> dict:
    return json.loads(p.read_bytes())


def sha256_file(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def stage_campaign(stage_dir: Path, erratum: bool, overrides: dict[str, Path] | None = None):
    stage_dir.mkdir(parents=True, exist_ok=True)
    for src in sorted(CAMP_DIR.iterdir()):
        shutil.copyfile(src, stage_dir / src.name)
    if erratum:
        shutil.copyfile(ERRATUM_DIR / "tip-unit-checks.json", stage_dir / "tip-unit-checks.json")
        shutil.copyfile(
            ERRATUM_DIR / "e-tip-unit-checks.run.json",
            stage_dir / "e-tip-unit-checks.run.json",
        )
        er = load_json(ERRATUM_DIR / "e-tip-unit-checks.run.json")
        er_named = dict(er, name="tip-unit-checks")
        (stage_dir / "tip-unit-checks.run.json").write_text(
            json.dumps(er_named, indent=1) + "\n", encoding="utf-8"
        )
    if overrides:
        for name, path in overrides.items():
            shutil.copyfile(path, stage_dir / name)


def assert_judge_matches_sealed(
    actual: dict,
    sealed: dict,
    label: str,
    allow_fresh_p0_value: bool = False,
    tol: float = 1e-12,
) -> dict:
    keys = (
        "preregistered_floors",
        "gated_count",
        "passed_count",
        "failed",
        "failed_by_group",
        "all_gated_passed",
        "predecessor_frozen_history",
    )
    for k in keys:
        if actual[k] != sealed[k]:
            raise SystemExit(
                f"MISMATCH in {label} key {k!r}: actual={actual[k]!r} != sealed={sealed[k]!r}"
            )
    if len(actual["rows"]) != len(sealed["rows"]):
        raise SystemExit(
            f"MISMATCH in {label} row count: {len(actual['rows'])} != {len(sealed['rows'])}"
        )
    max_val_diff = 0.0
    for ra, rs in zip(actual["rows"], sealed["rows"]):
        for k in ("group", "id", "gate", "limit", "kind", "gated", "passed"):
            if ra[k] != rs[k]:
                raise SystemExit(
                    f"MISMATCH in {label} row {rs['id']} field {k}: {ra[k]!r} != {rs[k]!r}"
                )
        va, vs = ra["value"], rs["value"]
        if (va is None) != (vs is None):
            raise SystemExit(f"MISMATCH in {label} row {rs['id']} value nullability")
        if allow_fresh_p0_value and rs["id"] == "P0":
            continue
        if va is not None:
            den = max(abs(vs), 1e-15)
            rel = abs(va - vs) / den
            max_val_diff = max(max_val_diff, rel)
            if rel > tol:
                raise SystemExit(
                    f"MISMATCH in {label} row {rs['id']} value: actual={va} sealed={vs} rel={rel}"
                )
    return {
        "label": label,
        "passed_count": actual["passed_count"],
        "gated_count": actual["gated_count"],
        "failed": actual["failed"],
        "rows_checked": len(actual["rows"]),
        "max_row_rel_diff": max_val_diff,
        "exact_match": True,
    }


def cpair(v) -> complex:
    return complex(v[0], v[1])


def cvec(arr) -> np.ndarray:
    return np.array([[cpair(v) for v in row] for row in arr], dtype=np.complex128)


def rel_diff(a, b) -> float:
    a = np.asarray(a, dtype=np.complex128)
    b = np.asarray(b, dtype=np.complex128)
    den = float(np.linalg.norm(b))
    diff = float(np.linalg.norm(a - b))
    return diff / den if den > 0.0 else diff


def compare_candidate(fresh_p: Path, sealed_p: Path, tol: float = 1e-11) -> dict:
    fr = load_json(fresh_p)["runs"]
    se = load_json(sealed_p)["runs"]
    metrics = {}
    for N in ("80", "160", "320"):
        for op in ("S_mid", "S_mid_cap"):
            metrics[f"N{N}_{op}_Y_rel"] = rel_diff(
                cpair(fr[N][op]["Y_S"]), cpair(se[N][op]["Y_S"])
            )
        metrics[f"N{N}_cap_Q_R_rel"] = rel_diff(
            cpair(fr[N]["S_mid_cap"]["Q_cap_R_pC"]), cpair(se[N]["S_mid_cap"]["Q_cap_R_pC"])
        )
        metrics[f"N{N}_fo_patch_rel"] = rel_diff(
            cvec(fr[N]["S_mid"]["field_only_ring"]["E_patch"]),
            cvec(se[N]["S_mid"]["field_only_ring"]["E_patch"]),
        )
        metrics[f"N{N}_cap_patch_rel"] = rel_diff(
            cvec(fr[N]["S_mid_cap"]["cap_ring"]["E_patch"]),
            cvec(se[N]["S_mid_cap"]["cap_ring"]["E_patch"]),
        )
        metrics[f"N{N}_cap_point_rel"] = rel_diff(
            cvec(fr[N]["S_mid_cap"]["cap_ring"]["E_point"]),
            cvec(se[N]["S_mid_cap"]["cap_ring"]["E_point"]),
        )
        metrics[f"N{N}_cap_off_patch_rel"] = rel_diff(
            cvec(fr[N]["S_mid_cap"]["cap_ring"]["E_off_patch"]),
            cvec(se[N]["S_mid_cap"]["cap_ring"]["E_off_patch"]),
        )
    if "S_gram_zavg_cap_control" in se["320"]:
        metrics["N320_gram_patch_rel"] = rel_diff(
            cvec(fr["320"]["S_gram_zavg_cap_control"]["E_patch"]),
            cvec(se["320"]["S_gram_zavg_cap_control"]["E_patch"]),
        )
        metrics["N320_gram_A6_abs_diff"] = abs(
            float(fr["320"]["S_gram_zavg_cap_control"]["A6"])
            - float(se["320"]["S_gram_zavg_cap_control"]["A6"])
        )
    if "480" in se:
        metrics["N480_cap_p6_patch_rel"] = rel_diff(
            [cpair(v) for v in fr["480"]["S_mid_cap"]["p6_cap_ring_patch"]],
            [cpair(v) for v in se["480"]["S_mid_cap"]["p6_cap_ring_patch"]],
        )
    max_d = max(metrics.values())
    if max_d > tol:
        raise SystemExit(
            f"CANDIDATE MISMATCH on {fresh_p.name}: max_diff={max_d:.3e} > tol={tol:.1e}"
        )
    return {"file": fresh_p.name, "max_diff": max_d, "tol": tol, "passed": True, "details": metrics}


def compare_unit(fresh_p: Path, sealed_p: Path, tol: float = 1e-11) -> dict:
    fr = load_json(fresh_p)
    se = load_json(sealed_p)
    if fr["refusal_detail"] != se["refusal_detail"]:
        raise SystemExit(
            f"UNIT REFUSAL MISMATCH: {fr['refusal_detail']} != {se['refusal_detail']}"
        )
    diffs = {}
    for k, vs in se.items():
        if k in ("elapsed_seconds", "peak_rss_GiB", "refusal_detail", "D7p_detail"):
            continue
        vf = fr[k]
        den = max(abs(float(vs)), 1e-12)
        diffs[k] = abs(float(vf) - float(vs)) / den
    max_d = max(diffs.values())
    if max_d > tol:
        raise SystemExit(f"UNIT MISMATCH: max_rel_diff={max_d:.3e} > tol={tol:.1e}")
    return {
        "file": fresh_p.name,
        "refusals_fraction": fr["refusals_fraction"],
        "max_diff": max_d,
        "tol": tol,
        "passed": True,
    }


def compare_fem(fresh_p: Path, sealed_p: Path, tol: float = 1e-9) -> dict:
    fr = load_json(fresh_p)
    se = load_json(sealed_p)
    metrics = {
        "Y_S_rel": rel_diff(cpair(fr["Y_S"]), cpair(se["Y_S"])),
        "E_patch_rel": rel_diff(
            cvec(fr["E_patch_V_per_m_per_V"]), cvec(se["E_patch_V_per_m_per_V"])
        ),
        "E_point_rel": rel_diff(
            cvec(fr["E_V_per_m_per_V"]), cvec(se["E_V_per_m_per_V"])
        ),
        "I_shell_rel": rel_diff(
            [cpair(v) for v in fr["I_shell_A_per_V"]],
            [cpair(v) for v in se["I_shell_A_per_V"]],
        ),
    }
    max_d = max(metrics.values())
    if max_d > tol:
        raise SystemExit(
            f"FEM MISMATCH on {fresh_p.name}: max_diff={max_d:.3e} > tol={tol:.1e}"
        )
    return {"file": fresh_p.name, "max_diff": max_d, "tol": tol, "passed": True, "details": metrics}


def run_judge_mode(out: Path, env: dict) -> dict:
    st_v1 = out / "stage-v1"
    st_e1 = out / "stage-erratum1"
    stage_campaign(st_v1, erratum=False)
    stage_campaign(st_e1, erratum=True)

    jv1_p = out / "JUDGE-v1.json"
    je1_p = out / "JUDGE-ERRATUM1.json"
    run_fg(
        "judge-v1",
        [sys.executable, "-IB", str(SCIENCE_DIR / "tip_judge.py"), str(st_v1), str(jv1_p)],
        env,
    )
    run_fg(
        "judge-erratum1",
        [sys.executable, "-IB", str(SCIENCE_DIR / "tip_judge.py"), str(st_e1), str(je1_p)],
        env,
    )

    m_v1 = assert_judge_matches_sealed(
        load_json(jv1_p), load_json(ADJ_DIR / "judge-v1-78of80.json"), "judge-v1 (78/80)"
    )
    m_e1 = assert_judge_matches_sealed(
        load_json(je1_p),
        load_json(ADJ_DIR / "judge-erratum1-80of80.json"),
        "judge-erratum1 (80/80)",
    )
    return {"v1": m_v1, "erratum1": m_e1}


def main():
    ap = argparse.ArgumentParser(
        description="Portable offline reproduction runner for validation/dx-fs2-wire-tip."
    )
    ap.add_argument(
        "--mode",
        choices=("judge", "primary", "decisive", "all-candidates", "fem"),
        default="judge",
        help="Verification scope (default: judge).",
    )
    ap.add_argument(
        "--fem-case",
        choices=(*FEM_CASES, "all"),
        default="S-p2-tip2",
        help="FEM tip witness card when --mode fem (default: S-p2-tip2).",
    )
    ap.add_argument(
        "--out",
        default=None,
        help="Fresh output directory strictly outside the repository tree (default: new temp dir).",
    )
    args = ap.parse_args()

    check_deps(args.mode)
    out = resolve_clean_outdir(args.out)
    env = single_thread_env()
    print(f"[repro] mode={args.mode} out={out}", flush=True)

    summary = {
        "mode": args.mode,
        "output_dir": str(out),
        "python_version": sys.version.split()[0],
        "numpy_version": np.__version__,
        "judge_reproduction": run_judge_mode(out, env),
        "fresh_checks": [],
        "fresh_adjudication": None,
        "passed": False,
    }

    if args.mode in ("primary", "decisive", "all-candidates"):
        fresh_dir = out / "fresh"
        fresh_dir.mkdir(parents=True, exist_ok=True)
        cases = (
            ["S-h2"]
            if args.mode == "primary"
            else ["S-h2", "SB-h2"]
            if args.mode == "decisive"
            else ["S-h2", "SB-h2", "LV-low-h2", "LV-raised-v2-h2"]
        )
        overrides: dict[str, Path] = {}
        for cname in cases:
            card_fn, flags = CANDIDATE_JOBS[cname]
            out_json = fresh_dir / f"cand-{cname}.json"
            out_rec = fresh_dir / f"cand-{cname}.run.json"
            run_fg(
                f"cand-{cname}",
                [
                    sys.executable,
                    "-IB",
                    str(SCIENCE_DIR / "tip_tasks.py"),
                    "card",
                    str(CARDS_DIR / card_fn),
                    str(out_json),
                    *flags,
                ],
                env,
                receipt_path=out_rec,
            )
            cmp_res = compare_candidate(out_json, CAMP_DIR / f"cand-{cname}.json")
            summary["fresh_checks"].append(cmp_res)
            overrides[f"cand-{cname}.json"] = out_json
            overrides[f"cand-{cname}.run.json"] = out_rec

        unit_json = fresh_dir / "tip-unit-checks.json"
        unit_rec = fresh_dir / "e-tip-unit-checks.run.json"
        run_fg(
            "e-tip-unit-checks",
            [sys.executable, "-IB", str(SCIENCE_DIR / "tip_tasks.py"), "unit", str(unit_json)],
            env,
            receipt_path=unit_rec,
        )
        summary["fresh_checks"].append(
            compare_unit(unit_json, ERRATUM_DIR / "tip-unit-checks.json")
        )
        overrides["tip-unit-checks.json"] = unit_json
        overrides["e-tip-unit-checks.run.json"] = unit_rec

        st_fresh = out / "stage-fresh"
        stage_campaign(st_fresh, erratum=True, overrides=overrides)
        jf_p = out / "JUDGE-FRESH.json"
        run_fg(
            "judge-fresh",
            [sys.executable, "-IB", str(SCIENCE_DIR / "tip_judge.py"), str(st_fresh), str(jf_p)],
            env,
        )
        summary["fresh_adjudication"] = assert_judge_matches_sealed(
            load_json(jf_p),
            load_json(ADJ_DIR / "judge-erratum1-80of80.json"),
            f"fresh {args.mode} (80/80)",
            allow_fresh_p0_value=True,
            tol=1e-10,
        )

    elif args.mode == "fem":
        fresh_dir = out / "fresh-fem"
        fresh_dir.mkdir(parents=True, exist_ok=True)
        fem_list = list(FEM_CASES) if args.fem_case == "all" else [args.fem_case]
        overrides = {}
        for fc in fem_list:
            out_json = fresh_dir / f"FEM-{fc}.json"
            out_rec = fresh_dir / f"FEM-{fc}.run.json"
            run_fg(
                f"FEM-{fc}",
                [
                    sys.executable,
                    "-IB",
                    str(SCIENCE_DIR / "wb_fem4_tip.py"),
                    str(CARDS_DIR / f"{fc}.json"),
                    str(out_json),
                ],
                env,
                receipt_path=out_rec,
            )
            summary["fresh_checks"].append(compare_fem(out_json, CAMP_DIR / f"FEM-{fc}.json"))
            overrides[f"FEM-{fc}.json"] = out_json
            overrides[f"FEM-{fc}.run.json"] = out_rec

        st_fresh = out / "stage-fresh-fem"
        stage_campaign(st_fresh, erratum=True, overrides=overrides)
        jf_p = out / "JUDGE-FRESH-FEM.json"
        run_fg(
            "judge-fresh-fem",
            [sys.executable, "-IB", str(SCIENCE_DIR / "tip_judge.py"), str(st_fresh), str(jf_p)],
            env,
        )
        summary["fresh_adjudication"] = assert_judge_matches_sealed(
            load_json(jf_p),
            load_json(ADJ_DIR / "judge-erratum1-80of80.json"),
            f"fresh fem:{args.fem_case} (80/80)",
            allow_fresh_p0_value=True,
            tol=1e-8,
        )

    summary["passed"] = True
    sum_path = out / "REPRO-SUMMARY.json"
    sum_path.write_text(json.dumps(summary, indent=1) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=1), flush=True)


if __name__ == "__main__":
    main()
