#!/usr/bin/python3 -B
"""Offline planar-interface reference. Every single-discretization result is diagnostic."""
import argparse
import json
import os
import sys
sys.dont_write_bytecode=True
for name in ('OPENBLAS_NUM_THREADS','OMP_NUM_THREADS','MKL_NUM_THREADS','BLIS_NUM_THREADS'):
    os.environ[name]='1'
import numpy as np
from antenna import sample
from controls import run,far_control
from gates import differences,invariants,ascomplex,gate
from geometry import load


def solve(c):
    samples={}
    rows=[]
    for m,q in [(1,2),(2,0),(2,1),(2,2),(4,2)]:
        s=sample(c,m,q)
        samples[f'm{m}q{q}']=s
        rows+=label(invariants(s),f'm{m}q{q}')
    for a,b,kind,decision in [('m2q0','m2q1','quadrature',False),('m2q1','m2q2','quadrature',True),
                               ('m1q2','m2q2','mesh',False),('m2q2','m4q2','mesh',True)]:
        for r in differences(samples[a],samples[b],kind):
            rows.append(dict(r,stage=f'{kind} {a} to {b}',decision=decision))
    ok=all(r['passed'] for r in rows if r['decision'])
    return dict(status='numerically converged' if ok else 'REFUSED numerical qualification',samples=samples,gates=rows),ok


def radial_solve(c):
    """Two resolved refinements and the enclosing factor-of-two comparison."""
    if not c['radial_count']: raise ValueError('radial convergence requires a connected buried star')
    from field_check import check
    samples={}
    rows=[]
    for m,q in ((1,2),(2,0),(2,1),(2,2),(3,2),(4,2)):
        key=f'm{m}q{q}'
        samples[key]=sample(c,m,q,'both')
        rows.extend(label(invariants(samples[key]),key))
        angle=np.radians(c['bearing_deg']+28)
        a=c['radius_m']
        expected=np.array([[6*a*np.cos(angle),6*a*np.sin(angle),height]
                           for height in (-c['depth_m']+4*a,-3*a,3*a)])
        positions=np.array([p['xyz_m'] for p in samples[key]['near']])
        rows.extend(label([gate('fixed physical probe coordinates in metres',
                                np.max(abs(positions-expected)),1e-12)],key))
    component_deltas=[]
    for a,b,kind,decision in [('m2q0','m2q1','quadrature',False),('m2q1','m2q2','quadrature',True),
                               ('m1q2','m2q2','mesh',False),('m2q2','m3q2','mesh',True),
                               ('m3q2','m4q2','mesh',True),('m2q2','m4q2','mesh',True)]:
        rows.extend(dict(r,stage=f'{kind} {a} to {b}',decision=decision)
                    for r in differences(samples[a],samples[b],kind))
        for j,(left,right) in enumerate(zip(samples[a]['near'],samples[b]['near'])):
            for field in ('E_V_m','H_A_m'):
                v=ascomplex(right[field])
                delta=ascomplex(left[field])-v
                for axis,d in zip('xyz',delta):
                    row=gate(f'probe {j} {field} {axis}',abs(d)/np.linalg.norm(v),.002 if kind=='quadrature' else .10)
                    component_deltas.append(dict(row,interval=[a,b],difference=[d.real,d.imag],decision=decision))
    fields=check(samples['m4q2'])
    rows.extend(label(fields['gates'],'independent fixed-current readout'))
    rows.extend(label([gate('planted field error rejected',int(fields['planted_error']['passed']),0)],'negative control'))
    ok=all(row['passed'] for row in rows+component_deltas if row['decision'])
    return dict(status='numerically converged' if ok else 'REFUSED numerical qualification',
                samples=samples,gates=rows,component_deltas=component_deltas,field_check=fields),ok


def label(rows,stage):
    return [dict(r,stage=stage,decision=True) for r in rows]


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    cmd=parser.add_subparsers(dest='action',required=True)
    t=cmd.add_parser('controls')
    t.add_argument('group',choices=['all','kernel','power','far','guards'])
    for name in ('solve','legacy-solve','sample'):
        p=cmd.add_parser(name)
        p.add_argument('case')
        if name=='sample':
            p.add_argument('mesh',type=int,choices=[1,2,4])
            p.add_argument('integration',type=int,choices=[0,1,2])
    args=parser.parse_args()
    if args.action=='controls':
        rows=run(args.group)
        if args.group in ('all','far'): rows+=far_control()
        report=dict(gates=rows)
        ok=all(r['passed'] for r in rows)
    else:
        c=load(args.case)
        if args.action=='sample':
            s=sample(c,args.mesh,args.integration)
            rows=invariants(s)
            report=dict(status='diagnostic only',sample=s,gates=rows)
            ok=all(r['passed'] for r in rows)
        else:
            report,ok=(radial_solve(c) if c['radial_count'] and args.action=='solve' else solve(c))
    print(json.dumps(report,indent=2,allow_nan=False))
    return 0 if ok else 2


if __name__=='__main__':
    try: sys.exit(main())
    except (ValueError,KeyError,OverflowError,OSError,np.linalg.LinAlgError,FloatingPointError) as err:
        print(f'REFUSED: {err}',file=sys.stderr)
        sys.exit(2)
