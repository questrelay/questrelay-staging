import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from recorded_vendor_prices import item_rows, matching_build, ordinary_sellers, standing_quotes


class OrdinaryVendorEvidence(unittest.TestCase):
    def test_price_requires_this_merchants_matching_unlimited_cash_lot(self):
        regular = {"itemId": 3371, "stack": 5, "costs": {"5": 20, "6": 18}}
        first = ("1.60.1.71091", regular)
        latest = ("1.60.1.71139", regular)
        self.assertEqual(matching_build([latest, first], 3371, 5, 20), latest[0])
        self.assertIsNone(matching_build([first], 3371, 1, 20))
        self.assertIsNone(matching_build([first], 3371, 5, 18))
        for fields in [{"itemId": 3372}, {"stack": 1}, {"costItems": [{"currencyId": 3402, "amount": 1}]},
                       {"limited": True, "stockMax": 1}, {"costs": {"4": 21}}]:
            self.assertIsNone(matching_build([first, (latest[0], {**regular, **fields})], 3371, 5, 20))
        for recorded in [{"costs": {"6": 18}}, {"bartered": {"2": {"4": 20}}}]:
            self.assertIsNone(matching_build([(latest[0], {"itemId": 3371, "stack": 5, **recorded})], 3371, 5, 20))

    def test_exact_ordinary_rank_requires_consistent_price_and_verified_lot(self):
        def window(build, prices, **extra):
            return build, {"itemId": 3371, "stack": 5, "costs": prices, **extra}
        first, last = "1.60.1.70938", "1.60.1.71139"
        captures = [window(first, {"5": 20, "6": 18, "7": 17}),
                    window(last, {"6": 18, "7": 18}, bartered={"8": 15})]
        self.assertEqual(list(standing_quotes(captures, 3371, 5, 20)), [(6, 18, last)])
        self.assertEqual(list(standing_quotes(captures, 3371, 1, 20)), [])
        self.assertEqual(list(standing_quotes([window(last, {"6": 18})], 3371, 5, 20)), [])
        self.assertEqual(list(standing_quotes(captures + [window(last, {"6": 18}, costItems=[1])], 3371, 5, 20)), [])

    def test_only_current_unconditional_free_merchant_rows_are_eligible(self):
        with sqlite3.connect(":memory:") as db:
            db.executescript("""
                CREATE TABLE creature_template(entry, patch, npc_flags, gossip_menu_id, vendor_id);
                CREATE TABLE gossip_menu_option(menu_id, option_id, condition_id, box_money);
                CREATE TABLE npc_vendor(entry, item, condition_id, itemflags, maxcount);
                CREATE TABLE npc_vendor_template(entry, item, condition_id, itemflags, maxcount);
                INSERT INTO gossip_menu_option VALUES (1,3,0,0), (2,3,1,0), (3,3,0,10);
                INSERT INTO creature_template VALUES (10,0,4,1,5), (11,0,4,1,0), (11,2,4,2,0),
                        (12,0,4,1,0), (12,2,4,3,0), (13,0,4,1,5), (13,2,4,1,6), (14,0,0,1,0);
                INSERT INTO npc_vendor_template VALUES (5,90,0,0,0), (6,91,0,0,0);
                INSERT INTO npc_vendor VALUES (10,92,0,0,0), (10,93,1,0,0), (10,94,0,1,0),
                        (10,95,0,0,2), (11,92,0,0,0), (12,92,0,0,0), (14,92,0,0,0);
            """)
            self.assertEqual(ordinary_sellers(db), {(10, 90), (10, 92), (13, 91)})

    def test_later_valid_revert_and_removal_have_distinct_meanings(self):
        with tempfile.TemporaryDirectory() as tmp:
            base, hotfix = Path(tmp) / "base.csv", Path(tmp) / "hotfix.csv"
            base.write_text("ID,BuyPrice\n1,25\n2,10\n3,50\n", encoding="utf8")
            hotfix.write_text("RecordID,Status,PushID,BuyPrice\n1,1,30,40\n1,1,20,35\n2,1,15,80\n"
                              "2,3,25,0\n3,2,19,0\n4,1,14,30\n", encoding="utf8")
            rows = item_rows(base, hotfix)
            self.assertEqual({key: int(row["BuyPrice"]) for key, row in rows.items()}, {1: 40, 2: 10, 4: 30})


if __name__ == "__main__":
    unittest.main()
