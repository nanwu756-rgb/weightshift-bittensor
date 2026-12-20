import unittest
from tools.outputs import check, packet, row

class OutputChecks(unittest.TestCase):
    def test_api(self):
        expected = row([0,1], [7,9])
        for actual, wanted in ((row([1,0],[9,7]), "PASS"),
                               (row([0,1],[9,7]), "BLOCK"),
                               (row([1,0],[9]), "BLOCK"),
                               (None,"UNKNOWN")):
            result = check(packet({"network":"local","netuid":1,"mechid":0},
                                  expected, require=["gateway"], observed={"gateway":actual}))
            self.assertEqual(result["status"], wanted)

    def test_id_and_range(self):
        for x in (-1, 65536, False, None, 0.5):
            with self.assertRaises((TypeError,ValueError)):
                row([x],[1])
