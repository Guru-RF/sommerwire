"""SUCCESSOR 3-D open-domain full-wave finite-element witness (wb_fem4.py).
Preserves the exact weak form, spaces, materials, drive, PML, and divergence-constrained mixed (E, p) formulation
of wb_fem3.py (which remains byte-identical beside this file).
Changes relative to wb_fem3.py (all disclosed in METHOD.md and frozen in FREEZE.json):
  1. Memory-hygienic PARDISO extraction (eliminates duplicate full-COO/CSR/A0 copies during factorisation, calls
     malloc_trim(0), computes A0 cross-check after closing PARDISO) so full global 2nd-order HCurl(2)*H1(3) fits
     inside the 10 GiB cap without lowering order or removing gradient subspaces.
  2. Optional card mesh controls h['curvaturesafety'], h['probe_near'], h['probe_far'] via Netgen MeshingParameters
     RestrictH (omitted on legacy cards, which reproduce wb_fem3.py exactly).
  3. Fixes the wb_fem3.py variable-shadowing bug where the flux-loop local `st = sqrt(1-ct^2)` overwrote `stations_mm`.
  4. Evaluates on the EXACT SAME solved field:
     - Original raw point E and H probes (`E_V_per_m_per_V`, `H_A_per_m_per_V`), local tet size `h_tet_mm`, and explicit
       PMC symmetry leakage `Ey_on_symy_rel`.
     - Fixed small surface-patch E probes (`E_patch_V_per_m_per_V`): 2x2 mm (near) / 10x10 mm (far), 4x4 Gauss-Legendre,
       fixed normal (+y on y=0+, +z off-plane), strictly one-sided in air (y >= 0, z > 0).
     - Original single-radius vertical Ampere loop (`I_A_per_V`, unchanged).
     - Axis-orthogonal radial+axial shell-averaged de-embedded Ampere-Maxwell current (`I_shell_A_per_V`): fixed physical
       annulus r in [a + 0.15(b-a), b - 0.15(b-a)], axial slab ds = 1.0 mm along wire tangent, 3x4x32 quadrature, exact
       displacement subtraction.
     - Boundary-sensitive fixed air spherical-cap observable (`far_shell` at r = 115.0 mm, z >= 5.0 mm, 12x12 Gauss).
Usage: wb_fem4.py CARD.json OUT.json"""
import ctypes as C, gc, json, os, resource, sys, time
from pathlib import Path
import numpy as np
from scipy import sparse

MU0 = 4e-7 * np.pi; EPS0 = 8.8541878128e-12; C0 = 1.0 / np.sqrt(MU0 * EPS0)

def axis_pts(c):
    return [tuple(p) for p in c['axis_pts_mm']] if 'axis_pts_mm' in c else [(0.0, c['axis_z_mm']), (c['L_mm'] / 2, c['axis_z_mm'])]

def axis_z(c, x):
    P = np.array(axis_pts(c)); return float(np.interp(abs(x), P[:, 0], P[:, 1]))

def axis_tangent(c, x):
    P = np.array(axis_pts(c), float)
    for (x0, z0), (x1, z1) in zip(P[:-1], P[1:]):
        if x0 - 1e-9 <= x <= x1 + 1e-9:
            dx_, dz_ = x1 - x0, z1 - z0
            L = np.hypot(dx_, dz_)
            return np.array([dx_ / L, 0.0, dz_ / L]), float(z0 + (x - x0) * dz_ / dx_)
    return np.array([1.0, 0.0, 0.0]), float(P[-1, 1])

def axis_dist(c, x, y, z):
    P = np.array(axis_pts(c)); d = 1e9
    for (x0, z0), (x1, z1) in zip(P[:-1], P[1:]):
        v = np.array([x1 - x0, z1 - z0]); t = np.clip(((x - x0) * v[0] + (z - z0) * v[1]) / (v @ v), 0, 1)
        d = min(d, np.sqrt((x - x0 - t * v[0]) ** 2 + (z - z0 - t * v[1]) ** 2 + y * y))
    return d

