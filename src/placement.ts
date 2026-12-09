import { PLATE_SIZE, STUD_GRID, partShadow, snapPlacement } from './parts'
import type { Part, Vec3 } from './types'

/** The ground a surface covers, in studs. */
export type Footprint = { minX: number; maxX: number; minZ: number; maxZ: number }

/** A face parts can be dropped onto: how high it is, and how wide. */
export type Surface = { y: number; footprint: Footprint }

/** A drag can lay this many parts; a bigger rectangle is a slip, not a build. */
export const MAX_RUN = 64

/**
 * The ground a part covers and the height of its underside, with its rotation
 * folded in through `partShadow`: a turned plank does not cover the box its
 * unturned size suggests.
 */
export function partBody(part: Part): { footprint: Footprint; bottom: number } {
  const shadow = partShadow(part.size, part.rotation)
  return {
    bottom: part.position[1] - shadow[1],
    footprint: {
      minX: part.position[0] - shadow[0],
      maxX: part.position[0] + shadow[0],
      minZ: part.position[2] - shadow[2],
      maxZ: part.position[2] + shadow[2],
    },
  }
}

/** The top face of a part and the ground it covers. */
export function topSurface(part: Part): Surface {
  return { y: part.position[1] + partShadow(part.size, part.rotation)[1], footprint: partBody(part).footprint }
}

/** The baseplate: flat, and as wide as the plate. */
export function plateSurface(): Surface {
  const half = PLATE_SIZE / 2
  return { y: 0, footprint: { minX: -half, maxX: half, minZ: -half, maxZ: half } }
}

/**
 * Moves a centre so a part of `size` sits inside the footprint. A part wider
 * than the footprint is centred on it instead of hanging over an edge.
 */
export function clampIntoFootprint(
  x: number,
  z: number,
  size: Vec3,
  footprint: Footprint,
): { x: number; z: number } {
  const axis = (value: number, min: number, max: number, half: number) => {
    const low = min + half
    const high = max - half
    return low > high ? (min + max) / 2 : Math.min(high, Math.max(low, value))
  }
  return {
    x: axis(x, footprint.minX, footprint.maxX, size[0] / 2),
    z: axis(z, footprint.minZ, footprint.maxZ, size[2] / 2),
  }
}

/** The ground a part of `size` centred on `cell` covers. */
export function cellFootprint(cell: { x: number; z: number }, size: Vec3): Footprint {
  return {
    minX: cell.x - size[0] / 2,
    maxX: cell.x + size[0] / 2,
    minZ: cell.z - size[2] / 2,
    maxZ: cell.z + size[2] / 2,
  }
}

/** A shared edge is not an overlap; shared ground is. */
const OVERLAP = 1e-6

export function overlaps(a: Footprint, b: Footprint): boolean {
  return (
    a.minX < b.maxX - OVERLAP &&
    a.maxX > b.minX + OVERLAP &&
    a.minZ < b.maxZ - OVERLAP &&
    a.maxZ > b.minZ + OVERLAP
  )
}

/**
 * The centres a drag reaches along one axis, from the start cell: one per part
 * width the finger travelled, stopping where the next part would not fit on
 * the surface instead of hanging off its edge.
 */
function axisCells(
  start: number,
  travel: number,
  stride: number,
  fit: (value: number) => number,
): number[] {
  const reach = Math.min(Math.floor(Math.abs(travel) / stride + 1e-6) + 1, MAX_RUN)
  const direction = travel < 0 ? -1 : 1
  const cells = [start]
  for (let index = 1; index < reach; index += 1) {
    const next = start + index * stride * direction
    if (Math.abs(fit(next) - next) > 1e-6) break
    cells.push(next)
  }
  return cells
}

/**
 * The cells a tap or drag lays on a surface: one for a tap, and for a drag the
 * filled rectangle its start and pointer span -- one part per width travelled
 * on each axis. Neighbours abut exactly, the fill stops where a part would no
 * longer fit on the surface, and cells in `taken` -- parts already standing on
 * that same face -- are left alone, so the rectangle stays flat and unbroken.
 */
