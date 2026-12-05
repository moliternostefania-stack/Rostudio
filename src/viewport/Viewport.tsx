import { useEffect, useRef } from 'react'
import type { Part, TemplateId, Tool } from '../types'
import { createViewport, type ViewportHandle } from './createViewport'
import type { GizmoChange } from './gizmo'

type Props = {
  template: TemplateId
  parts: Part[]
  selectedId: string | null
  placing: boolean
  moving: boolean
  tool: Tool
  onSelect: (id: string | null) => void
  onGroundPick: (point: { x: number; z: number }) => void
  onGizmoStart: () => void
  onGizmoDrag: (change: GizmoChange) => void
  onGizmoEnd: () => void
}

export function Viewport({
  template,
  parts,
  selectedId,
  placing,
  moving,
  tool,
  onSelect,
  onGroundPick,
  onGizmoStart,
  onGizmoDrag,
  onGizmoEnd,
}: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const handleRef = useRef<ViewportHandle | null>(null)
  const callbacksRef = useRef({ onSelect, onGroundPick, onGizmoStart, onGizmoDrag, onGizmoEnd })
  const latestRef = useRef({ parts, selectedId, placing, moving, tool })

  callbacksRef.current = { onSelect, onGroundPick, onGizmoStart, onGizmoDrag, onGizmoEnd }
  latestRef.current = { parts, selectedId, placing, moving, tool }

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const handle = createViewport(host, {
      template,
      parts: latestRef.current.parts,
      selectedId: latestRef.current.selectedId,
      placing: latestRef.current.placing,
      moving: latestRef.current.moving,
      tool: latestRef.current.tool,
      callbacks: {
        onSelect: (id) => callbacksRef.current.onSelect(id),
        onGroundPick: (point) => callbacksRef.current.onGroundPick(point),
        onGizmoStart: () => callbacksRef.current.onGizmoStart(),
        onGizmoDrag: (change) => callbacksRef.current.onGizmoDrag(change),
        onGizmoEnd: () => callbacksRef.current.onGizmoEnd(),
      },
    })
    handleRef.current = handle
    return () => {
      handle.dispose()
      handleRef.current = null
    }
  }, [template])

  useEffect(() => {
    handleRef.current?.syncParts(parts)
  }, [parts, template])

  useEffect(() => {
    handleRef.current?.setSelected(selectedId)
  }, [selectedId, template])

  useEffect(() => {
    handleRef.current?.setPlacing(placing)
  }, [placing])

  useEffect(() => {
    handleRef.current?.setMoving(moving)
  }, [moving])

  useEffect(() => {
    handleRef.current?.setTool(tool)
  }, [tool])

  return <div className="viewport" ref={hostRef} />
}
