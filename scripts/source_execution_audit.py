"""Fixed source-inspired exit sensitivity, separate from chart-engine rankings.

Signals come from the shared JS rules; execution uses minute candles. Virtual
slots have equal fixed initial notional, no reinvestment. Not an exact exchange
or original backtester replica.
"""
import json
import subprocess
import numpy as np
import pandas as pd
from backend.parquet_source import Source,batches

def minute_data(source,start,end):
    parts=[p for p in source.paths if start.strftime('%Y-%m')<=p.stem<end.strftime('%Y-%m')]
    chunks=[]
    for p in parts:
        rows,gaps=next(batches(Source(source.symbol,source.base_ms,(p,))))
        if gaps:raise ValueError('Source audit needs continuous minute data')
        chunks.append(np.array([(r['ts'],r['open'],r['high'],r['low'],r['close']) for r in rows],dtype=float))
    x=np.concatenate(chunks)
    if len(x)!=int((end-start).total_seconds()/60) or x[0,0]!=start.value//1_000_000 or not np.all(np.diff(x[:,0])==60000):
        raise ValueError('Source audit minute range incomplete')
    return x

def decisions(node,root,ident,history,tf):
    js="""import fs from 'node:fs';import {signalsFor} from './tradingRules.js';
const {id,bars,tf}=JSON.parse(fs.readFileSync(0));console.log(JSON.stringify(signalsFor(id,bars,{},tf*60000)));"""
    raw=subprocess.check_output([node,'--input-type=module','-e',js],cwd=root,
        input=json.dumps(dict(id=ident,bars=history.to_dict('records'),tf=tf)),text=True,encoding='utf-8')
    return json.loads(raw)

def simulate_minutes(x,events,mean_exits,ident,tf,slots,fee,slip,rates):
    start=int(x[0,0]);n=len(x);f=fee/100;s=slip/100
    o,h,l,c=x[:,1:].T
    funding=np.zeros(n)
    for r in rates:
        i=(r['time']-start)//60000
        if 0<i<n:funding[i]=r['rate']*c[i-1]
    cumulative=np.cumsum(funding)
    realized_delta=np.zeros(n);floating=np.zeros(n);adverse=np.zeros(n)
    busy=[-1]*slots;trades=[];open_net=[];mae=[];reasons={}
    sells=np.array(sorted(i for i,d in events if d==-1),dtype=int)
    for i,d in events:
        if i<0 or i>=n or ident=='ft001' and d<0:continue
        free=next((k for k,b in enumerate(busy) if b<=i),None)
        if free is None:continue
        entry=o[i]*(1+d*s)
        # FT001 net ROI schedule 5/4/3/1% at 0/20/30/60 min, stop 10%.
        limit=n if ident=='ft001' else min(n,i+1075)
        ix=np.arange(i,limit); elapsed=ix-i
        stop=entry*(1-d*(.10 if ident=='ft001' else .015))
        fund=100*d*(cumulative[ix]-cumulative[i])/entry
        if ident=='ft001':
            rr=np.select([elapsed>=60,elapsed>=30,elapsed>=20],[.01,.03,.04],default=.05)
            # Solve net return = ROI after both fees and available funding.
            target=entry*(1+f+rr+fund/100)/(1-f)/(1-s)
        else:target=np.full(len(ix),entry*(1+d*.03))
        stop_hit=l[ix]<=stop if d>0 else h[ix]>=stop
        target_hit=h[ix]>=target if d>0 else l[ix]<=target
        signal_exits=np.zeros(len(ix),dtype=bool)
        if ident=='ft001':
            possible=sells[(sells>i)&(sells<limit)]
            if len(possible):
                net=100*((o[possible]*(1-s)/entry-1)-f*(1+o[possible]*(1-s)/entry))-100*(cumulative[possible]-cumulative[i])/entry
                signal_exits[possible[net>0]-i]=True
        elif ident=='redditVWAP':
            for j in mean_exits.get(d,[]):
                if i<j<limit:signal_exits[j-i]=True
        positions=np.flatnonzero(stop_hit|target_hit|signal_exits)
        closed=bool(len(positions)) or limit<n
        if len(positions):
            k=int(positions[0]);j=i+k
            if signal_exits[k]:raw=o[j];reason='signal-open'
            elif (o[j]<=stop if d>0 else o[j]>=stop):raw=o[j];reason='gap-stop'
            elif (o[j]>=target[k] if d>0 else o[j]<=target[k]):raw=o[j];reason='gap-target'
            elif stop_hit[k]:raw=stop;reason='stop'
            else:raw=max(o[j],target[k]) if d>0 else min(o[j],target[k]);reason='roi' if ident=='ft001' else 'target'
        elif limit<n:j=limit;raw=o[j];reason='time-open'
        else:j=n-1;raw=c[j];reason='open-mark'
        def net_at(prices,idx):
            ratio=prices*(1-d*s)/entry
            return 100*(d*(ratio-1)-f*(1+ratio))-100*d*(cumulative[idx]-cumulative[i])/entry
        ret=float(net_at(raw,j))
        active=np.arange(i,j)
        floating[active]+=net_at(c[active],active)/slots
        adverse[active]+=net_at(l[active] if d>0 else h[active],active)/slots
        worst=np.min(np.r_[d*((l[active] if d>0 else h[active])/entry-1),d*(raw/entry-1)])
        mae.append(-100*min(0,worst))
        realized_delta[j]+=ret/slots
        busy[free]=(j if reason.endswith('-open') else j+1) if closed else n
        if closed:trades.append(ret);reasons[reason]=reasons.get(reason,0)+1
        else:open_net.append(ret)
    realized=np.cumsum(realized_delta);equity=100+realized+floating;low=100+realized+adverse
    peak=np.maximum.accumulate(np.r_[100.,equity])[:-1]
    dd=np.max((peak-np.minimum(equity,low))/np.maximum(peak,1e-9)*100)
    return dict(closed_trades=len(trades),open_positions=len(open_net),closed_pp=sum(trades)/slots,marked_pp=float(equity[-1]-100),open_pp=sum(open_net)/slots,
        adverse_dd_pct=float(dd),worst_mae_pct=max(mae,default=0),avg_net_pct=float(np.mean(trades)) if trades else None,exits=json.dumps(reasons,sort_keys=True))

