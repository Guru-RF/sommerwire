"""SUCCESSOR of On-ground-radial-fable.YxmntH/work/ogr_solver.py. Only change to the operator: the outer Gauss rule of the
direct-block term whose inner integral is analytic (the static 1/R line integral) is its own parameter `nqd` (default 24;
`nqd=12` is the retained predecessor path, bit-identical). Image, remainder-table, smooth-direct and section data are untouched.
Nothing is symmetrised or clipped.

Open-domain thin-wire EFIE for one vertical radiator with ONE insulated radial lying on flat lossy soil (all metal in air).
Peak phasors exp(+jwt). Path orientation: radial open end -> touchdown -> lug -> up the radiator -> tip; positive current
flows toward the tip (so positive radial current flows toward the lug). See METHOD.md for the operator and its limits."""
import json, math, sys, time, resource
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parent))
import ogr_kernels as KN, ogr_section as SEC
MU0, EPS0, ETA0 = KN.MU0, KN.EPS0, KN.ETA0

class Refusal(Exception):
    pass

GRAMMAR = {'case', 'frequency_Hz', 'soil', 'radiator', 'radial', 'note'}
SUB = {'soil': {'epsr', 'sigma_S_m'}, 'radiator': {'tip_z_m', 'lug_z_m', 'radius_m', 'gap_z_m'},
       'radial': {'count', 'total_arc_m', 'entry_run_m', 'profile', 'core_radius_m', 'jacket_radius_m', 'jacket_epsr',
                  'jacket_tand', 'coating', 'cover_m'}}

def validate(c):
    """Closed grammar; anything outside the solved topology is refused (fail closed)."""
    if not isinstance(c, dict) or set(c) - GRAMMAR or not {'frequency_Hz', 'soil', 'radiator', 'radial'} <= set(c):
        raise Refusal('unknown or missing top-level keys')
    for k, allowed in SUB.items():
        if set(c[k]) - allowed: raise Refusal('unknown keys in %s: %s' % (k, sorted(set(c[k]) - allowed)))
    r, v, s = c['radial'], c['radiator'], c['soil']
    if r.get('count', 1) != 1: raise Refusal('only one radial is solved; 8/16/32/64 arms and hubs are unsupported')
    if r.get('cover_m', 0) != 0: raise Refusal('mineral cover / buried conductors are unsupported (all metal must be in air)')
    if r['profile'] not in ('cosine-tangent', 'level'): raise Refusal('unsupported radial profile')
    if r['coating'] not in ('section', 'bare-section', 'none', 'coax'): raise Refusal('unsupported coating model')
    if not 1e6 <= c['frequency_Hz'] <= 3e7: raise Refusal('frequency outside 1-30 MHz')
    if not (s['epsr'] >= 1 and s['sigma_S_m'] >= 0): raise Refusal('non-physical soil')
    if not 0 < r['core_radius_m'] < r['jacket_radius_m'] < 0.01: raise Refusal('radii')
    if r['jacket_epsr'] < 1 or not 0 <= r['jacket_tand'] < 0.1: raise Refusal('jacket material')
    if v['lug_z_m'] < 4 * r['jacket_radius_m'] or not v['lug_z_m'] < v['gap_z_m'][0] < v['gap_z_m'][1] < v['tip_z_m']: raise Refusal('radiator stations')
    if r['profile'] == 'cosine-tangent' and not 0.05 <= r['entry_run_m'] < r['total_arc_m'] - 1: raise Refusal('entry run')
    if r['total_arc_m'] > 12 or v['tip_z_m'] > 12: raise Refusal('outside tabulated kernel domain')
    return c

