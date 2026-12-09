#!/usr/bin/python3 -B
"""Generate and independently parse-check a single-gap NEC-4.2 GN3 input."""
import sys
sys.dont_write_bytecode=True
import math
from pathlib import Path
from geometry import load


def generate(c):
    h,d,g,w,r,L=(c[k] for k in ('height_m','depth_m','gap_z_m','gap_width_m','radius_m','radial_length_m'))
    nv,nb,nr=c['panels']
    def gw(tag,n,a,b):
        return 'GW %d %d '%(tag,n)+' '.join('%.15g'%v for v in (*a,*b,r))
    hub=(0,0,-d)
    lo,hi=g-w/2,g+w/2
    deck=['CM Original offline reference '+c['case']+'; SI. PEC metal. NEC-4.2 GN3.','CE',
          gw(1,2*nb,hub,(0,0,0)),gw(2,max(1,round(lo/w)),(0,0,0),(0,0,lo)),
          gw(3,1,(0,0,lo),(0,0,hi)),gw(4,max(2,round((h-hi)/w)),(0,0,hi),(0,0,h))]
    for j in range(c['radial_count']):
        ang=math.radians(c['bearing_deg'])+2*math.pi*j/c['radial_count']
        deck.append(gw(5+j,2*nr,hub,(L*math.cos(ang),L*math.sin(ang),-d)))
    deck += ['GE -1 0','GN 3 0 0 0 %g %.14g'%(c['eps_r'],c['sigma_S_m']),
             'FR 0 1 0 0 %.15g 0'%(c['frequency_Hz']/1e6),'EX 0 3 1 0 1 0',
             'PT -2','RP 0 3 2 1000 15 %.14g 30 32'%c['bearing_deg'],'EN']
    return '\n'.join(deck)+'\n'


def verify(c,text):
    cards=[l.split() for l in text.splitlines()]
    wires={int(t[1]):(int(t[2]),tuple(map(float,t[3:6])),tuple(map(float,t[6:9])),float(t[9])) for t in cards if t[0]=='GW'}
    def card(x): return next(t[1:] for t in cards if t[0]==x)
    def close(a,b): return math.isclose(a,b,abs_tol=1e-12)
    assert card('EX')==['0','3','1','0','1','0'] and card('GE')==['-1','0']
    assert list(map(float,card('GN')))==[3,0,0,0,c['eps_r'],c['sigma_S_m']]
    assert close(float(card('FR')[4])*1e6,c['frequency_Hz'])
    n,a,b,r=wires[3]
    assert n==1 and close((a[2]+b[2])/2,c['gap_z_m']) and close(b[2]-a[2],c['gap_width_m'])
    assert len(wires)==4+c['radial_count'] and all(close(v[3],c['radius_m']) for v in wires.values())
    assert wires[1][1]==(0,0,-c['depth_m']) and wires[1][2]==wires[2][1]==(0,0,0)
    assert wires[2][2]==a and wires[4][1]==b and wires[4][2]==(0,0,c['height_m'])
    for j in range(c['radial_count']):
        _,start,end,_=wires[5+j]
        ang=math.radians(c['bearing_deg'])+2*math.pi*j/c['radial_count']
        assert start==wires[1][1] and end[2]==start[2]
        assert close(end[0],c['radial_length_m']*math.cos(ang)) and close(end[1],c['radial_length_m']*math.sin(ang))
    return text


if __name__=='__main__':
    c=load(sys.argv[1])
    s=generate(c) if len(sys.argv)==2 else Path(sys.argv[2]).read_text()
    print(verify(c,s),end='')
