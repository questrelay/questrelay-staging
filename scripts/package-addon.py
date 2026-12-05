#!/usr/bin/env python3
"""Build or check the addon archive downloaded by browser users."""
import argparse
import filecmp
import json
import subprocess
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import BadZipFile, ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
ADDONS = ROOT / "addon"
ARCHIVE = ROOT / "public/addon/QuestRelay_Addon.zip"
WAYPOINTS = ADDONS / "QuestRelay_Guide/LootWaypoints.lua"
MARKER_TARGETS = ADDONS / "QuestRelay_Guide/ObjectiveMarkerTargets.lua"


def lua_value(value):
    if isinstance(value, list):
        return "{" + ", ".join(lua_value(entry) for entry in value) + "}"
    return json.dumps(value, ensure_ascii=False)


def waypoint_source():
    sites = json.loads((ROOT / "src/core/savedLootWaypoints.json").read_bytes())
    lines = ["-- Generated from src/core/savedLootWaypoints.json by scripts/package-addon.py.", "QuestRelayLootWaypoints = {"]
    for site in sites:
        fields = ", ".join(f"{k}={lua_value(v)}" for k, v in site.items() if k != "quests")
        for quest in site["quests"]:
            key = json.dumps(f"{quest}/accept") if site.get("kind") == "accept" else quest
            lines.append(f"  [{key}] = {{{fields}}},")
    return ("\n".join([*lines, "}"]) + "\n").encode("utf-8")


def contents(path):
    data = path.read_bytes()
    return data.replace(b"\r\n", b"\n") if path.suffix.lower() in (".lua", ".toc", ".txt") else data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Verify the shipped archive without modifying it.")
    check = parser.parse_args().check
    marker_source = subprocess.check_output(["node", str(ROOT / "scripts/objective-marker-targets.mjs")], cwd=ROOT)
    for path, generated in ((WAYPOINTS, waypoint_source()), (MARKER_TARGETS, marker_source)):
        if not path.exists() or contents(path) != generated:
            if check:
                raise SystemExit(f"{path.name} is stale. Run npm run addon:zip.")
            path.write_bytes(generated)

    files = {p.relative_to(ADDONS).as_posix(): p for name in ("QuestRelay_Data", "QuestRelay_Guide")
             for p in sorted((ADDONS / name).rglob("*")) if p.is_file()}
    if check:
        try:
            with ZipFile(ARCHIVE) as archive:
                if sorted(archive.namelist()) != sorted(files):
                    raise SystemExit("The addon ZIP has missing, extra or duplicate files. Run npm run addon:zip.")
                for name, path in files.items():
                    if archive.read(name) != contents(path):
                        raise SystemExit(f"{name} differs from the addon ZIP. Run npm run addon:zip.")
        except (OSError, BadZipFile) as error:
            raise SystemExit(f"Cannot verify the addon ZIP: {error}") from error
        print(f"Verified {len(files)} files in {ARCHIVE.name}.")
        return

    ARCHIVE.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=ARCHIVE.parent, delete=False) as scratch:
        temporary = Path(scratch.name)
    try:
        with ZipFile(temporary, "w") as archive:
            for name, path in files.items():
                entry = ZipInfo(name)  # The ZIP epoch keeps identical checkouts reproducible.
                entry.create_system = 3
                entry.external_attr = 0o100644 << 16
                archive.writestr(entry, contents(path), compress_type=ZIP_DEFLATED)
        if ARCHIVE.is_file() and filecmp.cmp(temporary, ARCHIVE, shallow=False):
            print(f"{ARCHIVE.name} is already current ({len(files)} files).")
            return
        temporary.replace(ARCHIVE)
    finally:
        temporary.unlink(missing_ok=True)
    print(f"Wrote {ARCHIVE} ({ARCHIVE.stat().st_size} bytes).")


if __name__ == "__main__":
    main()
