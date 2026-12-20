# Weightshift 2.0 · Check the actual recipients

Run the offline [review desk](../index.html) or invoke `node gate.mjs` from the project root. Node 22+ is sufficient. No runtime npm dependencies. A blocked case returns a nonzero status by design. Run each example separately.

```sh
node gate.mjs fixtures/gate/leadpoet-before.json --lock fixtures/gate/leadpoet-lock.json
node gate.mjs fixtures/gate/leadpoet-partial.json --lock fixtures/gate/leadpoet-lock.json
node gate.mjs fixtures/gate/leadpoet-fixed.json --lock fixtures/gate/leadpoet-lock.json
node gate.mjs fixtures/gate/incomplete.json --format json
```

The first payload has three UIDs, three weights and the right sum. None of the recipients is paired with the right value. The second has four IDs and three weights. The third matches, even under the same locked policy. The last packet lacks the required output. See the [historical versions](leadpoet.md) for reconstruction and licensing details.

## Input and trust boundary

Each UTF-8 JSON document has its own 2 MiB limit (2,097,152 bytes). A packet, its lock and an optional observation are measured separately. File whitespace counts. Use a separate packet per network, subnet, mechanism, validator and encoding. UIDs and weights are integers in [0,65535]. Write integer tokens, not decimal or exponent notation. Never zip before checking length. Explicit zero and absence differ. An empty or all-zero reference cannot establish PASS.

```json
{
  "version": 2,
  "context": {"network":"local","netuid":71,"mechid":0,"validatorUid":7},
  "policy": {"require":["gateway","sdk"],"protect":[5]},
  "expected":{"uids":[5,42],"weights":[65000,100]},
  "observed":{
    "gateway":{"uids":[5,42],"weights":[100,65000]},
    "sdk":{"uids":[42,5],"weights":[100,65000]}
  }
}
```

The example blocks on the gateway. Complete pairs may be reordered. Packet fields are closed to catch misspellings.

- `context.network` accepts `replay`, `local`, `finney` or `test`. Only replay can use a null netuid for an unidentified historical fixture. Include `mechid` explicitly. Optional fields are `validatorUid`, `block` and `hash`, plus paired `validatorIdentity` and `targetIdentityDigest` for a registered population at a fixed block. A chain comparison requires network, valid subnet and mechanism, validator, block and hash. See [binding rules](observe.md).
- `policy.require` is a nonempty list of distinct outputs. Use `budget` for pre-SDK integer allocation, `gateway` for the serialized UID/value arrays, `sdk` for the pre-signing call and `chain` for a stored row. Each supplied stage is checked. Optional `protect` lists targets that must retain a positive vote. Legitimate rounding to zero is allowed when expected and no floor applies.
- `expected` must be independently derived, using a reviewed rule, a previously approved packet or a separate implementation. If a gateway operates in budget units, compare that stage against the budget reference. Do not compare it to max-upscaled SDK units. A stored chain row may be rescaled too. Pair only like units. `observed` is an object with one field per actual output. Omission or null is missing evidence. An explicit empty pair of arrays is an observed empty row.
- A `--lock` document pins `context`, `policy` and a nonempty `expected`. Use [the SN71 example](../fixtures/gate/leadpoet-lock.json). A packet cannot weaken required outputs, override context or replace the pinned reference. With a lock, the packet may omit its own reference. Hold the lock and the verifier in a protected checkout separate from the proposed change. Never let an untrusted proposal choose them. Without a lock, the result is consistency with the supplied reference only.
- `--observation FILE` fills an unset chain slot from a locally captured, structurally validated Finney record. It checks the pinned context and any identity digests. Use the [SDK re-read](observe.md) to verify provenance independently. A self-supplied packet or exported report is not proof of activity or a transaction receipt.
- More than one stage can fail. First confirmed block wins over missing evidence. Display order is budget, gateway, SDK, chain. It does not imply temporal order or identify the root cause. Per-UID differences use a null for absence. Row movement is half the sum of absolute differences in normalized weight shares, expressed as a percentage. It is undefined for zero mass. It does not estimate miner payments.

