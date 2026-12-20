"""Independent-project replay and known-answer fault injections. See docs/holdout.md.

The upstream excerpt in this file is from Ledgerline, under this notice.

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
from collections import Counter
from gzip import decompress
import hashlib
from importlib.metadata import version
import json
import math
from pathlib import Path
import random
import subprocess
import sys
from tempfile import NamedTemporaryFile
from time import perf_counter
from urllib.request import urlopen

if __package__:
    from . import outputs
else:
    import outputs


# Ledgerline, ledgerline/score/weights.py lines 8 through 109
U16_MAX = 65535


def _pow(x: float, power: int) -> float:
    """Integer powers by repeated multiplication: exact IEEE ops, no libm pow."""
    if isinstance(power, int) and not isinstance(power, bool) and power >= 0:
        out = 1.0
        for _ in range(power):
            out *= x
        return out
    return x ** power


def _groups(skills: dict[str, float], clusters) -> list[list[str]]:
    """Validated skills -> disjoint groups (given clusters, then singletons), sorted.

    Overlapping clusters raise ValueError: resolving them first-come would let a copy-set split
    across two clusters gain extra shares (Plan 1 carry-forward).
    """
    for hk, s in skills.items():
        if not math.isfinite(s) or s < 0:
            raise ValueError(f"invalid skill for {hk!r}: {s!r}")
    groups: list[list[str]] = []
    seen: set[str] = set()
    for c in clusters or []:
        members = sorted(hk for hk in c if hk in skills)
        if seen.intersection(members):
            raise ValueError(f"overlapping clusters: {sorted(seen.intersection(members))}")
        if members:
            groups.append(members)
            seen.update(members)
    return groups + [[hk] for hk in sorted(skills) if hk not in seen]


def _group_shares(skills: dict[str, float], clusters, power: int
                  ) -> tuple[list[list[str]], list[float], float]:
    """Groups with their raw skill^power weight (max member skill) and the fsum total."""
    groups = _groups(skills, clusters)
    raw = [_pow(max(skills[hk] for hk in g), power) for g in groups]
    return groups, raw, math.fsum(raw)


def pool_weights(skills: dict[str, float], clusters: list[set[str]] | None = None,
                 power: int = 3) -> dict[str, float]:
    """Skill^power pool weights, summing to 1 (or all 0.0 when no skill is positive).

    `clusters` must be disjoint (ValueError otherwise); members split their cluster's share.
    """
    groups, raw, total = _group_shares(skills, clusters, power)
    out = {hk: 0.0 for hk in skills}
    if total <= 0.0:
        return out
    for g, r in zip(groups, raw):
        for hk in g:
            out[hk] = r / total / len(g)
    return out


def winner_pool_weights(skills: dict[str, float], clusters, top, winner_share: float = 0.4,
                        power: int = 3) -> dict[str, float]:
    """Spec §6.6: `winner_share` to the `top` cluster, the rest proportional to cluster
    skill^power over all clusters (top included); members split their cluster's weight equally.

    `top` must be exactly one of the groups and have positive skill whenever any skill is
    positive (ValueError otherwise). All 0.0 when no skill is positive.
    """
    if not 0.0 <= winner_share <= 1.0:
        raise ValueError(f"winner_share must be in [0, 1], got {winner_share!r}")
    groups, raw, total = _group_shares(skills, clusters, power)
    out = {hk: 0.0 for hk in skills}
    if total <= 0.0:
        return out
    want = sorted(top or ())
    hits = [k for k, g in enumerate(groups) if g == want]
    if len(hits) != 1 or raw[hits[0]] <= 0.0:
        raise ValueError(f"top cluster {want} is not a positive-skill group")
    for k, (g, r) in enumerate(zip(groups, raw)):
        w = (1.0 - winner_share) * r / total + (winner_share if k == hits[0] else 0.0)
        for hk in g:
            out[hk] = w / len(g)
    return out


def quantize_u16(uids: list[int], weights: list[float]) -> tuple[list[int], list[int]]:
    if len(uids) != len(weights):
        raise ValueError("uids and weights differ in length")
    for u in uids:
        if not 0 <= u <= U16_MAX:
            raise ValueError(f"uid {u!r} outside 0..65535")
    for w in weights:
        if not math.isfinite(w) or w < 0:
            raise ValueError(f"invalid weight {w!r}")
    top = max(weights, default=0.0)
    if top <= 0.0:
        return [], []
    out_uids, out_w = [], []
    for uid, w in zip(uids, weights):
        q = round((w / top) * U16_MAX)
        if q > 0:
            out_uids.append(uid)
            out_w.append(q)
    return out_uids, out_w
# End Ledgerline


REVISION = "c6ada51b97ac369e1007a03915868c41c9a95431"
SOURCE = f"https://raw.githubusercontent.com/duongnq2798/ledgerline/{REVISION}/ledgerline/score/weights.py"
CODE_SHA256 = "3305ac43732a33317eb9749809b3954162c01eb8b07e64006b2a0c5fed2811e4"
DATA = "https://ledgerline-subnet.vercel.app/data/rounds"
ROUND_SHA256 = "5740edb087258b9cc245f18c6eea61a328fff1bb2153e11cfc7cea69e2fc44f1"
RECORD = outputs.ROOT / "fixtures/provenance/holdout.json"
SEED = 697213
N = 64


def require(condition, message):
    if not condition:
        raise ValueError(message)


def check_code(fragment):
    digest = hashlib.sha256("\n".join(fragment).encode()).hexdigest()
    require(digest == CODE_SHA256, "Ledgerline code slice differs from reviewed pin")


def check_local_code():
    lines = Path(__file__).read_text(encoding="utf-8").splitlines()
    check_code(lines[lines.index("# Ledgerline, ledgerline/score/weights.py lines 8 through 109") + 1:
                     lines.index("# End Ledgerline")])


def read_url(url):
    with urlopen(url, timeout=30) as f:
        return f.read(4_000_000)


def extract_round(raw):
    data = decompress(raw) if raw.startswith(b"\x1f\x8b") else raw
    require(hashlib.sha256(data).hexdigest() == ROUND_SHA256, "Unexpected round archive digest")
    log = json.loads(data)
    require(log["generator"]["code_sha"] == REVISION, "Generator revision changed")
    require(log["weights"]["status"] == "set", "No published weight row")
    by_key = {v["hotkey"]: v["uid"] for v in log["miners"]}
    # Strip credentials, identifiers and all document-level material. Keep only
    # public scoring inputs and outputs needed to reproduce the weight row.
    published = log["weights"]["u16"]
    return {
        "round": log["round"], "snapshotBlock": log["snapshot_block"],
        "validatorUid": log["validator"]["uid"],
        "power": log["mechanism"]["power"], "winnerShare": log["mechanism"]["winner_share"],
        "maxWeightLimit": log["hyper"]["max_weights_limit"],
        "pool": sorted([[by_key[k], log["skills"][k]] for k in log["payout"]["weights"]]),
        "clusters": [[by_key[k] for k in c] for c in log["clusters"]["clusters"]],
        "top": [by_key[k] for k in log["payout"]["top"]],
        "published": sorted([[int(k), w] for k, w in published.items()]),
    }


def check_sources(record):
    check_code(read_url(SOURCE).decode("utf-8").splitlines()[7:109])
    index = json.loads(read_url(f"{DATA}/index.json"))["213"]
    require(index["sha256"] == ROUND_SHA256 and index["end_block"] == 8656911,
            "Published round index changed")
    require(extract_round(read_url(f"{DATA}/round-000213.json.gz")) == record,
            "Published round differs from fixture")


def evaluate(skills, clusters, top, power=3, winner_share=0.4):
    # Ledgerline groups by hotkey. We use UID-derived local labels after eligibility
    # and clustering, so none of the source identifiers are needed in the repo.
    table = {str(u): v for u, v in skills}
    groups = [set(map(str, g)) for g in clusters]
    scored = winner_pool_weights(table, groups, list(map(str, top)), winner_share, power)
    ids = [u for u, _ in skills]
    scores = [scored[str(u)] for u in ids]
    return ids, scores, outputs.row(*quantize_u16(ids, scores))


def published_packet(r):
    require(r["maxWeightLimit"] == U16_MAX, "Only the uncapped Ledgerline path is captured")
    uids, scores, mirror = evaluate(r["pool"], r["clusters"], r["top"], r["power"], r["winnerShare"])
    expected = outputs.sdk_expected(uids, scores, max_weight_limit=r["maxWeightLimit"])
    published = outputs.row(*zip(*r["published"]))
    require(mirror == published == expected, "Round, mirror and SDK disagree")
    return outputs.packet({"network": "replay", "netuid": 697, "mechid": 0,
                           "validatorUid": r["validatorUid"], "block": r["snapshotBlock"]},
                          expected, require=["sdk"], observed={"sdk": published})


def generated():
    rng = random.Random(SEED)
    for i in range(N):
        size = 6 + int(35 * rng.random())
        skills = [(u, 0.2 + rng.random() * 0.8) for u in range(1, size + 1)]
        # Explicit zero and a positive score below a storage tick after pooling.
        skills[-2:] = [(size - 1, 0), (size, 1e-5)]
        top = [1, 2] if i % 2 else [1]
        yield evaluate(skills, [top], top)


def variants(row):
    uids, weights = row["uids"], row["weights"]
    lo, hi = weights.index(min(weights)), weights.index(max(weights))
    require(lo != hi, "Expected at least two different values for the swap")
    swapped = list(weights)
    swapped[lo], swapped[hi] = swapped[hi], swapped[lo]
    yield "unchanged", row, "PASS", "MATCH"
    yield "reordered", outputs.row(uids[::-1], weights[::-1]), "PASS", "MATCH"
    yield "swapped", outputs.row(uids, swapped), "BLOCK", "MISMATCH"
    yield "trailing", outputs.row(uids + [0], weights), "BLOCK", "LENGTH"
    yield "duplicate", outputs.row(uids + uids[:1], weights + weights[:1]), "BLOCK", "DUPLICATE"
    yield "absent", None, "UNKNOWN", "MISSING_STAGE"


def packets():
    for ids, scores, mirror in generated():
        expected = outputs.sdk_expected(ids, scores, max_weight_limit=U16_MAX)
        require(mirror == expected, "Unmodified Ledgerline mirror differs from SDK")
        for kind, actual, status, code in variants(mirror):
            packet = outputs.packet({"network": "replay", "netuid": 697, "mechid": 0},
                                    expected, require=["sdk"],
                                    observed={"sdk": actual} if actual is not None else {})
            yield kind, packet, status, code


def manual(pkt, strict):
    # Both checks classify missing evidence. The short one loses structure.
    def pairs(row):
        return dict(zip(row["uids"], row["weights"]))

    observed = pkt["observed"].get("sdk")
    if observed is None:
        return "UNKNOWN"
    if strict:
        ids = observed["uids"]
        if len(ids) != len(observed["weights"]) or len(ids) != len(set(ids)):
            return "BLOCK"
    return "PASS" if pairs(observed) == pairs(pkt["expected"]) else "BLOCK"


def cli(packet):
    # Node needs to reopen the file on Windows. Keep cleanup on context exit.
    with NamedTemporaryFile(mode="w", suffix=".json", encoding="utf8",
                            delete_on_close=False) as temp:
        json.dump(packet, temp, allow_nan=False)
        temp.close()
        result = subprocess.run(["node", "gate.mjs", temp.name, "--format", "json"],
                                cwd=outputs.ROOT, capture_output=True, text=True, timeout=20)
        report = json.loads(result.stdout)
        require(result.returncode == report["exitCode"], "CLI status and exit code diverged")
        return report


def batch(items):
    js = """
