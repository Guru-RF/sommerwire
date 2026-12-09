#!/usr/bin/python3 -B
"""Run the optional pinned wheel in separate offline processes. Compare with saved v2."""
import argparse
import datetime
import json
import math
import os
from pathlib import Path
import subprocess
import sys
import time
sys.dont_write_bytecode=True
import numpy as np
from gates import ascomplex,gate
from antenna import packed


def metrics(a,b,mode):
    """a and b share the native report layout. b supplies the reference scale."""
    rows=[]
    def record(label,v,mesh,quad,cross):
        rows.append(gate(label,v,{'mesh':mesh,'quadrature':quad,'cross-code':cross}[mode]))
    za,zb=ascomplex(a['Z_ohm']),ascomplex(b['Z_ohm'])
    record('R',abs(za.real/zb.real-1),.05,.001,.05)
    record('X',abs(za.imag-zb.imag)/max(abs(zb.imag),1.),.025,.001,.03)
    ia,ib=ascomplex(a['port_A']),ascomplex(b['port_A'])
    record('port current',abs(ia-ib)/abs(ib),.04,.001,.10)
    err=max(np.max(abs(ascomplex(i)-ascomplex(j))) for i,j in zip(a['probe_A'],b['probe_A']))
    record('fixed-location signed current',err/abs(ib),.05,.001,.10)
    for i,(l,r) in enumerate(zip(a['sky'],b['sky'])):
        ea,eb=ascomplex(l['E_R_V']),ascomplex(r['E_R_V'])
        record(f'co-polar phase {i}',abs(np.angle(ea[0]/eb[0],deg=True)),5.,.1,5.)
        ga,gb=np.array(l['gain_linear']),np.array(r['gain_linear'])
        valid=gb>max(gb)*1e-8
        record(f'resolved partial gain dB {i}',max(abs(10*np.log10(ga[valid]/gb[valid]))),.3,.01,.5)
    return rows


def candidate_at(s,b):
    v=ascomplex(s['vertical_A'])
    z=s['vertical_z_m']
    xx=b['probe_arc_m']
    values=[np.interp(np.array(xx[0])-s['case']['depth_m'],z,v),np.interp(xx[1],z,v)]
    for x,i in zip(xx[2:],s['radial_A']):
        values.append(np.interp(x,s['radial_nodes_m'],ascomplex(i)))
    return dict(s,probe_A=[packed(v) for v in values])


