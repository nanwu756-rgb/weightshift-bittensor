# Weightshift 1.2 reference

> This guide covers the [impact lab](../lab.html). For the v2 recipient check use [the packet and action reference](integrity.md), [SDK capture](capture-v11.md) and [mainnet evidence](observe.md).

Open `lab.html#cases` or `lab.html#zh-cases` to compare a historical row transition and three open-source score conversions. The saved candidates preserve their baseline height. The historical one also records the later source height of the observed votes. [Reproduction commands](history.md) include the case builder, selective row replacement and the optional identity check. The **Below 1 u16** miner filter selects positive modeled shares strictly below one stored unit at the current step. Small nonzero values display additional precision in the browser and CLI. JSON retains the underlying numbers.

## Local inputs

The CLI and the browser use UTF-8 JSON. Maximum size is 6 MiB per file, including a combined case. Use distinct JSON member names. Keep secrets out of all inputs. Exported cases include the entire supplied snapshot and patch, even extra fields. No HTTP requests are made by the offline app. The separate capture command and SDK client require network access.

### Snapshot

```json
{
  "version": 1, "netuid": 64, "block": 1000, "kappa": 0.5,
  "name": "Synthetic example",
  "miners": [{"uid": 7}, {"uid": 9}],
  "validators": [
    {"uid": 1, "stake": 60, "weights": [[7, 75], [9, 25]]},
    {"uid": 2, "stake": 40, "weights": [[7, 80], [9, 20]]}
  ]
}
```

- `netuid` is 1–65535. `block` is a nonnegative safe integer. `mechid` defaults to zero, the only supported mechanism. `kappa` ranges from 0.000001 through 1. Optional `name`, `source` and `capturedAt` are strings up to 500 characters.
- Include 1–4096 distinct target UIDs and 1–256 distinct eligible validators. All UIDs are integers from 0 through 65535. A target's optional `incentive` is an observed fraction in [0,1] used for comparison only.
- Each row has a positive stake in common units, from 1e-15 through 1e25. At most one validator can have `owner: true`. Exclude ineligible rows before import. Include eligible empty rows as `weights: []`.
- Each pair contains a known target UID and a positive weight in [1e-30,65535]. Omit zero pairs. Never repeat a target within a row. Fractions and u16 values both work. Keep units consistent inside each row. The cap is 150,000 edges per input matrix.
- A validator and a target may share the same UID. The [epoch model](model.md) handles diagonal masking. The capture tool retains the union of all observed earners and voted targets. To test a new UID outside this union use a full snapshot.

### Candidate

```json
{
  "version": 1, "netuid": 64, "block": 1000,
  "rows": [{"uid": 2, "weights": [[7, 30], [9, 70]]}]
}
```

Each row **replaces** the entire outgoing vector for that validator. Unlisted validators stay fixed. The snapshot and candidate must agree on block, subnet and mechanism. Supply at least one row. Provide a complete projection of any on-chain clipping and quantization you expect. Browser imports of a candidate use the currently selected snapshot. Importing a snapshot alone runs an explicit unchanged control.

### Review case and evidence

A case contains `kind` equal to `"weightshift-case"`, `version` equal to 1, the `snapshot`, `candidate` and `limits`. See [a complete case](../fixtures/mixed.case.json). The order in limits can also be an array listing every candidate validator exactly once. Cases capture the order, policies and rows. The selected chart point, filter and display language are local view state.

The separate evidence JSON includes a point for the unchanged baseline and each prefix. `first` identifies the first blocked step or null. `worst` is the first peak of moved share. `atFirst`, `atPeak` and `atFinal` give per-target differences at those points. `before`, `after`, `capBefore`, `capAfter`, support and retained values are fractions. `moved` and `stake` are percentages. `delta` and `drop` are percentage points. The raw rank deltas in the drill-down precede final normalization.

## CLI

```text
node cli.mjs check SNAPSHOT (--candidate FILE | --scenario NAME [--amount NUMBER])
node cli.mjs check CASE
node cli.mjs plan CASE [--bundle NEW_FILE]
node cli.mjs orders CASE
```

`plan` also accepts the snapshot form. It searches for one verified order, explicitly allowing the sequence to change. Use `check` to evaluate a fixed deployment. A failed automatic gate should require a new review before adopting a suggested sequence.

| Option | Behavior |
| --- | --- |
| `--scenario` | `control` keeps all weights, `sharpen` raises peak-relative weights to a power and rounds to u16, `prune` removes weights strictly below a percentage of each peak, `shift` rotates destinations through the sorted listed UIDs, `empty` sets all rows empty. The mixed example is a saved case. |
| `--amount` | Exponent 1–4, default 2. Exponent 1 is a no-op. Pruning cutoff 0–100, default 10. The synthetic power preset uses JavaScript rounding. For exact SDK emissions supply a patch. |
| `--order` | `largest` by default, `smallest` or `uid`. Stake ties break by ascending UID. A saved custom sequence is honored unless overridden. |
| `--moved` | 0–100, default 5. Half the L1 distance between normalized distributions, including an unallocated bin for empty allocations. |
| `--drop` | 0–100 pp, default 2. Largest baseline minus candidate share in percentage points. |
| `--lost` | Integer 0–4096, default 0. Count targets with baseline ≥0.1% and modeled share effectively zero, at most 1e-14 as a fraction. |
| `--format` | `text`, `md` or `json`. JSON is the machine interface. Human displays round results. |
| `--bundle` | Write a new case. A blocked `check` still saves it. A plan writes only a verified witness. Existing files are protected. |

