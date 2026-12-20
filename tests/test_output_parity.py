"""Compare the Python bridge with the real v2 CLI, including parser limits."""
from decimal import Decimal
from fractions import Fraction
from importlib.metadata import PackageNotFoundError, version
import json
from pathlib import Path
import subprocess
from tempfile import gettempdir
import unittest
from uuid import uuid4

from tools import outputs


LIMIT = 2 * 1024 * 1024


def fixture(name, group="gate"):
    return json.loads((outputs.ROOT / "fixtures" / group / f"{name}.json").read_text("utf8"))


class OutputParityTests(unittest.TestCase):
    def save(self, document):
        path = Path(gettempdir()) / f"weightshift-{uuid4().hex}.json"
        outputs.write(document, path)
        self.addCleanup(path.unlink)
        return path

    def assert_parity(self, packet, lock, code, *, observation=None):
        paths = [self.save(packet)]
        args = ["node", "gate.mjs", str(paths[0]), "--format", "json"]
        for option, doc in (("--lock", lock), ("--observation", observation)):
            if doc is not None:
                paths.append(self.save(doc))
                args.extend([option, str(paths[-1])])
        cli = subprocess.run(args, cwd=outputs.ROOT, encoding="utf8",
                             capture_output=True, timeout=25)
        result = json.loads(cli.stdout)
        self.assertEqual(cli.returncode, result["exitCode"])
        self.assertEqual(result["code"], code)
        self.assertEqual(outputs.check(packet, lock=lock, observation=observation), result)
        return result, [path.stat().st_size for path in paths]

    def test_mismatched_lock_and_structural_errors_keep_their_codes(self):
        packet = fixture("leadpoet-fixed")
        self.assert_parity(packet, fixture("gm-lock"), "LOCK_CONTEXT")
        lock = fixture("leadpoet-lock")
        packet["expected"]["weights"][0] -= 1
        self.assert_parity(packet, lock, "LOCK_EXPECTED")
        packet["expected"]["weights"][0] = 1.5
        self.assert_parity(packet, lock, "NON_INTEGER")
        packet["expected"]["weights"][0] = 65536
        self.assert_parity(packet, lock, "U16_RANGE")

    def test_two_valid_documents_can_exceed_the_limit_together(self):
        row = outputs.row(range(48000), [65535] * 48000)
        packet = outputs.packet({"network": "local", "netuid": 71, "mechid": 0}, row,
                                require=["gateway", "sdk"], observed={"gateway": row, "sdk": row})
        lock = {k: packet[k] for k in ("expected", "policy", "context")}
        _, sizes = self.assert_parity(packet, lock, "MATCH")
        self.assertLess(max(sizes), LIMIT)
        self.assertGreater(sum(sizes), LIMIT)

    def test_each_document_gets_exactly_two_mib_in_utf8(self):
        # Unknown fields should reach schema validation at the limit. A byte
        # more must fail earlier, even on platforms that use CRLF for stdin.
        for index, expected in enumerate(("PACKET", "LOCK", "OBSERVATION_SCHEMA")):
            docs = [fixture("finney-baseline"), fixture("sn93-update-lock"),
                    fixture("sn93-m1", "observations")]
            doc = docs[index]
            doc["extra"] = "界\n"
            used = len(json.dumps(doc, separators=(",", ":"), ensure_ascii=False).encode("utf8"))
            doc["extra"] += "x" * (LIMIT - used)
            _, sizes = self.assert_parity(*docs[:2], expected, observation=docs[2])
            self.assertEqual(sizes[index], LIMIT)
            doc["extra"] += "x"
            _, sizes = self.assert_parity(*docs[:2], "SIZE", observation=docs[2])
            self.assertEqual(sizes[index], LIMIT + 1)

    def test_sn93_visible_row_and_strict_update_are_separate(self):
        packet = fixture("finney-baseline")
        raw = fixture("sn93-m1", "observations")
        lock = fixture("sn93-update-lock")
        default, _ = self.assert_parity(packet, None, "MATCH", observation=raw)
        self.assertEqual(default["status"], "PASS")
        self.assertEqual(default["update"]["source"], "observation")
        self.assertEqual(default["update"]["status"], "NOT_REQUIRED")
        strict, _ = self.assert_parity(packet, lock, "PENDING_COMMITS", observation=raw)
        self.assertEqual((strict["status"], strict["exitCode"]), ("UNKNOWN", 3))
        self.assertEqual(strict["stages"], default["stages"])
        self.assertEqual(strict["update"]["pendingCommitBlocks"], raw["pendingCommitBlocks"])
        self.assertEqual(strict["update"]["since"], 9757051)
        self.assertEqual(packet["observed"], {})

    def test_rejects_other_mechanism_height_and_overwrite(self):
        packet = fixture("finney-baseline")
        lock = fixture("sn93-update-lock")
        for name in ("sn93-m0", "sn93-m1-before"):
            raw = fixture(name, "observations")
            self.assert_parity(packet, lock, "OBSERVATION_SCOPE", observation=raw)
        raw = fixture("sn93-m1", "observations")
        packet["observed"]["chain"] = raw["row"]
        row_only, _ = self.assert_parity(packet, lock, "NO_OBSERVATION")
        self.assertEqual(row_only["status"], "UNKNOWN")
        self.assertEqual(row_only["update"]["source"], "row")
        self.assert_parity(packet, lock, "CHAIN_ALREADY_SET", observation=raw)


class SdkInputTests(unittest.TestCase):
    def test_boolean_and_text_scores_do_not_become_votes(self):
        for bad in (True, False, "1", "0.5", b"1", bytearray(b"1")):
            with self.subTest(bad=bad), self.assertRaises(TypeError):
                outputs.sdk_expected([5, 19], [bad, 1], max_weight_limit=65535)
        with self.assertRaises(TypeError):
            outputs.sdk_expected([5, 19], b"12", max_weight_limit=65535)

    def test_nonfinite_negative_and_empty_mass(self):
        for bad in (float("nan"), float("inf"), -1, 0):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                outputs.sdk_expected([5, 19], [bad, 0], max_weight_limit=65535)

    def test_installed_sdk_still_accepts_numeric_scalars(self):
        try:
            if version("bittensor") != "11.3.15":
                self.skipTest("install requirements-live.txt")
        except PackageNotFoundError:
            self.skipTest("install requirements-live.txt")
        scores = (v for v in [1, 0.5, Decimal("0.25"), Fraction(1, 8)])
        self.assertEqual(outputs.sdk_expected([5, 19, 42, 89], scores, max_weight_limit=65535),
                         outputs.row([5, 19, 42, 89], [65535, 32768, 16384, 8192]))
