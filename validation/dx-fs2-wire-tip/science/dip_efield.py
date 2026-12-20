"""Derivation-driven exterior polarization dipole (and separate quadrupole diagnostic) field readout for
positive-gap coated/bare wires over a flat lossy half-space.

Physics & conventions (exact match to oc_solver.py, sl_lib.py, sp_modal.py, wb_fem4.py):
  - Peak phasors exp(+j w t), V = 1 V gap excitation, all distances in metres.
  - Continuity: dI/ds + j w q_free = 0  =>  q_free = -(dI/ds)/(j w) on each panel.
  - Baseline oc_solver.efield() already computes the exact 3-D full-wave field of the axis monopole line charge
    q_free(s') and axial current I(s') t_hat(s') over the lossy half-space (direct g(R), quasi-static image -K g(Ri),
    and full-wave Sommerfeld remainders Us, dUp, W, Wz). No monopole or baseline image term is double-counted here.
  - Transverse polarization dipole per unit free charge from sp_modal.solve(kap, a, b, h, eps_j, K):
        d_perp(kap; h) = -phat(kap; h) * gamma_1(kap; h) / (kap * K_1(kap * b))   [m]
    with exact quasi-static limit d_perp(0; h) = lim_{kap->0} (-phat * gamma_1 * b).
    For lossy soil (Re K > 0, Im K < 0), Re(d_perp) < 0 (effective charge centroid pulled downward toward the soil).
  - Local upward transverse normal (invariant under wire path orientation reversal):
        n_perp = sgn(t_x) * (-t_z, 0, t_x)   (or vertical (0, 0, 1) when frame='vertical').
  - Axial-transform-consistent dipole density (mode='dipole_k'):
        p_perp_p = (1 / (pi * L_p)) Int_0^kmax d_perp(kap; h_p) * sum_q q_q Re[F_p(kap) conj(F_q(kap))] dkap
    Strictly linear in complex q (zero conjugation of q), recovers q_p * d_perp(0; h_p) when d_perp is constant in kap,
    recovers d_perp(kap0; h) * q0 * exp(j kap0 s) on an infinite uniform harmonic mode, and naturally rolls off at high
    kap near bends and tips.
  - Quasi-static local dipole control (mode='dipole_qs'):
        p_perp_p = q_p * d_perp(0; h_p).
  - Exact full-wave half-space field of linear dipole density p(s') = (p_x, 0, p_z) = p_perp * n_perp:
        Phi_dip = (1/eps0) Int (p_x d/dx' + p_z d/dz')[g(R) - K g(Ri) + dUp(rho, zeta)] ds'
        A_dip   = j w Int (p_x (g + Us), 0, p_z (g - up)) ds'
        Psi_dip = -j w Int p_x (dW/dx') ds'   (p_z terms cancel identically since dW/dz' === Wz!)
        E_dip   = -j w mu0 A_dip - grad(Phi_dip) - j w mu0 grad_t(Psi_dip)
    Automatically enforces +K image for vertical p_z and -K image for horizontal p_x, plus exact dUp/Us/W remainders.
  - Separate higher-multipole diagnostic (mode='multipole_n2'): adds the exact n=2 traceless transverse quadrupole
    potential (1/2)(d^2/dn'^2 - d^2/dy'^2)[g(R) - K g(Ri)] with q2(kap; h) = 2 phat gamma_2 / (kap^2 K_2(kap b))
    (kept strictly separate from the dipole fix; never conflated with dipole_k).

Explicit asymptotic limits & omitted terms:
  - Valid strictly in air (z > 0) outside the outer cylinder/jacket radius (r_perp > r_outer + margin) and strictly
    positive surface clearance (gap = min(z_axis) - r_outer > 0). Outside-validity points raise ValidityRefusal.
  - Zero-contrast / homogeneous-space limit (eps_j = 1, K = 0): d_perp === 0, q2 === 0, E_dip === 0 identically.
  - Uniform horizontal limit: reproduces exact sp_modal n=1 (and n=2) exterior air field for any rho_perp > b.
  - Omitted by dipole_k: transverse multipoles n >= 2 (quadrupole O((b/rho)^2), octupole O((b/rho)^3)), finite-bend
    3-D curvature coupling, and flat-end-cap 3-D tip fringing within O(b) of |x| = L/2.
"""
import math
import numpy as np

