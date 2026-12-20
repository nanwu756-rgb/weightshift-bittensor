# Observe one validator at a finalized Finney block

**Can a recent update prove that a specific weight row reached the public matrix?** At SN93, UID 60 had four queued commits for mechanism 1 at block 9,757,060. The last one was only nine blocks old. Its visible row still had exactly the same pairs as ten blocks earlier. Meanwhile the same UID's mechanism 0 update was 734,600 blocks old.

## Four pinned observations

All four files were read on 2026-12-19 UTC with Bittensor 11.3.15 and runtime 600. They contain real published rows, without synthetic patches. Use the re-read command below to verify each block on an archive node.

| Public row | Block | Validator UID | LastUpdate | Age in blocks | Pending commits | Visible targets |
|---|---:|---:|---:|---:|---:|---|
| [SN93 / mechanism 0](../fixtures/observations/sn93-m0.json) | 9,757,060 | 60 | 9,022,460 | 734,600 | 0 | 0, 152, 153 |
| [SN93 / mechanism 1, earlier](../fixtures/observations/sn93-m1-before.json) | 9,757,050 | 60 | 9,756,945 | 105 | 3 | 157 |
| [SN93 / mechanism 1, later](../fixtures/observations/sn93-m1.json) | 9,757,060 | 60 | 9,757,051 | 9 | 4 | 157 |
| [SN51 / mechanism 0](../fixtures/observations/sn51-m0.json) | 9,756,416 | 3 | 9,756,295 | 121 | 1 | 91 targets |

For SN93, registration at block 8,656,644 and the validator's identity digest agree across the three files. Both mechanisms use the same registration roster. At 9,757,060 the common metagraph reported active status and a permit, with a cutoff parameter of 5,000. It would be misleading to use the mechanism 0 age as the age of mechanism 1. The configured cutoff alone cannot establish automatic exclusion. Operators can intentionally participate in just one mechanism.

On the capture date both rows at 9,757,060 also passed a second read through the SDK's `finney` preset after the `archive` re-read. The two endpoint presets returned the same hashes, registration digests, rows and queued commit heights. They may share infrastructure. Use `archive` once that block leaves short-term retention. A separate unpinned SN51 UID 3 read at 9,757,084 returned 91 targets and one pending commit. Head-relative results will change.

