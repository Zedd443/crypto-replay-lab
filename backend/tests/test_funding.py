from datetime import datetime,timezone,timedelta
from backend.funding import load_funding

def test_funding_complete_month_and_decimal_units(tmp_path):
    start=datetime(2026,1,1,tzinfo=timezone.utc)
    end=datetime(2026,2,1,tzinfo=timezone.utc)
    ms=lambda d:int(d.timestamp()*1000)
    folder=tmp_path/'BTCUSDT';folder.mkdir()
    path=folder/'2026-01.csv'
    rows=['calc_time,funding_interval_hours,last_funding_rate']
    for i in range(31*3):rows.append(f'{ms(start+timedelta(hours=i*8))+8},8,0.0001')
    path.write_text('\n'.join(rows))
    events,status=load_funding(tmp_path,'BTCUSDT',ms(start),ms(end))
    assert status['complete'] and len(events)==93 and events[0]=={'time':ms(start),'rate':.0001}
    path.write_text('\n'.join(rows[:5]+rows[6:]))
    _,status=load_funding(tmp_path,'BTCUSDT',ms(start),ms(end))
    assert not status['complete'] and status['missing_months']==['2026-01']
