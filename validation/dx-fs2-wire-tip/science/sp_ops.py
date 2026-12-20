"""Operators on the witness fixture: L = archived candidate (local section correction), S = diagnostic successor in which ONLY the section
correction block is replaced by its longitudinal-wavenumber-resolved form  Zs = (1/jw) D^T W[dphat(kap)] D / (2 pi eps0)  (sp_modal).
direct / image / remainder blocks are the unchanged predecessor fill (q24 direct outer rule, 12-point elsewhere, default tables)."""
import json, sys
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parent))
import sp_lib as B, sp_modal as MD, oc_solver as S
EPS0 = MD.EPS0; HERE = Path(__file__).resolve().parent
def card(name): return json.loads((HERE / 'cards' / (name + '.json')).read_bytes())
def geom(c): return c['a_mm'] * 1e-3, c['b_mm'] * 1e-3, c['axis_z_mm'] * 1e-3
def ejK(c, tab, coated=None):
    coated = c['jacket'] if coated is None else coated
    return (c.get('jacket_epsr', 1.0) * (1 - 1j * c.get('jacket_tand', 0.0)) if coated else 1.0), tab.K
_SYM = {}
def symbol(c, tab, coated=None, **kw):
    a, b, h = geom(c); ej, K = ejK(c, tab, coated); key = (a, b, h, complex(ej), complex(K), tuple(sorted(kw.items())))
    if key not in _SYM: _SYM[key] = MD.Symbol(a, b, h, ej, K, **kw)
    return _SYM[key]
def Dmat(x):
    n = len(x) - 1; Ls = np.diff(x); D = np.zeros((n, n - 1)); j = np.arange(n - 1); D[j, j] = 1 / Ls[:-1]; D[j + 1, j] = -1 / Ls[1:]; return D
def Zspec(fun, x, w, **kw):
    D = Dmat(x); W = MD.W_spectral(fun, x, **kw); return D.T @ W @ D / (2 * np.pi * EPS0) / (1j * w), W
def metrics(Z, b):
    I, Y = B.solve(Z, b); X = (Z - Z.conj().T) / 2j; H = (Z + Z.conj().T) / 2; ex = np.linalg.eigvalsh(X); eh = np.linalg.eigvalsh(H); n2 = np.linalg.norm(Z, 2)
    pid = abs((1.0 * np.conj(Y)).real - (I.conj() @ Z @ I).real) / abs(Y.real)
    return I, dict(Y_S=[Y.real, Y.imag], reactance_positive_eigs=int((ex > 0).sum()), reactance_max_eig_over_norm=float(ex.max() / n2), A6=float(-eh.min() / n2), asymmetry=float(np.linalg.norm(Z - Z.T) / np.linalg.norm(Z)),
                   power_identity_rel=float(pid), cond2=float(np.linalg.cond(Z)), residual=float(np.linalg.norm(Z @ I - b) / np.linalg.norm(b)))
def assemble(c, x, tab, coated=None, sym=None, **kw):
    """Blocks for node set x. Returns base (direct+image+remainder), local section block, spectral section block, parts, per, sect."""
    coated = c['jacket'] if coated is None else coated; m, P, per, sect = B.blocks(c, x, tab, 'section' if coated else 'bare-section', **kw)
    Z0 = P['direct'] + P['image'] + P['remainder']; out = dict(parts=P, Z0=Z0, ZL=P['section'], per=per, sect=sect, m=m)
    if sym is not None: out['ZS'], out['W'] = Zspec(sym, x, tab.w)
    return out
def cz(v): return complex(v[0], v[1])
