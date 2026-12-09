// Signed-in pupils' work, kept on this server (in Saudi Arabia) in one SQLite file: node:sqlite, no
// npm packages. Everything is keyed on UMS ids only (person_id, group_id, school id, class ids):
// no names, emails, class names or rosters (dino-ums docs/integration/06-rules.md, "No shadow
// copies"). What a task holds is the pupil's own database work, as the browser sends it.
import { DatabaseSync } from 'node:sqlite'

/** One saved task as JSON is at most this long (as in the browser: src/storage/schema.ts). */
export const MAX_TASK_CHARS = 2 * 1024 * 1024
/** The meta record (current task and attempt events) as JSON is at most this long. */
export const MAX_META_CHARS = 4 * 1024 * 1024
/** At most this many saved tasks per person (the course has far fewer; old lessons are kept). */
export const MAX_TASKS = 600
const TASK_ID = /^[A-Za-z0-9][A-Za-z0-9:_-]{0,99}$/

export interface Scope {
  personId: string
  groupId: string
  /** The school of the person's pupil capacity (or their first capacity with a school), or null. */
  schoolId: string | null
  /** The person's pupil classes that the school covers for db-sim. */
  classIds: string[]
}

export interface PersonWork {
  personId: string
  classIds: string[]
  tasks: Record<string, unknown>
  meta: unknown
}

export class TooLarge extends Error {}
export class BadInput extends Error {}

export type WorkStore = ReturnType<typeof openWorkStore>

