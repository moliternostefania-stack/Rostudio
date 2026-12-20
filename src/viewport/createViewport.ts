import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { skyLook, type SkyLook } from '../lighting'
import { PLATE_SIZE, STUD_GRID, getMaterial, partShadow, snapPlacement } from '../parts'
import type { LightingSettings, Part, PartMaterial, TemplateId, Tool, Vec3 } from '../types'
import { createGizmo, type GizmoChange, type GizmoHit } from './gizmo'

export type PlacePoint = { x: number; z: number }

/** What a tap found under the pointer while a shape is in hand. */
export type PlaceHit =
  | { kind: 'surface'; x: number; z: number; y: number; supportId: string }
  | { kind: 'ground'; x: number; z: number }
  | { kind: 'none' }

/**
 * A drag that climbs a vertical face: parts rise from the ground beside it
 * instead of dropping to the ground in a flat row.
 */
export type WallRun = {
  supportId: string
  /** The face's outward normal, in world space. */
  normal: Vec3
  /** Where on the face the drag started. */
  at: { x: number; z: number }
  /** How high the pointer is on the wall plane, in studs above the ground. */
  height: number
  /** How high the drag touched the face, so the wall floats where it began. */
  start: number
  /** How far along the face the pointer slid, in studs. */
  across: number
}

/** A drag that fills the face it started on, from where it began to the pointer. */
export type FillRun = {
  start: PlaceHit
  pointer: { x: number; z: number }
  /** Set when the drag is climbing a face, so the fill rises and widens. */
  wall?: WallRun
}

/** One ghost: a part-sized box at the centre it would stand, or the one it covers. */
export type FillGhost = { position: Vec3; size: Vec3 }

/** The boxes a drag would lay or erase, shown while the finger is still down. */
export type FillPreview = {
  ghosts: FillGhost[]
  erase?: boolean
  /** Parts that step aside while an eraser ghost stands in their place. */
  hide?: string[]
}

export type ViewportCallbacks = {
  /** `additive` is set when the tap should add to the selection. */
  onSelect: (id: string | null, additive: boolean) => void
  onGroundPick: (point: PlacePoint) => void
  /** A tap with a shape in hand: place one part here. */
  onPlace: (hit: PlaceHit) => void
  /** A drag with a shape in hand: fill the area from here to there. */
  onFill: (fill: FillRun) => void
  /** The drag moved: the area it would fill now, or null once it ends. */
  onFillPreview: (fill: FillRun | null) => void
  /** A drag handle was grabbed; the tool captures the part from here. */
  onGizmoStart: () => void
  onGizmoDrag: (change: GizmoChange) => void
  onGizmoEnd: () => void
  /** The camera moved: its heading and tilt in whole degrees. */
  onCameraAngle: (yaw: number, pitch: number) => void
}

export type ViewportOptions = {
  template: TemplateId
  parts: Part[]
  /** Every selected part; the handles sit on the box around all of them. */
  selectedIds: string[]
  /** A part is being inserted, so a tap on the ground drops a new part. */
  placing: boolean
  /** A selection exists and the Move tool is active, so a tap moves it. */
  moving: boolean
  /** Which transform tool owns the drag handles. */
  tool: Tool
  /** Taps add to the selection instead of replacing it. */
  multi: boolean
  /** Studio's Lighting service: time of day, brightness and fog distance. */
  lighting: LightingSettings
  callbacks: ViewportCallbacks
}

export type CameraView = 'top' | 'front' | 'back' | 'left' | 'right' | 'iso'

export type ViewportHandle = {
  syncParts: (parts: Part[]) => void
  setSelected: (ids: string[]) => void
  setPlacing: (placing: boolean) => void
  setMoving: (moving: boolean) => void
  setTool: (tool: Tool) => void
  setMulti: (multi: boolean) => void
  /** The camera joystick: x turns the view, y tilts it, both from -1 to 1. */
  setCameraStick: (x: number, y: number) => void
  /** A play test walks a character instead of editing the place. */
  setPlaying: (playing: boolean) => void
  /** Updates the sky, sun and fog from the Lighting service. */
  setLighting: (lighting: LightingSettings) => void
  /** The play-test joystick, relative to the camera. */
  setPlayStick: (x: number, y: number) => void
  jumpPlayer: () => void
  /** Script-made part changes during a play test, without touching the place. */
  setPlayParts: (parts: Part[]) => void
  /** Where the play-test character is now, for Touched events. */
  getPlayerPosition: () => Vec3 | null
  /** A LocalScript's Humanoid.WalkSpeed; null goes back to the normal speed. */
  setPlayWalkSpeed: (speed: number | null) => void
  /** Ghosts the cells a drag would lay; null takes them away. */
  setFillPreview: (preview: FillPreview | null) => void
  /** Points the camera at these parts and backs off until they fit. */
  focus: (ids: string[]) => void
  setView: (view: CameraView) => void
  /** Returns the camera to the view the place opened with. */
  resetCamera: () => void
  /** A small JPEG of what is on screen, for the places list. */
  captureThumbnail: () => string | null
  dispose: () => void
}

/** The camera every place opens with, and how wide its field of view is. */
export const START_CAMERA: Vec3 = [62, 31, 62]
export const VIEWPORT_FOV = 55

/** Roblox's classic baseplate: 512 × 16 × 512 studs. */
const PLATE_HEIGHT = 16
/** Side of the open floor used by the empty template, in studs. */
const EMPTY_FLOOR = 1024
const STUDS_PER_TILE = STUD_GRID
const PIXELS_PER_STUD = 128
const TILE_PIXELS = STUDS_PER_TILE * PIXELS_PER_STUD
const SELECTION = 0x2f9bff
/** The ghosts of a delete swipe, so they cannot be taken for new parts. */
const ERASE = 0xff5a5a
const TAP_SLOP = 12
const TAP_TIME = 700

