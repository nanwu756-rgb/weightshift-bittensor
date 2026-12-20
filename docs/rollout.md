# Same patch, different rollout

Five validators adopt a mixed scoring configuration. At full adoption the modeled incentive distribution moves **2.9384%**, comfortably within the default 5% limit. All three preset orders exceed that limit on the way there. The planner finds a passing order that changes only the sequence of those five rows.

## Run the case

From the repository root on Node 22 or newer, run each command individually. The first three checks deliberately return exit code 1.

```sh
node cli.mjs check fixtures/mixed.case.json
node cli.mjs check fixtures/mixed.case.json --order smallest
node cli.mjs check fixtures/mixed.case.json --order uid
node cli.mjs plan fixtures/mixed.case.json
node examples/mixed.mjs
```

To review the proposed order later, choose an unused output path. The CLI creates a new file and refuses to overwrite an existing one.

```sh
node cli.mjs plan fixtures/mixed.case.json --bundle reviewed.case.json
node cli.mjs check reviewed.case.json
```

For a closer look at the first blocked step, run `node cli.mjs check fixtures/mixed.case.json --format json` and inspect `points[2]` and `atFirst`. The full case contains its own snapshot, candidate and limits. The example and planner operate locally and cannot schedule a real rollout.

## What is observed and what is hypothetical

The [SN64 snapshot](../fixtures/sn64.json) contains public indexed data captured at block 9,756,364. [Data provenance](data.md) and [model assumptions](model.md) explain its limitations.

The candidate in [mixed.case.json](../fixtures/mixed.case.json) is a **deliberately selected stress scenario**. We tried different cohort sizes and power transforms to find a reproducible case with a passing final state and failures in each preset sequence. None of these changes is attributed to the real subnet or its operators. The example gives no estimate of how frequently this occurs.

The five largest active rows in the file cover 95.8694% of the included stake. Suppose two configurations are going live in the same maintenance window. The first softens score differences. The second emphasizes high scores. Both preserve the ordering of scores in each of these five rows.

| Hypothetical change | Validator UIDs | Exponent |
| --- | --- | ---: |
| Smooth | 252, 1 | 0.6 |
| Sharpen | 59, 46, 61 | 3 |

For each original weight `w` and its row maximum `m`, compute `round(65535 × (w / m) ** exponent)`. Omit zeros. All other rows stay fixed. The generator writes the resulting raw weights as an ordinary candidate patch. The mixed exponents are specific to this fixture. The built-in sharpen scenario applies a single exponent of at least 1.

## Results

The default policy allows up to 5% redistribution, at most 2 percentage points of loss for any single target, and zero disappearances among targets with modeled baseline shares of at least 0.1%. All rows use the same snapshot and limits. The final maximum loss is 1.3338 percentage points and no target disappears.

| Method | Validator UIDs in order | First block | Peak moved | Peak single-target loss | Result |
| --- | --- | ---: | ---: | ---: | --- |
| Largest stake first | 252 → 1 → 59 → 46 → 61 | 2 | 6.7575% | 2.9602 pp | BLOCK |
| Smallest stake first | 61 → 46 → 59 → 1 → 252 | 3 | 6.5871% | 1.3338 pp | BLOCK |
| Ascending UID | 1 → 46 → 59 → 61 → 252 | 4 | 5.5401% | 1.3338 pp | BLOCK |
| Planner from largest first | 252 → 59 → 46 → 1 → 61 | — | 4.1443% | 1.6860 pp | PASS |
| One minimum-movement order | 1 → 59 → 61 → 252 → 46 | — | 3.8867% | 1.7225 pp | PASS |

### Why the largest-first order fails

After UID 252 changes, 1.1592% of incentive has moved. UID 1 joins at step two. Both use the smoothing transform, and together they account for 54.4981% of stake. This crosses the snapshot's 50% consensus threshold.

Target UID 207 keeps positive backing from every validator. The clipped weight cap still falls from 14.9893% to 11.5263%. Its modeled incentive drops from 15.0087% to 12.0485%, a loss of 2.9602 pp. Total movement reaches 6.7575%. Both gates block. At step three, total movement falls to 3.7300% but UID 207 is still down 2.0553 pp. A review of the final state alone would overlook both events.

The planner interleaves the two configurations. With UID 59 second, the cumulative stake updated at that step is 52.7232%, split between smoothing and sharpening. Movement stays at 2.583% at step two and peaks at 4.1443% at step three. Every prefix passes.

## Reproduction and limits

The browser now prefers [exact order analysis](orders.md) within its work limit. It finds the 3.8867% peak by checking 32 subsets. The CLI `plan` command still returns its first verified sequence at 4.1443%. Use `node cli.mjs orders fixtures/mixed.case.json` to see the minimum and fail CI if any possible order is blocked. A successful fixed sequence offers no guarantee if validators upgrade independently.

[examples/mixed.mjs](../examples/mixed.mjs) regenerates the five candidate rows in memory. It compares the complete bundle to the checked-in fixture and runs every permutation through the same replay engine. All 120 orders reach an identical modeled final state. Exactly **20** pass every prefix. This exhaustive check exercises the planner independently of its search strategy. The underlying incentive math has [separate reference tests](model.md#verification).

The planner stops at the first passing sequence it can verify within its search budget. A result of `budget` leaves the question open. The exhaustive example can find a lower peak because five rows permit a small search. Its cost grows factorially. No ordering guarantee extends to another snapshot, asynchronous updates, changed weights, or real-world coordination of independent validators.

The default example command reads the saved files. Use `node examples/mixed.mjs --write` only to replace `fixtures/mixed.case.json` from its pinned SN64 input. A different block requires a separate scenario and new measurements.

### Design references

[Argo Rollouts](https://github.com/argoproj/argo-rollouts) uses [analysis at rollout steps](https://github.com/argoproj/argo-rollouts/blob/master/examples/rollout-analysis-step.yaml) to check a release as adoption progresses. That motivated checking every prefix against fixed gates. Argo is a maintained Apache-2.0 Kubernetes controller. This offline simulation needs only local data. The [Python itertools permutation reference](https://docs.python.org/3/library/itertools.html#itertools.permutations) describes exhaustive order enumeration for distinct inputs. We use a small independent JavaScript traversal for this five-row check. Neither external project is bundled.

