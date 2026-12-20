"""Offline snapshot, failure-mode and namespace checks. No SDK or RPC needed."""
import json
import unittest
from pathlib import Path
from types import SimpleNamespace as NS
from unittest.mock import patch

from tools.live import GENESIS
from tools.observe import address, load, observe, verify

FIX = Path(__file__).resolve().parents[1] / "fixtures" / "observations"


class TestObserver(unittest.TestCase):
    def setUp(self):
        self.client = NS(finalized_block=501)
        self.nodes = [NS(uid=i, hotkey=f"private-example-{i}", block_at_registration=100 + i,
                         active=True, validator_permit=True, last_update=250) for i in range(4)]
        self.nodes[1].block_at_registration = 499
        self.graph = NS(netuid=93, mechid=0, block=500, neurons=self.nodes, num_uids=4,
                        raw={"activity_cutoff": 300})
        self.raw = [(3, 65535), (1, 27)]
        self.rows = {0: {3: 65535/65562, 1: 27/65562}}
        self.pending = {10: [{"hotkey": self.nodes[0].hotkey, "commit_block": 498,
                              "ciphertext": "ignored-payload"},
                             {"hotkey": self.nodes[1].hotkey, "commit_block": 499}]}

        def read(slot, args):
            if slot == ("SubtensorModule", "SubnetEpochConsensus"):
                self.assertEqual(args, [93])
                return "Yuma"
            self.assertEqual(slot, ("SubtensorModule", "Weights"))
            self.assertEqual(args, [4189, 0])
            return self.raw

        def age(netuid, mechid, uid):
            self.assertEqual((netuid, mechid, uid), (93, 1, 0))
            return 2

        self.view = NS(
            block=500, query=read,
            subnets=NS(metagraph=lambda **kw: self.graph, mechanism_count=lambda **kw: 2,
                       commit_reveal_enabled=lambda **kw: True),
            epochs=NS(blocks_since_last_update=age),
            weights=NS(weights=lambda **kw: self.rows, timelocked_weight_commits=lambda **kw: self.pending))
        self.header = {"block": 500, "genesis": GENESIS, "hash": "0x" + "dd"*32}
        mock = patch("tools.observe.pin", return_value=(self.view, self.header))
        self.pin = mock.start()
        self.addCleanup(mock.stop)

    def read(self, **kw):
        return observe(self.client, 93, 1, 0, **kw)

    def test_raw_u16_preserves_pair_order_and_public_queue_only(self):
        r = self.read(expected_hash=self.header["hash"])
        self.assertEqual((r["block"], r["mechanismIndex"], r["lastUpdate"]), (500, 4189, 498))
        self.assertEqual(r["row"], {"uids": [3, 1], "weights": [65535, 27]})
        self.assertEqual(r["pendingCommitBlocks"], [498])
        self.assertEqual(r["targetsRegisteredAfterUpdate"], [1])
        self.assertNotIn("private-example", json.dumps(r))
        self.assertNotIn("ignored-payload", json.dumps(r))
        self.pin.assert_called_once_with(self.client, 500)

    def test_re_read_tolerates_advancing_head_only(self):
        saved = self.read()
        self.client.finalized_block = 800
        self.assertEqual(verify(self.client, saved)["finalizedAtRead"], 800)
        for k, value in {"mechid": True, "validatorUid": False, "validatorIdentity": "other",
                         "pendingCommitBlocks": [], "commitReveal": 1, "hash": "0x"+"dd"*31,
                         "specVersion": 10, "lastUpdate": 499, "finalizedAtRead": 801,
                         "targetIdentityDigest": "wrong", "row": {"uids": [1], "weights": [9]}}.items():
            with self.subTest(k=k), self.assertRaises(ValueError):
                verify(self.client, {**saved, k: value})

    def test_registration_change_is_not_a_replay(self):
        saved = self.read()
        for uid in (0, 1):
            for field, value in [("hotkey", "changed"), ("block_at_registration", 94)]:
                with self.subTest(uid=uid, field=field), patch.object(self.nodes[uid], field, value):
                    with self.assertRaisesRegex(ValueError, "differs"):
                        verify(self.client, saved)

    def test_rejects_invalid_scopes_and_unfinalized_blocks(self):
        for params in [(0, 0, 0), (4096, 0, 0), (1, 16, 0), (7, False, 0), (4, 1, -1)]:
            with self.subTest(params=params), self.assertRaises(ValueError):
                address(*params)
        for height in (1, 501, 502, False):
            with self.subTest(block=height), self.assertRaises(ValueError):
                self.read(block=height)
        with self.assertRaisesRegex(ValueError, "hash mismatch"):
            self.read(expected_hash="10"*32)
        with self.assertRaisesRegex(ValueError, "not configured"):
            observe(self.client, 93, 2, 0)
        with self.assertRaisesRegex(ValueError, "validator UID missing"):
            observe(self.client, 93, 1, 4)
        self.graph.block = 499
        with self.assertRaisesRegex(ValueError, "inconsistent"):
            self.read()

    def test_malformed_rows_or_sdk_disagreement(self):
        for row in ([], [(4, 1)], [(0, -1)], [(0, 65536)], [(1, 1), (1, 9)],
                    [(1, True)], [(0, 0)], [(3, 65535), (1, 28)]):
            with self.subTest(row=row), self.assertRaises(ValueError):
                self.raw = row
                self.read()

    def test_no_update_is_not_a_successful_read(self):
        self.view.epochs.blocks_since_last_update = lambda **kw: None
        with self.assertRaisesRegex(ValueError, "mechanism update age"):
            self.read()

    def test_no_ambiguous_saved_document(self):
        for content in ('{"block":5,"block":6}', '[]', '{}', '{"network":"other"}'):
            with self.subTest(content=content), self.assertRaises(ValueError):
                load(NS(stat=lambda: NS(st_size=len(content)), read_text=lambda **kw: content))


class TestFinneyObservations(unittest.TestCase):
    def test_same_registration_distinct_mechanisms(self):
        m0, m1, before = [load(FIX / name) for name in (
            "sn93-m0.json", "sn93-m1.json", "sn93-m1-before.json")]
        self.assertEqual(m0["hash"], m1["hash"])
        self.assertEqual({r["validatorIdentity"] for r in (m0,m1,before)}, {m0["validatorIdentity"]})
        self.assertEqual([r["ageBlocks"] for r in (m0,m1,before)], [734600, 9, 105])
        self.assertEqual(m1["validatorUid"], 60)
        self.assertEqual(m1["block"], 9757060)
        self.assertEqual(m1["row"], before["row"])
        self.assertEqual(m1["targetIdentityDigest"], before["targetIdentityDigest"])
        self.assertEqual(m1["pendingCommitBlocks"], before["pendingCommitBlocks"] + [9757051])
        self.assertEqual(m1["lastUpdate"], 9757051)
        self.assertEqual(m1["mechanismIndex"], 4189)
        self.assertNotEqual(m1["row"], m0["row"])

    def test_sn51_same_height_and_proportions_as_settlement(self):
        r = load(FIX / "sn51-m0.json")
        paired = json.loads((FIX.parent / "finney-51-9756416.json").read_text(encoding="utf-8"))
        self.assertEqual(paired["metadata"]["chain"]["hash"], r["hash"])
        v = next(v for v in paired["validators"] if v["uid"] == r["validatorUid"])
        values = r["row"]["weights"]
        self.assertEqual(len(values), 91)
        projected = {uid: w/sum(values) for uid,w in zip(r["row"]["uids"], values)}
        self.assertEqual(dict(v["weights"]), projected)


if __name__ == "__main__":
    unittest.main()
