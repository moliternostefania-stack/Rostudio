import { expect, test } from '@playwright/test'
import {
  cellFootprint,
  eraseAreas,
  eraseTargets,
  fillCells,
  plateSurface,
  restingPosition,
  topSurface,
  wallCells,
  wallEraseAreas,
  type Box,
} from '../src/placement'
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

/** A plain block at a position, for the erase tests. */
const partAt = (id: string, x: number, y: number, z: number): Part => ({
  id,
  name: id,
  shape: 'block',
  position: [x, y, z],
  size: CUBE,
  rotation: [0, 0, 0],
  color: '#a3a2a5',
  material: 'SmoothPlastic',
})

test('A turned support offers the top face and footprint it really covers', () => {
  const surface = topSurface(plank)
  // Turned, the plank is 4 tall, 20 wide across X and 4 across Z.
  expect(surface.y).toBe(4)
  expect(surface.footprint).toEqual({ minX: -10, maxX: 10, minZ: -2, maxZ: 2 })

  // A tap 6 studs out lands there, flush on the face: the unturned footprint
  // (x +-2) would have pulled it back to the middle of the part.
  const cells = fillCells({ first: { x: 6, z: 0 }, pointer: { x: 6, z: 0 }, size: CUBE, footprint: surface.footprint })
  expect(cells).toEqual([{ x: 6, z: 0 }])
  expect(restingPosition(cells[0], surface, CUBE)).toEqual([6, 6, 0])
})

