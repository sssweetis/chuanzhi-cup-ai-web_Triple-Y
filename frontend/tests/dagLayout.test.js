import './setup.js'
import { describe, expect, it } from 'vitest'
import { layoutDagNodes } from '../src/adapters/dagLayout.js'

describe('dynamic DAG layout', () => {
  it('lays out all eight nodes from the national fixture', () => {
    const nodes = Array.from({ length: 8 }, (_, index) => ({ id: `n${index + 1}` }))
    const layout = layoutDagNodes(nodes)
    expect(Object.keys(layout.positions)).toHaveLength(8)
    expect(new Set(Object.values(layout.positions).map(({ x, y }) => `${x}:${y}`)).size).toBe(8)
    expect(layout.width).toBeGreaterThanOrEqual(640)
    expect(layout.height).toBeGreaterThanOrEqual(270)
  })

  it('supports more than eight nodes without coordinate collisions', () => {
    const nodes = Array.from({ length: 13 }, (_, index) => ({ id: `n${index + 1}` }))
    const layout = layoutDagNodes(nodes)
    const positions = Object.values(layout.positions)
    expect(positions).toHaveLength(13)
    expect(new Set(positions.map(({ x, y }) => `${x}:${y}`)).size).toBe(13)
  })

  it('keeps isolated nodes in the layout', () => {
    const layout = layoutDagNodes([{ id: 'isolated' }, { id: 'conditional' }])
    expect(layout.positions.isolated).toBeTruthy()
    expect(layout.positions.conditional).toBeTruthy()
  })
})
