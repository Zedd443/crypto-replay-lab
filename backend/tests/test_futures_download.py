from datetime import timedelta
import pyarrow as pa
import pyarrow.parquet as pq
import pytest

from backend.futures_download import date, ms, MINUTE, SCHEMA, update_month
from backend.futures_universe import load_snapshot, select_target


def row(t):
    return {"open_time": t, "open": 10., "high": 12., "low": 9., "close": 11.,
            "volume": 2., "close_time": t+MINUTE-1, "quote_volume": 22.,
            "trades": 1, "taker_buy_base_volume": 1., "taker_buy_quote_volume": 11.}


def test_target_snapshot_and_missing_pair():
    targets = select_target(load_snapshot())
    assert len(targets) == 50
    assert len({x["pair"] for x in targets}) == 50
    assert all(x["market_cap_usd"] > 100_000_000 for x in targets)
    assert "MUSDT" in {x["pair"] for x in targets}


def test_partial_reuses_existing_and_skips_on_repeat(tmp_path):
    start = date("2025-01-01")
    end = start + timedelta(minutes=4)
    path = tmp_path/"BTCUSDT"/"1m"/"2025-01.parquet"
    path.parent.mkdir(parents=True)
    ts = ms(start)
    pq.write_table(pa.Table.from_pylist([row(ts),row(ts+2*MINUTE)], schema=SCHEMA),path)
    calls=[]
    def fake(symbol, period, stamp):
        calls.append((symbol,period,stamp))
        return [row(ts+i*MINUTE) for i in range(5)]
    assert update_month(tmp_path,"BTCUSDT",start,start,end,get_archive=fake)=={"status":"complete","added":2,"missing":0}
    assert calls==[("BTCUSDT","daily","2025-01-01")]
    assert pq.read_table(path)["open_time"].to_pylist()==[ts+i*MINUTE for i in range(4)]
    before=path.read_bytes()
    assert update_month(tmp_path,"BTCUSDT",start,start,end,get_archive=fake)["status"]=="cached"
    assert len(calls)==1 and path.read_bytes()==before


def test_no_data_never_creates_empty_or_synthetic_file(tmp_path):
    start=date("2025-01-01")
    result=update_month(tmp_path,"MUSDT",start,start,start+timedelta(minutes=2),get_archive=lambda *args:[])
    assert result=={"status":"partial","added":0,"missing":2}
    assert not list(tmp_path.rglob("*.parquet"))


def test_existing_duplicate_is_rejected_without_network(tmp_path):
    start=date("2025-01-01");path=tmp_path/"BTCUSDT"/"1m"/"2025-01.parquet"
    path.parent.mkdir(parents=True)
    pq.write_table(pa.Table.from_pylist([row(ms(start))]*2,schema=SCHEMA),path)
    before=path.read_bytes()
    with pytest.raises(ValueError,match="strictly increasing"):
        update_month(tmp_path,"BTCUSDT",start,start,start+timedelta(minutes=2),get_archive=lambda *args:pytest.fail("network"))
    assert path.read_bytes()==before


def test_complete_days_never_requested_for_partial_month(tmp_path):
    start=date("2025-01-01");ts=ms(start)
    end=start+timedelta(days=1,minutes=2)
    path=tmp_path/"BTCUSDT"/"1m"/"2025-01.parquet";path.parent.mkdir(parents=True)
    pq.write_table(pa.Table.from_pylist([row(ts+i*MINUTE) for i in range(1441)],schema=SCHEMA),path)
    calls=[]
    def fake(symbol,period,stamp):
        calls.append((period,stamp))
        return [row(ts+1440*MINUTE),row(ts+1441*MINUTE)]
    result=update_month(tmp_path,"BTCUSDT",start,start,end,get_archive=fake)
    assert result["added"]==1 and result["missing"]==0
    assert calls==[("daily","2025-01-02")]
    assert pq.read_table(path).num_rows==1442
