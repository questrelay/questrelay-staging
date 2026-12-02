"""Forever client ItemSparse 1.60.1.71091 MinFactionID/MinReputation.
The Forever Merchant's Favor vendor list records 1,200 currency 3402 for each
license (270887/270888); m_vendor_stock records stock, not the purchase price.
"""
# Reagent Bot and Repair Bot are deployed at a campfire using Engineering.
# https://www.wowhead.com/forever/item=279949/repair-bot
CAMP_BOTS = {242498, 254695}

OFFERS = {
    13724: {"faction": 529, "points": 3000},   # Enriched Manna Biscuit
    22014: {"faction": 529, "points": 9000},   # Hallowed Brazier
    270887: {"faction": 2587, "points": 9000, "merchantsFavor": 1200},
    270888: {"faction": 2586, "points": 9000, "merchantsFavor": 1200},
}


def apply_item(item):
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
