#!/usr/bin/python3 -B
"""Replay frozen validation into a NEW output directory. Reports every refusal."""
import argparse
import datetime
import json
import os
from pathlib import Path
import subprocess
import sys
import time
sys.dont_write_bytecode=True
for name in ('OPENBLAS_NUM_THREADS','MKL_NUM_THREADS','OMP_NUM_THREADS','BLIS_NUM_THREADS'):
    os.environ[name]='1'
from gates import differences

HERE=Path(__file__).resolve().parent


def study(out):
    out.mkdir(parents=True,exist_ok=False)
    calls=[]
    def invoke(tag,args):
        cmd=[str(HERE/args[0]),*args[1:]]
        start=time.monotonic()
        utc=datetime.datetime.now(datetime.timezone.utc).isoformat()
        with (out/(tag+'.stdout')).open('wb') as stdout,(out/(tag+'.stderr')).open('wb') as stderr:
            rc=subprocess.run(cmd,cwd=HERE,stdout=stdout,stderr=stderr).returncode
        calls.append(dict(name=tag,argv=cmd,cwd=str(HERE),status=rc,started_utc=utc,seconds=time.monotonic()-start))
        (out/'calls.json').write_text(json.dumps(calls,indent=2)+'\n')
        print(tag,rc,flush=True)
        return rc
    invoke('controls',['reference.py','controls','all'])
    for name in ('primary','holdout','holdout-v3'):
        invoke('deck-'+name,['deck.py',f'cases/{name}.json',f'decks/{name}.nec'])
    for name in ('whip','whip-narrow','whip-feed-eighth','primary','primary-frequency','primary-rotated','holdout','holdout-v3'):
        invoke(name,['reference.py','legacy-solve',f'cases/{name}.json'])
    def doc(tag):
        return json.loads((out/(tag+'.stdout')).read_text())
    scene=doc('primary')['samples']['m4q2']
    rot=differences(scene,doc('primary-rotated')['samples']['m4q2'],'rotation')
    # Deliberately corrupt a copy of the saved port to exercise the decision gate.
    defective=dict(scene,Z_ohm=[2*scene['Z_ohm'][0],scene['Z_ohm'][1]])
    catches=any(r['test']=='resistance' and not r['passed'] for r in differences(scene,defective,'mesh'))
    interp=[]
    for case in ('whip','whip-narrow','whip-feed-eighth'):
        for sample in ('m1q2','m4q2'):
            z=doc(case)['samples'][sample]['Z_ohm']
            for name,(r,x) in [('GN2',(58.76,-765.42)),('GN3',(58.88,-765.56))]:
                interp.append(dict(case=case,sample=sample,publication=name,reported=[r,x],observed=z,
                                   delta_ohm=[z[0]-r,z[1]-x],within_context_band=abs(z[0]/r-1)<=.1 and abs(z[1]/x-1)<=.05))
    summary=dict(controls=doc('controls')['gates'],rotation=rot,planted_resistance_error_caught=catches,
                 benchmark_context=interp,
                 decisions={row['name']:row['status'] for row in calls},
                 independent_radial_primary='separate comparator study',independent_radial_holdout='separate comparator study',measured_data='missing')
    (out/'study.json').write_text(json.dumps(summary,indent=2,allow_nan=False)+'\n')
    return 2 if not all(r['passed'] for r in rot) or not catches or any(row['status'] for row in calls) else 0


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('new_output_directory',type=Path)
    sys.exit(study(parser.parse_args().new_output_directory.resolve()))
