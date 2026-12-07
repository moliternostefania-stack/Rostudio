import { PLATE_SIZE, partShadow, snapPlacement } from './parts'
import type { Part, Vec3 } from './types'

/** The ground a surface covers, in studs. */
export type Footprint = { minX: number; maxX: number; minZ: number; maxZ: number }

/** A face parts can be dropped onto: how high it is, and how wide. */
export type Surface = { y: number; footprint: Footprint }

/** A long drag on the plate can lay this many parts; more is a slip, not a build. */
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
 * The cells a tap or drag lays on a surface: the snapped cell it started on,
 * then one part per step along the way the finger travelled. Each part abuts
 * its neighbour exactly, and the run stops where the next one would no longer
 * fit on the surface. Cells in `taken` -- parts already standing on that same
 * face -- are left alone, so a run crossing them stays one flat row.
 */
export function runCells(options: {
  first: { x: number; z: number }
  pointer: { x: number; z: number }
  size: Vec3
  footprint: Footprint
  taken?: ReadonlyArray<Footprint>
}): Array<{ x: number; z: number }> {
  const { first, pointer, size, footprint } = options
  const snapped = snapPlacement(first.x, first.z)
  const cell = clampIntoFootprint(snapped.x, snapped.z, size, footprint)
  const dx = pointer.x - first.x
  const dz = pointer.z - first.z
  const alongX = Math.abs(dx) >= Math.abs(dz)
  const step = alongX ? Math.max(size[0], 0.01) : Math.max(size[2], 0.01)
  const travel = alongX ? dx : dz
  const wanted = Math.min(Math.floor(Math.abs(travel) / step + 1e-6) + 1, MAX_RUN)
  const direction = travel < 0 ? -1 : 1
  const cells = [cell]
  for (let index = 1; index < wanted; index += 1) {
    const next = alongX
      ? { x: cell.x + index * step * direction, z: cell.z }
      : { x: cell.x, z: cell.z + index * step * direction }
    const fitted = clampIntoFootprint(next.x, next.z, size, footprint)
    // The surface ran out: stop at the edge instead of hanging a part off it.
    if (Math.abs(fitted.x - next.x) > 1e-6 || Math.abs(fitted.z - next.z) > 1e-6) break
    cells.push(next)
  }
  const taken = options.taken ?? []
  if (taken.length === 0) return cells
  // A cell that already holds a part on this face is filled: lay nothing there
  // rather than a duplicate on top of it, and keep going past it.
  return cells.filter((cell) => {
    const box = cellFootprint(cell, size)
    return !taken.some((other) => overlaps(box, other))
  })
}

/** Where a part of `size` sits on a cell so its bottom touches the face. */
export function restingPosition(cell: { x: number; z: number }, surface: Surface, size: Vec3): Vec3 {
  return [cell.x, surface.y + size[1] / 2, cell.z]
}
