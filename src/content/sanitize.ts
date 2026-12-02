// Sanitiser for lesson HTML. Lesson bodies come from a tool call (the teacher's MCP client) and are
// rendered in pupils' browsers, so only a small allow-list of formatting survives and everything
// removed is reported in readable words. Used on write (MCP server, jsdom window) and again on
// render (browser). Pure: a fresh DOMPurify instance per pass, so no hooks or state leak between calls.
// Never throws: input it cannot handle safely gives `{ html: '', removed: [], error }`.

/* oxlint-disable no-control-regex -- URLs are cleaned of control characters on purpose */
import createDOMPurify from 'dompurify'
import type { Config, WindowLike } from 'dompurify'

/** Largest `data:` image URI kept in a lesson body, in characters (200 KB). */
export const MAX_DATA_IMAGE_CHARS = 200 * 1024

/** Limits checked on the raw text before it is parsed (deep or huge markup is slow or crashes the parser). */
export const SANITIZE_LIMITS = { maxChars: 200 * 1024, maxTags: 5000, maxDepth: 100 } as const

const TAGS = ['p', 'br', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'strong', 'em', 'u', 'code', 'pre', 'blockquote',
  'table', 'thead', 'tbody', 'tr', 'th', 'td', 'img', 'a', 'span', 'div']
const TAG_SET = new Set(TAGS)

/** Attributes allowed per tag; `class` is allowed on every tag, with `lesson-*` tokens only. */
const ATTRS_BY_TAG: Record<string, readonly string[]> = {
  a: ['href', 'rel', 'target'],
  img: ['src', 'alt', 'width', 'height'],
}
const ALL_ATTRS = ['class', ...new Set(Object.values(ATTRS_BY_TAG).flat())]

const CONFIG: Config = {
  ALLOWED_TAGS: TAGS,
  ALLOWED_ATTR: ALL_ATTRS,
  // Belt and braces: none of these are in the allow-list anyway.
  FORBID_TAGS: ['script', 'style', 'svg', 'math', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'form', 'input',
    'button', 'textarea', 'select', 'base', 'meta', 'link', 'template', 'noscript', 'title'],
  FORBID_ATTR: ['style', 'id', 'name', 'srcset', 'xmlns', 'formaction', 'action', 'is'],
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false,
  ALLOW_UNKNOWN_PROTOCOLS: false,
  ALLOW_SELF_CLOSE_IN_ATTR: false,
  // Only href and src are URIs; the other allowed attributes are plain values (checked by the hook).
  ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto):|lesson-assets\/)/i,
  ADD_URI_SAFE_ATTR: ['rel', 'target', 'width', 'height'],
  // Parse everything into <body>, so a leading <script>/<style>/<meta>/comment is not silently
  // hoisted into <head> (and so left out of the report).
  FORCE_BODY: true,
  KEEP_CONTENT: true,
  WHOLE_DOCUMENT: false,
  SAFE_FOR_TEMPLATES: false,
  RETURN_DOM: false,
  RETURN_DOM_FRAGMENT: false,
  RETURN_TRUSTED_TYPE: false,
}

