import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { GuideStep, ReputationState } from "../core/types";
import { FarmStanding } from "./FarmStanding";

const target = { faction: 21, name: "Booty Bay", points: 9000 };
const snapshot = { id: 21, name: "Booty Bay", standing: 5, value: 8995, min: 3000, max: 9000 };

function render(goal: GuideStep["reputationTarget"], reputations: ReputationState[] | null) {
  return renderToStaticMarkup(createElement(FarmStanding, {
    target: goal,
    profile: reputations && { source: "addon", reputations },
  }));
}

describe("current farm standing", () => {
  it("labels synced and target points in their respective ranks", () => {
    const output = render(target, [snapshot]);
    expect(output).toContain("Booty Bay");
    expect(output).toContain("Last synced Friendly 5,995");
    expect(output).toContain("Target Honored");
    expect(render({ ...target, points: -2995 }, [])).toContain("Target Unfriendly 5");
  });

  it("distinguishes an unknown faction from a synced neutral standing", () => {
    expect(render(target, [{ ...snapshot, id: 470 }])).toContain("Standing not synced");
    expect(render(target, [{ ...snapshot, id: 470 }])).not.toContain("rep left");
    expect(render(target, [{ ...snapshot, standing: 4, min: 0, max: 3000, value: 0 }])).toContain("Last synced Neutral");
  });

  it("shows exactly how much reputation remains across ranks or after reaching the goal", () => {
    const goal = { ...target, points: 9001 };
    expect(render(goal, [{ ...snapshot, value: 5231 }])).toContain("3,770 rep left");
    expect(render(goal, [{ ...snapshot, value: 9005 }])).toContain("0 rep left");
  });

  it("stays hidden without a matching profile or an exported target", () => {
    expect(render(undefined, [snapshot])).toBe("");
    expect(render(target, null)).toBe("");
  });
});
