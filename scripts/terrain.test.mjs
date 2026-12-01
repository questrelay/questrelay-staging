import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { inflateSync, zstdCompressSync } from 'node:zlib'
import { gateHierarchy } from './terrainHierarchy.mjs'

// Two border gates touch. Only the eastward drop is passable. The second tile
// has a bridge above its road and a hazardous third cell beside the road.
function fixture(db) {
  db.exec(`CREATE TABLE client_terrain_layers(map_id, tile_x, tile_y, version, floors, data);
           CREATE TABLE client_terrain_gates(map_id, tile_x, tile_y, version, tier, graph)`)
  for (const x of [0, 1]) {
    const cell = 32 * 64 + (x === 0 ? 63 : 0)
    const counts = Buffer.alloc(4096)
    counts[cell] = 1
    if (x === 1) {
      counts[cell + 1] = 2
      counts[cell + 2] = 1
    }
    const n = x === 0 ? 1 : 4
    const straight = Buffer.alloc(n * 4)
    straight[x === 0 ? 3 : 2] = 1 // remove the predicted walk across the tile border
    const slots = x === 0 ? [8, 1] : [0, 0, 16, 0, 1] // east or same-cell safe drop
    const raw = Buffer.concat([
      Buffer.from([5]), counts, Buffer.from(x === 0 ? [] : [0, 40]), // heights 0 and 20
      Buffer.from(x === 0 ? [0] : [0, 0, 0, 2]), // water: hazard in the last cell
      Buffer.from(x === 0 ? [1] : [1, 1, 4, 1]), straight,
      Buffer.alloc(n * 4), Buffer.from(slots), Buffer.alloc(n * 2), // no damaging drops
    ])
    db.prepare('INSERT INTO client_terrain_layers VALUES(0, ?, 0, 3, ?, ?)').run(x, n, zstdCompressSync(raw))
    const gate = Buffer.from([4, 0, 0, 0, 1, 0, 32, cell % 64, 0, 0, 0, 0, 0])
    db.prepare('INSERT INTO client_terrain_gates VALUES(0, ?, 0, 4, 0, ?)').run(x, zstdCompressSync(gate))
  }
}

test('export preserves one-way crossings, floor separation and unsafe water', () => {
  const dir = mkdtempSync(join(tmpdir(), 'questrelay-terrain-'))
  try {
    const input = join(dir, 'forever.sqlite')
    const output = join(dir, 'terrain.bin')
    const db = new DatabaseSync(input)
    fixture(db)
    db.close()
    const result = spawnSync(process.execPath, ['scripts/terrain.mjs', input, output], { encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr)
    const file = readFileSync(output)
    assert.equal(file.toString('ascii', 0, 4), 'WFT2')
    const tilesStart = 8 + file.readUInt32LE(4)
    const graph = inflateSync(file.subarray(8, tilesStart))
    assert.equal(graph.readUInt16LE(0), 2)
    let pos = 2
    let start = tilesStart
    const payloads = []
    for (let i = 0; i < 2; i++) {
      const length = graph.readUInt32LE(pos + 4)
      payloads.push(inflateSync(file.subarray(start, start + length)))
      start += length
      assert.equal(graph.readUInt16LE(pos + 8), 1)
      assert.equal(graph.readUInt16LE(pos + 14), i === 0 ? 1 : 0)
      pos += 16
      if (i === 0) {
        assert.deepEqual([...graph.subarray(pos, pos + 7)], [0, 0, 1, 0, 0, 0, 10])
        pos += 7
      }
    }
    const second = payloads[1]
    assert.equal(second.readUInt16LE(0), 4)
    const flags = 4098
    const ids = flags + 4
    assert.equal(second[flags + 3] & 1, 1)
    assert.equal(second.readUInt32LE(ids), second.readUInt32LE(ids + 4))
    assert.notEqual(second.readUInt32LE(ids + 4), second.readUInt32LE(ids + 8))
    assert.equal(second.readUInt32LE(ids + 12), 0)
    assert.notEqual(payloads[0].readUInt32LE(4099), second.readUInt32LE(ids))
    const heights = ids + 4 * 4
    assert.equal(second.readInt16LE(heights + 4), 20)
    const masks = heights + 4 * 2
    assert.deepEqual([...second.subarray(masks, masks + 4)], [8, 4, 0, 0])
    assert.deepEqual([...second.subarray(masks + 4)], [1, 0, 2, 0, 8, 0])
    assert.equal(graph.readUInt32LE(pos), 2)
    const links = new Map()
    pos += 4
    for (let i = 0; i < 2; i++, pos += 10) {
      assert.equal(graph.readUInt16LE(pos), 0)
      links.set(graph.readUInt32LE(pos + 2), graph.readUInt32LE(pos + 6))
    }
    assert.deepEqual(links, new Map([
      [payloads[0].readUInt32LE(4099), second.readUInt32LE(ids)],
      [second.readUInt32LE(ids + 8), second.readUInt32LE(ids)],
    ]))
    // Exactly one ordered route from the first gate to the second. Depending
    // on their contraction order, it is represented in one of the two indexes.
    const edges = []
    for (const reverse of [false, true]) {
      for (let gate = 0; gate < 2; gate++) {
        const count = graph.readUInt16LE(pos)
        pos += 2
        let target = 0
        for (let j = 0; j < count; j++) {
          target += graph.readUInt16LE(pos)
          const cost = graph.readUInt16LE(pos + 2)
          pos += 4
          edges.push(reverse ? [target, gate, cost] : [gate, target, cost])
        }
      }
    }
    assert.equal(pos, graph.length)
    assert.deepEqual(edges, [[0, 1, 10]])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('contraction shortcuts retain all directed distances through junctions and cycles', () => {
  const graph = [
    [[1, 10], [2, 30]], [[2, 10], [3, 10]], [[1, 12], [4, 18]], [[5, 5]],
    [[3, 2], [6, 5]], [[4, 10], [6, 22]], [], [[6, 15]],
  ]
  const tiles = graph.map((edges, index) => {
    const cross = Buffer.alloc(edges.length * 7)
    edges.forEach(([dest, cost], i) => {
      cross.writeUInt16LE(dest, i * 7 + 2)
      cross[i * 7 + 6] = cost
    })
    return { index, gates: new Map([[0, 0]]), costs: Buffer.alloc(2), cross }
  })
  const table = gateHierarchy(tiles)
  let at = 0
  const [up, down] = [0, 1].map(() => graph.map(() => {
    const n = table.readUInt16LE(at), edges = []
    at += 2
    let dest = 0
    for (let i = 0; i < n; i++) {
      dest += table.readUInt16LE(at)
      edges.push([dest, table.readUInt16LE(at + 2)])
      at += 4
    }
    return edges
  }))
  function closure(edges) {
    const paths = edges.map((row, i) => {
      const costs = new Array(edges.length).fill(Infinity)
      costs[i] = 0
      for (const [j, cost] of row) costs[j] = cost
      return costs
    })
    for (let k = 0; k < paths.length; k++) {
      for (const row of paths) {
        for (let j = 0; j < paths.length; j++) row[j] = Math.min(row[j], row[k] + paths[k][j])
      }
    }
    return paths
  }
  const forward = closure(up), backward = closure(down)
  const costs = graph.map((_, a) => graph.map((_, b) =>
    Math.min(...forward[a].map((from, meeting) => from + backward[b][meeting]))))
  assert.deepEqual(costs, closure(graph))
})
