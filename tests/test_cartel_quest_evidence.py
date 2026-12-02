import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from forever_cartel_quests import CARTEL, MEMBERS, confirmed_builds, family, payouts


class CartelReceipts(unittest.TestCase):
    def test_requires_all_six_changes_in_the_same_ordinary_turn_in(self):
        members = family([{
            "ID": faction, "ParentFactionID": 0 if faction == CARTEL else CARTEL,
            "ParentFactionMod_0": 1, "ParentFactionMod_1": 1 if faction == CARTEL else 0.5,
            "ParentFactionCap_0": 5 if faction == CARTEL else 7,
        } for faction in MEMBERS])
        awards = payouts(369, 100, members)
        gains = [{"factionId": r["faction"], "change": r["amount"], "to": 21049} for r in awards]
        entry = {"repFrom": "event", "race": "Troll", "level": 49, "sources": 1, "rep": gains}

        def confirmed(*receipts):
            return confirmed_builds([("71139", r) for r in receipts], {"71139"}, awards)

        self.assertEqual(confirmed(entry), {"71139"})
        for fields in [{"race": "Human"}, {"repFrom": "comparison"}, {"diplomat": 1}, {"rep": gains[:-1]},
                       {"rep": [gains[0], *gains[:-1]]}, {"rep": [*gains, *gains]}, {"rep": [{**gains[0], "bonus": 1}, *gains[1:]]}]:
            self.assertFalse(confirmed({**entry, **fields}))
        changed = [{**g, "change": 99} if g["factionId"] == 369 else g for g in gains]
        self.assertFalse(confirmed(entry, {**entry, "rep": changed}))
        above = [{**g, "to": 21050} if g["factionId"] == CARTEL else g for g in gains]
        self.assertFalse(confirmed(entry, {**entry, "rep": above}))
