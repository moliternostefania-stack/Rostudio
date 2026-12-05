import { expect, test, type Page } from '@playwright/test'

type StoredPart = {
  name: string
  position: [number, number, number]
  size: [number, number, number]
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
