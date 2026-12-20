"""Offline SN51 tests use checked-in public chain observations and constructed scores."""
import json
import subprocess
import unittest
from pathlib import Path

from tools import lium
from tools.bridge import candidate

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "fixtures"


def read(name):
    return json.loads((DATA / name).read_text("utf-8"))


def replay(block, patch=None):
    path = DATA / f"finney-51-{block}.json"
    if patch is None:
        args = ["node", "cli.mjs", "check", str(path), "--format", "json", "--scenario", "control"]
        return json.loads(subprocess.check_output(args, cwd=ROOT, encoding="utf-8", timeout=30))
    script = """
    import {readFileSync} from 'node:fs'
    import {replay,evidence} from './src/check.mjs'
    const s = JSON.parse(readFileSync(process.argv[1], 'utf8'))
    const patch = JSON.parse(readFileSync(0, 'utf8'))
    console.log(JSON.stringify(evidence(replay(s,patch,{}),s)))
    """
    args = ["node", "--input-type=module", "-e", script, str(path)]
    return json.loads(subprocess.check_output(args, cwd=ROOT, input=json.dumps(patch),
                                             encoding="utf-8", timeout=30))


class LiumTests(unittest.TestCase):
    def setUp(self):
        self.s = read("finney-51-9756416.json")
        self.report = dict(netuid=51, current_block=self.s["block"], version_key=1,
                           uids=[47, 5], weights=[65534, 1])

    def test_floor_retains_positive_value_below_standard_rounding_threshold(self):
        scores = {47: 1.0, 5: 1e-6, 6: 0.0}
        direct = candidate(self.s, 3, weights=scores)
        patch = lium.floor_patch(self.s, 3, scores, set(), {47})
        self.assertEqual(direct["rows"][0]["weights"], [[47, 65535]])
        self.assertEqual(patch["rows"][0]["weights"], [[47, 65535], [5, 1]])

    def test_pre_submission_report_requires_sdk_normalization(self):
        self.report.update(validator_key="must not leak", other_metadata="private")
        report_patch = lium.report_patch(self.s, 3, self.report)
        self.assertEqual(report_patch, {"version": 1, "netuid": 51, "block": 9756416,
            "rows": [{"uid": 3, "weights": [[47, 65535], [5, 1]]}]})
        self.assertEqual(self.report["weights"], [65534, 1])
        self.assertEqual(report_patch, lium.floor_patch(self.s, 3, {47: 1}, {5}, {47}))

    def test_refuses_stale_or_malformed_reports(self):
        for bad in [dict(current_block=9756415), dict(netuid=64), dict(version_key=True),
                    dict(uids=[47, 47]), dict(uids=[47, 65535]), dict(uids=[47]),
                    dict(weights=[2.0, 1]), dict(weights=[1, 0]), dict(weights=[65536, 1])]:
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                lium.report_patch(self.s, 3, {**self.report, **bad})
        with self.assertRaises(ValueError):
            lium.report_patch(self.s, 0, self.report)

    def test_no_silent_partial_floor_when_donor_has_only_one_unit(self):
        for scores, eligible in [({47: 1e-6, 5: 1}, {6}), ({5: 1}, {7}), ({5: 1}, {65535}),
                                 ({5: 0}, {7}), ({47: 1.0, 5: float("nan")}, {7})]:
            with self.subTest(scores=scores), self.assertRaises(ValueError):
                lium.floor_patch(self.s, 3, scores, eligible, {47})

    def test_one_extra_floor_vote_reaches_consensus_below_one_u16_unit(self):
        patch = lium.example()
        old = next(v for v in self.s["validators"] if v["uid"] == 3)
        baseline = candidate(self.s, 3, weights=dict(old["weights"]))
        self.assertEqual(len(baseline["rows"][0]["weights"]), 91)
        self.assertEqual(dict(patch["rows"][0]["weights"]),
                         {**dict(baseline["rows"][0]["weights"]), 5: 1})
        result = replay(9756416, patch)
        self.assertEqual(result["status"], "PASS")
        self.assertAlmostEqual(result["peak"], 0.0008388200397041624, places=10)
        five = next(m for m in result["atFinal"] if m["uid"] == 5)
        self.assertGreater(five["supportAfter"], self.s["kappa"])
        self.assertGreater(five["after"], 0)
        self.assertLess(five["after"] * 65535, 1)

    def test_observed_emission_vs_continuous_incentive_and_recorded_u16(self):
        observations = read("lium-emissions.json")["observations"]
        self.assertEqual(tuple(x["block"] for x in observations), lium.HEIGHTS)
        positive = unanimous = voted_zero = 0
        for saved in observations:
            block = saved["block"]
            s = read(f"finney-51-{block}.json")
            voted = {uid for row in s["validators"] for uid, _ in row["weights"]}
            zero = {m["uid"] for m in s["miners"] if m["incentive"] == 0}
            recorded = dict(saved["zeroIncentiveWithVotes"])
            self.assertEqual(voted & zero, set(recorded))
            voted_zero += len(recorded)
            result = replay(block)
            tiny = [m for m in result["atFinal"] if m["uid"] in zero and m["after"] > 0]
            self.assertEqual({m["uid"] for m in tiny}, {u for u, e in recorded.items() if e > 0})
            self.assertTrue(all(m["after"] * 65535 < 1 for m in tiny))
            positive += len(tiny)
            unanimous += sum(m["supportAfter"] == 1 for m in tiny)
        self.assertEqual((voted_zero, positive, unanimous), (97, 94, 91))
        last = observations[-1]
        self.assertEqual(last["rawWeightForUid2"], {str(v["uid"]): 1 for v in self.s["validators"]})
        self.assertEqual(dict(last["zeroIncentiveWithVotes"])[2], 0.002046543)


if __name__ == "__main__":
    unittest.main()
