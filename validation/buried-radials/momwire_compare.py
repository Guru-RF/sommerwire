"""Optional external process ONLY. Run with the pinned comparator venv Python."""
import os
for name in ('OPENBLAS_NUM_THREADS','MKL_NUM_THREADS','OMP_NUM_THREADS','BLIS_NUM_THREADS'):
    os.environ[name]='1'
import argparse
import importlib.metadata
import json
from pathlib import Path
import sys
import warnings
sys.dont_write_bytecode=True
import numpy as np
import momwire

C=299792458.
MU=4*np.pi*1e-7


def pack(a):
    x=np.asarray(a)
    return np.stack((x.real,x.imag),axis=-1).tolist()


def sky(c,wires,arc,jdl,power):
    """External current samples, independent tangential plane-wave boundary solve."""
    w=2*np.pi*c['frequency_Hz']
    k=w/C
    eps=np.array([1,c['eps_r']-1j*c['sigma_S_m']*MU*C*C/w])
    samples=[]
    for path,s,current in zip(wires,arc,jdl):
        direction=(path[-1]-path[0])/np.linalg.norm(path[-1]-path[0])
        samples.append((path[0]+s[:,None]*direction,direction,current))
    def ray(theta,phi):
        q=k*np.sin(theta)
        gamma=np.sqrt(q*q-k*k*eps+0j)
        hp=np.array([np.cos(phi),np.sin(phi),0])
        hs=np.array([-np.sin(phi),np.cos(phi),0])
        field=[]
        for tm,adm in [(True,eps/gamma),(False,gamma)]:
            r,t=np.linalg.solve([[1,-1],[adm[0],adm[1]]],[-1,adm[0]])
            moment=0j
            for pos,direction,current in samples:
                m=int(np.mean(pos[:,2])<0)
                d=-1j*q*direction[2]/gamma[m]
                factor=direction@(hp if tm else hs)
                inc=(factor+d)*np.cos(theta) if tm else factor
                ref=(factor-d)*np.cos(theta) if tm else factor
                e=inc*np.exp(gamma[m]*pos[:,2])*(t if m else 1)
                if not m: e+=r*ref*np.exp(-gamma[m]*pos[:,2])
                moment+=np.sum(current*e*np.exp(1j*q*(pos@hp)))
            field.append(-1j*w*MU/(4*np.pi)*moment)
        return np.array(field)
    rows=[]
    for deg in (15,45,75):
        for az in (c['bearing_deg'],c['bearing_deg']+32):
            field=ray(np.radians(deg),np.radians(az))
            rows.append(dict(theta_deg=deg,phi_deg=az,E_R_V=pack(field),
                             gain_linear=(4*np.pi*np.abs(field)**2/(2*MU*C*power)).tolist()))
    integrated=[]
    for order in (12,20):
        u,weight=np.polynomial.legendre.leggauss(order)
        flux=0.
        for theta,wu in zip(np.arccos((1+u)/2),weight/2):
            for phi in np.arange(order+4)*2*np.pi/(order+4):
                field=ray(theta,phi)
                flux+=wu*2*np.pi/(order+4)*np.vdot(field,field).real/(2*MU*C)
        integrated.append(float(flux))
    return rows,integrated


