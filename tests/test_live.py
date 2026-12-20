import copy
import json
import sys
import unittest
from contextlib import redirect_stderr, redirect_stdout
from datetime import datetime, timezone
from io import StringIO
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from tools.live import GENESIS, _unique_object, as_hash, digest, main, pin, read_state, verify_capture, parity


class PublicReadTests(unittest.TestCase):
    def test_chain_identity_and_parent(self):
        class Snapshot:
            def __init__(self, block):
                self.block = block
                self.spec_version = 600

            def query(self, item, args):
                assert item == ("System", "BlockHash")
                if args == [0]:
                    return GENESIS
                assert args == [self.block-1]
                return (self.block-1).to_bytes(32, "big")

            def timestamp(self):
                return datetime(2026, 12, 19, tzinfo=timezone.utc)

        _, header = pin(SimpleNamespace(at=Snapshot), 999)
        self.assertEqual(int(header["hash"], 16), 999)
        self.assertEqual(int(header["parent"], 16), 998)
        self.assertEqual(header["specVersion"], 600)

    def test_wrong_chain_and_invalid_hash(self):
        with self.assertRaisesRegex(ValueError,"Finney"):
            pin(SimpleNamespace(at=lambda h: SimpleNamespace(query=lambda *a: "ad"*32)), 69)
        for bad in [0, None, [0]*32, "0x"+"qq"*32, "0x"+"ab"*31]:
            with self.assertRaises(ValueError):
                as_hash(bad)

    def test_early_rejection_of_wrong_metagraph(self):
        def graph(netuid,commitments):
            self.assertFalse(commitments)
            return SimpleNamespace(block=10,netuid=netuid,mechid=0)
        with self.assertRaisesRegex(ValueError,"inconsistent"):
            read_state(SimpleNamespace(block=11,subnets=SimpleNamespace(metagraph=graph)),64)

    def test_normalizer_divergence_is_an_error(self):
        s = dict(version=1,netuid=64,block=1,miners=[{"uid":2}],
                 validators=[dict(uid=1,weights=[[2,1]])])
        self.assertRaisesRegex(ValueError, "quantization", parity,s,lambda a,b: (a,[1]),None)
        self.assertEqual(parity(s,lambda a,b:(a,[65535]),None)["comparisons"],1)


