import { formatStandingPoints } from "../core/guide";
import type { CharacterProfile, GuideStep } from "../core/types";

type StandingSnapshot = Pick<CharacterProfile, "source" | "reputations" | "updatedAt">;

export function FarmStanding({ target, profile, opening }: {
  target: GuideStep["reputationTarget"];
  profile: StandingSnapshot | null;
  opening?: StandingSnapshot;
}) {
  if (!target || (!profile && !opening)) return null;
  const atStart = opening?.source === "addon" && (!profile || profile.source !== "addon" ||
    Date.parse(opening.updatedAt ?? "") > Date.parse(profile.updatedAt ?? ""));
  const capture = atStart ? opening : profile;
  const snapshot = capture?.source === "addon" ? capture.reputations?.find(rep => rep.id === target.faction) : undefined;
  const hasStanding = snapshot && Number.isFinite(snapshot.value);
  const current = hasStanding ? `${atStart ? "At guide start" : "Last synced"} ${formatStandingPoints(snapshot.value)}` : "Standing not synced";
  return <span className="farm-standing">
    {snapshot?.name || target.name} · {current} · Target {formatStandingPoints(target.points)}
    {hasStanding && ` · ${Math.max(0, target.points - snapshot.value).toLocaleString()} rep ${atStart ? "needed at start" : "left"}`}
  </span>;
}
