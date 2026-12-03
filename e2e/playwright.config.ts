import { resolve } from 'node:path'
import { defineConfig, devices } from '@playwright/test'

// End-to-end workflows in a real browser (Chromium only, at the 1280×720 the layout targets).
export default defineConfig({
  testDir: '.',
  // dino/ needs a fake DINO and a dev server built with sign-in on: it has its own config (npm run e2e:dino).
  testIgnore: ['dino/**', 'ums/**'],
  outputDir: '../test-results',
  reporter: [['list'], ['html', { outputFolder: '../playwright-report', open: 'never' }]],
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: 'http://localhost:5173',
    viewport: { width: 1280, height: 720 },
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } } }],
  webServer: {
    command: 'npm run dev -- --port 5173 --strictPort',
    cwd: resolve(import.meta.dirname, '..'),
    url: 'http://localhost:5173',
    reuseExistingServer: true,
  },
})
