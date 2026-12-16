import { Fragment, useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { PART_SPECS, getMaterial, getSpec } from '../parts'
import { SCRIPT_KINDS, SCRIPT_LABEL } from '../scripts'
import { TEMPLATE_LABEL } from '../templates'
import type { Part, PartShape, ScriptItem, ScriptKind, TemplateId, Vec3 } from '../types'
import {
  BackpackIcon,
  ChatIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CubeIcon,
  DatabaseIcon,
  DuplicateIcon,
  FolderIcon,
  GlobeIcon,
  LayersIcon,
  MonitorIcon,
  MoreIcon,
  PART_ICONS,
  PencilIcon,
  PeopleIcon,
  PlugIcon,
  PlusIcon,
  ScriptIcon,
  SearchIcon,
  ShieldIcon,
  SoundIcon,
  SunIcon,
  TrashIcon,
} from './icons'

type Props = {
  template: TemplateId
  parts: Part[]
  scripts: ScriptItem[]
  selectedIds: string[]
  /** Taps grow the selection instead of replacing it. */
  multi: boolean
  onSelect: (id: string | null, additive: boolean) => void
  /** Gives one part a new name; saved with the place as one undo step. */
  onRename: (id: string, name: string) => void
  /** Puts the chosen parts under one parent; saved as one undo step. */
  onMakeParent: (parentId: string, ids: string[]) => void
  /** Lifts a part's children one level; saved as one undo step. */
  onUngroup: (id: string) => void
  /** Fills every chosen part with a shape (the menu's Shape submenu). */
  onShape: (ids: string[], shape: PartShape) => void
  onDuplicate: (ids: string[]) => void
  onDelete: (ids: string[]) => void
  /** Opens the normal insert sheet, so a part lands in the viewport. */
  onAddPart: () => void
  /** Adds a script, local script, module script or folder under the chosen item. */
  onAddScript: (kind: ScriptKind, parentId?: string) => void
  onRenameScript: (id: string, name: string) => void
  onDeleteScript: (id: string) => void
  /** Opens the code editor for one script. */
  onEditScript: (id: string) => void
  /** Opens the Lighting service properties. */
  onOpenLighting: () => void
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
  spawnLocation: 'Spawn pad',
}

/** The services every place has, in the order Roblox Studio lists them. */
const PLACE_SERVICES: { name: string; Icon: typeof CubeIcon }[] = [
  { name: 'Players', Icon: PeopleIcon },
  { name: 'CoreGui', Icon: ShieldIcon },
  { name: 'Lighting', Icon: SunIcon },
  { name: 'MaterialService', Icon: CubeIcon },
  { name: 'PluginGuiService', Icon: PlugIcon },
  { name: 'ReplicatedFirst', Icon: GlobeIcon },
  { name: 'ReplicatedStorage', Icon: DatabaseIcon },
  { name: 'RobloxPluginGuiService', Icon: PlugIcon },
  { name: 'ServerScriptService', Icon: ScriptIcon },
  { name: 'ServerStorage', Icon: DatabaseIcon },
  { name: 'StarterGui', Icon: MonitorIcon },
  { name: 'StarterPack', Icon: BackpackIcon },
  { name: 'StarterPlayer', Icon: PeopleIcon },
  { name: 'Teams', Icon: PeopleIcon },
  { name: 'SoundService', Icon: SoundIcon },
  { name: 'TextChatService', Icon: ChatIcon },
]

/** Whole numbers stay short; a typed size with decimals keeps one place. */
function sizeText(size: Vec3): string {
  return size.map((value) => (Number.isInteger(value) ? value : value.toFixed(1))).join(' × ')
}

export function Explorer({
  template,
  parts,
  scripts,
  selectedIds,
  multi,
  onSelect,
  onRename,
  onMakeParent,
  onUngroup,
  onShape,
  onDuplicate,
  onDelete,
  onAddPart,
  onAddScript,
  onRenameScript,
  onDeleteScript,
  onEditScript,
  onOpenLighting,
}: Props) {
  const [query, setQuery] = useState('')
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [shapeOpen, setShapeOpen] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  /** The script row last tapped; the + menu adds new scripts under it. */
  const [activeScriptId, setActiveScriptId] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<{
    id: string
    draft: string
    script: boolean
  } | null>(null)
  /** A press that becomes a hold must not also select the row on release. */
  const hold = useRef<{ timer: number; x: number; y: number } | null>(null)
  const swallowClick = useRef(false)

  const cancelHold = () => {
    if (hold.current) window.clearTimeout(hold.current.timer)
    hold.current = null
  }

  useEffect(() => cancelHold, [])

  // A part picked in the viewport takes over from a script row just clicked.
  useEffect(() => {
    if (selectedIds.length > 0) setActiveScriptId(null)
  }, [selectedIds])

  const needle = query.trim().toLowerCase()
  const shownParts = needle
    ? parts.filter((part) =>
        `${part.name} ${getSpec(part.shape).label} ${part.material} ${getMaterial(part.material).label}`
          .toLowerCase()
          .includes(needle),
      )
    : parts
  const shownScripts = needle
    ? scripts.filter((script) =>
        `${script.name} ${SCRIPT_LABEL[script.kind]}`.toLowerCase().includes(needle),
      )
    : scripts
  const selected = selectedIds.length
  const presentIds = new Set([
    ...shownParts.map((part) => part.id),
    ...shownScripts.map((script) => script.id),
  ])
  /** A child whose parent is filtered out shows at the top, so search never hides it. */
  const partRoots = shownParts.filter((part) => !part.parentId || !presentIds.has(part.parentId))
  const scriptRoots = shownScripts.filter(
    (script) => !script.parentId || !presentIds.has(script.parentId),
  )
  /** The item the + menu adds under: the clicked script, or the one selected part. */
  const addTargetId =
    activeScriptId ?? (selectedIds.length === 1 ? selectedIds[0] : undefined)
  const addTarget = addTargetId
    ? [...parts, ...scripts].find((item) => item.id === addTargetId)
    : undefined
  /** Stops a stray loop in saved data from drawing the same row twice. */
  const rendered = new Set<string>()

  const openMenu = (id: string) => {
    setMenuFor(id)
    setShapeOpen(false)
    setAddOpen(false)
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
    if (renaming.script) onRenameScript(renaming.id, name)
    else onRename(renaming.id, name)
    setRenaming(null)
  }

  /** The field a part or script row becomes while its name is edited. */
  function renderRenameForm() {
    if (!renaming) return null
    return (
      <form
        className="row child rename-row"
        onSubmit={(event) => {
          event.preventDefault()
          saveRename()
        }}
      >
        <input
          className="rename-field"
          aria-label={renaming.script ? 'Script name' : 'Part name'}
          value={renaming.draft}
          maxLength={48}
          autoFocus
          onChange={(event) =>
            setRenaming({
              id: renaming.id,
              draft: event.target.value,
              script: renaming.script,
            })
          }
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
    )
  }

  /** The rows under one part or script, at any depth. */
  function childrenUnder(id: string): ReactNode[] {
    return [
      ...shownParts
        .filter((part) => part.parentId === id && !rendered.has(part.id))
        .map((part) => renderPart(part)),
      ...shownScripts
        .filter((script) => script.parentId === id && !rendered.has(script.id))
        .map((script) => renderScript(script)),
    ]
  }

  function renderPart(part: Part): ReactNode {
    if (rendered.has(part.id)) return null
    rendered.add(part.id)
    const Icon = PART_ICONS[part.shape]
    const chosen = selectedIds.includes(part.id)
    /** Two or more selected parts are filled together from one row's menu. */
    const targets = chosen && selectedIds.length > 1 ? selectedIds : [part.id]
    const current = getSpec(part.shape)
    const editing = renaming?.id === part.id && !renaming.script
    const hasChildren = parts.some((child) => child.parentId === part.id)
    const kids = childrenUnder(part.id)
    return (
      <div className="part-entry" key={part.id}>
        {editing ? (
          renderRenameForm()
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
                setActiveScriptId(null)
                setAddOpen(false)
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
                setRenaming({ id: part.id, draft: part.name, script: false })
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

            {hasChildren && (
              <button
                type="button"
                className="part-menu-item"
                onClick={() => {
                  onUngroup(part.id)
                  setMenuFor(null)
                  setShapeOpen(false)
                }}
              >
                <span className="part-menu-key">
                  <LayersIcon size={15} />
                </span>
                <span className="part-menu-label">Ungroup</span>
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

        {kids.length > 0 && (
          <div className="part-children" role="group" aria-label={`Children of ${part.name}`}>
            {kids}
          </div>
        )}
      </div>
    )
  }

  function renderScript(script: ScriptItem): ReactNode {
    if (rendered.has(script.id)) return null
    rendered.add(script.id)
    const Icon = script.kind === 'Folder' ? FolderIcon : ScriptIcon
    const editing = renaming?.id === script.id && renaming.script
    const kids = childrenUnder(script.id)
    return (
      <div className="part-entry" key={script.id}>
        {editing ? (
          renderRenameForm()
        ) : (
          <div className="part-row">
            <button
              type="button"
              className="row child row-btn part-select"
              aria-label={script.name}
              aria-pressed={activeScriptId === script.id}
              onClick={() => {
                if (swallowClick.current) {
                  swallowClick.current = false
                  return
                }
                if (menuFor === script.id) {
                  setMenuFor(null)
                  return
                }
                setAddOpen(false)
                setActiveScriptId(script.id)
                onSelect(null, false)
              }}
              onPointerDown={(event) => startHold(event, script.id)}
              onPointerMove={moveHold}
              onPointerUp={cancelHold}
              onPointerLeave={cancelHold}
              onPointerCancel={cancelHold}
              onContextMenu={(event) => {
                event.preventDefault()
                openMenu(script.id)
              }}
            >
              <span className="row-icon">
                <Icon size={16} />
              </span>
              <span className="row-main">
                <span className="row-name">{script.name}</span>
                <span className="row-meta">{SCRIPT_LABEL[script.kind]}</span>
              </span>
            </button>
            <button
              type="button"
              className="row-more"
              aria-label={`Actions for ${script.name}`}
              aria-expanded={menuFor === script.id}
              onClick={() => toggleMenu(script.id)}
            >
              <MoreIcon size={16} />
            </button>
          </div>
        )}

        {!editing && menuFor === script.id && (
          <div className="part-menu" role="group" aria-label={`Actions for ${script.name}`}>
            <button
              type="button"
              className="part-menu-item"
              onClick={() => {
                setMenuFor(null)
                onEditScript(script.id)
              }}
            >
              <span className="part-menu-key">
                <ScriptIcon size={15} />
              </span>
              <span className="part-menu-label">Edit code</span>
            </button>

            <button
              type="button"
              className="part-menu-item"
              onClick={() => {
                setMenuFor(null)
                setRenaming({ id: script.id, draft: script.name, script: true })
              }}
            >
              <span className="part-menu-key">
                <PencilIcon size={15} />
              </span>
              <span className="part-menu-label">Rename</span>
            </button>

            <button
              type="button"
              className="part-menu-item danger"
              onClick={() => {
                onDeleteScript(script.id)
                setMenuFor(null)
              }}
            >
              <span className="part-menu-key">
                <TrashIcon size={15} />
              </span>
              <span className="part-menu-label">Delete</span>
            </button>
          </div>
        )}

        {kids.length > 0 && (
          <div className="part-children" role="group" aria-label={`Children of ${script.name}`}>
            {kids}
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
        <button
          type="button"
          className="tree-add"
          aria-label="Add object"
          aria-expanded={addOpen}
          onClick={() => {
            setAddOpen((on) => !on)
            setMenuFor(null)
            setShapeOpen(false)
          }}
        >
          <PlusIcon size={16} />
        </button>
      </div>

      {addOpen && (
        <div className="part-menu add-menu" role="group" aria-label="Add object">
          <p className="part-menu-note">
            {addTarget ? `Add under ${addTarget.name}` : 'Add at the top level'}
          </p>
          <button
            type="button"
            className="part-menu-item"
            onClick={() => {
              setAddOpen(false)
              onAddPart()
            }}
          >
            <span className="part-menu-key">
              <CubeIcon size={15} />
            </span>
            <span className="part-menu-label">Part</span>
          </button>
          {SCRIPT_KINDS.map((kind) => {
            const Icon = kind === 'Folder' ? FolderIcon : ScriptIcon
            return (
              <button
                key={kind}
                type="button"
                className="part-menu-item"
                onClick={() => {
                  onAddScript(kind, addTarget?.id)
                  setAddOpen(false)
                }}
              >
                <span className="part-menu-key">
                  <Icon size={15} />
                </span>
                <span className="part-menu-label">{SCRIPT_LABEL[kind]}</span>
              </button>
            )
          })}
        </div>
      )}

      <div className="workspace-children" role="group" aria-label="Children of Workspace">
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

      {partRoots.map((part) => (
        <Fragment key={part.id}>{renderPart(part)}</Fragment>
      ))}

      {scriptRoots.length > 0 && (
        <>
          <div className="row tree-group">
            <span className="row-chev">
              <ChevronDownIcon size={14} />
            </span>
            <span className="row-icon">
              <ScriptIcon size={16} />
            </span>
            <span>Scripts</span>
            <span className="row-count">{scriptRoots.length}</span>
          </div>
          {scriptRoots.map((script) => (
            <Fragment key={script.id}>{renderScript(script)}</Fragment>
          ))}
        </>
      )}
      </div>

      {PLACE_SERVICES.map(({ name, Icon }) =>
        name === 'Lighting' ? (
          <button
            type="button"
            className="row service-row"
            key={name}
            aria-label="Open Lighting"
            onClick={onOpenLighting}
          >
            <span className="row-chev" />
            <span className="row-icon">
              <Icon size={16} />
            </span>
            <span>{name}</span>
          </button>
        ) : (
          <div className="row" key={name}>
            <span className="row-chev" />
            <span className="row-icon">
              <Icon size={16} />
            </span>
            <span>{name}</span>
          </div>
        ),
      )}

      <p className="caption">
        {parts.length === 0 && scripts.length === 0
          ? 'No parts yet. Use Insert to add a block, sphere, cylinder, wedge or corner wedge.'
          : needle !== ''
            ? shownParts.length === 0 && shownScripts.length === 0
              ? `No parts match “${query.trim()}”.`
              : `Showing ${shownParts.length} of ${parts.length} parts${
                  scripts.length > 0
                    ? ` · ${shownScripts.length} of ${scripts.length} scripts`
                    : ''
                }${selected > 0 ? ` · ${selected} selected` : ''}`
            : `${parts.length} ${parts.length === 1 ? 'part' : 'parts'} in the workspace.${
                scripts.length > 0
                  ? ` ${scripts.length} ${scripts.length === 1 ? 'script' : 'scripts'}.`
                  : ''
              }${selected > 0 ? ` ${selected} selected.` : ''}`}
      </p>
    </div>
  )
}
