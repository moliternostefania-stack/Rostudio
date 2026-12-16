import type { InsertSettings, Part, PartMaterial, PartShape, Vec3 } from './types'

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

/** A handful of Roblox BrickColors for the quick colour row. */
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

/** How each material is drawn, and what it becomes in the .rbxlx export. */
export type MaterialSpec = {
  id: PartMaterial
  label: string
  roughness: number
  metalness: number
  /** Below 1 the part is see-through. */
  opacity: number
  /** 0 for none; a Neon part glows in its own colour. */
  glow: number
}

export const MATERIALS: MaterialSpec[] = [
  { id: 'SmoothPlastic', label: 'Plastic', roughness: 0.52, metalness: 0.04, opacity: 1, glow: 0 },
  { id: 'Neon', label: 'Neon', roughness: 0.45, metalness: 0, opacity: 1, glow: 1.2 },
  { id: 'Glass', label: 'Glass', roughness: 0.06, metalness: 0, opacity: 0.34, glow: 0 },
  { id: 'Metal', label: 'Metal', roughness: 0.26, metalness: 1, opacity: 1, glow: 0 },
  { id: 'Wood', label: 'Wood', roughness: 0.94, metalness: 0, opacity: 1, glow: 0 },
  { id: 'Brick', label: 'Brick', roughness: 0.92, metalness: 0, opacity: 1, glow: 0 },
  { id: 'Concrete', label: 'Concrete', roughness: 0.95, metalness: 0, opacity: 1, glow: 0 },
  { id: 'Granite', label: 'Granite', roughness: 0.78, metalness: 0.05, opacity: 1, glow: 0 },
  { id: 'Marble', label: 'Marble', roughness: 0.3, metalness: 0.02, opacity: 1, glow: 0 },
  { id: 'Slate', label: 'Slate', roughness: 0.85, metalness: 0.04, opacity: 1, glow: 0 },
  { id: 'Cobblestone', label: 'Cobblestone', roughness: 0.94, metalness: 0, opacity: 1, glow: 0 },
  { id: 'WoodPlanks', label: 'Wood planks', roughness: 0.9, metalness: 0, opacity: 1, glow: 0 },
  { id: 'Grass', label: 'Grass', roughness: 0.96, metalness: 0, opacity: 1, glow: 0 },
  { id: 'Sand', label: 'Sand', roughness: 0.97, metalness: 0, opacity: 1, glow: 0 },
  { id: 'Fabric', label: 'Fabric', roughness: 0.98, metalness: 0, opacity: 1, glow: 0 },
  { id: 'Ice', label: 'Ice', roughness: 0.08, metalness: 0, opacity: 0.72, glow: 0 },
  { id: 'DiamondPlate', label: 'Diamond plate', roughness: 0.32, metalness: 0.85, opacity: 1, glow: 0 },
]

export function getMaterial(id: PartMaterial): MaterialSpec {
  return MATERIALS.find((material) => material.id === id) ?? MATERIALS[0]
}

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
  { shape: 'cornerWedge', label: 'Corner wedge', size: [4, 4, 4], color: '#4b974b' },
  { shape: 'spawnLocation', label: 'SpawnLocation', size: [12, 1, 12], color: '#a3a2a5' },
]

export function getSpec(shape: PartShape): PartSpec {
  return PART_SPECS.find((spec) => spec.shape === shape) ?? PART_SPECS[0]
}

/** What the Insert tool starts from in a place that has no last part yet. */
export const DEFAULT_INSERT: InsertSettings = {
  shape: 'block',
  size: [4, 4, 4],
  color: '#a3a2a5',
  material: 'SmoothPlastic',
}

/**
 * Half-extents of a part's box once it is turned: the axis-aligned shadow it
 * covers. Matches three's Euler 'XYZ' rotation order, which is what the meshes
 * use, so this is the same box the viewport draws and the camera frames.
 */
export function partShadow(size: Vec3, rotation: Vec3): Vec3 {
  const [rx, ry, rz] = rotation.map((value) => (value * Math.PI) / 180) as Vec3
  const a = Math.cos(rx)
  const b = Math.sin(rx)
  const c = Math.cos(ry)
  const d = Math.sin(ry)
  const e = Math.cos(rz)
  const f = Math.sin(rz)
  const hx = size[0] / 2
  const hy = size[1] / 2
  const hz = size[2] / 2
  // Rows of the rotation matrix, as three builds it for Euler order 'XYZ'.
  const m11 = c * e
  const m12 = -c * f
  const m13 = d
  const m21 = a * f + b * e * d
  const m22 = a * e - b * f * d
  const m23 = -b * c
  const m31 = b * f - a * e * d
  const m32 = b * e + a * f * d
  const m33 = a * c
  // Quarter turns leave float dust (cos 90 is not quite 0); keep the extents
  // exact so a face and the parts laid on it land on whole numbers.
  const clean = (value: number) => (Math.abs(value) < 1e-9 ? 0 : Math.round(value * 1e9) / 1e9)
  return [
    clean(Math.abs(m11) * hx + Math.abs(m12) * hy + Math.abs(m13) * hz),
    clean(Math.abs(m21) * hx + Math.abs(m22) * hy + Math.abs(m23) * hz),
    clean(Math.abs(m31) * hx + Math.abs(m32) * hy + Math.abs(m33) * hz),
  ]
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
      part.name === other.name &&
      part.parentId === other.parentId &&
      part.shape === other.shape &&
      part.color === other.color &&
      part.material === other.material &&
      (part.transparency ?? 0) === (other.transparency ?? 0) &&
      (part.canCollide ?? true) === (other.canCollide ?? true) &&
      part.size.every((value, axis) => value === other.size[axis]) &&
      part.position.every((value, axis) => value === other.position[axis]) &&
      part.rotation.every((value, axis) => value === other.rotation[axis])
    )
  })
}

