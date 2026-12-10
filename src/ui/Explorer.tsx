import { useState } from 'react'
import { getMaterial, getSpec } from '../parts'
import { TEMPLATE_LABEL } from '../templates'
import type { Part, TemplateId, Vec3 } from '../types'
import {
  ChevronDownIcon,
  CubeIcon,
  LayersIcon,
  PART_ICONS,
  PeopleIcon,
  SearchIcon,
  SunIcon,
} from './icons'

type Props = {
  template: TemplateId
  parts: Part[]
  selectedIds: string[]
  /** Taps grow the selection instead of replacing it. */
  multi: boolean
  onSelect: (id: string | null, additive: boolean) => void
}

/** Whole numbers stay short; a typed size with decimals keeps one place. */
function sizeText(size: Vec3): string {
  return size.map((value) => (Number.isInteger(value) ? value : value.toFixed(1))).join(' × ')
}

export function Explorer({ template, parts, selectedIds, multi, onSelect }: Props) {
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const shown = needle
    ? parts.filter((part) =>
        `${part.name} ${getSpec(part.shape).label} ${part.material} ${getMaterial(part.material).label}`
          .toLowerCase()
          .includes(needle),
      )
    : parts
  const selected = selectedIds.length

  return (
    <div className="tree" aria-label="Explorer tree">
      <div className="treesearch">
        <SearchIcon size={15} />
        <input
          type="search"
          value={query}
          aria-label="Search parts"
          placeholder="Search parts"
          onChange={(event) => setQuery(event.target.value)}
        />
        {needle !== '' && (
          <button
            type="button"
            className="treesearch-clear"
            aria-label="Clear search"
            onClick={() => setQuery('')}
          >
            ×
          </button>
        )}
      </div>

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

      <div className="row tree-group">
        <span className="row-chev">
          <ChevronDownIcon size={14} />
        </span>
        <span className="row-icon">
          <CubeIcon size={16} />
        </span>
        <span>Parts</span>
        <span className="row-count">{parts.length}</span>
      </div>

      {shown.map((part) => {
        const Icon = PART_ICONS[part.shape]
        const chosen = selectedIds.includes(part.id)
        return (
          <button
            key={part.id}
            type="button"
            className="row child row-btn part-row"
            aria-pressed={chosen}
            onClick={() => onSelect(part.id, multi)}
          >
            <span className="row-icon">
              <Icon size={16} />
            </span>
            <span className="row-main">
              <span className="row-name">{part.name}</span>
              <span className="row-meta">
                {sizeText(part.size)} studs · {getMaterial(part.material).label}
              </span>
            </span>
            <span className="row-dot" style={{ background: part.color }} />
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
          ? 'No parts yet. Use Insert to add a block, sphere, cylinder, wedge or corner wedge.'
          : needle !== ''
            ? shown.length === 0
              ? `No parts match “${query.trim()}”.`
              : `Showing ${shown.length} of ${parts.length} parts${selected > 0 ? ` · ${selected} selected` : ''}`
            : `${parts.length} ${parts.length === 1 ? 'part' : 'parts'} in the workspace.${
                selected > 0 ? ` ${selected} selected.` : ''
              }`}
      </p>
    </div>
  )
}
