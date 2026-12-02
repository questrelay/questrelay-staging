"""Keep external object-map positions and item-specific pickup evidence distinct."""
import runpy
import unittest
from pathlib import Path


audit = runpy.run_path(str(Path(__file__).resolve().parents[1] / "scripts/audit-loot-positions.py"))


class ObjectPositionEvidenceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.index = audit["read_object_evidence"]()

    def fields(self, key, items):
        return audit["object_evidence_fields"](self.index, key, items)

    def test_ore_map_is_exact_and_does_not_imply_unrelated_loot(self):
        key = ("object", 613764, 16651, 41.7, 75.3)
        mapped, source, contents, loot_source = self.fields(key, [259226])
        self.assertIn("object map", mapped)
        self.assertIn("/object/613764", source)
        self.assertIn("259226", contents)
        self.assertIn("/objects/613764/", loot_source)
        self.assertEqual(self.fields(key, [1]), (mapped, source, "", ""))
        for field, invalid in enumerate(("npc", 1, 11, 41.71, 75.31)):
            other = list(key)
            other[field] = invalid
            self.assertEqual(self.fields(tuple(other), [259226]), ("", "", "", ""))

    def test_recorded_openings_keep_group_status_and_source_build(self):
        for key, item, mode, build in (
            (("object", 623246, 16591, 44.26, 50.38), 266424, "solo", "71139"),
            (("object", 673206, 11, 62.28, 28.07), 280806, "group", "71037"),
            (("object", 587276, 16651, 31.65, 23.93), 255945, "solo", "70938"),
        ):
            position, url, loot, loot_url = self.fields(key, [item])
            self.assertIn(mode, position)
            self.assertIn(mode, loot)
            self.assertIn(f"{build}/loot.json", url)
            self.assertEqual(url, loot_url)

    def test_published_pouch_location_does_not_certify_contents(self):
        position, url, loot, loot_url = self.fields(("object", 423569, 45, 93.8, 71.4), [212347])
        self.assertIn("object map", position)
        self.assertIn("/object/423569", url)
        self.assertEqual((loot, loot_url), ("", ""))
