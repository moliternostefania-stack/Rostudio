import { expect, test, type Page } from '@playwright/test'
import {
  GIZMO_TIPS,
  GIZMO_UNITS,
  HANDLE_PIXELS,
  RING_MAX_PIXELS,
  RING_MIN_PIXELS,
} from '../src/viewport/gizmo'
import { START_CAMERA, VIEWPORT_FOV } from '../src/viewport/createViewport'

type Vec3Tuple = [number, number, number]

type StoredPart = {
  name: string
  shape: string
  position: Vec3Tuple
  size: Vec3Tuple
  rotation: Vec3Tuple
  color: string
  material: string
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

/** Selects Block 1 by tapping it, falling back to the Explorer row. */
async function selectBlockOne(page: Page) {
  await page.getByRole('button', { name: 'Select' }).click()
  await page.mouse.click(240, 425)
  await openPanel(page, 'Properties')
  if (!(await page.locator('.prop-name').isVisible({ timeout: 2_000 }))) {
    await openPanel(page, 'Explorer')
    await drawer(page).getByRole('button', { name: 'Block 1' }).click()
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
async function captureFrame(page: Page, name: string) {
  await page.mouse.move(70, 120)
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

test('dragging each handle edits the part on that axis and undoes in one step', async ({
  page,
}) => {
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
  await drawer(page).getByRole('button', { name: 'Corner wedge 1' }).click()
  await drawer(page).getByRole('button', { name: 'Block 1' }).click()
  await drawer(page).getByRole('button', { name: 'Corner wedge 1' }).click()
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
