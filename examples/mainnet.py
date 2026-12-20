"""Re-read the SN51 example, check SDK emissions, then test both proposed rows."""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from examples.scorer import make_patch, score
from tools.bridge import candidate
from tools.live import capture, verify_capture


def main():
    import bittensor as bt
    from bittensor.intents.weights import normalize

    saved = json.loads((ROOT / "fixtures/finney-51-9756416.json").read_text("utf-8"))
    with bt.SyncClient(network="archive", fallback_endpoints=[], retry_forever=False) as client:
        snapshot = capture(client, 51, 9756416, True, "archive")
        verify_capture(saved, snapshot)
        graph = client.at(snapshot["block"]).subnets.metagraph(netuid=51, commitments=False)
        if graph.block != snapshot["block"] or graph.netuid != 51 or graph.mechid != 0:
            raise ValueError("weight limits were retrieved from a different state")
        cap = int(graph.raw["max_weights_limit"])
        minimum = int(graph.raw["min_allowed_weights"])
    print(f"Verified SN51 #{graph.block} · cap {cap} · minimum {minimum}")
    if (cap, minimum) != (65535, 1):
        raise ValueError("unexpected historical limits")
    voter = next(v for v in snapshot["validators"] if v["uid"] == 3)
    with tempfile.TemporaryDirectory(prefix="weightshift-") as tmp:
        baseline, patch = (Path(tmp) / f"{name}.json" for name in ("snapshot", "candidate"))
        baseline.write_text(json.dumps(snapshot), "utf-8")
        for k, expected in [(30, "BLOCK"), (31, "PASS")]:
            scores = score(voter, k)
            row = candidate(snapshot, 3, weights=scores, max_weights_limit=cap, min_allowed_weights=minimum)
            ids = sorted(scores)
            uids, weights = normalize(ids, [scores[i] for i in ids])
            emitted = candidate(snapshot, 3, uids, weights, emitted=True, min_allowed_weights=minimum)
            if row != emitted or row != make_patch(snapshot, k, 3):
                raise ValueError(f"SDK emission differs at K={k}")
            patch.write_text(json.dumps(row), "utf-8")
            result = subprocess.run(["node", str(ROOT / "cli.mjs"), "check", str(baseline),
                                     "--candidate", str(patch), "--format", "json"],
                                    capture_output=True, encoding="utf-8", timeout=30)
            if result.returncode not in (0, 1):
                raise ValueError(result.stderr[:300])
            report = json.loads(result.stdout)
            last = report["points"][-1]
            if (report["status"] != expected or result.returncode != int(k == 30)
                    or last["violations"] != (["lost"] if k == 30 else [])):
                raise ValueError(f"unexpected gate verdict at K={k}")
            print(f"K={k} · SDK row matches · {expected} · moved {report['peak']:.6f}% · lost {last['lost']}")
    print("Both expected outcomes reproduced. No weights submitted.")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"Mainnet verification failed · {type(exc).__name__} · {str(exc)[:400]}", file=sys.stderr)
        sys.exit(2)
