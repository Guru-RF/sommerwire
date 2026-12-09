#!/usr/bin/python3 -B
"""Compare separately executed fixed-gap simulations and independent sky fluxes."""
import argparse
import json
from pathlib import Path
from reference import np
from gates import gate
from momwire_study import candidate_at,metrics


def compare(candidate,ref,coarse,low):
    c=candidate['case']
    edges=c['gap_z_m']+np.array([-.5,.5])*c['gap_width_m']
    for s in (ref,coarse,low):
        if s['case']!=c or s['ground_model']!='sommerfeld' or s['feed_model']!='segment':
            raise ValueError('geometry, soil model or port model differ')
        if max(abs(np.asarray(s['segment_port_m'])-edges))>1e-12:
            raise ValueError('fixed port edges differ')
    rows={}
    for group,a,b in [('external_mesh',coarse,ref),('external_quadrature',low,coarse)]:
        kind='mesh' if group.endswith('mesh') else 'quadrature'
        rows[group]=metrics(a,b,kind)
        for key in ('accepted_W','sky_W'):
            rows[group].append(gate(key,abs(a[key]/b[key]-1),.06 if kind=='mesh' else .002))
    rows['cross_code']=metrics(candidate_at(candidate,ref),ref,'cross-code')
    for key in ('accepted_W','sky_W'):
        rows['cross_code'].append(gate(key,abs(candidate[key]/ref[key]-1),.06))
    rows['external_power_and_port']=[]
    for name,s in [('coarse',coarse),('fine',ref),('lower-order',low)]:
        for key in ('accepted_W','sky_W'):
            rows['external_power_and_port'].append(gate(name+' positive '+key,int(s[key]<=0),0))
        flux=s['sky_quadrature_W']
        rows['external_power_and_port']+= [gate(name+' sky flux quadrature',abs(flux[0]/flux[1]-1),.002),
                                          gate(name+' sky exceeds accepted',max(0.,-s['unresolved_W'])/s['accepted_W'],2e-6),
                                          gate(name+' integral gap current',s['gap_readout_relative_error'],1e-8)]
    return dict(passed=all(r['passed'] for group in rows.values() for r in group),gates=rows)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    for name in ('candidate','fine','coarse','low'): p.add_argument(name,type=Path)
    a=p.parse_args()
    native=json.loads(a.candidate.read_text())['samples']['m4q2']
    refs=[json.loads(path.read_text()) for path in (a.fine,a.coarse,a.low)]
    r=compare(native,*refs)
    print(json.dumps(r,indent=2,allow_nan=False))
    raise SystemExit(0 if r['passed'] else 2)