export function createPart(
  shape: PartShape,
  x: number,
  z: number,
  existing: Part[],
  /** The Insert tool's last size, colour and material, if the place has any. */
  look?: Pick<InsertSettings, 'size' | 'color' | 'material'>,
): Part {
  const spec = getSpec(shape)
  const size = look?.size ?? spec.size
  return {
    id: createId(),
    name: nextName(shape, existing),
    shape,
    // The part rests on the ground: its centre sits half a part above it.
    position: [x, size[1] / 2, z],
    size: [size[0], size[1], size[2]],
    rotation: [0, 0, 0],
    color: look?.color ?? spec.color,
    material: look?.material ?? 'SmoothPlastic',
    transparency: 0,
    canCollide: true,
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

/**
 * Fresh copies of every chosen part, keeping the group's shape and offset.
 * A copied child follows the copied parent, not the original one.
 */
export function duplicateParts(parts: Part[], ids: string[]): Part[] {
  const chosen = parts.filter((part) => ids.includes(part.id))
  const copies: Part[] = []
  const copyIds = new Map<string, string>()
  for (const part of chosen) {
    const copy = duplicatePart(part, [...parts, ...copies])
    copyIds.set(part.id, copy.id)
    copies.push(copy)
  }
  return copies.map((copy) => {
    if (!copy.parentId) return copy
    const parentId = copyIds.get(copy.parentId)
    return parentId ? { ...copy, parentId } : { ...copy, parentId: undefined }
  })
}

/** The chosen parts plus the children of any chosen parent, at any depth. */
export function groupIds(parts: Part[], ids: string[]): string[] {
  const chosen = new Set(ids)
  let grew = true
  while (grew) {
    grew = false
    for (const part of parts) {
      if (part.parentId && chosen.has(part.parentId) && !chosen.has(part.id)) {
        chosen.add(part.id)
        grew = true
      }
    }
  }
  return [...chosen]
}

/** True when `ancestorId` sits above `id`, so a group can never loop on itself. */
export function isAncestor(parts: Part[], ancestorId: string, id: string): boolean {
  const seen = new Set<string>()
  let cursor = parts.find((part) => part.id === id)
  while (cursor?.parentId && !seen.has(cursor.parentId)) {
    if (cursor.parentId === ancestorId) return true
    const parentId = cursor.parentId
    seen.add(parentId)
    cursor = parts.find((part) => part.id === parentId)
  }
  return false
}

/** The box around a set of parts, which is where the handles sit for a group. */
export function boundsOf(parts: Part[]): { centre: Vec3; size: Vec3 } | null {
  if (parts.length === 0) return null
  const min: Vec3 = [Infinity, Infinity, Infinity]
  const max: Vec3 = [-Infinity, -Infinity, -Infinity]
  for (const part of parts) {
    for (let axis = 0; axis < 3; axis += 1) {
      const half = part.size[axis] / 2
      min[axis] = Math.min(min[axis], part.position[axis] - half)
      max[axis] = Math.max(max[axis], part.position[axis] + half)
    }
  }
  return {
    centre: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
    size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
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
  rotation[1] = (((rotation[1] + degrees) % 360) + 360) % 360
  return { ...part, rotation }
}

export function setMaterial(part: Part, material: PartMaterial): Part {
  return { ...part, material }
}

/** Sets how see-through a part is: 0 is solid, 1 is invisible. */
export function setTransparency(part: Part, value: number): Part {
  return { ...part, transparency: clamp(Math.round(value * 100) / 100, 0, 1) }
}

/** Sets whether the Play-test character bumps into this part. */
export function setCanCollide(part: Part, canCollide: boolean): Part {
  return { ...part, canCollide }
}

/** Sets a free turn around one axis in degrees, the way Orientation does in Studio. */
export function setRotation(part: Part, axis: 0 | 1 | 2, value: number): Part {
  const rotation: Vec3 = [part.rotation[0], part.rotation[1], part.rotation[2]]
  rotation[axis] = clamp(Math.round(value * 100) / 100, -360, 360)
  return { ...part, rotation }
}

function nextName(shape: PartShape, existing: Part[]): string {
  const label = getSpec(shape).label
  const count = existing.filter((part) => part.shape === shape).length + 1
  // Studio names the first pad SpawnLocation, then numbers the next ones.
  if (shape === 'spawnLocation') return count === 1 ? label : `${label} ${count}`
  return `${label} ${count}`
}

function createId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `part-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
