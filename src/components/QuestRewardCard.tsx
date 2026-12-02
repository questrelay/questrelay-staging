import { useState } from "react";
import { questXpFactor, raceMaskIncludes } from "../core/data";
import { formatMoney, formatStandingPoints, formatXp, stepQuestIds } from "../core/guide";
import { questRewardAmount } from "../core/reputationSources";
import type { Dataset, GuideStep } from "../core/types";
import { Badge } from "./ui";

function reputationAmount(amount: number): string {
  const low = Math.floor(amount).toLocaleString(), high = Math.ceil(amount).toLocaleString();
  if (Number.isInteger(amount)) return amount > 0 ? `+${low}` : low;
  return amount > 0 ? `+${low}–${high}` : `${low} to ${high}`;
}

export function QuestRewardCard({ dataset, step, race, level, diplomatRank, xpLimit = Infinity }: {
  dataset: Dataset; step: GuideStep; race: number; level: number; diplomatRank?: number; xpLimit?: number
}) {
  const [selected, setSelected] = useState<number>();
  const choices = [...stepQuestIds(step)].flatMap(id => {
    const quest = dataset.questById.get(id);
    const recorded = step.questRewards?.find(reward => reward.id === id);
    const name = quest?.name ?? recorded?.name;
    return name ? [{ id, name, quest, recorded }] : [];
  });
  const entry = choices.find(option => option.id === selected) ?? choices.find(option => option.recorded) ?? choices[0];
  if (!entry) return null;

  const { quest, recorded } = entry;
  const xp = level >= 60 ? 0 : recorded?.xp ?? (step.kind === "turnin" ? step.xp ?? 0 : undefined)
    ?? (quest ? Math.round(quest.xp * questXpFactor(level, quest.level)) : 0);
  const money = (entry.id === step.questId ? step.handInCopper : undefined) ?? recorded?.money ?? quest?.rewardMoney ?? 0;
  const items = quest?.rewardItems ?? [];
  const reputation = quest?.reputationRewards?.filter(reward => !reward.races || raceMaskIncludes(reward.races, race)) ?? [];
  const boosted = reputation.some(reward => questRewardAmount(reward, diplomatRank) > reward.amount);

  return (
    <section className="card quest-rewards-card" aria-label="Selected quest rewards" tabIndex={0}>
      <div className="card-head">
        <div>
          <span className="eyebrow">Quest hand-in rewards</span>
          {choices.length > 1 ? (
            <select className="select compact quest-reward-picker" aria-label="Quest rewards for" value={entry.id}
              onChange={event => setSelected(Number(event.target.value))}>
              {choices.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
            </select>
          ) : <h2>{entry.name}</h2>}
        </div>
        {quest && <Badge tone="blue">Level {quest.level}</Badge>}
      </div>

      <div className="quest-reward-stats">
        <div>
          <span>XP</span>
          <strong>{formatXp(Math.min(xp, xpLimit))}</strong>
        </div>
        <div>
          <span>{money < 0 ? "Fee" : "Money"}</span>
          <strong className={money < 0 ? "quest-reward-negative" : ""}>
            {money ? formatMoney(money) : "—"}
          </strong>
        </div>
        {quest && <div>
          <span>Reputation{boosted && ` · Diplomat +${diplomatRank! * 2}%`}</span>
          <strong>
            {reputation.length
              ? reputation.map((reward) => {
                  const faction = dataset.factionById.get(reward.faction)?.name ?? `Faction ${reward.faction}`;
                  return (
                    <small key={reward.faction} className={reward.amount < 0 ? "quest-reward-negative" : ""}>
                      {reputationAmount(questRewardAmount(reward, diplomatRank))} {faction}
                      {reward.standingBelow != null && ` (if below ${formatStandingPoints(reward.standingBelow)} at hand-in)`}
                    </small>
                  );
                })
              : "—"}
          </strong>
        </div>}
      </div>

      {[false, true].map(choice => {
        const group = items.filter(item => item.choice === choice);
        if (!group.length) return null;
        const label = choice ? "Choose one" : "Guaranteed items";
        return (
          <div key={label} className="quest-reward-items" role="group" aria-label={label}>
            <span className="eyebrow">{label}</span>
            <div className="quest-reward-item-list">
              {group.map(item => (
                <div key={item.id} className="quest-reward-item">
                  <strong>{dataset.items[item.id]?.name ?? `Item ${item.id}`}</strong>
                  {item.count > 1 && <span>×{item.count}</span>}
                </div>
              ))}
            </div>
          </div>
        );
      })}
      {quest && !items.length && <p className="muted small">No item rewards.</p>}
    </section>
  );
}