def native(c,m,qorder,sorder):
    d,h,g,width,L,N=(c[k] for k in ('depth_m','height_m','gap_z_m','gap_width_m','radial_length_m','radial_count'))
    nv,nb,nr=c['panels']
    a,b=g-width/2,g+width/2
    angles=np.radians(c['bearing_deg'])+np.arange(N)*2*np.pi/max(N,1)
    wires=[np.array([[0,0,-d],[0,0,0]]),np.array([[0,0,0],[0,0,a],[0,0,b],[0,0,h]])]
    wires.extend(np.array([[0,0,-d],[L*np.cos(v),L*np.sin(v),-d]]) for v in angles)
    counts=[[nb*m],[max(1,int(np.ceil(a*nv*m/h))),1,max(1,int(np.ceil((h-b)*nv*m/h)))]]+[[nr*m] for _ in angles]
    joints=[[(0,'end'),(1,'start')]]
    if N: joints.append([(j,'start') for j in [0,*range(2,2+N)]])
    solver=momwire.BSplineSolver(wires=wires,n_per_edge_per_wire=counts,junctions=joints,degree=2,
             feeds=[(1,g,1.)],feed_model='segment',wire_radius=c['radius_m'],wavelength=C/c['frequency_Hz'],
             ground_z=0,ground_eps=(c['eps_r'],c['sigma_S_m']),ground_model='sommerfeld',rotational_symmetry=False,
             n_qp_pair=qorder,n_qp_sommerfeld=sorder)
    placements=[dict(wire=p.wire,requested=p.requested,placed=p.placed) for p in solver.feed_placements()]
    if len(placements)!=1 or abs(placements[0]['placed']-g)>1e-12: raise ValueError('external feed plane mismatch')
    sol=solver.compute_port_solution()
    coeff=sol.coeffs[:,0]
    port=sol.y[0,0]
    arc=[]
    for path,nums in zip(wires,counts):
        s=np.r_[0,np.cumsum(np.linalg.norm(np.diff(path,axis=0),axis=1))]
        arc.append(np.r_[0,np.concatenate([np.linspace(u,v,n+1)[1:] for u,v,n in zip(s,s[1:],nums)])])
    x,wx=np.polynomial.legendre.leggauss(8)
    qp=[((s[:-1]+s[1:])[:,None]/2+np.diff(s)[:,None]*x/2).ravel() for s in arc]
    currents=solver.currents_at_knots(coeff,s_array=qp)
    jdl=[i*(np.diff(s)[:,None]*wx/2).ravel() for s,i in zip(arc,currents)]
    gap_integral=sum(jdl[1][(qp[1]>a)&(qp[1]<b)])/width
    knots=solver.currents_at_knots(coeff,s_array=arc)
    probes=[np.array([0,d/2,d-3*c['radius_m'],d]),np.array([0,3*c['radius_m'],g])]
    probes.extend(L*np.array([0,.125,.5,.875]) for _ in angles)
    fixed=solver.currents_at_knots(coeff,s_array=probes)
    slopes=solver.current_slopes(coeff,s_array=[np.array([d-1e-10]),np.array([1e-10]),*[np.array([0]) for _ in angles]])
    P=port.real/2
    rays,flux=sky(c,wires,qp,jdl,P)
    return dict(case=c,basis='BSplineSolver degree 2',feed_model=solver.feed_model,ground_model=solver.ground_model,
                fill=solver.fill_report(),accelerated=bool(momwire.accelerated),variant=momwire.accelerator_variant,
                radius_m=c['radius_m'],wires_m=[v.tolist() for v in wires],junctions=joints,counts=counts,
                segment_port_m=[a,b],feed_placements=placements,mesh=m,n_qp_pair=qorder,n_qp_sommerfeld=sorder,
                arc_nodes_m=[s.tolist() for s in arc],knot_A=[pack(i) for i in knots],probe_arc_m=[s.tolist() for s in probes],
                probe_A=[pack(i) for i in fixed],port_A=pack(port),Z_ohm=pack(1/port),accepted_W=P,
                gap_current_integral_A=pack(gap_integral),gap_readout_relative_error=abs(gap_integral-port)/abs(port),
                crossing_current_jump_A=pack(knots[0][-1]-knots[1][0]),outward_hub_sum_A=pack(knots[0][0]+sum(i[0] for i in knots[2:])),
                slopes_stake_air_A_m=[pack(slopes[0][0]),pack(slopes[1][0])],sky=rays,sky_W=flux[-1],sky_quadrature_W=flux,unresolved_W=P-flux[-1])


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('case',type=Path)
    parser.add_argument('mode',choices=['native','deck','portable-deck','near-deck','boundary-deck'])
    parser.add_argument('parameters',nargs='+')
    args=parser.parse_args()
    if importlib.metadata.version('momwire')!='0.102.0': raise ValueError('requires pinned MomWire 0.102.0')
    warnings.simplefilter('always')
    c=json.loads(args.case.read_text())
    if args.mode=='native':
        data=native(c,*map(int,args.parameters))
        print(json.dumps(data,indent=2,allow_nan=False))
        return 0
    from momwire.dropin.nec5 import render
    deck=Path(args.parameters[0]).read_text()
    if args.mode!='deck': deck=deck.replace('PT -2\n','')
    if args.mode=='near-deck':
        rho=6*c['radius_m']; az=np.radians(c['bearing_deg']+28); z=-c['depth_m']+4*c['radius_m']
        xyz='%.15g %.15g %.15g 0 0 0'%(rho*np.cos(az),rho*np.sin(az),z)
        deck=deck[:deck.index('RP ')]+'NE 0 1 1 1 '+xyz+'\nNH 0 1 1 1 '+xyz+'\nXQ\nEN\n'
    if args.mode=='boundary-deck':
        rho=6*c['radius_m']
        az=np.radians(c['bearing_deg']+28)
        xyz='%.15g %.15g -1e-6 0 0 2e-6'%(rho*np.cos(az),rho*np.sin(az))
        deck=deck[:deck.index('RP ')]+'NE 0 1 1 2 '+xyz+'\nNH 0 1 1 2 '+xyz+'\nXQ\nEN\n'
    txt=render(deck,dialect='nec4',basis=args.parameters[1])
    print(txt)
    return 2 if 'NEC ERROR' in txt.upper() else 0


if __name__=='__main__': sys.exit(main())
