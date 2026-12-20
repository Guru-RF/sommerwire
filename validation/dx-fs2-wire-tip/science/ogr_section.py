"""Open two-dimensional quasi-static section: PEC core (radius a) inside a round jacket (radius b, complex eps_j) whose
lowest point is `gap` above a flat half-space with image coefficient K=(eps_soil-1)/(eps_soil+1) (complex). All charge lies
in air, so the half-space is represented exactly by G(r,r') = -ln|r-r'| + K ln|r-mirror(r')| (potential in units q/(2 pi eps0)).
Unknowns: total surface charge on the core, polarisation charge on the jacket surface; piecewise-constant on straight
panels with CLOSED-FORM panel integrals of the log kernel and of its normal derivative (no cutoff anywhere).
phat = V_core/q_free * 2 pi eps0.   Thin-wire reference of the 3-D operator: phat_tw = -ln a + K ln(2h), h = b+gap.
dphat = phat - phat_tw is the local correction added once to the scalar-potential term of the 3-D operator."""
import numpy as np
def _F(x,v):
    with np.errstate(divide='ignore',invalid='ignore'):
        r2=x*x+v*v;f=np.where(r2>0,.5*x*np.log(np.where(r2>0,r2,1.)),0.)-x+np.where(v!=0,v*np.arctan2(x,np.abs(v))*np.sign(v),0.)
    return f
def panel_ints(P,nrm,A,B):
    """Int over segment A->B of ln|P-r'| ds' and of n_P . grad_P ln|P-r'|. P (n,2), nrm (n,2), A,B (m,2) -> (n,m)."""
    d=B-A;l=np.hypot(d[:,0],d[:,1]);tau=d/l[:,None];nu=np.stack((-tau[:,1],tau[:,0]),1)
    rel=P[:,None,:]-A[None,:,:];u=(rel*tau[None]).sum(-1);v=(rel*nu[None]).sum(-1);v=np.where(np.abs(v)<1e-15*l[None,:],0.,v)
    I=_F(u,v)-_F(u-l[None,:],v)
    with np.errstate(divide='ignore',invalid='ignore'):
        r0=u*u+v*v;r1=(u-l[None,:])**2+v*v;du=.5*(np.log(np.where(r0>0,r0,1.))-np.log(np.where(r1>0,r1,1.)))
        av=np.abs(v);dv=np.where(v!=0,np.sign(v)*(np.arctan2(u,av)-np.arctan2(u-l[None,:],av)),0.)
    gx=du[...,None]*tau[None]+dv[...,None]*nu[None];return I,(gx*nrm[:,None,:]).sum(-1)
def edges(n,tmin,law='geometric'):
    """Half-circle angles from the lowest point (0) to the top (pi), clustered at the lowest point: about n/2 panels growing
    geometrically from pi*tmin, then about n/2 uniform panels (so the chord error also falls with n)."""
    cap=2*np.pi/n;r=(1/tmin)**(2./n) if law=='geometric' else (1/tmin)**(3./n);e=[0.,np.pi*tmin]
    while e[-1]<np.pi:e.append(e[-1]+min(e[-1]*(r-1),cap))
    e=np.array(e)*np.pi/e[-1];return np.concatenate((-e[::-1],e[1:]))
def circle(R,h,e):
    pts=np.stack((R*np.sin(e),(h-R)+2*R*np.sin(e/2)**2),1);A=pts[:-1];B=pts[1:];mid=(A+B)/2;d=B-A;l=np.hypot(d[:,0],d[:,1])
    nrm=np.stack((-d[:,1],d[:,0]),1)/l[:,None];c=mid-np.array([0.,h]);nrm*=np.sign((nrm*c).sum(1))[:,None];return A,B,mid,nrm,l
def solve(a,b,gap,eps_j,K,n=96,tmin=1e-5,law='geometric',core_tmin=1e-3,want_cond=False):
    h=b+gap;Ac,Bc,Pc,Nc,lc=circle(a,h,edges(n,core_tmin,law));Aj,Bj,Pj,Nj,lj=circle(b,h,edges(n,tmin,law))
    bare=abs(eps_j-1)<1e-14
    if bare:A,B,P,N=Ac,Bc,Pc,Nc
    else:A,B,P,N=np.vstack((Ac,Aj)),np.vstack((Bc,Bj)),np.vstack((Pc,Pj)),np.vstack((Nc,Nj))
    m=np.array([1.,-1.]);I,H=panel_ints(P,N,A,B);np.fill_diagonal(H,0.)
    if not bare:H[len(Pc):,len(Pc):]=(2*np.arcsin(lj/(2*b))*b/(2*b))[None,:]   # exact: n.grad ln|P-r'| = 1/(2b) for P, r' on one circle
    Ii,Hi=panel_ints(P,N,(A*m)[:, :],(B*m)[:, :])
    G=-I+K*Ii;Hn=-H+K*Hi;nc=len(Pc);M=np.array(G,complex);rhs=np.zeros(len(P),complex);rhs[:nc]=1
    if not bare:
        lam=(eps_j-1)/(eps_j+1);M[nc:]=lam*Hn[nc:];M[nc:,nc:]+=np.pi*np.eye(len(Pj))
    s=np.linalg.solve(M,rhs);qf=eps_j*(s[:nc]*lc).sum()
    phat=1/qf;ptw=-np.log(a)+K*np.log(2*h)
    res=dict(phat=phat,phat_thin_wire=ptw,dphat=phat-ptw,q_free=qf,q_total=(s[:nc]*lc).sum()+(0 if bare else (s[nc:]*lj).sum()),unknowns=len(P),
      cond=float(np.linalg.cond(M,1)) if want_cond else None,residual=float(np.linalg.norm(M@s-rhs)/np.linalg.norm(rhs)),min_panel_m=float(min(lc.min(),lj.min())))
    return res,dict(P=P,sigma=s,nc=nc)
def bare_image_series(a,h,K,tol=1e-15,itmax=400):
    """Independent exact construction for a BARE conducting cylinder over the half-space: iterated Kelvin images
    (plane image -K*lam at mirrored height; cylinder images -lam' at the inverse point and +lam' at the centre)."""
    inside=[(h,1.+0j)];allin=[];allout=[]
    for _ in range(itmax):
        new={}
        for z,lam in inside:
            allin.append((z,lam));zo,lo=-z,-K*lam;allout.append((zo,lo));D=h-zo
            for zz,ll in ((h-a*a/D,-lo),(h,lo)):new[zz]=new.get(zz,0)+ll
        inside=list(new.items())
        if sum(abs(l) for _,l in inside)<tol:break
    pts=[(0.,h+a),(a,h),(0.,h-a),(a*np.sin(1.),h-a*np.cos(1.))];V=[]
    for x,z in pts:V.append(sum(-l*np.log(np.hypot(x,z-zc)) for zc,l in allin+allout))
    V=np.array(V);return dict(phat=V.mean(),surface_spread=float(np.abs(V-V.mean()).max()),q_inside=sum(l for _,l in allin),terms=len(allin))
