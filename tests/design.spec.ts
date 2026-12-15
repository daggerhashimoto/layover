import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { EXAMPLE_FIRST, EXAMPLE_SECOND, type Check } from '../src/shared/check'

const sample: Check = JSON.parse(
  readFileSync(new URL('../recordings/shift.json', import.meta.url), 'utf8'),
)

test.beforeEach(async ({ page }) => {
  await page.route('**/api/search?q=', (route) =>
    route.fulfill({ json: { pools: [sample.pool], source: sample.source } }),
  )
})

// Sample both ink and background. An empty canvas has a perfectly stable checksum too.
async function artwork(page: Page) {
  return page.locator('.runway canvas').evaluate((el) => {
    const canvas = el as HTMLCanvasElement
    const { width, height } = canvas
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, width, height).data
    let lit = 0,
      hash = 0
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] > 75) lit++
      hash = Math.imul(hash ^ pixels[i], 16777619)
    }
    return { hash, lit, width, display: canvas.clientWidth }
  })
}

test('runway glyphs respect motion preferences, the pause button and phone resizing', async ({
  page,
}) => {
  await page.goto('/')
  await expect.poll(async () => (await artwork(page)).lit).toBeGreaterThan(1000)
  await expect(page.getByRole('button', { name: 'Pause runway lights' })).toBeHidden()
  const still = await artwork(page)
  await page.waitForTimeout(170)
  expect(await artwork(page)).toEqual(still)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect.poll(async () => (await artwork(page)).hash).not.toEqual(still.hash)
  await page.getByRole('button', { name: 'Pause runway lights' }).click()
  const stopped = await artwork(page)
  await page.waitForTimeout(170)
  expect(await artwork(page)).toEqual(stopped)
  await page.getByRole('button', { name: 'Play runway lights' }).click()
  await expect.poll(async () => (await artwork(page)).hash).not.toEqual(stopped.hash)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect
    .poll(async () => {
      const { width, display, lit } = await artwork(page)
      return width === display && width <= 390 && lit > 500
    })
    .toBe(true)
  await expect(page.getByRole('button', { name: 'Check', exact: true })).toBeInViewport({ ratio: 1 })
})

test('the alternate plate renders and losing both plates still leaves a working check', async ({
  page,
}) => {
  await page.route('**/art/night-flight.jpg', (route) => route.abort())
  await page.goto('/')
  await expect.poll(async () => (await artwork(page)).lit).toBeGreaterThan(1000)
  await page.route('**/art/night-flight.png', (route) => route.abort())
  await page.reload()
  await expect(page.locator('.runway')).toBeHidden()
  await page.setViewportSize({ width: 320, height: 568 })
  await expect(page.getByRole('button', { name: 'See an example' })).toBeInViewport({ ratio: 1 })
  await page.getByRole('button', { name: 'See an example' }).click()
  await expect(page.locator('.reading h1')).toContainText('6 of 10')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator('.checkNumbers')).toBeInViewport({ ratio: 1 })
  const bottom = await page.locator('.checkNumbers').evaluate((el) => el.getBoundingClientRect().bottom)
  expect(bottom).toBeLessThanOrEqual((await page.getByRole('navigation').boundingBox())!.y)
})

test('two tokens sharing a symbol have distinct marks and show the entire address on a narrow phone', async ({
  page,
}) => {
  const alias = { ...sample.pool, mint: 'A'.repeat(44), address: 'B'.repeat(44) }
  await page.route('**/api/search?q=santa', (route) =>
    route.fulfill({ json: { pools: [sample.pool, alias], source: sample.source } }),
  )
  await page.setViewportSize({ width: 320, height: 750 })
  await page.goto('/')
  const input = page.getByRole('textbox', { name: 'Solana token address or symbol' })
  await input.fill('$santa')
  await input.press('Enter')
  const choices = page.locator('.chooseToken')
  await expect(choices.locator('.choiceMint')).toHaveText([sample.pool.mint, alias.mint])
  const marks = await choices
    .locator('.avatar path')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('d')))
  expect(new Set(marks).size).toBe(2)
  expect(await page.locator('.hotPools .avatar path').getAttribute('d')).toEqual(marks[0])
  expect(
    await choices
      .locator('.choiceMint')
      .evaluateAll((nodes) => nodes.every((node) => node.scrollWidth <= node.clientWidth)),
  ).toBe(true)
})

