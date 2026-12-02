import { expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { replayRewards } from "./replayRewards";

it("replays only attainable XP from historical guides and keeps level-cap hand-ins and fees", async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  const world = await loadDataset().finally(() => vi.unstubAllGlobals());
  const base = { zone: 1519, zoneName: "Stormwind", questId: 7791, title: "Turn in: A Donation of Wool" };
  const steps = [
    { ...base, id: "last", kind: "turnin" as const, detail: "Reward: 650 XP · Pay 3s", xp: 650, level: 59 },
    { ...base, id: "farm", kind: "kill" as const, xp: 1000, level: 60 },
    { ...base, id: "run", kind: "dungeon" as const, xp: 3000, questRewards: [{ id: 61, name: "Delivery", money: -300, xp: 500 }] },
    { ...base, id: "wool", kind: "turnin" as const, xp: 650, detail: "Reward: 650 XP" },
  ];
  const near = { level: 59, xp: world.meta.xpTable[59] - 2 };
  const ledger = replayRewards(steps, world, near);
  expect(ledger.steps.map(step => step.xp ?? 0)).toEqual([2, 0, 0, 0]);
  expect(ledger.rewards.map(reward => reward.xp)).toEqual([2, 0, 0]);
  expect(ledger.totals).toMatchObject({ xp: 2, handins: 3, fees: 300 });
  expect(ledger.steps.map(step => step.detail)).toEqual(["Pay 3s", undefined, undefined, undefined]);
  expect(steps[0].xp).toBe(650);
  const alreadyCapped = replayRewards(steps.slice(2), world, {level: 60, xp: 0});
  expect(alreadyCapped.totals).toMatchObject({ xp: 0, handins: 2, fees: 300 });
  expect(alreadyCapped.rewardXp).toBe(0);
});
