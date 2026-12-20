"""Pinned Vanta pre-RPC vectors and independent v10.3 integer outputs."""
import unittest

from tools.bridge import candidate
from tools.vanta import FIXTURES, SNAPSHOT, adapt, read_json, replay_input


class VantaTests(unittest.TestCase):
    def setUp(self):
        self.s = read_json(SNAPSHOT)
        row = next(v["weights"] for v in self.s["validators"] if v["uid"] == 1)
        peak = max(w for _, w in row)
        self.small = [u for u, w in row if round(w / peak * 65535) == 1]

    def test_actual_pinned_upstream_vectors_and_sdk_outputs(self):
        self.assertEqual(len(self.small), 81)
        for amount, kept, secondary in [(99877, False, 41), (99870, True, 44)]:
            record = read_json(FIXTURES / f"vanta-{amount}.json")
            patch, audit = replay_input(self.s, 1, record)
            expected = [[117, 65535], [18, secondary]]
            if kept:
                expected.extend([uid, 1] for uid in self.small)
            self.assertEqual(patch["rows"], [{"uid": 1, "weights": expected}])
            self.assertEqual(audit["positiveBefore"], 83)
            self.assertEqual(audit["positiveAfter"], len(expected))
            self.assertEqual(audit["roundedToZeroUids"], [] if kept else self.small)
            self.assertEqual(audit["roundedToZero"], 83 - len(expected))
            room = 1 - amount / 100000
            expected_floor = 0.000015 * room / (room + 81 * 0.000015)
            self.assertEqual([u for u, _ in record["transformed_list"]], [117, 18, *self.small])
            for _, score in record["transformed_list"][2:]:
                self.assertAlmostEqual(score, expected_floor, places=15)

    def test_v10_list_precision_diverges_from_v11_on_a_half_tick(self):
        x = 6.5 / (65535 + 6.5)
        pairs = [(18, x), (117, 1 - x)]
        v10, _ = adapt(self.s, 1, pairs)
        v11 = candidate(self.s, 1, weights=dict(pairs))
        self.assertEqual(v10["rows"][0]["weights"][0], [18, 7])
        self.assertEqual(v11["rows"][0]["weights"][0], [18, 6])

    def test_all_48_real_rows_requantize_identically(self):
        count = 0
        for path in FIXTURES.glob("finney-8-*.json"):
            s = read_json(path)
            for v in s["validators"]:
                patch, audit = adapt(s, v["uid"], v["weights"])
                self.assertEqual(patch, candidate(s, v["uid"], weights=dict(v["weights"])))
                self.assertEqual(audit["roundedToZero"], 0)
                count += 1
        self.assertEqual(count, 48)

    def test_empty_response_is_not_a_request_to_erase_votes(self):
        with self.assertRaisesRegex(ValueError, "skips"):
            adapt(self.s, 1, [])
        p, audit = adapt(self.s, 1, [(18, 0), (117, 1)])
        self.assertEqual(p["rows"][0]["weights"], [[117, 65535]])
        self.assertEqual(audit["roundedToZeroUids"], [])

    def test_bad_exports_and_duplicate_targets_fail_before_replay(self):
        for raw in [[(18, .5), (18, .5)], [(18, .99)], [(117, float("nan"))],
                    [(18, True)], [(18, -1)], [(999, 1)], [(18, 1, 2)], None]:
            with self.assertRaises(ValueError):
                adapt(self.s, 1, raw)
        doc = read_json(FIXTURES / "vanta-99870.json")
        for changes in [{"netuid": 51}, {"block": self.s["block"] - 1}, {"transformed_list": []}]:
            with self.assertRaises(ValueError):
                replay_input(self.s, 1, {**doc, **changes})