def run_audit(node,root,source,data,boundaries,fee,slip,load_funding,funding_root,warmup,log,pair):
    rows=[]
    for stage,(start,end) in boundaries.items():
        x=minute_data(source,start,end); origin=int(x[0,0])
        rates,coverage=load_funding(funding_root,pair,origin,int(x[-1,0]+60000))
        for ident,tf in [('redditBB',60),('redditVWAP',60),('ft001',5)]:
            if tf not in data:continue
            history=data[tf].loc[(data[tf].time>=origin-warmup*tf*60000)&(data[tf].time+tf*60000<=int(x[-1,0]+60000))]
            events=sorted((int((m['time']*1000+tf*60000-origin)//60000),1 if m['position']=='belowBar' else -1) for m in decisions(node,root,ident,history,tf))
            mean_exits={}
            if ident=='redditVWAP':
                close=history.close; mean=close.rolling(42).mean();sd=close.rolling(42).std(ddof=0)
                up=mean+2.5*sd;dn=mean-2.5*sd
                for direction,mask in [(1,(close.shift(1)>up.shift(1))&(close<up)),(-1,(close.shift(1)<dn.shift(1))&(close>dn))]:
                    mean_exits[direction]=((history.loc[mask,'time']+tf*60000-origin)//60000).astype(int).to_numpy()
            for slots in ([1] if ident=='ft001' else [1,3]):
                for mult in [1,2]:
                    with log.open('a',encoding='utf-8') as f:
                        f.write(json.dumps(dict(stage='source_'+stage,indicator=ident,minutes=tf,slots=slots,cost_multiplier=mult,N=1,simulation_count=1))+'\n')
                    result=simulate_minutes(x,events,mean_exits,ident,tf,slots,fee*mult,slip*mult,rates)
                    rows.append(dict(pair=pair,stage=stage,indicator=ident,minutes=tf,slots=slots,cost_multiplier=mult,start=str(start),end_exclusive=str(end),fee_pct=fee*mult,slip_pct=slip*mult,funding_complete=coverage['complete'],**result))
    return pd.DataFrame(rows)
