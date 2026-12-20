# SN64 · Chutes weight conversion

**Finding.** Two encoders can consume identical scores and produce different stored weights. On one public Chutes score read, 12 out of 15 expected storage integers differed from direct SDK normalization. Their normalized row distributions differed by only **0.004399%** in total variation. The difference matters for exact reproduction. It does not demonstrate a faulty validator, lost earnings or a failed transaction.

## Repeat the offline comparison

From the project root with Python 3.10+ and Node 22+, run these commands individually. The first uses Python to write the patch exclusively as UTF-8 on all systems, including older Windows PowerShell.

```sh
python -B tools/chutes.py --out chutes-patch.json
node cli.mjs check fixtures/finney-64-9756403.json --candidate chutes-patch.json --format json
python -B -m unittest discover -s tests -p "test_chutes.py" -v
```

For pipelines, `python -B tools/chutes.py` prints the patch on stdout. Select another included voter with `--validator UID`. The default is UID 252. Use a new output name on each run. Import [the SN64 snapshot](../fixtures/finney-64-9756403.json) into the browser first and then import the patch.

The offline test treats previously normalized voting rows as **proxy scores**. It checks whether re-encoding a published distribution can act as a no-op. It never assumes these inputs were the original miner scores. The saved mechanism 0 snapshot represents settlement 9,756,403, with public weights and prior stake from 9,756,402.

| Measurement | Result |
|---|---:|
| Voters tested separately | 13 |
| Positive edges | 195 |
| Storage integers changed by re-encoding via Chutes, compared with direct SDK normalization | 147 |
| Positive targets lost in those rows | 0 |
| Changed integers for UID 252 | 12/15 |
| UID 252 modeled miner incentive TV, holding all other rows fixed | 0.0002057641% |
| Default gate | PASS |

For the 195 included edges, direct SDK re-encoding reproduced the actual Weight integers read separately from Finney at 9,756,402. We also executed the reviewed Chutes quantization function alone against all 13 proxy rows, filling missing targets with zero. The independent adapter agreed on every intermediate integer. The tests pin UID 252’s intermediate and final outputs and count differences across all rows. Use the CLI JSON for the small changes that disappear on a rounded display.

## Trace an actual API read

With the [optional Bittensor SDK](live.md), run `python -B tools/chutes.py --live`. It fetches [the official public score endpoint](https://api.chutes.ai/miner/scores) and two Finney registry states through the archive client. It prints an aggregate diagnostic only. No API response, miner identities or participant-level scores are included in the distribution. Treat current results separately from the offline example.

* The [Chutes scoring guide](https://chutes.ai/docs/miner-resources/scoring/) describes the cached score feed. The adapter verifies that the published score for each entry agrees with its reported compute units, including the all-zero equal-share fallback. It rejects partial maps, nonfinite values and unrecognized or changed registrations. Public hotkeys are transient join keys.
* For each score, UID and registration block must agree between the pinned SN64 settlement and the most recent finalized height with a finalized successor. The pinned hash is checked against the saved snapshot. This protects an old replay from accidentally reusing a UID for a different participant. Cached scores have no authoritative block number. Checking two endpoints cannot establish the exact state at scoring time.
* At HTTP Date 2026-12-19 13:07:53 UTC, all 15 scores had consistent identities at blocks 9,756,403 and 9,756,765. Their compute-unit conversion agreed with the public scores. The upstream function and adapter emitted identical intermediary integers. At 13:10:45 UTC, `--live` repeated the comparison with registry block 9,756,779. Both comparisons had 12 differing storage integers and 0.00439892693% row TV relative to the SDK route. The latter number describes a single vote row. The offline example's incentive TV concerns the entire subnet.
* A schema change, a missing identity, a changed registration, a timeout or a pruned archive read produces exit 2. Inspect the public endpoint, archive availability and schema before retesting. A changed participant set calls for a new aligned snapshot. Never infer a pass from an unavailable source. The online check assumes the unrestricted cap and no additional processing. It submits no transactions and cannot predict acceptance.

## Implementation, source checks and compatibility

1. [Chutes API](https://github.com/chutesai/chutes-api/tree/3b5609f42f84e29dea374382ef1fa95b0fda329c) is the published SN64 API and validator repository. GitHub reported the repository archived, with the inspected main tip dated 2026-09-03. Its [MIT license](https://github.com/chutesai/chutes-api/blob/3b5609f42f84e29dea374382ef1fa95b0fda329c/LICENSE) and [Python 3.10–3.12 manifest](https://github.com/chutesai/chutes-api/blob/3b5609f42f84e29dea374382ef1fa95b0fda329c/pyproject.toml) were checked. Production code may have evolved. The [scoring implementation](https://github.com/chutesai/chutes-api/blob/3b5609f42f84e29dea374382ef1fa95b0fda329c/metasync/shared.py#L50-L121) and [UID ordering](https://github.com/chutesai/chutes-api/blob/3b5609f42f84e29dea374382ef1fa95b0fda329c/metasync/sync_metagraph.py#L32-L67) informed the validation and in-memory join.
2. For the isolated comparison we used the constant `U16_MAX = 65535` and [only the pure function on lines 19–44](https://github.com/chutesai/chutes-api/blob/3b5609f42f84e29dea374382ef1fa95b0fda329c/metasync/set_weights_on_metagraph.py#L19-L44) with CPython 3.14.2. To repeat, take those reviewed lines from the pinned revision into an isolated local module with the constant. Compare the returned ID-value pairs against `submission(scores)` using the 256 ascending IDs and missing scores filled with 0.0. No upstream startup, database, wallet, service image or transaction code is imported. [The adapter](../tools/chutes.py) independently implements the mathematical conversion. Divide by total score, truncate each fraction times 65,535 and drop zero entries. It refuses empty and incomplete distributions, unlike a permissive raw conversion.
3. The maintained [Subtensor Yuma write path](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/pallets/subtensor/src/subnets/weights.rs#L1242-L1269) then scales the largest integer to 65,535. We independently model its [I32F32 operation order](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/pallets/subtensor/src/epoch/math.rs#L77-L129), including division before multiplication for peaks above 32,768 and [nearest rounding with positive ties up](https://docs.rs/substrate-fixed/latest/substrate_fixed/types/type.I32F32.html#method.round). The stored row is passed to [the bridge](../tools/bridge.py) via `emitted=True` so the generic scoring path cannot quantize the values again. This models one transformation under the inspected runtime. It does not execute the Rust pallet.
4. The maintained Apache-2.0 [Python SDK](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/sdk/python/bittensor/intents/weights.py) scales directly by the largest input score before rounding. That is a useful control. The [SDK read path](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/sdk/python/bittensor/reads/weights.py#L30-L47) returns fractions and omits the original integer scale. To check the stored values separately in a trusted SDK client use `client.at(9756402).query_map(st.SubtensorModule.Weights, [64])` with `from bittensor._generated import storage as st`. That internal binding is version-specific to the tested SDK and is unnecessary for regular use.
