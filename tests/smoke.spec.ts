import { expect, test, type Page } from '@playwright/test'
import {
  GIZMO_TIPS,
  GIZMO_UNITS,
  HANDLE_PIXELS,
  RING_MAX_PIXELS,
  RING_MIN_PIXELS,
} from '../src/viewport/gizmo'
import { START_CAMERA, VIEWPORT_FOV, partShadow } from '../src/viewport/createViewport'
import { placeToRbxlx } from '../src/export/rbxlx'
import type { PartMaterial, Project } from '../src/types'

type Vec3Tuple = [number, number, number]

type StoredPart = {
  id: string
  name: string
  /** The parent part this one sits under in the Explorer, when it is grouped. */
  parentId?: string
  shape: string
  position: Vec3Tuple
  size: Vec3Tuple
  rotation: Vec3Tuple
  color: string
  material: string
  transparency?: number
  canCollide?: boolean
}

type StoredScript = {
  id: string
  name: string
  kind: string
  parentId?: string
  source?: string
}

const undo = (page: Page) => page.getByRole('button', { name: 'Undo' })
const redo = (page: Page) => page.getByRole('button', { name: 'Redo' })
const drawer = (page: Page) => page.locator('aside.drawer')

/** The place as the app saved it, which is what a reload would restore. */
async function savedParts(page: Page): Promise<StoredPart[]> {
  return page.evaluate(() => {
    const raw = localStorage.getItem('rostudio.projects.v1')
    const projects = raw ? (JSON.parse(raw) as { parts: StoredPart[] }[]) : []
    return projects[0]?.parts ?? []
  })
}

/** The Lighting settings the place saved, if any. */
async function savedLighting(page: Page) {
  return page.evaluate(() => {
    const raw = localStorage.getItem('rostudio.projects.v1')
    const projects = raw
      ? (JSON.parse(raw) as { lighting?: { clockTime: number; brightness: number; fogEnd: number } }[])
      : []
    return projects[0]?.lighting ?? null
  })
}

/** The scripts the place saved beside its parts. */
async function savedScripts(page: Page): Promise<StoredScript[]> {
  return page.evaluate(() => {
    const raw = localStorage.getItem('rostudio.projects.v1')
    const projects = raw ? (JSON.parse(raw) as { scripts?: StoredScript[] }[]) : []
    return projects[0]?.scripts ?? []
  })
}

/** One script the place saved, found by its name. */
async function savedScript(page: Page, name: string): Promise<StoredScript | undefined> {
  return (await savedScripts(page)).find((script) => script.name === name)
}

/** Opens the drawer, or switches it when it is already open. */
async function openPanel(page: Page, name: 'Explorer' | 'Properties') {
  if (await drawer(page).isVisible()) {
    await drawer(page).getByRole('button', { name }).click()
    return
  }
  await page.getByRole('button', { name }).first().click()
  await expect(drawer(page)).toBeVisible()
}

/** The scrim sits under the drawer, so clicks on it are intercepted. */
async function closePanel(page: Page) {
  await drawer(page).getByRole('button', { name: 'Close panel' }).click()
  await expect(drawer(page)).toBeHidden()
}

/** Selects a part by name and types an exact width into Properties. */
async function setWidth(page: Page, name: string, studs: number) {
  await openPanel(page, 'Explorer')
  // Anchored, so the row's actions button ("Actions for Block 1") is not also matched.
  await drawer(page).getByRole('button', { name: new RegExp(`^${name}`) }).click()
  await openPanel(page, 'Properties')
  await page.locator('.prop-input').nth(3).fill(String(studs))
  await expect
    .poll(async () => (await savedParts(page)).find((part) => part.name === name)?.size[0])
    .toBe(studs)
  await closePanel(page)
}

/** Selects Block 1 by tapping it, falling back to the Explorer row. */
async function selectBlockOne(page: Page) {
  await page.getByRole('button', { name: 'Select' }).click()
  await page.mouse.click(240, 425)
  await openPanel(page, 'Properties')
  if (!(await page.locator('.prop-name').isVisible({ timeout: 2_000 }))) {
    await openPanel(page, 'Explorer')
    await drawer(page).getByRole('button', { name: /^Block 1/ }).click()
    await openPanel(page, 'Properties')
  }
  await expect(page.locator('.prop-name')).toHaveText('Block 1')
  await closePanel(page)
}

// ---------- drag handles ----------

/**
 * The viewport opens on a fixed camera and the handles are laid out from the
 * part, so a test can aim at them by projecting world points through it.
 */
const CAMERA: Vec3Tuple = [START_CAMERA[0], START_CAMERA[1], START_CAMERA[2]]
const FOV = VIEWPORT_FOV

const sub = (a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: Vec3Tuple, b: Vec3Tuple) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
const normalize = (a: Vec3Tuple): Vec3Tuple => {
  const length = Math.hypot(a[0], a[1], a[2])
  return [a[0] / length, a[1] / length, a[2] / length]
}

async function canvasBox(page: Page) {
  return page.evaluate(() => {
    const canvas = document.querySelector('.viewport canvas')
    if (!canvas) throw new Error('the viewport canvas is missing')
    const rect = canvas.getBoundingClientRect()
    return { x: rect.x, y: rect.y, w: rect.width, h: rect.height }
  })
}

/** World point to page coordinates, for the camera the viewport opens with. */
function project(world: Vec3Tuple, box: { x: number; y: number; w: number; h: number }) {
  const forward = normalize(sub([0, 0, 0], CAMERA))
  const right = normalize(cross(forward, [0, 1, 0]))
  const up = cross(right, forward)
  const rel = sub(world, CAMERA)
  const depth = dot(rel, forward)
  const tan = Math.tan((FOV * Math.PI) / 360)
  const aspect = box.w / box.h
  return {
    x: box.x + (dot(rel, right) / (depth * tan * aspect) * 0.5 + 0.5) * box.w,
    y: box.y + (0.5 - (dot(rel, up) / (depth * tan)) * 0.5) * box.h,
  }
}

/** Where the ray through a page point meets the ground, as the app sees it. */
function groundUnder(
  point: { x: number; y: number },
  box: { x: number; y: number; w: number; h: number },
) {
  const forward = normalize(sub([0, 0, 0], CAMERA))
  const right = normalize(cross(forward, [0, 1, 0]))
  const up = cross(right, forward)
  const tan = Math.tan((FOV * Math.PI) / 360)
  const aspect = box.w / box.h
  const nx = ((point.x - box.x) / box.w - 0.5) * 2
  const ny = (0.5 - (point.y - box.y) / box.h) * 2
  const direction = normalize([
    forward[0] + right[0] * nx * tan * aspect + up[0] * ny * tan,
    forward[1] + right[1] * nx * tan * aspect + up[1] * ny * tan,
    forward[2] + right[2] * nx * tan * aspect + up[2] * ny * tan,
  ])
  const travel = -CAMERA[1] / direction[1]
  return { x: CAMERA[0] + direction[0] * travel, z: CAMERA[2] + direction[2] * travel }
}

/** The centre of the 4-stud cell the app snaps a coordinate to. */
const snapCell = (value: number) => Math.floor(value / 4) * 4 + 2

/** Studs per screen pixel where the part sits, which sets the handle size. */
function worldPerPixel(centre: Vec3Tuple, box: { h: number }) {
  const distance = Math.hypot(centre[0] - CAMERA[0], centre[1] - CAMERA[1], centre[2] - CAMERA[2])
  return (2 * distance * Math.tan((FOV * Math.PI) / 360)) / box.h
}

/** A point on an arrow: `extra` studs beyond its grab centre. */
function axisPoint(
  centre: Vec3Tuple,
  half: Vec3Tuple,
  axis: 0 | 1 | 2,
  kind: 'move' | 'scale',
  extra: number,
  box: { x: number; y: number; w: number; h: number },
) {
  const scale = (HANDLE_PIXELS * worldPerPixel(centre, box)) / GIZMO_UNITS
  const along = half[axis] + 1 + GIZMO_TIPS[kind] * scale + extra
  const world: Vec3Tuple = [centre[0], centre[1], centre[2]]
  world[axis] += along
  return project(world, box)
}

/** A point on the rotate ring, `degrees` around the vertical axis. */
function ringPoint(
  centre: Vec3Tuple,
  half: Vec3Tuple,
  box: { x: number; y: number; w: number; h: number },
  degrees: number,
) {
  const perPixel = worldPerPixel(centre, box)
  const wanted = (Math.max(half[0], half[2]) + 8) / perPixel
  const radius = Math.min(Math.max(wanted, RING_MIN_PIXELS), RING_MAX_PIXELS) * perPixel
  const angle = (degrees * Math.PI) / 180
  return project(
    [centre[0] + Math.sin(angle) * radius, centre[1], centre[2] + Math.cos(angle) * radius],
    box,
  )
}

/**
 * Keeps a frame of the whole window so the view can be compared later, which is
 * how these tests check what the part actually renders as.
 */
async function captureFrame(page: Page, name: string, settle = true) {
  if (settle) await page.mouse.move(70, 120)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  const shot = (await page.screenshot()).toString('base64')
  await page.evaluate(
    async ({ shot, name }) => {
      const image = new Image()
      image.src = `data:image/png;base64,${shot}`
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const context = canvas.getContext('2d')
      if (!context) throw new Error('no 2d context')
      context.drawImage(image, 0, 0)
      const frames = ((window as unknown as { __frames?: Record<string, ImageData> }).__frames ??= {})
      frames[name] = context.getImageData(0, 0, canvas.width, canvas.height)
    },
    { shot, name },
  )
}

/**
 * How many pixels of the 3D view differ noticeably between two frames. Only the
 * canvas is compared, so the undo and redo buttons changing state cannot move
 * the number, and the drawer has to be closed so it does not hide the part.
 */
async function frameDiff(
  page: Page,
  left: string,
  right: string,
  box: { x: number; y: number; w: number; h: number },
) {
  return page.evaluate(
    ({ left, right, box }) => {
      const frames = (window as unknown as { __frames: Record<string, ImageData> }).__frames
      const a = frames[left]
      const b = frames[right]
      const ratio = a.width / window.innerWidth
      const x0 = Math.round(box.x * ratio)
      const y0 = Math.round(box.y * ratio)
      const x1 = Math.round((box.x + box.w) * ratio)
      const y1 = Math.round((box.y + box.h) * ratio)
      let changed = 0
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          const i = (y * a.width + x) * 4
          if (
            Math.abs(a.data[i] - b.data[i]) > 12 ||
            Math.abs(a.data[i + 1] - b.data[i + 1]) > 12 ||
            Math.abs(a.data[i + 2] - b.data[i + 2]) > 12
          ) {
            changed += 1
          }
        }
      }
      return changed
    },
    { left, right, box },
  )
}

/** Grabs a handle and drags it, the way a thumb would. */
async function dragHandle(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let step = 1; step <= 6; step += 1) {
    await page.mouse.move(from.x + ((to.x - from.x) * step) / 6, from.y + ((to.y - from.y) * step) / 6)
  }
  await page.mouse.up()
  await page.waitForTimeout(250)
}

/** One drag is one history step: undo restores, redo reapplies, undo again. */
async function expectOneStep(page: Page, before: StoredPart, after: StoredPart) {
  await undo(page).click()
  let current = (await savedParts(page))[0]
  expect(current.position).toEqual(before.position)
  expect(current.size).toEqual(before.size)
  expect(current.rotation).toEqual(before.rotation)

  await redo(page).click()
  current = (await savedParts(page))[0]
  expect(current.position).toEqual(after.position)
  expect(current.size).toEqual(after.size)
  expect(current.rotation).toEqual(after.rotation)

  await undo(page).click()
}

/** A new baseplate place with one block dropped in the middle of the view. */
async function newPlaceWithBlock(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: /New place/ }).click()
  await page.getByRole('button', { name: /^Baseplate/ }).click()
  await expect(page.getByRole('button', { name: 'Publish' })).toBeVisible()

  await page.getByRole('button', { name: 'Insert part' }).click()
  await page.getByRole('button', { name: /^Block/ }).click()
  await page.mouse.click(240, 430)
  await expect.poll(async () => (await savedParts(page)).length).toBe(1)
}

/** Adds a Script under the selected part and opens its code editor. */
async function openScriptEditor(page: Page) {
  await openPanel(page, 'Explorer')
  const rows = drawer(page)
  await rows.getByRole('button', { name: 'Add object' }).click()
  await rows
    .getByRole('group', { name: 'Add object' })
    .getByRole('button', { name: 'Script', exact: true })
    .click()
  await rows.getByRole('button', { name: 'Actions for Script' }).click()
  await rows
    .getByRole('group', { name: 'Actions for Script' })
    .getByRole('button', { name: 'Edit code', exact: true })
    .click()
  const editor = page.getByRole('dialog', { name: 'Script editor: Script' })
  await expect(editor).toBeVisible()
  return editor
}

/** The headers a mocked Gemini reply needs, so the app sees a normal response. */
const GEMINI_CORSHeaders = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST',
  'access-control-allow-headers': 'content-type,x-goog-api-key',
}

test('insert, select, nudge, typed size, undo/redo and delete', async ({ page }) => {
  await newPlaceWithBlock(page)

  const [inserted] = await savedParts(page)
  expect(inserted.size).toEqual([4, 4, 4])
  // Dropping the part is itself the first undo step.
  await expect(undo(page)).toBeEnabled()
  await expect(redo(page)).toBeDisabled()

  await selectBlockOne(page)

  // Nudge with the Move tray: one press is one undo step.
  await page.getByRole('button', { name: 'Move' }).click()
  await page.getByRole('button', { name: 'Move X by plus 4 studs' }).click()
  const nudged = await savedParts(page)
  expect(nudged[0].position[0]).toBe(inserted.position[0] + 4)
  expect(nudged[0].position[2]).toBe(inserted.position[2])
  await expect(undo(page)).toBeEnabled()
  await expect(redo(page)).toBeDisabled()

  await undo(page).click()
  expect((await savedParts(page))[0].position).toEqual(inserted.position)
  // The insert is still on the stack, so there is one more step to take back.
  await expect(undo(page)).toBeEnabled()
  await expect(redo(page)).toBeEnabled()

  await redo(page).click()
  expect((await savedParts(page))[0].position).toEqual(nudged[0].position)
  await expect(redo(page)).toBeDisabled()

  // A typed size is exact, acts as one undo step, and redo puts it back.
  await openPanel(page, 'Properties')
  await page.locator('.prop-input').nth(3).fill('12')
  await expect.poll(async () => (await savedParts(page))[0].size[0]).toBe(12)
  await undo(page).click()
  expect((await savedParts(page))[0].size).toEqual([4, 4, 4])
  await redo(page).click()
  expect((await savedParts(page))[0].size[0]).toBe(12)
  await closePanel(page)

  // Delete is undoable, and redo removes the part again.
  await page.getByRole('button', { name: 'Delete' }).click()
  await expect.poll(async () => (await savedParts(page)).length).toBe(0)
  await undo(page).click()
  await expect.poll(async () => (await savedParts(page)).length).toBe(1)
  expect((await savedParts(page))[0].name).toBe('Block 1')
  await redo(page).click()
  await expect.poll(async () => (await savedParts(page)).length).toBe(0)
  await undo(page).click()
  await expect.poll(async () => (await savedParts(page)).length).toBe(1)
})

