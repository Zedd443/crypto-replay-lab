from backend.app import create_app

def test_strict(tmp_path):
    path=tmp_path/'db.sqlite'
    c=create_app(path).test_client()
    session=c.post('/api/sessions',json={'cursor':1500}).json
    s=c.post('/api/sessions',json={'clock_ms':session['clock_ms'],'strict':True}).json
    assert s['cursor']==1500 and s['strict']
    url='/api/sessions/'+s['id']
    assert c.post(url+'/step',json={'amount':-1}).status_code==409
    assert c.post(url+'/drawings',json={'kind':'ghost_feed'}).status_code==409
    for tf in ('1m','7m','10m','45m','2h','8h'):
        payload=c.get(url+'/candles?tf='+tf).json
        assert payload['clock_ms']==session['clock_ms']
        assert all(x['time']<session['clock_ms'] for x in payload['candles'])
    assert create_app(path).test_client().get(url).json['strict']

def test_observations_stop_at_strict_clock(tmp_path):
    c=create_app(tmp_path/'test.sqlite').test_client()
    s=c.post('/api/sessions',json={'cursor':100,'strict':True}).json
    assert c.get('/api/sessions').json[0]['id']==s['id']
    clock=s['clock_ms']
    url=f"/api/sessions/{s['id']}/observations?after={clock-120000}&until="
    assert [x['time'] for x in c.get(url+str(clock)).json]==[clock-60000,clock]
    assert c.get(url+str(clock+1)).status_code==400

def test_archive_fixed_path_and_csv(tmp_path,monkeypatch):
    from io import BytesIO
    from zipfile import ZipFile
    from backend import binance_source
    data=BytesIO()
    with ZipFile(data,'w') as z:
        z.writestr('BTCUSDT-1m-2024-01-01.csv','open_time,open')
    def fetch(url,timeout):
        assert url=='https://data.binance.vision/data/futures/um/daily/klines/BTCUSDT/1m/BTCUSDT-1m-2024-01-01.zip'
        return BytesIO(data.getvalue())
    monkeypatch.setattr(binance_source,'urlopen',fetch)
    c=create_app(tmp_path/'test.sqlite',seed=False).test_client()
    assert c.get('/api/archive/BTCUSDT/2024-01-01').data==b'open_time,open'
    assert c.get('/api/archive/BTC/2024-01-01').status_code==400

def test_sql_matches_reference_with_partial_and_truncated_buckets(tmp_path):
    from backend.engine import TF_MS, synthetic_candles, aggregate, MINUTE_MS
    c=create_app(tmp_path/'sql.sqlite').test_client()
    visible=synthetic_candles(12503)
    s=c.post('/api/sessions',json={'cursor':len(visible)-1,'strict':True}).json
    for tf in TF_MS:
        expected=aggregate(visible,tf,s['clock_ms'],MINUTE_MS)
        actual=c.get('/api/sessions/'+s['id']+'/candles?tf='+tf).json
        assert actual['total_visible']==len(expected)
        assert len(actual['candles'])==min(1200,len(expected))
        for observed,reference in zip(actual['candles'],expected[-1200:]):
            assert abs(observed.pop('volume')-reference.pop('volume'))<1e-6
            assert observed==reference
