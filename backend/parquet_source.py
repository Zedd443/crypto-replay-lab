"""Read immutable local futures OHLCV, never index-price quotes as trade candles."""
from dataclasses import dataclass
from hashlib import sha256
from pathlib import Path
import re

import pyarrow as pa
import pyarrow.parquet as pq

from .engine import TF_MS, validate_and_normalize

SUFFIX = "_15m.parquet"
BASE_MS = TF_MS["15m"]
SYMBOL = re.compile(r"[A-Z0-9]{2,32}USDT\Z")
COLUMNS = ("open_time", "open", "high", "low", "close", "volume")


@dataclass(frozen=True)
class Source:
    symbol: str
    base_ms: int
    paths: tuple[Path, ...]


def _monthly(directory: Path, subdir: str, base: int, prefix: str, *, require_ohlcv: bool):
    for folder in sorted(directory.glob("*")):
        symbol = folder.name.upper()
        if not folder.is_dir() or not SYMBOL.fullmatch(symbol):
            continue
        nested = folder / subdir
        monthly = nested if nested.is_dir() else folder
        files = tuple(sorted(p for p in monthly.glob("*.parquet") if p.is_file()))
        if not files:
            continue
        # The research project's data/index is normally an index-price feed
        # (event_time and OHLC only), which is not tradable futures OHLCV.
        if require_ohlcv:
            try:
                if not set(COLUMNS).issubset(pq.read_schema(files[0]).names):
                    continue
            except (OSError, ValueError):
                continue
        identity = sha256()
        for path in files:
            stat = path.stat()
            identity.update(f"{path.relative_to(directory).as_posix()}:{stat.st_size}:{stat.st_mtime_ns}\n".encode())
        yield f"{prefix}:{symbol}:{identity.hexdigest()[:16]}", Source(symbol, base, files)


def discover(directory: Path, index_dir: Path | None = None, futures_dir: Path | None = None,
             resampled_dir: Path | None = None):
    sources = {f"raw:{file.name[:-len(SUFFIX)]}":
               Source(file.name[:-len(SUFFIX)], BASE_MS, (file,))
               for file in sorted(directory.glob(f"*{SUFFIX}")) if file.is_file()}
    if index_dir is not None:
        sources.update(_monthly(index_dir, "15m", BASE_MS, "index", require_ohlcv=True))
    if futures_dir is not None:
        sources.update(_monthly(futures_dir, "1m", TF_MS["1m"], "futures", require_ohlcv=True))
    if resampled_dir is not None:
        sources.update(_monthly(resampled_dir, "15m", BASE_MS, "resampled", require_ohlcv=True))
    return sources


def _milliseconds(column):
    return column.cast(pa.timestamp("ms", tz="UTC")).cast(pa.int64()).to_pylist()


def batches(source: Source):
    """Validate one month at a time to bound memory; cross-month gaps are counted."""
    previous = None
    for path in source.paths:
        schema = pq.read_schema(path)
        if not set(COLUMNS).issubset(schema.names):
            raise ValueError(f"{path.name}: futures OHLCV requires open_time and volume")
        has_close = "close_time" in schema.names
        table = pq.read_table(path, columns=[*COLUMNS, *(["close_time"] if has_close else [])])
        data = {name: table[name].to_pylist() for name in COLUMNS[1:]}
        data["ts"] = _milliseconds(table["open_time"])
        if has_close:
            closes = _milliseconds(table["close_time"])
            if any(c is None or t is None or c-t not in (source.base_ms-1, source.base_ms)
                   for t,c in zip(data["ts"],closes)):
                raise ValueError(f"{path.name}: unexpected candle duration")
        rows = [dict(zip(data, values)) for values in zip(*data.values())]
        rows, gaps = validate_and_normalize(rows, source.base_ms, minimum=1)
        if previous is not None:
            if rows[0]["ts"] <= previous:
                raise ValueError(f"{path.name}: overlapping or unsorted months")
            gaps += (rows[0]["ts"]-previous)//source.base_ms-1
        previous = rows[-1]["ts"]
        yield rows, gaps


def file_bounds(path: Path):
    """Use Parquet footer statistics rather than scanning years of rows."""
    file = pq.ParquetFile(path)
    if not file.metadata.num_rows:
        return None
    column = file.schema.names.index("open_time")
    stats = [file.metadata.row_group(i).column(column).statistics
             for i in range(file.metadata.num_row_groups)]
    def ms(value):
        return pa.scalar(value).cast(pa.timestamp("ms", tz="UTC")).cast(pa.int64()).as_py()
    if stats and all(s is not None and s.has_min_max for s in stats):
        return min(ms(s.min) for s in stats), max(ms(s.max) for s in stats)
    times = _milliseconds(file.read(columns=["open_time"])["open_time"])
    return min(times), max(times)


def partitions(source: Source):
    return [(path, bounds) for path in source.paths if (bounds := file_bounds(path)) is not None]


def research_bars(source: Source, parts, tf: str, start: int, end: int):
    """Read only overlapping partitions and build complete UTC buckets.

    No SQLite writes, no replay changes and no forward filling of gaps.
    """
    from .engine import bucket_start
    span = TF_MS[tf]
    base = source.base_ms
    result = []
    current = None
    count = 0
    first = last = previous = None

    def finish():
        if (current is not None and count == span//base
                and first == current["time"] and last == first+span-base):
            result.append(current)

    for path, (lo, hi) in parts:
        if hi < start or lo > end-base:
            continue
        for rows, _ in batches(Source(source.symbol, base, (path,))):
            for row in rows:
                ts = row["ts"]
                if not start <= ts <= end-base:
                    continue
                if previous is not None and ts <= previous:
                    raise ValueError(f"{path.name}: overlapping or unsorted months")
                previous = ts
                key = bucket_start(ts, tf)
                if current is None or current["time"] != key:
                    finish()
                    current = {"time": key, "open": row["open"], "high": row["high"],
                               "low": row["low"], "close": row["close"], "volume": row["volume"],
                               "complete": True}
                    first, count = ts, 1
                else:
                    current["high"] = max(current["high"], row["high"])
                    current["low"] = min(current["low"], row["low"])
                    current["close"] = row["close"]
                    current["volume"] += row["volume"]
                    count += 1
                last = ts
    finish()
    return result
