import type { Project } from './types'

const STORAGE_KEY = 'rostudio.projects.v1'

export function loadProjects(): Project[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(isProject)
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

export function createProject(existing: Project[]): Project {
  return {
    id: createId(),
    name: `Place ${existing.length + 1}`,
    template: 'baseplate',
    updatedAt: Date.now(),
  }
}

function createId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `p-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`
}

function isProject(value: unknown): value is Project {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.name === 'string' &&
    candidate.template === 'baseplate' &&
    typeof candidate.updatedAt === 'number'
  )
}
