"""Download only Binance USD-M 1m OHLCV archives, retaining existing local rows."""
import argparse
import csv
from datetime import datetime, timedelta, timezone
import hashlib
import io
import os
from pathlib import Path
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.request import urlopen
import zipfile

import pyarrow as pa
import pyarrow.parquet as pq

from .engine import validate_and_normalize
from .futures_universe import load_snapshot, select_target
from .parquet_source import SYMBOL, Source, batches

UTC = timezone.utc
MINUTE = 60_000
DAY = 86_400_000
FIELDS = ("open_time", "open", "high", "low", "close", "volume", "close_time",
          "quote_volume", "trades", "taker_buy_base_volume", "taker_buy_quote_volume")
SCHEMA = pa.schema([(k, pa.int64() if k in ("open_time", "close_time", "trades") else pa.float64()) for k in FIELDS])
BASE = "https://data.binance.vision/data/futures/um"
DEFAULT_ROOT = Path(__file__).resolve().parents[1] / "data" / "futures"


def ms(d):
    return int(d.timestamp() * 1000)


def date(s):
    return datetime.strptime(s, "%Y-%m-%d").replace(tzinfo=UTC)


def month_start(d):
    return d.replace(day=1, hour=0, minute=0, second=0, microsecond=0)


def next_month(d):
    return month_start(d + timedelta(days=32))


def fetch(url):
    for i in range(4):
        try:
            with urlopen(url, timeout=90) as r:
                return r.read()
        except HTTPError as e:
            if e.code == 404:
                return None
            if e.code not in (429, 500, 502, 503, 504) or i == 3:
                raise
        except (URLError, TimeoutError):
            if i == 3:
                raise
        time.sleep(2**i)


def archive(symbol, period, stamp):
    filename = f"{symbol}-1m-{stamp}.zip"
    url = f"{BASE}/{period}/klines/{symbol}/1m/{filename}"
    raw = fetch(url)
    if raw is None:
        return []
    checksum = fetch(url+".CHECKSUM")
    if not checksum or hashlib.sha256(raw).hexdigest() != checksum.decode().split()[0].lower():
        raise ValueError(f"Missing or invalid checksum: {filename}")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        with z.open(filename[:-4]+".csv") as f:
            rows = []
            for values in csv.reader(io.TextIOWrapper(f, encoding="utf-8-sig")):
                if not values or values[0] == "open_time":
                    continue
                if len(values) < len(FIELDS):
                    raise ValueError(f"Malformed archive: {filename}")
                row = {k: int(v) if k in ("open_time", "close_time", "trades") else float(v)
                       for k, v in zip(FIELDS, values)}
                if row["close_time"] != row["open_time"]+MINUTE-1:
                    raise ValueError(f"Invalid 1m duration: {filename}")
                rows.append(row)
    validate_and_normalize([dict(r, ts=r["open_time"]) for r in rows], MINUTE, minimum=0)
    return rows


def load_existing(path, symbol, lo, hi):
    if not path.exists():
        return None, set(), None
    stat = path.stat()
    schema = pq.read_schema(path)
    rows, _ = next(batches(Source(symbol, MINUTE, (path,))))
    stamps = {r["ts"] for r in rows}
    if any(t < lo or t >= hi for t in stamps):
        raise ValueError(f"{path}: dates outside its monthly partition")
    return schema, stamps, (stat.st_size, stat.st_mtime_ns)


