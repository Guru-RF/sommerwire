"""Frozen sequential foreground task runner for the finite wire-tip / flat PEC end-cap investigation.
Subcommands:
  card CARD_JSON OUT_JSON [--extra] [--gram] [--n480]
  unit OUT_JSON
Never mutates predecessor lanes or touches holdouts.
"""
import argparse, json, resource, sys, time
from pathlib import Path
import numpy as np

WORK = Path(__file__).resolve().parent
sys.path.insert(0, str(WORK))
import sp_lib as B, sp_ops as O, sl_lib as SL, oc_solver as S, ogr_kernels as KN, dip_efield as DIP, tip_solver as TS

PKG_ROOT = WORK.parent
DIP_ANCHOR = PKG_ROOT / 'data' / 'anchors' / 'dipole-lane-S-h2-160-anchor.json'

def pk(z):
    z = np.asarray(z)
    return np.stack((z.real, z.imag), -1).tolist()

def build_custom_mesh(c, x_right_mm):
    P = SL.arm(c)
    xr = np.asarray(x_right_mm, float) * 1e-3
    zr = np.interp(xr, P[:, 0], P[:, 1])
    R = np.column_stack((xr, zr))
    Lf = R[::-1] * np.array([-1.0, 1.0])
    nodes = np.vstack((Lf[:-1], R))
    d = np.diff(nodes, axis=0)
    Ls = np.hypot(d[:, 0], d[:, 1])
    s = np.concatenate(([0.0], np.cumsum(Ls)))
    s = s - s[int(np.argmin(np.abs(nodes[:, 0])))]
    m = dict(nodes=nodes, L=Ls, t=d / Ls[:, None], r0=nodes[:-1], rad=np.full(len(Ls), c['a_mm'] * 1e-3), nrad=len(Ls))
    return m, s

def station_I_full(c, s, I_full, st_mm):
    P = SL.arm(c)
    sl = np.concatenate(([0.0], np.cumsum(np.hypot(*np.diff(P, axis=0).T))))
    sx = np.interp(np.asarray(st_mm, float) * 1e-3, P[:, 0], sl)
    return np.interp(sx, s, I_full.real) + 1j * np.interp(sx, s, I_full.imag)

