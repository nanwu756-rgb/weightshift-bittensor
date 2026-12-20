"""Public, read-only block-pinned Finney checks with the official Bittensor SDK."""
import argparse
import dataclasses
import hashlib
import json
import platform
import sys
from datetime import datetime, timezone
from importlib.metadata import version
from pathlib import Path

if __package__:
    from .bridge import candidate, snapshot_from_metagraph
    from .settlement import settled_snapshot
else:
    from bridge import candidate, snapshot_from_metagraph
    from settlement import settled_snapshot

GENESIS = "0x2f0555cc76fc2840a25a6ea3b9637146806f1f44b090c175ffde2a7e5ab36c03"


def digest(data):
    raw = json.dumps(data, sort_keys=True, allow_nan=False, separators=(",", ":")).encode()
    return hashlib.sha256(raw).hexdigest()


def as_hash(raw):
    if not isinstance(raw, (str, bytes, bytearray, list, tuple)):
        raise ValueError("missing block hash")
    value = raw if isinstance(raw, str) else bytes(raw).hex()
    value = value.lower().removeprefix("0x")
    if len(value) != 64 or any(c not in "0123456789abcdef" for c in value) or int(value, 16) == 0:
        raise ValueError("missing or invalid block hash")
    return "0x" + value


def pin(client, block):
    # A finalized successor stores its parent's hash, including on archive nodes.
    if block < 1:
        raise ValueError("block must have a predecessor")
    snap = client.at(block)
    genesis = as_hash(snap.query(("System", "BlockHash"), [0]))
    if genesis != GENESIS:
        raise ValueError("the endpoint is not Finney")
    block_hash = as_hash(client.at(block + 1).query(("System", "BlockHash"), [block]))
    parent = as_hash(snap.query(("System", "BlockHash"), [block - 1]))
    return snap, dict(block=block, hash=block_hash, parent=parent, genesis=genesis,
                      specVersion=int(snap.spec_version), timestamp=snap.timestamp().astimezone(timezone.utc).isoformat())


def read_state(view, netuid):
    graph = view.subnets.metagraph(netuid=netuid, commitments=False)
    if graph is None or graph.block != view.block or graph.netuid != netuid or graph.mechid != 0:
        raise ValueError("inconsistent metagraph block, subnet or mechanism")
    if len(graph.neurons) != graph.num_uids:
        raise ValueError("incomplete metagraph")
    rows = view.weights.weights(netuid=netuid, mechid=0)
    if not rows:
        raise ValueError("no public weight matrix was returned")
    return graph, rows


def parity(snapshot, normalize, clip):
    """Exercise the real SDK on revealed rows, including clipping and ties."""
    rows = checks = constrained = 0
    for v in snapshot["validators"]:
        if not v["weights"]:
            continue
        ids, scores = map(list, zip(*v["weights"]))
        rows += 1
        for limit in ([65535, 32768] if len(ids) >= 3 else [65535]):
            if limit < 65535:
                # Force an outlier so at least one named SDK clipping path is exercised.
                values = [max(scores) * (len(scores) + 1), *scores[1:]]
                submitted = clip(values, limit / 65535)
                constrained += 1
            else:
                submitted = values = scores
            uids, values16 = normalize(ids, submitted)
            expected = candidate(snapshot, v["uid"], uids, values16, emitted=True)
            actual = candidate(snapshot, v["uid"], ids, values, max_weights_limit=limit)
            if actual != expected:
                raise ValueError(f"SDK quantization mismatch for UID {v['uid']}")
            checks += 1
    if not rows:
        raise ValueError("no positive rows to test")
    return dict(voters=rows, comparisons=checks, constrained=constrained, mismatches=0)


def capture(client, netuid, height, settled, network):
    from bittensor.intents.weights import normalize, clip_to_max_weight
    finalized = int(client.finalized_block)
    block = height if height is not None else finalized - 1
    if block >= finalized or block < 2:
        raise ValueError("choose a positive historical block with a finalized successor")
    if settled and height is None:
        block = int(client.at(block).query(("SubtensorModule", "LastMechansimStepBlock"), [netuid]))
    print(f"SN{netuid} · finalized {finalized} · reading {block}", file=sys.stderr, flush=True)
    view, header = pin(client, block)
    mg, weights = read_state(view, netuid)
    source = {"network": "finney", "preset": network, "sdk": version("bittensor"),
              "core": version("bittensor-core"), "python": platform.python_version(),
              "finalizedAtRead": finalized, **header}
    if settled:
        last_yuma = int(view.query(("SubtensorModule", "LastYumaStepBlock"), [netuid]))
        if last_yuma != block:
            raise ValueError(f"expected a Yuma settlement at {block}, observed {last_yuma}")
        previous = client.at(block - 1)
        pre, prior_weights = read_state(previous, netuid)
        threshold = int(previous.query(("SubtensorModule", "StakeThreshold")))
        pre = dataclasses.replace(pre, raw={**pre.raw, "epoch_consensus": "Yuma", "stake_threshold": threshold})
        if int(previous.spec_version) != header["specVersion"]:
            raise ValueError("runtime upgrade across the settlement")
        snapshot = settled_snapshot(pre, mg, prior_weights, weights)
        source["lastYumaStep"] = last_yuma
    else:
        threshold = int(view.query(("SubtensorModule", "StakeThreshold")))
        raw_kappa = int(mg.raw["kappa"])
        snapshot = snapshot_from_metagraph(mg, weights, kappa=raw_kappa / 65535, min_stake=threshold / 1e9)
        snapshot["metadata"] = {"kind": "observation", "stakeThresholdRao": threshold,
                                "rawKappa": raw_kappa, "previousStep": mg.last_step}
    source["sdkParity"] = parity(snapshot, normalize, clip_to_max_weight)
    # No participant keys, IP addresses or raw wallet material leave memory.
    source["matrixDigest"] = digest([snapshot["netuid"], block, snapshot["kappa"], snapshot["miners"], snapshot["validators"]])
    snapshot["metadata"]["chain"] = source
    return snapshot