test('a saved watch comes before trending tokens on the next phone visit', async ({ page }) => {
  const path = '/api/checks/' + EXAMPLE_FIRST + '/watch'
  const headers = { 'X-Layover': 'web' }
  const saved = await page.request.put(path, { headers })
  expect(saved.ok()).toBeTruthy()
  try {
    await page.setViewportSize({ width: 360, height: 690 })
    await page.goto('/')
    const first = page.locator('.frontList .trackGo').first()
    await expect(first).toContainText(sample.pool.symbol)
    await expect(first).toBeInViewport({ ratio: 1 })
    await expect(page.locator('.runway')).toBeHidden()
    await expect(page.locator('.demoCheck')).toHaveCount(0)
    await first.click()
    await expect(page.locator('.reading h1')).toContainText('6 of 10')
  } finally {
    await page.request.delete(path, { headers })
  }
})

test('a failed illustration or font cannot prevent PNG sharing', async ({ page }) => {
  await page.route('**/art/print-flight.png', (route) => route.abort())
  await page.route('**/*.woff2', (route) => route.abort())
  await page.goto('/check/' + EXAMPLE_SECOND)
  await page.getByRole('button', { name: 'Share', exact: true }).click()
  const preview = page.locator('dialog .poster')
  await expect(preview).toBeVisible()
  await expect.poll(() => preview.evaluate((node) => (node as HTMLImageElement).naturalWidth)).toBe(1920)
})

test('a resize during a partial JPEG download cannot cache a blank runway', async ({ page }) => {
  // A streaming decoder reports both dimensions after the JPEG header, before
  // drawImage can use it. Expose the header while the body is still delayed.
  await page.addInitScript(() => {
    for (const [key, size] of [
      ['naturalWidth', 1672],
      ['naturalHeight', 941],
    ] as const) {
      const original = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, key)!.get!
      Object.defineProperty(HTMLImageElement.prototype, key, {
        configurable: true,
        get() {
          return original.call(this) || (this.src.endsWith('night-flight.jpg') ? size : 0)
        },
      })
    }
  })
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/art/night-flight.jpg', async (route) => {
    await pending
    await route.continue()
  })
  try {
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await page.locator('.runway canvas').waitFor()
    await page.setViewportSize({ width: 950, height: 750 })
    await page.waitForTimeout(260)
  } finally {
    release()
  }
  await expect.poll(async () => (await artwork(page)).lit).toBeGreaterThan(1000)
})

test('recorded checkpoints reuse the buyer paths and keyboard focus traces a change', async ({
  page,
}) => {
  await page.goto('/check/' + EXAMPLE_FIRST)
  const path = page.locator('.buyerStrand').nth(5).locator('path').first()
  const node = await path.elementHandle()
  const start = await path.getAttribute('d')
  await page.getByRole('button', { name: '+5 min' }).click()
  await expect(page.locator('.buyerStrand[data-crossing]')).toHaveCount(2)
  expect(await node!.evaluate((el) => el.isConnected)).toBe(true)
  expect(await path.getAttribute('d')).not.toBe(start)
  await page.locator('.moveProof').last().focus()
  await expect(page.locator('.flowNote')).toContainText('Buyer 7')
  await expect(page.locator('.flowNote')).toContainText('86% left')
  await page.goBack()
  await expect(path).toHaveAttribute('d', start!)
  await expect(page.locator('.buyerStrand[data-crossing]')).toHaveCount(0)
})
