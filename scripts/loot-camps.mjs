// Calculate local quest-loot supply on the same directed terrain as the planner.
// Called by extract-data.py. Input slots are distinct, attributable Questie spawns.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const input = [];
for await (const chunk of process.stdin) input.push(chunk);
const { zones, groups } = JSON.parse(Buffer.concat(input));
const zoneById = new Map(zones.map(zone => [zone.id, zone]));
const server = await createServer({ configFile: false, root: fileURLToPath(new URL("../", import.meta.url)),
  server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "silent", optimizeDeps: { noDiscovery: true } });
try {
  const { TerrainRouter } = await server.ssrLoadModule("/src/core/terrain.ts");
  const { zoneDistance } = await server.ssrLoadModule("/src/core/data.ts");
  const bytes = await readFile(process.argv[2]);
  const terrain = new TerrainRouter(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), zoneById);
  const result = [];
  for (const { origin, slots, single, delivery, returnReachable } of groups) {
    const direct = (a, b) => zoneDistance({ zoneById }, origin.zone, a, b);
    const neighbors = anchor => slots.filter(p => direct(anchor, p) <= 175);
    const reachable = (anchor, p) => {
      // The slot itself is established even inside a building with no terrain mesh.
      if (p.x === anchor.x && p.y === anchor.y) return anchor.z == null || p.z == null || Math.abs(anchor.z - p.z) <= 3;
      return terrain.distance(anchor, p) <= 175 && terrain.distance(p, anchor) <= 175;
    };
    if (returnReachable) {
      // Chest positions may share a pool. Keep their individual IDs so the
      // caller can cap the reachable positions against each actual spawn pool.
      result.push(neighbors(origin).filter(p => reachable(origin, p)).map(p => p.guid));
      continue;
    }
    const capacity = (anchor, nearby) => {
      let count = 0;
      for (const p of nearby) if (reachable(anchor, p)) count++;
      return single ? Math.min(count, 1) : count;
    };
    if (delivery) {
      // Preserve several approaches to the repeatable's giver. Each saved
      // cluster describes how many physical pulls the player can reach.
      const candidates = slots.map(p => ({ ...p, count: capacity(p, neighbors(p)) }))
        .sort((a, b) => b.count - a.count || direct(origin, a) - direct(origin, b));
      const selected = [];
      for (const p of candidates) {
        if (p.count && selected.every(q => direct(p, q) > 175)) selected.push(p);
        if (selected.length === 4) break;
      }
      result.push(selected);
      continue;
    }
    const initial = capacity(origin, neighbors(origin));
    let bestCount = initial, best;
    if (!single) {
      // Preserve the original pickup, including one-off drops. Offer a separate
      // farm only if a disjoint camp has at least double its reachable supply.
      const alternatives = slots.filter(p => direct(origin, p) > 175).map(p => ({ p, nearby: neighbors(p) }))
        .filter(c => c.nearby.length >= Math.max(2, initial * 2))
        .sort((a, b) => b.nearby.length - a.nearby.length || direct(origin, a.p) - direct(origin, b.p));
      for (const { p, nearby } of alternatives) {
        if (nearby.length <= bestCount) break;
        const count = capacity(p, nearby);
        if (count >= Math.max(2, initial * 2) && count > bestCount) {
          best = p; bestCount = count;
        }
      }
    }
    result.push({ initial, ...(best && { alternative: { ...best, lootSpawns: bestCount } }) });
  }
  process.stdout.write(JSON.stringify(result));
} finally {
  await server.close();
}
