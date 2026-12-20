# SN51 Lium · test the positive-weight floor

**A zero in the stored incentive column can coexist with positive emission.** A release review that labels every such UID as unpaid would misclassify 94 of the 97 UID–block records below. This is an interpretation and integration issue. It does not establish a validator bug, an unpaid miner or a payment guarantee.

## Observed on Finney

We used the four published SN51 mechanism 0 [paired settlements](live.md). For each block E, take the union of target UIDs with a positive vote in the prepared matrix. Filter this set to targets with a recorded zero incentive. Read `metagraph.neurons[].emission.amount` at E separately via the official SDK. The [additional fixture](../fixtures/lium-emissions.json) stores these observations in `[UID, emission.amount]` order. Read-only rechecks confirm the Finney genesis, the saved block hashes, SDK emission values and the selected raw votes. The source of the observations is the public chain.

| Settlement E | Zero incentive with votes | Positive emission among these | Positive modeled incentive below 1/65535 | Of those, full support |
|---|---:|---:|---:|---:|
| [9706016](../fixtures/finney-51-9706016.json) | 25 | 25 | 25 | 25 |
| [9749216](../fixtures/finney-51-9749216.json) | 29 | 28 | 28 | 28 |
| [9756056](../fixtures/finney-51-9756056.json) | 22 | 21 | 21 | 18 |
| [9756416](../fixtures/finney-51-9756416.json) | 21 | 20 | 20 | 20 |
| Total | 97 | 94 | 94 | 91 |

Each row counts observations. UIDs can repeat across epochs. The group with positive continuous replay and zero stored incentive exactly matched the group with positive observed emission in this subset. Weightshift never takes emission as an input to that calculation.

