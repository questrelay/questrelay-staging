import { formatStandingPoints } from "../core/guide";
import type { CharacterProfile, GuideStep } from "../core/types";

export function FarmStanding({ target, profile }: {
  target: GuideStep["reputationTarget"];
  profile: Pick<CharacterProfile, "source" | "reputations"> | null;
}) {
  if (!profile || !target) return null;
  const snapshot = profile.source === "addon" ? profile.reputations?.find(rep => rep.id === target.faction) : undefined;
  const hasStanding = snapshot && Number.isFinite(snapshot.value);
  const current = hasStanding ? `Last synced ${formatStandingPoints(snapshot.value)}` : "Standing not synced";
  return <span className="farm-standing">
    {snapshot?.name || target.name} · {current} · Target {formatStandingPoints(target.points)}
    {hasStanding && ` · ${Math.max(0, target.points - snapshot.value).toLocaleString()} rep left`}
  </span>;
}
