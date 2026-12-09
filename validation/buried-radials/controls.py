"""Analytic, independently matched Maxwell, numerical integration and refusal controls."""
import numpy as np
from spectrum import C, MU, ETA, gamma, materials, legendre
from probes import point
from geometry import check
from antenna import assemble, packed


def vacuum(w,delta):
    R = np.linalg.norm(delta)
    n = delta/R
    t = w*R/C
    g = np.exp(-1j*t)/(4*np.pi*R)
    E = -1j*w*MU*g*((1-(1+1j*t)/t**2)*np.eye(3)+(3+3j*t-t*t)/t**2*np.outer(n,n))
    H = -g*(1+1j*t)/R*np.cross(n,np.eye(3)).T
    return E,H


def boundary_solve(q,k2,s,o):
    """Solve four continuity equations for TE/TM amplitudes; no interface coefficients."""
    g=np.sqrt(np.array(q*q-k2,complex)+0j)
    def wave(m,d):
        grad=np.array([1j*q,0,-d*g[m]])
        E=np.array([[1.,0.],[0.,1.],[d*1j*q/g[m],0.]])
        return E,np.cross(grad,E.T).T
    def trace(E,H):
        return np.vstack([E[:2],H[:2]])
    d=(1,-1)[s]
    grad=np.array([1j*q,0,d*g[s]])
    Ei=(np.eye(3)+np.outer(grad,grad)/k2[s])/(2*g[s])
    Hi=np.cross(grad,Ei.T).T
    Er,Hr=wave(s,d)
    Et,Ht=wave(1-s,-d)
    coeff=np.linalg.solve(np.column_stack([trace(Er,Hr),-trace(Et,Ht)]),-trace(Ei,Hi))
    return Er@coeff[:2] if o==s else Et@coeff[2:]


def independent_point(w,k2,src,obs):
    """Independent quadrature: midpoint in normal wavenumber and periodic angle sum."""
    s,o=int(src[2]<0),int(obs[2]<0)
    delta=np.asarray(obs)-src
    k=np.sqrt(k2[0].real)
    qmax=40/(abs(src[2])+abs(obs[2]))+2*max(abs(np.sqrt(k2)))
    # Uniform angle for propagating spectrum, exponential map u=k*sinh(t)
    # for evanescent spectrum. Height-separated control has a rapid tail.
    a=(np.arange(240)+.5)*np.pi/(2*240)
    tmax=np.arccosh(qmax/k)
    t=(np.arange(400)+.5)*tmax/400
    qs=np.r_[k*np.sin(a),k*np.cosh(t)]
    ws=np.r_[k*k*np.sin(a)*np.cos(a)*np.pi/480,k*k*np.sinh(t)*np.cosh(t)*tmax/400]/(2*np.pi)
    E=np.zeros((3,3),complex)
    for q,wt in zip(qs,ws):
        g=np.sqrt(np.array(q*q-k2,complex)+0j)
        D=boundary_solve(q,k2,s,o)
        nn=max(64,int(1.3*q*np.linalg.norm(delta[:2])+28))
        phi=2*np.pi*np.arange(nn)/nn
        u=np.zeros((nn,3,3))
        u[:,0,0]=u[:,1,1]=np.cos(phi)
        u[:,1,0]=np.sin(phi)
        u[:,0,1]=-np.sin(phi)
        u[:,2,2]=1
        phase=np.exp(1j*q*(np.cos(phi)*delta[0]+np.sin(phi)*delta[1]))
        E+=wt*np.exp(-g[s]*abs(src[2])-g[o]*abs(obs[2]))*np.mean(phase[:,None,None]*(u@D@u.transpose(0,2,1)),axis=0)
    if s==o:
        # Closed homogeneous-space direct term in the actual (possibly lossy) medium.
        R=np.linalg.norm(delta)
        n=delta/R
        a=np.sqrt(k2[s])*R
        E+=np.exp(-1j*a)/(4*np.pi*R)*((1-(1+1j*a)/a**2)*np.eye(3)+(3+3j*a-a*a)/a**2*np.outer(n,n))
    return -1j*w*MU*E


def rel(x,y):
    return float(np.linalg.norm(x-y)/np.linalg.norm(y))


def sheet_moment(q,b):
    """Transform the real radial flow using spatial integration, exp(-i q x)."""
    x,w=legendre(72)
    rad=18*b*x
    angles=2*np.pi*np.arange(256)/256
    co=np.cos(angles)
    ring=np.mean(co*np.exp(-1j*q*rad[:,None]*co),axis=1)
    return 18*b*np.sum(w*(np.exp(-.5*(rad/b)**2)-np.exp(-.125*(rad/b)**2))*ring)