export function createViewport(container: HTMLElement, options: ViewportOptions): ViewportHandle {
  const { callbacks } = options

  const scene = new THREE.Scene()
  const initialLook = skyLook(options.lighting)
  const fog = new THREE.Fog(initialLook.horizon, (options.lighting.fogEnd * 200) / 720, options.lighting.fogEnd)
  scene.fog = fog

  const camera = new THREE.PerspectiveCamera(VIEWPORT_FOV, 1, 0.5, 6000)
  camera.position.set(START_CAMERA[0], START_CAMERA[1], START_CAMERA[2])

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
    // Read back for place thumbnails right after a render.
    preserveDrawingBuffer: true,
  })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  container.appendChild(renderer.domElement)

  // ---------- sky ----------

  let skyTexture = createSkyTexture(initialLook)
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(2600, 40, 20),
    new THREE.MeshBasicMaterial({
      map: skyTexture,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    }),
  )
  sky.renderOrder = -1
  scene.add(sky)

  // Metal and Glass reflect this same sky, so a mirrored surface has something
  // to mirror instead of rendering black.
  const pmrem = new THREE.PMREMGenerator(renderer)
  const environment = pmrem.fromEquirectangular(skyTexture).texture
  pmrem.dispose()
  scene.environment = environment
  scene.environmentIntensity = 0.55 * (options.lighting.brightness / 2)

  // ---------- light ----------

  const hemi = new THREE.HemisphereLight(
    initialLook.hemiSky,
    initialLook.hemiGround,
    initialLook.hemiIntensity * (options.lighting.brightness / 2),
  )
  scene.add(hemi)

  // Light from the upper right and slightly behind, so parts throw a shadow
  // to the left of the camera and still show a lit face.
  const sunOffset = new THREE.Vector3(170, 210, -80)
  const sun = new THREE.DirectionalLight(
    initialLook.sun,
    initialLook.sunIntensity * (options.lighting.brightness / 2),
  )
  sun.position.copy(sunOffset)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.radius = 2
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 0.08
  sun.shadow.camera.left = -150
  sun.shadow.camera.right = 150
  sun.shadow.camera.top = 150
  sun.shadow.camera.bottom = -150
  sun.shadow.camera.near = 1
  sun.shadow.camera.far = 700
  sun.shadow.camera.updateProjectionMatrix()
  scene.add(sun)
  scene.add(sun.target)

  let lighting = options.lighting
  /** Repaints the sky and adjusts the sun, ambient light and fog for a Lighting change. */
  const applyLighting = (next: LightingSettings) => {
    if (
      next.clockTime === lighting.clockTime &&
      next.brightness === lighting.brightness &&
      next.fogEnd === lighting.fogEnd
    ) {
      return
    }
    const skyChanged = next.clockTime !== lighting.clockTime
    lighting = next
    const look = skyLook(next)
    if (skyChanged) {
      const nextSky = createSkyTexture(look)
      const skyMaterial = sky.material as THREE.MeshBasicMaterial
      skyMaterial.map = nextSky
      skyMaterial.needsUpdate = true
      skyTexture.dispose()
      skyTexture = nextSky
    }
    fog.color.set(look.horizon)
    fog.near = (next.fogEnd * 200) / 720
    fog.far = next.fogEnd
    sun.color.set(look.sun)
    sun.intensity = look.sunIntensity * (next.brightness / 2)
    hemi.color.set(look.hemiSky)
    hemi.groundColor.set(look.hemiGround)
    hemi.intensity = look.hemiIntensity * (next.brightness / 2)
    scene.environmentIntensity = 0.55 * (next.brightness / 2)
  }

  // ---------- ground ----------

  const ground = buildGround(options.template, renderer)
  if (ground.plate) scene.add(ground.plate)
  ground.extras.forEach((object) => scene.add(object))
  const textures = ground.textures
  const plate = ground.plate

  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)

  // ---------- parts ----------

  const partsGroup = new THREE.Group()
  scene.add(partsGroup)
  const partMeshes = new Map<string, THREE.Mesh>()
  const partsById = new Map<string, Part>()
  const outlines = new Map<string, THREE.LineSegments>()
  let selectedIds = options.selectedIds
  let placing = options.placing
  let moving = options.moving
  let tool = options.tool
  let multi = options.multi
  let playing = false
  let cameraStick = { x: 0, y: 0 }
  let playStick = { x: 0, y: 0 }

  // The handles drawn around the selected parts for Move, Rotate and Scale.
  const gizmo = createGizmo(scene)
  const paintGizmo = () => {
    if (playing) {
      gizmo.update(null, tool)
      return
    }
    const chosen = selectedIds
      .map((id) => partMeshes.get(id))
      .filter((mesh): mesh is THREE.Mesh => mesh !== undefined)
    if (chosen.length === 0) {
      gizmo.update(null, tool)
      return
    }
    const min: Vec3 = [Infinity, Infinity, Infinity]
    const max: Vec3 = [-Infinity, -Infinity, -Infinity]
    for (const mesh of chosen) {
      const size = mesh.userData.size as Vec3
      for (let axis = 0; axis < 3; axis += 1) {
        const centre = mesh.position.getComponent(axis)
        min[axis] = Math.min(min[axis], centre - size[axis] / 2)
        max[axis] = Math.max(max[axis], centre + size[axis] / 2)
      }
    }
    gizmo.update(
      {
        position: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
        size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
      },
      tool,
    )
  }

  /** The box around every selected part, which is what the handles are centred on. */
  const selectionBox = (): THREE.Box3 | null => {
    const chosen = selectedIds
      .map((id) => partMeshes.get(id))
      .filter((mesh): mesh is THREE.Mesh => mesh !== undefined)
    if (chosen.length === 0) return null
    const box = new THREE.Box3()
    for (const mesh of chosen) {
      const size = mesh.userData.size as Vec3
      box.expandByPoint(
        new THREE.Vector3(
          mesh.position.x - size[0] / 2,
          mesh.position.y - size[1] / 2,
          mesh.position.z - size[2] / 2,
        ),
      )
      box.expandByPoint(
        new THREE.Vector3(
          mesh.position.x + size[0] / 2,
          mesh.position.y + size[1] / 2,
          mesh.position.z + size[2] / 2,
        ),
      )
    }
    return box
  }

  const clearOutlines = () => {
    for (const outline of outlines.values()) {
      outline.removeFromParent()
      outline.geometry.dispose()
      disposeMaterial(outline.material)
    }
    outlines.clear()
  }

  /** Roblox draws a blue box around every selected part; so do we. */
  const paintOutlines = () => {
    clearOutlines()
    if (playing) return
    for (const id of selectedIds) {
      const mesh = partMeshes.get(id)
      if (!mesh) continue
      const size = mesh.userData.size as [number, number, number]
      const box = new THREE.BoxGeometry(size[0] + 0.35, size[1] + 0.35, size[2] + 0.35)
      const outline = new THREE.LineSegments(
        new THREE.EdgesGeometry(box),
        new THREE.LineBasicMaterial({
          color: SELECTION,
          depthTest: false,
          transparent: true,
          opacity: 0.95,
        }),
      )
      box.dispose()
      outline.renderOrder = 20
      mesh.add(outline)
      outlines.set(id, outline)
    }
  }

  const baseTextures = new Map<PartMaterial, HTMLCanvasElement>()
  const textureFor = (part: Part): THREE.Texture | null => {
    const paint = MATERIAL_PAINTERS[part.material]
    if (!paint) return null
    let canvas = baseTextures.get(part.material)
    if (!canvas) {
      canvas = document.createElement('canvas')
      canvas.width = TEX_SIZE
      canvas.height = TEX_SIZE
      const ctx = canvas.getContext('2d')
      if (!ctx) return null
      paint(ctx)
      baseTextures.set(part.material, canvas)
    }
    const texture = new THREE.CanvasTexture(canvas)
    texture.wrapS = THREE.RepeatWrapping
    texture.wrapT = THREE.RepeatWrapping
    texture.anisotropy = 4
    texture.colorSpace = THREE.SRGBColorSpace
    const repeatX = Math.max(1, Math.min(32, Math.round(Math.max(part.size[0], part.size[2]) / 4)))
    const repeatY = Math.max(1, Math.min(32, Math.round(part.size[1] / 4)))
    texture.repeat.set(repeatX, repeatY)
    return texture
  }

  const syncParts = (parts: Part[]) => {
    // Focus frames from the parts themselves, rotations included.
    partsById.clear()
    for (const part of parts) partsById.set(part.id, part)
    const seen = new Set<string>()
    for (const part of parts) {
      seen.add(part.id)
      const existing = partMeshes.get(part.id)
      if (existing) {
        const signature = partSignature(part)
        if (existing.userData.signature !== signature) {
          existing.geometry.dispose()
          existing.geometry = partGeometry(part)
          existing.userData.signature = signature
          existing.userData.size = [part.size[0], part.size[1], part.size[2]]
        }
        existing.position.set(part.position[0], part.position[1], part.position[2])
        existing.rotation.set(
          THREE.MathUtils.degToRad(part.rotation[0]),
          THREE.MathUtils.degToRad(part.rotation[1]),
          THREE.MathUtils.degToRad(part.rotation[2]),
        )
        // Colour and material both feed the surface, and a Neon part glows in
        // whatever colour it is now, so reapply the whole look each sync.
        applyMaterial(existing.material as THREE.MeshStandardMaterial, part, textureFor)
        existing.userData.material = part.material
        syncSpawnDecal(existing, part)
        continue
      }
      const mesh = createPartMesh(part, textureFor)
      partMeshes.set(part.id, mesh)
      partsGroup.add(mesh)
    }
    for (const [id, mesh] of [...partMeshes]) {
      if (seen.has(id)) continue
      partsGroup.remove(mesh)
      disposeMesh(mesh)
      partMeshes.delete(id)
    }
    paintOutlines()
    paintGizmo()
  }

  syncParts(options.parts)

  // ---------- camera controls ----------

  const controls = new OrbitControls(camera, renderer.domElement)
  controls.target.set(0, 0, 0)
  controls.enableDamping = true
  controls.dampingFactor = 0.09
  // One finger has to lay parts while a shape is in hand, so orbiting waits
  // until the tool is down; two fingers still pinch and pan.
  controls.enableRotate = !options.placing
  controls.minDistance = 6
  controls.maxDistance = options.template === 'empty' ? 700 : PLATE_SIZE * 1.2
  // Almost straight down and almost level, so Top view and the horizon are reachable.
  controls.minPolarAngle = 0.001
  controls.maxPolarAngle = Math.PI / 2 - 0.001
  controls.screenSpacePanning = false
  controls.update()

  // ---------- play test ----------

  const avatar = createAvatar()
  avatar.group.visible = false
  scene.add(avatar.group)

  type PlayBox = {
    minX: number
    maxX: number
    minY: number
    maxY: number
    minZ: number
    maxZ: number
  }
  type PlayState = {
    x: number
    y: number
    z: number
    vy: number
    grounded: boolean
    walk: number
    boxes: PlayBox[]
  }
  let play: PlayState | null = null
  let savedEditCamera: { position: THREE.Vector3; target: THREE.Vector3 } | null = null
  const PLAY_RADIUS = 1.2
  const PLAY_HEIGHT = 5.2
  const PLAY_STEP = 0.35
  const PLAY_SPEED = 22
  const PLAY_GRAVITY = 90
  const PLAY_JUMP = 32
  let playSpeed = PLAY_SPEED

  const partBoxes = (): PlayBox[] =>
    [...partsById.values()]
      .filter((part) => part.canCollide !== false)
      .map((part) => {
        const half = partShadow(part.size, part.rotation)
        return {
          minX: part.position[0] - half[0],
          maxX: part.position[0] + half[0],
          minY: part.position[1] - half[1],
          maxY: part.position[1] + half[1],
          minZ: part.position[2] - half[2],
          maxZ: part.position[2] + half[2],
        }
      })

  /** Where a play test starts: a SpawnLocation pad if the place has one, else clear ground. */
  const spawnSpot = (boxes: PlayBox[]): { x: number; y: number; z: number } => {
    const pad = [...partsById.values()].find((part) => part.shape === 'spawnLocation')
    if (pad) {
      const half = partShadow(pad.size, pad.rotation)
      return {
        x: pad.position[0],
        y: pad.position[1] + half[1],
        z: pad.position[2],
      }
    }
    const limit = (options.template === 'empty' ? EMPTY_FLOOR : PLATE_SIZE) / 2 - 1
    const candidates: { x: number; z: number; d: number }[] = []
    for (let x = -64; x <= 64; x += 4) {
      for (let z = -64; z <= 64; z += 4) candidates.push({ x, z, d: x * x + z * z })
    }
    candidates.sort((a, b) => a.d - b.d)
    for (const spot of candidates) {
      if (Math.abs(spot.x) > limit || Math.abs(spot.z) > limit) continue
      const clear = boxes.every(
        (box) =>
          spot.x + 5 < box.minX ||
          spot.x - 5 > box.maxX ||
          spot.z + 5 < box.minZ ||
          spot.z - 5 > box.maxZ,
      )
      if (clear) return { x: spot.x, y: 0, z: spot.z }
    }
    return { x: 0, y: 0, z: 0 }
  }

  const stepPlay = (dt: number) => {
    if (!play) return
    const state = play
    const forward = new THREE.Vector3().subVectors(controls.target, camera.position)
    forward.y = 0
    if (forward.lengthSq() < 1e-8) forward.set(0, 0, -1)
    forward.normalize()
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize()
    const wish = new THREE.Vector3()
      .addScaledVector(forward, playStick.y)
      .addScaledVector(right, playStick.x)
    if (wish.lengthSq() > 1) wish.normalize()
    const moving = wish.lengthSq() > 1e-4
    const limit = (options.template === 'empty' ? EMPTY_FLOOR : PLATE_SIZE) / 2 - PLAY_RADIUS
    const blocked = (x: number, y: number, z: number) =>
      state.boxes.some(
        (box) =>
          x + PLAY_RADIUS > box.minX &&
          x - PLAY_RADIUS < box.maxX &&
          z + PLAY_RADIUS > box.minZ &&
          z - PLAY_RADIUS < box.maxZ &&
          box.maxY > y + PLAY_STEP &&
          box.minY < y + PLAY_HEIGHT - 0.01,
      )
    const nextX = Math.max(-limit, Math.min(limit, state.x + wish.x * playSpeed * dt))
    if (!blocked(nextX, state.y, state.z)) state.x = nextX
    const nextZ = Math.max(-limit, Math.min(limit, state.z + wish.z * playSpeed * dt))
    if (!blocked(state.x, state.y, nextZ)) state.z = nextZ

    state.vy -= PLAY_GRAVITY * dt
    let nextY = state.y + state.vy * dt
    let support = 0
    for (const box of state.boxes) {
      const under =
        state.x + PLAY_RADIUS > box.minX &&
        state.x - PLAY_RADIUS < box.maxX &&
        state.z + PLAY_RADIUS > box.minZ &&
        state.z - PLAY_RADIUS < box.maxZ
      if (under && box.maxY <= state.y + PLAY_STEP + 1e-6 && box.maxY > support) {
        support = box.maxY
      }
    }
    if (state.vy <= 0 && nextY <= support) {
      nextY = support
      state.vy = 0
      state.grounded = true
    } else {
      state.grounded = false
    }
    state.y = nextY

    if (moving) {
      state.walk += dt * 10
      avatar.group.rotation.y = Math.atan2(wish.x, wish.z)
    }
    const swing = moving ? Math.sin(state.walk) * 0.55 : 0
    avatar.armL.rotation.x = swing
    avatar.armR.rotation.x = -swing
    avatar.legL.rotation.x = -swing
    avatar.legR.rotation.x = swing
    avatar.group.position.set(state.x, state.y, state.z)

    // The camera rides along with the character, keeping the angle the player chose.
    const target = new THREE.Vector3(state.x, state.y + 3.2, state.z)
    const shift = target.clone().sub(controls.target)
    controls.target.copy(target)
    camera.position.add(shift)
    container.dataset.player = `${state.x.toFixed(2)},${state.y.toFixed(2)},${state.z.toFixed(2)}`
  }

  const applyCameraStick = (dt: number) => {
    if (cameraStick.x === 0 && cameraStick.y === 0) return
    const offset = camera.position.clone().sub(controls.target)
    const spherical = new THREE.Spherical().setFromVector3(offset)
    spherical.theta -= cameraStick.x * 1.6 * dt
    spherical.phi = THREE.MathUtils.clamp(
      spherical.phi - cameraStick.y * 1.1 * dt,
      controls.minPolarAngle + 0.01,
      controls.maxPolarAngle - 0.01,
    )
    offset.setFromSpherical(spherical)
    camera.position.copy(controls.target).add(offset)
  }

  // ---------- taps ----------

  const raycaster = new THREE.Raycaster()
  const ndc = new THREE.Vector2()
  const activePointers = new Set<number>()
  let multiTouch = false
  let startX = 0
  let startY = 0
  let startTime = 0

  const aim = (clientX: number, clientY: number) => {
    const rect = renderer.domElement.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return
    ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    )
    raycaster.setFromCamera(ndc, camera)
  }

  // ---------- drag handles ----------

  const AXIS_VECTORS = [
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(0, 0, 1),
  ]

  /** How far along `axis` through `origin` the pointer ray reaches, in studs. */
  const axisDistance = (ray: THREE.Ray, origin: THREE.Vector3, axis: THREE.Vector3): number => {
    const w0 = origin.clone().sub(ray.origin)
    const b = axis.dot(ray.direction)
    const denominator = 1 - b * b
    if (Math.abs(denominator) < 1e-4) return 0
    return (b * ray.direction.dot(w0) - axis.dot(w0)) / denominator
  }

  /** Where the pointer sits around the vertical axis through `centre`, in radians. */
  const pointerAngle = (ray: THREE.Ray, centre: THREE.Vector3): number | null => {
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -centre.y)
    const point = new THREE.Vector3()
    if (!ray.intersectPlane(plane, point)) return null
    return Math.atan2(point.x - centre.x, point.z - centre.z)
  }

  type Drag = {
    hit: GizmoHit
    /** Pointer position along the axis when the drag started, in studs. */
    axisStart: number
    /** Pointer angle around the part when the drag started, in radians. */
    angleStart: number
    centre: THREE.Vector3
  }
  let drag: Drag | null = null

  const onGizmoDown = (event: PointerEvent) => {
    if (playing || selectedIds.length === 0 || placing) return
    const box = selectionBox()
    if (!box) return
    aim(event.clientX, event.clientY)
    const hit = gizmo.hitTest(raycaster)
    if (!hit) return
    // Claim the gesture before OrbitControls can start orbiting.
    event.preventDefault()
    event.stopImmediatePropagation()
    controls.enabled = false
    dom.setPointerCapture(event.pointerId)
    const centre = box.getCenter(new THREE.Vector3())
    drag = {
      hit,
      axisStart: axisDistance(raycaster.ray, centre, AXIS_VECTORS[hit.axis]),
      angleStart: pointerAngle(raycaster.ray, centre) ?? 0,
      centre,
    }
    callbacks.onGizmoStart()
  }

  const onGizmoMove = (event: PointerEvent) => {
    if (!drag) return
    event.preventDefault()
    event.stopImmediatePropagation()
    aim(event.clientX, event.clientY)

    if (drag.hit.kind === 'rotate') {
      const angle = pointerAngle(raycaster.ray, drag.centre)
      if (angle === null) return
      const turn = THREE.MathUtils.radToDeg(angle - drag.angleStart)
      const shortest = ((turn + 540) % 360) - 180
      callbacks.onGizmoDrag({ ...drag.hit, delta: Math.round(shortest / 90) * 90 })
      return
    }

    const travelled =
      axisDistance(raycaster.ray, drag.centre, AXIS_VECTORS[drag.hit.axis]) - drag.axisStart
    // A handle sits on the face, so growing that face by d grows size by 2d.
    const studs = drag.hit.kind === 'scale' ? travelled * 2 : travelled
    callbacks.onGizmoDrag({ ...drag.hit, delta: Math.round(studs / STUD_GRID) * STUD_GRID })
  }

  const onGizmoUp = (event: PointerEvent) => {
    if (!drag) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (dom.hasPointerCapture(event.pointerId)) dom.releasePointerCapture(event.pointerId)
    drag = null
    controls.enabled = true
    callbacks.onGizmoEnd()
  }

  const onGizmoCancel = (event: PointerEvent) => {
    if (!drag) return
    if (dom.hasPointerCapture(event.pointerId)) dom.releasePointerCapture(event.pointerId)
    drag = null
    controls.enabled = true
    callbacks.onGizmoEnd()
  }

  const onPointerDown = (event: PointerEvent) => {
    activePointers.add(event.pointerId)
    if (activePointers.size > 1) {
      multiTouch = true
      return
    }
    multiTouch = false
    startX = event.clientX
    startY = event.clientY
    startTime = performance.now()
  }

  const onPointerUp = (event: PointerEvent) => {
    const wasMulti = multiTouch
    activePointers.delete(event.pointerId)
    if (activePointers.size > 0) return
    multiTouch = false
    // Pinching or dragging is a camera move, never a tap.
    if (wasMulti) return
    // In a play test taps steer nothing; the joystick walks the character.
    if (playing) return
    // Inserting places from its own handlers, which know which face was
    // touched and can fill an area of parts.
    if (placing) return
    const moved = Math.hypot(event.clientX - startX, event.clientY - startY)
    if (moved > TAP_SLOP || performance.now() - startTime > TAP_TIME) return

    aim(event.clientX, event.clientY)

    if (moving) {
      const point = new THREE.Vector3()
      const hit = plate ? raycaster.intersectObject(plate, false)[0] : undefined
      let resolved = false
      if (hit) {
        point.copy(hit.point)
        resolved = true
      } else if (raycaster.ray.intersectPlane(groundPlane, point)) {
        resolved = true
      }
      if (!resolved) return
      callbacks.onGroundPick(snapPlacement(point.x, point.z))
      return
    }

    const hit = raycaster.intersectObjects([...partMeshes.values()], false)[0]
    const id: unknown = hit?.object.userData.partId
    callbacks.onSelect(typeof id === 'string' ? id : null, multi || event.shiftKey)
  }

  const onPointerCancel = (event: PointerEvent) => {
    activePointers.delete(event.pointerId)
    if (activePointers.size === 0) multiTouch = false
  }

  // ---------- placing on a surface ----------

  /** The first part under the pointer, with the normal of the face hit. */
  const partHit = (clientX: number, clientY: number) => {
    aim(clientX, clientY)
    const hit = raycaster.intersectObjects([...partMeshes.values()], false)[0]
    const normal = hit?.face?.normal.clone().transformDirection(hit.object.matrixWorld)
    return { hit, normal }
  }

  /** What the pointer is over: the top face of a part, the ground, or nothing. */
  const pickSurface = (clientX: number, clientY: number): PlaceHit => {
    const { hit, normal } = partHit(clientX, clientY)
    if (hit) {
      const id: unknown = hit.object.userData.partId
      // Only a level face takes a new part flush; any other face has nothing to
      // stand on, so the tap falls through to the ground under it, as taps did
      // before surfaces existed.
      if (typeof id === 'string' && normal && normal.y > 0.7) {
        const part = partsById.get(id)
        if (part) {
          return {
            kind: 'surface',
            x: hit.point.x,
            z: hit.point.z,
            y: part.position[1] + partShadow(part.size, part.rotation)[1],
            supportId: id,
          }
        }
      }
    }
    const plateHit = plate ? raycaster.intersectObject(plate, false)[0] : undefined
    if (plateHit) return { kind: 'ground', x: plateHit.point.x, z: plateHit.point.z }
    const point = new THREE.Vector3()
    if (raycaster.ray.intersectPlane(groundPlane, point)) {
      return { kind: 'ground', x: point.x, z: point.z }
    }
    return { kind: 'none' }
  }

  /** `WallStart` is the face a drag could climb, with the height it was hit at. */
  type WallStart = { supportId: string; normal: Vec3; at: { x: number; y: number; z: number } }

  /** The vertical face under the pointer, when a drag could climb it. */
  const pickWall = (clientX: number, clientY: number): WallStart | null => {
    const { hit, normal } = partHit(clientX, clientY)
    if (!hit || !normal || normal.y > 0.7) return null
    const id: unknown = hit.object.userData.partId
    if (typeof id !== 'string') return null
    return {
      supportId: id,
      normal: [normal.x, normal.y, normal.z],
      at: { x: hit.point.x, y: hit.point.y, z: hit.point.z },
    }
  }

  /** Where the pointer meets the plane of the face being climbed. */
  const wallPoint = (
    clientX: number,
    clientY: number,
    wall: WallStart,
  ): { x: number; y: number; z: number } | null => {
    aim(clientX, clientY)
    const normal = new THREE.Vector3(wall.normal[0], wall.normal[1], wall.normal[2]).normalize()
    const through = new THREE.Vector3(wall.at.x, wall.at.y, wall.at.z)
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, through)
    const point = new THREE.Vector3()
    if (!raycaster.ray.intersectPlane(plane, point)) return null
    return { x: point.x, y: point.y, z: point.z }
  }

  /** How far along the face a point is from where the drag began. */
  const wallAcross = (wall: WallStart, point: { x: number; z: number }): number =>
    Math.abs(wall.normal[0]) >= Math.abs(wall.normal[2])
      ? point.z - wall.at.z
      : point.x - wall.at.x

  /** Where the pointer meets the horizontal plane through `height`. */
  const planePoint = (
    clientX: number,
    clientY: number,
    height: number,
  ): { x: number; z: number } | null => {
    aim(clientX, clientY)
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -height)
    const point = new THREE.Vector3()
    if (!raycaster.ray.intersectPlane(plane, point)) return null
    return { x: point.x, z: point.z }
  }

  // ---------- what a drag would lay ----------

  /**
   * Ghost parts under a drag, so a rectangle that slipped across an extra row
   * or ran off the surface is visible while the finger is still down.
   */
  const previewGroup = new THREE.Group()
  previewGroup.renderOrder = 3
  scene.add(previewGroup)
  const previewBox = new THREE.BoxGeometry(1, 1, 1)
  const previewSkin = new THREE.MeshBasicMaterial({
    color: SELECTION,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  })
  // Each ghost carries its own outline, so the cells stay countable at a glance.
  const previewEdges = new THREE.EdgesGeometry(previewBox)
  const previewWire = new THREE.LineBasicMaterial({ color: SELECTION, transparent: true, opacity: 0.9 })
  const previewGhosts: THREE.Mesh[] = []

  const clearFillPreview = () => {
    for (const ghost of previewGhosts) previewGroup.remove(ghost)
    previewGhosts.length = 0
    // A ghost that hid real parts must never outlive its swipe.
    for (const mesh of partMeshes.values()) mesh.visible = true
  }

  const setFillPreview = (preview: FillPreview | null) => {
    if (!preview) {
      clearFillPreview()
      return
    }
    // An eraser is red and a fill is blue; both are shown the same way. The
    // parts a swipe will take step aside, so the red ghosts show the gap.
    previewSkin.color.setHex(preview.erase ? ERASE : SELECTION)
    previewWire.color.setHex(preview.erase ? ERASE : SELECTION)
    const hidden = new Set(preview.hide ?? [])
    for (const [id, mesh] of partMeshes) mesh.visible = !hidden.has(id)
    while (previewGhosts.length > preview.ghosts.length) {
      const ghost = previewGhosts.pop()
      if (ghost) previewGroup.remove(ghost)
    }
    while (previewGhosts.length < preview.ghosts.length) {
      const ghost = new THREE.Mesh(previewBox, previewSkin)
      ghost.add(new THREE.LineSegments(previewEdges, previewWire))
      previewGroup.add(ghost)
      previewGhosts.push(ghost)
    }
    preview.ghosts.forEach((place, index) => {
      const ghost = previewGhosts[index]
      ghost.scale.set(place.size[0], place.size[1], place.size[2])
      ghost.position.set(place.position[0], place.position[1], place.position[2])
    })
  }

  const placePointers = new Set<number>()
  let placeStart: PlaceHit | null = null
  let placePointer: { x: number; z: number } | null = null
  let placeMoved = false
  /** The face the drag started on, when it can climb one instead of the ground. */
  let placeWall: WallStart | null = null
  let placeHeight = 0
  /** How far along the face the drag has slid, so it can widen into a panel. */
  let placeAcross = 0

  const resetPlacement = () => {
    placePointers.clear()
    placeStart = null
    placePointer = null
    placeMoved = false
    placeWall = null
    placeHeight = 0
    placeAcross = 0
  }

  /** The wall a live drag is climbing, in the shape the fill takes. */
  const wallRun = (wall: WallStart, height: number, across: number): WallRun => ({
    supportId: wall.supportId,
    normal: wall.normal,
    at: { x: wall.at.x, z: wall.at.z },
    height,
    start: wall.at.y,
    across,
  })

  const onPlaceDown = (event: PointerEvent) => {
    if (!placing || playing) return
    placePointers.add(event.pointerId)
    if (placePointers.size > 1) {
      // A second finger means pinch or pan, not a placement.
      placeStart = null
      placePointer = null
      return
    }
    placeStart = pickSurface(event.clientX, event.clientY)
    placePointer = placeStart.kind === 'none' ? null : { x: placeStart.x, z: placeStart.z }
    // A tap on this face still drops to the ground on release; only a drag climbs it.
    placeWall = pickWall(event.clientX, event.clientY)
    placeHeight = placeWall ? placeWall.at.y : 0
    placeAcross = 0
    placeMoved = false
  }

  const onPlaceMove = (event: PointerEvent) => {
    if (!placing || !placeStart || placeStart.kind === 'none') return
    if (!placePointers.has(event.pointerId)) return
    if (placeWall) {
      // Climbing a face: the drag rises and slides along it, staying on the
      // face plane instead of running across the ground.
      const climbed = wallPoint(event.clientX, event.clientY, placeWall)
      if (climbed === null) return
      placeHeight = climbed.y
      placeAcross = wallAcross(placeWall, climbed)
      placePointer = { x: placeWall.at.x, z: placeWall.at.z }
    } else {
      // The drag runs across the face it started on, whatever the finger is over.
      const height = placeStart.kind === 'surface' ? placeStart.y : 0
      const point = planePoint(event.clientX, event.clientY, height)
      if (!point) return
      placePointer = point
    }
    placeMoved = placeMoved || Math.hypot(event.clientX - startX, event.clientY - startY) > TAP_SLOP
    // The ghost area follows the finger, so a slip shows before it lands.
    if (placeMoved && placePointer) {
      callbacks.onFillPreview({
        start: placeStart,
        pointer: placePointer,
        wall: placeWall ? wallRun(placeWall, placeHeight, placeAcross) : undefined,
      })
    }
  }

  const onPlaceUp = (event: PointerEvent) => {
    if (!placing) return
    placePointers.delete(event.pointerId)
    if (placePointers.size > 0) return
    const start = placeStart
    const pointer = placePointer
    const moved = placeMoved
    const wall = placeWall
    const height = placeHeight
    const across = placeAcross
    resetPlacement()
    callbacks.onFillPreview(null)
    if (!start || start.kind === 'none') return
    if (!moved || !pointer) {
      callbacks.onPlace(start)
      return
    }
    callbacks.onFill({ start, pointer, wall: wall ? wallRun(wall, height, across) : undefined })
  }

  const onPlaceCancel = (event: PointerEvent) => {
    placePointers.delete(event.pointerId)
    if (placePointers.size > 0) return
    resetPlacement()
    callbacks.onFillPreview(null)
  }

  const dom = renderer.domElement
  // Capture phase, so a handle grab happens before the camera controls see it.
  dom.addEventListener('pointerdown', onGizmoDown, true)
  dom.addEventListener('pointermove', onGizmoMove, true)
  dom.addEventListener('pointerup', onGizmoUp, true)
  dom.addEventListener('pointercancel', onGizmoCancel, true)
  dom.addEventListener('pointerdown', onPlaceDown, true)
  dom.addEventListener('pointermove', onPlaceMove, true)
  dom.addEventListener('pointerup', onPlaceUp, true)
  dom.addEventListener('pointercancel', onPlaceCancel, true)
  dom.addEventListener('pointerdown', onPointerDown)
  dom.addEventListener('pointerup', onPointerUp)
  dom.addEventListener('pointercancel', onPointerCancel)

  // ---------- size + frame loop ----------

  const resize = () => {
    const width = container.clientWidth || 1
    const height = container.clientHeight || 1
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
  }

  const observer = new ResizeObserver(resize)
  observer.observe(container)
  resize()

  let lastYaw = Number.NaN
  let lastPitch = Number.NaN
  const reportCameraAngle = () => {
    const offset = camera.position.clone().sub(controls.target)
    const horizontal = Math.hypot(offset.x, offset.z)
    let yaw = Math.round((Math.atan2(offset.x, offset.z) * 180) / Math.PI)
    if (yaw === -180) yaw = 180
    const pitch = Math.round((Math.atan2(offset.y, Math.max(horizontal, 1e-6)) * 180) / Math.PI)
    if (yaw === lastYaw && pitch === lastPitch) return
    lastYaw = yaw
    lastPitch = pitch
    callbacks.onCameraAngle(yaw, pitch)
  }
  let lastFrame = performance.now()
  renderer.setAnimationLoop(() => {
    const now = performance.now()
    const dt = Math.min(Math.max((now - lastFrame) / 1000, 0), 0.05)
    lastFrame = now
    if (playing) stepPlay(dt)
    else applyCameraStick(dt)
    controls.update()
    reportCameraAngle()
    gizmo.setCamera(camera, container.clientHeight || 1)
    // Keep the shadow box centred on what the camera is looking at, so parts
    // near the user get crisp shadows instead of a blur across the whole plate.
    sun.position.copy(controls.target).add(sunOffset)
    sun.target.position.copy(controls.target)
    sun.target.updateMatrixWorld()
    renderer.render(scene, camera)
  })

  return {
    syncParts,
    setSelected(ids) {
      selectedIds = ids
      paintOutlines()
      paintGizmo()
    },
    setTool(next) {
      tool = next
      paintGizmo()
    },
    setMulti(next) {
      multi = next
    },
    setCameraStick(x, y) {
      cameraStick = { x, y }
    },
    setPlayStick(x, y) {
      playStick = { x, y }
    },
    jumpPlayer() {
      if (playing && play && play.grounded) {
        play.vy = PLAY_JUMP
        play.grounded = false
      }
    },
    setPlayParts(parts) {
      syncParts(parts)
      if (play) play.boxes = partBoxes()
    },
    getPlayerPosition() {
      return play ? [play.x, play.y, play.z] : null
    },
    setPlayWalkSpeed(speed) {
      playSpeed = speed === null ? PLAY_SPEED : PLAY_SPEED * (Math.max(0, speed) / 16)
    },
    setLighting(next) {
      applyLighting(next)
    },
    setPlaying(next) {
      if (next === playing) return
      playing = next
      if (playing) {
        savedEditCamera = {
          position: camera.position.clone(),
          target: controls.target.clone(),
        }
        playSpeed = PLAY_SPEED
        const boxes = partBoxes()
        const spot = spawnSpot(boxes)
        play = { x: spot.x, y: spot.y, z: spot.z, vy: 0, grounded: true, walk: 0, boxes }
        playStick = { x: 0, y: 0 }
        cameraStick = { x: 0, y: 0 }
        avatar.group.visible = true
        avatar.group.position.set(play.x, play.y, play.z)
        const offset = camera.position.clone().sub(controls.target)
        const distance = THREE.MathUtils.clamp(offset.length() || 28, 20, 40)
        offset.normalize()
        const target = new THREE.Vector3(play.x, play.y + 3.2, play.z)
        controls.target.copy(target)
        camera.position.copy(target).addScaledVector(offset, distance)
        controls.enableRotate = true
        controls.enabled = true
        clearOutlines()
        gizmo.update(null, tool)
        container.dataset.playing = 'true'
        container.dataset.player = `${play.x.toFixed(2)},${play.y.toFixed(2)},${play.z.toFixed(2)}`
      } else {
        avatar.group.visible = false
        play = null
        playStick = { x: 0, y: 0 }
        if (savedEditCamera) {
          camera.position.copy(savedEditCamera.position)
          controls.target.copy(savedEditCamera.target)
          savedEditCamera = null
        }
        controls.enableRotate = !placing
        controls.update()
        container.dataset.playing = 'false'
        delete container.dataset.player
        paintOutlines()
        paintGizmo()
      }
    },
    focus(ids) {
      // With nothing selected, frame the whole build instead of a point in
      // space; with no parts at all there is nothing to frame, so stay put.
      const chosen = (ids.length > 0 ? ids.map((id) => partsById.get(id)) : [...partsById.values()])
        .filter((part): part is Part => part !== undefined)
      if (chosen.length === 0) return

      const box = new THREE.Box3()
      for (const part of chosen) {
        // A turned part covers more ground than its unturned size suggests, so
        // the box is built from the shadow it actually covers.
        const half = partShadow(part.size, part.rotation)
        const centre = new THREE.Vector3(part.position[0], part.position[1], part.position[2])
        box.expandByPoint(centre.clone().sub(new THREE.Vector3(half[0], half[1], half[2])))
        box.expandByPoint(centre.clone().add(new THREE.Vector3(half[0], half[1], half[2])))
      }
      const centre = box.getCenter(new THREE.Vector3())
      const radius = Math.max(box.getBoundingSphere(new THREE.Sphere()).radius, 1.5)

      // Back off until the box fits the narrower of the two fields of view, so
      // a tall group is not cropped on a phone-screen viewport.
      const vertical = THREE.MathUtils.degToRad(camera.fov)
      const horizontal = 2 * Math.atan(Math.tan(vertical / 2) * camera.aspect)
      const distance = (radius / Math.sin(Math.min(vertical, horizontal) / 2)) * 1.1

      const direction = camera.position.clone().sub(controls.target).normalize()
      controls.target.copy(centre)
      camera.position
        .copy(centre)
        .addScaledVector(
          direction,
          THREE.MathUtils.clamp(distance, controls.minDistance, controls.maxDistance),
        )
      controls.update()
    },
    setView(view) {
      const centre = controls.target.clone()
      const radius = camera.position.distanceTo(centre)
      const lift = radius * 0.12
      if (view === 'top') camera.position.set(centre.x, centre.y + radius, centre.z + 0.01)
      else if (view === 'front') camera.position.set(centre.x, centre.y + lift, centre.z + radius)
      else if (view === 'back') camera.position.set(centre.x, centre.y + lift, centre.z - radius)
      else if (view === 'right') camera.position.set(centre.x + radius, centre.y + lift, centre.z)
      else if (view === 'left') camera.position.set(centre.x - radius, centre.y + lift, centre.z)
      else camera.position.set(centre.x + radius * 0.62, centre.y + radius * 0.33, centre.z + radius * 0.62)
      controls.update()
      reportCameraAngle()
    },
    resetCamera() {
      controls.target.set(0, 0, 0)
      camera.position.set(START_CAMERA[0], START_CAMERA[1], START_CAMERA[2])
      controls.update()
      reportCameraAngle()
    },
    captureThumbnail() {
      try {
        renderer.render(scene, camera)
        const source = renderer.domElement
        const canvas = document.createElement('canvas')
        canvas.width = 320
        canvas.height = Math.max(1, Math.round((320 * source.height) / source.width))
        const context = canvas.getContext('2d')
        if (!context) return null
        context.drawImage(source, 0, 0, canvas.width, canvas.height)
        return canvas.toDataURL('image/jpeg', 0.6)
      } catch {
        return null
      }
    },
    setPlacing(next) {
      placing = next
      controls.enableRotate = !next
      if (!next) {
        resetPlacement()
        clearFillPreview()
      }
      dom.style.cursor = next ? 'crosshair' : moving ? 'move' : ''
    },
    setMoving(next) {
      moving = next
      dom.style.cursor = next ? 'move' : placing ? 'crosshair' : ''
    },
    setFillPreview(preview) {
      setFillPreview(preview)
    },
    dispose() {
      renderer.setAnimationLoop(null)
      observer.disconnect()
      dom.removeEventListener('pointerdown', onGizmoDown, true)
      dom.removeEventListener('pointermove', onGizmoMove, true)
      dom.removeEventListener('pointerup', onGizmoUp, true)
      dom.removeEventListener('pointercancel', onGizmoCancel, true)
      dom.removeEventListener('pointerdown', onPlaceDown, true)
      dom.removeEventListener('pointermove', onPlaceMove, true)
      dom.removeEventListener('pointerup', onPlaceUp, true)
      dom.removeEventListener('pointercancel', onPlaceCancel, true)
      dom.removeEventListener('pointerdown', onPointerDown)
      dom.removeEventListener('pointerup', onPointerUp)
      dom.removeEventListener('pointercancel', onPointerCancel)
      controls.dispose()
      environment.dispose()
      clearOutlines()
      clearFillPreview()
      previewBox.dispose()
      previewEdges.dispose()
      previewSkin.dispose()
      previewWire.dispose()
      gizmo.dispose()
      scene.traverse((object) => {
        const mesh = object as THREE.Mesh
        if (!mesh.isMesh) return
        mesh.geometry.dispose()
        disposeMaterial(mesh.material)
      })
      textures.forEach((texture) => texture.dispose())
      skyTexture.dispose()
      renderer.dispose()
      dom.remove()
    },
  }
}

