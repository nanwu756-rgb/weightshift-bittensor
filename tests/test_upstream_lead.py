"""SN71 gateway regression controls. No GitHub access or NumPy required."""

import json
import unittest
from unittest.mock import patch

from tools import upstream_lead as lead


class LeadpoetRegressionTests(unittest.TestCase):
    def test_fixture_matches_source_and_every_vector(self):
        expected = json.loads(lead.FIXTURE.read_text(encoding="utf-8"))
        self.assertEqual(lead.build(), expected)
        self.assertEqual(len(lead.SOURCES), 10)

    def test_before_would_pass_a_length_check_but_has_wrong_targets(self):
        original, partial, fixed = lead.replay()
        expected = {"uids": [5, 42, 89], "weights": [65535, 32768, 16384]}
        for row in (original, partial, fixed):
            self.assertEqual(row["expected"], expected)
        self.assertEqual(original["actual"]["uids"], [0, 5, 19])
        self.assertEqual(original["actual"]["weights"], expected["weights"])
        self.assertFalse(original["rejected"])
        self.assertEqual(partial["actual"]["uids"], [5, 19, 42, 89])
        self.assertEqual(partial["actual"]["weights"], expected["weights"])
        self.assertTrue(partial["rejected"])
        self.assertFalse(fixed["rejected"])
        self.assertEqual(fixed["actual"], expected)

    def test_explicit_zero_only_breaks_pre_march_pairing(self):
        runs = lead.replay([(0, 0), (5, 1), (42, 0.5)])
        self.assertEqual([r["actual"] == r["expected"] for r in runs], [False, True, True])
        self.assertFalse(any(r["rejected"] for r in runs))

    def test_partial_rejects_below_half_tick_but_accepts_above(self):
        for score, rejected in [(0.49 / 65535, True), (0.51 / 65535, False)]:
            with self.subTest(score=score):
                runs = lead.replay([(1, 1), (19, score), (42, 0.5)])
                self.assertEqual(runs[1]["rejected"], rejected)
                self.assertEqual(runs[2]["actual"], runs[2]["expected"])
                if not rejected:
                    self.assertTrue(all(r["actual"] == r["expected"] for r in runs))

    def test_227_is_a_constructed_count_reproduction(self):
        old, partial, fixed = lead.build()["constructed227"]
        self.assertEqual([(r["uidCount"], r["weightCount"]) for r in (old, partial, fixed)],
                         [(226, 226), (227, 226), (226, 226)])
        self.assertEqual([r["agrees"] for r in (old, partial, fixed)], [False, False, True])
        self.assertTrue(partial["rejected"])

    def test_no_surviving_score_cannot_count_as_alignment(self):
        with self.assertRaisesRegex(ValueError, "surviving"):
            lead.replay([(0, 0), (1, 0)])

    def test_source_drift_is_an_error_even_if_outputs_would_match(self):
        with patch.dict(lead.DIGESTS, {"fixed": "0" * 64}):
            with self.assertRaisesRegex(ValueError, "fixed"):
                lead.verify_embedded()

    def test_source_check_reads_text_only_and_rejects_nonmatching_file(self):
        with patch.object(lead, "urlopen") as request:
            request.return_value.__enter__.return_value.read.return_value = b"unrelated text"
            with self.assertRaisesRegex(ValueError, "Upstream excerpt mismatch"):
                lead.check_sources()


if __name__ == "__main__":
    unittest.main()