def run(which):
    rows=[]
    def record(label,error,limit,**data):
        rows.append(dict(test=label,error=float(error),limit=limit,passed=bool(error<=limit),**data))
    w,k2=materials(18e6,11,.012)
    pairs=[([.02,-.1,.19],[.24,.05,.42]),([0.,0.,-.032],[.0001,0.,-.13]),
           ([0.,0.,-.021],[.005,.003,.035]),([.1,.1,.25],[.03,-.05,-.21])]
    if which in ('all','kernel'):
        for i,(s,o) in enumerate(pairs):
            m=np.array([k2[0],k2[0]])
            actual=point(w,m,s,o)
            expected=vacuum(w,np.array(o)-s)
            for name,a,b in zip(('E','H'),actual,expected):
                record('homogeneous %d %s'%(i,name),rel(a,b),2e-8,actual=packed(a),reference=packed(b))
            e,h=point(w,k2,s,o)
            rev=point(w,k2,o,s)[0].T
            record('reciprocity %d'%i,rel(e,rev),2e-9,forward=packed(e),reverse_transpose=packed(rev))
            ref=independent_point(w,k2,s,o)
            record('independent boundary solve and plane integral %d'%i,rel(e,ref),5e-5,
                   reference=packed(ref),actual=packed(e))
        for s in ([0.,0.,.26],[0.,0.,-.21]):
            a,b=[point(w,k2,s,[.18,.06,0.],side) for side in range(2)]
            for name,x,y in [('Et',a[0][:2],b[0][:2]),('Ht',a[1][:2],b[1][:2]),
                             ('Dn',k2[0]*a[0][2],k2[1]*b[0][2]),('Bn',a[1][2],b[1][2])]:
                record('boundary '+str(s[2])+' '+name,rel(x,y),2e-8,air=packed(x),soil=packed(y))
        # Deliberately wrong air/soil current-element normalization.
        s,o=pairs[-1]
        bad=rel(point(w,k2,s,o)[0]*k2[1]/k2[0],point(w,k2,o,s)[0].T)
        record('planted normalization error rejected',int(bad<=2e-9),0,broken_error=bad)
    smoke=dict(case="synthetic control",scope="bare-normal-star",frequency_Hz=40e6,eps_r=9,sigma_S_m=.005,
               height_m=.8,depth_m=.12,radius_m=.003,gap_z_m=.1,gap_width_m=.04,radial_count=2,radial_length_m=.09,bearing_deg=13.,panels=[4,2,2])
    if which in ('all','guards'):
        for changes in [dict(coated=True),dict(scope='production'),dict(layers=[]),dict(ports=2),dict(tilt=5),
                        dict(depth_m=0),dict(depth_m=.002),dict(hub='floating'),dict(sigma_S_m=-1),
                        dict(radial_count=5),dict(frequency_Hz=float('nan')),dict(wires=[])]:
            try: check(dict(smoke,**changes))
            except ValueError as exc: record('refusal '+str(changes),0,0,reason=str(exc))
            else: record('refusal '+str(changes),1,0)
    if which in ('all','power'):
        # Internal homogeneous-medium operator control, with independently integrated
        # 3-D current transform and full-sphere far power for a complex trial current.
        sm=dict(smoke,eps_r=1,sigma_S_m=0)
        w,k2,z,B,angles,R,P,f,A,_=assemble(sm,1,2)
        trial=P@np.exp(.71j*np.arange(P.shape[1]))
        reaction=.5*(trial.conj()@A@trial).real
        dirs=np.c_[np.cos(angles),np.sin(angles),np.zeros(len(angles))]
        xyz=np.c_[np.zeros((len(z),2)),z]
        paths=[(xyz,trial[:len(z)],np.array([0,0,1]),1.)]
        for j,u in enumerate(dirs):
            nodes=xyz[0]+np.linspace(0,sm['radial_length_m'],R+1)[:,None]*u
            paths.append((nodes,np.r_[trial[len(z)+j*R:len(z)+(j+1)*R],0],u,2.))
        x,wx=legendre(14)
        uv,wu=legendre(18)
        bv=sm['radius_m']*np.exp(np.euler_gamma/2)/2
        integral=0.
        for cosine,weight in zip(2*uv-1,2*wu):
            st=np.sqrt(1-cosine*cosine)
            for phi in np.arange(24)*2*np.pi/24:
                n=np.array([st*np.cos(phi),st*np.sin(phi),cosine])
                moment=np.zeros(3,complex)
                for nodes,I,u,width in paths:
                    for m,dx in enumerate(np.diff(nodes,axis=0)):
                        pos=nodes[m]+x[:,None]*dx
                        it=I[m]*(1-x)+I[m+1]*x
                        moment+=u*np.linalg.norm(dx)*np.sum(wx*it*np.exp(1j*w/C*(pos@n)))*np.exp(-.5*(w/C*st*bv*width)**2)
                # Integrate the junction's actual annular radial current.
                hp=np.array([np.cos(phi),np.sin(phi),0])
                moment+=hp*trial[0]*np.exp(1j*w/C*cosine*z[0])*sheet_moment(-w/C*st,bv)
                amp=-1j*w*MU/(4*np.pi)*(moment-n*(n@moment))
                integral+=weight*2*np.pi/24*(amp.conj()@amp).real/(2*ETA)
        record('homogeneous finite wire full-sphere power',abs(reaction/integral-1),2e-7,
               reaction_W=float(reaction),radiated_W=float(integral))
    if which in ('all','power'):
        from spectrum import hub_source
        for qb in (.01,.2,1.,3.,5.):
            b=.003
            q=qb/b
            ref=sheet_moment(q,b)
            record(f'hub real-space radial current transform qb={qb}',abs(ref-hub_source(q,b))/b,2e-10,
                   spatial=packed(ref),spectral=packed(hub_source(q,b)))
            defect=1j*q*ref+np.exp(-.5*qb**2)-np.exp(-2*qb**2)
            record(f'hub local divergence cancellation qb={qb}',abs(defect),2e-10)
    return rows


