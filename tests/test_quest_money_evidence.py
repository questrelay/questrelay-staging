import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from forever_quest_money import verified_payout


class QuestMoneyEvidence(unittest.TestCase):
    def test_requires_matching_positive_server_quotes_and_honors_conflicting_receipts(self):
        quest = {"name": "The Scrimshank Redemption", "level": 48, "minLevel": 39}
        packet = {"title": quest["name"], "level": 48, "minLevel": 39, "sources": 1, "rewards": {"money": 6600}}
        quotes = {"70959": packet, "71139": packet}
        matching = [("71139", {"money": 6600, "sources": 1})]
        self.assertEqual(verified_payout(quest, 0, quotes, matching), (6600, ["71139"]))
        self.assertEqual(verified_payout(quest, 10000, quotes, []), (6600, []))
        self.assertIsNone(verified_payout(quest, 0, {"71139": packet}, matching))
        self.assertIsNone(verified_payout(quest, 0, quotes, matching + [("71091", {"money": 0, "sources": 1})]))
        self.assertIsNone(verified_payout(quest, -10, quotes, matching))
        for change in [{"title": "Another quest"}, {"minLevel": 1}, {"rewards": {}}, {"rewards": {"money": 0}},
                       {"rewards": {"money": 100}}, {"sources": 0}, {"objectives": [{"typeId": 8, "amount": 300000}]}]:
            self.assertIsNone(verified_payout(quest, 0, {**quotes, "71139": {**packet, **change}}, matching))
