"""Shared-input comparison of an MIT readback method and the Weightshift verifier."""

import io
import unittest
from unittest.mock import patch

from tools import trial_blockmachine as trial


class TrialTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with patch.object(trial, "urlopen", side_effect=AssertionError("unexpected network")):
            cls.report = trial.trial()
        cls.rows = cls.report["results"]

    def verdict(self, name, landed, status, code):
        row = self.rows[name]
        proof = row["blockmachine"]
        if landed is None:
            self.assertIsNone(proof)
        else:
            self.assertIs(proof["landed"], landed)
        ws = row["weightshift"]
        self.assertEqual((ws["status"], ws["code"]), (status, code))
        return ws

    def test_public_vector_and_control(self):
        self.assertEqual(len(self.rows), 14)
        self.assertEqual(self.report["pairs"], 91)
        self.assertTrue(self.report["input"]["commitReveal"])
        self.assertEqual(self.report["input"]["block"], 9756416)
        self.assertFalse(self.report["checkedRemoteSources"])
        self.verdict("unchanged", True, "PASS", "MATCH")
        self.assertEqual(self.rows["unchanged"]["blockmachine"], {
            "landed": True, "set_block": 9756295, "uid": 3, "n": 91})

    def test_order_and_target_ownership(self):
        self.verdict("reverse_pairs", True, "PASS", "MATCH")
        ws = self.verdict("swap_weights", False, "BLOCK", "MISMATCH")
        self.assertTrue(ws["assignment"]["sameValues"])
        self.assertEqual(ws["diffs"], [
            {"uid": 1, "expected": 37, "observed": 1083, "code": "CHANGED"},
            {"uid": 7, "expected": 1083, "observed": 37, "code": "CHANGED"},
        ])

    def test_zero_versus_omitted(self):
        self.verdict("zero_both", True, "PASS", "MATCH")
        added = self.verdict("zero_added", False, "BLOCK", "MISMATCH")
        omitted = self.verdict("zero_omitted", False, "BLOCK", "MISMATCH")
        self.assertEqual(added["diffs"], [{"uid": 0, "expected": None, "observed": 0, "code": "EXTRA_UID"}])
        self.assertEqual(omitted["diffs"], [{"uid": 0, "expected": 0, "observed": None, "code": "MISSING_UID"}])

    def test_empty_missing_duplicate_and_timeout_differ(self):
        self.verdict("duplicate_read", False, "BLOCK", "DUPLICATE")
        self.verdict("timeout", None, "UNKNOWN", "MISSING_STAGE")
        self.assertEqual(len(self.verdict("empty_read", False, "BLOCK", "MISMATCH")["diffs"]), 91)
        self.assertEqual(len(self.verdict("missing_pair", False, "BLOCK", "MISMATCH")["diffs"]), 1)

    def test_matching_rows_do_not_establish_freshness(self):
        self.verdict("stale", False, "PASS", "MATCH")
        proof = self.rows["stale"]["blockmachine"]
        self.assertTrue(proof["matches"])
        self.assertEqual(proof["last_update"], proof["since_block"] - 1)

    def test_malformed_reference_is_an_input_error(self):
        for name in ("duplicate_both", "trailing_uid"):
            self.verdict(name, True, "ERROR", "AMBIGUOUS_REFERENCE")

    def test_matching_wrong_rows_need_an_independent_reference(self):
        self.verdict("swap_both", True, "PASS", "MATCH")
        self.assertEqual(self.rows["swap_both"]["independentReference"],
                         self.rows["swap_weights"]["weightshift"])

    def test_remote_text_mismatch_stops_the_optional_check(self):
        with patch.object(trial, "urlopen", return_value=io.BytesIO(b"changed")):
            with self.assertRaisesRegex(ValueError, "source mismatch"):
                trial.verify_source(fetch=True)
