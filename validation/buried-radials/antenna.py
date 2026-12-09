"""Finite-radius spectral Galerkin EFIE for the normal-star family (SI)."""
import math
import numpy as np
from spectrum import MU, EPS, ETA, gamma, grid, materials, moments, waves, legendre, hub_source
from geometry import mesh, coordinates


def horizontal(q, phi, angles, length, count, nodes=None):
    """Transforms with +i q.x of outward linear nodal functions at hub depth."""
    delta = angles[None,:]-np.asarray(phi)[:,None]
    proj = np.cos(delta)
    if nodes is not None:
        # A nonuniform tent is the sum of its increasing and decreasing halves.
        cell=np.diff(nodes)
        kparallel=(q*proj).ravel()
        F=np.empty((len(kparallel),count),complex)
        # Integration by parts needs only one exponential per endpoint. Use
        # the centered half-tent expression near perpendicular incidence.
        near=abs(kparallel)*min(cell)<.025
        k=kparallel[~near,None]
        ends=np.exp(1j*k*nodes)
        secant=np.diff(ends,axis=1)/(cell*(1j*k)**2)
        F[~near]=secant-ends[:,:-1]/(1j*k)
        F[~near,1:]+=ends[:,1:-1]/(1j*k)-secant[:,:-1]
        k=kparallel[near,None]
        u=k*cell/2
        sinc=np.sinc(u/np.pi)
        j1=np.where(abs(u)<.001,u*(1/3-u*u/30),(sinc-np.cos(u))/np.where(abs(u)<.001,1.,u))
        phase=cell/2*np.exp(1j*k*((nodes[:-1]+nodes[1:])/2))
        F[near]=phase*(sinc-1j*j1)
        F[near,1:]+=phase[:,:-1]*(sinc[:,:-1]+1j*j1[:,:-1])
        F=F.reshape(len(phi),len(angles),count)
        shape=(len(phi),-1)
        return (F*proj[:,:,None]).reshape(shape),(F*np.sin(delta)[:,:,None]).reshape(shape)
    cell = length/count
    u = q*cell*proj/2
    sinc = np.sinc(u/np.pi)
    # Half of a triangle at the hub, complete triangles at internal nodes.
    safe = np.where(abs(u)<1.e-3,1.,u)
    j1 = np.where(abs(u)<1.e-3,u*(1/3-u*u/30),(sinc-np.cos(u))/safe)
    F = cell*sinc[:,:,None]**2*np.exp(2j*u[:,:,None]*np.arange(count))
    F[:,:,0] = cell/2*np.exp(1j*u)*(sinc-1j*j1)
    shape = (len(phi),-1)
    return (F*proj[:,:,None]).reshape(shape),(F*np.sin(delta)[:,:,None]).reshape(shape)


def vertical_tables(z, B, k2, q, weights, width):
    """Integrate the direct and interface VV dyads; return source height transforms."""
    N = len(z)
    block = np.zeros((N,N),complex)
    ns = len(q)
    F = np.zeros((2,ns,N),complex)   # exp(-gamma |z|)
    hub = np.zeros((ns,N),complex)   # exp(-gamma_b (z+depth)), buried panels only
    gs = np.array([gamma(q,k) for k in k2])
    wv = weights*np.exp(-(q*width)**2)
    for s,indices in [(0, range(B,N-1)),(1,range(0,B))]:
        G = gs[s]
        ends = {}
        for i in indices:
            dz = z[i+1]-z[i]
            M = moments(G*dz)
            V = dz*np.array([M[0]-M[1],M[1]]).T
            ends[i]=V
            lo,hi = sorted([abs(z[i]),abs(z[i+1])])
            F[s,:,i:i+2] += np.exp(-G*lo)[:,None]*(V if s==0 else V[:,::-1])
            if s==1:
                hub[:,i:i+2] += np.exp(-G*(z[i]-z[0]))[:,None]*V
            diag = dz**2*(2*M[0]-3*M[1]+M[3])/3
            off = dz**2*(M[0]-M[1])-diag
            mult = q*q/(2*G*k2[s])
            # Distributional contact term, integral of products of linear functions.
            same = np.sum(wv*(mult*diag-dz/(3*k2[s])))
            cross = np.sum(wv*(mult*off-dz/(6*k2[s])))
            block[i:i+2,i:i+2] += [[same,cross],[cross,same]]
        for i in indices:
            for j in indices:
                if i==j:
                    continue
                gap = max(z[i]-z[j+1],z[j]-z[i+1])
                w = wv*q*q*np.exp(-G*gap)/(2*G*k2[s])
                left = ends[i] if i>j else ends[i][:,::-1]
                right = ends[j][:,::-1] if i>j else ends[j]
                block[i:i+2,j:j+2] += left.T @ (w[:,None]*right)
    for s in range(2):
        for o in range(2):
            D = waves(q,k2[:,None],s,o)
            block += F[o].T @ ((wv*D[4])[:,None]*F[s])
    return block,F,hub,gs


