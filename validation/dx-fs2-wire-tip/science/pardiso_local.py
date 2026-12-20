"""Private sequential LP64 Intel PARDISO factor on a SciPy complex matrix. No analysis defaults changed."""
import ctypes as C
from pathlib import Path
import numpy as np
from scipy import sparse
import os

class IntelFactor:
    def __init__(self,matrix,symmetric=False):
        self._lib=C.CDLL(os.environ['TRANSITION_MKL_RT'])
        self.pt=(C.c_void_p*64)()
        self.ip=np.zeros(64,dtype=np.int32)
        self.mt=C.c_int32(6 if symmetric else 13)
        self._lib.pardisoinit(self.pt,C.byref(self.mt),self._addr(self.ip))
        self.ip[34]=1
        self.ip[26]=1
        self.ip[17]=-1
        self.ip[18]=-1
        if symmetric:
            d=matrix-matrix.T
            asym=np.max(np.abs(d.data),initial=0)/np.max(np.abs(matrix.data))
            if asym>1e-13: raise ValueError(f'not complex symmetric: {asym}')
        self.a=(sparse.triu(matrix,format='csr') if symmetric else matrix.tocsr()).copy()
        self.a.setdiag(self.a.diagonal());self.a.sort_indices()
        self.values=np.ascontiguousarray(self.a.data,dtype=np.complex128)
        self.indices=np.ascontiguousarray(self.a.indices,dtype=np.int32)
        self.ptr=np.ascontiguousarray(self.a.indptr,dtype=np.int32)
        self.perm=np.zeros(matrix.shape[0],dtype=np.int32)
        self.n=C.c_int32(matrix.shape[0])
        self.closed=False
        dummy=np.zeros(1,dtype=np.complex128)
        self._call(12,dummy,dummy,1)
    @property
    def nnz(self):return int(self.ip[17])
    @staticmethod
    def _addr(a):return C.c_void_p(a.ctypes.data)
    def _call(self,phase,rhs,sol,nrhs):
        codes=[C.c_int32(k) for k in (1,1,phase,nrhs,0,0)]
        maxfct,mnum,phase,nrhs,msg,err=codes
        self._lib.pardiso(self.pt,C.byref(maxfct),C.byref(mnum),C.byref(self.mt),C.byref(phase),C.byref(self.n),
                         self._addr(self.values),self._addr(self.ptr),self._addr(self.indices),self._addr(self.perm),
                         C.byref(nrhs),self._addr(self.ip),C.byref(msg),self._addr(rhs),self._addr(sol),C.byref(err))
        if err.value: raise RuntimeError(f'PARDISO phase {phase.value} returned {err.value}')
    def solve(self,rhs,trans='N'):
        rhs=np.array(rhs,dtype=np.complex128,order='F',copy=True)
        if rhs.ndim not in (1,2) or rhs.shape[0]!=self.n.value:raise ValueError('bad right hand side dimensions')
        self.ip[11]={'N':0,'H':1,'T':2}[trans]
        sol=np.zeros_like(rhs,order='F')
        self._call(33,rhs,sol,rhs.shape[1] if rhs.ndim==2 else 1)
        self.ip[11]=0
        return sol
    def close(self):
        if not self.closed:
            dummy=np.zeros(1,np.complex128)
            self._call(-1,dummy,dummy,1);self.closed=True

def basic_test():
    dense=np.array([[2+.3j, .7, .5j],[.2+.1j,-3+4j,-1j],[1j,3+1j,.8]],np.complex128)
    rhs=np.arange(6).reshape(3,2)+.6j
    checks=[]
    for symmetric in (False,True):
        a=dense+dense.T if symmetric else dense.copy()
        fac=IntelFactor(sparse.csc_matrix(a),symmetric)
        for t,m in [('N',a),('H',a.conj().T),('T',a.T)]:
            delta=np.max(abs(fac.solve(rhs,t)-np.linalg.solve(m,rhs)))
            if np.linalg.norm(delta)>1e-11:raise ValueError(f'{symmetric} {t}: {delta}')
            checks.append([symmetric,t,delta])
        fac.close()
    return checks
if __name__=='__main__':
    import json
    print(json.dumps(basic_test(),indent=2))