type Ground = {
  plate: THREE.Mesh | null
  extras: THREE.Object3D[]
  textures: THREE.Texture[]
}

/** Builds the ground for a template: studded plate, smooth plate, or open floor. */
function buildGround(template: TemplateId, renderer: THREE.WebGLRenderer): Ground {
  if (template === 'empty') {
    const gridTexture = createSmoothTexture('#a9b4c1', renderer.capabilities.getMaxAnisotropy(), EMPTY_FLOOR)
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(EMPTY_FLOOR, EMPTY_FLOOR),
      new THREE.MeshStandardMaterial({ map: gridTexture, roughness: 1, metalness: 0 }),
    )
    floor.rotation.x = -Math.PI / 2
    floor.receiveShadow = true
    return { plate: floor, extras: [], textures: [gridTexture] }
  }

  const textures: THREE.Texture[] = []
  const side = new THREE.MeshStandardMaterial({ color: 0x8f949b, roughness: 0.95, metalness: 0 })
  const top = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0 })
  const anisotropy = renderer.capabilities.getMaxAnisotropy()

  if (template === 'baseplate') {
    const studs = createStudTextures(anisotropy)
    textures.push(studs.color, studs.height)
    top.map = studs.color
    top.bumpMap = studs.height
    top.bumpScale = 0.6
  } else {
    const flat = createSmoothTexture('#b2b6bc', anisotropy, PLATE_SIZE)
    textures.push(flat)
    top.map = flat
    top.bumpMap = null
  }

  const plate = new THREE.Mesh(
    new THREE.BoxGeometry(PLATE_SIZE, PLATE_HEIGHT, PLATE_SIZE),
    [side, side, top, side, side, side],
  )
  plate.position.y = -PLATE_HEIGHT / 2
  plate.receiveShadow = true

  return { plate, extras: [], textures }
}

