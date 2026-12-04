import { useState } from 'react'
import type { Project, Tool } from '../types'
import { Viewport } from '../viewport/Viewport'
import { Explorer } from './Explorer'
import { PropertiesPanel } from './PropertiesPanel'
import { PublishSheet } from './PublishSheet'
import { TopBar } from './TopBar'
import { ToolRail } from './ToolRail'
import { CloseIcon, LayersIcon, SlidersIcon } from './icons'

type Panel = 'explorer' | 'properties'

const TEMPLATE_LABEL: Record<Project['template'], string> = {
  baseplate: 'Baseplate',
}

type Props = {
  project: Project
  onBack: () => void
}

export function AppShell({ project, onBack }: Props) {
  const [tool, setTool] = useState<Tool>('select')
  const [panel, setPanel] = useState<Panel | null>(null)
  const [publishOpen, setPublishOpen] = useState(false)

  const togglePanel = (next: Panel) => {
    setPanel((current) => (current === next ? null : next))
  }

  return (
    <div className="studio">
      <TopBar
        name={project.name}
        subtitle={TEMPLATE_LABEL[project.template]}
        onBack={onBack}
        onPublish={() => setPublishOpen(true)}
      />

      <div className="stage">
        <Viewport template={project.template} />
        <ToolRail tool={tool} onSelect={setTool} />

        <div className="panelrail">
          <button
            aria-label="Explorer"
            aria-pressed={panel === 'explorer'}
            onClick={() => togglePanel('explorer')}
          >
            <LayersIcon size={20} />
          </button>
          <button
            aria-label="Properties"
            aria-pressed={panel === 'properties'}
            onClick={() => togglePanel('properties')}
          >
            <SlidersIcon size={20} />
          </button>
        </div>

        <p className="hint">Drag to orbit · Two fingers to pan · Pinch to zoom</p>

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
                {panel === 'explorer' ? <Explorer /> : <PropertiesPanel />}
              </div>
            </aside>
          </>
        )}
      </div>

      {publishOpen && <PublishSheet onClose={() => setPublishOpen(false)} />}
    </div>
  )
}
