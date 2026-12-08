import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{ts,tsx}'],
    setupFiles: ['tests/setup.ts'],
    // The UI tests click through whole walkthroughs in jsdom: ~3 s each alone here, and over the 5 s
    // default when all files run at once on GitHub's smaller runners (the Release run failed on one).
    testTimeout: 20_000,
  },
})
