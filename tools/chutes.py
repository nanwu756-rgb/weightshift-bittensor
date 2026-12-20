"""SN64 Chutes score-to-row adapter. Read only. See docs/chutes.md."""
import argparse
import json
from math import isclose
from pathlib import Path

if __package__:
    from .bridge import U16, _integer, _number, _uid_map, candidate
else:
    from bridge import U16, _integer, _number, _uid_map, candidate

BASELINE = Path(__file__).resolve().parents[1] / "fixtures/finney-64-9756403.json"
SCORES = "https://api.chutes.ai/miner/scores"


def submission(scores):
    """Independent implementation of the archived Chutes pre-submission conversion."""
    pairs = sorted(_uid_map(scores).items())
    if len(pairs) > 4096:
        raise ValueError("too many scores")
    pairs = [(uid, _number(score, "score", 1)) for uid, score in pairs]
    total = sum(v for _, v in pairs)
    if not isclose(total, 1.0, abs_tol=1e-9):
        raise ValueError("expected a complete normalized score distribution")
    # Positive entries below 1/65535 vanish. Never restore them via SDK scaling.
    integers = {u: int(v / total * U16) for u, v in pairs}
    return {u: w for u, w in integers.items() if w}


def stored_row(wire):
    """Yuma max-upscale for integer inputs, with the I32F32 operation order."""
    values = {u: _integer(value, "weight") for u, value in _uid_map(wire).items()}
    peak = max(values.values(), default=0)
    if not peak:
        raise ValueError("cannot fill a row with no positive weights")
    # For a large peak, the pallet divides before multiplying to avoid overflow.
    unit = 1 << 32
    scale = U16 * unit // peak
    result = {}
    for u, w in values.items():
        fixed = w * scale if peak > 32768 else w * U16 * unit // peak
        if w:
            result[u] = (fixed + unit // 2) // unit
    return result


def proposal(snapshot, validator, scores):
    """Build a row of expected storage values. This function has no submit path."""
    if snapshot["netuid"] != 64 or snapshot.get("metadata", {}).get("epochConsensus") != "Yuma":
        raise ValueError("expected an SN64 Yuma snapshot")
    scores = _uid_map(scores)
    if scores.keys() - {m["uid"] for m in snapshot["miners"]}:
        raise ValueError("unknown score UID")
    return candidate(snapshot, validator, weights=stored_row(submission(scores)), emitted=True)


def joined_scores(payload, original, recent):
    """Match public API keys in memory, disallowing a moving or stale identity."""
    scores, raw = payload.get("final_scores"), payload.get("raw_values")
    if not isinstance(scores, dict) or not scores or not isinstance(raw, dict) or scores.keys() != raw.keys():
        raise ValueError("missing or inconsistent Chutes score columns")
    result = {}
    units = {}
    for key, value in scores.items():
        if not key or key not in original or original[key] != recent.get(key):
            raise ValueError("missing or changed registration between block reads")
        uid = _integer(original[key][0], "registered UID")
        if uid in result:
            raise ValueError("duplicate registered UID")
        result[uid] = _number(value, "score", 1)
        units[uid] = _number(raw[key]["instance_compute_units"], "compute units", 1e30)
    total = sum(units.values())
    for uid, value in result.items():
        expected = units[uid] / total if total else 1 / len(result)
        if not isclose(expected, value, rel_tol=1e-9, abs_tol=1e-12):
            raise ValueError("score disagrees with reported compute units")
    return result


def live_check(s):
    """Return aggregate comparisons only. No score payload or hotkeys are persisted."""
    from urllib.request import urlopen
    import bittensor as bt
    from bittensor.intents.weights import normalize
    if __package__:
        from .live import pin, _unique_object
    else:
        from live import pin, _unique_object

    with urlopen(SCORES, timeout=20) as response:
        size = 2 * 1024 * 1024
        payload = response.read(size + 1)
        if len(payload) > size:
            raise ValueError("Chutes response exceeds 2 MiB")
        data = json.loads(payload, object_pairs_hook=_unique_object)
        date = response.headers.get("Date")

    def registry(view):
        mg = view.subnets.metagraph(netuid=64, commitments=False)
        if mg.netuid != 64 or mg.block != view.block or mg.mechid != 0:
            raise ValueError("wrong metagraph")
        entries = {n.hotkey: (n.uid, n.block_at_registration) for n in mg.neurons}
        if len(entries) != mg.num_uids or len({u for u, _ in entries.values()}) != mg.num_uids:
            raise ValueError("incomplete or duplicate metagraph")
        return entries

    with bt.SyncClient(network="archive", fallback_endpoints=[], retry_forever=False) as client:
        latest = int(client.finalized_block) - 1
        if latest < s["block"]:
            raise ValueError("archive head too old")
        old, header = pin(client, s["block"])
        if header["hash"] != s["metadata"]["chain"]["hash"]:
            raise ValueError("wrong baseline block hash")
        current, current_header = pin(client, latest)
        scores = joined_scores(data, registry(old), registry(current))
    actual = dict(proposal(s, 252, scores)["rows"][0]["weights"])
    ids = sorted(scores)
    sdk = dict(zip(*normalize(ids, [scores[u] for u in ids])))
    a, b = sum(actual.values()), sum(sdk.values())
    diff = sum(abs(actual.get(u, 0) / a - sdk.get(u, 0) / b) for u in ids)
    return {"httpDate": date, "baselineBlock": s["block"], "registryBlock": latest,
            "registryHash": current_header["hash"], "scores": len(ids),
            "differentIntegers": sum(actual.get(u, 0) != sdk.get(u, 0) for u in ids),
            "rowTvPercent": 50 * diff}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    mode = p.add_mutually_exclusive_group()
    mode.add_argument("--validator", type=int, help="re-encode one included voter, default 252")
    mode.add_argument("--live", action="store_true", help="read current scores and return aggregate diagnostics")
    p.add_argument("--out", type=Path, help="save a new offline patch instead of printing JSON")
    args = p.parse_args()
    if args.live and args.out:
        p.error("--live emits an aggregate report, not a candidate")
    base = json.loads(BASELINE.read_text("utf-8"))
    if args.live:
        try:
            result = live_check(base)
        except Exception as exc:
            # RPC and API exceptions can contain public participant identifiers.
            p.error(f"online check unavailable ({type(exc).__name__}). See docs/chutes.md")
    else:
        voter = 252 if args.validator is None else args.validator
        row = next((v for v in base["validators"] if v["uid"] == voter), None)
        if row is None:
            p.error("validator is absent from this snapshot")
        result = proposal(base, voter, dict(row["weights"]))
    data = json.dumps(result, separators=(",", ":"), allow_nan=False)
    if args.out:
        try:
            with args.out.open("x", encoding="utf-8") as stream:
                print(data, file=stream)
        except OSError as exc:
            p.error(str(exc))
    else:
        print(data)


if __name__ == "__main__":
    main()
