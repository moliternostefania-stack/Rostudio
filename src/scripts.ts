import type { ScriptItem, ScriptKind } from './types'

/** The Explorer objects the + menu offers beside a part. */
export const SCRIPT_KINDS: ScriptKind[] = ['Script', 'LocalScript', 'ModuleScript', 'Folder']

export const SCRIPT_LABEL: Record<ScriptKind, string> = {
  Script: 'Script',
  LocalScript: 'Local Script',
  ModuleScript: 'Module Script',
  Folder: 'Folder',
}

/** The Script, LocalScript and ModuleScript every new place starts with. */
export function createDefaultScripts(): ScriptItem[] {
  return [
    { id: createId(), name: 'Main Script', kind: 'Script' },
    { id: createId(), name: 'LocalScript', kind: 'LocalScript' },
    { id: createId(), name: 'ModuleScript', kind: 'ModuleScript' },
  ]
}

/** A new script, local script, module script or folder under the chosen item. */
export function createScript(
  kind: ScriptKind,
  existing: ScriptItem[],
  parentId?: string,
): ScriptItem {
  const label = SCRIPT_LABEL[kind]
  const used = new Set(existing.map((script) => script.name))
  let name = label
  let next = 2
  while (used.has(name)) {
    name = `${label} ${next}`
    next += 1
  }
  return {
    id: createId(),
    name,
    kind,
    parentId,
  }
}

/** True when two lists hold exactly the same scripts, in the same order. */
export function sameScripts(a: ScriptItem[], b: ScriptItem[]): boolean {
  if (a.length !== b.length) return false
  return a.every((script, index) => {
    const other = b[index]
    return (
      script.id === other.id &&
      script.name === other.name &&
      script.kind === other.kind &&
      script.parentId === other.parentId &&
      script.source === other.source
    )
  })
}

/** The chosen scripts plus the scripts under any chosen one, at any depth. */
export function scriptIds(scripts: ScriptItem[], ids: string[]): string[] {
  const chosen = new Set(ids)
  let grew = true
  while (grew) {
    grew = false
    for (const script of scripts) {
      if (script.parentId && chosen.has(script.parentId) && !chosen.has(script.id)) {
        chosen.add(script.id)
        grew = true
      }
    }
  }
  return [...chosen]
}

function createId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `script-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`
}
