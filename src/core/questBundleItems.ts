import type { BundleItem, Dataset, GuideStep, Quest } from "./types";

// An already-produced quest item can stand in for its tool only when it
// satisfies the only objective using that tool.
export function bundleItem(quest: Quest, id: number, count: number): BundleItem {
  const uses = quest.objectives.filter(o => o.actionItems?.includes(id) || o.summonReagents?.includes(id));
  const o = uses.length === 1 && uses[0];
  return { id, count, ...(o && o.type === "item" && o.target && o.amount === 1 && count === 1 && { result: o.target }) };
}

export function savedBundleItems(world: Dataset, step: GuideStep): BundleItem[] | undefined {
  if (step.kind !== "use" || !step.shoppingItem) return;
  if (step.shoppingItem.bundleItems) return step.shoppingItem.bundleItems;
  const quest = world.questById.get(step.questId ?? 0);
  const box = quest?.suppliedBundle;
  if (!quest || !box || !("contents" in box) || box.contents.length < 2 || step.title !== `Open ${world.items[box.id]?.name}` ||
      !step.detail || step.shoppingItem.bagTarget !== 1) return;
  const names = step.detail.split(", ");
  const items = box.contents.filter(i => i.count === 1 && names.includes(world.items[i.id]?.name));
  if (items.length !== names.length || items[0]?.id !== step.shoppingItem.id ||
      !items.every((i, n) => world.items[i.id]?.name === names[n])) return;
  return items.map(i => bundleItem(quest, i.id, i.count));
}

export function validBundleItems(rows: unknown, first: unknown, target: unknown): rows is BundleItem[] {
  const positive = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n > 0;
  return Array.isArray(rows) && rows.length > 0 && rows.every(r => r && positive(r.id) && positive(r.count) &&
    (r.result === undefined || positive(r.result))) && rows[0].id === first && rows[0].count === target &&
    new Set(rows.map(r => r.id)).size === rows.length;
}

export function decodeBundleItems(field: string | undefined, first: number, target: number): BundleItem[] | undefined {
  if (!field) return;
  const rows = field.split(",").map(piece => {
    if (!/^\d+:\d+(?::\d+)?$/.test(piece)) throw new Error("Invalid quest box contents");
    const [id, count, result] = piece.split(":").map(Number);
    return { id, count, result };
  });
  if (!validBundleItems(rows, first, target)) throw new Error("Invalid quest box contents");
  return rows;
}
