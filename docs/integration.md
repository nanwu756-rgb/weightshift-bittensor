# Run a validator scorer through Weightshift

> This guide covers the [impact lab](../lab.html). For the v2 recipient check use [the packet and action reference](integrity.md), [SDK capture](capture-v11.md) and [mainnet evidence](observe.md).

For a Vanta `transformed_list` use [the SN8 converter](vanta.md). For a pre-submission Lium report use [the SN51 converter](lium.md). For the archived Chutes conversion use [the SN64 converter](chutes.md). The choice depends on where the values came from. Applying the generic candidate helper to an intermediate list can change the result. Run `node tools/cases.mjs` to compare every generated case against the browser's embedded inputs. The [historical test](history.md) keeps already-revealed rows unchanged.

This workflow runs in a checkout on a laptop or CI runner. The local example
uses Python 3.10+ with the standard library and the Node CLI. No wallet, RPC,
Python package installation or signing step is involved. Run commands from
the repository root.

## One change across three subnets

Suppose a scoring release retains the three largest positive scores per
validator, including every tie at the cutoff. [The example](../examples/scorer.py)
uses each snapshot's published rows as proxy scores, then requantizes the
survivors. The baseline comes from public snapshots. The change is synthetic.
The simulation says nothing about the actual plans of these validators.

```sh
python -B examples/scorer.py fixtures/sn8.json --out sn8-top3.json
node cli.mjs check fixtures/sn8.json --candidate sn8-top3.json

python -B examples/scorer.py fixtures/sn51.json --out sn51-top3.json
node cli.mjs check fixtures/sn51.json --candidate sn51-top3.json

python -B examples/scorer.py fixtures/sn64.json --out sn64-top3.json
node cli.mjs check fixtures/sn64.json --candidate sn64-top3.json --bundle sn64-case.json
```

Run each pair independently. The last two checks deliberately exit 1. The
optional bundle can be loaded in the browser even when the gate blocks.
Use new output names on reruns. Both file writers protect existing files.

| Fixture | Block | Patched rows | Peak share moved | Peak step | First blocked step | Gate |
|---|---:|---:|---:|---:|---:|---|
| SN8 | 9,756,344 | 12 | 0.159% | 2 | None | PASS |
| SN51 | 9,756,304 | 8 | 13.716% | 1 | 1 | BLOCK |
| SN64 | 9,756,364 | 13 | 60.250% | 2 | 1 | BLOCK |

These measurements use the bundled blocks and the default rollout with
largest stake first. The gate allows 5% of modeled incentive share to move,
a maximum loss of 2 percentage points per miner and zero disappearances of
miners starting at 0.1% or more. SN51 crossed both movement and disappearance
limits in its first update. SN64 crossed the movement limit on its first
update and reached peak movement on its second. Live recaptures can differ.
This is a sensitivity test for one incentive pass. It does not estimate
financial payouts, validate a live transaction or emulate future registrations.

Use `--top-k 5` to change the proposal, `--validator UID` to replace just one
voter, or omit `--out` for compact JSON on stdout. Prefer `--out` on Windows
PowerShell 5 to preserve UTF-8. The example skips empty baseline rows. A
missing requested validator, an empty selected row or an invalid K exits 2.
The Node gate returns 0 for pass, 1 for block and 2 for input errors.

## Connect your scorer

Import [the bridge](../tools/bridge.py) in an existing validator checkout
with the Weightshift repository on the Python import path. The function
returns a JSON-compatible replacement patch. Each included row replaces
its entire baseline row. Omitted validators keep their baseline weights.

```python
import json
from pathlib import Path
from tools.bridge import candidate

snapshot = json.loads(Path("fixtures/sn64.json").read_text(encoding="utf-8"))
voter = next(row for row in snapshot["validators"] if row["weights"])
uids, scores = zip(*voter["weights"])
# Substitute your scorer's target UIDs and relative scores here.
patch = candidate(snapshot, voter["uid"], uids, scores)
with open("candidate.json", "x", encoding="utf-8") as stream:
    json.dump(patch, stream, allow_nan=False)
```

