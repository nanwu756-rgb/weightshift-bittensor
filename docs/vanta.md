# Vanta Network · SN8

**An upstream minimum can vanish in conversion.** The [Vanta weight calculator](https://github.com/taoshidev/vanta-network/blob/4e37061067b7a42b464854bd4e84080082d45d44/vali_objects/scoring/weight_calculator_manager.py#L588-L665) returns an ordered list of UID and score pairs called `transformed_list`. The [Weightshift adapter](../tools/vanta.py) preserves this order, applies the pinned SDK's float32 conversion, and identifies which positive entries disappear on emission. An empty list means Vanta skips the request. Treating it as a replacement row would incorrectly erase every vote in a simulation.

## Try it offline

Python 3.10+ and Node 22+ are sufficient. Run from the project root. Use a new output path on each run.

```sh
python -B tools/vanta.py --audit
python -B tools/vanta.py --control --audit
python -B tools/vanta.py --out vanta-patch.json
node cli.mjs check fixtures/finney-8-9756459.json --candidate vanta-patch.json
python -B -m unittest discover -s tests -p "test_vanta.py"
```

The fourth command deliberately exits 1. Replacing validator UID 1 on the [saved SN8 settlement](../fixtures/finney-8-9756459.json) redistributes 3.247088% of modeled incentive. UID 18 loses 3.163698 percentage points, above the 2 pp gate. This is the result of replacing the **whole** row, including the large change in UID 18's vote. It does not isolate the effect of the small scores alone.

For a real pre-RPC export, wrap Vanta's local list in a JSON object with `netuid`, `block` and `transformed_list`. The first two fields are Weightshift provenance supplied by the operator. Compare with a matching SN8 snapshot using `python tools/vanta.py --snapshot MY-SNAPSHOT.json --input EXPORT.json --validator UID --out PATCH.json`. The default validator is 1. Confirm the UID mapping at capture time. Do not call the live weight setter to gather test data.

By default stdout is a version 1 patch. `--audit` instead returns a diagnostic envelope containing `patch` and `conversion`. A zero exit means successful conversion, even if the diagnostic lists lost votes. Review `roundedToZeroUids` before deciding whether to proceed. Unknown targets, duplicates, empty rows, invalid scores, mismatched blocks, or a total outside 1 ± 0.000001 fail with exit 2. An existing output is protected.

## Two different precision boundaries

**Observed on chain.** For the four saved SN8 epochs, all 48 public validator rows could be re-encoded consistently by the legacy SDK converter and the bridge. At block 9,756,459 validator 1 had 99 positive votes, of which 81 were only one raw u16 tick. Separately, each of the four [settlement replays](live.md) produced 99 positive continuous miner shares. At each boundary 81 of those values were below the first stored incentive unit and all 81 corresponding chain fields were zero. For the latest example those shares total 0.113795%. UID 4 had 99.2291% support and a modeled 0.00140536% share. The storage precision limit applies to the incentive field. Net payments cannot be inferred from that field alone.

**Constructed scoring inputs.** Use the 81 one-tick targets as a stress cohort plus UIDs 117 and 18. Only the choice of UIDs and the baseline come from the chain. Bucket assignments, obligations and projections are synthetic. Both cases use the static minimum fallback with no performance ledger. No assumption is made that any validator shipped this configuration.

| Scenario | Positive pre-RPC scores | Each small score in u16 ticks before rounding | Positive emitted weights |
|---|---:|---:|---:|
| [Nearby control](../fixtures/vanta-99870.json) | 83 | 0.508786 | 83 |
| [Concentration stress](../fixtures/vanta-99877.json) | 83 | 0.495137 | 2 |

The 81 scores start at Vanta's static challenge floor of 0.000015. Holding the capped target fixed rescales other votes, including these floors. Each stress score becomes about 0.000007546. At this concentration every one rounds to zero in the SDK. Both full rows from the upstream implementation are saved. The test checks all emitted pairs against the observed SDK outputs. This input-side rounding is separate from the output-side truncation measured on chain.

**SDK compatibility.** Given `x = 6.5 / (65535 + 6.5)`, UID list `[18,117]` and scores `[x,1-x]`, the actual v10.3 list path returned `[7,65535]` and installed v11.3.15 `normalize` returned `[6,65535]`. The boundary is synthetic and reproducible. A single precision downcast explains the difference. The adapter uses Python's standard `struct` library to reproduce the v10 list path before calling the shared bridge.

## Reproduce the upstream comparison

[The project identifies SN8 and its public repository](https://www.vantanetwork.io/about). The active [Taoshi Vanta repository](https://github.com/taoshidev/vanta-network/commit/4e37061067b7a42b464854bd4e84080082d45d44) was pinned to its 2026-12-18 main-branch merge. Its [MIT license](https://github.com/taoshidev/vanta-network/blob/4e37061067b7a42b464854bd4e84080082d45d44/LICENSE) and [requirements](https://github.com/taoshidev/vanta-network/blob/4e37061067b7a42b464854bd4e84080082d45d44/requirements.txt#L3) were checked. It pins Bittensor 10.3.0. The [legacy SDK](https://github.com/RaoFoundation/bittensor/tree/824cc7d78f123e6199e8991b688fb2af68a053fa) is archived and [MIT licensed](https://github.com/RaoFoundation/bittensor/blob/824cc7d78f123e6199e8991b688fb2af68a053fa/LICENSE). Keeping its conversion separate avoids installing it into the v11 capture environment.

The upstream run used reviewed function bodies isolated from module initialization under CPython 3.14.2, with [NumPy](https://github.com/numpy/numpy) 2.4.4 (actively maintained, BSD-3-Clause) for the legacy SDK array conversion. Lightweight stand-ins supplied the bucket lookup, hotkey mapping and logger. No daemon or wallet was initialized. Only data and the independent adapter ship. The normal tests consume the saved outputs offline.

To repeat in environments already configured for the pinned projects, use [DebtBasedScoring](https://github.com/taoshidev/vanta-network/blob/4e37061067b7a42b464854bd4e84080082d45d44/vali_objects/scoring/debt_based_scoring.py#L1605-L1838) and the [v10.3 SDK list converter](https://github.com/RaoFoundation/bittensor/blob/824cc7d78f123e6199e8991b688fb2af68a053fa/bittensor/utils/weight_utils.py#L440-L475). The example assumes `targets` contains the 81 small UID integers from either vector, in order. It follows the same branch as [the upstream cap and floor tests](https://github.com/taoshidev/vanta-network/blob/4e37061067b7a42b464854bd4e84080082d45d44/tests/vali_tests/test_standard_miner_weights.py#L69-L82).

```python
from types import SimpleNamespace
from vali_objects.scoring.debt_based_scoring import DebtBasedScoring as D, MinerBucket
from bittensor.utils.weight_utils import convert_and_normalize_weights_and_uids

for amount in (99877, 99870):
    owed = {"117": amount, "18": 100000 - amount}
    raw = D._compute_raw_weights_from_payouts(
        owed, 100000, capped_hotkeys={"117"}, emissions_cover_owed=True)
    buckets = SimpleNamespace(get_miner_bucket=lambda h:
        MinerBucket.MAINCOMP if h in owed else MinerBucket.CHALLENGE)
    scores = D._apply_minimum_weights(
        ["117", "18", *map(str, targets)], raw, {}, buckets, None, None,
        no_dust_hotkeys={"117"})
    held = D._hold_capped_weights(scores, {"117"}, raw)
    graph = SimpleNamespace(get_hotkeys=lambda: list(map(str, range(256))))
    result = D._normalize_with_burn_address(held, graph)
    pairs = [(int(h), score) for h, score in result]
    emitted = convert_and_normalize_weights_and_uids(
        [uid for uid, _ in pairs], [score for _, score in pairs])
    print(amount, len(pairs), len(emitted[0]))
```

The integration checks a specific calculation boundary. It does not run ledger generation, assess historical trader performance, or assert that the pinned revision produced the observed public rows.
