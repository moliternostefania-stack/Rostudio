import { useEffect, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { App as DeviceApp } from '@capacitor/app'
import {
  createPart,
  duplicatePart,
  getSpec,
  nudgePosition,
  nudgeSize,
  rotatePart,
  sameParts,
  setPosition,
  setSize,
  STUD_GRID,
} from '../parts'
import { usePartHistory } from '../history'
import { TEMPLATE_LABEL } from '../templates'
import type { Part, PartShape, Project, Tool } from '../types'
import { Viewport } from '../viewport/Viewport'
import type { GizmoChange } from '../viewport/gizmo'
import { Explorer } from './Explorer'
import { InsertSheet } from './InsertSheet'
import { PartToolTray } from './PartToolTray'
import { PropertiesPanel } from './PropertiesPanel'
import { PublishSheet } from './PublishSheet'
import { TopBar } from './TopBar'
import { ToolRail } from './ToolRail'
import { CloseIcon, LayersIcon, SlidersIcon } from './icons'

type Panel = 'explorer' | 'properties'
type Axis = 0 | 1 | 2

type Props = {
  project: Project
  onBack: () => void
  onChange: (project: Project) => void
}

export function AppShell({ project, onBack, onChange }: Props) {
  const [parts, setParts] = useState<Part[]>(project.parts)
  // Read synchronously by the history, so back-to-back edits and undos always
  // start from the state the last one produced.
  const partsRef = useRef(parts)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [tool, setTool] = useState<Tool>('select')
  const [insertShape, setInsertShape] = useState<PartShape | null>(null)
  const [insertOpen, setInsertOpen] = useState(false)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [publishOpen, setPublishOpen] = useState(false)

  const selectedPart = parts.find((part) => part.id === selectedId) ?? null
  const moving = tool === 'move' && selectedPart !== null

  // Android's back gesture closes what is open before it leaves the place.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    let remove: (() => void) | undefined
    void DeviceApp.addListener('backButton', () => {
      if (panel) return setPanel(null)
      if (publishOpen) return setPublishOpen(false)
      if (insertOpen) {
        setInsertOpen(false)
        if (!insertShape) setTool('select')
        return
      }
      if (insertShape) {
        setInsertShape(null)
        setTool('select')
        return
      }
      if (tool !== 'select') return setTool('select')
      if (selectedId) return setSelectedId(null)
      onBack()
    }).then((listener) => {
      remove = () => void listener.remove()
    })
    return () => remove?.()
  }, [panel, publishOpen, insertOpen, insertShape, tool, selectedId, onBack])

  const { canUndo, canRedo, record, undo, redo } = usePartHistory()

  /** Shows a list of parts and saves it with the project. */
  const applyParts = (next: Part[]) => {
    partsRef.current = next
    setParts(next)
    onChange({ ...project, parts: next, updatedAt: Date.now() })
    // A part can disappear under undo, so drop a selection that no longer exists.
    setSelectedId((id) => (id && next.some((part) => part.id === id) ? id : null))
  }

  /** Applies an edit and remembers what it replaced, so it can be undone. */
  const commitParts = (next: Part[], tag = 'edit', coalesce = false) => {
    const previous = partsRef.current
    if (sameParts(previous, next)) return
    record(previous, tag, coalesce)
    applyParts(next)
  }

  const undoEdit = () => {
    const previous = undo(partsRef.current)
    if (previous) applyParts(previous)
  }

  const redoEdit = () => {
    const next = redo(partsRef.current)
    if (next) applyParts(next)
  }

  // A handle drag is one undo step. The snapshot is taken at the drag's first
  // real change, and every update is measured from the part as it was when the
  // drag began, so the whole gesture lands on one history entry.
  const gizmoStart = useRef<Part | null>(null)
  const gizmoRecorded = useRef(false)

  const beginGizmo = () => {
    gizmoStart.current = selectedPart
    gizmoRecorded.current = false
  }

  const dragGizmo = (change: GizmoChange) => {
    const start = gizmoStart.current
    if (!start) return
    const edited =
      change.kind === 'move'
        ? setPosition(start, change.axis, start.position[change.axis] + change.delta)
        : change.kind === 'scale'
          ? setSize(start, change.axis, start.size[change.axis] + change.delta, STUD_GRID)
          : rotatePart(start, change.delta)
    const next = partsRef.current.map((part) => (part.id === start.id ? edited : part))
    if (sameParts(partsRef.current, next)) return
    if (!gizmoRecorded.current) {
      record(partsRef.current, 'gizmo')
      gizmoRecorded.current = true
    }
    applyParts(next)
  }

  const endGizmo = () => {
    gizmoStart.current = null
    gizmoRecorded.current = false
  }

  const groundPick = ({ x, z }: { x: number; z: number }) => {
    if (insertShape) {
      const part = createPart(insertShape, x, z, parts)
      commitParts([...parts, part], 'insert')
      setSelectedId(part.id)
      return
    }
    if (tool === 'move' && selectedPart) {
      commitParts(
        parts.map((part) =>
          part.id === selectedPart.id ? { ...part, position: [x, part.position[1], z] } : part,
        ),
        'move',
      )
    }
  }

  const selectTool = (next: Tool) => {
    if (next === 'part') {
      setInsertOpen(true)
      setTool('part')
      return
    }

    setInsertShape(null)

    if (next === 'delete') {
      if (selectedId) {
        commitParts(
          parts.filter((part) => part.id !== selectedId),
          'delete',
        )
        setSelectedId(null)
      }
      setTool('select')
      return
    }

    if (next === 'duplicate') {
      if (selectedPart) {
        const copy = duplicatePart(selectedPart, parts)
        commitParts([...parts, copy], 'duplicate')
        setSelectedId(copy.id)
      }
      setTool('select')
      return
    }

    setTool(next)
  }

  const hint = insertShape
    ? `Tap the ground to place a ${getSpec(insertShape).label.toLowerCase()}`
    : moving && selectedPart
      ? `Tap the ground to move ${selectedPart.name}`
      : selectedPart
        ? `${selectedPart.name} selected`
        : 'Drag to orbit · Two fingers to pan · Pinch to zoom'

  return (
    <div className="studio">
      <TopBar
        name={project.name}
        subtitle={TEMPLATE_LABEL[project.template]}
        canUndo={canUndo}
        canRedo={canRedo}
        onBack={onBack}
        onUndo={undoEdit}
        onRedo={redoEdit}
        onPublish={() => setPublishOpen(true)}
      />

      <div className="stage">
        <Viewport
          template={project.template}
          parts={parts}
          selectedId={selectedId}
          placing={insertShape !== null}
          moving={moving}
          tool={tool}
          onSelect={setSelectedId}
          onGroundPick={groundPick}
          onGizmoStart={beginGizmo}
          onGizmoDrag={dragGizmo}
          onGizmoEnd={endGizmo}
        />
        <ToolRail tool={tool} onSelect={selectTool} />

        <div className="panelrail">
          <button
            aria-label="Explorer"
            aria-pressed={panel === 'explorer'}
            onClick={() => setPanel(panel === 'explorer' ? null : 'explorer')}
          >
            <LayersIcon size={20} />
          </button>
          <button
            aria-label="Properties"
            aria-pressed={panel === 'properties'}
            onClick={() => setPanel(panel === 'properties' ? null : 'properties')}
          >
            <SlidersIcon size={20} />
          </button>
        </div>

        {!panel && selectedPart && (tool === 'move' || tool === 'rotate' || tool === 'scale') && (
          <PartToolTray
            tool={tool}
            part={selectedPart}
            onNudge={(axis: Axis, delta: number) =>
              commitParts(
                parts.map((part) =>
                  part.id === selectedPart.id ? nudgePosition(part, axis, delta) : part,
                ),
                'nudge',
              )
            }
            onRotate={(degrees: number) =>
              commitParts(
                parts.map((part) =>
                  part.id === selectedPart.id ? rotatePart(part, degrees) : part,
                ),
                'rotate',
              )
            }
            onScale={(axis: Axis, delta: number) =>
              commitParts(
                parts.map((part) =>
                  part.id === selectedPart.id ? nudgeSize(part, axis, delta) : part,
                ),
                'scale',
              )
            }
          />
        )}

        <p className="hint">{hint}</p>

        {panel && (
          <>
            <button className="scrim" aria-label="Close panel" onClick={() => setPanel(null)} />
            <aside className="drawer" aria-label={panel === 'explorer' ? 'Explorer' : 'Properties'}>
              <div className="drawer-head">
                <button
                  className="tab"
                  aria-pressed={panel === 'explorer'}
                  onClick={() => setPanel('explorer')}
                >
                  Explorer
                </button>
                <button
                  className="tab"
                  aria-pressed={panel === 'properties'}
                  onClick={() => setPanel('properties')}
                >
                  Properties
                </button>
                <button className="icon-btn" aria-label="Close panel" onClick={() => setPanel(null)}>
                  <CloseIcon size={18} />
                </button>
              </div>
              <div className="drawer-body">
                {panel === 'explorer' ? (
                  <Explorer
                    template={project.template}
                    parts={parts}
                    selectedId={selectedId}
                    onSelect={setSelectedId}
                  />
                ) : (
                  <PropertiesPanel
                    part={selectedPart}
                    onPosition={(axis, value, session) =>
                      commitParts(
                        parts.map((part) =>
                          part.id === selectedPart?.id ? setPosition(part, axis, value) : part,
                        ),
                        `position-${axis}-${session}`,
                        true,
                      )
                    }
                    onSize={(axis, value, session) =>
                      commitParts(
                        parts.map((part) =>
                          part.id === selectedPart?.id ? setSize(part, axis, value) : part,
                        ),
                        `size-${axis}-${session}`,
                        true,
                      )
                    }
                    onColor={(color) =>
                      commitParts(
                        parts.map((part) =>
                          part.id === selectedPart?.id ? { ...part, color } : part,
                        ),
                        'color',
                      )
                    }
                  />
                )}
              </div>
            </aside>
          </>
        )}

        {insertOpen && (
          <InsertSheet
            shape={insertShape}
            onPick={(shape) => {
              setInsertShape(shape)
              setTool('part')
              setInsertOpen(false)
            }}
            onClose={() => {
              setInsertOpen(false)
              if (!insertShape) setTool('select')
            }}
          />
        )}
      </div>

      {publishOpen && (
        <PublishSheet project={project} onClose={() => setPublishOpen(false)} />
      )}
    </div>
  )
}
