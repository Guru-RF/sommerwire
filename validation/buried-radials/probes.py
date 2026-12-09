"""Dipole tensor controls and vertical-current probes. All fields are peak phasors."""
import ctypes
import math
import numpy as np
from spectrum import MU, gamma, grid, moments, waves, hub_source

_libm = ctypes.CDLL('libm.so.6')
for _fn in [_libm.j0,_libm.j1]:
    _fn.argtypes=[ctypes.c_double]
    _fn.restype=ctypes.c_double


def bessel(x):
    return [np.fromiter((fn(v) for v in x),float,len(x)) for fn in (_libm.j0,_libm.j1)]


def radial_dyad(q, rho, D):
    """Average Rot(phi) D Rot(phi)^T exp(i q rho cos(phi)), in rho,t,z frame."""
    J,H = bessel(q*rho)
    J2 = 2*H/np.where(q*rho==0,1,q*rho)-J
    J2 = np.where(q*rho==0,0,J2)
    a,b = (J-J2)/2,(J+J2)/2
    T = np.empty_like(D)
    T[0,0]=a*D[0,0]+b*D[1,1]
    T[1,1]=b*D[0,0]+a*D[1,1]
    T[0,1]=a*D[0,1]-b*D[1,0]
    T[1,0]=a*D[1,0]-b*D[0,1]
    T[2,2]=J*D[2,2]
    T[:2,2]=1j*H*D[:2,2]
    T[2,:2]=1j*H*D[2,:2]
    return T


def point(w,k2,source,observer,observer_side=None):
    """Unbroadened point-current E and H per unit A m, at nonsingular coordinates."""
    delta = np.asarray(observer)-np.asarray(source)
    dz = delta[2]
    rho = np.linalg.norm(delta[:2])
    s = int(source[2]<0)
    o = int(observer[2]<0) if observer_side is None else observer_side
    h = abs(observer[2])+abs(source[2])
    closest = min(abs(dz),h) if s==o else h
    qmax = 50/closest + 2*max(abs(np.sqrt(k2)))
    q,wt = np.array(grid(np.sqrt(k2[0].real),qmax,rho,2)).T
    g = gamma(q,k2[:,None])
    axis = np.arctan2(delta[1],delta[0])
    co,si = np.cos(axis),np.sin(axis)
    U = np.array([[co,-si,0],[si,co,0],[0,0,1]])
    E,H = np.zeros((2,3,3),complex)
    paths = [(0, np.exp(-g[s]*abs(source[2])-g[o]*abs(observer[2])),(1,-1)[o])]
    if s==o:
        paths.append((np.sign(dz),np.exp(-g[s]*abs(dz)),np.sign(dz)))
    for direct,phase,d in paths:
        ss,pp,pz,zp,zz = waves(q,k2[:,None],s,o,direct)
        D = np.zeros((3,3,len(q)),complex)
        D[0,0],D[1,1],D[0,2],D[2,0],D[2,2]=pp,ss,pz,zp,zz
        curl = np.array([d*g[o]*D[1],-d*g[o]*D[0]-1j*q*D[2],1j*q*D[1]])
        E += -1j*w*MU*U@(radial_dyad(q,rho,D)@(wt*phase))@U.T
        H += U@(radial_dyad(q,rho,curl)@(wt*phase))@U.T
    return E,H


def vertical_probes(c,w,k2,z,B,I,points,level):
    """Axisymmetric field of vertical currents. Split each source panel at probe height."""
    bv = c['radius_m']*np.exp(np.euler_gamma/2)/2
    out = []
    for rho,zo in points:
        q,wt = np.array(grid(np.sqrt(k2[0].real),(7+level)/bv,rho,level)).T
        o=int(zo<0)
        g = gamma(q,k2[:,None])
        e_p,e_z,h_s = np.zeros((3,len(q)),complex)
        for i,(lo,hi) in enumerate(zip(z,z[1:])):
            s = int(i<B)
            bounds = [lo,zo,hi] if lo<zo<hi else [lo,hi]
            for a,b in zip(bounds,bounds[1:]):
                # Integrate each linear current times the exponential path length.
                ia,ib = I[i]+(I[i+1]-I[i])*(np.array([a,b])-lo)/(hi-lo)
                m0,m1 = moments(g[s]*(b-a))[:2]
                low = (b-a)*((m0-m1)*ia+m1*ib)
                high = (b-a)*((m0-m1)*ib+m1*ia)
                reflected = np.exp(-g[o]*abs(zo)-g[s]*min(abs(a),abs(b)))*(high if s else low)
                paths = [(0,(1,-1)[o],reflected)]
                if s==o:
                    d = 1 if zo>=b else -1
                    paths.append((d,d,np.exp(-g[o]*min(abs(zo-a),abs(zo-b)))*(high if d==1 else low)))
                for direct,d,amp in paths:
                    D = waves(q,k2[:,None],s,o,direct)
                    e_p += D[2]*amp
                    e_z += D[4]*amp
                    h_s += d*k2[o]/g[o]*D[2]*amp
        if z[0] < zo < z[-1]:
            e_z -= np.interp(zo,z,I)/k2[o]
        J,H = bessel(q*rho)
        weight = wt*np.exp(-.5*(q*bv)**2)
        out.append([-1j*w*MU*np.dot(weight*1j*H,e_p),
                    -1j*w*MU*np.dot(weight*J,e_z),np.dot(weight*1j*H,h_s)])
    return np.array(out)


