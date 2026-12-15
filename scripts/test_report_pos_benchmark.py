import json
import unittest

from report_pos_benchmark import MARKER, report

class PosBenchmarkReportTest(unittest.TestCase):
    def fixture(self):
        return {
            "products": 1754, "addedSyntheticImages": 255,
            "samplesPerRoute": 3, "warmupPerRoute": 1,
            "fullMs": [12, 10, 11], "deltaMs": [3, 5, 4],
            "fullMedianMs": 11, "deltaMedianMs": 4,
            "fullPayloadBytes": 10000, "deltaPayloadBytes": 500
        }

    def line(self, data):
        return "NOTICE: " + MARKER + json.dumps(data)

    def test_summary(self):
        result = report(self.line(self.fixture()))
        self.assertIn("63.64%", result)
        self.assertIn("95.00%", result)
        self.assertIn("Excludes HTTP", result)

    def test_missing_and_duplicate(self):
        line = self.line(self.fixture())
        for data in ("", line + "\n" + line):
            with self.assertRaises(ValueError):
                report(data)

    def test_bad_evidence(self):
        for key, value in (("products", 1), ("fullMs", [1, 2]),
                           ("deltaMs", [1, 2, 0]), ("deltaMedianMs", 2),
                           ("fullPayloadBytes", 0), ("deltaMs", [1, float("nan"), 2])):
            data = self.fixture()
            data[key] = value
            with self.subTest(key=key, value=value), self.assertRaises(ValueError):
                report(self.line(data))

if __name__ == "__main__":
    unittest.main()