def geometry(c):
    from netgen.occ import Pnt, Dir, Cylinder, Sphere, Box, Glue, OCCGeometry
    a, b, Lh, g, R, T = c['a_mm'], c['b_mm'], c['L_mm'] / 2, c['gap_mm'], c['R_mm'], c['pml_mm']
    Rp = R + T; coated = c['jacket']; h = c['h']; P = axis_pts(c)
    assert P[0][0] == 0 and abs(P[-1][0] - Lh) < 1e-12 and P[1][0] > g / 2 + 1e-9 and P[0][1] == P[1][1] and P[-1][1] == P[-2][1], 'feed piece and end piece must be level'
    def tube(r, x_from):
        parts = []
        for k, ((x0, z0), (x1, z1)) in enumerate(zip(P[:-1], P[1:])):
            if k == 0: x0 = x_from
            l = float(np.hypot(x1 - x0, z1 - z0))
            parts.append(Cylinder(Pnt(x0, 0, z0), Dir((x1 - x0) / l, 0, (z1 - z0) / l), r=r, h=l))
            if k < len(P) - 2: parts.append(Sphere(Pnt(x1, 0, z1), r))
        t = parts[0]
        for p in parts[1:]: t = t + p
        return t
    zc = P[0][1]
    cg = Cylinder(Pnt(0, 0, zc), Dir(1, 0, 0), r=a, h=g / 2)
    ca = tube(a, g / 2)
    q = Box(Pnt(0, 0, -Rp - 1), Pnt(Rp + 1, Rp + 1, Rp + 1))
    up = Box(Pnt(-1, -1, 0), Pnt(Rp + 1, Rp + 1, Rp + 1))
    lo = Box(Pnt(-1, -1, -Rp - 1), Pnt(Rp + 1, Rp + 1, 0))
    bi = Sphere(Pnt(0, 0, 0), R); solids = []
    if T > 0:
        bo = Sphere(Pnt(0, 0, 0), Rp); bo.faces.name = 'outer'; sh = bo - bi
        pa = sh * q * up; pa.mat('pmlair'); ps = sh * q * lo; ps.mat('pmlsoil'); solids += [pa, ps]
    else:
        bi.faces.name = 'outer'
    air = bi * q * up - cg - ca
    if coated:
        J = tube(b, 0.0); jk = (J - cg - ca) * q; jk.mat('jacket'); air = air - J; jk.maxh = h['jacket']; solids.append(jk)
    air.mat('air'); soil = bi * q * lo; soil.mat('soil'); solids += [air, soil]
    shape = Glue(solids)
    for f in shape.faces:
        p = f.center; d = axis_dist(c, p.x, p.y, p.z); inx = -1e-6 < p.x < Lh + 1e-6; endp = abs(p.x - Lh) < 1e-6
        if abs(p.x) < 1e-9: f.name = 'symx'
        elif abs(p.y) < 1e-9: f.name = 'symy'
        elif inx and (d < 0.7 * a if endp else d < 1.001 * a):
            f.name = 'gap' if p.x < g / 2 else 'pec'; f.maxh = h['core']
        elif coated and inx and d < 1.001 * b: f.maxh = h['jacket']
    return OCCGeometry(shape)

def build_mesh(ng, geo, c):
    h = c['h']
    if 'probe_near' not in h and 'curvaturesafety' not in h:
        mesh = ng.Mesh(geo.GenerateMesh(maxh=h['far'], grading=h.get('grading', 0.3)))
    else:
        from netgen.meshing import MeshingParameters
        mp = MeshingParameters(maxh=h['far'], grading=h.get('grading', 0.3), curvaturesafety=h.get('curvaturesafety', 2.0))
        if 'probe_near' in h:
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
        mesh = ng.Mesh(geo.GenerateMesh(mp))
    mesh.Curve(3)
    return mesh

