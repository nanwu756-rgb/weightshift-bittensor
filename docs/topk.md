# One validator, one more vote

On the saved [SN51 Finney settlement at block 9,756,416](../fixtures/finney-51-9756416.json), validator UID 3 carries 67.1208% of the included stake. What happens if this validator keeps just its strongest scores and all other validators leave their votes unchanged?

| One-row proposal | Moved share | Largest loss | Targets lost | UID 66 modeled share | Default gate |
| --- | ---: | ---: | ---: | ---: | --- |
| Keep the top 30 | 0.946019% | 0.101237 pp | 1 | 0% | BLOCK |
| Keep the top 31 | 0.844782% | 0.073718 pp | 0 | 0.102105% | PASS |

**The two emitted rows differ by one pair, `[66,82]`.** With K = 30, support for UID 66 falls from 100% to 32.8792% of included stake. The threshold is 32767 / 65535, approximately 49.9992%. The consensus cap drops to zero. The target loses its entire modeled baseline share of 0.101237%. The five-percent movement and two-percentage-point loss gates would both pass, but the disappearance of a target starting at or above 0.1% blocks the proposal. Keeping UID 66 restores full support.

The snapshot uses public data captured with Bittensor SDK 11.3.15. These two changes are hypothetical. The test treats existing public weights as proxy scores and holds stake, eligibility and the other seven validator rows fixed. No vote was submitted. The comparison concerns one modeled incentive pass. It does not establish that a real submission would be accepted, that a validator plans this change or that the same K will pass on another block.

## Reproduce the comparison

For the end-to-end check with [the official SDK installed](live.md) and Node 22+, run `python examples/mainnet.py`. This read-only script fetches the pair again, verifies the saved record and retrieves `max_weights_limit = 65535` and `min_allowed_weights = 1` at E. Both proposals meet those two constraints. It checks both rows against SDK normalization, writes temporary files and invokes the actual CLI twice. Exit 0 means both expected outcomes were reproduced, including the deliberate K=30 block. Any failure exits 2. This does not check transaction validity, rate limits, version keys or commit timing.

From the project root run each pair separately with Python 3.10+ and Node.js 22+. Use fresh output names. The first gate deliberately returns exit code 1 and the second returns 0. The files contain only the proposed single-row replacements.

```sh
python -B examples/scorer.py fixtures/finney-51-9756416.json --validator 3 --top-k 30 --out k30.json
node cli.mjs check fixtures/finney-51-9756416.json --candidate k30.json

python -B examples/scorer.py fixtures/finney-51-9756416.json --validator 3 --top-k 31 --out k31.json
node cli.mjs check fixtures/finney-51-9756416.json --candidate k31.json
```

The JavaScript path runs offline with no Python installation, network calls or additional packages.

```js
import { readFileSync } from 'node:fs'
import { topK } from './src/topk.mjs'
import { replay, validateSnapshot } from './src/check.mjs'

const s = validateSnapshot(JSON.parse(readFileSync('fixtures/finney-51-9756416.json')))
for (const k of [30, 31]) {
  const patch = topK(s, 3, k)
  const run = replay(s, patch)
  console.log(k, run.status, run.points[1], run.step(1).changes.find(m => m.uid === 66))
}
```

## Function contract

[`topK(snapshot, uid, k)`](../src/topk.mjs) returns a fresh [version 1 candidate](reference.md#candidate) matching the subnet and block, with exactly one complete replacement row. Its inputs are unchanged. Validate the full snapshot before accepting external files. The scorer checks the version, subnet, block, mechanism, UID lists and selected row. It does not inspect unrelated score rows or determine validator eligibility.

1. Use a positive safe integer K and an existing validator UID with a nonempty row. UID 0 is valid. K above the row length selects the entire row. The snapshot must use mechanism 0 and positive, finite weights within the [replay limits](reference.md#snapshot).
2. Sort the original weights in descending order. Select every target at or above the Kth score, including ties. On [SN8](../fixtures/finney-8-9756459.json), UID 1 with K = 3 retains **six** targets because the cutoff is tied.
3. For each selected score, compute `(score / peak) * 65535` in that order. Round to the nearest integer, choosing the even integer at an exact half. For example, 1.5 and 2.5 both become 2. Omit values that round to zero. Filtering uses the original scores before quantization, so two scores rounding to the same integer can fall on opposite sides of a cutoff.
4. Emit the surviving pairs in ascending numeric UID order. The [epoch model](model.md) applies the ordinary self-vote mask and owner exception later. A formerly nonempty effective row becoming empty triggers the mandatory [cleared gate](orders.md#a-mandatory-check-for-silent-rows).

The return value matches [the Python scorer](../examples/scorer.py) in its default unrestricted score mode. This preset does not apply a restrictive subnet maximum, a required minimum count or production-specific preprocessing. For deployment reviews, export the actual post-processing output from your scorer using the [integration guide](integration.md).

## Verification and references

Run `node --test tests/topk.test.mjs` to execute the [regressions](../tests/topk.test.mjs). Two cross-language tests launch Python with only its standard library. They expect `python` on Windows or `python3` elsewhere. Five CLI runs compare the compact JSON payload exactly, excluding the line ending. A second comparison covers every nonempty validator on the three referenced Finney blocks at K = 1, K = 3 and full row length, plus a synthetic half-even case. These comparisons test the two scoring paths, independently of the live SDK capture.

* The maintained [Bittensor v11 weight intent](https://github.com/RaoFoundation/subtensor/blob/main/sdk/python/bittensor/intents/weights.py) specifies maximum-based scaling, u16 quantization and removal of zeros. The [SDK project](https://github.com/RaoFoundation/subtensor/blob/main/sdk/python/pyproject.toml) uses [Apache-2.0](https://github.com/RaoFoundation/subtensor/blob/main/LICENSE). This JavaScript implementation follows the documented numeric behavior independently. It adds no SDK or signing code to the browser.
* [Python's round](https://docs.python.org/3/library/functions.html#round) chooses the even neighbor at an exact tie. [JavaScript's Math.round](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Math/round) sends an exact half toward positive infinity. An explicit check for an odd lower neighbor preserves Python compatibility in the browser.