/**
 * Paints one 4×4-stud tile of the Roblox baseplate — plastic grain, seams at
 * every stud, a stronger seam at the tile edge, and a stud with a lit top and
 * a soft contact shadow in every cell — plus a matching height map so the
 * studs catch the sun. Tiled 128 times across the plate this reads like the
 * real baseplate and costs one quad instead of a quarter of a million meshes.
 */
function createStudTextures(maxAnisotropy: number): {
  color: THREE.CanvasTexture
  height: THREE.CanvasTexture
} {
  const colorCanvas = paintTile((ctx) => {
    ctx.fillStyle = '#b9bcc2'
    ctx.fillRect(0, 0, TILE_PIXELS, TILE_PIXELS)

    // Plastic grain, so the plate is not a flat vector fill up close.
    for (let i = 0; i < 2600; i += 1) {
      const x = Math.random() * TILE_PIXELS
      const y = Math.random() * TILE_PIXELS
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.055)' : 'rgba(44,48,54,0.05)'
      ctx.fillRect(x, y, 2, 2)
    }

    // Grooves between studs: a dark line with a highlight on its right.
    for (let i = 0; i <= STUDS_PER_TILE; i += 1) {
      const at = i * PIXELS_PER_STUD
      const edge = i === 0 || i === STUDS_PER_TILE
      ctx.fillStyle = edge ? 'rgba(52,57,64,0.26)' : 'rgba(52,57,64,0.12)'
      ctx.fillRect(at - (edge ? 2 : 1), 0, edge ? 4 : 2, TILE_PIXELS)
      ctx.fillRect(0, at - (edge ? 2 : 1), TILE_PIXELS, edge ? 4 : 2)
      ctx.fillStyle = 'rgba(255,255,255,0.20)'
      ctx.fillRect(at + (edge ? 3 : 2), 0, 1.5, TILE_PIXELS)
      ctx.fillRect(0, at + (edge ? 3 : 2), TILE_PIXELS, 1.5)
    }

    // Roblox studs are a little over half a stud across.
    const radius = PIXELS_PER_STUD * 0.275

    for (let x = 0; x < STUDS_PER_TILE; x += 1) {
      for (let y = 0; y < STUDS_PER_TILE; y += 1) {
        const cx = x * PIXELS_PER_STUD + PIXELS_PER_STUD / 2
        const cy = y * PIXELS_PER_STUD + PIXELS_PER_STUD / 2

        // Contact shadow, thrown away from the light in the upper left.
        const shadow = ctx.createRadialGradient(
          cx + radius * 0.2,
          cy + radius * 0.24,
          radius * 0.72,
          cx + radius * 0.2,
          cy + radius * 0.24,
          radius * 1.3,
        )
        shadow.addColorStop(0, 'rgba(36,40,47,0.30)')
        shadow.addColorStop(1, 'rgba(36,40,47,0)')
        ctx.beginPath()
        ctx.arc(cx + radius * 0.2, cy + radius * 0.24, radius * 1.3, 0, Math.PI * 2)
        ctx.fillStyle = shadow
        ctx.fill()

        // The stud wall, visible as a rim around the lit top face.
        ctx.beginPath()
        ctx.arc(cx, cy, radius, 0, Math.PI * 2)
        ctx.fillStyle = '#9aa0a7'
        ctx.fill()

        // Top face, offset up and left so the wall shows on the shadow side.
        const faceX = cx - radius * 0.07
        const faceY = cy - radius * 0.1
        const faceR = radius * 0.88
        const face = ctx.createRadialGradient(
          faceX - faceR * 0.4,
          faceY - faceR * 0.45,
          faceR * 0.08,
          faceX,
          faceY,
          faceR,
        )
        face.addColorStop(0, '#e4e7ec')
        face.addColorStop(0.55, '#c8ccd2')
        face.addColorStop(1, '#aeb2b9')
        ctx.beginPath()
        ctx.arc(faceX, faceY, faceR, 0, Math.PI * 2)
        ctx.fillStyle = face
        ctx.fill()

        // A thin highlight along the top-left of the wall, and a shade on the
        // bottom-right, finishes the round plastic look.
        ctx.beginPath()
        ctx.arc(cx, cy, radius * 0.96, Math.PI * 1.08, Math.PI * 1.82)
        ctx.strokeStyle = 'rgba(255,255,255,0.42)'
        ctx.lineWidth = 2
        ctx.stroke()
        ctx.beginPath()
        ctx.arc(cx, cy, radius * 0.96, Math.PI * 0.1, Math.PI * 0.85)
        ctx.strokeStyle = 'rgba(44,49,56,0.24)'
        ctx.lineWidth = 2
        ctx.stroke()
      }
    }
  })

  const heightCanvas = paintTile((ctx) => {
    ctx.fillStyle = '#595959'
    ctx.fillRect(0, 0, TILE_PIXELS, TILE_PIXELS)
    ctx.fillStyle = 'rgba(0,0,0,0.35)'
    for (let i = 0; i <= STUDS_PER_TILE; i += 1) {
      const at = i * PIXELS_PER_STUD
      ctx.fillRect(at - 1, 0, 2, TILE_PIXELS)
      ctx.fillRect(0, at - 1, TILE_PIXELS, 2)
    }

    const radius = PIXELS_PER_STUD * 0.275
    ctx.filter = 'blur(1.4px)'
    for (let x = 0; x < STUDS_PER_TILE; x += 1) {
      for (let y = 0; y < STUDS_PER_TILE; y += 1) {
        const cx = x * PIXELS_PER_STUD + PIXELS_PER_STUD / 2
        const cy = y * PIXELS_PER_STUD + PIXELS_PER_STUD / 2
        ctx.beginPath()
        ctx.arc(cx, cy, radius, 0, Math.PI * 2)
        ctx.fillStyle = '#d4d4d4'
        ctx.fill()

        const top = ctx.createRadialGradient(cx, cy, radius * 0.1, cx, cy, radius * 0.86)
        top.addColorStop(0, '#f4f4f4')
        top.addColorStop(1, '#dcdcdc')
        ctx.beginPath()
        ctx.arc(cx, cy, radius * 0.86, 0, Math.PI * 2)
        ctx.fillStyle = top
        ctx.fill()
      }
    }
    ctx.filter = 'none'
  })

  const color = new THREE.CanvasTexture(colorCanvas)
  color.wrapS = THREE.RepeatWrapping
  color.wrapT = THREE.RepeatWrapping
  color.repeat.set(PLATE_SIZE / STUDS_PER_TILE, PLATE_SIZE / STUDS_PER_TILE)
  color.anisotropy = maxAnisotropy
  color.colorSpace = THREE.SRGBColorSpace

  const height = new THREE.CanvasTexture(heightCanvas)
  height.wrapS = THREE.RepeatWrapping
  height.wrapT = THREE.RepeatWrapping
  height.repeat.set(PLATE_SIZE / STUDS_PER_TILE, PLATE_SIZE / STUDS_PER_TILE)
  height.anisotropy = maxAnisotropy
  height.colorSpace = THREE.NoColorSpace

  return { color, height }
}

