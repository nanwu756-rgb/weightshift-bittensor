# Where the replay inputs come from

> This guide covers the [impact lab](../lab.html). For the v2 recipient check use [the packet and action reference](integrity.md), [SDK capture](capture-v11.md) and [mainnet evidence](observe.md).

Version 1.2 also includes a [historical predecessor](history.md), [public SN51 emission observations](lium.md) and [constructed Vanta vectors](vanta.md). The generated `field.json` contains example patches only. It excludes third-party service response bodies and identity maps. No signature, wallet file or participant contact information is needed.

The [official SDK dataset](live.md) supplies 12 paired Finney settlements and one direct observation. This page documents the separate three compact **indexed snapshots** (`sn8.json`, `sn51.json` and `sn64.json`) used for the original examples. The indexer reader checks that the neuron and vote rows carry one common block number. It trusts the provider for that number, the public votes and subnet parameters. Replays of all bundled files work offline.

## Measured on 2026-12-19 UTC

| File | Capture UTC | Read block | Blocks since epoch | Voters used / seen | Targets / positive observed | Positive edges | Baseline distance |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [SN64 Chutes](../fixtures/sn64.json) | 11:48:19 | 9,756,364 | 316 | 13 / 14 | 15 / 15 | 195 | 0.4023% |
| [SN8 Vanta](../fixtures/sn8.json) | 11:48:21 | 9,756,344 | 260 | 12 / 16 | 101 / 18 | 1,107 | 0.1327% |
| [SN51 lium.io](../fixtures/sn51.json) | 11:48:25 | 9,756,304 | 303 | 8 / 9 | 92 / 71 | 731 | 2.3809% |

The largest voter controls 28.58%, 47.46% and 67.13% of included stake respectively. These three cases illustrate different rollout behavior around a half-stake threshold. The provider returned one owner candidate and 256 registered neurons for each. No positive edges failed the registration check in these files. SN64 excluded one voter without the validator flag, SN8 excluded three without the flag and one inactive voter, and SN51 excluded one inactive voter. The selected inputs have no self-votes. Their block heights differ because the indexer reads subnets separately.

**Baseline distance** is the total variation distance between the unmodified replay distribution and the most recent observed incentive distribution. Divide each observed incentive by the sum of observed incentives, then take half the sum of the absolute differences. This removes the small total deficit from stored fractional values. The original observations stay in the JSON. The measure is separate from the change caused by a candidate release.

The weights may have changed after settlement. SN8 and SN51 have commit-reveal enabled with a reported one-epoch period. SN64 has it disabled. All three report tempo 360. Only revealed vectors are visible, and a pending commitment may affect additional masks. Block timing, permit approximation, stake changes, rounding and masks can all contribute to the distance. It cannot establish exact runtime parity or predict a payout.

## Repeat or refresh

Run from the project root with Python 3.10+ using only its standard library. Tested on Windows with CPython 3.14.2. The first command only prints counts. The second writes to a separate directory for review. Calls return the provider's **latest** read. Keep the original fixtures to reproduce the table.

```sh
python -B -X utf8 tools/capture.py 64
python -B -X utf8 tools/capture.py 64 8 51 --out-dir refreshed
python -B -m unittest discover -s tests -p test_capture.py -v
```

Each distinct positional argument is a subnet ID from 1 through 65535. The optional `--out-dir` creates the folder and replaces that subnet's `sn<ID>.json` atomically on success. A failed read stops the batch with exit status 1. Earlier successful files remain. For an intentional refresh of the bundled app use `--out-dir fixtures`, review the diff, regenerate all block-matched candidate rows, rerun the benchmarks and use `node build.mjs`. Regenerate the table when replacing these files.

To check baseline distances from the distributed files, use Node 22+ from the same directory.

```sh
node --input-type=module -e "
import {readFileSync} from 'node:fs'
import {validateSnapshot} from './src/check.mjs'
import {epoch} from './src/yuma.mjs'
for (const id of [64,8,51]) {
  const s = validateSnapshot(JSON.parse(readFileSync('fixtures/sn'+id+'.json','utf8')))
  const total = s.miners.reduce((n,m) => n + m.incentive, 0)
  const tv = epoch(s).miners.reduce((n,m,i) =>
    n + Math.abs(m.incentive - s.miners[i].incentive / total), 0) / 2
  console.log(id, s.block, (100*tv).toFixed(4)+'%')
}"
```

