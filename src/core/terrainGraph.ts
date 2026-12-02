import { unzlibSync } from "fflate";

export const CELL_YARDS = 25 / 3;
export const ORIGIN = 2048 * CELL_YARDS;
export const DR = [-1, 1, 0, 0, -1, -1, 1, 1, 0];
export const DC = [0, 0, -1, 1, -1, 1, -1, 1, 0];
export const BLOCKED = 1, SWIM = 2, LARGE = 4, SURFACE = 8;

// All integers in the on-disk format are little endian and may be unaligned.
class Reader {
  private view: DataView;
  position = 0;
  constructor(private bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  byte() { return this.view.getUint8(this.position++); }
  short() { this.position += 2; return this.view.getUint16(this.position - 2, true); }
  int() { this.position += 4; return this.view.getUint32(this.position - 4, true); }
  take(count: number) {
    const start = this.position;
    this.position += count;
    if (this.position > this.bytes.length) throw new Error("Truncated terrain data");
    return this.bytes.subarray(start, this.position);
  }
  shorts(count: number) {
    const result = new Uint16Array(count);
    for (let i = 0; i < count; i++) result[i] = this.short();
    return result;
  }
}

/** Small LRU for reusable search fields, decoded tiles and endpoint lookups. */
export class BoundedCache<K, V> extends Map<K, V> {
  constructor(private limit: number) { super(); }
  override get(key: K) {
    const value = super.get(key);
    if (value !== undefined) { super.delete(key); super.set(key, value); }
    return value;
  }
  override set(key: K, value: V) {
    if (this.size >= this.limit && !this.has(key)) this.delete(this.keys().next().value!);
    return super.set(key, value);
  }
}

export interface TileInfo {
  index: number;
  map: number;
  x: number;
  y: number;
  gates: Uint16Array; // local cell * 8 + ordinal
  gateStart: number;
  bytes: Uint8Array;
}

/** Compressed sparse rows. A packed edge stores its target in its low 16 bits
 * and its movement cost in the remaining bits. */
export interface FloorEdges { offsets: Uint32Array; edges: Uint32Array }

/** Upward directed edges of the gate graph's contraction hierarchy. */
function hierarchySide(graph: Reader, count: number): FloorEdges {
  const offsets = new Uint32Array(count + 1);
  const edges: number[] = [];
  for (let gate = 0; gate < count; gate++) {
    let dest = 0;
    for (let n = graph.short(); n > 0; n--) {
      dest += graph.short();
      const cost = graph.short();
      if (dest >= count) throw new Error("Invalid terrain shortcut");
      edges.push((cost << 16) | dest);
    }
    offsets[gate + 1] = edges.length;
  }
  return { offsets, edges: Uint32Array.from(edges) };
}

export function stepCost(direction: number, destinationFlags: number) {
  if (direction === 8) return 5;
  return destinationFlags & SWIM ? (direction < 4 ? 15 : 21) : (direction < 4 ? 10 : 14);
}

export class FloorTile {
  readonly offsets = new Uint16Array(4097);
  readonly cells: Uint16Array;
  readonly flags: Uint8Array;
  readonly areas: Uint32Array;
  readonly heights: Int16Array;
  readonly masks: Uint8Array;
  readonly extras = new Map<number, number[]>();
  private forward?: FloorEdges;
  private backward?: FloorEdges;

  constructor(info: TileInfo) {
    const data = new Reader(unzlibSync(info.bytes));
    const floors = data.short();
    const counts = data.take(4096);
    this.cells = new Uint16Array(floors);
    for (let cell = 0; cell < 4096; cell++) {
      const start = this.offsets[cell];
      const end = start + counts[cell];
      this.offsets[cell + 1] = end;
      for (let floor = start; floor < end; floor++) this.cells[floor] = cell;
    }
    if (this.offsets[4096] !== floors) throw new Error("Invalid terrain floor count");
    this.flags = data.take(floors);
    this.areas = new Uint32Array(floors);
    this.heights = new Int16Array(floors);
    for (let i = 0; i < floors; i++) this.areas[i] = data.int();
    for (let i = 0; i < floors; i++) this.heights[i] = data.short();
    this.masks = data.take(floors);
    for (let count = data.short(); count > 0; count--) {
      const floor = data.short();
      const edge = data.byte() * 8 + data.byte();
      const list = this.extras.get(floor);
      if (list) list.push(edge);
      else this.extras.set(floor, [edge]);
    }
  }

  floorAt(gate: number) { return this.offsets[gate >>> 3] + (gate & 7); }

  edges(reverse: boolean): FloorEdges {
    if (!this.forward) this.forward = this.buildEdges();
    if (!reverse) return this.forward;
    if (!this.backward) {
      const { offsets, edges } = this.forward;
      const incoming = new Uint32Array(offsets.length);
      for (const edge of edges) incoming[(edge & 65535) + 1]++;
      for (let i = 1; i < incoming.length; i++) incoming[i] += incoming[i - 1];
      const cursors = incoming.slice();
      const back = new Uint32Array(edges.length);
      for (let floor = 0; floor < offsets.length - 1; floor++) {
        for (let i = offsets[floor]; i < offsets[floor + 1]; i++) {
          const edge = edges[i];
          back[cursors[edge & 65535]++] = (edge & ~65535) | floor;
        }
      }
      this.backward = { offsets: incoming, edges: back };
    }
    return this.backward;
  }

