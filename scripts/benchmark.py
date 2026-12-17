"""Run python -m scripts.benchmark from repo root. Uses a disposable SQLite file."""
import statistics
import tempfile
import time
from pathlib import Path
from backend.app import create_app
from backend.engine import synthetic_candles

with tempfile.TemporaryDirectory() as folder:
    import sqlite3
    path = Path(folder) / "test.sqlite3"
    app = create_app(path, seed=False)
    db = sqlite3.connect(path)
    db.execute("INSERT INTO datasets(id,symbol,is_demo,created_at) VALUES ('test','TEST',1,'2026')")
    db.executemany("INSERT INTO candles VALUES (?,?,?,?,?,?,?,?)",
                   (( "test", i, *row.values()) for i, row in enumerate(synthetic_candles(100000))))
    db.commit()
    db.close()
    client = app.test_client()
    state = client.post("/api/sessions",json={"dataset_id":"test","cursor":99500}).json
    url = "/api/sessions/" + state["id"]
    for tf in ("1m","15m","1h"):
        samples = []
        for i in range(6):
            start = time.perf_counter()
            assert client.post(url+"/step",json={"amount":1}).status_code == 200
            assert len(client.get(url+"/candles?tf="+tf).json["candles"]) == 1200
            samples.append(1000*(time.perf_counter()-start))
        print(tf,"step + candles median ms",round(statistics.median(samples),2))
