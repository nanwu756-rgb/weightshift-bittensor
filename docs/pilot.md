# Timed maintainer trial · protocol 1

**What changes when the same maintainer gets a prepared Weightshift report alongside their existing check?** This is a private, within-person comparison using synthetic cases. No external participation or time saving is implied by a working form. The [five historical comparisons](trial-comparison.md) are separate engineering evidence.

[Single-file exercise](../trial.html) · [Case generator and independent answers](../src/trial.mjs) · [Private scorer](../tools/trial-results.mjs) · [Timing and scoring tests](../tests/trial.test.mjs)

## Participant instructions

1. Use a desktop with the browser and your usual tests available locally. Download the warm-up JSON. Map the supplied expected UID/value row and observed gateway and SDK rows to your existing check. Never run a signer, submit a transaction or load operational secrets. Do not supply production files. If these inputs cannot exercise your check, report incompatibility and stop. A new assertion written for the study is a different baseline.
2. Enter the assigned study code and the time spent preparing the adapter. Leave the code blank for practice. Practice exposes the case set and is excluded. A first-time participant should only see the untimed warm-up. Update total setup seconds after the warm-up. Responses stay in memory unless you explicitly save a JSON file.
3. Use the same check for each of eight reviews. Four add the standard Weightshift Markdown report, computed in the browser before the timer starts. The reference and raw arrays are available in both conditions. Use **Get case JSON** for your test. Include normal manual inspection. Only tick the existing-check box if you used it. Do not switch to a different baseline mid-session.
4. Answer the result type, first affected stage and lowest affected UID. Leave UID blank for a match or missing stage. A reordering of whole pairs is valid for this exercise. Flag interruptions. An answer is final. A skipped or timed-out task remains in the return. Stop between tasks to save an incomplete record or close the tab to withdraw without exporting.
5. Inspect the record before voluntarily returning it through the agreed private channel. A local download alone sends nothing. No approval to share results publicly is assumed. A timing result does not establish that a tool has been adopted.

## Before accepting a record

Verify that the participant maintains the relevant validator, confirm the existing check they use and obtain consent. Keep the source link, version, adapter review, project grouping and permission evidence privately outside the distributable. Do not ask for confidential code. Do not include raw operational rows, email addresses or account names in the roster. Treat prior access to the scored cases or a newly written baseline as ineligible. The software cannot verify a person's identity or honesty.

Assign an unused pseudonymous code in advance. Use an A, B, C or D prefix followed by a hyphen and six digits. Rotate forms A through D in a preselected order across participants. The four forms counterbalance which variant and which arm appears first within each pair. This is a small descriptive pilot. Participants can see the intervention and repeated tasks may train them. Do not pool operators as independent organizations without checking affiliation.

Keep the roster in an untracked private location such as `local/roster.json`. The following is a schema example with verification deliberately unset. Supply a JSON array of entries. Use one stable person ID for each participant. Do not reuse codes.

```json
[{"person":"P00001","code":"A-123456","maintainerVerified":false,"baselineVerified":false,"consent":false}]
```

Only process records authorized for private review. Mark each field true only with independent supporting evidence. Remove withdrawn data before analysis. Use Node 22+ from the repository root.

```sh
node tools/trial-results.mjs
node tools/trial-results.mjs local/roster.json local/return-A-123456.json
```

The first command reports an empty intake. The second is a syntax example requiring actual local files. Add more paths as separate arguments. Never commit the roster or returns. The scorer rejects duplicate IDs, duplicate cases, out-of-order returns, invalid durations and unexpected fields. It recomputes correctness locally. Local files can still be edited, so keep raw records under consent and audit provenance separately.

The page and scorer enforce the same UID rule. `FLOOR` and `MISMATCH` require one integer from 0 to 65535. `MATCH` and `MISSING_STAGE` require an empty field, exported as `null`. A valid but incorrect choice of stage or UID still counts as an error. A malformed response stops scoring.

`files` counts all supplied returns. `returned` counts roster members with a non-practice return, including incomplete sessions, before verification. It always sums with `noReturn` to `enrolled`. Practice files share a default code. They undergo format validation and are excluded before duplicate detection or registration matching. They cannot mask a missing response. Duplicate non-practice codes still stop scoring. Consult `excluded` and `verifiedReturns` before interpreting completion rates.

## Frozen analysis

- Four matched pairs have different UIDs and values. Each scored packet starts with 24 entries. The four scenarios are a swapped recipient, a missing positive protected vote, a legitimate reordering and a missing output. The answer key is generated from the injected change, independently of the product verdict. Each family occurs once per condition. The exercise tests report-assisted diagnosis on a prepared interface. It excludes deployment, networking, packet capture and integration time. The raw packet is identical in format for both arms.
- Wall time from case presentation through the first answer includes downloading the case and executing the existing test. Switching to another window never pauses time. The page records visibility changes and uses the larger of elapsed monotonic and wall time. A difference over 1.5 s flags a clock anomaly. The deadline is 90 s. Setup seconds are recorded separately.
- A valid pair requires both answers correct, use of the established check on both cases and no interruption or clock anomaly. Signed saving in milliseconds is usual-check time minus assisted time. Negative values mean slower. Primary analysis requires a complete session with at least three valid pairs. Use the participant median first, then the median across eligible participants. Report all counts, false blocks of clean controls, wrong answers, missing use, timeouts, interruptions and incomplete returns alongside the primary estimate. No qualifying records yields `null`, never zero.
- Sensitivity analysis uses all complete verified sessions with four stable pairs. Wrong, skipped, unchecked or timed-out cases are assigned the 90 s cap. The cap penalizes unsuccessful diagnosis and does not measure time to success. Report both medians and their denominators. If the conclusions diverge, withhold a time-saving claim.
- An operator running the same test twice on identical inputs would have a memory advantage. Variants and counterbalancing reduce that effect but cannot remove learning, convenience sampling or self-report bias. No p-value or general productivity gain is supported by a small volunteer sample.

## Read the results

The local page shows two session medians in seconds alongside the number of usable and stable pairs. Both remain blank during practice or after an early stop. The private scorer reports milliseconds. Each estimate has its own eligibility requirement, including inside the `included` list. Ineligible estimates are `null`. Per-pair records remain available for auditing. The aggregate `medianSavedMs` uses `eligible` people and `medianCappedDeltaMs` uses `sensitivityN` people. These groups can differ.

| `comparison` | Reading |
|---|---|
| `insufficient` | At least one estimate is unavailable. Withhold any time-saving claim. |
| `divergent` | Signs disagree, including a tie in only one analysis. Withhold any time-saving claim. |
| `descriptive` | Both estimates have the same sign, including two ties. Report the results only for this sample. |

## Reproduction

`node build.mjs` builds all three pages. To rebuild just the offline exercise, run `node tools/build-trial.mjs`. It inlines the same observation and verification modules as the local checker. `node tests/trial.test.mjs` exercises scoring in memory. With the [browser test setup](reference.md#browser-and-ci), run `node tests/browser-trial.mjs` to check the local workflow. Automated answers are quality checks only. The practice run is explicitly excluded. The page has no uploads or third-party scripts and no built-in messaging mechanism.

[jsPsych's trial filtering](https://www.jspsych.org/latest/reference/jspsych-data/#filtercustom) informed the separation of practice and participant records before aggregation. The local exercise keeps its existing offline JSON format and native JavaScript implementation. The browser test uses the existing [Playwright clock](https://playwright.dev/docs/clock) to exercise conflicting medians without recording human measurements. No new dependency is required.
