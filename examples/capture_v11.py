"""Run SDK 11.3.15 SetWeights.build locally. No node, wallet or signing."""

import argparse
import asyncio
from fractions import Fraction
from importlib.metadata import version
from pathlib import Path
import sys
from types import SimpleNamespace

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from tools import outputs

# Intentionally unordered. These settings are invented, not a real SN71 config.
INPUT = ((42, 5), (19, 1e-6), (5, 16), (89, 1), (61, 2))
CAP = 26214  # 40% of 65535
CONTEXT = {"network": "local", "netuid": 71, "mechid": 0, "validatorUid": 7}
IDENTITY = SimpleNamespace(public_key=bytes(32), ss58_address="offline-test-label")


def reference(scores, cap):
    """Independent exact policy for a fixture with exactly one clipped maximum."""
    ids, raw = zip(*scores)
    amounts = [Fraction(str(v)) for v in raw]
    if not 0 < cap < 65535 or len(set(ids)) != len(ids) or min(amounts) < 0:
        raise ValueError("Expected a positive cap, unique UIDs and nonnegative scores")
    high, second = sorted(amounts, reverse=True)[:2]
    # t / (t + sum(other scores)) = cap / 65535
    t = (sum(amounts) - high) * Fraction(cap, 65535 - cap)
    if not second < t < high:
        raise ValueError("This independent oracle requires exactly one clipped maximum")
    quantized = [(uid, round(65535 * min(t, x) / t)) for uid, x in zip(ids, amounts)]
    return outputs.row(*zip(*sorted((uid, w) for uid, w in quantized if w)))


class OfflineState:
    """Read-only preflight fixture and a terminal compose boundary. No client."""

    def __init__(self, cap):
        self.captured = None
        self.storage = {
            "Uids": CONTEXT["validatorUid"], "LastUpdate": [],
            "CommitRevealWeightsEnabled": False, "WeightsSetRateLimit": 0,
            "MinAllowedWeights": 2, "MaxWeightsLimit": cap,
            "SubnetEpochConsensus": "Yuma", "MechanismCountCurrent": 1, "SubnetworkN": 128,
        }

    async def block_number(self):
        return 100

    async def block_hash(self, height):
        if height != 100:
            raise ValueError("Unexpected block")
        return "offline"

    async def query(self, module, name, params, *, block_hash):
        expected = [CONTEXT["netuid"]]
        if name == "Uids":
            expected.append(IDENTITY.ss58_address)
        if module != "SubtensorModule" or params != expected or block_hash != "offline":
            raise ValueError(f"Unexpected preflight query for {name}")
        return self.storage[name]

    async def compose(self, call):
        # The SDK has already built its typed call. Do not encode or sign it.
        p = call.params
        if (self.captured is not None or call.module != "SubtensorModule"
                or call.function != "set_mechanism_weights"
                or p["netuid"] != CONTEXT["netuid"] or p["mecid"] != CONTEXT["mechid"]):
            raise ValueError("Expected one plaintext weight call in this local fixture")
        self.captured = outputs.row(p["dests"], p["weights"])
        return call


async def capture(scores, state):
    """Supply the real SDK intent with two inert test doubles."""
    import bittensor as bt

    ids, amounts = zip(*scores)
    intent = bt.SetWeights(netuid=CONTEXT["netuid"], mechid=CONTEXT["mechid"],
                           uids=list(ids), weights=list(amounts))
    await intent.build(state, IDENTITY)
    if state.captured is None:
        raise ValueError("Missing SDK call")
    return state.captured


def gateway(scores, *, broken):
    """Example gateway serialization. Replace this with your pre-request payload."""
    ids, amounts = zip(*scores)
    encoded = outputs.sdk_expected(ids, amounts, max_weight_limit=CAP)
    if broken:
        # The structural check passes even though the values now have new owners.
        return outputs.row(sorted(encoded["uids"]), encoded["weights"])
    return outputs.row(*zip(*sorted(zip(encoded["uids"], encoded["weights"], strict=True))))


async def exercise():
    if version("bittensor") != "11.3.15":
        raise RuntimeError("Install the SDK pinned in requirements-live.txt")
    import bittensor as bt

    expected = reference(INPUT, CAP)
    sdk = await capture(INPUT, OfflineState(CAP))
    packets = {}
    for name, broken in (("bad", True), ("fixed", False)):
        packets[name] = outputs.packet(CONTEXT, expected, require=["gateway", "sdk"],
                                       observed={"gateway": gateway(INPUT, broken=broken), "sdk": sdk})

    # Remove the cap for this negative control. Two entries at 40% would
    # trigger a uniform redistribution, masking the tiny score.
    short = OfflineState(65535)
    try:
        await capture([(5, 1), (19, 1e-6)], short)
    except bt.ChainError as exc:
        if (short.captured is not None or exc.code.name != "INVALID_ARGUMENT"
                or "only 1 are nonzero" not in str(exc)):
            raise
        return packets, str(exc)
    raise RuntimeError("SDK accepted a row below the required count")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, help="Write bad.json and fixed.json to a NEW folder")
    args = parser.parse_args()
    packets, reason = asyncio.run(exercise())
    for name, packet in packets.items():
        report = outputs.check(packet)
        wanted = ["BLOCK" if name == "bad" else "PASS", "PASS"]
        if (report["status"] != wanted[0] or
                [item["status"] for item in report.get("stages", [])] != wanted):
            raise RuntimeError(f"Unexpected {name} result: {report.get('code')}")
        print(f"{name}  gateway {wanted[0]}  sdk PASS  verdict {report['status']}")
    print("SDK stopped before compose:", reason)
    if args.out:
        args.out.mkdir(parents=True, exist_ok=False)
        for name, data in packets.items():
            outputs.write(data, args.out / f"{name}.json")
        print("Wrote bad.json and fixed.json in", args.out)


if __name__ == "__main__":
    try:
        main()
    except (ImportError, RuntimeError, ValueError, OSError) as exc:
        sys.exit(f"SDK exercise failed: {exc}")
