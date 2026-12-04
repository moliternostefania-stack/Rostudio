import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { TemplateId } from '../types'

export type ViewportHandle = { dispose: () => void }

/** Roblox's classic baseplate: 512 × 16 × 512 studs. */
const PLATE_SIZE = 512
const PLATE_HEIGHT = 16
/** Roblox lays studs out one per stud, and draws them in 4×4 grid tiles. */
const STUDS_PER_TILE = 4
const PIXELS_PER_STUD = 128
const BACKGROUND = 0x1b1d21

export function createViewport(container: HTMLElement, template: TemplateId): ViewportHandle {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(BACKGROUND)
  scene.fog = new THREE.Fog(BACKGROUND, 260, 950)

  const camera = new THREE.PerspectiveCamera(58, 1, 0.5, 4000)
  camera.position.set(42, 34, 42)

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  container.appendChild(renderer.domElement)

  scene.add(new THREE.HemisphereLight(0xdfe9f5, 0x33373d, 0.85))
  const sun = new THREE.DirectionalLight(0xffffff, 1.15)
  sun.position.set(70, 140, 55)
  scene.add(sun)

  const textures: THREE.Texture[] = []
  scene.add(buildPlace(template, renderer, textures))

  const controls = new OrbitControls(camera, renderer.domElement)
  controls.target.set(0, 0, 0)
  controls.enableDamping = true
  controls.dampingFactor = 0.09
  controls.minDistance = 6
  controls.maxDistance = PLATE_SIZE * 1.1
  controls.minPolarAngle = 0.12
  controls.maxPolarAngle = Math.PI / 2 - 0.04
  controls.screenSpacePanning = false
  controls.update()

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

  renderer.setAnimationLoop(() => {
    controls.update()
    renderer.render(scene, camera)
  })

  return {
    dispose() {
      renderer.setAnimationLoop(null)
      observer.disconnect()
      controls.dispose()
      scene.traverse((object) => {
        const mesh = object as THREE.Mesh
        if (!mesh.isMesh) return
        mesh.geometry.dispose()
        const material = mesh.material
        if (Array.isArray(material)) material.forEach((entry) => entry.dispose())
        else material.dispose()
      })
      textures.forEach((texture) => texture.dispose())
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}

function buildPlace(
  template: TemplateId,
  renderer: THREE.WebGLRenderer,
  textures: THREE.Texture[],
): THREE.Group {
  const group = new THREE.Group()

  const side = new THREE.MeshStandardMaterial({ color: 0x7c8087, roughness: 0.96, metalness: 0 })
  const top = new THREE.MeshStandardMaterial({ roughness: 0.93, metalness: 0 })

  if (template === 'baseplate') {
    const texture = createStudTexture(renderer.capabilities.getMaxAnisotropy())
    textures.push(texture)
    top.map = texture
  } else {
    top.color.set(0x75787d)
  }

  const surface = new THREE.Mesh(
    new THREE.BoxGeometry(PLATE_SIZE, PLATE_HEIGHT, PLATE_SIZE),
    [side, side, top, side, side, side],
  )
  surface.position.y = -PLATE_HEIGHT / 2
  group.add(surface)

  return group
}

/**
 * Paints one 4×4-stud tile of Roblox's studded baseplate: grey plastic, faint
 * one-stud seams, a stronger seam every four studs, and a raised-looking stud
 * centred in every cell. Tiled across the plate it reads exactly like the
 * baseplate you get in Studio, and costs one quad instead of a quarter of a
 * million stud meshes.
 */
function createStudTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const tileSize = STUDS_PER_TILE * PIXELS_PER_STUD
  const canvas = document.createElement('canvas')
  canvas.width = tileSize
  canvas.height = tileSize
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas is unavailable')

  ctx.fillStyle = '#a8abb1'
  ctx.fillRect(0, 0, tileSize, tileSize)

  // Seams between studs, plus a darker line every four studs.
  for (let i = 0; i <= STUDS_PER_TILE; i += 1) {
    const at = i * PIXELS_PER_STUD
    const major = i === 0 || i === STUDS_PER_TILE
    ctx.strokeStyle = major ? 'rgba(32,36,42,0.22)' : 'rgba(32,36,42,0.10)'
    ctx.lineWidth = major ? 4 : 2
    ctx.beginPath()
    ctx.moveTo(at + 1, 0)
    ctx.lineTo(at + 1, tileSize)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(0, at + 1)
    ctx.lineTo(tileSize, at + 1)
    ctx.stroke()
  }

  // Roblox's studs are a little over a third of a stud across.
  const radius = PIXELS_PER_STUD * 0.215

  for (let x = 0; x < STUDS_PER_TILE; x += 1) {
    for (let y = 0; y < STUDS_PER_TILE; y += 1) {
      const cx = x * PIXELS_PER_STUD + PIXELS_PER_STUD / 2
      const cy = y * PIXELS_PER_STUD + PIXELS_PER_STUD / 2

      // Contact shadow, offset away from the light.
      ctx.beginPath()
      ctx.arc(cx + radius * 0.16, cy + radius * 0.2, radius * 1.2, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(26,29,34,0.24)'
      ctx.fill()

      // The stud body, lit from the upper left.
      const body = ctx.createRadialGradient(
        cx - radius * 0.38,
        cy - radius * 0.42,
        radius * 0.08,
        cx,
        cy,
        radius,
      )
      body.addColorStop(0, '#d3d6db')
      body.addColorStop(0.55, '#b8bbc0')
      body.addColorStop(1, '#969aa0')
      ctx.beginPath()
      ctx.arc(cx, cy, radius, 0, Math.PI * 2)
      ctx.fillStyle = body
      ctx.fill()
    }
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(PLATE_SIZE / STUDS_PER_TILE, PLATE_SIZE / STUDS_PER_TILE)
  texture.anisotropy = maxAnisotropy
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}
