# Would the original release gate catch a wrong recipient?

A distribution limit and a recipient check answer different questions. The original [release gate](../src/check.mjs) asks how much miner incentive moves. The [v2 verifier](../src/verify.mjs) checks a declared UID-to-weight map against supplied outputs. With an independent reference, one can detect a wrong recipient even if the release gate sees little economic impact.

**Experiment.** Twelve [frozen Finney settlements](live.md) supply 134 public voting rows. There are 48 rows from SN8, 33 from SN51 and 53 from SN64. We deliberately inject errors into copies. No operator is claimed to have sent a defective row. The repeated observations are correlated. The experiment does not estimate production error rates, detection rates for unseen problems or savings.

| Scenario | v1.2 default distribution gate allows | v2 verdict | Check |
|---|---:|---|---|
| `control` | 134 / 134 | 134 PASS | Re-encode the public row |
| `filtered` | 133 / 134 | 134 PASS | Follow the converter after reducing a weight |
| `reordered` | 133 / 134 | 134 PASS | Reverse the filtered pairs together |
| `shifted` | **119 / 134** | 134 BLOCK | Truncate original UIDs to the filtered length |
| `swap` | **106 / 134** | 134 BLOCK | Exchange the first minimum and maximum weights |
| `length` | No valid row | 134 BLOCK | Original UIDs, shorter filtered weights |
| `missing` | No gateway row | 134 UNKNOWN | Only the SDK-shaped output is supplied |

**A short hand-written map comparison agrees with v2 on all 938 probes.** This is checked during every run. A trusted reference is essential. Reusing the same broken code for a reference and its output can hide the problem. The product's contribution here is consistent policy enforcement, missing-evidence handling, named failing stages and per-UID evidence across interfaces. The simple comparison is adequate for these positive sparse rows. A separate check is still needed to evaluate how the intended distribution changes. In particular, one filtered proposal legitimately exceeds a distribution limit despite perfect agreement with the intended row.

## Reproduce offline

From the repository root on Node 22+ run the following commands separately. The last command deliberately exits with code 1. Use a new file name for redirected examples. Windows PowerShell 5 users can use `node tools/regression.mjs --example shifted | Set-Content -Encoding utf8 review-shifted.json`.

```sh
node tools/regression.mjs
node --test tests/regression.test.mjs
node tools/regression.mjs --example shifted > review-shifted.json
node gate.mjs review-shifted.json
```

The default command recomputes the complete table, compares it to the [saved results](../fixtures/provenance/regression.json) and fails on drift. `--json` prints a fresh summary. `--example` followed by any scenario name emits a single importable packet. It chooses the first row allowed by the distribution gate when that gate can run. The shifted and swap examples use SN51 at block 9,706,016 with validator UID 41. The shifted case disagrees on 36 targets. The swap case disagrees on two. Both are synthetic demonstrations, with a matching reference-side SDK row and a mismatched gateway. Neither is a historical gateway log.

## Independent SDK and parser check

With the [pinned dependencies](../requirements-live.txt) installed, run `python -B tools/regression_sdk.py`. It needs no RPC or credentials. It re-reads the snapshots independently and compares all 268 normal and filtered rows, entry by entry, with the Node program's `--vectors` output. It also verifies that the v1.2 Python bridge rejects all 134 unequal-length proposals **before** the distribution model. In the JSON, a null legacyPass means there is no complete row to give that model. A zero would incorrectly imply that all 134 failed a distribution test.

- [Bittensor 11.3.15](https://pypi.org/project/bittensor/11.3.15/) and its [normalize definition](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/sdk/python/bittensor/intents/weights.py#L116-L142) provide the independent conversion reference. The maintained Apache-2.0 SDK is an existing dependency of the optional check. Its tie-to-even rule informs the offline implementation. The benchmark compares post-processing quantization only. It does not invoke [transaction setup, clipping or submission](https://www.bittensor.com/docs/tx/set-weights).
- For a nonempty captured row, divide by its maximum, multiply by 65,535, round ties to even and remove resulting zeros. Then set weight at zero-based index `floor((length-1)/2)` to one millionth of the original maximum. Re-encode. Exactly that one UID disappears in each of the 134 rows. This is a policy allowing small entries to disappear. [Lium and GM](floors.md) have different explicit floors.
- `shifted` keeps the first n−1 original IDs paired with n−1 filtered weights. `swap` retains every ID and the entire weight multiset but exchanges the owners of the extremes in the original conversion. Each v2 test uses the expected encoding as a constructed SDK control. Only the gateway varies. The legacy model, when given a full row, receives that tested gateway as a single candidate change at the same frozen block. All other voters are held fixed.
- The [Node harness](../tools/regression.mjs) requires each complete sample to have at least two UIDs and distinct extrema. It fails rather than silently dropping a row. The [Python check](../tools/regression_sdk.py) enforces 134 unique subnet/block/voter keys and the SDK version. If a comparison fails, inspect the first mismatched key, SDK version and captures before considering a baseline update.