import oc_solver as S
import sp_modal as MD
import sp_ops as O
import sl_lib as SL

MU0 = S.MU0
EPS0 = S.EPS0

class ValidityRefusal(ValueError):
    """Raised when geometry or observer lies outside the valid positive-gap exterior air domain."""
    pass

def _poly_min_dist(nodes, pts):
    """Exact minimum 3-D distance from each point in pts (M, 3) to the polyline segments in nodes (K, 2) [x, z]."""
    pts = np.atleast_2d(np.asarray(pts, float))
    p0 = nodes[:-1]  # (N, 2)
    p1 = nodes[1:]
    v = p1 - p0
    vv = (v * v).sum(axis=1)  # (N,)
    out = np.full(len(pts), np.inf)
    for k, pt in enumerate(pts):
        dx = pt[0] - p0[:, 0]
        dz = pt[2] - p0[:, 1]
        t = np.clip((dx * v[:, 0] + dz * v[:, 1]) / np.maximum(vv, 1e-30), 0.0, 1.0)
        rx = dx - t * v[:, 0]
        rz = dz - t * v[:, 1]
        out[k] = float(np.sqrt(np.min(rx * rx + rz * rz + pt[1] * pt[1])))
    return out

def validate_domain(c, m, pts, delta=2.5e-4, margin_factor=1.05):
    """Fail-closed domain validity check: positive clearance above soil, observer strictly in air outside wire/jacket."""
    pts = np.atleast_2d(np.asarray(pts, float))
    a = c['a_mm'] * 1e-3
    b = c['b_mm'] * 1e-3
    r_out = b if c.get('jacket', True) else a
    z_min_axis = float(m['nodes'][:, 1].min())
    if z_min_axis <= r_out + 1e-9:
        raise ValidityRefusal(f'wire clearance non-positive: min axis z={z_min_axis*1e3:.4f} mm <= r_outer={r_out*1e3:.4f} mm')
    if np.any(pts[:, 2] <= delta):
        bad = pts[pts[:, 2] <= delta][0].tolist()
        raise ValidityRefusal(f'observer not strictly in air (z <= delta={delta*1e3:.3f} mm): {bad}')
    dists = _poly_min_dist(m['nodes'], pts)
    req = margin_factor * r_out + delta
    if np.any(dists <= req):
        idx = int(np.argmin(dists))
        raise ValidityRefusal(
            f'observer {idx} at {pts[idx].tolist()} inside/too close to conductor/jacket: '
            f'dist={dists[idx]*1e3:.4f} mm <= required {req*1e3:.4f} mm (r_outer={r_out*1e3:.4f} mm)'
        )
    return True

_DIP_CACHE = {}

