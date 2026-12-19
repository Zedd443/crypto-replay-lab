"""Shared offline, dated market-cap universe for the downloader and optimizer."""
import json
from pathlib import Path


def load_snapshot():
    return json.loads(Path(__file__).with_name("market_snapshot.json").read_text(encoding="utf-8"))


def select_target(snapshot, top=50, min_cap=100_000_000, overrides=None):
    coins, stable, contracts, _ = snapshot
    overrides = overrides or {}
    stable = {x["id"] for x in stable}
    pairs = {r["symbol"]: r for r in contracts if r["quoteAsset"] == "USDT"
             and r["contractType"] == "PERPETUAL" and r["status"] == "TRADING"}
    bases = {r["baseAsset"]: r["symbol"] for r in pairs.values()}
    out, seen = [], set()
    for c in sorted(coins, key=lambda r: -(r.get("market_cap") or 0)):
        if (c.get("market_cap") or 0) <= min_cap:
            break
        if c["id"] in stable:
            continue
        sym = c["symbol"].upper()
        pair = overrides.get(c["id"]) or next((bases[b] for b in (sym, "1000"+sym, "1000000"+sym) if b in bases), None)
        if not pair or pair not in pairs or pair in seen:
            continue
        seen.add(pair)
        out.append(dict(rank=c.get("market_cap_rank"), coin_id=c["id"], name=c["name"], ticker=sym,
                        pair=pair, market_cap_usd=c["market_cap"], updated_utc=c.get("last_updated"),
                        onboard_ms=pairs[pair].get("onboardDate") or 0,
                        mapping="override" if c["id"] in overrides else "ticker match"))
        if len(out) == top:
            break
    if not out:
        raise ValueError("No eligible coins in snapshot")
    return out