def pardiso_solve_triu(W_triu, rhs0, n_ref=4):
    """Memory-hygienic complex-symmetric sequential LP64 oneMKL PARDISO solve directly on upper-triangular CSR."""
    lib = C.CDLL(os.environ['TRANSITION_MKL_RT'])
    pt = (C.c_void_p * 64)()
    ip = np.zeros(64, dtype=np.int32)
    mt = C.c_int32(6)
    lib.pardisoinit(pt, C.byref(mt), C.c_void_p(ip.ctypes.data))
    ip[34] = 1; ip[26] = 1; ip[17] = -1; ip[18] = -1
    W_triu.setdiag(W_triu.diagonal()); W_triu.sort_indices()
    vals = np.ascontiguousarray(W_triu.data, dtype=np.complex128)
    inds = np.ascontiguousarray(W_triu.indices, dtype=np.int32)
    ptrs = np.ascontiguousarray(W_triu.indptr, dtype=np.int32)
    n = W_triu.shape[0]
    perm = np.zeros(n, dtype=np.int32)
    n_c = C.c_int32(n)
    def pcall(phase, rhs_a, sol_a):
        codes = [C.c_int32(k) for k in (1, 1, phase, 1, 0, 0)]
        lib.pardiso(pt, C.byref(codes[0]), C.byref(codes[1]), C.byref(mt), C.byref(codes[2]), C.byref(n_c),
                    C.c_void_p(vals.ctypes.data), C.c_void_p(ptrs.ctypes.data), C.c_void_p(inds.ctypes.data),
                    C.c_void_p(perm.ctypes.data), C.byref(codes[3]), C.c_void_p(ip.ctypes.data),
                    C.byref(codes[4]), C.c_void_p(rhs_a.ctypes.data), C.c_void_p(sol_a.ctypes.data), C.byref(codes[5]))
        if codes[5].value:
            raise RuntimeError(f'PARDISO phase {phase} returned {codes[5].value}')
    dummy = np.zeros(1, dtype=np.complex128)
    pcall(12, dummy, dummy)
    nnzL = int(ip[17])
    W_diag = W_triu.diagonal()
    def mv(x): return W_triu @ x + W_triu.T @ x - W_diag * x
    xs = np.zeros(n, dtype=np.complex128)
    pcall(33, rhs0.copy(), xs)
    hist = []
    nrhs = float(np.linalg.norm(rhs0))
    for _ in range(n_ref):
        d = rhs0 - mv(xs)
        hist.append(float(np.linalg.norm(d) / nrhs))
        dx_ = np.zeros_like(xs)
        pcall(33, d.copy(), dx_)
        xs += dx_
    hist.append(float(np.linalg.norm(rhs0 - mv(xs)) / nrhs))
    pcall(-1, dummy, dummy)
    return xs, hist, nnzL

