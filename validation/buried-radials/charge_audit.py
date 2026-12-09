#!/usr/bin/python3 -B
"""Prolong a saved current exactly before evaluating its field on a finer nested mesh."""
import argparse
import json
from reference import np
from spectrum import materials
from gates import ascomplex
from antenna import packed
from probes import near_fields


def audit(old,new):
    c=old['case']
    if c!=new['case']: raise ValueError('geometry differs')
    w,k2=materials(c['frequency_Hz'],c['eps_r'],c['sigma_S_m'])
    z=np.array(new['vertical_z_m']);x=np.array(new['radial_nodes_m'])
    zo=old['vertical_z_m'];xo=old['radial_nodes_m']
    for coarse,fine in ((zo,z),(xo,x)):
        if any(np.min(abs(fine-p))>1e-12 for p in coarse): raise ValueError('meshes are not nested')
    v=np.interp(z,zo,ascomplex(old['vertical_A']))
    r=np.array([np.interp(x,xo,i) for i in ascomplex(old['radial_A'])])
    angles=np.array(new['radial_angles_rad']);B=list(z).index(0.)
    I=np.r_[v,r[:,:-1].ravel()]
    # Only the readout level changes here. The underlying piecewise-linear
    # source and its panel charges remain equal as distributions.
    fields=[near_fields(c,w,k2,z,B,angles,len(x)-1,I,q,x) for q in (0,1,2)]
    contributions=[]
    for j in range(3):
        data={}
        for f in ('E_V_m','H_A_m'):
            a,b=ascomplex(old['near'][j][f]),ascomplex(new['near'][j][f])
            levels=np.array([ascomplex(out[j][f]) for out in fields])
            scale=np.linalg.norm(b)
            data[f]=dict(fixed_representation_error=packed(levels[-1]-a),source_change=packed(b-levels[-1]),
                         fixed_representation_relative=np.linalg.norm(levels[-1]-a)/scale,
                         source_change_relative=np.linalg.norm(b-levels[-1])/scale,
                         readout_Q0_Q1_Q2_relative_to_Q2=(np.linalg.norm(levels-levels[-1],axis=1)/scale).tolist())
        contributions.append(data)
    def slopes(s):
        zz=np.array(s['vertical_z_m']);rr=np.array(s['radial_nodes_m']);B=list(zz).index(0.)
        vz=np.diff(ascomplex(s['vertical_A']))/np.diff(zz)
        return dict(vertical_hub=packed(vz[0]),soil_interface=packed(vz[B-1]),air_interface=packed(vz[B]),
                    radial_hub=packed(np.diff(ascomplex(s['radial_A']),axis=1)[:,0]/rr[1]))
    return dict(near=contributions,old_slopes_A_m=slopes(old),new_slopes_A_m=slopes(new),fixed_current_fields=fields)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('old');p.add_argument('new');p.add_argument('--keys',nargs=2)
    a=p.parse_args()
    with open(a.old) as f: old=json.load(f)
    with open(a.new) as f: new=json.load(f)
    if a.keys: old,new=old['samples'][a.keys[0]],new['samples'][a.keys[1]]
    print(json.dumps(audit(old,new),indent=2,allow_nan=False))
