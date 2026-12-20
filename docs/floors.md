# When a positive score becomes zero

[SN51 evidence](../fixtures/provenance/lium.json) · [GM evidence](../fixtures/provenance/gm.json) · [Source runner](../tools/upstream_floor.py)

A validator can deliberately keep a small positive weight. Other policies allow it to disappear. These two upstream fixes preserve it under **different arithmetic constraints**. Both use constructed regression inputs from the maintainers' tests. We ran the relevant functions on both sides of each fix. No production inputs, signed transactions or individual payment records are involved.

| Project | Identical input on both revisions | Parent output | Fixed output | Independent requirement |
|---|---|---|---|---|
| Lium SN51 | Processed scores for UIDs 1, 2, 3 are 1, 0.000000001, 0 | UID 1 gets 65535 | UID 1 gets 65535 and UID 2 gets 1 | Keep the maximum at 65535 and omit the explicit zero |
| GM Validator | UID 7 gets the share 0.000064 / 2415. UID 99 absorbs remainder | UID 99 gets 65535 | UID 7 gets 1 and UID 99 gets 65534 | Keep the **sum** at 65535 |

In Lium, rounding the small score after multiplying by 65535 gives zero. Lifting it to one changes the total to 65536, which this policy permits. In GM, a separate fixed budget forces that unit to come from the residual allocation. The GM numbers are from the upstream testnet example. This replay has no verified testnet NetUID or historical block, so the NetUID is null. Neither experiment establishes what a wallet received.

## Verify in a clean checkout

Run from the repository root with Python 3.10 or newer. Only the standard library is required.

```sh
python -B tools/upstream_floor.py
python -B -m unittest discover -s tests -p "test_upstream_floor.py"
python -B tools/upstream_floor.py --fetch
```

The first command checks the stored JSON against explicit expected records offline. The tests check the two policies, source checks and deterministic output. Only the last command downloads and executes reviewed source excerpts. It requests five fixed raw GitHub files without credentials, verifies each complete file's SHA-256 after normalizing line endings to LF and ensuring one final newline, and selects the specific assignments and pure functions below. It executes no upstream imports or validator loops. Each fresh result must match the checked-in JSON. A missing file, failed connection or changed digest fails the command. There is no silent substitution of stored observations.

To inspect a fresh JSON record on stdout, append `--emit lium` or `--emit gm` to the fetch command. To replay saved sources without a network connection use `--source-dir DIR` in place of `--fetch`. Save the five linked Python files as `lium-<revision>.txt`, `gm-<revision>.txt` and `sdk-<revision>.txt` with complete 40-character revisions. Local files undergo the same verification. Source files are not shipped. The source selector is for these reviewed pins only. Review the whole source and extraction logic together before updating any digest.

## Exact boundaries and upstream decisions

- **[Lium](https://github.com/Datura-ai/lium-io/commit/9d6e15d6ff6e2a5eb0bf3a4497668581a6aabdf1)**, [MIT](https://github.com/Datura-ai/lium-io/blob/9d6e15d6ff6e2a5eb0bf3a4497668581a6aabdf1/LICENSE), [maintained in December 2026](https://github.com/Datura-ai/lium-io/commit/86275b1d6d912ca23da5f3789ea2ab9bac34dbee). The [parent call](https://github.com/Datura-ai/lium-io/blob/ba2e4d595bbbfd98dabc31df3fd6b9afcee4a2aa/neurons/validators/src/clients/subtensor_client.py#L392-L394) uses the [9.10.1 dependency](https://github.com/Datura-ai/lium-io/blob/9d6e15d6ff6e2a5eb0bf3a4497668581a6aabdf1/neurons/validators/pyproject.toml). The [fixed helper](https://github.com/Datura-ai/lium-io/blob/9d6e15d6ff6e2a5eb0bf3a4497668581a6aabdf1/neurons/validators/src/clients/subtensor_client.py#L52-L83) and call at line 423 use the same post-processing input. A 64-bit integer array and 32-bit float array provide the same `.tolist()` interface as the upstream numerical test. This boundary excludes live metagraph filtering and the later [additional eligibility rule](lium.md).
- **[Bittensor 9.10.1](https://github.com/RaoFoundation/bittensor/blob/955efa9dc819f5c39cd45685f352bcb693b8e90b/bittensor/utils/weight_utils.py#L167-L212)**, [MIT](https://github.com/RaoFoundation/bittensor/blob/955efa9dc819f5c39cd45685f352bcb693b8e90b/LICENSE), historical SDK. Only its u16 constant and converter are used by the parent. This preserves the pinned behavior without installing a second SDK alongside the current Finney reader.
- **[GM Validator](https://github.com/taostat/gm-validator/commit/ca7ec12bbbbd7b72039e7e47fad9e7bb1e7254c1)**, [Apache-2.0](https://github.com/taostat/gm-validator/blob/ca7ec12bbbbd7b72039e7e47fad9e7bb1e7254c1/LICENSE), [maintained in December 2026](https://github.com/taostat/gm-validator/commit/94625e3dceb243b8e9d95121e3370d2984c3f04b). The [parent](https://github.com/taostat/gm-validator/blob/3e858d2bd956c065d9ee7eb06ad702761c5c7f33/validator/src/gm_validator/alpha_economics.py#L117-L164) and [fix](https://github.com/taostat/gm-validator/blob/ca7ec12bbbbd7b72039e7e47fad9e7bb1e7254c1/validator/src/gm_validator/alpha_economics.py#L117-L250) use Decimal with precision 28. The fixed version adds overflow reclaim and water-level helpers. The full [service](https://github.com/taostat/gm-validator/blob/ca7ec12bbbbd7b72039e7e47fad9e7bb1e7254c1/validator/pyproject.toml) requires Python 3.13+ and a different Bittensor generation. The selected arithmetic has no SDK or service dependencies.

The fresh path also checks a constructed Lium pair on either side of half a u16 tick and a GM oversubscription case with two large shares plus 100 tiny positive shares. The GM parent keeps zero of those 100 tiny shares, the fix keeps all 100, and both retain the total and the ordering of the two largest contributors. These are additional stress controls for the selected functions, not incident counts.
