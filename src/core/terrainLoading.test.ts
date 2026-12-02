import { afterEach, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { clearDatasetCache, loadDataset } from "./data";

afterEach(() => { clearDatasetCache(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it.each([404, 200])("keeps saved guides usable when terrain is missing or unreadable (HTTP %i)", async status => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (url: string) => url.endsWith("/terrain.bin")
    ? new Response("Invalid binary", { status }) : fetchForeverFixture(url));
  const dataset = await loadDataset();
  expect(dataset.terrain).toBeUndefined();
  expect(dataset.quests.length).toBeGreaterThan(4000);
});

it("shares file progress with a second caller while quests and terrain are still loading", async () => {
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const requests: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    requests.push(url);
    if (url.endsWith("/quests.json") || url.endsWith("/terrain.bin")) await waiting;
    return fetchForeverFixture(url);
  });
  const first = vi.fn(), second = vi.fn();
  const original = loadDataset(first);
  let repeat: Promise<Awaited<typeof original>> | undefined;
  try {
    await vi.waitFor(() => expect(first.mock.calls.some(([fraction]) => fraction > 0 && fraction < 1)).toBe(true));
    repeat = loadDataset(second);
    expect(second.mock.lastCall).toEqual(first.mock.lastCall);
  } finally {
    release();
    await original;
  }
  expect(await repeat).toBe(await original);
  expect(first.mock.lastCall).toEqual([1, "done"]);
  expect(second.mock.lastCall).toEqual([1, "done"]);
  expect(requests.length).toBe(new Set(requests).size);
});
