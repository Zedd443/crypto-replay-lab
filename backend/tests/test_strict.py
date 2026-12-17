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