| Verdict | Exit | Meaning |
|---|---:|---|
| PASS | 0 | Every required and supplied output agrees with the reference and policy. |
| BLOCK | 1 | A length, duplicate UID, explicit floor or exact mapping check failed. |
| ERROR | 2 | Invalid file, ambiguous reference, invalid field or mismatched context/lock. |
| UNKNOWN | 3 | Required evidence is absent and no definite failure was established. |

`--format md` prints a compact report with the first eight differences per stage. `--format json` returns the full machine result. The browser exports that same result. Download **Packet** for replay, **Report** to share findings. Raw vectors may contain commercially sensitive information. Use approved data only. No CLI path signs, sends a transaction or attempts remediation.

For a mapping mismatch, `assignment.sameValues` checks the entire multiset of integers, including multiplicity. A move in `assignment.moves` links a positive integer occurring exactly once on each side to its expected and observed UID. It suggests where to inspect the serializer. It cannot establish causation. Repeated values with a changed set of owners are marked ambiguous. Markdown shows at most three links. JSON retains all links and per-UID differences.

Run `node tools/judge.mjs` for an offline review, then use the [SDK capture guide](capture-v11.md) to build new examples.

## Separate references in the browser and Action

Open [Reference test](../index.html#en-reference) for a controlled swap that passes when the submitted and read-back arrays share a mistake. Keep the output fixed and choose **Use reviewed lock**. Follow [the Blockmachine replay](trial-blockmachine.md) to reproduce the checks.

For your own data, choose **Open packet**, expand **Separate reviewed lock**, load the lock first, then choose a packet. For pasted input press **Check weights**. The two fields have separate size limits. Leave the lock blank only for a check against the packet's declared reference. A conflict returns an error. A missing expected row can come from the lock. **Run this check in CI** offers each original file separately and generates the matching CLI invocation. The report is a result and is not a substitute for the files.

On **Finney evidence**, choose **Require evidence since #9,757,051**. The browser uses the bundled SN93 M1 baseline and [update rule](observe.md). The same inputs in a trusted checkout can be checked with this Action step.

```yaml
- uses: ./gate
  id: reviewed
  with:
    packet: fixtures/gate/finney-baseline.json
    lock: fixtures/gate/sn93-update-lock.json
    observation: fixtures/observations/sn93-m1.json
```

This sample deliberately fails the step with `UNKNOWN`, `3`, `PENDING_COMMITS`. Omitting the observation cannot satisfy a required update check. No production integration should ignore a nonzero result. The repository's test workflow asserts the precise negative outcome.

## Real integration

1. Run the [SDK capture](../examples/capture_v11.py) in an environment with `requirements-live.txt` and Node. `python examples/capture_v11.py --out capture` writes two new cases. Enter a fresh directory name. A real SDK 11.3.15 intent composes plaintext weights against a local state fixture, with an independent rational reference. The deliberately broken gateway sorts only IDs. Run `node gate.mjs capture/bad.json` then `node gate.mjs capture/fixed.json`. This demonstrates preflight, including a minimum-count rejection. It never signs. The SDK capture covers the plaintext path only.
2. In a validator test, use [tools/outputs.py](../tools/outputs.py) to keep the two arrays intact. Supply actual serialized gateway fields before sending, plus the recorded SDK call when available. `check(packet, lock=..., observation=...)` invokes the same JS verifier using stdin. Both keywords are optional. `write(packet, path)` refuses overwrites. A failed upstream capture is unknown, never a fabricated substitute. `sdk_expected` handles normalization and clipping only, not eligibility or all SDK preflight checks.
3. Review the contract independently. Configure [the v2 action](../gate/action.yml) in a trusted checkout with Node 22+. The required packet and lock and the optional observation must be workspace-relative paths. Nonzero exits fail the step. The action writes a Markdown summary and outputs `status`, `exit-code` and `reason`. No token or API credential is needed by the verifier. The [root action](action.md) remains the separate v1 distribution simulator.

```yaml
- uses: ./gate
  with:
    packet: fixtures/gate/leadpoet-fixed.json
    lock: fixtures/gate/leadpoet-lock.json
```

### Python and CLI parity

Run this in Python from the repository root with Node on the path. It exercises a wrong lock without an SDK or network.

```python
import json
from pathlib import Path
from tools.outputs import check

root = Path("fixtures/gate")
packet = json.loads((root / "leadpoet-fixed.json").read_text(encoding="utf8"))
lock = json.loads((root / "gm-lock.json").read_text(encoding="utf8"))
result = check(packet, lock=lock)
assert (result["status"], result["exitCode"], result["code"]) == ("ERROR", 2, "LOCK_CONTEXT")
```

Use `leadpoet-lock.json` for the matching case. A different reference in the correct context returns `LOCK_EXPECTED`. Check `result["status"] == "PASS"` before proceeding. All verdicts return dictionaries. Python serialization failures and a missing Node runtime raise exceptions before a verifier result is available.

Pass the complete [SN93 observation](../fixtures/observations/sn93-m1.json) as a separate dictionary. Leave `observed.chain` unset. This example replays a saved read offline.

```python
import json
from pathlib import Path
from tools.outputs import check

def read(path):
    return json.loads((Path("fixtures") / path).read_text(encoding="utf8"))

packet = read("gate/finney-baseline.json")
observation = read("observations/sn93-m1.json")
lock = read("gate/sn93-update-lock.json")
visible = check(packet, observation=observation)
strict = check(packet, lock=lock, observation=observation)
assert (visible["status"], visible["code"]) == ("PASS", "MATCH")
assert strict["stages"][0]["status"] == "PASS"
assert (strict["status"], strict["code"]) == ("UNKNOWN", "PENDING_COMMITS")
```

At block 9,757,060 the public row matches. The lock adds `requireUpdateSince` at 9,757,051. Four commitments are still pending. As the [Bittensor validator guide](https://www.bittensor.com/docs/guides/validating#commit-reveal) explains, publishing a commitment and revealing its weights are separate events. The [binder](../src/bind.mjs) validates the observation and passes its result directly to the verifier in one Node process. A row alone lacks this metadata and yields `NO_OBSERVATION` under the strict rule. A different mechanism or block returns `OBSERVATION_SCOPE`. A prefilled chain slot returns `CHAIN_ALREADY_SET` when an observation is supplied. See the [binding rules and online re-read](observe.md) for provenance checks.

`write` and `check` use the same [compact UTF-8 JSON encoding](https://docs.python.org/3/library/json.html#json.dump). Files written by the helper are now single-line JSON. Compare parsed objects when checking older indented captures. The private stdin protocol uses three [NDJSON lines](https://github.com/ndjson/ndjson-spec#31-serialization) in order, one each for the packet, lock and observation. Omitted optional inputs occupy their own line as `null`. Line endings are excluded from the separate 2 MiB limits. All three documents use the CLI parser and [error codes](../src/error.mjs), including `SIZE` when any one exceeds its limit. No extra package is required.

`sdk_expected` now requires scores that are [real numeric scalars](https://docs.python.org/3/library/numbers.html#numbers.Real) or `Decimal`. Integers, floats and `Fraction` values still convert to floats. The helper rejects booleans, numeric strings, byte strings and objects that only implement `__float__`. Convert validated text at the data source and use `.tolist()` on tensor inputs. This is stricter than the SDK's [input conversion](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/sdk/python/bittensor/intents/weights.py#L179-L202). The SDK still performs clipping and normalization. Scores must be finite and nonnegative with at least one positive value.

Run `python -B -m unittest discover -s tests -p "test_output*.py" -v` to compare the actual CLI and bridge. The [boundary tests](../tests/test_output_parity.py) include both SN93 modes, rejected bindings, 48,000 synthetic UIDs, two separately valid documents larger than 2 MiB together and all three inputs exactly at the limit and one byte over. Install `requirements-live.txt` to include the numeric conversion test with SDK 11.3.15.

Run `node tools/packets.mjs` to check the packaged examples, or `node tools/packets.mjs --write` to regenerate the predefined files under fixtures/gate. Run `node build.mjs` to rebuild the two product pages and the [offline trial](../trial.html). Compare [the fault probes](regression.md), [third-party evidence](holdout.md) and [the project-specific floors](floors.md).
