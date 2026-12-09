"""Planar electric-current Green tensor, inverse lateral transform exp(+i q.x)."""
from functools import lru_cache
import math
import numpy as np

MU = 4e-7 * math.pi
C = 299792458.
EPS = 1 / (MU * C*C)
ETA = MU * C


def materials(freq, er, sigma):
    w = 2*np.pi*freq
    return w, (w/C)**2 * np.array([1., er - 1j*sigma/(w*EPS)])


def gamma(q, k2):
    # Positive imaginary lip on the lossless propagating interval.
    return np.sqrt(np.asarray(q*q-k2, dtype=complex) + 0j)


def waves(q, k2, source, observer, direct_sign=0):
    """Unit-height factors (ss,pp,pz,zp,zz), z signs in global +z.

    direct_sign selects the same-medium outgoing direct wave. The delta term
    in direct zz is assembled separately. Otherwise return interface waves.
    """
    s, o = source, observer
    g = gamma(q, k2)
    if direct_sign:
        di = do = direct_sign
        te = tm = 1.
    else:
        di = (-1, 1)[s]
        do = (1, -1)[o]
        b = 1-s
        # Coefficients of TANGENTIAL electric field.
        den = k2[s]*g[b]+k2[b]*g[s]
        if s == o:
            te = (g[s]-g[b])/(g[s]+g[b])
            tm = (k2[s]*g[b]-k2[b]*g[s])/den
        else:
            te = 2*g[s]/(g[s]+g[b])
            tm = 2*k2[s]*g[b]/den
    ss = te/(2*g[s])
    pp = -g[s]*tm/(2*k2[s])
    src_z = 1j*q*di/g[s]
    obs_z = 1j*q*do/g[o]
    return np.array([ss, pp, pp*src_z, pp*obs_z, pp*src_z*obs_z])


@lru_cache(None)
def legendre(n):
    x,w = np.polynomial.legendre.leggauss(n)
    return (x+1)/2,w/2


def grid(k, maximum, reach, level):
    """Return q, q dq/(2 pi). Split both lips at the air light line."""
    order = (6,8,10)[level]
    x,w = legendre(order)
    out = []
    for propagating, end in [(True, k), (False, math.sqrt(maximum**2-k*k))]:
        a = 0.
        while a < end:
            # Resolve the grazing layer, exponential tail scales and spatial phase.
            b = min(end, a + min(max(k*.002, (a+k*.001)*(1.2-.15*level)),
                                 order*(1.9-.3*level)/max(reach,.001)))
            u = a + (b-a)*x
            q = np.sqrt(k*k + (-1 if propagating else 1)*u*u)
            out.extend(zip(q,w*(b-a)*u/(2*np.pi)))
            a = b
    return out


def moments(t):
    """Integral of x^n exp(-t*x) on [0,1], n=0..3, including t=0."""
    t = np.asarray(t,complex)
    small = abs(t)<.45
    u = np.where(small, 1, t)
    e = np.exp(-u)
    a = -np.expm1(-u)/u
    out = []
    for n in range(4):
        if n:
            a = (n*a-e)/u
        v = np.where(small,t,0)
        series = np.full(t.shape,1/(n+1),complex)
        term = np.ones(t.shape,complex)
        for m in range(1,14):
            term *= -v/m
            series += term/(m+n+1)
        out.append(np.where(small,series,a))
    return np.array(out)


def line_ends(length, decay):
    m0,m1 = moments(length*decay)[:2]
    return np.array([length*(m0-m1),length*m1])


def hub_source(q, width):
    """Longitudinal Fourier moment of the KCL junction sheet per upward ampere.

    For source transform exp(-i q.x), i q J_p cancels F_v - F_h.
    Evaluate the Gaussian difference with expm1 near the origin.
    """
    x2=(q*width)**2
    delta=np.exp(-.5*x2)*(-np.expm1(-1.5*x2))
    return 1j*delta/np.where(q==0,1.,q)
