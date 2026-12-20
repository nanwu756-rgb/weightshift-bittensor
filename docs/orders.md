# How much does rollout order matter?

Five validator updates can arrive in 120 different orders. In the [mixed SN64 case](../fixtures/mixed.case.json) only **20 of 120** keep every step within the release gates. The other 100 first fail at one of three points.

| First failing step | Complete orders |
| --- | ---: |
| 0, the unchanged baseline | 0 |
| 1 | 0 |
| 2 | 24 |
| 3 | 32 |
| 4 | 44 |
| 5, the final distribution | 0 |
| All steps pass | 20 |

The **lowest passing peak is 3.8867%** in UID order **1 → 59 → 61 → 252 → 46**. The highest peak across all orders is **6.7575%**. The [fast planner](rollout.md) finds a passing order with a 4.1443% peak after eight subset checks. Both sequences have the same rows, gates and final state. The planner answers whether it can find one passing sequence. Exact counting also tells an operator how dependent a proposal is on coordination.

These counts treat each permutation of distinct validator UIDs once, including updates with identical contents. They measure the range of modeled outcomes. They do not estimate the probability of any order occurring on Bittensor. Independent operators choose when to update. An epoch can also include several changes at once. The model checks each individual prefix with the same stake and eligibility.

## Reproduce from the project root

Use Node.js 22+ with no installed packages. The first command runs the exact API and prints the result. The second enumerates the 120 mixed-case permutations directly. The test command also checks independently generated cases.

```sh
node --input-type=module -e "
import { readFileSync } from 'node:fs'
import { analyzeOrders, unpack } from './src/check.mjs'
const { snapshot, candidate, limits } = unpack(JSON.parse(readFileSync('fixtures/mixed.case.json')))
console.log(analyzeOrders(snapshot, candidate, limits))
"
node examples/mixed.mjs
node --test tests/orders.test.mjs tests/plan.test.mjs tests/check.test.mjs
```

## API

Import `analyzeOrders(snapshot, candidate, settings = {})` from [src/check.mjs](../src/check.mjs). The synchronous function validates the [same input shapes](reference.md) as `replay`. An imported case must have a valid order before any review overrides are applied. A custom sequence lists every patched UID exactly once. Exact analysis considers every permutation regardless of the initial order. Unpatched validators stay fixed.

| Exact result field | Meaning |
| --- | --- |
| `status` | `"exact"` |
| `total` | Number of complete sequences of the candidate rows, equal to n! |
| `passing` | Number that pass at the baseline and every prefix |
| `firstFailures[k]` | Number of complete sequences with the first violation at step k. The array has n+1 bins, including baseline 0. Multiple violations at one step count once. |
| `bestOrder` | Passing UID sequence with the smallest peak moved share. Equal optima choose the lexicographically first sequence by numeric UID. Null when none pass. |
| `bestPeak` | Peak moved share in percent on that sequence, or null |
| `worstPeak` | Largest moved share in percent on any sequence, including states after a violation |
| `checked` | Number of distinct subsets evaluated, including the empty set and the complete set. Rechecking the chosen sequence visits existing subsets. |

If the patch exceeds 12 rows, or if `2^n × (target count + validator count + baseline edges + candidate edges)` exceeds 2,000,000, the function returns only `{status: "budget"}`. No pass count can be inferred from that result. Use `plan` to look for one passing order or `replay` to check a known order. Invalid inputs throw, including mismatched blocks and incomplete custom permutations.

The fast planner's default work allowance always covers one complete route of n+1 states. Its limit is `min(budget, max(n+1, 4, floor(3500000 / (targets + baseline edges + candidate edges))))`. The optional fourth argument defaults to 4096. A smaller explicit nonnegative integer can cut the route short. A `budget` result leaves feasibility open.

## Why the count is exact

At fixed input, the set of validators that have updated determines the current matrix. Two histories that reach the same set have equal gate results at that step. Their earlier histories can differ. Track how many passing prefixes reached each set, then separately track the smallest attainable peak.

1. Start with one empty prefix. Evaluate all subsets in increasing bitmask order. Every predecessor has a smaller mask.
2. For a passing subset, add its prefix count to every successor that adds one more validator. At a failing subset of size k, add `prefix count × (n−k)!` to the first-failure bin for k. Stop propagating those prefixes. Every arrangement of the remaining UIDs shares this first failure.
3. The count at the complete set is the pass count. The implementation checks that the pass count and all failure bins sum to n!. Every subset belongs to at least one full order. Evaluating even the subsets with zero passing prefixes yields the worst possible peak.
4. In reverse mask order, assign a failed subset infinite cost. A passing final subset costs its own movement. Each other passing subset costs the larger of its own movement and the smallest successor cost. This is the minimum possible peak on a passing continuation.
5. Starting at the baseline, choose the smallest remaining UID whose successor can finish within the optimal peak. Replay this full sequence through the standard gate and check its peak before returning it.

The analysis uses 2^n subset evaluations, O(n × 2^n) extra transitions and O(2^n) bookkeeping in addition to the current matrix. The 12-row maximum gives 4,096 subsets and 479,001,600 orders, within the 32-bit counters used here. **Exact** refers to counting sequences under the [local model](model.md). The underlying one-epoch calculation still has fixed-point, eligibility and timing limitations.

## A mandatory check for silent rows

A near-zero movement can hide a validator that stops contributing. On the saved [SN8 matrix](../fixtures/sn8.json), replacing just UID 1 with an empty row removes the vote of a validator with 47.46% of included stake. Total retained rank falls from 99.996% to 52.538%. After normalization, the distribution moves only 0.000995%.

The `cleared` gate blocks a previously nonempty effective row becoming empty at any prefix. It checks the row **after self-vote masking and before consensus clipping**. An ordinary self-only replacement can trigger it. A recognized owner can keep a self-vote. An already empty baseline row can stay empty. A voter with positive effective votes clipped to zero by consensus is a separate situation. The `empty` gate still blocks zero total rank.

Each evidence point carries `cleared`, a count, and `clearedUids`, the validator UIDs affected relative to baseline. The violation is mandatory even if every numerical limit is maximally permissive. The [regression tests](../tests/check.test.mjs) exercise the public SN8 example, ordinary and owner self-votes and existing empty rows.

## Independent checks and references

* [Order tests](../tests/orders.test.mjs) explicitly replay each complete permutation for the mixed case and 24 deterministic cases with one through six updates. They compare every result field, including first failures, worst peak, preferred sequence and minimum peak. This checks the subset logic independently of its search strategy. The replay engine has [separate model checks](model.md#verification).
* [Google OR-Tools](https://github.com/google/or-tools/blob/stable/ortools/graph/hamiltonian_path.h) implements Held–Karp dynamic programming for sequencing. Its subset traversal informed the state representation. Here the next gate depends on the updated set, so no last-city state is needed. The objective is a bottleneck with hard constraints. [OR-Tools is maintained](https://github.com/google/or-tools/releases) under [Apache-2.0](https://github.com/google/or-tools/blob/stable/LICENSE). The native solver would add an unnecessary runtime to a standalone browser file.
* [NetworkX's ordering enumerator](https://networkx.org/documentation/stable/reference/algorithms/generated/networkx.algorithms.dag.all_topological_sorts.html) illustrates checking all valid linear orders. This is useful as a small-case oracle. With no prerequisite edges, a direct permutation loop gives that check in the existing JavaScript test runner. [NetworkX](https://github.com/networkx/networkx) is a maintained Python project under [BSD-3-Clause](https://github.com/networkx/networkx/blob/main/LICENSE.txt). Neither project contributes runtime code or a dependency here.
