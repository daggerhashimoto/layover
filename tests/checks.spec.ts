import { test, expect, type Page } from '@playwright/test'
import { checkPath, EXAMPLE_FIRST, EXAMPLE_SECOND, EXAMPLE_CONFIRMED } from '../src/shared/check'
import { PNG } from 'pngjs'
import readQR from 'jsqr'
import { readFileSync } from 'node:fs'
import type { Check } from '../src/shared/check'
import type { DeskData } from '../src/shared/types'

const example = JSON.parse(
  readFileSync(new URL('../recordings/shift.json', import.meta.url), 'utf8'),
) as Check
const token = example.pool.mint
const address = example.pool.address
const input = (p: Page) => p.getByRole('textbox', { name: 'Solana token address or symbol' })
const btn = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
async function home(p: Page) {
  await p.route('**/api/search?q=', (route) =>
    route.fulfill({ json: { pools: [example.pool], source: example.source } }),
  )
  await p.goto('/')
  await expect(p.locator('h1')).toHaveText('Who’s still holding?')
  await expect(p.locator('.demoAnswer h2')).toHaveText('4 of 13')
}
async function fits(p: Page) {
  for (const width of [320, 360, 390, 412, 500, 600, 768, 810, 812, 820, 960, 1120, 1200, 1440]) {
    await p.setViewportSize({ width, height: 812 })
    expect(
      await p.evaluate(() => document.documentElement.scrollWidth),
      'layout at ' + width,
    ).toBeLessThanOrEqual(width)
  }
}
test('the first phone screen explains the task, permits one input, and shows a real replay', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 })
  await home(page)
  await expect(input(page)).toBeInViewport()
  await expect(btn(page, 'Check')).toBeInViewport()
  await expect(page.locator('.demoAnswer')).toBeInViewport()
  await expect(page.locator('.demoAnswer')).toContainText('+10.2%')
  await btn(page, 'Start').click()
  await expect(page.locator('.demoAnswer h2')).toHaveText('13 of 13')
  await btn(page, '+30m').click()
  await expect(page.locator('.demoAnswer h2')).toHaveText('2 of 13')
  await btn(page, '+1h').click()
  await expect(page.locator('.demoAnswer h2')).toHaveText('1 of 13')
  await page.locator('.buyerStrand').first().focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.buyerStrand').first()).toHaveAttribute('aria-pressed', 'true')
  await fits(page)
  await btn(page, 'Full replay').click()
  await expect(page).toHaveURL(/\/r\/santa\?t=3600$/)
  await expect(page.locator('.headline')).toBeVisible()
})

test('one paste extracts just the address from a private message and skips market configuration', async ({
  page,
}) => {
  const sent: string[] = []
  const deepest = { ...example.pool, liquidity: 100000 }
  const shallow = { ...example.pool, address: 'A'.repeat(43), liquidity: 100 }
  await page.route('**/api/search?q=' + token, (route) =>
    route.fulfill({ json: { pools: [shallow, deepest], source: example.source } }),
  )
  let pool = ''
  await page.route('**/api/checks', (route) => {
    pool = route.request().postDataJSON().pool
    return route.fulfill({ json: example })
  })
  page.on('request', (r) => sent.push(r.url() + ' ' + (r.postData() ?? '')))
  await home(page)
  await input(page).evaluate(
    (target, text) => {
      const paste = new ClipboardEvent('paste', {
        clipboardData: new DataTransfer(),
        bubbles: true,
        cancelable: true,
      })
      // Firefox creates a separate DataTransfer for a synthetic paste.
      paste.clipboardData!.setData('text/plain', text)
      target.dispatchEvent(paste)
    },
    'private-feed-1937 ' + token + '?partner=private-link',
  )
  await expect(input(page)).toHaveValue(token)
  await input(page).press('Enter')
  await expect(page).toHaveURL(new RegExp(checkPath(EXAMPLE_SECOND) + '$'))
  expect(pool).toBe(address)
  expect(sent.join(' ')).not.toMatch(/private-feed-1937|partner|private-link/)
  await expect(page.locator('dialog')).toHaveCount(0)
  await expect(page.locator('.answer')).toContainText('Same count, different buyers.')
})

