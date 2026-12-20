"""Compare Ledgerline's ordered assertion, round-log checks and Weightshift locally.

Reviewed excerpts from duongnq2798/ledgerline are identified by source line below.

MIT License

Copyright (c) 2026 Nguyen Quoc Duong

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
"""

from __future__ import annotations

import argparse
from gzip import decompress
import hashlib
from importlib.metadata import version
import json
from pathlib import Path
import sys
from textwrap import dedent
from types import SimpleNamespace
from typing import Any

if __package__:
    from . import holdout as h
else:
    import holdout as h

U16_MAX, quantize_u16 = h.U16_MAX, h.quantize_u16
REVISION = "aaa27a3e62afd763d577653f9657b35112ab02ae"
BASE = f"https://raw.githubusercontent.com/duongnq2798/ledgerline/{REVISION}"
SLICES = [
    ("tests/score/test_weights.py", 42, 54),
    ("tests/score/test_weights_sdk.py", 28, 28),
    ("ledgerline/validator/loop.py", 760, 770),
    ("ledgerline/recompute.py", 708, 712),
    ("ledgerline/recompute.py", 732, 744),
    ("ledgerline/recompute.py", 748, 753),
]
PIN = "67cba9e7af2fd846ba66f6027058b35af1c6a5455309996665a762086e65fba5"
# Expected outcomes of (ordered assertion, u16 log equality, weights_status).
CONTRACTS = {
    "unchanged": (True, True, True),
    "reordered": (False, True, True),
    "swapped": (False, False, True),
    "trailing": (False, True, True),
    "duplicate": (False, True, True),
    "absent": (None, None, None),
    "statusOnly": (True, True, False),
}


# upstream tests/score/test_weights.py:42
def test_quantize_max_is_u16_max_and_order_kept():
    uids, q = quantize_u16([5, 2, 9], [0.2, 0.5, 0.3])
    assert uids == [5, 2, 9]
    assert q == [round(0.2 / 0.5 * U16_MAX), U16_MAX, round(0.3 / 0.5 * U16_MAX)]


def test_quantize_drops_zeros():
    assert quantize_u16([1, 2, 3], [1.0, 0.0, 1e-6]) == ([1], [U16_MAX])


def test_quantize_all_zero():
    assert quantize_u16([1, 2], [0.0, 0.0]) == ([], [])
    assert quantize_u16([], []) == ([], [])


def ordered(uids, ws, limit, chain_u16, expected):
    # upstream tests/score/test_weights_sdk.py:28
    assert chain_u16(uids, ws, limit) == expected


def project(status, pairs, hyper, self_uid, block, chain_u16):
    # upstream ledgerline/validator/loop.py:760
    uids, ws = [u for u, _, _ in pairs], [w for _, w, _ in pairs]
    q_uids, q_w = chain_u16(uids, ws, hyper.max_weights_limit, self_uid) if pairs else ([], [])
    u16 = {str(u): w for u, w in zip(q_uids, q_w)}
    floats = {str(u): w for u, w in zip(uids, ws)}
    if not q_uids:
        return {"status": "skip:no_positive_skill", "u16": {}}
    if len(q_uids) < hyper.min_allowed_weights:
        return {"status": "skip:below_min_allowed_weights", "u16": u16, "float": floats}
    return {"status": status, "u16": u16, "float": floats, "call": True, "uids": uids,
            "weights": ws, "hotkeys": {str(u): hk for u, _, hk in pairs if str(u) in u16},
            "block": block}


def chain_u16(uids, weights, limit, self_uid=None):
    h.require(limit == U16_MAX, "only the uncapped branch is supported")
    return quantize_u16(list(uids), list(weights))


def _u16(lg, pairs):
    # Already filtered and sorted in the caller. Only the conversion is replayed.
    # upstream ledgerline/recompute.py:708
    if not pairs:
        return {}
    q_uids, q_w = chain_u16([u for u, _ in pairs], [w for _, w in pairs],
                            lg["hyper"]["max_weights_limit"], lg["validator"]["uid"])
    return {str(u): w for u, w in zip(q_uids, q_w)}


# upstream ledgerline/recompute.py:732
def _vector_status(lg: dict[str, Any], u16: dict[str, int] | None, status: str
                   ) -> tuple[bool, str]:
    """Final review M5: the status `loop.Validator._vector` gives the recomputed vector: no
    uid left after quantization is skip:no_positive_skill, fewer than min_allowed_weights is
    skip:below_min_allowed_weights, anything else is set. No vector at all (an error) is the
    fallback path, never one of these."""
    if u16 is None:
        return False, f"status {status}, but no weights recomputed: the validator falls back"
    n, need = len(u16), lg["hyper"]["min_allowed_weights"]
    want = ("skip:no_positive_skill" if n == 0 else
            "skip:below_min_allowed_weights" if n < need else "set")
    return status == want, (f"recomputed vector: {n} uid(s), min_allowed_weights {need}: "
                            f"{want}; logged {status}")


def _weights_check(lg, rep):
    # upstream ledgerline/recompute.py:748
    w = lg.get("weights") or {}
    status = str(w.get("status"))
    if status in ("set", "skip:below_min_allowed_weights", "skip:no_positive_skill"):
        rep.u16 = _u16(lg, rep.result)
        rep.add("u16", rep.u16 == (w.get("u16") or {}), f"status {status}")
        rep.add("weights_status", *_vector_status(lg, rep.u16, status))