def boundary(text,c):
    fields=[]
    for title in ('NEAR ELECTRIC FIELDS','NEAR MAGNETIC FIELDS'):
        if title not in text: return dict(status='unavailable')
        block=text.split(title,1)[1]
        rows=[]
        for line in block.splitlines():
            t=line.split()
            if len(t)==9:
                try: v=np.array(list(map(float,t)))
                except ValueError: continue
                rows.append(v[3::2]*np.exp(1j*np.radians(v[4::2])))
                if len(rows)==2: break
        if len(rows)!=2: return dict(status='unparsed')
        fields.append(rows)
    (es,ea),(hs,ha)=fields
    c0=299792458.;mu=4e-7*math.pi
    er=c['eps_r']-1j*c['sigma_S_m']*mu*c0*c0/(2*np.pi*c['frequency_Hz'])
    pairs=[('Et',es[:2],ea[:2]),('Ht',hs[:2],ha[:2]),('Dn',es[2]*er,ea[2]),('Bn',hs[2],ha[2])]
    rows=[gate(tag,np.linalg.norm(a-b)/max(np.linalg.norm(a),np.linalg.norm(b),1e-20),.01) for tag,a,b in pairs]
    return dict(status='evaluated',fields_soil_air=packed(np.array(fields)),gates=rows)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('comparator_python',type=Path)
    parser.add_argument('v2_output',type=Path)
    parser.add_argument('new_output',type=Path)
    parser.add_argument('--include-new-holdout',action='store_true')
    args=parser.parse_args()
    base=Path(__file__).resolve().parent
    out=args.new_output.resolve()
    out.mkdir(parents=True,exist_ok=False)
    (out/'cache').mkdir()
    env=dict(PATH='/usr/bin:/bin',LANG='C.UTF-8',PYTHONDONTWRITEBYTECODE='1',OPENBLAS_NUM_THREADS='1',
             OMP_NUM_THREADS='1',MKL_NUM_THREADS='1',BLIS_NUM_THREADS='1',XDG_CACHE_HOME=str(out/'cache'),
             TMPDIR=str(out/'cache'))
    calls=[];reports={}
    def invoke(case,tag,command):
        name=case+'-'+tag
        # The comparator receives geometry only, never candidate output.
        cmd=[str(args.comparator_python.absolute()),'-B',str(base/'momwire_compare.py'),str(base/'cases'/(case+'.json')),*command]
        utc=datetime.datetime.now(datetime.timezone.utc).isoformat();start=time.monotonic()
        with (out/(name+'.stdout')).open('wb') as stdout,(out/(name+'.stderr')).open('wb') as stderr:
            rc=subprocess.run(cmd,cwd=out,env=env,stdout=stdout,stderr=stderr).returncode
        calls.append(dict(tag=name,argv=cmd,cwd=str(out),status=rc,started_utc=utc,seconds=time.monotonic()-start))
        (out/'calls.json').write_text(json.dumps(calls,indent=2))
        print(name,rc,flush=True)
        return rc,(out/(name+'.stdout')).read_text()
    cases=['primary','holdout','whip']
    if args.include_new_holdout: cases.append('holdout-v3')
    for case in cases:
        data={}
        result={}
        for mesh,order,sorder in [(1,32,5),(2,16,3),(2,32,5),(4,32,5)]:
            tag=f'm{mesh}q{order}'
            rc,txt=invoke(case,tag,['native',str(mesh),str(order),str(sorder)])
            if rc==0: data[tag]=json.loads(txt)
        if len(data)==4:
            r=data['m4q32']
            result['reference_mesh']=metrics(data['m2q32'],r,'mesh')
            result['reference_quadrature']=metrics(data['m2q16'],data['m2q32'],'quadrature')
            result['feed_match']=[gate(k,d['gap_readout_relative_error'],1e-8) for k,d in data.items()]
            s=json.loads((args.v2_output/(case+'.stdout')).read_text())['samples']['m4q2']
            result['cross_code']=metrics(candidate_at(s,r),r,'cross-code')
        if case!='whip':
            deck=str(base/'decks'/(case+'.nec'))
            for basis in ('bs2','sinusoidal','razor2p'):
                for mode in (('deck','portable-deck','near-deck','boundary-deck') if basis!='razor2p' else ('portable-deck',)):
                    rc,txt=invoke(case,mode+'-'+basis,[mode,deck,basis])
                    info=dict(status=rc,errors=[s.strip() for s in txt.splitlines() if 'NEC ERROR' in s.upper()],
                              has_input_report='ANTENNA INPUT PARAMETERS' in txt,has_pattern='RADIATION PATTERNS' in txt,
                              has_E='NEAR ELECTRIC FIELDS' in txt,has_H='NEAR MAGNETIC FIELDS' in txt)
                    if mode=='boundary-deck' and rc==0:
                        info['boundary']=boundary(txt,json.loads((base/'cases'/(case+'.json')).read_text()))
                    result[mode+'-'+basis]=info
        reports[case]=result
        (out/'comparisons.json').write_text(json.dumps(reports,indent=2,allow_nan=False))
    complete=all('cross_code' in r and all(x['passed'] for group in ('reference_mesh','reference_quadrature','feed_match','cross_code')
                                           for x in r[group]) for r in reports.values())
    return 0 if complete else 2


if __name__=='__main__': sys.exit(main())
