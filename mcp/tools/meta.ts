// list_scenarios, get_scenario and describe_check_kinds: what the client needs to author a valid exercise
// without reading the code. They come from the same data as the guide (src/content/scenarios.ts, describe.ts).
import { z } from 'zod'
import { resolveStart, scenarios } from '../../src/content/scenarios'
import { describeCheckKinds } from '../../src/content/describe'
import type { ExerciseStart } from '../../src/content/types'
import type { Dataset } from '../../src/model/types'
import { CHECK_NOTES, COMMON_FIELDS } from '../guide'
import { Refusal, done, type ToolDef } from './common'

/** At most `max` records per table, with the full counts. */
export function sampleData(data: Dataset, max: number): { data: Dataset; rowCounts: Record<string, number>; complete: boolean } {
  const out: Dataset = {}
  const rowCounts: Record<string, number> = {}
  let complete = true
  for (const [table, rows] of Object.entries(data)) {
    rowCounts[table] = rows.length
    out[table] = rows.slice(0, max)
    if (rows.length > max) complete = false
  }
  return { data: out, rowCounts, complete }
}

export const metaTools: ToolDef[] = [
  {
    name: 'list_scenarios',
    title: 'List starting databases',
    description: 'Lists the scenarios a lesson\'s exercise can start from (id, title, description, tables). Each has visible data the pupil sees and hidden data used to catch answers that only fit the visible rows. get_scenario shows one in full.',
    input: {},
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run() {
      return done({ scenarios: scenarios.map(s => ({ id: s.id, title: s.title, description: s.description, tables: [...s.tables], hasHiddenData: s.hasHiddenData })) })
    },
  },
  {
    name: 'get_scenario',
    title: 'Get a starting database',
    description: 'Returns a scenario as a start would make it: the resolved model (tables with their fields, types, sizes and primary keys; relationships; saved queries) and sample records (5 per table unless includeData is true). Use it to see the exact table and field names before writing checks or a model answer.',
    input: {
      scenario: z.string().describe('A scenario id from list_scenarios, e.g. "library".'),
      relationships: z.boolean().optional().describe('Optional (default true). false to see it without relationships.'),
      tables: z.array(z.string()).optional().describe('Optional. Keep only these tables.'),
      withoutKeys: z.array(z.string()).optional().describe('Optional. Remove these tables\' primary keys.'),
      includeData: z.boolean().optional().describe('Optional. true for every visible record; by default 5 per table.'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(args) {
      const start: ExerciseStart = { scenario: args.scenario as string, relationships: args.relationships !== false }
      if (args.tables !== undefined) start.tables = args.tables as string[]
      if (args.withoutKeys !== undefined) start.withoutKeys = args.withoutKeys as string[]
      const r = resolveStart(start)
      if (!r.ok) throw new Refusal(r.errors)
      const { data, rowCounts, complete } = sampleData(r.value.data, args.includeData === true ? Infinity : 5)
      return done({ scenario: start.scenario, model: r.value.model as unknown as Record<string, unknown>, data, rowCounts, complete })
    },
  },
  {
    name: 'describe_check_kinds',
    title: 'Describe check kinds',
    description: 'Explains every kind of check a success criterion can use: its purpose, its fields and a complete valid example, plus the fields every check has. Read this before set_success_criteria.',
    input: {},
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run() {
      return done({ kinds: describeCheckKinds() as unknown as Record<string, unknown>[], commonFields: COMMON_FIELDS, notes: CHECK_NOTES })
    },
  },
]
