// The authoring MCP server: every tool, the guide resource and the author_lesson prompt, on one McpServer.
// Node-only; imports only src/content (and what it needs), never the app's UI. Diagnostics go to stderr
// and never include lesson HTML or picture bytes.
//
// Tool calls are dispatched here rather than by the SDK's own handler, so that every refusal, including
// a wrong argument type or a missing argument, comes back as `{ errors: [{ path, message }] }` with
// isError (the SDK would return a bare text message). The tool list, resources and prompts are the SDK's.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { CallToolRequestSchema, type CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import type { ContentError } from '../../src/content/types'
import { createFileStore, type ContentStore } from '../store'
import { createChecker, type Checker, type CheckerOptions } from '../checker'
import { GUIDE_URI, authorLessonPrompt, authoringGuide } from '../guide'
import { MSG, Refusal, refuse, refused, type ToolContext, type ToolDef } from './common'
import { createLessonDom } from './dom'
import { exerciseTools } from './exercise'
import { imageTools } from './images'
import { lessonTools } from './lessons'
import { metaTools } from './meta'
import { publishingTools } from './publishing'
import { unitTools } from './units'

export const SERVER_NAME = 'access-sim-lessons'
export const SERVER_VERSION = '1.0.0'

/** The whole request, as JSON text; a picture (≤ 1 MB, about 1.4 MB as base64) fits easily. */
export const MAX_REQUEST_CHARS = 4 * 1024 * 1024

export const TOOLS: readonly ToolDef[] = [...metaTools, ...unitTools, ...lessonTools, ...imageTools, ...exerciseTools, ...publishingTools]

const AMSG = {
  unknownTool: (name: string) => `Unknown tool "${name}". The tools are: ${TOOLS.map(t => t.name).join(', ')}.`,
  missing: (p: string, what: string) => `${p} is missing: add it (${what}).`,
  wrongType: (p: string, what: string) => `${p} must be ${what}.`,
  unknownField: (p: string, key: string, allowed: string[]) =>
    `Unknown field "${key}"${p ? ` in ${p}` : ''}: remove it.${allowed.length ? ` The fields are: ${allowed.join(', ')}.` : ''}`,
  oneOf: (p: string, values: unknown[]) => `${p} must be one of: ${values.map(v => JSON.stringify(v)).join(', ')}.`,
  other: (p: string, message: string) => `${p || 'The arguments'}: ${message}`,
  instructions: `Authoring tools for units and lessons of the database simulator. Read the resource ${GUIDE_URI} first (workflow, HTML rules, check kinds, publishing), or use the author_lesson prompt.`,
}

const WHAT: Record<string, string> = {
  string: 'text (a string)', number: 'a number', int: 'a whole number', boolean: 'true or false',
  array: 'a list ([ … ])', object: 'an object ({ … })', record: 'an object ({ … })',
}

const pathOf = (segments: readonly PropertyKey[]) =>
  segments.reduce<string>((p, s) => (typeof s === 'number' ? `${p}[${s}]` : p ? `${p}.${String(s)}` : String(s)), '')

/** Zod issues as path-bearing errors that name the field and the fix. */
function argumentErrors(error: z.ZodError, def: ToolDef): ContentError[] {
  return error.issues.flatMap((issue): ContentError[] => {
    const p = pathOf(issue.path)
    switch (issue.code) {
      case 'invalid_type': {
        const what = WHAT[issue.expected] ?? issue.expected
        return [{ path: p, message: /received undefined/.test(issue.message) ? AMSG.missing(p, what) : AMSG.wrongType(p, what) }]
      }
      case 'unrecognized_keys':
        return issue.keys.map(key => ({ path: p ? `${p}.${key}` : key, message: AMSG.unknownField(p, key, p ? [] : Object.keys(def.input)) }))
      case 'invalid_value':
        return [{ path: p, message: AMSG.oneOf(p, issue.values) }]
      default:
        return [{ path: p, message: AMSG.other(p, issue.message) }]
    }
  })
}

/** Which tool shows the current state after a failure we cannot explain. */
const readToolFor = (name: string) => (/lesson|exercise|criteria|example|image/.test(name) ? 'get_lesson' : 'get_unit')

const log = (line: string) => { process.stderr.write(`[${SERVER_NAME}] ${line}\n`) }

