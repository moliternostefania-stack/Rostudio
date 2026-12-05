import type { Part, PartShape, Vec3 } from './types'

/** Parts snap to a 4-stud grid, like a Roblox baseplate drawn out in 4×4 tiles. */
export const STUD_GRID = 4
export const PLATE_SIZE = 512
const PLATE_HALF = PLATE_SIZE / 2

/** Steps the Move and Scale tools nudge a part by. */
export const MOVE_STEP = STUD_GRID
export const SCALE_STEP = STUD_GRID
const MIN_SIZE = 1
const MAX_SIZE = 512

export type BrickColor = { name: string; hex: string }

/** A handful of Roblox BrickColors for the colour picker. */
export const BRICK_COLORS: BrickColor[] = [
  { name: 'Medium stone grey', hex: '#a3a2a5' },
  { name: 'Institutional white', hex: '#f2f3f3' },
  { name: 'Really black', hex: '#1b2a34' },
  { name: 'Bright red', hex: '#c4281c' },
  { name: 'Bright orange', hex: '#d86b1a' },
  { name: 'Bright yellow', hex: '#f5cd30' },
  { name: 'Bright green', hex: '#4b974b' },
  { name: 'Bright blue', hex: '#0d69ac' },
  { name: 'Bright violet', hex: '#6b327c' },
  { name: 'Bright pink', hex: '#e68aa4' },
  { name: 'Reddish brown', hex: '#6b3f24' },
  { name: 'Dark stone grey', hex: '#635f62' },
]

export type PartSpec = {
  shape: PartShape
  label: string
  size: Vec3
  color: string
}

/** Default insert size and Roblox BrickColor for each shape. */
export const PART_SPECS: PartSpec[] = [
  { shape: 'block', label: 'Block', size: [4, 4, 4], color: '#a3a2a5' },
  { shape: 'sphere', label: 'Sphere', size: [4, 4, 4], color: '#c4281c' },
  { shape: 'cylinder', label: 'Cylinder', size: [4, 4, 4], color: '#0d69ac' },
  { shape: 'wedge', label: 'Wedge', size: [4, 4, 4], color: '#f5cd30' },
]

export function getSpec(shape: PartShape): PartSpec {
  return PART_SPECS.find((spec) => spec.shape === shape) ?? PART_SPECS[0]
}

/** The centre of the 4-stud cell that contains `value`. */
export function snapToCellCenter(value: number): number {
  return Math.floor(value / STUD_GRID) * STUD_GRID + STUD_GRID / 2
}

/** Snaps a tapped ground point into the middle of a 4-stud cell inside the plate. */
export function snapPlacement(x: number, z: number): { x: number; z: number } {
  const limit = PLATE_HALF - STUD_GRID / 2
  return {
    x: clamp(snapToCellCenter(x), -limit, limit),
    z: clamp(snapToCellCenter(z), -limit, limit),
  }
}

/** True when two lists hold exactly the same parts, in the same order. */
export function sameParts(a: Part[], b: Part[]): boolean {
  if (a.length !== b.length) return false
  return a.every((part, index) => {
    const other = b[index]
    return (
      part.id === other.id &&
      part.shape === other.shape &&
      part.color === other.color &&
      part.size.every((value, axis) => value === other.size[axis]) &&
      part.position.every((value, axis) => value === other.position[axis]) &&
      part.rotation.every((value, axis) => value === other.rotation[axis])
    )
  })
}

export function createPart(shape: PartShape, x: number, z: number, existing: Part[]): Part {
  const spec = getSpec(shape)
  return {
    id: createId(),
    name: nextName(shape, existing),
    shape,
    // The part rests on the ground: its centre sits half a part above it.
    position: [x, spec.size[1] / 2, z],
    size: [spec.size[0], spec.size[1], spec.size[2]],
    rotation: [0, 0, 0],
    color: spec.color,
  }
}

export function duplicatePart(part: Part, existing: Part[]): Part {
  return {
    ...part,
    id: createId(),
    name: nextName(part.shape, existing),
    position: [part.position[0] + STUD_GRID, part.position[1], part.position[2] + STUD_GRID],
  }
}

/** Moves a part to an exact stud position, keeping it above the ground. */
export function setPosition(part: Part, axis: 0 | 1 | 2, value: number): Part {
  const position: Vec3 = [part.position[0], part.position[1], part.position[2]]
  if (axis === 1) {
    position[1] = clamp(value, part.size[1] / 2, 400)
  } else {
    position[axis] = clamp(value, -PLATE_HALF + 1, PLATE_HALF - 1)
  }
  return { ...part, position }
}

/** Nudges a part along one axis; the Move tool passes a 4-stud step. */
export function nudgePosition(part: Part, axis: 0 | 1 | 2, delta: number): Part {
  return setPosition(part, axis, part.position[axis] + delta)
}

/**
 * Resizes a part. Vertical growth keeps the bottom where it was, so a part on
 * the plate stays on the plate instead of sinking into it.
 */
export function setSize(
  part: Part,
  axis: 0 | 1 | 2,
  value: number,
  minimum = MIN_SIZE,
): Part {
  const size: Vec3 = [part.size[0], part.size[1], part.size[2]]
  const next = clamp(Math.round(value * 100) / 100, minimum, MAX_SIZE)
  const growth = next - size[axis]
  size[axis] = next
  const position: Vec3 = [part.position[0], part.position[1], part.position[2]]
  if (axis === 1) position[1] = Math.max(next / 2, position[1] + growth / 2)
  return { ...part, size, position }
}

/** The Scale tool: whole 4-stud steps, never smaller than one step. */
export function nudgeSize(part: Part, axis: 0 | 1 | 2, delta: number): Part {
  return setSize(part, axis, part.size[axis] + delta, STUD_GRID)
}

/** Rotates a part in 90° steps around the vertical axis. */
export function rotatePart(part: Part, degrees: number): Part {
  const rotation: Vec3 = [part.rotation[0], part.rotation[1], part.rotation[2]]
  rotation[1] = ((rotation[1] + degrees) % 360 + 360) % 360
  return { ...part, rotation }
}

function nextName(shape: PartShape, existing: Part[]): string {
  const label = getSpec(shape).label
  const count = existing.filter((part) => part.shape === shape).length + 1
  return `${label} ${count}`
}

function createId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `part-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
