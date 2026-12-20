"""Rebuild SN71 fixtures from pinned, reviewed upstream arithmetic. No signing.

The MIT license below applies to Leadpoet's pairing excerpts and Bittensor's
integer conversion. The harness only uses the standard library unless --numpy
is requested. --check-sources reads public files as data and never imports them.

MIT License

Copyright (c) 2025 Leadpoet
Copyright © 2021 Yuma Rao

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
import hashlib
import json
import sys
from array import array
from pathlib import Path
from textwrap import dedent
from types import SimpleNamespace
from urllib.request import urlopen

REPO = "leadpoet/leadpoet"
SDK = "RaoFoundation/bittensor"
BEFORE = "ddb96c31cce2aaf15e6afbd9ae4cfe145b160f45"
PARTIAL = "cb02bc660024747ae0a5730dda4ec5447f3794b6"
APRIL_PARENT = "7c065856b0bead531425481c9f78d61bcdf8fa52"
FIXED = "2e2dc713e06f57a92dae181aa2abb53da47f6e79"
SDK_REF = "a67b3b7ff3995cd3d0ec7808966b373449250840"  # v9.12.2
FIXTURE = Path(__file__).resolve().parents[1] / "fixtures/provenance/leadpoet.json"
VALIDATOR = "neurons/validator.py"
HELPER = "leadpoet_canonical/weights.py"
ENCODER = "bittensor/utils/weight_utils.py"
INPUT = [(0, 0), (5, 1), (19, 1e-6), (42, 0.5), (89, 0.25)]

# The middle excerpt remained identical up to the parent of the second fix.
# Ranges are one-based and inclusive. The optional network check compares text.
SOURCES = [
    ("before", REPO, BEFORE, VALIDATOR, 3347, 3358),
    ("partial", REPO, PARTIAL, VALIDATOR, 3352, 3370),
    ("partial", REPO, APRIL_PARENT, VALIDATOR, 3592, 3610),
    ("fixed", REPO, FIXED, VALIDATOR, 3604, 3637),
    ("old", REPO, BEFORE, HELPER, 184, 191),
    ("old", REPO, PARTIAL, HELPER, 184, 191),
    ("old", REPO, APRIL_PARENT, HELPER, 184, 191),
    ("new", REPO, FIXED, HELPER, 210, 217),
    ("sdkmax", SDK, SDK_REF, ENCODER, 22, 22),
    ("sdk", SDK, SDK_REF, ENCODER, 183, 213),
]
DIGESTS = {
    "before": "75d4d1880331d100b6b94350c494bc060b598af37518c0af8e6ad9a25ed3863a",
    "partial": "d0324c6eca9c0d9fb9139255cb011591a12343b7287746f4ad91cea0dadb624e",
    "fixed": "b8892a735bdabccfb451a657a4a7c0df3ba4d52c5c0eaff8af691523b261b540",
    "old": "9fcb318432d97f44ffc0079413a49555c6d1391b56118f99a8aa40fb9d4a0042",
    "new": "3494d63a6c477a01403900ced76acbfed6bac21ae58ad0b52f4d3c9000ec737c",
    "sdk": "46d1f2bbf349c350d3f625074f14d35df65618701c06a959e15787e359c480cf",
    "sdkmax": "68079904e12bf6e3bbe8bee89de67a91c594846593ec4edc9b19c3e75d4b0229",
}


class StdArrays:
    """Match int64 and float32 .tolist() for this small controlled input."""

    int64, float32 = "q", "f"

    @staticmethod
    def array(values, dtype):
        values = array(dtype, values)
        if values.itemsize != {"q": 8, "f": 4}[dtype]:
            raise RuntimeError("Use --numpy on this platform")
        return values


def _ignore(_message):
    pass


# Inert logger for the historical early-return and diagnostic branches.
bt = SimpleNamespace(logging=SimpleNamespace(info=_ignore, warning=_ignore, error=_ignore))

# upstream: sdkmax
U16_MAX = 65535
# end upstream


def convert_weights_and_uids_for_emit(uids, weights):
    # upstream: sdk
    weights = weights.tolist()
    uids = uids.tolist()
    if min(weights) < 0:
        raise ValueError(f"Passed weight is negative cannot exist on chain {weights}")
    if min(uids) < 0:
        raise ValueError(f"Passed uid is negative cannot exist on chain {uids}")
    if len(uids) != len(weights):
        raise ValueError(
            f"Passed weights and uids must have the same length, got {len(uids)} and {len(weights)}"
        )
    if sum(weights) == 0:
        return [], []  # Nothing to set on chain.
    else:
        max_weight = float(max(weights))
        weights = [
            float(value) / max_weight for value in weights
        ]  # max-upscale values (max_weight = 1).

    weight_vals = []
    weight_uids = []
    for i, (weight_i, uid_i) in enumerate(list(zip(weights, uids))):
        uint16_val = round(
            float(weight_i) * int(U16_MAX)
        )  # convert to int representation.

        # Filter zeros
        if uint16_val != 0:  # Filter zeros
            weight_vals.append(uint16_val)
            weight_uids.append(uid_i)

    return weight_uids, weight_vals
    # end upstream


def _old_normalize(uids, weights, np):
    # upstream: old
    uids_array = np.array(uids, dtype=np.int64)
    weights_array = np.array(weights, dtype=np.float32)

    _, normalized = convert_weights_and_uids_for_emit(
        uids_array,
        weights_array,
    )
    return list(normalized)
    # end upstream


def _new_normalize(uids, weights, np):
    # upstream: new
    uids_array = np.array(uids, dtype=np.int64)
    weights_array = np.array(weights, dtype=np.float32)

    filtered_uids, normalized = convert_weights_and_uids_for_emit(
        uids_array,
        weights_array,
    )
    return list(filtered_uids), list(normalized)
    # end upstream


def _before(uids, weights, normalize_to_u16):
    # upstream: before
    weights_u16 = normalize_to_u16(uids, weights)

    # Filter to sparse (remove zeros) and ensure sorted
    sparse_pairs = [(uid, w) for uid, w in zip(uids, weights_u16) if w > 0]
    sparse_pairs.sort(key=lambda x: x[0])  # Sort by UID

    if not sparse_pairs:
        bt.logging.warning("⚠️ No non-zero weights after u16 conversion")
        return None

    sparse_uids = [p[0] for p in sparse_pairs]
    sparse_weights_u16 = [p[1] for p in sparse_pairs]
    # end upstream
    return sparse_uids, sparse_weights_u16


def _partial(uids, weights, normalize_to_u16):
    # upstream: partial
    non_zero_pairs = [(uid, w) for uid, w in zip(uids, weights) if w > 0]
    if not non_zero_pairs:
        bt.logging.warning("⚠️ No non-zero weights to submit")
        return None

    non_zero_pairs.sort(key=lambda x: x[0])  # Sort by UID
    filtered_uids = [p[0] for p in non_zero_pairs]
    filtered_weights = [p[1] for p in non_zero_pairs]

    # Now convert to u16 - all weights are non-zero so no UID removal will occur
    weights_u16 = normalize_to_u16(filtered_uids, filtered_weights)

    # Verify lengths match (sanity check)
    if len(filtered_uids) != len(weights_u16):
        bt.logging.error(f"⚠️ UID/weight length mismatch after u16 conversion: {len(filtered_uids)} vs {len(weights_u16)}")
        return None

    sparse_uids = filtered_uids
    sparse_weights_u16 = weights_u16
    # end upstream
    return sparse_uids, sparse_weights_u16


def _fixed(uids, weights, normalize_to_u16_with_uids):
    # upstream: fixed
    non_zero_pairs = [(uid, w) for uid, w in zip(uids, weights) if w > 0]
    if not non_zero_pairs:
        bt.logging.warning("⚠️ No non-zero weights to submit")
        return None

    non_zero_pairs.sort(key=lambda x: x[0])  # Sort by UID
    pre_uids = [p[0] for p in non_zero_pairs]
    pre_weights = [p[1] for p in non_zero_pairs]

    sparse_uids, sparse_weights_u16 = normalize_to_u16_with_uids(
        pre_uids, pre_weights
    )

    if not sparse_uids or not sparse_weights_u16:
        bt.logging.warning(
            "⚠️ All weights rounded to 0 during u16 conversion - nothing to submit"
        )
        return None

    if len(sparse_uids) != len(sparse_weights_u16):
        bt.logging.error(
            f"⚠️ UID/weight length mismatch after u16 conversion: "
            f"{len(sparse_uids)} vs {len(sparse_weights_u16)}"
        )
        return None

    if len(sparse_uids) < len(pre_uids):
        dropped = len(pre_uids) - len(sparse_uids)
        bt.logging.info(
            f"ℹ️ bittensor dropped {dropped} UID(s) with u16-rounded-to-0 "
            f"weight during normalization "
            f"({len(pre_uids)} -> {len(sparse_uids)}). "
            f"Gateway bundle will match what actually lands on chain."
        )
    # end upstream
    return sparse_uids, sparse_weights_u16


def _vector(uids, values):
    return {"uids": list(uids), "weights": list(values)}


def replay(inputs=INPUT, np=StdArrays):
    """Run Step 1 of the three historical versions on a nonempty score vector."""
    uids, weights = map(list, zip(*inputs))
    canonical = convert_weights_and_uids_for_emit(
        np.array(uids, dtype=np.int64), np.array(weights, dtype=np.float32)
    )
    if not canonical[0]:
        raise ValueError("Leadpoet replay needs at least one surviving score")
    runs = []
    for label, revision, step in (
        ("before", BEFORE, _before),
        ("partial", PARTIAL, _partial),
        ("fixed", FIXED, _fixed),
    ):
        # Observe the lengths compared in the real guard, even if it returns
        # None. No rejected pair is passed to signing or described as sent.
        attempted = {}

        def convert(ids, scores):
            if step == _fixed:
                return _new_normalize(ids, scores, np)
            encoded = _old_normalize(ids, scores, np)
            attempted.update(_vector(ids, encoded))
            return encoded

        result = step(uids, weights, convert)
        runs.append({
            "id": label,
            "revision": revision,
            "input": [[uid, score] for uid, score in inputs],
            "expected": _vector(*canonical),
            "actual": _vector(*result) if result is not None else attempted,
            "rejected": result is None,
        })
    return runs


def digest(lines):
    source = dedent("\n".join(line.rstrip() for line in lines))
    return hashlib.sha256(source.encode("utf-8")).hexdigest()


def verify_embedded():
    lines = Path(__file__).read_text(encoding="utf-8").splitlines()
    markers = [line.strip() for line in lines]
    for key, expected in DIGESTS.items():
        start = markers.index(f"# upstream: {key}") + 1
        stop = markers.index("# end upstream", start)
        if digest(lines[start:stop]) != expected:
            raise ValueError(f"Embedded {key} excerpt differs from its pin")


def check_sources():
    files = {}
    for key, owner, sha, path, start, end in SOURCES:
        url = f"https://raw.githubusercontent.com/{owner}/{sha}/{path}"
        if url not in files:
            with urlopen(url, timeout=30) as response:
                files[url] = response.read(1_000_000).decode("utf-8").splitlines()
        if digest(files[url][start - 1:end]) != DIGESTS[key]:
            raise ValueError(f"Upstream excerpt mismatch: {url} lines {start}-{end}")


def build(np=StdArrays):
    verify_embedded()
    # Same counts as the public log, with a constructed score at position 19.
    large = replay([(i, 1e-6 if i == 19 else 1) for i in range(227)], np)
    return {
        "project": "Leadpoet", "netuid": 71,
        "source": f"https://github.com/{REPO}/commit/{FIXED}",
        "scope": "Synthetic scores. Actual output is the Step 1 pair or the two arrays at rejection.",
        "sdk": {"version": "9.12.2", "commit": SDK_REF},
        "aprilParent": APRIL_PARENT,
        "runs": replay(INPUT, np),
        "constructed227": [
            {"id": run["id"], "uidCount": len(run["actual"]["uids"]),
             "weightCount": len(run["actual"]["weights"]),
             "agrees": run["actual"] == run["expected"], "rejected": run["rejected"]}
            for run in large
        ],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--numpy", action="store_true", help="Use actual NumPy dtypes")
    parser.add_argument("--check-sources", action="store_true",
                        help="Read pinned raw GitHub files to verify the ten excerpt hashes")
    parser.add_argument("--json", action="store_true", help="Print regenerated evidence instead of verifying the file")
    args = parser.parse_args()
    np = StdArrays
    if args.numpy:
        import numpy as np
    result = build(np)
    if args.check_sources:
        check_sources()
    if args.json:
        print(json.dumps(result, indent=2))
    elif result != json.loads(FIXTURE.read_text(encoding="utf-8")):
        raise ValueError("Leadpoet transcript differs from regenerated evidence")
    else:
        print("SN71: before mispaired, partial rejected, fixed aligned. Both inputs verified.")
        if args.check_sources:
            print("10 upstream excerpts matched across 4 Leadpoet revisions and Bittensor 9.12.2.")


if __name__ == "__main__":
    try:
        main()
    except (ImportError, OSError, ValueError) as error:
        sys.exit(f"SN71 replay failed: {error}")