def junction_probe(rho,zo,depth,k2,w,bv,level,current):
    """Undisplaced horizontal current sheet at the buried node, rotationally symmetric."""
    q,wt=np.array(grid(np.sqrt(k2[0].real),(7+level)/bv,rho,level)).T
    o=int(zo<0)
    g=gamma(q,k2[:,None])
    D=waves(q,k2[:,None],1,o)*np.exp(-g[1]*depth-g[o]*abs(zo))
    paths=[(D,(1,-1)[o])]
    if o==1:
        paths.append((waves(q,k2[:,None],1,1,direct_sign=1)*np.exp(-g[1]*(zo+depth)),1))
    J,H=bessel(q*rho)
    weight=wt*current*hub_source(q,bv)
    field=np.zeros(3,complex)
    for tensor,do in paths:
        pp,zp=tensor[1],tensor[3]
        field+=np.array([-1j*w*MU*np.dot(weight*1j*H,pp),
                         -1j*w*MU*np.dot(weight*J,zp),
                         np.dot(weight*1j*H,do*k2[o]/g[o]*pp)])
    return field


def near_fields(c,w,k2,z,B,angles,R,I,level,radial=None):
    from antenna import horizontal,packed
    a,d=c['radius_m'],c['depth_m']
    bearing=np.radians(c['bearing_deg']+28)
    # Off-metal physical locations, same locations at every mesh.
    points=[(6*a,-d+4*a),(6*a,-3*a),(6*a,3*a)]
    if not len(angles):
        points += [(1.,zo) for zo in (.1,.5,2.5,4.75,6.)]+[(x,.1) for x in (.1,.5,2.,4.)]
    values=vertical_probes(c,w,k2,z,B,I[:len(z)],points,level)
    out=[]
    bv=a*np.exp(np.euler_gamma/2)/2
    for (rho,zo),(er,ez,ht) in zip(points,values):
        ca,sa=np.cos(bearing),np.sin(bearing)
        if not len(angles):
            ca,sa=1.,0.
        else:
            re,ze,th=junction_probe(rho,zo,d,k2,w,bv,level,I[0])
            er,ez,ht=er+re,ez+ze,ht+th
        E=np.array([ca*er,sa*er,ez])
        H=np.array([-sa*ht,ca*ht,0j])
        if len(angles):
            o=int(zo<0)
            L=c['radial_length_m']
            spec=grid(np.sqrt(k2[0].real),(7+level)/(2*bv),rho+L,level)
            q,wt=np.array(spec).T
            g=gamma(q,k2[:,None])
            D=waves(q,k2[:,None],1,o)*np.exp(-g[1]*d-g[o]*abs(zo))
            # Direct and reflected fields travel in opposite vertical directions in soil.
            terms=[(D,(1,-1)[o])]
            if o==1:
                terms.append((waves(q,k2[:,None],1,1,direct_sign=1)*np.exp(-g[1]*(zo+d)),1))
            for j,(p,weight) in enumerate(spec):
                nn=max(24,int((p*(rho+L)+30)*1.25))
                az=np.arange(nn)*2*np.pi/nn
                co,si=np.cos(az),np.sin(az)
                fp,fs=horizontal(p,az,angles,L,R,radial)
                ip=fp.conj()@I[len(z):]
                it=fs.conj()@I[len(z):]
                phase=weight*np.exp(-.5*(2*bv*p)**2+1j*p*rho*(co*ca+si*sa))/nn
                for D,do in terms:
                    ss,pp,_,zp,_=D[:,j]
                    ep,et=pp*ip,ss*it
                    E+=-1j*w*MU*np.array([phase@(co*ep-si*et),phase@(si*ep+co*et),phase@(zp*ip)])
                    hp=do*g[o,j]*et
                    hs=do*k2[o]/g[o,j]*ep
                    H+=np.array([phase@(co*hp-si*hs),phase@(si*hp+co*hs),phase@(1j*p*et)])
        out.append(dict(xyz_m=[rho*ca,rho*sa,zo],E_V_m=packed(E),H_A_m=packed(H)))
    return out
