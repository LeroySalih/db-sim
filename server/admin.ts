// Admin commands for the work this server holds (dino-ums docs/integration/06-rules.md, "Exports and
// deletion"). UMS sends no deletion webhooks yet: run these when Leroy says UMS deleted a person or
// a group. Prints counts only (never names: the store has none).
//
//   docker exec db-sim-bff node --experimental-strip-types --disable-warning=ExperimentalWarning server/admin.ts counts
//   ... server/admin.ts delete-person <person_id>
//   ... server/admin.ts delete-group <group_id>
//   ... server/admin.ts backup        (a copy at <data>/backups/db-sim-predeploy.sqlite; deploy.sh runs it)
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { openWorkStore } from './store.ts'

const ID = /^[A-Za-z0-9-]{1,64}$/

export function runAdmin(args: string[], dataDir: string, out: (line: string) => void): number {
  const [cmd, id] = args
  const store = openWorkStore(join(dataDir, 'db-sim.sqlite'))
  try {
    if (cmd === 'backup') {
      const dir = join(dataDir, 'backups')
      mkdirSync(dir, { recursive: true })
      const file = join(dir, 'db-sim-predeploy.sqlite')
      rmSync(file, { force: true })
      store.backupTo(file)
      out(`copied to ${file}`)
      return 0
    }
    if (cmd === 'counts') {
      const c = store.counts()
      out(`people ${c.people}, saved tasks ${c.tasks}`)
      return 0
    }
    if ((cmd === 'delete-person' || cmd === 'delete-group') && id && ID.test(id)) {
      const n = cmd === 'delete-person' ? store.deletePerson(id) : store.deleteGroup(id)
      store.audit('admin', 'platform_admin', cmd, `${cmd === 'delete-person' ? 'person' : 'group'}:${id}`, n.people)
      out(`deleted: people ${n.people}, saved tasks ${n.tasks}, progress records ${n.meta}`)
      return 0
    }
    out('usage: admin.ts counts | backup | delete-person <person_id> | delete-group <group_id>')
    return 2
  } finally {
    store.close()
  }
}

if (process.argv[1]?.endsWith('admin.ts')) {
  process.exitCode = runAdmin(process.argv.slice(2), process.env.DB_SIM_DATA_DIR?.trim() || '/data', (l) => console.log(l))
}
