// Running a query from the UI (Task 14): prepareQuery → (prompts in the Enter Parameter Value box)
// → executeQuery. A problem is shown in an error message box; Cancel on the prompts runs nothing.
//
// Every route into a query's Datasheet view runs the query FIRST and only switches the view when
// the run succeeded, so an error or Cancel leaves the document as it was (Design view stays, or a
// query opened from the navigation pane does not open):
//   - Design view: Run, View → Datasheet View, Ctrl+Enter and Home → View go through
//     QueryDesign's `canSwitchView('datasheet')`; SQL view's `canSwitchView` does the same.
//   - Navigation pane: `openObject('query', name, 'datasheet')` in ../commands.ts.
// The successful result is handed to the Datasheet view once (`hand` / `take`, keyed by document
// id); it is not a cache: the view re-runs whenever it is shown again after the workspace changed.
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { errorDialog, useApp } from '../../app/store'
import type { ResultSet } from '../../engine/database'
import type { QueryDef } from '../../model/types'
import type { CompiledQuery } from '../../query/compile'
import { executeQuery, prepareQuery } from '../../workspace/queryRun'
import type { Workspace } from '../../workspace/types'
import { ParameterDialog } from './ParameterDialog'

export interface RunOutcome {
  cq: CompiledQuery
  result: ResultSet
  answers: Record<string, string>
  /** The workspace the query ran against (the view re-runs when the workspace is a different one). */
  ws: Workspace
}

export type RunResult = { status: 'ok'; outcome: RunOutcome } | { status: 'cancelled' | 'failed' | 'busy' }

interface QueryRunner {
  /**
   * Runs `q` against the current workspace. With `answers`, prompts they already answer are not
   * asked again (used when a shown result is refreshed); any other prompt opens the box.
   */
  start: (q: QueryDef, answers?: Record<string, string>) => Promise<RunResult>
  /** Hands a successful run to the Datasheet view of `docId`, which takes it when it mounts. */
  hand: (docId: string, outcome: RunOutcome) => void
  take: (docId: string) => RunOutcome | undefined
  peek: (docId: string) => RunOutcome | undefined
}

const RunnerContext = createContext<QueryRunner | null>(null)

export function useQueryRunner(): QueryRunner {
  const r = useContext(RunnerContext)
  if (!r) throw new Error('useQueryRunner must be used inside <QueryRunProvider>')
  return r
}

/** Each prompt once (Access matches prompts ignoring case), in order of first appearance. */
export function uniquePrompts(params: string[]): string[] {
  const seen = new Set<string>()
  return params.filter((p) => {
    const k = p.toLowerCase()
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

const has = (answers: Record<string, string>, prompt: string) => Object.keys(answers).some((k) => k.toLowerCase() === prompt.toLowerCase())

export function QueryRunProvider({ children }: { children: ReactNode }) {
  const { state, confirm } = useApp()
  const wsRef = useRef(state.ws)
  useLayoutEffect(() => {
    wsRef.current = state.ws
  }, [state.ws])
  const busy = useRef(false)
  const handed = useRef(new Map<string, RunOutcome>())
  const [asking, setAsking] = useState<{ prompts: string[]; resolve: (a: Record<string, string> | null) => void } | null>(null)

  const ask = useCallback((prompts: string[]) => new Promise<Record<string, string> | null>((resolve) => setAsking({ prompts, resolve })), [])

  const start = useCallback(
    async (q: QueryDef, known?: Record<string, string>): Promise<RunResult> => {
      if (busy.current) return { status: 'busy' }
      busy.current = true
      try {
        const ws = wsRef.current
        const prepared = prepareQuery(ws, q)
        if (!prepared.ok) {
          await confirm(errorDialog(prepared.message))
          return { status: 'failed' }
        }
        const { cq } = prepared
        const prompts = uniquePrompts(cq.params)
        let answers: Record<string, string> = known ?? {}
        if (prompts.some((p) => !has(answers, p))) {
          const given = await ask(prompts)
          if (given === null) return { status: 'cancelled' }
          answers = given
        }
        const r = await executeQuery(ws, cq, answers)
        if (!r.ok) {
          await confirm(errorDialog(r.message))
          return { status: 'failed' }
        }
        return { status: 'ok', outcome: { cq, result: r.result, answers, ws } }
      } finally {
        busy.current = false
      }
    },
    [ask, confirm],
  )

  const hand = useCallback((docId: string, outcome: RunOutcome) => void handed.current.set(docId, outcome), [])
  const take = useCallback((docId: string) => {
    const o = handed.current.get(docId)
    handed.current.delete(docId)
    return o
  }, [])
  const peek = useCallback((docId: string) => handed.current.get(docId), [])

  const api = useMemo(() => ({ start, hand, take, peek }), [start, hand, take, peek])
  return (
    <RunnerContext.Provider value={api}>
      {children}
      {asking && (
        <ParameterDialog
          prompts={asking.prompts}
          onSubmit={(a) => {
            setAsking(null)
            asking.resolve(a)
          }}
          onCancel={() => {
            setAsking(null)
            asking.resolve(null)
          }}
        />
      )}
    </RunnerContext.Provider>
  )
}
