"""Flask API for a local-first manual crypto replay prototype."""
from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
import csv
import io
import json
import os
import random
import re
import sqlite3
import uuid
import zipfile

from flask import Flask, jsonify, request, g
from .engine import MINUTE_MS, TF_MS, THREE_DAYS_MS, bucket_start, aggregate, synthetic_candles, validate_and_normalize

from . import binance_source, brackets, orders, parquet_source, assessment

DEFAULT_RAW = Path(__file__).resolve().parent.parent / "raw"
DEFAULT_INDEX = Path(__file__).resolve().parent.parent / "data" / "index"
DEFAULT_FUTURES = DEFAULT_INDEX.parent / "futures"
DEFAULT_RESAMPLED = DEFAULT_INDEX.parent / "resampled"
DEFAULT_DB = Path(__file__).resolve().parent.parent / "data" / "replay.sqlite3"
MAX_UPLOAD = 30 * 1024 * 1024
MAX_UNCOMPRESSED = 70 * 1024 * 1024


def create_app(database_path: str | Path | None = None, seed: bool = True,
               raw_dir: Path = DEFAULT_RAW, index_dir: Path | None = None,
               futures_dir: Path | None = None, resampled_dir: Path | None = None) -> Flask:
    app = Flask(__name__)
    index_dir = index_dir if index_dir is not None else Path(os.environ.get("CRL_INDEX_DIR", DEFAULT_INDEX))
    futures_dir = futures_dir if futures_dir is not None else Path(os.environ.get("CRL_FUTURES_DIR", DEFAULT_FUTURES))
    resampled_dir = resampled_dir if resampled_dir is not None else Path(os.environ.get("CRL_RESAMPLED_DIR", DEFAULT_RESAMPLED))
    app.config["MAX_CONTENT_LENGTH"] = MAX_UPLOAD
    app.config["DB_PATH"] = str(database_path or os.environ.get("CRL_DB_PATH") or DEFAULT_DB)

    def db():
        if "db" not in g:
            g.db = sqlite3.connect(app.config["DB_PATH"])
            g.db.row_factory = sqlite3.Row
        return g.db

    @app.teardown_appcontext
    def close_db(exc):
        conn = g.pop("db", None)
        if conn is not None:
            conn.close()

    def session_row(session_id):
        row = db().execute("SELECT s.*, d.base_ms, EXISTS(SELECT 1 FROM strict_sessions WHERE id=s.id) AS strict FROM sessions s JOIN datasets d ON d.id=s.dataset_id WHERE s.id=?", (session_id,)).fetchone()
        if row is None:
            return None
        return row

    def snapshot(row):
        time_row = db().execute(
            "SELECT ts FROM candles WHERE dataset_id=? AND seq=?",
            (row["dataset_id"],row["cursor"])
        ).fetchone()
        total = db().execute(
            "SELECT COUNT(*) AS n FROM candles WHERE dataset_id=?",(row["dataset_id"],)
        ).fetchone()["n"]
        return {"strict":bool(row["strict"]),"id":row["id"],"dataset_id":row["dataset_id"],"cursor":row["cursor"],
                "max_seen_cursor":row["max_seen_cursor"],"contaminated":bool(row["contaminated"]),
                "timeframe":row["timeframe"],"clock_ms":time_row["ts"]+row["base_ms"],"total":total,
                "base_ms":row["base_ms"]}

    with app.app_context():
        path = Path(app.config["DB_PATH"])
        path.parent.mkdir(parents=True, exist_ok=True)
        conn = db()
        if path.stat().st_size and not conn.execute(
            "SELECT 1 FROM sqlite_master WHERE name='strict_sessions'"
        ).fetchone():
            backup = path.with_name(path.name + ".pre-strict-" + uuid.uuid4().hex + ".sqlite3")
            target = sqlite3.connect(backup)
            try:
                conn.backup(target)
            finally:
                target.close()
        conn.executescript("""
        CREATE TABLE IF NOT EXISTS strict_sessions (id TEXT PRIMARY KEY);
        CREATE TABLE IF NOT EXISTS datasets (
            id TEXT PRIMARY KEY, symbol TEXT NOT NULL, is_demo INTEGER NOT NULL,
            gap_count INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL,
            base_ms INTEGER NOT NULL DEFAULT 60000
        );
        CREATE TABLE IF NOT EXISTS candles (
            dataset_id TEXT NOT NULL, seq INTEGER NOT NULL, ts INTEGER NOT NULL,
            open REAL NOT NULL, high REAL NOT NULL, low REAL NOT NULL,
            close REAL NOT NULL, volume REAL NOT NULL,
            PRIMARY KEY (dataset_id, seq),
            UNIQUE (dataset_id, ts)
        );
        CREATE INDEX IF NOT EXISTS ix_candles_time ON candles(dataset_id, ts);
        CREATE TABLE IF NOT EXISTS sessions (
            id TEXT PRIMARY KEY, dataset_id TEXT NOT NULL, cursor INTEGER NOT NULL,
            max_seen_cursor INTEGER NOT NULL, contaminated INTEGER NOT NULL DEFAULT 0,
            timeframe TEXT NOT NULL DEFAULT '1h', created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS drawings (
            id TEXT PRIMARY KEY, session_id TEXT NOT NULL, kind TEXT NOT NULL,
            timeframe TEXT NOT NULL, price REAL NOT NULL, created_at_cursor INTEGER NOT NULL,
            created_at_ts INTEGER NOT NULL,
            anchor_start INTEGER, anchor_end INTEGER, end_price REAL, take_profit REAL,
            color TEXT NOT NULL DEFAULT '#f0c266',
            ghost_range REAL NOT NULL DEFAULT 0.35, ghost_variance REAL NOT NULL DEFAULT 0.2,
            extend_mode TEXT NOT NULL DEFAULT 'none', points_json TEXT
        );
        CREATE TABLE IF NOT EXISTS drawing_edits (
          drawing_id TEXT NOT NULL, cursor INTEGER NOT NULL, price REAL NOT NULL,
          anchor_start INTEGER NOT NULL, anchor_end INTEGER NOT NULL,
          end_price REAL NOT NULL, take_profit REAL,
          PRIMARY KEY(drawing_id,cursor)
        );
        """)
        conn.executescript(orders.SCHEMA + brackets.SCHEMA + assessment.SCHEMA)
        paper_columns={column["name"] for column in conn.execute("PRAGMA table_info(paper_positions)")}
        if "drawing_id" not in paper_columns:
            conn.execute("ALTER TABLE paper_positions ADD COLUMN drawing_id TEXT")
        if "base_ms" not in {column["name"] for column in conn.execute("PRAGMA table_info(datasets)")}:
            conn.execute("ALTER TABLE datasets ADD COLUMN base_ms INTEGER NOT NULL DEFAULT 60000")
        drawing_columns = {column["name"] for column in conn.execute("PRAGMA table_info(drawings)")}
        for name, sql_type in (("anchor_start", "INTEGER"), ("anchor_end", "INTEGER"), ("end_price", "REAL"), ("take_profit", "REAL"), ("color", "TEXT NOT NULL DEFAULT '#f0c266'"), ("ghost_range","REAL NOT NULL DEFAULT 0.35"), ("ghost_variance","REAL NOT NULL DEFAULT 0.2"), ("extend_mode","TEXT NOT NULL DEFAULT 'none'"), ("points_json","TEXT")):
            if name not in drawing_columns:
                conn.execute(f"ALTER TABLE drawings ADD COLUMN {name} {sql_type}")
        exists = conn.execute("SELECT id FROM datasets WHERE id='synthetic-demo'").fetchone()
        if seed and not exists:
            now = datetime.now(timezone.utc).isoformat()
            conn.execute("INSERT INTO datasets(id,symbol,is_demo,created_at) VALUES (?,?,?,?)",
                         ("synthetic-demo", "SYNTHETIC/DEMO", 1, now))
            demo = synthetic_candles()
            conn.executemany("INSERT INTO candles VALUES (?,?,?,?,?,?,?,?)",
                [("synthetic-demo",i,c["ts"],c["open"],c["high"],c["low"],c["close"],c["volume"])
                 for i,c in enumerate(demo)])
        conn.commit()

    @app.get("/api/health")
    def health():
        return jsonify({"status":"ok","version":"0.1.0","warning":"research prototype, no live trading"})

    @app.get("/api/datasets")
    def datasets():
        rows = db().execute("""
            SELECT d.id,d.symbol,d.is_demo,d.gap_count,d.base_ms,COUNT(c.seq) AS candles,
                   MIN(c.ts) AS first_ms,MAX(c.ts) AS last_ms
            FROM datasets d LEFT JOIN candles c ON c.dataset_id=d.id
            GROUP BY d.id ORDER BY d.is_demo ASC,d.created_at DESC
        """).fetchall()
        stored = {row["id"]: dict(row) for row in rows}
        local = parquet_source.discover(raw_dir, index_dir, futures_dir, resampled_dir)
        for dataset_id, source in local.items():
            record = stored.setdefault(dataset_id, {"id":dataset_id,"symbol":source.symbol,
                                           "is_demo":0,"base_ms":source.base_ms})
            record["local_current"] = True
            record["partition_count"] = len(source.paths)
        for dataset_id, row in stored.items():
            if dataset_id.startswith(("index:", "futures:", "resampled:")):
                kind = dataset_id.split(":",1)[0]
                row["source_label"] = ("Monthly Parquet · " if dataset_id in local else "Previous monthly snapshot · ") + kind
                if dataset_id not in local and row.get("last_ms") is not None:
                    row["source_label"] += " · through " + datetime.fromtimestamp(row["last_ms"]/1000,timezone.utc).date().isoformat()
            elif dataset_id.startswith("raw:"):
                row["source_label"] = "Local Parquet"
        return jsonify(list(stored.values()))

    def load_local_dataset(dataset_id, source):
        with db() as conn:
            inserted = conn.execute(
                "INSERT OR IGNORE INTO datasets(id,symbol,is_demo,gap_count,created_at,base_ms) VALUES (?,?,?,?,?,?)",
                (dataset_id,source.symbol,0,0,datetime.now(timezone.utc).isoformat(),source.base_ms),
            )
            if inserted.rowcount:
                count = gaps = 0
                for rows, month_gaps in parquet_source.batches(source):
                    conn.executemany("INSERT INTO candles VALUES (?,?,?,?,?,?,?,?)",
                        ((dataset_id,count+i,r["ts"],r["open"],r["high"],r["low"],r["close"],r["volume"])
                         for i,r in enumerate(rows)))
                    count += len(rows)
                    gaps += month_gaps
                if count < 2:
                    raise ValueError("at least 2 candles required")
                conn.execute("UPDATE datasets SET gap_count=? WHERE id=?", (gaps,dataset_id))

    @app.get("/api/research/history")
    def research_history():
        """Explicit offline research. Never advances or modifies a replay session."""
        dataset_id = request.args.get("dataset_id", "")
        dataset = db().execute("SELECT * FROM datasets WHERE id=?", (dataset_id,)).fetchone()
        # A large 1m monthly collection is read directly for independent
        # research; selecting a dataset must not import seven years into SQLite.
        direct = None
        parts = []
        if dataset_id.startswith("futures:"):
            direct = parquet_source.discover(raw_dir, index_dir, futures_dir, resampled_dir).get(dataset_id)
        if direct:
            try:
                parts = parquet_source.partitions(direct)
                if not parts:
                    return jsonify({"error": "Empty futures dataset"}), 404
                bounds = (min(b[0] for _,b in parts),max(b[1] for _,b in parts))
                base = direct.base_ms
                meta = {"dataset_id":dataset_id,"symbol":direct.symbol,"is_demo":False,
                        "base_ms":base,"first_ms":bounds[0],"end_ms":bounds[1]+base,
                        "source":"Futures monthly Parquet · direct"}
            except (OSError, ValueError, TypeError, KeyError, NotImplementedError) as err:
                return jsonify({"error":f"Unable to inspect futures Parquet: {err}"}), 400
        else:
            if dataset is None:
                path = parquet_source.discover(raw_dir, index_dir, futures_dir, resampled_dir).get(dataset_id)
                if path is None:
                    return jsonify({"error": "Dataset not found. Refresh datasets after moving files."}), 404
                try:
                    load_local_dataset(dataset_id, path)
                except (OSError, ValueError, TypeError, KeyError, NotImplementedError) as err:
                    return jsonify({"error": f"Unable to read local Parquet: {err}"}), 400
                dataset = db().execute("SELECT * FROM datasets WHERE id=?", (dataset_id,)).fetchone()
            base = dataset["base_ms"]
            bounds = db().execute("SELECT MIN(ts), MAX(ts) FROM candles WHERE dataset_id=?", (dataset_id,)).fetchone()
            if bounds[0] is None:
                return jsonify({"error": "Empty dataset"}), 404
            meta = {"dataset_id": dataset_id, "symbol": dataset["symbol"], "is_demo": bool(dataset["is_demo"]),
                    "base_ms": base, "first_ms": bounds[0], "end_ms": bounds[1]+base}
        if not any(k in request.args for k in ("start", "end", "tf")):
            return jsonify(meta)
        tf = request.args.get("tf", "1h")
        span = TF_MS.get(tf, 0)
        start = request.args.get("start", type=int)
        end = request.args.get("end", type=int)
        if not span or span < base or span % base or start is None or end is None or not 0 <= start < end <= 253402300799000:
            return jsonify({"error": "Choose a valid UTC date range and supported timeframe."}), 400
        if (end-start+span-1)//span > 100000:
            return jsonify({"error": "More than 100,000 bars requested. Use a higher timeframe or shorter date range."}), 400
        warmup = request.args.get("warmup", default=0, type=int)
        if not 0 <= warmup <= 2000:
            return jsonify({"error":"Warmup must be 0–2000 bars"}), 400
        cutoff = os.environ.get("CRL_HOLDOUT_START")
        guard = DEFAULT_DB.parent/"strategy_optimizer"/"holdout_cutoff.json"
        try:
            dates = [cutoff] if cutoff else []
            if guard.is_file():
                dates.append(json.loads(guard.read_text())["start"])
            if dates and end > min(int(datetime.fromisoformat(d).replace(tzinfo=timezone.utc).timestamp()*1000) for d in dates):
                return jsonify({"error":"Requested dates cross the configured sealed Research holdout."}), 400
        except (ValueError, OSError, KeyError, TypeError):
            return jsonify({"error":"Invalid holdout cutoff configuration."}), 400
        read_start = max(meta["first_ms"],start-warmup*span)
        funding = {}
        if direct and request.args.get("funding") == "1":
            from .funding import load_funding
            rates, status = load_funding(os.environ.get("CRL_FUNDING_DIR") or Path(futures_dir).parent/"funding",direct.symbol,start,end)
            funding = {"funding":rates,"funding_status":status}
        offset = THREE_DAYS_MS if tf == "1w" else 0
        first_bucket = ((start+offset+span-1)//span)*span-offset
        expected = max(0,(end-first_bucket)//span)
        if direct:
            try:
                result = parquet_source.research_bars(direct, parts, tf, read_start, end)
            except (OSError, ValueError, TypeError, KeyError, NotImplementedError) as err:
                return jsonify({"error":f"Unable to read futures Parquet: {err}"}), 400
            return jsonify({**meta, "timeframe":tf, "start":start, "end":end,
                            "expected":expected, "missing":expected-sum(c["time"]>=start for c in result), "candles":[c for c in result if c["time"]>=start], "warmup":[c for c in result if c["time"]+span<=start], **funding})
        # Full, aligned candles only; a missing constituent makes a gap rather
        # than a seemingly valid OHLC bar. No fills outside requested bounds.
        bars = db().execute("""
            WITH buckets AS (
                SELECT (ts+?)/? AS bucket, MIN(seq) AS lo, MAX(seq) AS hi,
                       MAX(high) AS high, MIN(low) AS low, SUM(volume) AS volume,
                       COUNT(*) AS n, MIN(ts) AS first_ts, MAX(ts) AS last_ts
                FROM candles WHERE dataset_id=? AND ts>=? AND ts<=? GROUP BY bucket
            )
            SELECT bucket*?-? AS time, a.open,b.high,b.low,z.close,b.volume
            FROM buckets b
            CROSS JOIN candles a ON a.dataset_id=? AND a.seq=b.lo
            CROSS JOIN candles z ON z.dataset_id=? AND z.seq=b.hi
            WHERE n=? AND first_ts=bucket*?-? AND last_ts=first_ts+?-?
            ORDER BY bucket
        """, (offset,span,dataset_id,read_start,end-base,span,offset,dataset_id,dataset_id,
              span//base,span,offset,span,base)).fetchall()
        result = [dict(row, complete=True) for row in bars]
        return jsonify({**meta, "timeframe": tf, "start": start, "end": end,
                        "expected": expected, "missing": expected-sum(c["time"]>=start for c in result), "candles":[c for c in result if c["time"]>=start], "warmup":[c for c in result if c["time"]+span<=start]})

    @app.get("/api/archive/<symbol>/<date>")
    def archive(symbol,date):
        if not re.fullmatch(r"[A-Z0-9]{2,20}USDT",symbol) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}",date):
            return jsonify({"error":"Invalid USDT contract or date"}),400
        try:
            start = datetime.strptime(date,"%Y-%m-%d").replace(tzinfo=timezone.utc)
            if start.date() >= datetime.now(timezone.utc).date():
                raise ValueError("Use a completed UTC day")
            name = f"{symbol}-1m-{date}.zip"
            url = f"https://data.binance.vision/data/futures/um/daily/klines/{symbol}/1m/{name}"
            with binance_source.urlopen(url,timeout=15) as stream:
                raw = stream.read(1024*1024+1)
            if len(raw)>1024*1024:
                raise ValueError("Unexpected archive size")
            with zipfile.ZipFile(io.BytesIO(raw)) as z:
                member = z.getinfo(name[:-4]+".csv")
                if member.file_size>1024*1024:
                    raise ValueError("Unexpected CSV size")
                data = z.read(member)
            return app.response_class(data,mimetype="text/csv")
        except (ValueError,OSError,KeyError,zipfile.BadZipFile,RuntimeError):
            return jsonify({"error":f"Binance archive unavailable for {symbol} on {date}"}),502

    @app.get("/api/sessions")
    def sessions():
        rows = db().execute("""
            SELECT s.id,d.symbol,c.ts+d.base_ms AS clock_ms,
                   EXISTS(SELECT 1 FROM strict_sessions WHERE id=s.id) AS strict
            FROM sessions s JOIN datasets d ON s.dataset_id=d.id
            JOIN candles c ON c.dataset_id=s.dataset_id AND c.seq=s.cursor
            ORDER BY s.created_at DESC
        """)
        return jsonify([dict(r) for r in rows])

    @app.post("/api/datasets/import")
    def import_dataset():
        file = request.files.get("file")
        symbol = request.form.get("symbol","BTCUSDT").strip().upper()[:32]
        if not file or not symbol or not (file.filename or "").lower().endswith((".csv",".zip")):
            return jsonify({"error":"supply a Binance 1m CSV/ZIP and symbol"}),400
        raw = file.read()
        if len(raw) > MAX_UPLOAD:
            return jsonify({"error":"file exceeds 30MB"}),413
        if (file.filename or "").lower().endswith(".zip"):
            try:
                zf = zipfile.ZipFile(io.BytesIO(raw))
                members = [i for i in zf.infolist() if not i.is_dir() and i.filename.lower().endswith(".csv")]
                if len(members) != 1 or members[0].file_size > MAX_UNCOMPRESSED:
                    return jsonify({"error":"ZIP must contain one CSV under 70MB"}),400
                raw = zf.read(members[0])
            except (zipfile.BadZipFile,RuntimeError):
                return jsonify({"error":"bad ZIP archive"}),400
        if len(raw) > MAX_UNCOMPRESSED:
            return jsonify({"error":"uncompressed CSV too large"}),413
        try:
            reader = csv.reader(io.StringIO(raw.decode("utf-8-sig")))
            parsed = []
            for row in reader:
                if not row: continue
                if row[0].lower() in ("open_time","timestamp"): continue
                if len(row)<6: raise ValueError("expected Binance kline columns")
                ts = int(row[0])
                units_per_ms = 1000 if ts >= 10**14 else 1
                if len(row) > 6 and int(row[6]) != ts + MINUTE_MS * units_per_ms - 1:
                    raise ValueError("expected a closed 1m Binance kline")
                ts //= units_per_ms
                parsed.append(dict(ts=ts,open=row[1],high=row[2],low=row[3],
                                   close=row[4],volume=row[5]))
            rows,gaps = validate_and_normalize(parsed)
        except (UnicodeError,ValueError,IndexError) as err:
            return jsonify({"error":str(err)}),400
        dataset_id = str(uuid.uuid4())
        conn = db()
        try:
            conn.execute("INSERT INTO datasets(id,symbol,is_demo,gap_count,created_at) VALUES (?,?,?,?,?)",
                        (dataset_id,symbol,0,gaps,datetime.now(timezone.utc).isoformat()))
            conn.executemany("INSERT INTO candles VALUES (?,?,?,?,?,?,?,?)",
                [(dataset_id,i,r["ts"],r["open"],r["high"],r["low"],r["close"],r["volume"])
                 for i,r in enumerate(rows)])
            conn.commit()
        except sqlite3.Error:
            conn.rollback()
            return jsonify({"error":"failed to store dataset"}),500
        return jsonify({"id":dataset_id,"symbol":symbol,"candles":len(rows),"gap_count":gaps}),201

    @app.post("/api/sessions")
    def create_session():
        payload = request.get_json(silent=True) or {}
        dataset_id = payload.get("dataset_id","synthetic-demo")
        if not isinstance(dataset_id, str):
            return jsonify({"error":"invalid dataset ID"}),400
        dataset = db().execute("SELECT base_ms FROM datasets WHERE id=?", (dataset_id,)).fetchone()
        if dataset is None:
            path = parquet_source.discover(raw_dir, index_dir, futures_dir, resampled_dir).get(dataset_id)
            if path is None:
                return jsonify({"error":"dataset not found"}),404
            try:
                load_local_dataset(dataset_id, path)
            except (OSError, ValueError, TypeError, KeyError, NotImplementedError) as err:
                return jsonify({"error":f"Unable to read local Parquet: {err}"}),400
            dataset = db().execute("SELECT base_ms FROM datasets WHERE id=?", (dataset_id,)).fetchone()
        count = db().execute("SELECT COUNT(*) AS n FROM candles WHERE dataset_id=?", (dataset_id,)).fetchone()["n"]
        if count < 2: return jsonify({"error":"dataset not found"}),404
        try:
            if "clock_ms" in payload:
                ts = int(payload["clock_ms"]) - dataset["base_ms"]
                match = db().execute("SELECT seq FROM candles WHERE dataset_id=? AND ts<=? ORDER BY ts DESC LIMIT 1",
                                     (dataset_id,ts)).fetchone()
                if not match or ts >= db().execute("SELECT MAX(ts) FROM candles WHERE dataset_id=?", (dataset_id,)).fetchone()[0]+dataset["base_ms"]:
                    return jsonify({"error":"Choose a UTC close inside the dataset"}),400
                cursor = match["seq"]
            elif payload.get("start") == "latest":
                cursor = count - 1
            elif payload.get("start") == "random":
                weekly = db().execute(
                    """SELECT MIN(seq) AS seq FROM candles WHERE dataset_id=?
                       GROUP BY (ts+?)/? ORDER BY MIN(seq) LIMIT 1 OFFSET 199""",
                    (dataset_id, THREE_DAYS_MS, TF_MS["1w"]),
                ).fetchone()
                first = weekly["seq"] if weekly else min(count-1, max(199, count * 4 // 5))
                cursor = random.randint(first, max(first, count - 2))
            else:
                warmup = 14 * TF_MS["1d"] // dataset["base_ms"]
                cursor = int(payload.get("cursor",min(count-1,warmup)))
        except (ValueError,TypeError):
            return jsonify({"error":"bad cursor"}),400
        if not 0 <= cursor < count: return jsonify({"error":"cursor out of range"}),400
        session_id = str(uuid.uuid4())
        db().execute("INSERT INTO sessions VALUES (?,?,?,?,?,?,?)",
                     (session_id,dataset_id,cursor,cursor,0,"1h",datetime.now(timezone.utc).isoformat()))
        if payload.get("strict") is True:
            db().execute("INSERT INTO strict_sessions VALUES (?)",(session_id,))
        db().commit()
        return jsonify(snapshot(session_row(session_id))),201

    @app.post("/api/datasets/<dataset_id>/sync")
    def sync_dataset(dataset_id):
        conn = db()
        dataset = conn.execute("SELECT symbol FROM datasets WHERE id=? AND base_ms=?",
                               (dataset_id, parquet_source.BASE_MS)).fetchone()
        if not dataset_id.startswith("raw:") or dataset is None:
            return jsonify({"error":"Open a local 15m replay before syncing"}),400
        tail = conn.execute("SELECT seq,ts FROM candles WHERE dataset_id=? ORDER BY seq DESC LIMIT 1",
                            (dataset_id,)).fetchone()
        now_ms = int(datetime.now(timezone.utc).timestamp() * 1000)
        try:
            rows = binance_source.fetch_closed(dataset["symbol"], tail["ts"] + parquet_source.BASE_MS, now_ms)
        except (OSError, ValueError, TypeError) as err:
            return jsonify({"error":f"Binance sync failed: {err}"}),502
        with conn:
            conn.execute("BEGIN IMMEDIATE")
            latest = conn.execute("SELECT seq,ts FROM candles WHERE dataset_id=? ORDER BY seq DESC LIMIT 1",
                                  (dataset_id,)).fetchone()
            pending = [row for row in rows if row["ts"] > latest["ts"]]
            conn.executemany("INSERT INTO candles VALUES (?,?,?,?,?,?,?,?)",
                ((dataset_id,latest["seq"]+i,r["ts"],r["open"],r["high"],r["low"],r["close"],r["volume"])
                 for i,r in enumerate(pending, 1)))
        return jsonify({"added":len(pending),"last_ms":pending[-1]["ts"] if pending else latest["ts"]})

    @app.get("/api/sessions/<session_id>")
    def get_session(session_id):
        row = session_row(session_id)
        if row is None:return jsonify({"error":"session not found"}),404
        return jsonify(snapshot(row))

    @app.post("/api/sessions/<session_id>/step")
    def step(session_id):
        row = session_row(session_id)
        if row is None:return jsonify({"error":"session not found"}),404
        payload = request.get_json(silent=True) or {}
        try: amount = int(payload.get("amount",1))
        except (TypeError,ValueError):return jsonify({"error":"invalid amount"}),400
        if row["strict"] and amount < 0:
            return jsonify({"error":"Strict replay is forward only. Start a separate run."}),409
        if abs(amount)>1440 or amount==0:return jsonify({"error":"amount must be between -1440 and 1440, excluding 0"}),400
        count = db().execute("SELECT COUNT(*) AS n FROM candles WHERE dataset_id=?",(row["dataset_id"],)).fetchone()["n"]
        tf = payload.get("timeframe")
        if tf is None:
            cursor = max(0,min(count-1,row["cursor"]+amount))
        else:
            if tf not in TF_MS or TF_MS[tf]<row["base_ms"] or TF_MS[tf]%row["base_ms"]:
                return jsonify({"error":"invalid active timeframe"}),400
            current=db().execute("SELECT ts FROM candles WHERE dataset_id=? AND seq=?",
                                 (row["dataset_id"],row["cursor"])).fetchone()
            clock=current["ts"]+row["base_ms"]
            span=TF_MS[tf]
            if amount>0:
                target=bucket_start(clock,tf)+amount*span
                nextbar=db().execute(
                    "SELECT seq FROM candles WHERE dataset_id=? AND ts+?<=? ORDER BY seq DESC LIMIT 1",
                    (row["dataset_id"],row["base_ms"],target)).fetchone()
                cursor=min(count-1,max(row["cursor"]+1,nextbar["seq"] if nextbar else row["cursor"]+1))
            else:
                target=bucket_start(clock-1,tf)+(amount+1)*span
                prevbar=db().execute(
                    "SELECT seq FROM candles WHERE dataset_id=? AND ts+?<=? ORDER BY seq DESC LIMIT 1",
                    (row["dataset_id"],row["base_ms"],target)).fetchone()
                cursor=max(0,min(row["cursor"]-1,prevbar["seq"] if prevbar else 0))
        max_seen = max(row["max_seen_cursor"],cursor)
        contaminated = int(bool(row["contaminated"]) or cursor < row["max_seen_cursor"])
        if not db().execute("UPDATE sessions SET cursor=?,max_seen_cursor=?,contaminated=? WHERE id=? AND cursor=?",
                            (cursor,max_seen,contaminated,session_id,row["cursor"])).rowcount:
            return jsonify({"error":"Session changed in another window. Refresh."}),409
        db().commit()
        return jsonify(snapshot(session_row(session_id)))

    @app.get("/api/sessions/<session_id>/observations")
    def observations(session_id):
        state = session_row(session_id)
        if state is None:
            return jsonify({"error":"session not found"}),404
        after = request.args.get("after",type=int)
        until = request.args.get("until",type=int)
        if not state["strict"] or after is None or until is None or not 0 <= after < until <= snapshot(state)["clock_ms"]:
            return jsonify({"error":"Expected a visible strict replay range"}),400
        width = state["base_ms"]
        rows = db().execute("""
            SELECT ts+? AS time,open,high,low,close FROM candles
            WHERE dataset_id=? AND seq<=? AND ts>? AND ts<=? ORDER BY ts LIMIT 5000
        """,(width,state["dataset_id"],state["cursor"],after-width,until-width))
        return jsonify([dict(r) for r in rows])

    @app.get("/api/sessions/<session_id>/candles")
    def candles(session_id):
        row = session_row(session_id)
        if row is None:return jsonify({"error":"session not found"}),404
        tf = request.args.get("tf","1h")
        base_ms = row["base_ms"]
        if tf not in TF_MS or TF_MS[tf] < base_ms or TF_MS[tf] % base_ms:
            return jsonify({"error":"unsupported timeframe for dataset interval"}),400
        # Fetch only bars up to replay cursor. Never query an unobserved future candle.
        width = TF_MS[tf] // base_ms
        first = max(0,row["cursor"] + 1 - 1201 * width)
        offset = THREE_DAYS_MS if tf=="1w" else 0
        dataset = row["dataset_id"]
        if width > 1:
            # Reduce inside SQLite before crossing into Python. Both boundary
            # joins use sequence numbers from the already truncated prefix.
            visible = db().execute("""
                WITH buckets AS (
                    SELECT (ts+?)/? AS bucket, MIN(seq) AS lo, MAX(seq) AS hi,
                           MAX(high) AS high, MIN(low) AS low, SUM(volume) AS volume
                    FROM candles WHERE dataset_id=? AND seq BETWEEN ? AND ?
                    GROUP BY bucket
                )
                SELECT bucket*?-? AS time, a.open, b.high, b.low, z.close, b.volume,
                       z.ts AS last_ts
                FROM buckets b
                JOIN candles a ON a.dataset_id=? AND a.seq=b.lo
                CROSS JOIN candles z ON z.dataset_id=? AND z.seq=b.hi
                ORDER BY bucket
            """,(offset,TF_MS[tf],dataset,first,row["cursor"],TF_MS[tf],offset,dataset,dataset)).fetchall()
            clock = visible[-1]["last_ts"] + base_ms
            aggregated = [dict(r) for r in visible]
            for bar in aggregated:
                del bar["last_ts"]
                bar["complete"] = bar["time"] + TF_MS[tf] <= clock
        else:
            visible = db().execute(
                "SELECT ts,open,high,low,close,volume FROM candles WHERE dataset_id=? AND seq BETWEEN ? AND ? ORDER BY seq",
                (dataset,first,row["cursor"])
            ).fetchall()
            clock = visible[-1]["ts"]+base_ms
            aggregated = aggregate(visible,tf,clock,base_ms)
        total = len(aggregated)
        if first:
            if width == 1:
                total = row["cursor"]+1
            else:
                total = db().execute("SELECT COUNT(DISTINCT (ts+?)/?) FROM candles WHERE dataset_id=? AND seq<=?",
                                     (offset,TF_MS[tf],row["dataset_id"],row["cursor"])).fetchone()[0]
        return jsonify({"timeframe":tf,"clock_ms":clock,"candles":aggregated[-1200:],
                        "total_visible":total,"truncated":total>1200})

    @app.get("/api/sessions/<session_id>/drawings")
    def list_drawings(session_id):
        row = session_row(session_id)
        if row is None:return jsonify({"error":"session not found"}),404
        rows = db().execute("""
            SELECT d.id,d.session_id,d.kind,d.timeframe,
                   COALESCE(e.price,d.price) AS price,
                   d.created_at_cursor,d.created_at_ts,
                   COALESCE(e.anchor_start,d.anchor_start) AS anchor_start,
                   COALESCE(e.anchor_end,d.anchor_end) AS anchor_end,
                   COALESCE(e.end_price,d.end_price) AS end_price,
                   COALESCE(e.take_profit,d.take_profit) AS take_profit,
                   d.color AS color, d.ghost_range AS ghost_range,
                   d.ghost_variance AS ghost_variance,
                   d.extend_mode AS extend_mode,d.points_json AS points_json
            FROM drawings AS d LEFT JOIN drawing_edits AS e
              ON e.drawing_id=d.id AND e.cursor=(
                SELECT MAX(cursor) FROM drawing_edits
                WHERE drawing_id=d.id AND cursor<=?
              )
            WHERE d.session_id=? AND d.created_at_cursor<=?
            ORDER BY d.created_at_cursor
        """,(row["cursor"],session_id,row["cursor"])).fetchall()
        import json
        return jsonify([{**dict(r),"points":json.loads(r["points_json"]) if r["points_json"] else None} for r in rows])

    @app.delete("/api/sessions/<session_id>/drawings")
    @app.delete("/api/sessions/<session_id>/drawings/<drawing_id>")
    def delete_drawings(session_id, drawing_id=None):
        row = session_row(session_id)
        if row is None:
            return jsonify({"error":"session not found"}),404
        conn = db()
        with conn:
            if drawing_id is None:
                deleted = conn.execute(
                    """DELETE FROM drawings WHERE session_id=?
                       AND created_at_cursor <= (SELECT cursor FROM sessions WHERE id=?)""",
                    (session_id,session_id),
                ).rowcount
            else:
                deleted = conn.execute(
                    """DELETE FROM drawings WHERE session_id=? AND id=?
                       AND created_at_cursor <= (SELECT cursor FROM sessions WHERE id=?)""",
                    (session_id,drawing_id,session_id),
                ).rowcount
        if drawing_id is not None and not deleted:
            return jsonify({"error":"drawing not found at this cursor"}),404
        return jsonify({"deleted":deleted})

    @app.post("/api/sessions/<session_id>/drawings")
    def create_drawing(session_id):
        row = session_row(session_id)
        if row is None:return jsonify({"error":"session not found"}),404
        payload = request.get_json(silent=True) or {}
        try:
            kind = payload.get("kind","horizontal")
            if row["strict"] and kind == "ghost_feed":
                return jsonify({"error":"Ghost drawings unavailable in strict mode"}),409
            tf = payload.get("timeframe","1h")
            price = float(payload["price"])
            if kind not in ("horizontal", "trendline", "polyline", "horizontal_ray", "vertical", "rectangle", "fib", "ghost_feed", "long_position", "short_position") or tf not in TF_MS or not (0 < price < 1e12):
                raise ValueError("invalid drawing")
            color = payload.get("color","#f0c266")
            if not isinstance(color,str) or not re.fullmatch(r"#[0-9A-Fa-f]{6}",color):
                raise ValueError("invalid color")
            ghost_range=float(payload.get("ghost_range",0.35))
            ghost_variance=float(payload.get("ghost_variance",0.2))
            if not (0.01<=ghost_range<=20 and 0<=ghost_variance<=10):
                raise ValueError("invalid ghost feed parameters")
            start = end = end_price = take_profit = None
            extend_mode=payload.get("extend_mode","none")
            if extend_mode not in ("none","left","right","both") or (kind!="trendline" and extend_mode!="none"):
                raise ValueError("invalid extend mode")
            points_json=None
            if kind != "horizontal":
                if TF_MS[tf] < row["base_ms"]:
                    raise ValueError("drawing timeframe is below the dataset interval")
                clock = snapshot(row)["clock_ms"]
                start = int(payload["anchor_start"])
                # Future timestamps are planning canvas coordinates, not observed market data.
                future_limit = clock + 80 * TF_MS[tf]
                if not 0 <= start < future_limit:
                    raise ValueError("invalid drawing start")
                if kind in ("trendline","polyline","rectangle","fib","ghost_feed","long_position","short_position"):
                    end = int(payload["anchor_end"])
                    end_price = float(payload["end_price"])
                    if not (start < end < future_limit and 0 < end_price < 1e12):
                        raise ValueError("invalid drawing end")
                if kind=="polyline":
                    import json
                    points=payload.get("points")
                    if not isinstance(points,list) or not 3<=len(points)<=24:
                        raise ValueError("polyline requires 3–24 points")
                    normalized=[]
                    previous=None
                    for point in points:
                        if not isinstance(point,dict):raise ValueError("invalid polyline point")
                        t=int(point["time"]);p=float(point["price"])
                        if not (0<=t<future_limit and 0<p<1e12) or (previous is not None and t<=previous):
                            raise ValueError("polyline points must increase in time")
                        normalized.append({"time":t,"price":p})
                        previous=t
                    if normalized[0]["time"]!=start or normalized[-1]["time"]!=end:
                        raise ValueError("polyline timestamps mismatch")
                    if abs(normalized[0]["price"]-price)>max(1e-7,price*1e-8) or abs(normalized[-1]["price"]-end_price)>max(1e-7,end_price*1e-8):
                        raise ValueError("polyline prices mismatch")
                    points_json=json.dumps(normalized,separators=(',',':'))
                if kind in ("long_position","short_position"):
                    take_profit = float(payload["take_profit"])
                    valid_levels = (0 < end_price < price < take_profit) if kind == "long_position" else (0 < take_profit < price < end_price)
                    if not valid_levels or not take_profit < 1e12:
                        raise ValueError("invalid position levels")
        except (ValueError,TypeError,KeyError):
            return jsonify({"error":"invalid drawing"}),400
        candle = db().execute("SELECT ts FROM candles WHERE dataset_id=? AND seq=?",
                              (row["dataset_id"],row["cursor"])).fetchone()
        drawing_id = str(uuid.uuid4())
        db().execute("""INSERT INTO drawings
                     (id,session_id,kind,timeframe,price,created_at_cursor,created_at_ts,anchor_start,anchor_end,end_price,take_profit,color,ghost_range,ghost_variance,extend_mode,points_json)
                     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                     (drawing_id,session_id,kind,tf,price,row["cursor"],candle["ts"],start,end,end_price,take_profit,color,ghost_range,ghost_variance,extend_mode,points_json))
        db().commit()
        return jsonify({"id":drawing_id,"kind":kind,"timeframe":tf,"price":price,
                        "created_at_cursor":row["cursor"]}),201

    @app.patch("/api/sessions/<session_id>/drawings/<drawing_id>")
    def edit_drawing(session_id, drawing_id):
        state = session_row(session_id)
        if state is None:
            return jsonify({"error":"session not found"}),404
        existing = db().execute(
            "SELECT * FROM drawings WHERE session_id=? AND id=? AND created_at_cursor<=?",
            (session_id,drawing_id,state["cursor"])
        ).fetchone()
        if existing is None:
            return jsonify({"error":"drawing not found at replay cursor"}),404
        if state["cursor"] != state["max_seen_cursor"]:
            return jsonify({"error":"cannot edit a drawing while replay is rewound"}),409
        payload = request.get_json(silent=True) or {}
        try:
            if "color" in payload:
                color = payload["color"]
                if not isinstance(color,str) or not re.fullmatch(r"#[0-9A-Fa-f]{6}",color):
                    raise ValueError("invalid color")
                with db():
                    db().execute("UPDATE drawings SET color=? WHERE id=?",(color,drawing_id))
            if "extend_mode" in payload:
                extend_mode=payload["extend_mode"]
                if existing["kind"]!="trendline" or extend_mode not in ("none","left","right","both"):
                    raise ValueError("invalid extend mode")
                with db():db().execute("UPDATE drawings SET extend_mode=? WHERE id=?",(extend_mode,drawing_id))
            if not any(k in payload for k in ("price","end_price","anchor_start","anchor_end","take_profit")):
                return jsonify({"id":drawing_id,"updated_at_cursor":state["cursor"]})
            if existing["kind"] not in ("trendline","rectangle","fib","ghost_feed","long_position","short_position"):
                raise ValueError("geometry editing not supported for this drawing")
            price, stop = float(payload["price"]),float(payload["end_price"])
            start, end = int(payload["anchor_start"]),int(payload["anchor_end"])
            clock = snapshot(state)["clock_ms"]
            future_limit = clock + 80 * TF_MS[existing["timeframe"]]
            if not (0 < price < 1e12 and 0 < stop < 1e12 and 0 <= start < end < future_limit):
                raise ValueError("invalid drawing coordinates")
            take_profit = None
            if existing["kind"] in ("long_position","short_position"):
                take_profit = float(payload["take_profit"])
                valid = (0 < stop < price < take_profit) if existing["kind"] == "long_position" else (0 < take_profit < price < stop)
                if not valid or not take_profit < 1e12:
                    raise ValueError("invalid long/short price levels")
            ghost_range=float(payload.get("ghost_range",existing["ghost_range"]))
            ghost_variance=float(payload.get("ghost_variance",existing["ghost_variance"]))
            if not (0.01<=ghost_range<=20 and 0<=ghost_variance<=10):
                raise ValueError("invalid ghost feed parameters")
            with db():
                db().execute("UPDATE drawings SET ghost_range=?,ghost_variance=? WHERE id=?",
                             (ghost_range,ghost_variance,drawing_id))
                db().execute("""INSERT INTO drawing_edits
                    (drawing_id,cursor,price,anchor_start,anchor_end,end_price,take_profit)
                    VALUES (?,?,?,?,?,?,?) ON CONFLICT(drawing_id,cursor) DO UPDATE SET
                    price=excluded.price,anchor_start=excluded.anchor_start,
                    anchor_end=excluded.anchor_end,end_price=excluded.end_price,
                    take_profit=excluded.take_profit""",
                    (drawing_id,state["cursor"],price,start,end,stop,take_profit))
        except (TypeError,ValueError,KeyError):
            return jsonify({"error":"invalid drawing edit"}),400
        return jsonify({"id":drawing_id,"updated_at_cursor":state["cursor"]})

    assessment.register(app, db, session_row, snapshot)
    orders.register(app, db, session_row)
    return app


app = create_app()

if __name__ == "__main__":
    # Localhost only; never expose publicly without authentication and HTTPS.
    app.run(host="127.0.0.1",port=5000,debug=False)
