import { reputationStanding } from "../core/guide";
import { CLASSIC_RANK_START } from "../core/reputationSources";
import type { CharacterProfile, GuideStep } from "../core/types";

function standingText(points: number): string {
  const rank = Math.max(1, CLASSIC_RANK_START.filter(start => points >= start).length);
  const { label } = reputationStanding(rank);
  const earned = points - CLASSIC_RANK_START[rank - 1];
  return earned > 0 ? `${label} ${earned.toLocaleString()}` : label;
}

export function FarmStanding({ target, profile }: {
  target: GuideStep["reputationTarget"];
  profile: Pick<CharacterProfile, "source" | "reputations"> | null;
}) {
  if (!profile || !target) return null;
  const snapshot = profile.source === "addon" ? profile.reputations?.find(rep => rep.id === target.faction) : undefined;
  const hasStanding = snapshot && Number.isFinite(snapshot.value);
  const current = hasStanding ? `Last synced ${standingText(snapshot.value)}` : "Standing not synced";
  return <span className="farm-standing">
    {snapshot?.name || target.name} · {current} · Target {standingText(target.points)}
    {hasStanding && ` · ${Math.max(0, target.points - snapshot.value).toLocaleString()} rep left`}
  </span>;
}