def profile(c):
    r = c['radial']; z0 = c['radiator']['lug_z_m']; ht = r['jacket_radius_m']; X = r['entry_run_m']
    if r['profile'] == 'level':
        return (lambda x: np.full_like(np.asarray(x, float), z0)), 0.0, r['total_arc_m'], 0.0
    zf = lambda x: ht + (z0 - ht) * (1 + np.cos(np.pi * np.asarray(x, float) / X)) / 2
    xs, ws = np.polynomial.legendre.leggauss(200); xx = (xs + 1) * X / 2
    dz = -(z0 - ht) * np.pi / (2 * X) * np.sin(np.pi * xx / X); S = float((np.sqrt(1 + dz * dz) * ws).sum() * X / 2)
    return zf, X, X + (r['total_arc_m'] - S), S

def mesh(c, M):
    """Nodes along the path. Fixed physical stations: open end, touchdown, lug, gap edges, tip."""
    zf, X, Xend, S = profile(c); v = c['radiator']; g0, g1 = v['gap_z_m']; z0 = v['lug_z_m']
    xh = np.linspace(Xend, X, 80 * M + 1); pts = [np.stack((xh, zf(np.full_like(xh, X)) if X > 0 else zf(xh)), 1)]
    if X > 0:
        xs = np.linspace(X, 0, 8 * M + 1)[1:]; pts.append(np.stack((xs, zf(xs)), 1))
    for lo, hi, n in ((z0, g0, M), (g0, g1, M), (g1, v['tip_z_m'], 40 * M)):
        zz = np.linspace(lo, hi, n + 1)[1:]; pts.append(np.stack((0 * zz, zz), 1))
    nodes = np.vstack(pts); nrad = 80 * M + (8 * M if X > 0 else 0)
    d = np.diff(nodes, axis=0); L = np.hypot(d[:, 0], d[:, 1]); t = d / L[:, None]
    rad = np.where(np.arange(len(L)) < nrad, c['radial']['core_radius_m'], v['radius_m'])
    gapseg = np.where((nodes[:-1, 0] == 0) & (nodes[:-1, 1] >= g0 - 1e-12) & (nodes[1:, 1] <= g1 + 1e-12))[0]
    return dict(nodes=nodes, L=L, t=t, r0=nodes[:-1], rad=rad, nrad=nrad, gapseg=gapseg, Xend=Xend, Xrun=X, slope_arc=S, zf=zf)

def _gl(n):
    x, w = np.polynomial.legendre.leggauss(n); return (x + 1) / 2, w / 2

def _line(P, r0, t, L, off2):
    d = P[:, :, None, :] - r0[None, None, :, :]; s0 = (d * t[None, None]).sum(-1)
    D2 = np.maximum((d * d).sum(-1) - s0 * s0 + off2, 1e-30)
    x1 = L[None, None, :] - s0; x0 = -s0; R1 = np.sqrt(x1 * x1 + D2); R0 = np.sqrt(x0 * x0 + D2)
    with np.errstate(divide="ignore", invalid="ignore"):
        I0 = np.where(x0 + x1 > 0, np.log((x1 + R1) / (x0 + R0)), np.log((R0 - x0) / (R1 - x1)))
    return I0, R1 - R0 + s0 * I0

_SECT = {}

def section_table(c, K, n=192):
    r = c['radial']; a, b = r['core_radius_m'], r['jacket_radius_m']; mode = r['coating']
    if mode == 'none': return None
    if mode == 'coax':
        ej = r['jacket_epsr'] * (1 - 1j * r['jacket_tand']); v = (1 / ej - 1) * math.log(b / a)
        return dict(mode=mode, gaps=[0.0, 1.0], dphat=[v, v], note='axis-selected homogeneous annulus law; does NOT resolve tangent fields')
    ej = 1.0 if mode == 'bare-section' else r['jacket_epsr'] * (1 - 1j * r['jacket_tand'])
    gaps = np.concatenate(([0.0], np.geomspace(1e-7, 0.06, 15))); out = []
    key = (a, b, complex(ej), complex(K), n)
    if key in _SECT: return _SECT[key]
    for g in gaps:
        res, _ = SEC.solve(a, b, float(g), ej, K, n=n); out.append(res['dphat'])
    _SECT[key] = dict(mode=mode, gaps=gaps.tolist(), dphat=out, panels_per_half=n); return _SECT[key]

