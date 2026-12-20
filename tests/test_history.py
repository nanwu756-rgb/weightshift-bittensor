import unittest
import json
from types import SimpleNamespace
from tools.history import ROOT,FILES,patch,stable_roster


class HistoricalComparison(unittest.TestCase):
    def setUp(self):
        self.a,self.b = [json.loads((ROOT/"fixtures"/file).read_text("utf-8")) for file in FILES]

    def test_keep_only_changed_observed_rows(self):
        result = patch(self.a,self.b)
        self.assertEqual([r["uid"] for r in result["rows"]],[3,41,72,104,189,211])
        self.assertEqual(result["history"],{"weightsFrom":9749216,"stakeFrom":9748855})
        self.assertEqual(patch(self.a,self.b,only=3)["rows"],result["rows"][:1])
        self.assertEqual(patch(self.a,self.b,without=3)["rows"],result["rows"][1:])
        with self.assertRaises(ValueError):
            patch(self.a,self.b,only=91)

    def test_refuse_misaligned_data(self):
        for key,wrong in [("previousStep",123),("previousIncentives",[]),("kind","observation")]:
            with self.subTest(key=key):
                bad = {**self.b,"metadata":{**self.b["metadata"],key:wrong}}
                with self.assertRaises(ValueError):
                    patch(self.a,bad)
        with self.assertRaises(ValueError):
            patch(self.a,{**self.b,"validators":self.b["validators"][1:]})

    def test_changed_registration_including_reused_hotkey(self):
        def graph(key="A",height=4):
            n = SimpleNamespace(uid=1,hotkey=key,block_at_registration=height)
            return SimpleNamespace(netuid=51,mechid=0,neurons=[n],num_uids=1)
        self.assertEqual(stable_roster(graph(),graph()),1)
        for changed in (graph(key="B"),graph(height=5),graph(key="")):
            with self.assertRaises(ValueError):
                stable_roster(graph(),changed)

    def test_refuse_wrong_consensus_weight_boundary_and_modified_matrix(self):
        for extra in ({"epochConsensus":"Null"},{"weightsBlock":9749215},
                      {"commitReveal":False,"weightsBlock":9749215}):
            with self.assertRaises(ValueError):
                patch(self.a,{**self.b,"metadata":{**self.b["metadata"],**extra}})
        self.b["validators"][0]["weights"][0][1]*=0.9
        with self.assertRaisesRegex(ValueError,"digest"):
            patch(self.a,self.b)
