"""Independent longitudinal-wavenumber witness for the scalar-potential (charge) operator of a coated round conductor over a half-space.

Problem solved (quasi-static in the cross-section, published mathematics only): charge and potential vary as exp(j kap x) along the wire.
(grad_t^2 - kap^2) phi = 0 in the jacket (a < rho < b, permittivity eps_j) and in the air outside; phi = 1 on the PEC core rho = a;
the soil half-space is represented by its exact quasi-static image, phi_air = psi(y, z) - K psi(y, -z), K = (eps_c - 1)/(eps_c + 1)
(Kelvin image for a dielectric half-space; it holds for every source distribution in air and hence for every kap).
Discretisation (DISTINCT from the panel boundary-element section solver ogr_section.py): cylindrical harmonics about the wire axis,
    jacket: sum_m [al_m I_m(kap rho)/I_m(kap b) + be_m K_m(kap rho)/K_m(kap b)] cos(m phi)
    air   : sum_n ga_n [K_n(kap rho)/K_n(kap b) cos(n phi) - K * (mirror multipole)],
the mirror multipoles are re-expanded on the circle rho = b by trapezoidal (spectrally accurate) azimuthal projection; a second,
analytic route through Graf's addition theorem (DLMF 10.23.7 / 10.44.3: K_n(w) cos(n chi) = sum_k K_{n+k}(u) I_k(v) cos(k alpha)) is
used as a cross-check. Result: phat(kap) = 2 pi eps0 * phi_core / q_free (q_free = free charge per unit length on the core).
The thin-wire operator of the candidate has the continuum symbol phat_tw(kap) = K0(kap a) - K K0(2 h kap) (reduced kernel, axis image).
dphat(kap) = phat - phat_tw; its kap -> 0 limit is the local section correction of the candidate (ogr_section: dphat)."""
import numpy as np
from scipy.special import ive, kve, k0 as K0f
EPS0 = 8.8541878128e-12
def lI(m, x): return np.log(ive(m, x)) + x
def lK(m, x): return np.log(kve(m, x)) - x
def mirror_T(kap, b, h, M, nphi=1024):
    """Tt[m, n]: cos(m phi) coefficient on rho = b of the mirrored multipole n, K_n(kap rho')/K_n(kap b) cos(n phi')."""
    ph = (np.arange(nphi) + .5) * 2 * np.pi / nphi; y = b * np.sin(ph); z = h - b * np.cos(ph)
    rp = np.hypot(y, h + z); cp = (h + z) / rp; php = np.arctan2(y / rp, cp); n = np.arange(M + 1)
    val = np.exp(lK(n[None, :], kap * rp[:, None]) - lK(n[None, :], kap * b)) * np.cos(n[None, :] * php[:, None])
    m = np.arange(M + 1); C = np.cos(m[:, None] * ph[None, :]) * (2.0 / nphi); C[0] /= 2; return C @ val
def mirror_T_graf(kap, b, h, M):
    """Same matrix from Graf's addition theorem (analytic); u = 2 h kap, v = kap b."""
    T = np.zeros((M + 1, M + 1)); u = 2 * h * kap; v = kap * b
    for n in range(M + 1):
        for m in range(M + 1):
            s = np.exp(lK(n + m, u) + lI(m, v) - lK(n, v)) + np.exp(lK(abs(n - m), u) + lI(m, v) - lK(n, v)); T[m, n] = s / 2 if m == 0 else s
    return T
