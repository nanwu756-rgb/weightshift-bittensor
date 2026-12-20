# Reproduce twelve Finney settlements

> This guide covers the [impact lab](../lab.html). For the v2 recipient check use [the packet and action reference](integrity.md), [SDK capture](capture-v11.md) and [mainnet evidence](observe.md).

**Result.** For these 12 paired settlements, the replay reproduced **3,072 of 3,072** stored miner incentive values at u16 precision. That includes **397 of 397 nonzero records**. Across the same files, 134 public validator rows and 134 constructed clipping cases matched the official SDK's weight conversion. These are historical comparisons over three selected subnets. Several observations repeat the same distribution.

[Open the offline Mainnet tab](../lab.html) · [Adapter contract](settlement.md) · [Single-operator example](topk.md) · [Source code](../tools/live.py)

## Offline audit

Run from the project root on Node 22+. No install or account is required.

```sh
node tools/audit.mjs
node tools/audit.mjs --json
node tools/audit.mjs fixtures/finney-51-9756416.json
node --test tests/settled.test.mjs
```

The [audit](../tools/audit.mjs) checks file shape, chain identifiers, block boundaries, finalized successors, the u16 scale of observations and parity counts. It then recomputes differences locally. The regression test checks this release's measurements and a negative control that alters one recorded integer. Replacing all observed incentives with zeros and removing metadata leaves the model outputs unchanged. An offline comparison cannot authenticate a node response. Use the network command below to re-read a file.

## Network verification