def _unique_object(pairs):
    # Reject ambiguous documents before choosing which height to query.
    value = {}
    for key, item in pairs:
        if key in value:
            raise ValueError("duplicate JSON key in saved settlement")
        value[key] = item
    return value


def _capture_evidence(record):
    """Validate the settlement boundary and retain every reproducible field."""
    try:
        meta = record["metadata"]
        chain = meta["chain"]
        block = record["block"]
        if (type(block) is not int or not 2 <= block < 2**53
                or type(record["netuid"]) is not int or not 1 <= record["netuid"] <= 65535
                or record["version"] != 1 or record["mechid"] != 0
                or meta["kind"] != "settlement" or meta["epochConsensus"] != "Yuma"):
            raise ValueError("expected a v1 Yuma mechanism 0 settlement")
        if (chain["network"] != "finney" or chain["genesis"] != GENESIS
                or chain["block"] != block or chain["lastYumaStep"] != block
                or meta["settlementBlock"] != block or meta["inputBlock"] != block - 1
                or meta["blocksSinceEpoch"] != 0 or not 0 <= meta["previousStep"] < block):
            raise ValueError("inconsistent Finney settlement boundary")
        if (type(meta["commitReveal"]) is not bool
                or meta["weightsBlock"] != (block if meta["commitReveal"] else block - 1)
                or type(meta["rawKappa"]) is not int or not 1 <= meta["rawKappa"] <= 65535
                or record["kappa"] != meta["rawKappa"] / 65535):
            raise ValueError("inconsistent vote boundary or kappa")
        if (not isinstance(meta["warnings"], list) or not meta["warnings"]
                or chain["sdkParity"]["mismatches"] != 0):
            raise ValueError("missing settlement warnings or failed SDK checks")
        # The local clock, interpreter, selected endpoint and finalized head can
        # change on every read. Validate their shape but never compare them.
        stamp = record["capturedAt"]
        when = datetime.fromisoformat(stamp[:-1] + "+00:00" if stamp.endswith("Z") else stamp)
        if (when.tzinfo is None or chain["preset"] not in ("archive", "finney")
                or not isinstance(chain["python"], str) or not chain["python"]
                or type(chain["finalizedAtRead"]) is not int or chain["finalizedAtRead"] <= block):
            raise ValueError("invalid capture context or missing finalized successor")
        values = [record["netuid"], block, record["kappa"], record["miners"], record["validators"]]
        if chain["matrixDigest"] != digest(values):
            raise ValueError("invalid settlement matrix digest")
        stable = {k: v for k, v in record.items() if k != "capturedAt"}
        header = {k: v for k, v in chain.items() if k not in ("preset", "python", "finalizedAtRead")}
        stable["metadata"] = {**meta, "chain": header}
        # JSON distinguishes boolean, integer and floating values that Python
        # container equality can otherwise conflate. Ignore object key order.
        return json.dumps(stable, sort_keys=True, allow_nan=False, separators=(",", ":"))
    except (KeyError, TypeError, AttributeError) as exc:
        raise ValueError("missing or malformed settlement fields") from exc


def verify_capture(saved, record):
    """Compare a saved settlement to a fresh trusted read of the same height."""
    if _capture_evidence(saved) != _capture_evidence(record):
        raise ValueError("re-read differs from the saved settlement, metadata or SDK checks")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("netuid", type=int)
    parser.add_argument("--network", choices=["finney", "archive"], default="archive")
    parser.add_argument("--block", type=int, help="settlement E or an exact observation block")
    parser.add_argument("--observe", action="store_true", help="read one block without pairing a settlement")
    parser.add_argument("--out", type=Path, help="write a new snapshot, default stdout")
    parser.add_argument("--verify", type=Path, help="re-read a saved settlement and require identical headers and inputs")
    args = parser.parse_args()
    if not 1 <= args.netuid <= 65535:
        parser.error("use a non-root netuid")
    if args.out and args.out.exists():
        parser.error("output already exists")
    try:
        if args.verify:
            if args.observe or args.block is not None or args.out:
                parser.error("--verify reads the saved block and cannot be combined with --block, --observe or --out")
            if args.verify.stat().st_size > 6*1024*1024:
                raise ValueError("input exceeds 6 MiB")
            saved = json.loads(args.verify.read_text(encoding="utf-8-sig"), object_pairs_hook=_unique_object)
            _capture_evidence(saved)
            if saved["netuid"] != args.netuid:
                raise ValueError("expected a settlement for the same subnet")
            args.block = saved["block"]
        import bittensor as bt
        with bt.SyncClient(network=args.network, fallback_endpoints=[], retry_forever=False) as client:
            record = capture(client, args.netuid, args.block, not args.observe, args.network)
        if args.verify:
            verify_capture(saved, record)
            print(f"Verified SN{args.netuid} #{args.block} · hashes, matrix, settlement, SDK checks")
            return 0
        payload = json.dumps(record, ensure_ascii=True, allow_nan=False, separators=(",", ":"))
        if args.out:
            with args.out.open("x", encoding="utf-8") as output:
                output.write(payload + "\n")
            info = record["metadata"]["chain"]
            print(f"SN{record['netuid']} #{record['block']} · {len(record['validators'])} voters · "
                  f"{len(record['miners'])} UIDs · {info['sdkParity']['comparisons']} SDK comparisons · "
                  f"{info['hash']}")
        else:
            print(payload)
    except Exception as exc:
        print(f"Capture failed · {type(exc).__name__} · {str(exc)[:420]}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
