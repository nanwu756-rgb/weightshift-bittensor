"""Offline tests of the adjacent-block adapter using the SDK v11 field layout."""

from copy import deepcopy
import json
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from tools.settlement import settled_snapshot


def graph(block):
    nodes = [
        SimpleNamespace(
            uid=i, hotkey=f"omit-hotkey-{i}", axon="omit-axon", active=True,
            validator_permit=i in (1, 2), total_stake=SimpleNamespace(amount=(2, 8, 1, 0)[i]),
            last_update=88, block_at_registration=10, incentive=0.0,
        ) for i in range(4)
    ]
    return SimpleNamespace(
        block=block, last_step=block if block == 100 else 70,
        blocks_since_last_step=0 if block == 100 else 29,
        netuid=64, mechid=0, name="Unit test", owner_hotkey="omit-hotkey-0",
        neurons=nodes, num_uids=len(nodes),
        raw={"kappa": 32767, "commit_reveal_weights_enabled": False},
    )


class SettlementTests(unittest.TestCase):
    def setUp(self):
        self.before, self.after = graph(99), graph(100)
        self.before.neurons[1].active = False
        self.after.neurons[1].validator_permit = False
        self.after.neurons[1].total_stake.amount = 22
        self.after.neurons[1].last_update = 100
        self.after.neurons[0].incentive = 0.75
        self.after.neurons[3].incentive = 0.24999
        self.prior = {0: {0: 0.5, 3: 0.5}, 1: {0: 0.8, 3: 0.2}, 2: {}}
        self.settled = {0: {0: 0.5, 3: 0.5}, 1: {3: 1.0}}

    def pair(self):
        return settled_snapshot(self.before, self.after, self.prior, self.settled)

    def test_previous_incentives_are_aligned_by_uid_and_independent_from_outcomes(self):
        self.before.neurons[1].incentive = 0.2
        self.before.neurons[3].incentive = 0.8
        self.before.neurons.reverse()
        self.assertEqual(self.pair()["metadata"]["previousIncentives"], [0, 0.2, 0, 0.8])
        self.before.neurons[0].incentive = -0.1
        with self.assertRaises(ValueError):
            self.pair()

    def test_non_cr_uses_prior_stake_permit_and_weights_with_settled_activity(self):
        result = self.pair()
        self.assertEqual(result["block"], 100)
        self.assertEqual(result["kappa"], 32767 / 65535)
        self.assertEqual(result["validators"], [
            {"uid": 0, "stake": 2, "owner": True, "weights": [[0, 0.5], [3, 0.5]]},
            {"uid": 1, "stake": 8, "weights": [[0, 0.8], [3, 0.2]]},
            {"uid": 2, "stake": 1, "weights": []},
        ])
        self.assertEqual([m["incentive"] for m in result["miners"]], [0.75, 0, 0, 0.24999])
        meta = result["metadata"]
        self.assertEqual(meta["weightsBlock"], 99)
        self.assertEqual(meta["emptyRows"], 1)
        self.assertAlmostEqual(meta["observedIncentiveSum"], 0.99999)
        for key in ("changedWeightRows", "changedActive", "changedPermits",
                    "changedStakes", "changedLastUpdates"):
            self.assertEqual(meta[key], 1, key)

    def test_cr_uses_revealed_row_but_keeps_pre_epoch_last_update(self):
        for mg in (self.before, self.after):
            mg.raw["commit_reveal_weights_enabled"] = True
            mg.neurons[3].block_at_registration = 88
        result = self.pair()
        self.assertEqual(result["validators"][1]["weights"], [])
        meta = result["metadata"]
        self.assertEqual(meta["weightsBlock"], 100)
        self.assertEqual(meta["removedOutdatedEdges"], 2)
        self.assertTrue(any("commit masks" in w for w in meta["warnings"]))
        for mg in (self.before, self.after):
            mg.neurons[3].block_at_registration = 87
        self.assertEqual(self.pair()["validators"][1]["weights"], [[3, 1.0]])

    def test_late_permit_does_not_add_voter_and_inactive_settled_uid_is_excluded(self):
        self.before.neurons[2].validator_permit = False
        self.after.neurons[1].active = False
        self.assertEqual([v["uid"] for v in self.pair()["validators"]], [0])

    def test_optional_threshold_uses_rao_and_owner_exception(self):
        self.before.raw.update(stake_threshold=8_000_000_000, epoch_consensus="Yuma")
        self.assertEqual([v["uid"] for v in self.pair()["validators"]], [0, 1])
        self.before.raw["stake_threshold"] += 1
        self.assertEqual([v["uid"] for v in self.pair()["validators"]], [0])
        self.before.raw["epoch_consensus"] = "Null"
        with self.assertRaisesRegex(ValueError, "Yuma"):
            self.pair()

    def test_before_configuration_wins_and_changes_are_disclosed(self):
        self.after.raw.update(kappa=42000, commit_reveal_weights_enabled=True)
        result = self.pair()
        self.assertEqual(result["kappa"], 32767 / 65535)
        self.assertEqual(result["metadata"]["weightsBlock"], 99)
        self.assertTrue(any("configuration changed" in w for w in result["metadata"]["warnings"]))

    def test_bad_block_pair_or_mechanism_is_rejected(self):
        for key, value in (("block", 101), ("last_step", 99), ("blocks_since_last_step", 1),
                           ("netuid", 1), ("mechid", 1), ("num_uids", 5), ("owner_hotkey", "other")):
            with self.subTest(key=key), self.assertRaises(ValueError):
                after = deepcopy(self.after)
                setattr(after, key, value)
                settled_snapshot(self.before, after, self.prior, self.settled)

    def test_identity_reuse_or_incomplete_data_is_rejected(self):
        for key, value in (("hotkey", "replacement"), ("block_at_registration", 99),
                           ("uid", 0), ("last_update", 101)):
            with self.subTest(key=key), self.assertRaises(ValueError):
                after = deepcopy(self.after)
                setattr(after.neurons[2], key, value)
                settled_snapshot(self.before, after, self.prior, self.settled)
        self.after.raw["incentives"] = [0]
        with self.assertRaisesRegex(ValueError, "truncated"):
            self.pair()

    def test_missing_or_invalid_hyperparameters(self):
        for key, value in (("kappa", 0), ("kappa", 65536), ("kappa", 0.5),
                           ("commit_reveal_weights_enabled", None), ("stake_threshold", -1)):
            with self.subTest(key=key), self.assertRaises(ValueError):
                before = deepcopy(self.before)
                before.raw[key] = value
                settled_snapshot(before, self.after, self.prior, self.settled)

    def test_reject_malformed_matrix_even_when_not_selected(self):
        for bad in ({7: {}}, {0: {7: 1}}, {0: {3: 0.5}}, {0: {3: float("nan")}},
                    {0: {3: -1}}, {0: {3: 1, "3": 0}}, {1: {3: 65535}}):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                settled_snapshot(self.before, self.after, self.prior, bad)

    def test_json_compatible_output_excludes_addresses_and_preserves_inputs(self):
        self.after.neurons.reverse()
        self.prior = json.loads(json.dumps(self.prior))
        inputs = (self.before, self.after, self.prior, self.settled)
        saved = deepcopy(inputs)
        result = self.pair()
        self.assertEqual(saved, inputs)
        self.assertNotIn("omit-", json.dumps(result, allow_nan=False))
        self.assertEqual([m["uid"] for m in result["miners"]], [0, 1, 2, 3])


if __name__ == "__main__":
    unittest.main()