def compute_observables(ng, mesh, E, c, w, mu, ej, es):
    H = ng.curl(E) * (-1.0 / (1j * w * mu))
    a, b = c['a_mm'], c['b_mm']
    em = ej if c['jacket'] else 1.0
    def ev(cf, x, y, z): return np.array(cf(mesh(x, y, z))).ravel()

    # Local tet edge length at each probe
    pr = c['probes_mm']; n_near = c.get('near_probe_count', 7)
    h_tet = []
    for p in pr:
        mp_ = mesh(*p); el = mesh[ng.ElementId(ng.VOL, mp_.nr)]
        vs = np.array([mesh[v].point for v in el.vertices])
        h_tet.append(float(max(np.linalg.norm(vs[i] - vs[j]) for i in range(4) for j in range(i + 1, 4))))

    # Raw point probes
    Ep = [ev(E, *p) * 1e3 for p in pr]
    Hp = [ev(H, *p) * 1e3 for p in pr]
    ey_symy_pt = [float(abs(e_[1]) / np.linalg.norm(e_)) for p, e_ in zip(pr, Ep) if abs(p[1]) < 1e-12]

    # Fixed small surface-patch E probes (fixed support, normal, 4x4 Gauss-Legendre, one-sided y>=0, z>0)
    # Near probes (i < n_near): 2.0 mm x 2.0 mm (hw = 1.0 mm); Far probes: 10.0 mm x 10.0 mm (hw = 5.0 mm)
    gx4, gw4 = np.polynomial.legendre.leggauss(4)
    Ep_patch = []
    patch_meta = []
    for i, p in enumerate(pr):
        x0, y0, z0 = p
        hw = 1.0 if i < n_near else 5.0
        on_symy = (abs(y0) < 1e-12)
        acc = np.zeros(3, complex); wsum = 0.0
        for u1, w1 in zip(gx4, gw4):
            for u2, w2 in zip(gx4, gw4):
                if on_symy:
                    xx, yy, zz = x0 + hw * u1, 0.0, z0 + hw * u2
                else:
                    xx, yy, zz = x0 + hw * u1, y0 + hw * u2, z0
                assert yy >= -1e-12 and zz > 0.1, f'patch left air half-space at probe {i}: {(xx, yy, zz)}'
                acc += w1 * w2 * ev(E, xx, yy, zz) * 1e3
                wsum += w1 * w2
        Ep_patch.append(acc / wsum)
        patch_meta.append(dict(center_mm=p, half_width_mm=hw, normal=[0, 1, 0] if on_symy else [0, 0, 1],
                               one_sided='y=0+ air' if on_symy else 'z=z0 air', quad='4x4 Gauss-Legendre'))
    ey_symy_patch = [float(abs(e_[1]) / np.linalg.norm(e_)) for p, e_ in zip(pr, Ep_patch) if abs(p[1]) < 1e-12]

    # Original single-radius vertical Ampere loop (retained unaltered!)
    def current_orig(x):
        zc = axis_z(c, x); rl = (a + b) / 2; n = 48; ph = -np.pi / 2 + (np.arange(n) + 0.5) * np.pi / n; I = 0j
        for p_ in ph:
            Hh = ev(H, x, rl * np.cos(p_), zc + rl * np.sin(p_))
            I += (-np.sin(p_) * Hh[1] + np.cos(p_) * Hh[2]) * rl * np.pi / n
        nr = 4; gr, gw = np.polynomial.legendre.leggauss(nr); D = 0j
        for rq, wq in zip(a + (gr + 1) * (rl - a) / 2, gw * (rl - a) / 2):
            for p_ in ph:
                D += ev(E, x, rq * np.cos(p_), zc + rq * np.sin(p_))[0] * rq * wq * np.pi / n
        return 2.0 * (I - 1j * w * EPS0 * 1e-3 * em * D)

    # De-embedded axis-orthogonal radial+axial shell-averaged Ampere-Maxwell current probe
    def current_shell(x):
        t_hat, zc = axis_tangent(c, x)
        e_y = np.array([0.0, 1.0, 0.0])
        e_n = np.array([-t_hat[2], 0.0, t_hat[0]])
        center = np.array([x, 0.0, zc])
        n_phi = 32; ph = -np.pi / 2 + (np.arange(n_phi) + 0.5) * np.pi / n_phi
        r_in = a + 0.15 * (b - a); r_out = b - 0.15 * (b - a)
        gr, gwr = np.polynomial.legendre.leggauss(4)
        rs = 0.5 * (r_in + r_out) + 0.5 * (r_out - r_in) * gr; wrs = 0.5 * gwr
        ds = 1.0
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

    stations = list(c['stations_mm'])
    Is_orig = [current_orig(x) for x in stations]
    Is_shell = [current_shell(x) for x in stations]

    # Boundary-sensitive fixed spherical-cap observable in air at r = 115.0 mm (z >= 5.0 mm, 12x12 Gauss)
    R_obs = 115.0; ct_min = 5.0 / R_obs
    gx12, gw12 = np.polynomial.legendre.leggauss(12)
    Et_avg = np.zeros(3, complex); Er_avg = 0j; Et_sq = 0.0; Er_sq = 0.0; flux_115 = 0.0; area_115 = 0.0
    for u_ct, w_ct in zip(gx12, gw12):
        ct = 0.5 * (1.0 + ct_min) + 0.5 * (1.0 - ct_min) * u_ct
        wct = 0.5 * (1.0 - ct_min) * w_ct
        st_ = np.sqrt(max(0.0, 1.0 - ct * ct))
        for u_ph, w_ph in zip(gx12, gw12):
            phi = 0.25 * np.pi * (u_ph + 1.0); wph = 0.25 * np.pi * w_ph
            n_ = np.array([st_ * np.cos(phi), st_ * np.sin(phi), ct])
            Ev = ev(E, *(R_obs * n_)) * 1e3; Hv = ev(H, *(R_obs * n_)) * 1e3
            dA = wct * wph * (R_obs * 1e-3) ** 2
            Er = np.dot(Ev, n_); Et = Ev - Er * n_
            Er_avg += Er * dA; Et_avg += Et * dA
            Er_sq += float(abs(Er) ** 2) * dA; Et_sq += float(np.vdot(Et, Et).real) * dA
            flux_115 += 4.0 * 0.5 * float(np.dot(np.cross(Ev, np.conj(Hv)), n_).real) * dA
            area_115 += dA
    far_shell = dict(
        support='quarter-sphere r=115.0 mm, x>=0, y>=0, z>=5.0 mm (air), 12x12 Gauss-Legendre',
        R_obs_mm=R_obs,
        E_tan_avg_V_per_m=[[z.real, z.imag] for z in (Et_avg / area_115)],
        E_rad_avg_V_per_m=[float((Er_avg / area_115).real), float((Er_avg / area_115).imag)],
        E_tan_rms_V_per_m=float(np.sqrt(Et_sq / area_115)),
        E_rad_rms_V_per_m=float(np.sqrt(Er_sq / area_115)),
        air_flux_W=float(flux_115),
    )

    # Power & outward flux at r = 0.9 R (exact wb_fem3.py definition, with local `st_` fixing shadowing!)
    mats = list(mesh.GetMaterials())
    epsd = dict(air=1, pmlair=1, soil=es, pmlsoil=es, jacket=ej)
    absE2 = E[0] * ng.Conj(E[0]) + E[1] * ng.Conj(E[1]) + E[2] * ng.Conj(E[2])
    P = {m_: 4.0 * float(ng.Integrate(absE2, mesh, definedon=mesh.Materials(m_)).real) * 0.5 * w * EPS0 * 1e-3 * float(-np.imag(epsd[m_]))
         for m_ in ('soil', 'jacket') if m_ in mats}
    Rf = 0.9 * c['R_mm']; rr_ = ng.sqrt(ng.x * ng.x + ng.y * ng.y + ng.z * ng.z)
    Psoil_f = 4.0 * float(ng.Integrate(absE2 * ng.IfPos(Rf - rr_, 1.0, 0.0), mesh, definedon=mesh.Materials('soil'), order=6).real) * 0.5 * w * EPS0 * 1e-3 * float(-np.imag(es))
    gx24, gw24 = np.polynomial.legendre.leggauss(24); flux = 0j
    for ct, wt in zip(gx24, gw24):
        for pp_, wp in zip((gx24 + 1.0) * np.pi / 4.0, gw24 * np.pi / 4.0):
            st_ = np.sqrt(1.0 - ct * ct); n_ = np.array([st_ * np.cos(pp_), st_ * np.sin(pp_), ct])
            Ev = ev(E, *(Rf * n_)); Hv = ev(H, *(Rf * n_))
            flux += wt * wp * Rf ** 2 * np.dot(np.cross(Ev, np.conj(Hv)), n_)
    flux = 4.0 * 0.5 * float(flux.real) if c['pml_mm'] > 0 and Rf < c['R_mm'] else None

    return dict(
        stations_mm=stations,
        I_A_per_V=[[z.real, z.imag] for z in Is_orig],
        I_shell_A_per_V=[[z.real, z.imag] for z in Is_shell],
        probes_mm=pr,
        h_tet_mm=h_tet,
        E_V_per_m_per_V=[[[z.real, z.imag] for z in e_] for e_ in Ep],
        E_patch_V_per_m_per_V=[[[z.real, z.imag] for z in e_] for e_ in Ep_patch],
        H_A_per_m_per_V=[[[z.real, z.imag] for z in e_] for e_ in Hp],
        Ey_on_symy_rel_point=ey_symy_pt,
        Ey_on_symy_rel_patch=ey_symy_patch,
        patch_meta=patch_meta,
        far_shell=far_shell,
        P_dict=P, Rf=Rf, Psoil_f=Psoil_f, flux=flux,
        Is_orig=Is_orig, Is_shell=Is_shell,
    )

