# Use Weightshift in GitHub Actions

> This guide covers the [impact lab](../lab.html). For the v2 recipient check use [the packet and action reference](integrity.md), [SDK capture](capture-v11.md) and [mainnet evidence](observe.md).

The [composite action](../action.yml) runs the local CLI and writes the rollout
table to the GitHub job summary. It needs Node 22+ on the runner's PATH. No
Marketplace publication, npm install, wallet, RPC endpoint or secret is needed.

## Try the checked-in case

This job runs from a checkout of Weightshift. The example intentionally uses
UID order and a 6% movement limit. With those settings the example passes at
a peak of 5.54%. Remove both overrides to see the default check block at
step two, even though the final state moves only 2.94%.

```yaml
name: Replay scoring changes
on: [push, pull_request]
permissions:
  contents: read
jobs:
  replay:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
        with:
          persist-credentials: false
      - uses: actions/setup-node@v6
        with:
          node-version: 24
      - id: review
        uses: ./
        with:
          snapshot: fixtures/mixed.case.json
          moved: '6'
          order: uid
```

## Require every order to pass

Keep the same settings and add `policy: all` under `with` when validators
can adopt independently. The selected UID order still passes. The job now
blocks because only **60 of 120** orders satisfy both the 6% movement and
2 percentage point loss limits. These are counts of modeled sequences.
Their real-world likelihood is unknown.

```yaml
- id: review
  uses: ./
  with:
    snapshot: fixtures/mixed.case.json
    policy: all
    moved: '6'
    order: uid
```

Reproduce with `node cli.mjs orders fixtures/mixed.case.json --moved 6 --order uid --format md`.
The first result in the summary and the step outputs cover every order.
The selected-order table below them explains just one sequence. In this
fixture the default 5% movement limit yields 20 passing sequences.

The [exact search](../src/check.mjs) checks at most 12 candidate rows.
It also caps estimated work at 2,000,000 units based on the subset count
and matrix size. An exceeded budget returns `INCONCLUSIVE` and fails the
step. A smaller proposal answers a different question. Separate passing
cohorts cannot certify the original combined update.

## Check another repository's scorer

Put a reviewed copy of `action.yml`, `cli.mjs` and the `src/` directory in
`vendor/weightshift/`. Retain the [MIT license](../LICENSE) with that copy.
Keep the reviewed version and policy under maintainer control. After checkout
and Node setup, replace the final step above with the following two steps.
Use a trusted baseline and generate the proposed patch with your [scorer](integration.md).

```yaml
- id: review
  uses: ./vendor/weightshift
  with:
    snapshot: reviews/baseline.json
    candidate: reviews/proposed.json
    moved: '5'
    drop: '2'
    lost: '0'
    order: largest
- name: Log the outcome after a policy block
  if: failure() && steps.review.outputs.status == 'BLOCK'
  run: echo "Inspect the first failed step in the job summary."
```

Require the job for merges if the limits are enforced. The check fails on
a policy breach, an inconclusive search or an input error. Keeping the action, workflow and
baseline trusted matters as much as the thresholds. Anyone able to replace
the checking code or baseline can change the result. For untrusted PRs,
use a protected workflow and source the tool and baseline from a reviewed
revision. Treat proposed JSON as data. Keep signing keys out of the job.

## Contract

| Input | Default | Meaning |
|---|---|---|
| `snapshot` | Required | Path to one [version 1 snapshot or complete case](reference.md) |
| `candidate` | Empty | Required for a bare snapshot. Omit for a case that already carries its patch. |
| `policy` | `fixed` | `fixed` runs CLI `check` for one sequence. `all` runs CLI `orders` for every permutation. |
| `moved` | `5` | Maximum modeled share moved, 0–100% |
| `drop` | `2` | Maximum per-miner loss, 0–100 percentage points |
| `lost` | `0` | Maximum disappearing miners starting at 0.1% or more, integer 0–4096 |
| `order` | `largest` | `largest`, `smallest` or `uid`. In all-orders mode this selects the detail table only. |

**Only the workflow selects the policy.** It always supplies all three
thresholds and the selected order, overriding saved values with workflow
defaults when omitted. A case with a passing custom sequence can therefore block
in CI. Verify a specific reviewed sequence separately with
`node cli.mjs check reviewed.json`. Malformed cases still fail schema checks.

File paths are relative to `GITHUB_WORKSPACE`, even for a vendored action.
Use forward slashes for portability. Absolute paths, parent segments, control
characters, colons, non-files and links resolving outside the checkout are
rejected. Each input is limited to 6 MiB by the CLI. Arguments are passed
directly to Node. Values are never inserted into shell source.

| `steps.review.outputs.status` | `steps.review.outputs.exit-code` | Step result |
|---|---|---|
| `PASS` | `0` | Every prefix passed in all sequences required by the workflow. |
| `BLOCK` | `1` | A modeled gate failed in at least one required sequence. |
| `INCONCLUSIVE` | `1` | All-orders analysis exceeded its work limit. No complete verdict is available. |
| `ERROR` | `2` | Invalid data, path, policy or CLI execution. Reproduce locally to see the exact parser diagnostic. |

The action omits raw file contents and parser errors from the runner logs.
CLI execution has a 90-second timeout. If the runner cannot launch Node or
write command files, the job fails and outputs may be missing. Require an
explicit successful step for acceptance.

## Check the integration

Run `node --test tests/action.test.mjs` from PowerShell or a POSIX shell.
The tests execute the actual embedded Node step from a temporary directory,
including fixed and all-orders results, budget exhaustion, workflow overrides,
separate inputs, Unicode paths, missing
files, invalid limits, a link outside the checkout and a failed CLI launch.
They check the exit code, both outputs and the Markdown summary.

The [verification workflow](../.github/workflows/verify.yml) additionally
checks GitHub's expression handling on Ubuntu and Windows runners. Its three
negative controls use `continue-on-error` only to assert that each failure
has the expected status and code. The [hosted verification](ci.md) passed on both platforms.

## Design references

[GitHub's composite example](https://docs.github.com/en/actions/tutorials/create-actions/create-a-composite-action)
and the [open-source runner](https://github.com/actions/runner/blob/main/src/Runner.Worker/Handlers/CompositeActionHandler.cs)
show how the action directory and outputs are exposed. A [custom Node shell](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#custom-shell)
uses a single implementation on both operating systems. The action follows
[GitHub's input guidance](https://docs.github.com/en/actions/reference/security/secure-use)
and [file-based output conventions](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands).
The [input metadata contract](https://docs.github.com/en/actions/reference/workflows-and-actions/metadata-syntax)
lets the workflow default to fixed order while a strict allowlist maps both
supported policies to known CLI commands.
The maintained MIT actions [checkout v6](https://github.com/actions/checkout/tree/v6)
and [setup-node v6](https://github.com/actions/setup-node/tree/v6) handle CI
setup on current hosted runners. No runner or setup-action code is bundled.
