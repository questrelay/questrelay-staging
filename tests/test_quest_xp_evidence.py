"""Regression checks for the Forever quest-XP evidence gate."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import forever_quest_xp as xp


class QuestRewardEvidenceTests(unittest.TestCase):
    def test_only_full_xp_receipts_can_corroborate_a_base(self):
        def row(level, value, **conditions):
            return ("build", {"level": level, "xp": value, "sources": 1, **conditions})
        samples = [row(44, 100), row(45, 100), row(55, 103), row(56, 80), row(60, 0),
                   row(50, 0, xpDisabled=True), row(50, 0, maxLevel=True), row(50, 0, sources=0)]
        self.assertEqual(xp.receipts_for(samples, 45, 51), [("build", 45, 100), ("build", 55, 103)])

    def test_all_full_level_receipts_must_fit_and_one_must_overlap_the_query_build(self):
        self.assertTrue(xp.supports(11900, [("b", 51, 11900), ("c", 51, 12257)], {"b", "c"}))
        self.assertFalse(xp.supports(11900, [("a", 51, 11900)], {"b", "c"}))
        self.assertFalse(xp.supports(11900, [("b", 51, 11900), ("c", 51, 6100)], {"b", "c"}))
        self.assertFalse(xp.supports(0, [], {"b", "c"}))

    def test_extractor_preserves_an_observation_or_a_new_source_value(self):
        evidence = xp.load()
        record = evidence[7064]
        table = [0] * 10
        tier = int(record["tier"])
        table[tier] = int(record["table_base"])
        quest = {"id": 7064, "name": record["name"], "level": 51, "xp": 6100}
        for overrides, observed, table_change, expected in [
            ({}, False, 0, 11900), ({}, True, 0, 6100), ({"xp": 9800}, False, 0, 9800),
            ({"name": "New title"}, False, 0, 6100), ({"level": 52}, False, 0, 6100),
            ({}, False, 1, 6100),
        ]:
            candidate = {**quest, **overrides}
            changed = table.copy()
            changed[tier] += table_change
            xp.apply(candidate, observed, {51: changed}, evidence)
            self.assertEqual(candidate["xp"], expected)

    def test_independently_reviewed_and_unproven_rows_are_left_to_their_own_sources(self):
        evidence = xp.load()
        self.assertTrue(set(evidence).isdisjoint(xp.LIBRAMS | set(xp.forever_direct_exchanges.load())))
        self.assertNotIn(2953, evidence)  # No full-level receipt in a matching query build.
        self.assertNotIn(721, evidence)   # Packet-only discrepancy.