test('Insert starts from the last shape, size, colour and material used in the place', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: /New place/ }).click()
  await page.getByRole('button', { name: /^Baseplate/ }).click()
  await expect(page.getByRole('button', { name: 'Publish' })).toBeVisible()

  // A fresh place starts from the block's own size, colour and material.
  const sheet = page.locator('.sheet')
  await page.getByRole('button', { name: 'Insert part' }).click()
  await expect(sheet.getByLabel('Insert width')).toHaveValue('4')
  await expect(sheet.getByRole('button', { name: /^Block/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )

  // Pick a wedge 8 studs wide, bright red and Neon, then drop it on the plate.
  await sheet.getByLabel('Insert width').fill('8')
  await sheet.getByRole('button', { name: 'Bright red' }).click()
  await sheet.getByRole('button', { name: 'Neon' }).click()
  await sheet.getByRole('button', { name: /^Wedge/ }).click()
  await page.mouse.click(240, 430)
  await expect.poll(async () => (await savedParts(page)).length).toBe(1)

  const [first] = await savedParts(page)
  expect(first.shape).toBe('wedge')
  expect(first.size).toEqual([8, 4, 4])
  expect(first.color).toBe('#c4281c')
  expect(first.material).toBe('Neon')

  // The next insert opens with the same shape, size, colour and material.
  await page.getByRole('button', { name: 'Insert part' }).click()
  await expect(sheet.getByLabel('Insert width')).toHaveValue('8')
  await expect(sheet.getByRole('button', { name: /^Wedge/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(sheet.getByRole('button', { name: 'Bright red' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(sheet.getByRole('button', { name: 'Neon' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )

  // The place keeps the choice across a reload, and the next part starts from it.
  await sheet.getByRole('button', { name: 'Cancel' }).click()
  await page.reload()
  await page.getByRole('button', { name: /^Place 1/ }).click()
  await page.getByRole('button', { name: 'Insert part' }).click()
  await expect(sheet.getByLabel('Insert width')).toHaveValue('8')
  await expect(sheet.getByRole('button', { name: /^Wedge/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(sheet.getByRole('button', { name: 'Bright red' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(sheet.getByRole('button', { name: 'Neon' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )

  await sheet.getByRole('button', { name: /^Wedge/ }).click()
  await page.mouse.click(300, 470)
  await expect.poll(async () => (await savedParts(page)).length).toBe(2)
  const [, second] = await savedParts(page)
  expect(second.shape).toBe('wedge')
  expect(second.size).toEqual([8, 4, 4])
  expect(second.color).toBe('#c4281c')
  expect(second.material).toBe('Neon')
})

test('the Explorer lists each part with its size and material and filters by search', async ({
  page,
}) => {
  await newPlaceWithBlock(page)
  await page.getByRole('button', { name: 'Insert part' }).click()
  await page.getByRole('button', { name: /^Corner wedge/ }).click()
  await page.mouse.click(300, 470)
  await expect.poll(async () => (await savedParts(page)).length).toBe(2)

  await openPanel(page, 'Explorer')
  const rows = drawer(page)
  const search = rows.getByLabel('Search parts')
  await expect(search).toBeVisible()
  await expect(rows.getByRole('button', { name: /^Block 1/ })).toContainText(
    '4 × 4 × 4 studs · Plastic',
  )
  await expect(rows.getByRole('button', { name: /^Corner wedge 1/ })).toContainText(
    '4 × 4 × 4 studs · Plastic',
  )
  await expect(rows.getByText('2 parts in the workspace.')).toBeVisible()

  // The search narrows the tree to the shapes, names and materials that match.
  await search.fill('wedge')
  await expect(rows.getByRole('button', { name: /^Corner wedge 1/ })).toBeVisible()
  await expect(rows.getByRole('button', { name: /^Block 1/ })).toHaveCount(0)
  await expect(rows.getByText('Showing 1 of 2 parts')).toBeVisible()

  await search.fill('wood')
  await expect(rows.getByText(/No parts match/)).toBeVisible()

  await search.fill('')
  await expect(rows.getByRole('button', { name: /^Block 1/ })).toBeVisible()
})

test('the Explorer always lists the standard place services', async ({ page }) => {
  await newPlaceWithBlock(page)
  await openPanel(page, 'Explorer')
  const rows = drawer(page)
  for (const name of [
    'Workspace',
    'Players',
    'CoreGui',
    'Lighting',
    'MaterialService',
    'PluginGuiService',
    'ReplicatedFirst',
    'ReplicatedStorage',
    'RobloxPluginGuiService',
    'ServerScriptService',
    'ServerStorage',
    'StarterGui',
    'StarterPack',
    'StarterPlayer',
    'Teams',
    'SoundService',
    'TextChatService',
  ]) {
    await expect(rows.getByText(name, { exact: true })).toBeVisible()
  }
})

test('Parts and Scripts trees sit under the Workspace row', async ({ page }) => {
  await newPlaceWithBlock(page)
  await openPanel(page, 'Explorer')
  const rows = drawer(page)
  const workspace = rows.getByRole('group', { name: 'Children of Workspace' })
  await expect(workspace).toBeVisible()
  await expect(workspace.getByText('Parts', { exact: true })).toBeVisible()
  await expect(workspace.getByRole('button', { name: /^Block 1/ })).toBeVisible()

  // The standard services stay beside Workspace, not inside it.
  await expect(workspace.getByText('Players', { exact: true })).toHaveCount(0)

  // A script under the selected part sits in the tree under Workspace.
  await rows.getByRole('button', { name: 'Add object' }).click()
  await rows
    .getByRole('group', { name: 'Add object' })
    .getByRole('button', { name: 'Script', exact: true })
    .click()
  const partGroup = workspace.getByRole('group', { name: 'Children of Block 1' })
  await expect(partGroup.getByRole('button', { name: 'Script', exact: true })).toBeVisible()

  // With no part selected, a script joins a top-level Scripts group under Workspace.
  await closePanel(page)
  await page.getByRole('button', { name: 'Select', exact: true }).click()
  await page.mouse.click(330, 230)
  await openPanel(page, 'Explorer')
  await rows.getByRole('button', { name: 'Add object' }).click()
  await rows
    .getByRole('group', { name: 'Add object' })
    .getByRole('button', { name: 'Script', exact: true })
    .click()
  await expect(workspace.getByText('Scripts', { exact: true })).toBeVisible()

  // Search keeps the trees under Workspace; a script whose part is filtered out moves
  // to the Scripts group, so it never disappears from the results.
  await rows.getByLabel('Search parts').fill('script')
  await expect(workspace.getByText('Scripts', { exact: true })).toBeVisible()
  await expect(workspace.getByRole('button', { name: /^Script/ })).toHaveCount(2)
})

test('every new place starts with a Script, Local Script and Module Script in the Explorer', async ({
  page,
}) => {
  await page.goto('/')
  for (const [template, place] of [
    [/^Baseplate/, 'Place 1'],
    [/^Empty/, 'Place 2'],
  ] as const) {
    await page.getByRole('button', { name: /New place/ }).click()
    await page.getByRole('button', { name: template }).click()
    await expect(page.getByRole('button', { name: 'Publish' })).toBeVisible()
    await expect(page.locator('.project-name')).toHaveText(place)

    // The place saves one script of each kind, with no code yet.
    const scripts = await savedScripts(page)
    expect(scripts.map((script) => script.kind)).toEqual([
      'Script',
      'LocalScript',
      'ModuleScript',
    ])
    expect(scripts.map((script) => script.name)).toEqual([
      'Main Script',
      'LocalScript',
      'ModuleScript',
    ])
    expect(scripts.every((script) => script.parentId === undefined)).toBe(true)
    expect(scripts.every((script) => script.source === undefined)).toBe(true)

    // All three show in the Scripts group under Workspace, ready to edit.
    await openPanel(page, 'Explorer')
    const workspace = drawer(page).getByRole('group', { name: 'Children of Workspace' })
    await expect(workspace.getByText('Scripts', { exact: true })).toBeVisible()
    await expect(workspace.getByRole('button', { name: /^Main Script/ })).toBeVisible()
    await expect(workspace.getByRole('button', { name: /^LocalScript/ })).toBeVisible()
    await expect(workspace.getByRole('button', { name: /^ModuleScript/ })).toBeVisible()
    await closePanel(page)
    await page.getByRole('button', { name: 'Back to places' }).click()
  }
})

test('a script editor lets Studio AI fill the code from a prompt', async ({ page }) => {
  await newPlaceWithBlock(page)
  await openPanel(page, 'Explorer')
  const rows = drawer(page)
  await rows.getByRole('button', { name: /^Block 1/ }).click()
  await rows.getByRole('button', { name: 'Add object' }).click()
  await rows
    .getByRole('group', { name: 'Add object' })
    .getByRole('button', { name: 'Script', exact: true })
    .click()

  // The script menu opens its code editor.
  await rows.getByRole('button', { name: 'Actions for Script' }).click()
  await rows
    .getByRole('group', { name: 'Actions for Script' })
    .getByRole('button', { name: 'Edit code', exact: true })
    .click()
  const editor = page.getByRole('dialog', { name: 'Script editor: Script' })
  await expect(editor).toBeVisible()
  await expect(editor.getByLabel('Script code')).toHaveValue('')

  // The free Gemini key stays on the device and is entered once, in Settings.
  await editor.getByRole('button', { name: 'Close script' }).click()
  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('button', { name: 'Gemini' }).click()
  await settings.getByLabel('Gemini API key').fill('test-key')
  await settings.getByRole('button', { name: 'Save key' }).click()
  await settings.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(settings).toBeHidden()

  await rows.getByRole('button', { name: 'Actions for Script' }).click()
  await rows
    .getByRole('group', { name: 'Actions for Script' })
    .getByRole('button', { name: 'Edit code', exact: true })
    .click()

  let sent: {
    systemInstruction?: { parts?: { text?: string }[] }
    contents?: { parts?: { text?: string }[] }[]
  } | null = null
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({
        status: 204,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'POST',
          'access-control-allow-headers': 'content-type,x-goog-api-key',
        },
      })
      return
    }
    sent = route.request().postDataJSON()
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({
        candidates: [
          { content: { parts: [{ text: '```lua\nprint("hello")\n```' }] } },
        ],
      }),
    })
  })

  await editor.getByLabel('Ask Studio AI').fill('print hello')
  await editor.getByRole('button', { name: 'Do it' }).click()
  await expect(editor.getByLabel('Script code')).toHaveValue('print("hello")')
  await expect.poll(async () => (await savedScript(page, 'Script'))?.source).toBe('print("hello")')
  expect(sent?.systemInstruction?.parts?.[0]?.text).toContain('Luau')
  expect(sent?.contents?.[0]?.parts?.[0]?.text).toContain('print hello')

  // The AI fill is one undo step, even after the sheet closes.
  await editor.getByRole('button', { name: 'Close script' }).click()
  await expect(editor).toBeHidden()
  await undo(page).click()
  await expect.poll(async () => (await savedScript(page, 'Script'))?.source).toBeUndefined()
  await redo(page).click()
  await expect.poll(async () => (await savedScript(page, 'Script'))?.source).toBe('print("hello")')

  // Typed code saves, and a reload brings it back.
  await rows.getByRole('button', { name: 'Actions for Script' }).click()
  await rows
    .getByRole('group', { name: 'Actions for Script' })
    .getByRole('button', { name: 'Edit code', exact: true })
    .click()
  const again = page.getByRole('dialog', { name: 'Script editor: Script' })
  await again.getByLabel('Script code').fill('print("edited")')
  await again.getByRole('button', { name: 'Save script' }).click()
  await expect(again).toBeHidden()
  await expect.poll(async () => (await savedScript(page, 'Script'))?.source).toBe('print("edited")')

  await page.reload()
  await page.getByRole('button', { name: /^Place 1/ }).click()
  await openPanel(page, 'Explorer')
  await drawer(page).getByRole('button', { name: 'Actions for Script' }).click()
  await drawer(page)
    .getByRole('group', { name: 'Actions for Script' })
    .getByRole('button', { name: 'Edit code', exact: true })
    .click()
  await expect(
    page.getByRole('dialog', { name: 'Script editor: Script' }).getByLabel('Script code'),
  ).toHaveValue('print("edited")')
})

test('a script gets code with no key from the on-device helper', async ({ page }) => {
  await newPlaceWithBlock(page)

  // Settings opens on the on-device helper, which needs no key at all.
  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await expect(settings).toBeVisible()
  await expect(settings.getByRole('button', { name: 'On this device' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(settings.getByLabel('Gemini API key')).toHaveCount(0)
  await settings.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(settings).toBeHidden()

  const editor = await openScriptEditor(page)
  let calls = 0
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    calls += 1
    await route.abort()
  })
  await editor.getByLabel('Ask Studio AI').fill('spin this part')
  await editor.getByRole('button', { name: 'Do it' }).click()
  await expect(editor.getByLabel('Script code')).toHaveValue(/CFrame\.Angles/)
  expect(calls).toBe(0)
  await expect(editor.getByRole('status')).toContainText('on this device')
  await expect.poll(async () => (await savedScript(page, 'Script'))?.source).toContain('CFrame.Angles')
})

test('Studio AI settings save a Gemini key and model, and show the API error', async ({ page }) => {
  await newPlaceWithBlock(page)
  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await expect(settings.getByRole('button', { name: 'Gemini' })).toBeVisible()

  // A mocked model list fills the model picker with what the key can reach.
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: GEMINI_CORSHeaders })
      return
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: GEMINI_CORSHeaders,
      body: JSON.stringify({
        models: [
          {
            name: 'models/gemini-4-argon',
            displayName: 'Gemini 4 Argon',
            supportedGenerationMethods: ['generateContent'],
          },
          {
            name: 'models/gemini-3.8-flash',
            displayName: 'Gemini 3.8 Flash',
            supportedGenerationMethods: ['generateContent'],
          },
          {
            name: 'models/text-embedding-004',
            displayName: 'Text Embedding',
            supportedGenerationMethods: ['embedContent'],
          },
          {
            name: 'models/gemini-3.8-flash-tts',
            displayName: 'Gemini 3.8 Flash TTS',
            supportedGenerationMethods: ['generateContent'],
          },
          {
            name: 'models/gemini-3.8-flash-image',
            displayName: 'Gemini 3.8 Flash Image',
            supportedGenerationMethods: ['generateContent'],
          },
        ],
      }),
    })
  })

  await settings.getByRole('button', { name: 'Gemini' }).click()
  await settings.getByLabel('Gemini API key').fill('bad-key')
  await settings.getByRole('button', { name: 'Save key' }).click()
  await expect(settings.getByRole('button', { name: 'Remove key' })).toBeVisible()

  // The list loads by itself once the key is saved.
  await expect(settings.getByRole('status')).toContainText('models loaded')
  const models = settings.getByRole('list', { name: 'Models' })
  await expect(models.getByRole('button', { name: /Gemini 4 Argon/ })).toHaveCount(1)
  // A model that cannot write text is not offered, and neither is speech or pictures.
  await expect(models.getByRole('button', { name: /Text Embedding/ })).toHaveCount(0)
  await expect(models.getByRole('button', { name: /Flash TTS/ })).toHaveCount(0)
  await expect(models.getByRole('button', { name: /Flash Image/ })).toHaveCount(0)
  await models.getByRole('button', { name: /Gemini 4 Argon/ }).click()
  await expect(models.getByRole('button', { name: /Gemini 4 Argon/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await settings.getByRole('button', { name: 'Done', exact: true }).click()

  // The real API's own words reach the writer, and the chosen model is used.
  const editor = await openScriptEditor(page)
  let asked = ''
  await page.unroute('https://generativelanguage.googleapis.com/**')
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: GEMINI_CORSHeaders })
      return
    }
    asked = route.request().url()
    await route.fulfill({
      status: 400,
      contentType: 'application/json',
      headers: GEMINI_CORSHeaders,
      body: JSON.stringify({
        error: { code: 400, message: 'API key not valid. Please pass a valid API key.' },
      }),
    })
  })
  await editor.getByLabel('Ask Studio AI').fill('print hello')
  await editor.getByRole('button', { name: 'Do it' }).click()
  // The API's own words come first, then the next step to take.
  const alert = editor.getByRole('alert')
  await expect(alert).toContainText('API key not valid. Please pass a valid API key.')
  await expect(alert).toContainText('Open Settings')
  expect(asked).toContain('models/gemini-4-argon:generateContent')
})

test('a refused thinking setting is retried, and a dead model names its replacement', async ({
  page,
}) => {
  await newPlaceWithBlock(page)
  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('button', { name: 'Gemini' }).click()
  await settings.getByLabel('Gemini API key').fill('real-key')
  await settings.getByRole('button', { name: 'Save key' }).click()
  await settings.getByRole('button', { name: 'Done', exact: true }).click()

  const bodies: { generationConfig?: { thinkingConfig?: unknown } }[] = []
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: GEMINI_CORSHeaders })
      return
    }
    bodies.push(route.request().postDataJSON())
    if (bodies.length === 1) {
      // The first ask carries a thinking budget; this model refuses it.
      await route.fulfill({
        status: 400,
        contentType: 'application/json',
        headers: GEMINI_CORSHeaders,
        body: JSON.stringify({
          error: { code: 400, message: 'Thinking is not supported for this model.' },
        }),
      })
      return
    }
    await route.fulfill({
      status: 404,
      contentType: 'application/json',
      headers: GEMINI_CORSHeaders,
      body: JSON.stringify({
        error: {
          code: 404,
          message:
            'models/gemini-flash-latest is not found for API version v1beta, or is not supported for generateContent. Please update your code to use models/gemini-3.8-flash for the latest features.',
        },
      }),
    })
  })

  const editor = await openScriptEditor(page)
  await editor.getByLabel('Ask Studio AI').fill('print hello')
  await editor.getByRole('button', { name: 'Do it' }).click()

  // The retry drops only the thinking setting, and Google's suggested model shows.
  await expect(editor.getByRole('alert')).toContainText('Gemini suggests gemini-3.8-flash')
  expect(bodies).toHaveLength(2)
  expect(bodies[0].generationConfig?.thinkingConfig).toEqual({ thinkingBudget: 0 })
  expect(bodies[1].generationConfig?.thinkingConfig).toBeUndefined()
  await expect(editor.getByLabel('Script code')).toHaveValue('')
})

test('Settings loads models by itself, with tags, search and filters', async ({ page }) => {
  await newPlaceWithBlock(page)
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: GEMINI_CORSHeaders })
      return
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: GEMINI_CORSHeaders,
      body: JSON.stringify({
        models: [
          ['gemini-flash-latest', 'Gemini Flash Latest'],
          ['gemini-flash-lite-latest', 'Gemini Flash-Lite Latest'],
          ['gemini-pro-latest', 'Gemini Pro Latest'],
          ['gemini-3.8-flash', 'Gemini 3.8 Flash'],
          ['gemini-4-carbon', 'Gemini 4 Carbon'],
          ['gemini-3.1-pro-preview', 'Gemini 3.1 Pro Preview'],
        ].map(([id, label]) => ({
          name: `models/${id}`,
          displayName: label,
          supportedGenerationMethods: ['generateContent'],
        })),
      }),
    })
  })

  // A saved key loads the whole list as soon as Settings opens.
  await page.getByRole('button', { name: 'Settings' }).click()
  let settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('button', { name: 'Gemini' }).click()
  await settings.getByLabel('Gemini API key').fill('test-key')
  await settings.getByRole('button', { name: 'Save key' }).click()
  await expect(settings.getByRole('status')).toContainText('models loaded')
  await settings.getByRole('button', { name: 'Done', exact: true }).click()

  await page.getByRole('button', { name: 'Settings' }).click()
  settings = page.getByRole('dialog', { name: 'Settings' })
  const models = settings.getByRole('list', { name: 'Models' })
  await expect(models.getByRole('button', { name: /Gemini 3.1 Pro Preview/ })).toBeVisible()

  // Each row says if the model is free, paid or a preview.
  const flash = models.getByRole('button', { name: /Gemini 3.8 Flash/ })
  await expect(flash.getByText('Free', { exact: true })).toBeVisible()
  const carbon = models.getByRole('button', { name: /Gemini 4 Carbon/ })
  await expect(carbon.getByText('Paid', { exact: true })).toBeVisible()
  const preview = models.getByRole('button', { name: /Gemini 3.1 Pro Preview/ })
  await expect(preview.getByText('Preview', { exact: true })).toBeVisible()

  // Search narrows the list.
  await settings.getByLabel('Search models').fill('flash')
  await expect(flash).toBeVisible()
  await expect(carbon).toHaveCount(0)
  await settings.getByLabel('Search models').fill('')

  // Filters show one tag at a time.
  await settings.getByRole('button', { name: 'Paid', exact: true }).click()
  await expect(carbon).toBeVisible()
  await expect(flash).toHaveCount(0)
  await settings.getByRole('button', { name: 'Free', exact: true }).click()
  await expect(flash).toBeVisible()
  await expect(carbon).toHaveCount(0)
  await settings.getByRole('button', { name: 'All', exact: true }).click()
  await expect(carbon).toBeVisible()

  // A tapped row becomes the chosen model, and it is kept.
  await carbon.click()
  await expect(carbon).toHaveAttribute('aria-pressed', 'true')
  await settings.getByRole('button', { name: 'Done', exact: true }).click()
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(
    page
      .getByRole('dialog', { name: 'Settings' })
      .getByRole('list', { name: 'Models' })
      .getByRole('button', { name: /Gemini 4 Carbon/ }),
  ).toHaveAttribute('aria-pressed', 'true')
})

