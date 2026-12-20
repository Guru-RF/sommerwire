"""Tip-focused diagnostic readout wrapper around EXACT wb_fem4.py weak form, spaces, geometry, and PARDISO solve.
Leaves wb_fem4.py byte-identical; adds:
  1. Optional card mesh control h['tip_local'] restricting tet size around the wire tip [92, 110] mm and off-tip probes.
  2. Off-tip distance ladder probes (point & fixed 2x2 mm 4x4 Gauss patch) at x = 102.5, 103.5, 105.0 (p6), 107.5, 110.0, 115.0 mm.
  3. Conserved signed physical tip-charge observables:
       - De-embedded shell current I_shell(x0) and conserved free charge Q_free(x > x0) = I_shell(x0)/(j w)
         at physical stations x0 = 85, 88, 90, 92, 94, 95, 96, 97, 98, 98.5, 99.0, 99.4 mm (never sharp-edge peak density!).
       - Conserved first axial moment of free charge beyond x0 via integration by parts:
           Int_{x0}^{L/2} (x - x0) q(x) dx = (1/(j w)) Int_{x0}^{L/2} I_shell(x) dx  =>  exact tip centroid x_bar(x0)!
       - Direct air-side flat PEC end-cap flux and flat jacket end-face bound charge (verified across tip1 and tip2).
Usage: wb_fem4_tip.py CARD.json OUT.json
"""
import ctypes as C, gc, json, resource, sys, time
from pathlib import Path
import numpy as np
from scipy import sparse

WORK = Path(__file__).resolve().parent
sys.path.insert(0, str(WORK))
import wb_fem4 as WF

MU0 = WF.MU0; EPS0 = WF.EPS0; C0 = WF.C0

def pk(z):
    z = np.asarray(z)
    return np.stack((z.real, z.imag), -1).tolist()

def build_tip_mesh(ng, geo, c):
    h = c['h']
    from netgen.meshing import MeshingParameters
    mp = MeshingParameters(maxh=h['far'], grading=h.get('grading', 0.3), curvaturesafety=h.get('curvaturesafety', 2.0))
    n_near = c.get('near_probe_count', 7)
    for i, p in enumerate(c['probes_mm']):
        if i < n_near:
            mp.RestrictH(p[0], p[1], p[2], h['probe_near'])
        else:
            mp.RestrictH(p[0], p[1], p[2], h['probe_far'])
            if p[2] < 20.0:
                mp.RestrictH(p[0], p[1], 0.0, h['probe_far'])
                mp.RestrictH(p[0], p[1], 0.5 * p[2], h['probe_far'])
    far_r = 115.0
    for th in np.linspace(0.15, 1.45, 4):
        for ph in np.linspace(0.10, 1.47, 4):
            mp.RestrictH(far_r * np.sin(th) * np.cos(ph), far_r * np.sin(th) * np.sin(ph), far_r * np.cos(th), h['probe_far'] * 1.4)
    if 'tip_local' in h:
        ht = h['tip_local']
        zt = float(WF.axis_pts(c)[-1][1])
        Lh = c['L_mm'] / 2.0
        for xx in (92.0, 95.0, 97.5, 99.0, Lh, 100.8, 102.5, 103.5, 105.0, 107.5, 110.0):
            mp.RestrictH(xx, 0.0, zt, ht)
            if Lh - 1.0 <= xx <= 105.5:
                mp.RestrictH(xx, 1.0, zt, ht)
                mp.RestrictH(xx, 0.0, max(0.3, zt - 1.0), ht)
                mp.RestrictH(xx, 0.0, zt + 1.0, ht)
    mesh = ng.Mesh(geo.GenerateMesh(mp))
    mesh.Curve(3)
    return mesh

