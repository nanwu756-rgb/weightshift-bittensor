# Weightshift 2.0
**2026 Bittensor Global Hackathon · Track 2 · Developer Tools & Infrastructure**

[Review the entry](../review.html) · [Try the reference test](../index.html#en-reference) · [Watch the English demo](../demo/Weightshift.mp4) · [Download the pitch](../demo/Weightshift.pptx) · [Read the project brief](proposal.md)

## Would you trust a perfect match?

In our test we swapped two miners’ weights before copying the output. The submitted list and the simulated readback agreed on every one of the 91 pairs. Neither copy could tell a reviewer what the validator originally intended.

Weightshift checks the actual gateway and SDK arrays against a separately approved mapping for that round. It tells the reviewer which output failed and where the values went. If required evidence is missing, the check stays unknown. Only a verified match returns success. A team can use that exit code to gate a release before signing.

## Reproduce it

Extract the repository and open [the reference test](../index.html#en-reference). Choose **Use reviewed lock**, then **Restore both pairs**. For a text replay run the following command at the project root with Node 22+.

```sh
node tools/judge.mjs
```

This verifies saved evidence offline. See [the SDK example](capture-v11.md) and [the archive workflow](ci.md) to reproduce the underlying integrations independently. No wallet or signature is required.

| Video | Evidence | What to check |
|---|---|---|
| 0:00 | [Deliberate swap](trial-blockmachine.md) | The observed arrays stay identical. A separate reference exposes the exchange of 37 and 1,083 between UIDs 1 and 7. |
| 0:31 | [Leadpoet gateway](leadpoet.md) | Three historical revisions run against controlled scores. A misplaced value becomes a length rejection, then a match. |
| 0:53 | [Two output paths](capture-v11.md) | SDK 11.3.15 builds a plaintext call with local chain settings. The simulated gateway sorts IDs alone and fails. Sorting whole pairs fixes it. |
| 1:07 | [Finney SN93](observe.md) | Public weights match at two finalized blocks. A new pending commitment cannot identify the revealed vote. Requiring evidence since block 9,757,051 returns UNKNOWN. |
| 1:25 | [Controlled comparison](regression.md) | 134 rows × 7 scenarios produce 402 matches, 402 blocks and 134 unknowns. A strict map check agrees on all 938. |
| 1:39 | [Maintainer pilot](pilot.md) | Compare time to a correct diagnosis with and without a report. No external participant results are claimed. |
| 1:48 | [Offline runner](../tools/judge.mjs) | Reproduce the outputs, including the negative controls. |

## What an existing test suite gains

Keep the project’s own assertion. A direct comparison ran faster in a [separate 384-packet benchmark](holdout.md). Weightshift adds a shared report across the [browser, Python and CLI](integrity.md) and a repeatable [GitHub Action](action.md). A maintainer can distinguish an absent output from an empty one, see where pairs diverged and replay that finding in a pull request. Three validators supplied seven historical revisions for controlled tests. A [public Ledgerline testnet log](holdout.md) supplied a separate six-pair comparison.

An approved reference must be independent of the serializer under review. A scoring error shared by both can still pass. The synthetic swaps measure known cases. They do not establish incident rates, avoided losses or operator adoption.

## Go to market

Start with teams maintaining both gateway and SDK output paths. Offer a free replay of one past change in their own environment. Provide a small adapter, keep the first CI check advisory and track setup time, correct diagnoses and false blocks. Measure repeat use as the share of teams completing a second change among those completing a first replay. Seek an independently reviewed adapter before recommending required checks. Keep the MIT checker open. Explore paid integration support only if repeat users request it.

## Scope

Versions 1.x and 2.0 are iterations of one AI-assisted entry built during the event. The earlier [impact lab](../lab.html) models distribution changes. This iteration adds recipient checks, reproduction of historical fixes, SDK capture, read-only archive verification and CI. The English narration is synthetic. [Research and third-party notices](research.md) identify the underlying work. No validator deployment, transaction or endorsement is claimed.