test('a model that answers 404 is remembered and marked not available', async ({ page }) => {
  await newPlaceWithBlock(page)
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: GEMINI_CORSHeaders })
      return
    }
    if (route.request().method() === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: GEMINI_CORSHeaders,
        body: JSON.stringify({
          models: [
            ['gemini-flash-latest', 'Gemini Flash Latest'],
            ['gemini-4-argon', 'Gemini 4 Argon'],
          ].map(([id, label]) => ({
            name: `models/${id}`,
            displayName: label,
            supportedGenerationMethods: ['generateContent'],
          })),
        }),
      })
      return
    }
    await route.fulfill({
      status: 404,
      contentType: 'application/json',
      headers: GEMINI_CORSHeaders,
      body: JSON.stringify({
        error: {
          code: 404,
          message: 'models/gemini-4-argon is not found for API version v1beta.',
        },
      }),
    })
  })

  await page.getByRole('button', { name: 'Settings' }).click()
  let settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('button', { name: 'Gemini' }).click()
  await settings.getByLabel('Gemini API key').fill('first-key')
  await settings.getByRole('button', { name: 'Save key' }).click()
  await expect(settings.getByRole('status')).toContainText('models loaded')
  await settings
    .getByRole('list', { name: 'Models' })
    .getByRole('button', { name: /Gemini 4 Argon/ })
    .click()
  await settings.getByRole('button', { name: 'Done', exact: true }).click()

  const editor = await openScriptEditor(page)
  await editor.getByLabel('Ask Studio AI').fill('print hello')
  await editor.getByRole('button', { name: 'Do it' }).click()
  await expect(editor.getByRole('alert')).toContainText('models/gemini-4-argon is not found')
  await expect(editor.getByRole('alert')).toContainText('Open Settings and pick another model')
  await editor.getByRole('button', { name: 'Close script' }).click()

  // The dead model is marked, and the choice moves to a model that works.
  await page.getByRole('button', { name: 'Settings' }).click()
  settings = page.getByRole('dialog', { name: 'Settings' })
  await expect(settings.getByRole('status')).toContainText('models loaded')
  const models = settings.getByRole('list', { name: 'Models' })
  const dead = models.getByRole('button', { name: /Gemini 4 Argon/ })
  await expect(dead.getByText('Not available', { exact: true })).toBeVisible()
  await expect(dead).toBeDisabled()
  await expect(dead).not.toHaveAttribute('aria-pressed', 'true')
  await settings.getByRole('button', { name: 'Not available', exact: true }).click()
  await expect(dead).toBeVisible()
  await expect(models.getByRole('button', { name: /Gemini Flash Latest/ })).toHaveCount(0)
  await settings.getByRole('button', { name: 'All', exact: true }).click()

  // The mark is kept on this device between openings.
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem('rostudio.aiUnavailable') ?? '[]') as string[],
    ),
  ).toContain('gemini-4-argon')

  // A different key starts with a clean list.
  await settings.getByLabel('Gemini API key').fill('second-key')
  await settings.getByRole('button', { name: 'Save key' }).click()
  await expect(settings.getByRole('status')).toContainText('models loaded')
  await expect(models.getByRole('button', { name: /Gemini 4 Argon/ })).toBeEnabled()
  await expect(
    models.getByRole('button', { name: /Gemini Flash Latest/ }),
  ).toHaveAttribute('aria-pressed', 'true')
})

test('a 404 with a suggested model switches the saved choice, so the next ask works', async ({
  page,
}) => {
  await newPlaceWithBlock(page)
  const asked: string[] = []
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: GEMINI_CORSHeaders })
      return
    }
    if (request.method() === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: GEMINI_CORSHeaders,
        body: JSON.stringify({
          models: [
            ['gemini-flash-latest', 'Gemini Flash Latest'],
            ['gemini-3.8-flash', 'Gemini 3.8 Flash'],
          ].map(([id, label]) => ({
            name: `models/${id}`,
            displayName: label,
            supportedGenerationMethods: ['generateContent'],
          })),
        }),
      })
      return
    }
    asked.push(request.url())
    if (asked.length === 1) {
      await route.fulfill({
        status: 404,
        contentType: 'application/json',
        headers: GEMINI_CORSHeaders,
        body: JSON.stringify({
          error: {
            code: 404,
            message:
              'models/gemini-flash-latest is not found for API version v1beta. Please update your code to use models/gemini-3.8-flash.',
          },
        }),
      })
      return
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: GEMINI_CORSHeaders,
      body: JSON.stringify({ candidates: [{ content: { parts: [{ text: 'print("hi")' }] } }] }),
    })
  })

  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('button', { name: 'Gemini' }).click()
  await settings.getByLabel('Gemini API key').fill('switch-key')
  await settings.getByRole('button', { name: 'Save key' }).click()
  await expect(settings.getByRole('status')).toContainText('models loaded')
  await settings.getByRole('button', { name: 'Done', exact: true }).click()

  const editor = await openScriptEditor(page)
  await editor.getByLabel('Ask Studio AI').fill('print hello')
  await editor.getByRole('button', { name: 'Do it' }).click()

  // The alert says what happened, and the choice moved without opening Settings.
  await expect(editor.getByRole('alert')).toContainText('Gemini suggests gemini-3.8-flash')
  await expect(editor.getByRole('alert')).toContainText('The AI now uses it. Ask again.')
  expect(asked[0]).toContain('models/gemini-flash-latest:generateContent')
  await expect(editor.getByRole('button', { name: 'AI settings' })).toContainText(
    'gemini-3.8-flash',
  )
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem('rostudio.aiSettings') ?? '{}') as { model?: string },
    ),
  ).toMatchObject({ model: 'gemini-3.8-flash' })

  // The very next ask uses the suggested model.
  await editor.getByRole('button', { name: 'Do it' }).click()
  await expect(editor.getByLabel('Script code')).toHaveValue('print("hi")')
  expect(asked[1]).toContain('models/gemini-3.8-flash:generateContent')

  // The dead model stays marked for this key.
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem('rostudio.aiUnavailable') ?? '[]') as string[],
    ),
  ).toContain('gemini-flash-latest')
})

test('a busy or rate-limited model falls back to a free model that answers', async ({ page }) => {
  await newPlaceWithBlock(page)
  const asked: string[] = []
  let everyModelBusy = false
  const busy = (status: number) => ({
    status,
    contentType: 'application/json',
    headers: GEMINI_CORSHeaders,
    body: JSON.stringify({
      error: { code: status, message: 'This model is currently experiencing high demand.' },
    }),
  })
  const code = (text: string) => ({
    status: 200,
    contentType: 'application/json',
    headers: GEMINI_CORSHeaders,
    body: JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }),
  })
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: GEMINI_CORSHeaders })
      return
    }
    if (request.method() === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: GEMINI_CORSHeaders,
        body: JSON.stringify({
          models: [
            ['gemini-flash-latest', 'Gemini Flash Latest'],
            ['gemini-flash-lite-latest', 'Gemini Flash-Lite Latest'],
            ['gemini-3.8-flash', 'Gemini 3.8 Flash'],
            ['gemini-3.5-pro', 'Gemini 3.5 Pro'],
          ].map(([id, label]) => ({
            name: `models/${id}`,
            displayName: label,
            supportedGenerationMethods: ['generateContent'],
          })),
        }),
      })
      return
    }
    asked.push(request.url())
    const model = request.url().match(/models\/([^:]+):generateContent/)?.[1] ?? ''
    if (everyModelBusy) {
      await route.fulfill(busy(503))
      return
    }
    if (model === 'gemini-3.8-flash') {
      await route.fulfill(busy(503))
      return
    }
    if (model === 'gemini-flash-latest') {
      await route.fulfill(busy(429))
      return
    }
    await route.fulfill(code('print("from lite")'))
  })

  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('button', { name: 'Gemini' }).click()
  await settings.getByLabel('Gemini API key').fill('busy-key')
  await settings.getByRole('button', { name: 'Save key' }).click()
  await expect(settings.getByRole('status')).toContainText('models loaded')
  await settings
    .getByRole('list', { name: 'Models' })
    .getByRole('button', { name: /Gemini 3.8 Flash/ })
    .click()
  await settings.getByRole('button', { name: 'Done', exact: true }).click()

  // The chosen model is busy: another free model writes the code now.
  const editor = await openScriptEditor(page)
  await editor.getByLabel('Ask Studio AI').fill('print hello')
  await editor.getByRole('button', { name: 'Do it' }).click()
  await expect(editor.getByLabel('Script code')).toHaveValue('print("from lite")')
  await expect(editor.getByRole('alert')).toHaveCount(0)
  expect(asked[0]).toContain('models/gemini-3.8-flash:generateContent')
  expect(asked[1]).toContain('models/gemini-flash-latest:generateContent')
  expect(asked[2]).toContain('models/gemini-flash-lite-latest:generateContent')

  // The sheet says which model answered, and the choice moved to it.
  await expect(editor.getByRole('status')).toContainText('gemini-flash-lite-latest')
  await expect(editor.getByRole('button', { name: 'AI settings' })).toContainText(
    'gemini-flash-lite-latest',
  )
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem('rostudio.aiSettings') ?? '{}') as { model?: string },
    ),
  ).toMatchObject({ model: 'gemini-flash-lite-latest' })

  // The next ask goes straight to the model that answered.
  await editor.getByRole('button', { name: 'Do it' }).click()
  await expect(editor.getByLabel('Script code')).toHaveValue('print("from lite")')
  expect(asked[3]).toContain('models/gemini-flash-lite-latest:generateContent')

  // When every free model is busy, the sheet says so and asks for a short wait.
  everyModelBusy = true
  await editor.getByRole('button', { name: 'Do it' }).click()
  await expect(editor.getByRole('alert')).toContainText('busy')
  await expect(editor.getByRole('alert')).toContainText('Try again')
})

test('a model that refuses the thinking setting answers without it', async ({ page }) => {
  await newPlaceWithBlock(page)
  const thinking: boolean[] = []
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: GEMINI_CORSHeaders })
      return
    }
    if (request.method() === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: GEMINI_CORSHeaders,
        body: JSON.stringify({
          models: [
            {
              name: 'models/gemini-flash-lite-latest',
              displayName: 'Gemini Flash-Lite Latest',
              supportedGenerationMethods: ['generateContent'],
            },
          ],
        }),
      })
      return
    }
    const body = (request.postDataJSON() ?? {}) as { generationConfig?: { thinkingConfig?: unknown } }
    thinking.push(body.generationConfig?.thinkingConfig !== undefined)
    if (thinking.length === 1) {
      await route.fulfill({
        status: 400,
        contentType: 'application/json',
        headers: GEMINI_CORSHeaders,
        body: JSON.stringify({
          error: { code: 400, message: 'Request contains an invalid argument.' },
        }),
      })
      return
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: GEMINI_CORSHeaders,
      body: JSON.stringify({ candidates: [{ content: { parts: [{ text: 'print("lite")' }] } }] }),
    })
  })

  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('button', { name: 'Gemini' }).click()
  await settings.getByLabel('Gemini API key').fill('lite-key')
  await settings.getByRole('button', { name: 'Save key' }).click()
  await expect(settings.getByRole('status')).toContainText('models loaded')
  await settings.getByRole('button', { name: 'Done', exact: true }).click()

  const editor = await openScriptEditor(page)
  await editor.getByLabel('Ask Studio AI').fill('print hello')
  await editor.getByRole('button', { name: 'Do it' }).click()

  // The ask is sent again without the setting, and the code arrives.
  await expect(editor.getByLabel('Script code')).toHaveValue('print("lite")')
  expect(thinking).toEqual([true, false])
})

test('a busy chain gives up quickly with a clear message', async ({ page }) => {
  await newPlaceWithBlock(page)
  let asked = 0
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: GEMINI_CORSHeaders })
      return
    }
    if (request.method() === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: GEMINI_CORSHeaders,
        body: JSON.stringify({
          models: [
            {
              name: 'models/gemini-3.8-flash',
              displayName: 'Gemini 3.8 Flash',
              supportedGenerationMethods: ['generateContent'],
            },
          ],
        }),
      })
      return
    }
    asked += 1
    if (request.url().includes('gemini-3.8-flash')) {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        headers: GEMINI_CORSHeaders,
        body: JSON.stringify({
          error: { code: 503, message: 'This model is currently experiencing high demand.' },
        }),
      })
      return
    }
    // The other free models never start an answer.
    await new Promise(() => {})
  })

  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('button', { name: 'Gemini' }).click()
  await settings.getByLabel('Gemini API key').fill('slow-key')
  await settings.getByRole('button', { name: 'Save key' }).click()
  await expect(settings.getByRole('status')).toContainText('models loaded')
  await settings.getByRole('button', { name: 'Done', exact: true }).click()

  const editor = await openScriptEditor(page)
  await editor.getByLabel('Ask Studio AI').fill('print hello')
  const started = Date.now()
  await editor.getByRole('button', { name: 'Do it' }).click()

  // The answer is a short, plain message, and the sheet stops working.
  await expect(editor.getByRole('alert')).toContainText('The AI is busy', { timeout: 90_000 })
  await expect(editor.getByRole('alert')).toContainText('did not answer')
  expect(Date.now() - started).toBeLessThan(90_000)
  expect(asked).toBe(3)
  await expect(editor.getByRole('button', { name: 'Do it' })).toBeEnabled()
  await expect(editor.getByLabel('Script code')).toHaveValue('')
})

test('the Insert sheet builds a part from plain words', async ({ page }) => {
  await newPlaceWithBlock(page)
  await page.getByRole('button', { name: 'Insert part' }).click()
  const sheet = page.getByRole('dialog', { name: 'Insert part' })
  await expect(sheet).toBeVisible()

  await sheet.getByLabel('Describe parts').fill('make a red 8x1x8 block')
  await sheet.getByRole('button', { name: 'Build' }).click()
  await expect(sheet.getByRole('status')).toContainText('8 × 1 × 8')
  await expect.poll(async () => (await savedParts(page)).length).toBe(2)

  const built = (await savedParts(page))[1]
  expect(built.shape).toBe('block')
  expect(built.size).toEqual([8, 1, 8])
  expect(built.color).toBe('#c4281c')
  // The part stands on the ground, not on its side.
  expect(built.position[1]).toBe(0.5)

  // Building is one undo step.
  await sheet.getByRole('button', { name: 'Cancel' }).click()
  await expect(sheet).toBeHidden()
  await undo(page).click()
  await expect.poll(async () => (await savedParts(page)).length).toBe(1)
})

test('a part is renamed from its Explorer row, kept with the place and undone in one step', async ({
  page,
}) => {
  await newPlaceWithBlock(page)
  await openPanel(page, 'Explorer')
  const rows = drawer(page)

  // The row menu opens from its actions button, and Rename turns the row into a field.
  await rows.getByRole('button', { name: 'Actions for Block 1' }).click()
  await rows.getByRole('button', { name: 'Rename', exact: true }).click()
  const field = rows.getByLabel('Part name')
  await expect(field).toHaveValue('Block 1')
  await field.fill('Front door')
  await field.press('Enter')

  await expect(rows.getByRole('button', { name: /^Front door/ })).toBeVisible()
  expect((await savedParts(page))[0].name).toBe('Front door')
  await closePanel(page)

  // The whole name is one undo step, and redo puts it back.
  await undo(page).click()
  expect((await savedParts(page))[0].name).toBe('Block 1')
  await redo(page).click()
  expect((await savedParts(page))[0].name).toBe('Front door')

  // The place keeps the name across a reload.
  await page.reload()
  await page.getByRole('button', { name: /^Place 1/ }).click()
  expect((await savedParts(page))[0].name).toBe('Front door')
  await openPanel(page, 'Explorer')
  await expect(drawer(page).getByRole('button', { name: /^Front door/ })).toBeVisible()
})

