import type {
  InsertSettings,
  LightingSettings,
  McpSettings,
  Part,
  PartMaterial,
  PartShape,
  Project,
  ScriptItem,
  ScriptKind,
  TemplateId,
  Vec3,
} from './types'
import { createDefaultScripts, SCRIPT_KINDS } from './scripts'

const STORAGE_KEY = 'rostudio.projects.v1'
const TEMPLATE_IDS: TemplateId[] = ['baseplate', 'flat', 'empty']
const PART_SHAPES: PartShape[] = ['block', 'sphere', 'cylinder', 'wedge', 'cornerWedge', 'spawnLocation']
const PART_MATERIALS: PartMaterial[] = [
  'SmoothPlastic',
  'Neon',
  'Glass',
  'Metal',
  'Wood',
  'Brick',
  'Concrete',
  'Granite',
  'Marble',
  'Slate',
  'Cobblestone',
  'WoodPlanks',
  'Grass',
  'Sand',
  'Fabric',
  'Ice',
  'DiamondPlate',
]

export function loadProjects(): Project[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.flatMap((entry) => {
      const project = parseProject(entry)
      return project ? [project] : []
    })
  } catch {
    return []
  }
}

export function saveProjects(projects: Project[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(projects))
  } catch {
    // Storage can be blocked or full; the app keeps working in memory.
  }
}

export function createProject(existing: Project[], template: TemplateId): Project {
  return {
    id: createId(),
    name: `Place ${existing.length + 1}`,
    template,
    parts: [],
    scripts: createDefaultScripts(),
    updatedAt: Date.now(),
  }
}

function parseProject(value: unknown): Project | null {
  if (typeof value !== 'object' || value === null) return null
  const candidate = value as Record<string, unknown>
  if (typeof candidate.id !== 'string' || typeof candidate.name !== 'string') return null
  if (typeof candidate.updatedAt !== 'number') return null
  const template = candidate.template as TemplateId
  if (!TEMPLATE_IDS.includes(template)) return null
  const parts = Array.isArray(candidate.parts)
    ? candidate.parts.flatMap((entry) => {
        const part = parsePart(entry)
        return part ? [part] : []
      })
    : []
  return {
    id: candidate.id,
    name: candidate.name,
    template,
    parts,
    scripts: parseScripts(candidate.scripts),
    insert: parseInsert(candidate.insert),
    mcp: parseMcp(candidate.mcp),
    lighting: parseLighting(candidate.lighting),
    updatedAt: candidate.updatedAt,
    thumbnail: typeof candidate.thumbnail === 'string' ? candidate.thumbnail : undefined,
  }
}

function parseScripts(value: unknown): ScriptItem[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((entry) => {
    if (typeof entry !== 'object' || entry === null) return []
    const candidate = entry as Record<string, unknown>
    if (typeof candidate.id !== 'string' || typeof candidate.name !== 'string') return []
    const kind = candidate.kind as ScriptKind
    if (!SCRIPT_KINDS.includes(kind)) return []
    return [
      {
        id: candidate.id,
        name: candidate.name,
        kind,
        parentId: typeof candidate.parentId === 'string' ? candidate.parentId : undefined,
        source: typeof candidate.source === 'string' ? candidate.source : undefined,
      },
    ]
  })
}

function parseInsert(value: unknown): InsertSettings | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const candidate = value as Record<string, unknown>
  const shape = candidate.shape as PartShape
  if (!PART_SHAPES.includes(shape)) return undefined
  const size = parseVec3(candidate.size)
  if (!size || size.some((value) => value < 1 || value > 512)) return undefined
  const material = candidate.material as PartMaterial
  if (!PART_MATERIALS.includes(material)) return undefined
  if (typeof candidate.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(candidate.color)) {
    return undefined
  }
  return { shape, size, color: candidate.color, material }
}

function parseMcp(value: unknown): McpSettings | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const candidate = value as Record<string, unknown>
  if (typeof candidate.url !== 'string' || typeof candidate.token !== 'string') return undefined
  return { url: candidate.url, token: candidate.token }
}

function parseLighting(value: unknown): LightingSettings | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const candidate = value as Record<string, unknown>
  const { clockTime, brightness, fogEnd } = candidate
  if (typeof clockTime !== 'number' || !Number.isFinite(clockTime)) return undefined
  if (typeof brightness !== 'number' || !Number.isFinite(brightness)) return undefined
  if (typeof fogEnd !== 'number' || !Number.isFinite(fogEnd)) return undefined
  return {
    clockTime: Math.min(24, Math.max(0, clockTime)),
    brightness: Math.min(3, Math.max(0.2, brightness)),
    fogEnd: Math.min(1200, Math.max(200, fogEnd)),
  }
}

function parsePart(value: unknown): Part | null {
  if (typeof value !== 'object' || value === null) return null
  const candidate = value as Record<string, unknown>
  if (typeof candidate.id !== 'string') return null
  const shape = candidate.shape as PartShape
  if (!PART_SHAPES.includes(shape)) return null
  const position = parseVec3(candidate.position)
  const size = parseVec3(candidate.size)
  if (!position || !size) return null
  const rotation = parseVec3(candidate.rotation) ?? [0, 0, 0]
  const material = candidate.material as PartMaterial
  const transparency = candidate.transparency
  const canCollide = candidate.canCollide
  return {
    id: candidate.id,
    name: typeof candidate.name === 'string' ? candidate.name : 'Part',
    parentId: typeof candidate.parentId === 'string' ? candidate.parentId : undefined,
    shape,
    position,
    size,
    rotation,
    color: typeof candidate.color === 'string' ? candidate.color : '#a3a2a5',
    material: PART_MATERIALS.includes(material) ? material : 'SmoothPlastic',
    transparency:
      typeof transparency === 'number' && Number.isFinite(transparency)
        ? Math.min(1, Math.max(0, transparency))
        : 0,
    canCollide: typeof canCollide === 'boolean' ? canCollide : true,
  }
}

function parseVec3(value: unknown): Vec3 | null {
  if (!Array.isArray(value) || value.length !== 3) return null
  const [x, y, z] = value
  if (typeof x !== 'number' || typeof y !== 'number' || typeof z !== 'number') return null
  return [x, y, z]
}

function createId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `p-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`
}
