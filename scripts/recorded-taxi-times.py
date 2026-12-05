"""Extract normal-speed ticket times from Efficient Games' Forever flight recordings (CC BY 4.0)."""
import argparse
from collections import Counter, defaultdict
import json
from pathlib import Path
from statistics import median_low
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
REVISION = "a76050122d3e8cbec7bf0d24653c14d1fcdc0233"
SOURCE = f"https://raw.githubusercontent.com/JIVESCORP/eg-link-output-wowf/{REVISION}/"
BUILDS = (70790, 70840, 70862, 70888, 70938, 70959, 71037, 71091, 71139)


def ticket_times(recordings, itineraries):
    observations = defaultdict(Counter)
    for build, data in recordings:
        meta = data["meta"]
        if (meta["clientBuild"], meta["product"], meta["dataset"]) != (build, "wowf", "flights"):
            raise ValueError(f"Unexpected recording metadata for {build}")
        for key, route in data["routes"].items():
            stops = tuple(route.get("hops", ()))
            # Bare keys are normal-speed rides. A rank suffix is a different
            # population. Some older records lack hops even where times exist.
            if stops not in itineraries or key != f"{stops[0]}>{stops[-1]}":
                continue
            for duration, count in route.get("seconds", {}).items():
                if not duration.isdecimal() or int(duration) <= 0 or type(count) is not int or count <= 0:
                    raise ValueError(f"Invalid duration histogram for {build} {key}")
                observations[stops][int(duration)] += count

    # Whole-second takeoff and landing observations can straddle a rounding
    # boundary. Leave conflicting recordings and single rides at path estimates.
    return {"/".join(map(str, hops)): median_low(counts.elements())
            for hops, counts in sorted(observations.items())
            if counts.total() >= 2 and max(counts) - min(counts) <= 2}


def read_recordings(source_dir):
    for number in BUILDS:
        build = f"1.60.1.{number}"
        path = f"data/wowf/{build}/flights.json"
        with (source_dir.joinpath(path).open("rb") if source_dir else urlopen(SOURCE + path, timeout=30)) as stream:
            yield build, json.load(stream)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, help=f"Optional EG Link checkout at {REVISION}")
    args = parser.parse_args()
    data = ROOT / "src/core"
    catalog = json.loads((ROOT / "public/data/forever/flight.json").read_bytes())
    itineraries = {tuple(row[:2]) for row in catalog["links"] if len(row) < 5 and row[0] != row[1]}
    itineraries.update(map(tuple, json.loads((data / "recordedTaxiItineraries.json").read_bytes())))
    times = ticket_times(read_recordings(args.source), itineraries)
    (data / "recordedTaxiTimes.json").write_text(json.dumps(times, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {len(times)} ticket times ({sum(key.count('/') == 1 for key in times)} direct).")


if __name__ == "__main__":
    main()
