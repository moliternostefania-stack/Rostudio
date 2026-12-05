import * as THREE from 'three'
import type { Tool, Vec3 } from '../types'

export type GizmoAxis = 0 | 1 | 2
export type GizmoHit = { kind: 'move' | 'scale' | 'rotate'; axis: GizmoAxis }
/** One drag update: studs for move/scale, degrees for rotate. */
export type GizmoChange = GizmoHit & { delta: number }

export type Gizmo = {
  update: (box: { position: Vec3; size: Vec3 } | null, tool: Tool) => void
  /** Keeps the handles a constant size on screen as the camera moves. */
  setCamera: (camera: THREE.PerspectiveCamera, viewportHeight: number) => void
  hitTest: (raycaster: THREE.Raycaster) => GizmoHit | null
  dispose: () => void
}

/** X, Y and Z keep the same red/green/blue language as every 3D editor. */
const AXIS_COLORS = [0xe2554b, 0x52c07a, 0x3f93e8]
const HANDLE_OPACITY = 0.95
/** Invisible spheres at the handle tips so a finger has something to grab. */
const GRAB_RADIUS = 7.5
/** Length of an arrow from the part's face to its tip, in studs. */
const ARROW_LENGTH = 7
const TIP_LENGTH = 4
const SCALE_CUBE = 3.4
/** An arrow is this many pixels long however far the camera is. */
export const HANDLE_PIXELS = 88
/** The rotate ring stays between these radii on screen, so it can always be hit. */
export const RING_MIN_PIXELS = 74
export const RING_MAX_PIXELS = 180
/** Arrow length in its own units, before the screen scale is applied. */
export const GIZMO_UNITS = ARROW_LENGTH + TIP_LENGTH
/** Where each handle's grab area sits along its axis, in gizmo units. */
export const GIZMO_TIPS = { move: ARROW_LENGTH + TIP_LENGTH / 2, scale: ARROW_LENGTH } as const

