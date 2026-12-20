import { useEffect, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { App as DeviceApp } from '@capacitor/app'
import {
  DEFAULT_INSERT,
  createPart,
  duplicateParts,
  getSpec,
  groupIds,
  isAncestor,
  nudgePosition,
  nudgeSize,
  partShadow,
  rotatePart,
  sameParts,
  setCanCollide,
  setMaterial,
  setPosition,
  setRotation,
  setSize,
  setTransparency,
  STUD_GRID,
} from '../parts'
import { describeParts, loadAiSettings, saveAiSettings, type AiSettings } from '../ai'
import { usePartHistory } from '../history'
import { DEFAULT_LIGHTING } from '../lighting'
import { startScripts } from '../runtime/scriptRunner'
import { createScript, sameScripts, scriptIds } from '../scripts'
import { TEMPLATE_LABEL } from '../templates'
import type {
  InsertSettings,
  LightingSettings,
  McpSettings,
  Part,
  PartMaterial,
  PartShape,
  Project,
  ScriptItem,
  ScriptKind,
  Tool,
  Vec3,
} from '../types'
import { Viewport } from '../viewport/Viewport'
import type {
  FillPreview,
  FillRun,
  PlaceHit,
  ViewportHandle,
  WallRun,
} from '../viewport/createViewport'
import {
  eraseAreas,
  eraseTargets,
  fillCells,
  partBody,
  partBox,
  plateSurface,
  topSurface,
  wallCells,
  wallEraseAreas,
  type Box,
  type Surface,
} from '../placement'
import type { GizmoChange } from '../viewport/gizmo'
import { Explorer } from './Explorer'
import { InsertSheet } from './InsertSheet'
import { Joystick } from './Joystick'
import { LightingPanel } from './LightingPanel'
import { McpPanel } from './McpPanel'
import { OutputPanel, type OutputEntry } from './OutputPanel'
import { PartToolTray } from './PartToolTray'
import { PropertiesPanel } from './PropertiesPanel'
import { PublishSheet } from './PublishSheet'
import { ScriptSheet } from './ScriptSheet'
import { SettingsSheet } from './SettingsSheet'
import { TopBar } from './TopBar'
import { ToolRail } from './ToolRail'
import { ViewCube } from './ViewCube'
import {
  CloseIcon,
  CubeIcon,
  FocusIcon,
  FrontViewIcon,
  GridIcon,
  LayersIcon,
  OutputIcon,
  ResetCameraIcon,
  SlidersIcon,
  SunIcon,
} from './icons'

type Panel = 'explorer' | 'properties' | 'lighting' | 'output' | 'mcp'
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
  // The MCP settings are saved with the place, outside the part history.
  const [mcp, setMcp] = useState<McpSettings>(() => project.mcp ?? { url: '', token: '' })
  const mcpRef = useRef(mcp)
  // Lighting is saved with the place, outside the part history like MCP.
  const [lighting, setLighting] = useState<LightingSettings>(
    () => project.lighting ?? DEFAULT_LIGHTING,
  )
  const lightingRef = useRef(lighting)
  // The Insert tool starts from the last shape, size, colour and material used
  // in this place. They sit outside the part history, like the MCP settings.
  const [lastInsert, setLastInsert] = useState<InsertSettings>(
    () => project.insert ?? DEFAULT_INSERT,
  )
  const lastInsertRef = useRef(lastInsert)
  // Scripts live beside the parts in the Explorer and are saved with the place.
  const [scripts, setScripts] = useState<ScriptItem[]>(() => project.scripts ?? [])
  const scriptsRef = useRef(scripts)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [tool, setTool] = useState<Tool>('select')
  const [insertShape, setInsertShape] = useState<PartShape | null>(null)
  const [insertOpen, setInsertOpen] = useState(false)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [publishOpen, setPublishOpen] = useState(false)
  /** The AI settings: the small on-device helper, or Gemini with a free key. */
  const [aiSettings, setAiSettings] = useState<AiSettings>(loadAiSettings)
  const [settingsOpen, setSettingsOpen] = useState(false)
  /** The script whose code editor is open, if any. */
  const [editingScriptId, setEditingScriptId] = useState<string | null>(null)
  const [multi, setMulti] = useState(false)
  /** A play test walks a character through the place instead of editing it. */
  const [playing, setPlaying] = useState(false)
  /** Print messages and errors from the Play test scripts. */
  const [output, setOutput] = useState<OutputEntry[]>([])
  const outputId = useRef(0)
  /** The camera joystick is held, so its angle readout is on screen. */
  const [cameraJoystickActive, setCameraJoystickActive] = useState(false)
  const [cameraAngle, setCameraAngle] = useState<{ yaw: number; pitch: number } | null>(null)
  const [clipboardCount, setClipboardCount] = useState(0)
  /** How many parts a live drag would lay; null while no drag is running. */
  const [previewCount, setPreviewCount] = useState<number | null>(null)

  const clipboard = useRef<Part[]>([])
  const pasteRound = useRef(0)
  const viewportRef = useRef<ViewportHandle | null>(null)

  const selectedParts = parts.filter((part) => selectedIds.includes(part.id))
  const selectedPart = selectedParts[0] ?? null
  const moving = tool === 'move' && selectedPart !== null
  const editingScript = editingScriptId
    ? (scripts.find((script) => script.id === editingScriptId) ?? null)
    : null

  /** Leaving the place stores it, with a fresh thumbnail for the places list. */
  const leaveRef = useRef<() => void>(() => {})
  leaveRef.current = () => {
    const thumbnail = viewportRef.current?.captureThumbnail() ?? project.thumbnail
    onChange({
      ...project,
      parts: partsRef.current,
      scripts: scriptsRef.current,
      insert: lastInsertRef.current,
      mcp: mcpRef.current,
      lighting: lightingRef.current,
      updatedAt: Date.now(),
      thumbnail: thumbnail ?? undefined,
    })
    onBack()
  }

  // Play test scripts run on temporary copies of the parts. The Output panel
  // keeps its lines after the test stops, until Clear is tapped.
  useEffect(() => {
    if (!playing) return
    let cancelled = false
    let runner: { stop: () => void } | null = null
    // Wait a tick so React's strict-mode double effect does not run scripts twice.
    const timer = window.setTimeout(() => {
      if (cancelled) return
      runner = startScripts({
        parts: partsRef.current,
        scripts: scriptsRef.current,
        onOutput: (line) => {
          const entry: OutputEntry = { ...line, id: (outputId.current += 1) }
          setOutput((lines) => [...lines.slice(-199), entry])
        },
        onPartsChange: (next) => viewportRef.current?.setPlayParts(next),
        getPlayerPosition: () => viewportRef.current?.getPlayerPosition() ?? null,
        onWalkSpeed: (speed) => viewportRef.current?.setPlayWalkSpeed(speed),
      })
    }, 0)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      runner?.stop()
      viewportRef.current?.setPlayWalkSpeed(null)
      viewportRef.current?.syncParts(partsRef.current)
    }
  }, [playing])

  // Android's back gesture closes what is open before it leaves the place.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    let remove: (() => void) | undefined
    void DeviceApp.addListener('backButton', () => {
      if (playing) {
        if (panel) return setPanel(null)
        return setPlaying(false)
      }
      if (settingsOpen) return setSettingsOpen(false)
      if (editingScriptId) return setEditingScriptId(null)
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
      if (selectedIds.length > 0) return setSelectedIds([])
      leaveRef.current()
    }).then((listener) => {
      remove = () => void listener.remove()
    })
    return () => remove?.()
  }, [playing, settingsOpen, editingScriptId, panel, publishOpen, insertOpen, insertShape, tool, selectedIds])

  const { canUndo, canRedo, record, undo, redo } = usePartHistory()

  /** Shows the parts and scripts and saves both with the project. */
  const applyBoth = (nextParts: Part[], nextScripts: ScriptItem[]) => {
    partsRef.current = nextParts
    scriptsRef.current = nextScripts
    setParts(nextParts)
    setScripts(nextScripts)
    onChange({
      ...project,
      parts: nextParts,
      scripts: nextScripts,
      insert: lastInsertRef.current,
      mcp: mcpRef.current,
      lighting: lightingRef.current,
      updatedAt: Date.now(),
    })
    // A part can disappear under undo, so drop a selection that no longer exists.
    setSelectedIds((ids) => ids.filter((id) => nextParts.some((part) => part.id === id)))
  }

  const applyParts = (next: Part[]) => applyBoth(next, scriptsRef.current)

  /** Saves the MCP settings with the place, as one plain edit. */
  const saveMcp = (next: McpSettings) => {
    mcpRef.current = next
    setMcp(next)
    onChange({
      ...project,
      insert: lastInsertRef.current,
      mcp: next,
      lighting: lightingRef.current,
      updatedAt: Date.now(),
    })
  }

  /** Saves the Insert tool's last choice with the place, as one plain edit. */
  const saveLastInsert = (next: InsertSettings) => {
    lastInsertRef.current = next
    setLastInsert(next)
    onChange({
      ...project,
      parts: partsRef.current,
      scripts: scriptsRef.current,
      insert: next,
      mcp: mcpRef.current,
      lighting: lightingRef.current,
      updatedAt: Date.now(),
    })
  }

  /** Saves the Lighting service with the place, as one plain edit. */
  const saveLighting = (next: LightingSettings) => {
    lightingRef.current = next
    setLighting(next)
    onChange({
      ...project,
      parts: partsRef.current,
      scripts: scriptsRef.current,
      insert: lastInsertRef.current,
      mcp: mcpRef.current,
      lighting: next,
      updatedAt: Date.now(),
    })
  }

  /** Applies a parts and scripts edit as one history step. */
  const commitPlace = (
    nextParts: Part[],
    nextScripts: ScriptItem[],
    tag = 'edit',
    coalesce = false,
  ) => {
    const previousParts = partsRef.current
    const previousScripts = scriptsRef.current
    if (sameParts(previousParts, nextParts) && sameScripts(previousScripts, nextScripts)) return
    record(previousParts, previousScripts, tag, coalesce)
    applyBoth(nextParts, nextScripts)
  }

  /** Applies an edit and remembers what it replaced, so it can be undone. */
  const commitParts = (next: Part[], tag = 'edit', coalesce = false) =>
    commitPlace(next, scriptsRef.current, tag, coalesce)

  /** The same for an Explorer script edit, such as add, rename or delete. */
  const commitScripts = (next: ScriptItem[], tag = 'edit') =>
    commitPlace(partsRef.current, next, tag)

  const undoEdit = () => {
    const previous = undo(partsRef.current, scriptsRef.current)
    if (previous) applyBoth(previous.parts, previous.scripts)
  }

  const redoEdit = () => {
    const next = redo(partsRef.current, scriptsRef.current)
    if (next) applyBoth(next.parts, next.scripts)
  }

  /** Gives one part a new name, as one undo step. */
  const renamePart = (id: string, name: string) => {
    const trimmed = name.trim()
    if (trimmed === '') return
    commitParts(
      partsRef.current.map((part) => (part.id === id ? { ...part, name: trimmed } : part)),
      'rename',
    )
  }

  /**
   * Puts the chosen parts under one parent, as one undo step. A parent keeps
   * its own parent, so groups can sit inside groups at any depth.
   */
  const parentParts = (parentId: string, ids: string[]) => {
    // A part cannot go under its own descendant: that loop would never end.
    const childIds = ids.filter(
      (id) => id !== parentId && !isAncestor(partsRef.current, id, parentId),
    )
    if (childIds.length === 0) return
    commitParts(
      partsRef.current.map((part) =>
        childIds.includes(part.id) ? { ...part, parentId } : part,
      ),
      'group',
    )
  }

  /** Lifts a part's children one level, as one undo step. */
  const ungroupPart = (id: string) => {
    const parent = partsRef.current.find((part) => part.id === id)
    if (!parent) return
    commitParts(
      partsRef.current.map((part) =>
        part.parentId === id ? { ...part, parentId: parent.parentId } : part,
      ),
      'ungroup',
    )
  }

  /** Adds a script, local script, module script or folder, as one undo step. */
  const addScript = (kind: ScriptKind, parentId?: string) => {
    const next = [...scriptsRef.current, createScript(kind, scriptsRef.current, parentId)]
    commitScripts(next, 'script')
  }

  /** Gives one script a new name, as one undo step. */
  const renameScript = (id: string, name: string) => {
    const trimmed = name.trim()
    if (trimmed === '') return
    commitScripts(
      scriptsRef.current.map((script) =>
        script.id === id ? { ...script, name: trimmed } : script,
      ),
      'rename',
    )
  }

  /** Saves the AI choice, so it holds after the app restarts. */
  const saveSettings = (next: AiSettings) => {
    saveAiSettings(next)
    setAiSettings(next)
  }

  /**
   * Builds the parts the words in the Insert sheet ask for, in a row in the
   * middle of the plate, as one undo step.
   */
  const buildFromWords = (task: string): string => {
    const request = describeParts(task)
    const look = { size: request.size, color: request.color, material: request.material }
    const step = Math.max(STUD_GRID, request.size[0])
    const created: Part[] = []
    for (let index = 0; index < request.count; index += 1) {
      const x = (index - (request.count - 1) / 2) * step
      const part = createPart(request.shape, x, 0, [...partsRef.current, ...created], look)
      created.push({
        ...part,
        size: [request.size[0], request.size[1], request.size[2]],
        position: [x, request.size[1] / 2, 0],
      })
    }
    commitParts([...partsRef.current, ...created], 'build')
    setSelectedIds(created.map((part) => part.id))
    return request.label
  }

  /** Saves the code in a script, as one undo step. */
  const saveScriptSource = (id: string, source: string) => {
    const script = scriptsRef.current.find((item) => item.id === id)
    if (!script || script.source === source) return
    commitScripts(
      scriptsRef.current.map((item) => (item.id === id ? { ...item, source } : item)),
      'code',
    )
  }

  /** Takes a script and the scripts under it away, as one undo step. */
  const deleteScript = (id: string) => {
    const gone = new Set(scriptIds(scriptsRef.current, [id]))
    if (gone.size === 0) return
    commitScripts(
      scriptsRef.current.filter((script) => !gone.has(script.id)),
      'delete',
    )
  }

  /** Fills every chosen part and its children with one shape, as one undo step. */
  const shapeParts = (ids: string[], shape: PartShape) => {
    if (ids.length === 0) return
    const targets = groupIds(partsRef.current, ids)
    commitParts(
      partsRef.current.map((part) => (targets.includes(part.id) ? { ...part, shape } : part)),
      'shape',
    )
  }

  /** Fresh copies of the chosen parts, selected and placed beside the originals. */
  const duplicateSome = (ids: string[]) => {
    if (ids.length === 0) return
    const copies = duplicateParts(partsRef.current, groupIds(partsRef.current, ids))
    if (copies.length === 0) return
    commitParts([...partsRef.current, ...copies], 'duplicate')
    setSelectedIds(copies.map((copy) => copy.id))
  }

  /** Takes the chosen parts and their children away, as one undo step. */
  const deleteSome = (ids: string[]) => {
    if (ids.length === 0) return
    const targets = groupIds(partsRef.current, ids)
    const gone = new Set(targets)
    const parents = new Map(partsRef.current.map((part) => [part.id, part.parentId]))
    /** The nearest ancestor that is not going away. */
    const survivor = (parentId?: string): string | undefined => {
      let cursor = parentId
      while (cursor && gone.has(cursor)) cursor = parents.get(cursor)
      return cursor
    }
    // Scripts under a deleted part move up instead of pointing at a missing row.
    const nextScripts = scriptsRef.current.map((script) =>
      script.parentId && gone.has(script.parentId)
        ? { ...script, parentId: survivor(script.parentId) }
        : script,
    )
    commitPlace(
      partsRef.current.filter((part) => !gone.has(part.id)),
      nextScripts,
      'delete',
    )
    setSelectedIds((current) => current.filter((id) => !gone.has(id)))
  }

  /** Taps replace the selection, unless multi-select is on. */
  const selectPart = (id: string | null, additive: boolean) => {
    if (!id) {
      setSelectedIds([])
      return
    }
    if (!(additive || multi)) {
      setSelectedIds([id])
      return
    }
    setSelectedIds((ids) =>
      ids.includes(id) ? ids.filter((entry) => entry !== id) : [...ids, id],
    )
  }

  /** Applies an edit to every selected part, as one history step. */
  const editSelected = (tag: string, edit: (part: Part) => Part) => {
    commitParts(
      partsRef.current.map((part) => (selectedIds.includes(part.id) ? edit(part) : part)),
      tag,
    )
  }

  // A handle drag is one undo step. The snapshot is taken at the drag's first
  // real change, and every update is measured from the parts as they were when
  // the drag began, so the whole gesture lands on one history entry.
  const gizmoStart = useRef<Part[] | null>(null)
  const gizmoRecorded = useRef(false)

  const beginGizmo = () => {
    gizmoStart.current = partsRef.current.filter((part) => selectedIds.includes(part.id))
    gizmoRecorded.current = false
  }

  const dragGizmo = (change: GizmoChange) => {
    const start = gizmoStart.current
    if (!start || start.length === 0) return
    const edited = new Map<string, Part>()
    for (const part of start) {
      const next =
        change.kind === 'move'
          ? setPosition(part, change.axis, part.position[change.axis] + change.delta)
          : change.kind === 'scale'
            ? setSize(part, change.axis, part.size[change.axis] + change.delta, STUD_GRID)
            : rotatePart(part, change.delta)
      edited.set(part.id, next)
    }
    const next = partsRef.current.map((part) => edited.get(part.id) ?? part)
    if (sameParts(partsRef.current, next)) return
    if (!gizmoRecorded.current) {
      record(partsRef.current, scriptsRef.current, 'gizmo')
      gizmoRecorded.current = true
    }
    applyParts(next)
  }

  const endGizmo = () => {
    gizmoStart.current = null
    gizmoRecorded.current = false
  }

  /** Lays the parts a tap or drag asks for on the face it started on. */
  /** Parts already standing on this face, which a fill steps over. */
  const standingOn = (surface: Surface) =>
    partsRef.current
      .map(partBody)
      .filter((body) => Math.abs(body.bottom - surface.y) < 1e-6)
      .map((body) => body.footprint)

  /** The cells a tap or drag would lay: the same for the ghosts and for the fill. */
  const cellsFor = (
    surface: Surface,
    first: { x: number; z: number },
    pointer: { x: number; z: number },
    size: Vec3,
  ) => fillCells({ first, pointer, size, footprint: surface.footprint, taken: standingOn(surface) })

  /** Commits parts at their exact centres, as one history step. */
  const placeParts = (places: Vec3[]) => {
    const shape = insertShape
    if (!shape || places.length === 0) return
    const existing = partsRef.current
    const look = lastInsertRef.current
    const created: Part[] = []
    for (const [x, y, z] of places) {
      const part = createPart(shape, x, z, [...existing, ...created], look)
      created.push({ ...part, position: [x, y, z] })
    }
    commitParts([...existing, ...created], places.length > 1 ? 'fill' : 'insert')
    setSelectedIds(created.map((part) => part.id))
  }

  const layParts = (
    surface: Surface,
    first: { x: number; z: number },
    pointer: { x: number; z: number },
  ) => {
    const shape = insertShape
    if (!shape) return
    const size = lastInsertRef.current.size
    const cells = cellsFor(surface, first, pointer, size)
    placeParts(cells.map((cell): Vec3 => [cell.x, surface.y + size[1] / 2, cell.z]))
  }

  /** The panel a wall drag would lay: the same cells the release lays. */
  const wallPlaces = (wall: WallRun, surface: Surface, size: Vec3): Vec3[] => {
    const support = partsRef.current.find((part) => part.id === wall.supportId)
    if (!support) return []
    return wallCells({
      support: partBox(support),
      normal: wall.normal,
      at: wall.at,
      height: wall.height,
      start: wall.start,
      across: wall.across,
      size,
      footprint: surface.footprint,
      taken: partsRef.current.map(partBox),
    })
  }

  /** The grid cells a delete swipe covers, on the face it began on. */
  const eraseCells = (fill: FillRun): Box[] => {
    if (fill.start.kind === 'none') return []
    const wall = fill.wall
    if (wall) {
      const support = partsRef.current.find((part) => part.id === wall.supportId)
      if (!support) return []
      return wallEraseAreas({
        support: partBox(support),
        normal: wall.normal,
        at: wall.at,
        height: wall.height,
        start: wall.start,
        across: wall.across,
      })
    }
    return eraseAreas({ first: { x: fill.start.x, z: fill.start.z }, pointer: fill.pointer })
  }

  /** Takes every part a delete swipe covers away, as one history step. */
  const eraseSwipe = (fill: FillRun) => {
    const targets = eraseTargets(eraseCells(fill), partsRef.current)
    if (targets.length === 0) return
    const gone = new Set(targets.map((part) => part.id))
    commitParts(
      partsRef.current.filter((part) => !gone.has(part.id)),
      'delete',
    )
  }

  /** The face under the pointer: the top of a part, or the plate. */
  const surfaceUnder = (hit: PlaceHit): Surface => {
    if (hit.kind === 'surface') {
      const support = partsRef.current.find((part) => part.id === hit.supportId)
      if (support) return topSurface(support)
    }
    return plateSurface()
  }

  const placeAt = (hit: PlaceHit) => {
    if (!insertShape || hit.kind === 'none') return
    layParts(surfaceUnder(hit), { x: hit.x, z: hit.z }, { x: hit.x, z: hit.z })
  }

  const fillAcross = (fill: FillRun) => {
    if (fill.start.kind === 'none') return
    if (tool === 'delete') {
      eraseSwipe(fill)
      return
    }
    if (!insertShape) return
    const surface = surfaceUnder(fill.start)
    if (fill.wall) {
      placeParts(wallPlaces(fill.wall, surface, lastInsertRef.current.size))
      return
    }
    layParts(surface, { x: fill.start.x, z: fill.start.z }, fill.pointer)
  }

  /**
   * Ghosts the parts a drag has in hand, so the rectangle and its count are
   * visible while the finger is still down and a slip can be corrected. A
   * delete swipe ghosts the parts it will take, in red.
   */
  const previewFill = (fill: FillRun | null) => {
    const show = (preview: FillPreview | null) => {
      viewportRef.current?.setFillPreview(preview)
      setPreviewCount(preview ? preview.ghosts.length : null)
    }
    if (!fill || fill.start.kind === 'none') return show(null)

    if (tool === 'delete') {
      const targets = eraseTargets(eraseCells(fill), partsRef.current)
      if (targets.length === 0) return show(null)
      show({
        erase: true,
        ghosts: targets.map((part) => ({
          position: part.position,
          size: partShadow(part.size, part.rotation),
        })),
        hide: targets.map((part) => part.id),
      })
      return
    }

    const shape = insertShape
    if (!shape) return show(null)
    const surface = surfaceUnder(fill.start)
    const size = lastInsertRef.current.size
    const places = fill.wall
      ? wallPlaces(fill.wall, surface, size)
      : cellsFor(surface, { x: fill.start.x, z: fill.start.z }, fill.pointer, size).map(
          (cell): Vec3 => [cell.x, surface.y + size[1] / 2, cell.z],
        )
    show(
      places.length === 0 ? null : { ghosts: places.map((place) => ({ position: place, size })) },
    )
  }

  const groundPick = ({ x, z }: { x: number; z: number }) => {
    if (tool === 'move' && selectedPart) {
      // The group keeps its shape: everything shifts by the tapped part's move.
      const dx = x - selectedPart.position[0]
      const dz = z - selectedPart.position[2]
      editSelected('move', (part) => ({
        ...part,
        position: [part.position[0] + dx, part.position[1], part.position[2] + dz] as Vec3,
      }))
    }
  }

  const copySelection = () => {
    if (selectedParts.length === 0) return
    clipboard.current = selectedParts.map((part) => ({ ...part }))
    setClipboardCount(clipboard.current.length)
    setTool('select')
  }

  const pasteClipboard = () => {
    if (clipboard.current.length === 0) return
    pasteRound.current += 1
    const shift = STUD_GRID * pasteRound.current
    const copies = duplicateParts(
      clipboard.current,
      clipboard.current.map((part) => part.id),
    ).map((part) => ({
      ...part,
      position: [part.position[0] + shift, part.position[1], part.position[2] + shift] as Vec3,
    }))
    commitParts([...partsRef.current, ...copies], 'paste')
    setSelectedIds(copies.map((copy) => copy.id))
  }

  const selectTool = (next: Tool) => {
    if (next === 'part') {
      setInsertOpen(true)
      setTool('part')
      return
    }

    if (next === 'copy') {
      copySelection()
      return
    }

    if (next === 'paste') {
      pasteClipboard()
      setTool('select')
      return
    }

    setInsertShape(null)

    if (next === 'delete') {
      deleteSome(selectedIds)
      // The tool stays in hand, so a swipe can erase more than the selection.
      setTool('delete')
      return
    }

    if (next === 'duplicate') {
      duplicateSome(selectedIds)
      setTool('select')
      return
    }

    setTool(next)
  }

  /** Starts or stops a play test. The place and its history stay untouched. */
  const togglePlay = () => {
    setCameraJoystickActive(false)
    if (playing) {
      setPlaying(false)
      return
    }
    setPanel(null)
    setInsertOpen(false)
    setPublishOpen(false)
    setSettingsOpen(false)
    setEditingScriptId(null)
    setInsertShape(null)
    setTool('select')
    setPreviewCount(null)
    viewportRef.current?.setFillPreview(null)
    setPlaying(true)
  }

  const hint = tool === 'delete'
    ? 'Swipe across parts to erase them · Undo puts them back'
    : insertShape
    ? `Tap a surface to place ${
        insertShape === 'spawnLocation'
          ? 'a SpawnLocation'
          : `a ${getSpec(insertShape).label.toLowerCase()}`
      } · Drag to fill an area`
    : moving && selectedPart
      ? selectedParts.length > 1
        ? `Tap the ground to move ${selectedParts.length} parts`
        : `Tap the ground to move ${selectedPart.name}`
      : selectedParts.length > 1
        ? `${selectedParts.length} parts selected · ${tool}`
        : selectedPart
          ? `${selectedPart.name} selected`
          : multi
            ? 'Multi-select on · taps add to the selection'
            : 'Drag to orbit · Two fingers to pan · Pinch to zoom'

  return (
    <div className="studio">
      <TopBar
        name={project.name}
        subtitle={TEMPLATE_LABEL[project.template]}
        canUndo={canUndo}
        canRedo={canRedo}
        onBack={leaveRef.current}
        onUndo={undoEdit}
        onRedo={redoEdit}
        onPublish={() => setPublishOpen(true)}
        onSettings={() => setSettingsOpen(true)}
        locked={playing}
      />

      <div className="stage">
        <Viewport
          template={project.template}
          parts={parts}
          selectedIds={selectedIds}
          placing={insertShape !== null || tool === 'delete'}
          moving={moving}
          tool={tool}
          multi={multi}
          playing={playing}
          lighting={lighting}
          apiRef={viewportRef}
          onSelect={selectPart}
          onGroundPick={groundPick}
          onPlace={placeAt}
          onFill={fillAcross}
          onFillPreview={previewFill}
          onGizmoStart={beginGizmo}
          onGizmoDrag={dragGizmo}
          onGizmoEnd={endGizmo}
          onCameraAngle={(yaw, pitch) => setCameraAngle({ yaw, pitch })}
        />
        <button
          className="playbtn"
          aria-pressed={playing}
          aria-label={playing ? 'Stop play test' : 'Play test'}
          onClick={togglePlay}
        >
          {playing ? 'Stop' : 'Play'}
        </button>
        {playing && (
          <p className="playnote" role="status">
            Play test · scripts are running
          </p>
        )}
        {!playing && (
          <ViewCube
            yaw={cameraAngle?.yaw ?? 45}
            pitch={cameraAngle?.pitch ?? 19}
            onView={(view) => viewportRef.current?.setView(view)}
          />
        )}
        {!playing && cameraJoystickActive && cameraAngle && (
          <p className="camangle" role="status" aria-label="Camera angle">
            Yaw {cameraAngle.yaw}° · Tilt {cameraAngle.pitch}°
          </p>
        )}
        {!playing && (insertShape !== null || tool === 'delete') && previewCount !== null ? (
          <p className="fillcount" role="status">
            {tool === 'delete'
              ? `Erase ${previewCount} ${previewCount === 1 ? 'part' : 'parts'}`
              : previewCount === 1
                ? '1 part'
                : `${previewCount} parts`}
          </p>
        ) : null}
        {!playing && (
          <ToolRail
            tool={tool}
            multi={multi}
            onSelect={selectTool}
            onToggleMulti={() => setMulti((on) => !on)}
          />
        )}

        {!playing && (
          <div className="camerarail">
            <button
              aria-label="Focus camera"
              onClick={() => viewportRef.current?.focus(selectedIds)}
            >
              <FocusIcon size={19} />
            </button>
            <button aria-label="Top view" onClick={() => viewportRef.current?.setView('top')}>
              <GridIcon size={19} />
            </button>
            <button aria-label="Front view" onClick={() => viewportRef.current?.setView('front')}>
              <FrontViewIcon size={19} />
            </button>
            <button aria-label="Isometric view" onClick={() => viewportRef.current?.setView('iso')}>
              <CubeIcon size={19} />
            </button>
            <button aria-label="Reset camera" onClick={() => viewportRef.current?.resetCamera()}>
              <ResetCameraIcon size={19} />
            </button>
          </div>
        )}

        <div className="panelrail">
          {!playing && (
            <>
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
              <button
                aria-label="Lighting"
                aria-pressed={panel === 'lighting'}
                onClick={() => setPanel(panel === 'lighting' ? null : 'lighting')}
              >
                <SunIcon size={20} />
              </button>
            </>
          )}
          <button
            aria-label="Output"
            aria-pressed={panel === 'output'}
            onClick={() => setPanel(panel === 'output' ? null : 'output')}
          >
            <OutputIcon size={20} />
          </button>
        </div>

        <Joystick
          key={playing ? 'move' : 'camera'}
          label={playing ? 'Move joystick' : 'Camera joystick'}
          onActive={setCameraJoystickActive}
          onChange={(x, y) => {
            if (playing) viewportRef.current?.setPlayStick(x, y)
            else viewportRef.current?.setCameraStick(x, y)
          }}
        />
        {playing && (
          <button
            className="jumpbtn"
            aria-label="Jump"
            onClick={() => viewportRef.current?.jumpPlayer()}
          >
            Jump
          </button>
        )}

        {!playing && !panel && selectedPart && (tool === 'move' || tool === 'rotate' || tool === 'scale') && (
          <PartToolTray
            tool={tool}
            part={selectedPart}
            count={selectedParts.length}
            onNudge={(axis: Axis, delta: number) =>
              editSelected('nudge', (part) => nudgePosition(part, axis, delta))
            }
            onRotate={(degrees: number) =>
              editSelected('rotate', (part) => rotatePart(part, degrees))
            }
            onScale={(axis: Axis, delta: number) =>
              editSelected('scale', (part) => nudgeSize(part, axis, delta))
            }
          />
        )}

        {!playing && (
          <p className="hint">
            {hint}
            {clipboardCount > 0 && tool !== 'paste' ? ` · ${clipboardCount} copied` : ''}
          </p>
        )}

        {panel && (
          <>
            <button className="scrim" aria-label="Close panel" onClick={() => setPanel(null)} />
            <aside
              className="drawer"
              aria-label={
                panel === 'explorer'
                  ? 'Explorer'
                  : panel === 'properties'
                    ? 'Properties'
                    : panel === 'lighting'
                      ? 'Lighting'
                      : panel === 'output'
                        ? 'Output'
                        : 'MCP'
              }
            >
              <div className="drawer-head">
                {!playing && (
                  <>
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
                    <button
                      className="tab"
                      aria-pressed={panel === 'lighting'}
                      onClick={() => setPanel('lighting')}
                    >
                      Sky
                    </button>
                  </>
                )}
                <button
                  className="tab"
                  aria-pressed={panel === 'output'}
                  onClick={() => setPanel('output')}
                >
                  Output
                </button>
                {!playing && (
                  <button
                    className="tab"
                    aria-pressed={panel === 'mcp'}
                    onClick={() => setPanel('mcp')}
                  >
                    MCP
                  </button>
                )}
                <button className="icon-btn" aria-label="Close panel" onClick={() => setPanel(null)}>
                  <CloseIcon size={18} />
                </button>
              </div>
              <div className="drawer-body">
                {panel === 'output' ? (
                  <OutputPanel entries={output} onClear={() => setOutput([])} />
                ) : panel === 'explorer' ? (
                  <Explorer
                    template={project.template}
                    parts={parts}
                    scripts={scripts}
                    selectedIds={selectedIds}
                    multi={multi}
                    onSelect={selectPart}
                    onRename={renamePart}
                    onMakeParent={parentParts}
                    onUngroup={ungroupPart}
                    onShape={shapeParts}
                    onDuplicate={duplicateSome}
                    onDelete={deleteSome}
                    onAddPart={() => setInsertOpen(true)}
                    onAddScript={addScript}
                    onRenameScript={renameScript}
                    onDeleteScript={deleteScript}
                    onEditScript={setEditingScriptId}
                    onOpenLighting={() => setPanel('lighting')}
                  />
                ) : panel === 'lighting' ? (
                  <LightingPanel settings={lighting} onChange={saveLighting} />
                ) : panel === 'mcp' ? (
                  <McpPanel settings={mcp} onChange={saveMcp} />
                ) : (
                  <PropertiesPanel
                    part={selectedPart}
                    count={selectedParts.length}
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
                    onRotation={(axis, value, session) =>
                      commitParts(
                        partsRef.current.map((part) =>
                          part.id === selectedPart?.id
                            ? setRotation(part, axis, value)
                            : part,
                        ),
                        `rotation-${axis}-${session}`,
                        true,
                      )
                    }
                    onTransparency={(value) =>
                      commitParts(
                        partsRef.current.map((part) =>
                          selectedIds.includes(part.id) ? setTransparency(part, value) : part,
                        ),
                        'transparency',
                        true,
                      )
                    }
                    onCanCollide={(value) =>
                      commitParts(
                        partsRef.current.map((part) =>
                          selectedIds.includes(part.id) ? setCanCollide(part, value) : part,
                        ),
                        'cancollide',
                      )
                    }
                    onColor={(color) =>
                      commitParts(
                        parts.map((part) =>
                          selectedIds.includes(part.id) ? { ...part, color } : part,
                        ),
                        'color',
                        true,
                      )
                    }
                    onMaterial={(material: PartMaterial) =>
                      commitParts(
                        parts.map((part) =>
                          selectedIds.includes(part.id) ? setMaterial(part, material) : part,
                        ),
                        'material',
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
            last={lastInsert}
            onPick={(next) => {
              saveLastInsert(next)
              setInsertShape(next.shape)
              setTool('part')
              setInsertOpen(false)
            }}
            onBuild={buildFromWords}
            onClose={() => {
              setInsertOpen(false)
              if (!insertShape) setTool('select')
            }}
          />
        )}
      </div>

      {settingsOpen && (
        <SettingsSheet
          settings={aiSettings}
          onSave={saveSettings}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {editingScript && (
        <ScriptSheet
          script={editingScript}
          parts={parts}
          settings={aiSettings}
          onSave={saveScriptSource}
          onOpenSettings={() => setSettingsOpen(true)}
          onModelSwitch={(model) => saveSettings({ mode: 'gemini', model })}
          onClose={() => setEditingScriptId(null)}
        />
      )}

      {publishOpen && (
        <PublishSheet project={project} onClose={() => setPublishOpen(false)} />
      )}
    </div>
  )
}
