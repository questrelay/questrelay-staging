import { BoundedCache, TerrainIndex } from "./terrainGraph";
import type { TileInfo } from "./terrainGraph";

const NONE = 0xffffffff;
export interface Floor { tile: TileInfo; floor: number; row: number; col: number; area: number; flags: number }
export const floorKey = (a: Floor) => a.tile.index * 32768 + a.floor;
type GateWalk = { cost: number; gates: number[] };

// Priorities and IDs packed as exact integers avoid allocating a record per
// relaxation. Pack relative to the graph's actual node count.
class Heap {
  values: number[] = [];
  push(value: number) {
    const heap = this.values;
    let child = heap.length;
    while (child > 0) {
      const parent = (child - 1) >>> 1;
      if (heap[parent] <= value) break;
      heap[child] = heap[parent];
      child = parent;
    }
    heap[child] = value;
  }
  pop() {
    const heap = this.values, first = heap[0], last = heap.pop()!;
    if (!heap.length) return first;
    let index = 0;
    for (let left = 1; left < heap.length; left = index * 2 + 1) {
      const child = left + 1 < heap.length && heap[left + 1] < heap[left] ? left + 1 : left;
      if (heap[child] >= last) break;
      heap[index] = heap[child];
      index = child;
    }
    heap[index] = last;
    return first;
  }
}

/** A local floor flood fills one tile. Integer movement weights (at most 21)
 * permit a ring of cost buckets instead of a heap. Predecessors are allocated
 * only when drawing a selected walking leg. */
export class TerrainSearch {
  private fields = new BoundedCache<number, Uint32Array>(256);
  private attachments = new BoundedCache<number, Uint32Array>(16384);
  private profiles = new BoundedCache<number, Uint32Array>(8192);
  private buckets = Array.from({ length: 22 }, (): number[] => []);
  private gateRows: Uint16Array;
  private gateCols: Uint16Array;
  private costs: Uint32Array;
  private parents: Int32Array;
  private seen: Uint32Array;
  private query = 0;
  private heap = new Heap();
  constructor(private index: TerrainIndex) {
    const count = index.gateTiles.length;
    this.costs = new Uint32Array(count);
    this.parents = new Int32Array(count);
    this.seen = new Uint32Array(count);
    this.gateRows = new Uint16Array(count);
    this.gateCols = new Uint16Array(count);
    for (const tile of index.tiles) {
      tile.gates.forEach((gate, i) => {
        this.gateRows[tile.gateStart + i] = tile.y * 64 + (gate >>> 9);
        this.gateCols[tile.gateStart + i] = tile.x * 64 + ((gate >>> 3) & 63);
      });
    }
  }

  floor(tile: TileInfo, floor: number): Floor {
    const data = this.index.floors(tile), cell = data.cells[floor];
    return { tile, floor, area: data.areas[floor], flags: data.flags[floor],
      row: tile.y * 64 + (cell >>> 6), col: tile.x * 64 + (cell & 63) };
  }

  private flood(start: Floor, reverse: boolean, parents?: Int32Array, target = -1) {
    const key = floorKey(start) * 2 + Number(reverse);
    if (!parents) {
      const cached = this.fields.get(key);
      if (cached) return cached;
    }
    const data = this.index.floors(start.tile);
    const { offsets, edges } = data.edges(reverse);
    const best = new Uint32Array(data.flags.length).fill(NONE);
    const buckets = this.buckets;
    for (const bucket of buckets) bucket.length = 0;
    let pending = 1, cost = 0;
    buckets[0].push(start.floor);
    best[start.floor] = 0;
    while (pending) {
      const bucket = buckets[cost % 22];
      if (!bucket.length) { cost++; continue; }
      const floor = bucket.pop()!;
      pending--;
      if (best[floor] !== cost) continue;
      if (floor === target) break;
      for (let i = offsets[floor]; i < offsets[floor + 1]; i++) {
        const edge = edges[i], dest = edge & 65535, g = cost + (edge >>> 16);
        if (g >= best[dest]) continue;
        best[dest] = g;
        buckets[g % 22].push(dest);
        if (parents) parents[dest] = floor;
        pending++;
      }
    }
    if (!parents) this.fields.set(key, best);
    return best;
  }

  private gates(start: Floor, reverse: boolean) {
    const key = floorKey(start) * 2 + Number(reverse);
    let costs = this.attachments.get(key);
    if (costs) return costs;
    const data = this.index.floors(start.tile), field = this.flood(start, reverse);
    costs = Uint32Array.from(start.tile.gates, gate => field[data.floorAt(gate)]);
    this.attachments.set(key, costs);
    return costs;
  }

  private localPath(a: Floor, b: Floor): Floor[] | undefined {
    if (a.tile !== b.tile) return undefined;
    if (a.floor === b.floor) return [a];
    const parents = new Int32Array(this.index.floors(a.tile).flags.length);
    if (this.flood(a, false, parents, b.floor)[b.floor] === NONE) return undefined;
    const nodes = [b];
    for (let floor = parents[b.floor]; floor !== a.floor; floor = parents[floor]) nodes.push(this.floor(a.tile, floor));
    nodes.push(a);
    return nodes.reverse();
  }

  closeFloors(tile: TileInfo, first: number, second: number) {
    if (first === second) return true;
    const start = this.floor(tile, first);
    return this.flood(start, false)[second] < 120 && this.flood(start, true)[second] < 120;
  }

  private gateFloor(gate: number) {
    const tile = this.index.tiles[this.index.gateTiles[gate]];
    return this.floor(tile, this.index.floors(tile).floorAt(tile.gates[gate - tile.gateStart]));
  }

