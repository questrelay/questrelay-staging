#!/usr/bin/env python3
"""Migrate the previous guide addon, saved routes and character preferences. Close WoW and the desktop planner first."""
import argparse
import csv
from datetime import datetime
import io
import json
from pathlib import Path
import os
import re
import shutil
import subprocess
import sys
import tempfile
from zipfile import BadZipFile, ZipFile

PRODUCT = "QuestRelay"
PENDING = "QuestRelay-migration-pending"
GUIDE_GLOBALS = ("DB", "Profile", "ProfileJSON", "SkillsDebug")
DATA_GLOBALS = ("DataVersion", "Active", "GuideOrder", "QuestItems", "Guides")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def manifest(folder):
    path = folder / (folder.name + ".toc")
    return path.read_text("utf-8-sig", errors="replace").splitlines() if path.is_file() else []


def guide_matches(folder, prefix):
    lines = manifest(folder)
    variables = {name.strip() for line in lines if line.startswith("## SavedVariables:")
                 for name in line.split(":", 1)[1].split(",")}
    return {prefix + "DB", prefix + "ProfileJSON"} <= variables and {"Core.lua", "Profile.lua"} <= set(lines)


def data_matches(folder, prefix):
    if "Guides.lua" not in manifest(folder) or not (folder / "Guides.lua").is_file():
        return False
    with (folder / "Guides.lua").open("rb") as stream:
        header = stream.read(8192)
    return all(re.search(rb"(?m)^" + prefix.encode("ascii") + suffix + rb"\s*=", header)
               for suffix in (b"DataVersion", b"Active"))


def discover(addons):
    found = set()
    for folder in addons.iterdir():
        prefix, _, kind = folder.name.rpartition("_")
        if prefix.casefold() == PRODUCT.casefold() or kind not in ("Guide", "Data"):
            continue
        if not re.fullmatch(r"[A-Za-z][A-Za-z0-9]*", prefix) or not folder.is_dir():
            continue
        if (guide_matches if kind == "Guide" else data_matches)(folder, prefix):
            found.add(prefix)
    require(len(found) == 1, "Expected one previous guide installation. Found: " + (", ".join(sorted(found)) or "none"))
    return found.pop()


def convert_lua(data, prefix, suffixes):
    """Change only addon globals. Quoted guide names, imported routes and other player text are data."""
    mapping = {(prefix + suffix).encode(): (PRODUCT + suffix).encode() for suffix in suffixes}
    tokens = re.compile(
        rb"""--\[(?P<comment_eq>=*)\[.*?\](?P=comment_eq)\]|--[^\r\n]*"""
        rb"""|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\[(?P<string_eq>=*)\[.*?\](?P=string_eq)\]"""
        rb"""|\b(?:%s)\b""" % b"|".join(mapping), re.DOTALL)
    return tokens.sub(lambda match: mapping.get(match[0], match[0]), data)


def unpack(archive, stage):
    with ZipFile(archive) as package:
        for member in package.infolist():
            parts = member.filename.rstrip("/").split("/")
            require(parts[0] in (PRODUCT + "_Guide", PRODUCT + "_Data") and
                    all(p not in ("", ".", "..") and ":" not in p and "\\" not in p for p in parts),
                    f"Unexpected path in addon archive: {member.filename}")
            target = stage.joinpath(*parts)
            if member.is_dir():
                target.mkdir(parents=True, exist_ok=True)
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                with package.open(member) as source, target.open("xb") as output:
                    shutil.copyfileobj(source, output)
    for kind, matches in (("Guide", guide_matches), ("Data", data_matches)):
        folder = stage / (PRODUCT + "_" + kind)
        require(matches(folder, PRODUCT), f"The archive lacks a valid {folder.name} addon.")
        for line in manifest(folder):
            if line and not line.startswith("#"):
                require((folder / line.replace("\\", "/")).is_file(), f"The archive lacks {line}.")


def plan(client, stage, originals, archive):
    addons = client / "Interface" / "AddOns"
    prefix = discover(addons)
    unpack(archive, stage / "addons")
    moves = []

    def retire(path):
        moves.append((path, originals / path.relative_to(client)))

    def add(source, target):
        require(not target.exists(), f"Both installations contain {target}. Back up and reconcile it first.")
        moves.append((source, target))

    for kind, matches in (("Guide", guide_matches), ("Data", data_matches)):
        folder = addons / (prefix + "_" + kind)
        new_name = PRODUCT + "_" + kind
        if folder.exists():
            require(matches(folder, prefix), f"Cannot identify the contents of {folder}. Nothing was migrated.")
            retire(folder)
            if kind == "Data":
                source = (folder / "Guides.lua").read_bytes()
                converted = convert_lua(source, prefix, DATA_GLOBALS)
                # Older generated files have two introductory comments naming the reader addon.
                header = re.match(rb"^(?:--[^\r\n]*\r?\n){1,2}", converted)
                if header:
                    converted = header[0].replace(prefix.encode(), PRODUCT.encode()) + converted[header.end():]
                (stage / "addons" / new_name / "Guides.lua").write_bytes(converted)
        add(stage / "addons" / new_name, addons / new_name)

    accounts = client / "WTF" / "Account"
    for path in sorted(accounts.rglob("*")):
        if not path.is_file():
            continue
        relative = path.relative_to(client)
        output = stage / "wtf" / relative
        if path.parent.name.casefold() == "savedvariables" and path.name in {
                prefix + "_Guide.lua", prefix + "_Guide.lua.bak"}:
            output.parent.mkdir(parents=True, exist_ok=True)
            output.write_bytes(convert_lua(path.read_bytes(), prefix, GUIDE_GLOBALS))
            add(output, path.with_name(PRODUCT + path.name[len(prefix):]))
            retire(path)
        elif path.name.casefold() == "addons.txt":
            data = path.read_bytes()
            entry = rb"(?im)^(\xef\xbb\xbf|[ \t]*)%s(_Guide|_Data)(?=[ \t]*:)"
            rule = entry % re.escape(prefix.encode())
            updated = re.sub(rule, lambda m: m[1] + PRODUCT.encode() + m[2], data)
            if updated != data:
                require(not re.search(entry % PRODUCT.encode(), data),
                        f"Both names have settings in {path}. Reconcile these entries first.")
                output.parent.mkdir(parents=True, exist_ok=True)
                output.write_bytes(updated)
                retire(path)
                moves.append((output, path))
    return moves


