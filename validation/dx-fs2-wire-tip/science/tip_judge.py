"""Frozen fail-closed adjudicator for the finite wire-tip / flat PEC end-cap investigation.
- Preserves original historical D11 (2.96047%), D7 (0.711427), and dipole-lane 52/54 decision unaltered as history.
- Evaluates p6 accuracy against converged 3-D order-2 FEM SEPARATELY from unchanged <= 2.0% consecutive mesh drift.
- Evaluates POINT and FIXED SMALL PATCH (2x2 mm near, 10x10 mm far, 4x4 Gauss-Legendre) SEPARATELY.
- Separates FIELD-ONLY (coax_ring on unchanged Z, I, Y) from the clearly separated CURRENT-SOLVER CLOSURE (S_mid_cap).
- Evaluates the prospective 4-part wet-soil D7 control separately (never replacing historical D7!).
- Reports full complex vector AND per-component (Ex, Ey, Ez) absolute & relative metrics with preregistered floors
  (E_floor_near = 1.0 V/m, E_floor_far = 0.05 V/m; both floored & unfloored metrics archived).

Usage: tip_judge.py CAMPAIGN_DIR OUT_JSON
"""
import json, sys
from pathlib import Path
import numpy as np

PRED_HISTORY = Path(__file__).resolve().parent.parent / 'data' / 'anchors' / 'predecessor-history.json'

E_FLOOR_NEAR = 1.0   # V/m (preregistered)
E_FLOOR_FAR = 0.05   # V/m (preregistered)
NEAR = slice(0, 7)
FAR = slice(7, 10)

def rd(p): return json.loads(Path(p).read_bytes())
def cz(v): return complex(v[0], v[1])
def cvec(arr): return np.array([[cz(v) for v in e] for e in arr], complex)
def rel(x, y): return float(abs(x - y) / abs(y))
def grel(x, y): return float(abs(x.real - y.real) / abs(y.real))

def probe_metrics(Ec, Er, probes_mm, n_near=7):
    per_probe = []
    for i in range(len(Er)):
        ec, er = Ec[i], Er[i]; d = ec - er
        nrm_r = float(np.linalg.norm(er)); nrm_c = float(np.linalg.norm(ec)); nrm_d = float(np.linalg.norm(d))
        fl = E_FLOOR_NEAR if i < n_near else E_FLOOR_FAR
        den = max(nrm_r, fl)
        comps = {}
        for k, nm in enumerate(('Ex', 'Ey', 'Ez')):
            dc = abs(d[k]); rc = abs(er[k])
            comps[nm] = dict(cand=[float(ec[k].real), float(ec[k].imag)], ref=[float(er[k].real), float(er[k].imag)],
                             abs_diff=float(dc), rel_vs_vec_floored=float(dc / den), rel_vs_comp_floored=float(dc / max(rc, fl)))
        per_probe.append(dict(
            probe=i, coord_mm=probes_mm[i], region='near' if i < n_near else 'far',
            ref_mag=nrm_r, cand_mag=nrm_c, abs_vec_diff=nrm_d,
            rel_unfloored=float(nrm_d / nrm_r) if nrm_r > 0 else None,
            rel_floored=float(nrm_d / den), floor_V_per_m=fl,
            max_comp_over_vec_floored=float(max(comps[nm]['rel_vs_vec_floored'] for nm in ('Ex', 'Ey', 'Ez'))),
            components=comps,
        ))
    near_p, far_p = per_probe[:n_near], per_probe[n_near:]
    return dict(
        per_probe=per_probe,
        near_max_floored=float(max(x['rel_floored'] for x in near_p)),
        near_max_unfloored=float(max(x['rel_unfloored'] for x in near_p)),
        near_max_abs=float(max(x['abs_vec_diff'] for x in near_p)),
        near_max_comp_floored=float(max(x['max_comp_over_vec_floored'] for x in near_p)),
        p3_p5_max_floored=float(max(per_probe[3]['rel_floored'], per_probe[5]['rel_floored'])),
        p6_floored=float(per_probe[6]['rel_floored']),
        far_max_floored=float(max(x['rel_floored'] for x in far_p)),
        far_max_unfloored=float(max(x['rel_unfloored'] for x in far_p)),
        far_max_abs=float(max(x['abs_vec_diff'] for x in far_p)),
    )

def max_shift(Ea, Eb, sl, floor=0.0):
    d = np.linalg.norm(Ea[sl] - Eb[sl], axis=1)
    den = np.maximum(np.linalg.norm(Eb[sl], axis=1), floor)
    return float((d / den).max())

def vec_rel(va, vb, floor=0.0):
    va = np.asarray(va, complex); vb = np.asarray(vb, complex)
    return float(np.linalg.norm(va - vb) / max(float(np.linalg.norm(vb)), floor))