The two mechanism 1 rows have the same target identity digest and the same public pair, UID 157 with integer 65,535. Commit block 9,757,051 appears in the later queue and matches the new LastUpdate. A commitment can contain a repeated row or a different one. No hidden row, transaction lineage, consensus participation, or payout is inferred. The snapshots do not show intermediate state. [Bitcast's report about mechanism selection](https://github.com/bitcast-network/bitcast-x/pull/91) motivated the test. Its historical report concerns the opposite direction of the discrepancy. These observations cannot establish that a particular software version was deployed.

For SN51, the 91 integer pairs include small values at the end of the row. Joining by UID and dividing by the row sum recovers the [settlement fixture](../fixtures/finney-51-9756416.json) for UID 3 at an identical block hash. This comparison uses public chain data on both sides. It checks the storage adapter, leaving the operator's original score intent unknown.

## Reproduce

Use Python with the [pinned SDK and core](../requirements-live.txt). The [installation notes](live.md#network-verification) cover Linux and the optional native build used on Windows. No wallet, signing key, API credential or chain write is involved. Run from the repository root.

```sh
python -B -m unittest discover -s tests -p "test_observe.py"
python tools/observe.py --verify fixtures/observations/sn93-m0.json fixtures/observations/sn93-m1-before.json fixtures/observations/sn93-m1.json fixtures/observations/sn51-m0.json
python tools/observe.py --netuid 51 --mechid 0 --uid 3 --out latest.json
python tools/observe.py --netuid 93 --mechid 1 --uid 60 --block 9757060 --hash 0x622f3a7200a05574c4b966950169e00d1c5d9649c7ce74f338c9c73c5659ac33
```

- The first command runs offline with the Python standard library. It tests malformed data, duplicate targets, a mismatched SDK result, registration changes, a non-final height and the published findings.
- The second performs fresh network reads, requiring every supplied file to match. Bash also expands `--verify fixtures/observations/*.json`. Supply explicit file names in shells without wildcard expansion. Only `--network` can be combined with verification.
- Capture requires a non-root `--netuid` and validator `--uid`. Select `--mechid` explicitly for multi-mechanism subnets. It defaults to 0. The default block is the finalized head minus one so that even the successor is finalized. The head changes on every run. For a fixed capture supply `--block` and optionally assert `--hash`. Write to an unused path with `--out` or omit it for JSON on stdout.
- `--network archive` is the default. Use `--network finney` for a recent read within that node's retention. Both must return the known Finney genesis. Endpoint fallbacks and unbounded retries are disabled. Exit 0 means a row was observed or saved evidence matched an independent re-read from the configured node. Any malformed file, read error, missing positive row, unsupported runtime field, invalid mechanism, or failed comparison exits 2. On transient failure retry the same pinned height on archive. A latest read can also fail after a registration or runtime change. Do not substitute a bundled result.

## Evidence contract

[observe.py](../tools/observe.py) uses the existing [pin helper](../tools/live.py). The SDK's finalized head must exceed the requested height. The header hash is read from its successor. The object schema is `weightshift/observation/1`.

- `network`, `genesis`, `block`, `hash`, `parent`, `specVersion` and `timestamp` anchor the response. `finalizedAtRead` records the node's head during capture. Verification compares every field exactly, including array order and numeric types, except for that head. Its saved value must be strictly above the target and no higher than the re-checking node's current finalized head. This is an RPC trust assumption, not an independent consensus proof.
- `netuid`, `mechid`, `mechanismCount`, `mechanismIndex`, `epochConsensus`, `validatorUid` identify the namespace and voter. Current storage uses `netuid + 4096 × mechid`. The reader checks the configured count before reading. `metagraphActive`, `validatorPermit` and `activityCutoff` describe shared metagraph context. `ageBlocks` is computed by the SDK for the selected mechanism. `lastUpdate` equals `block - ageBlocks`. With `commitReveal` enabled LastUpdate may represent a commitment. `pendingCommitBlocks` contains queued block heights for this hotkey and mechanism only. An empty queue does not prove a successful reveal.
- `validatorRegistration` records the validator's registration block. `validatorIdentity` is a digest of subnet, UID, public hotkey and registration block. `targetIdentityDigest` covers the target UIDs, public hotkeys and registration blocks in ascending UID order. A changed target set also changes this digest. Do not infer a specific registration change from a digest alone. `targetsRegisteredAfterUpdate` flags later target registrations without proving when the row became public. No keys, endpoint addresses or commitment ciphertext are serialized. These observations remain linkable to public chain history.
- `row.uids` and `row.weights` preserve raw storage order and u16 values. Compare the **paired mapping**, never two separately sorted lists. The SDK's normalized fraction view must match raw integers divided by their sum on the same block. For a typical Yuma row already max-upscaled to 65,535, compare exact integers against expected storage. A raw pre-normalization score vector is not comparable. The [runtime write path](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/pallets/subtensor/src/subnets/weights.rs#L1242-L1278) can max-upscale other integer inputs and uses a separate Null branch. Require the applicable runtime conversion before comparing those cases. Never normalize an observation a second time to excuse a mismatch.

## Design references

The maintained Apache-2.0 [RaoFoundation Subtensor](https://github.com/RaoFoundation/subtensor) and [official Python SDK 11.3.15](https://pypi.org/project/bittensor/11.3.15/) expose [mechanism-specific storage](https://www.bittensor.com/docs/guides/mechanisms), [LastUpdate semantics](https://www.bittensor.com/docs/query/blocks-since-last-update), [the normalized matrix and pending queue](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/sdk/python/bittensor/reads/weights.py#L31-L111). The existing pinned dependency provides an independent high-level read to check the raw storage path.

[WeightTrace](https://github.com/cncpyro/weighttrace) documents why registration continuity and one finalized height matter when diagnosing a seemingly quiet validator. [Blockmachine](https://github.com/taostat/blockmachine-validator/pull/35) distinguishes pending commitments from public integer rows. Weightshift keeps both forms of evidence visible and adds a cross-mechanism check. Neither project supplies code or dependencies here.

## Bind the row to a review

After an online re-read, use the same observation with the [CLI](../gate.mjs). From the project root, these offline commands compare the pinned public rows.

```sh
node gate.mjs fixtures/gate/finney-baseline.json --observation fixtures/observations/sn93-m1.json
node gate.mjs fixtures/gate/sn51-baseline.json --observation fixtures/observations/sn51-m0.json
node --test tests/bind.test.mjs
```

The SN93 example checks the public row against a saved baseline from the same source. The SN51 check reconstructs 91 expected integers from the older [fractional settlement](../fixtures/finney-51-9756416.json), independently of array order. Its peak is 65,535, so the inverse used here is `round(share / peakShare × 65535)`. This is specific to this sample. It cannot recover arbitrary pre-submission scores. Both examples test reproducible storage reads. Neither is evidence of an operator's intended vote.

[bindObservation(packet, raw)](../src/bind.mjs) copies the observed arrays into a new packet for `verify`. It accepts the exact v1 observation object for a v2 packet and refuses to overwrite an existing chain row. It matches network, netuid, mechanism, validator UID, height and hash. If you pin either identity field, pin both `context.validatorIdentity` and `context.targetIdentityDigest`. Binding requires both to agree. Leave both out only for a scope-only comparison. Protect the packet context with an independently reviewed lock when used in automation.

| Error | How to investigate |
|---|---|
| `OBSERVATION_PACKET`, `CHAIN_ALREADY_SET` | Use a v2 packet with an observed object and no existing chain value. |
| `OBSERVATION_SCHEMA`, `OBSERVATION_SCOPE` | Supply the complete exported file for the selected mechanism. Using the SN93 mechanism 0 file with the mechanism 1 packet should exit 2 despite sharing a block hash. |
| `OBSERVATION_HEADER`, `OBSERVATION_UPDATES` | Check the finalized successor, UTC timestamp, update age, supported Yuma or Null mode, and whether queued commit heights are in order and at or before LastUpdate. |
| `OBSERVATION_IDENTITY`, `OBSERVATION_REGISTRATION` | Recheck the registration and both digests. If the validator or a target registered after LastUpdate, or a pending commitment predates the validator's current registration, keep the observation for investigation and do not bind it to that vote. |
| `OBSERVATION_ROW` | Require equal lengths, unique u16 UIDs, u16 values and positive total mass. |

The shared parser follows the [JSON Schema closed-object pattern](https://json-schema.org/understanding-json-schema/reference/object#additionalproperties). [Ajv](https://github.com/ajv-validator/ajv) can implement general schema checks, but this contract also requires semantic checks across the two documents. A small native function keeps the same logic offline in the browser and Node without a new dependency.

Binding alone validates context and structure. A prepared offline file can still contain invented fields. Only a fresh read with the Python tool checks them against the provider. Supplying `observed.chain` directly without `--observation` performs a plain row comparison without invoking the observation binder.

## Require evidence of an update

The SN93 example separates **the visible pairs match** from **there is evidence of a recent plain update**. Run these commands on the same files. The second intentionally exits 3.

```sh
node gate.mjs fixtures/gate/finney-baseline.json --observation fixtures/observations/sn93-m1.json --format json
node gate.mjs fixtures/gate/finney-baseline.json --observation fixtures/observations/sn93-m1.json --lock fixtures/gate/sn93-update-lock.json
node --test tests/update-evidence.test.mjs
```

The first returns `PASS` for the published mapping. The second adds an independently reviewed [lock](../fixtures/gate/sn93-update-lock.json) with `policy.requireUpdateSince` set to 9,757,051. The row still reports `PASS / MATCH`. At block 9,757,060 the validator has four queued commitments, including one at 9,757,051. The update check reports `UNKNOWN / PENDING_COMMITS` and the overall result is `UNKNOWN`. The earlier [SN93 observation](../fixtures/observations/sn93-m1-before.json) already contained the same pair. Neither snapshot can identify the contents of the new commitment.

Only a lock whose own `policy.require` includes `chain` can specify `requireUpdateSince`. Supply a positive safe integer block height. A malformed lock rule gives `UPDATE_POLICY` and a packet attempting to set it gives `POLICY`. Both are input errors. The boundary is inclusive. A boundary later than the observed height cannot pass. Use a height selected before the event of interest, independently of the candidate output. Preserve the lock and the source of the observation outside the candidate's control.

When evaluating a chain row the JSON result includes an `update` object. Its `source` is `observation` for a structure-checked file, `row` for supplied pairs alone or `missing` for an absent row. `since` records the locked boundary or null. `lastUpdate`, `ageBlocks`, `commitReveal` and `pendingCommitBlocks` are null without a bound observation. Age measures blocks at the selected height, independent of the time elapsed since the file was captured. The Markdown report summarizes the count. Use JSON to inspect every queued height.

| First applicable condition | Update status | Update code |
|---|---|---|
| No boundary in the lock | NOT_REQUIRED | NOT_REQUIRED |
| A verified structure is missing | UNKNOWN | NO_OBSERVATION |
| LastUpdate precedes the boundary | UNKNOWN | UPDATE_TOO_OLD |
| Any queued commitments remain | UNKNOWN | PENDING_COMMITS |
| Commit-reveal is enabled, including an empty queue | UNKNOWN | COMMIT_REVEAL |
| Plain mode, empty queue and LastUpdate meets the boundary | PASS | UPDATE_RECENT |

A known mapping violation still returns `BLOCK` with exit 1. Missing stages or references retain their original `UNKNOWN` code. Otherwise an inconclusive required update sets the top-level result to `UNKNOWN`, `first` to `chain` and the exit code to 3. The individual stage reports continue to describe row comparisons. The disabled-mode pass in [the tests](../tests/update-evidence.test.mjs) uses synthetic metadata. All four published samples have commit-reveal enabled.

The [runtime commitment path](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/pallets/subtensor/src/subnets/weights.rs#L654-L667) can advance LastUpdate before the [public write path](https://github.com/RaoFoundation/subtensor/blob/e51a5410a594c9e9db91ea3cac66c093e0c832ce/pallets/subtensor/src/subnets/weights.rs#L1268-L1279) changes the visible row. The [Blockmachine comparison](trial-blockmachine.md) motivated an inclusive age check for plain updates. The optional rule checks **only the supplied mode, queue and timing condition at this height**. Even a pass cannot prove mode continuity, transaction inclusion, attribution, settlement or payout. A provider re-read at the same historical block verifies that snapshot and says nothing about subsequent blocks.

For JavaScript, call `verify(bindObservation(packet, raw), lock)` in one process. The binder retains metadata in a private [WeakMap](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/WeakMap) keyed by the returned object. A copy, serialized packet, or changed context or row cannot inherit the binding. Rebind the original observation after transferring it. This association records the local validation path. It does not authenticate a file or run an RPC call.