class SettlementVerificationTests(unittest.TestCase):
    def setUp(self):
        miners = [dict(uid=0, incentive=0.0), dict(uid=1, incentive=1.0)]
        validators = [dict(uid=0, stake=1800.0, weights=[[1, 1.0]])]
        kappa = 32767 / 65535
        chain = dict(
            network="finney", genesis=GENESIS, block=999, hash="0x" + "cc"*32, parent="0x" + "dd"*32,
            timestamp="2026-12-19T11:54:48+00:00", specVersion=600, lastYumaStep=999,
            sdk="11.3.15", core="0.1.22", preset="archive", python="3.14.2", finalizedAtRead=1001,
            matrixDigest=digest([1, 999, kappa, miners, validators]),
            sdkParity=dict(voters=1, comparisons=1, constrained=0, mismatches=0),
        )
        meta = dict(
            kind="settlement", inputBlock=998, settlementBlock=999, previousStep=639,
            blocksSinceEpoch=0, weightsBlock=998, rawKappa=32767, commitReveal=False,
            stakeThresholdRao=10**12, epochConsensus="Yuma", beforeWeightRows=1, afterWeightRows=1,
            changedWeightRows=0, changedPermits=0, changedActive=0, changedStakes=1,
            changedLastUpdates=0, eligibleValidators=1, emptyRows=0, removedOutdatedEdges=0,
            observedIncentiveSum=1.0, warnings=["End-of-block reads have limits."], chain=chain,
        )
        self.saved = dict(
            version=1, netuid=1, mechid=0, name="Synthetic", block=999, kappa=kappa,
            capturedAt="2026-12-19T12:00:00+00:00", source="SDK test fixture",
            miners=miners, validators=validators, metadata=meta,
        )

    def test_cross_machine_replay_and_object_order(self):
        original = copy.deepcopy(self.saved)
        fresh = json.loads(json.dumps(self.saved, sort_keys=True))
        fresh["capturedAt"] = "2026-12-20T00:00:00Z"
        fresh["metadata"]["chain"].update(preset="finney", python="3.11.9", finalizedAtRead=9111)
        verify_capture(self.saved, fresh)
        self.assertEqual(self.saved, original)
        self.assertEqual(fresh["metadata"]["chain"]["preset"], "finney")

    def test_each_business_field_must_be_reproduced(self):
        changes = {
            "": dict(name="Other", source="indexed", version=True, mechid=False, block=1000, netuid=2),
            "metadata": dict(
                kind="observation", inputBlock=997, settlementBlock=1000, previousStep=638,
                blocksSinceEpoch=1, weightsBlock=999, rawKappa=32768, commitReveal=0,
                stakeThresholdRao=0, epochConsensus="Null", beforeWeightRows=2, afterWeightRows=2,
                changedWeightRows=1, changedPermits=1, changedActive=1, changedStakes=0,
                changedLastUpdates=1, eligibleValidators=2, emptyRows=1, removedOutdatedEdges=2,
                observedIncentiveSum=0.98, warnings=["All inputs were observed."],
            ),
            "metadata.chain": dict(
                parent="0x"+"22"*32, hash="0x"+"33"*32, genesis="0x"+"44"*32, network="test",
                block=1000, lastYumaStep=998, specVersion=601, sdk="11.0.0", core="0.1.1",
                timestamp="2026-12-18T11:54:48+00:00", matrixDigest="0"*64,
            ),
            "metadata.chain.sdkParity": dict(voters=2, comparisons=2, constrained=1, mismatches=1),
        }
        for path, edits in changes.items():
            for field, replacement in edits.items():
                with self.subTest(path=path, field=field), self.assertRaises(ValueError):
                    altered = copy.deepcopy(self.saved)
                    item = altered
                    for part in path.split(".") if path else []:
                        item = item[part]
                    item[field] = replacement
                    verify_capture(altered, self.saved)

    def test_valid_cr_boundary_and_coordinated_boundary_change(self):
        other = copy.deepcopy(self.saved)
        other["metadata"].update(commitReveal=True, weightsBlock=999)
        other["metadata"]["warnings"].append("Commit mask unknown.")
        verify_capture(other, copy.deepcopy(other))
        with self.assertRaises(ValueError):
            verify_capture(self.saved, other)

    def test_new_or_missing_metadata_and_warning_order(self):
        meta = self.saved["metadata"]
        meta["warnings"].append("Another caveat.")
        altered = copy.deepcopy(self.saved)
        altered["metadata"]["warnings"].reverse()
        with self.assertRaises(ValueError):
            verify_capture(altered, self.saved)
        for key in ("stakeThresholdRao", "warnings", "changedWeightRows", "chain"):
            altered = copy.deepcopy(self.saved)
            del altered["metadata"][key]
            with self.subTest(missing=key), self.assertRaises(ValueError):
                verify_capture(altered, self.saved)
        fresh = copy.deepcopy(self.saved)
        fresh["metadata"]["futureMetric"] = 0.02
        with self.assertRaises(ValueError):
            verify_capture(self.saved, fresh)

    def test_matrix_digest_checked_before_and_after_recomputation(self):
        changed = copy.deepcopy(self.saved)
        changed["validators"][0]["stake"] = 3000.0
        with self.assertRaisesRegex(ValueError, "digest"):
            verify_capture(changed, self.saved)
        changed["metadata"]["chain"]["matrixDigest"] = digest(
            [changed[k] for k in ("netuid", "block", "kappa", "miners", "validators")])
        with self.assertRaises(ValueError):
            verify_capture(changed, self.saved)

    def test_run_context_may_vary_but_must_be_plausible(self):
        for field, value in (("finalizedAtRead", 999), ("preset", "unknown"), ("python", None)):
            invalid = copy.deepcopy(self.saved)
            invalid["metadata"]["chain"][field] = value
            with self.subTest(field=field), self.assertRaises(ValueError):
                verify_capture(invalid, self.saved)
        invalid = copy.deepcopy(self.saved)
        invalid["capturedAt"] = "missing"
        with self.assertRaises(ValueError):
            verify_capture(self.saved, invalid)

    def test_ambiguous_json_and_nonfinite_fields_fail(self):
        with self.assertRaisesRegex(ValueError, "duplicate"):
            json.loads('{"metadata":{"warnings":["x"],"warnings":[]}}', object_pairs_hook=_unique_object)
        invalid = copy.deepcopy(self.saved)
        invalid["metadata"]["observedIncentiveSum"] = float("nan")
        with self.assertRaises(ValueError):
            verify_capture(invalid, self.saved)

    def test_cli_rechecks_pinned_height_and_never_rewrites_input(self):
        sdk = MagicMock()
        stdout, stderr = StringIO(), StringIO()
        with patch.dict(sys.modules, {"bittensor": sdk}), \
             patch.object(sys, "argv", ["live.py", "1", "--verify", "ignored.json"]), \
             patch.object(Path, "stat", return_value=SimpleNamespace(st_size=2048)), \
             patch.object(Path, "read_text", return_value=json.dumps(self.saved)) as read, \
             patch.object(Path, "open") as opened, \
             patch("tools.live.capture", return_value=copy.deepcopy(self.saved)) as capture, \
             redirect_stdout(stdout), redirect_stderr(stderr):
            self.assertEqual(main(), 0)
            self.assertIn("Verified SN1 #999", stdout.getvalue())
            self.assertEqual(capture.call_args.args[1:], (1, 999, True, "archive"))
            capture.return_value["metadata"]["warnings"] = ["Unrelated warning"]
            self.assertEqual(main(), 2)
            self.assertIn("re-read differs", stderr.getvalue())
            read.return_value = '{"block":999,"block":1000}'
            self.assertEqual(main(), 2)
            self.assertEqual(capture.call_count, 2)
            opened.assert_not_called()
