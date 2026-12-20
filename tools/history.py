"""Check the two observed SN51 states used in the historical release review."""
import argparse
import json
import sys
from pathlib import Path

if __package__:
    from .live import capture, verify_capture, _capture_evidence
else:
    from live import capture, verify_capture, _capture_evidence

ROOT = Path(__file__).resolve().parents[1]
FILES = ("history-51-9748856.json", "finney-51-9749216.json")


def stable_roster(first, second):
    """Compare identity in memory only. Never export participant keys."""
    def index(graph):
        nodes = {n.uid: (n.hotkey, n.block_at_registration) for n in graph.neurons}
        if (graph.netuid != 51 or graph.mechid != 0 or len(nodes) != graph.num_uids
                or len(nodes) != len(graph.neurons) or not all(h for h, _ in nodes.values())):
            raise ValueError("incomplete or incompatible metagraph")
        return nodes
    old = index(first)
    if old != index(second):
        raise ValueError("registration changed between epochs. UID-only comparison refused")
    return len(old)


def patch(a, b, only=None, without=None):
    for snapshot in (a, b):
        _capture_evidence(snapshot)
        if not snapshot["metadata"]["commitReveal"]:
            raise ValueError("expected the two recorded commit-reveal settlements")
    if (a["netuid"], b["netuid"], a["block"], b["block"]) != (51, 51, 9748856, 9749216):
        raise ValueError("unexpected historical pair")
    if (a["mechid"] != 0 or b["mechid"] != 0 or b["metadata"]["previousStep"] != a["block"]
            or a["kappa"] != b["kappa"] or a["metadata"]["chain"]["genesis"] != b["metadata"]["chain"]["genesis"]
            or a["metadata"]["chain"]["specVersion"] != b["metadata"]["chain"]["specVersion"]
            or any(s["metadata"]["kind"] != "settlement" for s in (a,b))):
        raise ValueError("incompatible epochs")
    if ([m["uid"] for m in a["miners"]] != [m["uid"] for m in b["miners"]]
            or [m["incentive"] for m in a["miners"]] != b["metadata"]["previousIncentives"]):
        raise ValueError("prior stored incentives or target positions do not match")
    old = {v["uid"]: v for v in a["validators"]}
    if {v["uid"] for v in b["validators"]} != old.keys():
        raise ValueError("voter set changed")
    rows = []
    for v in b["validators"]:
        uid = v["uid"]
        if old[uid].get("owner") != v.get("owner"):
            raise ValueError("owner changed")
        if old[uid]["weights"] != v["weights"]:
            rows.append({"uid": uid, "weights": v["weights"]})
    for requested in (only, without):
        if requested is not None and requested not in {r["uid"] for r in rows}:
            raise ValueError("select a changed row")
    rows = [r for r in rows if (only is None or only == r["uid"]) and without != r["uid"]]
    if not rows:
        raise ValueError("no differences")
    return {"version": 1, "netuid": 51, "block": a["block"], "rows": rows,
            "history": {"weightsFrom": b["metadata"]["weightsBlock"], "stakeFrom": a["metadata"]["inputBlock"]}}


def verify(a, b):
    import bittensor as bt
    with bt.SyncClient(network="archive", fallback_endpoints=[], retry_forever=False) as client:
        for s in (a, b):
            verify_capture(s, capture(client, 51, s["block"], True, "archive"))
        first, second = [client.at(s["block"]).subnets.metagraph(netuid=51, commitments=False) for s in (a,b)]
        if first.block != a["block"] or second.block != b["block"]:
            raise ValueError("wrong roster blocks")
        count = stable_roster(first, second)
        if count != len(a["miners"]):
            raise ValueError("missing targets")
        print(f"Verified both settlements and {count} unchanged UID registrations", file=sys.stderr)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    choose = p.add_mutually_exclusive_group()
    choose.add_argument("--only", type=int, metavar="UID")
    choose.add_argument("--without", type=int, metavar="UID")
    p.add_argument("--verify", action="store_true", help="re-read both settlements and check registration identities")
    p.add_argument("--out", type=Path, help="create a new candidate file instead of writing JSON to stdout")
    args = p.parse_args()
    a, b = [json.loads((ROOT/"fixtures"/f).read_text("utf-8")) for f in FILES]
    data = patch(a, b, args.only, args.without)
    if args.out and args.out.exists():
        raise ValueError("output already exists")
    if args.verify:
        verify(a,b)
    payload = json.dumps(data, separators=(",", ":"), allow_nan=False)
    if args.out:
        with args.out.open("x", encoding="utf-8") as out:
            print(payload, file=out)
    else:
        print(payload)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"History check failed · {str(error)[:300]}", file=sys.stderr)
        sys.exit(2)
