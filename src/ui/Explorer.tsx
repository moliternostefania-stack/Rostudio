import { TEMPLATE_LABEL } from '../templates'
import type { Part, TemplateId } from '../types'
import {
  ChevronDownIcon,
  CubeIcon,
  LayersIcon,
  PART_ICONS,
  PeopleIcon,
  SunIcon,
} from './icons'

type Props = {
  template: TemplateId
  parts: Part[]
  selectedId: string | null
  onSelect: (id: string | null) => void
}

export function Explorer({ template, parts, selectedId, onSelect }: Props) {
  return (
    <div className="tree" aria-label="Explorer tree">
      <div className="row">
        <span className="row-chev">
          <ChevronDownIcon size={14} />
        </span>
        <span className="row-icon">
          <LayersIcon size={16} />
        </span>
        <span>Workspace</span>
      </div>

      {template !== 'empty' && (
        <div className="row child">
          <span className="row-chev" />
          <span className="row-icon">
            <CubeIcon size={16} />
          </span>
          <span>{TEMPLATE_LABEL[template]}</span>
        </div>
      )}

      {parts.map((part) => {
        const Icon = PART_ICONS[part.shape]
        return (
          <button
            key={part.id}
            type="button"
            className="row child row-btn"
            aria-pressed={part.id === selectedId}
            onClick={() => onSelect(part.id)}
          >
            <span className="row-chev" />
            <span className="row-icon">
              <Icon size={16} />
            </span>
            <span>{part.name}</span>
          </button>
        )
      })}

      <div className="row">
        <span className="row-chev" />
        <span className="row-icon">
          <SunIcon size={16} />
        </span>
        <span>Lighting</span>
      </div>
      <div className="row">
        <span className="row-chev" />
        <span className="row-icon">
          <PeopleIcon size={16} />
        </span>
        <span>Players</span>
      </div>

      <p className="caption">
        {parts.length === 0
          ? 'No parts yet. Use Insert to add a block, sphere, cylinder or wedge.'
          : `${parts.length} ${parts.length === 1 ? 'part' : 'parts'} in the workspace.`}
      </p>
    </div>
  )
}