test('holding a part row opens a menu whose Shape submenu fills the selection and deletes it', async ({
  page,
}) => {
  await newPlaceWithBlock(page)
  await page.getByRole('button', { name: 'Insert part' }).click()
  await page.getByRole('button', { name: /^Block/ }).click()
  await page.mouse.click(300, 470)
  await expect.poll(async () => (await savedParts(page)).length).toBe(2)

  // Select both parts from the Explorer.
  await openPanel(page, 'Explorer')
  const rows = drawer(page)
  await rows.getByRole('button', { name: /^Block 1/ }).click()
  await closePanel(page)
  await page.getByRole('button', { name: 'Multi' }).click()
  await openPanel(page, 'Explorer')
  await rows.getByRole('button', { name: /^Block 2/ }).click()
  await expect(rows.getByText(/^2 parts in the workspace\. 3 scripts\. 2 selected\./)).toBeVisible()

  // Holding a selected row opens its menu without changing the selection.
  const row = rows.getByRole('button', { name: /^Block 1/ })
  const box = await row.boundingBox()
  if (!box) throw new Error('the Block 1 row is missing')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(600)
  await page.mouse.up()

  const menu = rows.getByRole('group', { name: 'Actions for Block 1' })
  await expect(menu).toBeVisible()
  await menu.getByRole('button', { name: /^Shape/ }).click()
  // The > lists the shapes to fill with: triangle, rounded and the rest.
  const shapes = menu.getByRole('group', { name: 'Part shape' })
  await expect(shapes.getByRole('button', { name: 'Wedge', exact: true })).toContainText(
    'Triangle',
  )
  await shapes.getByRole('button', { name: 'Sphere', exact: true }).click()
  await expect
    .poll(async () => (await savedParts(page)).map((part) => part.shape))
    .toEqual(['sphere', 'sphere'])

  // One undo step puts both shapes back, and redo reapplies them.
  await undo(page).click()
  await expect
    .poll(async () => (await savedParts(page)).map((part) => part.shape))
    .toEqual(['block', 'block'])
  await redo(page).click()

  // Delete in the same menu takes the whole selection, and undo puts it back.
  await rows.getByRole('button', { name: 'Actions for Block 1' }).click()
  await menu.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect.poll(async () => (await savedParts(page)).length).toBe(0)
  await undo(page).click()
  await expect.poll(async () => (await savedParts(page)).length).toBe(2)
})

test('selected parts group under one parent and shape, duplicate and delete act on the whole group', async ({
  page,
}) => {
  await newPlaceWithBlock(page)
  await page.getByRole('button', { name: 'Insert part' }).click()
  await page.getByRole('button', { name: /^Block/ }).click()
  await page.mouse.click(300, 470)
  await expect.poll(async () => (await savedParts(page)).length).toBe(2)

  // Select both parts, then make Block 1 the parent from its row menu.
  await openPanel(page, 'Explorer')
  const rows = drawer(page)
  await rows.getByRole('button', { name: /^Block 1/ }).click()
  await closePanel(page)
  await page.getByRole('button', { name: 'Multi' }).click()
  await openPanel(page, 'Explorer')
  await rows.getByRole('button', { name: /^Block 2/ }).click()
  await expect(rows.getByText(/^2 parts in the workspace\. 3 scripts\. 2 selected\./)).toBeVisible()

  const menu = rows.getByRole('group', { name: 'Actions for Block 1' })
  await rows.getByRole('button', { name: 'Actions for Block 1' }).click()
  await menu.getByRole('button', { name: 'Make Parent', exact: true }).click()

  // The child sits under its parent, not beside it, and the place keeps the link.
  const group = rows.getByRole('group', { name: 'Children of Block 1' })
  await expect(group).toBeVisible()
  await expect(group.getByRole('button', { name: /^Block 2/ })).toBeVisible()
  await expect
    .poll(async () => {
      const saved = await savedParts(page)
      const parent = saved.find((part) => part.name === 'Block 1')
      const child = saved.find((part) => part.name === 'Block 2')
      return child?.parentId === parent?.id
    })
    .toBe(true)
  const parentId = (await savedParts(page)).find((part) => part.name === 'Block 1')?.id

  // Shape on the parent fills the whole group, as one undo step.
  await rows.getByRole('button', { name: 'Actions for Block 1' }).click()
  await menu.getByRole('button', { name: /^Shape/ }).click()
  await menu
    .getByRole('group', { name: 'Part shape' })
    .getByRole('button', { name: 'Wedge', exact: true })
    .click()
  await expect
    .poll(async () => (await savedParts(page)).map((part) => part.shape))
    .toEqual(['wedge', 'wedge'])
  await undo(page).click()
  await expect
    .poll(async () => (await savedParts(page)).map((part) => part.shape))
    .toEqual(['block', 'block'])
  await redo(page).click()

  // Duplicate on the parent copies the child too and links it to the copy.
  await rows.getByRole('button', { name: 'Actions for Block 1' }).click()
  await menu.getByRole('button', { name: 'Duplicate', exact: true }).click()
  await expect.poll(async () => (await savedParts(page)).length).toBe(4)
  const copied = await savedParts(page)
  const copiedChild = copied.find((part) => part.parentId && part.parentId !== parentId)
  expect(copiedChild).toBeTruthy()
  expect(copied.some((part) => part.id === copiedChild?.parentId)).toBe(true)
  await undo(page).click()
  await expect.poll(async () => (await savedParts(page)).length).toBe(2)

  // Delete on the parent takes the child too, as one undo step.
  await rows.getByRole('button', { name: 'Actions for Block 1' }).click()
  await menu.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect.poll(async () => (await savedParts(page)).length).toBe(0)
  await undo(page).click()
  await expect.poll(async () => (await savedParts(page)).length).toBe(2)

  // A reload keeps the group.
  await page.reload()
  await page.getByRole('button', { name: /^Place 1/ }).click()
  await openPanel(page, 'Explorer')
  await expect(drawer(page).getByRole('group', { name: 'Children of Block 1' })).toBeVisible()
})

test('a grouped part keeps its own children visible at any depth, and Ungroup lifts them one level', async ({
  page,
}) => {
  await newPlaceWithBlock(page)
  await page.getByRole('button', { name: 'Insert part' }).click()
  await page.getByRole('button', { name: /^Block/ }).click()
  await page.mouse.click(300, 470)
  await page.getByRole('button', { name: 'Insert part' }).click()
  await page.getByRole('button', { name: /^Block/ }).click()
  await page.mouse.click(330, 440)
  await expect.poll(async () => (await savedParts(page)).length).toBe(3)

  // Block 2 becomes the parent of Block 3.
  await openPanel(page, 'Explorer')
  const rows = drawer(page)
  await rows.getByRole('button', { name: /^Block 2/ }).click()
  await closePanel(page)
  await page.getByRole('button', { name: 'Multi' }).click()
  await openPanel(page, 'Explorer')
  await rows.getByRole('button', { name: /^Block 3/ }).click()
  await rows.getByRole('button', { name: 'Actions for Block 2' }).click()
  const menu = rows.getByRole('group', { name: 'Actions for Block 2' })
  await menu.getByRole('button', { name: 'Make Parent', exact: true }).click()
  await expect(rows.getByRole('group', { name: 'Children of Block 2' })).toBeVisible()

  // The part with a child becomes a child itself: the grandchild must stay visible.
  await rows.getByRole('button', { name: /^Block 3/ }).click()
  await rows.getByRole('button', { name: /^Block 1/ }).click()
  await rows.getByRole('button', { name: 'Actions for Block 1' }).click()
  await rows
    .getByRole('group', { name: 'Actions for Block 1' })
    .getByRole('button', { name: 'Make Parent', exact: true })
    .click()

  const firstLevel = rows.getByRole('group', { name: 'Children of Block 1' })
  await expect(firstLevel.getByRole('button', { name: /^Block 2/ })).toBeVisible()
  const secondLevel = firstLevel.getByRole('group', { name: 'Children of Block 2' })
  await expect(secondLevel.getByRole('button', { name: /^Block 3/ })).toBeVisible()

  const links = await savedParts(page)
  const block1 = links.find((part) => part.name === 'Block 1')
  const block2 = links.find((part) => part.name === 'Block 2')
  const block3 = links.find((part) => part.name === 'Block 3')
  expect(block2?.parentId).toBe(block1?.id)
  expect(block3?.parentId).toBe(block2?.id)

  // Ungroup on Block 2 lifts Block 3 to Block 1, as one undo step.
  await rows.getByRole('button', { name: 'Actions for Block 2' }).click()
  await rows
    .getByRole('group', { name: 'Actions for Block 2' })
    .getByRole('button', { name: 'Ungroup', exact: true })
    .click()
  await expect
    .poll(async () => (await savedParts(page)).find((part) => part.name === 'Block 3')?.parentId)
    .toBe(block1?.id)
  await expect(firstLevel.getByRole('group', { name: 'Children of Block 2' })).toHaveCount(0)
  await expect(firstLevel.getByRole('button', { name: /^Block 3/ })).toBeVisible()

  await undo(page).click()
  await expect
    .poll(async () => (await savedParts(page)).find((part) => part.name === 'Block 3')?.parentId)
    .toBe(block2?.id)
  await expect(firstLevel.getByRole('group', { name: 'Children of Block 2' })).toBeVisible()
})

test('the Explorer plus menu adds scripts, local scripts and parts under the clicked item', async ({
  page,
}) => {
  await newPlaceWithBlock(page)
  await openPanel(page, 'Explorer')
  const rows = drawer(page)
  await rows.getByRole('button', { name: /^Block 1/ }).click()

  const addMenu = rows.getByRole('group', { name: 'Add object' })
  await rows.getByRole('button', { name: 'Add object' }).click()
  await expect(addMenu.getByRole('button', { name: 'Part', exact: true })).toBeVisible()
  await expect(addMenu.getByRole('button', { name: 'Script', exact: true })).toBeVisible()
  await expect(addMenu.getByRole('button', { name: 'Local Script', exact: true })).toBeVisible()
  await expect(addMenu.getByRole('button', { name: 'Module Script', exact: true })).toBeVisible()

  // A script goes under the part that was clicked, and the place keeps it there.
  await addMenu.getByRole('button', { name: 'Script', exact: true }).click()
  const group = rows.getByRole('group', { name: 'Children of Block 1' })
  await expect(group.getByRole('button', { name: 'Script', exact: true })).toBeVisible()
  let scripts = await savedScripts(page)
  expect(scripts).toHaveLength(4)
  const addedScript = scripts.find((item) => item.name === 'Script')
  expect(addedScript).toMatchObject({ name: 'Script', kind: 'Script' })
  expect(addedScript?.parentId).toBe((await savedParts(page))[0].id)

  // A local script goes under the same part.
  await rows.getByRole('button', { name: 'Add object' }).click()
  await addMenu.getByRole('button', { name: 'Local Script', exact: true }).click()
  await expect(group.getByRole('button', { name: 'Local Script', exact: true })).toBeVisible()
  expect((await savedScripts(page)).map((script) => script.kind)).toEqual([
    'Script',
    'LocalScript',
    'ModuleScript',
    'Script',
    'LocalScript',
  ])

  // A script can be clicked and then hold a module script of its own.
  await group.getByRole('button', { name: 'Script', exact: true }).click()
  await rows.getByRole('button', { name: 'Add object' }).click()
  await addMenu.getByRole('button', { name: 'Module Script', exact: true }).click()
  const scriptGroup = group.getByRole('group', { name: 'Children of Script' })
  await expect(scriptGroup.getByRole('button', { name: 'Module Script', exact: true })).toBeVisible()
  scripts = await savedScripts(page)
  expect(scripts).toHaveLength(6)
  const script = scripts.find((item) => item.name === 'Script')
  const moduleScript = scripts.find((item) => item.name === 'Module Script')
  expect(moduleScript?.parentId).toBe(script?.id)

  // Rename is one undoable step.
  await rows.getByRole('button', { name: 'Actions for Script' }).click()
  await rows
    .getByRole('group', { name: 'Actions for Script' })
    .getByRole('button', { name: 'Rename', exact: true })
    .click()
  const field = rows.getByLabel('Script name')
  await field.fill('Door code')
  await field.press('Enter')
  await expect(group.getByRole('button', { name: 'Door code', exact: true })).toBeVisible()
  await expect
    .poll(async () => (await savedScripts(page)).find((item) => item.id === script?.id)?.name)
    .toBe('Door code')
  await undo(page).click()
  await expect
    .poll(async () => (await savedScripts(page)).find((item) => item.id === script?.id)?.name)
    .toBe('Script')
  await redo(page).click()

  // Delete takes the script and its module together, and undo puts both back.
  await rows.getByRole('button', { name: 'Actions for Door code' }).click()
  await rows
    .getByRole('group', { name: 'Actions for Door code' })
    .getByRole('button', { name: 'Delete', exact: true })
    .click()
  await expect.poll(async () => (await savedScripts(page)).length).toBe(4)
  await undo(page).click()
  await expect.poll(async () => (await savedScripts(page)).length).toBe(6)

  // Part in the plus menu opens the normal insert sheet and adds at the top level.
  await rows.getByRole('button', { name: 'Add object' }).click()
  await addMenu.getByRole('button', { name: 'Part', exact: true }).click()
  const sheet = page.locator('.sheet')
  await expect(sheet).toBeVisible()
  await sheet.getByRole('button', { name: /^Block/ }).click()
  await closePanel(page)
  await page.mouse.click(260, 440)
  await expect.poll(async () => (await savedParts(page)).length).toBe(2)
  expect((await savedParts(page)).find((part) => part.name === 'Block 2')?.parentId).toBeUndefined()

  // The place keeps the scripts and their nesting across a reload.
  await page.reload()
  await page.getByRole('button', { name: /^Place 1/ }).click()
  await openPanel(page, 'Explorer')
  await expect(
    drawer(page)
      .getByRole('group', { name: 'Children of Block 1' })
      .getByRole('button', { name: 'Door code', exact: true }),
  ).toBeVisible()
  expect((await savedScripts(page)).length).toBe(6)
})

test('a reload keeps the place but starts with empty history', async ({ page }) => {
  await newPlaceWithBlock(page)
  await page.reload()
  await expect(page.getByRole('button', { name: /New place/ })).toBeVisible()

  await page.getByRole('button', { name: /^Place 1/ }).click()
  await expect(page.getByRole('button', { name: 'Publish' })).toBeVisible()
  await expect.poll(async () => (await savedParts(page)).length).toBe(1)
  await expect(undo(page)).toBeDisabled()
  await expect(redo(page)).toBeDisabled()
})

test('a place keeps its MCP settings and shows the file to hand to a coding tool', async ({ page }) => {
  await newPlaceWithBlock(page)

  // The drawer has a third tab beside Explorer and Properties.
  await openPanel(page, 'Explorer')
  await drawer(page).getByRole('button', { name: 'MCP' }).click()
  const drawerBody = drawer(page)
  await expect(drawerBody.getByLabel('Server URL')).toBeVisible()

  await drawerBody.getByLabel('Server URL').fill('https://mcp.example.com/mcp')
  await drawerBody.getByLabel('Bearer token').fill('secret-token')

  // The panel shows the whole .mcp.rostudio.json, token included, ready to copy.
  const file = drawerBody.getByLabel('.mcp.rostudio.json')
  const written = JSON.parse(await file.inputValue()) as {
    mcpServers: { rostudio: { type: string; url: string; headers: { Authorization: string } } }
  }
  expect(written.mcpServers.rostudio.type).toBe('http')
  expect(written.mcpServers.rostudio.url).toBe('https://mcp.example.com/mcp')
  expect(written.mcpServers.rostudio.headers.Authorization).toBe('Bearer secret-token')

  // The settings belong to the place: a reload brings them back.
  await closePanel(page)
  await page.reload()
  await page.getByRole('button', { name: /^Place 1/ }).click()
  await openPanel(page, 'Explorer')
  await drawer(page).getByRole('button', { name: 'MCP' }).click()
  await expect(drawer(page).getByLabel('Server URL')).toHaveValue('https://mcp.example.com/mcp')
  await expect(drawer(page).getByLabel('Bearer token')).toHaveValue('secret-token')
})

test('dragging each handle edits the part on that axis and undoes in one step', async ({
  page,
}) => {
  // Seven handle drags on a slow runner: give this one its own budget.
  test.setTimeout(420_000)
  await newPlaceWithBlock(page)
  await selectBlockOne(page)

  const before = (await savedParts(page))[0]
  const centre: Vec3Tuple = [before.position[0], before.position[1], before.position[2]]
  const half: Vec3Tuple = [before.size[0] / 2, before.size[1] / 2, before.size[2] / 2]
  const box = await canvasBox(page)
  const axes = [0, 1, 2] as const

  // Move: every arrow slides the part along its own axis, snapped to 4 studs.
  await page.getByRole('button', { name: 'Move', exact: true }).click()
  for (const axis of axes) {
    await dragHandle(
      page,
      axisPoint(centre, half, axis, 'move', 0, box),
      axisPoint(centre, half, axis, 'move', 12, box),
    )
    const moved = (await savedParts(page))[0]
    expect(moved.position[axis]).toBeGreaterThan(before.position[axis])
    expect((moved.position[axis] - before.position[axis]) % 4).toBe(0)
    for (const other of axes.filter((value) => value !== axis)) {
      expect(moved.position[other]).toBe(before.position[other])
    }
    expect(moved.size).toEqual(before.size)
    expect(moved.rotation).toEqual(before.rotation)
    await expectOneStep(page, before, moved)
  }

  // Scale: the cube sits on the face, so dragging out 6 studs grows it by 12.
  await page.getByRole('button', { name: 'Scale', exact: true }).click()
  for (const axis of axes) {
    await dragHandle(
      page,
      axisPoint(centre, half, axis, 'scale', 0, box),
      axisPoint(centre, half, axis, 'scale', 6, box),
    )
    const scaled = (await savedParts(page))[0]
    expect(scaled.size[axis]).toBeGreaterThan(before.size[axis])
    expect((scaled.size[axis] - before.size[axis]) % 4).toBe(0)
    for (const other of axes.filter((value) => value !== axis)) {
      expect(scaled.size[other]).toBe(before.size[other])
    }
    await expectOneStep(page, before, scaled)
  }

  // Rotate: dragging the ring a quarter turn snaps to 90°.
  await page.getByRole('button', { name: 'Rotate', exact: true }).click()
  await dragHandle(page, ringPoint(centre, half, box, 90), ringPoint(centre, half, box, 180))
  const turned = (await savedParts(page))[0]
  expect(Math.abs(turned.rotation[1])).toBe(90)
  expect([turned.rotation[0], turned.rotation[2]]).toEqual([0, 0])
  expect(turned.size).toEqual(before.size)
  expect(turned.position).toEqual(before.position)
  await expectOneStep(page, before, turned)
})

