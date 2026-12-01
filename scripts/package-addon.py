#!/usr/bin/env python3
"""Package the addon folders into a zip for browser users."""
from pathlib import Path
import json
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parent.parent
# Keep the in-game repair for old clipboard guides in sync with the planner.
sites = json.loads((ROOT / "src/core/savedLootWaypoints.json").read_text(encoding="utf-8"))
lines = ["-- Generated from src/core/savedLootWaypoints.json by scripts/package-addon.py.", "QuestRelayLootWaypoints = {"]
for site in sites:
    fields = ", ".join(f"{k}={json.dumps(v, ensure_ascii=False)}" for k, v in site.items() if k != "quests")
    lines.extend(f"  [{quest}] = {{{fields}}}," for quest in site["quests"])
lines.append("}")
waypoints = ROOT / "addon/QuestRelay_Guide/LootWaypoints.lua"
content = ("\n".join(lines) + "\n").encode("utf-8")
if not waypoints.exists() or waypoints.read_bytes() != content:
    waypoints.write_bytes(content)
OUT = ROOT / "public" / "addon" / "QuestRelay_Addon.zip"
OUT.parent.mkdir(parents=True, exist_ok=True)

with ZipFile(OUT, "w", ZIP_DEFLATED) as z:
    for folder in ("QuestRelay_Guide", "QuestRelay_Data"):
        base = ROOT / "addon" / folder
        for file in sorted(base.rglob("*")):
            if file.is_file():
                z.write(file, file.relative_to(ROOT / "addon"))

print(f"Wrote {OUT} ({OUT.stat().st_size} bytes)")