def compute_tip_observables(ng, mesh, E, c, w, mu, ej):
    H = ng.curl(E) * (-1.0 / (1j * w * mu))
    a, b = c['a_mm'], c['b_mm']
    Lh = c['L_mm'] / 2.0
    zt = float(WF.axis_pts(c)[-1][1])
    em = ej if c['jacket'] else 1.0
    def ev(cf, x, y, z): return np.array(cf(mesh(x, y, z))).ravel()

    # 1. Off-tip distance ladder (point + 2x2 mm 4x4 Gauss patch, strictly in air)
    off_xs = c.get('off_tip_xs_mm', [102.5, 103.5, 105.0, 107.5, 110.0, 115.0])
    gx4, gw4 = np.polynomial.legendre.leggauss(4)
    off_ladder = []
    for x0 in off_xs:
        p = [float(x0), 0.0, zt]
        ep = ev(E, *p) * 1e3
        mp_ = mesh(*p); el = mesh[ng.ElementId(ng.VOL, mp_.nr)]
        vs = np.array([mesh[v].point for v in el.vertices])
        htet = float(max(np.linalg.norm(vs[i] - vs[j]) for i in range(4) for j in range(i + 1, 4)))
        hw = 1.0
        acc = np.zeros(3, complex); wsum = 0.0
        for u1, w1 in zip(gx4, gw4):
            for u2, w2 in zip(gx4, gw4):
                acc += w1 * w2 * ev(E, x0 + hw * u1, 0.0, zt + hw * u2) * 1e3
                wsum += w1 * w2
        off_ladder.append(dict(
            x_mm=float(x0), dx_tip_mm=float(x0 - Lh), coord_mm=p, h_tet_mm=htet,
            E_point=pk(ep), E_patch=pk(acc / wsum),
        ))

    # 2. Conserved shell currents & cumulative free charge Q_free(x > x0) = I_shell(x0)/(j w) on tip stations
    def shell_at(x, ds=0.4):
        t_hat = np.array([1.0, 0.0, 0.0])
        e_y = np.array([0.0, 1.0, 0.0])
        e_n = np.array([0.0, 0.0, 1.0])
        center = np.array([x, 0.0, zt])
        n_phi = 32; ph = -np.pi / 2 + (np.arange(n_phi) + 0.5) * np.pi / n_phi
        r_in = a + 0.15 * (b - a); r_out = b - 0.15 * (b - a)
        gr, gwr = np.polynomial.legendre.leggauss(4)
        rs = 0.5 * (r_in + r_out) + 0.5 * (r_out - r_in) * gr; wrs = 0.5 * gwr
        gs, gws = np.polynomial.legendre.leggauss(3)
        ss = 0.5 * ds * gs; wss = 0.5 * gws
        gr_d, gwr_d = np.polynomial.legendre.leggauss(3)
        I_tot = 0j
        for s_off, ws_ in zip(ss, wss):
            c_s = center + s_off * t_hat
            for rl, wr_ in zip(rs, wrs):
                Ic = 0j
                for p_ in ph:
                    pt = c_s + rl * (np.cos(p_) * e_y + np.sin(p_) * e_n)
                    dl_hat = -np.sin(p_) * e_y + np.cos(p_) * e_n
                    Ic += np.dot(ev(H, *pt), dl_hat) * rl * np.pi / n_phi
                Dc = 0j
                for rq, wqd in zip(a + 0.5 * (gr_d + 1) * (rl - a), 0.5 * (rl - a) * gwr_d):
                    for p_ in ph:
                        pt = c_s + rq * (np.cos(p_) * e_y + np.sin(p_) * e_n)
                        Dc += np.dot(ev(E, *pt), t_hat) * rq * wqd * np.pi / n_phi
                I_tot += ws_ * wr_ * 2.0 * (Ic - 1j * w * EPS0 * 1e-3 * em * Dc)
        return I_tot

    tip_xs = [85.0, 88.0, 90.0, 92.0, 94.0, 95.0, 96.0, 97.0, 98.0, 98.5, 99.0, 99.4]
    Is_tip = [shell_at(x, ds=0.4 if x <= 99.0 else 0.2) for x in tip_xs]
    Qs_tip = [I_ / (1j * w) for I_ in Is_tip]

    # Exact integration-by-parts first axial moment & centroid on [x0, Lh]
    xs_full = np.array(tip_xs + [Lh], float) * 1e-3
    Is_full = np.array(Is_tip + [0.0j], complex)
    centroids_mm = {}
    for x0_mm in (85.0, 90.0, 95.0):
        idx = tip_xs.index(x0_mm)
        M1 = np.trapezoid(Is_full[idx:], xs_full[idx:]) / (1j * w)
        Q0 = Qs_tip[idx]
        xbar_mm = x0_mm + (M1 / Q0) * 1e3
        centroids_mm[str(x0_mm)] = dict(
            Q_pC=[float(Q0.real * 1e12), float(Q0.imag * 1e12)],
            M1_pC_mm=[float(M1.real * 1e15), float(M1.imag * 1e15)],
            xbar_mm=[float(xbar_mm.real), float(xbar_mm.imag)],
        )

    # 3. Direct air-side flat PEC cap & jacket annulus electric flux just outside/inside x = Lh
    def disk_Ex_int(x_plane, r0, r1, nr=12, nphi=32):
        gr, gwr = np.polynomial.legendre.leggauss(nr)
        rs = 0.5 * (r0 + r1) + 0.5 * (r1 - r0) * gr
        wrs = 0.5 * (r1 - r0) * gwr
        ph = -np.pi / 2 + (np.arange(nphi) + 0.5) * np.pi / nphi
        dph = np.pi / nphi
        acc = 0j
        for r, wr in zip(rs, wrs):
            for p_ in ph:
                pt = (x_plane, r * np.cos(p_), zt + r * np.sin(p_))
                acc += (ev(E, *pt)[0] * 1e3) * (r * 1e-3) * (wr * 1e-3) * dph
        return 2.0 * acc

    Q_cap_air_005 = EPS0 * disk_Ex_int(Lh + 0.05, 0.0, a)
    Q_cap_air_015 = EPS0 * disk_Ex_int(Lh + 0.15, 0.0, a)
    Q_ann_air_005 = EPS0 * disk_Ex_int(Lh + 0.05, a, b)
    if c['jacket']:
        Ex_in_ann = disk_Ex_int(Lh - 0.05, a + 0.03, b - 0.03)
        Q_jacket_bound_face = EPS0 * (ej - 1.0) * Ex_in_ann
        D_in_ann = EPS0 * ej * Ex_in_ann
    else:
        Q_jacket_bound_face = 0.0j
        D_in_ann = 0.0j

    return dict(
        off_tip_ladder=off_ladder,
        tip_stations_mm=tip_xs,
        tip_I_shell_A_per_V=pk(Is_tip),
        tip_Q_free_pC=pk(np.array(Qs_tip) * 1e12),
        tip_centroids=centroids_mm,
        end_face_flux_pC=dict(
            Q_pec_cap_air_0p05mm=[float(Q_cap_air_005.real * 1e12), float(Q_cap_air_005.imag * 1e12)],
            Q_pec_cap_air_0p15mm=[float(Q_cap_air_015.real * 1e12), float(Q_cap_air_015.imag * 1e12)],
            Q_annulus_air_0p05mm=[float(Q_ann_air_005.real * 1e12), float(Q_ann_air_005.imag * 1e12)],
            Q_jacket_bound_face_0p05mm=[float(Q_jacket_bound_face.real * 1e12), float(Q_jacket_bound_face.imag * 1e12)],
            D_jacket_in_0p05mm=[float(D_in_ann.real * 1e12), float(D_in_ann.imag * 1e12)],
        ),
    )

