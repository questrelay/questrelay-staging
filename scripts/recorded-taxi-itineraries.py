"""Extract through-tickets from Efficient Games' native Forever taxi menus (CC BY 4.0)."""
import json
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
SOURCE = (
    "https://raw.githubusercontent.com/JIVESCORP/eg-link-output-wowf/"
    "a76050122d3e8cbec7bf0d24653c14d1fcdc0233/data/wowf/1.60.1.71139/flights.json"
)


def main():
    with urlopen(SOURCE, timeout=30) as response:
        records = json.load(response)
    catalog = json.loads((ROOT / "public/data/forever/flight.json").read_bytes())
    edges = {(start, end) for start, end, *_ in catalog["links"]}
    itineraries = []
    for pair, route in records["routes"].items():
        hops = route.get("hops", [])
        if len(hops) < 3:
            continue
        if (pair != f"{hops[0]}>{hops[-1]}" or len(set(hops)) != len(hops)
                or not all(edge in edges for edge in zip(hops, hops[1:]))):
            raise ValueError(f"Recorded route {pair} does not match the flight catalog: {hops}")
        itineraries.append(hops)

    rows = [json.dumps(hops) for hops in sorted(itineraries, key=lambda h: (h[0], h[-1]))]
    output = ROOT / "src/core/recordedTaxiItineraries.json"
    output.write_text("[\n  " + ",\n  ".join(rows) + "\n]\n", encoding="utf-8")
    print(f"Wrote {len(rows)} through-ticket itineraries.")


if __name__ == "__main__":
    main()
