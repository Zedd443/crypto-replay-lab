"""Optional reference check; python -m pip install TA-Lib. Uses deterministic test prices."""
import json
from pathlib import Path
import subprocess
import numpy as np
import talib

def audit():
    root=Path(__file__).resolve().parents[1]
    rng=np.random.default_rng(401)
    close=100*np.exp(np.cumsum(rng.normal(0,.012,1500)))
    open_=np.r_[close[0],close[:-1]]
    high=np.maximum(open_,close)*1.003
    low=np.minimum(open_,close)*.997
    bars=[dict(time=i*60000,open=o,close=c,high=h,low=l,volume=1,complete=True) for i,(o,c,h,l) in enumerate(zip(open_,close,high,low))]
    js="""import {calculateIndicator} from './frontend/src/indicators.js';
import fs from 'node:fs';const bars=JSON.parse(fs.readFileSync(0));
const out={};for(const id of ['rsi','ema','atr','sma'])out[id]=calculateIndicator(id,bars,{length:14}).series[0].points;
console.log(JSON.stringify(out));"""
    values=json.loads(subprocess.check_output(['node','--input-type=module','-e',js],cwd=root,input=json.dumps(bars),text=True))
    refs=dict(rsi=talib.RSI(close,14),ema=talib.EMA(close,14),atr=talib.ATR(high,low,close,14),sma=talib.SMA(close,14))
    for id,series in values.items():
        pairs=[(v['value'],refs[id][v['time']//60]) for v in series if np.isfinite(refs[id][v['time']//60])]
        delta=max(abs(a-b) for a,b in pairs)
        print(id,len(pairs),'max abs difference',delta)
        if delta>1e-8: raise AssertionError(id+' mismatch')
    print('Known convention: flat RSI is 50 in Replay, 0 in TA-Lib. No equivalence claim for other studies.')
if __name__=='__main__':audit()
