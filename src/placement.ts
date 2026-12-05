import { PLATE_SIZE, partShadow, snapPlacement } from './parts'
import type { Part, Vec3 } from './types'

/** The ground a surface covers, in studs. */
export type Footprint = { minX: number; maxX: number; minZ: number; maxZ: number }

/** A face parts can be dropped onto: how high it is, and how wide. */
export type Surface = { y: number; footprint: Footprint }

/** A long drag on the plate can lay this many parts; more is a slip, not a build. */
export const MAX_RUN = 64

/**
 * The top face of a part and the ground it covers, with its rotation folded in
 * through `partShadow`: a turned plank's top face is not where the unturned
 * size says it is.
 */
export function topSurface(part: Part): Surface {
  const shadow = partShadow(part.size, part.rotation)
  return {
    y: part.position[1] + shadow[1],
    footprint: {
      minX: part.position[0] - shadow[0],
      maxX: part.position[0] + shadow[0],
      minZ: part.position[2] - shadow[2],
      maxZ: part.position[2] + shadow[2],
    },
  }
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

/**
 * The cells a tap or drag lays on a surface: the snapped cell it started on,
 * then one part per step along the way the finger travelled. Each part abuts
 * its neighbour exactly, and the run stops where the next one would no longer
 * fit on the surface.
 */
export function runCells(options: {
  first: { x: number; z: number }
  pointer: { x: number; z: number }
  size: Vec3
  footprint: Footprint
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
  return cells
}

/** Where a part of `size` sits on a cell so its bottom touches the face. */
export function restingPosition(cell: { x: number; z: number }, surface: Surface, size: Vec3): Vec3 {
  return [cell.x, surface.y + size[1] / 2, cell.z]
}
