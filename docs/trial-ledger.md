# Which Ledgerline checks see a change?

**Keep the SDK assertion and round checks. Add a raw-array check where an adapter can change the pairs.** Ledgerline already catches swapped values in both its ordered comparison and its log check. A UID dictionary can lose the evidence of a trailing UID or repeated pair. Weightshift can report those two cases while both arrays are still available. A log can also describe the wrong round status with perfectly correct weights. Only Ledgerline's status check catches that example.

[Runner](../tools/trial_ledger.py) · [Regression tests](../tests/test_trial_ledger.py) · [Public round replay and sources](holdout.md) · [Round 213](https://ledgerlinesubnet.com/rounds/213)

## Reproduce

Run from the repository root with Node 22+ and the Python 3.12 environment used for the SDK job.

```sh
python -m pip install -r requirements-live.txt
python -B -m unittest discover -s tests -p "test_trial_ledger.py" -v
python -B tools/trial_ledger.py
python -B tools/trial_ledger.py --check-sources
```

The default runner prints JSON offline. It exits zero when all seven comparisons reproduce, including the expected blocks. An unexpected result, disabled assertions (`-O`), missing SDK or source drift fails the run. Without the optional SDK the unit suite skips the full SDK comparison. The last command also checks the pinned source text on GitHub, the public archive digest, the extracted inputs and the minimum of one weight. Downloaded data is never executed. No credential, wallet, chain connection or submission is involved.

## What we ran

[Ledgerline](https://github.com/duongnq2798/ledgerline) scores structured document extraction on testnet SN697. Its maintainer merged the [core library](https://github.com/duongnq2798/ledgerline/pull/1) on December 12 and [updated the evaluation task](https://github.com/duongnq2798/ledgerline/pull/27) on December 19, 2026. The project has both a strict SDK test and a validator-log replay. This makes it possible to compare different checks on one row without inventing a baseline.

1. Start with the ten eligible miners in the [stored public input](../fixtures/provenance/holdout.json) at snapshot block 8,656,911. [The original replay](holdout.md) uses the generator revision named by the archive. The same [reviewed scoring and quantization functions](https://github.com/duongnq2798/ledgerline/blob/aaa27a3e62afd763d577653f9657b35112ab02ae/ledgerline/score/weights.py#L8-L109) are unchanged at the comparison revision. Sort positive scores by UID. The uncapped mirror, official SDK and published log must agree on all six surviving pairs before any injection.
2. Execute three upstream [quantization tests](https://github.com/duongnq2798/ledgerline/blob/aaa27a3e62afd763d577653f9657b35112ab02ae/tests/score/test_weights.py#L42-L54) covering order, zero and tiny positive inputs, and empty output. The upstream [length check](https://github.com/duongnq2798/ledgerline/blob/aaa27a3e62afd763d577653f9657b35112ab02ae/tests/score/test_weights.py#L63-L65) covers malformed **input** arrays. The injections here alter **output** arrays.
3. Supply the same controlled return value of `chain_u16` to the original [ordered equality assertion](https://github.com/duongnq2798/ledgerline/blob/aaa27a3e62afd763d577653f9657b35112ab02ae/tests/score/test_weights_sdk.py#L28), [validator projection](https://github.com/duongnq2798/ledgerline/blob/aaa27a3e62afd763d577653f9657b35112ab02ae/ledgerline/validator/loop.py#L757-L770) and Weightshift's `sdk` slot under network `replay`. The SDK supplies the clean reference. The direct assertion tests ordered arrays. The validator stores a string-keyed UID dictionary built with `zip`. Its separate call plan contains the original floating-point inputs. No call is made.
4. Run Ledgerline's [recomputed conversion](https://github.com/duongnq2798/ledgerline/blob/aaa27a3e62afd763d577653f9657b35112ab02ae/ledgerline/recompute.py#L701-L712) on the unchanged positive inputs. Its [log checks](https://github.com/duongnq2798/ledgerline/blob/aaa27a3e62afd763d577653f9657b35112ab02ae/ledgerline/recompute.py#L732-L753) compare the projected dictionary and the reported status separately. The runner preserves their boolean outcomes and detail messages. Weightshift compares raw arrays by unique UID and reports structural defects before any conversion to a dictionary.

| Controlled case | Ordered SDK assertion | Log u16 equality | Log status check | Weightshift |
|---|---|---|---|---|
| Original six pairs | Pass | Pass | Pass | PASS · MATCH |
| Reverse complete pairs | Fail | Pass | Pass | PASS · MATCH |
| Exchange the values of UID 8 and 12 | Fail | Fail | Pass | BLOCK · MISMATCH |
| Append UID 0 without a weight | Fail | Pass | Pass | BLOCK · LENGTH (7 IDs, 6 values) |
| Repeat the entire UID 8 pair | Fail | Pass | Pass | BLOCK · DUPLICATE (UID 8) |
| Omit the capture | No sample | No sample | No sample | UNKNOWN · MISSING_STAGE |
| Change only the logged status to below minimum | Pass | Pass | Fail | PASS · MATCH |

Order matters for reproducing an SDK list exactly. A complete reordering is valid under the two UID-based contracts. Use the ordered assertion for a serializer that must preserve order. The swapped case has the same multiset of weights. The verifier identifies the unique 65535 changing from UID 12 to UID 8 and reports both differences. Five identical values of 32197 prevent unique attribution of every value. The last case deliberately changes a log field outside Weightshift's input. The missing capture skips the upstream checks in this harness, making no claim about a missing production log.

## Scope and provenance

This is a developer-run comparison on one public row with controlled changes. It establishes neither an upstream incident nor use by the Ledgerline team. A malformed return was injected **after** quantization. There is no evidence the intact converter produced one. The ordered assertion already detects both structural injections. If only an existing dictionary survives, the missing evidence cannot be recovered by Weightshift either. The experiment does not time human diagnosis or imply a payout change.

The runner retains the [MIT license](https://github.com/duongnq2798/ledgerline/blob/aaa27a3e62afd763d577653f9657b35112ab02ae/LICENSE). Its six local source slices are pinned at `aaa27a3e62afd763d577653f9657b35112ab02ae`. Their SHA-256 is `67cba9e7af2fd846ba66f6027058b35af1c6a5455309996665a762086e65fba5` after removing common indentation in each slice and joining with two LF characters. The [holdout runner](../tools/holdout.py) independently checks the scoring slice and archive. The comparison uses the uncapped branch (65535) and rejects other limits. It excludes Ledgerline's clipping port.

Ledgerline's [chain environment](https://github.com/duongnq2798/ledgerline/blob/aaa27a3e62afd763d577653f9657b35112ab02ae/pyproject.toml#L6-L25) pins Python 3.12 and Bittensor 11.3.8 on supported platforms. This harness uses Weightshift's 11.3.15 for the reference and only the successful comparison line from the [SDK property test](https://github.com/duongnq2798/ledgerline/blob/aaa27a3e62afd763d577653f9657b35112ab02ae/tests/score/test_weights_sdk.py#L7-L28). It substitutes fixed round IDs and scores for Hypothesis examples. Pytest assertion rendering, the refusal branch, fallback decisions, document scoring, signatures and the full [round verification CLI](https://github.com/duongnq2798/ledgerline/blob/aaa27a3e62afd763d577653f9657b35112ab02ae/README.md#L219-L229) are outside the comparison.