test('a mistyped size is one undoable step, in the field and in the view', async ({ page }) => {
  await newPlaceWithBlock(page)
  await selectBlockOne(page)

  const before = (await savedParts(page))[0]
  expect(before.size).toEqual([4, 4, 4])
  const box = await canvasBox(page)
  // The drawer covers the whole view at phone size, so the view is only
  // comparable with the panel closed.
  await captureFrame(page, 'before')

  await openPanel(page, 'Properties')
  const sizeX = page.locator('.prop-input').nth(3)
  await expect(sizeX).toHaveValue('4')

  // Type a wrong size, keystroke by keystroke rather than in one go.
  await sizeX.click()
  await sizeX.press('Control+a')
  await sizeX.pressSequentially('36')
  await expect.poll(async () => (await savedParts(page))[0].size[0]).toBe(36)
  await expect(sizeX).toHaveValue('36')
  await closePanel(page)
  await captureFrame(page, 'wrong')
  expect(await frameDiff(page, 'before', 'wrong', box)).toBeGreaterThan(2000)

  // One undo takes the whole edit back, in the field and in the view.
  await undo(page).click()
  expect((await savedParts(page))[0].size).toEqual(before.size)
  await openPanel(page, 'Properties')
  await expect(page.locator('.prop-input').nth(3)).toHaveValue('4')
  await closePanel(page)
  await captureFrame(page, 'restored')
  expect(await frameDiff(page, 'before', 'restored', box)).toBeLessThan(400)

  // One redo puts the mistyped size back.
  await redo(page).click()
  expect((await savedParts(page))[0].size[0]).toBe(36)
  await openPanel(page, 'Properties')
  await expect(page.locator('.prop-input').nth(3)).toHaveValue('36')
  await closePanel(page)
  await captureFrame(page, 'reapplied')
  expect(await frameDiff(page, 'wrong', 'reapplied', box)).toBeLessThan(400)
})

test('a multi-selection edits together, copy and paste is one step, and the camera jumps between views', async ({
  page,
}) => {
  await newPlaceWithBlock(page)

  // A second part, so there is something to select besides Block 1.
  await page.getByRole('button', { name: 'Insert part' }).click()
  await page.getByRole('button', { name: /^Corner wedge/ }).click()
  await page.mouse.click(300, 470)
  await expect.poll(async () => (await savedParts(page)).length).toBe(2)

  const inserted = await savedParts(page)
  expect(inserted.map((part) => part.shape)).toEqual(['block', 'cornerWedge'])
  expect(inserted.every((part) => part.material === 'SmoothPlastic')).toBe(true)

  // Multi turns taps into additions, so both parts are selected at once. The
  // part just inserted is already selected, so its row is tapped first to clear
  // the selection and then again to add it to Block 1.
  await page.getByRole('button', { name: 'Multi' }).click()
  await openPanel(page, 'Explorer')
  await drawer(page).getByRole('button', { name: /^Corner wedge 1/ }).click()
  await drawer(page).getByRole('button', { name: /^Block 1/ }).click()
  await drawer(page).getByRole('button', { name: /^Corner wedge 1/ }).click()
  await openPanel(page, 'Properties')
  await expect(page.locator('.prop-name')).toHaveText('2 parts selected')

  // Material and colour go to the whole selection, not just one part.
  await page.getByRole('button', { name: 'Neon' }).click()
  await expect
    .poll(async () => (await savedParts(page)).map((part) => part.material))
    .toEqual(['Neon', 'Neon'])
  await page.getByRole('button', { name: 'Bright red' }).click()
  await expect
    .poll(async () => (await savedParts(page)).map((part) => part.color))
    .toEqual(['#c4281c', '#c4281c'])
  await closePanel(page)

  // Copy then Paste adds a copy of both parts, and one undo takes it back.
  await page.getByRole('button', { name: 'Copy', exact: true }).click()
  await page.getByRole('button', { name: 'Paste', exact: true }).click()
  await expect.poll(async () => (await savedParts(page)).length).toBe(4)
  await undo(page).click()
  await expect.poll(async () => (await savedParts(page)).length).toBe(2)
  await redo(page).click()
  await expect.poll(async () => (await savedParts(page)).length).toBe(4)

  // The camera buttons reframe the view, which shows up in the canvas pixels.
  const box = await canvasBox(page)
  await captureFrame(page, 'before-view')
  await page.getByRole('button', { name: 'Top view' }).click()
  await page.waitForTimeout(900)
  await captureFrame(page, 'top-view')
  expect(await frameDiff(page, 'before-view', 'top-view', box)).toBeGreaterThan(2000)
  await page.getByRole('button', { name: 'Isometric view' }).click()
  await page.waitForTimeout(900)
  await captureFrame(page, 'iso-view')
  expect(await frameDiff(page, 'top-view', 'iso-view', box)).toBeGreaterThan(2000)
})

// ---------- focus, thumbnails and export tokens ----------

/**
 * Counts strongly red pixels in a region of a captured frame, and where their
 * centre of mass sits across the canvas, as fractions from 0 to 1.
 */
async function redPixels(
  page: Page,
  frame: string,
  box: { x: number; y: number; w: number; h: number },
  region: { x0: number; y0: number; x1: number; y1: number } = { x0: 0, y0: 0, x1: 1, y1: 1 },
) {
  return page.evaluate(
    ({ frame, box, region }) => {
      const frames = (window as unknown as { __frames: Record<string, ImageData> }).__frames
      const image = frames[frame]
      const ratio = image.width / window.innerWidth
      const x0 = Math.round((box.x + box.w * region.x0) * ratio)
      const x1 = Math.round((box.x + box.w * region.x1) * ratio)
      const y0 = Math.round((box.y + box.h * region.y0) * ratio)
      const y1 = Math.round((box.y + box.h * region.y1) * ratio)
      let count = 0
      let sumX = 0
      let sumY = 0
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          const i = (y * image.width + x) * 4
          const r = image.data[i]
          const g = image.data[i + 1]
          const b = image.data[i + 2]
          if (r > 90 && r > g * 1.9 && r > b * 1.9) {
            count += 1
            sumX += x
            sumY += y
          }
        }
      }
      return {
        count,
        cx: count === 0 ? NaN : (sumX / count - x0) / (x1 - x0),
        cy: count === 0 ? NaN : (sumY / count - y0) / (y1 - y0),
      }
    },
    { frame, box, region },
  )
}

test('Focus frames one part, then the group', async ({ page }) => {
  await newPlaceWithBlock(page)
  await page.getByRole('button', { name: 'Select', exact: true }).click()

  // Colour it red and shove it far away, so it is small and easy to spot.
  await openPanel(page, 'Properties')
  await page.getByRole('button', { name: 'Bright red' }).click()
  await page.locator('.prop-input').nth(0).fill('200')
  await expect.poll(async () => (await savedParts(page))[0].position[0]).toBe(200)
  await closePanel(page)

  const box = await canvasBox(page)
  await captureFrame(page, 'far-away')
  const far = await redPixels(page, 'far-away', box)
  expect(far.count).toBeLessThan(1500)

  // Focus brings it into shot, filling a good part of the view.
  await page.getByRole('button', { name: 'Focus camera' }).click()
  await page.waitForTimeout(900)
  await captureFrame(page, 'focused')
  const focused = await redPixels(page, 'focused', box)
  expect(focused.count).toBeGreaterThan(far.count + 4000)
  // Framed means the part sits in the middle of the view, not near an edge.
  expect(Math.abs(focused.cx - 0.5)).toBeLessThan(0.2)
  expect(Math.abs(focused.cy - 0.5)).toBeLessThan(0.2)

  // Two big parts 24 studs apart: focusing the pair has to fit both of them,
  // which a single-part framing cannot do.
  const size = async (height: number) => {
    for (const [index, value] of [12, height, 12].entries()) {
      await page.locator('.prop-input').nth(3 + index).fill(String(value))
    }
  }
  await openPanel(page, 'Properties')
  await size(12)
  await page.locator('.prop-input').nth(0).fill('-12')
  await page.locator('.prop-input').nth(2).fill('0')
  await closePanel(page)

  // A duplicate carries the same size and colour; move it across the origin.
  await page.getByRole('button', { name: 'Duplicate' }).click()
  await expect.poll(async () => (await savedParts(page)).length).toBe(2)
  await openPanel(page, 'Properties')
  await page.locator('.prop-input').nth(0).fill('12')
  await page.locator('.prop-input').nth(2).fill('0')
  await closePanel(page)

  // Both parts: the freshly inserted one is selected, so its partner's row
  // is the only tap needed in multi mode.
  await page.getByRole('button', { name: 'Multi' }).click()
  await openPanel(page, 'Explorer')
  await drawer(page).getByRole('button', { name: /^Block 1/ }).click()
  await closePanel(page)
  expect(await savedParts(page)).toHaveLength(2)
  await page.getByRole('button', { name: 'Focus camera' }).click()
  await page.waitForTimeout(900)
  await captureFrame(page, 'group')
  const left = await redPixels(page, 'group', box, { x0: 0, y0: 0, x1: 0.5, y1: 1 })
  const right = await redPixels(page, 'group', box, { x0: 0.5, y0: 0, x1: 1, y1: 1 })
  expect(left.count).toBeGreaterThan(200)
  expect(right.count).toBeGreaterThan(200)

})

test('Focus frames the whole build when nothing is selected', async ({ page }) => {
  await newPlaceWithBlock(page)
  await page.getByRole('button', { name: 'Select', exact: true }).click()

  // A red block far off the middle, so framing the build has work to do.
  await openPanel(page, 'Properties')
  await page.getByRole('button', { name: 'Bright red' }).click()
  await page.locator('.prop-input').nth(0).fill('200')
  await expect.poll(async () => (await savedParts(page))[0].position[0]).toBe(200)
  await closePanel(page)

  // Look down and zoom right out, so re-framing has real work to do.
  const box = await canvasBox(page)
  await page.getByRole('button', { name: 'Top view' }).click()
  await page.waitForTimeout(600)
  await page.mouse.move(195, 500)
  await page.mouse.wheel(0, 1600)
  await page.waitForTimeout(900)

  // A tap on the sky clears the selection, which the hint confirms.
  await page.mouse.click(200, 240)
  await expect(page.locator('.hint')).toContainText('Drag to orbit')

  await captureFrame(page, 'zoomed-out')
  await page.getByRole('button', { name: 'Focus camera' }).click()
  await page.waitForTimeout(900)
  await captureFrame(page, 'framed-all')
  expect(await frameDiff(page, 'zoomed-out', 'framed-all', box)).toBeGreaterThan(2000)
  expect((await redPixels(page, 'framed-all', box)).count).toBeGreaterThan(300)
})

test('Focus leaves an empty place alone', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /New place/ }).click()
  await page.getByRole('button', { name: /^Empty/ }).click()
  await expect(page.getByRole('button', { name: 'Publish' })).toBeVisible()

  const box = await canvasBox(page)
  await captureFrame(page, 'empty-before')
  await page.getByRole('button', { name: 'Focus camera' }).click()
  await page.waitForTimeout(800)
  await captureFrame(page, 'empty-after')
  // Nothing to frame: the camera must not jump somewhere arbitrary.
  expect(await frameDiff(page, 'empty-before', 'empty-after', box)).toBeLessThan(400)
})

test('leaving a place stores a thumbnail the list and the publish sheet show', async ({ page }) => {
  await newPlaceWithBlock(page)
  await page.getByRole('button', { name: 'Select', exact: true }).click()
  await openPanel(page, 'Properties')
  await page.getByRole('button', { name: 'Bright red' }).click()
  await closePanel(page)

  await page.getByRole('button', { name: 'Back to places' }).click()
  await expect(page.getByRole('button', { name: /New place/ })).toBeVisible()

  const thumbnail = await page.evaluate(() => {
    const raw = localStorage.getItem('rostudio.projects.v1')
    const projects = raw ? (JSON.parse(raw) as { thumbnail?: string }[]) : []
    return projects[0]?.thumbnail ?? ''
  })
  expect(thumbnail.startsWith('data:image/jpeg;base64,')).toBe(true)
  expect(thumbnail.length).toBeGreaterThan(4000)

  // It has to be a picture of the place, not a flat or empty frame.
  const colours = await page.evaluate(async (src) => {
    const image = new Image()
    image.src = src
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')
    if (!context) return 0
    context.drawImage(image, 0, 0)
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data
    const seen = new Set<number>()
    for (let i = 0; i < data.length; i += 4 * 5) {
      seen.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2])
    }
    return seen.size
  }, thumbnail)
  expect(colours).toBeGreaterThan(50)

  // The places list draws it, and the publish sheet previews it.
  const listStyle = await page
    .locator('.recent-thumb')
    .first()
    .evaluate((element) => getComputedStyle(element).backgroundImage)
  expect(listStyle).toContain('data:image/jpeg')

  await page.getByRole('button', { name: /^Place 1/ }).click()
  await page.getByRole('button', { name: 'Publish' }).click()
  const preview = page.locator('img.sheet-thumb')
  await expect(preview).toBeVisible()
  expect(await preview.getAttribute('src')).toBe(thumbnail)
  expect(await preview.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(100)
  await page.getByRole('button', { name: 'Close', exact: true }).click()

  // A later visit replaces the shot instead of keeping the old one.
  await page.getByRole('button', { name: 'Top view' }).click()
  await page.waitForTimeout(900)
  await page.getByRole('button', { name: 'Back to places' }).click()
  await expect(page.getByRole('button', { name: /New place/ })).toBeVisible()
  const second = await page.evaluate(() => {
    const raw = localStorage.getItem('rostudio.projects.v1')
    const projects = raw ? (JSON.parse(raw) as { thumbnail?: string }[]) : []
    return projects[0]?.thumbnail ?? ''
  })
  expect(second.startsWith('data:image/jpeg;base64,')).toBe(true)
  expect(second).not.toBe(thumbnail)
})

test('the .rbxlx export carries every shape and material', () => {
  const project: Project = {
    id: 'export-test',
    name: 'Export test',
    template: 'baseplate',
    updatedAt: 0,
    parts: [
      {
        id: 'pane',
        name: 'Pane',
        shape: 'block',
        position: [0, 10, 0],
        size: [10, 20, 4],
        rotation: [0, 0, 0],
        color: '#0d69ac',
        material: 'Glass',
      },
      {
        id: 'ball',
        name: 'Ball',
        shape: 'sphere',
        position: [0, 6, 0],
        size: [12, 12, 12],
        rotation: [0, 0, 0],
        color: '#f2f3f3',
        material: 'Metal',
      },
      {
        id: 'glow',
        name: 'Glow',
        shape: 'cornerWedge',
        position: [0, 2, 0],
        size: [4, 4, 4],
        rotation: [0, 90, 0],
        color: '#e68aa4',
        material: 'Neon',
      },
    ],
  }

  const xml = placeToRbxlx(project)
  // The baseplate is a Part as well, so the file holds four Part items.
  expect(xml.match(/<Item class="Part"/g)).toHaveLength(4)
  expect(xml).toContain('<string name="Name">Pane</string>')
  expect(xml).toContain('<string name="Name">Ball</string>')
  expect(xml).toContain('<string name="Name">Glow</string>')
  expect(xml).toContain('<token name="Material">1568</token>') // Glass
  expect(xml).toContain('<token name="Material">1088</token>') // Metal
  expect(xml).toContain('<token name="Material">288</token>') // Neon
  expect(xml).toContain('<token name="shape">4</token>') // CornerWedge
  expect(xml).toContain('<float name="Transparency">0.35</float>') // Glass is see-through
})

test('a turned part covers its turned box when the camera frames it', () => {
  // A plank 64 studs long, given a quarter turn: its shadow swaps X and Z.
  const turned = partShadow([4, 4, 64], [0, 90, 0])
  expect(turned[0]).toBeCloseTo(32, 5)
  expect(turned[1]).toBeCloseTo(2, 5)
  expect(turned[2]).toBeCloseTo(2, 5)
  // Unturned, the same plank is thin across X and long across Z.
  expect(partShadow([4, 4, 64], [0, 0, 0]).map((value) => Math.round(value))).toEqual([2, 2, 32])
  // A half turn is the same shadow as no turn at all.
  expect(partShadow([10, 4, 6], [0, 180, 0]).map((value) => Math.round(value))).toEqual([5, 2, 3])
})

test('Focus frames a turned part by the box it really covers', async ({ page }) => {
  await newPlaceWithBlock(page)
  await page.getByRole('button', { name: 'Select', exact: true }).click()

  type Edit = {
    colour?: string
    size?: [number, number, number]
    position?: [number | null, number | null, number | null]
  }

  /** Colour, size and position in one visit to the Properties drawer. */
  const edit = async ({ colour, size, position }: Edit) => {
    await openPanel(page, 'Properties')
    if (colour) await page.getByRole('button', { name: colour }).click()
    if (size) {
      for (const [index, value] of size.entries()) {
        await page.locator('.prop-input').nth(3 + index).fill(String(value))
      }
    }
    if (position) {
      for (const [index, value] of position.entries()) {
        if (value === null) continue
        await page.locator('.prop-input').nth(index).fill(String(value))
      }
    }
    await closePanel(page)
  }

  // Block 1: a 64-stud plank along Z, then turned so it lies along X instead.
  await edit({ colour: 'Bright blue', size: [4, 4, 64], position: [0, null, 0] })
  await page.getByRole('button', { name: 'Rotate', exact: true }).click()
  await page.getByRole('button', { name: 'Rotate 90 degrees right' }).click()
  await expect.poll(async () => (await savedParts(page))[0].rotation[1]).toBe(90)
  await page.getByRole('button', { name: 'Select', exact: true }).click()

  // Block 2: a yellow cube 40 studs right, which stretches the group's box.
  await page.getByRole('button', { name: 'Duplicate' }).click()
  await edit({ colour: 'Bright yellow', size: [4, 4, 4], position: [40, null, 0] })

  // Block 3: a red cube resting on the plank at the true centre of the group,
  // so its pixels show where Focus actually aimed the camera.
  await page.getByRole('button', { name: 'Duplicate' }).click()
  await edit({ colour: 'Bright red', size: [6, 6, 6], position: [5, 7, 0] })

  // All three: the red cube is still selected, so two row taps finish the set.
  await page.getByRole('button', { name: 'Multi' }).click()
  await openPanel(page, 'Explorer')
  await drawer(page).getByRole('button', { name: /^Block 1/ }).click()
  await drawer(page).getByRole('button', { name: /^Block 2/ }).click()
  await closePanel(page)
  expect(await savedParts(page)).toHaveLength(3)

  const box = await canvasBox(page)
  await page.getByRole('button', { name: 'Focus camera' }).click()
  await page.waitForTimeout(1000)
  await captureFrame(page, 'turned-group')
  const marker = await redPixels(page, 'turned-group', box)
  expect(marker.count).toBeGreaterThan(200)
  // The turned plank reaches 32 studs along X, so the group's box runs from
  // -32 to 42 and is centred at x = 5 -- exactly where the red cube sits.
  // Framing built from the unturned plank would aim at x = 20 and put the
  // cube a sixth of the screen off centre.
  expect(Math.abs(marker.cx - 0.5)).toBeLessThan(0.06)
})

