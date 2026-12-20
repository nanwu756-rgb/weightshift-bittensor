"""The standard suite checks the policy independently. SDK tests need requirements-live."""
import asyncio
from importlib.metadata import PackageNotFoundError, version
import socket
import unittest
from unittest.mock import patch

from examples import capture_v11 as demo

try:
    INSTALLED = version("bittensor") == "11.3.15"
except PackageNotFoundError:
    INSTALLED = False


class IndependentPolicyTests(unittest.TestCase):
    def test_exact_single_clip_oracle(self):
        expected = demo.reference(demo.INPUT, demo.CAP)
        self.assertEqual(expected, {"uids": [5, 42, 61, 89],
                                    "weights": [65535, 61439, 24576, 12288]})
        self.assertEqual(demo.reference(demo.INPUT[::-1], demo.CAP), expected)
        self.assertLessEqual(max(expected["weights"]) * 65535,
                             sum(expected["weights"]) * demo.CAP)

    def test_policy_refuses_unsupported_cases(self):
        for values in ([(1, 1), (2, 1), (3, 1)], [(1, 40), (2, 40), (3, 1)],
                       [(1, 1), (2, -1)], [(1, 1), (1, 2)]):
            with self.assertRaises(ValueError):
                demo.reference(values, demo.CAP)

    def test_original_score_order_and_gateway_reordering_are_distinct(self):
        # Arithmetic here remains testable even with no SDK installed.
        encoded = {"uids": [42, 5, 89, 61], "weights": [7, 3, 9, 1]}
        with patch.object(demo.outputs, "sdk_expected", return_value=encoded):
            bad = demo.gateway(demo.INPUT, broken=True)
            fixed = demo.gateway(demo.INPUT, broken=False)
        self.assertEqual(bad["uids"], fixed["uids"])
        self.assertEqual(sorted(bad["weights"]), sorted(fixed["weights"]))
        self.assertNotEqual(bad["weights"], fixed["weights"])
        self.assertEqual(fixed["weights"], [3, 7, 1, 9])


@unittest.skipUnless(INSTALLED, "install Bittensor 11.3.15 to exercise the SDK")
class CapturedIntentTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        # The event loop has already set up its local wake-up socket.
        for target, method in ((socket, "getaddrinfo"), (socket, "create_connection"),
                               (socket.socket, "connect"), (socket.socket, "connect_ex")):
            guard = patch.object(target, method, side_effect=AssertionError("Network access"))
            guard.start()
            self.addCleanup(guard.stop)
        import bittensor as bt
        self.bt = bt
        client = patch.object(bt, "Subtensor", side_effect=AssertionError("Unexpected node client"))
        client.start()
        self.addCleanup(client.stop)

    async def test_sdk_compose_clips_and_removes_tiny_positive_score(self):
        sdk = await demo.capture(demo.INPUT, demo.OfflineState(demo.CAP))
        self.assertEqual(sdk, {"uids": [42, 5, 89, 61],
                               "weights": [61439, 65535, 12288, 24576]})
        unclipped = await demo.capture(demo.INPUT, demo.OfflineState(65535))
        self.assertEqual(sdk["uids"], unclipped["uids"])
        self.assertNotEqual(sdk["weights"], unclipped["weights"])

    async def test_too_few_surviving_targets_never_reach_compose(self):
        state = demo.OfflineState(65535)
        with self.assertRaises(self.bt.ChainError) as ctx:
            await demo.capture([(5, 1), (19, 1e-6)], state)
        self.assertEqual(ctx.exception.code, self.bt.ErrorCode.INVALID_ARGUMENT)
        self.assertIsNone(state.captured)

    async def test_actual_gate_catches_only_the_gateway(self):
        packets, _ = await demo.exercise()
        wrong = await asyncio.to_thread(demo.outputs.check, packets["bad"])
        fixed = await asyncio.to_thread(demo.outputs.check, packets["fixed"])
        self.assertEqual(wrong["status"], "BLOCK")
        self.assertEqual(wrong["first"], "gateway")
        self.assertEqual(wrong["code"], "MISMATCH")
        self.assertEqual(wrong["stages"][1]["status"], "PASS")
        self.assertEqual(fixed["status"], "PASS")

    async def test_an_sdk_error_cannot_rewrite_the_reference(self):
        # Fault injection only. The SDK's own build method still runs.
        from bittensor.intents import weights
        with patch.object(weights, "normalize", return_value=([5, 42], [3, 2])):
            actual = await demo.capture(demo.INPUT, demo.OfflineState(demo.CAP))
            reference = demo.reference(demo.INPUT, demo.CAP)
        self.assertEqual(actual["weights"], [3, 2])
        self.assertEqual(len(reference["weights"]), 4)
        self.assertNotEqual(actual, reference)


if __name__ == "__main__":
    unittest.main()
