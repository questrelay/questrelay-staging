"""Apply the active Forever client build's DBCache rows to its DB2 export."""

import csv


def table(folder, name):
    def read(suffix):
        with (folder / (name + suffix)).open(
            encoding="utf-8-sig", newline=""
        ) as source:
            return list(csv.DictReader(source))

    base = {int(r["ID"]): r for r in read(".csv")}
    rows = base.copy()
    for row in sorted(read("-hotfixes.csv"), key=lambda r: int(r["PushID"])):
        key, status = int(row["RecordID"]), int(row["Status"])
        if status == 1:
            rows[key] = row
        elif status == 3 and key in base:
            rows[key] = base[key]
        else:
            rows.pop(key, None)
    return rows