def far_control():
    """Radiated ray from independent outgoing spectral solution in each polarization."""
    from antenna import sky
    smoke=dict(case='sky control',scope='bare-normal-star',frequency_Hz=40e6,eps_r=9,sigma_S_m=.005,
               height_m=.8,depth_m=.12,radius_m=.003,gap_z_m=.1,gap_width_m=.04,radial_count=2,radial_length_m=.09,bearing_deg=13.,panels=[4,2,2])
    w,k2,z,B,angles,R,P,f,A,_=assemble(smoke,1,0)
    trial=P@np.exp(.71j*np.arange(P.shape[1]))
    x,wx=legendre(14)
    bv=smoke['radius_m']*np.exp(np.euler_gamma/2)/2
    rows=[]
    for only_buried in [True,False]:
        I=trial.copy()
        if only_buried:
            I[B:len(z)]=0
        for theta,phi in [(.21,.6),(.88,-1.2),(1.41,.2)]:
            k=w/C
            q=k*np.sin(theta)
            g=gamma(q,k2)
            cd,sd=np.cos(phi),np.sin(phi)
            rotation=np.array([[-cd,sd,0],[-sd,-cd,0],[0,0,1]])
            D=[boundary_solve(q,k2,s,0) for s in range(2)]
            grad=np.array([1j*q,0,-g[0]])
            direct=(np.eye(3)+np.outer(grad,grad)/k2[0])/(2*g[0])
            amp=np.zeros(3,complex)
            for i,dl in enumerate(np.diff(z)):
                s=int(i<B)
                zp=z[i]+dl*x
                current=(1-x)*I[i]+x*I[i+1]
                vec=D[s][:,2]*np.sum(wx*current*np.exp(-g[s]*abs(zp)))
                if not s:
                    vec+=direct[:,2]*np.sum(wx*current*np.exp(g[0]*zp))
                amp+=vec*dl*np.exp(-.5*(q*bv)**2)
            dl=smoke['radial_length_m']/R
            for j,beta in enumerate(angles):
                u=rotation.T@np.array([np.cos(beta),np.sin(beta),0])
                arm=np.r_[I[len(z)+j*R:len(z)+(j+1)*R],0]
                for i in range(R):
                    val=np.sum(wx*((1-x)*arm[i]+x*arm[i+1])*np.exp(-1j*q*u[0]*dl*(i+x)))
                    amp+=D[1]@u*val*dl*np.exp(g[1]*z[0]-.5*(2*q*bv)**2)
            amp+=D[1][:,0]*sheet_moment(q,bv)*np.exp(g[1]*z[0])*I[0]
            amp=2*g[0]*rotation@amp
            et=np.array([np.cos(theta)*cd,np.cos(theta)*sd,-np.sin(theta)])
            omega=np.array([et@amp, np.array([-sd,cd,0])@amp])
            receive=sky(smoke,k2,z,B,angles,R,I,theta,[phi])[0]
            error=rel(receive,omega)
            rows.append(dict(test=f'radiated ray buried-only={only_buried} theta={theta}',error=error,
                             limit=2e-9,passed=error<=2e-9,stationary=packed(omega),receiving=packed(receive)))
    return rows
