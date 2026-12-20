# Weightshift 2.0

[**Watch the 1:56 pitch**](https://nanwu756-rgb.github.io/weightshift-bittensor/review.html) · [**Try the 91-pair test**](https://nanwu756-rgb.github.io/weightshift-bittensor/#en-reference) · [Pitch slides](demo/Weightshift.pptx) · [Project brief](docs/proposal.md) · [CI and Finney runs](https://github.com/nanwu756-rgb/weightshift-bittensor/actions)

All 91 entries in a simulated readback matched the submitted weights. Two miners still got each other’s weights. Open the [reference test](https://nanwu756-rgb.github.io/weightshift-bittensor/#en-reference), choose **Use reviewed lock**, then **Restore both pairs** to see why.

**Weightshift checks which miner gets each weight before a Bittensor validator signs.** It compares the gateway and SDK outputs with an independently reviewed reference and shows where the two diverge. No wallet or transaction is needed.

[Open the review desk](https://nanwu756-rgb.github.io/weightshift-bittensor/) · [Finney evidence](https://nanwu756-rgb.github.io/weightshift-bittensor/#en-proof) · [Controlled benchmarks](https://nanwu756-rgb.github.io/weightshift-bittensor/#en-bench) · [Developer guide](docs/integrity.md) · [Pitch](docs/submission.md) · [中文指南](docs/中文指南.md)

**Offline review.** Download the repository ZIP, extract it and open `review.html` for the chaptered pitch or `index.html` for the interactive checker. The local [video](demo/Weightshift.mp4) includes English captions and a [text transcript](demo/transcript.txt).

Start with **Leadpoet**. Compare the original, first patch and fixed version. Switch to **Two outputs** for a real SDK build with controlled state. A gateway that sorts only the UIDs fails while the SDK output passes. Fix the pairing and check both outputs again.

**Try two counterexamples.** In [Reference test](index.html#en-reference) the same 91 pairs pass when both sides share a mistake. Choose **Use reviewed lock** to reveal the swap between UIDs 1 and 7. Restore both pairs and check the same reference again. This is a [controlled replay](docs/trial-blockmachine.md). On [Finney evidence](index.html#en-proof) require an update since block 9,757,051. The public row matches, but four pending commitments keep the result unknown. [Reproduce both decisions](docs/integrity.md).

**Review in one command** with Node 22+ from the project root. Run `node tools/judge.mjs` to verify the bundled outcomes, see the actual UID changes and replay 938 probes. This reads stored evidence offline. For fresh SDK outputs, see the [capture recipe](docs/capture-v11.md). [Run the Finney workflow](docs/ci.md) manually to check public archives and SDK outputs. It also runs when its own workflow file changes on the release branch.

![Leadpoet weight review](demo/preview.png)

The offline HTML needs no installation. To inspect individual examples, run these commands separately.

```sh
node gate.mjs fixtures/gate/leadpoet-before.json --lock fixtures/gate/leadpoet-lock.json
node gate.mjs fixtures/gate/leadpoet-fixed.json --lock fixtures/gate/leadpoet-lock.json
node tools/regression.mjs
```

The first example deliberately exits 1. Exit 0 is agreement, 1 a confirmed difference, 2 a malformed input and 3 insufficient evidence. Pin an independently reviewed reference for CI. The browser accepts a separate lock and two pinned observation contexts. It cannot authenticate the source of uploaded files.

| Evidence | What it can establish |
|---|---|
| [Leadpoet](docs/leadpoet.md), [Lium and GM Validator](docs/floors.md) | Pinned historical arithmetic with controlled inputs, before and after real fixes |
| [Ledgerline](docs/holdout.md) | Six independently recalculated pairs match a published testnet log. No operator adoption claim |
| [Mainnet](docs/observe.md) | Same validator, two mechanisms. Ten blocks apart, a new commitment appears while the public row stays unchanged |
| [Comparison](docs/regression.md) | 134 rows × 7 controlled cases. A strict hand-written map check also catches the injected mismatches |

[Walkthrough](https://nanwu756-rgb.github.io/weightshift-bittensor/review.html) · [English captions](demo/Weightshift.en.srt) · [中文字幕](demo/Weightshift.zh-CN.srt) · [CI and network verification](docs/ci.md)

## Maintainer pilot · offline protocol

[Offline trial](trial.html) · [Protocol and scoring](docs/pilot.md) · [Upstream comparison](docs/trial-comparison.md)

Leave the session code blank to practise. The form has no upload mechanism. The verifier runs inside the page. The study tests the added value of a prepared report beside an operator's usual check. Use `node tools/trial-results.mjs` for the empty state, or supply a private roster and consented returns as described in the protocol. Internal replays and browser tests provide no maintainer time estimates.

## Impact lab · earlier distribution and rollout checks

[Open the offline lab](lab.html) · [Subnet cases](lab.html#cases) · [Finney settlements](docs/live.md)

### A real change on SN51

Between two successive settlements, UID 199’s normalized incentive share fell from **2.7200% to 0.4352%**. Six revealed rows changed. Which one mattered most? Open **Cases** and select **UID 3 only**, then **Other five rows**. On the earlier stake distribution, all 32 subsets that include UID 3 cross a default review limit. The other 32 pass. A historical review can identify a sensitive change without establishing its cause. [Inspect the evidence and selection method](docs/history.md).

The three [upstream integrations](docs/research.md#subnet-integrations) cover distinct scoring pipelines. The Vanta test preserves the older SDK's float32 boundary, Lium handles the minimum vote and a second normalization, and Chutes exercises its archived two-stage conversion. Their candidate changes are controlled experiments. Run `node tools/cases.mjs` with Python and Node to regenerate and verify all examples.



## A failure the final check misses

Five proposed weight changes on a saved **SN64 Chutes** matrix finish with **2.94%** of modeled miner incentive redistributed. The limit is 5%. Check the intervening states and a different picture emerges.

| Order | Peak moved | Largest individual loss | Final moved | All steps |
| --- | ---: | ---: | ---: | --- |
| Largest stake first | 6.76% | 2.96 pp | 2.94% | Block |
| Smallest stake first | 6.59% | 1.33 pp | 2.94% | Block |
| UID ascending | 5.54% | 1.33 pp | 2.94% | Block |
| Fast planner | 4.14% | 1.69 pp | 2.94% | Pass |
| Lowest passing peak | **3.89%** | 1.72 pp | 2.94% | Pass |

The baseline is public indexed data from block 9,756,364. The replacement rows form a **deliberately constructed stress case**. Of the 120 possible sequences, 20 pass the same gates. This is an exhaustive result for one case. It says nothing about the frequency of real incidents. [Reproduce all 120](docs/rollout.md).

## Try the impact lab in a minute

Download or extract the project and open **lab.html** in a modern browser. On a repository page, download the raw HTML first. The single file includes the engine, styles, font, three indexed examples and twelve paired settlements. It works offline.

1. Start at step 2 on **Mixed rollout**. Click **Final** and compare 2.94% with the earlier peak. The top badge evaluates the whole rollout.
2. Click **First breach** and open **UID 207**. Every validator still backs this miner, but the consensus cap fell from 14.99% to 11.53%.
3. Choose **Explore orders**. Only 20 of 120 pass. **Replay this order** applies the minimum-peak sequence found across 32 subsets. The candidate rows and gates stay fixed.
4. Choose **Export case** to share all inputs and the chosen order. **Import** accepts the case in a fresh tab. **Report JSON** contains the results.
5. Open **Mainnet → Test top 30**. Only SN51 validator 3 changes. Open UID 66 to see how it loses majority support. Close the dialog and choose **Try top 31**. One additional vote prevents the disappearance.

## What actually matched mainnet?

Twelve Yuma settlements on SN8, SN51 and SN64 were captured and re-read with Bittensor SDK 11.3.15. The one-epoch replay reproduced 3,072/3,072 stored incentive integers, including all 397 nonzero entries. Continuous shares still differed by 0.002864%–0.132730% in total variation. The previous distribution alone matched SN8 on all four boundaries. These retrospective checks use revealed rows and settled activity. They provide no forecast of future payouts.

Run `node tools/audit.mjs` to reproduce the table offline. With [the optional SDK installed](docs/live.md), use `python tools/live.py 51 --verify fixtures/finney-51-9756416.json` to check the exact block pair against Finney. The Windows capture used an official native core built without the optional local wallet migration prover. The web app requires no account or RPC connection.

## Use the same engine from a terminal

For a single end-to-end network test with the optional SDK installed, run `python examples/mainnet.py`. It re-reads SN51, checks the historical cap and minimum vote count, compares both candidate rows with the official SDK and runs the local release gate. The expected results are BLOCK at K=30 and PASS at K=31.

Use Node.js 22 or newer from the project directory. No package installation is required. Run the lines individually. The first command deliberately exits 1.

```sh
node cli.mjs check fixtures/mixed.case.json
node cli.mjs plan fixtures/mixed.case.json --bundle reviewed.json
node cli.mjs check reviewed.json --format md
node examples/mixed.mjs
```

To try your own scorer, start with the [Python integration](docs/integration.md). Python 3.10+ is optional. The example trims each saved row to its three strongest targets and ties. The same change passes on SN8 and blocks on SN51 and SN64.

```sh
python -B examples/scorer.py fixtures/sn64.json --out patch.json
node cli.mjs check fixtures/sn64.json --candidate patch.json --bundle case.json
```

The second command exits 1 and writes a reviewable case. Use a new output name each time. Replace the example scoring function with your own. A patch can contain just one validator. Everyone else's votes remain fixed.

If independent operators choose their own update time, use `node cli.mjs orders fixtures/mixed.case.json`. It exits 1 here because 100 sequences fail. The [GitHub Action](docs/action.md) accepts `policy: all` to require every sequence to pass. An inconclusive result blocks release. The fast `plan` command looks for a single passing order.

## What the result means

The model holds stake and eligibility fixed, applies a single Yuma incentive pass per prefix and compares modeled distributions. It flags moved share above 5%, a loss above two percentage points for any miner, or a miner falling from at least 0.1% to zero. Empty allocations and newly cleared effective validator rows always block. Small positive model shares can be truncated to zero in a stored field while the SDK still shows positive emission. See [the SN51 measurements](docs/lium.md). No wallet connection, signing or weight submission exists.

The three frozen input matrices came from [Taoswap](https://docs.taoswap.org/developers/). Baseline distances from their latest reported, normalized incentives ranged from 0.1327% to 2.3809%. Weights can be hundreds of blocks newer than settlement. The model approximates stake, eligibility, masks and fixed-point arithmetic. It cannot predict payouts, transaction validity, adoption order or behavior on every subnet. Use a verified block-pinned input and test the validator itself before deployment.

## Check the implementation

```sh
node --test tests/*.test.mjs
python -B -m unittest discover -s tests -p "test_*.py"
node tools/benchmark.mjs
node tools/cases.mjs
node build.mjs
```

The three HTML files are generated from `web/`, `src/`, `fixtures/` and `assets/`. Rebuild after changing them. The complete test suite requires Python 3.10+ on PATH (`python` on Windows, `python3` elsewhere) for cross-language tests. Check the [workflow history](docs/ci.md) for commit-specific test counts. SDK-specific tests can skip when the optional dependency is absent. Coverage includes 1,000 independently checked randomized matrices, pinned settlement outputs, invalid inputs, CLI exits and order analysis. [Hosted CI](docs/ci.md) also ran the browser, Windows and Ubuntu action tests and stock Linux SDK reads.

## Technical documentation

| Guide | Use it to |
| --- | --- |
| [CLI, schemas and CI](docs/reference.md) | Validate input limits, troubleshoot and reproduce a review |
| [SDK and scoring adapters](docs/integration.md) | Convert a score map or a v11 metagraph |
| [Finney evidence](docs/live.md) and [paired reads](docs/settlement.md) | Re-read a block pair and inspect assumptions |
| [Single-validator Top K](docs/topk.md) | Reproduce the one-vote difference in Python and JavaScript |
| [Exact order analysis](docs/orders.md) and [GitHub Action](docs/action.md) | Test all orders or enforce a specific release policy |
| [Vanta](docs/vanta.md), [Lium](docs/lium.md), [Chutes](docs/chutes.md) | Review pinned source, licenses, conversions and actual test boundaries |
| [Historical case](docs/history.md) and [hosted verification](docs/ci.md) | Reproduce the six-row finding or run the network job |
| [Operator trial](docs/pilot.md) | Run a private advisory review with a real scorer and record a decision |
| [Data provenance](docs/data.md) | Inspect exclusions and capture fresh public inputs |
| [Single-epoch model](docs/model.md) | Audit the calculation and its assumptions |
| [Rollout experiment](docs/rollout.md) | Verify the order search by enumeration |
| [Measurements](docs/validation.md) | Reproduce errors, controls and timing |
| [Research and design choices](docs/research.md) | Compare existing tools and review external licenses |

## Hackathon disclosure

Built for the [2026 Bittensor Global Hackathon](https://www.hackquest.io/hackathons/2026-Bittensor-Global-Hackathon), Track 2, Developer Tools & Infrastructure. Versions 1.x and 2.0 are iterations of one AI-assisted entry built during the event. Version 2.0 adds the pre-signing checker, receiver diagnostics, evidence binding, SDK capture, historical reproductions and the gate action. The earlier distribution simulator is available in the impact lab. No pre-existing competition project is being resubmitted. The code, interactive workflow, replay cases, tests and documentation were developed for this entry. Public protocol descriptions, historical test cases, indexed observations and third-party tooling are credited above. The walkthrough uses synthetic English narration.

The historical routines are credited separately in [Leadpoet](docs/leadpoet.md), [Lium and GM](docs/floors.md) and [Ledgerline](docs/holdout.md). Original software is offered under the [MIT license](LICENSE). Four upstream Lium helpers retain their MIT notice in [the adapter](tools/lium.py). Inter is distributed under [SIL OFL 1.1](assets/OFL.txt). The indexed data retains its [source terms](docs/data.md#source-and-implementation-choices). This independent prototype has no endorsement from the subnet teams or organizers.
