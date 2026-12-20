"""Offline SN64 controls. No Chutes account or public API result required."""
from copy import deepcopy
import json
import unittest

from tools.bridge import candidate
from tools.chutes import BASELINE, joined_scores, proposal, stored_row, submission


class ChutesTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.snapshot = json.loads(BASELINE.read_text("utf-8"))
        cls.rows = {v["uid"]: dict(v["weights"]) for v in cls.snapshot["validators"]}

    def test_archived_chutes_function_output_for_the_real_row(self):
        # Output of the audited upstream function at 3b5609f4, applied to UID
        # 252's normalized voting row as proxy scores. See docs/chutes.md.
        wire = submission(dict(reversed(list(self.rows[252].items()))))
        self.assertEqual(list(wire), [8,14,21,29,52,73,76,82,110,125,145,194,207,228,254])
        self.assertEqual(list(wire.values()), [
            3508,6139,5275,1058,6068,3280,959,2426,410,1580,5728,8613,9823,3050,7612])
        out = proposal(self.snapshot, 252, self.rows[252])
        self.assertEqual(out["block"], 9756403)
        self.assertEqual([v for _, v in out["rows"][0]["weights"]], [
            23404,40957,35193,7059,40483,21883,6398,16185,2735,10541,38215,57462,65535,20348,50784])

    def test_reencoding_drift_across_all_eligible_sn64_rows(self):
        total = changed = 0
        for validator, scores in self.rows.items():
            direct = candidate(self.snapshot, validator, weights=scores)["rows"][0]["weights"]
            actual = proposal(self.snapshot, validator, scores)["rows"][0]["weights"]
            self.assertEqual([p[0] for p in direct], [p[0] for p in actual])
            total += len(direct)
            changed += sum(a != b for a, b in zip(direct, actual))
        self.assertEqual((total, changed), (195, 147))

    def test_storage_operation_order_and_half_units(self):
        self.assertEqual(stored_row({7: 6, 1: 1}), {7: 65535, 1: 10923})
        self.assertEqual(stored_row({7: 32768, 1: 1}), {7: 65535, 1: 2})
        self.assertEqual(stored_row({7: 40000, 1: 4000}), {7: 65535, 1: 6553})
        self.assertEqual(submission({8: 0.99999, 17: 0.00001}), {8: 65534})

    def test_refuse_empty_partial_duplicate_and_wrong_subnet(self):
        for values in ({}, {8: 0.6}, {8: 0}, {8: float("nan")}, {8: True},
                       {"8": 0.5, 8: 0.5}, {8: 0.99999, 999: 0.00001}):
            with self.assertRaises(ValueError):
                proposal(self.snapshot, 252, values)
        with self.assertRaises(ValueError):
            proposal(dict(self.snapshot, netuid=8), 252, {8: 1})
        with self.assertRaises(ValueError):
            stored_row({8:0})

    def test_score_identity_and_compute_units(self):
        data = {"final_scores": {"a": 0.25, "b": 0.75},
                "raw_values": {"a": {"instance_compute_units": 1}, "b": {"instance_compute_units": 3}}}
        pinned = {"a": (7,42), "b": (3,19)}
        self.assertEqual(joined_scores(data, pinned, pinned), {7:0.25, 3:0.75})
        for now in ({}, dict(pinned, a=(7,43)), dict(pinned, a=(8,42))):
            with self.assertRaises(ValueError):
                joined_scores(data, pinned, now)
        changed = deepcopy(data)
        changed["raw_values"]["a"]["instance_compute_units"] = 3
        with self.assertRaises(ValueError):
            joined_scores(changed, pinned, pinned)
        zero = {"final_scores": {"a": 0.5, "b": 0.5},
                "raw_values": {k: {"instance_compute_units": 0} for k in pinned}}
        self.assertEqual(joined_scores(zero, pinned, pinned), {7: 0.5, 3: 0.5})
