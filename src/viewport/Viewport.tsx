import { useEffect, useRef } from 'react'
import type { Part, TemplateId } from '../types'
import { createViewport, type ViewportHandle } from './createViewport'

type Props = {
  template: TemplateId
  parts: Part[]
  selectedId: string | null
  placing: boolean
  moving: boolean
  onSelect: (id: string | null) => void
  onGroundPick: (point: { x: number; z: number }) => void
}

export function Viewport({
  template,
  parts,
  selectedId,
  placing,
  moving,
  onSelect,
  onGroundPick,
}: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const handleRef = useRef<ViewportHandle | null>(null)
  const callbacksRef = useRef({ onSelect, onGroundPick })
  const latestRef = useRef({ parts, selectedId, placing, moving })

  callbacksRef.current = { onSelect, onGroundPick }
  latestRef.current = { parts, selectedId, placing, moving }

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const handle = createViewport(host, {
      template,
      parts: latestRef.current.parts,
      selectedId: latestRef.current.selectedId,
      placing: latestRef.current.placing,
      moving: latestRef.current.moving,
      callbacks: {
        onSelect: (id) => callbacksRef.current.onSelect(id),
        onGroundPick: (point) => callbacksRef.current.onGroundPick(point),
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

  return <div className="viewport" ref={hostRef} />
}
