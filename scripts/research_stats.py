"""Conservative diagnostics; p-values are approximate under stationary weak dependence."""
import math
from itertools import combinations
import numpy as np

def hac_test(values):
    x=np.asarray(values,dtype=float); n=len(x)
    if n<30 or not np.isfinite(x).all():return 1.
    mean=x.mean(); a=x-mean; lag=min(n-1,math.ceil(n**(1/3)))
    var=float(a@a/n)
    for k in range(1,lag+1):var+=2*(1-k/(lag+1))*float(a[k:]@a[:-k]/n)
    return float(math.erfc(mean/math.sqrt(var/n)/math.sqrt(2))/2) if var>0 else 1.

def block_ci(values,seed=73,reps=399):
    x=np.asarray(values,dtype=float);n=len(x)
    if n<12 or not np.isfinite(x).all():return [None,None]
    k=math.ceil(math.sqrt(n)); rng=np.random.default_rng(seed)
    starts=rng.integers(n,size=(reps,math.ceil(n/k),1))
    samples=x[(starts+np.arange(k))%n].reshape(reps,-1)[:,:n]
    return np.quantile(samples.mean(axis=1),[.025,.975]).tolist()

def cscv_pbo(matrix):
    """Six chronological equal-length score blocks, fixed grid only. Descriptive CSCV."""
    x=np.asarray(matrix,dtype=float)
    if x.ndim!=2 or x.shape[0]<2 or x.shape[1]!=6 or not np.isfinite(x).all():return None
    outcomes=[]
    for train in combinations(range(6),3):
        test=sorted(set(range(6))-set(train));a=x[:,train].sum(axis=1);b=x[:,test].sum(axis=1)
        winners=np.flatnonzero(a==a.max())
        outcomes.append(np.mean([(np.sum(b<b[i])+.5*np.sum(b==b[i]))/len(b)<=.5 for i in winners]))
    return float(np.mean(outcomes))