/** A smooth plastic plate with a readable 4-stud grid, used by flat and empty. */
function createSmoothTexture(
  baseColor: string,
  maxAnisotropy: number,
  size: number,
): THREE.CanvasTexture {
  const canvas = paintTile((ctx) => {
    ctx.fillStyle = baseColor
    ctx.fillRect(0, 0, TILE_PIXELS, TILE_PIXELS)

    for (let i = 0; i < 1800; i += 1) {
      const x = Math.random() * TILE_PIXELS
      const y = Math.random() * TILE_PIXELS
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(44,48,54,0.045)'
      ctx.fillRect(x, y, 2, 2)
    }

    // Stud lines: a groove with a light lip on the far side.
    ctx.fillStyle = 'rgba(44,50,58,0.24)'
    ctx.fillRect(0, 0, TILE_PIXELS, 7)
    ctx.fillRect(0, 0, 7, TILE_PIXELS)
    ctx.fillStyle = 'rgba(255,255,255,0.28)'
    ctx.fillRect(0, 7, TILE_PIXELS, 3)
    ctx.fillRect(7, 0, 3, TILE_PIXELS)

    // Half-stud hints, just enough to read the scale.
    ctx.fillStyle = 'rgba(50,56,64,0.09)'
    for (let i = 1; i < STUDS_PER_TILE; i += 1) {
      const at = i * PIXELS_PER_STUD
      ctx.fillRect(at, 0, 3, TILE_PIXELS)
      ctx.fillRect(0, at, TILE_PIXELS, 3)
    }
  })

  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(size / STUDS_PER_TILE, size / STUDS_PER_TILE)
  texture.anisotropy = maxAnisotropy
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

function paintTile(paint: (ctx: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = TILE_PIXELS
  canvas.height = TILE_PIXELS
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas is unavailable')
  paint(ctx)
  return canvas
}

/** A studio sky: deep blue overhead fading to haze at the horizon, with clouds. */
function createSkyTexture(look: SkyLook): THREE.CanvasTexture {
  const width = 2048
  const height = 1024
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas is unavailable')

  const horizonY = height * 0.53
  const sky = ctx.createLinearGradient(0, 0, 0, horizonY)
  sky.addColorStop(0, look.top)
  sky.addColorStop(0.3, look.mid)
  sky.addColorStop(0.55, look.low)
  sky.addColorStop(0.78, look.pale)
  sky.addColorStop(1, look.horizon)
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, width, horizonY + 1)

  ctx.fillStyle = look.horizon
  ctx.fillRect(0, horizonY, width, height - horizonY)

  // Cumulus, drawn three times across so it wraps cleanly around the dome.
  for (let offset = -1; offset <= 1; offset += 1) {
    for (let i = 0; i < 24; i += 1) {
      const cx = (i * 137.3 + ((i * 53.7) % 91)) % width
      // Two thirds of the clouds sit just above the horizon, where the
      // camera actually sees them, the rest break up the high blue.
      const band = i % 3 === 0 ? 0.14 : 0.4
      const cy = height * (band + ((i * 29.1) % 11) / 100)
      const rx = 58 + ((i * 41.7) % 130)
      const ry = rx * (0.3 + ((i * 17.3) % 12) / 100)
      const alpha = (0.55 + ((i * 13.1) % 35) / 100) * look.cloudAlpha
      drawCloud(ctx, cx + offset * width, cy, rx, ry, alpha)
    }
  }

  // Haze sitting on the horizon line.
  const hr = parseInt(look.horizon.slice(1, 3), 16) || 0
  const hg = parseInt(look.horizon.slice(3, 5), 16) || 0
  const hb = parseInt(look.horizon.slice(5, 7), 16) || 0
  const haze = ctx.createLinearGradient(0, horizonY - height * 0.1, 0, horizonY)
  haze.addColorStop(0, `rgba(${hr},${hg},${hb},0)`)
  haze.addColorStop(1, `rgba(${hr},${hg},${hb},0.55)`)
  ctx.fillStyle = haze
  ctx.fillRect(0, horizonY - height * 0.1, width, height * 0.1)

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

function drawCloud(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  alpha: number,
): void {
  for (let puff = 0; puff < 3; puff += 1) {
    const px = cx + (puff - 1) * rx * 0.44
    const py = cy - (puff === 1 ? ry * 0.2 : 0)
    const radius = puff === 1 ? rx : rx * 0.74
    const height = puff === 1 ? ry : ry * 0.82
    ctx.save()
    ctx.translate(px, py)
    ctx.scale(1, height / radius)
    const gradient = ctx.createRadialGradient(0, 0, radius * 0.12, 0, 0, radius)
    gradient.addColorStop(0, `rgba(255,255,255,${alpha})`)
    gradient.addColorStop(0.55, `rgba(255,255,255,${alpha * 0.55})`)
    gradient.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = gradient
    ctx.beginPath()
    ctx.arc(0, 0, radius, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }
}

// The shadow maths lives with the part model, so placement and framing share it.
export { partShadow } from '../parts'

const TEX_SIZE = 128

type TextureFor = (part: Part) => THREE.Texture | null

/** Small deterministic random numbers, so a texture never flickers between renders. */
function seeded(seed: number): () => number {
  let value = seed >>> 0
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0
    return value / 4294967296
  }
}

type Painter = (ctx: CanvasRenderingContext2D) => void

/** How each textured material is painted, in white and grey so the part colour tints it. */
const MATERIAL_PAINTERS: Partial<Record<PartMaterial, Painter>> = {
  Wood(ctx) {
    ctx.fillStyle = '#f1ede4'
    ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE)
    for (let i = 0; i < 26; i += 1) {
      const x = (i * 23) % TEX_SIZE
      ctx.strokeStyle = i % 3 === 0 ? 'rgba(96,78,52,0.35)' : 'rgba(255,255,255,0.35)'
      ctx.lineWidth = 1 + (i % 3)
      ctx.beginPath()
      ctx.moveTo(x, 0)
      for (let y = 0; y <= TEX_SIZE; y += 8) {
        ctx.lineTo(x + Math.sin((y + i * 13) * 0.08) * 4, y)
      }
      ctx.stroke()
    }
  },
  Metal(ctx) {
    ctx.fillStyle = '#f0f0f0'
    ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE)
    const rnd = seeded(43)
    for (let y = 0; y < TEX_SIZE; y += 2) {
      ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.5)' : 'rgba(80,80,80,0.18)'
      ctx.fillRect(0, y, TEX_SIZE, 1)
    }
  },
  Brick(ctx) {
    ctx.fillStyle = '#f5f5f5'
    ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE)
    const rowH = 32
    for (let row = 0; row < 4; row += 1) {
      const y = row * rowH
      const offset = row % 2 === 0 ? 0 : 32
      for (let col = 0; col < 2; col += 1) {
        const x = (offset + col * 64) % TEX_SIZE
        ctx.fillStyle = (row + col) % 2 === 0 ? '#ffffff' : '#e3e3e3'
        ctx.fillRect(x, y + 3, 62, rowH - 5)
        ctx.fillStyle = 'rgba(255,255,255,0.45)'
        ctx.fillRect(x, y + 3, 62, 3)
      }
      ctx.fillStyle = '#737373'
      ctx.fillRect(0, y, TEX_SIZE, 4)
      for (let x = offset; x < TEX_SIZE + offset; x += 64) {
        ctx.fillRect(x % TEX_SIZE, y, 4, rowH)
      }
    }
  },
  Concrete(ctx) {
    ctx.fillStyle = '#f0f0f0'
    ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE)
    const rnd = seeded(11)
    for (let i = 0; i < 1100; i += 1) {
      const x = rnd() * TEX_SIZE
      const y = rnd() * TEX_SIZE
      ctx.fillStyle = rnd() > 0.5 ? 'rgba(120,120,120,0.35)' : 'rgba(255,255,255,0.55)'
      const size = 1 + rnd() * 2.5
      ctx.fillRect(x, y, size, size)
    }
    for (let i = 0; i < 12; i += 1) {
      const x = rnd() * TEX_SIZE
      const y = rnd() * TEX_SIZE
      const radius = 18 + rnd() * 18
      const grad = ctx.createRadialGradient(x, y, 1, x, y, radius)
      grad.addColorStop(0, 'rgba(110,110,110,0.18)')
      grad.addColorStop(1, 'rgba(110,110,110,0)')
      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.arc(x, y, radius, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.strokeStyle = 'rgba(90,90,90,0.5)'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(10, 100)
    ctx.lineTo(40, 86)
    ctx.lineTo(62, 92)
    ctx.lineTo(90, 72)
    ctx.stroke()
  },
  Granite(ctx) {
    ctx.fillStyle = '#ececec'
    ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE)
    const rnd = seeded(19)
    const tones = ['rgba(70,70,70,0.55)', 'rgba(130,130,130,0.5)', 'rgba(255,255,255,0.7)']
    for (let i = 0; i < 1400; i += 1) {
      ctx.fillStyle = tones[i % tones.length]
      const size = 1 + rnd() * 3
      ctx.fillRect(rnd() * TEX_SIZE, rnd() * TEX_SIZE, size, size)
    }
  },
  Marble(ctx) {
    ctx.fillStyle = '#f7f7f7'
    ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE)
    const rnd = seeded(23)
    for (let vein = 0; vein < 5; vein += 1) {
      const y0 = rnd() * TEX_SIZE
      ctx.strokeStyle = vein % 2 === 0 ? 'rgba(110,110,110,0.55)' : 'rgba(160,160,160,0.45)'
      ctx.lineWidth = 1.5 + rnd() * 2
      ctx.beginPath()
      ctx.moveTo(-4, y0)
      for (let x = 0; x <= TEX_SIZE; x += 8) {
        ctx.lineTo(x, y0 + Math.sin((x + vein * 31) * 0.055) * 14 + Math.sin(x * 0.02 + vein) * 6)
      }
      ctx.stroke()
    }
    for (let i = 0; i < 10; i += 1) {
      const x = rnd() * TEX_SIZE
      const y = rnd() * TEX_SIZE
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.5)' : 'rgba(190,190,190,0.25)'
      ctx.beginPath()
      ctx.ellipse(x, y, 18 + rnd() * 12, 6 + rnd() * 6, rnd() * 3, 0, Math.PI * 2)
      ctx.fill()
    }
  },
  Slate(ctx) {
    ctx.fillStyle = '#efefef'
    ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE)
    const rnd = seeded(37)
    for (let y = 0; y < TEX_SIZE; y += 8) {
      ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.5)' : 'rgba(100,100,100,0.14)'
      ctx.fillRect(0, y, TEX_SIZE, 4 + rnd() * 3)
    }
    ctx.strokeStyle = 'rgba(70,70,70,0.35)'
    ctx.lineWidth = 1.2
    for (let i = 0; i < 8; i += 1) {
      const y = i * 17 + 5
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(TEX_SIZE, y + (i % 2 ? 6 : -4))
      ctx.stroke()
    }
  },
  Cobblestone(ctx) {
    ctx.fillStyle = '#7c7c7c'
    ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE)
    const rnd = seeded(53)
    const cols = 4
    const rows = 4
    const width = TEX_SIZE / cols
    const height = TEX_SIZE / rows
    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        const cx = col * width + width / 2
        const cy = row * height + height / 2
        for (const shift of [0, -TEX_SIZE]) {
          ctx.fillStyle = (row + col) % 2 === 0 ? '#e6e6e6' : '#d2d2d2'
          ctx.beginPath()
          ctx.ellipse(
            cx + shift,
            cy,
            width * 0.42 + rnd() * 2,
            height * 0.42 + rnd() * 2,
            row % 2 ? 0.15 : -0.1,
            0,
            Math.PI * 2,
          )
          ctx.fill()
          ctx.fillStyle = 'rgba(255,255,255,0.45)'
          ctx.beginPath()
          ctx.ellipse(cx + shift - 1, cy - 2, width * 0.24, height * 0.18, 0, 0, Math.PI * 2)
          ctx.fill()
        }
      }
    }
  },
  WoodPlanks(ctx) {
    ctx.fillStyle = '#f0ece3'
    ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE)
    const rnd = seeded(67)
    const plank = 32
    for (let row = 0; row < 4; row += 1) {
      const y = row * plank
      ctx.fillStyle = row % 2 === 0 ? 'rgba(255,255,255,0.35)' : 'rgba(180,170,150,0.22)'
      ctx.fillRect(0, y, TEX_SIZE, plank)
      ctx.fillStyle = '#6d6d6d'
      ctx.fillRect(0, y, TEX_SIZE, 4)
      for (let i = 0; i < 6; i += 1) {
        const gy = y + 8 + i * 4 + rnd() * 2
        ctx.strokeStyle = i % 2 === 0 ? 'rgba(105,88,62,0.3)' : 'rgba(255,255,255,0.4)'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(0, gy)
        for (let x = 0; x <= TEX_SIZE; x += 16) {
          ctx.lineTo(x, gy + Math.sin((x + row * 29 + i * 7) * 0.1) * 2)
        }
        ctx.stroke()
      }
      const knot = (row * 53 + 17) % TEX_SIZE
      ctx.strokeStyle = 'rgba(90,70,45,0.4)'
      ctx.beginPath()
      ctx.ellipse(knot, y + 18, 7, 4, 0, 0, Math.PI * 2)
      ctx.stroke()
    }
  },
  Grass(ctx) {
    ctx.fillStyle = '#e6efe0'
    ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE)
    const rnd = seeded(71)
    for (let i = 0; i < 900; i += 1) {
      const x = rnd() * TEX_SIZE
      const y = rnd() * TEX_SIZE
      const length = 4 + rnd() * 8
      ctx.strokeStyle = rnd() > 0.5 ? 'rgba(70,120,50,0.5)' : 'rgba(220,245,200,0.6)'
      ctx.lineWidth = 1 + rnd()
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x + (rnd() - 0.5) * 4, y - length)
      ctx.stroke()
    }
  },
  Sand(ctx) {
    ctx.fillStyle = '#f4f1e6'
    ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE)
    const rnd = seeded(83)
    for (let i = 0; i < 1400; i += 1) {
      ctx.fillStyle = rnd() > 0.5 ? 'rgba(160,140,95,0.28)' : 'rgba(255,255,255,0.55)'
      ctx.fillRect(rnd() * TEX_SIZE, rnd() * TEX_SIZE, 1 + rnd() * 1.8, 1 + rnd() * 1.8)
    }
    for (let i = 0; i < 5; i += 1) {
      const y = i * 27 + 10
      ctx.strokeStyle = 'rgba(160,140,95,0.22)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(0, y)
      for (let x = 0; x <= TEX_SIZE; x += 8) {
        ctx.lineTo(x, y + Math.sin(x * 0.07 + i) * 3)
      }
      ctx.stroke()
    }
  },
  Fabric(ctx) {
    ctx.fillStyle = '#f2f2f2'
    ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE)
    for (let i = 0; i < TEX_SIZE; i += 8) {
      ctx.fillStyle = 'rgba(70,70,70,0.22)'
      ctx.fillRect(i, 0, 3, TEX_SIZE)
      ctx.fillStyle = 'rgba(70,70,70,0.16)'
      ctx.fillRect(0, i, TEX_SIZE, 3)
      ctx.fillStyle = 'rgba(255,255,255,0.45)'
      ctx.fillRect(i + 4, 0, 2, TEX_SIZE)
      ctx.fillRect(0, i + 4, TEX_SIZE, 2)
    }
  },
  Ice(ctx) {
    ctx.fillStyle = '#e9f5fb'
    ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE)
    const rnd = seeded(97)
    for (let i = 0; i < 8; i += 1) {
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(255,255,255,0.85)' : 'rgba(120,160,185,0.5)'
      ctx.lineWidth = 1 + rnd() * 2
      ctx.beginPath()
      let x = rnd() * TEX_SIZE
      let y = 0
      ctx.moveTo(x, y)
      for (let step = 0; step < 4; step += 1) {
        x += (rnd() - 0.5) * 34
        y += 24 + rnd() * 14
        ctx.lineTo(x, y)
      }
      ctx.stroke()
    }
    for (let i = 0; i < 5; i += 1) {
      ctx.fillStyle = 'rgba(255,255,255,0.25)'
      ctx.beginPath()
      ctx.moveTo(rnd() * TEX_SIZE, rnd() * TEX_SIZE)
      ctx.lineTo(rnd() * TEX_SIZE, rnd() * TEX_SIZE)
      ctx.lineTo(rnd() * TEX_SIZE, rnd() * TEX_SIZE)
      ctx.closePath()
      ctx.fill()
    }
  },
  DiamondPlate(ctx) {
    ctx.fillStyle = '#e4e4e4'
    ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE)
    for (let y = 0; y < TEX_SIZE; y += 32) {
      for (let x = 0; x < TEX_SIZE; x += 32) {
        const cx = x + 16 + ((y / 32) % 2 ? 16 : 0)
        const cy = y + 16
        ctx.save()
        ctx.translate(cx % TEX_SIZE, cy)
        ctx.rotate(Math.PI / 4)
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(-8, -3, 16, 6)
        ctx.fillStyle = 'rgba(70,70,70,0.45)'
        ctx.fillRect(-8, 1, 16, 3)
        ctx.restore()
      }
    }
  },
}

