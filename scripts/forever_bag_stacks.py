"""Extract verified ordinary-bag stack limits from Forever build 71139 ItemSparse.
Run with a folder containing ItemSparse.csv and ItemSparse-hotfixes.csv, and the
shipped dataset directory, to refresh the grouped snapshot.
Items that can enter a specialty bag or have no readable client record are omitted.
"""
import json
import sys
from pathlib import Path

from forever_client_tables import table

SNAPSHOT = Path(__file__).with_name("bag-stacks-71139.json")


def extract(source, catalog):
    def asset(name):
        return json.loads((Path(catalog) / name).read_text(encoding="utf-8"))
    eligible = set(map(int, asset("items.json")))
    eligible.update(q["itemOnAccept"] for q in asset("quests.json") if q.get("itemOnAccept"))
    groups = {}
    for item, row in table(Path(source), "ItemSparse").items():
        if item not in eligible or row["BagFamily"] != "0":
            continue
        size = int(row["Stackable"])
        if size > 0:
            groups.setdefault(size, []).append(item)
    SNAPSHOT.write_text("{\n" + ",\n".join(f'"{size}":' + json.dumps(sorted(ids), separators=(",", ":"))
        for size, ids in sorted(groups.items())) + "\n}\n", encoding="utf-8")


if __name__ == "__main__":
    extract(*sys.argv[1:])
else:
    GENERAL_STACKS = {item: int(size) for size, ids in json.loads(SNAPSHOT.read_text(encoding="utf-8")).items()
                      for item in ids}