def main():
    c = json.loads(Path(sys.argv[1]).read_bytes()); out = Path(sys.argv[2])
    if out.exists(): raise SystemExit('refusing to overwrite')
    import ngsolve as ng
    from ngsolve import H1, grad, HCurl, BilinearForm, GridFunction, CoefficientFunction as CF, curl, dx, pml
    ng.SetNumThreads(1); t0 = time.time()
    geo = geometry(c); mesh = build_mesh(ng, geo, c); t1 = time.time()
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

    xs, hist, nnzL = pardiso_solve_triu(W_triu, rhs0, n_ref=4)
    del W_triu; gc.collect()
    try: C.CDLL('libc.so.6').malloc_trim(0)
    except Exception: pass
    t3 = time.time()

    e = X.vec.FV().NumPy(); e[ix] = xs
    rr_dE = M_dE @ e; eE = np.array(e[:nE])
    pnorm = float(np.linalg.norm(e[nE:]) / np.linalg.norm(eE))
    aq = complex(np.dot(eE[dE], rr_dE[dE]))
    Y = 4.0 * aq / (1j * w * mu * V ** 2)

    # Full-form cross-check A0 AFTER freeing PARDISO
    u0, v0 = fesE.TnT()
    A0 = BilinearForm(fesE, symmetric=True)
    A0 += (curl(u0) * curl(v0) - k0 ** 2 * eps * u0 * v0) * dx
    A0.Assemble()
    r0 = A0.mat.CreateVector(); r0.data = A0.mat * E.vec
    aq_full = complex(np.dot(eE, r0.FV().NumPy()))
    Y_full = 4.0 * aq_full / (1j * w * mu * V ** 2)
    del A0, r0; gc.collect()

    obs = compute_observables(ng, mesh, E, c, w, mu, ej, es)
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
    out.write_text(json.dumps(res, indent=1, allow_nan=False) + '\n')
    print(json.dumps(dict(case=c['case'], Y_uS=[round(Y.real * 1e6, 4), round(Y.imag * 1e6, 4)],
                          ne=mesh.ne, free=int(len(ix)), resid=hist[-1], pnorm=pnorm,
                          s=round(res['seconds']['total'], 1), GiB=round(res['peak_rss_GiB'], 2))), flush=True)

if __name__ == '__main__':
    main()