def solve(kap, a, b, h, eps_j, K, M=40, nphi=1024, graf=False, full=False):
    m = np.arange(M + 1); xa, xb = kap * a, kap * b
    iR = np.exp(lI(m, xa) - lI(m, xb)); kR = np.exp(lK(m, xa) - lK(m, xb))
    dI = kap * (np.exp(lI(np.abs(m - 1), xb) - lI(m, xb)) - m / xb); dK = kap * (-np.exp(lK(np.abs(m - 1), xb) - lK(m, xb)) - m / xb)      # log-derivatives at rho = b
    T = mirror_T_graf(kap, b, h, M) if graf else mirror_T(kap, b, h, M, nphi); n = M + 1; A = np.zeros((3 * n, 3 * n), complex); r = np.zeros(3 * n, complex)
    ia, ib, ig = np.arange(n), n + np.arange(n), 2 * n + np.arange(n)
    A[ia, ia] = iR; A[ia, ib] = kR; r[0] = 1                                              # phi = 1 on the core
    A[ib, ia] = 1; A[ib, ib] = 1; A[np.ix_(ib, ig)] = -np.eye(n) + K * T                  # phi continuous at b
    A[ig, ia] = eps_j * dI; A[ig, ib] = eps_j * dK; A[np.ix_(ig, ig)] = -np.diag(dK) + K * T * dI[:, None]      # D_rho continuous at b
    s = np.linalg.solve(A, r); al, be, ga = s[:n], s[n:2 * n], s[2 * n:]
    dIa0 = kap * np.exp(lI(1, xa) - lI(0, xb)); dKa0 = -kap * np.exp(lK(1, xa) - lK(0, xb))      # d/drho at rho = a of the m = 0 normalised functions
    qhat = -eps_j * a * (al[0] * dIa0 + be[0] * dKa0)                                   # q_free / (2 pi eps0)
    phat = 1 / qhat
    return (phat, dict(al=al, be=be, ga=ga, kap=kap, a=a, b=b, h=h, M=M)) if full else phat
def phat_tw(kap, a, h, K): return K0f(kap * a) - K * K0f(2 * h * kap)
def soil_loss_integral(sol, eps_c, K, nphi=240, nr=30, panels=14):
    """Independent dissipation: Int over the soil of (|grad_t phi|^2 + kap^2 |phi|^2) dA with phi_soil = (1 - K) psi_src (transmitted
    quasi-static potential), psi_src = sum ga_n K_n(kap rho)/K_n(kap b) cos(n phi). Returned per unit (phi_core = 1 V)."""
    kap, b, h, M, ga = sol['kap'], sol['b'], sol['h'], sol['M'], sol['ga']; n = np.arange(M + 1)
    xg, wg = np.polynomial.legendre.leggauss(nphi); ph = xg * np.pi / 2; wph = wg * np.pi / 2; xr, wr = np.polynomial.legendre.leggauss(nr)
    edges = np.concatenate(([0.], np.geomspace(.05 * h, max(40 / kap, 60 * h), panels))); tot = 0.0
    for p0, w0 in zip(ph, wph):
        r0 = h / np.cos(p0)
        for e0, e1 in zip(edges[:-1], edges[1:]):
            rho = r0 + (e0 + e1) / 2 + (e1 - e0) / 2 * xr; w = wr * (e1 - e0) / 2; x = kap * rho[:, None]
            rat = np.exp(lK(n[None, :], x) - lK(n[None, :], kap * b)); ratm = np.exp(lK(np.abs(n - 1)[None, :], x) - lK(n[None, :], kap * b))
            f = (rat * ga[None, :] * np.cos(n * p0)[None, :]).sum(1); dfr = ((-kap * ratm - n[None, :] / rho[:, None] * rat) * ga[None, :] * np.cos(n * p0)[None, :]).sum(1)
            dfp = (rat * ga[None, :] * (-n * np.sin(n * p0))[None, :]).sum(1) / rho
            tot += w0 * (w * rho * (abs(dfr) ** 2 + abs(dfp) ** 2 + kap ** 2 * abs(f) ** 2)).sum()
    return abs(1 - K) ** 2 * tot