```sh
node cli.mjs check fixtures/sn64.json --candidate candidate.json --format json
```

The call also accepts `candidate(snapshot, validator_uid, weights=score_map)`
where `score_map` maps UIDs to scores. A mapping may have decimal string
keys after JSON serialization. For batched proposals, concatenate the
`rows` of patches produced against the same snapshot with unique validators.
See `make_patch` in the example. Generate scores for the same registration
set as the baseline. The version 1 patch pins netuid and block and carries
no hotkeys. The bridge cannot identify a UID recycled after that block.
Some compact fixtures omit UIDs with no observed incentive or vote. Use a
full metagraph snapshot to test a new target outside a fixture.

### Score and emitted modes

| Input | Behavior |
|---|---|
| Relative scores, default | Compute `round((score / largest_score) * 65535)` with Python ties to even. Omit zero values. Reject an empty or all-zero input. |
| Restrictive subnet cap | Supply the raw u16 `max_weights_limit` and integer `min_allowed_weights` from the same block. Caps below 65535 delegate to the installed SDK v11 clipping routine before quantization. Missing SDK support fails explicitly. |
| Existing u16 vector | Use `emitted=True` with the actual integer UIDs and weights from your emission pipeline. Positive values stay unchanged. A second clipping step is rejected. |
| Empty-row simulation | `candidate(snapshot, uid, [], [], emitted=True)` explicitly clears a row in the model. This is a failure drill. The SDK rejects a zero-only submission. |

Supply both hyperparameters when testing a real subnet's conforming scorer.
The defaults of 65535 and 0 deliberately isolate the scoring experiment from
the subnet's limits. The minimum count applies after zero removal. The v11
single-self-target exception bypasses both checks in score mode. The engine
handles self-vote masking separately. Nonfinite or negative scores, unknown
or duplicate UIDs and mismatched lengths fail before a patch is produced.

If a pipeline already uses `bittensor.intents.normalize`, pass its parallel
outputs via `emitted=True`. That SDK helper only quantizes. An unrestricted
score row can also be cross-checked against an installed SDK using the
variables in the example above.

```python
from bittensor.intents.weights import normalize

out_uids, out_values = normalize(uids, scores)
assert candidate(snapshot, voter["uid"], out_uids, out_values, emitted=True) == patch
```

## Export a full v11 snapshot

The optional code below uses an existing synchronous SDK v11 client
`sub`. These two read calls use the client's configured network. The bridge
itself never contacts the network. A typed metagraph and its separate
weight matrix must describe the same block and mechanism.

```python
import json
from tools.bridge import snapshot_from_metagraph, candidate

view = sub.at(int(sub.finalized_block) - 1)
mg = view.subnets.metagraph(netuid=64, commitments=False)
if mg is None:
    raise ValueError("subnet unavailable")
rows = view.weights.weights(netuid=mg.netuid, mechid=0)
threshold = int(view.query(("SubtensorModule", "StakeThreshold")))
snapshot = snapshot_from_metagraph(mg, rows, kappa=mg.raw["kappa"]/65535, min_stake=threshold/1e9)
with open("baseline.json", "x", encoding="utf-8") as stream:
    json.dump(snapshot, stream, allow_nan=False)

# In a validator, plug in your own UID and {target_uid: score} mapping.
def local_proposal(my_uid, score_map):
    return candidate(
        snapshot, my_uid, weights=score_map,
        max_weights_limit=mg.raw["max_weights_limit"],
        min_allowed_weights=mg.raw["min_allowed_weights"],
    )
```

- The typed metagraph supplies the registrations, subnet name, block and
  `raw["kappa"]`. Version 1 handles non-root subnets and mechanism 0. The raw
  threshold is divided by 65535, with the nearest two half values interpreted
  as 0.5 to match the bundled captures. Pass `kappa=` as a fraction to override.
