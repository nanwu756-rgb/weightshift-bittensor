# What would the upstream checks have told us?

[Runner](../tools/trial_floor.py) · [Tests](../tests/test_trial_floor.py) · [Conversion inputs, pins and license review](floors.md)

**Both projects' new assertions catch the original omission.** The earlier checks selected here stay clear on the same rows. A validator author can make a hand-written check equally precise. Weightshift provides a common policy lock, exit code and structured list of every changed UID across projects.

## Reproduce

Run from the repository root with Python 3.10+ and Node 22+. The runner needs only the standard library and the existing local gate.

```sh
python -B tools/trial_floor.py --fetch
python -B tools/trial_floor.py --json
python -B -m unittest discover -s tests -p "test_trial_floor.py" -v
```

- `--fetch` reads ten public files from immutable GitHub revisions. It verifies complete-file SHA-256 values after LF normalization and one final newline. It runs the five [conversion sources](floors.md), checks their output against the stored observations, and evaluates the selected, reviewed test and guard expressions on those rows. Add `--json` to get machine-readable results from this run. If any source is missing or changed, the command fails.
- With no source option, `recorded-checks` uses recorded outcomes for the upstream predicates and verifies the saved conversion fixtures offline. Both modes run the local JavaScript gate on every row. An expected block is a successful reproduction. This tool exits nonzero if the replay differs from the recorded result.
- To use a verified cache, replace `--fetch` with `--source-dir DIR`. Use the five filenames in [floors.md](floors.md) plus `lium-tests-<revision>.txt` and `gm-tests-<revision>.txt` at both revisions and `gm-submit-<revision>.txt` at the parent. Use full 40-character revisions. The five extra files are linked below. The cache is read-only and upstream Python files are excluded from the distribution.

## Results on four conversion outputs

The observations come from the [Lium](../fixtures/provenance/lium.json) and [GM](../fixtures/provenance/gm.json) fixed regression inputs run on each parent and fix. Missing means the UID was absent. The check for a protected UID is an explicit policy decision.

| Project and revision | Selected parent checks | Output assertions from fix | Gate result under reviewed lock |
|---|---|---|---|
| Lium parent | Clear | First array assertion fails at line 1213 | `BLOCK sdk` · UID 2 expected 1, missing |
| Lium fixed | Clear | Pass | `PASS sdk` |
| GM parent | Clear | Missing UID 7 raises `KeyError` at line 175 | `BLOCK budget` · UID 7 expected 1, missing · UID 99 expected 65534, got 65535 |
| GM fixed | Clear | Pass | `PASS budget` |

### Lium

The parent [test capture and UID helper](https://github.com/Datura-ai/lium-io/blob/ba2e4d595bbbfd98dabc31df3fd6b9afcee4a2aa/neurons/validators/tests/test_incentive_flow.py#L43-L70) observes the input of the mocked SDK processor. We apply its projection at line 44 to the constructed float array. UID 2 is present with a positive score there. The [historical SDK guards](https://github.com/RaoFoundation/bittensor/blob/955efa9dc819f5c39cd45685f352bcb693b8e90b/bittensor/utils/weight_utils.py#L181-L212) check negative weights, negative UIDs, unequal lengths and zero total before quantization. None triggers. Only after that step does the parent drop UID 2. The same guards serve as a baseline for both runs even though the fix replaces this converter.

We use the [fixed regression's two array assertions](https://github.com/Datura-ai/lium-io/blob/9d6e15d6ff6e2a5eb0bf3a4497668581a6aabdf1/neurons/validators/tests/test_incentive_flow.py#L1203-L1215) with the old and new output arrays. The parent has no floor counter. The separate conversion replay checks the counter only on the fix. A [second upstream test](https://github.com/Datura-ai/lium-io/blob/9d6e15d6ff6e2a5eb0bf3a4497668581a6aabdf1/neurons/validators/tests/test_incentive_flow.py#L1248-L1275) also names the missing UID and reports the submitted map using a different cap UID. We did not run that asynchronous test.

### GM Validator

The parent [submission guards](https://github.com/taostat/gm-validator/blob/3e858d2bd956c065d9ee7eb06ad702761c5c7f33/validator/src/gm_validator/bittensor_real.py#L168-L194) check the two array lengths and skip empty rows. The sum is logged there. We separately apply the [parent property test's sum assertion](https://github.com/taostat/gm-validator/blob/3e858d2bd956c065d9ee7eb06ad702761c5c7f33/validator/tests/test_alpha_economics.py#L194-L208) to each output. Both sums equal 65535. The [fixed assertions](https://github.com/taostat/gm-validator/blob/ca7ec12bbbbd7b72039e7e47fad9e7bb1e7254c1/validator/tests/test_alpha_economics.py#L167-L177) check UID 7, the fixed total and the residual balance at UID 99. They stop at the first failed lookup on the parent. The runner skips the submitter's network identity check because this testnet-shaped example has no verified NetUID.

## Controls and limits

We reverse both arrays together on each fixed output as **two separate synthetic controls**. The Lium array assertion fails on order, while GM's lookup and the gate still pass. This tests two different contracts. If stable order matters, retain a separate order assertion.

Only selected expressions run on known inputs. The reported line and error class describe the first failing expression without pytest's assertion formatting. No whole suite, generated property examples, validator process, wallet, transaction or external maintainer session is exercised. Timing, adoption, detection rates on unseen faults and actual payments are outside this experiment. The expected rows and protection policies were chosen with the published fixes in view. A flawed reference can mislead any exact comparison.

Lium and the archive SDK use MIT licenses. GM uses Apache-2.0. The [dependency and maintenance review](floors.md#exact-boundaries-and-upstream-decisions) explains why the historical services stay separate from the live reader. Only reviewed expressions from the exact pins run, with no imports, assertion messages or branch bodies. Review the files and the extraction points together before changing any pins. The restricted namespace alone cannot safely evaluate arbitrary Python.