/** The blocky play-test character, built from boxes like a classic avatar. */
function createAvatar(): {
  group: THREE.Group
  armL: THREE.Group
  armR: THREE.Group
  legL: THREE.Group
  legR: THREE.Group
} {
  const group = new THREE.Group()
  const skin = new THREE.MeshStandardMaterial({ color: '#f5cd30', roughness: 0.62, metalness: 0 })
  const shirt = new THREE.MeshStandardMaterial({ color: '#0d69ac', roughness: 0.7, metalness: 0 })
  const pants = new THREE.MeshStandardMaterial({ color: '#4b974b', roughness: 0.75, metalness: 0 })
  const add = (
    parent: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
  ) => {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(x, y, z)
    mesh.castShadow = true
    mesh.receiveShadow = true
    parent.add(mesh)
  }
  add(group, new THREE.BoxGeometry(2, 2, 1), shirt, 0, 3, 0)
  add(group, new THREE.BoxGeometry(1.35, 1.35, 1.35), skin, 0, 4.7, 0)
  const limb = (x: number, y: number, width: number, material: THREE.Material) => {
    const pivot = new THREE.Group()
    pivot.position.set(x, y, 0)
    add(pivot, new THREE.BoxGeometry(width, 2, 1), material, 0, -1, 0)
    group.add(pivot)
    return pivot
  }
  const armL = limb(-1.45, 4, 0.9, skin)
  const armR = limb(1.45, 4, 0.9, skin)
  const legL = limb(-0.55, 2, 1, pants)
  const legR = limb(0.55, 2, 1, pants)
  return { group, armL, armR, legL, legR }
}

