"""Offline tests for the public API reader and the bundled inputs."""

import json
import sys
import unittest
from datetime import datetime
from pathlib import Path
from tempfile import gettempdir
from unittest.mock import patch
from urllib.error import HTTPError
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from tools import capture


def sample():
    nodes = [
        dict(uid=uid, mechid=0, updated_at_block=100, hotkey=f"key-{uid}",
             ip="192.0.2.1", is_owner=uid == 1, is_validator=uid in (1, 2),
             last_update_block=90, block_at_registration=90 if uid == 3 else 50,
             stake=100, incentive=0.6 if uid == 2 else 0.4 if uid == 4 else 0.0)
        for uid in (4, 3, 2, 1)
    ]
    graph = dict(id=42, mechid=0, neurons=nodes, name="Offline", tempo=30,
                 blocks_since_epoch=14, hyperparameters=dict(activity_cutoff=10,
                                                            kappa=32767))
    entries = [dict(uid=3, weight=400), dict(uid=1, weight=2),
               dict(uid=2, weight=5), dict(uid=4, weight=0)]
    voters = [dict(n, entries=[e.copy() for e in entries], entries_total=4)
              for n in nodes if n["is_validator"]]
    votes = dict(subnet=dict(id=42, mechid=0, commit_reveal=False,
                             commit_reveal_period=None), count=2, voters=voters)
    return graph, votes


def parse(graph, votes):
    return capture.snapshot(graph, votes, 42, "2026-01-01T00:00:00Z")