- The separate weights read is a nested mapping of validator UID to target
  UID to normalized fraction. The adapter also accepts raw u16 weights in
  that layout. Each stored edge must refer to a known registration. We remove
  zeros and edges whose sender's last update is at or before the target's
  registration block. The engine renormalizes each row after masking.
- This integration assumes Yuma consensus. Confirm the subnet consensus
  type first. Null consensus elects a single validator and is outside the model.
  All registered UIDs are candidate targets. Eligible voters use the SDK's
  active flag, validator permit and positive `total_stake.amount`. Pass
  `min_stake=` in those same subnet units if applying a known stake floor.
  The active owner with positive stake is exempt from permit and floor checks,
  following the [sparse Yuma path](https://github.com/RaoFoundation/subtensor/blob/main/pallets/subtensor/src/epoch/run_epoch.rs#L675-L795).
  Check the threshold and permit set at capture time. No forecast is made
  for the next activity cutoff or epoch. Missing eligible rows are treated as
  empty votes and retain their stake. A completely empty matrix is rejected.
  Ensure your provider returned all rows before accepting this assumption.
- The owner hotkey is compared in memory to set a boolean flag. The exporter
  includes no hotkeys, coldkeys, axons or commitments. The timestamp marks
  local export time. The provider and network must be verified by the caller.
  A plain weights mapping has no provenance or block field to check.
- Only weights already visible at that block are available. Pending commits,
  transaction fees, rate and version checks, registration changes, bonds and
  timelock scheduling are outside this adapter. Pending commit blocks can
  mask additional targets on chain that the model retains.

## Evidence and compatibility

Run `python -B -m unittest discover -s tests -p test_bridge.py -v`. The tests
use typed-object stand-ins, fixture data and known quantization edge cases.
The three CLI measurements above used the standard-library path.
[The live comparison](live.md) used Bittensor 11.3.15 to read Finney and
recheck 12 paired settlements. It explicitly sets the unrounded κ and the
on-chain stake threshold. The tested Windows core excluded its optional local
migration prover. No signing or transactions were exercised. For the same
one-row proposal in Python and JavaScript, see [the Top K comparison](topk.md).

| Reference | How it affected the bridge |
|---|---|
| [Official SDK migration](https://www.bittensor.com/docs/migration) and [archived v10 SDK](https://github.com/RaoFoundation/bittensor) | v11 separates the typed neuron records from the old dense weight matrix. The integration targets v11, avoiding the removed v10 utilities. |
| [v11 typed metagraph](https://github.com/RaoFoundation/subtensor/blob/main/sdk/python/bittensor/metagraph.py) and [weights read](https://www.bittensor.com/docs/query/weights) | Defined the neuron fields, separate sparse weight mapping and same-block read pattern. Raw runtime metadata alone lacks the typed record shape used here. |
| [Runtime metagraph](https://github.com/RaoFoundation/subtensor/blob/main/pallets/subtensor/src/rpc_info/metagraph.rs) and [epoch implementation](https://github.com/RaoFoundation/subtensor/blob/main/pallets/subtensor/src/epoch/run_epoch.rs) | Established the u16 hyperparameter fields and registration mask. We model the stale-edge rule independently and leave stake policy explicit. |
| [v11 weight intent](https://github.com/RaoFoundation/subtensor/blob/main/sdk/python/bittensor/intents/weights.py) and [validator guide](https://www.bittensor.com/docs/guides/validating) | Guided the independent standard-library quantization, self-target exception, minimum-count order and optional delegation of restrictive clipping. The bridge has no transaction path. |
| [SDK package metadata](https://github.com/RaoFoundation/subtensor/blob/main/sdk/python/pyproject.toml) and [license](https://github.com/RaoFoundation/subtensor/blob/main/LICENSE) | The active monorepo declares Apache-2.0 and Python 3.10 through 3.14 in the v11 development metadata inspected. SDK imports are optional. Pin your own tested v11 release for clipping and recheck the helper signature on upgrade. |
