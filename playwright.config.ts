import { defineConfig } from '@playwright/test'
const url = process.env.ORIGIN ?? 'http://127.0.0.1:8788'

export default defineConfig({
  testDir: 'tests',
  testMatch: '*.spec.ts',
  timeout: 45000,
  workers: 1,
  use: {
    baseURL: url,
    reducedMotion: 'reduce',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  webServer: process.env.ORIGIN
    ? undefined
    : { command: 'npm run dev', url: url + '/api/desk', reuseExistingServer: true, timeout: 120000 },
})
