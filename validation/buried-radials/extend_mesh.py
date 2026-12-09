#!/usr/bin/python3 -B
"""Post-freeze M8 diagnostic using the v2 M4 result as its comparison."""
import os
for name in ('OPENBLAS_NUM_THREADS','MKL_NUM_THREADS','OMP_NUM_THREADS','BLIS_NUM_THREADS'):
    os.environ[name]='1'
import json
from pathlib import Path
import sys
sys.dont_write_bytecode=True
from antenna import sample
from geometry import load
from gates import differences,invariants

case=load(sys.argv[1])
previous=json.loads(Path(sys.argv[2]).read_text())['samples']['m4q2']
if case!=previous['case'] or previous['mesh_multiplier']!=4 or previous['integration_level']!=2:
    raise SystemExit('refused mismatched comparison')
current=sample(case,8,2)
rows=invariants(current)+differences(previous,current,'mesh')
ok=all(r['passed'] for r in rows)
print(json.dumps(dict(stage='additional M4 to M8 mesh interval',original_mesh_gate='retained',
                      sample=current,gates=rows,interval_passed=ok),indent=2,allow_nan=False))
sys.exit(0 if ok else 2)
