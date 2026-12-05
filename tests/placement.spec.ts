import { expect, test } from '@playwright/test'
import { plateSurface, restingPosition, runCells, topSurface } from '../src/placement'
import type { Part } from '../src/types'

/** A 4 x 4 x 20 plank, turned a quarter turn so it lies along X. */
const plank: Part = {
  id: 'plank',
  name: 'Block 1',
  shape: 'block',
  position: [0, 2, 0],
  size: [4, 4, 20],
  rotation: [0, 90, 0],
  color: '#4f8ef7',
  material: 'plastic',
}

const CUBE = [4, 4, 4] as [number, number, number]

test('A turned support offers the top face and footprint it really covers', () => {
  const surface = topSurface(plank)
  // Turned, the plank is 4 tall, 20 wide across X and 4 across Z.
  expect(surface.y).toBe(4)
  expect(surface.footprint).toEqual({ minX: -10, maxX: 10, minZ: -2, maxZ: 2 })

  // A tap 6 studs out lands there, flush on the face: the unturned footprint
  // (x +-2) would have pulled it back to the middle of the part.
  const cells = runCells({ first: { x: 6, z: 0 }, pointer: { x: 6, z: 0 }, size: CUBE, footprint: surface.footprint })
  expect(cells).toEqual([{ x: 6, z: 0 }])
  expect(restingPosition(cells[0], surface, CUBE)).toEqual([6, 6, 0])
})

test('A drag lays flush neighbours and stops where the surface ends', () => {
  const plate = plateSurface()
  const run = runCells({ first: { x: -6, z: 0 }, pointer: { x: 18, z: 0 }, size: CUBE, footprint: plate.footprint })
  expect(run.map((cell) => cell.x)).toEqual([-6, -2, 2, 6, 10, 14, 18])
  for (let index = 1; index < run.length; index += 1) {
    // Neighbours abut exactly: no gap beyond an epsilon, and no overlap.
    expect(Math.abs(run[index].x - run[index - 1].x - CUBE[0])).toBeLessThan(1e-6)
    expect(run[index].z).toBe(run[0].z)
  }

  // The same drag along Z steps in Z and holds X.
  const alongZ = runCells({ first: { x: 0, z: 6 }, pointer: { x: 0, z: 18 }, size: CUBE, footprint: plate.footprint })
  expect(alongZ.map((cell) => cell.z)).toEqual([6, 10, 14, 18])
  expect(new Set(alongZ.map((cell) => cell.x)).size).toBe(1)

  // Across the turned plank the run stops at its edge (x 10, so centres 6)
  // instead of hanging parts off it toward the drag's target.
  const surface = topSurface(plank)
  const stopped = runCells({
    first: { x: -6, z: 0 },
    pointer: { x: 30, z: 0 },
    size: CUBE,
    footprint: surface.footprint,
  })
  expect(stopped.map((cell) => cell.x)).toEqual([-6, -2, 2, 6])
  for (const cell of stopped) {
    expect(Math.abs(cell.x) + CUBE[0] / 2).toBeLessThanOrEqual(10)
    expect(Math.abs(cell.z) + CUBE[2] / 2).toBeLessThanOrEqual(2)
  }
})
