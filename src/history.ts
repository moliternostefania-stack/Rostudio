import { useCallback, useRef, useState } from 'react'
import type { Part, ScriptItem } from './types'

/** How many undo steps the studio keeps. */
const LIMIT = 60

type Snapshot = { parts: Part[]; scripts: ScriptItem[]; tag: string }

/**
 * Undo/redo for the place's parts and Explorer scripts. `record` takes both as
 * they were *before* an edit, so undo is just restoring the last snapshot.
 *
 * The stacks live in refs, not state: an undo that is immediately followed by
 * another (a fast double tap) has to see the stack the first one left behind,
 * not the one from the render that drew the button. A counter in state only
 * re-renders the controls so they can grey out.
 *
 * Number fields commit on every keystroke, so they record with a `coalesce`
 * tag that stays the same for as long as one field is being typed into: those
 * keystrokes collapse into the single undo step they belong to.
 */
export function usePartHistory() {
  const past = useRef<Snapshot[]>([])
  const future = useRef<Snapshot[]>([])
  const [, bump] = useState(0)

  const record = useCallback(
    (previous: Part[], scripts: ScriptItem[], tag = 'edit', coalesce = false) => {
      const entries = past.current
      const last = entries[entries.length - 1]
      if (!(coalesce && last && last.tag === tag)) {
        entries.push({ parts: previous, scripts, tag })
        if (entries.length > LIMIT) entries.shift()
      }
      // A new edit makes anything that was undone unreachable again.
      future.current = []
      bump((count) => count + 1)
    },
    [],
  )

  const undo = useCallback((current: Part[], scripts: ScriptItem[]): Snapshot | null => {
    const entry = past.current.pop()
    if (!entry) return null
    future.current.push({ parts: current, scripts, tag: entry.tag })
    bump((count) => count + 1)
    return entry
  }, [])

  const redo = useCallback((current: Part[], scripts: ScriptItem[]): Snapshot | null => {
    const entry = future.current.pop()
    if (!entry) return null
    past.current.push({ parts: current, scripts, tag: entry.tag })
    bump((count) => count + 1)
    return entry
  }, [])

  return {
    canUndo: past.current.length > 0,
    canRedo: future.current.length > 0,
    record,
    undo,
    redo,
  }
}