import {readFileSync} from 'node:fs'
import {verify, parseDocument} from './src/verify.mjs'
const results = readFileSync(0,'utf8').split('\\n').map(line=>verify(parseDocument(line)))
console.log(JSON.stringify(results))
"""
    result = subprocess.run(["node", "--input-type=module", "-e", js], cwd=outputs.ROOT,
                            input="\n".join(json.dumps(x[1]) for x in items),
                            text=True, capture_output=True, check=True, timeout=30)
    return json.loads(result.stdout)


def measure(items):
    scores, times = {}, {}
    for name, strict in (("zipMap", False), ("checkedMap", True)):
        start = perf_counter()
        outcomes = [manual(p, strict) for _, p, _, _ in items]
        times[name] = round(1000 * (perf_counter() - start), 3)
        scores[name] = sum(m == status for m, (_, _, status, _) in zip(outcomes, items, strict=True))
    start = perf_counter()
    reports = batch(items)
    times["gateBatch"] = round(1000 * (perf_counter() - start), 3)
    totals = Counter()
    for report, (kind, _, status, code) in zip(reports, items, strict=True):
        require(report["status"] == status and report["code"] == code, f"Unexpected {kind} verdict")
        totals[report["status"]] += 1
    scores["gateBatch"] = sum(totals.values())
    for i, (_, packet, _, _) in enumerate(items[:6]):
        require(cli(packet) == reports[i], "CLI and batch diverged")
    return {"seed": SEED, "groups": N, "packets": len(items), "verdicts": dict(totals),
            "correctStatus": scores}, times


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check-sources", action="store_true",
                        help="Also compare the pinned GitHub excerpt and public round 213 file")
    args = parser.parse_args()
    check_local_code()
    fixture = json.loads(RECORD.read_text(encoding="utf-8"))
    require(fixture["revision"] == REVISION and fixture["roundSha256"] == ROUND_SHA256
            and fixture["netuid"] == 697 and fixture["publishedRound"]["round"] == 213,
            "Unexpected source or round")
    record = fixture["publishedRound"]
    if args.check_sources:
        check_sources(record)
    require(version("bittensor") == fixture["sdk"], "Install requirements-live.txt")
    packet = published_packet(record)
    report = outputs.check(packet)
    require(report["status"] == "PASS" and report == cli(packet), "Published packet did not pass")
    summary, times = measure(list(packets()))
    require(summary == fixture["experiment"], "Unexpected comparison summary")
    print(json.dumps({"round213": report["status"], "experiment": summary, "elapsedMs": times}))


if __name__ == "__main__":
    try:
        main()
    except (ImportError, OSError, ValueError) as exc:
        sys.exit(f"Ledgerline replay failed: {exc}")
