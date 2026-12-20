"""Offline row comparison with one Blockmachine method. See docs/trial-blockmachine.md.

The notice below covers BittensorChain.verify_weights_set, reproduced verbatim.

MIT License

Copyright (c) 2026 BlockMachine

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
import asyncio
import hashlib
import inspect
import json
import logging
from pathlib import Path
from types import SimpleNamespace
from urllib.request import urlopen

if __package__:
    from . import outputs
else:
    import outputs


REPO = "taostat/blockmachine-validator"
PINS = {
    "0.2.14": "15bc09f7e0b81de26e971a1e18f414f291d51dc1",
    "0.3.3": "2c7bcc20b230d21df32d78c715593b67f4a42c5b",
}
FIXTURE = Path(__file__).resolve().parents[1] / "fixtures/observations/sn51-m0.json"
# The upstream function logs whole vectors. Keep them out of the compact report.
logger = logging.Logger("blockmachine.trial", level=logging.CRITICAL)


class ReplayChain:
    """Three storage reads only. Fail the trial on unexpected calls."""

    def __init__(self, source, readback):
        self._subtensor_lock = asyncio.Lock()
        self._consecutive_failures = 0
        self.netuid = source["netuid"]
        self.hotkey = SimpleNamespace(ss58_address="stub")
        self.subtensor = SimpleNamespace(substrate=self)
        uid = source["validatorUid"]
        self.reads = [
            ("Uids", [self.netuid, "stub"], uid),
            ("Weights", [self.netuid, uid], readback),
            ("LastUpdate", [self.netuid], [0] * uid + [source["lastUpdate"]]),
        ]

    async def _maybe_reconnect(self):
        pass

    def query(self, module, name, params):
        slot, expected, value = self.reads[0]
        if module != "SubtensorModule" or name != slot or params != expected:
            raise AssertionError("unexpected storage query")
        self.reads.pop(0)
        if value is None:
            raise TimeoutError("simulated read failure")
        return SimpleNamespace(value=value)

    # taostat/blockmachine-validator, chain/bittensor.py lines 508-580, both PINS
    async def verify_weights_set(
        self, since_block: int, uids: list[int], weights: list[int]
    ) -> dict | None:
        """Read ``Weights`` back from chain: is OUR plain set_weights there?

        The proof for the commit-reveal-OFF path. A plain ``set_weights``
        writes two things in its block, and both are checked: the vector in
        ``Weights[netuid, uid]`` must equal what was submitted, u16 for u16,
        and ``LastUpdate[uid]`` must be at or after ``since_block``. The
        second half is what makes this a proof of THIS submit: a re-send of
        the vector already on chain matches ``Weights`` before it is even
        sent, and only ``LastUpdate`` moving says the chain accepted it.

        Same three outcomes as ``verify_weight_commit_landed``: landed / not
        landed / ``None`` when the chain could not be read.
        """
        try:
            async with self._subtensor_lock:
                await self._maybe_reconnect()
                uid_res = self.subtensor.substrate.query(
                    "SubtensorModule", "Uids", [self.netuid, self.hotkey.ss58_address]
                )
                if asyncio.iscoroutine(uid_res):
                    uid_res = await uid_res
                uid_value = getattr(uid_res, "value", uid_res)
                if uid_value is None:
                    logger.warning("Own uid not found on chain; cannot verify weights")
                    return None
                uid = int(uid_value)
                weights_res = self.subtensor.substrate.query(
                    "SubtensorModule", "Weights", [self.netuid, uid]
                )
                if asyncio.iscoroutine(weights_res):
                    weights_res = await weights_res
                last_update_res = self.subtensor.substrate.query(
                    "SubtensorModule", "LastUpdate", [self.netuid]
                )
                if asyncio.iscoroutine(last_update_res):
                    last_update_res = await last_update_res
            on_chain = getattr(weights_res, "value", weights_res) or []
            on_chain = sorted((int(d), int(w)) for d, w in on_chain)
            submitted = sorted((int(d), int(w)) for d, w in zip(uids, weights))
            last_update_all = getattr(last_update_res, "value", last_update_res) or []
            last_update = (
                int(last_update_all[uid]) if uid < len(last_update_all) else None
            )
            self._consecutive_failures = 0
            if last_update is not None and last_update >= since_block:
                if on_chain == submitted:
                    return {
                        "landed": True,
                        "set_block": last_update,
                        "uid": uid,
                        "n": len(on_chain),
                    }
                # The chain accepted a set of ours since the submit but holds
                # a different vector: say exactly how it differs, because the
                # retry this triggers will most likely be rate-limited and
                # the operator needs to know what is actually on chain.
                logger.error(
                    f"Weights on chain (LastUpdate={last_update}) differ from the "
                    f"vector submitted: on_chain={on_chain} submitted={submitted}"
                )
            return {
                "landed": False,
                "since_block": since_block,
                "last_update": last_update,
                "matches": on_chain == submitted,
            }
        except Exception as e:
            self._consecutive_failures += 1
            logger.warning(f"Could not verify Weights on chain: {e}")
            return None


def verify_source(fetch=False):
    local = inspect.getsource(ReplayChain.verify_weights_set)
    digest = hashlib.sha256(local.encode("utf8")).hexdigest()
    if digest != "ca7439149e19453318c865019ef8e7fac841befe0bf0471ab48b22baa0596658":
        raise ValueError("upstream excerpt has changed")
    if fetch:
        for version, revision in PINS.items():
            url = f"https://raw.githubusercontent.com/{REPO}/{revision}/chain/bittensor.py"
            with urlopen(url, timeout=30) as response:
                lines = response.read().decode("utf8").splitlines(keepends=True)
            if "".join(lines[507:580]) != local:
                raise ValueError(f"source mismatch at {version}")
    return digest


def cases(source):
    row = source["row"]
    pairs = list(zip(row["uids"], row["weights"], strict=True))
    since = source["lastUpdate"]
    # At this height the first two amounts are different and each is unique.
    (a, x), (b, y) = pairs[:2]
    swapped = [(a, y), (b, x)] + pairs[2:]
    extra = next(i for i in range(256) if i not in row["uids"])
    zero = pairs + [(extra, 0)]
    duplicate = pairs + pairs[:1]

    def arrays(entries):
        return outputs.row([u for u, _ in entries], [w for _, w in entries])

    # Label, submitted arrays, returned storage pairs, synthetic submit boundary.
    yield "unchanged", row, pairs, since
    yield "reverse_pairs", row, pairs[::-1], since
    yield "swap_weights", row, swapped, since
    yield "missing_pair", row, pairs[1:], since
    yield "zero_added", row, zero, since
    yield "zero_omitted", arrays(zero), pairs, since
    yield "zero_both", arrays(zero), zero, since
    yield "duplicate_read", row, duplicate, since
    yield "empty_read", row, [], since
    yield "timeout", row, None, since
    yield "stale", row, pairs, since + 1
    yield "duplicate_both", arrays(duplicate), duplicate, since
    yield "trailing_uid", outputs.row(row["uids"] + [extra], row["weights"]), pairs, since
    yield "swap_both", arrays(swapped), swapped, since


def compare(context, expected, pairs, *, pinned=False):
    observed = {}
    if pairs is not None:
        observed["sdk"] = outputs.row([u for u, _ in pairs], [w for _, w in pairs])
    # Replay slot only. A synthetic input must never claim a finalized chain read.
    packet = outputs.packet(context, expected, require=["sdk"], observed=observed)
    lock = None
    if pinned:
        lock = {"context": context, "policy": {"require": ["sdk"]}, "expected": expected}
        packet["expected"] = None
    result = outputs.check(packet, lock=lock)
    stage = result.get("stages", [{}])[0]
    return {"status": result["status"], "code": result["code"],
            "diffs": stage.get("diffs", []), "assignment": stage.get("assignment")}


async def upstream(source, submitted, readback, since):
    chain = ReplayChain(source, readback)
    proof = await chain.verify_weights_set(since, submitted["uids"], submitted["weights"])
    # The upstream function catches all exceptions. An incorrect stub must fail loudly.
    remaining = [name for name, _, _ in chain.reads]
    if remaining != (["LastUpdate"] if readback is None else []) or (proof is None) != (readback is None):
        raise RuntimeError("unexpected replay path")
    return proof


def trial(check_sources=False):
    digest = verify_source(check_sources)
    source = json.loads(FIXTURE.read_text(encoding="utf8"))
    context = {"network": "replay", "netuid": source["netuid"], "mechid": source["mechid"]}
    results = {}
    for name, submitted, readback, since in cases(source):
        proof = asyncio.run(upstream(source, submitted, readback, since))
        result = compare(context, submitted, readback)
        results[name] = {"since": since, "blockmachine": proof, "weightshift": result}
        if name == "swap_both":
            results[name]["independentReference"] = compare(context, source["row"], readback, pinned=True)
    return {
        "scope": "Synthetic CR-off replay, SN51 m0 row only. No SN19 data or submission.",
        "input": {k: source[k] for k in ("block", "hash", "validatorUid", "lastUpdate", "commitReveal")},
        "pairs": len(source["row"]["uids"]), "revisions": PINS,
        "methodSha256": digest, "checkedRemoteSources": check_sources,
        "results": results,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check-sources", action="store_true", help="compare both GitHub text excerpts")
    parser.add_argument("--json", action="store_true", help="show full proofs and UID differences")
    args = parser.parse_args()
    data = trial(args.check_sources)
    if args.json:
        print(json.dumps(data, indent=2))
        return
    print(data["scope"])
    print(f'{data["pairs"]} pairs at #{data["input"]["block"]}. '
          f'Upstream source check: {"both pins" if args.check_sources else "local digest only"}.')
    print(f'{"Case":<20} {"BM landed":<12} {"WS row":<10} Reason')
    for name, row in data["results"].items():
        proof = row["blockmachine"]
        landed = "unknown" if proof is None else str(proof["landed"])
        ws = row["weightshift"]
        print(f'{name:<20} {landed:<12} {ws["status"]:<10} {ws["code"]}')
    ref = data["results"]["swap_both"]["independentReference"]
    print(f'Swap on both sides with independent lock: {ref["status"]} {ref["code"]}')
    for d in ref["diffs"]:
        print(f'  UID {d["uid"]}: {d["expected"]} -> {d["observed"]}')


if __name__ == "__main__":
    main()