/** The names the content store generates: `<8hex>-<safe-name>.<ext>`; checked loosely here as one safe file name. */
const SAFE_ASSET = /^lesson-assets\/[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.(?:png|jpe?g|gif|webp)$/i
const DATA_IMAGE = /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/
const SAFE_HREF = /^(?:https?:\/\/|mailto:)[^\u0000-\u001f\u007f]+$/i
const PIXELS = /^\d{1,4}$/
const CLASS_TOKEN = /^lesson-[a-z0-9-]{1,40}$/

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr', 'keygen'])
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript', 'plaintext'])

// ----- messages (drafted wording, listed in docs/superpowers/plans/ui-wording-for-review.md) -----
const ERR = {
  notText: 'Lesson text must be text.',
  noWindow: 'The lesson text cannot be cleaned here: no DOM is available (in Node, pass { window } from jsdom).',
  tooLong: (n: number) => `The text is too long: it has ${n} characters; the limit is ${SANITIZE_LIMITS.maxChars}.`,
  tooManyTags: `The text is too complicated: it has more than ${SANITIZE_LIMITS.maxTags} tags.`,
  tooDeep: `The text is too complicated: its tags are nested more than ${SANITIZE_LIMITS.maxDepth} deep.`,
  nothingKept: 'Nothing could be kept from this text.',
  unstable: 'The text could not be made safe: it changes each time it is cleaned.',
  failed: (why: string) => `The text could not be cleaned (${why}).`,
}

/** A value for a reason: control characters shown as \uXXXX, at most 60 characters. */
const short = (v: string) => {
  const t = v.length > 60 ? v.slice(0, 60) + '…' : v
  return t.replace(/[\u0000-\u001f\u007f]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
}

/** The URL a browser would see: tabs and newlines removed, leading/trailing controls and spaces trimmed, scheme lowercased. */
function cleanHref(v: string): string {
  const s = v.replace(/[\t\n\r]/g, '').replace(/^[\u0000- ]+|[\u0000- ]+$/g, '')
  return s.replace(/^[a-z][a-z0-9+.-]*:/i, m => m.toLowerCase())
}

/** Why an img src is refused, or null when it is allowed. */
function srcProblem(v: string): string | null {
  if (v.startsWith('data:')) {
    if (!DATA_IMAGE.test(v)) return `img src not allowed: ${short(v)}`
    if (v.length > MAX_DATA_IMAGE_CHARS) return `img src not allowed: ${short(v)} (too large: ${v.length} characters; the limit is ${MAX_DATA_IMAGE_CHARS})`
    return null
  }
  if (!SAFE_ASSET.test(v) || v.includes('..')) return `img src not allowed: ${short(v)}`
  return null
}

/**
 * One linear pass over the raw text, like a rough HTML tokenizer: counts tags, the deepest nesting
 * (opens minus closes of non-void tags; unclosed tags count as open) and collects the tag names used.
 * Comments, raw-text element content and quoted attribute values are skipped.
 */
function scan(s: string): { error?: string; names: Set<string> } {
  const names = new Set<string>()
  const lower = s.toLowerCase()
  const n = s.length
  let i = 0, tags = 0, depth = 0
  const tagRe = /<(\/?)([a-zA-Z][^\s/>]*)/y
  while (i < n) {
    const j = s.indexOf('<', i)
    if (j < 0) break
    if (s.startsWith('<!--', j)) { const k = s.indexOf('-->', j + 4); i = k < 0 ? n : k + 3; continue }
    if (s[j + 1] === '!' || s[j + 1] === '?') { const k = s.indexOf('>', j); i = k < 0 ? n : k + 1; continue }
    tagRe.lastIndex = j
    const m = tagRe.exec(s)
    if (!m) { i = j + 1; continue }
    const close = m[1] === '/'
    const name = m[2].toLowerCase()
    names.add(name)
    if (++tags > SANITIZE_LIMITS.maxTags) return { error: ERR.tooManyTags, names }
    // Skip the attributes up to the closing '>', honouring quoted values.
    let k = j + m[0].length
    while (k < n && s[k] !== '>') {
      if (s[k] === '=') {
        k++
        while (k < n && /\s/.test(s[k])) k++
        const q = s[k]
        if (q === '"' || q === "'") { const e = s.indexOf(q, k + 1); k = e < 0 ? n : e + 1; continue }
      }
      k++
    }
    if (close) depth = Math.max(0, depth - 1)
    else if (!VOID.has(name)) {
      if (++depth > SANITIZE_LIMITS.maxDepth) return { error: ERR.tooDeep, names }
    }
    i = k + 1
    if (!close && RAW_TEXT.has(name)) {
      const e = lower.indexOf('</' + name, i)
      i = e < 0 ? n : e
    }
  }
  return { names }
}

/** One DOMPurify pass with a fresh instance and our hooks. */
function purifyOnce(html: string, win: WindowLike): { html: string; removed: string[] } {
  // DOMPurify turns an empty string into '<!-->' internally, which would be reported as a comment.
  if (html === '') return { html: '', removed: [] }
  const purify = createDOMPurify(win)
  if (!purify.isSupported) throw new Error('this DOM is not supported by DOMPurify')

  // Reasons for attributes our own rules removed, keyed by element and attribute name ('' = already reported).
  const reasons = new WeakMap<Node, Map<string, string>>()
  const note = (el: Node, attr: string, reason: string) => {
    const m = reasons.get(el) ?? new Map<string, string>()
    m.set(attr, reason)
    reasons.set(el, m)
  }
  const extra: string[] = []

  purify.addHook('uponSanitizeAttribute', (node, data) => {
    const tag = node.nodeName.toLowerCase()
    const name = data.attrName
    if (name !== 'class' && !(ATTRS_BY_TAG[tag] ?? []).includes(name)) { data.keepAttr = false; return }
    const v = data.attrValue
    if (name === 'class') {
      const tokens = [...new Set(v.split(/[\t\n\f\r ]+/).filter(Boolean))]
      const kept = tokens.filter(t => CLASS_TOKEN.test(t))
      for (const t of tokens) if (!CLASS_TOKEN.test(t)) extra.push(`class token not allowed: ${short(t)}`)
      if (kept.length) data.attrValue = kept.join(' ')
      else { data.keepAttr = false; if (tokens.length) note(node, name, '') }
    } else if (tag === 'a' && name === 'href') {
      const href = cleanHref(v)
      if (SAFE_HREF.test(href)) data.attrValue = href
      else { data.keepAttr = false; note(node, name, `link href not allowed: ${short(v)}`) }
    } else if (tag === 'a' && name === 'target') {
      if (v.toLowerCase() === '_blank') data.attrValue = '_blank'
      else { data.keepAttr = false; note(node, name, `target attribute not allowed: ${short(v)}`) }
    } else if (tag === 'img' && name === 'src') {
      const problem = srcProblem(v)
      if (problem) { data.keepAttr = false; note(node, name, problem) }
    } else if (tag === 'img' && (name === 'width' || name === 'height')) {
      if (!PIXELS.test(v)) { data.keepAttr = false; note(node, name, `${name} attribute not allowed: ${short(v)}`) }
    }
  })

  purify.addHook('afterSanitizeAttributes', node => {
    const tag = node.nodeName.toLowerCase()
    if (tag === 'a') node.setAttribute('rel', 'noopener noreferrer')
    if (tag === 'img' && !node.hasAttribute('src')) {
      if (!reasons.get(node)?.has('src')) extra.push('<img> element without an allowed src')
      node.remove()
    }
  })

  const out = purify.sanitize(html, CONFIG) as unknown as string

  const removed: string[] = []
  for (const r of purify.removed) {
    if ('element' in r) {
      const node = r.element as Node
      const lc = node.nodeName.toLowerCase()
      // The parser's document wrapper and FORCE_BODY's marker: reported from the scan if the input had them.
      if (lc === 'html' || lc === 'head' || lc === 'body' || lc === 'remove') continue
      removed.push(node.nodeType === 1 ? `<${lc}> element`
        : node.nodeType === 8 ? 'comment'
        : node.nodeType === 4 ? 'CDATA section'
        : node.nodeType === 7 ? 'processing instruction'
        : `${lc.replace(/^#/, '')} node`)
    } else {
      const name = r.attribute?.name.toLowerCase()
      const reason = name ? reasons.get(r.from)?.get(name) : undefined
      if (reason === '') continue
      removed.push(reason ?? `${name || 'an'} attribute`)
    }
  }
  return { html: out, removed: [...removed, ...extra] }
}

/**
 * Parse and serialise once, the way the page will when it renders the HTML. An element parsed with
 * an `is` attribute keeps its "is value" after DOMPurify removes the attribute, and the serialiser
 * writes it back (`<p is="x">`); such elements are rebuilt without it.
 */
function reserialise(html: string, win: WindowLike): string {
  const doc = (win as unknown as Window).document
  const tpl = doc.createElement('template')
  tpl.innerHTML = html
  for (const el of Array.from(tpl.content.querySelectorAll('[is]'))) {
    const fresh = doc.createElement(el.localName)
    for (const a of Array.from(el.attributes)) if (a.name !== 'is') fresh.setAttribute(a.name, a.value)
    while (el.firstChild) fresh.appendChild(el.firstChild)
    el.replaceWith(fresh)
  }
  return tpl.innerHTML
}

export interface SanitizeOptions {
  /** The DOM to parse with. Defaults to the global `window` (browser, or a jsdom test environment). */
  window?: WindowLike
}

export interface SanitizeResult {
  html: string
  /** What was stripped, in readable words, each description once ("<script> element", "onclick attribute"). */
  removed: string[]
  /** Set when the text could not be cleaned at all; `html` is then '' and must not be saved as the lesson body. */
  error?: string
}

export function sanitizeLessonHtml(html: string, opts: SanitizeOptions = {}): SanitizeResult {
  const fail = (error: string): SanitizeResult => ({ html: '', removed: [], error })
  if (typeof html !== 'string') return fail(ERR.notText)
  if (html === '') return { html: '', removed: [] }
  if (html.length > SANITIZE_LIMITS.maxChars) return fail(ERR.tooLong(html.length))
  try {
    const win = opts.window ?? (globalThis as { window?: WindowLike }).window
    if (!win) return fail(ERR.noWindow)
    const scanned = scan(html)
    if (scanned.error) return fail(scanned.error)

    const first = purifyOnce(html, win)
    const removed = [...first.removed]
    // Reach a fixed point: what the page will parse must sanitise to itself.
    let current = reserialise(first.html, win)
    let stable = false
    for (let pass = 0; pass < 3; pass++) {
      const next = purifyOnce(current, win)
      removed.push(...next.removed)
      if (next.html === current) { stable = true; break }
      current = reserialise(next.html, win)
    }
    if (!stable) return fail(ERR.unstable)

    // Tags the parser dropped before DOMPurify saw them (<frameset>, a second <body>, …) or that sat
    // inside a removed element (<circle> in <svg>): report each disallowed tag name the input used.
    const reported = new Set(removed)
    for (const name of scanned.names) {
      if (!TAG_SET.has(name) && /^[a-z][a-z0-9-]*$/.test(name) && !reported.has(`<${name}> element`)) removed.push(`<${name}> element`)
    }
    const unique = [...new Set(removed)]
    if (current === '' && unique.length === 0 && html.trim() !== '') return fail(ERR.nothingKept)
    return { html: current, removed: unique }
  } catch (e) {
    return fail(ERR.failed(e instanceof Error ? e.message : String(e)))
  }
}
