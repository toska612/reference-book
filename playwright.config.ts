import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'
export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results/runs',
  timeout: 90000,
  workers: 1,
  expect: { timeout: 8000 },
  use: {
    actionTimeout: 10000,
    baseURL: 'http://127.0.0.1:4173',
    launchOptions: {
      executablePath:
        process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
    },
    viewport: { width: 1366, height: 840 },
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'node scripts/preview.mjs',
    url: 'http://127.0.0.1:4173',
    env: { PORT: '4173' },
    reuseExistingServer: false,
  },
})
