# One epoch in Weightshift

The model answers a narrow review question. If these active validators submitted these rows against the same subnet state, which targets would receive a different share of miner incentive? Each rollout step recomputes a single hypothetical epoch from the same snapshot. Subsequent steps do not advance chain state.

## Contract

Import `epoch` from [src/yuma.mjs](../src/yuma.mjs). It is a synchronous, dependency-free ES module for current browsers and Node 22+. Call `validateSnapshot` from [src/check.mjs](../src/check.mjs) on untrusted data first. The engine assumes validated input. It preserves both UID orders, allocates fresh output rows, ignores observed `miner.incentive` and performs no I/O.

* `snapshot.kappa` is a fraction in the interval (0, 1]. Use the value for the chosen subnet and block.
* `snapshot.miners` lists distinct target UIDs. Include every target used by any row. A UID can be both a voter and a target.
* `snapshot.validators` contains the **current** permitted and active rows with positive effective stake in a common unit. Include empty rows if eligible. Removing one changes the denominator.
* `validator.weights` contains distinct `[targetUid, rawPositiveWeight]` pairs. Omitted entries are zero. Set `owner: true` only for the identified subnet owner UID. An absent flag excludes self-weight. The engine cannot establish ownership from a UID alone.

The caller must resolve permits, minimum stake, activity, stale registrations, commit/reveal masks and any stake adjustments before this pass. The reference runtime treats a row as inactive if `last_update + activity_cutoff < block`. It drops edges with `last_update <= target_registration` and, when enabled, those with an unexpired earliest `commit_block < target_registration`. Check [upstream eligibility and masks](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/pallets/subtensor/src/epoch/run_epoch.rs#L714-L927) when preparing an importer. An export missing any of these fields can only approximate the runtime input.

## Calculation

All returned scores are fractions from 0 to 1. Let `i` index eligible validators and `j` index targets.

1. Compute `stakeShare[i] = stake[i] / sum(stake)` over every included validator.
2. Suppress non-owner self-votes. Divide the remaining positive weights in each row by their sum. An empty row stays empty. The returned `validators[i].weights` contains these normalized values `W` before clipping.
3. For each column, `support[j]` is the stake share of validators with `W[i,j] > 0`. For `consensus[j]` select the largest weight `w` whose backers with `W[i,j] >= w` hold **at least** κ of eligible stake. This includes the exact boundary. The implementation visits positive votes from largest to smallest. If their total share is below κ, the cap is zero. For κ = 1 it also checks that every eligible row has a vote.
4. Compute `C[i,j] = min(W[i,j], consensus[j])`. No row renormalization follows clipping. `trust[i] = sum_j C[i,j]` and `rank[j] = sum_i stakeShare[i] × C[i,j]`. The API uses `rank` for the value **before** column totals are normalized.
5. `retained = sum_j rank[j] = sum_i stakeShare[i] × trust[i]`. If positive, `incentive[j] = rank[j] / retained`. Otherwise every miner incentive is zero. The separate validator emission fallback is outside this model.

A positive `support` with zero `consensus` means the target has backing below the threshold. An incentive share can rise even when the target's own rank stays fixed if clipping reduces the total rank. `retained` describes surviving weight mass.

### Small example

With κ = 0.5, two validators have 60% and 40% of active stake and the following normalized rows.

| Validator | A | B | C | Trust after clipping |
| --- | ---: | ---: | ---: | ---: |
| 60% stake | 0.50 | 0.50 | 0 | 1.00 |
| 40% stake | 0 | 0.90 | 0.10 | 0.50 |

The caps are `[0.50, 0.50, 0]`. Rank is `[0.30, 0.50, 0]` and retained mass is 0.80. The resulting incentive shares are 37.5%, 62.5% and 0%. C loses its positive weight because only 40% of stake supports it.

## Upstream research and design decisions

* [RaoFoundation/subtensor](https://github.com/RaoFoundation/subtensor/tree/e51a5410a594c9e9db91ea3cac66c093e0c832ce) is the maintained Rust implementation of the chain. The [pallet manifest](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/pallets/subtensor/Cargo.toml#L1-L9) declares Apache-2.0, version 4.0.0-dev. Its [weighted median](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/pallets/subtensor/src/epoch/math.rs#L975-L1171) and [sparse incentive pass](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/pallets/subtensor/src/epoch/run_epoch.rs#L990-L1019) define the reference behavior. We independently implement the order statistic by sorting sparse columns so the review tool needs no Rust build or node. The commit pins the source for comparison. A live subnet may use another runtime revision.
* [Bittensor Church's yuma-simulation](https://github.com/bittensor-church/yuma-simulation) compares synthetic and archived metagraph runs across versions. Its [package metadata](https://github.com/bittensor-church/yuma-simulation/blob/master/pyproject.toml) declares MIT and Python 3.11–3.12. It is archived. Its use of paired cases informed the baseline and candidate design. A Python batch pipeline would add a separate runtime to the offline review.
* [Interactive Yuma Simulator](https://github.com/bittensor-church/interactive-yuma-simulator) explores consensus visually. The project was active at review time. Its [manifest](https://github.com/bittensor-church/interactive-yuma-simulator/blob/master/pyproject.toml) requires Python 3.11 and we found no clear reuse license. The useful pattern is interactive comparison. WeightShift focuses on the first failing rollout step with a repeatable CLI check. Neither Python project is a code dependency.

## Verification

From the project root run the built-in test runner.

```sh
node --test tests/yuma.test.mjs
```

On systems that block test subprocesses, `node tests/yuma.test.mjs` also runs this file directly. The test suite compares numeric expectations inside [the local test file](../tests/yuma.test.mjs) against upstream cases and an independent exhaustive reference.

| Upstream test | Local check |
| --- | --- |
| [Weighted median](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/pallets/subtensor/src/tests/math.rs#L1474-L1502) | 51% backing at κ = 0.51 selects the high score. Reversing the stake split selects the lower score. |
| [Sparse column medians](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/pallets/subtensor/src/tests/math.rs#L1745-L1771) | Four threshold cases at 0.24, 0.26, 0.76 and 0.51. The upstream function takes precomputed scores. A fourth target absorbs unused row mass so the first three columns remain unchanged through normalization. Only those three caps are compared. |
| [10-node and 512-node graphs](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/pallets/subtensor/src/tests/epoch.rs#L610-L755) | Ten ordinary self-only rows give zero incentives. With 64 equal validators scoring 448 targets uniformly, the target consensus and incentive each map to `floor(65535 / 448) = 146` and validator-only targets map to 0. |
| [Owner self-weight](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/pallets/subtensor/src/tests/epoch.rs#L2531-L2591) | The owner and second UID receive equal positive incentive under equal weights. A separate control removes the owner flag. |

The randomized test generates 1,000 small integer cases with a fixed seed. Its dense oracle enumerates all possible caps and compares supporting stake by integer cross-products. It checks rank, support, consensus, incentive, validator trust and retained mass with absolute tolerance `1e-12`. That tolerance applies to the two local calculations. These tests do not execute the Rust runtime or certify a particular block.

## Boundaries

The [paired mainnet audit](live.md) compares the continuous output with normalized observations. Separately it checks each predicted value after truncation to the stored u16 scale. Observed outcomes and the previous incentive column never enter the score calculation. The [settlement regression](../tests/settled.test.mjs) removes them and verifies that every model output stays unchanged.

The reference pallet uses fixed-point arithmetic and quantized on-chain fields. WeightShift uses JavaScript numbers, compensated summation and a direct inclusive cutoff. Near κ, rounding can select a different cap and materially change downstream incentives. Inspect the raw votes and check the runtime revision before using a sensitive result. Observed incentives may come from another epoch or differ from the prepared snapshot.

The model covers a single Yuma mechanism. It excludes Null consensus, mechanism blending, historical bonds, Liquid Alpha, dividends, emission budgets, payouts and future stake changes. Its memory use is proportional to the number of rows, targets and nonzero votes. With `E` positive votes, `M` targets and `V` validators, sorting and aggregation take `O(M + V + E log(V + 1))` per pass.

