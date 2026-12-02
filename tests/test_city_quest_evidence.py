import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from forever_city_quests import apply, eligible_receipt, expected_rewards, matches, packet_direct


class CityQuestReceipts(unittest.TestCase):
    def test_combined_city_net_receipt_is_checked_once_per_recipient(self):
        expected = expected_rewards({68: 150, 76: 75, 2787: 150}, 67)
        self.assertEqual(expected, {67: 56.25, 68: 168.75, 76: 112.5, 81: 56.25, 530: 56.25, 2787: 150})
        observed = {67: 56, 68: 169, 76: 112, 81: 56, 530: 56, 2787: 150}
        gains = [{"factionId": faction, "change": amount, "to": 9000 + amount} for faction, amount in observed.items()]
        self.assertTrue(matches({"rep": gains}, expected, 67))
        for invalid in [gains[:-1], gains + [gains[0]], [{**gains[0], "to": 21056}, *gains[1:]],
                        [{**gains[0], "bonus": 1}, *gains[1:]], [*gains[:-1], {**gains[-1], "change": 187}]]:
            self.assertFalse(matches({"rep": invalid}, expected, 67))

    def test_only_side_eligible_ordinary_character_receipts(self):
        q = {"races": 16, "level": 26}
        ordinary = {"race": "Scourge", "level": 28, "faction": "Horde", "repFrom": "event", "sources": 1}
        self.assertTrue(eligible_receipt(ordinary, q, 67))
        for changes in [{"faction": "Alliance"}, {"race": "Orc"}, {"diplomat": 1},
                        {"race": "Human"}, {"repFrom": "comparison"}, {"level": None}]:
            self.assertFalse(eligible_receipt({**ordinary, **changes}, q, 67))

    def test_conflicting_tiers_or_identity_do_not_enter_the_manifest(self):
        q = {"name": "Old Fire-Eye", "level": 26, "minLevel": 20, "races": 16}
        p = {"title": q["name"], "level": 26, "minLevel": 20, "sources": 1, "raceMask": "10",
             "rewards": {"reputation": [{"factionId": 68, "tier": 6}]}}
        amounts = [0, 10, 25, 50, 75, 100, 150]
        for changes in [{"raceMask": "01"}, {"title": "Similar title"}, {"flags": 0x1000},
                        {"rewards": {"reputation": [{"factionId": 68, "tier": 5}]}},
                        {"rewards": {"reputation": [{"factionId": 68, "tier": 6, "override": 1}]}}]:
            self.assertIsNone(packet_direct({"a": p, "b": {**p, **changes}}, q, amounts))

    def test_rebuild_keeps_direct_faction_and_never_swallows_unreviewed_losses(self):
        rows = [{"faction": 530, "amount": 56}, {"faction": 2787, "amount": 150}]
        apply(95140, rows)
        self.assertEqual(next(r for r in rows if r["faction"] == 67), {"faction": 67, "amount": 56.25, "standingBelow": 21000})
        self.assertEqual(rows.count({"faction": 2787, "amount": 150}), 1)
        copy = [r.copy() for r in rows]
        apply(95140, copy)
        self.assertEqual(copy, rows)
        with self.assertRaises(ValueError):
            apply(95140, [*rows, {"faction": 87, "amount": -500}])