class ReaderTests(unittest.TestCase):
    def test_retains_ordinary_and_owner_self_votes_but_removes_recycled_destinations(self):
        result = parse(*sample())
        self.assertEqual(result["kappa"], 0.5)
        self.assertEqual(result["mechid"], 0)
        self.assertEqual(result["metadata"]["removedOutdatedEdges"], 2)
        self.assertEqual(result["miners"], [
            {"uid": 1, "owner": True, "incentive": 0.0},
            {"uid": 2, "incentive": 0.6}, {"uid": 4, "incentive": 0.4}])
        self.assertEqual(result["validators"], [
            {"uid": 1, "owner": True, "stake": 100, "weights": [[1, 2], [2, 5]]},
            {"uid": 2, "stake": 100, "weights": [[1, 2], [2, 5]]}])
        self.assertNotIn("192.0.2.1", json.dumps(result))
        self.assertNotIn("key-", json.dumps(result))

    def test_ambiguous_owner_does_not_grant_multiple_exceptions(self):
        graph, votes = sample()
        graph["neurons"][0]["is_owner"] = True
        result = parse(graph, votes)
        self.assertEqual(result["metadata"]["ownerCandidates"], 2)
        self.assertFalse(any("owner" in r for r in result["miners"] + result["validators"]))

    def test_eligibility_on_both_sides_of_cutoff(self):
        for key, value, reason in [("last_update_block", 89, "inactive"),
                                   ("is_validator", False, "noValidatorFlag"),
                                   ("stake", 0, "noStake")]:
            with self.subTest(reason):
                graph, votes = sample()
                graph["neurons"][2][key] = votes["voters"][0][key] = value
                result = parse(graph, votes)
                self.assertEqual([v["uid"] for v in result["validators"]], [1])
                self.assertEqual(result["metadata"]["excludedVoters"][reason], 1)

    def test_mixed_indexer_reads_are_not_merged(self):
        graph, votes = sample()
        votes["voters"][0]["updated_at_block"] = 101
        with self.assertRaises(capture.DifferentRead):
            parse(graph, votes)

    def test_only_stale_votes_preserve_stake_unless_whole_matrix_is_empty(self):
        graph, votes = sample()
        for i, voter in enumerate(votes["voters"]):
            voter["entries"] = [dict(uid=3, weight=10)]
            voter["entries_total"] = 1
            if i == 0:
                result = parse(graph, votes)
                self.assertEqual(result["validators"][1],
                                 {"uid": 2, "stake": 100, "weights": []})
        with self.assertRaisesRegex(ValueError, "No eligible"):
            parse(graph, votes)

    def test_rejects_truncated_or_misaligned_inputs(self):
        for field, value in [("entries_total", 3), ("hotkey", "other"),
                             ("stake", 1.0), ("uid", 1), ("last_update_block", 99)]:
            with self.subTest(field):
                graph, votes = sample()
                votes["voters"][0][field] = value
                with self.assertRaises(ValueError):
                    parse(graph, votes)

    def test_rejects_wrong_mechanism_and_subnet(self):
        for field, value in [("mechid", 1), ("id", 43)]:
            graph, votes = sample()
            votes["subnet"][field] = value
            with self.assertRaises(ValueError):
                parse(graph, votes)

    def test_invalid_weight_and_target(self):
        for field, value in [("weight", v) for v in (-1, True, 65536, float("nan"))] + [
                ("uid", 42), ("uid", 1)]:
            graph, votes = sample()
            votes["voters"][0]["entries"][0][field] = value
            with self.assertRaises(ValueError):
                parse(graph, votes)

    def test_input_validation_precedes_network(self):
        with patch.object(capture, "fetch") as fetch:
            for n in (0, -1, "64", 65536, True):
                with self.assertRaises(ValueError):
                    capture.capture(n)
            fetch.assert_not_called()

    def test_read_mismatch_retries_both_requests_but_limits_stop_immediately(self):
        graph, votes = sample()
        mismatched = sample()[1]
        mismatched["voters"][0]["updated_at_block"] = 101
        reads = iter([mismatched, votes])

        def reader(url):
            return graph if "/subnets/" in url else next(reads)

        with patch.object(capture, "fetch", side_effect=reader) as fetch, \
                patch.object(capture.time, "sleep") as sleep:
            self.assertEqual(capture.capture(42)["block"], 100)
            self.assertEqual(fetch.call_count, 4)
            sleep.assert_called_once_with(2)
        for code in (429, 451):
            error = HTTPError("https://api.taoswap.org/", code, "", {}, None)
            self.addCleanup(error.close)
            with patch.object(capture, "fetch", side_effect=error), \
                    patch.object(capture.time, "sleep") as sleep:
                with self.assertRaises(HTTPError):
                    capture.capture(42)
                sleep.assert_not_called()

    def test_atomic_utf8_output(self):
        data = parse(*sample())
        # Inherit the parent ACL. CPython's 0700 temporary folders can exclude
        # a Windows restricted token even when its parent directory is writable.
        folder = Path(gettempdir()) / f"weightshift-{uuid4().hex}"
        folder.mkdir()
        self.addCleanup(folder.rmdir)
        path = capture.save(data, folder)
        self.addCleanup(path.unlink, missing_ok=True)
        previous = path.read_bytes()
        data["name"] = "测试"
        capture.save(data, folder)
        self.assertNotEqual(path.read_bytes(), previous)
        self.assertEqual(json.loads(path.read_text(encoding="utf-8")), data)
        data["kappa"] = float("inf")
        with self.assertRaises(ValueError):
            capture.save(data, folder)
        self.assertEqual(list(folder.iterdir()), [path])
        self.assertEqual(json.loads(path.read_bytes())["kappa"], 0.5)

    def test_bundled_subnets_are_compact_and_consistent(self):
        for netuid in (64, 8, 51):
            path = ROOT / "fixtures" / f"sn{netuid}.json"
            with self.subTest(netuid):
                raw = path.read_bytes()
                self.assertLess(len(raw), 500_000)
                data = json.loads(raw)
                self.assertEqual(data["netuid"], netuid)
                self.assertEqual(data["metadata"]["endpoints"], capture.urls(netuid))
                self.assertIsNotNone(datetime.fromisoformat(
                    data["capturedAt"].replace("Z", "+00:00")).tzinfo)
                self.assertEqual(data["mechid"], 0)
                targets = {m["uid"] for m in data["miners"]}
                self.assertEqual(len(data["miners"]), len(targets))
                self.assertGreater(sum(m["incentive"] for m in data["miners"]), 0.99)
                for voter in data["validators"]:
                    self.assertGreater(voter["stake"], 0)
                    self.assertTrue(voter["weights"])
                    for uid, weight in voter["weights"]:
                        self.assertIn(uid, targets)
                        self.assertTrue(1 <= weight <= 65535)
                metadata = data["metadata"]
                self.assertEqual(metadata["voters"], len(data["validators"])
                                 + sum(metadata["excludedVoters"].values()))


if __name__ == "__main__":
    unittest.main()
