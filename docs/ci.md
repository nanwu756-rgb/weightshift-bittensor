# Hosted verification

Compare [push checks](https://github.com/nanwu756-rgb/weightshift-bittensor/actions/workflows/verify.yml) and [Finney archive checks](https://github.com/nanwu756-rgb/weightshift-bittensor/actions/workflows/finney.yml) for the same commit. The Finney job checks current upstream sources and reads the public network. The interactive pages, both command-line engines and checked-in examples work offline.

## Pilot additions

The [trial browser test](../tests/browser-trial.mjs) checks the generated trial page. Tests use in-memory QA data for the results evaluator. Running `node tools/trial-results.mjs` without arguments does not search for participant records. The network job extends the historical checks with [five project comparisons](trial-comparison.md). Compare runs by their full commit SHA.

Both hosted platforms now exercise the Action's three inputs. The strict negative control requires the exact failure outcome, status UNKNOWN, exit 3 and reason PENDING_COMMITS. A missing file, wrong scope, unbound row or runner error cannot satisfy it. The live workflow repeats this against an actual archive read of SN93. Expected failure annotations for these controls can coexist with an overall passing workflow.

The Finney job runs `node tools/judge.mjs --live-summary latest.json row93.json` after the SDK creates the files. Its Markdown summary reports the new SN51 block and the locked SN93 result separately. It validates file structure and the pending queue locally. The actual readings come from the preceding SDK step. Use `node tools/judge.mjs` without arguments for an offline review.

## Push and pull request checks

[verify.yml](../.github/workflows/verify.yml) uses read-only contents permission, checkout without persisted credentials, and no wallet or application secrets.

| Job | Environment | What would fail |
|---|---|---|
| verify | Ubuntu, Node 24, Python | JS and Python tests, changes to regenerated adapter cases, changed settlement outputs, a changed single-file build or an unexpected planner result |
| Offline browser and export parity | Ubuntu, Playwright 1.62.1, runner Chrome | Broken navigation, UI and CLI disagreement, overflow, HTTP requests made by the offline product, or a failed handoff from any bundled case |
| Local action on ubuntu-latest | Ubuntu, Node 22 | A wrong result or exit code from the checked-out [composite action](action.md) |
| Local action on windows-latest | Windows, Node 22 | The same checks on Windows, including path handling |

The runner needs network access to install the test driver and GitHub actions. The offline app itself makes no network requests. Expected failures are deliberately checked. The composite jobs assert that a blocked case, a malformed input and an order-sensitive proposal produce the correct distinct outputs. Removing the negative controls would reduce coverage.

The verification job runs `node tools/judge.mjs`, reconstructs all seven historical outcomes and checks the browser builds against Git. The two platforms verify the v2 [gate](integrity.md) against an explicit reference alongside the impact lab action. Expected negative steps in that earlier action may produce red annotations even on a passing job. Their outcomes and exit codes are asserted by a final step.

## Finney network job

[finney.yml](../.github/workflows/finney.yml) runs on manual dispatch or when a push to `codex/weightshift` changes the workflow file itself. The [branch and path filters](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onpushpull_requestpull_request_targetpathspaths-ignore) limit automatic network checks to changes to this workflow. Ordinary pushes and pull requests run offline tests without querying Finney. It selects Python 3.12 and the stock Linux wheel for the native core. It runs `pip check` and [the SDK-to-CLI example](../examples/mainnet.py), re-reads SN8 and SN64, verifies the two historical SN51 captures including all UID registrations, and checks the four [SN51 emission observations](lium.md). The online Chutes API comparison is intentionally separate because its scores change with time.

In GitHub open **Actions → Verify public Finney settlement → Run workflow**. With the [GitHub CLI](https://cli.github.com/manual/gh_workflow_run) from an authenticated checkout, use the following.

```sh
gh workflow run finney.yml
gh run list --workflow finney.yml --limit 3
gh run view RUN_ID --log-failed
```

An archive timeout or a runner dependency outage leaves the external comparison unverified. Check the failing step and retry the same revision before updating data. A changed matrix or mismatched SDK result requires investigation. Keep the reviewed fixture and compare the new read separately.

## Run the same checks on a workstation

From the project root with Node 22+ and Python 3.10+ on PATH, run `node --test tests/*.test.mjs`, `python -B -m unittest discover -s tests -p "test_*.py"`, `node tools/cases.mjs`, `node tools/audit.mjs` and `node build.mjs`. Run `node tools/judge.mjs` and compare the generated `index.html`, `lab.html` and `trial.html` byte for byte with the originals. See [browser setup](reference.md#browser-and-ci) and [optional SDK installation](live.md#network-verification). The archive tests use public data only.

The Finney job additionally runs the following on Linux with Node 24 and the [official SDK](../requirements-live.txt). These commands check the upstream text, the public round and SDK conversions, build a call without signing, verify four archived rows and query a newly finalized SN51 row.

```sh
python tools/upstream_lead.py --check-sources
python tools/trial_lead.py
python tools/trial_floor.py --fetch
python tools/trial_blockmachine.py --check-sources
python tools/trial_ledger.py --check-sources
python tools/holdout.py --check-sources
python tools/regression_sdk.py
python examples/capture_v11.py --out captures
python -B -m unittest discover -s tests -p 'test_*.py'
python tools/observe.py --verify fixtures/observations/*.json
python tools/observe.py --netuid 51 --mechid 0 --uid 3 --out latest.json
```

Choose new output paths. On PowerShell use `Get-ChildItem fixtures/observations/*.json | ForEach-Object { python tools/observe.py --verify $_.FullName; if ($LASTEXITCODE) { throw 'Verification failed' } }` for the archive step. SDK-dependent capture tests may skip in the push job. The Finney workflow runs the full Python suite again with the SDK installed, requires a successful capture and compares the generated files to the fixtures. The [observation notes](observe.md) explain historical identity checks and the limits of any public read.

## Sources and compatibility

The maintained [GitHub CLI](https://github.com/cli/cli) (MIT) supports [repository creation](https://cli.github.com/manual/gh_repo_create) and workflow dispatch. It is not a product dependency. The official [Actions metadata reference](https://docs.github.com/en/actions/reference/workflows-and-actions/metadata-syntax) and [workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax) guide the composite and runner contracts. The [Playwright CI reference](https://playwright.dev/docs/ci) and [hosted Ubuntu tool list](https://github.com/actions/runner-images/blob/main/images/ubuntu/Ubuntu2404-Readme.md) informed our test-only driver installation and reuse of the runner's Chrome binary. Playwright is maintained under Apache-2.0. Runner image changes can require a new driver or the matching Playwright browser build. [Other dependencies and licenses](research.md) are recorded separately.

## Online demo

[GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) serves the checked-in files directly from the root of `codex/weightshift` with `.nojekyll`. [The pitch](https://nanwu756-rgb.github.io/weightshift-bittensor/review.html) loads the local H.264 file, cover and slides from `demo/`. The root opens the checker. Keep participant records and validator inputs outside the repository. For confidential data, use the downloaded offline copy.
