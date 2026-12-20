"""Offline compatibility tests. Run from the project root with unittest discovery."""

from copy import deepcopy
import json
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from examples.scorer import make_patch
from tools.bridge import candidate, snapshot_from_metagraph


def neuron(uid, *, stake=0, active=True, permit=False, registered=20):
    return SimpleNamespace(
        uid=uid, active=active, validator_permit=permit, hotkey=f"private-test-{uid}",
        total_stake=SimpleNamespace(amount=stake), incentive=0.2,
        last_update=95, block_at_registration=registered, axon="omit-this-axon",
    )


class BridgeTests(unittest.TestCase):
    def setUp(self):
        self.mg = SimpleNamespace(
            block=110, netuid=19, mechid=0, name="Example", raw={"kappa": 32767},
            owner_hotkey="private-test-0",
            neurons=[
                neuron(0, stake=5, permit=True), neuron(1, stake=2, permit=True),
                neuron(2, stake=1, active=False, permit=True),
                neuron(3, registered=95), neuron(4, registered=96),
                neuron(5, stake=9), neuron(6, permit=True),
            ],
        )
        self.weights = {"0": {"1": .1, "3": .1, "4": .5, "5": .3, "6": 0}}
        self.snapshot = snapshot_from_metagraph(self.mg, self.weights)

    def test_metagraph_uses_public_fields_and_filters_stale_edges(self):
        result = self.snapshot
        self.assertEqual(result["kappa"], .5)
        self.assertEqual([m["uid"] for m in result["miners"]], list(range(7)))
        # Registration at exactly last_update also invalidates that vote.
        self.assertEqual(result["validators"], [
            {"uid": 0, "stake": 5, "owner": True, "weights": [[1, .1], [5, .3]]},
            {"uid": 1, "stake": 2, "weights": []},
        ])
        serialized = json.dumps(result, allow_nan=False)
        self.assertNotIn("private-test", serialized)
        self.assertNotIn("omit-this-axon", serialized)

    def test_explicit_kappa_and_minimum_stake(self):
        self.mg.neurons[0].validator_permit = False
        # Yuma permits the active nonzero owner below the normal threshold.
        result = snapshot_from_metagraph(self.mg, {0: {5: 65535}}, kappa=.7, min_stake=6)
        self.assertEqual(result["kappa"], .7)
        self.assertEqual([r["uid"] for r in result["validators"]], [0])
        self.assertEqual(result["validators"][0]["weights"], [[5, 65535]])

    def test_bad_or_empty_matrix_fails_closed(self):
        for bad in ({}, {0: {3: 4}}, {0: {10: 4}}, {0: {1: -2}}, {0: {1: 65536}},
                    {"0": {}, 0: {5: 2}}, {0: {1: 9, "1": 3}}, {0: [0, 1]},
                    {0: {1: 5}, 9: {1: 1}}):
            with self.subTest(weights=bad), self.assertRaises(ValueError):
                snapshot_from_metagraph(self.mg, bad)

    def test_missing_threshold_or_different_mechanism(self):
        self.mg.raw.clear()
        with self.assertRaisesRegex(ValueError, "kappa"):
            snapshot_from_metagraph(self.mg, self.weights)
        self.mg.mechid = 1
        with self.assertRaisesRegex(ValueError, "mechanism"):
            snapshot_from_metagraph(self.mg, self.weights, kappa=.5)
        self.snapshot["metadata"] = {"mechid": 1}
        with self.assertRaisesRegex(ValueError, "mechanism"):
            candidate(self.snapshot, 0, weights={1: 5})

    def test_parallel_arrays_match_mapping_without_mutation(self):
        before = deepcopy(self.snapshot)
        expected = {"version": 1, "netuid": 19, "block": 110,
                    "rows": [{"uid": 1, "weights": [[2, 32768], [3, 65535]]}]}
        self.assertEqual(candidate(self.snapshot, 1, [2, 3, 4], [.5, 1, 0]), expected)
        self.assertEqual(candidate(self.snapshot, 1, weights={"4": 0, "3": 8, "2": 4}), expected)
        self.assertEqual(self.snapshot, before)

    def test_ties_to_even_and_quantized_minimum(self):
        scores = {1: .5, 2: 1.5, 3: 2.5, 4: 65535}
        result = candidate(self.snapshot, 0, weights=scores)
        self.assertEqual(result["rows"][0]["weights"], [[2, 2], [3, 2], [4, 65535]])
        with self.assertRaisesRegex(ValueError, "after quantization"):
            candidate(self.snapshot, 0, weights=scores, min_allowed_weights=4)

    def test_already_emitted_values_and_explicit_empty_patch(self):
        result = candidate(self.snapshot, 1, [5, 0], [1024, 0], emitted=True)
        self.assertEqual(result["rows"][0]["weights"], [[5, 1024]])
        result = candidate(self.snapshot, 1, [], [], emitted=True)
        self.assertEqual(result["rows"][0]["weights"], [])
        for bad in (0.1, -1, 65536, float("nan"), True):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                candidate(self.snapshot, 1, weights={4: bad}, emitted=True)

    def test_invalid_scoring_output(self):
        for args in ((0, [4], [1, 2]), (2, [4], [1]), (0, [4, 4], [1, 2]),
                     (0, [4.0], [1]), (0, [False], [1]), (0, [12], [1]),
                     (0, [4], {4: 1}), (0, None, {"4": 1, 4: 2})):
            with self.subTest(args=args), self.assertRaises(ValueError):
                candidate(self.snapshot, *args)
        for bad in (0, -1, True, float("inf"), float("nan"), "1"):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                candidate(self.snapshot, 0, [4], [bad])

    def test_cap_never_silently_ignored(self):
        with patch.dict(sys.modules, {"bittensor.intents.weights": None}):
            with self.assertRaisesRegex(ValueError, "SDK v11"):
                candidate(self.snapshot, 0, weights={1: 3, 2: 4}, max_weights_limit=45000)
            result = candidate(self.snapshot, 0, weights={0: 1},
                               max_weights_limit=32000, min_allowed_weights=5)
            self.assertEqual(result["rows"][0]["weights"], [[0, 65535]])
        with self.assertRaisesRegex(ValueError, "twice"):
            candidate(self.snapshot, 0, weights={1: 65535}, max_weights_limit=42, emitted=True)

    def test_sdk_clipping_adapter_receives_fraction_before_quantization(self):
        def fake_clipper(scores, limit):
            self.assertEqual(scores, [3, 4])
            self.assertEqual(limit, 32000 / 65535)
            return [.5, .5]

        module = SimpleNamespace(clip_to_max_weight=fake_clipper)
        with patch.dict(sys.modules, {"bittensor.intents.weights": module}):
            result = candidate(self.snapshot, 0, weights={1: 3, 2: 4}, max_weights_limit=32000)
        self.assertEqual(result["rows"][0]["weights"], [[1, 65535], [2, 65535]])

    def test_scorer_keeps_ties_and_skips_unedited_rows(self):
        self.snapshot["validators"][0]["weights"] = [[4, 7], [3, 7], [1, 1]]
        result = make_patch(self.snapshot, top_k=1)
        self.assertEqual(result["rows"], [{"uid": 0, "weights": [[3, 65535], [4, 65535]]}])
        with self.assertRaisesRegex(ValueError, "matching validator"):
            make_patch(self.snapshot, validator=1)

    def test_local_snapshot_to_patch(self):
        snapshot = json.loads((ROOT / "fixtures/sn64.json").read_text(encoding="utf-8"))
        result = make_patch(snapshot)
        self.assertEqual(result["netuid"], 64)
        self.assertEqual(result["block"], snapshot["block"])
        self.assertTrue(result["rows"])
        for row in result["rows"]:
            self.assertEqual(max(value for _, value in row["weights"]), 65535)


if __name__ == "__main__":
    unittest.main()