def dphat_at(tab, gap):
    g = np.asarray(tab['gaps']); d = np.asarray(tab['dphat']); gap = np.maximum(np.asarray(gap, float), 0)
    if tab['mode'] == 'coax': return np.full(gap.shape, d[0])
    lg = np.log(np.maximum(gap, g[1])); x = np.log(g[1:]); v = np.interp(lg, x, d[1:].real) + 1j * np.interp(lg, x, d[1:].imag)
    return np.where(gap < g[1], d[0] + (d[1] - d[0]) * gap / g[1], v)

def fill(m, c, tab, nq=12, nqt=4, chunk=48, nqd=24):
    w_, k0, epsc, K = tab.w, tab.k0, tab.epsc, tab.K
    r0, t, L, rad = m['r0'], m['t'], m['L'], m['rad']; N = len(L)
    u, w = _gl(nq); ut, wt = _gl(nqt); N0, N1 = 1 - u, u
    ud, wd = _gl(nqd); shd = np.stack((1 - ud, ud))    # outer rule of the analytic-inner direct term ONLY
    mir = np.array([1., -1.]); r0m, tm = r0 * mir, t * mir
    Q = r0[:, None, :] + L[:, None, None] * u[None, :, None] * t[:, None, :]; Qm = Q * mir
    Qt = r0[:, None, :] + L[:, None, None] * ut[None, :, None] * t[:, None, :]
    Qd = r0[:, None, :] + L[:, None, None] * ud[None, :, None] * t[:, None, :]
    A = np.zeros((2, 2, N, N), complex); Ci = np.zeros((N, N), complex)
    T1 = np.zeros((2, 2, N, N), complex); T2 = np.zeros((2, 2, N, N), complex); T3 = np.zeros((N, N), complex)
    T4s = np.zeros((2, N, N), complex); T4t = np.zeros((2, N, N), complex)
    sh = np.stack((N0, N1)); sht = np.stack((1 - ut, ut))
    for lo in range(0, N, chunk):
        sl = slice(lo, min(N, lo + chunk)); P = Q[sl]; off2 = ((rad[sl, None] ** 2 + rad[None, :] ** 2) / 2)[:, None, :]
        I0, I1 = _line(Qd[sl], r0, t, L, off2); S1 = I1 / L[None, None, :]; S0 = I0 - S1
        wl = (w[None, :] * L[sl, None]); wld = (wd[None, :] * L[sl, None])
        for a_ in range(2):
            wa = wld * shd[a_][None, :]
            A[a_, 0, sl] += np.einsum('pi,piq->pq', wa, S0); A[a_, 1, sl] += np.einsum('pi,piq->pq', wa, S1)
        d = P[:, :, None, None, :] - Q[None, None, :, :, :]; R = np.sqrt((d * d).sum(-1) + off2[..., None])
        h = (np.exp(-1j * k0 * R) - 1) / R; wq = w[None, :] * L[:, None]
        for a_ in range(2):
            for b_ in range(2):
                A[a_, b_, sl] += np.einsum('pi,piqj,qj->pq', wl * sh[a_][None, :], h, wq * sh[b_][None, :])
        I0i, _ = _line(P, r0m, tm, L, 0.0); Ci[sl] += np.einsum('pi,piq->pq', wl, I0i)
        d = P[:, :, None, None, :] - Qm[None, None, :, :, :]; R = np.sqrt((d * d).sum(-1))
        Ci[sl] += np.einsum('pi,piqj,qj->pq', wl, (np.exp(-1j * k0 * R) - 1) / R, wq)
        Pt = Qt[sl]; rho = np.abs(Pt[:, :, None, None, 0] - Qt[None, None, :, :, 0]); zeta = Pt[:, :, None, None, 1] + Qt[None, None, :, :, 1]
        wlt = wt[None, :] * L[sl, None]; wqt = wt[None, :] * L[:, None]
        us = tab.ev('Us', rho, zeta); dup = tab.ev('dUp', rho, zeta); W = tab.ev('W', rho, zeta); wz = tab.ev('Wz', rho, zeta); dwzz = tab.ev('dWzz', rho, zeta)
        T3[sl] += np.einsum('pi,piqj,qj->pq', wlt, dup / k0 ** 2 + W, wqt)
        for a_ in range(2):
            T4t[a_, sl] += np.einsum('pi,piqj,qj->pq', wlt * sht[a_][None, :], wz, wqt)
            T4s[a_, sl] += np.einsum('pi,piqj,qj->pq', wlt, wz, wqt * sht[a_][None, :])
            for b_ in range(2):
                T1[a_, b_, sl] += np.einsum('pi,piqj,qj->pq', wlt * sht[a_][None, :], us, wqt * sht[b_][None, :])
                T2[a_, b_, sl] += np.einsum('pi,piqj,qj->pq', wlt * sht[a_][None, :], dup + dwzz, wqt * sht[b_][None, :])
    A /= 4 * np.pi; Ci /= 4 * np.pi; C = A.sum((0, 1))
    tt = t @ t.T; txx = np.outer(t[:, 0], t[:, 0]); tzz = np.outer(t[:, 1], t[:, 1])
    Z = np.zeros((N - 1, N - 1), complex); parts = {k: np.zeros((N - 1, N - 1), complex) for k in ('direct', 'image', 'remainder')}
    for a_ in range(2):          # a_=1: basis on its first segment (rising), a_=0: on its second (falling)
        pa = np.arange(N - 1) + (1 - a_); da = (1 if a_ else -1) / L[pa]
        for b_ in range(2):
            pb = np.arange(N - 1) + (1 - b_); db = (1 if b_ else -1) / L[pb]; ix = np.ix_(pa, pb); dd = np.outer(da, db)
            parts['direct'] += tt[ix] * A[a_, b_][ix] - dd * C[ix] / k0 ** 2
            parts['image'] += dd * K * Ci[ix] / k0 ** 2
            parts['remainder'] += (txx[ix] * T1[a_, b_][ix] - tzz[ix] * T2[a_, b_][ix] - dd * T3[ix]
                                   - (da[:, None] * t[pb, 1][None, :] * T4s[b_][ix] + t[pa, 1][:, None] * db[None, :] * T4t[a_][ix]))
    for k in parts: parts[k] *= 1j * w_ * MU0
    return parts

