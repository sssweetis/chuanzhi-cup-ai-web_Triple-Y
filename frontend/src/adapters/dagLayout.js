export function layoutDagNodes(nodes) {
  const count = nodes.length
  const columns = count <= 4 ? Math.max(1, count) : count <= 8 ? 4 : count <= 12 ? 5 : 6
  const rows = Math.max(1, Math.ceil(count / columns))
  const positions = {}

  nodes.forEach((node, index) => {
    const column = index % columns
    const row = Math.floor(index / columns)
    positions[node.id] = {
      x: 16 + column * 160,
      y: 28 + row * 112,
    }
  })

  return {
    positions,
    width: Math.max(640, columns * 160),
    height: Math.max(270, rows * 112 + 70),
  }
}
