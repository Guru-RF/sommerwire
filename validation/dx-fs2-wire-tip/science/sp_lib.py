"""Short-panel diagnostic library. Uses the UNCHANGED predecessor operator (oc_solver.fill / correction / section_table, ogr_kernels.Tables,
byte copies) on the witness fixture: straight horizontal wire, axis height zc, centre impressed-field support of FIXED physical width g.
Differences from the predecessor wb_1d.py are confined to bookkeeping: arbitrary node positions, and the feed weights are the exact
integrals of the hat functions against the indicator of |x| < g/2 (clipped analytically; equal to wb_1d.py whenever the support is a whole
number of panels). Peak phasors exp(+jwt)."""
import json, sys
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parent))
import oc_solver as S, ogr_kernels as KN
EPS0 = KN.EPS0
def hat_feed(x, g):
    """b_j = (1/g) Int_{-g/2}^{g/2} f_j(x) dx for interior hats f_j on nodes x (exact)."""
    n = len(x) - 1; b = np.zeros(n - 1)
    def seg(x0, x1, v0, v1, lo, hi):      # integral of the linear function (v0 at x0, v1 at x1) over [x0,x1] ∩ [lo,hi]
        A = max(x0, lo); B = min(x1, hi)
        if B <= A: return 0.0
        f = lambda t: v0 + (v1 - v0) * (t - x0) / (x1 - x0)
        return (f(A) + f(B)) / 2 * (B - A)
    for j in range(n - 1):
        b[j] = (seg(x[j], x[j + 1], 0., 1., -g / 2, g / 2) + seg(x[j + 1], x[j + 2], 1., 0., -g / 2, g / 2)) / g
    return b
def wire_mesh(x, zc, a):
    nodes = np.stack((x, np.full_like(x, zc)), 1); d = np.diff(nodes, axis=0); Ls = np.hypot(d[:, 0], d[:, 1]); t = d / Ls[:, None]
    return dict(nodes=nodes, L=Ls, t=t, r0=nodes[:-1], rad=np.full(len(Ls), a), nrad=len(Ls))
def tables(c, dense=1, refine=1):
    L = c['L_mm'] * 1e-3; zc = c['axis_z_mm'] * 1e-3
    return KN.Tables(c['frequency_Hz'], c['soil_epsr'], c['soil_sigma'], rho_max=L + .25, zeta_min=min(2 * zc, .003), zeta_max=2 * zc + .3, dense=dense, refine=refine)
def cc_of(c, coating):
    return dict(radial=dict(core_radius_m=c['a_mm'] * 1e-3, jacket_radius_m=c['b_mm'] * 1e-3, jacket_epsr=c.get('jacket_epsr', 1.0), jacket_tand=c.get('jacket_tand', 0.0), coating=coating))
def blocks(c, x, tab, coating='section', nq=12, nqt=4, nqd=24, section_n=192):
    zc = c['axis_z_mm'] * 1e-3; a = c['a_mm'] * 1e-3; m = wire_mesh(x, zc, a); cc = cc_of(c, coating)
    parts = S.fill(m, cc, tab, nq, nqt, nqd=nqd); sect = S.section_table(cc, tab.K, section_n); Zc, per = S.correction(m, cc, sect, tab.w)
    return m, dict(direct=parts['direct'], image=parts['image'], remainder=parts['remainder'], section=Zc), per, sect
def solve(Z, b):
    I = np.linalg.solve(Z, b.astype(complex)); return I, b @ I
def uniform(c, n):
    L = c['L_mm'] * 1e-3; return np.linspace(-L / 2, L / 2, n + 1)
def pk(z):
    z = np.asarray(z); return np.stack((z.real, z.imag), -1).tolist()