def update_month(root, symbol, month, start, end, *, get_archive=archive):
    """Skip complete partitions; partial files use only days with missing minutes."""
    path = root / symbol / "1m" / f"{month:%Y-%m}.parquet"
    lo, hi = ms(month), ms(next_month(month))
    a, b = max(lo, ms(start)), min(hi, ms(end))
    schema, present, identity = load_existing(path, symbol, lo, hi)
    wanted = set(range(a, b, MINUTE)) - present
    if not wanted:
        return {"status": "cached", "added": 0, "missing": 0}
    if schema is not None and not set(schema.names).issubset(FIELDS):
        raise ValueError(f"{path}: unsupported extra columns; will not rewrite")
    additions = {}
    def add(rows):
        for row in rows:
            ts = row["open_time"]
            if ts not in wanted:
                continue
            if ts in additions and additions[ts] != row:
                raise ValueError("Conflicting downloaded observations")
            additions[ts] = row
        wanted.difference_update(additions)
    # A partial existing file is never fetched again as a whole monthly archive.
    if not present and hi <= ms(datetime.now(UTC)):
        add(get_archive(symbol, "monthly", f"{month:%Y-%m}"))
    for day in sorted({t//DAY*DAY for t in wanted}):
        add(get_archive(symbol, "daily", datetime.fromtimestamp(day/1000, UTC).strftime("%Y-%m-%d")))
    if additions:
        path.parent.mkdir(parents=True, exist_ok=True)
        schema = schema or SCHEMA
        incoming = pa.Table.from_pylist([additions[t] for t in sorted(additions)], schema=schema)
        old = pq.read_table(path) if identity else None
        table = pa.concat_tables([old, incoming]).sort_by("open_time") if old is not None else incoming
        with tempfile.NamedTemporaryFile(dir=path.parent, suffix=".tmp", delete=False) as f:
            temp = Path(f.name)
        try:
            pq.write_table(table, temp, compression="zstd")
            # Validate before replacing; do not silently overwrite other processes' work.
            next(batches(Source(symbol, MINUTE, (temp,))))
            stat = path.stat() if path.exists() else None
            if (None if stat is None else (stat.st_size, stat.st_mtime_ns)) != identity:
                raise RuntimeError(f"{path} changed during download; retry")
            os.replace(temp, path)
        finally:
            temp.unlink(missing_ok=True)
    return {"status": "partial" if wanted else "complete", "added": len(additions), "missing": len(wanted)}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("command", choices=["plan", "download"])
    p.add_argument("--root", type=Path, default=Path(os.environ.get("CRL_FUTURES_DIR", DEFAULT_ROOT)),
                   help="Futures folder itself, containing <PAIR>/1m")
    p.add_argument("--start", default="2023-01-01")
    p.add_argument("--end", default="2026-12-01", help="UTC end date exclusive; closed archive days only")
    p.add_argument("--top", type=int, default=50)
    p.add_argument("--min-cap", type=int, default=100_000_000)
    p.add_argument("--symbols", nargs="+", help="Override snapshot selection with exact USDT pairs")
    p.add_argument("--missing-only", action="store_true", help="Only pairs without any local 1m Parquet")
    args = p.parse_args()
    start, end = date(args.start), min(date(args.end), datetime.now(UTC).replace(hour=0,minute=0,second=0,microsecond=0))
    if not start < end or not 1 <= args.top <= 250:
        p.error("Invalid date range or top count")
    snap = load_snapshot()
    targets = select_target(snap, args.top, args.min_cap)
    if args.symbols:
        contracts = {r["symbol"]: r for r in snap[2]}
        targets = [{"pair": s, "onboard_ms": contracts.get(s,{}).get("onboardDate") or 0} for s in dict.fromkeys(args.symbols)]
    missing = []
    selected = []
    for t in targets:
        symbol = t["pair"]
        if not SYMBOL.fullmatch(symbol):
            p.error(f"Invalid USDT symbol: {symbol}")
        files = list((args.root/symbol/"1m").glob("*.parquet"))
        print(f"{symbol}: {len(files)} local files" if files else f"{symbol}: MISSING", flush=True)
        if not files:
            missing.append(symbol)
        if not args.missing_only or not files:
            selected.append(t)
    print(f"Missing pairs ({len(missing)}): {' '.join(missing) or 'none'}")
    print(f"Snapshot: {snap[3]}; selected {len(selected)} pairs, range {start.date()} to {end.date()} exclusive")
    if args.command == "plan":
        print("Plan only; no download. File count is not a coverage check.")
        return
    failures = []
    for i,t in enumerate(selected,1):
        symbol = t["pair"]
        # Avoid retrieval attempts before the snapshot's known contract onboarding.
        listing = datetime.fromtimestamp((t.get("onboard_ms") or 0)/1000, UTC)
        a = max(start, datetime.fromtimestamp(((ms(listing)+MINUTE-1)//MINUTE*MINUTE)/1000, UTC))
        month = month_start(a)
        try:
            while month < end:
                if a < end:
                    result = update_month(args.root, symbol, month, a, end)
                    print(f"[{i}/{len(selected)}] {symbol} {month:%Y-%m} {result}", flush=True)
                    if result["missing"]:
                        failures.append((symbol, f"{month:%Y-%m}: {result['missing']} missing minutes"))
                month = next_month(month)
        except (ValueError, OSError, RuntimeError, zipfile.BadZipFile) as e:
            print(f"{symbol} FAILED: {e}", flush=True)
            failures.append((symbol, str(e)))
    print("Remaining incomplete:", failures or "none")
    if failures:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
