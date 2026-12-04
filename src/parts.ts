import type { Part, PartShape, Vec3 } from './types'

/** Parts snap to a 4-stud grid, like a Roblox baseplate drawn out in 4×4 tiles. */
export const STUD_GRID = 4
export const PLATE_SIZE = 512
const PLATE_HALF = PLATE_SIZE / 2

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

export function createPart(shape: PartShape, x: number, z: number, existing: Part[]): Part {
  const spec = getSpec(shape)
  return {
    id: createId(),
    name: nextName(shape, existing),
    shape,
    // The part rests on the ground: its centre sits half a part above it.
    position: [x, spec.size[1] / 2, z],
    size: [spec.size[0], spec.size[1], spec.size[2]],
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
