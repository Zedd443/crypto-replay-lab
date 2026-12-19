from backend.app import create_app

def test_explicit_history_is_not_truncated_and_does_not_move_replay(tmp_path):
    c=create_app(tmp_path/'history.sqlite').test_client()
    state=c.post('/api/sessions',json={'cursor':1500,'strict':True}).json
    url='/api/sessions/'+state['id']
    base='/api/research/history?dataset_id=synthetic-demo'
    meta=c.get(base).json
    start=meta['first_ms']
    out=c.get(base+f'&tf=1m&start={start}&end={start+3000*60000}').json
    assert len(out['candles'])==out['expected']==3000
    assert out['missing']==0
    assert out['candles'][-1]['time']>=state['clock_ms']
    assert c.get(url).json==state
    assert len(c.get(url+'/candles?tf=1m').json['candles'])==1200
    assert all(b['time']<state['clock_ms'] for b in c.get(url+'/candles?tf=1m').json['candles'])
    assert c.get(base+f'&tf=1m&start={start}&end={start+100001*60000}').status_code==400
    assert c.get(base+f'&tf=1h&start={start}&end={start+3600001}').json['expected']==1
    assert c.get('/api/research/history?dataset_id=missing').status_code==404

def test_complete_buckets_and_missing_history(tmp_path):
    import io
    c=create_app(tmp_path/'gaps.sqlite',seed=False).test_client()
    start=1767571200000
    raw='\n'.join(f'{start+i*60000},1,2,1,2,1' for i in range(180) if i!=80)
    d=c.post('/api/datasets/import',data={'symbol':'BTCUSDT','file':(io.BytesIO(raw.encode()),'test.csv')}).json
    base='/api/research/history?dataset_id='+d['id']
    out=c.get(base+f'&tf=1h&start={start}&end={start+3*3600000}').json
    assert out['symbol']=='BTCUSDT'
    assert out['expected']==3 and out['missing']==1
    assert [b['time'] for b in out['candles']]==[start,start+2*3600000]
    partial=c.get(base+f'&tf=1h&start={start+1}&end={start+3*3600000-1}').json
    assert partial['expected']==1 and partial['missing']==1 and not partial['candles']

def test_year_scale_local_parquet_history(tmp_path):
    import pyarrow as pa
    import pyarrow.parquet as pq
    start=1767225600000  # 2026-01-01 00:00 UTC
    n=8016*4
    pq.write_table(pa.table({
        'open_time':pa.array([start+i*900000 for i in range(n)],type=pa.timestamp('ms',tz='UTC')),
        'open':[10.0]*n,'high':[12.0]*n,'low':[9.0]*n,'close':[11.0]*n,'volume':[1.0]*n,
    }),tmp_path/'BTCUSDT_15m.parquet')
    c=create_app(tmp_path/'year.sqlite',seed=False,raw_dir=tmp_path).test_client()
    base='/api/research/history?dataset_id=raw:BTCUSDT'
    meta=c.get(base).json
    assert meta['base_ms']==900000 and meta['symbol']=='BTCUSDT'
    out=c.get(base+f'&tf=1h&start={start}&end={start+8016*3600000}').json
    assert len(out['candles'])==out['expected']==8016 and out['missing']==0
    assert out['candles'][0]==dict(time=start,open=10,high=12,low=9,close=11,volume=4,complete=True)