def checked_path(client, path):
    require(path.is_absolute() and path.resolve().is_relative_to(client) and path.resolve() == path,
            f"Refusing a linked or external path: {path}")
    return path


def move(source, target):
    require(not target.exists(), f"Cannot replace {target}.")
    target.parent.mkdir(parents=True, exist_ok=True)
    source.rename(target)


def checkpoint(work, index):
    temporary = work / "step.tmp"
    temporary.write_text(str(index), encoding="ascii")
    temporary.replace(work / "step")


def recover(client, work):
    require((work / "migration-v1").is_file(), f"This is not a recognized migration directory: {work}")
    if not (work / "step").exists():
        # Planning and archive extraction precede the first journaled move.
        shutil.rmtree(work)
        return
    journal = json.loads((work / "moves.json").read_text("utf-8"))
    steps = [(checked_path(client, client / a), checked_path(client, client / b)) for a, b in journal]
    for index in range(int((work / "step").read_text("ascii")), -1, -1):
        source, target = steps[index]
        if target.exists() and not source.exists():
            move(target, source)
        else:
            require(source.exists() and not target.exists(), f"Inspect {source} and {target} before retrying recovery.")
        checkpoint(work, index - 1)
    shutil.rmtree(work)


def close_apps():
    if os.name == "nt":
        output = subprocess.check_output(["tasklist", "/fo", "csv", "/nh"])
        rows = csv.reader(io.StringIO(output.decode(errors="replace")))
        clients = {"quest-relay.exe", "wow.exe", "wowclassic.exe", "wowb.exe", "wowt.exe", "wowclassict.exe", "wowclassicb.exe"}
        require(not any(row and row[0].casefold() in clients for row in rows),
                "Close World of Warcraft and the Quest Relay desktop app before migrating.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("client", type=Path, help="The game client directory containing Interface/AddOns and WTF")
    parser.add_argument("--archive", type=Path, help="The QuestRelay_Addon.zip from the new release")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true", help="Validate and preview without changing the game installation")
    mode.add_argument("--recover", action="store_true", help="Undo an interrupted migration after closing all running copies of this utility")
    args = parser.parse_args()
    client = args.client.resolve(strict=True)
    require((client / "Interface" / "AddOns").is_dir(), "Choose the game client directory containing Interface/AddOns.")
    work = client / PENDING
    if not args.check:
        close_apps()
    if args.recover:
        require(work.is_dir(), "There is no pending migration.")
        recover(client, work)
        print("Restored the original installation.")
        return
    require(not work.exists(), f"A migration is pending at {work}. Close any running migration and use --recover.")
    require(args.archive and args.archive.is_file(), "Pass --archive with the new QuestRelay_Addon.zip.")
    if args.check:
        with tempfile.TemporaryDirectory() as scratch:
            moves = plan(client, Path(scratch), work / "originals", args.archive)
            for source, target in moves:
                if source.is_relative_to(client):
                    checked_path(client, source)
                checked_path(client, target)
            print(f"Validated {len(moves)} file or directory moves. No game files changed.")
        return

    backup = client / ("QuestRelay-migration-backup-" + datetime.now().strftime("%Y%m%d-%H%M%S-%f"))
    work.mkdir()
    try:
        (work / "migration-v1").touch()
        moves = plan(client, work / "stage", work / "originals", args.archive)
        journal = [[str(checked_path(client, p).relative_to(client)) for p in pair] for pair in moves]
        (work / "moves.json").write_text(json.dumps(journal, indent=2), encoding="utf-8")
        checkpoint(work, -1)
        for index, (source, target) in enumerate(moves):
            checkpoint(work, index)
            move(source, target)
        work.rename(backup)
    except BaseException:
        if (work / "step").exists():
            recover(client, work)
        elif work.exists():
            shutil.rmtree(work)
        raise
    print(f"Installed the Quest Relay addons. Original addons and changed player files are backed up in {backup / 'originals'}.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, BadZipFile, subprocess.SubprocessError) as error:
        sys.exit(str(error))
