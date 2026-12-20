"""Check the offline JS vectors against SDK 11.3.15 without opening a network."""
import json
import subprocess
from importlib.metadata import version
from pathlib import Path

from bittensor.intents.weights import normalize

if __package__:
    from .bridge import candidate
else:
    from bridge import candidate

ROOT = Path(__file__).resolve().parents[1]


def check():
    if version("bittensor") != "11.3.15":
        raise RuntimeError("Use the SDK pinned in requirements-live.txt")
    vectors = json.loads(subprocess.check_output(
        ["node", "tools/regression.mjs", "--vectors"], cwd=ROOT, timeout=60))
    actual = {(sn, block, voter): (control, filtered)
              for sn, block, voter, control, filtered in vectors}
    if len(vectors) != 134 or len(actual) != 134:
        raise ValueError("expected 134 distinct validator/settlement keys")

    rejected = 0
    for path in sorted((ROOT / "fixtures").glob("finney-*-*.json")):
        snap = json.loads(path.read_text(encoding="utf-8"))
        for voter in snap["validators"]:
            key = (snap["netuid"], snap["block"], voter["uid"])
            ids = [item[0] for item in voter["weights"]]
            scores = [item[1] for item in voter["weights"]]
            normal_ids, normal = normalize(ids, scores)
            scores[(len(scores)-1)//2] = max(scores)*1e-6
            kept, reduced = normalize(ids, scores)
            expected = ({"uids": normal_ids, "weights": normal},
                        {"uids": kept, "weights": reduced})
            if actual.pop(key) != expected:
                raise ValueError(f"SDK conversion differed at {key}")
            try:
                candidate(snap, voter["uid"], ids, reduced, emitted=True)
            except ValueError as exc:
                if "equal length" not in str(exc):
                    raise
                rejected += 1
            else:
                raise ValueError(f"legacy bridge accepted unequal arrays at {key}")

    if actual or rejected != 134:
        raise ValueError("SDK check did not cover every row")
    print(f"SDK 11.3.15 matched {2*len(vectors)} vectors. "
          f"The legacy bridge rejected all {rejected} length mismatches.")


if __name__ == "__main__":
    check()
