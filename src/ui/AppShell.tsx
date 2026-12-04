import { useState } from 'react'
import {
  createPart,
  duplicatePart,
  getSpec,
  nudgePosition,
  nudgeSize,
  rotatePart,
  setPosition,
  setSize,
} from '../parts'
import { TEMPLATE_LABEL } from '../templates'
import type { Part, PartShape, Project, Tool } from '../types'
import { Viewport } from '../viewport/Viewport'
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
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [tool, setTool] = useState<Tool>('select')
  const [insertShape, setInsertShape] = useState<PartShape | null>(null)
  const [insertOpen, setInsertOpen] = useState(false)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [publishOpen, setPublishOpen] = useState(false)

  const selectedPart = parts.find((part) => part.id === selectedId) ?? null
  const moving = tool === 'move' && selectedPart !== null

  const commitParts = (next: Part[]) => {
    setParts(next)
    onChange({ ...project, parts: next, updatedAt: Date.now() })
  }

  const updateSelected = (mutate: (part: Part) => Part) => {
    if (!selectedId) return
    commitParts(parts.map((part) => (part.id === selectedId ? mutate(part) : part)))
  }

  const groundPick = ({ x, z }: { x: number; z: number }) => {
    if (insertShape) {
      const part = createPart(insertShape, x, z, parts)
      commitParts([...parts, part])
      setSelectedId(part.id)
      return
    }
    if (tool === 'move' && selectedPart) {
      updateSelected((part) => ({
        ...part,
        position: [x, part.position[1], z],
      }))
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
        commitParts(parts.filter((part) => part.id !== selectedId))
        setSelectedId(null)
      }
      setTool('select')
      return
    }

    if (next === 'duplicate') {
      if (selectedPart) {
        const copy = duplicatePart(selectedPart, parts)
        commitParts([...parts, copy])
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
        onBack={onBack}
        onPublish={() => setPublishOpen(true)}
      />

      <div className="stage">
        <Viewport
          template={project.template}
          parts={parts}
          selectedId={selectedId}
          placing={insertShape !== null}
          moving={moving}
          onSelect={setSelectedId}
          onGroundPick={groundPick}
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
              updateSelected((part) => nudgePosition(part, axis, delta))
            }
            onRotate={(degrees: number) => updateSelected((part) => rotatePart(part, degrees))}
            onScale={(axis: Axis, delta: number) =>
              updateSelected((part) => nudgeSize(part, axis, delta))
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
                    onPosition={(axis, value) =>
                      updateSelected((part) => setPosition(part, axis, value))
                    }
                    onSize={(axis, value) => updateSelected((part) => setSize(part, axis, value))}
                    onColor={(color) => updateSelected((part) => ({ ...part, color }))}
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

      {publishOpen && <PublishSheet onClose={() => setPublishOpen(false)} />}
    </div>
  )
}