## Reading and filtering

1. [The reader](../tools/capture.py) makes two concurrent, read-only HTTPS GETs. [Subnet detail](https://docs.taoswap.org/developers/endpoints/operations/v2_subnets_retrieve/) supplies the neurons, observed incentive and hyperparameters. [Voting vectors](https://docs.taoswap.org/developers/endpoints/operations/metagraph_weights_retrieve/) supplies the full sparse rows without a top limit. The exact URLs are saved in `metadata.endpoints`. Both requests default to mechanism 0, and both responses must confirm it. On multi-mechanism subnets check the emission split yourself. Mechanism 0 can have a zero allocation.
2. Check the requested ID, each row's read block, counts, unique UIDs, matching hotkeys, stake and last-update block. Responses from different read blocks trigger up to two fresh paired requests after two and four seconds. A partial vector or failed join stops the capture.
3. Keep voters with both validator flags, positive effective stake, a stored vector and `last_update_block + activity_cutoff >= block`. The provider's `stake` already includes weighted root stake and childkey delegation in alpha units. Its `is_validator` heuristic cannot prove an active chain permit or minimum stake. A permitted validator absent from the vector endpoint or with an empty source vector can be missed. For controlled deployment reviews use the [SDK integration](integration.md) with the full same-block active permit set.
4. Retain positive raw u16 weights. Remove an edge when the source's last update is at or before its target's registration block. A voter whose entries all become stale still contributes stake. Preserve self-votes for the [model](model.md) to handle. A single provider `is_owner` candidate gets `owner: true` on any included target or voter row. Since that flag also matches keys controlled by the owner's coldkey, it is a proxy. Multiple candidates receive no self-vote exception.
5. Emit the union of weighted targets and UIDs with positive observed incentive as `miners`. Voter and target sets can overlap. A new target missing from this compact input requires a full snapshot before running a candidate. The `incentive` fraction is a share of miner incentive, including amounts the chain may withhold from the owner. The simulator never treats this observation as a weight. Map raw kappa 32767 and 32768 to 0.5, otherwise divide by 65535. The original threshold, exclusions, clock and block metadata make this approximation inspectable.

HTTP requests have a 30-second socket timeout and each body is capped at 20 MiB. Raw responses stay in memory. Saved fields omit wallet addresses, network endpoints of participants, identities, third-party prices and volume. For HTTP 429, stop and respect the provider's retry instructions. For 451, stop using the endpoint from that jurisdiction. For inconsistent reads retry later. For a zero or unusable matrix, review the subnet and mechanism before choosing another input. The replay assumes Yuma and cannot automatically detect Null consensus.

## Source and implementation choices

* [Taoswap's current API](https://docs.taoswap.org/developers/) gives public, keyless reads. Its separate weight endpoint exposes both a read block and a full vector length, so this tool can detect skew and truncation without running a node. The [API terms](https://docs.taoswap.org/developers/api-terms/) allow automated access and lawful commercial use subject to limits, eligibility and regional restrictions. They exclude rights to third-party market prices and volume. These terms apply to the source data independently of the project code license.
* [RaoFoundation/subtensor](https://github.com/RaoFoundation/subtensor/blob/main/pallets/subtensor/src/epoch/run_epoch.rs) is the maintained Apache-2.0 chain implementation. Its active-stake, owner and re-registration rules informed the filters above. The [model references](model.md) document the pinned comparison revision and limitations. No runtime code is bundled.
* [Metagraphed's public chain investigation](https://github.com/JSONbored/metagraphed/issues/8740) illustrates why an indexer's labels and the actual inputs to a runtime calculation must be distinguished. The project traces subnet budgets. This reader uses only the per-UID mechanism data needed for the incentive pass. No Metagraphed code or data is shipped.
* [CPython](https://github.com/python/cpython) maintains [urllib.request](https://docs.python.org/3.14/library/urllib.request.html) and [JSON](https://docs.python.org/3.14/library/json.html). Their documented request, timeout, decode and strict finite-output options cover these two endpoints without an additional SDK or HTTP package. The [PSF License Version 2](https://docs.python.org/3.14/license.html) covers Python. Users supply their local interpreter.
