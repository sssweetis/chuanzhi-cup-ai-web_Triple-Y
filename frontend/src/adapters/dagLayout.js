const COL_W = 160
const ROW_H = 112
const PAD_X = 16
const PAD_Y = 28

function gridLayout(nodes) {
  const count = nodes.length
  const columns = count <= 4 ? Math.max(1, count) : count <= 8 ? 4 : count <= 12 ? 5 : 6
  const rows = Math.max(1, Math.ceil(count / columns))
  const positions = {}
  nodes.forEach((node, index) => {
    const column = index % columns
    const row = Math.floor(index / columns)
    positions[node.id] = {
      x: PAD_X + column * COL_W,
      y: PAD_Y + row * ROW_H,
    }
  })
  return {
    positions,
    width: Math.max(640, columns * COL_W),
    height: Math.max(270, rows * ROW_H + 70),
  }
}

function layeredLayout(nodes, edges) {
  const deps = new Map(nodes.map((node) => [node.id, []]))
  edges.forEach(([from, to]) => {
    if (deps.has(to)) deps.get(to).push(from)
  })

  const level = new Map()
  const resolve = (id, seen = new Set()) => {
    if (level.has(id)) return level.get(id)
    if (seen.has(id)) return 0
    seen.add(id)
    const preds = deps.get(id) || []
    level.set(id, preds.length ? Math.max(...preds.map((pred) => resolve(pred, seen))) + 1 : 0)
    return level.get(id)
  }
  nodes.forEach((node) => resolve(node.id))

  const layers = new Map()
  nodes.forEach((node) => {
    const l = level.get(node.id) ?? 0
    if (!layers.has(l)) layers.set(l, [])
    layers.get(l).push(node)
  })
  const layerKeys = [...layers.keys()].sort((a, b) => a - b)

  const positions = {}
  layerKeys.forEach((layerKey, layerIndex) => {
    layers.get(layerKey).forEach((node, columnIndex) => {
      positions[node.id] = {
        x: PAD_X + columnIndex * COL_W,
        y: PAD_Y + layerIndex * ROW_H,
      }
    })
  })

  const maxCols = Math.max(...layerKeys.map((layerKey) => layers.get(layerKey).length), 1)
  return {
    positions,
    width: Math.max(640, PAD_X * 2 + maxCols * COL_W - 32),
    height: Math.max(270, PAD_Y * 2 + layerKeys.length * ROW_H - 42),
  }
}

export function layoutDagNodes(nodes, edges = []) {
  if (!edges.length) return gridLayout(nodes)
  return layeredLayout(nodes, edges)
}