class MultipoleSymbol:
    """Tabulates exact transverse dipole length d_perp(kap; h) [m] and quadrupole moment q2(kap; h) [m^2]
    from sp_modal.solve on a log-spaced kap grid, with cubic-spline interpolation in log(kap)."""
    def __init__(self, a, b, h, eps_j, K, kmin=1e-2, kmax=2.5e4, n=180, M=40):
        from scipy.interpolate import CubicSpline
        self.a, self.b, self.h, self.eps_j, self.K = a, b, h, complex(eps_j), complex(K)
        self.k = np.geomspace(kmin, kmax, n)
        d1 = np.zeros(n, complex)
        q2 = np.zeros(n, complex)
        # Exact zero-contrast short-circuit (also verified directly against MD.solve)
        if abs(self.eps_j - 1.0) == 0.0 and abs(self.K) == 0.0:
            self.d1_vals = d1; self.q2_vals = q2
            self.d1_0 = 0.0j; self.q2_0 = 0.0j
            self._d1 = None; self._q2 = None
            return
        for i, kap in enumerate(self.k):
            phat, sol = MD.solve(float(kap), a, b, h, self.eps_j, self.K, M=M, full=True)
            ga = sol['ga']
            d1[i] = -phat * ga[1] / (kap * float(np.exp(MD.lK(1, kap * b))))
            q2[i] = 2.0 * phat * ga[2] / ((kap ** 2) * float(np.exp(MD.lK(2, kap * b))))
        self.d1_vals = d1; self.q2_vals = q2
        self.d1_0 = complex(d1[0]); self.q2_0 = complex(q2[0])
        lk = np.log(self.k)
        self._d1 = (CubicSpline(lk, d1.real), CubicSpline(lk, d1.imag))
        self._q2 = (CubicSpline(lk, q2.real), CubicSpline(lk, q2.imag))

    def d1(self, kap):
        kap = np.asarray(kap, float)
        if self._d1 is None: return np.zeros(kap.shape, complex)
        lk = np.log(np.clip(kap, self.k[0], self.k[-1]))
        val = self._d1[0](lk) + 1j * self._d1[1](lk)
        return np.where(kap > self.k[-1], 0.0j, val)

    def q2(self, kap):
        kap = np.asarray(kap, float)
        if self._q2 is None: return np.zeros(kap.shape, complex)
        lk = np.log(np.clip(kap, self.k[0], self.k[-1]))
        val = self._q2[0](lk) + 1j * self._q2[1](lk)
        return np.where(kap > self.k[-1], 0.0j, val)

def dip_sym_at(c, tab, gap):
    a, b = c['a_mm'] * 1e-3, c['b_mm'] * 1e-3
    ej, K = O.ejK(c, tab)
    key = (a, b, round(float(gap), 12), complex(ej), complex(K))
    if key not in _DIP_CACHE:
        _DIP_CACHE[key] = MultipoleSymbol(a, b, b + float(gap), ej, K)
    return _DIP_CACHE[key]

def panel_moments(c, m, s, I, tab, mode='dipole_k', Nh=16, dk=4.0, kmax=2.0e4):
    """Compute complex panel-averaged transverse dipole density p_perp [C] (and quadrupole q2_dens [C*m] if requested)
    from the solved current I (UNCHANGED from the port solve!).
    Linear in complex I / q with zero conjugation of q."""
    Ifull = np.concatenate(([0.0j], np.asarray(I, complex), [0.0j]))
    L = m['L']
    dI = (Ifull[1:] - Ifull[:-1]) / L
    q = -dI / (1j * tab.w)  # free linear charge density C/m on each panel

    if mode == 'baseline':
        return np.zeros(len(L), complex), np.zeros(len(L), complex)

    b = c['b_mm'] * 1e-3
    gaps = SL.height_grid(c, Nh)
    syms = [dip_sym_at(c, tab, float(gg)) for gg in gaps]
    zc = 0.5 * (m['nodes'][:-1, 1] + m['nodes'][1:, 1])
    lp = SL.hat_weights(gaps, zc - b)  # (Nh, N)

    if mode == 'dipole_qs':
        d1_h = np.array([sym.d1_0 for sym in syms])  # (Nh,)
        d1_p = d1_h @ lp  # (N,)
        return q * d1_p, np.zeros(len(L), complex)

    # Consistent axial Fourier transform:
    # p_perp_p = (1 / (pi * L_p)) Int_0^kmax d1(kap; h_p) * sum_q q_q Re[F_p(kap) conj(F_q(kap))] dkap
    # Note: Re[F_p F_q*] = Fc_p Fc_q + Fs_p Fs_q; multiplying by complex q_q preserves exact complex linearity!
    n = len(L)
    p_perp = np.zeros(n, complex)
    q2_dens = np.zeros(n, complex)
    want_q2 = (mode == 'multipole_n2')
    chunk = 2000
    for k0_ in np.arange(0.0, kmax, dk * chunk):
        k = k0_ + (np.arange(chunk) + 0.5) * dk
        k = k[k < kmax]
        F = MD.panel_F(s, k)  # (nk, n)
        Fc, Fs = F.real, F.imag
        # Exact complex-linear projection: qc(k) = Fc @ q, qs(k) = Fs @ q
        qc = Fc @ q  # (nk,) complex
        qs = Fs @ q  # (nk,) complex
        # For each panel p: sum_q q_q Re[F_p F_q*] = Fc[:, p] * qc + Fs[:, p] * qs
        proj = Fc * qc[:, None] + Fs * qs[:, None]  # (nk, n) complex
        d1_hk = np.array([sym.d1(k) for sym in syms])  # (Nh, nk)
        d1_pk = d1_hk.T @ lp  # (nk, n)
        p_perp += (dk / np.pi) * (d1_pk * proj).sum(axis=0) / L
        if want_q2:
            q2_hk = np.array([sym.q2(k) for sym in syms])
            q2_pk = q2_hk.T @ lp
            q2_dens += (dk / np.pi) * (q2_pk * proj).sum(axis=0) / L
    return p_perp, q2_dens

