"""Read-only Bittensor v11 adapters for Weightshift. See docs/integration.md."""

from collections.abc import Mapping
from datetime import datetime, timezone
from math import isfinite
from operator import index

U16 = 65535


def _integer(value, label, maximum=U16):
    """Accept integer scalars (including array libraries) without truncating floats."""
    try:
        if isinstance(value, bool):
            raise TypeError
        result = index(value)
    except TypeError as error:
        raise ValueError(f"{label} must be an integer") from error
    if not 0 <= result <= maximum:
        raise ValueError(f"{label} must be between 0 and {maximum}")
    return result


def _block(value):
    return _integer(value, "block", 2**53 - 1)


def _netuid(value):
    result = _integer(value, "netuid")
    if result == 0:
        raise ValueError("root network is outside this model")
    return result


def _number(value, label, maximum=float("inf")):
    try:
        if isinstance(value, (str, bytes, bool)):
            raise TypeError
        result = float(value)
    except (TypeError, ValueError, OverflowError) as error:
        raise ValueError(f"{label} must be numeric") from error
    if not isfinite(result) or result < 0 or result > maximum:
        raise ValueError(f"{label} is out of range")
    return result


def _uid_map(mapping):
    """JSON round trips turn integer keys into strings."""
    if not isinstance(mapping, Mapping):
        raise ValueError("expected a mapping keyed by UID")
    result = {}
    for key, value in mapping.items():
        if isinstance(key, str) and key.isascii() and key.isdigit():
            key = int(key)
        uid = _integer(key, "UID")
        if uid in result:
            raise ValueError(f"duplicate UID {uid}")
        result[uid] = value
    return result


def snapshot_from_metagraph(mg, weights, *, kappa=None, min_stake=0):
    """Adapt a v11 Metagraph and its same-block weights read for mechanism 0.

    kappa overrides the raw u16 threshold as a fraction. min_stake uses the
    same units as total_stake.amount. No RPC, hotkey or axon is exported.
    """
    if mg is None or not hasattr(mg, "neurons"):
        raise ValueError("expected a Bittensor v11 Metagraph with neurons")
    if mg.mechid != 0:
        raise ValueError("snapshot version 1 supports mechanism 0 only")
    block = _block(mg.block)
    netuid = _netuid(mg.netuid)
    if kappa is None:
        raw = _integer(mg.raw.get("kappa"), "mg.raw['kappa']")
        # Match tools/capture.py's treatment of the two nearest half-values.
        kappa = 0.5 if raw in (32767, 32768) else raw / U16
    kappa = _number(kappa, "kappa", 1)
    if kappa < 0.000001:
        raise ValueError("kappa must be at least 0.000001")
    threshold = _number(min_stake, "min_stake")
    rows = _uid_map(weights)
    miners, validators, registered = [], [], {}
    for neuron in mg.neurons:
        uid = _integer(neuron.uid, "UID")
        if uid in registered:
            raise ValueError(f"duplicate neuron UID {uid}")
        registered[uid] = _block(neuron.block_at_registration)
        if registered[uid] > block:
            raise ValueError(f"UID {uid} registration is newer than the snapshot")
        miners.append({"uid": uid, "incentive": _number(neuron.incentive, "incentive", 1)})
    unknown = rows.keys() - registered.keys()
    if unknown:
        raise ValueError(f"unknown voter UID {min(unknown)}")
    for neuron in mg.neurons:
        owner = bool(mg.owner_hotkey) and neuron.hotkey == mg.owner_hotkey
        if not neuron.active or not (neuron.validator_permit or owner):
            continue
        stake = _number(neuron.total_stake.amount, "stake")
        if stake == 0 or (stake < threshold and not owner):
            continue
        uid = int(neuron.uid)
        updated = _block(neuron.last_update)
        if updated > block:
            raise ValueError(f"UID {uid} updated after the snapshot")
        edges = []
        for target, value in sorted(_uid_map(rows.get(uid, {})).items()):
            if target not in registered:
                raise ValueError(f"unknown target UID {target} in row {uid}")
            value = _number(value, "weight", U16)
            # A recycled UID cannot inherit its predecessor's score.
            if value > 0 and updated > registered[target]:
                edges.append([target, value])
        row = {"uid": uid, "stake": stake, "weights": edges}
        if owner:
            row["owner"] = True
        validators.append(row)
    if not validators:
        raise ValueError("no active permitted validators with eligible stake")
    if not any(row["weights"] for row in validators):
        raise ValueError("no usable weights for active validators at this block")
    return {
        "version": 1, "netuid": netuid, "name": mg.name or f"SN{netuid}",
        "block": block, "capturedAt": datetime.now(timezone.utc).isoformat(),
        "source": "Bittensor SDK v11, metagraph + weights (mechanism 0)",
        "kappa": kappa, "miners": miners, "validators": validators,
    }


