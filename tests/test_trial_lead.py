import unittest
from tools.trial_lead import compare


class LeadStudy(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows = {(r["case"], r["revision"]):r for r in compare()}

    def test_six_cases_per_version(self):
        self.assertEqual(len(self.rows),18)
        for revision, stops, mismatches in [("before",0,4),("partial",4,0),("fixed",0,0)]:
            rows=[r for (_,v),r in self.rows.items() if v==revision]
            self.assertEqual(len(rows),6)
            self.assertEqual(sum(r["upstream"]=="STOP" for r in rows),stops)
            self.assertEqual(sum(r["code"]=="MISMATCH" for r in rows),mismatches)
            self.assertEqual(sum(r["verdict"]=="BLOCK" for r in rows),stops+mismatches)

    def test_ambiguous_and_dropped_values(self):
        self.assertEqual(self.rows["tiny-last","before"]["code"],"MATCH")
        self.assertEqual(self.rows["tiny-inside","before"]["code"],"MISMATCH")
        self.assertIsNone(self.rows["both","partial"]["differentUids"])
        self.assertEqual(len(self.rows["both","before"]["moves"]),3)
        self.assertEqual(self.rows["227","before"]["moves"],[])
