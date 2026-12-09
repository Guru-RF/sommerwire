#!/usr/bin/python3 -B
"""Independent real-space scalar-potential wire controls; all coordinates in metres."""
import os
for name in ('OPENBLAS_NUM_THREADS','MKL_NUM_THREADS','OMP_NUM_THREADS','BLIS_NUM_THREADS'):
    os.environ[name]='1'
import json
from functools import lru_cache
import sys
sys.dont_write_bytecode=True
import numpy as np
from antenna import assemble,packed,vertical_tables
from spectrum import MU,grid


@lru_cache(None)
def rule(n):
    return np.polynomial.legendre.leggauss(n)


def scalar(distance,k,b,axis,n):
    """Lateral Gaussian convolution of exp(-ikR)/(4 pi R), integrated in real space."""
    x,w=rule(n)
    if axis=='vertical':
        # The polar transverse Jacobian cancels 1/R upon substituting R dR.
        a=abs(distance)
        limit=48*b*b/(a+b)
        dr=limit*(x+1)/2
        value=np.exp(-dr*(2*a+dr)/(4*b*b)-1j*k*(a+dr))
        return limit*(w@value)/(16*np.pi*b*b)
    # Radial variable about the displaced filament, periodic azimuth integral.
    a=abs(distance)
    lo,hi=max(0.,a-13*b),a+13*b
    r=lo+(hi-lo)*(x+1)/2
    phi=np.arange(4*n)*2*np.pi/(4*n)
    d2=(r-a)[:,None]**2+2*r[:,None]*a*(1-np.cos(phi))
    density=np.mean(np.exp(-d2/(4*b*b)),axis=1)
    return (hi-lo)*(w@(np.exp(-1j*k*r)*density))/(16*np.pi*b*b)


def hat(nodes,x):
    a,b,c=nodes
    left=(a<x)&(x<b)
    right=(b<x)&(x<c)
    return (left*(x-a)/(b-a)+right*(c-x)/(c-b),
            left/(b-a)-right/(c-b))


def correlation(test,source,u,k):
    """At signed lag u, integrate I_t(t) I_s(t-u) - I'_t I'_s/k^2."""
    pts=np.unique(np.r_[test,source+u])
    half=np.diff(pts)/2
    x=(pts[:-1]+half)[:,None]+half[:,None]*np.array([-1,1])/np.sqrt(3)
    f,df=hat(test,x)
    h,dh=hat(source,x-u)
    return np.sum(half[:,None]*(f*h-df*dh/k**2))


def reaction(test,source,w,k,b,axis,n):
    breaks=np.unique(np.r_[(test[:,None]-source).ravel(),0,b,-b,4*b,-4*b])
    x,weights=rule(n)
    result=0j
    # Cache the spatial convolution at repeated lags across test/source pairs.
    for lo,hi in zip(breaks,breaks[1:]):
        if hi<=test[0]-source[-1] or lo>=test[-1]-source[0]: continue
        half=(hi-lo)/2
        for u,weight in zip(lo+half*(1+x),weights):
            result+=half*weight*correlation(test,source,u,k)*scalar_cached(abs(float(u)),k,b,axis,n)
    return 1j*w*MU*result


scalar_cached=lru_cache(None)(scalar)


def independent(z,gap,width,w,k,b,n):
    # No interface in this problem. Remove the split from the physical wire mesh.
    nodes=np.delete(z,np.where(z==0))
    hats=[nodes[i-1:i+2] for i in range(1,len(nodes)-1)]
    A=np.array([[reaction(t,s,w,k,b,'vertical',n) for s in hats] for t in hats])
    # Port projection independently integrated at the fixed edges and internal knots.
    load=[]
    for h in hats:
        x=np.unique(np.clip(np.r_[h,gap-width/2,gap+width/2],gap-width/2,gap+width/2))
        load.append(np.sum(np.diff(x)*hat(h,(x[:-1]+x[1:])/2)[0])/width)
    i=np.linalg.solve(A,load)
    Z=1/(np.array(load)@i)
    return Z,np.interp(z,nodes,np.r_[0,i,0])


def main():
    c=dict(case='independent synthetic',scope='bare-normal-star',frequency_Hz=40e6,eps_r=1,sigma_S_m=0,
           height_m=.48,depth_m=.12,radius_m=.003,gap_z_m=.115,gap_width_m=.05,radial_count=0,
           radial_length_m=0,bearing_deg=13.,panels=[4,2,0])
    w,k2,z,B,angles,R,P,f,A,_=assemble(c,1,2)
    bv=c['radius_m']*np.exp(np.euler_gamma/2)/2
    records=[]
    for er in (1,9-3j):
        k=np.sqrt(k2[0]*er)
        if er!=1:
            Q,W=np.array(grid(np.sqrt(k2[0].real),7/bv,0,2)).T
            A=1j*w*MU*vertical_tables(z,B,np.array([k*k,k*k]),Q,W,bv)[0]
        trial=P@np.linalg.solve(P.conj().T@A@P,P.conj().T@f)
        zspec=1/(f@trial)
        for n in (20,32):
            zreal,i=independent(z,c['gap_z_m'],c['gap_width_m'],w,k,bv,n)
            errors=[abs(zreal-zspec)/abs(zreal),np.max(abs(i-trial))/abs(1/zreal)]
            records.append(dict(case=f'vertical homogeneous {er}',spatial_order=n,wire_z=z.tolist(),
                                spectral_Z=packed(zspec),spatial_Z=packed(zreal),spectral_A=packed(trial),
                                spatial_A=packed(i),relative_errors=errors,limit=1e-5,
                                decision=n==32,passed=bool(max(errors)<=1e-5)))
    c.update(radial_length_m=.09,radial_count=2,panels=[4,2,2])
    w,k2,z,B,angles,R,P,f,A,_=assemble(c,1,2)
    expected=A[len(z)+1,len(z)+1]
    h=np.array([0,.045,.09])
    for n in (20,32):
        actual=reaction(h,h,w,np.sqrt(k2[0]),2*bv,'horizontal',n)
        error=abs(expected-actual)/abs(actual)
        records.append(dict(case='horizontal closed hat self reaction',spatial_order=n,
                            spectral_Z=packed(expected),spatial_Z=packed(actual),relative_error=error,
                            limit=1e-5,decision=n==32,passed=bool(error<=1e-5)))
    print(json.dumps(records,indent=2,allow_nan=False))
    return 0 if all(r['passed'] for r in records if r['decision']) else 2


if __name__=='__main__':
    sys.exit(main())