For example, at block 9,756,416 all eight included SN51 voters assigned raw weight **1** to UID 2. The JS model gives UID 2 approximately **0.001249584%** of continuous incentive. That is less than a single u16 unit (about 0.001525902%). The stored incentive is zero, and the SDK returned **0.002046543** for `emission.amount`. These fields have different semantics and units. An emission field alone cannot establish a net payout or a future registration decision. See the [runtime incentive conversion](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/pallets/subtensor/src/epoch/run_epoch.rs#L1243-L1247).

## Reproduce locally

The first three commands run offline using Node 22+ and Python 3.10+. The test runs the actual CLI on the four frozen snapshots. The example below also runs the included Lium functions on a constructed change. Use a fresh output file in a POSIX shell or PowerShell 7+.

```sh
python -B -m unittest discover -s tests -p "test_lium.py" -v
python -B tools/lium.py > lium-patch.json
node cli.mjs check fixtures/finney-51-9756416.json --candidate lium-patch.json
```

With the [optional SDK](live.md) installed, run the following read-only command. It queries the archive, writes no files and needs no keys. Success returns 0. Read failures and differences return 2. Use the separate `tools/live.py 51 --verify FILE` to independently recheck a complete settlement matrix.

```sh
python -B -X utf8 tools/lium.py --verify-chain
```

## Interoperability test on a proposed change

The default [adapter](../tools/lium.py) gives the [four original Lium helper functions](https://github.com/Datura-ai/lium-io/blob/86275b1d6d912ca23da5f3789ea2ab9bac34dbee/neurons/validators/src/clients/subtensor_client.py#L104-L190) the public UID 3 row from block 9,756,416 as a proxy for processed scores. We **assume** UID 5 is newly eligible and assign the donor role to UID 47 per the [upstream configuration](https://github.com/Datura-ai/lium-io/blob/86275b1d6d912ca23da5f3789ea2ab9bac34dbee/neurons/validators/src/core/config.py#L259-L263). Eligibility and the change are simulated. The exercise makes no claim about actual executor history.

1. Lium's conversion protects a positive sub-unit vote from rounding down to zero. For the micro-test `[1, 0.000001, 0]`, it emits `[65535, 1]`. Generic SDK normalization alone emits `[65535]`. Omitting the upstream conversion drops a real policy rule.
2. The additional eligibility floor transfers one raw unit from UID 47 to UID 5. This produces a 92-entry pre-submission row with maximum 65,534. The [report is assembled before submission](https://github.com/Datura-ai/lium-io/blob/86275b1d6d912ca23da5f3789ea2ab9bac34dbee/neurons/validators/src/clients/subtensor_client.py#L904-L980).
3. The [SDK used by Lium](https://github.com/RaoFoundation/bittensor/blob/b9af04ad3452dde398460d464598837313226101/bittensor/core/extrinsics/weights.py#L73-L80) normalizes the row again. Treating those integers as already emitted loses this step. The maximum returns to 65,535. The normalized row now differs from the re-encoded baseline only by `[5, 1]`.
4. The default Weightshift gate returns PASS. Movement is **0.00083882%**. UID 5 now has 67.12% support and a positive modeled share still below one stored unit. A positive floor can survive vote quantization even when the final incentive integer remains zero.

## Use with a local validator

For a local, authorized pre-submission report, supply a snapshot at exactly `current_block`. Use the **submitting validator's** UID at that height. The caller resolves identity. This command cannot infer the voter from a public identifier or establish report authenticity.

```sh
python -B tools/lium.py --report local-report.json --snapshot same-block.json --validator 3 > row.json
node cli.mjs check same-block.json --candidate row.json
```

The report requires integer `netuid` (51), `current_block` and `version_key` plus parallel arrays `uids` and `weights` of positive u16 weights paired with registered target UIDs. The adapter preserves pair order, checks block identity and rejects repeated or unknown UIDs. It emits a v1 replacement patch with no wallet or report metadata. The version key is type-checked only. The report time precedes inclusion and can precede reveal by an epoch or more. A subsequent settled block cannot be substituted. Do not change a height by hand.

For a local scorer, call `tools.lium.floor_patch(snapshot, validator, processed, eligible, burners)` with a UID-to-fraction dictionary after upstream preprocessing, a set of eligible UIDs and a set of donor UIDs. The wrapper rejects a partial floor if the donor runs out of weight. The included functions use local UID placeholders where the production code compares hotkeys. These adapters assume the already processed, unrestricted post-floor SDK path and cannot validate submission, rate limits, identity, stake changes or future inclusion.

## Source, compatibility and reuse

* [Datura-ai/lium-io](https://github.com/Datura-ai/lium-io/tree/86275b1d6d912ca23da5f3789ea2ab9bac34dbee) is the actively maintained SN51 GPU marketplace validator. The reviewed revision dated 2026-12-18 declares [Python 3.11–3.12 and Bittensor 10.5.0](https://github.com/Datura-ai/lium-io/blob/86275b1d6d912ca23da5f3789ea2ab9bac34dbee/neurons/validators/pyproject.toml). Its [MIT license](https://github.com/Datura-ai/lium-io/blob/86275b1d6d912ca23da5f3789ea2ab9bac34dbee/LICENSE) is preserved in the adapter. The four unchanged, dependency-free helpers run in offline CI. No validator daemon, hardware checks, wallet or network submission logic is loaded.
* [Bittensor v10.5.0](https://github.com/RaoFoundation/bittensor/blob/b9af04ad3452dde398460d464598837313226101/bittensor/utils/weight_utils.py#L440-L475) is the archived, [MIT-licensed](https://github.com/RaoFoundation/bittensor/blob/b9af04ad3452dde398460d464598837313226101/LICENSE) normalization reference. A local comparison isolated `convert_uids_and_weights`, `convert_weights_and_uids_for_emit` and `convert_and_normalize_weights_and_uids` with NumPy 2.4.4 and `U16_MAX=65535`. Calling them on the constructed floor report gave the same 92 pairs as [v11.3.15](https://pypi.org/project/bittensor/11.3.15/) `bittensor.intents.weights.normalize` and the standard-library bridge. This checked these particular functions and rows. The full v10 package was neither installed nor bundled. The program's live reads use the maintained Apache-2.0 v11 SDK.
* The [community auditor](https://github.com/Datura-ai/sn51-auditor/blob/8747140bece10a6a79f871d0c81909cb06bc0bae/auditor.py) illustrates the payload boundary but initializes wallets at module scope. Its reviewed head dates to 2025-09-15 with no root license found. No auditor code was imported or reused. All release fixtures derive from Finney, with constructed scores in tests. The [separate Lium data license](https://lium.io/data-license) governs platform feeds. No platform reports or derived service data are included. No affiliation or endorsement is implied.