def correction(m, c, sect, w_):
    """Local scalar-potential (charge) correction from the 2-D section: Zc_mn = (1/jw) Int dp(s) f_m' f_n' ds."""
    N = len(m['L']); Zc = np.zeros((N - 1, N - 1), complex); per = np.zeros(N, complex)
    if sect is None: return Zc, per
    b = c['radial']['jacket_radius_m']; u, w = _gl(6)
    for p in range(m['nrad']):
        z = m['r0'][p, 1] + u * m['L'][p] * m['t'][p, 1]; per[p] = (dphat_at(sect, z - b) * w).sum() / (2 * np.pi * EPS0)
    e = per / m['L'] / (1j * w_); i = np.arange(N - 1); Zc[i, i] = e[:-1] + e[1:]
    i = np.arange(N - 2); Zc[i, i + 1] = -e[1:-1]; Zc[i + 1, i] = -e[1:-1]
    return Zc, per

def rhs(m, c, sign=1.0):
    N = len(m['L']); b = np.zeros(N - 1); g0, g1 = c['radiator']['gap_z_m']; wgap = g1 - g0
    for p in m['gapseg']:
        for a_ in range(2):
            j = p - (1 - a_)
            if 0 <= j < N - 1: b[j] += m['L'][p] / 2 / wgap
    return sign * b

