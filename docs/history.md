# Six real row changes on SN51

> This guide covers the [impact lab](../lab.html). For the v2 recipient check use [the packet and action reference](integrity.md), [SDK capture](capture-v11.md) and [mainnet evidence](observe.md).

On 2026-12-18 two consecutive SN51 settlements showed **7.150852%** movement in normalized, stored incentive shares. UID 199 went from **2.720039% to 0.435247%** (raw u16 1,781 to 285). That fact is observable. The workflow below asks what replacing the voting rows alone would have done under the earlier state. It does not establish why scores changed, who released software or whether a defect occurred.

[Inspect in the browser](../lab.html#cases) · [Earlier settlement](../fixtures/history-51-9748856.json) · [Later settlement](../fixtures/finney-51-9749216.json) · [Extractor](../tools/history.py)

## How the pair was chosen

We picked the boundary with the largest carry-forward distance among the [twelve published settlement checks](live.md), SN51 at E = 9,749,216. This is a deliberately selected example and cannot establish frequency. The adapter followed the earlier mechanism step marker to 9,748,856. That additional paired capture is reserved for this comparison. It does not change the denominator of the original twelve-sample audit.

Both settlements used mechanism 0, commit-reveal, runtime 508, the same κ and the same eight eligible validator UIDs. The official SDK re-read both snapshots and confirmed stable hotkey and registration block at all 256 UID positions, keeping the identifiers in memory. The [runtime masks for outdated registrations](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/pallets/subtensor/src/epoch/run_epoch.rs#L818-L926) motivated checking identity separately from matching UID numbers. The stored incentives of the earlier epoch exactly match the later pair's E−1 column.

| What changed | Final continuous TV | Default gates |
|---|---:|---|
| All six rows | 7.142546% | Block |
| UID 3 alone | 7.040095% | Block |
| Only the other five rows | 1.656443% | Pass |

The earlier voter set, stake and eligibility stay fixed. Changed rows were UIDs 3, 41, 72, 104, 189 and 211. The snapshot's `changedWeightRows` measures E−1 to E within one pair. This experiment compares the revealed rows at two successive **settlements**. No intermediate sequence was observed. Evaluating all 64 possible subsets at fixed stake, every one of the 32 containing UID 3 breaches a gate and the other 32 pass. This implies the first failed step in each of 720 modeled orders is the addition of UID 3. Every order of the other five (120/120) passes. A gate breach is a local review signal. A validator with 67.09% of included stake can have a large effect even under normal operation.

## Matching the measurement scale

The continuous gate uses unrounded model shares. The on-chain movement uses recorded u16 values, normalized separately at each end. Subtracting these distances would mix two effects. For the common-scale comparison we truncate each model share to `floor(65535 × share)` before renormalizing. With all six replacements, movement at stored precision is **7.150769%**. The TV distance of that final distribution to the later observed distribution is **0.001723%**. The latter compares full vectors, not their scalar distances. The model never consumes the later incentives when constructing the candidate. Revealed later votes make this a retrospective check.

## Reproduce

Use Node 22+ and Python 3.10+ on PATH. Run commands separately. The all-orders and single-UID-3 gates deliberately return 1. Use unused output names.

```sh
node tools/cases.mjs --json
python -B tools/history.py --out changed.json
node cli.mjs orders fixtures/history-51-9748856.json --candidate changed.json
python -B tools/history.py --only 3 --out only.json
node cli.mjs check fixtures/history-51-9748856.json --candidate only.json
python -B tools/history.py --without 3 --out rest.json
node cli.mjs orders fixtures/history-51-9748856.json --candidate rest.json
```

The exporter is restricted to this pinned pair. It writes compact candidate JSON to stdout by default. `--only UID` and `--without UID` are mutually exclusive. Both require a row that changed. The candidate carries the baseline block plus the source heights in `history`. Patches use the public relative weights verbatim to avoid re-quantization.

With [the optional SDK](live.md), run `python tools/history.py --verify --out fresh.json`. This refuses unstable UID identity and compares each capture with the archive. Failure exits 2. The offline comparison rejects mismatched digests, vote boundaries, missing outcomes or an incompatible consensus mode. Only the online read can recheck the registrations. No private key or submission path is involved.

The [subset regression](../tests/field.test.mjs) checks every subset against the same gates. [Python tests](../tests/test_history.py) cover changed registrations, consensus, changed matrix data, incompatible observations and invalid row selections. `node tools/cases.mjs` regenerates and checks the five bundled patches from the four Python entry points, including the Vanta control. Use `node tools/cases.mjs --write` only to replace [the generated fixture](../fixtures/field.json) after reviewing changes, then `node build.mjs`.
