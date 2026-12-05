#!/usr/bin/env python3
"""Package an existing Quest Relay release executable for portable Windows use."""
import argparse
import json
import os
import struct
import subprocess
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
RELEASE = ROOT / "src-tauri/target/release"
TEMPLATES = ROOT / "scripts/portable"


def windows_release(executable, version):
    if not executable.is_file():
        raise SystemExit(f"Missing {executable}. Run npm run desktop:portable on Windows x64.")
    binary = executable.read_bytes()
    if len(binary) < 64 or binary[:2] != b"MZ":
        raise SystemExit("Expected a Windows release executable.")
    pe = struct.unpack_from("<I", binary, 60)[0]
    if binary[pe:pe + 6] != b"PE\0\0\x64\x86":
        raise SystemExit("The portable release requires a Windows x64 executable.")
    if b"__TAURI_BUNDLE_TYPE_VAR_UNK" not in binary:
        raise SystemExit("Expected a standalone Tauri executable. Build with --no-bundle.")
    product_version = subprocess.check_output(
        ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
         "(Get-Item -LiteralPath $env:QUEST_RELAY_BUILD_EXE).VersionInfo.ProductVersion"],
        env={**os.environ, "QUEST_RELAY_BUILD_EXE": str(executable.resolve())}, text=True,
    ).strip()
    if product_version != version:
        raise SystemExit(f"The executable version is {product_version!r}, expected {version!r}.")
    return binary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--executable", type=Path, default=RELEASE / "quest-relay.exe")
    args = parser.parse_args()
    version = json.loads((ROOT / "package.json").read_bytes())["version"]
    binary = windows_release(args.executable, version)

    members = {"App/quest-relay.exe": binary}
    for name in ("Start Quest Relay.cmd", "README.txt"):
        members[name] = (TEMPLATES / name).read_text(encoding="utf-8").replace("\n", "\r\n").encode()
    for name in ("LICENSE", "NOTICE.md", "public/data/forever/LICENSE",
                 "addon/QuestRelay_Guide/Libs/LibDeflate/LICENSE.txt"):
        members[f"Licenses/{name}"] = (ROOT / name).read_bytes().replace(b"\r\n", b"\n")
    for name, package in (("Inter", "@fontsource-variable/inter"),
                          ("Cinzel", "@fontsource/cinzel"), ("Lucide", "lucide-react")):
        license_file = ROOT / "node_modules" / package / "LICENSE"
        members[f"Licenses/{name}.txt"] = license_file.read_bytes().replace(b"\r\n", b"\n")

    destination = RELEASE / "bundle/portable" / f"Quest.Relay_{version}_x64-portable.zip"
    destination.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=destination.parent, delete=False) as scratch:
        temporary = Path(scratch.name)
    try:
        with ZipFile(temporary, "w") as archive:
            for name, data in members.items():
                entry = ZipInfo(name)  # Fixed timestamp for reproducible packages.
                entry.create_system = 3
                entry.external_attr = 0o100644 << 16
                archive.writestr(entry, data, compress_type=ZIP_DEFLATED)
        with ZipFile(temporary) as archive:
            if archive.testzip() is not None:
                raise SystemExit("The portable ZIP failed its integrity check.")
        temporary.replace(destination)
    finally:
        temporary.unlink(missing_ok=True)
    print(f"Wrote {destination} ({destination.stat().st_size:,} bytes).")


if __name__ == "__main__":
    main()
