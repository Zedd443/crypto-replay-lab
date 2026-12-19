"""Runnable offline external-source exploration; deliberately separate from confirmed production."""
import argparse
import hashlib
import json
import math
import os
import subprocess
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import numpy as np
import pandas as pd
from backend.futures_universe import load_snapshot, select_target
from backend.funding import load_funding

ROOT=Path(__file__).resolve().parents[1]
DAY=86400000
COLS=['open_time','open','high','low','close','volume']
AGG={'open':'first','high':'max','low':'min','close':'last','volume':'sum'}

def dt(v):return pd.Timestamp(v,tz='UTC')
def ms(t):return int(t.value//1_000_000)
def atomic(path,obj):
    p=Path(path);p.parent.mkdir(parents=True,exist_ok=True)
    t=p.with_suffix('.tmp');t.write_text(json.dumps(obj,allow_nan=False,ensure_ascii=False),encoding='utf-8');t.replace(p)

def aggregate(x,tf,base=1):
    g=x.resample(f'{tf}min')
    return g.agg(AGG).loc[g.close.count()==tf//base].dropna()

def data_frames(folder,start,end):
    warm=start-pd.Timedelta(days=400);chunks=[];bad=[]
    for month in pd.date_range(warm.replace(day=1),end,freq='MS',inclusive='left'):
        f=folder/(month.strftime('%Y-%m')+'.parquet')
        if not f.exists():continue
        try:
            x=pd.read_parquet(f,columns=COLS);time=x.pop('open_time')
            x.index=pd.DatetimeIndex(pd.to_datetime(time,utc=True,unit='ms' if pd.api.types.is_integer_dtype(time) else None)).as_unit('ns')
            x=x.loc[(x.index>=warm)&(x.index<end)].astype(float)
            if not x.index.is_unique or not x.index.is_monotonic_increasing or (x.index.asi8%60_000_000_000).any():raise ValueError('duplicate, unsorted or unaligned minutes')
            if not np.isfinite(x.to_numpy()).all() or (x[['open','high','low','close']]<=0).any().any() or (x.volume<0).any() or (x.high<x[['open','low','close']].max(axis=1)).any() or (x.low>x[['open','high','close']].min(axis=1)).any():raise ValueError('invalid price or volume')
            chunks.append(aggregate(x,15))
        except Exception as e:bad.append(f'{f.name}: {e}')
    if not chunks:raise ValueError('No readable 1m files; '+('; '.join(bad[:3])))
    x=pd.concat(chunks).sort_index()
    if not x.index.is_unique:raise ValueError('Overlapping monthly bars')
    daily=aggregate(x,1440,15)
    if daily.empty:raise ValueError('No complete UTC days')
    groups=np.cumsum(np.r_[True,np.diff(daily.index.asi8)!=DAY*1_000_000])
    segments=[g for _,g in daily.groupby(groups)]
    # Coverage is chosen only on timestamps, not price returns or strategy results.
    def overlap(g):return len(g.loc[(g.index>=start)&(g.index<end)])
    full=max(segments,key=overlap)
    actual_start=max(start,full.index[0]+pd.Timedelta(days=1))
    actual_end=min(end,full.index[-1]+pd.Timedelta(days=1))
    if actual_end<=actual_start:raise ValueError('No continuous target history with warm-up')
    x=x.loc[(x.index>=full.index[0])&(x.index<actual_end)]
    frames={}
    for tf in (15,60,240,1440):
        z=x if tf==15 else aggregate(x,tf,15)
        z=z.copy();z.insert(0,'time',z.index.as_unit('ns').asi8//1_000_000);z['complete']=True
        frames[tf]=z.to_dict('records')
    return frames,actual_start,actual_end,bad

def signature(paths,seed):
    h=hashlib.sha256(seed.encode())
    for f in sorted(paths):
        st=f.stat();h.update(f'{f.resolve()}:{st.st_size}:{st.st_mtime_ns}\n'.encode())
    return h.hexdigest()

def summarize(r,start,end,config,complete,dd_limit,trade_min):
    n=(end-start).days;out={}
    for name,value in r['scenarios'].items():
        v=value.copy();daily=v.pop('daily')
        s=pd.Series({pd.Timestamp(int(k),unit='ms',tz='UTC'):x for k,x in daily.items()},dtype=float).sort_index()
        if len(s)!=n or (s<=0).any() or not np.isfinite(s).all() or v['adverse_dd_pct']>=100:
            v.update(annualized_pct=None,sharpe=None,positive_years=0,years=0,valid=False)
        else:
            returns=s/s.shift(fill_value=1)-1
            annual=(s.iloc[-1]**(365/n)-1)*100
            yrs=(1+returns).groupby(returns.index.year).prod()-1
            v.update(annualized_pct=float(annual),sharpe=float(returns.mean()/returns.std(ddof=1)*math.sqrt(365)) if returns.std(ddof=1)>0 else None,
                     positive_years=int((yrs>0).sum()),years=len(yrs),year_returns_pct={str(k):float(100*x) for k,x in yrs.items()},valid=True)
        out[name]=v
    stress=out.get('S2',out['S1'])
    qualifies=all(v['valid'] and v['trades']>0 and v['net_pct']>0 and v['adverse_dd_pct']<=dd_limit for k,v in out.items() if k!='S0')
    return {'id':r['id'],'source':config['source'],'tf':config['tf'],'holding':config['execution']['holding'],
            'side':config['execution']['side'],'exit':config['execution']['exitMode'],'params':json.dumps(config['params'],sort_keys=True),
            'start':str(start.date()),'end_exclusive':str(end.date()),'days':n,'funding_complete':complete,'signals':r['signal_count'],
            'cost_screen':bool(qualifies),'economic_eligible':bool(qualifies and complete),'trade_frequency_ok':stress['trades']*365/n>=trade_min,
            **{f'{k}_{m}':v for k,vs in out.items() for m,v in vs.items() if m!='year_returns_pct'},
            'stress_net_pct':stress['net_pct'],'stress_annualized_pct':stress['annualized_pct'],'stress_dd_pct':stress['adverse_dd_pct'],
            'stress_annual_trades':stress['trades']*365/n,'stress_years_positive':stress['positive_years'],'stress_years':stress['years'],
            'stress_year_returns_pct':json.dumps(stress.get('year_returns_pct',{}),sort_keys=True)}

def run_pair(row,a,catalog,root,seed):
    pair=row['pair'];folder=a.futures/pair/'1m';fund=a.funding/pair
    paths=list(folder.glob('*.parquet'))+list(fund.glob('*.csv'))+list(fund.glob('*.parquet'))
    key=signature(paths,seed);p=root/'pairs'/pair/'result.json'
    if p.exists():
        cached=json.loads(p.read_text())
        if cached.get('key')==key and cached.get('status')=='completed':return cached,True
    result={'key':key,'pair':pair,'status':'failed','rows':[],'failed':[]}
    try:
        frames,start,end,bad=data_frames(folder,dt(a.start),dt(a.end))
        result.update(start=str(start.date()),end_exclusive=str(end.date()),bad_partitions=bad)
        if (end-start).days<a.min_history:raise ValueError(f'Only {(end-start).days} continuous days; need {a.min_history}')
        rates,coverage=load_funding(a.funding,pair,ms(start),ms(end))
        # Partial funding may bias both signs; use no funding consistently and label diagnostic.
        result['funding_coverage']=coverage
        if not coverage['complete']:rates=[]
        req=dict(frames=frames,configs=catalog['configs'],start=ms(start),end=ms(end),funding=rates,fee=a.fee,slip=a.slippage)
        proc=subprocess.run(['node',str(ROOT/'scripts/source_batch_engine.mjs')],input=json.dumps(req),capture_output=True,text=True,encoding='utf-8',check=True)
        rows=json.loads(proc.stdout);trade_rows=[]
        configs={c['id']:c for c in catalog['configs']}
        for r in rows:
            if 'error' in r:result['failed'].append(r);continue
            values=summarize(r,start,end,configs[r['id']],coverage['complete'],a.max_dd,a.min_trades_year)
            values['pair']=pair;result['rows'].append(values)
            for t in r['executions']:trade_rows.append({'id':r['id'],'pair':pair,**t})
        p.parent.mkdir(parents=True,exist_ok=True)
        pd.DataFrame(trade_rows,columns=['id','pair','entryTime','exitTime','direction','entry','exit','netPct','bars','reason']).to_csv(p.parent/'trades_S0.csv.gz',index=False,compression='gzip')
        result['status']='completed'
    except Exception as e:
        result['error']=str(e) if not isinstance(e,subprocess.CalledProcessError) else e.stderr[-1800:]
    atomic(p,result)
    return result,False

def reports(root,results,catalog,universe,trade_min):
    rows=[r for x in results for r in x['rows']]
    pd.DataFrame([{k:v for k,v in x.items() if k not in ('rows','failed','key')} for x in results]).to_csv(root/'status.csv',index=False)
    failed=[{'pair':x['pair'],**f} for x in results for f in x['failed']]
    pd.DataFrame(failed,columns=['pair','id','error']).to_csv(root/'failed_configs.csv',index=False)
    if not rows:return None
    df=pd.DataFrame(rows);df.to_csv(root/'results_by_pair.csv',index=False)
    # Same completed coverage for all configurations. Insolvent/invalid returns remain in the denominator and are penalized; medians are for valid returns.
    expected=len(catalog['configs'])
    common=df.groupby('pair').id.nunique();common=common[common==expected].index
    ranking=[]
    for c in catalog['configs']:
        g=df[(df.id==c['id']) & df.pair.isin(common)]
        n=len(g)
        source=catalog['sources'][c['source']]
        d={'id':c['id'],'source':source['title'],'url':source['url'],'tf':c['tf'],'holding':c['execution']['holding'],
           'side':c['execution']['side'],'exit':c['execution']['exitMode'],'parent':c['parent'],'pairs':n,
           'valid_return_pairs':int(g.stress_annualized_pct.notna().sum()),'invalid_return_pairs':int(g.stress_annualized_pct.isna().sum()),'full_funding_pairs':int(g.funding_complete.sum()),'cost_positive_pairs':int(g.cost_screen.sum()),
           'economic_pairs':int(g.economic_eligible.sum()),'total_annual_trades':float(g.stress_annual_trades.sum()),
           'median_stress_annualized_pct':float(g.stress_annualized_pct.median()) if g.stress_annualized_pct.notna().any() else None,
           'median_dd_pct':float(g.stress_dd_pct.median()) if n else None,
           'positive_years_share':float((g.stress_years_positive/g.stress_years.replace(0,np.nan)).fillna(0).mean()) if n else None}
        # Ranking is a research prioritization, not a portfolio return or confirmed edge.
        d['recommendation']='review for further testing' if n and d['economic_pairs']>n/2 and d['total_annual_trades']>=trade_min and d['positive_years_share']>=2/3 else 'diagnostic / weak or incomplete'
        ranking.append(d)
    rank=pd.DataFrame(ranking).sort_values(['economic_pairs','cost_positive_pairs','invalid_return_pairs','positive_years_share','median_stress_annualized_pct'],ascending=[False,False,True,False,False])
    rank.to_csv(root/'ranking.csv',index=False)
    best=df.sort_values(['economic_eligible','cost_screen','stress_years_positive','stress_annualized_pct'],ascending=False).groupby('pair',sort=False).head(3)
    best.to_csv(root/'top3_by_coin.csv',index=False)
    print('\nExploratory shortlist — not confirmed; missing funding = diagnostic only.',flush=True)
    print(rank[['id','pairs','economic_pairs','cost_positive_pairs','median_stress_annualized_pct','median_dd_pct','recommendation']].to_string(index=False),flush=True)
    return rank

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--futures',type=Path,default=ROOT/'data/futures');p.add_argument('--funding',type=Path)
    p.add_argument('--start',default='2023-01-01');p.add_argument('--end',default='2026-12-01')
    p.add_argument('--top',type=int,default=50);p.add_argument('--min-cap',type=float,default=100_000_000)
    p.add_argument('--workers',type=int,default=2);p.add_argument('--min-history',type=int,default=365)
    p.add_argument('--fee',type=float,default=.05);p.add_argument('--slippage',type=float,default=.01)
    p.add_argument('--max-dd',type=float,default=80);p.add_argument('--min-trades-year',type=int,default=100)
    p.add_argument('--symbols',nargs='+',help='Optional diagnostic subset of target pairs')
    a=p.parse_args();a.futures=a.futures.expanduser().resolve();a.funding=(a.funding or a.futures.parent/'funding').resolve()
    if not a.futures.is_dir():p.error('Futures folder not found: '+str(a.futures))
    if not (dt(a.start)<dt(a.end) and 0<a.top<=250 and 1<=a.workers<=8 and a.min_history>=1 and 0<=a.fee<2.5 and 0<=a.slippage<2.5):p.error('Invalid configuration')
    catalog=json.loads((ROOT/'docs/research/source_batch.json').read_text())
    snapshot=load_snapshot();universe=select_target(snapshot,a.top,a.min_cap)
    if a.symbols:universe=[r for r in universe if r['pair'] in a.symbols]
    available=[r for r in universe if list((a.futures/r['pair']/'1m').glob('*.parquet'))]
    if not available:p.error('None of the snapshot target pairs have local 1m Parquet files')
    h=hashlib.sha256()
    for f in ['docs/research/source_batch.json','scripts/source_batch.py','scripts/source_batch_engine.mjs','frontend/src/signalBacktest.js','frontend/src/tradingRules.js','frontend/src/indicators.js','frontend/src/studies.js','frontend/src/researchDiagnostics.js','backend/funding.py','backend/market_snapshot.json']:
        h.update((ROOT/f).read_bytes())
    args={k:str(v) for k,v in vars(a).items() if k!='workers'}
    h.update(json.dumps(args,sort_keys=True).encode());seed=h.hexdigest()
    root=ROOT/'data/source_research'/seed[:16];root.mkdir(parents=True,exist_ok=True)
    atomic(root/'manifest.json',{'status':'exploratory','catalog':catalog,'settings':args,'snapshot_asof':snapshot[3],
           'universe_bias':'dated snapshot; not point-in-time; historical results only','available':len(available),'target':len(universe)})
    pd.DataFrame([{**r,'available':r in available} for r in universe]).to_csv(root/'universe.csv',index=False)
    print(f'Source batch: {len(catalog["configs"])} configurations; {len(available)}/{len(universe)} target pairs locally available.\nResults: {root}\nCheckpoint resumes completed unchanged pairs.',flush=True)
    results=[]
    with ThreadPoolExecutor(max_workers=a.workers) as pool:
        futures={pool.submit(run_pair,r,a,catalog,root,seed):r['pair'] for r in available}
        for done in as_completed(futures):
            result,cached=done.result();results.append(result)
            print(f'{len(results)}/{len(available)} {result["pair"]}: {result["status"]} ({len(result["rows"])} configs)'+(' [cached]' if cached else '')+(' '+result.get('error','') if result['status']=='failed' else ''),flush=True)
    rank=reports(root,results,catalog,universe,a.min_trades_year)
    if rank is None:raise SystemExit('No results; inspect status.csv')
    print('Completed. Open ranking.csv, results_by_pair.csv, top3_by_coin.csv. No live trading.',flush=True)

if __name__=='__main__':main()
