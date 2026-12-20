# Capture a real SDK call before signing

[Example](../examples/capture_v11.py) · [Tests](../tests/test_capture_v11.py) · [Packet helpers](../tools/outputs.py)

**One command, two importable packets.** Use the repository root with Node 22+ and a Python environment containing [the pinned SDK](../requirements-live.txt). The supported hosted environment uses Python 3.12 on Linux. No endpoint, test account, seed phrase or wallet is needed.

```sh
python -B examples/capture_v11.py --out captures
```

Supply a new directory. The example refuses to overwrite an existing one. Omit `--out` for a check-only run. Open the v2 UI and load each file, or run the following commands individually.

```sh
node gate.mjs captures/bad.json --format json
node gate.mjs captures/fixed.json --format json
```

The first CLI check should exit 1 with `gateway BLOCK / sdk PASS`. The second exits 0 with both outputs passing. The Python exercise exits 0 when it confirms both of those results and a separate SDK rejection before composition.

## Three separate paths

The input scores, in order, are `[(42, 5), (19, 0.000001), (5, 16), (89, 1), (61, 2)]`. The invented local preflight state uses mechanism 0, a Yuma subnet, commit-reveal disabled, a maximum of 26214/65535 (40%) and a minimum of two surviving targets. The netuid is just a local label. This fixture makes no claim about SN71's current parameters.

1. **Expected.** Python fractions solve the single-clipped-maximum case exactly. Let `R` be the sum of scores other than the largest and `p` be the cap fraction. The clipped maximum `t` must satisfy `t / (t + R) = p`. Here `t = p × R / (1 − p) = 5.333334`. Compute each integer as `round(65535 × min(score, t) / t)` and omit zero entries. This reference never calls SDK normalization, clipping, or the gateway. It rejects cases outside the single-clipped-maximum assumption. SDK floating-point cutoff adjustments can differ near a half tick. This is a deliberately narrow reference for this example.
2. **SDK output.** The installed `bt.SetWeights` receives unsorted parallel lists. Its real `build` method calls a read-only preflight fixture. A placeholder supplies a label and 32 inert zero bytes. There is no signer. The SDK performs its own clip, quantization and count checks. Our terminal `compose(call)` captures the typed `SubtensorModule.set_mechanism_weights` arguments `dests` and `weights`. It stops before encoding, signing, submission or any node connection.
3. **Gateway output.** This illustrative serializer calls the SDK's public arithmetic separately on the scores. The bad variant sorts only the UID array. The fix sorts entire pairs. Although the gateway and the intent share SDK arithmetic, neither supplies the independent reference.

| Boundary | UIDs, in order | Integer weights, in order |
|---|---|---|
| Reference and repaired gateway | 5, 42, 61, 89 | 65535, 61439, 24576, 12288 |
| SDK call | 42, 5, 89, 61 | 61439, 65535, 12288, 24576 |
| Broken gateway | 5, 42, 61, 89 | 61439, 65535, 12288, 24576 |

UID 19 was positive but fell below the first integer tick. That is expected here. All four other values are present in the broken gateway, attached to the wrong targets. The valid routes agree by UID despite different ordering.

**A separate control.** With the limit removed, the two scores `[1, 0.000001]` become one surviving target. The real SDK raises `ChainError / INVALID_ARGUMENT` before calling `compose` because the minimum is two. No SDK output packet is fabricated for this failed build. With the original 40% cap, two targets would instead trigger the SDK's uniform fallback and hide the count violation.

## Use this pattern in a validator test

Keep the oracle separate from the code under review. Freeze a reviewed scorer result, independently derive the reference from the subnet's policy or an audited historical vector, then capture the actual gateway arrays at the serializer boundary. Preserve lengths, duplicates and order. Feed the same candidate scores into the SDK in an isolated build test. Adapt the synthetic storage values to the captured block and mechanism. The test double in this example understands only its hand-picked local state.

```python
from tools import outputs

def check_release(context, policy_row, gateway_payload, call):
    if (call.module, call.function) != ("SubtensorModule", "set_mechanism_weights"):
        raise ValueError("Expected the plaintext SDK call")
    p = call.params
    if (p["netuid"], p["mecid"]) != (context["netuid"], context["mechid"]):
        raise ValueError("Wrong subnet or mechanism")
    observed = {"sdk": outputs.row(p["dests"], p["weights"])}
    if gateway_payload is not None:
        observed["gateway"] = outputs.row(gateway_payload["uids"], gateway_payload["weights"])
    return outputs.check(outputs.packet(
        context, policy_row, require=["gateway", "sdk"], observed=observed))
```

Adapt the gateway field names to the actual payload. A missing required gateway remains missing, so the verifier can return `UNKNOWN`. For projects without that output, require only the SDK. When commit-reveal is enabled, the composed call contains a commitment. Never label a synthetic plaintext rehearsal as the transmitted row. Record pre-commit evidence if available, declare missing evidence, and compare against a properly scoped public observation after reveal. No result here establishes transaction inclusion, settlement or payout.

## Compatibility and verification

- The [official guide](https://www.bittensor.com/docs/guides/validating) explains the [SetWeights intent](https://www.bittensor.com/docs/tx/set-weights) and route selection. We use this intent's public `build` method with a local fixture. The SDK's [preflight, arithmetic and composition path](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/sdk/python/bittensor/intents/weights.py#L116-L530) matched the corresponding lines installed locally. The example calls the installed library, without importing private helper functions or overriding the SDK. The test doubles are version-sensitive, so the exercise pins [11.3.15](https://pypi.org/project/bittensor/11.3.15/) (Apache-2.0) and requires a fresh review when upgrading.
- [simnet](https://github.com/sontrh/simnet) uses a local substrate substitute to exercise the SDK without a node. That design informed the offline boundary here. The example only needs nine fixed storage answers and a typed-call capture, so it adds no simulator dependency or copied source.
- Run `python -B -m unittest discover -s tests -p "test_capture_v11.py" -v`. Three policy tests need only the standard library. Four tests require the exact SDK. They forbid Python socket connections, DNS requests and constructing a Subtensor client, verify that the cap changes the captured values and test an injected SDK conversion error without changing the oracle. The standard test suite can skip those four tests if the SDK is absent. The SDK workflow must also run the standalone example so a missing dependency fails the job.
- For an import error, check the Python environment and the pinned version. For an unexpected call or storage lookup, check SDK compatibility before changing the fixture. For a directory collision, choose a new path.
