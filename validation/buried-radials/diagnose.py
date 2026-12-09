#!/usr/bin/python3 -B
"""Obtain one finite-mesh estimate, with independent fill/readout controls."""
import argparse
import json
import time
from reference import sample, load

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('case')
    parser.add_argument('layout',choices=['uniform','aligned','hub','cross','both'])
    parser.add_argument('mesh',type=int,choices=[1,2,4])
    parser.add_argument('fill',type=int,choices=[0,1,2])
    parser.add_argument('readout',type=int,choices=[0,1,2])
    args=parser.parse_args()
    start=time.monotonic()
    report=sample(load(args.case),args.mesh,args.fill,args.layout,args.readout)
    report['elapsed_s']=time.monotonic()-start
    print(json.dumps(report,indent=2,allow_nan=False))

if __name__=='__main__': main()
