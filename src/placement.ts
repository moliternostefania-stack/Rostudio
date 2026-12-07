import { PLATE_SIZE, partShadow, snapPlacement } from './parts'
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