/** Opens (and if needed creates) the store at `path` (":memory:" in tests). */
export function openWorkStore(path: string) {
  const db = new DatabaseSync(path)
  db.exec(`
    pragma journal_mode = wal;
    pragma foreign_keys = on;
    create table if not exists person_scope (
      person_id text primary key,
      group_id text not null,
      school_id text,
      class_ids text not null default '[]',
      updated_at text not null
    );
    create index if not exists person_scope_group on person_scope (group_id);
    create index if not exists person_scope_school on person_scope (school_id);
    create table if not exists work_task (
      person_id text not null references person_scope (person_id) on delete cascade,
      task_id text not null,
      json text not null,
      updated_at text not null,
      primary key (person_id, task_id)
    );
    create table if not exists work_meta (
      person_id text primary key references person_scope (person_id) on delete cascade,
      json text not null,
      updated_at text not null
    );
    create table if not exists audit (
      id integer primary key,
      at text not null,
      actor text not null,
      capacity text not null,
      action text not null,
      target text not null,
      count integer not null
    );
  `)
  const now = () => new Date().toISOString()
  const tx = <T>(fn: () => T): T => {
    db.exec('begin')
    try {
      const out = fn()
      db.exec('commit')
      return out
    } catch (e) {
      db.exec('rollback')
      throw e
    }
  }

  const touchScope = (s: Scope) =>
    db
      .prepare(
        `insert into person_scope (person_id, group_id, school_id, class_ids, updated_at) values (?, ?, ?, ?, ?)
         on conflict (person_id) do update set group_id = excluded.group_id, school_id = excluded.school_id, class_ids = excluded.class_ids, updated_at = excluded.updated_at`,
      )
      .run(s.personId, s.groupId, s.schoolId, JSON.stringify(s.classIds), now())

  const parse = (json: string): unknown => JSON.parse(json)

  function workOf(personId: string): { tasks: Record<string, unknown>; meta: unknown } | null {
    const rows = db.prepare('select task_id, json from work_task where person_id = ?').all(personId) as { task_id: string; json: string }[]
    const meta = db.prepare('select json from work_meta where person_id = ?').get(personId) as { json: string } | undefined
    if (!rows.length && !meta) return null
    const tasks: Record<string, unknown> = {}
    for (const r of rows) tasks[r.task_id] = parse(r.json)
    return { tasks, meta: meta ? parse(meta.json) : null }
  }

  function checkTaskId(id: string) {
    if (!TASK_ID.test(id) || id === 'constructor' || id === 'prototype') throw new BadInput('task id')
  }

  return {
    /** The person's saved tasks and meta record, or null when nothing is saved. */
    load: (personId: string) => workOf(personId),

    saveTask(scope: Scope, taskId: string, json: string) {
      checkTaskId(taskId)
      if (json.length > MAX_TASK_CHARS) throw new TooLarge('task')
      const t = parse(json)
      if (typeof t !== 'object' || t === null || (t as { taskId?: unknown }).taskId !== taskId) throw new BadInput('task')
      tx(() => {
        touchScope(scope)
        const has = db.prepare('select 1 from work_task where person_id = ? and task_id = ?').get(scope.personId, taskId)
        if (!has) {
          const n = (db.prepare('select count(*) as n from work_task where person_id = ?').get(scope.personId) as { n: number }).n
          if (n >= MAX_TASKS) throw new TooLarge('tasks')
        }
        db.prepare(
          `insert into work_task (person_id, task_id, json, updated_at) values (?, ?, ?, ?)
           on conflict (person_id, task_id) do update set json = excluded.json, updated_at = excluded.updated_at`,
        ).run(scope.personId, taskId, json, now())
      })
    },

    saveMeta(scope: Scope, json: string) {
      if (json.length > MAX_META_CHARS) throw new TooLarge('meta')
      const m = parse(json)
      if (typeof m !== 'object' || m === null || !Array.isArray((m as { events?: unknown }).events)) throw new BadInput('meta')
      tx(() => {
        touchScope(scope)
        db.prepare(
          `insert into work_meta (person_id, json, updated_at) values (?, ?, ?)
           on conflict (person_id) do update set json = excluded.json, updated_at = excluded.updated_at`,
        ).run(scope.personId, json, now())
      })
    },

    clearTask(scope: Scope, taskId: string) {
      checkTaskId(taskId)
      db.prepare('delete from work_task where person_id = ? and task_id = ?').run(scope.personId, taskId)
    },

    /** "Reset everything": the person's tasks and meta go; their scope row stays. */
    clearAll(scope: Scope) {
      tx(() => {
        db.prepare('delete from work_task where person_id = ?').run(scope.personId)
        db.prepare('delete from work_meta where person_id = ?').run(scope.personId)
      })
    },

    /** Everyone in this group and school whose covered classes include `classId`. */
    workOfClass(groupId: string, schoolId: string, classId: string): PersonWork[] {
      const people = db.prepare('select person_id, class_ids from person_scope where group_id = ? and school_id = ?').all(groupId, schoolId) as { person_id: string; class_ids: string }[]
      return people
        .map((p) => ({ personId: p.person_id, classIds: parse(p.class_ids) as string[] }))
        .filter((p) => p.classIds.includes(classId))
        .flatMap((p) => {
          const w = workOf(p.personId)
          return w ? [{ ...p, ...w }] : []
        })
    },

    /** Everyone in this group at this school. */
    workOfSchool(groupId: string, schoolId: string): PersonWork[] {
      const people = db.prepare('select person_id, class_ids from person_scope where group_id = ? and school_id = ?').all(groupId, schoolId) as { person_id: string; class_ids: string }[]
      return people.flatMap((p) => {
        const w = workOf(p.person_id)
        return w ? [{ personId: p.person_id, classIds: parse(p.class_ids) as string[], ...w }] : []
      })
    },

    /** Deletes everything held for a UMS person_id. Returns the counts. */
    deletePerson(personId: string) {
      return tx(() => {
        const tasks = Number(db.prepare('delete from work_task where person_id = ?').run(personId).changes)
        const meta = Number(db.prepare('delete from work_meta where person_id = ?').run(personId).changes)
        const people = Number(db.prepare('delete from person_scope where person_id = ?').run(personId).changes)
        return { people, tasks, meta }
      })
    },

    /** Deletes everything held for everyone in a UMS group_id. Returns the counts. */
    deleteGroup(groupId: string) {
      return tx(() => {
        const ids = (db.prepare('select person_id from person_scope where group_id = ?').all(groupId) as { person_id: string }[]).map((r) => r.person_id)
        let tasks = 0
        let meta = 0
        for (const id of ids) {
          tasks += Number(db.prepare('delete from work_task where person_id = ?').run(id).changes)
          meta += Number(db.prepare('delete from work_meta where person_id = ?').run(id).changes)
        }
        const people = Number(db.prepare('delete from person_scope where group_id = ?').run(groupId).changes)
        return { people, tasks, meta }
      })
    },

    /** One audit row (ids and counts only). */
    audit(actor: string, capacity: string, action: string, target: string, count: number) {
      db.prepare('insert into audit (at, actor, capacity, action, target, count) values (?, ?, ?, ?, ?, ?)').run(now(), actor, capacity, action, target, count)
    },
    auditRows: () => db.prepare('select at, actor, capacity, action, target, count from audit order by id').all() as Record<string, unknown>[],

    counts: () => ({
      people: (db.prepare('select count(*) as n from person_scope').get() as { n: number }).n,
      tasks: (db.prepare('select count(*) as n from work_task').get() as { n: number }).n,
    }),

    /** A consistent copy of the whole file (for the nightly backup). */
    backupTo(file: string) {
      db.prepare('vacuum into ?').run(file)
    },

    close: () => db.close(),
  }
}
