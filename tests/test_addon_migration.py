"""Exercise the standalone player migration against a disposable game installation."""
from contextlib import redirect_stdout
import importlib.util
import io
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "migrate-addon.py"
spec = importlib.util.spec_from_file_location("migrate_addon", SCRIPT)
migration = importlib.util.module_from_spec(spec)
spec.loader.exec_module(migration)


def files_for(prefix):
    return {
        f"{prefix}_Guide/{prefix}_Guide.toc": f"## SavedVariables: {prefix}DB, {prefix}ProfileJSON\nCore.lua\nProfile.lua\n",
        f"{prefix}_Guide/Core.lua": "-- guide\n",
        f"{prefix}_Guide/Profile.lua": "-- profile\n",
        f"{prefix}_Data/{prefix}_Data.toc": f"## Title: {prefix} Data\nGuides.lua\n",
        f"{prefix}_Data/Guides.lua": f'{prefix}DataVersion = "1"\n{prefix}Active = "Café {prefix}DB"\n{prefix}Guides = {{}}\n',
    }


class PlayerMigrationTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        base = Path(temp.name).resolve()
        self.client = base / "_forever_"
        self.addons = self.client / "Interface" / "AddOns"
        self.archive = base / "QuestRelay_Addon.zip"
        for name, body in files_for("Previous").items():
            file = self.addons / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(body, "utf-8")
        with ZipFile(self.archive, "w") as zipfile:
            for name, body in files_for("QuestRelay").items():
                zipfile.writestr(name, body)
        self.account = self.client / "WTF" / "Account" / "Example"
        self.character = self.account / "Realm" / "Player"
        for directory in (self.account, self.character):
            saved = directory / "SavedVariables"
            saved.mkdir(parents=True)
            for extension in (".lua", ".lua.bak"):
                (saved / ("Previous_Guide" + extension)).write_bytes(
                    b'PreviousDB = { name = "PreviousDB", text = [=[PreviousDB]=] }\r\n'
                    b'PreviousProfileJSON = "{}"\r\n')
        (self.character / "AddOns.txt").write_bytes(b"\xef\xbb\xbfPrevious_Guide: enabled\r\nOther: disabled\r\nPrevious_Data: disabled\r\n")
        self.before = self.snapshot()

    def snapshot(self):
        return {path.relative_to(self.client): path.read_bytes()
                for path in self.client.rglob("*") if path.is_file()}

    def run_tool(self, *options):
        args = [str(SCRIPT), str(self.client), "--archive", str(self.archive), *options]
        with patch.object(sys, "argv", args), patch.object(migration, "close_apps"), redirect_stdout(io.StringIO()):
            migration.main()

    def test_upgrades_without_changing_route_names_settings_or_backup_bytes(self):
        self.run_tool("--check")
        self.assertEqual(self.snapshot(), self.before)
        self.run_tool()
        self.assertFalse((self.addons / "Previous_Guide").exists())
        self.assertFalse((self.addons / "Previous_Data").exists())
        guide = (self.addons / "QuestRelay_Data/Guides.lua").read_text("utf-8")
        self.assertIn('QuestRelayActive = "Café PreviousDB"', guide)
        self.assertIn("QuestRelayGuides = {}", guide)
        for directory in (self.account, self.character):
            for extension in (".lua", ".lua.bak"):
                text = (directory / "SavedVariables" / ("QuestRelay_Guide" + extension)).read_bytes()
                self.assertIn(b'QuestRelayDB = { name = "PreviousDB", text = [=[PreviousDB]=] }', text)
                self.assertIn(b'QuestRelayProfileJSON = "{}"\r\n', text)
        self.assertEqual((self.character / "AddOns.txt").read_bytes(),
                         b"\xef\xbb\xbfQuestRelay_Guide: enabled\r\nOther: disabled\r\nQuestRelay_Data: disabled\r\n")
        backup, = self.client.glob("QuestRelay-migration-backup-*")
        for name, contents in self.before.items():
            self.assertEqual((backup / "originals" / name).read_bytes(), contents)

    def test_mixed_data_is_preserved_and_failure_rolls_back(self):
        conflict = self.account / "SavedVariables/QuestRelay_Guide.lua"
        conflict.write_bytes(b"independent player data")
        before_conflict = self.snapshot()
        with self.assertRaisesRegex(ValueError, "Both installations"):
            self.run_tool()
        self.assertEqual(self.snapshot(), before_conflict)
        conflict.unlink()
        move = migration.move
        def fail_new_data(source, target):
            if target == self.addons / "QuestRelay_Data":
                raise OSError("blocked file")
            move(source, target)
        with patch.object(migration, "move", fail_new_data), self.assertRaisesRegex(OSError, "blocked"):
            self.run_tool()
        self.assertEqual(self.snapshot(), self.before)
        self.run_tool("--check")

    def test_recovers_after_interruption_between_renames(self):
        work = self.client / migration.PENDING
        work.mkdir()
        (work / "migration-v1").touch()
        moves = migration.plan(self.client, work / "stage", work / "originals", self.archive)
        journal = [[str(path.relative_to(self.client)) for path in move] for move in moves]
        (work / "moves.json").write_text(migration.json.dumps(journal), "utf-8")
        for index, (source, target) in enumerate(moves[:5]):
            migration.checkpoint(work, index)
            migration.move(source, target)
        self.run_tool("--recover")
        self.assertEqual(self.snapshot(), self.before)


if __name__ == "__main__":
    unittest.main()
