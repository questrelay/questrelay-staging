// Add certified, directed taxi-station approaches to the geometric mask produced
// by mount-terrain.py. Reuse the planner's actual path and floor selection.
// node scripts/mount-stations.mjs path/to/mask.bin public/data/forever
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { deflateSync, inflateSync } from "node:zlib";
import { loadOfflinePlanner } from "./offline-planner.mjs";

const [maskPath, directory] = process.argv.slice(2);
const server = await loadOfflinePlanner();
const readJSON = async (name) => JSON.parse(await readFile(join(directory, name + ".json"), "utf8"));
const buffer = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
try {
  const { TerrainRouter } = await server.ssrLoadModule("/src/core/terrain.ts");
  const { GroundMountTerrain } = await server.ssrLoadModule("/src/core/groundMountTerrain.ts");
  const { floorKey } = await server.ssrLoadModule("/src/core/terrainSearch.ts");
  const { CELL_YARDS, SURFACE, SWIM, BLOCKED } = await server.ssrLoadModule("/src/core/terrainGraph.ts");
  const base = await readFile(maskPath),
    graph = await readFile(join(directory, "terrain.bin"));
  assert.equal(base.subarray(0, 4).toString(), "QRM3");
  const mask = new GroundMountTerrain(buffer(base));
  // Offline sampling follows the same directed gate route and floor choices
  // that a generated guide draws. No candidate paths are expanded in workers.
  class StationSampler extends TerrainRouter {
    locate(point) {
      return this.ends(point, point)?.a;
    }

    eligibleYards(start, end) {
      if (!this.index.canReach(start.tile.map, start.area, end.area) || this.straight(start, end)) return 0;
      const walk = this.search.walk(start, end, true);
      const floors = walk && this.search.path(start, end, walk);
      if (!floors) return 0;
      let run = 0;
      let longest = 0;
      const dryGround = (floor) => (floor.flags & (SURFACE | SWIM | BLOCKED)) === SURFACE;
      for (let i = 1; i < floors.length; i++) {
        const from = floors[i - 1],
          to = floors[i];
        const dr = Math.abs(from.row - to.row),
          dc = Math.abs(from.col - to.col);
        const map = start.tile.map;
        if (
          (dr || dc) &&
          dr <= 1 &&
          dc <= 1 &&
          dryGround(from) &&
          dryGround(to) &&
          mask.permits(map, from.row, from.col) &&
          mask.permits(map, to.row, to.col) &&
          mask.permits(map, from.row, to.col) &&
          mask.permits(map, to.row, from.col)
        ) {
          run += dr && dc ? 14 : 10;
          longest = Math.max(longest, run);
        } else {
          run = 0;
        }
      }
      return Math.min(65535, Math.floor((longest * CELL_YARDS) / 10));
    }
  }
  const terrain = new StationSampler(
    buffer(graph),
    new Map((await readJSON("zones")).map((z) => [z.id, z])),
    mask,
  );
  const points = new Map();
  function gather(values) {
    if (!values || typeof values !== "object") return;
    if (values.zone && Number.isFinite(values.x) && Number.isFinite(values.y)) {
      let zone = points.get(values.zone);
      if (!zone) {
        zone = new Map();
        points.set(values.zone, zone);
      }
      zone.set([values.x, values.y, values.z].join("/"), values);
    }
    for (const child of Object.values(values)) gather(child);
  }
  for (const file of [
    "quests",
    "npcs",
    "objects",
    "items",
    "dungeons",
    "repeatables",
    "mobReputation",
    "inns",
    "flight",
  ])
    gather(await readJSON(file));
  const sections = [];
  let directed = 0;
  const seen = new Set();
  for (const station of (await readJSON("flight")).points) {
    const stationFloor = terrain.locate(station);
    if (!stationFloor) continue;
    const id = floorKey(stationFloor);
    if (seen.has(id)) continue;
    seen.add(id);
    const entries = new Map();
    for (const p of points.get(station.zone)?.values() ?? []) {
      const end = terrain.locate(p);
      if (!end || entries.has(floorKey(end))) continue;
      const out = terrain.eligibleYards(stationFloor, end),
        back = terrain.eligibleYards(end, stationFloor);
      entries.set(floorKey(end), [out, back]);
    }
    const useful = [...entries].filter(([, v]) => Math.max(...v) > 63).sort((a, b) => a[0] - b[0]);
    if (!useful.length) continue;
    const block = Buffer.alloc(6 + 8 * useful.length);
    block.writeUInt32LE(id, 0);
    block.writeUInt16LE(useful.length, 4);
    useful.forEach(([dest, [out, back]], i) => {
      let at = 6 + 8 * i;
      block.writeUInt32LE(dest, at);
      block.writeUInt16LE(out, at + 4);
      block.writeUInt16LE(back, at + 6);
    });
    sections.push({ id, block });
    directed += useful.length * 2;
  }
  const num = Buffer.alloc(2);
  num.writeUInt16LE(sections.length);
  const packed = deflateSync(
    Buffer.concat([
      inflateSync(base.subarray(4)),
      createHash("sha256").update(graph).digest(),
      num,
      ...sections.sort((a, b) => a.id - b.id).map((s) => s.block),
    ]),
    { level: 9 },
  );
  const output = Buffer.concat([Buffer.from("QRM4"), packed]);
  await writeFile(resolve(directory, "ground-mounts.bin"), output);
  console.log(`${sections.length} stations, ${directed} directions, ${output.length} total packed bytes`);
} finally {
  await server.close();
}
