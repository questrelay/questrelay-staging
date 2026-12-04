"""Forever client ItemSparse 1.60.1.71091 MinFactionID/MinReputation.
The Forever Merchant's Favor vendor list records 1,200 currency 3402 for each
license (270887/270888); m_vendor_stock records stock, not the purchase price.
"""
import csv
from collections import defaultdict
from functools import cache
from pathlib import Path


@cache
def recorded_lots():
    result = defaultdict(dict)
    with Path(__file__).with_name("forever-vendor-prices.csv").open(encoding="utf-8", newline="") as source:
        for row in csv.DictReader(source):
            result[int(row["item"])][int(row["npc"])] = int(row["lot_copper"]), int(row["lot_units"])
    return result


# Reagent Bot and Repair Bot are deployed at a campfire using Engineering.
# https://www.wowhead.com/forever/item=279949/repair-bot
CAMP_BOTS = {242498, 254695}

# ItemSparse.VendorStackCount in both 1.60.1.70862 and 1.60.1.71091.
# These are purchase lots, independent of inventory stack limits.
VENDOR_PACKS = dict.fromkeys((
    117, 159, 414, 422, 1179, 1205, 1708, 2070, 3371, 3372, 4536, 4540,
    4541, 4542, 4604, 4605, 4606, 6887, 8529, 8932, 13724, 17119,
), 5)
VENDOR_PACKS.update({15997: 100, 18042: 100, 18802: 3})

OFFERS = {
    13724: {"faction": 529, "points": 3000},   # Enriched Manna Biscuit
    22014: {"faction": 529, "points": 9000},   # Hallowed Brazier
    270887: {"faction": 2587, "points": 9000, "merchantsFavor": 1200},
    270888: {"faction": 2586, "points": 9000, "merchantsFavor": 1200},
}


# Full standard lot price in copper. Forever ItemSparse 71139 (BuyPrice and
# VendorStackCount) and VMaNGOS item_template agree for these items.
VENDOR_LOT_COPPER = {159: 25, 2686: 50, 18629: 500000, 18663: 1500000, 18670: 500000, 18687: 1500000, 18802: 60000}


@cache
def recorded_standing_lots():
    result = defaultdict(list)
    with Path(__file__).with_name("forever-vendor-standing-prices.csv").open(encoding="utf-8", newline="") as source:
        for row in csv.DictReader(source):
            result[int(row["item"])].append(tuple(int(row[k]) for k in ("npc", "faction", "lot_units", "standing", "lot_copper")))
    return result


def apply_item(item, npcs):
    if item["id"] in (18687, 18802):
        # Forever ItemSparse: quest-bound stardust and bind-on-pickup disguise.
        item["auctionRestricted"] = True
    if item["id"] in VENDOR_LOT_COPPER:
        item["vendorLotCopper"] = VENDOR_LOT_COPPER[item["id"]]
    elif offers := recorded_lots().get(item["id"]):
        sellers = sorted(s["id"] for s in item["sources"] if s["type"] == "vendor" and s.get("locations")
                         and not s.get("maxCount") and s["id"] in offers)
        if sellers:
            # Never transfer an observed price or payment method to another merchant.
            prices = {offers[npc] for npc in sellers}
            if len(prices) != 1:
                raise ValueError(f"Conflicting base lot for item {item['id']}")
            copper, units = prices.pop()
            item.update(vendorLotCopper=copper, vendorCopperSellers=sellers)
            if units > 1:
                item["vendorPackSize"] = units
            if item["id"] in VENDOR_PACKS and VENDOR_PACKS[item["id"]] != units:
                raise ValueError(f"Conflicting vendor lot size for item {item['id']}")
    if item["id"] in VENDOR_PACKS:
        item["vendorPackSize"] = VENDOR_PACKS[item["id"]]
    if quotes := recorded_standing_lots().get(item["id"]):
        eligible = {s["id"] for s in item["sources"] if s["type"] == "vendor" and s.get("locations") and not s.get("maxCount")}
        for npc, faction, units, rank, copper in quotes:
            if npc not in eligible or npcs.get(str(npc), {}).get("reputationFaction") != faction:
                continue
            if (recorded_lots()[item["id"]].get(npc) != (item.get("vendorLotCopper"), units)
                    or units != item.get("vendorPackSize", 1) or not 0 < copper < item["vendorLotCopper"]):
                raise ValueError(f"Standing price conflicts with the verified base lot for {item['id']} at {npc}")
            item.setdefault("vendorStandingLots", {}).setdefault(npc, {})[rank] = copper
    offer = OFFERS.get(item["id"])
    if offer:
        item["vendorRequirements"] = offer
    if item["id"] == 13724:
        # The spell-name match for a food effect is not a crafting recipe.
        # These unbound Argent Dawn biscuits can be traded for the hand-in.
        item["crafted"] = False


def apply_quest(quest):
    if quest["id"] not in (95816, 95819):
        return
    # Quest text and provided item tooltip for both Sign Me Up! quests.
    quest["itemOnAccept"] = 270896
    quest["requiredParcel"] = quest["sourceItem"]
    forms = next(o for o in quest["objectives"] if o["target"] == 270897)
    forms.update(bagContainer=270896, actionTitle="Sign the Massive Pile of Forms",
                 instruction="Use the Massive Pile of Forms in your bags to complete the paperwork.")