def candidate(snapshot, validator_uid, uids=None, weights=None, *,
              emitted=False, max_weights_limit=U16, min_allowed_weights=0):
    """Make one row replacement from a score mapping or parallel sequences.

    emitted=True preserves the caller's already quantized u16 values.
    Otherwise score magnitudes are relative. An explicit restrictive cap uses
    the installed SDK to match its clipping policy without reimplementing it.
    """
    if snapshot.get("version") != 1 or snapshot.get("mechid", 0) != 0:
        raise ValueError("expected snapshot version 1, mechanism 0")
    if snapshot.get("metadata", {}).get("mechid", 0) != 0:
        raise ValueError("snapshot metadata must refer to mechanism 0")
    validator = _integer(validator_uid, "validator UID")
    if validator not in {v["uid"] for v in snapshot["validators"]}:
        raise ValueError(f"unknown validator UID {validator}")
    if isinstance(weights, Mapping):
        if uids is not None:
            raise ValueError("omit uids when passing a weight mapping")
        mapping = _uid_map(weights)
        targets = sorted(mapping)
        values = [mapping[target] for target in targets]
    else:
        if uids is None or weights is None:
            raise ValueError("provide both uids and weights, or a weight mapping")
        targets = [_integer(uid, "UID") for uid in uids]
        values = list(weights)
    if len(targets) != len(values):
        raise ValueError("uids and weights must have equal length")
    if len(set(targets)) != len(targets):
        raise ValueError("duplicate target UID")
    unknown = set(targets) - {m["uid"] for m in snapshot["miners"]}
    if unknown:
        raise ValueError(f"unknown target UID {min(unknown)}")
    cap = _integer(max_weights_limit, "max_weights_limit")
    minimum = _integer(min_allowed_weights, "min_allowed_weights")
    self_only = targets == [validator]
    if emitted:
        if cap != U16:
            raise ValueError("already emitted weights cannot be clipped twice")
        integers = [_integer(x, "emitted weight") for x in values]
    else:
        scores = [_number(x, "score") for x in values]
        if not any(scores):
            raise ValueError("no positive scores to submit")
        if cap < U16 and not self_only:
            try:
                from bittensor.intents.weights import clip_to_max_weight
            except ImportError as error:
                raise ValueError(
                    "restrictive clipping requires SDK v11 or precomputed emitted=True weights"
                ) from error
            scores = clip_to_max_weight(scores, cap / U16)
        # Match v11 normalize: use the largest score as divisor and ties to even.
        peak = max(scores)
        integers = [round((score / peak) * U16) for score in scores]
    edges = [[uid, value] for uid, value in zip(targets, integers) if value]
    if not self_only and len(edges) < minimum:
        raise ValueError(f"need {minimum} nonzero weights after quantization, got {len(edges)}")
    return {
        "version": 1, "netuid": _netuid(snapshot["netuid"]),
        "block": _block(snapshot["block"]),
        "rows": [{"uid": validator, "weights": edges}],
    }