def assemble(c, refinement, level, layout="uniform"):
    w,k2 = materials(c['frequency_Hz'],c['eps_r'],c['sigma_S_m'])
    z,B,angles,R,P,f = mesh(c,refinement,k2,layout)
    radial=coordinates(c,refinement,layout)[2] if layout not in ("uniform","aligned","cross") else None
    bv = c['radius_m']*np.exp(np.euler_gamma/2)/2
    bh = 2*bv
    L = c['radial_length_m']
    cutoff = (5.,6.,7.)[level]/bv
    nodes = grid(math.sqrt(k2[0].real),cutoff,2*L,level)
    q,wt = np.array(nodes).T
    V,F,hub,gs = vertical_tables(z,B,k2,q,wt,bv)
    N = len(z)
    A = np.zeros((len(f),len(f)),complex)
    A[:N,:N]=V
    if len(angles):
        D = waves(q,k2[:,None],1,1,direct_sign=1)
        H = D[:2]+waves(q,k2[:,None],1,1)[:2]*np.exp(2*gs[1]*z[0])
        # Each ordering is evaluated from its own source normalization.
        hv = waves(q,k2[:,None],1,1,direct_sign=-1)[2,:,None]*hub
        vh = waves(q,k2[:,None],1,1,direct_sign=1)[3,:,None]*hub
        for s in range(2):
            from_v = waves(q,k2[:,None],s,1)[2]
            into_v = waves(q,k2[:,None],1,s)[3]
            burial = np.exp(gs[1]*z[0])
            hv += (burial*from_v)[:,None]*F[s]
            vh += (burial*into_v)[:,None]*F[s]
        for j,(p,weight) in enumerate(nodes):
            # Bandlimit exp(i q.r) on a ring; at most 2L between source and test.
            order = max(24,int(math.ceil((2*p*L + (16,25,34)[level])*(1.12+.05*level)/4))*4)
            phi = 2*np.pi*np.arange(order)/order
            fp,fs = horizontal(p,phi,angles,L,R,radial)
            weight_h = weight*np.exp(-(p*bh)**2)/order
            # +iq.x at test, -iq.x at source; keep complex unsymmetrized entries.
            A[N:,N:] += weight_h*(H[0,j]*(fs.T @ fs.conj()) + H[1,j]*(fp.T @ fp.conj()))
            mean_p = np.mean(fp,axis=0)
            mix = weight*np.exp(-.5*p*p*(bh*bh+bv*bv))*mean_p
            A[N:,:N] += mix[:,None]*hv[j]
            A[:N,N:] += vh[j,:,None]*mix.conj()
            # The junction redistributes current between the two normalized
            # transverse profiles. Its amplitude is exactly the bottom-node I.
            js = hub_source(p,bv)
            jt = js.conj()
            radial_axis = np.exp(-.5*(p*bh)**2)*mean_p
            vertical = np.exp(-.5*(p*bv)**2)
            A[0,0] += weight*H[1,j]*jt*js
            A[0,N:] += weight*H[1,j]*jt*radial_axis.conj()
            A[N:,0] += weight*H[1,j]*js*radial_axis
            A[0,:N] += weight*jt*vertical*hv[j]
            A[:N,0] += weight*js*vertical*vh[j]
    return w,k2,z,B,angles,R,P,f,1j*w*MU*A,len(nodes)


def integrate_vertical(z, current, decay, ref):
    """Integral I exp(-decay*(z-ref)), choosing the decaying end on each panel."""
    if decay.real < 0:
        return integrate_vertical(-z[::-1],current[::-1],-decay,-ref)
    dz = np.diff(z)
    m0,m1 = moments(decay*dz)[:2]
    return np.sum(dz*np.exp(-decay*(z[:-1]-ref))*((m0-m1)*current[:-1]+m1*current[1:]))


