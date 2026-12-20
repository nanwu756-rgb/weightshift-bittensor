# Ledgerline · public round 213 and a separate fault-injection comparison

**Six UID/weight pairs matched a third-party report.** An independent subnet published a scoring log which we could replay from its eligible skill table. We also ran 384 constructed checks against a short dictionary comparison and a stricter hand-written check. Weightshift and the stricter check got the same 384 status decisions. The stricter check was faster.

[Public round page](https://ledgerlinesubnet.com/rounds/213) · [Compact inputs and results](../fixtures/provenance/holdout.json) · [Runner](../tools/holdout.py) · [Regression tests](../tests/test_holdout.py)

## What the public log verifies

[Ledgerline](https://github.com/duongnq2798/ledgerline) is a document extraction subnet on Bittensor testnet 697. It publishes [per-round data](https://ledgerline-subnet.vercel.app/data/rounds/index.json) and writes its own [SDK comparison](https://github.com/duongnq2798/ledgerline/blob/aaa27a3e62afd763d577653f9657b35112ab02ae/tests/score/test_weights_sdk.py). The project was already known from competitor research. We reserved its weight arithmetic for a separate integration exercise after the first three upstream cases. We made no changes to the decision engine for this check. It was a developer-run, known-answer test. There was no blinded trial or use by the Ledgerline team.

1. We retrieved [round 213](https://ledgerline-subnet.vercel.app/data/rounds/round-000213.json.gz) from the project's public CDN. Its decompressed SHA-256 matched the published index and the pin `5740edb087258b9cc245f18c6eea61a328fff1bb2153e11cfc7cea69e2fc44f1`. The index and data are supplied by the same publisher.
2. The log names generator revision [c6ada51b9](https://github.com/duongnq2798/ledgerline/tree/c6ada51b97ac369e1007a03915868c41c9a95431). The [weight source](https://github.com/duongnq2798/ledgerline/blob/c6ada51b97ac369e1007a03915868c41c9a95431/ledgerline/score/weights.py#L8-L109) was unchanged at the [December 19 revision](https://github.com/duongnq2798/ledgerline/blob/aaa27a3e62afd763d577653f9657b35112ab02ae/ledgerline/score/weights.py). We kept public UID numbers, eligible skills, cluster membership, the winning group, two policy parameters, the cap and reported integers. No invoice material, network addresses or wallet identifiers are required.
3. Starting from the ten eligible miners at snapshot block 8,656,911, the upstream `winner_pool_weights` function applies the 40% winning share and distributes the rest by cubed group skill. The upstream `quantize_u16` and the separate official 11.3.15 SDK conversion produced the following same six surviving pairs. UID 3, 4, 5 and 6 each had zero skill.
4. The CLI and Python binding compared the published integers with the SDK reference. Both returned `PASS / MATCH` for the replay. We used the logged integer payload in the SDK slot, with network `replay`. No chain receipt, successful reveal, miner payment or live validator behavior follows from that match. The original generator, document scoring, eligibility filters and cluster decisions were outside this check.

| UID | 8 | 9 | 10 | 11 | 12 | 13 |
|---|---:|---:|---:|---:|---:|---:|
| Published u16 | 32197 | 32197 | 32197 | 32197 | 65535 | 32197 |
| Ledgerline recomputation | 32197 | 32197 | 32197 | 32197 | 65535 | 32197 |
| SDK reference | 32197 | 32197 | 32197 | 32197 | 65535 | 32197 |

## A separate constructed test

The source above was applied to 64 seeded skill tables (`697213`), each containing 6–40 UIDs, a literal zero and a small positive score. Each unchanged result first had to agree with the official SDK. Six variants were then generated per table. The injected defects are generic test conditions, with no claim of bugs in Ledgerline.

| Input | Wanted verdict | Count | Expected reason |
|---|---|---:|---|
| Original | PASS | 64 | MATCH |
| Reverse pairs together | PASS | 64 | MATCH |
| Swap the highest and lowest values while preserving IDs | BLOCK | 64 | MISMATCH |
| Append a UID without its weight | BLOCK | 64 | LENGTH |
| Repeat a complete pair | BLOCK | 64 | DUPLICATE |
| Omit the required output | UNKNOWN | 64 | MISSING_STAGE |

We compared the same inputs and the same known status labels. All methods treat absent output as unknown. The first uses `dict(zip(uids, weights))`, which discards a trailing UID and collapses duplicate keys. The second also rejects unequal lengths and repeated IDs. Both hand-written checks are limited to these single-stage samples with known valid expected rows. The third runs the production JSON parser and verifier, including reason codes and diagnostics. One sample of each variant must also reproduce its complete report through `node gate.mjs`.

| Method | Correct status | Median wall time per 384 packets |
|---|---:|---:|
| Short dictionary comparison | 256/384 | 1.484 ms |
| Hand-written length, duplicate and map checks | 384/384 | 1.303 ms |
| Weightshift verifier | 384/384 | 110.701 ms |

These numbers are a local observation on Windows with Python 3.14.2 and Node 24.14.1. We built packets once, called `measure(items)` seven times and took each column's median. Python checks start with in-memory dictionaries. The Weightshift time includes JSON serialization, launching one Node process, parsing, per-UID differences and full result transfer. SDK conversion and the separate CLI parity checks are outside all three timers. This compares observable costs for the chosen integration paths, with no claim about isolated algorithm speed, onboarding time or hours saved. A simple local check is sufficient for these status decisions. Weightshift also explains the first failing stage, names changed UIDs and returns a standard CI result. The experiment did not measure the time a human would take to diagnose each event.

## Commands and limits

Run the following from the project root. The first command is offline and needs Python 3.10+ and Node 22+. Use Python 3.12 and the pinned [live dependencies](../requirements-live.txt) for the other commands.

```sh
python -B -m unittest discover -s tests -p "test_holdout.py" -v
python -B tools/holdout.py
python -B tools/holdout.py --check-sources
```

The default runner uses local files and the installed SDK, prints counts and current timings, and fails on result drift. It creates transient JSON files for CLI parity. In CI place it after the SDK install. `--check-sources` additionally downloads the fixed source text from GitHub, the round index and the pinned archive. Nothing fetched from the network is executed. A changed digest or unavailable origin fails the online check. The offline runner can still evaluate the stored inputs. No credential, account login, node or transaction is needed.

The pinned [Ledgerline license](https://github.com/duongnq2798/ledgerline/blob/c6ada51b97ac369e1007a03915868c41c9a95431/LICENSE) is MIT. We retained its notice and copied the reviewed scoring and quantization slice into the runner with a local hash check. The separate clipping port and its SDK dependency are excluded. The recorded maximum is 65535, so clipping does not run and a different maximum is rejected in this replay. [Ledgerline's own setup](https://github.com/duongnq2798/ledgerline/blob/aaa27a3e62afd763d577653f9657b35112ab02ae/pyproject.toml) targets Python 3.12 and Bittensor 11.3.8 for chain work. The isolated arithmetic only uses Python's standard library. Comparing it to 11.3.15 covers these inputs, without asserting general SDK-version compatibility.
