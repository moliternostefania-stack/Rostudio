import { useEffect, useRef } from 'react'
import type { Part, TemplateId } from '../types'
import { createViewport, type ViewportHandle } from './createViewport'

type Props = {
  template: TemplateId
  parts: Part[]
  selectedId: string | null
  placing: boolean
  onSelect: (id: string | null) => void
  onPlace: (point: { x: number; z: number }) => void
}

export function Viewport({ template, parts, selectedId, placing, onSelect, onPlace }: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const handleRef = useRef<ViewportHandle | null>(null)
  const callbacksRef = useRef({ onSelect, onPlace })
  const latestRef = useRef({ parts, selectedId, placing })

  callbacksRef.current = { onSelect, onPlace }
  latestRef.current = { parts, selectedId, placing }

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const handle = createViewport(host, {
      template,
      parts: latestRef.current.parts,
      selectedId: latestRef.current.selectedId,
      placing: latestRef.current.placing,
      callbacks: {
        onSelect: (id) => callbacksRef.current.onSelect(id),
        onPlace: (point) => callbacksRef.current.onPlace(point),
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

  return <div className="viewport" ref={hostRef} />
}
