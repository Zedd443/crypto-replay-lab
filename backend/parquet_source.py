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