export function createGizmo(scene: THREE.Scene): Gizmo {
  const root = new THREE.Group()
  root.visible = false
  scene.add(root)

  const geometries: THREE.BufferGeometry[] = []
  const materials: THREE.Material[] = []
  const handles: { object: THREE.Object3D; group: THREE.Group; hit: GizmoHit }[] = []

  const makeMaterial = (color: number, opacity = HANDLE_OPACITY) => {
    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthTest: false,
    })
    materials.push(material)
    return material
  }
  const invisible = new THREE.MeshBasicMaterial({ visible: false })
  materials.push(invisible)

  /** Adds a mesh to a group and registers it as something that can be grabbed. */
  const handle = (group: THREE.Group, mesh: THREE.Mesh, hit: GizmoHit) => {
    group.add(mesh)
    handles.push({ object: mesh, group, hit })
  }

  const arrowGroups: THREE.Group[] = []
  const scaleGroups: THREE.Group[] = []

  for (let axis = 0; axis < 3; axis += 1) {
    const color = AXIS_COLORS[axis]
    const moved = makeMaterial(color)
    const scaled = makeMaterial(color)

    // Move: a shaft with a cone tip, pointing outwards from the part.
    const moveGroup = new THREE.Group()
    moveGroup.rotation.set(
      axis === 2 ? Math.PI / 2 : 0,
      0,
      axis === 0 ? -Math.PI / 2 : 0,
    )
    const shaft = new THREE.CylinderGeometry(0.9, 0.9, ARROW_LENGTH, 10)
    shaft.translate(0, ARROW_LENGTH / 2, 0)
    const tip = new THREE.ConeGeometry(2.2, TIP_LENGTH, 14)
    tip.translate(0, ARROW_LENGTH + TIP_LENGTH / 2, 0)
    geometries.push(shaft, tip)
    const hit: GizmoHit = { kind: 'move', axis: axis as GizmoAxis }
    handle(moveGroup, new THREE.Mesh(shaft, moved), hit)
    handle(moveGroup, new THREE.Mesh(tip, moved), hit)
    const grab = new THREE.SphereGeometry(GRAB_RADIUS, 8, 6)
    grab.translate(0, ARROW_LENGTH + TIP_LENGTH / 2, 0)
    geometries.push(grab)
    handle(moveGroup, new THREE.Mesh(grab, invisible), hit)
    root.add(moveGroup)
    arrowGroups.push(moveGroup)

    // Scale: the same arrows, ending in a cube, so the two tools read apart.
    const scaleGroup = new THREE.Group()
    scaleGroup.rotation.copy(moveGroup.rotation)
    const stem = new THREE.CylinderGeometry(0.8, 0.8, ARROW_LENGTH - 2, 8)
    stem.translate(0, (ARROW_LENGTH - 2) / 2, 0)
    const cube = new THREE.BoxGeometry(SCALE_CUBE, SCALE_CUBE, SCALE_CUBE)
    cube.translate(0, ARROW_LENGTH, 0)
    geometries.push(stem, cube)
    const scaleHit: GizmoHit = { kind: 'scale', axis: axis as GizmoAxis }
    handle(scaleGroup, new THREE.Mesh(stem, scaled), scaleHit)
    handle(scaleGroup, new THREE.Mesh(cube, scaled), scaleHit)
    const cubeGrab = new THREE.SphereGeometry(GRAB_RADIUS, 8, 6)
    cubeGrab.translate(0, ARROW_LENGTH, 0)
    geometries.push(cubeGrab)
    handle(scaleGroup, new THREE.Mesh(cubeGrab, invisible), scaleHit)
    root.add(scaleGroup)
    scaleGroups.push(scaleGroup)
  }

  // Rotate: a flat ring around the part, dragged to turn it.
  const rotateGroup = new THREE.Group()
  const ringGeometry = new THREE.RingGeometry(0.92, 1.08, 72)
  ringGeometry.rotateX(-Math.PI / 2)
  geometries.push(ringGeometry)
  const ring = new THREE.Mesh(ringGeometry, makeMaterial(0xffc95c, 0.9))
  ring.renderOrder = 31
  const rotateHit: GizmoHit = { kind: 'rotate', axis: 1 }
  handle(rotateGroup, ring, rotateHit)
  root.add(rotateGroup)

  // Studs per screen pixel at the current camera distance, refreshed per frame.
  let worldPerPixel = 0.123
  let half: Vec3 = [2, 2, 2]

  /**
   * Handles are sized in pixels, not studs: the same arrow has to stay
   * grabbable on a part that fills the screen and on one 300 studs away. The
   * group positions below stay in studs, so only the geometry is scaled.
   */
  const applyScreenScale = () => {
    const scale = (HANDLE_PIXELS * worldPerPixel) / GIZMO_UNITS
    arrowGroups.forEach((group) => group.scale.setScalar(scale))
    scaleGroups.forEach((group) => group.scale.setScalar(scale))
    // The ring hugs the part, but never shrinks out of reach or grows past the
    // edge of the screen, which is what a part-sized ring does up close.
    const wanted = (Math.max(half[0], half[2]) + 8) / worldPerPixel
    const ringPixels = Math.min(Math.max(wanted, RING_MIN_PIXELS), RING_MAX_PIXELS)
    rotateGroup.scale.setScalar(ringPixels * worldPerPixel)
  }

  const setCamera = (camera: THREE.PerspectiveCamera, viewportHeight: number) => {
    if (!root.visible) return
    const distance = camera.position.distanceTo(root.position)
    const visibleHeight = 2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
    worldPerPixel = visibleHeight / Math.max(viewportHeight, 1)
    applyScreenScale()
  }

  const update = (box: { position: Vec3; size: Vec3 } | null, tool: Tool) => {
    const showing = box !== null && (tool === 'move' || tool === 'scale' || tool === 'rotate')
    root.visible = showing
    if (!box || !showing) return

    root.position.set(box.position[0], box.position[1], box.position[2])
    half = [box.size[0] / 2, box.size[1] / 2, box.size[2] / 2]

    arrowGroups.forEach((group, axis) => {
      group.visible = tool === 'move'
      group.position.set(
        axis === 0 ? half[0] + 1 : 0,
        axis === 1 ? half[1] + 1 : 0,
        axis === 2 ? half[2] + 1 : 0,
      )
    })
    scaleGroups.forEach((group, axis) => {
      group.visible = tool === 'scale'
      group.position.set(
        axis === 0 ? half[0] + 1 : 0,
        axis === 1 ? half[1] + 1 : 0,
        axis === 2 ? half[2] + 1 : 0,
      )
    })
    rotateGroup.visible = tool === 'rotate'
    applyScreenScale()
  }

  const hitTest = (raycaster: THREE.Raycaster): GizmoHit | null => {
    if (!root.visible) return null
    const live = handles.filter((entry) => entry.group.visible)
    const hit = raycaster.intersectObjects(
      live.map((entry) => entry.object),
      false,
    )[0]
    if (!hit) return null
    return live.find((entry) => entry.object === hit.object)?.hit ?? null
  }

  const dispose = () => {
    root.removeFromParent()
    geometries.forEach((geometry) => geometry.dispose())
    materials.forEach((material) => material.dispose())
  }

  return { update, setCamera, hitTest, dispose }
}