function createPartMesh(part: Part, textureFor: TextureFor): THREE.Mesh {
  const mesh = new THREE.Mesh(partGeometry(part), createPartMaterial(part, textureFor))
  mesh.position.set(part.position[0], part.position[1], part.position[2])
  mesh.rotation.set(
    THREE.MathUtils.degToRad(part.rotation[0]),
    THREE.MathUtils.degToRad(part.rotation[1]),
    THREE.MathUtils.degToRad(part.rotation[2]),
  )
  mesh.castShadow = true
  mesh.receiveShadow = true
  mesh.userData.partId = part.id
  mesh.userData.size = [part.size[0], part.size[1], part.size[2]]
  mesh.userData.signature = partSignature(part)
  mesh.userData.material = part.material
  syncSpawnDecal(mesh, part)
  return mesh
}

let cachedSpawnDecal: THREE.CanvasTexture | null = null

/** The white sunburst Roblox prints on a SpawnLocation, drawn once for every pad. */
function spawnDecalTexture(): THREE.CanvasTexture {
  if (cachedSpawnDecal) return cachedSpawnDecal
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('no 2d context for the spawn decal')
  ctx.translate(128, 128)
  ctx.fillStyle = 'rgba(255,255,255,0.94)'
  for (let i = 0; i < 8; i += 1) {
    ctx.save()
    ctx.rotate((i * Math.PI) / 4)
    ctx.beginPath()
    ctx.moveTo(46, -13)
    ctx.lineTo(104, -21)
    ctx.lineTo(104, 21)
    ctx.lineTo(46, 13)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  }
  ctx.beginPath()
  ctx.arc(0, 0, 36, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalCompositeOperation = 'destination-out'
  ctx.beginPath()
  ctx.arc(0, 0, 17, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalCompositeOperation = 'source-over'
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  cachedSpawnDecal = texture
  return texture
}

/** Keeps the SpawnLocation decal on top of the pad, and removes it for every other shape. */
function syncSpawnDecal(mesh: THREE.Mesh, part: Part): void {
  const existing = mesh.getObjectByName('spawn-decal') as THREE.Mesh | undefined
  if (part.shape !== 'spawnLocation') {
    if (!existing) return
    existing.removeFromParent()
    existing.geometry.dispose()
    ;(existing.material as THREE.Material).dispose()
    return
  }
  let decal = existing
  if (!decal) {
    decal = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        map: spawnDecalTexture(),
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        toneMapped: false,
      }),
    )
    decal.name = 'spawn-decal'
    decal.renderOrder = 2
    mesh.add(decal)
  }
  decal.position.set(0, part.size[1] / 2 + 0.03, 0)
  decal.rotation.set(-Math.PI / 2, 0, 0)
  decal.scale.set(part.size[0] * 0.64, part.size[2] * 0.64, 1)
  ;(decal.material as THREE.MeshBasicMaterial).opacity = 1 - (part.transparency ?? 0)
}

