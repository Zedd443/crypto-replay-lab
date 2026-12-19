from backend.app import create_app
import pyarrow as pa
import pyarrow.parquet as pq


def month(root, symbol, filename, start, count, base, *, nested=None):
    folder = root / symbol
    if nested:
        folder /= nested
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / filename
    pq.write_table(pa.table({
        "open_time": [start+i*base for i in range(count)],
        "close_time": [start+(i+1)*base-1 for i in range(count)],
        "open": [10.0]*count, "high": [12.0]*count, "low": [9.0]*count,
        "close": [11.0]*count, "volume": [2.0]*count,
    }), path)
    return path


def test_monthly_index_and_futures_use_correct_interval_and_snapshot(tmp_path):
    index = tmp_path/"index"
    futures = tmp_path/"futures"
    resampled = tmp_path/"resampled"
    start=1769904000000  # 2026-02-01 00:00 UTC
    month(index, "BTCUSDT", "2026-01.parquet", start-4*900000, 4, 900000)
    month(index, "BTCUSDT", "2026-02.parquet", start, 4, 900000)
    month(futures, "ETHUSDT", "2026-02.parquet", start, 120, 60000, nested="1m")
    month(resampled, "BNBUSDT", "2026-02.parquet", start, 4, 900000, nested="15m")
    # The crypto-research derivatives index schema does not contain trades/volume.
    folder=index/"SOLUSDT";folder.mkdir()
    pq.write_table(pa.table({"event_time":[start,start+60000],"open":[10,10],
        "high":[11,11],"low":[9,9],"close":[10,10]}),folder/"2026-02.parquet")
    client=create_app(tmp_path/"local.sqlite",seed=False,raw_dir=tmp_path/"raw",
        index_dir=index,futures_dir=futures,resampled_dir=resampled).test_client()
    datasets=client.get("/api/datasets").json
    assert {d["symbol"] for d in datasets}=={"BTCUSDT","ETHUSDT","BNBUSDT"}
    btc=next(d for d in datasets if d["symbol"]=="BTCUSDT")
    eth=next(d for d in datasets if d["symbol"]=="ETHUSDT")
    assert btc["base_ms"]==900000 and eth["base_ms"]==60000
    uri="/api/research/history?dataset_id="+btc["id"]
    assert client.get(uri).json["first_ms"]==start-3600000
    assert client.get(uri+f"&tf=1h&start={start-3600000}&end={start+3600000}").json["candles"][0]["volume"]==8
    assert client.get("/api/research/history?dataset_id="+eth["id"]+
               f"&tf=1h&start={start}&end={start+7200000}").json["candles"][0]["volume"]==120
    session=client.post("/api/sessions",json={"dataset_id":btc["id"],"cursor":3}).json
    month(index, "BTCUSDT", "2026-03.parquet", start+8*900000, 4, 900000)
    versions=[d for d in client.get("/api/datasets").json if d["symbol"]=="BTCUSDT"]
    assert len(versions)==2
    latest=next(d for d in versions if d["source_label"].startswith("Monthly Parquet"))
    assert latest["id"]!=btc["id"]
    assert client.get("/api/research/history?dataset_id="+latest["id"]).json["end_ms"]==start+12*900000
    assert client.get(uri).json["end_ms"]==start+4*900000
    assert client.get("/api/sessions/"+session["id"]).json==session


def test_bad_second_month_does_not_create_partial_cache(tmp_path):
    index=tmp_path/"index";start=1769904000000
    month(index,"BTCUSDT","2026-01.parquet",start-3600000,4,900000)
    month(index,"BTCUSDT","2026-02.parquet",start,4,60000)
    client=create_app(tmp_path/"local.sqlite",seed=False,raw_dir=tmp_path/"raw",
        index_dir=index,futures_dir=tmp_path/"futures").test_client()
    ds=client.get("/api/datasets").json[0]
    res=client.get("/api/research/history?dataset_id="+ds["id"])
    assert res.status_code==400 and "duration" in res.json["error"]
    assert client.get("/api/datasets").json[0].get("candles") is None
