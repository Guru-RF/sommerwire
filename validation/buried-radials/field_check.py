#!/usr/bin/python3 -B
"""Independent imposed-current near field. Spatial Hankel readout and sided endpoint charges."""
import argparse
from functools import lru_cache
import ctypes
import json
import math
import sys
import time
from reference import np
from gates import ascomplex,gate
from antenna import packed

MU=4e-7*math.pi
C=299792458.
lib=ctypes.CDLL('libm.so.6')
for fn in (lib.j0,lib.j1):
    fn.argtypes=[ctypes.c_double]
    fn.restype=ctypes.c_double


def cyl(fn,x):
    return np.fromiter((fn(v) for v in x.flat),float,count=x.size).reshape(x.shape)


@lru_cache(None)
def gauss(n):
    x,w=np.polynomial.legendre.leggauss(n)
    return (x+1)/2,w/2


def spectrum(k,cut,reach):
    # Composite Gauss in real |kz_air|. Neither breakpoints nor nodes
    # are shared with the solver. The extra panels limit lateral phase.
    x,w=gauss(12)
    ns=[]; ws=[]
    for sign,top in [(-1,k),(1,np.sqrt(cut**2-k*k))]:
        coarse=np.r_[0,np.geomspace(k/128,top,max(2,int(np.ceil(np.log2(128*top/k)))+1))]
        for lo,hi in zip(coarse,coarse[1:]):
            pieces=max(1,int(np.ceil((hi-lo)*reach/16)))
            edges=np.linspace(lo,hi,pieces+1)
            u=edges[:-1,None]+np.diff(edges)[:,None]*x
            ns.extend(np.sqrt(k*k+sign*u*u).ravel())
            ws.extend((w*np.diff(edges)[:,None]*u/(2*np.pi)).ravel())
    return np.array(ns),np.array(ws)


def modes(q,k2,s,o,direct):
    g=np.sqrt(q*q-k2[:,None]+0j)
    di,do=((-1,1)[s],(1,-1)[o]) if not direct else (direct,direct)
    es,ep=1.,1.
    if not direct:
        # Continuity of tangential E and H in each polarization, incident
        # unit tangential E. TE admittance proportional to g, TM to k²/g.
        a,b=g[s],g[1-s]
        es=(a-b)/(a+b) if o==s else 2*a/(a+b)
        a,b=k2[s]/g[s],k2[1-s]/g[1-s]
        ep=(a-b)/(a+b) if o==s else 2*a/(a+b)
    return g,di,do,es/(2*g[s]),-ep*g[s]/(2*k2[s])


def vertical_integral(g,di,dist_a,dist_b,h,ia,ib):
    """Integrate via the signed endpoint terms and constant panel charge.

    Near grazing, instead integrate the linear current by Gaussian quadrature
    to avoid dividing two vanishing quantities. Distances are nonnegative.
    """
    base=np.exp(-g*min(dist_a,dist_b))
    edge=np.exp(-g*h)
    pa,pb=(edge,1.) if di==1 else (1.,edge)
    mass=-np.expm1(-g*h)/g
    val=base*(ib*pb-ia*pa-(ib-ia)*mass/h)/(di*g)
    small=abs(g*h)<.7
    x,w=gauss(8)
    dist=dist_a+(dist_b-dist_a)*x
    val[small]=np.exp(-g[small,None]*dist)@(h*w*(ia+(ib-ia)*x))
    return val


