import { unzlibSync } from "fflate";

/** Nonempty 64x64 tiles of dry ADT ground outside every map-object footprint.
 * A ground flag on the walk graph alone does not establish permission to ride. */
export class GroundMountTerrain {
  private tiles = new Map<number, Uint8Array>();
  private bonuses = new Map<number, number>();

  private stations = new Map<number, { start: number; count: number }>();
  private index?: DataView;
  private expectedTerrain?: Uint8Array;
  private verified = false;
  private readonly clientBuild: number;

  constructor(data: ArrayBuffer) {
    const magic = new DataView(data).getUint32(0);
    if (magic !== 0x51524d33 && magic !== 0x51524d34) throw new Error("Unsupported ground mount mask");
    const raw = unzlibSync(new Uint8Array(data, 4)), view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    this.clientBuild = view.getUint32(0, true);
    const spells = view.getUint16(4, true), tiles = view.getUint16(6, true);
    if (raw.length < 8 + spells * 5 + tiles * 514) throw new Error("Truncated ground mount mask");
    let at = 8;
    for (let i = 0; i < spells; i++, at += 5) this.bonuses.set(view.getUint32(at, true), raw[at + 4]);
    for (let i = 0; i < tiles; i++, at += 514) this.tiles.set(view.getUint16(at, true), raw.subarray(at + 2, at + 514));
    if (magic === 0x51524d34) {
      this.expectedTerrain = raw.slice(at, at + 32);
      at += 32;
      const countStations = view.getUint16(at, true);
      at += 2;
      for (let i = 0; i < countStations; i++) {
        const station = view.getUint32(at, true), count = view.getUint16(at + 4, true);
        at += 6;
        this.stations.set(station, { start: at, count });
        at += count * 8;
      }
      this.index = view;
    }
    if (at !== raw.length) throw new Error("Invalid ground mount index");
  }

  async verifyWalkGraph(buffer: ArrayBuffer) {
    if (!this.expectedTerrain) return;
    try {
      const digest = globalThis.crypto?.subtle && new Uint8Array(await crypto.subtle.digest("SHA-256", buffer));
      this.verified = !!digest?.every((byte, i) => this.expectedTerrain![i] === byte);
    } catch { this.verified = false; }
  }

  get matchesWalkGraph() { return this.verified; }

  stationApproach(from: number, to: number) {
    if (!this.verified) return 0;
    return this.lookup(from, to, 4) ?? this.lookup(to, from, 6) ?? 0;
  }

  private lookup(station: number, point: number, column: 4 | 6) {
    const group = this.stations.get(station), view = this.index;
    if (!group || !view) return;
    let low = 0, high = group.count - 1;
    while (low <= high) {
      const mid = (low + high) >>> 1, at = group.start + mid * 8, id = view.getUint32(at, true);
      if (point === id) return view.getUint16(at + column, true);
      if (point < id) high = mid - 1;
      else low = mid + 1;
    }
  }

  speedBonus(spells: readonly number[], clientBuild?: number) {
    if (!this.verified || clientBuild !== this.clientBuild) return 0;
    let bonus = 0;
    for (const spell of spells) bonus = Math.max(bonus, this.bonuses.get(spell) ?? 0);
    return bonus;
  }

  permits(map: number, row: number, col: number) {
    if (map < 0 || map > 1 || row < 0 || row >= 4096 || col < 0 || col >= 4096) return false;
    const tile = this.tiles.get(map * 4096 + (row >> 6) * 64 + (col >> 6));
    return !!(tile && tile[(row & 63) * 8 + ((col & 63) >> 3)] & (1 << (col & 7)));
  }
}