def far(m, I, k0, epsc, theta, phi):
    """Coefficient N (A m) of -j w mu0/(4 pi) exp(-jkR)/R: theta and phi components, direct + Fresnel-reflected."""
    u, w = _gl(6); Ifull = np.concatenate(([0], I, [0])); th = np.atleast_1d(theta)[:, None, None]; ph = np.atleast_1d(phi)[:, None, None]
    x = (m['r0'][:, 0][:, None] + u[None, :] * (m['L'] * m['t'][:, 0])[:, None])[None]; z = (m['r0'][:, 1][:, None] + u[None, :] * (m['L'] * m['t'][:, 1])[:, None])[None]
    cur = (Ifull[:-1, None] * (1 - u)[None, :] + Ifull[1:, None] * u[None, :])[None] * (w[None, :] * m['L'][:, None])[None]
    tx, tz = m['t'][:, 0][None, :, None], m['t'][:, 1][None, :, None]; st, ct = np.sin(th), np.cos(th); root = np.sqrt(epsc - st ** 2)
    gv = (epsc * ct - root) / (epsc * ct + root); gh = (ct - root) / (ct + root)
    pd = np.exp(1j * k0 * (st * np.cos(ph) * x + ct * z)); pr = np.exp(1j * k0 * (st * np.cos(ph) * x - ct * z))
    Nth = (cur * ((ct * np.cos(ph) * tx - st * tz) * pd + gv * (-ct * np.cos(ph) * tx - st * tz) * pr)).sum((1, 2))
    Nph = (cur * (-np.sin(ph) * tx) * (pd + gh * pr)).sum((1, 2)); return Nth, Nph

def sky(m, I, k0, epsc, Pacc, nth=48, nph=24):
    xt, wt = np.polynomial.legendre.leggauss(nth); th = (xt + 1) * np.pi / 4; wth = wt * np.pi / 4; ph = (np.arange(nph) + .5) * 2 * np.pi / nph
    TH, PH = np.meshgrid(th, ph, indexing='ij'); a, b = far(m, I, k0, epsc, TH.ravel(), PH.ravel())
    U = (k0 ** 2 * ETA0 / (32 * np.pi ** 2) * (abs(a) ** 2 + abs(b) ** 2)).reshape(TH.shape)
    return float((U * np.sin(TH) * wth[:, None]).sum() * 2 * np.pi / nph)

def efield(m, I, tab, pts, delta=2.5e-4):
    """Exterior thin-wire E at air points (x,y,z): -jw mu0 A-terms - grad(Phi) - jw mu0 grad_t(Psi2); gradients by central differences."""
    w_, k0, K = tab.w, tab.k0, tab.K; u, w = _gl(16); Ifull = np.concatenate(([0], I, [0])); L, t = m['L'], m['t']
    xs = (m['r0'][:, 0][:, None] + u[None, :] * (L * t[:, 0])[:, None]).ravel(); zs = (m['r0'][:, 1][:, None] + u[None, :] * (L * t[:, 1])[:, None]).ravel()
    cur = (Ifull[:-1, None] * (1 - u)[None, :] + Ifull[1:, None] * u[None, :]).ravel(); dI = np.repeat((Ifull[1:] - Ifull[:-1]) / L, len(u))
    ws = (w[None, :] * L[:, None]).ravel(); tx = np.repeat(t[:, 0], len(u)); tz = np.repeat(t[:, 1], len(u))
    def pots(p):
        rho = np.hypot(p[0] - xs, p[1]); R = np.sqrt(rho ** 2 + (p[2] - zs) ** 2); Ri = np.sqrt(rho ** 2 + (p[2] + zs) ** 2); zeta = p[2] + zs
        g = np.exp(-1j * k0 * R) / (4 * np.pi * R); gi = np.exp(-1j * k0 * Ri) / (4 * np.pi * Ri)
        up = -K * gi + tab.ev('dUp', rho, zeta); us = tab.ev('Us', rho, zeta)
        Ax = (ws * cur * tx * (g + us)).sum(); Az = (ws * cur * tz * (g - up)).sum()
        phi = -(ws * dI * (g + up)).sum() / (1j * w_ * EPS0); psi = (ws * (dI * tab.ev('W', rho, zeta) + cur * tz * tab.ev('Wz', rho, zeta))).sum()
        return Ax, Az, phi, psi
    out = []
    for p in np.atleast_2d(pts):
        Ax, Az, _, _ = pots(p); E = np.array([-1j * w_ * MU0 * Ax, 0, -1j * w_ * MU0 * Az])
        for i in range(3):
            e = np.zeros(3); e[i] = delta; hi = pots(p + e); lo = pots(p - e)
            E[i] -= (hi[2] - lo[2]) / (2 * delta)
            if i < 2: E[i] -= 1j * w_ * MU0 * (hi[3] - lo[3]) / (2 * delta)
        out.append(E)
    return np.array(out)

