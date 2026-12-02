"""Forever passenger terminals. Client taxi path stops locate the parked vessel;
the map pins locate the shore/platform from which a character can board it."""
from itertools import combinations
from math import hypot


# TaxiPathNode.ID, name, faction, zone, shore XY and platform elevation when known.
# Different services in one harbor can board at different piers/tower faces.
DOCKS = (
    (5047, "Ratchet dock", 3, 17, 63.54, 38.61, 5),                 # Grimble
    (5065, "Booty Bay dock", 3, 33, 26.08, 73.35, 9),               # Grizzlowe
    (6267, "Grom'gol platform for Orgrimmar", 2, 33, 31.43, 29.91, 31),  # Nez'raz
    (6283, "Orgrimmar platform for Grom'gol", 2, 14, 50.69, 12.89, 54), # Snurk Bucksquick
    (6747, "Orgrimmar platform for Undercity", 2, 14, 50.82, 13.54, 54), # Frezza
    (6768, "Undercity platform for Orgrimmar", 2, 85, 60.74, 58.87, 97), # Zapetta
    (6709, "Grom'gol platform for Undercity", 2, 33, 31.54, 29.36, 31),  # Squibby Overspeck
    (6725, "Undercity platform for Grom'gol", 2, 85, 61.78, 59.18, 100), # Hin Denburg
    (6492, "Menethil pier for Theramore", 1, 11, 5.31, 63.80, 5),         # Adam Lind
    (6505, "Theramore dock", 1, 15, 71.28, 56.29, 5),             # Decedra Willham
    (6517, "Rut'theran Village dock", 1, 141, 55.00, 95.40, 6),   # Darnassus Reveler, village pier
    (6529, "Auberdine pier for Rut'theran", 1, 148, 33.30, 40.18, 6), # dock signal (15384)
    (170116, "Menethil pier for Southshore", 1, 11, 5.00, 57.06, 7),   # Don Pompa
    (170148, "Southshore dock", 1, 267, 50.59, 70.07, None),     # Dockmaster Raul Sweete
    (170133, "Auberdine pier for Menethil", 1, 148, 32.30, 43.76, 6),  # dock signal
    (177206, "Auberdine pier for Stormwind", 1, 148, 30.79, 40.82, 6), # dock signal
    (177218, "Stormwind Harbor south pier", 1, 1519, 22.69, 55.65, None), # Idrieth Mossgrove
    (174070, "Steamwheedle Port dock", 3, 440, 68.40, 23.11, None), # Tazzik and Slugjaw
    (174059, "Powderfuse Port dock", 3, 16591, 80.47, 54.62, None), # Powderfuse Bruiser
    (6817, "Feathermoon dock", 1, 357, 30.92, 39.83, 6),          # dock signal
    (6822, "Forgotten Coast dock", 1, 357, 43.34, 42.92, 6),       # dock signal
    # The skycutters stop level with the elevated decks. Use the shore floor
    # sampled beside the dockmaster/attendant, above the ground or water below.
    (175202, "Valanaar east skydock", 1, 16593, 65.71, 83.25, 644), # High Order Dockmaster
    (175848, "Dalaran skydock", 1, 36, 12.60, 51.36, 110),        # High Order Mage
    (174752, "Valanaar west skydock", 2, 16593, 58.05, 80.39, 664), # Windshapers Dockmaster
    (174802, "Skywatcher Plateau", 2, 215, 34.29, 25.66, 190),    # Brix Xizzix
)


def dock_id(node):
    # Keep native taxi IDs and the existing negative area-trigger/GO IDs intact.
    return -1_000_000 - node


def tram_points(con, maps):
    points = {}
    # Exiting map 369 brings the player here, immediately in front of the portal.
    # Keep the city-side landing: the trigger center itself can sit beyond the
    # walkable floor (especially in Stormwind). VMaNGOS areatrigger_teleport 2166/2171.
    for trigger, zone, name, north, west, z in [
        (2175, 1537, "Ironforge tram station", -4839.51, -1317.74, 501.868),
        (2173, 1519, "Stormwind tram station", -8354.23, 524.068, 91.7971),
    ]:
        map_id, entry_north, entry_west, _ = con.execute(
            "SELECT ContinentID, Pos_0, Pos_1, Pos_2 FROM client_areatrigger WHERE ID=?", (trigger,)
        ).fetchone()
        b = maps[zone]["bounds"]
        if map_id != b["map"] or hypot(entry_north - north, entry_west - west) > 15:
            raise ValueError(f"Wrong map for Deeprun entrance {trigger}")
        x = 100 * (b["maxY"] - west) / (b["maxY"] - b["minY"])
        y = 100 * (b["maxX"] - north) / (b["maxX"] - b["minX"])
        points[zone] = {"id": -trigger, "name": name, "zone": zone, "factionMask": 1,
                        "x": round(x, 2), "y": round(y, 2), "z": round(z, 2)}
    return points


