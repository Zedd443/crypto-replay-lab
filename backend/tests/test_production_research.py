import json
import subprocess
from pathlib import Path
import numpy as np
import pandas as pd
import pytest

from scripts.production_research import ROOT,read,registry_status,validate_configs,status
from scripts.production_runner import pick_universe,validate_manifest,metrics,returns
from scripts.production_stats import infer

P=read(ROOT/'docs/research/protocol.json')

def test_discovery_does_not_count_leads():
    s=status()
    assert s['search_leads']>=250
    assert s['capital_deployment']=='DISABLED'
    assert not registry_status([{'review_status':'partial_review'}],P)['ready']
    with pytest.raises(ValueError,match='No frozen'):
        validate_configs({**P,'configs':[]},[])

def test_pit_uses_previous_complete_days_and_excludes_stablecoin():
    days=pd.date_range('2024-01-01',periods=40,tz='UTC')
    assets=[dict(pair='AUSDT',listed='2020-01-01',stablecoin=False),dict(pair='BUSDT',listed='2020-01-01',stablecoin=True)]
    v={a['pair']:pd.Series(3e6,index=days) for a in assets}
    v['AUSDT'].loc[days[30]]=0
    out=pick_universe(v,assets,days[30:],P)
    assert len(out['AUSDT'])==10 and not out['BUSDT']
    v['AUSDT'].loc[days[29]]=np.nan
    with pytest.raises(ValueError,match='Missing prior'):pick_universe(v,assets,days[30:],P)

def test_unverified_lifecycle_rejected():
    with pytest.raises(ValueError,match='Verified'):validate_manifest({'assets':[]},P)

def test_stepm_spa_common_calendar():
    rng=np.random.default_rng(123)
    d=pd.DataFrame({'positive':rng.normal(.02,.01,180),'negative':rng.normal(-.02,.01,180)})
    r=infer(d,block_days=[5],reps=99)
    assert r['trials']==2 and 'positive' in r['blocks']['5']['stepm_superior']
    assert 'negative' not in r['blocks']['5']['stepm_superior']
    d.iloc[0,0]=np.nan
    with pytest.raises(ValueError,match='common days'):infer(d,reps=99)

def test_wealth_not_additive_trade_pp():
    assert np.allclose(returns([1.1,.99]),[.1,-.1])
    m=metrics([1.1,.99],[200],pd.date_range('2024-01-01',periods=2),P)
    assert not m['economic'] and m['daily_marked_dd_pct']==pytest.approx(10)

def test_worker_shared_engine():
    t=1704067200000;span=3600000
    bars=[]
    for i in range(90):
        price=100+10*np.sin(i/3)
        bars.append(dict(time=t+i*span,open=price,close=price,high=price+1,low=price-1,volume=100,complete=True))
    conf={'rule':'roc','tf':60,'params':{'period':3},'execution':{'holding':3,'side':'both','exitMode':'time'}}
    req=dict(bars=bars,config=conf,scenarios=P['scenarios'],eligible=[t+i*86400000 for i in range(4)],start=t+span,end=t+90*span)
    r=subprocess.run(['node',str(ROOT/'scripts/production_engine.mjs')],input=json.dumps(req),capture_output=True,text=True,check=True)
    out=json.loads(r.stdout)
    assert out['results']['S0']['daily']
    assert out['results']['S0']['equityReturnPct']>=out['results']['S1']['equityReturnPct']
