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
