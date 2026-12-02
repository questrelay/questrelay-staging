# Observed Forever quest rewards

The planner now counts both parts of *The Missing Shipment* as 50 Ratchet reputation each. *The Coldbringer’s Eye* contributes 150 Thunder Bluff and 300 Earthen Ring reputation. Characters can use these one-time turn-ins toward the corresponding goals. [Ratchet quest packets](https://efficient.games/wowf/quests/id892) · [Coldbringer quest packet](https://efficient.games/wowf/quests/id97196)

These awards were checked against the quest’s declared faction, reward tier or fixed value and recorded player turn-ins. For standard tiers, the positive `QuestFactionReward` client row maps tiers 1 through 6 to 10, 25, 50, 75, 100 and 150. Each listed quest has an unambiguous turn-in event for at least one declared faction. [Forever client reward table](https://wago.tools/db2/QuestFactionReward?build=1.60.1.71139) · [Versioned quest packets and turn-in records](https://github.com/JIVESCORP/eg-link-output-wowf/tree/58ca87ef508e58bdf2b548f69d5609b75dd4bab7/data/wowf)

| Quest | Standard reward | Build with a matching turn-in |
| --- | --- | --- |
| 890 and 892, The Missing Shipment | 50 Ratchet for each turn-in | 70862 for both, 71139 for 892 |
| 902, Samophlange | 150 Ratchet | 70862 |
| 92706, WANTED: Bruuz | 150 Ratchet | 70790 |
| 92753, Destruction in Deadmines | 100 Stormwind | 70888 |
| 95141, Report to Rog’mar | 75 Orgrimmar | 70938 |
| 95143, Finding Tan’jani | 10 Orgrimmar | 70938 |
| 96996, Your First Riding Galestrider | 25 to the character’s Skyborne faction | 70959 for Windshapers. The quest packet also declares 25 High Order. |
| 96997, A Steed in Death as They Were in Life | 25 Undercity | 70888 |
| 97196, The Coldbringer’s Eye | 150 Thunder Bluff and 300 Earthen Ring | 70888, 70959 and 71037 |

*Your First Riding Galestrider* is available only to High Order and Windshaper Skyborne. Seven packet builds specify the same race mask. The two factions have disjoint race eligibility in the client faction records. The planner applies the award for the character’s faction. [Riding quest](https://efficient.games/wowf/quests/id96996) · [Forever client factions](https://wago.tools/db2/Faction?build=1.60.1.71139)

Earlier builds can differ. Build 70450 recorded 10 Ratchet for quest 892. Two later builds record the current 50. *Lost in the Shadows* illustrates another discrepancy. Its packet specifies 100 each for Orgrimmar and Darkspear Trolls. Clean receipts record a net gain of 125 for each, including the gains shared with allied cities, which the planner already included. Records for *Southsea Freebooters* and *WANTED: Baron Longshore* contain multiple Ratchet changes in the same turn-in window. Those events cannot independently assign the individual payouts. [Build 70450](https://github.com/JIVESCORP/eg-link-output-wowf/blob/58ca87ef508e58bdf2b548f69d5609b75dd4bab7/data/wowf/1.60.1.70450/turn_ins.json) · [Build 71091](https://github.com/JIVESCORP/eg-link-output-wowf/blob/58ca87ef508e58bdf2b548f69d5609b75dd4bab7/data/wowf/1.60.1.71091/turn_ins.json)

Before this correction, the wider comparison outside Riverglades found 70 missing standard quest/faction entries and 26 differing amounts across the shipped catalog. This batch changes ten quests. Other candidates still need checks for version differences, faction restrictions, secondary gains and attribution. These checks compare one-time quest rewards. [Riverglades audit](riverglades-reputation.md) · [Reviewed quest IDs and amounts](../scripts/observed_quest_rewards.py)
