// Contract the directed gate graph for distance scoring. Once a gate has been
// removed, any surviving pair of neighbors that depended on it gets a
// shortcut of exactly the removed path's weight. Both upward graphs are
// sufficient for point-to-point costs; the original floor/gate graph remains
// authoritative for reconstructing the steps of the selected walks.
import assert from 'node:assert/strict'

class MinHeap {
  values = []

  push(value) {
    const a = this.values
    let at = a.length
    a.push(value)
    while (at > 0) {
      const parent = (at - 1) >>> 1
      if (a[parent] <= value) break
      a[at] = a[parent]
      at = parent
    }
    a[at] = value
  }

  pop() {
    const a = this.values
    const first = a[0], last = a.pop()
    if (a.length === 0) return first
    let at = 0
    while (2 * at + 1 < a.length) {
      let child = 2 * at + 1
      if (child + 1 < a.length && a[child + 1] < a[child]) child++
      if (a[child] >= last) break
      a[at] = a[child]
      at = child
    }
    a[at] = last
    return first
  }
}

function initialGraph(tiles) {
  const starts = []
  let size = 0
  for (const tile of tiles) {
    starts.push(size)
    size += tile.gates.size
  }
  assert.ok(size <= 65536, 'Too many terrain gates for WFT2')
  const forward = Array.from({ length: size }, () => new Map())
  const reverse = Array.from({ length: size }, () => new Map())
  function add(a, b, cost) {
    if ((forward[a].get(b) ?? Infinity) <= cost) return
    forward[a].set(b, cost)
    reverse[b].set(a, cost)
  }
  for (const tile of tiles) {
    const start = starts[tile.index], count = tile.gates.size
    const cost = (i, j) => tile.costs.readUInt16LE(2 * (i * count + j))
    for (let i = 0; i < count; i++) {
      for (let j = 0; j < count; j++) {
        const direct = cost(i, j)
        if (i === j || direct === 65535) continue
        // Skip metric-closure edges with an equally good route via a third
        // gate in this tile. All edge weights are strictly positive.
        let redundant = false
        for (let k = 0; k < count; k++) {
          if (k !== i && k !== j && cost(i, k) + cost(k, j) === direct) {
            redundant = true
            break
          }
        }
        if (!redundant) add(start + i, start + j, direct)
      }
    }
    const cross = tile.cross
    for (let at = 0; at < cross.length; at += 7) {
      const to = starts[cross.readUInt16LE(at + 2)] + cross.readUInt16LE(at + 4)
      add(start + cross.readUInt16LE(at), to, cross[at + 6])
    }
  }
  return { size, forward, reverse, add }
}

function encodeSides(sides) {
  let size = 0
  for (const side of sides) for (const edges of side) size += 2 + 4 * edges.length
  const bytes = Buffer.alloc(size)
  let at = 0
  for (const side of sides) {
    for (const edges of side) {
      bytes.writeUInt16LE(edges.length, at)
      at += 2
      let previous = 0
      for (const [target, weight] of edges.sort((a, b) => a[0] - b[0])) {
        bytes.writeUInt16LE(target - previous, at)
        bytes.writeUInt16LE(weight, at + 2)
        previous = target
        at += 4
      }
    }
  }
  return bytes
}

export function gateHierarchy(tiles) {
  const { size, forward, reverse, add } = initialGraph(tiles)
  const up = Array.from({ length: size })
  const down = Array.from({ length: size })
  const depth = new Uint16Array(size)
  const priority = id => forward[id].size + reverse[id].size + 2 * depth[id]
  const order = new MinHeap()
  for (let id = 0; id < size; id++) order.push(priority(id) * size + id)

  const inf = 0xffffffff, best = new Uint32Array(size).fill(inf)
  const open = new MinHeap(), touched = []
  function shortcuts(from, toRemoved, removed) {
    const candidates = []
    let limit = 0
    for (const [to, fromRemoved] of forward[removed]) {
      const via = toRemoved + fromRemoved
      if (from !== to && (forward[from].get(to) ?? inf) > via) {
        candidates.push(to, via)
        limit = Math.max(limit, via)
      }
    }
    if (!candidates.length) return
    // A cheap enough witness in the remaining graph saves a shortcut. Cutting
    // this search short can add redundant shortcuts, never an invalid edge.
    open.push(from)
    touched.push(from)
    best[from] = 0
    let expanded = 0
    while (open.values.length && expanded < 150) {
      const entry = open.pop(), vertex = entry % size, dist = Math.floor(entry / size)
      if (best[vertex] !== dist) continue
      if (dist >= limit) break
      expanded++
      for (const [next, step] of forward[vertex]) {
        const cost = dist + step
        if (next === removed || cost > limit || cost >= best[next]) continue
        if (best[next] === inf) touched.push(next)
        best[next] = cost
        open.push(cost * size + next)
      }
    }
    for (let i = 0; i < candidates.length; i += 2) {
      const to = candidates[i], via = candidates[i + 1]
      if (best[to] > via) add(from, to, via)
    }
    for (const vertex of touched) best[vertex] = inf
    touched.length = 0
    open.values.length = 0
  }

  while (order.values.length) {
    const entry = order.pop(), id = entry % size
    const updated = priority(id) * size + id
    if (updated > entry) {
      order.push(updated)
      continue
    }
    up[id] = [...forward[id]]
    down[id] = [...reverse[id]]
    for (const [from, cost] of down[id]) shortcuts(from, cost, id)
    for (const [from] of down[id]) {
      forward[from].delete(id)
      depth[from] = Math.max(depth[from], depth[id] + 1)
    }
    for (const [to] of up[id]) {
      reverse[to].delete(id)
      depth[to] = Math.max(depth[to], depth[id] + 1)
    }
    forward[id].clear()
    reverse[id].clear()
  }
  return encodeSides([up, down])
}
