# Compare a settled Yuma epoch with its inputs

A mid-epoch snapshot mixes current votes with incentives computed at an earlier block. [tools/settlement.py](../tools/settlement.py) narrows this gap by pairing two adjacent **end-of-block** observations around a completed mechanism step. The comparison targets the stored incentive vector for mechanism 0.

## Capture contract

`settled_snapshot(before, after, weights_before, weights_after)` accepts two SDK v11 typed metagraphs and their SDK weight dictionaries. It makes no RPC calls. The result is a version 1 [replay snapshot](model.md). `block` is the settlement height E and `capturedAt` is the local conversion time in UTC. No hotkeys, coldkeys, commitments or endpoints enter the output.

Use the same network and finalized history for all reads. Check the runtime version at those blocks. Find E from `last_step`. A tempo estimate can land on a deferred or skipped step. The [node guide](https://www.bittensor.com/docs/guides/running-a-node) explains when an archive endpoint is needed.

For a Finney comparison, use [tools/live.py](../tools/live.py) with the official SDK installed. It checks the genesis hash, runtime versions and Yuma step marker, obtains the stake threshold and records block provenance. From the repository root, `python tools/live.py 64 --network archive --out settled-sn64.json` writes a new file. Use a fresh output path and omit `--observe` to keep the paired read.

## Recheck a saved settlement

Run `python tools/live.py 64 --network archive --verify settled-sn64.json` with the same project revision, Bittensor SDK and core package versions. Substitute the correct subnet and file. Verification reads the recorded height and its predecessor again. Choose an archive endpoint for blocks outside a lite node's history. The input must be a settlement up to 6 MiB. Omit `--block`, `--observe` and `--out`. The command leaves the file unchanged and exits with 0 on agreement or 2 for a failed check or read.

The verifier recomputes each matrix digest over `[netuid, block, kappa, miners, validators]`. It then compares the full reproducible record, including chain timestamps and hashes, runtime and SDK versions, parity results, identity of the subnet, epoch boundaries, the weight block, κ, stake threshold, commit-reveal mode, row counts, change statistics, incentives and every warning. Inserting or dropping a field also changes that comparison. JSON object key order and whitespace are immaterial. Array order and JSON value types matter. Duplicate keys and non-finite numbers are rejected.

Four fields belong to the individual capture run. They must still be present and plausible, but may differ between reads.

| Field | What may change |
| --- | --- |
| `capturedAt` | Local conversion time with a UTC offset |
| `metadata.chain.python` | Python interpreter version |
| `metadata.chain.preset` | `archive` or `finney`, both checked against the Finney genesis |
| `metadata.chain.finalizedAtRead` | Finalized head, which must include a successor to E |

If a recheck fails after an SDK or project change, rerun with the captured versions and inspect both results before replacing any fixture. The original matrix digest alone omits the interpretation of the votes and can be recomputed locally. The fresh RPC read supplies the independent comparison. Its reliability still depends on the provider serving the correct history. A match gives no assurance about subsequent epochs, net payouts or the four run-specific values.

The verifier uses the [standard Python JSON decoder](https://docs.python.org/3/library/json.html#repeated-names-within-an-object) and its `object_pairs_hook` to catch ambiguous inputs before the last duplicate overwrites earlier values. The [maintained CPython implementation](https://github.com/python/cpython/blob/main/Lib/json/decoder.py) ships with the supported Python versions under the [PSF license](https://docs.python.org/3/license.html). No additional parser is required. Run `python -m unittest discover -s tests -p "test_live.py" -v` to test the verifier offline, including a mocked re-read, changed capture context and changed interpretation fields.

## Using the adapter from Python

The read-only example assumes an existing synchronous SDK v11 client `sub` and a finalized block number `anchor`. Network calls take place outside the adapter.

```python
from dataclasses import replace
from tools.settlement import settled_snapshot

def compare_epoch(sub, netuid, anchor):
    current = sub.at(anchor).subnets.metagraph(netuid=netuid, commitments=False)
    e = current.last_step
    if not 0 < e <= anchor:
        raise ValueError("No completed epoch at the requested height")
    pre, post = sub.at(e - 1), sub.at(e)
    before = pre.subnets.metagraph(netuid=netuid, commitments=False)
    after = post.subnets.metagraph(netuid=netuid, commitments=False)
    w0 = pre.weights.weights(netuid=netuid, mechid=0)
    w1 = post.weights.weights(netuid=netuid, mechid=0)
    threshold = int(pre.query(("SubtensorModule", "StakeThreshold")))
    if int(post.query(("SubtensorModule", "LastYumaStepBlock"), [netuid])) != e:
        raise ValueError("Expected a confirmed Yuma step")
    extra = {**before.raw, "stake_threshold": threshold, "epoch_consensus": "Yuma"}
    return settled_snapshot(replace(before, raw=extra), after, w0, w1)
```

`stake_threshold` and `epoch_consensus` are optional supplements to `before.raw`. The example uses the global `StakeThreshold` in integer rao and confirms the Yuma step marker at E. A missing mode records a Yuma assumption. An explicit non-Yuma mode fails. A missing threshold keeps positive permitted stakes and records the omission. Weight dictionaries contain no block identifier, so callers must pin the reads.

## Which side supplies each field?

| Field | Source | Reason |
| --- | --- | --- |
| Stake, permit, owner hotkey | E−1 | The epoch uses the prior permit vector. E may already include stake changes and next-epoch permits. The SDK's `total_stake.amount` includes the root contribution. |
| Active flag | E | E records the activity computed during settlement. E−1 can still contain the preceding activity vector. |
| κ and commit-reveal toggle | E−1 | Use `raw["kappa"] / 65535`. Raw 32767 gives approximately 0.49999237. The ordinary snapshot importer rounds the central codes to 0.5. |
| Public vote rows, commit-reveal disabled | E−1 | Direct updates submitted later in E can occur after the initialization hook. |
| Public vote rows, commit-reveal enabled | E | Matured time locks reveal at initialization before coinbase. Use the resulting visible rows. |
| Last update and registration | E−1 | A reveal writes the row without advancing its activity timestamp. Drop votes with `last_update <= target_registration`. |
| Observed incentive | E | Retain the SDK fraction per UID, including owner-directed shares. This observation stays separate from the computed share. |
| Previous incentive | E−1 | Store each SDK fraction in `metadata.previousIncentives` in the exact order of `miners`. Used only in the [carry-forward comparison](live.md). |

The adapter checks subnet and mechanism identity, consecutive heights, the recorded step, stable owner and UID identities, registration blocks and completeness of relevant raw columns where available. It rejects non-normalized positive vote rows and unsupported sizes. A missing row for an eligible validator counts as empty. Its stake stays in the denominator. The [shared bridge](../tools/bridge.py) rejects inputs with no usable votes.

## Interpreting residuals

In `metadata`, `inputBlock`, `settlementBlock` and `weightsBlock` identify the observations. `changedWeightRows` counts differences in positive public vote maps. Absent empty rows and explicit zero entries are equivalent. `changedStakes`, `changedPermits`, `changedActive` and `changedLastUpdates` report changes across all UIDs. `removedOutdatedEdges` counts eligible positive votes removed by registration timing. `emptyRows` counts eligible rows left without positive votes before self-weight masking.

Compare the modeled share `q` and the observed incentive `p` by UID. Report both metrics when the observed sum is positive.

* Compute `0.5 × sum(abs(q − p / sum(p)))` for total variation between normalized distributions. The [snapshot report](validation.md) uses this convention.
* Compare `floor(65535 × q)` and `round(65535 × p)` per UID. Report the count of differing integer codes and the maximum absolute difference. This preserves the total deficit introduced by truncation. A one-code difference is possible from fixed-point arithmetic.

A wide residual calls for checking the runtime version, stake threshold, unexpired commit masks and block provenance. The rollout's policy thresholds have no bearing on the acceptable historical fit. A zero residual on one epoch cannot validate another subnet or a future block.

## Limits

* A pair of end-of-block reads cannot establish the exact state inside `on_initialize`. Same-block changes, pending commit masks, effective stake adjustments and other runtime activity may be missing from the reconstruction. The adapter only uses publicly revealed votes.
* Owner-associated incentive may be burned or recycled. Other incentive can contribute to collateral settlement. A miner's balance or net payment answers a different question. The owner self-weight exception applies only to the registered owner hotkey.
* The comparison covers one Yuma mechanism. It excludes Null consensus, distributions across mechanisms, bonds, dividends and net payouts. Check `metadata.warnings` on each result.

## Source checks and tests

The maintained [RaoFoundation Subtensor repository](https://github.com/RaoFoundation/subtensor/tree/e51a5410a594c9e9db91ea3cac66c093e0c832ce) provides the inspected [runtime spec 600](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/runtime/src/lib.rs#L340-L352). Its [Rust pallet](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/pallets/subtensor/Cargo.toml#L1-L9) and [Python package](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/sdk/python/pyproject.toml#L1-L12) declare Apache-2.0. The inspected SDK v11.3.15 package supports Python 3.10–3.14. The adapter accepts its public fields without importing the SDK.

* [Initialization hook](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/pallets/subtensor/src/macros/hooks.rs#L18-L28), [reveal order](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/pallets/subtensor/src/coinbase/block_step.rs#L20-L54) and [last-update handling](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/pallets/subtensor/src/subnets/weights.rs#L1268-L1275) determine the vote boundary.
* [Eligible stake](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/pallets/subtensor/src/epoch/run_epoch.rs#L721-L824), [κ conversion](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/pallets/subtensor/src/epoch/run_epoch.rs#L1311-L1314) and [saved terms](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/pallets/subtensor/src/epoch/run_epoch.rs#L119-L186) distinguish inputs from outputs.
* The [step marker](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/pallets/subtensor/src/coinbase/run_coinbase.rs#L643-L655) and [miner distribution](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/pallets/subtensor/src/coinbase/run_coinbase.rs#L745-L795) explain why stored incentives and net payouts differ.
* The [typed metagraph](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/sdk/python/bittensor/metagraph.py#L324-L407) and [weight reader](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/sdk/python/bittensor/reads/weights.py#L30-L49) define the two input shapes. Earlier NumPy metagraphs require a different adapter.

Run `python -m unittest discover -s tests -p "test_settlement.py" -v` from the project root. The tests use synthetic SDK-shaped records. They cover both vote boundaries, stale and empty votes, permit changes, ownership, threshold units, bad pairs, truncated columns and output privacy.

