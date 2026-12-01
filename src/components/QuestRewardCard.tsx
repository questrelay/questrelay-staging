import { questXpFactor } from "../core/data";
import { formatMoney, formatXp } from "../core/guide";
import type { Dataset, GuideStep } from "../core/types";
import { Badge } from "./ui";

/** The rewards for the quest behind the focused step, if it has one. */
export function QuestRewardCard({ dataset, step, level }: { dataset: Dataset; step: GuideStep | null; level: number }) {
  const quest = step?.questId ? dataset.questById.get(step.questId) : undefined;
  if (!step || !quest) return null;

  const xp = Math.round(quest.xp * questXpFactor(level, quest.level));
  const reputations = quest.reputationRewards ?? [];
  const rewardItems = quest.rewardItems ?? [];
  const choice = rewardItems.some((item) => item.choice);
  const items = rewardItems.map((item) => ({
    ...item,
    name: dataset.items[String(item.id)]?.name ?? `Item ${item.id}`,
  }));

  return (
    <section className="card quest-rewards-card" aria-label="Selected quest rewards" tabIndex={0}>
      <div className="card-head">
        <div>
          <span className="eyebrow">Selected quest</span>
          <h2>{quest.name}</h2>
        </div>
        <Badge tone="blue">Level {quest.level}</Badge>
      </div>

      <div className="quest-reward-stats">
        <div>
          <span>XP</span>
          <strong>{formatXp(xp)}</strong>
        </div>
        <div>
          <span>Gold</span>
          <strong className={quest.rewardMoney < 0 ? "quest-reward-negative" : ""}>
            {quest.rewardMoney !== 0 ? formatMoney(quest.rewardMoney) : "—"}
          </strong>
        </div>
        <div>
          <span>Reputation</span>
          <strong>
            {reputations.length
              ? reputations.map((reward) => {
                  const faction = dataset.factionById.get(reward.faction)?.name ?? `Faction ${reward.faction}`;
                  return (
                    <small key={reward.faction} className={reward.amount < 0 ? "quest-reward-negative" : ""}>
                      {reward.amount > 0 ? "+" : ""}
                      {reward.amount.toLocaleString()} {faction}
                    </small>
                  );
                })
              : "—"}
          </strong>
        </div>
      </div>

      <div className="quest-reward-items">
        <span className="eyebrow">Items{choice ? " · choose one" : ""}</span>
        {items.length ? (
          <div className="quest-reward-item-list">
            {items.map((item) => (
              <div key={`${item.id}-${item.choice ? "choice" : "fixed"}`} className="quest-reward-item">
                <strong>{item.name}</strong>
                <span>
                  {item.count > 1 ? `×${item.count}` : ""}
                  {item.choice ? " choice" : ""}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted small">No item rewards.</p>
        )}
      </div>
    </section>
  );
}
