import { useId } from "react";
import type { Dataset, Quest } from "../core/types";
import rewardIcons from "../data/reward-item-icons.json";
import rewardItemAtlas from "../data/reward-items.webp";
import tooltips from "../data/reward-item-tooltips.json";
import { RewardMoney } from "./RewardMoney";

interface ItemTooltip {
  name: string;
  quality: number;
  lines: { text: string; right?: string; tone?: string }[];
  sellCopper?: number;
  source?: string;
}

const details: Record<string, ItemTooltip | undefined> = tooltips;
const qualities = ["Poor", "Common", "Uncommon", "Rare", "Epic", "Legendary", "Artifact", "Heirloom"];

function RewardItemIcon({ itemId }: { itemId: number }) {
  const tiles: Record<string, number | undefined> = rewardIcons.items;
  const tile = tiles[itemId];
  if (tile == null) return null;
  const { columns, rows } = rewardIcons;
  const x = (tile % columns) * 100 / Math.max(1, columns - 1);
  const y = Math.floor(tile / columns) * 100 / Math.max(1, rows - 1);
  return <span className="quest-reward-item-icon" aria-hidden="true" style={{
    backgroundImage: `url("${rewardItemAtlas}")`,
    backgroundSize: `${columns * 100}% ${rows * 100}%`,
    backgroundPosition: `${x}% ${y}%`,
  }} />;
}

function RewardItemCard({ id, name, count }: { id: number; name?: string; count: number }) {
  const titleId = useId();
  const item = details[id];
  return (
    <article className="reward-item-card" data-quality={item?.quality} aria-labelledby={titleId}>
      <header>
        <RewardItemIcon itemId={id} />
        <div>
          <h3 id={titleId}>{item?.name ?? name ?? `Item ${id}`}</h3>
          {item && <span className="reward-item-quality">{qualities[item.quality]}</span>}
        </div>
        {count > 1 && <span className="reward-item-count">×{count}</span>}
      </header>
      {item && <>
        <div className="reward-item-stats">
          {item.source === "classic" && <p className="reward-item-source">Classic reference · Forever stats unverified</p>}
          {item.lines.map((line, index) => (
            <div className="reward-item-line" key={index} data-tone={line.tone}>
              <span>{line.text}</span>{line.right && <span>{line.right}</span>}
            </div>
          ))}
        </div>
        {item.sellCopper != null && item.sellCopper > 0 && (
          <footer>Unit sell price <RewardMoney copper={item.sellCopper} /></footer>
        )}
      </>}
    </article>
  );
}

export default function QuestRewardItems({ items, catalog }: { items: Quest["rewardItems"]; catalog: Dataset["items"] }) {
  return <>{[false, true].map(choice => {
    const group = items.filter(item => item.choice === choice);
    if (!group.length) return null;
    const label = choice ? "Choose one" : "Guaranteed items";
    return (
      <div key={label} role="group" aria-label={label}>
        <span className="eyebrow">{label}</span>
        <div className="reward-item-grid">
          {group.map(({ id, count }) => <RewardItemCard key={id} id={id} count={count} name={catalog[id]?.name} />)}
        </div>
      </div>
    );
  })}</>;
}
