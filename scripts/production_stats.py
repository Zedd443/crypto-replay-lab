"""Portfolio-level inference on aligned daily return differentials, never on selected winners alone."""
import numpy as np
import pandas as pd
from scipy.stats import norm, skew, kurtosis
from arch.bootstrap import SPA, StepM, optimal_block_length, StationaryBootstrap


def infer(differences, *, block_days=(5, 10, 20, 40), reps=999, seed=8341, size=.10):
    """Positive differential means outperformance over a predeclared benchmark.
    Entire family must use the same calendar. Missing/constant observations fail closed.
    """
    d = pd.DataFrame(differences, dtype=float)
    if len(d)<80 or not len(d.columns) or not np.isfinite(d.to_numpy()).all():
        raise ValueError("Inference requires >=80 common days, all family members, no missing returns")
    if (d.std()<=0).any():
        raise ValueError("Degenerate series: retain in ledger, report family inference unavailable")
    x=d.to_numpy()
    corr=np.atleast_2d(np.corrcoef(x,rowvar=False))
    eigen=np.maximum(np.linalg.eigvalsh(corr),0)
    n_eff=float(eigen.sum()**2/(eigen@eigen))
    sharpe=x.mean(axis=0)/x.std(axis=0,ddof=1)
    trials=len(d.columns)
    # DSR uses variance of trial Sharpes, and is diagnostic (not proof of an
    # independent trials count, nor an autocorrelation-adjusted p-value).
    def dsr(n):
        if trials<2 or n<=1:return [None]*trials
        sd=sharpe.std(ddof=1)
        g=.5772156649015329
        expected=sd*((1-g)*norm.ppf(1-1/n)+g*norm.ppf(1-1/(n*np.e)))
        denom=1-skew(x,axis=0)*sharpe+(kurtosis(x,axis=0,fisher=False)-1)*sharpe**2/4
        return [float(norm.cdf(v)) if np.isfinite(v) else None for v in (sharpe-expected)*np.sqrt((len(x)-1)/np.where(denom>0,denom,np.nan))]
    obl=optimal_block_length(d)['stationary'].to_numpy()
    suggested=int(np.clip(round(np.median(obl[np.isfinite(obl)])),2,len(d)//3)) if np.isfinite(obl).any() else None
    blocks=sorted(set(block_days)|({suggested} if suggested else set()))
    output={}
    for b in blocks:
        if not 1<=b<len(d):continue
        zero=pd.Series(np.zeros(len(d)),index=d.index)
        sm=StepM(zero,-d,size=size,block_size=b,reps=reps,seed=seed)
        sm.compute()
        spa=SPA(zero,-d,block_size=b,reps=reps,seed=seed);spa.compute()
        # Approximate 80% detectable mean shift under centered stationary
        # bootstrap with synchronized indices, controlling maximum t statistic.
        centered=x-x.mean(axis=0)
        boot=StationaryBootstrap(b,centered,seed=seed)
        means=np.array([a[0][0].mean(axis=0) for a in boot.bootstrap(reps)])
        se=means.std(axis=0,ddof=1)
        if np.any(se<=0):raise ValueError("Degenerate bootstrap variance")
        critical=np.quantile((means/se).max(axis=1),1-size)
        mde=(critical-np.quantile(means/se,.2,axis=0))*se
        output[str(b)]={"stepm_superior":[str(v) for v in sm.superior_models],
            "spa_pvalues":{str(k):float(v) for k,v in spa.pvalues.items()},
            "approx_mde_daily_return_80pct":dict(zip(map(str,d.columns),map(float,mde)))}
    return {"trials":trials,"effective_n_heuristic":n_eff,"days":len(d),"fwer":size,
        "dsr_full_n":dict(zip(map(str,d.columns),dsr(trials))),
        "dsr_effective_n_diagnostic":dict(zip(map(str,d.columns),dsr(n_eff))),
        "optimal_stationary_block":suggested,"blocks":output,
        "limitations":"DSR iid diagnostic; MDE is stationary-bootstrap centered mean-shift estimate, not proof of power for other alternatives."}
