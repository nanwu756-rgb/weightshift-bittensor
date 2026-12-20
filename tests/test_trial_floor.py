"""Offline checks for the floor trial. Run the source replay separately with --fetch."""
import ast
import hashlib
import unittest
from pathlib import Path
from unittest.mock import patch

from tools import trial_floor as trial


class FloorTrialTests(unittest.TestCase):
    def test_recorded_baselines_and_real_local_gate(self):
        with patch.object(trial, "load", side_effect=AssertionError("unexpected source read")), \
             patch.object(trial, "replay", side_effect=AssertionError("unexpected source replay")):
            sample = trial.verify()
        self.assertEqual(sample["mode"], "recorded-checks")
        self.assertEqual(len(sample["rows"]), 4)
        self.assertEqual(len(sample["controls"]), 2)
        for row in sample["rows"]:
            self.assertEqual(len(row["revision"]), 40)
            self.assertEqual(row["preflight"]["status"], "CLEAR")
            gate = row["gate"]
            if row["sample"] == "before":
                self.assertEqual(row["regression"]["status"], "FAIL")
                self.assertEqual((gate["status"], gate["code"]), ("BLOCK", "FLOOR"))
                diffs = [(d["uid"], d["expected"], d["observed"]) for d in gate["diffs"]]
                if row["project"] == "lium":
                    self.assertEqual(diffs, [(2, 1, None)])
                else:
                    self.assertEqual(diffs, [(7, 1, None), (99, 65534, 65535)])
            else:
                self.assertEqual(row["regression"]["status"], "PASS")
                self.assertEqual((gate["status"], gate["diffs"]), ("PASS", []))
        for row in sample["controls"]:
            self.assertEqual(row["sample"], "pairs-reversed")
            self.assertEqual(row["gate"]["status"], "PASS")
            self.assertEqual(row["regression"]["status"],
                             "FAIL" if row["project"] == "lium" else "PASS")

    def test_no_silent_fallback_on_missing_files(self):
        with patch.object(trial, "load", side_effect=FileNotFoundError("missing source")):
            with self.assertRaisesRegex(FileNotFoundError, "missing source"):
                trial.verify(directory=Path("unused"))

    def test_unverified_bytes_cannot_reach_parser(self):
        with patch.object(trial.ast, "parse", side_effect=AssertionError("parser reached")):
            for key in trial.EXTRA:
                with self.assertRaisesRegex(ValueError, "digest"):
                    trial.expressions(key, b"assert True\n")
                with self.assertRaisesRegex(ValueError, "size"):
                    trial.expressions(key, b"x" * (trial.floor.MAX_BYTES + 1))

    def select(self, source, kind=ast.Assert, line=1):
        key = ("local", "control")
        raw = source.encode("utf-8")
        with patch.dict(trial.EXTRA, {key: hashlib.sha256(raw).hexdigest()}), \
             patch.dict(trial.PROBES, {key: (kind, [line])}):
            return trial.expressions(key, raw.replace(b"\n", b"\r\n"))

    def test_selected_conditions_retain_line_and_skip_all_other_code(self):
        program = self.select("raise RuntimeError()\nassert scores[5] > 0\n", line=2)
        scope = trial.floor.namespace()
        scope["scores"] = {5: 0}
        self.assertFalse(eval(program[2], scope))
        scope["scores"] = {5: 1}
        self.assertTrue(eval(program[2], scope))
        with self.assertRaisesRegex(ValueError, "selected expressions"):
            self.select("assert True\n", line=2)
        with self.assertRaisesRegex(ValueError, "unexpected operation"):
            self.select("assert values.clear()\n")

    def test_detect_changed_parent_precondition_even_if_regression_would_pass(self):
        programs = {
            ("gm-submit", "before"): self.select("if not uids:\n    raise RuntimeError()\n", ast.If),
            ("gm-tests", "before"): {208: self.select("assert sum(weights) == MAX_WEIGHT\n")[1]},
            ("gm-tests", "fixed"): self.select("assert weights_by_uid[8] >= 1\n"),
        }
        with self.assertRaisesRegex(ValueError, "guard triggered"):
            trial.replay(programs, "gm", [], {"uids": [], "weights": []})
        with self.assertRaisesRegex(ValueError, "sum property"):
            trial.replay(programs, "gm", [], {"uids": [8], "weights": [1]})
        self.assertEqual(trial.replay(programs, "gm", [], {"uids": [7], "weights": [65535]}),
                         {"status": "FAIL", "line": 1, "error": "KeyError", "uid": 8})
        self.assertEqual(trial.replay(programs, "gm", [], {"uids": [8], "weights": [65535]}),
                         {"status": "PASS"})
