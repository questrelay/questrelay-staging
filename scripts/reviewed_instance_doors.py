"""Exit portals with a matched build 71139 interior trigger and walkable exterior floor.

VMaNGOS areatrigger_teleport supplies each exit's outdoor landing and the paired
entrance's indoor landing. Forever AreaTrigger independently identifies the physical
door inside. The route test checks that the outdoor landing can join the approach.
"""

from math import dist


# Area, instance world, exterior area, exit and reverse trigger IDs, interior trigger
# XYZ, reverse teleport's interior landing XYZ, outgoing teleport's exterior XYZ.
DOORS = (
    (796, 189, 85, 602, 45, (1687.57, 1040.09, 20.9829), (1687.27, 1050.09, 18.6773), (2915.34, -801.58, 160.333)),
    (796, 189, 85, 604, 610, (853.679, 1308.1, 19.6714), (853.179, 1319.18, 18.6714), (2915.13, -823.637, 160.327)),
    (796, 189, 85, 606, 612, (1608.65, -308.97, 20.7824), (1608.1, -318.919, 18.6714), (2885.96, -835.802, 160.327)),
    (796, 189, 85, 608, 614, (253.601, -196.804, 21.0385), (253.672, -206.624, 18.6773), (2869.32, -820.818, 160.333)),
    (2557, 429, 357, 3190, 3186, (-55.9658, 159.867, -3.46206), (-65.6559, 159.561, -3.4647), (-3829.68, 1250.52, 160.226)),
    (2557, 429, 357, 3193, 3189, (255.249, -9.05606, -2.58737), (254.92, -19.463, -2.5596), (-3520.24, 1078.4, 161.103)),
)


def exit_doors(con, maps):
    result = {}
    for area, world, zone, exit_id, _, trigger, entry, exterior in DOORS:
        actual = con.execute(
            "SELECT ContinentID, Pos_0, Pos_1, Pos_2 FROM client_areatrigger WHERE ID=?", (exit_id,)
        ).fetchone()
        if not actual or actual[0] != world or dist(tuple(actual)[1:], trigger) > 0.1:
            continue
        bounds = maps[zone]["bounds"]
        north, west, height = exterior
        x = 100 * (bounds["maxY"] - west) / (bounds["maxY"] - bounds["minY"])
        y = 100 * (bounds["maxX"] - north) / (bounds["maxX"] - bounds["minX"])
        if not (0 <= x <= 100 and 0 <= y <= 100 and bounds["map"] == (0 if world == 189 else 1)):
            continue
        group = result.setdefault(area, {"build": 71139, "world": world, "doors": []})
        group["doors"].append({"id": exit_id, "trigger": trigger, "entry": entry,
                               "landing": {"zone": zone, "x": round(x, 5), "y": round(y, 5), "z": height}})
    return result