def sky(c,k2,z,B,angles,R,I,theta,phi,radial=None):
    """Reciprocal receiving-field integral in theta,phi coordinates (A m)."""
    k = np.sqrt(k2[0].real)
    q = k*np.sin(theta)
    g = gamma(q,k2)
    # Avoid endpoints of the grazing limit; callers use open hemisphere nodes.
    rtm = (k2[0]*g[1]-k2[1]*g[0])/(k2[0]*g[1]+k2[1]*g[0])
    ttm = 2*k2[0]*g[1]/(k2[0]*g[1]+k2[1]*g[0])
    tte = 2*g[0]/(g[0]+g[1])
    bv = c['radius_m']*np.exp(np.euler_gamma/2)/2
    vdir = integrate_vertical(z[B:],I[B:len(z)],-g[0],0)
    vref = integrate_vertical(z[B:],I[B:len(z)],g[0],0)
    vsoil = integrate_vertical(z[:B+1],I[:B+1],-g[1],0)
    air = -np.sin(theta)*(vdir-rtm*vref)
    soil = -1j*q/g[1]*np.cos(theta)*ttm*vsoil
    components = np.tile([np.exp(-.5*(q*bv)**2)*(air+soil),0j],(len(phi),1))
    if len(angles):
        fp,fs = horizontal(q,phi,angles,c['radial_length_m'],R,radial)
        fac = np.exp(g[1]*z[0]-.5*(q*2*bv)**2)
        components[:,0] += fac*np.cos(theta)*ttm*(fp @ I[len(z):])
        components[:,1] += fac*tte*(fs @ I[len(z):])
        components[:,0] += np.exp(g[1]*z[0])*np.cos(theta)*ttm*hub_source(q,bv).conj()*I[0]
    return components


def packed(a):
    x = np.asarray(a)
    return np.stack((x.real,x.imag),axis=-1).tolist()


def sample(c, refinement, level, layout="uniform", readout_level=None):
    w,k2,z,B,angles,R,P,f,A,nq = assemble(c,refinement,level,layout)
    nodes=coordinates(c,refinement,layout)[2]
    radial=nodes if layout in ("hub","both") else None
    Zm = P.conj().T @ A @ P
    rhs = P.conj().T @ f
    coeff = np.linalg.solve(Zm,rhs)
    I = P @ coeff
    igap = f@I
    Z = 1/igap
    power = .5*igap.real
    v = I[:len(z)]
    arms = I[len(z):].reshape(len(angles),R)
    dsoil,dair = (v[B]-v[B-1])/(-z[B-1]),(v[B+1]-v[B])/z[B+1]
    obs = []
    for deg in (15,45,75):
        phi = np.radians([c['bearing_deg'],c['bearing_deg']+32])
        field = (-1j*w*MU/(4*np.pi))*sky(c,k2,z,B,angles,R,I,np.radians(deg),phi,radial)
        for az,e in zip(phi,field):
            obs.append(dict(theta_deg=deg,phi_deg=float(np.degrees(az)),E_R_V=packed(e),
                            gain_linear=(4*np.pi*np.abs(e)**2/(2*ETA*power)).tolist()))
    u,weights = legendre(12+4*level)
    phi = np.arange(16+4*level)*2*np.pi/(16+4*level)
    sky_watts = 0.
    for cosine,weight in zip(u,weights):
        moment = sky(c,k2,z,B,angles,R,I,np.arccos(cosine),phi,radial)
        sky_watts += weight*2*np.pi*(w*MU/(4*np.pi))**2*np.mean(np.sum(abs(moment)**2,axis=1))/(2*ETA)
    result = dict(case=c,stage="diagnostic finite discretization",mesh_multiplier=refinement,
                  integration_level=level,spectral_nodes=nq,vertical_z_m=z.tolist(),radial_angles_rad=angles.tolist(),
                  radial_nodes_m=nodes.tolist() if R else [],
                  vertical_A=packed(v),radial_A=packed(np.c_[arms,np.zeros(len(angles))]),
                  port_A=packed(igap),Z_ohm=packed(Z),accepted_W=power,sky_W=sky_watts,
                  unresolved_W=power-sky_watts,sky=obs,crossing_A=packed(v[B]),
                  crossing_jump_A=packed((v[B+1]-z[B+1]*dair)-(v[B-1]-z[B-1]*dsoil)),
                  port_weight_sum=float(f.sum()),port_centroid_m=float(f[:len(z)]@z),
                  hub_vertical_A=packed(v[0]),hub_KCL_A=packed(v[0]+sum(arms[:,0]) if R else v[0]),
                  derivative_soil_A_m=packed(dsoil),derivative_air_A_m=packed(dair),
                  derivative_scaled_error=abs(dair-dsoil*k2[0]/k2[1])/max(abs(igap)/c['height_m'],abs(dair)),
                  reciprocity_raw=np.linalg.norm(A-A.T)/np.linalg.norm(A),
                  condition=float(np.linalg.cond(Zm)),solve_residual=np.linalg.norm(Zm@coeff-rhs)/np.linalg.norm(rhs),
                  reaction_W=.5*(I.conj()@A@I).real)
    from probes import near_fields
    result["near"] = near_fields(c,w,k2,z,B,angles,R,I,level if readout_level is None else readout_level,radial)
    result["layout"]=layout
    result["min_panel_radii"]=min(np.r_[np.diff(z),np.diff(nodes)])/c["radius_m"]
    return result