def run_card(card_path, out_path, extra=False, include_gram=False, include_480=False):
    t0 = time.time()
    c = json.loads(Path(card_path).read_bytes())
    tab = SL.tables(c)
    tab_d = TS.make_extended_table(c, zeta_min=0.0012)
    probes_mm = c['probes_mm']
    n_near = int(c.get('near_probe_count', 7))
    pts_m = np.asarray(probes_mm, float) * 1e-3

    # Valid off-tip distance ladder (x >= 103.5 mm so 2x2 mm patch stays strictly > 1.05*b + delta from wire end!)
    zt = float(SL.arm(c)[-1, 1] * 1e3)
    off_xs = [103.5, 105.0, 107.5, 110.0, 115.0]
    off_probes = [[x, 0.0, zt] for x in off_xs]
    off_pts_m = np.asarray(off_probes, float) * 1e-3

    st_std = c['stations_mm']
    st_tip = [85.0, 90.0, 95.0, 97.0, 99.0]

    runs = {}
    saved_int = {}
    for N in (80, 160, 320):
        t1 = time.time()
        m, s = SL.build(c, N)
        bun = TS.assemble_cap(c, m, s, tab, tab_d, gram=False)
        sol = TS.solve_cap(c, s, bun)
        I_int, met_int = sol['I_int'], sol['met_int']
        I_full, met_cap = sol['I_full'], sol['met_cap']
        saved_int[N] = (m, s, I_int, bun, I_full)

        # Verify bit-exact field-only port/current identity (ON vs OFF on unchanged Z_int)
        I_check, Y_check = B.solve(bun['Z_int'], B.hat_feed(s, c['gap_mm'] * 1e-3))
        port_id_field_only = dict(
            I_rel=float(np.linalg.norm(I_int - I_check) / np.linalg.norm(I_check)),
            Y_rel=float(abs(complex(*met_int['Y_S']) - Y_check) / abs(Y_check)),
        )

        # Global charge conservation for both S_mid and S_mid_cap
        If_int = np.concatenate(([0.0j], I_int, [0.0j]))
        q_int = -((If_int[1:] - If_int[:-1]) / m['L']) / (1j * tab.w)
        q_cons_int = float(abs((q_int * m['L']).sum()) / (np.abs(q_int) * m['L']).sum())

        q_cap_w = -((I_full[1:] - I_full[:-1]) / m['L']) / (1j * tab.w)
        Q_L = -I_full[0] / (1j * tab.w); Q_R = +I_full[-1] / (1j * tab.w)
        q_cons_cap = float(abs((q_cap_w * m['L']).sum() + Q_L + Q_R) / ((np.abs(q_cap_w) * m['L']).sum() + abs(Q_L) + abs(Q_R)))

        # Evaluate ALL 4 models on p0..p9 (point & patch) and off-tip ladder (point & patch)
        # 1. Baseline S_mid + oc_solver.efield
        Eb_pt = DIP.efield_dipole(c, m, s, I_int, tab, pts_m, mode='baseline')
        Eb_pa = DIP.efield_patch(c, m, s, I_int, tab_d, probes_mm, n_near=n_near, mode='baseline')
        # 2. Dipole-lane S_mid + dipole_k (historical D11 anchor)
        Edk_pt = DIP.efield_dipole(c, m, s, I_int, tab, pts_m, mode='dipole_k')
        Edk_pa = DIP.efield_patch(c, m, s, I_int, tab_d, probes_mm, n_near=n_near, mode='dipole_k')
        Edk_off_pa = DIP.efield_patch(c, m, s, I_int, tab_d, off_probes, n_near=len(off_probes), mode='dipole_k')
        # 3. FIELD-ONLY: unchanged S_mid + dipole_k + coaxial cylindrical-shell ring
        Efo_pt = TS.efield_field_only(c, m, s, I_int, tab, pts_m, use_ring=True, mode='dipole_k')
        Efo_pa = TS.efield_field_only_patch(c, m, s, I_int, tab_d, probes_mm, n_near=n_near, use_ring=True, mode='dipole_k')
        Efo_off_pa = TS.efield_field_only_patch(c, m, s, I_int, tab_d, off_probes, n_near=len(off_probes), use_ring=True, mode='dipole_k')
        # 4. SEPARATED CURRENT-SOLVER CLOSURE: S_mid_cap + dipole_k + coax_ring + flat PEC disks
        Ecp_pt = TS.efield_cap(c, m, s, I_full, bun, tab_d, pts_m, use_ring=True, mode='dipole_k')
        Ecp_pa = TS.efield_cap_patch(c, m, s, I_full, bun, tab_d, probes_mm, n_near=n_near, use_ring=True, mode='dipole_k')
        Ecp_off_pt = TS.efield_cap(c, m, s, I_full, bun, tab_d, off_pts_m, use_ring=True, mode='dipole_k')
        Ecp_off_pa = TS.efield_cap_patch(c, m, s, I_full, bun, tab_d, off_probes, n_near=len(off_probes), use_ring=True, mode='dipole_k')

        # Conserved cumulative tip charge Q(x > x0) = I(x0)/(j w)
        Q_int_tip = SL.station_currents(c, m, s, I_int, st_tip) / (1j * tab.w)
        Q_cap_tip = station_I_full(c, s, I_full, st_tip) / (1j * tab.w)

        rec = dict(
            N=N,
            S_mid=dict(
                Y_S=met_int['Y_S'], A6=met_int['A6'], asymmetry=met_int['asymmetry'],
                stations_A_per_V=pk(SL.station_currents(c, m, s, I_int, st_std)),
                Q_tip_pC={str(x): [float(q.real * 1e12), float(q.imag * 1e12)] for x, q in zip(st_tip, Q_int_tip)},
                charge_conservation=q_cons_int,
                port_identity_field_only=port_id_field_only,
                baseline=dict(E_point=pk(Eb_pt), E_patch=pk(Eb_pa)),
                dipole_k=dict(E_point=pk(Edk_pt), E_patch=pk(Edk_pa), E_off_patch=pk(Edk_off_pa)),
                field_only_ring=dict(E_point=pk(Efo_pt), E_patch=pk(Efo_pa), E_off_patch=pk(Efo_off_pa)),
            ),
            S_mid_cap=dict(
                Y_S=met_cap['Y_S'], A6=met_cap['A6'], asymmetry=met_cap['asymmetry'],
                power_identity_rel=met_cap['power_identity_rel'],
                stations_A_per_V=pk(station_I_full(c, s, I_full, st_std)),
                Q_cap_L_pC=[float(Q_L.real * 1e12), float(Q_L.imag * 1e12)],
                Q_cap_R_pC=[float(Q_R.real * 1e12), float(Q_R.imag * 1e12)],
                Q_tip_pC={str(x): [float(q.real * 1e12), float(q.imag * 1e12)] for x, q in zip(st_tip, Q_cap_tip)},
                charge_conservation=q_cons_cap,
                cap_ring=dict(E_point=pk(Ecp_pt), E_patch=pk(Ecp_pa), E_off_point=pk(Ecp_off_pt), E_off_patch=pk(Ecp_off_pa)),
            ),
            elapsed_s=round(time.time() - t1, 2),
        )

        # Isolated S_gram_zavg_cap control at N=320 (strictly separate table!)
        if include_gram and N == 320:
            bun_g = TS.assemble_cap(c, m, s, tab, tab_d, gram=True)
            sol_g = TS.solve_cap(c, s, bun_g)
            Eg_pa = TS.efield_cap_patch(c, m, s, sol_g['I_full'], bun_g, tab_d, probes_mm, n_near=n_near, use_ring=True, mode='dipole_k')
            Eg_pt = TS.efield_cap(c, m, s, sol_g['I_full'], bun_g, tab_d, pts_m, use_ring=True, mode='dipole_k')
            rec['S_gram_zavg_cap_control'] = dict(
                Y_S=sol_g['met_cap']['Y_S'], A6=sol_g['met_cap']['A6'], asymmetry=sol_g['met_cap']['asymmetry'],
                E_point=pk(Eg_pt), E_patch=pk(Eg_pa),
            )

        # Extra primary diagnostics at N=320: planted faults, nphi convergence, reprojection, equal-budget refinement!
        if extra and N == 320:
            p6_only = [probes_mm[6]]
            faults = {}
            for fn in ('disable_ring', 'disable_cap_field', 'flip_cap_sign', 'flip_dipole_sign', 'flip_image_sign'):
                Ef_pa = TS.efield_cap_patch(c, m, s, I_full, bun, tab_d, probes_mm, n_near=n_near, use_ring=True, mode='dipole_k', fault=fn)
                faults[fn] = dict(E_patch=pk(Ef_pa))
            rec['planted_faults'] = faults

            # Azimuthal ring convergence nphi=8 -> 16 on p0..p9
            E_n16 = TS.efield_cap_patch(c, m, s, I_full, bun, tab_d, probes_mm, n_near=n_near, use_ring=True, nphi=16, mode='dipole_k')
            rec['nphi_8_vs_16_rel'] = float(np.linalg.norm(E_n16 - Ecp_pa) / np.linalg.norm(E_n16))

            # Causal isolation on exact S_mid: fixed-current reprojection (I_160 -> N=320) & equal-budget refinement!
            m160, s160, I160, _, _ = saved_int[160]
            If160 = np.concatenate(([0.0j], I160, [0.0j]))
            I_proj = np.interp(s[1:-1], s160, If160.real) + 1j * np.interp(s[1:-1], s160, If160.imag)
            E160_p6 = DIP.efield_patch(c, m160, s160, I160, tab_d, p6_only, n_near=1, mode='dipole_k')[0]
            Epr_p6 = DIP.efield_patch(c, m, s, I_proj, tab_d, p6_only, n_near=1, mode='dipole_k')[0]
            # Equal-budget refinement (192 panels / 191 unknowns each)
            x_tip = np.concatenate((np.linspace(0, 20, 17)[:-1], np.linspace(20, 70, 41)[:-1],
                                    np.linspace(70, 80, 9)[:-1], np.linspace(80, 100, 33)))
            x_mis = np.concatenate((np.linspace(0, 20, 33)[:-1], np.linspace(20, 70, 41)[:-1],
                                    np.linspace(70, 100, 25)))
            eb_res = {}
            for rnm, xr in (('tip_focused_80_100', x_tip), ('misplaced_0_20', x_mis)):
                mc, sc = build_custom_mesh(c, xr)
                Ac = SL.operators(c, mc, sc, tab, controls=False)
                Ic, _ = B.solve(Ac['Z0'] + Ac['ZS'], B.hat_feed(sc, c['gap_mm'] * 1e-3))
                Ec6 = DIP.efield_patch(c, mc, sc, Ic, tab_d, p6_only, n_near=1, mode='dipole_k')[0]
                eb_res[rnm] = dict(
                    panels=int(len(mc['L'])), unknowns=int(len(Ic)),
                    shift_vs_N160=float(np.linalg.norm(Ec6 - E160_p6) / np.linalg.norm(E160_p6)),
                    shift_vs_N320=float(np.linalg.norm(Ec6 - Edk_pa[6]) / np.linalg.norm(Edk_pa[6])),
                )
            rec['causal_isolation'] = dict(
                reproj_I160_on_320_vs_N160=float(np.linalg.norm(Epr_p6 - E160_p6) / np.linalg.norm(E160_p6)),
                reproj_I160_on_320_vs_solved_320=float(np.linalg.norm(Epr_p6 - Edk_pa[6]) / np.linalg.norm(Edk_pa[6])),
                equal_budget=eb_res,
            )

        runs[str(N)] = rec

    # Consecutive fine refinement N = 480 (p6 + off-tip ladder on S_mid & S_mid_cap for consecutive convergence check!)
    if include_480:
        t4 = time.time()
        m4, s4 = SL.build(c, 480)
        bun4 = TS.assemble_cap(c, m4, s4, tab, tab_d, gram=False)
        sol4 = TS.solve_cap(c, s4, bun4)
        p6_only = [probes_mm[6]]
        Edk4_pa = DIP.efield_patch(c, m4, s4, sol4['I_int'], tab_d, p6_only, n_near=1, mode='dipole_k')[0]
        Edk4_pt = DIP.efield_dipole(c, m4, s4, sol4['I_int'], tab, pts_m[6:7], mode='dipole_k')[0]
        Efo4_pa = TS.efield_field_only_patch(c, m4, s4, sol4['I_int'], tab_d, p6_only, n_near=1, use_ring=True, mode='dipole_k')[0]
        Ecp4_pa = TS.efield_cap_patch(c, m4, s4, sol4['I_full'], bun4, tab_d, p6_only, n_near=1, use_ring=True, mode='dipole_k')[0]
        Ecp4_pt = TS.efield_cap(c, m4, s4, sol4['I_full'], bun4, tab_d, pts_m[6:7], use_ring=True, mode='dipole_k')[0]
        Q_R4 = +sol4['I_full'][-1] / (1j * tab.w)
        runs['480'] = dict(
            N=480,
            S_mid=dict(Y_S=sol4['met_int']['Y_S'], A6=sol4['met_int']['A6'],
                       p6_dipole_k_patch=pk(Edk4_pa), p6_dipole_k_point=pk(Edk4_pt),
                       p6_field_only_ring_patch=pk(Efo4_pa)),
            S_mid_cap=dict(Y_S=sol4['met_cap']['Y_S'], A6=sol4['met_cap']['A6'],
                           Q_cap_R_pC=[float(Q_R4.real * 1e12), float(Q_R4.imag * 1e12)],
                           p6_cap_ring_patch=pk(Ecp4_pa), p6_cap_ring_point=pk(Ecp4_pt)),
            elapsed_s=round(time.time() - t4, 2),
        )

    res = dict(
        case=c['case'], card=c, off_tip_xs_mm=off_xs, off_tip_probes_mm=off_probes,
        runs=runs,
        elapsed_seconds=round(time.time() - t0, 2),
        peak_rss_GiB=round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024 ** 2, 4),
    )
    out = Path(out_path); out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(res, indent=1) + '\n')
    print(json.dumps(dict(
        case=c['case'], elapsed_s=res['elapsed_seconds'], rss_GiB=res['peak_rss_GiB'],
        Y320_mid_uS=[round(runs['320']['S_mid']['Y_S'][0] * 1e6, 5), round(runs['320']['S_mid']['Y_S'][1] * 1e6, 5)],
        Y320_cap_uS=[round(runs['320']['S_mid_cap']['Y_S'][0] * 1e6, 5), round(runs['320']['S_mid_cap']['Y_S'][1] * 1e6, 5)],
        Q_cap_R_pC=runs['320']['S_mid_cap']['Q_cap_R_pC'],
    ), indent=1), flush=True)

