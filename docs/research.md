# Research and implementation choices

## Review edition

[Blockmachine's readback check](trial-blockmachine.md) motivated checking when a matching row was updated. The [runtime and SDK evidence](observe.md) also shows why commit–reveal needs separate treatment. We preserved the row verdict and added an optional lock policy with no inference of settlement. The reference experiment switches between a correlated submission and an independently preserved input on the same output.

The [NDJSON specification](https://github.com/ndjson/ndjson-spec) informed the [three independent JSON frames](integrity.md) used by the Python bridge. This avoids combining three valid documents under a single byte limit. The composite action follows [GitHub workflow outputs and summaries](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands) to make a held release auditable without a custom runner. [jsPsych filtering](https://www.jspsych.org/latest/reference/jspsych-data/#filtercustom) informed the separation of practice and formal returns before duplicate detection. These are design references without additional runtime dependencies.

## Maintainer comparison

[jsPsych](https://github.com/jspsych/jsPsych) provides timed browser tasks and structured responses. Its [background-tab discussion](https://github.com/jspsych/jsPsych/discussions/3186) motivated recording tab visibility and checking monotonic and wall clocks separately. [METR's published study repository](https://github.com/METR/Measuring-Early-2025-AI-on-Exp-OSS-Devs) distinguishes expected time from observed task duration. We use measured responses and report errors and incomplete work. Neither project's results or code were imported. The local form needs a small fixed set of tasks and offline JSON, so it uses native browser APIs without new dependencies.

The five [source comparisons](trial-comparison.md) test the actual boundaries of selected checks, including controls where the upstream implementation supplies more evidence. The linked notes give version pins, compatibility, maintenance context and license decisions. The new study does not assert that those checks are the complete private workflow of any maintainer.

## What changed the 2.0 design

| Evidence inspected | What it solves | Decision |
|---|---|---|
| [Leadpoet](leadpoet.md) and [Lium and GM Validator](floors.md) | Upstream fixes address filtering, integer rounding and incompatible minimum-vote policies. | Replay the pinned arithmetic before and after each change. Keep budget and emitted units separate. Preserve notices and isolate historical SDK functions from the current SDK. |
| [Ledgerline SDK tests](https://github.com/duongnq2798/ledgerline/blob/main/tests/score/test_weights_sdk.py) and [published round](holdout.md) | A team can independently test its quantization against the SDK. | Include a strict hand-written baseline and a real external scoring record. Reuse only the reviewed MIT scoring slice documented in the round notes. |
| [SubnetRehearsal](https://github.com/otis-tran/subnet-rehearsal) and [Incentive CI](https://github.com/swiftbotlabs/incentive-ci) | Test validator behavior or scoring changes in a broader rehearsal. | Concentrate on mismatches between outputs for the same proposed row. A lightweight capture fits an existing test without a local node. |
| [WeightTrace](https://github.com/cncpyro/weighttrace) and [Provenonce](https://github.com/provenonce-ai/sn87-provenonce-public) | Inspect update timing or trace recorded output from evidence. | Bind records to mechanism and identity. Keep a recent commitment distinct from an observed public row and a confirmed new settlement. |
| [jsdiff](https://github.com/kpdecker/jsdiff) | Compare ordered sequences and text. | A reordering of complete pairs is valid here. Key by UID, guard duplicate IDs and link only unique positive values. No diff dependency is needed. |
| [GitHub workflow commands](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands) | Attach summaries and machine outputs to a job. | Use a local [gate action](../gate/action.yml) with a separately reviewed lock and distinct status codes. |

Project comparisons are design references only unless a reuse boundary is listed. The linked reproduction notes document the exact source, maintenance snapshot, license, compatibility choices and limits for each copied helper. [SDK setup](live.md), [capture](capture-v11.md) and [hosted checks](ci.md) describe the current runtime.

## Earlier impact lab

The [2026 Bittensor Global Hackathon](https://www.hackquest.io/hackathons/2026-Bittensor-Global-Hackathon) lists local validator testing and weight debugging under Track 2. **Can a scoring change pass at full adoption and still cross a release limit partway through?** One [deliberately constructed SN64 case](rollout.md) passes in 20 of 120 orders. All orders end at the same distribution. Checking only the final state would miss 100 blocked sequences.

## Related tools

| Project and scope | Decision for Weightshift |
|---|---|
| [Subnet Sentinel](https://github.com/samertall/subnet-sentinel) is a public Track 2 prototype. Its README describes seeded miner outages, latency, synthetic duplicates and JSON exports. | The browser-first workflow makes experiments easy to share. Our inputs are captured voting rows and a proposed replacement patch. Reviewers can replay the first blocked step in CI and search for a passing sequence. The repository declares no license. No source or assets were reused. |
| [Yuma Simulation](https://github.com/bittensor-church/yuma-simulation) compares consensus versions on synthetic and archived metagraphs. Its [manifest](https://github.com/bittensor-church/yuma-simulation/blob/master/pyproject.toml) declares MIT and Python 3.11–3.12. The repository is archived. | Its paired experiments informed our baseline and candidate design. Sharing a small JavaScript engine between CLI and browser avoids maintaining a separate Python simulation service. |
| [Interactive Yuma Simulator](https://github.com/bittensor-church/interactive-yuma-simulator) provides visual consensus experiments. Its setup uses Docker and [Python 3.11](https://github.com/bittensor-church/interactive-yuma-simulator/blob/master/pyproject.toml). | We adopted the idea of inspecting a change interactively and focused the view on which validator update first broke a gate. No clear project license was found. This was a design reference only. |
| [Argo Rollouts](https://github.com/argoproj/argo-rollouts) is an actively maintained Apache-2.0 Kubernetes controller with [analysis steps](https://github.com/argoproj/argo-rollouts/blob/master/examples/rollout-analysis-step.yaml). | Its staged checks informed the prefix gates. Weightshift evaluates a hypothetical order offline and has no deployment privileges. |

## Model and search

The maintained Apache-2.0 [Subtensor pallet](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/pallets/subtensor/Cargo.toml) anchors the [model and reference cases](model.md). We independently implemented sparse column sorting, stake-weighted clipping and one incentive pass in JavaScript. Fixed-point runtime behavior, future eligibility and validator dividends are outside this approximation.

[NetworkX DFS](https://networkx.org/documentation/stable/reference/algorithms/generated/networkx.algorithms.traversal.depth_first_search.dfs_edges.html) illustrates ordered traversal. [Keon's bitmask example](https://github.com/keon/algorithms/blob/main/algorithms/dynamic_programming/bitmask.py) illustrates memoizing visited subsets in a route search. Both are algorithm references. Neither Python implementation was imported or translated.

In [our planner](../src/check.mjs), a fixed set of updated rows defines the entire current matrix. Once a subset fails a gate, or all its continuations are exhausted, reaching it by another passing prefix cannot help. A BigInt mask identifies that subset. The planner stops at the first passing order, verifies it by replay and reports budget exhaustion separately. It makes no optimality claim. [Exhaustive enumeration](../examples/mixed.mjs) checks the small example independently of this pruning rule.

## Data and interoperability

- [Subnet Red Team Kit](https://www.hackquest.io/projects/Subnet-Red-Team-Kit) also targets local testing of Bittensor incentive behavior. Its public project description made a generic simulator or CI hook insufficient differentiation. We focused on counting passing rollout orders, minimizing peak redistribution and checking observed u16 records. No competitor code, datasets or assets were imported.
- [Google OR-Tools](https://github.com/google/or-tools/blob/stable/ortools/graph/hamiltonian_path.h) and [NetworkX](https://github.com/networkx/networkx) informed the subset recurrence and the small-case enumeration oracle. The [order proof](orders.md) covers licensing and explains why this task only needs a set of changed rows.
- [Bittensor 11.3.15](https://pypi.org/project/bittensor/11.3.15/) and [bittensor-core 0.1.22](https://pypi.org/project/bittensor-core/0.1.22/) are the maintained Apache-2.0 optional runtime dependencies for [real mainnet reads](live.md). The official [migration guide](https://www.bittensor.com/docs/migration) led to one pinned SDK view for each state. The [node guide](https://www.bittensor.com/docs/guides/running-a-node) informed the archive default and explicit historical re-read. Using the runtime's [stored incentive conversion](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/pallets/subtensor/src/epoch/math.rs#L21-L55) gives a second, integer comparison alongside continuous TV. The implementation is independent JavaScript.
- [Maturin](https://github.com/PyO3/maturin) (MIT or Apache-2.0, maintained) built the official Rust extension locally on Windows with 1.16.0, within the source release's 1.7–1.x build interval. [Cargo source replacement](https://doc.rust-lang.org/cargo/reference/source-replacement.html) allowed a locked build against verified local dependencies. The [conda-forge OpenSSL feedstock](https://github.com/conda-forge/openssl-feedstock) provided the Windows build of [OpenSSL](https://github.com/openssl/openssl) 3.5.10 (Apache-2.0), used for dynamic linking. The native build excludes the Unix-dependent wallet migration prover. No build tool or dependency binary is distributed. Linux users can install the stock wheel.

- The [maintained v11 SDK](https://github.com/RaoFoundation/subtensor/blob/main/sdk/python/pyproject.toml) declares Apache-2.0 and Python 3.10–3.14. Its [migration guide](https://www.bittensor.com/docs/migration) separates typed metagraphs from weight reads. The [bridge](integration.md) joins same-block inputs, accepts already emitted u16 rows and optionally calls the installed SDK for restrictive clipping. The old SDK is archived.
- [Taoswap](https://docs.taoswap.org/developers/) provides read-block metadata and full voting vectors without an API key. [Capture checks](data.md) reject truncated rows and mismatched blocks. Validator labels remain an indexer approximation. The [API terms](https://docs.taoswap.org/developers/api-terms/) govern automated access, regional eligibility and rate limits separately from the code license. Third-party price and volume data are excluded.

## Subnet integrations

We tested the boundary where a scoring implementation becomes a voter row. A generic normalize call can miss earlier rounding, floors or skipped submissions. These checks use selected upstream functions and public chain observations, without running full network services. No claims of operator adoption or release attribution follow from these tests.

| Pinned implementation | What it handles | How it changed Weightshift |
|---|---|---|
| [Taoshi Vanta SN8](https://github.com/taoshidev/vanta-network/tree/4e37061067b7a42b464854bd4e84080082d45d44), maintained, MIT, Bittensor 10.3.0 | Debt scoring, challenge floors and pre-submission normalization | The [Vanta adapter](vanta.md) matches the legacy list path's float32 conversion and reports lost positive votes. We used reviewed functions to generate two constructed input vectors. The v11 chain reader stays in its own environment. |
| [Datura Lium SN51](https://github.com/Datura-ai/lium-io/tree/86275b1d6d912ca23da5f3789ea2ab9bac34dbee), maintained, MIT, Python 3.11–3.12 and Bittensor 10.5.0 | GPU eligibility floors and an intermediate integer report | Four helpers with their MIT notice are included in [tools/lium.py](../tools/lium.py). The [report adapter](lium.md) checks the exact height and re-normalizes before replay. Public chain emissions can disambiguate the precision of the stored incentive field. The separate service dataset is excluded. |
| [Chutes API SN64](https://github.com/chutesai/chutes-api/tree/3b5609f42f84e29dea374382ef1fa95b0fda329c), archived, MIT, Python 3.10–3.12 | Pre-submission truncation of compute-based scores | [The adapter](chutes.md) independently implements the reviewed conversion and models the subsequent storage upscaling. An opt-in online check resolves score keys in memory and rejects changed registrations. The archived source cannot attest to the current deployed implementation. |

The [historical experiment](history.md) checks the largest observed movement from the original dataset. This is separate from the constructed or re-encoded candidate experiments. The [CI record](ci.md) describes hosted checks, version selection and runner dependencies.

## Runtime and distribution

| Component | Purpose and compatibility |
|---|---|
| [Node.js](https://github.com/nodejs/node/blob/main/LICENSE) 22+ and [CPython](https://docs.python.org/3/license.html) 3.10+ | Use maintained releases. Node core is MIT with separate third-party notices. [Built-in tests](https://nodejs.org/api/test.html) and [child processes](https://nodejs.org/api/child_process.html) check actual CLI exit codes. Python's PSF-licensed standard library covers capture, conversion and offline tests. No runtime is bundled. |
| [actions/checkout v6](https://github.com/actions/checkout/tree/v6) | This maintained MIT action fetches the source in CI. Its [Node 24 action runtime](https://github.com/actions/checkout/blob/v6/action.yml) requires a compatible Actions runner independently of the local Node minimum. |
| [actions/setup-node v6](https://github.com/actions/setup-node/tree/v6) | This maintained MIT action selects Node 24 on GitHub-hosted Ubuntu for repeatable CLI and build checks. It runs only in CI. |
| [actions/setup-python v7](https://github.com/actions/setup-python/tree/v7) | This maintained MIT action selects Python 3.12 on hosted Ubuntu in the manual network job. The native Linux abi3 wheel supports this interpreter. Mainnet RPC is deliberately excluded from regular pull request CI. |
| [Inter](https://github.com/rsms/inter) via [Fontsource](https://fontsource.org/fonts/inter) | The Latin variable WOFF2 supplies multiple weights without network requests. The build embeds both the font and its [SIL OFL 1.1 notice](../assets/OFL.txt) in the standalone page. |

## Verification and demo production

These are local tool versions. The submission includes the rendered demo and captions. It omits browser binaries, media tools, voice files and model weights.

- [Playwright](https://github.com/microsoft/playwright/releases/tag/v1.62.1) 1.62.1, Apache-2.0, drove Chrome Headless Shell 149 for browser checks. Use a [matching browser build](https://playwright.dev/docs/browsers) when repeating them.
- [@napi-rs/canvas](https://github.com/Brooooooklyn/canvas) 0.1.100, MIT, handled pointer overlays, captions and cropping. [FFmpeg](https://ffmpeg.org/legal.html) 8.1.1 encoded the recording. The local build reports GPL-3.0-or-later via `ffmpeg -L`.
- [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) provided Apache-2.0 model weights and the [af_heart voice](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md) for synthetic narration. [kokoro-onnx 0.4.7](https://pypi.org/project/kokoro-onnx/0.4.7/) is the MIT Python wrapper used for this recording. Newer releases have different environment requirements.
