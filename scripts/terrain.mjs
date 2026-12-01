// Build the offline walk graph from Factoruide's client_terrain_layers and
// client_terrain_gates. Run with Node 22.15+ (node:sqlite and native zstd):
// node scripts/terrain.mjs path/to/forever.sqlite public/data/forever/terrain.bin
import assert from 'node:assert/strict'
import { renameSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { deflateSync, zstdDecompressSync } from 'node:zlib'
import { gateHierarchy } from './terrainHierarchy.mjs'

const CELLS = 64 * 64
const DR = [-1, 1, 0, 0, -1, -1, 1, 1, 0]
const DC = [0, 0, -1, 1, -1, 1, -1, 1, 0]
const INVALID_COST = 0xffff
const BLOCKED = 1, SWIM = 2, LARGE = 4, SURFACE = 8
const bitIndex = bit => 31 - Math.clz32(bit)

// The input format predicts the first height from west, north and northwest
// and omits single-floor heights in its lean encoding. Upper heights are all
// relative to the same cell's first floor. All differences are zigzag varints.
function readHeights(raw, counts, starts, lean, cursor) {
  const heights = new Int16Array(starts[CELLS])
  const stored = cell => counts[cell] > (lean ? 1 : 0)
  function difference() {
    let value = 0
    for (let shift = 0; shift < 32 && cursor.at < raw.length; shift += 7) {
      const byte = raw[cursor.at++]
      value |= (byte & 127) << shift
      if (byte < 128) return (value >>> 1) ^ -(value & 1)
    }
    throw Error('Invalid terrain height')
  }
  let last = 0
  for (let cell = 0; cell < CELLS; cell++) {
    if (!stored(cell)) continue
    const west = cell % 64 > 0 && stored(cell - 1) ? heights[starts[cell - 1]] : undefined
    const north = cell >= 64 && stored(cell - 64) ? heights[starts[cell - 64]] : undefined
    const hasNW = cell >= 64 && cell % 64 > 0 && stored(cell - 65)
    let prediction = west ?? north ?? last
    if (west !== undefined && north !== undefined && hasNW) {
      const delta = west + north - heights[starts[cell - 65]]
      prediction = Math.min(Math.max(west, north), Math.max(Math.min(west, north), delta))
    }
    last = Math.max(-32768, Math.min(32767, prediction + difference()))
    heights[starts[cell]] = last
  }
  for (let cell = 0; cell < CELLS; cell++) {
    for (let f = starts[cell] + 1; f < starts[cell + 1]; f++) {
      heights[f] = Math.max(-32768, Math.min(32767, heights[starts[cell]] + difference()))
    }
  }
  return heights
}

function decodeTile(row) {
  const raw = zstdDecompressSync(row.data)
  assert.ok(row.version === 3 && [4, 5].includes(raw[0]), 'Unsupported terrain layers')
  const counts = Buffer.from(raw.subarray(1, 1 + CELLS))
  const starts = new Uint16Array(CELLS + 1)
  for (let i = 0; i < CELLS; i++) {
    assert.ok(counts[i] <= 8, 'Invalid floor count')
    starts[i + 1] = starts[i] + counts[i]
  }
  const n = starts[CELLS]
  assert.equal(n, row.floors)
  const cursor = { at: CELLS + 1 }
  const lean = raw[0] === 5
  const heights = readHeights(raw, counts, starts, lean, cursor)
  const flags = Buffer.alloc(n)
  for (let f = 0; f < n; f++) {
    const water = raw[cursor.at + f]
    if (water & 6) flags[f] |= BLOCKED // fatigue water, lava and slime
    if ((water & 1) && (water >> 3) >= 2) flags[f] |= SWIM
    if (raw[cursor.at + n + f] & 1) flags[f] |= SURFACE
  }
  cursor.at += (lean ? 2 : 3) * n
  const moves = Buffer.alloc(n * 9)
  // The stored cardinal masks XOR a prediction. The north/west floor has
  // already been decoded. For south/east, pick the nearest height within 4yd.
  for (let i = 0; i < CELLS; i++) {
    for (let f = starts[i]; f < starts[i + 1]; f++) {
      const ordinal = f - starts[i]
      for (let d = 0; d < 4; d++) {
        const r = (i >> 6) + DR[d], c = (i & 63) + DC[d]
        let bits = 0
        if (r < 0 || r >= 64 || c < 0 || c >= 64) {
          bits = Number(ordinal === 0)
        } else {
          const j = r * 64 + c
          let best = 5
          for (let g = starts[j]; g < starts[j + 1]; g++) {
            if (d === 0 || d === 2) {
              if (moves[g * 9 + d + 1] & (1 << ordinal)) bits |= 1 << (g - starts[j])
            } else {
              const dh = Math.abs(heights[f] - heights[g])
              if (dh < best) {
                best = dh
                bits = 1 << (g - starts[j])
              }
            }
          }
        }
        moves[f * 9 + d] = bits ^ raw[cursor.at++]
      }
    }
  }
  // Diagonal masks XOR the union of the two possible cardinal paths.
  for (let i = 0; i < CELLS; i++) {
    for (let f = starts[i]; f < starts[i + 1]; f++) {
      for (let d = 4; d < 8; d++) {
        const vertical = (d - 4) >> 1, horizontal = 2 + (d & 1)
        let bits = 0
        for (let turn = 0; turn < 2; turn++) {
          const a = turn ? horizontal : vertical, b = turn ? vertical : horizontal
          const r = (i >> 6) + DR[a], c = (i & 63) + DC[a]
          if (r < 0 || r >= 64 || c < 0 || c >= 64) continue
          const j = r * 64 + c
          let via = moves[f * 9 + a] & ((1 << counts[j]) - 1)
          while (via) {
            bits |= moves[(starts[j] + bitIndex(via & -via)) * 9 + b]
            via &= via - 1
          }
        }
        moves[f * 9 + d] = bits ^ raw[cursor.at++]
      }
    }
  }
  const drops = []
  for (let tier = 0; tier < 3; tier++) {
    const slots = raw.subarray(cursor.at, cursor.at + n)
    cursor.at += n
    for (let f = 0; f < n; f++) {
      let mask = slots[f]
      while (mask) {
        const d = bitIndex(mask & -mask)
        assert.ok(d < 5, 'Invalid drop direction')
        const bits = raw[cursor.at++]
        if (tier === 0) drops.push(f * 9 + (d === 4 ? 8 : d), bits)
        mask &= mask - 1
      }
    }
  }
  assert.equal(cursor.at, raw.length, 'Invalid terrain stream size')
  return { counts, starts, heights, flags, moves, drops, map: row.map_id, x: row.tile_x, y: row.tile_y }
}

function readGates(row, tile) {
  const raw = zstdDecompressSync(row.graph)
  assert.equal(row.version, 4)
  assert.equal(raw.readUInt32LE(0), 4)
  const count = raw.readUInt16LE(4)
  assert.equal(raw.length, 6 + 3 * count + 4 * count * count)
  tile.gates = new Map()
  let at = 6
  for (let i = 0; i < count; i++) {
    const cell = raw[at] * 64 + raw[at + 1], ordinal = raw[at + 2]
    assert.ok(ordinal < tile.counts[cell], 'Gate on missing floor')
    tile.gates.set(cell * 8 + ordinal, i)
    at += 3
  }
  assert.equal(tile.gates.size, count)
  tile.costs = Buffer.alloc(2 * count * count)
  for (let i = 0; i < count * count; i++) {
    const cost = raw.readUInt32LE(at + 4 * i)
    assert.ok(cost === 0xffffffff || cost < INVALID_COST)
    tile.costs.writeUInt16LE(cost === 0xffffffff ? INVALID_COST : cost, 2 * i)
  }
}

function load(database) {
  const db = new DatabaseSync(database, { readOnly: true })
  const tiles = []
  const byPosition = new Map()
  const key = (map, x, y) => map * CELLS + y * 64 + x
  try {
    for (const row of db.prepare('SELECT * FROM client_terrain_layers ORDER BY map_id, tile_y, tile_x').iterate()) {
      assert.ok(row.tile_x >= 0 && row.tile_x < 64 && row.tile_y >= 0 && row.tile_y < 64)
      const tile = decodeTile(row)
      tile.index = tiles.length
      tiles.push(tile)
      byPosition.set(key(tile.map, tile.x, tile.y), tile)
    }
    assert.ok(tiles.length > 0, 'Missing terrain tiles')
    for (const row of db.prepare('SELECT * FROM client_terrain_gates WHERE tier = 0').iterate()) {
      readGates(row, byPosition.get(key(row.map_id, row.tile_x, row.tile_y)))
    }
  } finally {
    db.close()
  }
  for (const tile of tiles) {
    assert.ok(tile.gates, 'Missing safe-drop gate graph')
    tile.neighbors = []
    for (let y = tile.y - 1; y <= tile.y + 1; y++) {
      for (let x = tile.x - 1; x <= tile.x + 1; x++) {
        tile.neighbors.push(x < 0 || x >= 64 || y < 0 || y >= 64 ? undefined : byPosition.get(key(tile.map, x, y)))
      }
    }
  }
  return tiles
}

// Visit only links present in the floor masks whose destination exists and
// can be stood on. Include across-tile links and same-cell drops.
function visitEdges(tile, directions, visit) {
  for (let i = 0; i < CELLS; i++) {
    if (!tile.counts[i]) continue
    for (const d of directions) {
      const r = (i >> 6) + DR[d], c = (i & 63) + DC[d]
      const other = tile.neighbors[4 + (r >> 6) * 3 + (c >> 6)]
      if (!other) continue
      const j = (r & 63) * 64 + (c & 63)
      const valid = (1 << other.counts[j]) - 1
      for (let f = tile.starts[i]; f < tile.starts[i + 1]; f++) {
        if (tile.flags[f] & BLOCKED) continue
        let bits = tile.moves[f * 9 + d] & valid
        while (bits) {
          const ordinal = bitIndex(bits & -bits)
          const g = other.starts[j] + ordinal
          if (!(other.flags[g] & BLOCKED)) visit(i, f, d, other, j, g, ordinal)
          bits &= bits - 1
        }
      }
    }
  }
}

// Streaming union-find uses a negative size at each root. Only reciprocal
// cardinal walks join an area, matching the upstream snapping convention.
function labelAreas(tiles) {
  let floors = 0
  for (const tile of tiles) {
    tile.base = floors
    floors += tile.flags.length
  }
  const parent = new Int32Array(floors).fill(-1)
  function root(i) {
    while (parent[i] >= 0) {
      if (parent[parent[i]] >= 0) parent[i] = parent[parent[i]]
      i = parent[i]
    }
    return i
  }
  for (const tile of tiles) {
    visitEdges(tile, [1, 3], (i, f, d, other, _j, g) => {
      if (!(other.moves[g * 9 + d - 1] & (1 << (f - tile.starts[i])))) return
      let a = root(tile.base + f), b = root(other.base + g)
      if (a === b) return
      if (parent[a] > parent[b]) [a, b] = [b, a]
      parent[a] += parent[b]
      parent[b] = a
    })
  }
  let areaCount = 0
  const ids = new Uint32Array(floors)
  for (const tile of tiles) {
    tile.areas = new Uint32Array(tile.flags.length)
    for (let f = 0; f < tile.flags.length; f++) {
      if (tile.flags[f] & BLOCKED) continue
      const component = root(tile.base + f)
      if (!ids[component]) ids[component] = ++areaCount
      tile.areas[f] = ids[component]
      if (-parent[component] >= 2000) tile.flags[f] |= LARGE
    }
  }
  return areaCount
}

function u16(n) {
  const bytes = Buffer.alloc(2)
  bytes.writeUInt16LE(n)
  return bytes
}
function u32(n) {
  const bytes = Buffer.alloc(4)
  bytes.writeUInt32LE(n)
  return bytes
}

function encode(tile, areaRadix, areaLinks) {
  for (let i = 0; i < tile.drops.length; i += 2) tile.moves[tile.drops[i]] |= tile.drops[i + 1]
  const mask = Buffer.alloc(tile.flags.length)
  const extra = []
  const cross = []
  visitEdges(tile, [0, 1, 2, 3, 4, 5, 6, 7, 8], (i, f, d, other, j, g, ordinal) => {
    if (ordinal === 0 && d < 8) mask[f] |= 1 << d
    else extra.push(f & 255, f >> 8, d, ordinal)
    if (tile.areas[f] !== other.areas[g]) areaLinks.add(tile.areas[f] * areaRadix + other.areas[g])
    if (other !== tile && d < 4) {
      const from = tile.gates.get(i * 8 + f - tile.starts[i])
      const to = other.gates.get(j * 8 + ordinal)
      if (from !== undefined && to !== undefined) {
        cross.push(u16(from), u16(other.index), u16(to), Buffer.from([other.flags[g] & SWIM ? 15 : 10]))
      }
    }
  })
  const areas = Buffer.alloc(4 * tile.flags.length)
  const heights = Buffer.alloc(2 * tile.flags.length)
  for (let f = 0; f < tile.flags.length; f++) {
    areas.writeUInt32LE(tile.areas[f], 4 * f)
    heights.writeInt16LE(tile.heights[f], 2 * f)
  }
  const payload = deflateSync(Buffer.concat([u16(tile.flags.length), tile.counts, tile.flags, areas,
    heights, mask, u16(extra.length / 4), Buffer.from(extra)]), { level: 9 })
  tile.cross = Buffer.concat(cross)
  const index = Buffer.concat([u16(tile.map), Buffer.from([tile.x, tile.y]), u32(payload.length),
    u16(tile.gates.size), ...Array.from(tile.gates.keys(), u16), tile.costs, u16(cross.length / 4), tile.cross])
  return { index, payload }
}

function build(database, output) {
  const tiles = load(database)
  const areaRadix = labelAreas(tiles) + 1
  const records = [], payloads = [], links = new Map()
  for (const tile of tiles) {
    if (!links.has(tile.map)) links.set(tile.map, new Set())
    const { index, payload } = encode(tile, areaRadix, links.get(tile.map))
    records.push(index)
    payloads.push(payload)
  }
  let linkCount = 0
  for (const set of links.values()) linkCount += set.size
  const connections = Buffer.alloc(linkCount * 10)
  let offset = 0
  for (const [map, set] of links) {
    for (const code of [...set].sort((a, b) => a - b)) {
      connections.writeUInt16LE(map, offset)
      connections.writeUInt32LE(Math.floor(code / areaRadix), offset + 2)
      connections.writeUInt32LE(code % areaRadix, offset + 6)
      offset += 10
    }
  }
  const graph = deflateSync(Buffer.concat([u16(tiles.length), ...records, u32(linkCount), connections,
    gateHierarchy(tiles)]), { level: 9 })
  const packed = Buffer.concat([Buffer.from('WFT2'), u32(graph.length), graph, ...payloads])
  const temporary = output + '.' + process.pid + '.tmp'
  writeFileSync(temporary, packed)
  renameSync(temporary, output)
  console.log(`Wrote ${tiles.length} terrain tiles, ${areaRadix - 1} walkable areas, ${packed.length} bytes`)
}

const [database, output] = process.argv.slice(2)
if (!database || !output) throw Error('Usage: node scripts/terrain.mjs INPUT.sqlite OUTPUT.bin')
build(database, output)