test('A drag lays flush neighbours and stops where the surface ends', () => {
  const plate = plateSurface()
  const run = fillCells({ first: { x: -6, z: 0 }, pointer: { x: 18, z: 0 }, size: CUBE, footprint: plate.footprint })
  expect(run.map((cell) => cell.x)).toEqual([-6, -2, 2, 6, 10, 14, 18])
  for (let index = 1; index < run.length; index += 1) {
    // Neighbours abut exactly: no gap beyond an epsilon, and no overlap.
    expect(Math.abs(run[index].x - run[index - 1].x - CUBE[0])).toBeLessThan(1e-6)
    expect(run[index].z).toBe(run[0].z)
  }

  // The same drag along Z steps in Z and holds X.
  const alongZ = fillCells({ first: { x: 0, z: 6 }, pointer: { x: 0, z: 18 }, size: CUBE, footprint: plate.footprint })
  expect(alongZ.map((cell) => cell.z)).toEqual([6, 10, 14, 18])
  expect(new Set(alongZ.map((cell) => cell.x)).size).toBe(1)

  // Across the turned plank the run stops at its edge (x 10, so centres 6)
  // instead of hanging parts off it toward the drag's target.
  const surface = topSurface(plank)
  const stopped = fillCells({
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

test('A run steps over parts already standing on the surface', () => {
  const plate = plateSurface()
  const standing = [cellFootprint({ x: 2, z: 2 }, CUBE)]

  const run = fillCells({
    first: { x: -6, z: 0 },
    pointer: { x: 6, z: 0 },
    size: CUBE,
    footprint: plate.footprint,
    taken: standing,
  })
  // The occupied cell is left as it is; the run keeps going past it.
  expect(run.map((cell) => cell.x)).toEqual([-6, -2, 6])
  expect(run.every((cell) => cell.z === 2)).toBe(true)

  // A tap onto a cell that already holds a part lays nothing at all.
  expect(
    fillCells({ first: { x: 2, z: 2 }, pointer: { x: 2, z: 2 }, size: CUBE, footprint: plate.footprint, taken: standing }),
  ).toEqual([])

  // A part that merely shares an edge is not in the way.
  const beside = [cellFootprint({ x: 10, z: 2 }, CUBE)]
  expect(
    fillCells({ first: { x: 2, z: 2 }, pointer: { x: 2, z: 2 }, size: CUBE, footprint: plate.footprint, taken: beside }),
  ).toEqual([{ x: 2, z: 2 }])
})

test('A drag fills the rectangle its corners span, gap-free and flat', () => {
  const plate = plateSurface()
  const cells = fillCells({ first: { x: -6, z: -6 }, pointer: { x: 2, z: 2 }, size: CUBE, footprint: plate.footprint })
  // Every cell of a 3 x 3 block, once, in rows: no gap and no duplicate.
  expect(cells.map((cell) => `${cell.x}/${cell.z}`)).toEqual([
    '-6/-6',
    '-2/-6',
    '2/-6',
    '-6/-2',
    '-2/-2',
    '2/-2',
    '-6/2',
    '-2/2',
    '2/2',
  ])

  // A part already standing inside the block is left where it is and the rest
  // of the rectangle fills in around it.
  const taken = [cellFootprint({ x: 2, z: -2 }, CUBE)]
  const around = fillCells({
    first: { x: -6, z: -6 },
    pointer: { x: 2, z: 2 },
    size: CUBE,
    footprint: plate.footprint,
    taken,
  })
  expect(around).toHaveLength(8)
  expect(around.some((cell) => cell.x === 2 && cell.z === -2)).toBe(false)
})

test('A drag up a wall stacks parts from the ground, skipping what is there', () => {
  const plate = plateSurface()
  const support: Box = { minX: 0, maxX: 4, minY: 0, maxY: 4, minZ: 0, maxZ: 4 }
  const wall = {
    support,
    normal: [0, 0, 1] as [number, number, number],
    at: { x: 2, z: 4 },
    size: CUBE,
    footprint: plate.footprint,
  }

  // Fourteen studs up is three parts tall, standing beside the face on the ground.
  const column = wallCells({ ...wall, height: 14 })
  expect(column).toEqual([
    [2, 2, 6],
    [2, 6, 6],
    [2, 10, 6],
  ])
  for (let index = 1; index < column.length; index += 1) {
    // Each part rests exactly on the one below it.
    expect(column[index][1] - column[index - 1][1]).toBe(4)
    expect(column[index][0]).toBe(column[0][0])
    expect(column[index][2]).toBe(column[0][2])
  }

  // A climb shorter than one part still lays one, so a short drag builds.
  expect(wallCells({ ...wall, height: 2 })).toEqual([[2, 2, 6]])

  // A level already filled is left alone, and the column carries on above it.
  const taken: Box[] = [{ minX: 0, maxX: 4, minY: 0, maxY: 4, minZ: 4, maxZ: 8 }]
  expect(wallCells({ ...wall, height: 14, taken })).toEqual([
    [2, 6, 6],
    [2, 10, 6],
  ])

  // A face that looks along X puts the column beside it on that axis instead.
  const sideways = wallCells({ ...wall, normal: [1, 0, 0], at: { x: 4, z: 2 }, height: 10 })
  expect(sideways).toEqual([
    [6, 2, 2],
    [6, 6, 2],
  ])
})

test('A drag along a face widens the column into a panel', () => {
  const plate = plateSurface()
  const support: Box = { minX: 0, maxX: 4, minY: 0, maxY: 4, minZ: 0, maxZ: 4 }
  const wall = {
    support,
    normal: [0, 0, 1] as [number, number, number],
    at: { x: 2, z: 4 },
    size: CUBE,
    footprint: plate.footprint,
  }

  // Five studs sideways is a second column, ten up is two parts high: a panel
  // beside the face, not a single stack.
  const panel = wallCells({ ...wall, across: 5, height: 10 })
  expect(panel).toEqual([
    [2, 2, 6],
    [2, 6, 6],
    [6, 2, 6],
    [6, 6, 6],
  ])
  // Every column stands on the ground and its neighbours abut exactly.
  for (const x of [2, 6]) {
    const levels = panel.filter((place) => place[0] === x)
    expect(levels.map((place) => place[1])).toEqual([2, 6])
    expect(levels.every((place) => place[2] === 6)).toBe(true)
  }
  expect(panel[2][0] - panel[0][0]).toBe(4)

  // A cell already filled is left alone and the rest of the panel fills in
  // around it, so nothing is laid twice.
  const taken: Box[] = [{ minX: 4, maxX: 8, minY: 0, maxY: 4, minZ: 4, maxZ: 8 }]
  expect(wallCells({ ...wall, across: 5, height: 10, taken })).toEqual([
    [2, 2, 6],
    [2, 6, 6],
    [6, 6, 6],
  ])

  // Sliding the other way widens on the other side of where the drag began.
  expect(wallCells({ ...wall, across: -5, height: 4 })).toEqual([
    [2, 2, 6],
    [-2, 2, 6],
  ])

  // A face looking along X runs its width in Z, so the panel widens in Z.
  expect(
    wallCells({ ...wall, normal: [1, 0, 0], at: { x: 4, z: 2 }, across: 5, height: 4 }),
  ).toEqual([
    [6, 2, 2],
    [6, 2, 6],
  ])
})

test('A drag begun between two parts starts in front of the part it touched', () => {
  const plate = plateSurface()
  // Two 8-wide parts stand side by side and meet at x = 6, so the seam between
  // them falls between two 4-stud cells: a column begun there must not straddle
  // both parts by half a part each.
  const left: Box = { minX: -2, maxX: 6, minY: 0, maxY: 4, minZ: 0, maxZ: 4 }
  const right: Box = { minX: 6, maxX: 14, minY: 0, maxY: 4, minZ: 0, maxZ: 4 }
  const wall = {
    normal: [0, 0, 1] as [number, number, number],
    at: { x: 6, z: 4 },
    size: CUBE,
    footprint: plate.footprint,
  }

  // The finger is on the seam: the first column lines up with the part it is
  // on, flush with the seam, instead of hanging over both neighbours.
  expect(wallCells({ ...wall, support: right, height: 4 })).toEqual([[8, 2, 6]])
  expect(wallCells({ ...wall, support: left, height: 4 })).toEqual([[4, 2, 6]])

  // Sliding along builds on from that first column, flush at every step.
  expect(wallCells({ ...wall, support: right, height: 4, across: 5 })).toEqual([
    [8, 2, 6],
    [12, 2, 6],
  ])

  // A part already in the first column is skipped, not duplicated, and the
  // column carries on above it.
  const taken: Box[] = [{ minX: 6, maxX: 10, minY: 0, maxY: 4, minZ: 4, maxZ: 8 }]
  expect(wallCells({ ...wall, support: right, height: 10, taken })).toEqual([[8, 6, 6]])

  // The same rule holds along a face that looks the other way: the column
  // lines up inside the part's own span on Z.
  expect(
    wallCells({
      ...wall,
      normal: [1, 0, 0],
      at: { x: 4, z: 6 },
      support: { minX: 0, maxX: 4, minY: 0, maxY: 4, minZ: -2, maxZ: 6 },
      height: 4,
    }),
  ).toEqual([[6, 2, 4]])
})

test('A drag started at height builds the panel where the face was touched', () => {
  const plate = plateSurface()
  const support: Box = { minX: 0, maxX: 4, minY: 0, maxY: 4, minZ: 0, maxZ: 4 }
  const wall = {
    support,
    normal: [0, 0, 1] as [number, number, number],
    at: { x: 2, z: 4 },
    size: CUBE,
    footprint: plate.footprint,
  }

  // A sideways drag on the face six studs up lays its parts at that level,
  // floating beside the face instead of dropping to the ground.
  const floating = wallCells({ ...wall, start: 6, height: 6, across: 5 })
  expect(floating).toEqual([
    [2, 6, 6],
    [6, 6, 6],
  ])
  for (const place of floating) expect(place[1]).toBe(6)

  // Climbing from there stacks the new levels above the touch, still floating.
  expect(wallCells({ ...wall, start: 6, height: 14, across: 0 })).toEqual([
    [2, 6, 6],
    [2, 10, 6],
  ])

  // A cell already filled inside the floating panel is skipped, not duplicated.
  const taken: Box[] = [{ minX: 4, maxX: 8, minY: 4, maxY: 8, minZ: 4, maxZ: 8 }]
  expect(wallCells({ ...wall, start: 6, height: 6, across: 5, taken })).toEqual([[2, 6, 6]])
})

test('A downward drag lays levels below where it began, down to the ground', () => {
  const plate = plateSurface()
  const support: Box = { minX: 0, maxX: 4, minY: 0, maxY: 4, minZ: 0, maxZ: 4 }
  const wall = {
    support,
    normal: [0, 0, 1] as [number, number, number],
    at: { x: 2, z: 4 },
    size: CUBE,
    footprint: plate.footprint,
  }

  // From the second level down to the ground: every level the finger passed.
  expect(wallCells({ ...wall, start: 10, height: 0 })).toEqual([
    [2, 2, 6],
    [2, 6, 6],
    [2, 10, 6],
  ])

  // Stopping halfway down lays only what the finger passed, never below ground.
  expect(wallCells({ ...wall, start: 10, height: 3 })).toEqual([
    [2, 6, 6],
    [2, 10, 6],
  ])

  // A drag that ends at or above where it began never lays below the start.
  expect(wallCells({ ...wall, start: 10, height: 11 })).toEqual([[2, 10, 6]])
})

test('A Delete swipe covers the ground rectangle it spans, at any height', () => {
  // Four cells in a row, from the plate up: height does not matter to an eraser.
  const areas = eraseAreas({ first: { x: -6, z: -2 }, pointer: { x: 6, z: -2 } })
  expect(areas.map((area) => `${area.minX}..${area.maxX}`)).toEqual(['-8..-4', '-4..0', '0..4', '4..8'])
  for (const area of areas) {
    expect([area.minZ, area.maxZ]).toEqual([-4, 0])
    expect([area.minY, area.maxY]).toEqual([0, Infinity])
  }

  const parts = [
    partAt('first', -6, 2, -2),
    partAt('second', 2, 2, -2),
    // A part stacked high above the row is still inside the same footprint.
    partAt('tower', 2, 10, -2),
    // Sharing one edge with the rectangle is not being inside it.
    partAt('beside', 2, 2, 2),
    partAt('far', 30, 2, -2),
  ]
  expect(eraseTargets(areas, parts).map((part) => part.id)).toEqual(['first', 'second', 'tower'])
})

test('A Delete swipe up a face covers the panel beside it, not the wall', () => {
  const support: Box = { minX: 0, maxX: 4, minY: 0, maxY: 4, minZ: 0, maxZ: 4 }
  const wall = { support, normal: [0, 0, 1] as [number, number, number], at: { x: 2, z: 4 } }

  const areas = wallEraseAreas({ ...wall, height: 10 })
  expect(areas.map((area) => `${area.minX}..${area.maxX}/${area.minZ}..${area.maxZ}/${area.minY}..${area.maxY}`)).toEqual([
    '0..4/4..8/0..4',
    '0..4/4..8/4..8',
  ])

  const parts = [
    partAt('support', 2, 2, 2),
    partAt('panel low', 2, 2, 6),
    partAt('panel high', 2, 6, 6),
    partAt('neighbour', 6, 2, 6),
  ]
  // The two panel parts go; the wall being swiped beside and its neighbour stay.
  expect(eraseTargets(areas, parts).map((part) => part.id)).toEqual(['panel low', 'panel high'])

  // Sliding along the face widens the erased panel by one column per width.
  const wide = wallEraseAreas({ ...wall, height: 10, across: 5 })
  expect(wide).toHaveLength(4)
  expect(eraseTargets(wide, parts).map((part) => part.id)).toEqual([
    'panel low',
    'panel high',
    'neighbour',
  ])
})

test('A filled rectangle stops at each surface edge instead of hanging off it', () => {
  // A shelf 20 wide and 8 deep: four parts across and two deep, and no more.
  const shelf = { minX: -10, maxX: 10, minZ: -8, maxZ: 0 }
  const cells = fillCells({ first: { x: -6, z: -2 }, pointer: { x: 40, z: -30 }, size: CUBE, footprint: shelf })
  expect(cells.map((cell) => `${cell.x}/${cell.z}`)).toEqual([
    '-6/-2',
    '-2/-2',
    '2/-2',
    '6/-2',
    '-6/-6',
    '-2/-6',
    '2/-6',
    '6/-6',
  ])
  for (const cell of cells) {
    expect(Math.abs(cell.x) + CUBE[0] / 2).toBeLessThanOrEqual(10)
    expect(cell.z - CUBE[2] / 2).toBeGreaterThanOrEqual(-8)
    expect(cell.z + CUBE[2] / 2).toBeLessThanOrEqual(0)
  }
})