FIXED = dict(radial_fraction=[.02, .05, .1, .2, .3, .4, .5, .6, .7, .8, .9, .95, .98], vertical_z_m=[.5, 1, 2, 4, 6, 8, 9.5],
             elevation_deg=[10, 20, 30, 45, 60, 80], azimuth_deg=[0, 90, 180])

def sample_currents(m, c, I):
    """Signed current at fixed physical stations (radial: fraction of the nominal lug-to-end arc, measured from the lug)."""
    Ifull = np.concatenate(([0], I, [0])); nodes = m['nodes']; nr = m['nrad']; tot = c['radial']['total_arc_m']
    arc = np.concatenate(([0], np.cumsum(m['L'][:nr]))); arc_from_lug = arc[-1] - arc
    fr = np.array(FIXED['radial_fraction']); s_poly = fr * arc[-1]
    Ir = np.interp(s_poly, arc_from_lug[::-1], Ifull[:nr + 1][::-1].real) + 1j * np.interp(s_poly, arc_from_lug[::-1], Ifull[:nr + 1][::-1].imag)
    zv = nodes[nr:, 1]; Iv = Ifull[nr:]; zz = np.array(FIXED['vertical_z_m'])
    Ivs = np.interp(zz, zv, Iv.real) + 1j * np.interp(zz, zv, Iv.imag)
    return dict(radial_fraction=fr.tolist(), radial_metric_m=(fr * tot).tolist(), radial_A=Ir, vertical_z_m=zz.tolist(), vertical_A=Ivs,
                arc_from_lug_m=arc_from_lug, radial_nodes_A=Ifull[:nr + 1], vertical_nodes_z_m=zv, vertical_nodes_A=Iv)

def pk(z):
    z = np.asarray(z); return np.stack((z.real, z.imag), -1).tolist()