def fragments():
    lines = Path(__file__).read_text(encoding="utf8").splitlines()
    for name, start, end in SLICES:
        marker = f"# upstream {name}:{start}"
        pos = next(i for i, s in enumerate(lines) if s.strip() == marker) + 1
        yield dedent("\n".join(lines[pos:pos + end - start + 1]))


def check_code(parts):
    digest = hashlib.sha256("\n\n".join(parts).encode()).hexdigest()
    h.require(digest == PIN, f"Unexpected Ledgerline excerpt digest {digest}")


def check_sources(record):
    # No downloaded text is imported or evaluated.
    paths = {name for name, _, _ in SLICES} | {"ledgerline/score/weights.py"}
    files = {p: h.read_url(f"{BASE}/{p}").decode("utf8").splitlines() for p in sorted(paths)}
    h.check_code(files["ledgerline/score/weights.py"][7:109])
    check_code(dedent("\n".join(files[p][a - 1:b])) for p, a, b in SLICES)
    raw = h.read_url(f"{h.DATA}/round-000213.json.gz")
    h.require(h.extract_round(raw) == record, "Published record drift")
    data = decompress(raw) if raw.startswith(b"\x1f\x8b") else raw
    h.require(json.loads(data)["hyper"]["min_allowed_weights"] == 1, "Unexpected minimum")


def compare(pairs, expected, actual, *, wrong_status=False):
    """Inject at the return of chain_u16, before projecting the row to a log."""
    h.require(__debug__, "Run Python without -O to enable upstream assertions")
    if actual is None:
        return {"ordered": None, "u16": None, "weights_status": None}
    ids, ws = map(list, zip(*pairs))
    hyper = SimpleNamespace(max_weights_limit=U16_MAX, min_allowed_weights=1)

    def observed(uids, scores, cap, self_uid=None):
        h.require((uids, scores, cap) == (ids, ws, U16_MAX), "different inputs")
        return actual["uids"], actual["weights"]

    checks = {}
    try:
        ordered(ids, ws, U16_MAX, observed, (expected["uids"], expected["weights"]))
        checks["ordered"] = True
    except AssertionError:
        checks["ordered"] = False
    plan = project("set", [(u, w, str(u)) for u, w in pairs], hyper, 0, 8656911, observed)
    status = "skip:below_min_allowed_weights" if wrong_status else plan["status"]
    log = {"weights": {"status": status, "u16": plan["u16"]},
           "validator": {"uid": 0}, "hyper": vars(hyper)}
    def add(name, ok, detail):
        checks[name] = ok
        checks.setdefault("details", {})[name] = detail

    rep = SimpleNamespace(result=pairs, add=add)
    _weights_check(log, rep)
    return checks


def trial(record):
    h.require(__debug__, "Run Python without -O to enable upstream assertions")
    h.check_local_code()
    check_code(fragments())
    test_quantize_max_is_u16_max_and_order_kept()
    test_quantize_drops_zeros()
    test_quantize_all_zero()
    base = h.published_packet(record)
    ids, ws, _ = h.evaluate(record["pool"], record["clusters"], record["top"],
                            record["power"], record["winnerShare"])
    pairs = sorted((u, w) for u, w in zip(ids, ws, strict=True) if w > 0)
    positive_ids, positive_ws = map(list, zip(*pairs))
    positive = h.outputs.sdk_expected(positive_ids, positive_ws, max_weight_limit=U16_MAX)
    h.require(positive == base["expected"], "Positive row differs from the published replay")
    original = h.outputs.row(*chain_u16(positive_ids, positive_ws, U16_MAX))
    h.require(original == positive, "Ledgerline and SDK differ before injection")
    cases = [*h.variants(original), ("statusOnly", original, "PASS", "MATCH")]
    results = {}
    for name, actual, status, code in cases:
        upstream = compare(pairs, positive, actual, wrong_status=name == "statusOnly")
        checks = (upstream["ordered"], upstream["u16"], upstream["weights_status"])
        h.require(checks == CONTRACTS[name], f"Ledgerline check drift on {name}")
        packet = {**base, "observed": {} if actual is None else {"sdk": actual}}
        gate = h.outputs.check(packet)
        h.require((gate["status"], gate["code"]) == (status, code), f"Gate drift on {name}")
        results[name] = {"ledgerline": upstream, "gate": gate["stages"][0]}
    h.require(results.keys() == CONTRACTS.keys(), "Missing comparison")
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check-sources", action="store_true",
                        help="Verify the pinned GitHub excerpts and public round archive")
    args = parser.parse_args()
    fixture = json.loads(h.RECORD.read_text(encoding="utf8"))
    record = fixture["publishedRound"]
    h.require(fixture["revision"] == h.REVISION and record["round"] == 213
              and record["validatorUid"] == 0 and record["snapshotBlock"] == 8656911,
              "Unexpected round or revision")
    h.require(version("bittensor") == fixture["sdk"] == "11.3.15", "Install requirements-live.txt")
    if args.check_sources:
        check_sources(record)
    print(json.dumps({"revision": REVISION, "sdk": fixture["sdk"], "round": record["round"],
                      "cases": trial(record)}, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (AssertionError, ImportError, ValueError, OSError) as exc:
        sys.exit(f"Ledgerline comparison failed: {exc or type(exc).__name__}")
