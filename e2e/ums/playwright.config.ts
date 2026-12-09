import { rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, devices } from '@playwright/test'

// The UMS sign-in end-to-end test: a fake Keycloak + UMS on :5299, the real sign-in server
// (server/main.ts) on :8091, and a dev server on :5175 built with AUTH_PROVIDER=ums that sends /bff to it.
const root = resolve(import.meta.dirname, '../..')
const dataDir = resolve(root, 'test-results/e2e-ums-data')
rmSync(dataDir, { recursive: true, force: true })
export default defineConfig({
  testDir: '.',
  outputDir: resolve(root, 'test-results'),
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5175', viewport: { width: 1280, height: 720 } },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } } }],
  webServer: [
    { command: 'node e2e/ums/fakeIdp.mjs', cwd: root, url: 'http://localhost:5299/.well-known/jwks.json', reuseExistingServer: false },
    {
      command: 'node --experimental-strip-types --disable-warning=ExperimentalWarning server/main.ts',
      cwd: root,
      url: 'http://localhost:8091/bff/healthz',
      reuseExistingServer: false,
      env: {
        PORT: '8091',
        AUTH_PROVIDER: 'ums',
        PUBLIC_ORIGIN: 'http://localhost:5175',
        OIDC_ISSUER: 'http://localhost:5299/realms/mrsalih',
        OIDC_CLIENT_ID: 'db-sim',
        DB_SIM_OIDC_SECRET: 'e2e-secret',
        UMS_ORIGIN: 'http://localhost:5299',
        UMS_AUDIENCE: 'db-sim',
        // Signed-in work goes to a fresh store for each run (the config below empties it).
        DB_SIM_DATA_DIR: dataDir,
      },
    },
    {
      command: 'npm run dev -- --port 5175 --strictPort --bypass-lock',
      cwd: root,
      url: 'http://localhost:5175',
      reuseExistingServer: false,
      env: { VITE_AUTH_PROVIDER: 'ums', BFF_ORIGIN: 'http://localhost:8091' },
    },
  ],
})