function createPartMaterial(part: Part, textureFor: TextureFor): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial()
  applyMaterial(material, part, textureFor)
  return material
}

/** Roblox materials are a handful of surface looks; so are ours. */
function applyMaterial(material: THREE.MeshStandardMaterial, part: Part, textureFor: TextureFor): void {
  const spec = getMaterial(part.material)
  material.color.set(part.color)
  material.roughness = spec.roughness
  material.metalness = spec.metalness
  const opacity = spec.opacity * (1 - (part.transparency ?? 0))
  material.transparent = opacity < 1
  material.opacity = opacity
  material.emissive.set(spec.glow > 0 ? part.color : '#000000')
  material.emissiveIntensity = spec.glow
  const key = `${part.material}:${part.size[0]}x${part.size[1]}x${part.size[2]}`
  if (material.userData.textureKey !== key) {
    if (material.map) {
      material.map.dispose()
      material.map = null
    }
    material.map = textureFor(part)
    material.userData.textureKey = key
  }
  material.needsUpdate = true
}

/** Changes whenever the mesh has to be rebuilt: the shape or the size. */
function partSignature(part: Part): string {
  return `${part.shape}:${part.size[0]}x${part.size[1]}x${part.size[2]}`
}

function partGeometry(part: Part): THREE.BufferGeometry {
  const [sx, sy, sz] = part.size
  switch (part.shape) {
    case 'block':
    case 'spawnLocation':
      return new THREE.BoxGeometry(sx, sy, sz)
    case 'sphere':
      return new THREE.SphereGeometry(Math.min(sx, sy, sz) / 2, 32, 24)
    case 'cylinder':
      return new THREE.CylinderGeometry(sx / 2, sx / 2, sy, 32)
    case 'wedge':
      return wedgeGeometry(sx, sy, sz)
    case 'cornerWedge':
      return cornerWedgeGeometry(sx, sy, sz)
  }
}

/**
 * A Roblox CornerWedgePart: the apex sits over one corner, so two sides are
 * vertical and two slope away to the bottom edges.
 */
function cornerWedgeGeometry(sx: number, sy: number, sz: number): THREE.BufferGeometry {
  const hx = sx / 2
  const hy = sy / 2
  const hz = sz / 2

  const a: Vec3 = [-hx, -hy, -hz]
  const b: Vec3 = [hx, -hy, -hz]
  const c: Vec3 = [hx, -hy, hz]
  const d: Vec3 = [-hx, -hy, hz]
  const p: Vec3 = [-hx, hy, -hz]

  const triangles: Vec3[] = [
    a, p, b, // vertical wall at -z
    p, c, b, // slope down to the right
    p, d, c, // slope down to the front
    p, a, d, // vertical wall at -x
    a, b, c, a, c, d, // bottom, wound to face down
  ]

  const positions = new Float32Array(triangles.length * 3)
  triangles.forEach((vertex, index) => {
    positions[index * 3] = vertex[0]
    positions[index * 3 + 1] = vertex[1]
    positions[index * 3 + 2] = vertex[2]
  })

  const uvs = new Float32Array(triangles.length * 2)
  triangles.forEach((vertex, index) => {
    uvs[index * 2] = (vertex[0] + hx) / sx
    uvs[index * 2 + 1] = (vertex[1] + hy) / sy
  })

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geometry.computeVertexNormals()
  return geometry
}

/** A Roblox WedgePart: vertical back, flat bottom, one slope down to the front. */
function wedgeGeometry(sx: number, sy: number, sz: number): THREE.BufferGeometry {
  const hx = sx / 2
  const hy = sy / 2
  const hz = sz / 2

  const a: Vec3 = [-hx, -hy, hz]
  const b: Vec3 = [hx, -hy, hz]
  const c: Vec3 = [-hx, -hy, -hz]
  const d: Vec3 = [hx, -hy, -hz]
  const e: Vec3 = [-hx, hy, -hz]
  const f: Vec3 = [hx, hy, -hz]

  const triangles: Vec3[] = [
    e, f, d, e, d, c, // back wall
    a, d, b, a, c, d, // bottom, wound to face down
    e, a, b, e, b, f, // slope
    c, a, e, // left
    d, f, b, // right
  ]

  const positions = new Float32Array(triangles.length * 3)
  triangles.forEach((vertex, index) => {
    positions[index * 3] = vertex[0]
    positions[index * 3 + 1] = vertex[1]
    positions[index * 3 + 2] = vertex[2]
  })

  const uvs = new Float32Array(triangles.length * 2)
  triangles.forEach((vertex, index) => {
    uvs[index * 2] = (vertex[0] + hx) / sx
    uvs[index * 2 + 1] = (vertex[1] + hy) / sy
  })

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geometry.computeVertexNormals()
  return geometry
}

function disposeMesh(mesh: THREE.Mesh): void {
  const decal = mesh.getObjectByName('spawn-decal') as THREE.Mesh | undefined
  if (decal) {
    decal.removeFromParent()
    decal.geometry.dispose()
    ;(decal.material as THREE.Material).dispose()
  }
  mesh.geometry.dispose()
  disposeMaterial(mesh.material)
}

function disposeMaterial(material: THREE.Material | THREE.Material[]): void {
  if (Array.isArray(material)) {
    material.forEach((entry) => disposeMaterial(entry))
    return
  }
  const standard = material as THREE.MeshStandardMaterial
  if (standard.map) standard.map.dispose()
  material.dispose()
}
