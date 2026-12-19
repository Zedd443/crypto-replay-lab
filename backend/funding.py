"""Offline USD-M funding archives. Rates are fractions, not percent."""
import argparse
import calendar
import csv
import hashlib
import io
import json
import re
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import urlopen
from zipfile import ZipFile

def months(start, end):
    d = datetime.fromtimestamp(start/1000, timezone.utc).replace(day=1,hour=0,minute=0,second=0,microsecond=0)
    while d.timestamp()*1000 < end:
        n = d.replace(year=d.year+(d.month==12), month=d.month%12+1)
        yield d.strftime('%Y-%m'), int(d.timestamp()*1000), int(n.timestamp()*1000)
        d=n

def load_funding(root, pair, start, end):
    events=[]; missing=[]; intervals=[]
    if not re.fullmatch(r'[A-Z0-9]{2,32}',pair):
        raise ValueError('Invalid funding symbol')
    for month, lo, hi in months(start,end):
        f=Path(root)/pair/(month+'.csv')
        try:
            rows=[]
            if f.exists():
                with f.open(encoding='utf-8-sig',newline='') as stream:
                    records=list(csv.DictReader(stream))
            else:
                import pyarrow.parquet as pq
                from datetime import datetime
                table=pq.read_table(f.with_suffix('.parquet'),columns=['event_time','funding_rate','funding_interval_hours'])
                records=[{'calc_time':int(r['event_time'].timestamp()*1000) if isinstance(r['event_time'],datetime) else int(r['event_time']),
                          'last_funding_rate':r['funding_rate'],'funding_interval_hours':r['funding_interval_hours']} for r in table.to_pylist()]
            for r in records:
                t=int(r['calc_time'])//60000*60000
                rate=float(r['last_funding_rate']); interval=float(r['funding_interval_hours'])*3600000
                if not lo<=t<hi or not -1<rate<1 or not 3600000<=interval<=86400000: raise ValueError('Invalid funding row')
                rows.append((t,rate,interval))
            rows.sort()
            if not rows or rows[0][0]-lo>rows[0][2] or hi-rows[-1][0]>rows[-1][2] or any(b[0]<=a[0] or b[0]-a[0]>max(a[2],b[2]) for a,b in zip(rows,rows[1:])):
                raise ValueError('Incomplete funding month')
            events.extend(dict(time=t,rate=r) for t,r,_ in rows if start<=t<end)
        except (OSError, ValueError, KeyError, TypeError):
            missing.append(month)
    return events,dict(complete=not missing,missing_months=missing,events=len(events),price='previous closed candle proxy')

def download(root,pair,month):
    folder=Path(root)/pair; folder.mkdir(parents=True,exist_ok=True)
    dest=folder/(month+'.csv')
    if dest.exists(): return 'exists'
    name=f'{pair}-fundingRate-{month}.zip'
    url=f'https://data.binance.vision/data/futures/um/monthly/fundingRate/{pair}/{name}'
    with urlopen(url+'.CHECKSUM',timeout=30) as r: expected=r.read().decode().split()[0]
    with urlopen(url,timeout=30) as r: content=r.read(10_000_001)
    if hashlib.sha256(content).hexdigest()!=expected.lower(): raise ValueError('Checksum mismatch')
    with ZipFile(io.BytesIO(content)) as z:
        files=[n for n in z.namelist() if n.endswith('.csv')]
        if len(files)!=1: raise ValueError('Unexpected funding archive')
        raw=z.read(files[0])
    tmp=dest.with_suffix('.tmp');tmp.write_bytes(raw);tmp.replace(dest)
    return 'downloaded'

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--futures',default='data/futures');p.add_argument('--funding',default=None)
    p.add_argument('--start',default='2023-01');p.add_argument('--end',default=datetime.now(timezone.utc).strftime('%Y-%m'))
    a=p.parse_args();root=Path(a.funding or Path(a.futures).parent/'funding')
    to_ms=lambda d:int(datetime.strptime(d,'%Y-%m').replace(tzinfo=timezone.utc).timestamp()*1000)
    for pair in sorted(Path(a.futures).iterdir()):
        if not (pair/'1m').is_dir():continue
        for month,_,_ in months(to_ms(a.start),to_ms(a.end)):
            if not (pair/'1m'/(month+'.parquet')).exists():continue
            try: print(pair.name,month,download(root,pair.name,month),flush=True)
            except Exception as e:print(pair.name,month,'unavailable:',e,flush=True)
