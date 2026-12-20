# SN71 Leadpoet · two fixes, three pairing results

**Can a gateway report the same three weight values as the SDK and still name the wrong miners?** Yes. The oldest pairing loop in this replay returns three well-formed pairs, but none of the three values is attached to its intended UID.

[Captured outputs](../fixtures/provenance/leadpoet.json) · [Isolated upstream excerpts and runner](../tools/upstream_lead.py) · [Control tests](../tests/test_upstream_lead.py)

## One input at three revisions

The synthetic score vector in UID order is `[(0, 0), (5, 1), (19, 0.000001), (42, 0.5), (89, 0.25)]`. UID 0 has a literal zero. UID 19 is positive but rounds to zero when scaled relative to 1. The independently called SDK converter returns IDs `[5, 42, 89]` and integers `[65535, 32768, 16384]`. All three gateway revisions see the same input.

| Source at gateway Step 1 | UIDs | Integers | What happened |
|---|---|---|---|
| [Before March fix](https://github.com/leadpoet/leadpoet/blob/ddb96c31cce2aaf15e6afbd9ae4cfe145b160f45/neurons/validator.py#L3347-L3358) | 0, 5, 19 | 65535, 32768, 16384 | Zipping original UIDs with the shorter values silently changed their owners. |
| [March fix](https://github.com/leadpoet/leadpoet/blob/cb02bc660024747ae0a5730dda4ec5447f3794b6/neurons/validator.py#L3352-L3370) | 5, 19, 42, 89 | 65535, 32768, 16384 | Pre-filtering removed explicit zero only. The original guard rejected these arrays. |
| [April fix](https://github.com/leadpoet/leadpoet/blob/2e2dc713e06f57a92dae181aa2abb53da47f6e79/neurons/validator.py#L3604-L3637) | 5, 42, 89 | 65535, 32768, 16384 | The gateway used both arrays from the SDK call and matched exactly. |

The [parent of the April patch](https://github.com/leadpoet/leadpoet/blob/7c065856b0bead531425481c9f78d61bcdf8fa52/neurons/validator.py#L3592-L3610) still used the March code at this boundary. This makes the intermediate version a useful control. With only UID 0 missing it works. Adding one tiny positive score breaks it.

The [March commit](https://github.com/leadpoet/leadpoet/commit/cb02bc660024747ae0a5730dda4ec5447f3794b6) describes mispairing. The [April commit](https://github.com/leadpoet/leadpoet/commit/2e2dc713e06f57a92dae181aa2abb53da47f6e79) reports a 23-hour gap in new gateway records and a 227:226 mismatch while the separate chain route could continue. We constructed a second input with UIDs 0–226, score 1 everywhere except 0.000001 for UID 19. It reproduced the reported counts, not the original scores. The initial version returned 226 misaligned pairs, the intermediate version rejected 227 UIDs against 226 values, and the fix returned the correct 226 pairs. The maintainer's separate stress example, which retained only three targets, used different synthetic scores.

## Run and audit

From the repository root, Python 3.10+ suffices for these default offline checks.

```sh
python -B tools/upstream_lead.py
python -B tools/upstream_lead.py --json
python -B -m unittest discover -s tests -p "test_upstream_lead.py" -v
```

- The default command checks local excerpt hashes and exact JSON equality. It exits nonzero if either drifts. `--json` prints the reconstruction instead of comparing the JSON file.
- `--numpy` selects NumPy int64 and float32 directly, if installed. By default a standard-library array adapter supplies those two widths and `.tolist()`. Both gave the same transcripts locally.
- `python -B tools/upstream_lead.py --check-sources` also reads nine immutable source files over HTTPS and verifies ten line ranges. It makes no RPC calls and never executes what it downloads. Network and integrity failures fail this check. If GitHub is unavailable the default offline comparison remains usable. The Windows and Linux line endings, common indentation and trailing spaces are normalized before SHA-256 comparison.
- For hosted verification, run the default command with each change and reserve `--check-sources` for a network-enabled job. Raw GitHub file access is its only external dependency.

## Provenance and boundaries

The [Leadpoet repository](https://github.com/leadpoet/leadpoet) implements a Bittensor sales-agent subnet. The runner embeds only the relevant MIT-licensed [gateway pairing](https://github.com/leadpoet/leadpoet/blob/2e2dc713e06f57a92dae181aa2abb53da47f6e79/neurons/validator.py#L3604-L3637), [original canonical conversion](https://github.com/leadpoet/leadpoet/blob/cb02bc660024747ae0a5730dda4ec5447f3794b6/leadpoet_canonical/weights.py#L184-L191) and [updated conversion](https://github.com/leadpoet/leadpoet/blob/2e2dc713e06f57a92dae181aa2abb53da47f6e79/leadpoet_canonical/weights.py#L210-L217) excerpts. The earlier helper threw away the SDK's filtered ID array. The change in how that return value is used is the behavior under test. A direct call to the SDK converter bypasses gateway assembly for the reference. Both paths share the integer converter, so this test cannot detect a defect common to that converter.

[Historical requirements](https://github.com/leadpoet/leadpoet/blob/2e2dc713e06f57a92dae181aa2abb53da47f6e79/requirements.txt#L1-L2) allow Bittensor 9.10 through 9.x. The [9.12.2 integer conversion](https://github.com/RaoFoundation/bittensor/blob/a67b3b7ff3995cd3d0ec7808966b373449250840/bittensor/utils/weight_utils.py#L167-L213) was selected from that range. The exact version deployed during the incident is unknown. The old SDK repository is archived and the project uses a current SDK for separate Finney reads. The [Leadpoet license](https://github.com/leadpoet/leadpoet/blob/2e2dc713e06f57a92dae181aa2abb53da47f6e79/LICENSE) and [legacy SDK license](https://github.com/RaoFoundation/bittensor/blob/a67b3b7ff3995cd3d0ec7808966b373449250840/LICENSE) are MIT. Their notices are included in the runner. Historical snapshots alone do not establish the behavior of the current release.

The runner supplies an inert logger, local array construction, direct helper calls and a return immediately before the signing step. When Step 1 rejected a draft, `actual` contains the two arrays compared by that guard and `rejected` is true. The data is local. No production logs, wallet, signatures, gateway writes, validator service, current chain observation or monetary-loss estimate are involved in these tests.