  private buildEdges(): FloorEdges {
    const offsets = new Uint32Array(this.cells.length + 1);
    const edges: number[] = [];
    for (let floor = 0; floor < this.cells.length; floor++) {
      const cell = this.cells[floor], row = cell >>> 6, col = cell & 63;
      const add = (dir: number, ordinal: number) => {
        const r = row + DR[dir], c = col + DC[dir];
        if (r < 0 || r >= 64 || c < 0 || c >= 64) return;
        const destCell = r * 64 + c, dest = this.offsets[destCell] + ordinal;
        if (dest >= this.offsets[destCell + 1] || this.flags[dest] & BLOCKED) return;
        edges.push(dest | (stepCost(dir, this.flags[dest]) << 16));
      };
      const mask = this.masks[floor];
      for (let d = 0; d < 8; d++) if (mask & (1 << d)) add(d, 0);
      const extra = this.extras.get(floor);
      if (extra) for (const edge of extra) add(edge >>> 3, edge & 7);
      offsets[floor + 1] = edges.length;
    }
    return { offsets, edges: Uint32Array.from(edges) };
  }
}

export class TerrainIndex {
  readonly tiles: TileInfo[] = [];
  private byPosition = new Map<number, TileInfo>();
  private decoded = new BoundedCache<number, FloorTile>(80);
  private areaLinks = new Map<number, Map<number, number[]>>();
  private reachable = new BoundedCache<string, Set<number>>(48);
  readonly gateTiles: Uint16Array;
  readonly gateOffsets: Uint32Array;
  readonly gateTargets: Uint32Array;
  readonly gateCosts: Uint16Array;
  readonly hierarchy?: [FloorEdges, FloorEdges];

  constructor(buffer: ArrayBuffer) {
    const file = new Reader(new Uint8Array(buffer));
    const version = file.int();
    if (version !== 0x31544657 && version !== 0x32544657) throw new Error("Unsupported terrain format");
    const graph = new Reader(unzlibSync(file.take(file.int())));
    const matrices: Uint16Array[] = [];
    const crossings: number[][] = [];
    let gateCount = 0;
    for (let count = graph.short(), i = 0; i < count; i++) {
      const map = graph.short(), x = graph.byte(), y = graph.byte(), length = graph.int();
      const gates = graph.shorts(graph.short());
      const tile = { index: i, map, x, y, gates, gateStart: gateCount, bytes: file.take(length) };
      gateCount += gates.length;
      this.tiles.push(tile);
      this.byPosition.set(map * 4096 + y * 64 + x, tile);
      matrices.push(graph.shorts(gates.length ** 2));
      const cross: number[] = [];
      for (let n = graph.short(); n > 0; n--) cross.push(graph.short(), graph.short(), graph.short(), graph.byte());
      crossings.push(cross);
    }
    for (let n = graph.int(); n > 0; n--) {
      const map = graph.short(), from = graph.int(), to = graph.int();
      let links = this.areaLinks.get(map);
      if (!links) this.areaLinks.set(map, links = new Map());
      const outgoing = links.get(from);
      if (outgoing) outgoing.push(to);
      else links.set(from, [to]);
    }
    if (version === 0x32544657) this.hierarchy = [hierarchySide(graph, gateCount), hierarchySide(graph, gateCount)];
    this.gateTiles = new Uint16Array(gateCount);
    this.gateOffsets = new Uint32Array(gateCount + 1);
    const targets: number[] = [], costs: number[] = [];
    for (const tile of this.tiles) {
      const cross = crossings[tile.index], matrix = matrices[tile.index], n = tile.gates.length;
      this.gateTiles.fill(tile.index, tile.gateStart, tile.gateStart + n);
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          const cost = matrix[i * n + j];
          if (cost !== 65535 && i !== j) { targets.push(tile.gateStart + j); costs.push(cost); }
        }
        for (let j = 0; j < cross.length; j += 4) {
          if (cross[j] !== i) continue;
          targets.push(this.tiles[cross[j + 1]].gateStart + cross[j + 2]);
          costs.push(cross[j + 3]);
        }
        this.gateOffsets[tile.gateStart + i + 1] = costs.length;
      }
    }
    this.gateTargets = Uint32Array.from(targets);
    this.gateCosts = Uint16Array.from(costs);
  }

  canReach(map: number, from: number, to: number): boolean {
    if (from === to) return true;
    const links = this.areaLinks.get(map);
    if (!links?.has(from)) return false;
    const key = map + "/" + from;
    let found = this.reachable.get(key);
    if (!found) {
      found = new Set([from]);
      for (const area of found) {
        const next = links.get(area);
        if (next) for (const dest of next) found.add(dest);
      }
      this.reachable.set(key, found);
    }
    return found.has(to);
  }

  at(map: number, row: number, col: number) {
    if (row < 0 || row >= 4096 || col < 0 || col >= 4096) return undefined;
    return this.byPosition.get(map * 4096 + (row >>> 6) * 64 + (col >>> 6));
  }
  floors(info: TileInfo) {
    let tile = this.decoded.get(info.index);
    if (!tile) { tile = new FloorTile(info); this.decoded.set(info.index, tile); }
    return tile;
  }
}