def _tab_ev_and_derivs(tab, name, rho, zeta):
    """Evaluate smooth Sommerfeld table `name` and its exact partial derivatives d/drho and d/dzeta."""
    rho = np.asarray(rho, float); zeta = np.asarray(zeta, float)
    if rho.size and (rho.max() > tab.lim[0] or zeta.min() < tab.lim[1] or zeta.max() > tab.lim[2]):
        raise ValueError('kernel table domain exceeded')
    u = np.log(rho.ravel() + tab.r0); v = np.log(zeta.ravel())
    sr, si = tab.sp[name]
    val = (sr.ev(u, v) + 1j * si.ev(u, v)).reshape(rho.shape)
    du = (sr.ev(u, v, dx=1, dy=0) + 1j * si.ev(u, v, dx=1, dy=0)).reshape(rho.shape)
    dv = (sr.ev(u, v, dx=0, dy=1) + 1j * si.ev(u, v, dx=0, dy=1)).reshape(rho.shape)
    return val, du / (rho + tab.r0), dv / zeta

def efield_dipole(c, m, s, I, tab, pts, mode='dipole_k', frame='normal', delta=2.5e-4, delta_dip=1.0e-5,
                  Nh=16, dk=4.0, kmax=2.0e4, fault=None, include_fullwave_dip=True, check_validity=True):
    """Evaluate exterior air E-field (V/m) at pts (M, 3) in metres.
    Modes:
      'baseline'     : exact unchanged oc_solver.efield() thin-wire monopole + axial current field.
      'dipole_k'     : baseline + derivation-driven axial-transform-consistent polarization dipole.
      'dipole_qs'    : baseline + quasi-static (kap -> 0) local polarization dipole.
      'multipole_n2' : separate diagnostic: dipole_k + exact n=2 transverse quadrupole.
    Frames:
      'normal'   : local upward transverse normal n_perp = sgn(t_x) * (-t_z, 0, t_x) (orientation-reversal invariant).
      'vertical' : pure vertical (0, 0, 1) control.
    Planted faults (for verification controls only; default None):
      'flip_dipole_sign' : negates induced dipole density p_perp -> -p_perp.
      'flip_image_sign'  : flips the vertical image dipole sign (+K -> -K, wrong monopole-like sign).
      'disable_dipole'   : forces p_perp = 0 (must recover baseline identically).
    """
    pts = np.atleast_2d(np.asarray(pts, float))
    if check_validity:
        validate_domain(c, m, pts, delta=delta)

    # 1. Exact unchanged baseline field (monopole + axial current)
    E_base = S.efield(m, I, tab, pts, delta=delta)
    if mode == 'baseline' or fault == 'disable_dipole':
        return E_base

    # 2. Panel dipole (and optional quadrupole) densities
    p_perp, q2_dens = panel_moments(c, m, s, I, tab, mode=mode, Nh=Nh, dk=dk, kmax=kmax)
    if fault == 'flip_dipole_sign':
        p_perp = -p_perp
        q2_dens = -q2_dens

    # Upward transverse normal n_perp per panel (invariant under path reversal!)
    t = m['t']; L = m['L']
    if frame == 'normal':
        sgn_tx = np.where(t[:, 0] >= 0.0, 1.0, -1.0)
        nx = sgn_tx * (-t[:, 1])
        nz = sgn_tx * (t[:, 0])
    elif frame == 'vertical':
        nx = np.zeros(len(L))
        nz = np.ones(len(L))
    else:
        raise ValueError('unknown frame: ' + str(frame))

    px_panel = p_perp * nx
    pz_panel = p_perp * nz

    # 16-point Gauss-Legendre along each panel (identical to oc_solver.efield)
    w_, k0, K = tab.w, tab.k0, tab.K
    u, wg = S._gl(16)
    xs = (m['r0'][:, 0][:, None] + u[None, :] * (L * t[:, 0])[:, None]).ravel()
    zs = (m['r0'][:, 1][:, None] + u[None, :] * (L * t[:, 1])[:, None]).ravel()
    ws = (wg[None, :] * L[:, None]).ravel()
    px = np.repeat(px_panel, len(u))
    pz = np.repeat(pz_panel, len(u))
    want_q2 = (mode == 'multipole_n2')
    if want_q2:
        q2v = np.repeat(q2_dens, len(u))
        nxv = np.repeat(nx, len(u))
        nzv = np.repeat(nz, len(u))

    img_z_sign = -1.0 if fault == 'flip_image_sign' else +1.0

    def dip_pots(p):
        ux = p[0] - xs
        uy = p[1]
        rho = np.hypot(ux, uy)
        uz = p[2] - zs
        zeta = p[2] + zs
        R = np.sqrt(rho * rho + uz * uz)
        Ri = np.sqrt(rho * rho + zeta * zeta)
        g = np.exp(-1j * k0 * R) / (4.0 * np.pi * R)
        gi = np.exp(-1j * k0 * Ri) / (4.0 * np.pi * Ri)
        fac_d = (1.0 + 1j * k0 * R) / (R * R)
        fac_i = (1.0 + 1j * k0 * Ri) / (Ri * Ri)

        # Source derivatives d/dx' and d/dz' of [g(R) - K g(Ri) + dUp(rho, zeta)]
        dg_dxp = ux * fac_d * g
        dg_dzp = uz * fac_d * g
        dgi_dxp = -K * ux * fac_i * gi
        dgi_dzp = img_z_sign * K * zeta * fac_i * gi

        dUp_val, dUp_drho, dUp_dzeta = _tab_ev_and_derivs(tab, 'dUp', rho, zeta)
        inv_rho = np.where(rho > 1e-15, ux / np.maximum(rho, 1e-15), 0.0)
        dUp_dxp = -inv_rho * dUp_drho
        dUp_dzp = img_z_sign * dUp_dzeta

        phi_d = (ws * (px * (dg_dxp + dgi_dxp + dUp_dxp) + pz * (dg_dzp + dgi_dzp + dUp_dzp))).sum() / EPS0

        if want_q2:
            # Exact n=2 traceless transverse quadrupole (1/2)(d^2/dn'^2 - d^2/dy'^2)[g(R) - K g(Ri)]
            # For unit normal n=(nx, 0, nz), un_d = nx*ux + nz*uz, un_i = nx*ux - nz*zeta (image normal has flipped z!).
            # Wait: let's check exact second directional derivative d^2/dn'^2 (1/R) = (3*(n.(r-r'))^2 - R^2)/R^5;
            # minus d^2/dy'^2 (1/R) = (3*uy^2 - R^2)/R^5 => 3*((n.(r-r'))^2 - uy^2)/R^5!
            # For image Ri^2 = (x-x')^2 + y^2 + (z+z')^2, dRi/dn' = (-nx*ux + nz*zeta)/Ri => (dRi/dn')^2 = (nx*ux - nz*zeta)^2/Ri^2!
            # Notice at nx=0, nz=1: (0 - zeta)^2 = zeta^2 = (z+z')^2, exact match to -K * 3*(zeta^2 - y^2)/(2 * 4 pi Ri^5)!
            un_d = nxv * ux + nzv * uz
            un_i = nxv * ux - nzv * zeta
            # Full-wave static+dynamic factor for 1/R^5: (3 + 3 j k0 R - k0^2 R^2) * g / R^4
            qfac_d = (3.0 + 3.0j * k0 * R - (k0 * R) ** 2) * g / (R ** 4)
            qfac_i = (3.0 + 3.0j * k0 * Ri - (k0 * Ri) ** 2) * gi / (Ri ** 4)
            phi_q = 0.5 * (ws * q2v * ((un_d * un_d - uy * uy) * qfac_d - K * (un_i * un_i - uy * uy) * qfac_i)).sum() / EPS0
            phi_d = phi_d + phi_q

        if include_fullwave_dip:
            up = -K * gi + dUp_val
            us = tab.ev('Us', rho, zeta)
            Ax_d = 1j * w_ * (ws * px * (g + us)).sum()
            Az_d = 1j * w_ * (ws * pz * (g - up)).sum()
            _, W_drho, _ = _tab_ev_and_derivs(tab, 'W', rho, zeta)
            W_dxp = -inv_rho * W_drho
            psi_d = -1j * w_ * (ws * px * W_dxp).sum()
        else:
            Ax_d = 0.0j; Az_d = 0.0j; psi_d = 0.0j
        return Ax_d, Az_d, phi_d, psi_d

    E_dip = np.zeros_like(E_base)
    dd = float(delta_dip)
    for idx, p in enumerate(pts):
        Ax_d, Az_d, _, _ = dip_pots(p)
        Ed = np.array([-1j * w_ * MU0 * Ax_d, 0.0j, -1j * w_ * MU0 * Az_d], complex)
        for i in range(3):
            e_vec = np.zeros(3); e_vec[i] = dd
            hi = dip_pots(p + e_vec); lo = dip_pots(p - e_vec)
            Ed[i] -= (hi[2] - lo[2]) / (2.0 * dd)
            if i < 2 and include_fullwave_dip:
                Ed[i] -= 1j * w_ * MU0 * (hi[3] - lo[3]) / (2.0 * dd)
        E_dip[idx] = Ed
    return E_base + E_dip

