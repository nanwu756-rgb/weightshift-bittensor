"""Build one retrospective Yuma comparison from adjacent public SDK v11 reads."""

from math import fsum, isclose
from types import SimpleNamespace

if __package__:
    from .bridge import U16, _block, _integer, _netuid, _number, _uid_map, snapshot_from_metagraph
else:  # Direct invocation of a sibling tool from the tools directory.
    from bridge import U16, _block, _integer, _netuid, _number, _uid_map, snapshot_from_metagraph


def _index(mg, *, settled):
    nodes = {}
    for n in mg.neurons:
        uid = _integer(n.uid, "UID")
        if uid in nodes or not n.hotkey:
            raise ValueError("duplicate UID or missing hotkey")
        if max(_block(n.last_update), _block(n.block_at_registration)) > mg.block:
            raise ValueError("registration or last update is later than the metagraph")
        _number(n.total_stake.amount, "stake", 1e25)
        nodes[uid] = n
    if not 1 <= len(nodes) <= 4096 or len(nodes) != mg.num_uids:
        raise ValueError("incomplete or unsupported UID set")
    # SDK v11 pads a short raw column when constructing typed neurons. Reject
    # such inputs here instead of treating unreported metrics as real zeros.
    required = ("active", "incentives") if settled else ("validator_permit", "last_update", "total_stake", "incentives")
    for field in ("block_at_registration", *required):
        if field in mg.raw and len(mg.raw[field] or []) != len(nodes):
            raise ValueError(f"truncated metagraph column {field}")
    return nodes


def _matrix(weights, nodes):
    """The SDK returns normalized fractions, with empty maps for zero rows."""
    result = {}
    for uid, row in _uid_map(weights).items():
        parsed = _uid_map(row)
        if uid not in nodes or parsed.keys() - nodes.keys():
            raise ValueError("weight row references an unknown UID")
        positive = {j: _number(w, "weight", 1) for j, w in parsed.items()}
        positive = {j: w for j, w in positive.items() if w > 0}
        if any(w < 1e-30 for w in positive.values()):
            raise ValueError("weight is below the supported replay range")
        if positive and not isclose(fsum(positive.values()), 1, rel_tol=1e-10):
            raise ValueError("expected a complete normalized SDK weight row")
        result[uid] = positive
    return result


def settled_snapshot(before, after, weights_before, weights_after):
    """Pair inputs at E-1 with outputs at E. See docs/settlement.md for caveats.

    The caller owns the pinned reads. No RPC is made and no addresses are
    persisted. Optional raw supplements are stake_threshold (rao) and
    epoch_consensus (the decoded name) from the pre-epoch state.
    """
    e = _block(after.block)
    if _block(before.block) + 1 != e or _block(before.last_step) >= e:
        raise ValueError("expected consecutive pre-epoch and settlement blocks")
    if _block(after.last_step) != e or _block(after.blocks_since_last_step) != 0:
        raise ValueError("the second block must record a mechanism settlement")
    if _netuid(before.netuid) != _netuid(after.netuid) or before.mechid != 0 or after.mechid != 0:
        raise ValueError("expected one subnet and mechanism 0")
    if before.owner_hotkey != after.owner_hotkey:
        raise ValueError("owner changed across the settlement")
    old, new = _index(before, settled=False), _index(after, settled=True)
    if old.keys() != new.keys() or any(
            n.hotkey != new[u].hotkey or n.block_at_registration != new[u].block_at_registration
            for u, n in old.items()):
        raise ValueError("UID identity or registration changed across the settlement")
    mode = before.raw.get("epoch_consensus")
    if mode is not None and mode != "Yuma":
        raise ValueError("only Yuma consensus is supported")
    raw_kappa = _integer(before.raw.get("kappa"), "kappa")
    cr = before.raw.get("commit_reveal_weights_enabled")
    if not isinstance(cr, bool):
        raise ValueError("expected commit_reveal_weights_enabled from the metagraph")
    threshold = before.raw.get("stake_threshold")
    if threshold is not None:
        threshold = _integer(threshold, "stake_threshold", 2**64 - 1)
    prior, settled = _matrix(weights_before, old), _matrix(weights_after, new)
    selected = settled if cr else prior
    # Block initialization reveals matured time locks before running Yuma.
    # A reveal does not advance LastUpdate. Later extrinsics can alter E's
    # end-of-block state, so keep pre-epoch timestamps for both paths.
    hybrid = SimpleNamespace(
        block=e, netuid=before.netuid, mechid=0, name=before.name,
        owner_hotkey=before.owner_hotkey,
        neurons=[SimpleNamespace(
            uid=u, hotkey=n.hotkey, block_at_registration=n.block_at_registration,
            validator_permit=n.validator_permit, total_stake=n.total_stake,
            last_update=n.last_update, active=new[u].active, incentive=new[u].incentive,
        ) for u, n in sorted(old.items())],
    )
    snapshot = snapshot_from_metagraph(
        hybrid, selected, kappa=raw_kappa / U16, min_stake=(threshold or 0) / 1_000_000_000)
    voters = snapshot["validators"]
    edges = sum(len(v["weights"]) for v in voters)
    if (len(voters) > 256 or edges > 150_000 or len(snapshot["name"]) > 500
            or sum(bool(v.get("owner")) for v in voters) > 1
            or any(v["stake"] < 1e-15 for v in voters)):
        raise ValueError("settlement exceeds the version 1 replay limits")
    warnings = ["End-of-block reads cannot prove the exact state inside the initialization hook."]
    if mode is None:
        warnings.append("Yuma assumed. The metagraph alone does not identify Null consensus.")
    if threshold is None:
        warnings.append("StakeThreshold unavailable. Positive stake and permit checks only.")
    if cr:
        warnings.append("Public rows at E approximate revealed votes. Pending commit masks are unavailable.")
    if after.raw.get("kappa") != raw_kappa or after.raw.get("commit_reveal_weights_enabled") != cr:
        warnings.append("Kappa or commit-reveal configuration changed. Pre-epoch values used.")
    snapshot["mechid"] = 0
    snapshot["source"] = "Bittensor SDK v11, paired mechanism 0 settlement comparison"
    snapshot["metadata"] = {
        "kind": "settlement", "inputBlock": e - 1, "settlementBlock": e,
        "previousStep": before.last_step, "blocksSinceEpoch": 0, "weightsBlock": e if cr else e - 1,
        "rawKappa": raw_kappa, "commitReveal": cr, "stakeThresholdRao": threshold,
        "epochConsensus": mode, "beforeWeightRows": len(prior), "afterWeightRows": len(settled),
        "changedWeightRows": sum(prior.get(u, {}) != settled.get(u, {}) for u in old),
        "changedPermits": sum(n.validator_permit != new[u].validator_permit for u, n in old.items()),
        "changedActive": sum(n.active != new[u].active for u, n in old.items()),
        "changedStakes": sum(n.total_stake.amount != new[u].total_stake.amount for u, n in old.items()),
        "changedLastUpdates": sum(n.last_update != new[u].last_update for u, n in old.items()),
        "eligibleValidators": len(voters), "emptyRows": sum(not v["weights"] for v in voters),
        "removedOutdatedEdges": sum(len(selected.get(v["uid"], {})) for v in voters) - edges,
        "observedIncentiveSum": fsum(m["incentive"] for m in snapshot["miners"]),
        # Paired by UID after checking identity across the boundary. This is
        # held out of the model and used for the carry-forward comparison.
        "previousIncentives": [_number(old[m["uid"]].incentive, "previous incentive", 1)
                               for m in snapshot["miners"]],
        "warnings": warnings,
    }
    return snapshot