  /** Multi-source upward Dijkstra from this endpoint's gates. Store sorted
   * [gate, cost] pairs so an endpoint-to-endpoint query needs only a merge. */
  private profile(start: Floor, reverse: boolean) {
    const key = floorKey(start) * 2 + Number(reverse);
    const cached = this.profiles.get(key);
    if (cached) return cached;
    const { offsets, edges } = this.index.hierarchy![Number(reverse)];
    const { heap, seen, costs } = this;
    const round = this.nextQuery(), count = costs.length;
    const initial = this.gates(start, reverse), touched: number[] = [];
    for (let i = 0; i < initial.length; i++) {
      const node = start.tile.gateStart + i, g = initial[i];
      if (g === NONE) continue;
      seen[node] = round;
      costs[node] = g;
      touched.push(node);
      heap.push(g * count + node);
    }
    while (heap.values.length) {
      const item = heap.pop(), node = item % count, g = (item - node) / count;
      if (costs[node] !== g) continue;
      for (let i = offsets[node]; i < offsets[node + 1]; i++) {
        const edge = edges[i], next = edge & 65535, cost = g + (edge >>> 16);
        if (seen[next] !== round) touched.push(next);
        else if (costs[next] <= cost) continue;
        seen[next] = round;
        costs[next] = cost;
        heap.push(cost * count + next);
      }
    }
    touched.sort((a, b) => a - b);
    const profile = new Uint32Array(touched.length * 2);
    touched.forEach((node, i) => { profile[2 * i] = node; profile[2 * i + 1] = costs[node]; });
    this.profiles.set(key, profile);
    return profile;
  }

  private nextQuery() {
    this.heap.values.length = 0;
    if (++this.query >= NONE) { this.query = 1; this.seen.fill(0); }
    return this.query;
  }

  path(a: Floor, b: Floor, walk: GateWalk): Floor[] | undefined {
    let previous = a;
    const floors: Floor[] = [a];
    for (const next of [...walk.gates.map(gate => this.gateFloor(gate)), b]) {
      if (previous.tile === next.tile) {
        const segment = this.localPath(previous, next);
        if (!segment) return undefined;
        floors.push(...segment.slice(1));
      } else {
        floors.push(next); // A directed, adjacent border crossing encoded by the exporter.
      }
      previous = next;
    }
    return floors;
  }

  /** A* over the precomputed directed gate distances. A same-tile route can
   * still leave and re-enter that tile when a wall divides it. */
  walk(a: Floor, b: Floor, trace: boolean): GateWalk | undefined {
    let best = Infinity;
    if (a.tile === b.tile) {
      const local = this.flood(a, false)[b.floor];
      if (local !== NONE) best = local;
      const borderDistance = (p: Floor) => Math.min(p.row & 63, p.col & 63, 63 - (p.row & 63), 63 - (p.col & 63));
      if (best <= (borderDistance(a) + borderDistance(b) + 2) * 10) return { cost: best, gates: [] };
    }
    if (!a.tile.gates.length || !b.tile.gates.length) return Number.isFinite(best) ? { cost: best, gates: [] } : undefined;
    if (!trace && this.index.hierarchy) {
      const left = this.profile(a, false), right = this.profile(b, true);
      for (let i = 0, j = 0; i < left.length && j < right.length;) {
        const delta = left[i] - right[j];
        if (delta === 0) best = Math.min(best, left[i + 1] + right[j + 1]);
        if (delta <= 0) i += 2;
        if (delta >= 0) j += 2;
      }
      return Number.isFinite(best) ? { cost: best, gates: [] } : undefined;
    }
    const starts = this.gates(a, false), ends = this.gates(b, true);
    const count = this.index.gateTiles.length, heap = this.heap;
    const round = this.nextQuery(), { seen, costs, parents } = this;
    const lower = (gate: number) => {
      const dr = Math.abs(b.row - this.gateRows[gate]), dc = Math.abs(b.col - this.gateCols[gate]);
      return 10 * Math.max(dr, dc) + 4 * Math.min(dr, dc);
    };
    for (let i = 0; i < starts.length; i++) {
      const g = starts[i], node = a.tile.gateStart + i;
      if (g === NONE || g + lower(node) >= best) continue;
      seen[node] = round;
      costs[node] = g;
      if (trace) parents[node] = -1;
      heap.push((g + lower(node)) * count + node);
    }
    let last = -1;
    const endStart = b.tile.gateStart, endLimit = endStart + ends.length;
    const { gateOffsets, gateTargets, gateCosts } = this.index;
    while (heap.values.length) {
      const packed = heap.pop(), node = packed % count, f = (packed - node) / count;
      if (f >= best) break;
      const g = costs[node];
      if (g + lower(node) !== f) continue;
      if (node >= endStart && node < endLimit) {
        const tail = ends[node - endStart];
        if (tail !== NONE && g + tail < best) { best = g + tail; last = node; }
      }
      for (let i = gateOffsets[node]; i < gateOffsets[node + 1]; i++) {
        const next = gateTargets[i], cost = g + gateCosts[i];
        if (seen[next] === round && costs[next] <= cost) continue;
        const priority = cost + lower(next);
        if (priority >= best) continue;
        costs[next] = cost;
        seen[next] = round;
        if (trace) parents[next] = node;
        heap.push(priority * count + next);
      }
    }
    if (!Number.isFinite(best)) return undefined;
    const gates: number[] = [];
    if (trace) for (let node = last; node >= 0; node = parents[node]) gates.push(node);
    return { cost: best, gates: gates.reverse() };
  }
}
