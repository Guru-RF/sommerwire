"""Frozen numerical tests. Phase is always retained; complex numbers are [Re, Im]."""
import numpy as np


def ascomplex(x):
    a=np.asarray(x,float)
    return a[...,0]+1j*a[...,1]


def gate(name,value,limit):
    return dict(test=name,value=float(value),limit=limit,passed=bool(np.isfinite(value) and value<=limit))


def invariants(s):
    port=abs(ascomplex(s['port_A']))
    P=s['accepted_W']
    arms=ascomplex(s['radial_A']) if s['radial_A'] else np.empty((0,0),complex)
    return [gate('positive accepted power',int(P<=0),0),
            gate('positive air radiation',int(s['sky_W']<=0),0),
            gate('sky exceeds accepted (fraction)',max(0.,-s['unresolved_W'])/abs(P),2e-6),
            gate('matrix work balance',abs(s['reaction_W']/P-1),1e-8),
            gate('unconstrained reaction reciprocity',s['reciprocity_raw'],1e-9),
            gate('condition times float epsilon',s['condition']*np.finfo(float).eps,1e-7),
            gate('linear solve residual',s['solve_residual'],1e-9),
            gate('gap voltage normalization',abs(s['port_weight_sum']-1),1e-12),
            gate('gap centroid in metres',abs(s['port_centroid_m']-s['case']['gap_z_m']),1e-12),
            gate('crossing current jump',abs(ascomplex(s['crossing_jump_A']))/port,1e-9),
            gate('hub KCL',abs(ascomplex(s['hub_KCL_A']))/port,1e-9),
            gate('one-sided derivative relation',s['derivative_scaled_error'],1e-8),
            gate('equal arm currents',np.max(abs(arms-arms[0]))/port if len(arms) else 0.,1e-7)]


def differences(a,b,kind):
    """Report each diagnostic; thresholds are referenced to the finer solution."""
    quadrature=kind=='quadrature'
    rotation=kind=='rotation'
    def add(key,v,m,q):
        rows.append(gate(key,v,2e-6 if rotation else (q if quadrature else m)))
    rows=[]
    za,zb=ascomplex(a['Z_ohm']),ascomplex(b['Z_ohm'])
    add('resistance',abs(za.real/zb.real-1),.05,.001)
    add('reactance',abs(za.imag-zb.imag)/max(abs(zb.imag),1.),.025,.001)
    port=abs(ascomplex(b['port_A']))
    add('terminal current',abs(ascomplex(a['port_A'])-ascomplex(b['port_A']))/port,.04,.001)
    za,zb=a['vertical_z_m'],b['vertical_z_m']
    ca,cb=ascomplex(a['vertical_A']),ascomplex(b['vertical_A'])
    c=b['case']
    near=[-c['depth_m'],-.5*c['depth_m'],-3*c['radius_m'],0,3*c['radius_m'],c['gap_z_m']]
    add('fixed vertical and junction currents',max(abs(np.interp(near,za,ca)-np.interp(near,zb,cb)))/port,.05,.001)
    if c['radial_count']:
        x=c['radial_length_m']*np.array([0,.125,.5,.875])
        ia,ib=ascomplex(a['radial_A']),ascomplex(b['radial_A'])
        delta=max(max(abs(np.interp(x,a['radial_nodes_m'],u)-np.interp(x,b['radial_nodes_m'],v))) for u,v in zip(ia,ib))
        add('fixed radial currents',delta/port,.05,.001)
    add('hemisphere radiated power',abs(a['sky_W']/b['sky_W']-1),.06,.002)
    for i,(l,r) in enumerate(zip(a['sky'],b['sky'])):
        ea,eb=ascomplex(l['E_R_V']),ascomplex(r['E_R_V'])
        add(f'complex far field {i}',np.linalg.norm(ea-eb)/np.linalg.norm(eb),.05,.001)
        ga,gb=np.array(l['gain_linear']),np.array(r['gain_linear'])
        visible=gb>max(gb)*1e-8
        add(f'resolved polarization gain dB {i}',max(abs(10*np.log10(ga[visible]/gb[visible]))),.3,.01)
    angle=np.radians(b['case']['bearing_deg']-a['case']['bearing_deg'])
    co,si=np.cos(angle),np.sin(angle)
    rot=np.array([[co,-si,0],[si,co,0],[0,0,1]])
    for i,(l,r) in enumerate(zip(a['near'],b['near'])):
        for field in ('E_V_m','H_A_m'):
            va,vb=rot@ascomplex(l[field]),ascomplex(r[field])
            add(f'near {i} {field}',np.linalg.norm(va-vb)/np.linalg.norm(vb),.10,.002)
    return rows
