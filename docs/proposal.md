# Weightshift 2.0
## A release check for Bittensor validators

**2026 Bittensor Global Hackathon · Developer Tools & Infrastructure**

A validator can prepare the correct weights for an SDK call and attach those same numbers to the wrong miners in a separate gateway record. A check on the total still passes. Even a comparison of every pair can pass if both copies inherit the same error.

### What a maintainer does

Before serializing one round, record the intended mapping from miner UID to integer weight. Review the mapping and its policy separately from the proposed code. Capture the arrays each output actually receives. Weightshift compares them locally and reports the first affected output, the changed UIDs and their expected and observed weights whenever those differences can be determined.

The reviewer can inspect the report offline, export the inputs and repeat the check on a pull request. A difference blocks the candidate. Missing evidence stays unknown. Only a verified match returns success. A team can keep its existing scoring and eligibility tests.

### Architecture and Bittensor integration

The browser, command line, Python bridge and GitHub Action share a JavaScript verifier. The command line runs with Node 22+ and no package install. A separate reviewed lock holds the expected row, required outputs and optional update policy. Changes to that file and to the verifier need independent review.

The integration example builds a plaintext call with Bittensor SDK 11.3.15 and controlled chain settings, then captures its arguments before signing. A separate read-only path queries public Finney blocks. On SN93, the queue grew from three commitments to four while the public row stayed the same. The tool can confirm those stored pairs. It cannot identify a hidden vote.

### Evidence and limits

The prototype reproduces seven revisions across Leadpoet, Lium and GM using isolated upstream routines and controlled inputs. In the Leadpoet replay the earliest gateway assigns UID 5’s weight to UID 0. The intermediate guard rejects four IDs with only three weights. The final fix preserves all three intended pairs.

Across 938 controlled cases, a strict handwritten comparison reached the same verdicts. The benefit to test with maintainers is the diagnosis and repeatable handoff across outputs. No adoption, avoided losses or human time savings have been established. A bad scoring rule shared by the reference and the outputs remains outside the check.

### Adoption and milestones

1. **First replay.** Offer a free review of a past change to a validator team with both a gateway and an SDK output. Run in advisory mode inside its own environment.
2. **Independent trial.** Compare the team’s existing check with and without the report on matched synthetic cases. Record setup time, correct diagnoses, false blocks and unsuccessful attempts.
3. **Repeat use.** Count how many teams check a second change among those that completed a first replay. Ask for an adapter review before recommending required CI checks. Keep the checker open and explore paid integration support only if teams request it.

Open `review.html` in the extracted package, or run `node tools/judge.mjs` at the project root. The command replays saved evidence. The repository documents independent SDK and archive checks in `docs/ci.md`.

Versions 1.x and 2.0 are iterations of a single AI-assisted hackathon project. Version 1 modeled changes in distribution. Version 2 adds the recipient check, historical reproductions, SDK capture, archive comparison and CI workflow. This summary describes the current prototype and plans.