// ---------- building on surfaces ----------

test('A tap on a turned support stacks flush on its top face', async ({ page }) => {
  await newPlaceWithBlock(page)
  await selectBlockOne(page)

  // Block 1 becomes a 20-stud plank, turned so it lies along X: it then covers
  // x +-10 and z +-2 with its top at y = 4. Unturned it would cover z +-10.
  await openPanel(page, 'Properties')
  await page.locator('.prop-input').nth(3).fill('4')
  await page.locator('.prop-input').nth(4).fill('4')
  await page.locator('.prop-input').nth(5).fill('20')
  await page.locator('.prop-input').nth(0).fill('0')
  await page.locator('.prop-input').nth(2).fill('0')
  await closePanel(page)
  await page.getByRole('button', { name: 'Rotate', exact: true }).click()
  await page.getByRole('button', { name: 'Rotate 90 degrees right' }).click()
  await expect.poll(async () => (await savedParts(page))[0].rotation[1]).toBe(90)
  await page.getByRole('button', { name: 'Select', exact: true }).click()

  const box = await canvasBox(page)
  await page.getByRole('button', { name: 'Insert part' }).click()
  await page.getByRole('button', { name: /^Block/ }).click()

  // Tap the turned plank's top face well off centre, where only the turned
  // footprint reaches.
  const tap = project([-6, 4, 0], box)
  await page.mouse.click(tap.x, tap.y)
  await expect.poll(async () => (await savedParts(page)).length).toBe(2)
  const [, placed] = await savedParts(page)
  // Flush: the bottom sits on the face at y = 4 rather than sinking to the
  // plate, and it lands 6 studs out on the turned plank instead of being
  // pulled to the centre the unturned size would allow.
  expect(placed.position[1]).toBe(6)
  expect(Math.abs(placed.position[0] + 6)).toBeLessThan(0.01)
  expect(Math.abs(placed.position[2])).toBeLessThan(0.01)
  expect(Math.abs(placed.position[0]) + placed.size[0] / 2).toBeLessThanOrEqual(10)
  expect(Math.abs(placed.position[2]) + placed.size[2] / 2).toBeLessThanOrEqual(2)

  // Drag along the same face, past where it ends: the run lays flush
  // neighbours and stops at the edge (x 10) instead of hanging off it.
  const from = project([-2, 4, 0], box)
  const to = project([24, 4, 0], box)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let step = 1; step <= 8; step += 1) {
    await page.mouse.move(from.x + ((to.x - from.x) * step) / 8, from.y + ((to.y - from.y) * step) / 8)
  }
  await page.mouse.up()
  await expect.poll(async () => (await savedParts(page)).length).toBe(5)
  const run = (await savedParts(page)).slice(2)
  expect(run.map((part) => part.position[0]).sort((a, b) => a - b)).toEqual([-2, 2, 6])
  for (const part of run) {
    expect(part.position[1]).toBe(6)
    expect(part.size).toEqual([4, 4, 4])
    expect(Math.abs(part.position[0]) + part.size[0] / 2).toBeLessThanOrEqual(10)
  }
  for (let index = 1; index < run.length; index += 1) {
    const gap = Math.abs(run[index].position[0] - run[index - 1].position[0]) - 4
    expect(Math.abs(gap)).toBeLessThan(1e-6)
  }
})

test('A drag across the plate lays a gap-free run of parts', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /New place/ }).click()
  await page.getByRole('button', { name: /^Baseplate/ }).click()
  await expect(page.getByRole('button', { name: 'Publish' })).toBeVisible()
  await page.getByRole('button', { name: 'Insert part' }).click()
  await page.getByRole('button', { name: /^Block/ }).click()

  const box = await canvasBox(page)
  const from = project([-6, 0, 0], box)
  const to = project([18, 0, 0], box)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let step = 1; step <= 8; step += 1) {
    await page.mouse.move(from.x + ((to.x - from.x) * step) / 8, from.y + ((to.y - from.y) * step) / 8)
  }
  await page.mouse.up()

  // One drag is one run of parts, every 4 studs along X.
  await expect.poll(async () => (await savedParts(page)).length).toBe(7)
  const parts = await savedParts(page)
  const xs = parts.map((part) => part.position[0]).sort((a, b) => a - b)
  expect(xs).toEqual([-6, -2, 2, 6, 10, 14, 18])
  for (const part of parts) {
    expect(part.position[1]).toBe(2)
    expect(part.size).toEqual([4, 4, 4])
    // One row: every part shares the first one's lane.
    expect(part.position[2]).toBe(parts[0].position[2])
  }
  for (let index = 1; index < xs.length; index += 1) {
    expect(Math.abs(xs[index] - xs[index - 1] - 4)).toBeLessThan(1e-6)
  }
})

test('A drag over a part already on the plate keeps one flat row', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /New place/ }).click()
  await page.getByRole('button', { name: /^Baseplate/ }).click()
  await expect(page.getByRole('button', { name: 'Publish' })).toBeVisible()
  await page.getByRole('button', { name: 'Insert part' }).click()
  await page.getByRole('button', { name: /^Block/ }).click()

  const box = await canvasBox(page)
  // One part already standing where the row is about to pass.
  const seat = project([2, 0, 0], box)
  await page.mouse.click(seat.x, seat.y)
  await expect.poll(async () => (await savedParts(page)).length).toBe(1)

  // Drag the row through it: it must step over that part, not duplicate it.
  const from = project([-6, 0, 0], box)
  const to = project([6, 0, 0], box)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let step = 1; step <= 8; step += 1) {
    await page.mouse.move(from.x + ((to.x - from.x) * step) / 8, from.y + ((to.y - from.y) * step) / 8)
  }
  await page.mouse.up()

  await expect.poll(async () => (await savedParts(page)).length).toBe(4)
  const parts = await savedParts(page)
  const xs = parts.map((part) => part.position[0]).sort((a, b) => a - b)
  expect(xs).toEqual([-6, -2, 2, 6])
  for (const part of parts) {
    // Flat: every part, the one that was already there included, stays on the
    // plate; nothing got stacked into a tower.
    expect(part.position[1]).toBe(2)
    expect(part.position[2]).toBe(parts[0].position[2])
  }
  // No cell holds two parts, so the existing one is untouched and unoverlapped.
  expect(new Set(parts.map((part) => `${part.position[0]}/${part.position[2]}`)).size).toBe(4)
  for (let index = 1; index < xs.length; index += 1) {
    expect(Math.abs(xs[index] - xs[index - 1] - 4)).toBeLessThan(1e-6)
  }
})

test('A tap on a side face still places on the ground beneath it', async ({ page }) => {
  await newPlaceWithBlock(page)
  await selectBlockOne(page)
  // Pin the block to a known cell so its side face is where projection says.
  await openPanel(page, 'Properties')
  await page.locator('.prop-input').nth(0).fill('0')
  await page.locator('.prop-input').nth(2).fill('0')
  await closePanel(page)
  const box = await canvasBox(page)
  await page.getByRole('button', { name: 'Insert part' }).click()
  await page.getByRole('button', { name: /^Block/ }).click()

  // The centre of its +Z side face: a face you cannot stand a part on.
  const tap = project([-1, 2, 2], box)
  await page.mouse.click(tap.x, tap.y)
  await expect.poll(async () => (await savedParts(page)).length).toBe(2)
  const [, placed] = await savedParts(page)
  // As before surfaces existed, the tap drops the part on the plate under that
  // face rather than stacking it on the block.
  expect(placed.position[1]).toBe(2)
  const ground = groundUnder(tap, box)
  expect(placed.position[0]).toBe(snapCell(ground.x))
  expect(placed.position[2]).toBe(snapCell(ground.z))
})

test('A drag across the plate fills a rectangle of parts', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /New place/ }).click()
  await page.getByRole('button', { name: /^Baseplate/ }).click()
  await expect(page.getByRole('button', { name: 'Publish' })).toBeVisible()
  await page.getByRole('button', { name: 'Insert part' }).click()
  await page.getByRole('button', { name: /^Block/ }).click()

  const box = await canvasBox(page)
  // Corner to corner, half a part past each edge so both spans are unambiguous:
  // 14 studs across and 10 deep is four parts by three.
  const from = project([-6, 0, -6], box)
  const to = project([8, 0, 4], box)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let step = 1; step <= 8; step += 1) {
    await page.mouse.move(from.x + ((to.x - from.x) * step) / 8, from.y + ((to.y - from.y) * step) / 8)
  }
  await page.mouse.up()

  // Four parts across and three deep: a filled block, not a single row.
  await expect.poll(async () => (await savedParts(page)).length).toBe(12)
  const parts = await savedParts(page)
  const xs = [...new Set(parts.map((part) => part.position[0]))].sort((a, b) => a - b)
  const zs = [...new Set(parts.map((part) => part.position[2]))].sort((a, b) => a - b)
  expect(xs).toEqual([-6, -2, 2, 6])
  expect(zs).toEqual([-6, -2, 2])

  // Every cell of that block exactly once: flat, gap-free, nothing duplicated.
  const covered = parts.map((part) => `${part.position[0]}/${part.position[2]}`)
  expect([...covered].sort()).toEqual([-6, -2, 2].flatMap((z) => [-6, -2, 2, 6].map((x) => `${x}/${z}`)).sort())
  expect(new Set(covered).size).toBe(12)
  for (const part of parts) expect(part.position[1]).toBe(2)
  for (let index = 1; index < xs.length; index += 1) {
    expect(Math.abs(xs[index] - xs[index - 1] - 4)).toBeLessThan(1e-6)
  }
  for (let index = 1; index < zs.length; index += 1) {
    expect(Math.abs(zs[index] - zs[index - 1] - 4)).toBeLessThan(1e-6)
  }
})

test('A drag previews the area it will fill before the finger lifts', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /New place/ }).click()
  await page.getByRole('button', { name: /^Baseplate/ }).click()
  await expect(page.getByRole('button', { name: 'Publish' })).toBeVisible()
  await page.getByRole('button', { name: 'Insert part' }).click()
  await page.getByRole('button', { name: /^Block/ }).click()

  const box = await canvasBox(page)
  const from = project([-6, 0, -6], box)
  const to = project([8, 0, 4], box)
  const badge = page.locator('.fillcount')
  await expect(badge).toHaveCount(0)

  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let step = 1; step <= 8; step += 1) {
    await page.mouse.move(from.x + ((to.x - from.x) * step) / 8, from.y + ((to.y - from.y) * step) / 8)
  }

  // Finger still down: the area is counted on screen, and nothing has landed.
  await expect(badge).toHaveText('12 parts')
  expect((await savedParts(page)).length).toBe(0)

  // What the preview promised is what the release lays, and the count goes away.
  await page.mouse.up()
  await expect(badge).toHaveCount(0)
  await expect.poll(async () => (await savedParts(page)).length).toBe(12)
})

/** Presses at one page point, drags to another in small steps, then lifts. */
async function swipe(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let step = 1; step <= 8; step += 1) {
    await page.mouse.move(from.x + ((to.x - from.x) * step) / 8, from.y + ((to.y - from.y) * step) / 8)
  }
  await page.mouse.up()
}

test('A Delete swipe ghosts the parts it covers, erases them in one step, and undoes in one', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: /New place/ }).click()
  await page.getByRole('button', { name: /^Baseplate/ }).click()
  await expect(page.getByRole('button', { name: 'Publish' })).toBeVisible()
  await page.getByRole('button', { name: 'Insert part' }).click()
  await page.getByRole('button', { name: /^Block/ }).click()

  const box = await canvasBox(page)
  // The same four by three block of parts the fill tests build.
  await swipe(page, project([-6, 0, -6], box), project([8, 0, 4], box))
  await expect.poll(async () => (await savedParts(page)).length).toBe(12)

  // A tap on the empty sky clears the selection, so pressing Delete starts the
  // tool without taking the fill it left selected.
  await page.getByRole('button', { name: 'Select', exact: true }).click()
  await page.mouse.click(box.x + box.w / 2, box.y + 30)
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Delete', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )

  // Swipe from the empty plate in front over four parts of the block: the
  // finger is still down and nothing has gone.
  const badge = page.locator('.fillcount')
  await expect(badge).toHaveCount(0)
  const from = project([14, 0, 10], box)
  const to = project([0, 0, -4], box)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let step = 1; step <= 8; step += 1) {
    await page.mouse.move(from.x + ((to.x - from.x) * step) / 8, from.y + ((to.y - from.y) * step) / 8)
  }
  await expect(badge).toHaveText('Erase 4 parts')
  expect((await savedParts(page)).length).toBe(12)
  await page.mouse.up()

  // The four ghosted parts went, and the other eight stay.
  await expect(badge).toHaveCount(0)
  await expect.poll(async () => (await savedParts(page)).length).toBe(8)
  const left = await savedParts(page)
  expect(left.some((part) => part.position[0] > 0 && part.position[2] > -6)).toBe(false)
  expect(left.filter((part) => part.position[2] === -6)).toHaveLength(4)

  // One undo brings the whole swipe back; one redo takes it away again.
  await undo(page).click()
  await expect.poll(async () => (await savedParts(page)).length).toBe(12)
  await redo(page).click()
  await expect.poll(async () => (await savedParts(page)).length).toBe(8)
  await undo(page).click()
  await expect.poll(async () => (await savedParts(page)).length).toBe(12)
})

test('A Delete swipe up a face erases the panel beside it and keeps the wall', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /New place/ }).click()
  await page.getByRole('button', { name: /^Baseplate/ }).click()
  await expect(page.getByRole('button', { name: 'Publish' })).toBeVisible()
  await page.getByRole('button', { name: 'Insert part' }).click()
  await page.getByRole('button', { name: /^Block/ }).click()

  const box = await canvasBox(page)
  // Three blocks stacked, so the face below the panel is free to start on.
  for (const height of [0, 4, 8]) {
    const tap = project([2, height, 2], box)
    await page.mouse.click(tap.x, tap.y)
    await expect.poll(async () => (await savedParts(page)).length).toBe(height / 4 + 1)
  }

  // Two parts built beside the +Z face, at the levels the erase swipe climbs.
  await swipe(page, project([2, 6, 4], box), project([2, 14, 4], box))
  await expect.poll(async () => (await savedParts(page)).length).toBe(5)

  // A tap on the empty sky clears the selection, then the same panel is swiped
  // away with the Delete tool.
  await page.getByRole('button', { name: 'Select', exact: true }).click()
  await page.mouse.click(box.x + box.w / 2, box.y + 30)
  await page.getByRole('button', { name: 'Delete', exact: true }).click()

  const from = project([2, 2, 4], box)
  const to = project([2, 14, 4], box)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let step = 1; step <= 8; step += 1) {
    await page.mouse.move(from.x + ((to.x - from.x) * step) / 8, from.y + ((to.y - from.y) * step) / 8)
  }
  await expect(page.locator('.fillcount')).toHaveText('Erase 2 parts')
  expect((await savedParts(page)).length).toBe(5)
  await page.mouse.up()

  // The panel beside the face went; the three blocks of the wall itself stay.
  await expect.poll(async () => (await savedParts(page)).length).toBe(3)
  const kept = await savedParts(page)
  expect(kept.every((part) => part.position[2] === 2)).toBe(true)
  expect(kept.map((part) => part.position[1]).sort((a, b) => a - b)).toEqual([2, 6, 10])

  // One undo puts the whole panel back.
  await undo(page).click()
  await expect.poll(async () => (await savedParts(page)).length).toBe(5)
})

test('A drag up a side face raises a column instead of a row on the ground', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /New place/ }).click()
  await page.getByRole('button', { name: /^Baseplate/ }).click()
  await expect(page.getByRole('button', { name: 'Publish' })).toBeVisible()
  await page.getByRole('button', { name: 'Insert part' }).click()
  await page.getByRole('button', { name: /^Block/ }).click()

  const box = await canvasBox(page)
  // A block at (2, 2, 2), a second stacked on it, and one in front of the lower one.
  const ground = project([2, 0, 2], box)
  await page.mouse.click(ground.x, ground.y)
  await expect.poll(async () => (await savedParts(page)).length).toBe(1)
  const stacked = project([2, 4, 2], box)
  await page.mouse.click(stacked.x, stacked.y)
  await expect.poll(async () => (await savedParts(page)).length).toBe(2)
  const front = project([2, 0, 6], box)
  await page.mouse.click(front.x, front.y)
  await expect.poll(async () => (await savedParts(page)).length).toBe(3)

  // Climb the part of the +Z face the front block leaves free.
  const from = project([2, 6, 4], box)
  const to = project([2, 14, 4], box)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let step = 1; step <= 8; step += 1) {
    await page.mouse.move(from.x + ((to.x - from.x) * step) / 8, from.y + ((to.y - from.y) * step) / 8)
  }

  // Three levels are climbed, and the one already standing is not laid again.
  await expect(page.locator('.fillcount')).toHaveText('2 parts')
  await page.mouse.up()
  await expect.poll(async () => (await savedParts(page)).length).toBe(5)

  const parts = await savedParts(page)
  const column = parts.filter((part) => part.position[0] === 2 && part.position[2] === 6)
  // One column beside the face, rising in steps of one part: the front block
  // at 2 is joined by the two new levels, not duplicated or stacked elsewhere.
  expect(column.map((part) => part.position[1]).sort((a, b) => a - b)).toEqual([2, 6, 10])
  expect(new Set(parts.map((part) => `${part.position[0]}/${part.position[1]}/${part.position[2]}`)).size).toBe(5)
})

