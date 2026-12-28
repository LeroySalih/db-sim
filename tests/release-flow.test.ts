// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

// Merge into main, then Leroy approves on the dashboard. The dashboard reads the branch from
// deploy/dino-app.json, and looks for a workflow called tests.yml that ran on main.
const root = join(import.meta.dirname, '..')
const read = (path: string) => readFileSync(join(root, path), 'utf8')

test('live follows main', () => {
  expect(JSON.parse(read('deploy/dino-app.json')).prod.branch).toBe('main')
})

test('the Tests check runs the release test on pull requests and on main', () => {
  const yml = read('.github/workflows/tests.yml')
  expect(yml).toMatch(/pull_request:\n\s+branches: \[main\]/)
  expect(yml).toMatch(/push:\n\s+branches: \[main\]/)
  expect(yml).toMatch(/^ {2}tests:$/m)
  expect(yml).toContain('bash scripts/release-test.sh')
})

test('the old Release workflow is gone', () => {
  expect(existsSync(join(root, '.github/workflows/release.yml'))).toBe(false)
})