def apply_tram_quest(quest, stations):
    if quest["id"] not in (6661, 6662):
        return

    def entrance(zone):
        return {k: stations[zone][k] for k in ("zone", "x", "y", "z")} | {"area": zone}

    for ref in (quest["start"], quest["end"]):
        monty = ref["id"] == 12997
        point = entrance(1537 if monty else 1519)
        ref.update(point, locations=[{**point, "source": "approach"}], instruction=(
            "Find Monty inside the Deeprun Tram on the Ironforge platform. Enter through Tinker Town."
            if monty else "Find Nipsy on the Stormwind platform inside the Deeprun Tram, before exiting to the Dwarven District."))
    for obj in quest["objectives"]:
        if obj.get("target") == 13016:
            obj.update(locations=[{**entrance(1537), "source": "interact"}],
                       instruction="Inside the tram at the Ironforge platform, use the Rat Catcher's Flute on five rats and lead them back to Monty.")


def add_passenger_routes(con, maps, points, transports, tram):
    points.extend(tram.values())
    for node, name, faction, zone, x, y, z in DOCKS:
        stopped = con.execute("SELECT ContinentID, Loc_0, Loc_1 FROM client_taxipathnode WHERE ID=? AND Delay>0", (node,)).fetchone()
        b = maps[zone]["bounds"]
        north = b["maxX"] - (b["maxX"] - b["minX"]) * y / 100
        west = b["maxY"] - (b["maxY"] - b["minY"]) * x / 100
        if not stopped or stopped[0] != b["map"] or hypot(stopped[1] - north, stopped[2] - west) > 70:
            raise ValueError(f"Passenger anchor for {name} does not match Forever's docked vessel")
        points.append({"id": dock_id(node), "name": name, "factionMask": faction, "zone": zone,
                       "x": x, "y": y, **({"z": z} if z is not None else {})})

    def ride(a, b, kind, minutes, two_way=True):
        transports.append({"from": a, "to": b, "kind": kind, "minutes": minutes})
        if two_way:
            transports.append({"from": b, "to": a, "kind": kind, "minutes": minutes})

    ride(-2175, -2173, "tram", 2)
    for a, b, kind, minutes in ((5065, 5047, "boat", 4), (6492, 6505, "boat", 4),
                              (6517, 6529, "boat", 3), (6747, 6768, "zeppelin", 4),
                              (6267, 6283, "zeppelin", 4), (6709, 6725, "zeppelin", 4),
                              (177206, 177218, "boat", 2.5), (174070, 174059, "boat", 3),
                              (175202, 175848, "skycutter", 4), (174752, 174802, "skycutter", 4)):
        ride(dock_id(a), dock_id(b), kind, minutes)
    # Only these adjacent stops run in this direction. The Forever loop replaces Classic path 295.
    for a, b, minutes in [(170116, 170148, 6), (170148, 170133, 3.5), (170133, 170116, 3.2),
                          (6817, 6822, 1.7), (6822, 6817, 5.7)]:
        ride(dock_id(a), dock_id(b), "boat", minutes, two_way=False)

    # Local transfers cost the measured walk (including its direction and floor).
    groups = [
        ((5047,), (80,)), ((5065,), (18, 19)), ((6267, 6709), (20,)),
        ((6283, 6747), (23,)), ((6725, 6768), (11,)), ((6492, 170116), (7,)),
        ((6505,), (32,)), ((6517,), (27, -542)), ((6529, 170133, 177206), (26,)),
        ((170148,), (14,)), ((177218,), (2, -2173)), ((174070,), (39, 40)),
        ((174059,), (3203, 3276)), ((6817,), (41,)), ((), (6, -2175)), ((), (2, -2173)),
        ((174802,), (-4171, -47296)),
    ]
    existing = {p["id"] for p in points}
    for docks, nearby in groups:
        nodes = [*(dock_id(n) for n in docks), *nearby]
        for a, b in combinations(nodes, 2):
            if a not in existing or b not in existing or (a in nearby and b in nearby and docks):
                continue
            for start, end in ((a, b), (b, a)):
                transports.append({"from": start, "to": end, "kind": "walk"})