Equality passes. There is a 1e-10 percentage-point comparison tolerance. An empty allocation always blocks. So does clearing any validator's last effective vote, even if stake normalization makes the final incentive distribution look unchanged. The `cleared` count and `clearedUids` list are cumulative since baseline. Rows that started empty do not trip this gate. Saved numeric limits can be overridden on the command line. A snapshot without either a patch or an explicit scenario is an input error.

Use `orders` when independent validators choose when to upgrade. The input forms are identical to `check`, without `--bundle`. This mode additionally reports `selectedOrderStatus` and the [exact order analysis](orders.md). It returns 0 only when every permutation passes. Both a failing permutation and an over-budget, inconclusive search exit 1. Examine the top-level `status` in JSON to distinguish BLOCK from INCONCLUSIVE. The per-step table still describes the selected order. The browser shows the exact counts and the lowest passing peak for supported sizes. The separate fast planner aims for any passing order.

| Exit | Interpretation |
| --- | --- |
| 0 | Check passed, plan found a passing witness, or help was requested |
| 1 | A selected step failed, no witness was found, or an all-orders gate could not certify every order |
| 2 | Invalid options, data or file access failure |

### Planner behavior

`plan` checks both endpoints and walks subsets in the chosen order. It marks a subset dead when a gate fails or every continuation is exhausted. This is valid because the same set of replacements produces the same matrix at fixed stake. The planner replays every prefix of a witness before returning it. The limit defaults to the smaller of 4,096 evaluations and `max(4, candidate rows + 1, floor(3500000 / (targets + snapshot edges + patch edges)))`. Status `budget` is inconclusive, `impossible` means exhaustive failure, `baseline` or `terminal` means a failing endpoint. A found route is neither optimality proof nor authority over other validators.

The UI also tests lower settings in 0.1 exponent or 1% cutoff increments for small blocked scenarios. The threshold for this helper is validator count times the sum of targets and baseline edges below 90,000. It selects the first lower grid point passing every prefix. It can suggest no effective change. On the included SN64 sample 4% keeps every vote.

## Browser and CI

The [reusable composite action](action.md) accepts `policy: fixed` (default) and `policy: all` for the exact gate. Its input limits take precedence over a saved case. The optional [Finney integration](live.md) produces paired observed settlement files. The Mainnet tab displays checked-in public observations offline. Select a row to inspect hashes and the largest errors, or use its weights as a new baseline.

Open `lab.html#mainnet` or `lab.html#zh-mainnet` to start on the evidence page. Select **Test top 30** for the [single-validator example](topk.md). On other snapshots choose **Top K · one validator**, then a voter and an integer K from 1 to 4096. A value above the row length keeps all scores before quantization. The export stores the resulting patch. Re-importing it displays the generic custom candidate. To create a Top K patch on the command line use `python examples/scorer.py SNAPSHOT --validator UID --top-k K --out PATCH`.

The offline build inlines the exact same `src/yuma.mjs` and `src/check.mjs` engines used by the CLI. `node build.mjs` creates `lab.html`. A refreshed SN64 snapshot automatically hides the block-specific mixed preset if the saved case no longer matches. Keep the original inputs to reproduce published results.

[The example workflow](../.github/workflows/verify.yml) uses read-only repository permission. It expects the known failing case to return 1, verifies the planner and checks the passing witness independently. For an actual release, generate a patch from a trusted scorer and use the check command as a required job step. Run the gate with trusted policy and code. Never give untrusted pull requests signing credentials. To append the review to an Actions job summary in Bash, use the following step.

```yaml
- name: Check the candidate rows
  run: node cli.mjs check baseline.json --candidate patch.json --format md >> "$GITHUB_STEP_SUMMARY"
```

UI regression tests are optional. Use a compatible local Playwright and Chromium pair. Run from a disposable checkout if installing test packages.

```sh
npm install --no-save --package-lock=false playwright@1.62.1
npx playwright install chromium
node tests/browser.mjs
```

Set `CHROMIUM_PATH` for an existing compatible headless binary. The local run used Chrome Headless Shell 149. It checked exports, round trips, key controls, the English and Chinese replay layouts at nine widths, the Cases view at thirteen widths, external requests, and exact evidence equality with the Node engine. See [hosted checks and results](ci.md).

## Troubleshooting

- **Network or block mismatch** — capture both input files from one observation. Changing the block number by hand cannot verify a UID's identity.
- **The report says blocked on the final screen** — the badge covers every step. Inspect the first breach or read the step audit.
- **New file refused** — choose a fresh file name. For large cases keep snapshot and candidate as separate inputs.
- **Stale browser output** — regenerate `lab.html` and reload. A repository viewer may show HTML source. Download the file and open it locally.
- **No sequence suggested** — a failed endpoint cannot be repaired by reordering. Change the scorer or review a more representative input. A search budget limit leaves the question unresolved.
