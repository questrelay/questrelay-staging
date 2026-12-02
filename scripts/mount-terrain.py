"""Derive travel permissions from original Forever client tiles and hotfixed DB2 CSVs.

Inputs are read-only. CSVs must use WoWDBDefs field names and include the active
build's DBCache rows alongside each base table (RecordID, Status and PushID).
Only area permission bits and simple unrestricted ground mount speeds are saved.
"""

import argparse
import csv
import ctypes
import itertools
import math
import struct
import zlib
from pathlib import Path

CELL = 25 / 3
MAPS = ((0, 775971), (1, 782779))


def chunks(data):
    pos = 0
    while pos < len(data):
        tag, length = struct.unpack_from("<4sI", data, pos)
        end = pos + 8 + length
        if end > len(data):
            raise ValueError("Truncated map chunk")
        yield tag[::-1], memoryview(data)[pos + 8 : end]
        pos = end


class Client:
    def __init__(self, library, game):
        loader = getattr(ctypes, "WinDLL", ctypes.CDLL)
        self.dll = loader(str(library.resolve()))
        handle = ctypes.c_void_p
        u32 = ctypes.c_uint32
        for name, signature in {
            "CascOpenStorage": [ctypes.c_char_p, u32, ctypes.POINTER(handle)],
            "CascOpenFile": [handle, handle, u32, u32, ctypes.POINTER(handle)],
            "CascGetFileSize64": [handle, ctypes.POINTER(ctypes.c_uint64)],
            "CascReadFile": [handle, handle, u32, ctypes.POINTER(u32)],
            "CascCloseFile": [handle],
            "CascCloseStorage": [handle],
        }.items():
            function = getattr(self.dll, name)
            function.argtypes = signature
            function.restype = ctypes.c_bool
        self.storage = handle()
        if not self.dll.CascOpenStorage(
            (str(game) + "*wowf").encode(), 2, ctypes.byref(self.storage)
        ):
            raise ValueError("Cannot open Forever CASC storage (ANSI CascLib required)")

    def read(self, file_id):
        file = ctypes.c_void_p()
        if not self.dll.CascOpenFile(self.storage, file_id, 0, 3, ctypes.byref(file)):
            raise ValueError(f"Missing client file {file_id}")
        try:
            size = ctypes.c_uint64()
            if not self.dll.CascGetFileSize64(file, ctypes.byref(size)):
                raise ValueError(f"Missing client size {file_id}")
            buf = ctypes.create_string_buffer(size.value)
            got = ctypes.c_uint32()
            if (
                not self.dll.CascReadFile(file, buf, size.value, ctypes.byref(got))
                or size.value != got.value
            ):
                raise ValueError(f"Incomplete client file {file_id}")
            return buf.raw
        finally:
            self.dll.CascCloseFile(file)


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


def ground_spells(folder):
    mount = table(folder, "Mount")
    caps = table(folder, "MountCapability")
    by_type = {}
    for row in table(folder, "MountTypeXCapability").values():
        by_type.setdefault(row["MountTypeID"], []).append(int(row["MountCapabilityID"]))
    effects = {}
    for row in table(folder, "SpellEffect").values():
        effects.setdefault(row["SpellID"], []).append(row)
    misc = {}
    for row in table(folder, "SpellMisc").values():
        misc.setdefault(row["SpellID"], set()).add(int(row["CastingTimeIndex"]))
    casts = table(folder, "SpellCastTimes")
    result = {}
    for row in mount.values():
        spell = row["SourceSpellID"]
        choices = by_type.get(row["MountTypeID"], [])
        if len(choices) != 1 or int(row["PlayerConditionID"]):
            continue
        cap = caps.get(choices[0])
        if not cap or cap["Flags"] != "17" or cap["ReqMapID"] != "-1":
            continue
        if any(
            int(cap[k])
            for k in (
                "ReqAreaID",
                "ReqSpellAuraID",
                "PlayerConditionID",
                "FlightCapabilityID",
                "DriveCapabilityID",
            )
        ):
            continue
        auras = effects.get(cap["ModSpellAuraID"], [])
        if (
            len(auras) != 1
            or auras[0]["Effect"] != "6"
            or auras[0]["EffectAura"] != "32"
        ):
            continue
        bonus = float(auras[0]["EffectBasePointsF"])
        indices = misc.get(spell, set())
        if (
            bonus not in (60, 100)
            or not indices
            or any(
                casts[i]["Base"] != "3000" or casts[i]["Minimum"] != "3000"
                for i in indices
            )
        ):
            continue
        cast_effects = effects.get(spell, [])
        if (
            len(cast_effects) != 1
            or cast_effects[0]["Effect"] != "6"
            or cast_effects[0]["EffectAura"] != "78"
        ):
            continue
        result[int(spell)] = int(bonus)
    if not result:
        raise ValueError("No proven ground mount spells")
    return result