async function runTool(def: ToolDef, rawArgs: unknown, ctx: ToolContext): Promise<CallToolResult> {
  const args = rawArgs ?? {}
  const size = JSON.stringify(args).length
  if (size > MAX_REQUEST_CHARS) return refuse('', MSG.requestTooLarge(size, MAX_REQUEST_CHARS))
  const parsed = z.strictObject(def.input).safeParse(args)
  if (!parsed.success) return refused(argumentErrors(parsed.error, def))
  try {
    return await def.run(parsed.data as Record<string, unknown>, ctx)
  } catch (e) {
    if (e instanceof Refusal) return refused(e.errors, e.extra)
    // Never the arguments (they may hold lesson HTML or picture bytes): the tool name and the error only.
    const why = e instanceof Error ? `${e.name}: ${e.message}`.slice(0, 300) : 'unknown error'
    log(`${def.name} failed: ${why}`)
    return refuse('', MSG.failed(def.name, readToolFor(def.name)))
  }
}

export interface AuthoringServerOptions {
  /** Repository root: content/units and public/lesson-assets live under it. */
  root: string
  /** A different store (tests); by default the file store under `root`. */
  store?: ContentStore
  /** Time limit of one lesson dry run; default LESSON_CHECK_TIMEOUT_MS or 20 s. */
  checkTimeoutMs?: number
  /** Resident memory limit of the check worker in MB; default LESSON_CHECK_MEMORY_MB or 1024. */
  checkMemoryMb?: number
  /** Options for the check worker itself (tests). */
  checker?: CheckerOptions
}

export interface AuthoringServerHandles {
  checker: Checker
  /** Tool calls still running (the stdio entry waits for them before exiting). */
  inFlight: Set<Promise<unknown>>
}
const handles = new WeakMap<McpServer, AuthoringServerHandles>()
/** The check worker and in-flight calls of a server made by createAuthoringServer. */
export const handlesOf = (server: McpServer): AuthoringServerHandles | undefined => handles.get(server)

export function createAuthoringServer(opts: AuthoringServerOptions): McpServer {
  const dom = createLessonDom()
  const checker = createChecker({ timeoutMs: opts.checkTimeoutMs, memoryMb: opts.checkMemoryMb, ...opts.checker })
  const ctx: ToolContext = { store: opts.store ?? createFileStore(opts.root, { window: dom.window }), dom, checker }
  const inFlight = new Set<Promise<unknown>>()
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION }, { instructions: AMSG.instructions })
  const byName = new Map(TOOLS.map(t => [t.name, t]))

  for (const def of TOOLS) {
    server.registerTool(def.name, { title: def.title, description: def.description, inputSchema: def.input, annotations: { title: def.title, ...def.annotations } },
      (args: unknown) => runTool(def, args, ctx))
  }
  // Our own dispatcher for tools/call (see the header); listing stays with the SDK.
  server.server.removeRequestHandler('tools/call')
  server.server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    const def = byName.get(request.params.name)
    if (!def) return refuse('name', AMSG.unknownTool(request.params.name))
    const call = runTool(def, request.params.arguments, { ...ctx, signal: extra.signal })
    inFlight.add(call)
    try { return await call } finally { inFlight.delete(call) }
  })

  const guide = authoringGuide(TOOLS.map(t => ({ name: t.name, title: t.title, description: t.description })))
  server.registerResource('authoring-guide', GUIDE_URI, {
    title: 'Authoring guide',
    description: 'How to write units and lessons with these tools: workflow, allowed HTML, pictures, success criteria, check kinds, validation, publishing.',
    mimeType: 'text/markdown',
  }, async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'text/markdown', text: guide }] }))

  server.registerPrompt('author_lesson', {
    title: 'Author a lesson',
    description: 'Walks through writing, validating and publishing one lesson with these tools.',
    argsSchema: {
      unitTitle: z.string().describe('The unit (topic) the lesson belongs to, e.g. "Queries".'),
      learningGoal: z.string().describe('What pupils should be able to do after the lesson, e.g. "sort a query by two fields".'),
    },
  }, ({ unitTitle, learningGoal }) => ({
    messages: [{ role: 'user', content: { type: 'text', text: authorLessonPrompt({ unitTitle, learningGoal }) } }],
  }))

  const close = server.close.bind(server)
  server.close = async () => { checker.stop(); await close() }
  handles.set(server, { checker, inFlight })
  return server
}

export const ARGUMENT_MESSAGES = AMSG
