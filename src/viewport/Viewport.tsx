import { useEffect, useRef, type MutableRefObject } from 'react'
import type { LightingSettings, Part, TemplateId, Tool } from '../types'
import { createViewport, type FillRun, type PlaceHit, type ViewportHandle } from './createViewport'
import type { GizmoChange } from './gizmo'

type Props = {
  template: TemplateId
  parts: Part[]
  selectedIds: string[]
  placing: boolean
  moving: boolean
  tool: Tool
  multi: boolean
  /** A play test is running: the character walks with the joystick. */
  playing: boolean
  /** Studio's Lighting service: time of day, brightness and fog distance. */
  lighting: LightingSettings
  /** Camera moves and thumbnails, for the toolbar that sits over the view. */
  apiRef: MutableRefObject<ViewportHandle | null>
  onSelect: (id: string | null, additive: boolean) => void
  onGroundPick: (point: { x: number; z: number }) => void
  onPlace: (hit: PlaceHit) => void
  onFill: (fill: FillRun) => void
  onFillPreview: (fill: FillRun | null) => void
  onGizmoStart: () => void
  onGizmoDrag: (change: GizmoChange) => void
  onGizmoEnd: () => void
  onCameraAngle: (yaw: number, pitch: number) => void
}

export function Viewport({
  template,
  parts,
  selectedIds,
  placing,
  moving,
  tool,
  multi,
  playing,
  lighting,
  apiRef,
  onSelect,
  onGroundPick,
  onPlace,
  onFill,
  onFillPreview,
  onGizmoStart,
  onGizmoDrag,
  onGizmoEnd,
  onCameraAngle,
}: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const callbacksRef = useRef({
    onSelect,
    onGroundPick,
    onPlace,
    onFill,
    onFillPreview,
    onGizmoStart,
    onGizmoDrag,
    onGizmoEnd,
    onCameraAngle,
  })
  const latestRef = useRef({ parts, selectedIds, placing, moving, tool, multi, playing, lighting })

  callbacksRef.current = {
    onSelect,
    onGroundPick,
    onPlace,
    onFill,
    onFillPreview,
    onGizmoStart,
    onGizmoDrag,
    onGizmoEnd,
    onCameraAngle,
  }
  latestRef.current = { parts, selectedIds, placing, moving, tool, multi, playing, lighting }

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const handle = createViewport(host, {
      template,
      parts: latestRef.current.parts,
      selectedIds: latestRef.current.selectedIds,
      placing: latestRef.current.placing,
      moving: latestRef.current.moving,
      tool: latestRef.current.tool,
      multi: latestRef.current.multi,
      lighting: latestRef.current.lighting,
      callbacks: {
        onSelect: (id, additive) => callbacksRef.current.onSelect(id, additive),
        onGroundPick: (point) => callbacksRef.current.onGroundPick(point),
        onPlace: (hit) => callbacksRef.current.onPlace(hit),
        onFill: (fill) => callbacksRef.current.onFill(fill),
        onFillPreview: (fill) => callbacksRef.current.onFillPreview(fill),
        onGizmoStart: () => callbacksRef.current.onGizmoStart(),
        onGizmoDrag: (change) => callbacksRef.current.onGizmoDrag(change),
        onGizmoEnd: () => callbacksRef.current.onGizmoEnd(),
        onCameraAngle: (yaw, pitch) => callbacksRef.current.onCameraAngle(yaw, pitch),
      },
    })
    apiRef.current = handle
    return () => {
      handle.dispose()
      apiRef.current = null
    }
  }, [template, apiRef])

  useEffect(() => {
    apiRef.current?.syncParts(parts)
  }, [parts, template, apiRef])

  useEffect(() => {
    apiRef.current?.setSelected(selectedIds)
  }, [selectedIds, template, apiRef])

  useEffect(() => {
    apiRef.current?.setPlacing(placing)
  }, [placing, apiRef])

  useEffect(() => {
    apiRef.current?.setMoving(moving)
  }, [moving, apiRef])

  useEffect(() => {
    apiRef.current?.setTool(tool)
  }, [tool, apiRef])

  useEffect(() => {
    apiRef.current?.setMulti(multi)
  }, [multi, apiRef])

  useEffect(() => {
    apiRef.current?.setPlaying(playing)
  }, [playing, apiRef])

  useEffect(() => {
    apiRef.current?.setLighting(lighting)
  }, [lighting, apiRef])

  return <div className="viewport" ref={hostRef} />
}