def main():
    c = json.loads(Path(sys.argv[1]).read_bytes()); out = Path(sys.argv[2])
    if out.exists(): raise SystemExit('refusing to overwrite ' + str(out))
    import ngsolve as ng
    from ngsolve import H1, grad, HCurl, BilinearForm, GridFunction, CoefficientFunction as CF, curl, dx, pml
    ng.SetNumThreads(1); t0 = time.time()
    geo = WF.geometry(c); mesh = build_tip_mesh(ng, geo, c); t1 = time.time()
    f = c['frequency_Hz']; w = 2 * np.pi * f; k0 = w / C0 * 1e-3; mu = MU0 * 1e-3
    es = c['soil_epsr'] - 1j * c['soil_sigma'] / (w * EPS0)
    if c.get('plant') == 'conjugate-soil': es = np.conj(es)
    if c.get('plant') == 'lossless': es = complex(es.real)
    ej = c.get('jacket_epsr', 1.0) * (1.0 - 1j * (0.0 if c.get('plant') == 'lossless' else c.get('jacket_tand', 0.0)))
    V = 1.0; g = c['gap_mm']
    mats = list(mesh.GetMaterials()); epsd = dict(air=1, pmlair=1, soil=es, pmlsoil=es, jacket=ej)
    eps = CF([epsd[m] for m in mats])
    if c['pml_mm'] > 0:
        mesh.SetPML(pml.Radial(rad=c['R_mm'], alpha=complex(*c['pml_alpha']), origin=(0, 0, 0)), 'pmlair|pmlsoil')
    ngr = bool(c.get('nograds', False))
    type1 = bool(c.get('type1', False))
    pord = 1 if ngr else (c['order'] if type1 else c['order'] + 1)
    fesE = HCurl(mesh, order=c['order'], type1=type1, nograds=ngr, complex=True, dirichlet='outer|symx|pec|gap')
    fesP = H1(mesh, order=pord, complex=True, dirichlet='outer|symx|pec|gap')
    fes = fesE * fesP; nE = fesE.ndof
    free = np.array([bool(x) for x in fes.FreeDofs()]); ix = np.where(free)[0]
    (u, pp), (v, q) = fes.TnT()
    A = BilinearForm(fes, symmetric=True)
    A += (curl(u) * curl(v) - k0 ** 2 * eps * u * v + eps * grad(pp) * v + eps * u * grad(q)) * dx
    A.Assemble(); t2 = time.time()
    X = GridFunction(fes); E = X.components[0]
    E.Set(CF((-V / g, 0, 0)), definedon=mesh.Boundaries('gap'), dual=False)
    r = X.vec.CreateVector(); r.data = -A.mat * X.vec
    rhs0 = np.array(r.FV().NumPy())[ix]
    ri, ci, vv = A.mat.COO()
    ri = np.asarray(ri, dtype=np.int32); ci = np.asarray(ci, dtype=np.int32); vv = np.asarray(vv, dtype=np.complex128)
    dE = ~free[:nE]; dE_idx = np.where(dE)[0]; mask_dE = np.isin(ri, dE_idx)
    M_dE = sparse.csr_matrix((vv[mask_dE], (ri[mask_dE], ci[mask_dE])), shape=(nE, fes.ndof))
    g2f = np.full(fes.ndof, -1, dtype=np.int32); g2f[ix] = np.arange(len(ix), dtype=np.int32)
    fr = g2f[ri]; fc = g2f[ci]; keep = (fr >= 0) & (fc >= 0) & (fc >= fr)
    W_triu = sparse.csr_matrix((vv[keep], (fr[keep], fc[keep])), shape=(len(ix), len(ix)))
    del ri, ci, vv, fr, fc, keep, A, r; gc.collect()
    try: C.CDLL('libc.so.6').malloc_trim(0)
    except Exception: pass

    xs, hist, nnzL = WF.pardiso_solve_triu(W_triu, rhs0, n_ref=4)
    del W_triu; gc.collect()
    try: C.CDLL('libc.so.6').malloc_trim(0)
    except Exception: pass
    t3 = time.time()

    e = X.vec.FV().NumPy(); e[ix] = xs
    rr_dE = M_dE @ e; eE = np.array(e[:nE])
    pnorm = float(np.linalg.norm(e[nE:]) / np.linalg.norm(eE))
    aq = complex(np.dot(eE[dE], rr_dE[dE]))
    Y = 4.0 * aq / (1j * w * mu * V ** 2)

    u0, v0 = fesE.TnT()
    A0 = BilinearForm(fesE, symmetric=True)
    A0 += (curl(u0) * curl(v0) - k0 ** 2 * eps * u0 * v0) * dx
    A0.Assemble()
    r0 = A0.mat.CreateVector(); r0.data = A0.mat * E.vec
    aq_full = complex(np.dot(eE, r0.FV().NumPy()))
    Y_full = 4.0 * aq_full / (1j * w * mu * V ** 2)
    del A0, r0; gc.collect()

    obs = WF.compute_observables(ng, mesh, E, c, w, mu, ej, es)
    tip_obs = compute_tip_observables(ng, mesh, E, c, w, mu, ej)
    Pport = 0.5 * (Y * abs(V) ** 2).real
    P = obs['P_dict']; Rf = obs['Rf']; Psoil_f = obs['Psoil_f']; flux = obs['flux']
    res = dict(
        card=c,
        convention='peak phasor exp(+jwt); V=1 V impressed over the gap in +x; Y = gap-averaged +x current / V; fields per volt',
        Y_S=[Y.real, Y.imag], Z_ohm=[(1.0 / Y).real, (1.0 / Y).imag], C_equiv_pF=float(Y.imag / w * 1e12),
        stations_mm=obs['stations_mm'],
        I_A_per_V=obs['I_A_per_V'],
        I_shell_A_per_V=obs['I_shell_A_per_V'],
        probes_mm=obs['probes_mm'],
        h_tet_mm=obs['h_tet_mm'],
        E_V_per_m_per_V=obs['E_V_per_m_per_V'],
        E_patch_V_per_m_per_V=obs['E_patch_V_per_m_per_V'],
        H_A_per_m_per_V=obs['H_A_per_m_per_V'],
        Ey_on_symy_rel_point=obs['Ey_on_symy_rel_point'],
        Ey_on_symy_rel_patch=obs['Ey_on_symy_rel_patch'],
        patch_meta=obs['patch_meta'],
        far_shell=obs['far_shell'],
        tip=tip_obs,
        power_W=dict(
            port=Pport, soil_inside_R=P.get('soil'), jacket=P.get('jacket'),
            remainder_not_resolved=Pport - sum(x for x in P.values()),
            flux_radius_mm=Rf, soil_inside_flux_radius=Psoil_f, outward_flux_at_flux_radius=flux,
            balance_with_flux=None if flux is None else Pport - Psoil_f - (P.get('jacket') or 0.0) - flux,
        ),
        elements=mesh.ne, vertices=mesh.nv, unknowns=fes.ndof, free_unknowns=int(len(ix)),
        unknowns_E=int(nE), unknowns_P=int(fesP.ndof),
        formulation=f'divergence-constrained mixed (E order={c["order"]} type1={type1}, p order={pord}); Y from Dirichlet rows',
        Y_full_form_S=[Y_full.real, Y_full.imag],
        multiplier_norm_over_E_norm=pnorm,
        refinement_residual_history=hist,
        Y_minus_gap_station_current_rel=float(abs(Y - obs['Is_orig'][0]) / abs(Y)),
        Y_minus_gap_shell_current_rel=float(abs(Y - obs['Is_shell'][0]) / abs(Y)),
        factor_nnz=int(nnzL),
        solver='oneMKL PARDISO complex-symmetric (sequential LP64, memory-trimmed triu)',
        materials=mats, boundaries=sorted(set(mesh.GetBoundaries())),
        seconds=dict(mesh=t1 - t0, assemble=t2 - t1, solve=t3 - t2, total=time.time() - t0),
        peak_rss_GiB=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024 ** 2,
    )
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(res, indent=1, allow_nan=False) + '\n')
    print(json.dumps(dict(
        case=c['case'], ne=mesh.ne, free=int(len(ix)),
        Y_uS=[round(Y.real * 1e6, 5), round(Y.imag * 1e6, 5)],
        R1=hist[-1], R2_shell=res['Y_minus_gap_shell_current_rel'], R10=pnorm,
        p6_pa=obs['E_patch_V_per_m_per_V'][6],
        Q85=tip_obs['tip_centroids']['85.0']['Q_pC'],
        Q95=tip_obs['tip_centroids']['95.0']['Q_pC'],
        xbar95=tip_obs['tip_centroids']['95.0']['xbar_mm'],
        end_face=tip_obs['end_face_flux_pC'],
        s=round(res['seconds']['total'], 1), GiB=round(res['peak_rss_GiB'], 2),
    ), indent=1), flush=True)

if __name__ == '__main__':
    main()
