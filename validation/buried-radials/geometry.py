"""Closed input grammar for one upward vertical and an outward equal-arm star."""
import json
import math
import numpy as np

KEYS = set("case scope frequency_Hz eps_r sigma_S_m height_m depth_m radius_m gap_z_m gap_width_m radial_length_m radial_count bearing_deg panels".split())


def load(path):
    def pairs(items):
        if len(dict(items)) != len(items):
            raise ValueError("duplicate key")
        return dict(items)
    with open(path) as f:
        return check(json.load(f,object_pairs_hook=pairs))


def check(c):
    if set(c) != KEYS or c['scope'] != 'bare-normal-star' or type(c['case']) != str:
        raise ValueError("requires exact offline bare-normal-star schema")
    for key in KEYS-{'scope','case','panels'}:
        if type(c[key]) not in (int,float) or not math.isfinite(c[key]):
            raise ValueError("finite numeric field required: "+key)
    if type(c['panels']) != list or len(c['panels'])!=3 or any(type(n)!=int or n<0 for n in c['panels']):
        raise ValueError("panels must be three nonnegative integers")
    nv,nb,nr = c['panels']
    arms,L,a,g,h,d = (c[k] for k in ('radial_count','radial_length_m','radius_m','gap_z_m','height_m','depth_m'))
    if type(arms)!=int or arms not in (0,2,3,4) or nv<2 or nb<2:
        raise ValueError("unsupported junction or mesh")
    if (arms and (nr<2 or L<20*a)) or (not arms and (nr or L)):
        raise ValueError("inconsistent radial geometry")
    if not 0<c['gap_width_m']<2*min(g,h-g):
        raise ValueError('single gap support must lie entirely in air')
    if not (a>0 and d>=12*a and g>2*a and h-g>2*a and c['frequency_Hz']>0 and c['eps_r']>=1 and c['sigma_S_m']>0):
        raise ValueError("requires slender, separated bare geometry and passive soil")
    return c


def section(length, pitch, first, left=False, right=False):
    """Grow panel widths from a physical endpoint, then fit the interval exactly."""
    if left and right:
        half = section(length/2, pitch, first, True)
        return np.r_[half, length-half[-2::-1]]
    if right:
        return length-section(length,pitch,first,True)[::-1]
    if not left:
        return np.linspace(0,length,max(1,int(np.ceil(length/pitch-1e-12)))+1)
    ends = [0.]
    while True:
        step = min(pitch, first+.65*ends[-1])
        if ends[-1]+step > length: break
        ends.append(ends[-1]+step)
    if len(ends)==1: return np.array([0.,length])
    fitted=np.array(ends)*(length/ends[-1])
    fitted[-1]=length
    return fitted


def coordinates(c, refinement, layout):
    h,d,L,a=(c[k] for k in ('height_m','depth_m','radial_length_m','radius_m'))
    na,nb,nr=c['panels']
    if layout=='uniform':
        return (np.linspace(-d,0,nb*refinement+1),np.linspace(0,h,na*refinement+1),
                np.linspace(0,L,nr*refinement+1))
    if layout not in ('aligned','hub','cross','both'): raise ValueError('unknown mesh layout')
    hub=layout in ('hub','both')
    cross=layout in ('cross','both')
    def subdivide(nodes):
        return np.r_[np.concatenate([np.linspace(u,v,refinement+1)[:-1]
                               for u,v in zip(nodes,nodes[1:])]), nodes[-1]]
    soil=section(d,d/nb,6.1*a,hub,cross)-d
    gap=c['gap_z_m']+np.array([-.5,.5])*c['gap_width_m']
    low=section(gap[0],h/na,6.1*a,cross)
    mid=section(gap[1]-gap[0],h/na,6.1*a)+gap[0]
    high=section(h-gap[1],h/na,6.1*a)+gap[1]
    radial=section(L,L/nr,6.1*a,hub) if nr else np.array([0.])
    return subdivide(soil),subdivide(np.r_[low,mid[1:],high[1:]]),subdivide(radial) if nr else radial


def mesh(c, refinement, k2, layout='uniform'):
    if max(abs(np.sqrt(k2)))*c["radius_m"] > .15:
        raise ValueError("radius exceeds electrically thin reference scope")
    soil,air,radial=coordinates(c,refinement,layout)
    z=np.r_[soil,air[1:]]
    B,R=len(soil)-1,len(radial)-1
    arms=c['radial_count']
    if min(np.r_[np.diff(z),np.diff(radial)]) < 1.5*c['radius_m']*(1-1e-12):
        raise ValueError("panels shorter than 1.5 radii outside reference mesh scope")
    angles = np.radians(c['bearing_deg']) + np.arange(arms)*2*np.pi/max(arms,1)
    # One physical coefficient per vertical node; radial tips are identically
    # zero. Eliminate hub and interface values explicitly.
    N = len(z)+R*arms
    free = [i for i in range(N) if i not in (0,B,len(z)-1)]
    P = np.zeros((N,len(free)),complex)
    P[free,np.arange(len(free))]=1
    if arms:
        P[0] = -P[len(z)::R].sum(axis=0)
    hm,hp = -z[B-1],z[B+1]
    P[B] = (hp*k2[0]*P[B-1] + hm*k2[1]*P[B+1])/(hm*k2[1]+hp*k2[0])
    plane = c['gap_z_m']
    f = np.zeros(N)
    width = c['gap_width_m']
    for j,dz in enumerate(np.diff(z)):
        lo,hi = max(z[j],plane-width/2), min(z[j+1],plane+width/2)
        if hi>lo:
            fraction = ((hi+lo)/2-z[j])/dz
            f[j:j+2] += (hi-lo)/width*np.array([1-fraction,fraction])
    return z,B,angles,R,P,f
