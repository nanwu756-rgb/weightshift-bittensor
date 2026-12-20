# Release checks on three indexed snapshots

> This guide covers the [impact lab](../lab.html). For the v2 recipient check use [the packet and action reference](integrity.md), [SDK capture](capture-v11.md) and [mainnet evidence](observe.md).

For the additional open-source and historical checks run `node tools/cases.mjs --json`. See [Vanta](vanta.md), [Lium](lium.md), [Chutes](chutes.md), [the observed historical change](history.md) and [hosted CI](ci.md). These examples separate the reported u16 incentive, observed SDK emission, model output and upstream score conversion. None measures a wallet payment.

For the separate **12 paired mainnet epochs** see [the SDK comparison](live.md). It distinguishes integer agreement, unquantized distribution distance and a carry-forward control. The original indexed captures below have different observation and settlement times.

## A failed check almost invisible in the aggregate

Run `node cli.mjs check fixtures/sn8.json --candidate fixtures/silent-clear.json`. UID 1 accounts for 47.457% of included stake. Its hypothetical empty row changes normalized shares by just 0.000995%, yet retained rank falls from 99.996% to 52.538%. The mandatory `cleared` gate exits 1 even with loose numerical settings. See [the masking rule](orders.md#a-mandatory-check-for-silent-rows). A separate [SN51 example](topk.md) drops one miner below the support threshold with a nonempty row.

## Indexed example

**A 10% pruning rule on SN64 moved just 0.9931% of incentive at the first blocked step.** One target went from 0.6196% to zero. Both the 5% movement limit and the 2 percentage point individual loss limit would have passed it. The disappearance check caught it.

All rollout changes below are hypothetical. Inputs are public, captured data. The benchmark runs offline and never submits weights.

## Reproduce

Run from the repository root with Node 22 or newer.

```sh
node tools/benchmark.mjs
node tools/benchmark.mjs --json
node cli.mjs check fixtures/sn64.json --scenario prune --amount 10 --format json
node cli.mjs check fixtures/sn64.json --scenario prune --amount 4
```

The two CLI checks return exit codes 1 and 0 respectively. The benchmark exits successfully when its checks run correctly, including expected negative controls. Its JSON includes unrounded distances, first failures, lost UIDs, passing parameter values and local timing. The public snapshots are frozen. Fetching fresh data changes the question.

## Comparison with reported incentive

For each UID, divide its captured incentive by the sum of all reported incentives. Compare that normalized distribution `P` to the model baseline `Q` on the same UID set. The total variation distance `TV = ½ Σ |P − Q|` gives the fraction of mass that must move to reconcile them. The script also checks that `TV + Σ min(P,Q) = 1` within `1e-12`. The table expresses TV as a percentage and absolute gaps in percentage points (pp).

The [capture procedure](data.md) records observation blocks and provenance. All three captures were made on 2026-12-19 UTC. The reported incentive is the latest value in the saved metagraph. The lag is the API's reported number of blocks since the last epoch.

| Saved snapshot | Capture block | Lag | Reported sum | TV | Largest absolute gap | UID |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [SN8 Vanta](../fixtures/sn8.json) | 9,756,344 | 260 | 0.998657 | 0.1327% | 0.1248 pp | 117 |
| [SN51 lium.io](../fixtures/sn51.json) | 9,756,304 | 303 | 0.999191 | 2.3809% | 1.3043 pp | 47 |
| [SN64 Chutes](../fixtures/sn64.json) | 9,756,364 | 316 | 0.999893 | 0.4023% | 0.2014 pp | 82 |

| Snapshot | Reported share ≥ 0.1% | Modeled share ≥ 0.1% | Reported ≥ 0.1% and modeled zero | Modeled ≥ 0.1% and reported zero |
| --- | ---: | ---: | ---: | ---: |
| SN8 | 2 | 2 | 0 | 0 |
| SN51 | 29 | 31 | 0 | 0 |
| SN64 | 15 | 15 | 0 | 0 |

Zero disappearances here do not establish that the same UIDs crossed the 0.1% threshold. SN51 differs by two targets in the counts. Its largest discrepancy is UID 47, which has 83.1893% of normalized reported incentive and 81.8850% in the model.

**How to read these errors.** Each comparison uses weights and stakes observed hundreds of blocks after the preceding epoch. The API exposes a validator flag and a stake field. Exact historical permits, commit state, effective stake and unrounded runtime intermediates are unavailable in these files. Captured κ = 32767 is modeled as 0.5. The runtime also uses fixed-point arithmetic. These snapshots provide a sanity check against reported values and cannot establish chain equivalence or a bound on future errors. They are three examples, with no statistical claim about other subnets.

## Simulated changes

Each run compares the modeled baseline with a candidate at every prefix of a descending-stake rollout. The unchanged control passed every step for all three subnets, with exactly zero movement, individual loss and disappearances. The empty-row control blocked on all three, with 100% of incentive moving to the unallocated state by the end.

**Default policy.** At most 5% of incentive can move and any one target can lose at most 2 pp. A target counts as lost if its **modeled baseline** share is at least 0.1% and its new share is zero. No losses of that kind are allowed by default. This policy is adjustable. Its thresholds apply to the paired simulation only. There is no configured acceptance threshold for the historical fit above.

* For threshold comparisons, shares use `1e-14` slack at 0.001 and zero. Movement and individual loss use `1e-10` slack in percent and pp. A simulation with no initial or surviving rank always blocks.
* For reproducing the table, compare percentages before rounding, or allow half of the last displayed decimal place. The local [numeric tests](model.md#verification) have separate tolerances. Floating-point tolerances cannot compensate for missing historical inputs.

Sharpen raises each row's peak-relative weights to the second power and rounds to a 16-bit scale. Prune removes weights below 10% of each row's maximum. Shift rotates the saved target UIDs by one position to mimic an indexing error. All nine example runs below blocked. In these particular runs the peak movement equals the final movement, although the first failure can occur earlier.

| Snapshot | Change | First blocked step | Final moved | Largest final loss | Final lost | Lower passing setting |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| SN8 | Sharpen 2 | 1 | 6.6180% | 6.4364 pp | 0 | 1.1 |
| SN8 | Prune 10% | 1 | 7.1839% | 7.0023 pp | 1 | 7% |
| SN8 | Shift | 2 | 99.8553% | 92.8147 pp | 0 | — |
| SN51 | Sharpen 2 | 1 | 17.7966% | 2.6325 pp | 10 | 1.0 |
| SN51 | Prune 10% | 1 | 18.1150% | 2.7451 pp | 30 | 0% |
| SN51 | Shift | 1 | 95.9601% | 81.8838 pp | 0 | — |
| SN64 | Sharpen 2 | 2 | 16.4918% | 2.3703 pp | 0 | 1.2 |
| SN64 | Prune 10% | 2 | 2.0856% | 1.4660 pp | 2 | 4% |
| SN64 | Shift | 2 | 35.2384% | 7.6268 pp | 0 | — |

The lower setting is the first passing candidate found while stepping down by 0.1 for sharpen or one percentage point for prune. The benchmark independently reruns that setting across the full rollout. For SN51, both passing values leave the input unchanged. Passing this grid under one fixed order is insufficient evidence for an unrestricted deployment.

### Why SN64 fails at step two

The first row update covers 28.5782% of stake and passes. Updating the second row brings cumulative stake to 54.4981%. Positive support for UID 110 falls from 100% at baseline to 45.5019%, below the 50% consensus threshold. Its cap falls to zero. At full adoption, UIDs 76 and 110 have both lost all incentive. A 4% prune passes every step of this same snapshot and order. See `atFirst` and `atFinal` in the CLI JSON for the raw votes' effects on support and caps.

## Local performance

Measured with Node v24.14.1 on Windows x64, AMD Ryzen 9 7940H. Each number is the median of 11 measured batches after five warmup batches, divided by operations per batch. Real fixtures use 50 single-epoch calls or five complete replays per batch. The synthetic case uses one call per batch. It assigns 64 validators distinct positive rows across 448 non-validator targets. Timings are one local run and vary with hardware, JIT state and system load.

| Dataset | Validators | Target UIDs | Positive edges | Baseline + steps | Epoch, ms | Replay, ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| SN8 | 12 | 101 | 1,107 | 13 | 0.1714 | 1.9774 |
| SN51 | 8 | 92 | 731 | 9 | 0.1540 | 0.9817 |
| SN64 | 13 | 15 | 195 | 14 | 0.0235 | 0.6082 |
| Synthetic | 64 | 512 | 28,672 | 65 | 14.2641 | 425.4167 |

`epoch` measures the pure calculation. `replay` includes input validation, a baseline, all candidate prefixes and policy comparisons for a prebuilt sharpen-2 candidate. Loading files, preparing the candidate, exploring lower settings, starting Node and rendering the UI are outside the timer.

The [benchmark script](../tools/benchmark.mjs) borrows the warmup and measured-sample separation used by [Tinybench](https://github.com/tinylibs/tinybench), an actively maintained MIT benchmark library [compatible with Node 20+](https://github.com/tinylibs/tinybench/blob/main/package.json). This fixed workload needs only the [Node performance timer](https://nodejs.org/api/perf_hooks.html#performancenow). No package installation is needed.

