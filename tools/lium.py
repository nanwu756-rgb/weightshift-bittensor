"""Read-only SN51 report adapter and chain check. See docs/lium.md."""
import argparse
import json
import sys
from pathlib import Path
from types import SimpleNamespace

if __package__:
    from .bridge import _block, _integer, _netuid, _number, candidate
    from .live import _unique_object, pin
else:
    from bridge import _block, _integer, _netuid, _number, candidate
    from live import _unique_object, pin

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures"
HEIGHTS = (9706016, 9749216, 9756056, 9756416)


# Four functions copied unchanged from Datura-ai/lium-io at
# 86275b1d6d912ca23da5f3789ea2ab9bac34dbee, lines 104–190 of
# neurons/validators/src/clients/subtensor_client.py.
# MIT License
#
# Copyright (c) 2023 Opentensor
#
# Permission is hereby granted, free of charge, to any person obtaining a copy
# of this software and associated documentation files (the "Software"), to deal
# in the Software without restriction, including without limitation the rights
# to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
# copies of the Software, and to permit persons to whom the Software is
# furnished to do so, subject to the following conditions:
#
# The above copyright notice and this permission notice shall be included in all
# copies or substantial portions of the Software.
#
# THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
# IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
# FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
# AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
# LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
# OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
# SOFTWARE.
def _convert_weights_with_positive_floor(
    uids,
    weights,
) -> tuple[list[int], list[int], list[tuple[int, float]]]:
    """Max-upscale floats to u16 like bittensor's `convert_weights_and_uids_for_emit`,
    but bump u16=0 → u16=1 whenever the source float was strictly positive. SDK-zeroed
    entries (quantile/permit/max-limit exclusions) stay dropped.

    Returns (uids, weights, floored) where `floored` is a list of `(uid, original_weight)`
    tuples for entries whose float weight was positive but rounded to 0 and were lifted to 1.
    """
    uids_l = uids.tolist() if hasattr(uids, "tolist") else list(uids)
    weights_l = weights.tolist() if hasattr(weights, "tolist") else list(weights)
    if not weights_l:
        return [], [], []
    max_w = float(max(weights_l))
    if max_w <= 0:
        return [], [], []
    out_uids: list[int] = []
    out_vals: list[int] = []
    floored: list[tuple[int, float]] = []
    for u, w in zip(uids_l, weights_l):
        wf = float(w)
        if wf <= 0:
            continue
        v = round(wf / max_w * 65535)
        if v == 0:
            v = 1
            floored.append((int(u), wf))
        out_uids.append(int(u))
        out_vals.append(int(v))
    return out_uids, out_vals, floored


def _select_floor_candidates(
    uint_uids,
    miners,
    active_hotkeys: set[str],
    burn_uids: set[int],
) -> list[tuple[int, str]]:
    """Pick the hotkeys that had a live executor last cycle but are missing from the
    u16 vector. Burn uids are never candidates — they fund the floor, they don't take it.

    Returns a list of `(uid, hotkey)` tuples sorted by uid so the transfer is deterministic.
    """
    present = {int(u) for u in uint_uids}
    return sorted(
        (int(miner.uid), miner.hotkey)
        for miner in miners
        if miner.hotkey in active_hotkeys
        and int(miner.uid) not in present
        and int(miner.uid) not in burn_uids
    )


def _largest_burn_index(uids: list[int], weights: list[int], burn_uids: set[int]) -> int | None:
    """Index of the burn entry currently carrying the most u16 mass, or None when the vector has no burner."""
    burn_indexes = [ind for ind, uid in enumerate(uids) if uid in burn_uids]
    if not burn_indexes:
        return None
    return max(burn_indexes, key=lambda ind: weights[ind])


def _apply_eligibility_floor(
    uint_uids,
    uint_weights,
    miners,
    active_hotkeys: set[str],
    burn_uids: set[int],
) -> tuple[list[int], list[int], list[str]]:
    """Give one u16 unit to every live hotkey the vector dropped, taken from the largest
    burn entry so no earning miner is diluted. Builds new lists, never mutates the inputs.

    Returns (uids, weights, floored_hotkeys).
    """
    out_uids = [int(u) for u in uint_uids]
    out_weights = [int(w) for w in uint_weights]
    floored_hotkeys: list[str] = []
    for uid, hotkey in _select_floor_candidates(out_uids, miners, active_hotkeys, burn_uids):
        donor = _largest_burn_index(out_uids, out_weights, burn_uids)
        if donor is None or out_weights[donor] <= 1:
            break
        out_weights[donor] -= 1
        out_uids.append(uid)
        out_weights.append(1)
        floored_hotkeys.append(hotkey)
    return out_uids, out_weights, floored_hotkeys


# End of upstream code.


def _read(path):
    if path.stat().st_size > 6 * 1024 * 1024:
        raise ValueError("file exceeds 6 MiB")
    return json.loads(path.read_text("utf-8-sig"), object_pairs_hook=_unique_object)


def _check_snapshot(snapshot):
    if (_netuid(snapshot["netuid"]) != 51 or not _block(snapshot["block"])
            or snapshot.get("mechid", 0) != 0 or snapshot.get("version") != 1):
        raise ValueError("expected a v1 SN51 mechanism 0 snapshot")


