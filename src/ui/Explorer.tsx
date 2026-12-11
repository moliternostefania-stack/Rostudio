import { Fragment, useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { PART_SPECS, getMaterial, getSpec } from '../parts'
import { TEMPLATE_LABEL } from '../templates'
import type { Part, PartShape, TemplateId, Vec3 } from '../types'
import {
  ChevronDownIcon,
  ChevronRightIcon,
  CubeIcon,
  DuplicateIcon,
  LayersIcon,
  MoreIcon,
  PART_ICONS,
  PencilIcon,
  PeopleIcon,
  SearchIcon,
  SunIcon,
  TrashIcon,
} from './icons'

type Props = {
  template: TemplateId
  parts: Part[]
  selectedIds: string[]
  /** Taps grow the selection instead of replacing it. */
  multi: boolean
  onSelect: (id: string | null, additive: boolean) => void
  /** Gives one part a new name; saved with the place as one undo step. */
  onRename: (id: string, name: string) => void
  /** Puts the chosen parts under one parent; saved as one undo step. */
  onMakeParent: (parentId: string, ids: string[]) => void
  /** Fills every chosen part with a shape (the menu's Shape submenu). */
  onShape: (ids: string[], shape: PartShape) => void
  onDuplicate: (ids: string[]) => void
  onDelete: (ids: string[]) => void
}

/** How long a finger rests on a row before its menu opens. */
const HOLD_MS = 450

/** One plain word for how each shape looks, beside its name. */
const SHAPE_NOTE: Record<PartShape, string> = {
  block: 'Cube',
  sphere: 'Rounded',
  cylinder: 'Rounded',
  wedge: 'Triangle',
  cornerWedge: 'Rounded corner',
}

/** Whole numbers stay short; a typed size with decimals keeps one place. */
function sizeText(size: Vec3): string {
  return size.map((value) => (Number.isInteger(value) ? value : value.toFixed(1))).join(' × ')
}

export function Explorer({
  template,
  parts,
  selectedIds,
  multi,
  onSelect,
  onRename,
  onMakeParent,
  onShape,
  onDuplicate,
  onDelete,
}: Props) {
  const [query, setQuery] = useState('')
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [shapeOpen, setShapeOpen] = useState(false)
  const [renaming, setRenaming] = useState<{ id: string; draft: string } | null>(null)
  /** A press that becomes a hold must not also select the row on release. */
  const hold = useRef<{ timer: number; x: number; y: number } | null>(null)
  const swallowClick = useRef(false)

  const cancelHold = () => {
    if (hold.current) window.clearTimeout(hold.current.timer)
    hold.current = null
  }

  useEffect(() => cancelHold, [])

  const needle = query.trim().toLowerCase()
  const shown = needle
    ? parts.filter((part) =>
        `${part.name} ${getSpec(part.shape).label} ${part.material} ${getMaterial(part.material).label}`
          .toLowerCase()
          .includes(needle),
      )
    : parts
  const selected = selectedIds.length
  const shownIds = new Set(shown.map((part) => part.id))
  /** A child whose parent is filtered out shows at the top, so search never hides it. */
  const roots = shown.filter((part) => !part.parentId || !shownIds.has(part.parentId))
  const childrenOf = (id: string) => shown.filter((part) => part.parentId === id)

  const openMenu = (id: string) => {
    setMenuFor(id)
    setShapeOpen(false)
    setRenaming(null)
  }

  const toggleMenu = (id: string) => {
    if (menuFor === id) {
      setMenuFor(null)
      setShapeOpen(false)
      return
    }
    openMenu(id)
  }

  const startHold = (event: ReactPointerEvent, id: string) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    cancelHold()
    swallowClick.current = false
    const { clientX, clientY } = event
    const timer = window.setTimeout(() => {
      hold.current = null
      swallowClick.current = true
      openMenu(id)
    }, HOLD_MS)
    hold.current = { timer, x: clientX, y: clientY }
  }

  const moveHold = (event: ReactPointerEvent) => {
    const pending = hold.current
    if (!pending) return
    if (Math.hypot(event.clientX - pending.x, event.clientY - pending.y) > 8) cancelHold()
  }

  const saveRename = () => {
    if (!renaming) return
    const name = renaming.draft.trim()
    if (name === '') return
    onRename(renaming.id, name)
    setRenaming(null)
  }

  const renderEntry = (part: Part) => {
    const Icon = PART_ICONS[part.shape]
    const chosen = selectedIds.includes(part.id)
    /** Two or more selected parts are filled together from one row's menu. */
    const targets = chosen && selectedIds.length > 1 ? selectedIds : [part.id]
    const current = getSpec(part.shape)
    const editing = renaming?.id === part.id
    return (
      <div className="part-entry" key={part.id}>
        {renaming?.id === part.id ? (
          <form
            className="row child rename-row"
            onSubmit={(event) => {
              event.preventDefault()
              saveRename()
            }}
          >
            <input
              className="rename-field"
              aria-label="Part name"
              value={renaming.draft}
              maxLength={48}
              autoFocus
              onChange={(event) => setRenaming({ id: part.id, draft: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault()
                  setRenaming(null)
                }
              }}
            />
            <button
              type="submit"
              className="rename-save"
              aria-label="Save name"
              disabled={renaming.draft.trim() === ''}
            >
              ✓
            </button>
            <button
              type="button"
              className="rename-cancel"
              aria-label="Cancel rename"
              onClick={() => setRenaming(null)}
            >
              ×
            </button>
          </form>
        ) : (
          <div className="part-row">
            <button
              type="button"
              className="row child row-btn part-select"
              aria-pressed={chosen}
              onClick={() => {
                if (swallowClick.current) {
                  swallowClick.current = false
                  return
                }
                if (menuFor === part.id) {
                  setMenuFor(null)
                  setShapeOpen(false)
                  return
                }
                onSelect(part.id, multi)
              }}
              onPointerDown={(event) => startHold(event, part.id)}
              onPointerMove={moveHold}
              onPointerUp={cancelHold}
              onPointerLeave={cancelHold}
              onPointerCancel={cancelHold}
              onContextMenu={(event) => {
                event.preventDefault()
                openMenu(part.id)
              }}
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
            <button
              type="button"
              className="row-more"
              aria-label={`Actions for ${part.name}`}
              aria-expanded={menuFor === part.id}
              onClick={() => toggleMenu(part.id)}
            >
              <MoreIcon size={16} />
            </button>
          </div>
        )}

        {!editing && menuFor === part.id && (
          <div className="part-menu" role="group" aria-label={`Actions for ${part.name}`}>
            {targets.length > 1 && (
              <p className="part-menu-note">{targets.length} selected parts</p>
            )}

            <button
              type="button"
              className="part-menu-item"
              onClick={() => {
                setMenuFor(null)
                setShapeOpen(false)
                setRenaming({ id: part.id, draft: part.name })
              }}
            >
              <span className="part-menu-key">
                <PencilIcon size={15} />
              </span>
              <span className="part-menu-label">Rename</span>
            </button>

            {targets.length > 1 && (
              <button
                type="button"
                className="part-menu-item"
                onClick={() => {
                  onMakeParent(part.id, targets)
                  setMenuFor(null)
                  setShapeOpen(false)
                }}
              >
                <span className="part-menu-key">
                  <LayersIcon size={15} />
                </span>
                <span className="part-menu-label">Make Parent</span>
              </button>
            )}

            <button
              type="button"
              className="part-menu-item"
              aria-expanded={shapeOpen}
              onClick={() => setShapeOpen((on) => !on)}
            >
              <span className="part-menu-key">
                <Icon size={15} />
              </span>
              <span className="part-menu-label">Shape</span>
              <span className="part-menu-value">{current.label}</span>
              <span className={`part-menu-chev${shapeOpen ? ' open' : ''}`}>
                <ChevronRightIcon size={15} />
              </span>
            </button>

            {shapeOpen && (
              <div className="shape-list" role="group" aria-label="Part shape">
                {PART_SPECS.map((spec) => {
                  const ShapeIcon = PART_ICONS[spec.shape]
                  return (
                    <button
                      key={spec.shape}
                      type="button"
                      className="shape-opt"
                      aria-label={spec.label}
                      aria-pressed={part.shape === spec.shape}
                      onClick={() => {
                        onShape(targets, spec.shape)
                        setMenuFor(null)
                        setShapeOpen(false)
                      }}
                    >
                      <span className="shape-opt-icon">
                        <ShapeIcon size={18} />
                      </span>
                      <span className="shape-opt-text">
                        <span>{spec.label}</span>
                        <small>{SHAPE_NOTE[spec.shape]}</small>
                      </span>
                      {part.shape === spec.shape && (
                        <span className="shape-opt-tick" aria-hidden="true">
                          ✓
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            )}

            <button
              type="button"
              className="part-menu-item"
              onClick={() => {
                onDuplicate(targets)
                setMenuFor(null)
                setShapeOpen(false)
              }}
            >
              <span className="part-menu-key">
                <DuplicateIcon size={15} />
              </span>
              <span className="part-menu-label">Duplicate</span>
            </button>

            <button
              type="button"
              className="part-menu-item danger"
              onClick={() => {
                onDelete(targets)
                setMenuFor(null)
                setShapeOpen(false)
              }}
            >
              <span className="part-menu-key">
                <TrashIcon size={15} />
              </span>
              <span className="part-menu-label">Delete</span>
            </button>
          </div>
        )}
      </div>
    )
  }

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

      {roots.map((part) => {
        const kids = childrenOf(part.id)
        return (
          <Fragment key={part.id}>
            {renderEntry(part)}
            {kids.length > 0 && (
              <div
                className="part-children"
                role="group"
                aria-label={`Children of ${part.name}`}
              >
                {kids.map((child) => (
                  <Fragment key={child.id}>{renderEntry(child)}</Fragment>
                ))}
              </div>
            )}
          </Fragment>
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
