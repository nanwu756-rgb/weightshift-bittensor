"""Capture a public, read-only Bittensor Yuma input. See docs/data.md."""

from __future__ import annotations

import argparse
import json
import math
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.error import HTTPError
from urllib.request import Request, urlopen


API = "https://api.taoswap.org"
MAX_BYTES = 20 * 1024 * 1024


class DifferentRead(ValueError):
    """The two API responses describe different indexer reads."""


def integer(value, field, low=0, high=None):
    if type(value) is not int or value < low or (high is not None and value > high):
        raise ValueError(f"Invalid {field}: {value!r}")
    return value


def number(value, field):
    if type(value) not in (int, float) or not math.isfinite(value) or value < 0:
        raise ValueError(f"Invalid {field}: {value!r}")
    return value


def urls(netuid):
    integer(netuid, "netuid", 1, 65535)
    return [f"{API}/v2/subnets/{netuid}/", f"{API}/metagraph/{netuid}/weights/"]


def fetch(url):
    req = Request(url, headers={"Accept": "application/json", "User-Agent": "Weightshift/1"})
    with urlopen(req, timeout=30) as response:
        raw = response.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ValueError("API response exceeds 20 MiB")
    return json.loads(raw)


def indexed(rows, field):
    if not isinstance(rows, list) or not rows:
        raise ValueError(f"Empty or invalid {field}")
    result = {}
    for row in rows:
        uid = integer(row["uid"], f"{field} uid", 0, 65535)
        if uid in result:
            raise ValueError(f"Duplicate {field} uid {uid}")
        result[uid] = row
    return result


def snapshot(graph, votes, netuid, captured_at):
    """Join only same-read non-truncated data. Never emit addresses or price fields."""
    endpoints = urls(netuid)
    for info in (graph, votes["subnet"]):
        if info["id"] != netuid or info["mechid"] != 0:
            raise ValueError("Expected the requested subnet and mechanism 0")
    name = graph["name"]
    if not isinstance(name, str) or not 1 <= len(name) <= 500:
        raise ValueError("Invalid subnet name")
    nodes = indexed(graph["neurons"], "neurons")
    voters = indexed(votes["voters"], "voters")
    if votes["count"] != len(voters):
        raise ValueError("Truncated voter list")
    if any(n["mechid"] != 0 for n in nodes.values()):
        raise ValueError("Mixed mechanism IDs")
    blocks = {integer(n["updated_at_block"], "block", 1, 2**53 - 1)
              for n in [*nodes.values(), *voters.values()]}
    if len(blocks) != 1:
        raise DifferentRead(f"Mixed read blocks {sorted(blocks)}. Try again later.")
    block = blocks.pop()
    params = graph["hyperparameters"]
    cutoff = integer(params["activity_cutoff"], "activity_cutoff")
    raw_kappa = integer(params["kappa"], "kappa", 1, 65535)
    # is_owner includes other keys controlled by the coldkey. Only give the
    # self-vote exception to an unambiguous single owner candidate.
    owners = [uid for uid, n in nodes.items() if n["is_owner"] is True]
    owner = owners[0] if len(owners) == 1 else None
    registrations = {}
    targets = set()
    for uid, n in nodes.items():
        registrations[uid] = integer(n["block_at_registration"], "registration", 0, block)
        incentive = number(n["incentive"], "incentive")
        if incentive > 1:
            raise ValueError(f"Invalid incentive for uid {uid}")
        if incentive > 0:
            targets.add(uid)

    validators = []
    excluded = {"noValidatorFlag": 0, "noStake": 0, "inactive": 0, "empty": 0}
    outdated = 0
    for uid, voter in sorted(voters.items()):
        node = nodes.get(uid)
        if not node or not node["hotkey"] or node["hotkey"] != voter["hotkey"]:
            raise ValueError(f"Voter uid {uid} does not match the metagraph")
        if voter["entries_total"] != len(voter["entries"]):
            raise ValueError(f"Truncated weights for uid {uid}")
        updated = integer(voter["last_update_block"], "last update", 0, block)
        stake = number(node["stake"], "stake")
        if updated != node["last_update_block"] or stake != voter["stake"]:
            raise ValueError(f"Inconsistent update or stake for uid {uid}")
        if not (node["is_validator"] is True and voter["is_validator"] is True):
            excluded["noValidatorFlag"] += 1
            continue
        if stake == 0:
            excluded["noStake"] += 1
            continue
        if not 1e-15 <= stake <= 1e25:
            raise ValueError(f"Stake out of range for uid {uid}")
        if updated + cutoff < block:
            excluded["inactive"] += 1
            continue
        weights = []
        entries = indexed(voter["entries"], "weights") if voter["entries"] else {}
        for dest, edge in sorted(entries.items()):
            weight = integer(edge["weight"], "weight", 0, 65535)
            if weight == 0:
                continue
            if dest not in nodes:
                raise ValueError(f"Unknown target uid {dest}")
            if updated <= registrations[dest]:
                outdated += 1
                continue
            weights.append([dest, weight])
            targets.add(dest)
        if not entries:
            excluded["empty"] += 1
            continue
        # A validator that cast a vote retains its denominator stake even
        # when all destinations were recycled and its usable row is empty.
        row = {"uid": uid, "stake": stake, "weights": weights}
        if uid == owner:
            row["owner"] = True
        validators.append(row)
    if not any(row["weights"] for row in validators):
        raise ValueError("No eligible active voters with current weights")
    if (len(validators) > 256 or len(targets) > 4096
            or sum(len(v["weights"]) for v in validators) > 150000):
        raise ValueError("Snapshot exceeds the version 1 replay limits")

    miners = []
    for uid in sorted(targets):
        row = {"uid": uid, "incentive": nodes[uid]["incentive"]}
        if uid == owner:
            row["owner"] = True
        miners.append(row)
    return {
        "version": 1, "netuid": netuid, "mechid": 0, "name": name, "block": block,
        "capturedAt": captured_at, "source": "Taoswap API",
        "kappa": 0.5 if raw_kappa in (32767, 32768) else raw_kappa / 65535,
        "miners": miners, "validators": validators,
        "metadata": {
            "endpoints": endpoints, "tempo": graph["tempo"],
            "blocksSinceEpoch": graph["blocks_since_epoch"],
            "commitReveal": votes["subnet"]["commit_reveal"],
            "commitRevealPeriod": votes["subnet"]["commit_reveal_period"],
            "rawKappa": raw_kappa, "activityCutoff": cutoff, "neurons": len(nodes),
            "ownerCandidates": len(owners), "voters": len(voters),
            "excludedVoters": excluded, "removedOutdatedEdges": outdated,
        },
    }


