import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from forever_diplomat import apply, clean, fits


class DiplomatReceipts(unittest.TestCase):
    def setUp(self):
        self.rewards = [{"faction": 369, "amount": 100}, {"faction": 169, "amount": 50, "standingBelow": 21000}]
        self.quest = {"level": 45, "minLevel": 40, "reputationRewards": self.rewards}
        self.event = {"repFrom": "event", "race": "Skyborne", "level": 47, "sources": 1, "diplomat": 5,
                      "rep": [{"factionId": 369, "change": 110, "to": 3000}, {"factionId": 169, "change": 55, "to": 21035}]}

    def test_rejects_duplicate_or_partial_factions_and_unrelated_bonuses(self):
        self.assertIsNotNone(clean(self.event, self.quest, True))
        first, second = self.event["rep"]
        for changes in [{"rep": [first]}, {"rep": [first, first]}, {"rep": [first, dict(second, bonus=1)]},
                        {"repFrom": "comparison"}, {"race": "Human"}, {"diplomat": 6}, {"level": 10}]:
            self.assertIsNone(clean({**self.event, **changes}, self.quest, True))
        self.assertIsNone(clean(self.event, self.quest, False))

    def test_checks_pre_reward_rank_and_never_bonuses_a_signed_loss(self):
        rank, rows = clean(self.event, self.quest, True)
        self.assertTrue(fits(rows, self.rewards, rank))
        self.assertFalse(fits(rows, self.rewards, 0))
        rows[169]["to"] = 21055
        self.assertFalse(fits(rows, self.rewards, rank))
        rewards = [{"faction": 369, "amount": 100}, {"faction": 87, "amount": -500}]
        apply(1, rewards, {1: {369: 100, 87: -500}})
        self.assertEqual(rewards, [{"faction": 369, "amount": 100, "diplomat": True}, {"faction": 87, "amount": -500}])
        with self.assertRaises(ValueError):
            apply(1, rewards, {1: {369: 150, 87: -500}})
