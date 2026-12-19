"""Frozen, common-calendar directional pilot. Fail closed on unsupported execution/data."""
import hashlib
import json
import math
import subprocess
from collections import defaultdict
from pathlib import Path

import numpy as np
import pandas as pd
import pyarrow.parquet as pq

from backend.funding import load_funding
from scripts.production_research import ROOT, write
from scripts.production_stats import infer

DAY=86400000

def ts(d):return pd.Timestamp(d,tz='UTC')
def millis(t):return int(t.value//1_000_000)

def validate_manifest(m,p):
    if m.get('history_complete') is not True or not m.get('coverage_source'):
        raise ValueError('Verified point-in-time contract inventory including delisted symbols required')
    assets=m['assets']
    if not assets or len({a['pair'] for a in assets})!=len(assets):raise ValueError('Empty/duplicate universe')
    for a in assets:
        if not a.get('lifecycle_source') or a.get('lifecycle_verified') is not True or not isinstance(a.get('stablecoin'),bool):
            raise ValueError('Missing verified listing/delisting or stablecoin status: '+a['pair'])
        if a.get('delisted') and ts(a['delisted'])<=ts(a['listed']):raise ValueError('Invalid lifecycle')
        ts(a['listed'])
    if p['universe']['mode']!='pit_liquidity':raise ValueError('Legacy biased snapshot is exploratory notebook only')

def load_pair(data,asset,start,end):
    """Only true traded OHLCV, complete 1m buckets, true quote volume; no index substitute."""
    folder=data/'futures'/asset['pair']/'1m'
    lo=max(start,ts(asset['listed']).floor('D'))
    hi=min(end,ts(asset['delisted']).ceil('D')) if asset.get('delisted') else end
    if hi<=lo:return pd.DataFrame(columns=['open','high','low','close','volume','quote_volume'],index=pd.DatetimeIndex([],tz='UTC'))
    parts=[]
    columns=['open_time','open','high','low','close','volume','quote_volume']
    for month in pd.date_range(lo.floor('D').replace(day=1),end,freq='MS',inclusive='left'):
        if month>=hi:break
        f=folder/(month.strftime('%Y-%m')+'.parquet')
        if not f.exists():continue
        if not set(columns).issubset(pq.read_schema(f).names):raise ValueError(f'{f}: true quote_volume required')
        a=pd.read_parquet(f,columns=columns)
        t=a.pop('open_time');a.index=pd.DatetimeIndex(pd.to_datetime(t,utc=True,unit='ms' if pd.api.types.is_integer_dtype(t) else None))
        a=a.loc[(a.index>=lo)&(a.index<hi)]
        a=a.astype(float);parts.append(a)
    if not parts:raise ValueError('No price data: '+asset['pair'])
    a=pd.concat(parts)
    if not a.index.is_monotonic_increasing or not a.index.is_unique or (a.index.asi8%60_000_000_000).any():raise ValueError('Overlapping/unsorted off-grid candle data')
    if not np.isfinite(a.to_numpy()).all() or (a[['open','high','low','close']]<=0).any().any() or (a[['volume','quote_volume']]<0).any().any() or (a.high<a[['open','close','low']].max(axis=1)).any() or (a.low>a[['open','close','high']].min(axis=1)).any():raise ValueError('Invalid OHLCV')
    return a

def daily_volume(a):
    count=a.close.resample('D').count()
    return a.quote_volume.resample('D').sum().where(count==1440),count

def pick_universe(volumes,assets,calendar,p):
    u=p['universe'];w=u['lookback_days']
    score=pd.DataFrame(volumes).sort_index().rolling(w,min_periods=w).median().shift(1).reindex(calendar)
    eligibility={a['pair']:[] for a in assets}
    for d in calendar:
        candidates=[]
        for a in assets:
            sym=a['pair']
            if a['stablecoin'] and u['exclude_stablecoin']:continue
            if d<ts(a['listed'])+pd.Timedelta(days=u['listing_age_days']):continue
            if a.get('delisted') and d>=ts(a['delisted']):continue
            v=score.loc[d,sym]
            if not np.isfinite(v):raise ValueError(f'Missing prior liquidity history for {sym}, {d.date()}')
            if v>=u['min_median_dollar_volume']:candidates.append((float(v),sym))
        for _,sym in sorted(candidates,key=lambda x:(-x[0],x[1]))[:u['max_assets']]:eligibility[sym].append(millis(d))
    return eligibility

def candles(a,tf):
    g=a.resample(f'{tf}min');z=g.agg(dict(open='first',high='max',low='min',close='last',volume='sum'))
    z=z.loc[g.close.count()==tf]
    z.insert(0,'time',z.index.asi8//1_000_000);z['complete']=True
    return z.to_dict('records')

def daily_series(record,calendar):
    values=pd.Series({int(k):v for k,v in record['daily'].items()},dtype=float)
    days=pd.Index(calendar.asi8//1_000_000)
    v=values.reindex(days).ffill().fillna(1.)
    if record['open'] and int(values.index[-1])!=int(days[-1]):raise ValueError('Open position lost coverage before sample end')
    if record['adverseDDPct']>=100 or (v<=0).any():raise ValueError('Insolvency/liquidation not modeled; candidate invalid')
    return v.to_numpy()

def returns(values):
    v=np.asarray(values,float)
    return v/np.r_[1.,v[:-1]]-1

def metrics(values,counts,calendar,p):
    v=np.asarray(values,float);r=returns(v)
    dd=1-v/np.maximum.accumulate(np.r_[1.,v])[1:]
    blocks=[float(np.prod(1+x)-1) for x in np.array_split(r,3)]
    n=sum(counts);annual=n*365/len(v)
    return {'net_pct':float((v[-1]-1)*100),'daily_marked_dd_pct':float(max(dd)*100),
            'trades':int(n),'trades_per_year':annual,'positive_blocks':sum(x>0 for x in blocks),
            'blocks_pct':[100*x for x in blocks],'sharpe':float(r.mean()/r.std(ddof=1)*math.sqrt(365)) if r.std(ddof=1)>0 else None,
            'economic':bool(v[-1]>1 and max(dd)*100<=p['screen']['max_equity_dd_pct'] and annual>=p['screen']['min_trades_per_year_portfolio'])}

def worker(req):
    result=subprocess.run(['node',str(ROOT/'scripts/production_engine.mjs')],input=json.dumps(req),text=True,capture_output=True,check=True)
    return json.loads(result.stdout)

def run(p,data,manifest,output):
    validate_manifest(manifest,p)
    output=Path(output)
    if (output/'ledger.json').exists():raise ValueError('Existing run ledger: use another output folder; do not overwrite experiment results')
    output.mkdir(parents=True,exist_ok=True)
    start,end=ts(p['start']),ts(p['end_exclusive'])
    calendar=pd.date_range(start,end,freq='D',inclusive='left')
    # Extended warm-up fixed independently of results (200 daily bars).
    warm=start-pd.Timedelta(days=400)
    assets=[a for a in manifest['assets'] if not a['stablecoin']]
    volumes={};coverage={}
    for a in assets:
        q=load_pair(data,a,warm,end);v,n=daily_volume(q);volumes[a['pair']]=v;coverage[a['pair']]=n
    eligibility=pick_universe(volumes,assets,calendar,p)
    symbols=[a for a in assets if eligibility[a['pair']]]
    if not symbols:raise ValueError('No eligible markets under frozen rules')
    # All ever-eligible symbols get equal fixed initial sleeves; unused cash stays idle.
    # This asset set is fixed retrospectively and explicitly exploratory; not a live sizing rule.
    entries={c['id']:{'config':c,'status':'pending'} for c in p['configs']}
    write(output/'ledger.json',entries)
    write(output/'universe.json',{'calendar':[str(d.date()) for d in calendar],'eligible':eligibility,
        'sleeves':len(symbols),'sizing':'equal fixed sleeves; ever-eligible set known retrospectively'})
    sums=defaultdict(dict);counts=defaultdict(lambda:defaultdict(int));parts=defaultdict(dict)
    thin_sums={};failures={}
    for a in symbols:
        sym=a['pair'];days=eligibility[sym]
        # Require full eligible days and the next day open (including universe exits).
        for d in days:
            day=pd.Timestamp(d,unit='ms',tz='UTC')
            if coverage[sym].get(day,0)!=1440:
                raise ValueError(f'Incomplete eligible day {sym} {day.date()}')
        q=load_pair(data,a,warm,end);aggregated={}
        rates,report=load_funding(data/'funding',sym,days[0],min(millis(end),days[-1]+2*DAY))
        if not report['complete']:raise ValueError(f'Incomplete funding for {sym}: {report["missing_months"]}')
        for config in p['configs']:
            cid=config['id']
            if cid in failures:continue
            try:
                tf=config['tf']
                if tf not in aggregated:aggregated[tf]=candles(q,tf)
                bars=aggregated[tf];local_start=max(millis(start),days[0])
                if not any(b['time']<local_start for b in bars):raise ValueError('No causal warmup')
                csc={k:v for k,v in p['scenarios'].items() if k!='S2' or tf<=30}
                # The draw seed is deterministic but separate for each sleeve.
                seed=p['statistics']['seed']+int(hashlib.sha256(sym.encode()).hexdigest()[:8],16)
                result=worker({'bars':bars,'config':config,'scenarios':csc,'eligible':days,
                    'start':local_start,'end':millis(end),'funding':rates,
                    'draws':p['statistics']['thinning_draws'] if config.get('gate') else 0,'seed':seed})
                parts[cid][sym]={}
                for name,record in result['results'].items():
                    v=daily_series(record,calendar)
                    sums[cid][name]=sums[cid].get(name,np.zeros(len(calendar)))+v/len(symbols)
                    counts[cid][name]+=len(record['trades'])
                    parts[cid][sym][name]={'net':float(v[-1]-1),'adverse_dd_pct':record['adverseDDPct'],
                        'trades':len(record['trades']),'funding_pct':record['fundingPct'],'open_end':record['open']}
                if result['nulls']:
                    arr=np.array([daily_series(r,calendar)[-1] for r in result['nulls']])/len(symbols)
                    thin_sums[cid]=thin_sums.get(cid,np.zeros(len(arr)))+arr
                print(sym,cid,'done',flush=True)
            except (ValueError,KeyError,subprocess.CalledProcessError) as exc:
                failures[cid]=str(exc) if not isinstance(exc,subprocess.CalledProcessError) else exc.stderr[-1200:]
                entries[cid]['status']='invalid';entries[cid]['reason']=failures[cid]
        write(output/'ledger.json',entries)
    family={};daily=pd.DataFrame(index=calendar)
    for c in p['configs']:
        cid=c['id']
        if cid in failures:continue
        stress='S2' if c['tf']<=30 else 'S1'
        res={name:metrics(v,counts[cid][name],calendar,p) for name,v in sums[cid].items()}
        economic=all(res[name]['economic'] for name in ('S1',stress)) and all(r[stress]['adverse_dd_pct']<=p['screen']['max_equity_dd_pct'] for r in parts[cid].values())
        # Concentration flags (not rejection). No Tier 2 without type-matched
        # benchmark, predeclared neighbors and complete candidate-level validation.
        contributions=[r[stress]['net'] for r in parts[cid].values()]
        concentration=sum(contributions)-max(contributions)<=0 if contributions else True
        thin=None
        if cid in thin_sums:
            v=thin_sums[cid]-1
            thin={'draws':len(v),'p95_pct':float(np.quantile(v,.95)*100),'median_pct':float(np.median(v)*100),
                  'beats_p95':bool(res[stress]['net_pct']>np.quantile(v,.95)*100)}
        entries[cid].update(status='completed',tier=1 if economic else 0,scenarios=res,concentration_flag=bool(concentration),
                            thinning=thin,parts=parts[cid],tier2='not evaluated: matched-exposure benchmark and robustness pending')
        daily[cid]=returns(sums[cid][stress])
    # Inference on S1 common cost scenario only; no dropping failed candidates.
    if not failures:
        common=pd.DataFrame({c['id']:returns(sums[c['id']]['S1']) for c in p['configs']},index=calendar)
        family['A']=common
        for c in p['configs']:
            if c['category']=='modification':family.setdefault('B:'+c['parent'],pd.DataFrame(index=calendar))[c['id']]=common[c['id']]-common[c['parent']]
            if c['category']=='combination':
                # Compare both frozen components separately, not a hindsight-selected one.
                family.setdefault('D',pd.DataFrame(index=calendar))[c['id']+':parent']=common[c['id']]-common[c['parent']]
                family['D'][c['id']+':component']=common[c['id']]-common[c['component']]
        s=p['statistics'];out={}
        for name,frame in family.items():
            try:out[name]=infer(frame,block_days=s['block_days'],reps=s['bootstrap_reps'],seed=s['seed'],size=s['fwer'])
            except ValueError as e:out[name]={'unavailable':str(e)}
        write(output/'inference.json',{'family_A_benchmark':'cash only, not exposure matched','families':out,'C':'pending information diagnostics'})
    else:write(output/'inference.json',{'unavailable':'Invalid family members; never drop failed series to make a claim','failures':failures})
    daily.to_csv(output/'daily_stress_returns.csv')
    write(output/'ledger.json',entries)
    print('Completed exploratory research. No automatic Tier 2, Tier 3 or capital deployment.')
