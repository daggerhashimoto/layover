import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { PNG } from 'pngjs'
import readQR from 'jsqr'
const replay = async (p: Page) => {
  await p.goto('/r/santa')
  await expect(p.getByRole('heading', { name: /Only 4 in common/ })).toBeVisible()
}
test('shared replay opens at the advertised checkpoint with its own preview', async ({ page }) => {
  await page.goto('/r/santa?t=900&min=0')
  await expect(page.getByRole('heading', { name: /Only 4 in common/ })).toBeVisible()
  await expect(page.getByRole('button', { name: '+15m', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.locator('meta[property="og:description"]')).toHaveAttribute(
    'content',
    /4 of 13 original accounts/,
  )
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
    'content',
    'summary_large_image',
  )
  const image = await page.locator('meta[property="og:image"]').getAttribute('content')
  expect(image).toBe('https://layover.watch/art/layover-night-flight.png')
  if (!process.env.LIVE) return
  const preview = await page.request.get(image!)
  expect(preview.headers()['content-type']).toContain('image/png')
  const { width, height } = PNG.sync.read(await preview.body())
  expect([width, height]).toEqual([1600, 900])
})
test('hosted videos support the Safari probe, skips, suffixes, and invalid seeks', async ({
  request,
}) => {
  test.skip(!process.env.LIVE, 'Set LIVE=1 to check hosted playback')
  for (const name of ['layover-demo.mp4', 'layover-tour.mp4']) {
    const url = 'https://layover.watch/' + name
    const response = await request.get(url)
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toContain('video/mp4')
    const video = await response.body()
    const size = video.length
    const fetchRange = (range: string) => request.get(url, { headers: { Range: 'bytes=' + range } })
    for (const [range, start, end] of [
      ['0-1', 0, 1],
      ['65525-65560', 65525, 65560],
      ['-16', size - 16, size - 1],
      [size - 19 + '-', size - 19, size - 1],
    ] as const) {
      const part = await fetchRange(range)
      expect(part.status()).toBe(206)
      expect(part.headers()['accept-ranges']).toBe('bytes')
      expect(part.headers()['content-length']).toBe(String(end - start + 1))
      expect(part.headers()['content-range']).toBe(`bytes ${start}-${end}/${size}`)
      expect(await part.body()).toEqual(video.subarray(start, end + 1))
    }
    const pastEnd = await fetchRange(size + '-')
    expect(pastEnd.status()).toBe(416)
    expect(pastEnd.headers()['content-range']).toBe('bytes */' + size)
  }
})
test('timeline, threshold, exclusion, path exploration, and direct receipt link', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await replay(page)
  await expect(page.locator('.figure')).toHaveText('+4.4%')
  await page.getByRole('switch', { name: 'Exclude largest buyer' }).click()
  await expect(page.locator('.figure')).toHaveText('−68.1%')
  await page.getByRole('switch', { name: '$5 minimum' }).click()
  await expect(page.locator('.figure')).toHaveText('−65.7%')
  await expect(page.locator('h1')).toContainText('3 in common')
  await page.getByRole('button', { name: 'At alert', exact: true }).click()
  await expect(page.locator('.rowLink')).toHaveCount(6)
  await expect(page.locator('.underTabs')).toContainText('Buys13')
  await page.getByRole('button', { name: '+10m', exact: true }).click()
  await expect(page.locator('.underTabs')).toContainText('Buys30')
  await page.locator('.strand').first().focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toContainText('Account trail')
  await expect(page.getByRole('dialog').locator('a[href*="solscan.io/tx"]').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Share', exact: true }).click()
  const link = await page.getByLabel('Receipt link').inputValue()
  expect(link).toContain('/r/santa?t=600&min=5')
  const downloading = page.waitForEvent('download')
  await page.getByText('Save PNG').click()
  const file = await downloading
  const png = PNG.sync.read(await readFile(await file.path()))
  expect(readQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data).toBe(link)
  await page.goto(link)
  await expect(page.getByRole('switch', { name: '$5 minimum' })).toBeChecked()
  await expect(page.getByRole('button', { name: '+10m', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.getByRole('button', { name: 'Replay', exact: true }).click()
  await page.getByText(/TRUMP · 13 buys/).click()
  await expect(page.locator('h1')).toContainText('None in common')
  await page.getByRole('button', { name: 'Method', exact: true }).first().click()
  await expect(page.locator('.method')).toContainText('Meteora')
  expect(errors).toEqual([])
})
test('the largest buyer trail uses the selected checkpoint and the 1h replay stays on screen', async ({
  page,
}) => {
  await replay(page)
  await page.setViewportSize({ width: 360, height: 780 })
  await page.getByText('Inspect largest buyer').click()
  await expect(page.locator('dialog tbody tr')).toHaveCount(4)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '+1h', exact: true }).click()
  await expect(page.getByRole('heading', { name: /largest buyer’s account is empty/ })).toBeVisible()
  await expect(page.locator('.figure')).toHaveText('−113.4%')
  await page.getByText('Inspect largest buyer').click()
  await expect(page.locator('dialog tbody tr')).toHaveCount(7)
  await expect(page.locator('dialog tbody tr').last().locator('td').nth(2)).toHaveText('0')
})
test('private saves survive reload and remain separate from other browsers', async ({
  page,
  browser,
  baseURL,
}) => {
  await replay(page)
  await page.locator('.tools').getByText('Save replay').click()
  await page.getByText('Save to Following').click()
  await expect(page.locator('.tools')).toContainText('Saved')
  await page.goto('/following')
  await expect(page.locator('.watchRow')).toContainText('santa')
  const peer = await browser.newPage({ baseURL })
  try {
    await peer.goto('/following')
    await expect(peer.getByText('Your first move starts here.')).toBeVisible()
    await peer.goto('/r/santa')
    await expect(peer.locator('h1')).toContainText('Only 4 in common')
  } finally {
    await peer.close()
  }
  await page.locator('.watchRow').click()
  await page.locator('.tools').getByText('Saved').click()
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(page.locator('.tools')).toContainText('Save replay')
  await page.goto('/inbox')
  await expect(page.getByText('No changes to report.')).toBeVisible()
})
test('a full day can be scrubbed and a returning signer can be inspected', async ({ page }) => {
  await page.goto('/r/penguin?t=7200&min=0')
  await expect(page.locator('h1')).toContainText('4 came back.')
  await page.getByRole('button', { name: 'Returned', exact: true }).click()
  await expect(page.locator('.rowLink')).toHaveCount(4)
  await page.locator('.rowLink').first().click()
  await expect(page.locator('.trailHistory [data-stage=below]').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '+24h', exact: true }).click()
  await expect(page.locator('.facts')).toContainText('−50.9%')
})
test('direct API guards and cookie separation', async ({ request }) => {
  expect((await request.put('/api/follow/santa', { data: { min: 0, mode: 'change' } })).status()).toBe(
    403,
  )
  expect((await request.post('/api/telegram/hook', { data: {} })).status()).toBe(403)
  expect((await request.get('/api/moves/invalid-id')).status()).toBe(404)
  expect(
    (await request.post('/api/moves', { data: { size: 999 }, headers: { 'X-Layover': 'web' } })).status(),
  ).toBe(400)
  const res = await request.get('/api/desk')
  expect(res.headers()['cache-control']).toBe('no-store')
  expect(JSON.stringify(await res.json())).not.toMatch(/cookie|secret|rpc_url|API_KEY/)
})
test('small screens, chart navigation, and keyboard access', async ({ page }) => {
  await replay(page)
  for (const width of [320, 360, 390, 412, 600, 768, 820, 980, 1200, 1440]) {
    await page.setViewportSize({ width, height: 850 })
    const state = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }))
    expect(state.width, 'Viewport ' + width).toBeLessThanOrEqual(state.client)
  }
  await page.setViewportSize({ width: 375, height: 812 })
  await page.keyboard.press('/')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('textbox', { name: 'Market search' }).fill('https://t.me/private/123')
  await expect(page.locator('dialog .warning')).toContainText('cannot be opened')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'How Layover works' }).click()
  await expect(page.locator('dialog')).toContainText('Choose the moment')
  await expect(page.getByRole('link', { name: /Watch a buyer check/ })).toHaveJSProperty(
    'href',
    'https://layover.watch/layover-tour.mp4',
  )
  await expect(page.getByRole('link', { name: /Watch the demo.*2m 39s/ })).toHaveJSProperty(
    'href',
    'https://layover.watch/layover-demo.mp4',
  )
})
test('a live market produces an actual followable receipt', async ({ page }) => {
  test.skip(!process.env.LIVE, 'Set LIVE=1 for an external data smoke test')
  test.setTimeout(160000)
  await replay(page)
  await page.getByRole('button', { name: 'Search Solana markets' }).click()
  const search = page.getByRole('textbox', { name: 'Market search' })
  await search.fill('pool seen in my chat 5fpCgbkRsH8n6kn8TpzqKZ9vqMrD7Axkcoz9MTkUwW5U')
  await page.locator('.poolOption').filter({ hasText: 'santa' }).first().click()
  await expect(page.locator('.candles')).toBeVisible()
  await page.getByRole('button', { name: '5', exact: true }).click()
  await page.getByRole('button', { name: 'Analyze 5 buys' }).click()
  await expect(page).toHaveURL(/\/r\/[a-f0-9]{24}$/)
  await expect(page.locator('.tools')).toBeVisible({ timeout: 120000 })
  await page.locator('.tools').getByText('Follow this move').click()
  await page.getByText('A second wave arrives').click()
  await page.getByLabel(/Where did you see/).fill('Morning scan')
  await page.getByRole('dialog').getByText('Follow this move', { exact: true }).last().click()
  await expect(page.locator('.tools')).toContainText('Following')
  await page.goto('/following')
  await expect(page.locator('.watchRow')).toBeVisible()
  await expect(page.locator('.sourceGroup')).toContainText('Morning scan')
  await page.locator('.sourceGroup summary').click()
  await expect(page.locator('.sourceDetail')).toHaveCount(1)
  await page.locator('.watchRow').click()
  await page.locator('.tools').getByText('Following').click()
  await page.getByText('Unfollow', { exact: true }).click()
  await expect(page.locator('.tools')).toContainText('Follow this move')
})