test('A drag along a face widens the column into a panel', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /New place/ }).click()
  await page.getByRole('button', { name: /^Baseplate/ }).click()
  await expect(page.getByRole('button', { name: 'Publish' })).toBeVisible()
  await page.getByRole('button', { name: 'Insert part' }).click()
  await page.getByRole('button', { name: /^Block/ }).click()

  const box = await canvasBox(page)
  // One block on the plate, so the +Z face is free to build against.
  const ground = project([2, 0, 2], box)
  await page.mouse.click(ground.x, ground.y)
  await expect.poll(async () => (await savedParts(page)).length).toBe(1)

  // Climb the +Z face and slide along it: five studs sideways is a second
  // column, ten studs up is two parts high, so the drag holds a 2 x 2 panel.
  const from = project([2, 3, 4], box)
  const to = project([7, 10, 4], box)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let step = 1; step <= 8; step += 1) {
    await page.mouse.move(from.x + ((to.x - from.x) * step) / 8, from.y + ((to.y - from.y) * step) / 8)
  }

  // Finger still down: the whole panel is ghosted and counted, widest not just tall.
  await expect(page.locator('.fillcount')).toHaveText('4 parts')
  expect((await savedParts(page)).length).toBe(1)
  await page.mouse.up()
  await expect.poll(async () => (await savedParts(page)).length).toBe(5)

  const parts = await savedParts(page)
  const panel = parts.filter((part) => part.position[2] === 6)
  // Two columns beside the face, each rising a part at a time from the ground.
  expect([...new Set(panel.map((part) => part.position[0]))].sort((a, b) => a - b)).toEqual([2, 6])
  expect([...new Set(panel.map((part) => part.position[1]))].sort((a, b) => a - b)).toEqual([2, 6])
  expect(panel).toHaveLength(4)
  expect(new Set(panel.map((part) => `${part.position[0]}/${part.position[1]}`)).size).toBe(4)
  // Nothing is laid twice: the block the wall was built against is untouched.
  expect(new Set(parts.map((part) => `${part.position[0]}/${part.position[1]}/${part.position[2]}`)).size).toBe(5)
})

test('A sideways drag on a raised face floats the panel where the finger is', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /New place/ }).click()
  await page.getByRole('button', { name: /^Baseplate/ }).click()
  await expect(page.getByRole('button', { name: 'Publish' })).toBeVisible()
  await page.getByRole('button', { name: 'Insert part' }).click()
  await page.getByRole('button', { name: /^Block/ }).click()

  const box = await canvasBox(page)
  // Two blocks stacked, so the face is tall enough to touch well above the plate.
  const ground = project([2, 0, 2], box)
  await page.mouse.click(ground.x, ground.y)
  await expect.poll(async () => (await savedParts(page)).length).toBe(1)
  const top = project([2, 4, 2], box)
  await page.mouse.click(top.x, top.y)
  await expect.poll(async () => (await savedParts(page)).length).toBe(2)

  // Sideways along the upper block's +Z face, six studs up and no climb at all.
  const from = project([2, 6, 4], box)
  const to = project([7, 6, 4], box)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let step = 1; step <= 8; step += 1) {
    await page.mouse.move(from.x + ((to.x - from.x) * step) / 8, from.y + ((to.y - from.y) * step) / 8)
  }

  // Finger still down: two ghosts at the touched level, nothing saved yet.
  await expect(page.locator('.fillcount')).toHaveText('2 parts')
  expect((await savedParts(page)).length).toBe(2)
  await page.mouse.up()
  await expect.poll(async () => (await savedParts(page)).length).toBe(4)

  // The release lays exactly the two ghosts the preview showed, six studs up
  // beside the face, instead of a pair on the ground under it.
  const panel = (await savedParts(page)).filter((part) => part.position[2] === 6)
  expect(panel).toHaveLength(2)
  expect(panel.map((part) => part.position[1]).sort((a, b) => a - b)).toEqual([6, 6])
  expect(panel.map((part) => part.position[0]).sort((a, b) => a - b)).toEqual([2, 6])
})

test('A wall drag begun on the seam between two parts lines up with the part it touched', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /New place/ }).click()
  await page.getByRole('button', { name: /^Baseplate/ }).click()
  await expect(page.getByRole('button', { name: 'Publish' })).toBeVisible()
  await page.getByRole('button', { name: 'Insert part' }).click()
  await page.getByRole('button', { name: /^Block/ }).click()

  const box = await canvasBox(page)
  // Two 8-wide parts stand side by side and meet at x = 6: a seam that falls
  // between the 4-stud cells the wall builder snaps to.
  const first = project([2, 0, 2], box)
  await page.mouse.click(first.x, first.y)
  await expect.poll(async () => (await savedParts(page)).length).toBe(1)
  await setWidth(page, 'Block 1', 8)

  await page.getByRole('button', { name: 'Insert part' }).click()
  await page.getByRole('button', { name: /^Block/ }).click()
  const second = project([10, 0, 2], box)
  await page.mouse.click(second.x, second.y)
  await expect.poll(async () => (await savedParts(page)).length).toBe(2)
  await setWidth(page, 'Block 2', 8)

  await page.getByRole('button', { name: 'Insert part' }).click()
  await page.getByRole('button', { name: /^Block/ }).click()

  // The finger lands on the seam, half a stud inside the right part, and climbs
  // its +Z face, so the first column must line up with the right part.
  const from = project([6.5, 3, 4], box)
  const to = project([6.5, 10, 4], box)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let step = 1; step <= 8; step += 1) {
    await page.mouse.move(from.x + ((to.x - from.x) * step) / 8, from.y + ((to.y - from.y) * step) / 8)
  }

  // Finger still down: two ghosts at the level climbed, nothing saved yet.
  await expect(page.locator('.fillcount')).toHaveText('2 parts')
  expect((await savedParts(page)).length).toBe(2)
  await page.mouse.up()
  await expect.poll(async () => (await savedParts(page)).length).toBe(4)

  const panel = (await savedParts(page)).filter((part) => part.position[2] === 6)
  // The column sits in front of the part it was dragged on: flush with the seam
  // at x = 6 and covering x 6 to 10, never half over each neighbour.
  expect(panel).toHaveLength(2)
  expect(panel.map((part) => part.position[0])).toEqual([8, 8])
  expect(panel.map((part) => part.position[1]).sort((a, b) => a - b)).toEqual([2, 6])
  expect(new Set((await savedParts(page)).map((part) => `${part.position[0]}/${part.position[1]}/${part.position[2]}`)).size).toBe(4)
})

// ---------- textures, camera joystick and Play test ----------

test('textured materials paint parts, save with the place and build from words', async ({
  page,
}) => {
  await newPlaceWithBlock(page)
  const box = await canvasBox(page)
  await captureFrame(page, 'plastic-block')

  // Block 1 is selected after the insert; Brick is a new textured material.
  await openPanel(page, 'Properties')
  await page.getByRole('button', { name: 'Brick', exact: true }).click()
  await expect.poll(async () => (await savedParts(page))[0].material).toBe('Brick')
  await closePanel(page)
  await expect
    .poll(async () => {
      await captureFrame(page, 'brick-block')
      return frameDiff(page, 'plastic-block', 'brick-block', box)
    })
    .toBeGreaterThan(800)

  // The choice is kept with the place across a reload.
  await page.reload()
  await page.getByRole('button', { name: /^Place 1/ }).click()
  await expect.poll(async () => (await savedParts(page))[0].material).toBe('Brick')

  // The Insert sheet lists the textured materials, and plain words pick them.
  await page.getByRole('button', { name: 'Insert part' }).click()
  const sheet = page.getByRole('dialog', { name: 'Insert part' })
  await expect(sheet.getByRole('button', { name: 'Marble', exact: true })).toBeVisible()
  await sheet.getByLabel('Describe parts').fill('a blue marble block')
  await sheet.getByRole('button', { name: 'Build' }).click()
  await expect(sheet.getByRole('status')).toContainText('Marble')
  await expect.poll(async () => (await savedParts(page)).length).toBe(2)
  const built = (await savedParts(page))[1]
  expect(built.material).toBe('Marble')
  expect(built.color).toBe('#0d69ac')
})

test('the .rbxlx export carries every textured material token', () => {
  const tokens: [PartMaterial, string][] = [
    ['WoodPlanks', '528'],
    ['Marble', '784'],
    ['Slate', '800'],
    ['Concrete', '816'],
    ['Granite', '832'],
    ['Brick', '848'],
    ['Cobblestone', '880'],
    ['DiamondPlate', '1056'],
    ['Grass', '1280'],
    ['Sand', '1296'],
    ['Fabric', '1312'],
    ['Ice', '1536'],
  ]
  const project: Project = {
    id: 'textured-export',
    name: 'Textured export',
    template: 'empty',
    updatedAt: 0,
    parts: tokens.map(([material], index) => ({
      id: `part-${index}`,
      name: `${material} part`,
      shape: 'block',
      position: [0, 2, index * 6],
      size: [4, 4, 4],
      rotation: [0, 0, 0],
      color: '#a3a2a5',
      material,
    })),
  }
  const xml = placeToRbxlx(project)
  for (const [material, token] of tokens) {
    expect(xml, material).toContain(`<string name="Name">${material} part</string>`)
    expect(xml, material).toContain(`<token name="Material">${token}</token>`)
  }
  // Ice is slightly see-through, like Glass.
  expect(xml).toContain('<float name="Transparency">0.25</float>')
})

test('the camera joystick orbits the view and springs back on release', async ({ page }) => {
  await newPlaceWithBlock(page)
  const joystick = page.getByRole('group', { name: 'Camera joystick' })
  await expect(joystick).toBeVisible()
  const knob = joystick.locator('.joystick-knob')
  await expect(knob).toHaveAttribute('data-active', 'false')
  const box = await canvasBox(page)
  await captureFrame(page, 'joystick-before')

  const pad = await joystick.boundingBox()
  if (!pad) throw new Error('the camera joystick has no box')
  const cx = pad.x + pad.width / 2
  const cy = pad.y + pad.height / 2
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx + 28, cy - 18, { steps: 4 })
  await expect(knob).toHaveAttribute('data-active', 'true')
  await expect
    .poll(async () => {
      await captureFrame(page, 'joystick-held', false)
      return frameDiff(page, 'joystick-before', 'joystick-held', box)
    })
    .toBeGreaterThan(2000)

  await page.mouse.up()
  await expect(knob).toHaveAttribute('data-active', 'false')
  expect(await knob.evaluate((element) => (element as HTMLElement).style.transform)).toBe('')
})