def run(c, M=1, nq=12, nqt=4, dense=1, refine=1, section_n=192, feed_sign=1.0, null_coating=False, probes=True, tables=None, nqd=24):
    t0 = time.time(); validate(c); m = mesh(c, M); v = c['radiator']; s = c['soil']
    if tables is None:
        tables = KN.Tables(c['frequency_Hz'], s['epsr'], s['sigma_S_m'], rho_max=m['Xend'] + .2, zeta_min=min(2 * m['nodes'][:, 1].min(), .003), zeta_max=2 * v['tip_z_m'] + .2, dense=dense, refine=refine)
    tab = tables; t1 = time.time(); parts = fill(m, c, tab, nq, nqt, nqd=nqd); t2 = time.time()
    sect = None if null_coating else section_table(c, tab.K, section_n); Zc, per = correction(m, c, sect, tab.w)
    Z = parts['direct'] + parts['image'] + parts['remainder'] + Zc; b = rhs(m, c, feed_sign)
    I = np.linalg.solve(Z, b.astype(complex)); t3 = time.time()
    Iport = rhs(m, c, 1.0) @ I; V = 1.0
    Zin = V / Iport; Pacc = .5 * (V * np.conj(Iport)).real
    sv = np.linalg.svd(Z, compute_uv=False); herm = np.linalg.eigvalsh((Z + Z.conj().T) / 2)
    el = np.radians(FIXED['elevation_deg']); az = np.radians(FIXED['azimuth_deg']); TH, PH = np.meshgrid(np.pi / 2 - el, az, indexing='ij')
    a_, b_ = far(m, I, tab.k0, tab.epsc, TH.ravel(), PH.ravel()); U = tab.k0 ** 2 * ETA0 / (32 * np.pi ** 2)
    gain_th = 4 * np.pi * U * abs(a_) ** 2 / Pacc; gain_ph = 4 * np.pi * U * abs(b_) ** 2 / Pacc
    Psky = sky(m, I, tab.k0, tab.epsc, Pacc); Psky2 = sky(m, I, tab.k0, tab.epsc, Pacc, 72, 36); cur = sample_currents(m, c, I)
    res = dict(case=c, mesh=M, direct_outer_rule=nqd, status_label='PROVISIONAL (unqualified prototype; no independent long-case coated reference)', nq=nq, nqt=nqt, table_dense=dense, table_refine=refine, section_panels=section_n, segments=int(len(m['L'])), unknowns=int(len(I)),
        convention='peak phasor exp(+jwt); V=1 V applied upward across the gap; positive current toward the tip; reference plane = gap centre z=%.3f m' % (sum(v['gap_z_m']) / 2),
        geometry=dict(open_end_x_m=m['Xend'], touchdown_x_m=m['Xrun'], slope_arc_m=m['slope_arc'], polyline_radial_arc_m=float(m['L'][:m['nrad']].sum()), min_axis_height_m=float(m['nodes'][:, 1].min())),
        K_image=pk(tab.K), epsc=pk(tab.epsc), Z_ohm=pk(Zin), I_port_A=pk(Iport), V_port_V=V, P_accepted_W=float(Pacc), feed_sign=feed_sign,
        passive=bool(Pacc > 0 and Zin.real > 0), hermitian_part_min_eig=float(herm.min()), hermitian_part_max_eig=float(herm.max()),
        reciprocity_asymmetry=float(np.linalg.norm(Z - Z.T) / np.linalg.norm(Z)), cond2=float(sv[0] / sv[-1]), singular_max=float(sv[0]), singular_min=float(sv[-1]), solve_residual=float(np.linalg.norm(Z @ I - b) / np.linalg.norm(b)),
        currents=dict(radial_fraction=cur['radial_fraction'], radial_metric_m=cur['radial_metric_m'], radial_A_per_V=pk(cur['radial_A']), radial_per_port_A=pk(cur['radial_A'] / Iport),
                      vertical_z_m=cur['vertical_z_m'], vertical_A_per_V=pk(cur['vertical_A']), vertical_per_port_A=pk(cur['vertical_A'] / Iport)),
        sky=dict(elevation_deg=np.degrees(np.pi / 2 - TH.ravel()).tolist(), azimuth_deg=np.degrees(PH.ravel()).tolist(), N_theta_Am=pk(a_), N_phi_Am=pk(b_),
                 gain_theta_dBi=(10 * np.log10(np.maximum(gain_th, 1e-30))).tolist(), gain_phi_dBi=(10 * np.log10(np.maximum(gain_ph, 1e-30))).tolist(),
                 P_sky_W=Psky, P_sky_W_refined_angles=Psky2, sky_fraction_of_accepted=Psky / Pacc if Pacc else None,
                 P_unresolved_W=float(Pacc - Psky), soil_joule='UNRESOLVED: accepted minus sky is a subtraction, not an integrated soil loss'),
        mismatch_50ohm=dict(reflection=pk((Zin - 50) / (Zin + 50)), mismatch_factor=float(1 - abs((Zin - 50) / (Zin + 50)) ** 2), note='separate from gains, which use accepted power'),
        section=None if sect is None else dict(mode=sect['mode'], gaps_m=sect['gaps'], dphat=pk(np.array(sect['dphat'])), tangent_dphat=pk(np.array(sect['dphat'][0]))),
        norms={k: float(np.linalg.norm(x)) for k, x in parts.items()} | dict(section_correction=float(np.linalg.norm(Zc))),
        kernel_nodes=int(tab.nodes_total))
    arrays = dict(part_direct=parts['direct'], part_image=parts['image'], part_remainder=parts['remainder'], part_coating=Zc, seg_L=m['L'], nrad=m['nrad'], Z=Z, rhs=b, I=I, nodes=m['nodes'], arc_from_lug_m=cur['arc_from_lug_m'], radial_nodes_A=cur['radial_nodes_A'], vertical_nodes_z_m=cur['vertical_nodes_z_m'], vertical_nodes_A=cur['vertical_nodes_A'], dp_per_segment=per)
    if probes:
        zt = c['radial']['jacket_radius_m']; xr = m['Xrun']; xe = m['Xend']
        P = np.array([[xr, .03, .02], [xr, 0, .06], [xr + 1, .03, .02], [(xr + xe) / 2, .03, .02], [(xr + xe) / 2, 0, .05], [xe - .5, .03, .02], [xe + .05, 0, .02], [.25, .03, .08]])
        E = efield(m, I, tab, P); res['probes'] = dict(points_m=P.tolist(), E_V_per_m_per_V=[pk(e) for e in E], E_per_port_A=[pk(e / Iport) for e in E],
            status='exterior thin-wire field in air, >= 20 mm from the axis; fields inside/near the jacket are NOT resolved by this operator')
    res['timing_s'] = dict(tables=t1 - t0, fill=t2 - t1, section_and_solve=t3 - t2, total=time.time() - t0)
    res['peak_rss_GiB'] = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024 ** 2
    return res, arrays, tab, m

