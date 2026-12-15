import { expect, test } from '@playwright/test'

const entry = new URL('../web/index.html', import.meta.url).href
const local = 'http://127.0.0.1:8788/'

test('opening the source HTML from disk finds the running local app', async ({ page, baseURL }) => {
  test.skip(new URL(baseURL!).href !== local, 'The local launcher targets the default Worker')
  await page.goto(entry, { waitUntil: 'commit' })
  await expect(page).toHaveURL(local)
  await expect(page.getByRole('textbox', { name: 'Solana token address or symbol' })).toBeVisible()
})

test('a failed app download can be retried from the page', async ({ page }) => {
  const app = /\/(assets\/main-[^/]+\.js|main\.tsx)(\?.*)?$/
  await page.route(app, (route) => route.abort())
  await page.goto('/')
  await expect(page.getByText('Layover couldn’t load. Please try again.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open Layover' })).toBeHidden()
  await page.unroute(app)
  await page.getByRole('link', { name: 'Reload page' }).click()
  await expect(page.getByRole('textbox', { name: 'Solana token address or symbol' })).toBeVisible()
})

test('opening the file without a server leaves usable startup instructions', async ({ page }) => {
  await page.route(local + '**', (route) => route.abort('connectionrefused'))
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto(entry)
  await expect(page.getByRole('link', { name: 'Open Layover' })).toHaveAttribute('href', local)
  await expect(page.getByText('npm start', { exact: true })).toBeVisible()
  await expect(page).toHaveURL(entry)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})