Use a clean environment with the [official Bittensor package](https://pypi.org/project/bittensor/11.3.15/) and [native core](https://pypi.org/project/bittensor-core/0.1.22/). A Linux x86-64 example using the published wheel follows. The actual capture host was Windows, detailed below. The [manual CI job](../.github/workflows/finney.yml) passed on a [hosted Linux runner](ci.md), including a pinned settlement on each of the three subnets and the historical comparison. It uses the unmodified published native wheel.

```sh
python3.12 -m venv .venv
. .venv/bin/activate
python -m pip install --only-binary=bittensor-core -r requirements-live.txt
python -m pip check
python tools/live.py 51 --verify fixtures/finney-51-9756416.json
python examples/mainnet.py
```

The last command also needs Node 22+. It exercises the complete [single-validator example](topk.md) using two SDK-normalized proposals and the historical weight limits. It fails on an unexpected verdict.

To verify all selected heights using Bash, stop at the first read failure.

```sh
for file in fixtures/finney-*.json
do
  name=${file##*/}
  id=${name#finney-}
  python tools/live.py "${id%%-*}" --verify "$file" || exit 2
done
```

Read the latest completed epoch, an exact historical settlement, or a single observation. Each output must have a new name. The last command demonstrates an unpaired observation.

```sh
python tools/live.py 64 --out latest.json
python tools/live.py 51 --block 9756416 --out sn51.json
node tools/audit.mjs sn51.json
python tools/live.py 64 --network finney --observe --out now.json
```

- The required positional argument is a non-root subnet ID. The default network preset is `archive`. Use `finney` for recent data within node retention. Both are checked against the same Finney genesis. The client disables fallback endpoints and indefinite retries.
- By default the command selects the most recent mechanism step behind the finalized head and checks `LastYumaStepBlock`. An explicit `--block` must be a settlement with a finalized successor. `--observe` instead captures a single height, defaulting to finalized head minus one. `--out` omission writes JSON to stdout.
- `--verify FILE` checks a saved settlement by querying the recorded height. It compares the full reproducible record, including the weight boundary and the preceding incentive column. See [the four run-dependent fields](settlement.md#recheck-a-saved-settlement). It cannot be combined with `--observe`, `--out` or `--block`. Success exits 0. Invalid files, unsupported inputs, read errors and mismatches exit 2.
- On a timeout, retry the same pinned height. For a pruned block select `archive`. A network failure gives no result. Never infer a pass from cached JSON. A historical runtime difference can also make the SDK unable to decode a read.
- Import the resulting snapshot into the browser, or add reviewed settlement files as `fixtures/finney-NETUID-BLOCK.json` and run `node build.mjs`. The installed release tests deliberately pin the twelve shipped results. Refresh those expectations explicitly if changing the dataset. The standalone page makes no network requests.

## Measurement record

The [historical comparison](history.md) adds a separate thirteenth snapshot to inspect the largest observed transition. `node tools/audit.mjs` continues to measure the original twelve. Its JSON now includes `belowUids`, `below` and `belowPercent` for positive modeled shares that truncate to the recorded zero u16 value. Across four SN51 boundaries all 94 such UID–epoch records showed positive SDK emission. [What these fields mean](lium.md).

Captured 2026-12-19 UTC through `bittensor.SyncClient`. The selection was SN8, SN51 and SN64, the same subnets as the original indexed examples. For each subnet take the latest available settled E at the first read, the previous actual step, E−7,200 and E−50,400. The latter two are approximately one day and one week earlier. All twelve qualified and were retained. Each pair changes from E−1 to E within a single runtime version. Each resulting file was verified again with `--verify`. Headers, read-time head, matrix digest, SDK versions and warnings are in `metadata.chain` and `metadata`. The provider is trusted for history. No independent consensus proof is claimed.

| Subnet | E | Runtime | Nonzero matches | Continuous TV % | Carry TV % | SDK matches |
|---|---:|---:|---:|---:|---:|---:|
| SN8 | [9706059](../fixtures/finney-8-9706059.json) | 502 | 18/18 | 0.104556 | 0 | 24/24 |
| SN8 | [9749259](../fixtures/finney-8-9749259.json) | 508 | 18/18 | 0.132730 | 0 | 24/24 |
| SN8 | [9756099](../fixtures/finney-8-9756099.json) | 600 | 18/18 | 0.132708 | 0 | 24/24 |
| SN8 | [9756459](../fixtures/finney-8-9756459.json) | 600 | 18/18 | 0.132708 | 0 | 24/24 |
| SN51 | [9706016](../fixtures/finney-51-9706016.json) | 502 | 58/58 | 0.062242 | 0.643782 | 18/18 |
| SN51 | [9749216](../fixtures/finney-51-9749216.json) | 508 | 65/65 | 0.075592 | 7.150852 | 16/16 |
| SN51 | [9756056](../fixtures/finney-51-9756056.json) | 600 | 71/71 | 0.069856 | 1.352828 | 16/16 |
| SN51 | [9756416](../fixtures/finney-51-9756416.json) | 600 | 71/71 | 0.065420 | 2.331357 | 16/16 |
| SN64 | [9706003](../fixtures/finney-64-9706003.json) | 502 | 15/15 | 0.002989 | 0.553953 | 28/28 |
| SN64 | [9749203](../fixtures/finney-64-9749203.json) | 508 | 15/15 | 0.002864 | 0.418142 | 26/26 |
| SN64 | [9756043](../fixtures/finney-64-9756043.json) | 600 | 15/15 | 0.003927 | 0.429990 | 26/26 |
| SN64 | [9756403](../fixtures/finney-64-9756403.json) | 600 | 15/15 | 0.003418 | 0.468502 | 26/26 |

**Stored incentives.** The [runtime conversion](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/pallets/subtensor/src/epoch/math.rs#L21-L55) and [epoch write path](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/pallets/subtensor/src/epoch/run_epoch.rs#L1243-L1247) motivated comparing `floor(model × 65535)` with `round(SDK fraction × 65535)` at each UID. Rounding here recovers the stored integer from its SDK fraction. The audit also checks that those observed fractions are on the u16 grid. A floating-point simulation can diverge from runtime fixed-point arithmetic.

**Continuous TV.** Compare the untruncated model distribution with normalized recorded fractions. TV in percent equals 50 times the sum of absolute share differences. Truncation discards small amounts at many UIDs, so a nonzero continuous distance can coexist with exact integer matches. **Carry TV** replaces model output by normalized incentives already visible at E−1. Continuous replay is closer in all eight SN51 and SN64 observations. SN8's recorded distribution was unchanged over each boundary, giving carry a zero gap in all four. These are retrospective comparisons. Settled activity and, for commit-reveal subnets, revealed E weights would be unknown in advance.

**SDK conversion.** Compare the bridge's output for each public row with `bittensor.intents.weights.normalize`. For eligible rows with at least three targets, deliberately enlarge the first weight and set a 32768/65535 cap. Both routes call the SDK's clipping helper. This checks integration and quantization, without independently validating the clipping routine. These 268 checks exclude an additional [SN64 observation at 9756625](../fixtures/observation-64-9756625.json), read using the ordinary `finney` preset with a further 13 public and 13 constrained cases.

## Windows build used for these reads

The machine ran CPython 3.14.2 with the unmodified Python SDK 11.3.15 and a local build of native core 0.1.22 from the official source archive. Its published wheels target Linux and macOS. A default Windows build reached a Unix-only RISC Zero host dependency. The successful build enabled `ledger` and `pyo3/extension-module` with default features off. **The optional local wallet migration prover (`pq-prover`) was excluded.** No part of this tool exercises wallet migration, signing or transactions.

The source archive SHA-256 was `bcbcd3cb4d49e602e9f74cb84f1cfef6b6fdcd75a64a9768c2d8d47039d5c2d4`. Build inputs included Rust 1.96.0, MSVC 14.44, Maturin 1.16.0, and dynamically linked OpenSSL 3.5.10 for win-64 from conda-forge. The build used a checked Cargo lockfile and local vendor directory, `OPENSSL_STATIC=0`, `OPENSSL_NO_VENDOR=1` and `PYO3_USE_ABI3_FORWARD_COMPATIBILITY=1`. After preparing those build inputs the command was `maturin build --offline --locked --release --no-default-features --features ledger,pyo3/extension-module --interpreter <venv-python>`. The OpenSSL DLLs were kept beside the native extension. The Python environment passed `pip check`. No compilers, binaries, DLLs, local environments or third-party source archives ship in this project.

To repeat the actual Windows read on this development machine from the project directory, use `local\sdk\Scripts\python.exe -B -X utf8 tools/live.py 51 --verify fixtures/finney-51-9756416.json`. For a new installation prefer the supported prebuilt Linux or macOS core. Use a read-only process without wallet files or secrets.