def reconstruct(s, *, split=1):
    c=s['case'];a=c['radius_m'];d=c['depth_m']
    bv=a*np.exp(np.euler_gamma/2)/2;bh=2*bv
    w=2*np.pi*c['frequency_Hz'];k=w/C
    k2=np.array([k*k,k*k*c['eps_r']-1j*w*MU*c['sigma_S_m']])
    z=np.array(s['vertical_z_m']);iv=ascomplex(s['vertical_A'])
    R=np.array(s['radial_nodes_m']);ir=ascomplex(s['radial_A'])
    xx,wx=gauss(10)
    rnodes,rweights=gauss(96)
    rs=12*bh*rnodes
    sheet=12*bh*rweights*(np.exp(-.5*(rs/bv)**2)-np.exp(-.5*(rs/bh)**2))
    results=[]
    for probe in s['near'][:3]:
        x,y,zo=probe['xyz_m'];rho=np.hypot(x,y)
        n=np.array([x,y])/rho;t=np.array([-n[1],n[0]])
        o=int(zo<0)
        q,wt=spectrum(k,10/bv,rho)
        j0=cyl(lib.j0,q*rho);j1=cyl(lib.j1,q*rho)
        weight=wt*np.exp(-.5*(q*bv)**2)
        ep,ez,hs=np.zeros((3,len(q)),complex)
        for u,v,iu,ivv in zip(z,z[1:],iv,iv[1:]):
            m=int((u+v)<0)
            bounds=np.linspace(u,v,split+1)
            if u<zo<v: bounds=np.unique(np.r_[bounds,zo])
            for lo,hi in zip(bounds,bounds[1:]):
                ia,ib=iu+(ivv-iu)*(np.array([lo,hi])-u)/(v-u)
                ds=1 if zo>=hi else -1
                for direct in ([0,ds] if m==o else [0]):
                    g,di,do,_,pp=modes(q,k2,m,o,direct)
                    dl,dh=(abs(zo-lo),abs(zo-hi)) if direct else (abs(lo),abs(hi))
                    amp=vertical_integral(g[m],di,dl,dh,hi-lo,ia,ib)
                    if not direct: amp*=np.exp(-g[o]*abs(zo))
                    e=pp*1j*q*di/g[m]*amp
                    ep+=e; ez+=e*1j*q*do/g[o]; hs+=do*k2[o]/g[o]*e
        # The longitudinal delta kernel has a closed transverse Gaussian.
        vz=weight@(j0*ez)
        if z[0]<zo<z[-1]:
            vz-=np.interp(zo,z,iv)*np.exp(-.5*(rho/bv)**2)/(2*np.pi*bv**2*k2[o])
        E=np.r_[n*(weight@(1j*j1*ep)),vz]*(-1j*w*MU)
        H=np.r_[t*(weight@(1j*j1*hs)),0j]
        # Fourier transform of the actual radial sheet distribution by a
        # finite-radius Bessel integral, independently of hub_source().
        js=-1j*(cyl(lib.j1,q[:,None]*rs)@sheet)*iv[0]
        if len(R):
            for direct in ([0,1] if o else [0]):
                g,_,do,_,pp=modes(q,k2,1,o,direct)
                path=np.exp(-g[o]*(zo+d)) if direct else np.exp(-g[1]*d-g[o]*abs(zo))
                F=wt*js*pp*path
                E+=-1j*w*MU*np.r_[n*(F@(1j*j1)),F@(j0*1j*q*do/g[o])]
                H+=np.r_[t*(F@(1j*j1*do*k2[o]/g[o])),0j]
        # Spatial quadrature along each arm. The azimuth integral of the
        # dipole dyad is evaluated exactly via J0,J1,J2 at each source point.
        q,wt=spectrum(k,9/bh,max(c['radial_length_m']+rho,rho))
        ss,pp,zp,ht,hr,hz=np.zeros((6,len(q)),complex)
        for direct in ([0,1] if o else [0]):
            g,_,do,S,P=modes(q,k2,1,o,direct)
            path=np.exp(-g[o]*(zo+d)) if direct else np.exp(-g[1]*d-g[o]*abs(zo))
            fac=wt*np.exp(-.5*(q*bh)**2)*path
            ss+=fac*S; pp+=fac*P; zp+=fac*P*(1j*q*do/g[o])
            ht+=fac*do*k2[o]/g[o]*P; hr+=fac*do*g[o]*S; hz+=fac*1j*q*S
        for angle,amps in zip(s['radial_angles_rad'],ir):
            direction=np.array([np.cos(angle),np.sin(angle)])
            for u,v,iu,ivv in zip(R,R[1:],amps,amps[1:]):
                edges=np.linspace(u,v,max(split,int(np.ceil((v-u)/(4*a))))+1)
                pos=(edges[:-1,None]+np.diff(edges)[:,None]*xx).ravel()
                weights=(np.diff(edges)[:,None]*wx).ravel()*(iu+(ivv-iu)*(pos-u)/(v-u))
                delta=np.array([x,y])-pos[:,None]*direction
                dist=np.linalg.norm(delta,axis=1)
                N=delta/dist[:,None];T=np.c_[-N[:,1],N[:,0]]
                co=N@direction;si=T@direction
                phase=q[:,None]*dist
                j0=cyl(lib.j0,phase);j1=cyl(lib.j1,phase)
                # (J0+J2)/2 = J1/x.
                plus=j1/phase; minus=j0-plus
                Er=(pp@minus+ss@plus)*co
                Et=(pp@plus+ss@minus)*si
                Hr=(hr@minus-ht@plus)*si
                Ht=(ht@minus-hr@plus)*co
                E+=-1j*w*MU*np.r_[weights@(N*Er[:,None]+T*Et[:,None]),weights@((zp@(1j*j1))*co)]
                H+=np.r_[weights@(N*Hr[:,None]+T*Ht[:,None]),weights@((hz@(1j*j1))*si)]
        results.append(dict(xyz_m=probe['xyz_m'],E_V_m=packed(E),H_A_m=packed(H)))
    return results


def check(s,split=1):
    start=time.monotonic()
    independent=reconstruct(s,split=split)
    rows=[]
    for j,(left,right) in enumerate(zip(s['near'],independent)):
        for f in ('E_V_m','H_A_m'):
            a,b=ascomplex(left[f]),ascomplex(right[f])
            rows.append(gate(f'fixed-current {j} {f}',np.linalg.norm(a-b)/np.linalg.norm(b),.002))
    bad=gate('planted 20 percent E error',np.linalg.norm(1.2*ascomplex(independent[0]['E_V_m'])-ascomplex(s['near'][0]['E_V_m']))/np.linalg.norm(ascomplex(s['near'][0]['E_V_m'])),.1)
    return dict(independent=independent,gates=rows,planted_error=bad,split=split,elapsed_s=time.monotonic()-start)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('sample');p.add_argument('--key');p.add_argument('--split',type=int,choices=[1,2],default=1)
    args=p.parse_args()
    with open(args.sample) as f: data=json.load(f)
    if args.key: data=data['samples'][args.key]
    r=check(data,args.split)
    print(json.dumps(r,indent=2,allow_nan=False))
    sys.exit(0 if all(g['passed'] for g in r['gates']) and not r['planted_error']['passed'] else 2)