test('the studio offers Front view and Reset camera, and shows the camera angle while the joystick moves', async ({
  page,
}) => {
  await newPlaceWithBlock(page)
  const box = await canvasBox(page)
  const joystick = page.getByRole('group', { name: 'Camera joystick' })
  const angle = page.getByRole('status', { name: 'Camera angle' })
  await expect(page.getByRole('button', { name: 'Front view' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Reset camera' })).toBeVisible()
  await expect(angle).toBeHidden()

  // Front view turns the camera square to the front; Reset camera returns to the opening view.
  await captureFrame(page, 'camera-start')
  await page.getByRole('button', { name: 'Front view' }).click()
  await expect
    .poll(async () => {
      await captureFrame(page, 'camera-front')
      return frameDiff(page, 'camera-start', 'camera-front', box)
    })
    .toBeGreaterThan(2000)
  await page.getByRole('button', { name: 'Reset camera' }).click()
  await expect
    .poll(async () => {
      await captureFrame(page, 'camera-reset')
      return frameDiff(page, 'camera-start', 'camera-reset', box)
    })
    .toBeLessThan(400)

  // The angle shows while the joystick is held and changes as it steers.
  const pad = await joystick.boundingBox()
  if (!pad) throw new Error('the camera joystick has no box')
  const cx = pad.x + pad.width / 2
  const cy = pad.y + pad.height / 2
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await expect(angle).toBeVisible()
  await expect(angle).toHaveText('Yaw 45° · Tilt 19°')
  await page.mouse.move(cx + 28, cy - 18, { steps: 4 })
  await expect(angle).not.toHaveText('Yaw 45° · Tilt 19°')
  await expect(angle).toHaveText(/^Yaw -?\d+° · Tilt \d+°$/)
  await page.mouse.up()
  await expect(angle).toBeHidden()
})

test('the view cube turns the camera and Properties sets a part orientation in three axes', async ({
  page,
}) => {
  // X and Z turns reach the .rbxlx CFrame, not only the yaw.
  const turned: Project = {
    id: 'turned-export',
    name: 'Turned export',
    template: 'empty',
    updatedAt: 0,
    parts: [
      {
        id: 'tilted',
        name: 'Tilted',
        shape: 'block',
        position: [0, 2, 4],
        size: [4, 4, 4],
        rotation: [90, 0, 0],
        color: '#a3a2a5',
        material: 'SmoothPlastic',
      },
    ],
  }
  const xml = placeToRbxlx(turned)
  expect(xml).toContain('<R12>-1</R12>')
  expect(xml).toContain('<R21>1</R21>')

  await newPlaceWithBlock(page)
  const box = await canvasBox(page)
  const cube = page.getByRole('group', { name: 'View selector' })
  const body = cube.locator('.viewcube-cube')
  await expect(cube).toBeVisible()
  await expect(body).toHaveAttribute('data-yaw', '45')
  await expect(body).toHaveAttribute('data-pitch', '19')

  // The cube picks Top view from its menu, and the view turns while its face reads 0 and 90.
  await captureFrame(page, 'viewcube-start')
  await cube.getByRole('button', { name: 'View cube' }).click()
  await cube.getByRole('button', { name: 'View top' }).click()
  await expect(body).toHaveAttribute('data-yaw', '0')
  await expect(body).toHaveAttribute('data-pitch', '90')
  await expect
    .poll(async () => {
      await captureFrame(page, 'viewcube-top')
      return frameDiff(page, 'viewcube-start', 'viewcube-top', box)
    })
    .toBeGreaterThan(2000)

  // Reset brings the cube back; Right view turns it to face +X.
  await page.getByRole('button', { name: 'Reset camera' }).click()
  await expect(body).toHaveAttribute('data-yaw', '45')
  await cube.getByRole('button', { name: 'View cube' }).click()
  await cube.getByRole('button', { name: 'View right' }).click()
  await expect(body).toHaveAttribute('data-yaw', '90')

  // Orientation edits X, Y and Z in degrees, one undo step each.
  await openPanel(page, 'Properties')
  const inputs = page.locator('.prop-input')
  await inputs.nth(8).fill('90')
  await expect.poll(async () => (await savedParts(page))[0].rotation[2]).toBe(90)
  await inputs.nth(7).fill('45')
  await expect.poll(async () => (await savedParts(page))[0].rotation[1]).toBe(45)
  await closePanel(page)
  expect((await savedParts(page))[0].rotation).toEqual([0, 45, 90])
  await undo(page).click()
  expect((await savedParts(page))[0].rotation).toEqual([0, 0, 90])
  await redo(page).click()
  expect((await savedParts(page))[0].rotation).toEqual([0, 45, 90])
})

test('a SpawnLocation pad spawns the play-test character and exports as SpawnLocation', async ({
  page,
}) => {
  const project: Project = {
    id: 'spawn-export',
    name: 'Spawn export',
    template: 'baseplate',
    updatedAt: 0,
    parts: [
      {
        id: 'spawn',
        name: 'SpawnLocation',
        shape: 'spawnLocation',
        position: [12, 0.5, -8],
        size: [12, 1, 12],
        rotation: [0, 0, 0],
        color: '#a3a2a5',
        material: 'SmoothPlastic',
      },
    ],
  }
  const xml = placeToRbxlx(project)
  expect(xml).toContain('<Item class="SpawnLocation" referent="RBX2">')
  expect(xml).toContain('<string name="Name">SpawnLocation</string>')
  expect(xml).toContain('<bool name="Neutral">true</bool>')
  expect(xml).not.toContain('<Item class="Part" referent="RBX2">')

  await newPlaceWithBlock(page)
  await page.getByRole('button', { name: 'Insert part' }).click()
  const sheet = page.getByRole('dialog', { name: 'Insert part' })
  const tile = sheet.getByRole('button', { name: /^SpawnLocation/ })
  await expect(tile).toBeVisible()
  await tile.click()
  await page.mouse.click(310, 460)
  await expect.poll(async () => (await savedParts(page)).length).toBe(2)
  const spawn = (await savedParts(page)).find((part) => part.shape === 'spawnLocation')
  if (!spawn) throw new Error('SpawnLocation was not saved')
  expect(spawn.name).toBe('SpawnLocation')
  expect(spawn.size).toEqual([12, 1, 12])

  // Play test starts the character on the pad, not at the centre of the plate.
  const viewport = page.locator('.viewport')
  await page.getByRole('button', { name: 'Play test' }).click()
  const playerPos = async () =>
    ((await viewport.getAttribute('data-player')) ?? '').split(',').map(Number)
  await expect
    .poll(async () => {
      const pos = await playerPos()
      if (pos.length !== 3) return false
      return (
        Math.abs(pos[0] - spawn.position[0]) < 0.05 &&
        Math.abs(pos[1] - (spawn.position[1] + spawn.size[1] / 2)) < 0.2 &&
        Math.abs(pos[2] - spawn.position[2]) < 0.05
      )
    })
    .toBe(true)
  await page.getByRole('button', { name: 'Stop play test' }).click()
})

test('the Lighting panel changes the sky, saves with the place and exports a Lighting service', async ({
  page,
}) => {
  const project: Project = {
    id: 'lighting-export',
    name: 'Lighting export',
    template: 'empty',
    updatedAt: 0,
    parts: [],
    lighting: { clockTime: 18.5, brightness: 1.6, fogEnd: 620 },
  }
  const xml = placeToRbxlx(project)
  expect(xml).toContain('<Item class="Lighting"')
  expect(xml).toContain('<float name="ClockTime">18.5</float>')
  expect(xml).toContain('<float name="Brightness">1.6</float>')
  expect(xml).toContain('<float name="FogEnd">620</float>')

  await newPlaceWithBlock(page)
  const box = await canvasBox(page)
  await captureFrame(page, 'lighting-day')
  await page.locator('.panelrail').getByRole('button', { name: 'Lighting' }).click()
  const panel = drawer(page)
  await expect(panel).toHaveAttribute('aria-label', 'Lighting')
  await panel.getByRole('button', { name: 'Sunset' }).click()
  await expect.poll(async () => (await savedLighting(page))?.clockTime).toBe(18.5)
  await expect(panel.getByLabel('ClockTime')).toHaveValue('18.5')
  await closePanel(page)
  await expect
    .poll(async () => {
      await captureFrame(page, 'lighting-sunset')
      return frameDiff(page, 'lighting-day', 'lighting-sunset', box)
    })
    .toBeGreaterThan(2000)

  // The Explorer's Lighting service opens the same panel, and the choice survives a reload.
  await openPanel(page, 'Explorer')
  await drawer(page).getByRole('button', { name: 'Open Lighting' }).click()
  await expect(drawer(page)).toHaveAttribute('aria-label', 'Lighting')
  await expect(drawer(page).getByRole('button', { name: 'Sunset' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await closePanel(page)
  await page.reload()
  await page.getByRole('button', { name: /^Place 1/ }).click()
  await expect.poll(async () => (await savedLighting(page))?.clockTime).toBe(18.5)
})

test('Transparency and CanCollide edit the part, save, export and undo in one step', async ({
  page,
}) => {
  const project: Project = {
    id: 'surface-export',
    name: 'Surface export',
    template: 'empty',
    updatedAt: 0,
    parts: [
      {
        id: 'clear',
        name: 'Clear',
        shape: 'block',
        position: [0, 2, 0],
        size: [4, 4, 4],
        rotation: [0, 0, 0],
        color: '#0d69ac',
        material: 'SmoothPlastic',
        transparency: 0.5,
        canCollide: false,
      },
    ],
  }
  const xml = placeToRbxlx(project)
  expect(xml).toContain('<float name="Transparency">0.5</float>')
  expect(xml).toContain('<bool name="CanCollide">false</bool>')

  await newPlaceWithBlock(page)
  const box = await canvasBox(page)
  await captureFrame(page, 'opaque-block')
  await openPanel(page, 'Properties')
  const transparency = page.getByLabel('Transparency')
  await transparency.focus()
  await page.keyboard.press('End')
  for (let step = 0; step < 4; step += 1) await page.keyboard.press('ArrowLeft')
  await expect.poll(async () => (await savedParts(page))[0].transparency).toBeCloseTo(0.8, 2)
  await page.getByLabel('CanCollide').uncheck()
  await expect.poll(async () => (await savedParts(page))[0].canCollide).toBe(false)
  await closePanel(page)
  await expect
    .poll(async () => {
      await captureFrame(page, 'clear-block')
      return frameDiff(page, 'opaque-block', 'clear-block', box)
    })
    .toBeGreaterThan(800)

  // CanCollide is one undo step; the whole transparency drag is another.
  await undo(page).click()
  expect((await savedParts(page))[0].canCollide).toBe(true)
  expect((await savedParts(page))[0].transparency).toBeCloseTo(0.8, 2)
  await undo(page).click()
  expect((await savedParts(page))[0].transparency ?? 0).toBe(0)
  await redo(page).click()
  expect((await savedParts(page))[0].transparency).toBeCloseTo(0.8, 2)
})

test('Play test walks and jumps a character, then returns to editing unchanged', async ({
  page,
}) => {
  await newPlaceWithBlock(page)
  const before = await savedParts(page)
  const viewport = page.locator('.viewport')
  await page.getByRole('button', { name: 'Play test' }).click()
  await expect(page.getByRole('button', { name: 'Stop play test' })).toBeVisible()
  await expect(viewport).toHaveAttribute('data-playing', 'true')
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeHidden()
  const joystick = page.getByRole('group', { name: 'Move joystick' })
  await expect(joystick).toBeVisible()

  const playerPos = async () =>
    ((await viewport.getAttribute('data-player')) ?? '').split(',').map(Number)
  await expect.poll(async () => (await playerPos()).length).toBe(3)
  const start = await playerPos()

  const pad = await joystick.boundingBox()
  if (!pad) throw new Error('the move joystick has no box')
  const cx = pad.x + pad.width / 2
  const cy = pad.y + pad.height / 2
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx + 28, cy, { steps: 4 })
  await expect
    .poll(async () => {
      const pos = await playerPos()
      return Math.hypot(pos[0] - start[0], pos[2] - start[2])
    })
    .toBeGreaterThan(2.5)
  await page.mouse.up()

  const groundY = (await playerPos())[1]
  await page.getByRole('button', { name: 'Jump' }).click()
  await expect
    .poll(async () => (await playerPos())[1], { intervals: [25, 50, 100, 150] })
    .toBeGreaterThan(groundY + 0.5)

  await page.getByRole('button', { name: 'Stop play test' }).click()
  await expect(page.getByRole('button', { name: 'Play test' })).toBeVisible()
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible()
  await expect(viewport).toHaveAttribute('data-playing', 'false')
  expect(await savedParts(page)).toEqual(before)
})

test('Play test walks through a part with CanCollide off while a solid part still blocks it', async ({
  page,
}) => {
  const project: Project = {
    id: 'play-collision',
    name: 'Place 1',
    template: 'baseplate',
    updatedAt: 0,
    parts: [
      {
        id: 'spawn',
        name: 'SpawnLocation',
        shape: 'spawnLocation',
        position: [0, 0.5, 0],
        size: [12, 1, 12],
        rotation: [0, 0, 0],
        color: '#a3a2a5',
        material: 'SmoothPlastic',
      },
      {
        id: 'ghost',
        name: 'Ghost',
        shape: 'block',
        position: [12, 2, 0],
        size: [4, 4, 4],
        rotation: [0, 0, 0],
        color: '#0d69ac',
        material: 'SmoothPlastic',
        canCollide: true,
      },
      {
        id: 'wall',
        name: 'Wall',
        shape: 'block',
        position: [24, 2, 0],
        size: [4, 4, 4],
        rotation: [0, 0, 0],
        color: '#a3a2a5',
        material: 'SmoothPlastic',
        canCollide: true,
      },
    ],
  }
  await page.goto('/')
  await page.evaluate(
    (saved) => localStorage.setItem('rostudio.projects.v1', JSON.stringify([saved])),
    project,
  )
  await page.reload()
  await page.getByRole('button', { name: /^Place 1/ }).click()
  await expect(page.getByRole('button', { name: 'Publish' })).toBeVisible()

  // Turn off CanCollide on Ghost in Properties; Wall keeps its solid collision.
  await openPanel(page, 'Explorer')
  await drawer(page).getByRole('button', { name: /^Ghost/ }).click()
  await openPanel(page, 'Properties')
  await page.getByLabel('CanCollide').uncheck()
  await expect
    .poll(async () => (await savedParts(page)).find((part) => part.name === 'Ghost')?.canCollide)
    .toBe(false)
  await closePanel(page)

  // Look down +Z so "right" on the joystick walks along +X through Ghost to Wall.
  await page.getByRole('button', { name: 'Front view' }).click()
  const viewport = page.locator('.viewport')
  await page.getByRole('button', { name: 'Play test' }).click()
  await expect(page.getByRole('button', { name: 'Stop play test' })).toBeVisible()
  const playerPos = async () =>
    ((await viewport.getAttribute('data-player')) ?? '').split(',').map(Number)
  await expect.poll(async () => (await playerPos()).length).toBe(3)
  const start = await playerPos()
  expect(Math.abs(start[0])).toBeLessThan(0.05)
  expect(Math.abs(start[2])).toBeLessThan(0.05)
  expect(start[1]).toBeCloseTo(1, 1)

  const joystick = page.getByRole('group', { name: 'Move joystick' })
  const pad = await joystick.boundingBox()
  if (!pad) throw new Error('the move joystick has no box')
  const cx = pad.x + pad.width / 2
  const cy = pad.y + pad.height / 2
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx + 28, cy, { steps: 4 })

  // Ghost spans x 10..14 and Wall spans x 22..26. Hold right until the
  // character stops: it must get past Ghost and stop before Wall.
  let lastX = Number.NaN
  let still = 0
  await expect
    .poll(
      async () => {
        const [x] = await playerPos()
        if (Math.abs(x - lastX) < 0.02) still += 1
        else still = 0
        lastX = x
        return x > 14 && x < 22 && still >= 3
      },
      { timeout: 6_000, intervals: [40, 80, 120] },
    )
    .toBe(true)
  await page.mouse.up()
  const stopped = await playerPos()
  expect(stopped[0]).toBeGreaterThan(14)
  expect(stopped[0]).toBeLessThan(22)
  expect(Math.abs(stopped[2])).toBeLessThan(0.5)

  await page.getByRole('button', { name: 'Stop play test' }).click()
})

test('Play test runs scripts and shows prints and errors in the Output panel', async ({ page }) => {
  const project: Project = {
    id: 'play-scripts',
    name: 'Place 1',
    template: 'baseplate',
    updatedAt: 0,
    parts: [
      {
        id: 'block',
        name: 'Block 1',
        shape: 'block',
        position: [4, 2, 0],
        size: [4, 4, 4],
        rotation: [0, 0, 0],
        color: '#0d69ac',
        material: 'SmoothPlastic',
      },
    ],
    scripts: [
      {
        id: 'greeter',
        name: 'Greeter',
        kind: 'Script',
        parentId: 'block',
        source: [
          'local part = workspace:WaitForChild("Block 1")',
          'print("Hello from " .. part.Name)',
          'task.wait(0.05)',
          'print("Sum", 2 + 2)',
        ].join('\n'),
      },
      {
        id: 'ticker',
        name: 'Ticker',
        kind: 'LocalScript',
        source: [
          'for i = 1, 3 do',
          '\tprint("tick " .. i)',
          '\ttask.wait(0.05)',
          'end',
        ].join('\n'),
      },
      {
        id: 'broken',
        name: 'Broken',
        kind: 'Script',
        source: ['print("before error")', 'error("Script broke")'].join('\n'),
      },
      {
        id: 'spawner',
        name: 'Spawner',
        kind: 'Script',
        source: [
          'task.spawn(function()',
          '\ttask.wait(0.05)',
          '\tprint("spawned later")',
          'end)',
          'print("main done")',
        ].join('\n'),
      },
      {
        id: 'bad',
        name: 'Bad syntax',
        kind: 'Script',
        source: 'print("missing',
      },
      {
        id: 'looper',
        name: 'Looper',
        kind: 'Script',
        source: 'while true do\nend',
      },
      {
        id: 'module',
        name: 'Module',
        kind: 'ModuleScript',
        source: 'print("module must not run")',
      },
    ],
  }
  await page.goto('/')
  await page.evaluate(
    (saved) => localStorage.setItem('rostudio.projects.v1', JSON.stringify([saved])),
    project,
  )
  await page.reload()
  await page.getByRole('button', { name: /^Place 1/ }).click()
  await expect(page.getByRole('button', { name: 'Publish' })).toBeVisible()

  // Play test starts every Script and LocalScript, never a ModuleScript.
  await page.getByRole('button', { name: 'Play test' }).click()
  await expect(page.getByRole('button', { name: 'Stop play test' })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Play test' })).not.toContainText(
    'scripts do not run',
  )

  // The Output panel opens during Play test and shows each print and error.
  const rail = page.locator('.panelrail')
  await rail.getByRole('button', { name: 'Output' }).click()
  const output = drawer(page)
  await expect(output).toHaveAttribute('aria-label', 'Output')
  await expect(output.getByRole('button', { name: 'Output', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  const log = output.getByRole('log', { name: 'Script output' })
  await expect(log).toContainText('Hello from Block 1')
  await expect(log).toContainText(/Sum\s+4/)
  await expect(log).toContainText('tick 1')
  await expect(log).toContainText('tick 2')
  await expect(log).toContainText('tick 3')
  await expect(log).toContainText('before error')
  await expect(log).toContainText('Script broke')
  await expect(log).toContainText('main done')
  await expect(log).toContainText('spawned later')
  await expect(log).toContainText('Unfinished string')
  await expect(log).toContainText('Script ran too long without waiting')
  await expect(log).not.toContainText('module must not run')
  const brokeLine = log.locator('li').filter({ hasText: 'Script broke' })
  await expect(brokeLine).toHaveAttribute('data-kind', 'error')
  await expect(brokeLine).toContainText('Broken')
  await expect(brokeLine).toContainText('Broken:2: Script broke')
  const syntaxLine = log.locator('li').filter({ hasText: 'Unfinished string' })
  await expect(syntaxLine).toHaveAttribute('data-kind', 'error')
  await expect(syntaxLine).toContainText('Bad syntax')
  await expect(syntaxLine).toContainText('Bad syntax:1: Unfinished string')
  const loopLine = log.locator('li').filter({ hasText: 'Script ran too long' })
  await expect(loopLine).toHaveAttribute('data-kind', 'error')
  await expect(loopLine).toContainText('Looper')
  await expect(loopLine).toContainText('Looper:1: Script ran too long')

  // Stop works with Output open, and the log stays readable after the stop.
  await page.getByRole('button', { name: 'Stop play test' }).click()
  await expect(page.getByRole('button', { name: 'Play test' })).toBeVisible()
  await expect(drawer(page)).toHaveAttribute('aria-label', 'Output')
  await expect(drawer(page).getByRole('log', { name: 'Script output' })).toContainText(
    'Hello from Block 1',
  )

  // Clear empties the log, and a fresh Play test runs the scripts again.
  await drawer(page).getByRole('button', { name: 'Clear output' }).click()
  await expect(drawer(page).getByText('No output yet.')).toBeVisible()
  await expect(drawer(page).getByRole('log', { name: 'Script output' })).toHaveCount(0)
  await closePanel(page)
  await page.getByRole('button', { name: 'Play test' }).click()
  await page.locator('.panelrail').getByRole('button', { name: 'Output' }).click()
  await expect(drawer(page).getByRole('log', { name: 'Script output' })).toContainText(
    'Hello from Block 1',
  )
  await closePanel(page)
  await page.getByRole('button', { name: 'Stop play test' }).click()
})

test('Play test scripts change a part and stop without changing the saved place', async ({
  page,
}) => {
  const project: Project = {
    id: 'play-script-parts',
    name: 'Place 1',
    template: 'baseplate',
    updatedAt: 0,
    parts: [
      {
        id: 'spawn',
        name: 'SpawnLocation',
        shape: 'spawnLocation',
        position: [0, 0.5, 0],
        size: [12, 1, 12],
        rotation: [0, 0, 0],
        color: '#a3a2a5',
        material: 'SmoothPlastic',
      },
      {
        id: 'spinner',
        name: 'Spinner',
        shape: 'block',
        position: [12, 2, 0],
        size: [4, 4, 4],
        rotation: [0, 0, 0],
        color: '#0d69ac',
        material: 'SmoothPlastic',
      },
    ],
    scripts: [
      {
        id: 'spin',
        name: 'Spinner script',
        kind: 'Script',
        parentId: 'spinner',
        source: [
          'local part = workspace:WaitForChild("Spinner")',
          'part.Color = Color3.fromRGB(255, 0, 0)',
          'print("Spinner color " .. part.Color.R)',
          'while true do',
          '\ttask.wait(0.05)',
          '\tpart.CFrame = part.CFrame * CFrame.Angles(0, math.rad(24), 0)',
          'end',
        ].join('\n'),
      },
    ],
  }
  await page.goto('/')
  await page.evaluate(
    (saved) => localStorage.setItem('rostudio.projects.v1', JSON.stringify([saved])),
    project,
  )
  await page.reload()
  await page.getByRole('button', { name: /^Place 1/ }).click()
  const before = await savedParts(page)
  const viewport = page.locator('.viewport')
  const box = await page.evaluate(() => {
    const canvas = document.querySelector('.viewport canvas')
    if (!canvas) throw new Error('the viewport canvas is missing')
    const rect = canvas.getBoundingClientRect()
    return { x: rect.x, y: rect.y, w: rect.width, h: rect.height }
  })
  await page.getByRole('button', { name: 'Front view' }).click()
  await captureFrame(page, 'script-part-before')

  await page.getByRole('button', { name: 'Play test' }).click()
  await expect(viewport).toHaveAttribute('data-playing', 'true')
  await page.locator('.panelrail').getByRole('button', { name: 'Output' }).click()
  await expect(drawer(page).getByRole('log', { name: 'Script output' })).toContainText(
    'Spinner color 1',
  )
  await closePanel(page)

  // The spinning and recoloured part is visible in the play view.
  await expect
    .poll(async () => {
      await captureFrame(page, 'script-part-after')
      return frameDiff(page, 'script-part-before', 'script-part-after', box)
    })
    .toBeGreaterThan(500)

  // Stopping ends the scripts; the saved place never changed.
  await page.getByRole('button', { name: 'Stop play test' }).click()
  await expect(page.getByRole('button', { name: 'Play test' })).toBeVisible()
  expect(await savedParts(page)).toEqual(before)
  await expect
    .poll(async () => {
      await captureFrame(page, 'script-part-restored')
      return frameDiff(page, 'script-part-before', 'script-part-restored', box)
    })
    .toBeLessThan(250)
})
