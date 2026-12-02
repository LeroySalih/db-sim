import { resolve } from 'node:path'
import { defineConfig, devices } from '@playwright/test'

// The DINO sign-in end-to-end test: a fake DINO on :5199 and a dev server on :5174 built with
// VITE_DINO_ORIGIN pointing at it (the main config's server on :5173 has sign-in off).
const root = resolve(import.meta.dirname, '../..')
export default defineConfig({
  testDir: '.',
  outputDir: resolve(root, 'test-results'),
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5174', viewport: { width: 1280, height: 720 } },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } } }],
  webServer: [
    { command: 'node e2e/dino/fakeDino.mjs', cwd: root, url: 'http://localhost:5199/oauth/jwks', reuseExistingServer: true },
    {
      command: 'npm run dev -- --port 5174 --strictPort --bypass-lock',
      cwd: root,
      url: 'http://localhost:5174',
      reuseExistingServer: false,
      env: { VITE_DINO_ORIGIN: 'http://localhost:5199', VITE_DINO_CLIENT_ID: 'db-sim', VITE_DINO_AUDIENCE: 'db-sim' },
    },
  ],
})
