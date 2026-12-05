import importlib.util
from pathlib import Path
import unittest


source = Path(__file__).resolve().parents[1] / "scripts/recorded-taxi-times.py"
spec = importlib.util.spec_from_file_location("recorded_taxi_times", source)
timings = importlib.util.module_from_spec(spec)
spec.loader.exec_module(timings)


class RecordedTimesTests(unittest.TestCase):
    def test_matches_ordered_normal_speed_receipts_and_rejects_disagreement(self):
        def recording(build, routes):
            return build, {"meta": {"clientBuild": build, "product": "wowf", "dataset": "flights"}, "routes": routes}

        builds = [recording("a", {
            "1>2": {"hops": [1, 2], "seconds": {"74": 2}},
            "2>1": {"hops": [2, 1], "seconds": {"101": 1}},
            "1>3": {"hops": [1, 2, 3], "seconds": {"180": 1}},
            "2>3": {"hops": [2, 3], "seconds": {"60": 2, "180": 1}},
            "1>2|frequentFlier:1": {"hops": [1, 2], "seconds": {"62": 9}},
        }), recording("b", {
            "1>3": {"hops": [1, 4, 3], "seconds": {"176": 2}},
            "1>2": {"hops": [1, 2], "seconds": {"75": 2}},
            "2>1": {"seconds": {"101": 1}},
        })]
        itineraries = {(1, 2), (2, 1), (1, 2, 3), (2, 3)}
        self.assertEqual(timings.ticket_times(builds, itineraries), {"1/2": 74})
