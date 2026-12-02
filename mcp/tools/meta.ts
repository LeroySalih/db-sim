// list_scenarios and describe_check_kinds: what the client needs to author a valid exercise without
// reading the code. Both come from the same data as the guide (src/content/scenarios.ts, describe.ts).
import { scenarios } from '../../src/content/scenarios'
import { COMMON_CHECK_FIELDS, describeCheckKinds } from '../../src/content/describe'
import { CHECK_NOTES } from '../guide'
import { done, type ToolDef } from './common'

export const metaTools: ToolDef[] = [
  {
    name: 'list_scenarios',
    title: 'List starting databases',
    description: 'Lists the scenarios a lesson\'s exercise can start from (id, title, description, tables). Each has visible data the pupil sees and hidden data used to catch answers that only fit the visible rows.',
    input: {},
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run() {
      return done({ scenarios: scenarios.map(s => ({ id: s.id, title: s.title, description: s.description, tables: [...s.tables], hasHiddenData: s.hasHiddenData })) })
    },
  },
  {
    name: 'describe_check_kinds',
    title: 'Describe check kinds',
    description: 'Explains every kind of check a success criterion can use: its purpose, its fields and a complete valid example, plus the fields every check has. Read this before set_success_criteria.',
    input: {},
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run() {
      return done({ kinds: describeCheckKinds() as unknown as Record<string, unknown>[], commonFields: COMMON_CHECK_FIELDS, notes: CHECK_NOTES })
    },
  },
]