def main():
    d, out = Path(sys.argv[1]), Path(sys.argv[2])
    if out.exists():
        raise SystemExit('refusing to overwrite ' + str(out))

    rows = []
    def row(group, gid, gate, value, limit, kind='max', gated=True):
        ok = None if value is None else bool(value <= limit if kind == 'max' else value >= limit)
        rows.append(dict(group=group, id=gid, gate=gate,
                         value=None if value is None else float(value),
                         limit=float(limit), kind=kind, gated=gated, passed=ok))
        return ok

    # ================= CUSTODY (P0) =================
    rr = [rd(p) for p in sorted(d.glob('*.run.json'))]
    expected = {
        'FEM-S-p2-tip1', 'FEM-S-p2-tip2', 'FEM-SB-p2-tip1', 'FEM-LV-low-p2-tip1', 'FEM-LV-raised-v2-tip1',
        'cand-S-h2', 'cand-SB-h2', 'cand-LV-low-h2', 'cand-LV-raised-v2-h2', 'tip-unit-checks',
    }
    p0_ok = expected <= {v['name'] for v in rr} and all(v['stop_reason'] is None and v['rc'] == 0 for v in rr)
    row('CUSTODY', 'P0', 'all 10 sequential foreground jobs exit 0 inside 900 s and 10 GiB, none stopped',
        max(max(v['elapsed_seconds'] / 900.0, v['peak_group_rss_KiB'] / (10 * 1024 ** 2)) for v in rr) if p0_ok else 9.0, 1.0)

    F = {p.name[4:-5]: rd(p) for p in sorted(d.glob('FEM-*.json')) if not p.name.endswith('.run.json')}
    C = {p.name[5:-5]: rd(p) for p in sorted(d.glob('cand-*.json')) if not p.name.endswith('.run.json')}
    U = rd(d / 'tip-unit-checks.json')

    yf = lambda n: cz(F[n]['Y_S'])
    Ept = lambda n: cvec(F[n]['E_V_per_m_per_V'])
    Epa = lambda n: cvec(F[n]['E_patch_V_per_m_per_V'])
    Ish = lambda n: np.array([cz(v) for v in F[n]['I_shell_A_per_V']])
    bal = lambda n: abs(F[n]['power_W']['balance_with_flux']) / abs(F[n]['power_W']['port'])

    # ================= HISTORICAL REPRODUCTION & CAUSAL ISOLATION (ISOL) =================
    CS = C['S-h2']['runs']
    E_S160_dk_pa = cvec(CS['160']['S_mid']['dipole_k']['E_patch'])
    E_S320_dk_pa = cvec(CS['320']['S_mid']['dipole_k']['E_patch'])
    hist_D11 = max_shift(E_S160_dk_pa, E_S320_dk_pa, NEAR, E_FLOOR_NEAR)
    row('ISOL', 'I1_repro_D11', 'exact reproduction of historical D11 (2.96047% on S-h2 160->320 p6 patch)',
        abs(hist_D11 - 0.029604729172741356) / 0.029604729172741356, 1e-4)
    row('ISOL', 'I2_repro_D7', 'exact reproduction of historical D7 (0.711427 on LV-low 100mm/7mm)',
        abs(U['hist_D7_wet_100_over_7'] - 0.7114267086850002) / 0.7114267086850002, 1e-6)
    iso = CS['320']['causal_isolation']
    row('ISOL', 'I3_fixed_I_reproj', 'fixed-current re-projection (I_160 onto N=320): p6 shift <= 0.1% (proves D11 is solved charge, not basis)',
        iso['reproj_I160_on_320_vs_N160'], 1e-3)
    row('ISOL', 'I4_equal_budget_tip', 'equal-budget tip-focused refinement (192 panels, [80,100] mm) matches uniform N=320 p6 within 1e-4',
        iso['equal_budget']['tip_focused_80_100']['shift_vs_N320'], 1e-4)
    row('ISOL', 'I4_equal_budget_misplaced', 'equal-budget misplaced refinement (192 panels, [0,20] mm) leaves N=160 p6 unchanged within 1e-6',
        iso['equal_budget']['misplaced_0_20']['shift_vs_N160'], 1e-6)

    # ================= UNIT, LIMIT, SYMMETRY, FAULT & PROSPECTIVE D7 CONTROLS (UNIT) =================
    row('UNIT', 'T1_addback_Z_int', 'exact add-back: Z_cap interior block Z_int === sl_lib.operators (Z0+ZS)',
        U['addback_Z_int_vs_sl_lib_rel'], 1e-12)
    row('UNIT', 'T1_addback_readout', 'exact add-back: field_only(use_ring=False/fault) & cap(zero-ends, no-ring) === dip_efield',
        max(U['addback_field_only_off_rel'], U['addback_field_only_fault_rel'], U['addback_cap_zero_ends_rel']), 1e-12)
    row('UNIT', 'T1_addback_dipole_lane', 'exact add-back to archived dipole-lane cand-S-h2.json (N=160 patch)',
        U['addback_dipole_lane_160_rel'], 1e-10)
    row('UNIT', 'T2_field_only_port_id', 'field-only coax_ring toggle leaves port Y and current I bit-identical (all 4 cards & meshes)',
        max(max(C[cn]['runs'][N]['S_mid']['port_identity_field_only']['I_rel'],
                C[cn]['runs'][N]['S_mid']['port_identity_field_only']['Y_rel'])
            for cn in C for N in ('80', '160', '320')), 1e-15)
    row('UNIT', 'T3_zero_contrast_fs', 'zero-contrast free space: dipole === 0, cap odd symmetry Q_L+Q_R=0, A6 <= 1e-5, Z_cap symmetric',
        max(U['zero_contrast_dipole_rel'], U['free_space_cap_odd_sym_rel'], max(0.0, U['free_space_cap_A6']), U['free_space_cap_asymmetry']), 1e-5)
    row('UNIT', 'T3_thin_radius_limit', 'coaxial ring thin-radius limit (a=0.01 mm): ring delta vanishes <= 1e-4',
        U['thin_radius_ring_limit_rel'], 1e-4)
    row('UNIT', 'T4_asym_reciprocity', 'exact transpose reciprocity ||Z_cap - Z_cap^T||/||Z_cap|| on asymmetric sloped wire & all cards',
        max([U['asym_cap_reciprocity']] + [C[cn]['runs'][N]['S_mid_cap']['asymmetry'] for cn in C for N in ('80', '160', '320')]), 1e-12)
    row('UNIT', 'T5_orient_reversal', 'source orientation reversal (reverse=True) on asymmetric sloped wire: Y_cap, field_only, cap point & patch',
        max(U['orient_rev_Y_cap_rel'], U['orient_rev_field_only_rel'], U['orient_rev_cap_point_rel'], U['orient_rev_cap_patch_rel']), 1e-10)
    row('UNIT', 'T6_charge_neutrality', 'exact global charge neutrality |sum q L + Q_L + Q_R| / total across all cards/meshes',
        max(max(C[cn]['runs'][N]['S_mid']['charge_conservation'], C[cn]['runs'][N]['S_mid_cap']['charge_conservation'])
            for cn in C for N in ('80', '160', '320')), 1e-12)
    row('UNIT', 'T7_gauss_zero_mono', 'closed-contour 2-D Gauss flux abreast of long wire: dipole & coax_ring add zero monopole',
        max(U['gauss_zero_mono_dipole_rel'], U['gauss_zero_mono_ring_rel']), 1e-3)
    row('UNIT', 'T7_abreast_ring_null', 'coax_ring vanishes abreast of long uniform wire (exact 2-D Gauss shell theorem <= 1e-3)',
        U['uniform_abreast_ring_diff_rel'], 1e-3)
    row('UNIT', 'T8_validity_refusal', 'all 6 outside-validity refusals (z<0, z=0, core, jacket, contact, close tip patch) caught',
        U['refusals_fraction'], 1.0, 'min')
    row('UNIT', 'T9_nphi_convergence', 'azimuthal ring quadrature convergence nphi=8 -> 16 on S-h2(320) p0..p9',
        CS['320']['nphi_8_vs_16_rel'], 1e-3)

    # Planted faults on S-h2(320) S_mid_cap
    E_S320_cap_pa = cvec(CS['320']['S_mid_cap']['cap_ring']['E_patch'])
    pf = CS['320']['planted_faults']
    row('UNIT', 'T10_fault_disable_ring', 'planted fault on S-h2(320): disable_ring shifts p6 patch >= 5%',
        vec_rel(cvec(pf['disable_ring']['E_patch'])[6], E_S320_cap_pa[6]), 0.05, 'min')
    row('UNIT', 'T10_fault_disable_cap', 'planted fault on S-h2(320): disable_cap_field shifts p6 patch >= 5%',
        vec_rel(cvec(pf['disable_cap_field']['E_patch'])[6], E_S320_cap_pa[6]), 0.05, 'min')
    row('UNIT', 'T10_fault_flip_cap', 'planted fault on S-h2(320): flip_cap_sign shifts p6 patch >= 10%',
        vec_rel(cvec(pf['flip_cap_sign']['E_patch'])[6], E_S320_cap_pa[6]), 0.10, 'min')
    row('UNIT', 'T10_fault_flip_dipole', 'planted fault on S-h2(320): flip_dipole_sign shifts near patch >= 10%',
        max_shift(cvec(pf['flip_dipole_sign']['E_patch']), E_S320_cap_pa, NEAR, E_FLOOR_NEAR), 0.10, 'min')
    row('UNIT', 'T10_fault_flip_image', 'planted fault on S-h2(320): flip_image_sign shifts near patch >= 10%',
        max_shift(cvec(pf['flip_image_sign']['E_patch']), E_S320_cap_pa, NEAR, E_FLOOR_NEAR), 0.10, 'min')

    # Prospective 4-part wet-soil D7 control (strictly prospective, never replacing historical D7!)
    row('D7_PROSP', 'D7p_wet_asymptote', 'prospective wet-soil dipole height-shift asymptote: |E_dip|/|E_base| at z=15..30 mm matches |d_perp|/h within 15%',
        U['D7p_wet_asymptote_rel_err'], 0.15)
    row('D7_PROSP', 'D7p_abs_decay', 'prospective absolute dipole field decay |E_dip(100 mm)| / |E_dip(7 mm)| <= 0.01',
        U['D7p_abs_decay_100_over_7'], 0.01)
    row('D7_PROSP', 'D7p_wet_far_800', 'prospective far-beyond-crossover (z=800 mm >> z_*~110 mm) relative decay <= 0.35x of z=7 mm',
        U['D7p_wet_far_800_over_7'], 0.35)
    row('D7_PROSP', 'D7p_image_fault', 'prospective wet-soil image-sign fault breaks z=30 mm dipole amplitude >= 50%',
        U['D7p_image_sign_fault_shift'], 0.50, 'min')
    row('D7_PROSP', 'D7p_weak_soil_fs', 'prospective weak-soil / free-space-like limit (eps_r=1.2, sigma=0): 100mm/7mm ratio <= 0.25',
        U['D7p_weak_soil_100_over_7'], 0.25)

    # ================= FRESH TIP-REFINED ORDER-2 3-D FEM CUSTODY (REF) =================
    all_fem = sorted(F.keys())
    row('REF', 'RF1_R1', 'fresh tip-refined 3-D FEM solve residual after refinement (all 5 solves)',
        max(F[n]['refinement_residual_history'][-1] for n in all_fem), 1e-6)
    row('REF', 'RF2_R2', 'fresh 3-D FEM reaction Y vs loop & shell current at x=2.5 mm (all 5 solves)',
        max(max(F[n]['Y_minus_gap_station_current_rel'], F[n]['Y_minus_gap_shell_current_rel']) for n in all_fem), 0.10)
    row('REF', 'RF3_R8', 'fresh 3-D FEM power balance with outward flux at r=0.9R (all 5 solves)',
        max(bal(n) for n in all_fem), 0.02)
    row('REF', 'RF4_R9', 'fresh 3-D FEM reaction Y vs full form a(E,E) (all 5 solves)',
        max(rel(yf(n), cz(F[n]['Y_full_form_S'])) for n in all_fem), 1e-3)
    row('REF', 'RF5_R10', 'fresh 3-D FEM constraint multiplier vanishes (all 5 solves)',
        max(F[n]['multiplier_norm_over_E_norm'] for n in all_fem), 1e-8)

    # Two tip-specific FEM mesh levels convergence: S-p2-tip1 -> S-p2-tip2
    t1_off = [np.array([cz(v) for v in o['E_patch']]) for o in F['S-p2-tip1']['tip']['off_tip_ladder'] if o['x_mm'] >= 103.5]
    t2_off = [np.array([cz(v) for v in o['E_patch']]) for o in F['S-p2-tip2']['tip']['off_tip_ladder'] if o['x_mm'] >= 103.5]
    tip_fem_off_max = max(vec_rel(a, b) for a, b in zip(t1_off, t2_off))
    tip_fem_Q_max = max(abs(q1[0] - q2[0]) / abs(q2[0])
                        for q1, q2 in zip(F['S-p2-tip1']['tip']['tip_Q_free_pC'], F['S-p2-tip2']['tip']['tip_Q_free_pC']))
    row('REF', 'RF6_tip_fem_Y', 'tip-refined FEM ladder S-p2-tip1 -> S-p2-tip2: |dY|/|Y| <= 1e-3',
        rel(yf('S-p2-tip1'), yf('S-p2-tip2')), 1e-3)
    row('REF', 'RF6_tip_fem_p6', 'tip-refined FEM ladder S-p2-tip1 -> S-p2-tip2: p6 PATCH & POINT convergence <= 0.5%',
        max(vec_rel(Epa('S-p2-tip1')[6], Epa('S-p2-tip2')[6]), vec_rel(Ept('S-p2-tip1')[6], Ept('S-p2-tip2')[6])), 5e-3)
    row('REF', 'RF6_tip_fem_offtip', 'tip-refined FEM ladder S-p2-tip1 -> S-p2-tip2: off-tip ladder (dx=3.5..15 mm) <= 1.5%',
        tip_fem_off_max, 0.015)
    row('REF', 'RF6_tip_fem_Q', 'tip-refined FEM ladder S-p2-tip1 -> S-p2-tip2: conserved Q(x>x0) (85..99.4 mm) <= 1.0%',
        tip_fem_Q_max, 0.01)

    # ================= DETAILED MATCHED TABLES FOR ALL 4 CARDS =================
    pairs = [
        ('S-h2', 'S-p2-tip2'),
        ('SB-h2', 'SB-p2-tip1'),
        ('LV-low-h2', 'LV-low-p2-tip1'),
        ('LV-raised-v2-h2', 'LV-raised-v2-tip1'),
    ]
    tables = {}
    for cname, fname in pairs:
        pr = F[fname]['probes_mm']; nn = int(C[cname]['card'].get('near_probe_count', 7))
        Er_pa, Er_pt = Epa(fname), Ept(fname)
        off_fem = [o for o in F[fname]['tip']['off_tip_ladder'] if o['x_mm'] >= 103.5]
        Er_off_pa = np.array([[cz(v) for v in o['E_patch']] for o in off_fem])
        Er_off_pt = np.array([[cz(v) for v in o['E_point']] for o in off_fem])
        ct = {}
        for N_str in ('80', '160', '320'):
            rn = C[cname]['runs'][N_str]
            ct[N_str] = dict(
                baseline=dict(patch=probe_metrics(cvec(rn['S_mid']['baseline']['E_patch']), Er_pa, pr, nn),
                              point=probe_metrics(cvec(rn['S_mid']['baseline']['E_point']), Er_pt, pr, nn)),
                dipole_k=dict(patch=probe_metrics(cvec(rn['S_mid']['dipole_k']['E_patch']), Er_pa, pr, nn),
                              point=probe_metrics(cvec(rn['S_mid']['dipole_k']['E_point']), Er_pt, pr, nn),
                              off_tip_max_patch=float(max(vec_rel(cvec(rn['S_mid']['dipole_k']['E_off_patch'])[i], Er_off_pa[i]) for i in range(len(off_fem))))),
                field_only_ring=dict(patch=probe_metrics(cvec(rn['S_mid']['field_only_ring']['E_patch']), Er_pa, pr, nn),
                                     point=probe_metrics(cvec(rn['S_mid']['field_only_ring']['E_point']), Er_pt, pr, nn),
                                     off_tip_max_patch=float(max(vec_rel(cvec(rn['S_mid']['field_only_ring']['E_off_patch'])[i], Er_off_pa[i]) for i in range(len(off_fem))))),
                cap_ring=dict(patch=probe_metrics(cvec(rn['S_mid_cap']['cap_ring']['E_patch']), Er_pa, pr, nn),
                              point=probe_metrics(cvec(rn['S_mid_cap']['cap_ring']['E_point']), Er_pt, pr, nn),
                              off_tip_per_dx={str(off_fem[i]['dx_tip_mm']): vec_rel(cvec(rn['S_mid_cap']['cap_ring']['E_off_patch'])[i], Er_off_pa[i]) for i in range(len(off_fem))},
                              off_tip_max_patch=float(max(vec_rel(cvec(rn['S_mid_cap']['cap_ring']['E_off_patch'])[i], Er_off_pa[i]) for i in range(len(off_fem)))),
                              off_tip_max_point=float(max(vec_rel(cvec(rn['S_mid_cap']['cap_ring']['E_off_point'])[i], Er_off_pt[i]) for i in range(len(off_fem))))),
            )
        if 'S_gram_zavg_cap_control' in C[cname]['runs']['320']:
            gc = C[cname]['runs']['320']['S_gram_zavg_cap_control']
            ct['320_S_gram_zavg_cap_control'] = dict(
                A6=gc['A6'], Y_S=gc['Y_S'],
                patch=probe_metrics(cvec(gc['E_patch']), Er_pa, pr, nn),
                point=probe_metrics(cvec(gc['E_point']), Er_pt, pr, nn),
            )
        tables[f'{cname}_vs_{fname}'] = ct

    TS = tables['S-h2_vs_S-p2-tip2']
    TSB = tables['SB-h2_vs_SB-p2-tip1']
    TL = tables['LV-low-h2_vs_LV-low-p2-tip1']
    TR = tables['LV-raised-v2-h2_vs_LV-raised-v2-tip1']

    def cap_drift(cname, n_lo, n_hi, kind='E_patch'):
        if n_hi == '480':
            e_lo = cvec(C[cname]['runs'][n_lo]['S_mid_cap']['cap_ring'][kind])[6]
            e_hi = np.array([cz(v) for v in C[cname]['runs']['480']['S_mid_cap']['p6_cap_ring_' + ('patch' if kind == 'E_patch' else 'point')]])
            return vec_rel(e_lo, e_hi, E_FLOOR_NEAR)
        return max_shift(cvec(C[cname]['runs'][n_lo]['S_mid_cap']['cap_ring'][kind]),
                         cvec(C[cname]['runs'][n_hi]['S_mid_cap']['cap_ring'][kind]), NEAR, E_FLOOR_NEAR)

    # ================= PRIMARY COATED SLOPE GATES (SEPARATED CURRENT-SOLVER CLOSURE S_mid_cap) =================
    d160_320_pa = cap_drift('S-h2', '160', '320', 'E_patch')
    d160_320_pt = cap_drift('S-h2', '160', '320', 'E_point')
    d320_480_pa = cap_drift('S-h2', '320', '480', 'E_patch')
    d320_480_pt = cap_drift('S-h2', '320', '480', 'E_point')

    # Mesh stability (UNCHANGED 2.0% substantive gate, tested SEPARATELY from p6 accuracy!)
    row('PRIMARY_CAP', 'C1_S_drift_160_320_pa', 'primary S-h2 S_mid_cap near PATCH mesh drift 160 -> 320 (unchanged <= 2.0% gate)', d160_320_pa, 0.02)
    row('PRIMARY_CAP', 'C1_S_drift_160_320_pt', 'primary S-h2 S_mid_cap near POINT mesh drift 160 -> 320 (unchanged <= 2.0% gate)', d160_320_pt, 0.02)
    row('PRIMARY_CAP', 'C2_S_drift_320_480', 'primary S-h2 S_mid_cap consecutive p6 drift 320 -> 480 (max patch/point <= 2.0%)',
        max(d320_480_pa, d320_480_pt), 0.02)
    row('PRIMARY_CAP', 'C2_S_drift_contracts', 'primary S-h2 S_mid_cap p6 drift contracts: (320->480) / (160->320) < 0.8',
        d320_480_pa / max(d160_320_pa, 1e-12), 0.80)

    # Accuracy vs converged S-p2-tip2 (tested SEPARATELY from mesh drift!)
    row('PRIMARY_CAP', 'C3_S_near_patch_all7', 'primary S-h2(320) S_mid_cap vs S-p2-tip2: all 7 near probes (p0..p6) PATCH (10% gate)',
        TS['320']['cap_ring']['patch']['near_max_floored'], 0.10)
    row('PRIMARY_CAP', 'C3_S_near_point_all7', 'primary S-h2(320) S_mid_cap vs S-p2-tip2: all 7 near probes (p0..p6) POINT (10% gate)',
        TS['320']['cap_ring']['point']['near_max_floored'], 0.10)
    row('PRIMARY_CAP', 'C4_S_p6_accuracy_pa', 'primary S-h2(320) S_mid_cap vs converged S-p2-tip2: p6 PATCH accuracy <= 5.0%',
        TS['320']['cap_ring']['patch']['p6_floored'], 0.05)
    row('PRIMARY_CAP', 'C4_S_p6_accuracy_pt', 'primary S-h2(320) S_mid_cap vs converged S-p2-tip2: p6 POINT accuracy <= 5.0%',
        TS['320']['cap_ring']['point']['p6_floored'], 0.05)
    row('PRIMARY_CAP', 'C5_S_offtip_ladder', 'primary S-h2(320) S_mid_cap vs S-p2-tip2: off-tip ladder dx=3.5..15 mm PATCH <= 5.0%',
        TS['320']['cap_ring']['off_tip_max_patch'], 0.05)
    row('PRIMARY_CAP', 'C6_S_p3_p5_guard', 'primary S-h2(320) S_mid_cap strong p3 & p5 guard PATCH <= 6.0%',
        TS['320']['cap_ring']['patch']['p3_p5_max_floored'], 0.06)
    row('PRIMARY_CAP', 'C7_S_far_patch', 'primary S-h2(320) S_mid_cap far probes (p7..p9) PATCH floored 0.05 V/m <= 10%',
        TS['320']['cap_ring']['patch']['far_max_floored'], 0.10)
    row('PRIMARY_CAP', 'C7_S_far_point', 'primary S-h2(320) S_mid_cap far probes (p7..p9) POINT floored 0.05 V/m <= 10%',
        TS['320']['cap_ring']['point']['far_max_floored'], 0.10)
    row('PRIMARY_CAP', 'C8_S_comp_near', 'primary S-h2(320) S_mid_cap complex per-component max |dE_c|/|E_ref| on p0..p6 PATCH <= 10%',
        TS['320']['cap_ring']['patch']['near_max_comp_floored'], 0.10)

    # Port, station currents, conserved tip charge, and passivity A6 on S-h2
    Yc_S320 = cz(CS['320']['S_mid_cap']['Y_S'])
    Ic_S320 = np.array([cz(v) for v in CS['320']['S_mid_cap']['stations_A_per_V']])
    Q85_c = cz(CS['320']['S_mid_cap']['Q_tip_pC']['85.0']); Q85_f = cz(F['S-p2-tip2']['tip']['tip_centroids']['85.0']['Q_pC'])
    Q95_c = cz(CS['320']['S_mid_cap']['Q_tip_pC']['95.0']); Q95_f = cz(F['S-p2-tip2']['tip']['tip_centroids']['95.0']['Q_pC'])
    row('PRIMARY_CAP', 'C9_S_port_Y', 'primary S-h2(320) S_mid_cap port admittance vs S-p2-tip2: |dY|/|Y| <= 5%',
        rel(Yc_S320, yf('S-p2-tip2')), 0.05)
    row('PRIMARY_CAP', 'C9_S_port_G', 'primary S-h2(320) S_mid_cap port conductance vs S-p2-tip2: |dG|/|G| <= 10%',
        grel(Yc_S320, yf('S-p2-tip2')), 0.10)
    row('PRIMARY_CAP', 'C9_S_currents', 'primary S-h2(320) S_mid_cap station currents (x=12..85 mm) vs I_shell: max |dI|/|Y| <= 5%',
        float(np.abs(Ic_S320[1:] - Ish('S-p2-tip2')[1:]).max() / abs(yf('S-p2-tip2'))), 0.05)
    row('PRIMARY_CAP', 'C9_S_conserved_Q', 'primary S-h2(320) S_mid_cap conserved tip charge Q(x>85) & Q(x>95) vs S-p2-tip2 <= 5%',
        max(rel(Q85_c, Q85_f), rel(Q95_c, Q95_f)), 0.05)
    row('PRIMARY_CAP', 'C10_S_passivity_A6', 'primary coated S-h2 S_mid_cap passivity A6 (80/160/320, original 1e-5 gate unaltered)',
        max(CS[N]['S_mid_cap']['A6'] for N in ('80', '160', '320')), 1e-5)

    # ================= MATCHED CONTROL GATES (SEPARATED CURRENT-SOLVER CLOSURE S_mid_cap) =================
    for tag, cname, fname, T_ in (
        ('SB', 'SB-h2', 'SB-p2-tip1', TSB),
        ('LVlow', 'LV-low-h2', 'LV-low-p2-tip1', TL),
        ('LVraised', 'LV-raised-v2-h2', 'LV-raised-v2-tip1', TR),
    ):
        row('CONTROL_CAP', f'K_{tag}_drift_160_320', f'{cname} S_mid_cap near mesh drift 160->320 (max patch/point <= 2.0%)',
            max(cap_drift(cname, '160', '320', 'E_patch'), cap_drift(cname, '160', '320', 'E_point')), 0.02)
        row('CONTROL_CAP', f'K_{tag}_near_patch', f'{cname}(320) S_mid_cap vs {fname}: 7 near probes PATCH <= 10%',
            T_['320']['cap_ring']['patch']['near_max_floored'], 0.10)
        row('CONTROL_CAP', f'K_{tag}_near_point', f'{cname}(320) S_mid_cap vs {fname}: 7 near probes POINT <= 10%',
            T_['320']['cap_ring']['point']['near_max_floored'], 0.10)
        row('CONTROL_CAP', f'K_{tag}_p6_accuracy', f'{cname}(320) S_mid_cap vs {fname}: p6 PATCH accuracy <= 5.0%',
            T_['320']['cap_ring']['patch']['p6_floored'], 0.05)
        row('CONTROL_CAP', f'K_{tag}_offtip_ladder', f'{cname}(320) S_mid_cap vs {fname}: off-tip ladder dx=3.5..15 mm PATCH <= 5.0%',
            T_['320']['cap_ring']['off_tip_max_patch'], 0.05)
        row('CONTROL_CAP', f'K_{tag}_far_patch', f'{cname}(320) S_mid_cap vs {fname}: 3 far probes PATCH floored <= 10%',
            T_['320']['cap_ring']['patch']['far_max_floored'], 0.10)
        row('CONTROL_CAP', f'K_{tag}_port_Y', f'{cname}(320) S_mid_cap vs {fname}: port |dY|/|Y| <= 5%',
            rel(cz(C[cname]['runs']['320']['S_mid_cap']['Y_S']), yf(fname)), 0.05)

    # Isolated S_gram_zavg_cap control on bare SB-h2(320) & coated S-h2(320) (strictly separate!)
    row('CONTROL_CAP', 'K_gram_cap_bare_A6', 'isolated S_gram_zavg_cap(320) on bare SB-h2 preserves A6 <= 1e-5',
        TSB['320_S_gram_zavg_cap_control']['A6'], 1e-5)
    row('CONTROL_CAP', 'K_gram_cap_bare_p6', 'isolated S_gram_zavg_cap(320) on bare SB-h2 clears p6 PATCH <= 5.0%',
        TSB['320_S_gram_zavg_cap_control']['patch']['p6_floored'], 0.05)
    row('CONTROL_CAP', 'K_gram_cap_coated_p6', 'isolated S_gram_zavg_cap(320) on coated S-h2 clears p6 PATCH <= 5.0%',
        TS['320_S_gram_zavg_cap_control']['patch']['p6_floored'], 0.05)

    # ================= STRICTLY UNGATED FIELD-ONLY & HISTORICAL DIAGNOSTICS (U_*) =================
    fo_S_drift = max_shift(cvec(CS['160']['S_mid']['field_only_ring']['E_patch']),
                           cvec(CS['320']['S_mid']['field_only_ring']['E_patch']), NEAR, E_FLOOR_NEAR)
    fo_SB_drift = max_shift(cvec(C['SB-h2']['runs']['160']['S_mid']['field_only_ring']['E_patch']),
                            cvec(C['SB-h2']['runs']['320']['S_mid']['field_only_ring']['E_patch']), NEAR, E_FLOOR_NEAR)
    row('FIELD_ONLY', 'U_FO_S_p6_patch', 'UNGATED field-only coax_ring (unchanged Z,I,Y) on S-h2(320) p6 PATCH',
        TS['320']['field_only_ring']['patch']['p6_floored'], 0.05, gated=False)
    row('FIELD_ONLY', 'U_FO_S_drift_160_320', 'UNGATED field-only coax_ring on S-h2 160->320 drift (proves solver closure needed!)',
        fo_S_drift, 0.02, gated=False)
    row('FIELD_ONLY', 'U_FO_SB_p6_patch', 'UNGATED field-only coax_ring on bare SB-h2(320) p6 PATCH (exposes missing PEC cap!)',
        TSB['320']['field_only_ring']['patch']['p6_floored'], 0.10, gated=False)
    row('FIELD_ONLY', 'U_FO_SB_drift_160_320', 'UNGATED field-only coax_ring on bare SB-h2 160->320 drift',
        fo_SB_drift, 0.02, gated=False)
    row('HIST', 'U_H_S_dipole_k_p6', 'UNGATED historical dipole_k S-h2(320) p6 PATCH vs S-p2-tip2',
        TS['320']['dipole_k']['patch']['p6_floored'], 0.10, gated=False)
    row('HIST', 'U_H_S_dipole_k_D11', 'UNGATED historical D11 (dipole_k S-h2 160->320)', hist_D11, 0.02, gated=False)
    row('HIST', 'U_H_LV_D7', 'UNGATED historical D7 (LV-low 100mm/7mm)', U['hist_D7_wet_100_over_7'], 0.25, gated=False)
    row('DIAG', 'U_S_cap_far_unfloored', 'UNGATED primary S-h2(320) S_mid_cap far PATCH unfloored',
        TS['320']['cap_ring']['patch']['far_max_unfloored'], 0.10, gated=False)
    row('DIAG', 'U_S_cap_480_p6', 'UNGATED primary S-h2(480) S_mid_cap p6 PATCH accuracy vs S-p2-tip2',
        vec_rel([cz(v) for v in CS['480']['S_mid_cap']['p6_cap_ring_patch']], Epa('S-p2-tip2')[6]), 0.05, gated=False)

    failed = [r['id'] for r in rows if r['gated'] and r['passed'] is not True]
    failed_by_group = {}
    for r in rows:
        if r['gated'] and r['passed'] is not True:
            failed_by_group.setdefault(r['group'], []).append(r['id'])

    V = dict(
        preregistered_floors=dict(E_floor_near_V_per_m=E_FLOOR_NEAR, E_floor_far_V_per_m=E_FLOOR_FAR),
        rows=rows,
        gated_count=sum(1 for r in rows if r['gated']),
        passed_count=sum(1 for r in rows if r['gated'] and r['passed'] is True),
        failed=failed,
        failed_by_group=failed_by_group,
        all_gated_passed=(len(failed) == 0),
        tables=tables,
        predecessor_frozen_history=dict(
            dipole_lane=dict(
                lane=rd(PRED_HISTORY)['dipole_lane']['lane'],
                marker=rd(PRED_HISTORY)['dipole_lane']['marker'],
                passed=rd(PRED_HISTORY)['dipole_lane']['passed'],
                failed=rd(PRED_HISTORY)['dipole_lane']['failed'],
                note=rd(PRED_HISTORY)['dipole_lane']['note'],
            ),
            coated_slope_lane=dict(
                lane=rd(PRED_HISTORY)['coated_slope_lane']['lane'],
                marker=rd(PRED_HISTORY)['coated_slope_lane']['marker'],
                frozen_red_17_of_77=rd(PRED_HISTORY)['coated_slope_lane']['frozen_red_17_of_77'],
                note=rd(PRED_HISTORY)['coated_slope_lane']['note'],
            ),
        ),
        resources={v['name']: dict(rc=v['rc'], s=v['elapsed_seconds'],
                                   GiB=round(v['peak_group_rss_KiB'] / 1024 ** 2, 3),
                                   stop=v['stop_reason']) for v in rr},
    )
    out.write_text(json.dumps(V, indent=1) + '\n')
    print(json.dumps(dict(
        gated=V['gated_count'], passed=V['passed_count'], failed=failed,
        S_cap_drift_160_320=round(d160_320_pa, 5), S_cap_drift_320_480=round(d320_480_pa, 5),
        S_cap_p6_pa=round(TS['320']['cap_ring']['patch']['p6_floored'], 5),
        SB_cap_p6_pa=round(TSB['320']['cap_ring']['patch']['p6_floored'], 5),
        LVlow_cap_p6_pa=round(TL['320']['cap_ring']['patch']['p6_floored'], 5),
        LVraised_cap_p6_pa=round(TR['320']['cap_ring']['patch']['p6_floored'], 5),
    ), indent=1))

if __name__ == '__main__':
    main()
