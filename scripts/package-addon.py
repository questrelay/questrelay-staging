#!/usr/bin/env python3
"""Package the addon folders into a zip for browser users."""
from pathlib import Path
from shutil import copyfile
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "addon" / "QuestRelay_Addon.zip"
OUT.parent.mkdir(parents=True, exist_ok=True)

with ZipFile(OUT, "w", ZIP_DEFLATED) as z:
    for folder in ("Wayfarer_Guide", "Wayfarer_Data"):
        base = ROOT / "addon" / folder
        for file in sorted(base.rglob("*")):
            if file.is_file():
                z.write(file, file.relative_to(ROOT / "addon"))

# Older planner versions and bookmarked links still request the original name.
copyfile(OUT, OUT.with_name("Wayfarer_Addon.zip"))
print(f"Wrote {OUT} ({OUT.stat().st_size} bytes)")
