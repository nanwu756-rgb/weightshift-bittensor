# What Blockmachine's readback check catches

**Both checks reject a one-sided swap. Both accept the same swap on both sides.** When the submitted and stored rows agree on a wrong assignment, a reference fixed before the swap makes the difference. Weightshift's independent lock identifies UID 1 changing from 37 to 1083 and UID 7 changing from 1083 to 37. A custom check given that same reference could also detect the swap.

### Reproduce

Run from the Weightshift root with Python 3.10+ and Node 22+. The first three commands work offline. The last checks the two pinned GitHub excerpts as text. A failed fetch or text mismatch stops the check. No downloaded code runs.

```sh
python -B tools/trial_blockmachine.py
python -B tools/trial_blockmachine.py --json
python -B -m unittest discover -s tests -p "test_trial_blockmachine.py" -v
python -B tools/trial_blockmachine.py --check-sources
```

[Runner](../tools/trial_blockmachine.py) · [Tests](../tests/test_trial_blockmachine.py) · [Input](../fixtures/observations/sn51-m0.json)

### Code and data

[Blockmachine PR 35](https://github.com/taostat/blockmachine-validator/pull/35) added a readback check for plain submissions with commit-reveal disabled. We compared [0.2.14 at the PR merge](https://github.com/taostat/blockmachine-validator/blob/15bc09f7e0b81de26e971a1e18f414f291d51dc1/chain/bittensor.py#L508-L580) with [0.3.3 at the December 8 main snapshot](https://github.com/taostat/blockmachine-validator/blob/2c7bcc20b230d21df32d78c715593b67f4a42c5b/chain/bittensor.py#L508-L580). Both have the same `BittensorChain.verify_weights_set` implementation. We run the single verbatim copy in the runner. Its SHA-256 over lines 508–580 including the final LF is `ca7439149e19453318c865019ef8e7fac841befe0bf0471ab48b22baa0596658`. The [merge license](https://github.com/taostat/blockmachine-validator/blob/15bc09f7e0b81de26e971a1e18f414f291d51dc1/LICENSE) and [later license](https://github.com/taostat/blockmachine-validator/blob/2c7bcc20b230d21df32d78c715593b67f4a42c5b/LICENSE) are MIT. The runner retains BlockMachine's notice.

We followed the [upstream test strategy](https://github.com/taostat/blockmachine-validator/blob/2c7bcc20b230d21df32d78c715593b67f4a42c5b/tests/test_commit_reveal_off.py#L320-L385) with in-memory responses for `Uids`, `Weights` and `LastUpdate`. The reconnect hook does nothing and vector logging is suppressed. No wallet, SDK, signing, submission, polling or live validator runs. The [actual submitter](https://github.com/taostat/blockmachine-validator/blob/2c7bcc20b230d21df32d78c715593b67f4a42c5b/chain/submitter.py#L50-L110) selects the proof path and [handles retries separately](https://github.com/taostat/blockmachine-validator/blob/2c7bcc20b230d21df32d78c715593b67f4a42c5b/chain/submitter.py#L185-L225).

The shared test vector has 91 raw u16 pairs from Finney SN51 mechanism 0, validator UID 3, block 9,756,416. The public snapshot records **commit-reveal enabled**. All readbacks here simulate the disabled path for comparison only. No SN19 data, project incident, adoption or maintainer review is implied. We set the synthetic submission boundary to the fixture's `LastUpdate` of 9,756,295, then advance the boundary one block in the stale control. This does not attribute a real submission.

### Same-input results

The Blockmachine column is the method's `landed` field. Its sorted comparison preserves complete pairs, multiplicity and explicit zeroes while ignoring order. It also requires `LastUpdate >= since_block`. Weightshift runs [the actual verifier](../src/verify.mjs) through [outputs.check](../tools/outputs.py). Submitted arrays serve as the reference and returned pairs as the candidate. The `sdk` slot under `network=replay` avoids fabricating a chain observation. A row match says nothing about freshness or inclusion.

| Synthetic case | Blockmachine | Weightshift | Explanation |
|---|---|---|---|
| Unchanged | True | PASS | Both match |
| Reverse complete pairs | True | PASS | Pair order has no meaning |
| Swap only two amounts | False | BLOCK | Same values, different UIDs |
| Omit first pair | False | BLOCK | UID 1 missing |
| Add (0, 0) to readback | False | BLOCK | Extra UID 0 |
| Omit (0, 0) from readback | False | BLOCK | Missing UID 0 |
| Include (0, 0) on both sides | True | PASS | Explicit zero preserved |
| Repeat first pair in readback | False | BLOCK | Repeated UID |
| Empty readback | False | BLOCK | All 91 pairs missing |
| Read timeout | None | UNKNOWN | No evidence returned |
| Same row, older update | False | PASS | Only Blockmachine checks age here |
| Duplicate first pair on both sides | True | ERROR | Invalid reference in Weightshift |
| Trailing submitted UID without an amount | True | ERROR | Python zip drops the unmatched tail |
| Swap two amounts on both sides | True | PASS | The wrong mapping agrees with itself |

The malformed inputs probe this function in isolation. The upstream caller derives both arrays from the same normalized list. We have no evidence of an unequal-length submission or a duplicate row reaching production. Zero cases test literal row semantics only. Apply SDK filtering and normalization before comparing different representations.

### Additional control with an independent lock

For `swap_both` alone the runner also passes a separate lock containing the original row, scope and required stage. The packet omits its own reference. The same candidate now returns `BLOCK MISMATCH`. The JSON field `results.swap_both.independentReference` records both UID differences and the two unique moves. This extra check changes the information supplied. The intact fixture stands in for a separately reviewed reference in this experiment. In a real integration, preserve the approved mapping before the transformation under test and retain the validator's own timing and commit-reveal checks.

### Review the reference in a browser

Open [Reference test](../index.html#en-reference). Select **Use reviewed lock** and then **Restore both pairs**. The first two steps supply identical candidate arrays. The third keeps the lock fixed while repairing the two recipients. Run `node tools/judge.mjs` for the same assertions. The shared-error fixture is a controlled replay, separate from a live chain submission. Malformed references in the duplicate and trailing-UID controls now return the same `AMBIGUOUS_REFERENCE` reason through Python and the CLI.

To enforce a separate update boundary on a bound chain observation, see the [optional update rule](observe.md). The table above still uses the SDK replay slot for row-only controls. It does not exercise that rule.
