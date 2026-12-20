"""Half-space spectral kernels for electric current elements in AIR (z>0) above uniform soil (z<0), observer in air.
Peak phasors, exp(+jwt). Derived in METHOD.md from the tangential-E reflection amplitudes r_s, r_p:
  D_refl = [ I_t r_s/(2g0) - zz r_p/(2g0) - grad grad'^T r_p/(2 g0 k0^2) - grad_t grad_t'^T (r_s-r_p)/(2 g0 q^2) ] exp(-g0 (z+z'))
Stored smooth remainders X(rho,zeta) = (1/2pi) Int_0^inf x(q) exp(-g0 zeta) J0(q rho) q dq   (zeta = z+z'):
  Us   : r_s/(2 g0)
  dUp  : (r_p+K)/(2 g0)                 U_p = -K g(R_i) + dUp          (K = (epsc-1)/(epsc+1), g = exp(-jkR)/(4 pi R))
  W    : (r_s-r_p)/(2 g0 q^2)
  Wz   : d/dzeta W
  dWzz : d2/dzeta2 W - K g(R_i)
All spectral amplitudes are evaluated in cancellation-free closed forms."""
import numpy as np
from scipy.special import j0
from scipy.interpolate import RectBivariateSpline
MU0=4e-7*np.pi;EPS0=8.8541878128e-12;C0=1/np.sqrt(MU0*EPS0);ETA0=np.sqrt(MU0/EPS0)
NAMES=('Us','dUp','W','Wz','dWzz')
def consts(f,epsr,sigma):
    w=2*np.pi*f;k0=w/C0;epsc=epsr-1j*sigma/(w*EPS0);return w,k0,epsc,(epsc-1)/(epsc+1)
def amplitudes(q,g0,k0,epsc):
    k02=k0*k0;k12=k02*epsc;g1=np.sqrt(q*q-k12+0j);Dn=k02*g1+k12*g0;S=g0+g1;K=(epsc-1)/(epsc+1);dk=k12-k02
    return dict(Us=dk/S**2/(2*g0),dUp=-k12*dk/((epsc+1)*Dn*S)/g0,W=dk/(g0*S*Dn),Wz=-dk/(S*Dn),dWzz=g0*dk/(S*Dn)-K/(2*g0))
def nodes(rho,k0,zmin,refine=1,qcap=None):
    """Quadrature nodes q, weights dq, and g0. Light-line singularity removed by q=k0 sin t / k0 cosh t."""
    n=64*refine;x,w=np.polynomial.legendre.leggauss(n)
    t=(x+1)*np.pi/4;wa=w*np.pi/4;qa=k0*np.sin(t);ga=1j*k0*np.cos(t);da=k0*np.cos(t)*wa
    T=np.arccosh(3.);t=(x+1)*T/2;wb=w*T/2;qb=k0*np.cosh(t);gb=k0*np.sinh(t)+0j;db=k0*np.sinh(t)*wb
    Q=min(46./zmin,1585.*refine/max(rho,1e-3)**.6) if qcap is None else qcap;Q=max(Q,60.*k0+30.)
    step=np.pi/max(rho,1e-9)/refine;e=[3*k0]
    while e[-1]<Q:e.append(e[-1]+min(.5*e[-1]/refine,step))
    e=np.array(e);x8,w8=np.polynomial.legendre.leggauss(8)
    qc=((e[:-1]+e[1:])[:,None]/2+(e[1:]-e[:-1])[:,None]/2*x8[None,:]).ravel();dc=((e[1:]-e[:-1])[:,None]/2*w8[None,:]).ravel();gc=np.sqrt(qc*qc-k0*k0)+0j
    return np.concatenate((qa,qb,qc)),np.concatenate((da,db,dc)),np.concatenate((ga,gb,gc))
def direct(rho,zeta,k0,epsc,refine=1):
    """All five kernels at one rho for an array of zeta, by quadrature."""
    zeta=np.atleast_1d(zeta).astype(float);q,dq,g0=nodes(rho,k0,float(zeta.min()),refine);am=amplitudes(q,g0,k0,epsc)
    base=(j0(q*rho)*q*dq/(2*np.pi))[:,None]*np.exp(-g0[:,None]*zeta[None,:])
    return {n:(am[n][:,None]*base).sum(0) for n in NAMES},len(q)
class Tables:
    def __init__(s,f,epsr,sigma,rho_max,zeta_min,zeta_max,dense=1,refine=1):
        s.w,s.k0,s.epsc,s.K=consts(f,epsr,sigma);s.r0=1e-3
        s.rho=np.concatenate(([0.],np.geomspace(2e-4,rho_max*1.02,144*dense)));s.zeta=np.geomspace(zeta_min*.98,zeta_max*1.02,96*dense)
        v={n:np.empty((len(s.rho),len(s.zeta)),complex) for n in NAMES};s.nodes_total=0
        for i,r in enumerate(s.rho):
            d,nn=direct(r,s.zeta,s.k0,s.epsc,refine);s.nodes_total+=nn
            for n in NAMES:v[n][i]=d[n]
        s.values=v;U=np.log(s.rho+s.r0);V=np.log(s.zeta)
        s.sp={n:(RectBivariateSpline(U,V,v[n].real),RectBivariateSpline(U,V,v[n].imag)) for n in NAMES}
        s.lim=(float(s.rho[-1]),float(s.zeta[0]),float(s.zeta[-1]))
    def ev(s,name,rho,zeta):
        rho=np.asarray(rho,float);zeta=np.asarray(zeta,float)
        if rho.size and (rho.max()>s.lim[0] or zeta.min()<s.lim[1] or zeta.max()>s.lim[2]):raise ValueError('kernel table domain exceeded')
        u=np.log(rho.ravel()+s.r0);v=np.log(zeta.ravel());a,b=s.sp[name];return (a.ev(u,v)+1j*b.ev(u,v)).reshape(rho.shape)
