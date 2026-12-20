"""Run the pinned assertions offline, with SDK integration when installed."""
from importlib.metadata import PackageNotFoundError, version
import json
import socket
import unittest
from unittest.mock import patch

from tools import trial_ledger as trial


try:
    HAVE_SDK = version("bittensor") == "11.3.15"
except PackageNotFoundError:
    HAVE_SDK = False


class LedgerlineTrialTests(unittest.TestCase):
    def test_exact_reviewed_excerpts(self):
        trial.h.check_local_code()
        fragments = list(trial.fragments())
        trial.check_code(fragments)
        fragments[-1] = fragments[-1].replace("==", "!=")
        with self.assertRaisesRegex(ValueError, "excerpt digest"):
            trial.check_code(fragments)
        trial.test_quantize_max_is_u16_max_and_order_kept()
        trial.test_quantize_drops_zeros()
        trial.test_quantize_all_zero()

    def test_real_order_and_log_contracts_differ(self):
        pairs = [(2, 0.5), (5, 0.2), (9, 0.3)]
        expected = trial.h.outputs.row(*trial.quantize_u16(*zip(*pairs)))
        cases = {name: trial.compare(pairs, expected, actual)
                 for name, actual, _, _ in trial.h.variants(expected)}
        self.assertTrue(cases["unchanged"]["ordered"])
        for name in ("reordered", "trailing", "duplicate"):
            self.assertFalse(cases[name]["ordered"])
            self.assertTrue(cases[name]["u16"])
            self.assertTrue(cases[name]["weights_status"])
        self.assertFalse(cases["swapped"]["u16"])
        self.assertIsNone(cases["absent"]["ordered"])

    def test_hyperparameter_and_status_limits(self):
        with self.assertRaisesRegex(ValueError, "uncapped"):
            trial.chain_u16([1, 2], [4, 1], 32768)
        row = trial.h.outputs.row([1], [65535])
        checks = trial.compare([(1, 1.0)], row, row, wrong_status=True)
        self.assertTrue(checks["u16"])
        self.assertFalse(checks["weights_status"])
        self.assertIn("logged skip:below_min_allowed_weights", checks["details"]["weights_status"])

    @unittest.skipUnless(HAVE_SDK, "install requirements-live.txt for the SDK comparison")
    def test_same_six_pairs_against_installed_sdk_and_node_verifier(self):
        record = json.loads(trial.h.RECORD.read_text(encoding="utf8"))["publishedRound"]
        with patch.object(socket, "getaddrinfo", side_effect=AssertionError("DNS")), \
                patch.object(socket.socket, "connect", side_effect=AssertionError("Network")):
            cases = trial.trial(record)
        self.assertEqual(cases["reordered"]["gate"]["status"], "PASS")
        self.assertEqual(cases["statusOnly"]["gate"]["status"], "PASS")
        self.assertEqual(cases["absent"]["gate"]["status"], "UNKNOWN")
        self.assertEqual(cases["trailing"]["gate"]["code"], "LENGTH")
        self.assertEqual(cases["duplicate"]["gate"]["uid"], 8)
        swapped = cases["swapped"]["gate"]
        self.assertEqual([d["uid"] for d in swapped["diffs"]], [8, 12])
        self.assertTrue(swapped["assignment"]["ambiguous"])
        self.assertEqual(swapped["assignment"]["moves"],
                         [{"value": 65535, "expectedUid": 12, "observedUid": 8}])
