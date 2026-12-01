import { expect, test } from 'vitest'
import { loadSql } from '../../src/engine/sql'

test('loads sql.js and runs a query', async () => {
  const SQL = await loadSql()
  const db = new SQL.Database()
  expect(db.exec('select 1+1 as x')[0].values).toEqual([[2]])
})

test('loadSql is memoised', async () => {
  expect(await loadSql()).toBe(await loadSql())
})