def efield_patch(c, m, s, I, tab, probes_mm, n_near=7, **kw):
    """Evaluate fixed small surface-patch E-field on the EXACT SAME physical supports, normals,
    and 4x4 Gauss-Legendre quadrature as wb_fem4.py:
      - Near probes (i < n_near): 2.0 x 2.0 mm (half-width 1.0 mm)
      - Far probes (i >= n_near): 10.0 x 10.0 mm (half-width 5.0 mm)
      - On y = 0 (symy): patch in x-z plane at y = 0+ (normal +y)
      - Off y = 0: horizontal patch at z = z0 (normal +z)
    Returns complex array (len(probes_mm), 3) in V/m."""
    gx4, gw4 = np.polynomial.legendre.leggauss(4)
    all_pts = []
    weights = []
    for i, p in enumerate(probes_mm):
        x0, y0, z0 = p
        hw = 1.0 if i < n_near else 5.0
        on_symy = (abs(y0) < 1e-12)
        for u1, w1 in zip(gx4, gw4):
            for u2, w2 in zip(gx4, gw4):
                if on_symy:
                    pt = [x0 + hw * u1, 0.0, z0 + hw * u2]
                else:
                    pt = [x0 + hw * u1, y0 + hw * u2, z0]
                all_pts.append(pt)
                weights.append(w1 * w2)
    pts_m = np.array(all_pts, float) * 1e-3
    E_all = efield_dipole(c, m, s, I, tab, pts_m, **kw)
    w_arr = np.array(weights, float).reshape(len(probes_mm), 16)
    E_resh = E_all.reshape(len(probes_mm), 16, 3)
    return (E_resh * w_arr[:, :, None]).sum(axis=1) / w_arr.sum(axis=1)[:, None]