def capture(netuid):
    endpoints = urls(netuid)
    for attempt in range(3):
        with ThreadPoolExecutor(max_workers=2) as pool:
            graph, votes = pool.map(fetch, endpoints)
        now = datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
        try:
            return snapshot(graph, votes, netuid, now)
        except DifferentRead:
            if attempt == 2:
                raise
            time.sleep(2 ** (attempt + 1))


def save(data, folder):
    path = folder / f"sn{data['netuid']}.json"
    payload = json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n"
    folder.mkdir(parents=True, exist_ok=True)
    stream = NamedTemporaryFile(dir=folder, delete=False)
    tmp = Path(stream.name)
    try:
        with stream:
            stream.write(payload.encode("utf-8"))
        tmp.replace(path)
    finally:
        tmp.unlink(missing_ok=True)
    return path


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("netuid", nargs="+", type=int, help="one or more subnet IDs")
    cli.add_argument("--out-dir", type=Path, help="write compact JSON here (default: inspect only)")
    args = cli.parse_args()
    for netuid in dict.fromkeys(args.netuid):
        try:
            data = capture(netuid)
            path = save(data, args.out_dir) if args.out_dir else "(inspect only)"
            active = sum(row["incentive"] > 0 for row in data["miners"])
            print(f"SN{netuid} {data['name']} at {data['block']}: "
                  f"{len(data['validators'])} voters, {active} positive incentives, "
                  f"{data['metadata']['removedOutdatedEdges']} stale edges dropped. {path}")
        except HTTPError as exc:
            exc.close()
            print(f"SN{netuid}: HTTP {exc.code}. Stopping. "
                  "Respect Retry-After on 429 and region restrictions on 451.", file=sys.stderr)
            return 1
        except (OSError, ValueError, TypeError, KeyError, OverflowError) as exc:
            print(f"SN{netuid}: {exc}", file=sys.stderr)
            return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
