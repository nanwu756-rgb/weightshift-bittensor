"""Check Vanta's pre-RPC transformed_list and preserve the pinned SDK v10 precision."""
import argparse
import json
import math
import struct
import sys
from pathlib import Path

if __package__:
    from .bridge import candidate
else:
    from bridge import candidate

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures"
SNAPSHOT = FIXTURES / "finney-8-9756459.json"


def adapt(snapshot, validator, transformed_list):
    """Return (Weightshift patch, diagnostics) for a single pre-RPC SN8 row."""
    if type(snapshot.get("netuid")) is not int or snapshot["netuid"] != 8:
        raise ValueError("expected a Vanta SN8 snapshot")
    if not isinstance(transformed_list, (list, tuple)) or len(transformed_list) > len(snapshot["miners"]):
        raise ValueError("expected at most one pair per registered target")
    if not transformed_list:
        raise ValueError("empty transformed_list skips Vanta submission")
    ids, scores, single = [], [], []
    for item in transformed_list:
        if not isinstance(item, (list, tuple)) or len(item) != 2:
            raise ValueError("expected (uid, weight) pairs")
        uid, weight = item
        if (type(weight) not in (float, int) or not 0 <= weight <= 1
                or not math.isfinite(weight)):
            raise ValueError("expected finite normalized scores")
        ids.append(uid)
        scores.append(weight)
        # The v10.3 list path casts to np.float32 before max upscaling.
        single.append(struct.unpack("!f", struct.pack("!f", weight))[0])
    if not math.isclose(math.fsum(scores), 1.0, rel_tol=1e-6):
        raise ValueError("incomplete transformed_list, expected normalized weights summing to one")
    patch = candidate(snapshot, validator, ids, single)
    emitted = dict(patch["rows"][0]["weights"])
    zeroed = [uid for uid, value in zip(ids, scores) if value > 0 and uid not in emitted]
    return patch, {"positiveBefore": sum(value > 0 for value in scores), "positiveAfter": len(emitted),
                   "roundedToZero": len(zeroed), "roundedToZeroUids": zeroed}


def read_json(path):
    if path.stat().st_size > 6 * 1024 * 1024:
        raise ValueError("input too large")
    return json.loads(path.read_text(encoding="utf-8-sig"))


def replay_input(snapshot, validator, export):
    if (not isinstance(export, dict) or type(export.get("netuid")) is not int or export["netuid"] != 8
            or type(export.get("block")) is not int or export["block"] != snapshot["block"]):
        raise ValueError("expected an SN8 export pinned to the snapshot block")
    return adapt(snapshot, validator, export.get("transformed_list"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--control", action="store_true", help="nearby scenario retaining the small votes")
    source.add_argument("--input", type=Path, help="SN8 envelope with netuid, block and transformed_list")
    parser.add_argument("--snapshot", type=Path, default=SNAPSHOT)
    parser.add_argument("--validator", type=int, default=1)
    parser.add_argument("--audit", action="store_true", help="report positive votes lost in conversion")
    parser.add_argument("--out", type=Path, help="write a fresh output file")
    args = parser.parse_args()
    source_file = args.input or FIXTURES / ("vanta-99870.json" if args.control else "vanta-99877.json")
    try:
        patch, diagnostics = replay_input(read_json(args.snapshot), args.validator, read_json(source_file))
        value = {"patch": patch, "conversion": diagnostics} if args.audit else patch
        data = json.dumps(value, allow_nan=False, separators=(",", ":"))
        if args.out:
            with args.out.open("x", encoding="utf8") as stream:
                print(data, file=stream)
        else:
            print(data)
    except (ValueError, TypeError, OSError, KeyError) as error:
        print(f"Vanta adapter failed · {error}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
