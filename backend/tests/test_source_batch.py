import json
import subprocess
from pathlib import Path
import numpy as np
import pandas as pd
from scripts.source_batch import data_frames, dt, summarize, ROOT

def test_source_batch_read_and_execute(tmp_path):
    t=pd.date_range('2023-01-01',periods=12*1440,freq='min',tz='UTC')
    i=np.arange(len(t));p=100+np.sin(i/180)*2+i*.0001
    df=pd.DataFrame(dict(open_time=t,open=p,close=p,high=p+.1,low=p-.1,volume=100.))
    df.to_parquet(tmp_path/'2023-01.parquet')
    frames,lo,hi,bad=data_frames(tmp_path,dt('2023-01-02'),dt('2023-01-13'))
    assert len(frames[60])==288 and not bad and (hi-lo).days==11
    cat=json.loads((ROOT/'docs/research/source_batch.json').read_text())
    cmd=['node',str(ROOT/'scripts/source_batch_engine.mjs')]
    req=dict(frames=frames,configs=cat['configs'],start=int(lo.timestamp()*1000),end=int(hi.timestamp()*1000),funding=[],fee=.05,slip=.01)
    result=json.loads(subprocess.check_output(cmd,input=json.dumps(req),text=True))
    assert len(result)==25 and not any('error' in r for r in result)
    cfg=next(c for c in cat['configs'] if c['id']=='season_21_23_ma0')
    r=next(r for r in result if r['id']==cfg['id'])
    assert r['scenarios']['S0']['trades']==11
    assert all(pd.Timestamp(t['entryTime'],unit='ms',tz='UTC').hour==21 and pd.Timestamp(t['exitTime'],unit='ms',tz='UTC').hour==23 for t in r['executions'])
    values=summarize(r,lo,hi,cfg,False,80,100)
    assert values['funding_complete'] is False and values['economic_eligible'] is False
    assert values['S0_net_pct']>=values['S1_net_pct']

def test_session_uses_prior_same_session():
    cmd=['node','--input-type=module','-e',"""
    import {sourceSignals} from './scripts/source_batch_engine.mjs';
    const h=3600000,start=Date.UTC(2023,0,1);
    const b=Array.from({length:60},(_,i)=>({time:start+i*h,open:100,close:i===19?110:100}));
    const m=sourceSignals({kind:'session',params:{hour:8,direction:'momentum'}},b,[]);
    if(!m.some(x=>x.time===(start+31*h)/1000&&x.position==='belowBar'))throw Error('Incorrect prior session');
    """]
    subprocess.run(cmd,cwd=ROOT,check=True)
