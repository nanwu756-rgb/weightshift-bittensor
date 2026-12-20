"""Simulate a top-k scoring release against a local Weightshift snapshot."""

import argparse
import json
from pathlib import Path
import sys

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from tools.bridge import candidate


def score(row, top_k):
    """Keep ties at the cutoff so UID order never breaks equal scores."""
    ranked = sorted(row["weights"], key=lambda pair: pair[1], reverse=True)
    cutoff = ranked[min(len(ranked), top_k) - 1][1]
    return {uid: value for uid, value in ranked if value >= cutoff}


def make_patch(snapshot, top_k=3, validator=None):
    if top_k < 1:
        raise ValueError("--top-k must be positive")
    patches = []
    for row in snapshot["validators"]:
        if not row["weights"] or (validator is not None and row["uid"] != validator):
            continue
        # Replace score() with your model's {target_uid: relative_score}.
        patches.append(candidate(snapshot, row["uid"], weights=score(row, top_k)))
    if not patches:
        raise ValueError("no matching validator with a nonempty baseline row")
    return {**patches[0], "rows": [patch["rows"][0] for patch in patches]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path)
    parser.add_argument("--top-k", type=int, default=3, help="keep the top K scores and ties")
    parser.add_argument("--validator", type=int, help="replace only this validator UID")
    parser.add_argument("--out", type=Path, help="write UTF-8 JSON to a new file instead of stdout")
    args = parser.parse_args()
    try:
        snapshot = json.loads(args.snapshot.read_text(encoding="utf-8-sig"))
        patch = make_patch(snapshot, args.top_k, args.validator)
        output = json.dumps(patch, allow_nan=False, separators=(",", ":"))
        if args.out is None:
            print(output)
        else:
            with args.out.open("x", encoding="utf-8") as stream:
                print(output, file=stream)
    except (ValueError, OSError, KeyError, TypeError, AttributeError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
