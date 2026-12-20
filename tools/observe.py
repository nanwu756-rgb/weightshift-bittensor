"""Read a single finalized Finney weight row and mechanism-scoped evidence."""
import argparse
import json
import sys
from pathlib import Path

if __package__:
    from .live import GENESIS, _unique_object, as_hash, digest, pin
else:
    from live import GENESIS, _unique_object, as_hash, digest, pin

STRIDE = 4096
U16 = 65535
MAX_BLOCK = 2**53 - 1
SCHEMA = "weightshift/observation/1"


def _int(name, value, maximum=MAX_BLOCK, minimum=0):
    if type(value) is not int or not minimum <= value <= maximum:
        raise ValueError(f"invalid {name}, expected {minimum}..{maximum}")
    return value


def address(netuid, mechid, uid):
    _int("netuid", netuid, STRIDE - 1, 1)
    _int("mechid", mechid, U16 // STRIDE)
    _int("validator UID", uid, U16)
    return netuid + STRIDE * mechid


def _roster(view, netuid):
    # A mechanism-0 metagraph supplies the common registration roster only.
    # Never use its last_update field for another mechanism.
    graph = view.subnets.metagraph(netuid=netuid, commitments=False)
    if (not graph or graph.netuid != netuid or graph.block != view.block
            or graph.mechid != 0 or len(graph.neurons) != graph.num_uids):
        raise ValueError("inconsistent block, subnet or registration roster")
    roster = {}
    for v in graph.neurons:
        _int("registration", v.block_at_registration, view.block)
        if not v.hotkey or _int("registered UID", v.uid, graph.num_uids - 1) in roster:
            raise ValueError("missing hotkey or duplicate registration")
        roster[v.uid] = v
    return roster, _int("activity cutoff", graph.raw["activity_cutoff"], U16)


def _row(view, netuid, mechid, uid, index, roster):
    # The typed SDK normalizes to fractions. Query storage for the exact u16s,
    # retain its pair order and independently check the typed API at this hash.
    raw = view.query(("SubtensorModule", "Weights"), [index, uid])
    if not raw:
        raise ValueError("no public weight row for this validator and mechanism")
    pairs = {}
    for target, amount in raw:
        _int("target UID", target, U16)
        if target not in roster or target in pairs:
            raise ValueError("unregistered or duplicate target UID")
        pairs[target] = _int("stored weight", amount, U16)
    total = sum(pairs.values())
    fractions = view.weights.weights(netuid=netuid, mechid=mechid)
    if not total or fractions.get(uid) != {u: x / total for u, x in pairs.items()}:
        raise ValueError("raw weights disagree with the SDK view or have no positive mass")
    return {"uids": list(pairs), "weights": list(pairs.values())}


def observe(client, netuid, mechid, uid, block=None, expected_hash=None):
    """The returned observation makes no claim about private intent or payment."""
    index = address(netuid, mechid, uid)
    head = _int("finalized head", client.finalized_block, minimum=3)
    block = _int("block with a finalized successor", head - 1 if block is None else block, head - 1, 2)
    view, header = pin(client, block)
    if (view.block != block or header["block"] != block or header["genesis"] != GENESIS
            or (expected_hash is not None and header["hash"] != as_hash(expected_hash))):
        raise ValueError("Finney block or hash mismatch")
    count = _int("mechanism count", view.subnets.mechanism_count(netuid=netuid), 16, 1)
    if mechid >= count:
        raise ValueError("mechanism is not configured on this subnet at the selected block")
    roster, cutoff = _roster(view, netuid)
    if uid not in roster:
        raise ValueError("validator UID missing from registration roster")
    v = roster[uid]
    consensus = view.query(("SubtensorModule", "SubnetEpochConsensus"), [netuid])
    cr = view.subnets.commit_reveal_enabled(netuid=netuid)
    if not isinstance(consensus, str) or not consensus or type(cr) is not bool:
        raise ValueError("unknown epoch consensus or commit-reveal state")
    age = _int("mechanism update age", view.epochs.blocks_since_last_update(
        netuid=netuid, mechid=mechid, uid=uid), block)
    last = block - age
    row = _row(view, netuid, mechid, uid, index, roster)
    # Never export addresses, ciphertext or peer data.
    queue = view.weights.timelocked_weight_commits(netuid=netuid, mechid=mechid)
    pending = sorted(_int("commit block", c["commit_block"], block)
                     for commits in queue.values() for c in commits if c["hotkey"] == v.hotkey)
    targets = sorted(row["uids"])
    return {
        "schema": SCHEMA, "network": "finney", **header, "finalizedAtRead": head,
        "netuid": netuid, "mechid": mechid, "mechanismIndex": index, "mechanismCount": count,
        "validatorUid": uid, "validatorRegistration": v.block_at_registration,
        "validatorIdentity": digest([netuid, uid, v.hotkey, v.block_at_registration]),
        "metagraphActive": v.active, "validatorPermit": v.validator_permit, "activityCutoff": cutoff,
        "epochConsensus": consensus, "commitReveal": cr, "lastUpdate": last,
        "ageBlocks": age, "pendingCommitBlocks": pending, "row": row,
        "targetIdentityDigest": digest([[u, roster[u].hotkey, roster[u].block_at_registration]
                                         for u in targets]),
        "targetsRegisteredAfterUpdate": [u for u in targets if roster[u].block_at_registration > last],
    }


def load(path):
    if path.stat().st_size > 2 * 1024 * 1024:
        raise ValueError("observation exceeds 2 MiB")
    data = json.loads(path.read_text(encoding="utf-8-sig"), object_pairs_hook=_unique_object)
    if (not isinstance(data, dict) or data.get("schema") != SCHEMA
            or data.get("network") != "finney" or data.get("genesis") != GENESIS):
        raise ValueError("expected a Finney row observation")
    address(data["netuid"], data["mechid"], data["validatorUid"])
    _int("saved block", data["block"], minimum=2)
    _int("finalized head at capture", data["finalizedAtRead"], minimum=data["block"] + 1)
    as_hash(data["hash"])
    return data


def verify(client, data):
    current = observe(client, data["netuid"], data["mechid"], data["validatorUid"],
                      data["block"], data["hash"])
    # The head advances. Every other field is deterministic, including the
    # timestamp from chain storage. Canonical JSON distinguishes booleans and ints.
    original_head = _int("finalized head at capture", data["finalizedAtRead"],
                         current["finalizedAtRead"], current["block"] + 1)
    if digest({**current, "finalizedAtRead": original_head}) != digest(data):
        raise ValueError("observation differs from the raw Finney row or its metadata")
    return current


def summary(data):
    return (f"SN{data['netuid']}/m{data['mechid']} UID {data['validatorUid']} "
            f"#{data['block']} {data['hash']} | {len(data['row']['uids'])} targets | "
            f"last update {data['ageBlocks']} blocks ago | "
            f"{len(data['pendingCommitBlocks'])} pending | no settlement claim")


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--network", choices=["archive", "finney"], default="archive")
    p.add_argument("--netuid", type=int)
    p.add_argument("--mechid", type=int, help="mechanism ID, default 0")
    p.add_argument("--uid", type=int, help="validator UID, not the target miner")
    p.add_argument("--block", type=int, help="default is finalized head minus one")
    p.add_argument("--hash", help="require an expected block hash at --block")
    p.add_argument("--out", type=Path, help="new JSON file, default stdout")
    p.add_argument("--verify", nargs="+", type=Path, metavar="FILE",
                   help="re-read the exact block and context of each observation")
    args = p.parse_args(argv)
    if args.verify:
        if any(x is not None for x in (args.netuid, args.mechid, args.uid, args.block, args.hash, args.out)):
            p.error("--verify accepts only file names and --network")
        records = [load(path) for path in args.verify]
    else:
        if args.netuid is None or args.uid is None:
            p.error("specify --netuid and --uid for a capture")
        if args.hash is not None and args.block is None:
            p.error("--hash requires --block")
        if args.out and args.out.exists():
            p.error("output already exists")
        mechid = 0 if args.mechid is None else args.mechid
        address(args.netuid, mechid, args.uid)
    import bittensor as bt
    with bt.SyncClient(network=args.network, fallback_endpoints=[], retry_forever=False) as client:
        if args.verify:
            for record in records:
                print("Verified", summary(verify(client, record)), flush=True)
            return 0
        record = observe(client, args.netuid, mechid, args.uid, args.block, args.hash)
    payload = json.dumps(record, separators=(",", ":"), allow_nan=False)
    if args.out:
        with args.out.open("x", encoding="utf-8") as stream:
            print(payload, file=stream)
        print("Observed", summary(record))
    else:
        print(payload)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"Finney observation failed: {type(exc).__name__}: {str(exc)[:300]}", file=sys.stderr)
        raise SystemExit(2)