def footprints(data):
    for tag, block in chunks(data):
        if tag != b"MODF":
            continue
        if len(block) % 64:
            raise ValueError("Truncated WMO placements")
        for off in range(0, len(block), 64):
            uid = struct.unpack_from("<I", block, off + 4)[0]
            a, _, b, c, _, d = struct.unpack_from("<6f", block, off + 32)
            if not all(math.isfinite(v) for v in (a, b, c, d)):
                raise ValueError("Invalid WMO bounds")
            yield uid, (min(b, d), min(a, c), max(b, d), max(a, c))


def mask_for_tile(data, allowed):
    mask = bytearray(512)
    collected = set()
    parts = list(chunks(data))
    water = next((v for tag, v in parts if tag == b"MH2O"), None)
    for tag, block in parts:
        if tag != b"MCNK":
            continue
        cx, cy = struct.unpack_from("<II", block, 4)
        if max(cx, cy) >= 16 or (cx, cy) in collected:
            raise ValueError("Invalid terrain indices")
        collected.add((cx, cy))
        if struct.unpack_from("<I", block, 0x34)[0] not in allowed:
            continue
        if (
            water is not None
            and struct.unpack_from("<I", water, (cy * 16 + cx) * 12 + 4)[0]
        ):
            continue
        if any(t == b"MCLQ" and len(v) > 8 for t, v in chunks(block[128:])):
            continue
        for r in range(cy * 4, cy * 4 + 4):
            mask[r * 8 + cx // 2] |= 15 << ((cx % 2) * 4)
    if len(collected) != 256:
        raise ValueError("Incomplete ADT terrain")
    return mask


def client_build(game):
    with (game / ".build.info").open(encoding="utf-8-sig", newline="") as source:
        rows = csv.reader(source, delimiter="|")
        headers = [v.split("!", 1)[0] for v in next(rows)]
        builds = {
            r[headers.index("Version")]
            for r in rows
            if r
            and r[headers.index("Product")] == "wowf"
            and r[headers.index("Active")] == "1"
        }
    if len(builds) != 1:
        raise ValueError("Cannot identify the active Forever client build")
    return int(builds.pop().split(".")[-1])


def build_map(casc, map_id, wdt, areas):
    allowed = {
        i
        for i, r in areas.items()
        if int(r["ContinentID"]) == map_id
        and int(r["MountFlags"]) & 1
        and not int(r["Flags_0"]) & (0x02000000 | 4)
    }
    top = casc.read(wdt)
    tiles = dict(chunks(top))[b"MAID"]
    if len(tiles) != 64 * 64 * 32:
        raise ValueError("Unexpected WDT table")
    boxes = dict(footprints(top))
    masks = {}
    for tile in range(4096):
        root, obj = struct.unpack_from("<II", tiles, tile * 32)
        if not root:
            continue
        if not obj:
            raise ValueError(f"Missing object table for map {map_id} tile {tile}")
        masks[tile] = mask_for_tile(casc.read(root), allowed)
        for uid, box in footprints(casc.read(obj)):
            if uid in boxes and boxes[uid] != box:
                raise ValueError("Conflicting placement")
            boxes[uid] = box
    # Project every WMO bound on the ground even where the structure is high
    # above the path. Interior groups can extend outside their placement tile.
    for y0, x0, y1, x1 in boxes.values():
        for row in range(
            max(0, math.floor(y0 / CELL) - 1), min(4095, math.floor(y1 / CELL) + 1) + 1
        ):
            col = max(0, math.floor(x0 / CELL) - 1)
            end = min(4095, math.floor(x1 / CELL) + 1)
            while col <= end:
                mask = masks.get((row >> 6) * 64 + (col >> 6))
                count = min(8 - col % 8, end - col + 1)
                if mask:
                    mask[(row % 64) * 8 + (col % 64) // 8] &= ~(
                        ((1 << count) - 1) << (col % 8)
                    )
                col += count
    print(f"Map {map_id}: {len(masks)} tiles, {len(boxes)} placed world models.")
    return {map_id * 4096 + k: v for k, v in masks.items() if any(v)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for flag in ("game", "casclib", "tables", "output"):
        parser.add_argument("--" + flag, required=True, type=Path)
    cfg = parser.parse_args()
    casc = Client(cfg.casclib, cfg.game)
    try:
        spells = ground_spells(cfg.tables)
        areas = table(cfg.tables, "AreaTable")
        masks = dict(
            itertools.chain.from_iterable(
                build_map(casc, m, w, areas).items() for m, w in MAPS
            )
        )
    finally:
        casc.dll.CascCloseStorage(casc.storage)
    blob = bytearray(
        struct.pack("<IHH", client_build(cfg.game), len(spells), len(masks))
    )
    for spell, bonus in sorted(spells.items()):
        blob.extend(struct.pack("<IB", spell, bonus))
    for tile, mask in sorted(masks.items()):
        blob.extend(struct.pack("<H", tile))
        blob.extend(mask)
    cfg.output.write_bytes(b"QRM3" + zlib.compress(blob, 9))
    print(
        f"{len(spells)} mount spells, {len(masks)} nonempty tiles, {cfg.output.stat().st_size:,} packed bytes."
    )


if __name__ == "__main__":
    main()