if __name__ == '__main__':
    import argparse
    ap = argparse.ArgumentParser(description='On-ground single-radial offline prototype (unqualified engineering output).')
    ap.add_argument('case'); ap.add_argument('out'); ap.add_argument('--mesh', type=int, default=1); ap.add_argument('--nq', type=int, default=12)
    ap.add_argument('--nqt', type=int, default=4); ap.add_argument('--dense', type=int, default=1); ap.add_argument('--refine', type=int, default=1)
    ap.add_argument('--section-n', type=int, default=192); ap.add_argument('--feed-sign', type=float, default=1.0); ap.add_argument('--null-coating', action='store_true')
    ap.add_argument('--no-probes', action='store_true')
    ap.add_argument('--direct-outer', type=int, default=24, choices=(12, 24, 48), help='outer rule of the direct analytic-inner term; 12 = predecessor path (diagnostic add-back)')
    ap.add_argument('--label', default='provisional', help="only 'provisional' is accepted; any request to label the result qualified is refused")
    a = ap.parse_args(); out = Path(a.out)
    if out.exists(): raise SystemExit('refusing to overwrite ' + str(out))
    try:
        if a.label != 'provisional': raise Refusal("label '%s' refused: this geometry is provisional; no independent matched long-case coated reference exists" % a.label)
        c = json.loads(Path(a.case).read_bytes()); res, arr, _, _ = run(c, a.mesh, a.nq, a.nqt, a.dense, a.refine, a.section_n, a.feed_sign, a.null_coating, not a.no_probes, nqd=a.direct_outer)
    except Refusal as err:
        print(json.dumps(dict(status='REFUSED', reason=str(err)))); sys.exit(2)
    out.mkdir(parents=True); np.savez_compressed(out / 'arrays.npz', **arr)
    (out / 'result.json').write_text(json.dumps(res, indent=1, allow_nan=False) + '\n')
    print(json.dumps(dict(status='SOLVED (unqualified prototype)', direct_outer_rule=res['direct_outer_rule'], Z_ohm=res['Z_ohm'], P_accepted_W=res['P_accepted_W'], passive=res['passive'], cond2=res['cond2'], reciprocity=res['reciprocity_asymmetry'], seconds=res['timing_s']['total'], rss_GiB=res['peak_rss_GiB'])))
