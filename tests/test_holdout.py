"""Ledgerline evidence tests without requiring the optional SDK or a network."""
import json
import unittest

from tools import holdout as h


class LedgerlineEvidenceTests(unittest.TestCase):
    def setUp(self):
        self.r = json.loads(h.RECORD.read_text(encoding="utf-8"))["publishedRound"]

    def test_published_round_is_reproduced_by_upstream_code(self):
        h.check_local_code()
        r = self.r
        _, _, actual = h.evaluate(r["pool"], r["clusters"], r["top"], r["power"], r["winnerShare"])
        self.assertEqual(r["round"], 213)
        self.assertEqual(r["snapshotBlock"], 8656911)
        self.assertEqual(len(r["pool"]), 10)
        self.assertEqual(actual["uids"], [8, 9, 10, 11, 12, 13])
        self.assertEqual(actual["weights"], [32197, 32197, 32197, 32197, 65535, 32197])
        self.assertEqual(h.outputs.row(*zip(*r["published"])), actual)

    def test_changed_source_and_archive_are_rejected(self):
        with self.assertRaisesRegex(ValueError, "code slice"):
            h.check_code(["different program"])
        with self.assertRaisesRegex(ValueError, "archive digest"):
            h.extract_round(b'{"round": 214}')

    def test_no_pretend_support_for_clipped_output(self):
        with self.assertRaisesRegex(ValueError, "uncapped"):
            h.published_packet({**self.r, "maxWeightLimit": 50000})

    def test_every_generated_control_and_injection(self):
        expected_totals = h.Counter()
        weak_errors = h.Counter()
        for _, _, row in h.generated():
            for case, actual, status, _ in h.variants(row):
                packet = {"observed": {"sdk": actual}, "expected": row}
                self.assertEqual(h.manual(packet, True), status)
                expected_totals[status] += 1
                if h.manual(packet, False) != status:
                    weak_errors[case] += 1
        self.assertEqual(expected_totals, {"PASS": 128, "BLOCK": 192, "UNKNOWN": 64})
        self.assertEqual(weak_errors, {"trailing": 64, "duplicate": 64})

    def test_live_gate_on_stored_row_and_six_variants(self):
        expected = h.outputs.row(*zip(*self.r["published"]))
        items = []
        for kind, actual, status, code in h.variants(expected):
            packet = h.outputs.packet({"netuid": 697, "mechid": 0, "network": "replay"},
                                      expected, require=["sdk"],
                                      observed={"sdk": actual} if actual else {})
            items.append((kind, packet, status, code))
        for want, report in zip(items, h.batch(items), strict=True):
            self.assertEqual((report["status"], report["code"]), want[2:])


if __name__ == "__main__":
    unittest.main()
