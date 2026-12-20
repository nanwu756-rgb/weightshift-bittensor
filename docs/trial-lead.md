# SN71 · decisions at the original gateway check

Run `python -B tools/trial_lead.py` with Python 3.10+ and Node 22+. Add `--json` for all 18 decisions, full SHAs and inferred unique matches. Add `--check-sources` to verify source text on GitHub. [Original reproduction, pinned versions, licenses and scope](leadpoet.md) apply. No additional upstream code or dependency is needed.

Each of six synthetic inputs is run through the real isolated [earliest loop](https://github.com/leadpoet/leadpoet/blob/ddb96c31cce2aaf15e6afbd9ae4cfe145b160f45/neurons/validator.py#L3347-L3358), [first patch](https://github.com/leadpoet/leadpoet/blob/cb02bc660024747ae0a5730dda4ec5447f3794b6/neurons/validator.py#L3352-L3370) and [second patch](https://github.com/leadpoet/leadpoet/blob/2e2dc713e06f57a92dae181aa2abb53da47f6e79/neurons/validator.py#L3604-L3637). A stop means the upstream function itself rejected the draft. Continuing only means this stage returned arrays. The comparison adds a reference made by calling the SDK conversion outside gateway assembly. This additional reference has a cost. It cannot check a shared mistake in the converter.

| Input | Earliest | First patch | Second patch |
|---|---|---|---|
| Dense | Aligned | Aligned | Aligned |
| Interior literal zero | Continues with wrong recipients | Aligned | Aligned |
| Interior tiny positive | Continues with wrong recipients | Stops on length | Aligned |
| Tiny positive at end | Aligned | Stops on length | Aligned |
| Both zero types | Continues with wrong recipients | Stops on length | Aligned |
| Constructed 227 | Continues with wrong recipients | Stops on length | Aligned |

All four original wrong maps produced MISMATCH. The four historical stops also produced LENGTH on the unpaired arrays inspected at the guard. Ten aligned outputs passed. Testing only a vanishing score at the end would miss the original offset bug. On the 227-input case many surviving integers are equal, so the verifier flags the affected IDs without inferring a unique owner for every weight. No transaction was sent. These are version-specific decisions on constructed inputs. There is no measured developer time here.