export function fillCells(options: {
  first: { x: number; z: number }
  pointer: { x: number; z: number }
  size: Vec3
  footprint: Footprint
  taken?: ReadonlyArray<Footprint>
}): Array<{ x: number; z: number }> {
  const { first, pointer, size, footprint } = options
  const snapped = snapPlacement(first.x, first.z)
  const cell = clampIntoFootprint(snapped.x, snapped.z, size, footprint)
  const across = axisCells(cell.x, pointer.x - first.x, Math.max(size[0], 0.01), (x) =>
    clampIntoFootprint(x, cell.z, size, footprint).x,
  )
  const deep = axisCells(cell.z, pointer.z - first.z, Math.max(size[2], 0.01), (z) =>
    clampIntoFootprint(cell.x, z, size, footprint).z,
  )
  // Whole rows only, so the cap never leaves a half-filled edge.
  const rows = Math.min(deep.length, Math.max(1, Math.floor(MAX_RUN / across.length)))
  const cells: Array<{ x: number; z: number }> = []
  for (const z of deep.slice(0, rows)) {
    for (const x of across) cells.push({ x, z })
  }
  const taken = options.taken ?? []
  if (taken.length === 0) return cells
  // A cell that already holds a part on this face is filled: lay nothing there
  // rather than a duplicate on it, and keep the rest of the rectangle.
  return cells.filter((spot) => !taken.some((other) => overlaps(cellFootprint(spot, size), other)))
}

/** Where a part of `size` sits on a cell so its bottom touches the face. */
export function restingPosition(cell: { x: number; z: number }, surface: Surface, size: Vec3): Vec3 {
  return [cell.x, surface.y + size[1] / 2, cell.z]
}

/** A box in three dimensions: the ground a part covers and the height it spans. */
export type Box = Footprint & { minY: number; maxY: number }

/** A part's box, with its rotation folded in the same way `partShadow` does. */
export function partBox(part: Part): Box {
  const body = partBody(part)
  const half = partShadow(part.size, part.rotation)[1]
  return { ...body.footprint, minY: body.bottom, maxY: body.bottom + half * 2 }
}

/** Two boxes share space; boxes that only touch faces do not. */
export function boxesOverlap(a: Box, b: Box): boolean {
  return overlaps(a, b) && a.minY < b.maxY - OVERLAP && a.maxY > b.minY + OVERLAP
}

/**
 * Keeps a cell inside the span a part covers: the first column of a wall drag
 * lines up with the part under the finger, so a drag begun on the seam between
 * two parts sits flush with the part it touched instead of straddling both.
 * A part narrower than the new one is centred on it.
 */
function pinInto(value: number, min: number, max: number, width: number): number {
  const low = min + width / 2
  const high = max - width / 2
  return low > high ? (min + max) / 2 : Math.min(high, Math.max(low, value))
}

/**
 * Where a column against a face stands: the cell beside the face, on the
 * ground, half a part out from it along the face's horizontal normal.
 */
export function wallCell(options: {
  support: Box
  normal: Vec3
  at: { x: number; z: number }
  size: Vec3
  footprint: Footprint
}): { x: number; z: number } {
  const { support, normal, at, size, footprint } = options
  const snapped = snapPlacement(at.x, at.z)
  const acrossX = Math.abs(normal[0]) >= Math.abs(normal[2])
  // The column is pinned to the span of the part under the finger, so it lines
  // up with that part rather than with a grid cell that may fall on its edge.
  const along = acrossX
    ? pinInto(snapped.z, support.minZ, support.maxZ, size[2])
    : pinInto(snapped.x, support.minX, support.maxX, size[0])
  const beside = acrossX
    ? { x: normal[0] > 0 ? support.maxX + size[0] / 2 : support.minX - size[0] / 2, z: along }
    : { x: along, z: normal[2] > 0 ? support.maxZ + size[2] / 2 : support.minZ - size[2] / 2 }
  return clampIntoFootprint(beside.x, beside.z, size, footprint)
}

/** A bound wider than any floor, so a delete swipe is never clamped short. */
const OPEN_FLOOR: Footprint = { minX: -1e6, maxX: 1e6, minZ: -1e6, maxZ: 1e6 }

/** The grid cell a delete swipe measures with: the default 4-stud block. */
const ERASE_STEP: Vec3 = [STUD_GRID, STUD_GRID, STUD_GRID]

/**
 * The cells a delete swipe covers on the ground: the filled rectangle its start
 * and pointer span, from the plate up, so height never hides a part from it.
 */