test('an unchanged count exposes both changed accounts, their proof, and the largest buyer effect', async ({
  page,
}) => {
  await home(page)
  await page.locator('.watchTeaser').click()
  await expect(page.locator('.comparison')).toContainText('Buyer 6 ($0.20) fell below half')
  await expect(page.locator('.comparison')).toContainText('Buyer 7 ($134.52) reached half again')
  await expect(page.locator('.buyerRow').first()).toContainText('Fell below half')
  await expect(page.locator('.checkNumbers')).toContainText('66%')
  await page.getByRole('switch', { name: 'Exclude largest buyer' }).click()
  await expect(page.locator('.checkNumbers')).toContainText('38%')
  await page.locator('.buyerStrand').nth(5).focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('#balance-5')).toBeVisible()
  await expect(page.locator('#balance-5')).toContainText('84,180.781478')
  await expect(page.locator('#balance-5 a[href*="/tx/"]')).toHaveCount(1)
  await page.getByText('How we counted', { exact: true }).click()
  await page.getByText('See all 10 buys', { exact: true }).click()
  await expect(page.locator('.quickTx')).toHaveCount(10)
  await fits(page)
  await btn(page, 'First check').click()
  await expect(page.locator('h1')).toContainText('6 of 10')
  await expect(page.locator('.comparison')).toHaveCount(0)
  await btn(page, '+5 min').click()
  await expect(page.locator('h1')).toContainText('6 of 10')
  await expect(page.locator('.comparison')).toContainText('Same count')
  await btn(page, '+15 min').click()
  await expect(page.locator('.recordedPair')).toContainText('sent an alert')
  await expect(page.locator('.comparison')).toContainText('16% to 66%')
  await expect(page).toHaveURL(new RegExp(checkPath(EXAMPLE_CONFIRMED) + '$'))
  await btn(page, 'Share').click()
  const download = page.waitForEvent('download')
  await page.getByText('Save PNG').click()
  const png = PNG.sync.read(readFileSync(await (await download).path()))
  expect([png.width, png.height]).toEqual([1920, 1080])
  expect(readQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data).toBe(page.url())
  await page.keyboard.press('Escape')
  const html = await page.request.get(checkPath(EXAMPLE_SECOND))
  expect(await html.text()).toContain('6 of 10 buyers held')
})

test('symbols require a deliberate selection, an invalid message stays private and a cancelled request cannot redirect', async ({
  page,
}) => {
  await home(page)
  const q = input(page)
  const pending: string[] = []
  page.on('request', (r) => pending.push(r.url()))
  await q.fill('https://t.me/private-group/392')
  await btn(page, 'Check').click()
  await expect(page.getByRole('alert')).toContainText('Paste a Solana token')
  expect(pending.some((s) => s.includes('private-group'))).toBe(false)
  await q.fill(token + ' ' + address)
  await btn(page, 'Check').click()
  await expect(page.getByRole('alert')).toContainText('multiple addresses')
  expect(pending.some((s) => s.includes(token) || s.includes(address))).toBe(false)
  await page.route('**/api/search?q=santa', (route) =>
    route.fulfill({ json: { pools: [example.pool], source: example.source } }),
  )
  await q.fill('$santa')
  await q.press('Enter')
  await expect(page.locator('.chooseToken button')).toHaveCount(1)
  expect(pending.some((s) => s.endsWith('/api/checks'))).toBe(false)
  let release!: () => void
  const hold = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/checks', async (route) => {
    await hold
    await route.fulfill({ json: example }).catch(() => undefined)
  })
  await page.locator('.chooseToken button').click()
  await btn(page, 'Cancel').click()
  release()
  await expect(page.locator('.lookupStatus')).toHaveCount(0)
  await q.fill('second search')
  await expect(q).toHaveValue('second search')
  await expect(page).toHaveURL(/\/$/)
})

