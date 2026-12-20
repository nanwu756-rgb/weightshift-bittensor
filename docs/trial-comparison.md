# What does Weightshift add to hand-written checks?

**Keep the project's own tests.** Capture the original UID and weight arrays where a gateway or adapter could change them. Compare them to a reference the serializer cannot rewrite. Preserve round-status, freshness, eligibility and SDK-order checks where required.

The following are developer-run source comparisons. No participants were timed. The existing [384-packet benchmark](holdout.md) uses two locally written baselines. The experiments below use selected checks from the named projects. The samples overlap past replays, and different checks require different inputs. A total detection rate across these rows would have no useful meaning.

| Project | Actual comparison | What the extra report contributes | What to keep upstream |
|---|---|---|---|
| [Leadpoet SN71](trial-lead.md) | Step 1 at three revisions × six inputs. The earliest loop continues on four wrong maps. The intermediate guard stops four unequal-length drafts. Final conversion aligns on all six. | Reports the wrong recipients on equal-length rows. Stops on length without guessing ownership. | The final converter already fixes all six cases. Preserve the ID list it returns. |
| [Lium SN51](trial-floor.md) | Selected input checks see a positive score. It rounds away during integer conversion. The added array assertions catch the older output. | With a protected vote policy the SDK report identifies missing UID 2 and the expected unit. | Exact order checks and the team's more detailed asynchronous test have their own value. |
| [GM Validator](trial-floor.md) | The budget still sums to 65,535. The updated test stops on a missing UID 7. | The same report also shows the extra unit at UID 99. | Budget conservation and the subnet's accounting rules. |
| [Ledgerline](trial-ledger.md) | Seven cases based on published testnet round 213. SDK equivalence rejects a swap, a trailing ID or a duplicate. A dictionary alone cannot preserve the last two conditions. | Diagnose both structure and individual recipients before converting to the log representation. | A changed log status with unchanged weights is caught by the project's status check. SDK array order may also matter. |
| [Blockmachine](trial-blockmachine.md) | Fourteen offline readback controls using a public SN51 row as synthetic input to a different validator. Equal changes on both sides evade both row comparisons. | With an additional independent reference, the wrong amounts at UIDs 1 and 7 become visible. A hand-written check with that reference could do the same. | Its recency check rejects stale values even when equality holds. No SN19 incident is inferred. |

[Licensing and design decisions](research.md) and each row's linked notes describe source pins, maintenance snapshots, license notices, compatibility and test boundaries. No new third-party runtime dependency was added.

## Repeat the source checks

From the project root use Node 22+ and Python with the [optional pinned SDK](../requirements-live.txt). These commands retrieve public upstream text or the public round. The actual checks run locally, without sending transactions or supplying account data.

```sh
python -B tools/trial_lead.py --check-sources
python -B tools/trial_floor.py --fetch
python -B tools/trial_ledger.py --check-sources
python -B tools/trial_blockmachine.py --check-sources
```

For offline checks omit the network flags. The floor runner in its default offline mode uses recorded upstream predicate outcomes and reruns the Weightshift side. Use a verified cache or the online command to execute the selected upstream predicates again.

## Distinguish CLI latency from human review

`python -B tools/trial_latency.py` observes one additional CLI process per checked packet. It warms up the seven Leadpoet, Lium and GM cases once, then rotates the starting case over 21 rounds. It captures stdout, checks every reason and exit code, and emits the raw durations, median and nearest-rank p95. It includes process startup, lock and packet reads, verification and report output. It excludes packet generation, the validator, CI queues, terminal display, downstream JSON parsing and human work. Machine-specific timings are not release thresholds.

The [maintainer protocol](pilot.md) measures an entirely different outcome. It compares a person's existing workflow with and without a prepared report on matched tasks. An automated answer, a developer-built reproduction or a contact in a team's public directory cannot establish time saved or adoption.