export function eraseAreas(options: {
  first: { x: number; z: number }
  pointer: { x: number; z: number }
}): Box[] {
  return fillCells({ ...options, size: ERASE_STEP, footprint: OPEN_FLOOR }).map((cell) => ({
    ...cellFootprint(cell, ERASE_STEP),
    minY: 0,
    maxY: Infinity,
  }))
}

/**
 * The cells a delete swipe covers beside a face: the levels it touched or
 * climbed, one column per width it slid, standing off the face. A cell already
 * filled is covered too -- this is what the swipe takes away, not what it adds.
 */
export function wallEraseAreas(options: {
  support: Box
  normal: Vec3
  at: { x: number; z: number }
  height: number
  start?: number
  across?: number
}): Box[] {
  return wallCells({ ...options, size: ERASE_STEP, footprint: OPEN_FLOOR, taken: [] }).map(
    (place) => ({
      ...cellFootprint({ x: place[0], z: place[2] }, ERASE_STEP),
      minY: place[1] - ERASE_STEP[1] / 2,
      maxY: place[1] + ERASE_STEP[1] / 2,
    }),
  )
}

/** The parts a delete swipe would remove: every part one of its cells touches. */
export function eraseTargets(areas: ReadonlyArray<Box>, parts: ReadonlyArray<Part>): Part[] {
  const boxes = parts.map((part) => partBox(part))
  return parts.filter((_, index) => areas.some((area) => boxesOverlap(boxes[index], area)))
}

/**
 * The centres a wall drag lays beside the face: the level it was touched on,
 * one more per part height the finger climbed, and the levels below it when
 * the finger descends -- down to the ground, never under it. Sliding along the
 * face widens it into a panel, one column per part width the finger travelled,
 * so a wall can be built where it is pointed at, floating or not. A cell that
 * already holds a part is left alone and the panel fills in around it.
 */
export function wallCells(options: {
  support: Box
  normal: Vec3
  at: { x: number; z: number }
  /** How high the finger is on the wall plane, in studs above the ground. */
  height: number
  /** How high on the face the drag began; 0 for a drag from the ground. */
  start?: number
  /** How far along the face the finger slid, in studs. */
  across?: number
  size: Vec3
  footprint: Footprint
  taken?: ReadonlyArray<Box>
}): Vec3[] {
  const { size, height, across = 0, footprint, taken = [] } = options
  const cell = wallCell(options)
  // A face looking along X runs its width in Z, and the other way round.
  const acrossX = Math.abs(options.normal[0]) >= Math.abs(options.normal[2])
  const stride = Math.max(acrossX ? size[2] : size[0], 0.01)
  const along = axisCells(acrossX ? cell.z : cell.x, across, stride, (value) =>
    acrossX
      ? clampIntoFootprint(cell.x, value, size, footprint).z
      : clampIntoFootprint(value, cell.z, size, footprint).x,
  )
  const rise = Math.max(size[1], 0.01)
  // Levels are counted from the ground, and a drag can be touched on any of
  // them, so a wall floats where the finger is instead of dropping to the plate.
  const touched = Math.max(0, Math.floor((options.start ?? 0) / rise + 1e-6))
  // Climbing adds the levels the finger passed beyond the one it touched, and
  // keeps that one; descending fills the levels below it, never under ground.
  const climbing = height >= (options.start ?? 0)
  const bottom = climbing ? touched : Math.min(touched, Math.ceil(height / rise - 1e-6))
  const top = climbing ? Math.max(touched, Math.floor(height / rise + 1e-6) - 1) : touched
  const levels = Math.min(top - bottom + 1, MAX_RUN)
  // Whole columns only, so the cap never leaves a half-built edge.
  const columns = Math.min(along.length, Math.max(1, Math.floor(MAX_RUN / levels)))
  const places: Vec3[] = []
  for (const value of along.slice(0, columns)) {
    const spot = acrossX ? { x: cell.x, z: value } : { x: value, z: cell.z }
    for (let step = 0; step < levels; step += 1) {
      const level = bottom + step
      const y = size[1] / 2 + level * size[1]
      const box: Box = { ...cellFootprint(spot, size), minY: y - size[1] / 2, maxY: y + size[1] / 2 }
      if (taken.some((other) => boxesOverlap(box, other))) continue
      places.push([spot.x, y, spot.z])
    }
  }
  return places
}
