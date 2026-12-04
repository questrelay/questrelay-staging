import { lazy, Suspense, useId, useRef, useState } from "react";
import { Gift, X } from "lucide-react";
import { questXpFactor, raceMaskIncludes } from "../core/data";
import { formatStandingPoints, formatXp, stepQuestIds } from "../core/guide";
import { questRewardAmount } from "../core/reputationSources";
import type { Dataset, GuideStep } from "../core/types";
import { RewardMoney } from "./RewardMoney";
import { Badge, Button } from "./ui";

const QuestRewardItems = lazy(() => import("./QuestRewardItems"));

function reputationAmount(amount: number): string {
  const low = Math.floor(amount).toLocaleString(), high = Math.ceil(amount).toLocaleString();
  if (Number.isInteger(amount)) return amount > 0 ? `+${low}` : low;
  return amount > 0 ? `+${low}–${high}` : `${low} to ${high}`;
}

export function QuestRewardsButton({ dataset, step, race, level, diplomatRank, xpLimit = Infinity, onOpen }: {
  dataset: Dataset; step: GuideStep; race: number; level: number; diplomatRank?: number; xpLimit?: number; onOpen: () => void;
}) {
  const [selected, setSelected] = useState<number>();
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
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
    <>
      <Button type="button" variant="ghost" size="sm" icon={<Gift size={15} />} aria-haspopup="dialog"
        onClick={event => {
          onOpen();
          event.currentTarget.focus({ preventScroll: true });
          dialog.current?.showModal();
          dialog.current?.scrollTo(0, 0);
          setOpen(true);
        }}>Quest rewards</Button>
      <dialog className="quest-rewards-dialog" aria-labelledby={titleId} ref={dialog} onClose={() => setOpen(false)}
        onClick={event => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}>
        <section className="card quest-rewards-card" aria-label="Selected quest rewards">
          <div className="card-head">
            <div>
              <h2 id={titleId}>Quest hand-in rewards</h2>
              {choices.length > 1 ? (
                <select className="select compact quest-reward-picker" aria-label="Quest rewards for" value={entry.id}
                  onChange={event => {
                    setSelected(Number(event.target.value));
                    dialog.current?.scrollTo(0, 0);
                  }}>
                  {choices.map(option => {
                    const sameName = choices.some(other => other.id !== option.id && other.name === option.name);
                    return <option key={option.id} value={option.id}>{sameName ? `${option.name} (#${option.id})` : option.name}</option>;
                  })}
                </select>
              ) : <strong className="quest-reward-name">{entry.name}</strong>}
            </div>
            <div className="quest-reward-actions">
              {quest && <Badge tone="blue">Level {quest.level}</Badge>}
              <button type="button" className="icon-button" aria-label="Close" onClick={() => dialog.current?.close()}>
                <X size={18} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="quest-reward-stats">
            <div>
              <span>XP</span>
              <strong>{formatXp(Math.min(xp, xpLimit))}</strong>
            </div>
            <div>
              <span>{money < 0 ? "Fee" : "Money"}</span>
              <strong className={money < 0 ? "quest-reward-negative" : ""}>
                {money ? <RewardMoney copper={money} /> : "—"}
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

          {open && items.length > 0 && (
            <Suspense fallback={<p className="muted small" role="status">Loading reward items…</p>}>
              <QuestRewardItems key={entry.id} items={items} catalog={dataset.items} />
            </Suspense>
          )}
          {!!quest?.rewardCurrencies?.length && <div role="group" aria-label="Currency">
            <span className="eyebrow">Currency</span>
            <div className="quest-reward-item-list">{quest.rewardCurrencies.map(currency => (
              <div key={currency.id} className="quest-reward-item">
                {currency.id === 515 && <img className="quest-reward-item-icon"
                  src={`${import.meta.env.BASE_URL}money-icons/darkmoon-prize-ticket.png`} alt="" width={32} height={32} />}
                <strong>{currency.name}</strong><span>×{currency.count}</span>
              </div>
            ))}</div>
          </div>}
          {quest && !items.length && !quest.rewardCurrencies?.length && <p className="muted small">No item rewards.</p>}
        </section>
      </dialog>
    </>
  );
}