def report_patch(snapshot, validator, report):
    """Treat the pre-submission u16 values as SDK inputs, preserving UID pairing."""
    _check_snapshot(snapshot)
    if (_netuid(report["netuid"]) != 51 or _block(report["current_block"]) != snapshot["block"]):
        raise ValueError("SN51 report and snapshot must have the same netuid and block")
    _integer(report["version_key"], "version_key", 2**64 - 1)
    uids, weights = report["uids"], report["weights"]
    if (not isinstance(uids, list) or not isinstance(weights, list)
            or not uids or len(uids) != len(weights) or len(uids) > len(snapshot["miners"])):
        raise ValueError("expected equal, nonempty UID and weight arrays within snapshot size")
    if any(_integer(w, "SN51 weight") == 0 for w in weights):
        raise ValueError("expected positive SN51 report weights")
    return candidate(snapshot, validator, uids, weights)


def floor_patch(snapshot, validator, processed, eligible, burners):
    """Use UID-only placeholders for local eligibility. No participant keys needed."""
    _check_snapshot(snapshot)
    targets = {m["uid"] for m in snapshot["miners"]}
    if not isinstance(processed, dict) or not processed:
        raise ValueError("provide processed scores as a nonempty UID map")
    uids = [_integer(k, "score UID") for k in processed]
    live = {_integer(k, "eligible UID") for k in eligible}
    donors = {_integer(k, "burn UID") for k in burners}
    if (live | donors | set(uids)) - targets:
        raise ValueError("unknown SN51 target")
    values = [_number(w, "score", 1) for w in processed.values()]
    if not any(values):
        raise ValueError("no positive scores")
    ids, vals, _ = _convert_weights_with_positive_floor(uids, values)
    miners = [SimpleNamespace(uid=uid, hotkey=str(uid)) for uid in sorted(live)]
    ids, vals, _ = _apply_eligibility_floor(ids, vals, miners, {str(u) for u in live}, donors)
    # Do not silently promise coverage if the configured donor was exhausted.
    if live - donors - set(ids):
        raise ValueError("insufficient donor weight for all requested eligibility floors")
    return candidate(snapshot, validator, ids, vals)


def example():
    """Use the pinned public row as a proxy for post-processed scores."""
    s = _read(FIXTURES / "finney-51-9756416.json")
    row = next(v for v in s["validators"] if v["uid"] == 3)
    return floor_patch(s, 3, dict(row["weights"]), {5}, {47})


def verify_chain():
    """Check four archive states and the eight raw storage values at the last height."""
    import bittensor as bt
    evidence = _read(FIXTURES / "lium-emissions.json")
    if evidence["netuid"] != 51 or tuple(x["block"] for x in evidence["observations"]) != HEIGHTS:
        raise ValueError("unexpected SN51 evidence set")
    with bt.SyncClient(network="archive", fallback_endpoints=[], retry_forever=False) as client:
        if int(client.finalized_block) <= HEIGHTS[-1]:
            raise ValueError("need finalized successor blocks")
        for saved in evidence["observations"]:
            block = saved["block"]
            s = _read(FIXTURES / f"finney-51-{block}.json")
            view, header = pin(client, block)
            if header["hash"] != s["metadata"]["chain"]["hash"]:
                raise ValueError(f"SN51 #{block} hash mismatch")
            graph = view.subnets.metagraph(netuid=51, commitments=False)
            if graph.block != block or graph.netuid != 51 or graph.mechid != 0:
                raise ValueError("metagraph mismatch")
            voted = {uid for v in s["validators"] for uid, _ in v["weights"]}
            selected = [n for n in graph.neurons if n.incentive == 0 and n.uid in voted]
            observed = sorted([n.uid, n.emission.amount] for n in selected)
            if observed != saved["zeroIncentiveWithVotes"]:
                raise ValueError(f"SN51 #{block} emission comparison changed")
            if block == HEIGHTS[-1]:
                raw = {str(v["uid"]): dict(view.query(("SubtensorModule", "Weights"),
                                                      [51, v["uid"]])).get(2)
                       for v in s["validators"]}
                if raw != saved["rawWeightForUid2"]:
                    raise ValueError("different raw weights for UID 2")
            print(f"Verified SN51 #{block} · {sum(amount > 0 for _, amount in observed)}"
                  f"/{len(observed)} voted targets with zero incentive show positive emission", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--report", type=Path, help="local Lium validator report before SDK submission")
    parser.add_argument("--snapshot", type=Path, help="same-block SN51 snapshot")
    parser.add_argument("--validator", type=int, help="voter UID at this block")
    parser.add_argument("--verify-chain", action="store_true", help="read the public Finney archive")
    args = parser.parse_args()
    custom = (args.report, args.snapshot, args.validator)
    try:
        if any(x is not None for x in custom):
            if args.verify_chain or None in custom:
                parser.error("use --report, --snapshot and --validator together without --verify-chain")
            patch = report_patch(_read(args.snapshot), args.validator, _read(args.report))
        elif args.verify_chain:
            verify_chain()
            return 0
        else:
            patch = example()
        print(json.dumps(patch, allow_nan=False, separators=(",", ":")))
        return 0
    except Exception as exc:
        print(f"SN51 check failed · {type(exc).__name__} · {str(exc)[:300]}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
