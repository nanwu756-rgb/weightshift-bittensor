"""Deterministic floor-policy evidence checks. Source execution requires --fetch."""
import hashlib
import json
import unittest
from unittest.mock import patch

from tools import upstream_floor as floor


class FloorEvidenceTests(unittest.TestCase):
    def test_offline_fixture_matches_goldens_without_network(self):
        with patch.object(floor, "urlopen", side_effect=AssertionError("unexpected download")):
            for name, record in floor.verify().items():
                path = floor.FIXTURES / (name + ".json")
                self.assertEqual(json.loads(path.read_text("utf-8")), record)
                previous, fixed = record["runs"]
                self.assertNotEqual(previous["revision"], fixed["revision"])
                self.assertEqual(previous["input"], fixed["input"])
                self.assertEqual(previous["expected"], fixed["expected"])
                self.assertNotEqual(previous["actual"], previous["expected"])
                self.assertEqual(fixed["actual"], fixed["expected"])

    def test_excluded_and_positive_scores_have_distinct_policies(self):
        runs = floor.verify()["lium"]["runs"]
        for run in runs:
            self.assertNotIn(3, run["actual"]["uids"])
            self.assertEqual(max(run["actual"]["weights"]), 65535)
        self.assertNotIn(2, runs[0]["actual"]["uids"])
        self.assertEqual(runs[1]["actual"]["uids"], [1, 2])
        self.assertEqual(runs[1]["actual"]["weights"], [65535, 1])

    def test_gm_burn_funds_the_minimum_under_a_fixed_budget(self):
        record = floor.verify()["gm"]
        self.assertTrue(record["testnet"])
        self.assertIsNone(record["netuid"])
        self.assertLess(0, floor.dust())
        self.assertLess(floor.dust()*65535, 1)
        for i, run in enumerate(record["runs"]):
            row = run["actual"]
            actual = dict(zip(row["uids"], row["weights"], strict=True))
            self.assertEqual(sum(actual.values()), 65535)
            self.assertEqual(actual[record["burnUid"]], 65535-i)
            self.assertEqual(actual.get(7, 0), i)

    def test_unpinned_input_never_reaches_parser(self):
        with patch.object(floor.ast, "parse", side_effect=AssertionError("unverified input")):
            with self.assertRaisesRegex(ValueError, "digest"):
                floor.select(b"MAX_WEIGHT = 65535\n", [22], "gm:before")
            with self.assertRaisesRegex(ValueError, "size"):
                floor.select(b" " * (floor.MAX_BYTES+1), [22], "gm:before")

    def test_source_line_endings_and_statement_extraction(self):
        reference = b"raise RuntimeError()\nMAX_WEIGHT = 65535\n"
        digest = hashlib.sha256(reference).hexdigest()
        pins = {"test": {"before": ("fixture", digest)}}
        with patch.dict(floor.PINS, pins):
            code = floor.select(reference.replace(b"\n", b"\r\n"), [2], "test:before")
            scope = floor.namespace()
            exec(code, scope)
            self.assertEqual(scope["MAX_WEIGHT"], 65535)
            with self.assertRaisesRegex(ValueError, "selected statements"):
                floor.select(reference, [1], "test:before")

    def test_offline_mode_cannot_regenerate_its_own_evidence(self):
        with patch.object(floor.sys, "argv", ["upstream_floor.py", "--emit", "gm"]):
            with patch.object(floor.sys, "stderr"), self.assertRaises(SystemExit) as failure:
                floor.main()
        self.assertEqual(failure.exception.code, 2)
