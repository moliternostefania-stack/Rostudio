import { useCallback, useState } from 'react'
import type { Part } from './types'

/** How many undo steps the studio keeps. */
const LIMIT = 60

type Snapshot = { parts: Part[]; tag: string }

/**
 * Undo/redo for the place's parts. `record` takes the parts as they were
 * *before* an edit, so undo is just restoring the last recorded snapshot.
 *
 * Number fields commit on every keystroke, so they record with a `coalesce`
 * tag that stays the same for as long as one field is being typed into: those
 * keystrokes collapse into the single undo step they belong to.
 */
export function usePartHistory() {
  const [past, setPast] = useState<Snapshot[]>([])
  const [future, setFuture] = useState<Snapshot[]>([])

  const record = useCallback((previous: Part[], tag = 'edit', coalesce = false) => {
    setPast((entries) => {
      if (coalesce && entries.length > 0 && entries[entries.length - 1].tag === tag) {
        // Still the same edit: keep the snapshot from before it began.
        return entries
      }
      const next = [...entries, { parts: previous, tag }]
      return next.length > LIMIT ? next.slice(next.length - LIMIT) : next
    })
    setFuture([])
  }, [])

  const undo = useCallback(
    (current: Part[]): Part[] | null => {
      if (past.length === 0) return null
      const entry = past[past.length - 1]
      setPast(past.slice(0, -1))
      setFuture([...future, { parts: current, tag: entry.tag }])
      return entry.parts
    },
    [past, future],
  )

  const redo = useCallback(
    (current: Part[]): Part[] | null => {
      if (future.length === 0) return null
      const entry = future[future.length - 1]
      setFuture(future.slice(0, -1))
      setPast([...past, { parts: current, tag: entry.tag }])
      return entry.parts
    },
    [past, future],
  )

  return {
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    record,
    undo,
    redo,
  }
}
