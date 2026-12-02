# Riverglades quest reputation

Quest Relay uses the faction ID and the standard base reward from each Forever quest. This matters for routes with a reputation target. For example, returning the Alliance version of *Frazzlespark’s Crate* earns 10 Brotherhood of the Horse reputation. Its Horde counterpart pays 10 Orgrimmar reputation. Powderfuse quests such as *Smuggler’s Bargain* can contribute to either side’s route. [Alliance quest packet](https://efficient.games/wowf/quests/id95059) · [Horde quest packet](https://efficient.games/wowf/quests/id95062)

Of the 113 shipped Riverglades quests reviewed, 78 have a positive standard reputation award. The earlier catalog contained one of them. The other 35 have no declared positive reputation in the available packets. Each recorded positive reward appeared in five to eight client builds. The base values come from the Forever client’s positive `QuestFactionReward` row. [Raw quest packets](https://github.com/JIVESCORP/eg-link-output-wowf/tree/58ca87ef508e58bdf2b548f69d5609b75dd4bab7/data/wowf) · [Reward table, build 70938](https://wago.tools/db2/QuestFactionReward?build=1.60.1.70938) · [Reward table, build 71139](https://wago.tools/db2/QuestFactionReward?build=1.60.1.71139)

| Faction | Quests with positive rewards | Independently matched turn-ins |
| --- | ---: | ---: |
| Brotherhood of the Horse | 53 | 26 |
| Powderfuse | 16 | 4 |
| Bolder'ok Clan | 4 | 1 |
| Stormwind | 3 | 1 |
| Orgrimmar | 1 | 1 |
| Undercity | 1 | 0 |

A matching turn-in records a single unambiguous reputation gain for the declared faction and amount on a non-Human character within two levels of the quest. Thirty-three quests have such a receipt. Player bonuses, overlevel rewards and incidental reputation gains can change a particular turn-in. The records establish the standard award. [Recorded turn-ins](https://github.com/JIVESCORP/eg-link-output-wowf/blob/58ca87ef508e58bdf2b548f69d5609b75dd4bab7/data/wowf/1.60.1.71139/turn_ins.json) · [Reviewed quest/faction awards](../scripts/forever-riverglades-rewards.csv)

## Reproduce

Download `quests.enUS.json` and `turn_ins.json` from the linked recording snapshot, preserving the `data/wowf/<build>/` layout. Download the CSV exports of both linked client tables, then run from the repository root.

```sh
python scripts/forever_riverglades_rewards.py data/wowf QuestFactionReward-70938.csv QuestFactionReward-71139.csv --catalog public/data/forever/quests.json --out riverglades-rewards.csv
```
