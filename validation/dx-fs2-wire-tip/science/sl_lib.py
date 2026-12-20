"""Sloped fixture, candidate side. The wire axis is the SAME polyline as in the 3-D witness card (axis_pts_mm, mirrored in x). Panels are uniform
per straight piece with nodes on every vertex; the unchanged predecessor blocks (oc_solver.fill: direct q24, image, remainder) are evaluated on the
actual polyline. Operators:
  L      old candidate: local 2-D section correction at each panel's own height (oc_solver.correction, unchanged).
  S      slowly-varying extension of the wavenumber-resolved correction on the arclength s:
             W_pq = (1/pi) Int dphat(kap; h(s_mid)) Re[F_p conj F_q] dkap,   s_mid = (s_p + s_q)/2 (panel centres),   F_p = Int_panel exp(-j kap s) ds
         i.e. the Weyl (midpoint) quantisation of the height-dependent symbol dphat(kap; h) = phat_true(kap; h) - [K0(kap a) - K K0(2 h kap)].
         W is symmetric by construction (transpose reciprocity). dphat(kap; h) is tabulated at Nh heights (geometric in the jacket gap) and
         interpolated linearly in log(gap); Nh is an independent resolution parameter.
  Smean  control: endpoint-symmetrised symbol, W_pq = [W^(h_p)_pq + W^(h_q)_pq]/2.
  Savg   deliberately distinct control: one symbol at the arclength-mean height.
Approximations of S (see METHOD.md): locally level uniform wire in the transverse problem (slope^2 neglected, cross-section taken vertical),
first order in the height gradient over the range of the correction kernel (a few h), no end or bend term, quasi-static Kelvin image."""
import json, sys
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parent))
import sp_lib as B, sp_modal as MD, sp_ops as O, oc_solver as S, ogr_kernels as KN
EPS0 = MD.EPS0
def arm(c): return np.array(c['axis_pts_mm'], float) * 1e-3
def build(c, N, reverse=False, left=None):
    """Nodes (x, z) of the whole wire and arclength s (0 at x = 0). left: optional different arm polyline for x < 0 (candidate-only asymmetry test)."""
    def half(P):
        ell = c['L_mm'] * 1e-3 / N; xs = [P[0]]
        for p0, p1 in zip(P[:-1], P[1:]):
            n = max(1, int(round(np.hypot(*(p1 - p0)) / ell))); xs += [p0 + (p1 - p0) * k / n for k in range(1, n + 1)]
        return np.array(xs)
    R = half(arm(c)); Lf = half(arm(c) if left is None else np.array(left, float) * 1e-3); Lf = Lf[::-1] * np.array([-1., 1.]); nodes = np.vstack((Lf[:-1], R))
    if reverse: nodes = nodes[::-1].copy()
    d = np.diff(nodes, axis=0); Ls = np.hypot(d[:, 0], d[:, 1]); s = np.concatenate(([0], np.cumsum(Ls))); i0 = int(np.argmin(abs(nodes[:, 0]))); s = s - s[i0]
    m = dict(nodes=nodes, L=Ls, t=d / Ls[:, None], r0=nodes[:-1], rad=np.full(len(Ls), c['a_mm'] * 1e-3), nrad=len(Ls)); return m, s
def tables(c, dense=1, refine=1):
    z = arm(c)[:, 1]; return KN.Tables(c['frequency_Hz'], c['soil_epsr'], c['soil_sigma'], rho_max=c['L_mm'] * 1e-3 + .25, zeta_min=min(2 * z.min(), .003), zeta_max=2 * z.max() + .3, dense=dense, refine=refine)
def height_grid(c, Nh):
    b = c['b_mm'] * 1e-3; z = arm(c)[:, 1]; g0, g1 = z.min() - b, z.max() - b
    return np.array([g0]) if g1 - g0 < 1e-12 else np.geomspace(g0, g1, Nh)
_SY = {}
def sym_at(c, tab, gap):
    a, b = c['a_mm'] * 1e-3, c['b_mm'] * 1e-3; ej, K = O.ejK(c, tab); key = (a, b, round(float(gap), 12), complex(ej), complex(K))
    if key not in _SY: _SY[key] = MD.Symbol(a, b, b + float(gap), ej, K)
    return _SY[key]
def hat_weights(gaps, g):
    """Linear-in-log interpolation weights of values g (any shape) on the grid gaps -> array (len(gaps),) + g.shape."""
    if len(gaps) == 1: return np.ones((1,) + g.shape)
    lg = np.log(gaps); x = np.clip(np.log(g), lg[0], lg[-1]); i = np.clip(np.searchsorted(lg, x) - 1, 0, len(gaps) - 2); t = (x - lg[i]) / (lg[i + 1] - lg[i]); w = np.zeros((len(gaps),) + g.shape)
    for k in range(len(gaps)): w[k] = np.where(i == k, 1 - t, 0) + np.where(i + 1 == k, t, 0)
    return w
def W_family(c, tab, s, gaps, **kw):
    return [MD.W_spectral(sym_at(c, tab, g), s, **kw) for g in gaps]
def operators(c, m, s, tab, Nh=16, nqd=24, controls=True, **kw):
    b = c['b_mm'] * 1e-3; w = tab.w; cc = B.cc_of(c, 'section' if c['jacket'] else 'bare-section'); parts = S.fill(m, cc, tab, 12, 4, nqd=nqd); sect = S.section_table(cc, tab.K); ZL, per = S.correction(m, cc, sect, w)
    Z0 = parts['direct'] + parts['image'] + parts['remainder']; gaps = height_grid(c, Nh); Wk = W_family(c, tab, s, gaps, **kw); D = O.Dmat(s); zc = (m['nodes'][:-1, 1] + m['nodes'][1:, 1]) / 2; sc = (s[:-1] + s[1:]) / 2
    zmid = np.interp((sc[:, None] + sc[None, :]) / 2, s, m['nodes'][:, 1]); lam = hat_weights(gaps, zmid - b); W = sum(lam[k] * Wk[k] for k in range(len(gaps))); f = lambda W_: D.T @ W_ @ D / (2 * np.pi * EPS0) / (1j * w)
    out = dict(Z0=Z0, ZL=ZL, ZS=f(W), parts=parts, D=D, gaps=gaps, panel_z=zc)
    if controls and len(gaps) > 1:
        lp = hat_weights(gaps, zc - b); out['ZSmean'] = f(sum(.5 * (lp[k][:, None] + lp[k][None, :]) * Wk[k] for k in range(len(gaps))))
        zbar = float((zc * m['L']).sum() / m['L'].sum()); out['ZSavg'] = f(MD.W_spectral(sym_at(c, tab, zbar - b), s, **kw)); out['mean_axis_height_m'] = zbar
    return out
def station_currents(c, m, s, I, st_mm):
    If = np.concatenate(([0], I, [0])); P = arm(c); sl = np.concatenate(([0], np.cumsum(np.hypot(*np.diff(P, axis=0).T)))); sx = np.interp(np.array(st_mm) * 1e-3, P[:, 0], sl); return np.interp(sx, s, If.real) + 1j * np.interp(sx, s, If.imag)