test('a browser owns its watch. Anonymous proof, labels, and stop requests stay separate', async ({
  request,
  browser,
  baseURL,
}) => {
  const headers = { 'X-Layover': 'web' }
  const path = '/api/checks/' + EXAMPLE_FIRST
  const watch = path + '/watch'
  const label = path + '/label'
  const peer = await browser.newContext({ baseURL })
  try {
    expect((await request.put(watch)).status()).toBe(403)
    const saved = await request.put(watch, { headers })
    expect(saved.status()).toBe(200)
    expect(saved.headers()['set-cookie']).toContain('HttpOnly')
    expect((await request.put(label, { headers, data: { label: 'Hidden channel' } })).status()).toBe(200)
    await expect((await request.get('/api/desk')).json()).resolves.toMatchObject({
      tracking: [{ label: 'Hidden channel' }],
    })
    const proof = await peer.request.get(path)
    expect(proof.status()).toBe(200)
    expect(await proof.text()).not.toContain('Hidden channel')
    expect((await peer.request.put(label, { headers, data: { label: 'Overwrite' } })).status()).toBe(404)
    const other = await peer.request.delete(watch, { headers })
    expect((await other.json()).tracking).toEqual([])
    expect((await (await request.get('/api/desk')).json()).tracking[0].label).toBe('Hidden channel')
    expect((await request.put(label, { headers, data: { label: 'x'.repeat(41) } })).status()).toBe(400)
  } finally {
    await request.delete(watch, { headers })
    await peer.close()
  }
})

test('live quick check, one-tap watch, private source, recheck and removal from the same phone', async ({
  page,
  browser,
  baseURL,
}) => {
  test.skip(!process.env.LIVE, 'Set LIVE=1 to read a public Solana pool')
  test.setTimeout(90000)
  await page.setViewportSize({ width: 390, height: 812 })
  await page.goto('/')
  await input(page).fill(token)
  await btn(page, 'Check').click()
  await expect(page.locator('.answer h1')).toBeVisible({ timeout: 55000 })
  const id = page.url().split('/').at(-1)
  const original = (await (await page.request.get('/api/checks/' + id)).json()) as Check
  expect(original.pool.mint).toBe(token)
  expect(original.buyers.length).toBeGreaterThan(0)
  const peer = await browser.newPage({ baseURL })
  try {
    await btn(page, 'Watch for 24h').click()
    await btn(page, 'Add a private source label').click()
    await page.getByLabel('Where did you see this token?').fill('A personal source')
    await btn(page, 'Save label').click()
    await expect(page.locator('.labelButton')).toContainText('A personal source')
    await peer.goto(page.url())
    await expect(btn(peer, 'Watch for 24h')).toBeEnabled()
    await expect(peer.locator('main')).not.toContainText('A personal source')
    await btn(page, 'Check again').click()
    await expect(page.locator('.comparison')).toBeVisible({ timeout: 20000 })
    const later = (await (
      await page.request.get('/api/checks/' + page.url().split('/').at(-1))
    ).json()) as Check
    expect(later.buyers).toEqual(original.buyers)
    expect(later.previous).toEqual(original.current)
    expect(later.group).toBe(original.group)
    await btn(page, 'Home').click()
    await expect(page.locator('.frontList')).toContainText('A personal source')
    await page.reload()
    await expect(page.locator('.frontList')).toContainText('A personal source')
    await page.goto('/following')
    await expect(page.locator('.compareLabels')).toContainText('A personal source')
    await fits(page)
    await page.getByRole('button', { name: /Remove .* watch/ }).click()
    await btn(page, 'Remove').click()
    await expect(page.locator('.watchGroup')).toHaveCount(0)
    const desk = (await (await page.request.get('/api/desk')).json()) as DeskData
    expect(desk.tracking).toEqual([])
  } finally {
    await page.request.delete('/api/checks/' + id + '/watch', { headers: { 'X-Layover': 'web' } })
    await peer.close()
  }
})