def run_unit(out_path):
    t0 = time.time()
    cards_dir = PKG_ROOT / 'cards'
    c_s = json.loads((cards_dir / 'S-h2.json').read_bytes())
    c_u = json.loads((cards_dir / 'LV-low-h2.json').read_bytes())
    tab_s = SL.tables(c_s); tab_sd = TS.make_extended_table(c_s)
    tab_u = SL.tables(c_u); tab_ud = TS.make_extended_table(c_u)

    checks = {}

    # 1. Exact add-back: Z_int === sl_lib.operators (Z0+ZS); field_only(use_ring=False) === dip_efield; cap_off === dip_efield;
    #    and exact reproduction of dipole-lane cand-S-h2.json (N=320)
    m80, s80 = SL.build(c_s, 80)
    A80 = SL.operators(c_s, m80, s80, tab_s, controls=False)
    Z_sl = A80['Z0'] + A80['ZS']
    bun80 = TS.assemble_cap(c_s, m80, s80, tab_s, tab_sd, gram=False)
    checks['addback_Z_int_vs_sl_lib_rel'] = float(np.linalg.norm(bun80['Z_int'] - Z_sl) / np.linalg.norm(Z_sl))

    sol80 = TS.solve_cap(c_s, s80, bun80)
    pts_s = np.asarray(c_s['probes_mm'], float) * 1e-3
    E_dip_pt = DIP.efield_dipole(c_s, m80, s80, sol80['I_int'], tab_s, pts_s, mode='dipole_k')
    E_fo_off = TS.efield_field_only(c_s, m80, s80, sol80['I_int'], tab_s, pts_s, use_ring=False, mode='dipole_k')
    E_fo_dis = TS.efield_field_only(c_s, m80, s80, sol80['I_int'], tab_s, pts_s, use_ring=True, mode='dipole_k', fault='disable_ring')
    I_zero_ends = np.concatenate(([0.0j], sol80['I_int'], [0.0j]))
    E_cap_off = TS.efield_cap(c_s, m80, s80, I_zero_ends, bun80, tab_s, pts_s, use_ring=False, mode='dipole_k')
    checks['addback_field_only_off_rel'] = float(np.linalg.norm(E_fo_off - E_dip_pt) / np.linalg.norm(E_dip_pt))
    checks['addback_field_only_fault_rel'] = float(np.linalg.norm(E_fo_dis - E_dip_pt) / np.linalg.norm(E_dip_pt))
    checks['addback_cap_zero_ends_rel'] = float(np.linalg.norm(E_cap_off - E_dip_pt) / np.linalg.norm(E_dip_pt))

    # Reproduction against archived dipole-lane cand-S-h2.json (N=160 point & patch with exact matching table)
    dip_anchor = json.loads(DIP_ANCHOR.read_bytes())
    tab_sp2 = TS.make_extended_table(c_s, zeta_min=0.002)
    m160, s160 = SL.build(c_s, 160)
    A160 = SL.operators(c_s, m160, s160, tab_s, controls=False)
    I160, Y160 = B.solve(A160['Z0'] + A160['ZS'], B.hat_feed(s160, c_s['gap_mm'] * 1e-3))
    E160_pa = DIP.efield_patch(c_s, m160, s160, I160, tab_sp2, c_s['probes_mm'], n_near=7, mode='dipole_k')
    Ep160 = np.array([[complex(*v) for v in e] for e in dip_anchor['E_patch_V_per_m_per_V']])
    checks['addback_dipole_lane_160_rel'] = float(np.linalg.norm(E160_pa - Ep160) / np.linalg.norm(Ep160))

    # 2. Free-space & zero-contrast limits (eps_j = 1, soil_epsr = 1, soil_sigma = 0)
    c_fs = dict(c_u, jacket=False, jacket_epsr=1.0, jacket_tand=0.0, soil_epsr=1.0, soil_sigma=0.0)
    tab_fs = SL.tables(c_fs); tab_fsd = TS.make_extended_table(c_fs)
    mfs, sfs = SL.build(c_fs, 80)
    bun_fs = TS.assemble_cap(c_fs, mfs, sfs, tab_fs, tab_fsd, gram=False)
    sol_fs = TS.solve_cap(c_fs, sfs, bun_fs)
    # In zero-contrast free space: dipole === 0, left/right cap charges equal & opposite (odd symmetry!), passive A6 <= 1e-5, Z_cap symmetric!
    Q_fs_L = -sol_fs['I_full'][0] / (1j * tab_fs.w); Q_fs_R = +sol_fs['I_full'][-1] / (1j * tab_fs.w)
    pts_fs = np.array([[0.05, 0.0, 0.006975], [0.105, 0.0, 0.001975]])
    E_fs_base = DIP.efield_dipole(c_fs, mfs, sfs, sol_fs['I_int'], tab_fs, pts_fs, mode='baseline')
    E_fs_dk = DIP.efield_dipole(c_fs, mfs, sfs, sol_fs['I_int'], tab_fs, pts_fs, mode='dipole_k')
    # Tiny-radius limit (a -> 1e-5 m): ring delta must vanish as O(a^2 / dx^2) -> < 1e-4!
    c_thin = dict(c_fs, a_mm=0.01, b_mm=0.02)
    dE_thin = TS._analytic_ring_delta_E(c_thin, mfs, -((np.concatenate(([0j], sol_fs['I_int'], [0j]))[1:] - np.concatenate(([0j], sol_fs['I_int'], [0j]))[:-1]) / mfs['L']) / (1j * tab_fs.w), tab_fs, pts_fs)
    checks['zero_contrast_dipole_rel'] = float(np.linalg.norm(E_fs_dk - E_fs_base) / np.linalg.norm(E_fs_base))
    checks['free_space_cap_odd_sym_rel'] = float(abs(Q_fs_L + Q_fs_R) / abs(Q_fs_R))
    checks['free_space_cap_A6'] = float(sol_fs['met_cap']['A6'])
    checks['free_space_cap_asymmetry'] = float(sol_fs['met_cap']['asymmetry'])
    checks['thin_radius_ring_limit_rel'] = float(np.linalg.norm(dE_thin) / np.linalg.norm(E_fs_base))

    # 3. Source orientation reversal (reverse=True) & transpose reciprocity on ASYMMETRIC sloped wire!
    c_th = dict(c_u, axis_pts_mm=[[0, 5.0], [30, 5.0], [60, 2.5], [100, 2.5]])
    left_th = [[0, 5.0], [100, 5.0]]
    ma, sa = SL.build(c_th, 80, left=left_th)
    mb, sb = SL.build(c_th, 80, left=left_th, reverse=True)
    ba = TS.assemble_cap(c_th, ma, sa, tab_u, tab_ud, gram=False)
    bb_ = TS.assemble_cap(c_th, mb, sb, tab_u, tab_ud, gram=False)
    sa_s = TS.solve_cap(c_th, sa, ba)
    sb_s = TS.solve_cap(c_th, sb, bb_)
    pts_th = np.array([[0.045, 0.0, 0.0085], [-0.045, 0.005, 0.005], [0.105, 0.0, 0.0025], [-0.105, 0.0, 0.005]])
    # Field-only reversal (flip feed sign on reversed polyline so both drive +1 V in physical +x!)
    Ea_fo = TS.efield_field_only(c_th, ma, sa, sa_s['I_int'], tab_ud, pts_th, use_ring=True, mode='dipole_k')
    Eb_fo = TS.efield_field_only(c_th, mb, sb, -sb_s['I_int'], tab_ud, pts_th, use_ring=True, mode='dipole_k')
    # Cap-solver reversal (point & patch, plus Y and Q_cap!)
    Ea_cp = TS.efield_cap(c_th, ma, sa, sa_s['I_full'], ba, tab_ud, pts_th, use_ring=True, mode='dipole_k')
    Eb_cp = TS.efield_cap(c_th, mb, sb, -sb_s['I_full'], bb_, tab_ud, pts_th, use_ring=True, mode='dipole_k')
    Ea_cp_pa = TS.efield_cap_patch(c_th, ma, sa, sa_s['I_full'], ba, tab_ud, (pts_th * 1e3).tolist(), n_near=4, use_ring=True, mode='dipole_k')
    Eb_cp_pa = TS.efield_cap_patch(c_th, mb, sb, -sb_s['I_full'], bb_, tab_ud, (pts_th * 1e3).tolist(), n_near=4, use_ring=True, mode='dipole_k')
    checks['asym_cap_reciprocity'] = float(sa_s['met_cap']['asymmetry'])
    checks['orient_rev_Y_cap_rel'] = float(abs(complex(*sa_s['met_cap']['Y_S']) - complex(*sb_s['met_cap']['Y_S'])) / abs(complex(*sa_s['met_cap']['Y_S'])))
    checks['orient_rev_field_only_rel'] = float(np.linalg.norm(Ea_fo - Eb_fo) / np.linalg.norm(Ea_fo))
    checks['orient_rev_cap_point_rel'] = float(np.linalg.norm(Ea_cp - Eb_cp) / np.linalg.norm(Ea_cp))
    checks['orient_rev_cap_patch_rel'] = float(np.linalg.norm(Ea_cp_pa - Eb_cp_pa) / np.linalg.norm(Ea_cp_pa))

    # 4. 2-D Gauss zero-monopole-change of coaxial ring abreast of a long uniform wire (h = 10 mm, r = 5 mm circle)
    c_gauss = dict(c_u, L_mm=1600.0, axis_pts_mm=[[0.0, 10.0], [800.0, 10.0]])
    tab_g = SL.tables(c_gauss)
    mg, sg = SL.build(c_gauss, 320)
    sn = sg[1:-1]; q0 = 1e-10
    I_syn = np.where(np.abs(sn) <= 0.6, -1j * tab_g.w * q0 * sn,
                     -1j * tab_g.w * q0 * np.sign(sn) * 0.6 * (0.8 - np.abs(sn)) / 0.2)
    ng = 36; ang = (np.arange(ng) + 0.5) * 2.0 * np.pi / ng
    rc = 5.0e-3; hg = 10.0e-3
    pts_c = np.column_stack((np.zeros(ng), rc * np.cos(ang), hg + rc * np.sin(ang)))
    rhat = np.column_stack((np.zeros(ng), np.cos(ang), np.sin(ang)))
    Ec_base = DIP.efield_dipole(c_gauss, mg, sg, I_syn, tab_g, pts_c, mode='baseline')
    Ec_dip = DIP.efield_dipole(c_gauss, mg, sg, I_syn, tab_g, pts_c, mode='dipole_k')
    Ec_ring = TS.efield_field_only(c_gauss, mg, sg, I_syn, tab_g, pts_c, use_ring=True, mode='dipole_k')
    checks['gauss_zero_mono_dipole_rel'] = float(abs(((Ec_dip - Ec_base) * rhat).sum()) / abs((Ec_base * rhat).sum()))
    checks['gauss_zero_mono_ring_rel'] = float(abs(((Ec_ring - Ec_dip) * rhat).sum()) / abs((Ec_base * rhat).sum()))
    checks['uniform_abreast_ring_diff_rel'] = float(np.linalg.norm(Ec_ring - Ec_dip) / np.linalg.norm(Ec_dip))

    # 5. Outside-validity refusals (6 cases; x=0.085 m is on the low tail of S-h2 where axis z=1.975 mm)
    refusals = {}
    for rname, pt_r in [
        ('below_soil_z_neg', [[0.085, 0.0, -0.002]]),
        ('at_soil_z_0', [[0.085, 0.0, 0.0]]),
        ('inside_core', [[0.085, 0.0, 0.001975]]),
        ('inside_jacket', [[0.085, 0.0012, 0.001975]]),
    ]:
        try:
            TS.efield_cap(c_s, m80, s80, sol80['I_full'], bun80, tab_sd, pt_r, mode='dipole_k')
            refusals[rname] = False
        except TS.ValidityRefusal:
            refusals[rname] = True
    c_contact = dict(c_u, axis_pts_mm=[[0.0, 1.575], [100.0, 1.575]])
    mc_c, sc_c = SL.build(c_contact, 40)
    try:
        TS.efield_field_only(c_contact, mc_c, sc_c, np.zeros(len(sc_c) - 2, complex), tab_u, [[0.05, 0.0, 0.01]])
        refusals['zero_gap_contact'] = False
    except TS.ValidityRefusal:
        refusals['zero_gap_contact'] = True
    try:
        # Patch at x=102.5 mm has inner Gauss node 1.67 mm from tip < 1.90 mm!
        TS.efield_cap_patch(c_s, m80, s80, sol80['I_full'], bun80, tab_sd, [[102.5, 0.0, 1.975]], n_near=1)
        refusals['patch_too_close_to_tip'] = False
    except TS.ValidityRefusal:
        refusals['patch_too_close_to_tip'] = True
    checks['refusal_detail'] = refusals
    checks['refusals_fraction'] = float(sum(1 for v in refusals.values() if v) / len(refusals))

    # 6. Historical D7 reproduction (0.711427) + SEPARATE PROSPECTIVE WET-SOIL D7 CONTROL!
    tab_far = KN.Tables(c_u['frequency_Hz'], c_u['soil_epsr'], c_u['soil_sigma'], rho_max=0.45, zeta_min=0.002, zeta_max=1.8)
    mlv, slv = SL.build(c_u, 160)
    Alv = SL.operators(c_u, mlv, slv, tab_u, controls=False)
    Ilv, _ = B.solve(Alv['Z0'] + Alv['ZS'], B.hat_feed(slv, c_u['gap_mm'] * 1e-3))

    zs_wet = np.array([7.0, 15.0, 30.0, 100.0, 800.0]) * 1e-3
    pts_wet = np.column_stack((np.full(len(zs_wet), 0.05), np.zeros(len(zs_wet)), zs_wet))
    Ew_b = DIP.efield_dipole(c_u, mlv, slv, Ilv, tab_far, pts_wet, mode='baseline')
    Ew_d = DIP.efield_dipole(c_u, mlv, slv, Ilv, tab_far, pts_wet, mode='dipole_k') - Ew_b
    Ew_bad_img = DIP.efield_dipole(c_u, mlv, slv, Ilv, tab_far, pts_wet, mode='dipole_k', fault='flip_image_sign') - Ew_b

    r_wet = (np.linalg.norm(Ew_d, axis=1) / np.linalg.norm(Ew_b, axis=1)).tolist()
    d_over_h = float(abs(DIP.dip_sym_at(c_u, tab_u, 0.4e-3).d1_0) / 1.975e-3)
    # Historical D7 (100mm / 7mm) — preserved unaltered!
    checks['hist_D7_wet_100_over_7'] = float(r_wet[3] / r_wet[0])
    # Prospective D7_wet_soil 4-part control:
    # (a) Intermediate height-shift asymptote at z=15..30 mm vs exact |d_perp|/h = 0.2015
    checks['D7p_wet_asymptote_rel_err'] = float(max(abs(r_wet[1] - d_over_h), abs(r_wet[2] - d_over_h)) / d_over_h)
    # (b) Absolute dipole field decay |E_dip(100 mm)| / |E_dip(7 mm)| (pure dipole decays strongly!)
    checks['D7p_abs_decay_100_over_7'] = float(np.linalg.norm(Ew_d[3]) / np.linalg.norm(Ew_d[0]))
    # (c) Far-beyond-crossover (z=800 mm >> z_* ~ 110 mm) relative decay vs z=7 mm
    checks['D7p_wet_far_800_over_7'] = float(r_wet[4] / r_wet[0])
    # (d) Planted image-sign fault breaks wet-soil dipole amplitude at z=30 mm by >= 50%!
    checks['D7p_image_sign_fault_shift'] = float(np.linalg.norm(Ew_bad_img[2] - Ew_d[2]) / np.linalg.norm(Ew_d[2]))

    # (e) Weak-soil / near-free-space limit (eps_r=1.2, sigma=0 => |1-K|=0.909, z_*=4.3 mm): classic 1/z decay by 100 mm!
    c_wk = dict(c_u, soil_epsr=1.2, soil_sigma=0.0)
    tab_wk = KN.Tables(c_wk['frequency_Hz'], 1.2, 0.0, rho_max=0.45, zeta_min=0.002, zeta_max=0.4)
    Awk = SL.operators(c_wk, mlv, slv, tab_wk, controls=False)
    Iwk, _ = B.solve(Awk['Z0'] + Awk['ZS'], B.hat_feed(slv, c_wk['gap_mm'] * 1e-3))
    pts_wk = np.array([[0.05, 0.0, 0.007], [0.05, 0.0, 0.100]])
    Ewk_b = DIP.efield_dipole(c_wk, mlv, slv, Iwk, tab_wk, pts_wk, mode='baseline')
    Ewk_d = DIP.efield_dipole(c_wk, mlv, slv, Iwk, tab_wk, pts_wk, mode='dipole_k') - Ewk_b
    r_wk = np.linalg.norm(Ewk_d, axis=1) / np.linalg.norm(Ewk_b, axis=1)
    checks['D7p_weak_soil_100_over_7'] = float(r_wk[1] / r_wk[0])
    checks['D7p_detail'] = dict(d_perp_over_h=d_over_h, abs_1_minus_K=float(abs(1.0 - tab_u.K)),
                                zs_mm=[7, 15, 30, 100, 800], wet_ratios=r_wet)

    checks['elapsed_seconds'] = round(time.time() - t0, 2)
    checks['peak_rss_GiB'] = round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024 ** 2, 4)
    out = Path(out_path); out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(checks, indent=1) + '\n')
    print(json.dumps({k: v for k, v in checks.items() if not isinstance(v, (dict, list))}, indent=1), flush=True)

def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest='cmd', required=True)
    p_c = sub.add_parser('card')
    p_c.add_argument('card'); p_c.add_argument('out')
    p_c.add_argument('--extra', action='store_true')
    p_c.add_argument('--gram', action='store_true')
    p_c.add_argument('--n480', action='store_true')
    p_u = sub.add_parser('unit')
    p_u.add_argument('out')
    a = ap.parse_args()
    if a.cmd == 'card':
        run_card(a.card, a.out, extra=a.extra, include_gram=a.gram, include_480=a.n480)
    else:
        run_unit(a.out)

if __name__ == '__main__':
    main()