def jacket_loss_integral(sol, nr=60):
    kap, a, b, M, al, be = sol['kap'], sol['a'], sol['b'], sol['M'], sol['al'], sol['be']; n = np.arange(M + 1); xr, wr = np.polynomial.legendre.leggauss(nr); rho = (a + b) / 2 + (b - a) / 2 * xr; w = wr * (b - a) / 2
    x = kap * rho[:, None]; fi = np.exp(lI(n[None, :], x) - lI(n[None, :], kap * b)); fk = np.exp(lK(n[None, :], x) - lK(n[None, :], kap * b))
    fim = np.exp(lI(np.abs(n - 1)[None, :], x) - lI(n[None, :], kap * b)); fkm = np.exp(lK(np.abs(n - 1)[None, :], x) - lK(n[None, :], kap * b))
    f = al[None, :] * fi + be[None, :] * fk; dfr = al[None, :] * (kap * fim - n[None, :] / rho[:, None] * fi) + be[None, :] * (-kap * fkm - n[None, :] / rho[:, None] * fk)
    e = np.where(n == 0, 2 * np.pi, np.pi)[None, :]      # azimuthal orthogonality
    return float((w * rho * ((abs(dfr) ** 2 + (kap ** 2 + (n[None, :] / rho[:, None]) ** 2) * abs(f) ** 2) * e).sum(1)).sum())
class Symbol:
    """phat_true(kap), phat_tw(kap) and dphat = true - tw tabulated on a log grid; interpolation cubic in log kap (real and imaginary parts)."""
    def __init__(s, a, b, h, eps_j, K, kmin=0.25, kmax=2.5e5, n=280, M=40):
        from scipy.interpolate import CubicSpline
        s.a, s.b, s.h, s.eps_j, s.K = a, b, h, eps_j, K; s.k = np.geomspace(kmin, kmax, n); s.true = np.array([solve(k, a, b, h, eps_j, K, M) for k in s.k]); s.tw = phat_tw(s.k, a, h, K)
        s.d = s.true - s.tw; lk = np.log(s.k); s._d = (CubicSpline(lk, s.d.real), CubicSpline(lk, s.d.imag)); s._t = (CubicSpline(lk, s.true.real), CubicSpline(lk, s.true.imag))
    def _ev(s, sp, kap): lk = np.log(np.clip(kap, s.k[0], s.k[-1])); return sp[0](lk) + 1j * sp[1](lk)
    def __call__(s, kap): return s._ev(s._d, kap)
    def total(s, kap): return s._ev(s._t, kap)
def panel_F(x, k):
    return (np.exp(-1j * k[:, None] * x[None, 1:]) - np.exp(-1j * k[:, None] * x[None, :-1])) / (-1j * k[:, None])
def W_spectral(fun, x, dk=4.0, kmax=1.2e5, chunk=4000):
    """W_pq = (1/pi) Int_0^inf fun(kap) Re[F_p conj(F_q)] dkap, F_p = Int_panel exp(-j kap x) dx; midpoint rule in kap (step dk, cut at kmax).
    fun is an even complex symbol. A constant fun reproduces the local operator, W -> const * L_p delta_pq, up to the cut."""
    n = len(x) - 1; W = np.zeros((n, n), complex)
    for k0_ in np.arange(0, kmax, dk * chunk):
        k = k0_ + (np.arange(chunk) + .5) * dk; k = k[k < kmax]; F = panel_F(x, k); d = np.asarray(fun(k), complex)
        W += dk / np.pi * (((F.T * d.real[None, :]) @ F.conj()).real + 1j * ((F.T * d.imag[None, :]) @ F.conj()).real)
    return W
def onset_quotient(Ls, a, h, K, d0, terms=400):
    """Rayleigh quotient of the panel-alternating charge on an infinite uniform mesh under the LOCAL candidate symbol
    Re[K0(kap a) - K K0(2 h kap) + dphat(0)]: Fourier content at kap_k = (2k+1) pi / Ls with weights 8/(pi^2 (2k+1)^2)."""
    k = np.arange(terms); kap = (2 * k + 1) * np.pi / Ls; return float((8 / (np.pi ** 2 * (2 * k + 1) ** 2) * (phat_tw(kap, a, h, K) + d0).real).sum())
