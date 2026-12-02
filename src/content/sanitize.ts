// Sanitiser for lesson HTML. Lesson bodies come from a tool call (the teacher's MCP client) and are
// rendered in pupils' browsers, so only a small allow-list of formatting survives and everything
// removed is reported in readable words. Used on write (MCP server, jsdom window) and again on
// render (browser). Pure: a fresh DOMPurify instance per call, so no hooks or state leak between calls.

/* oxlint-disable no-control-regex -- URLs are cleaned of control characters on purpose */
import createDOMPurify from 'dompurify'
import type { Config, WindowLike } from 'dompurify'

/** Largest `data:` image URI kept in a lesson body, in characters (200 KB). */
export const MAX_DATA_IMAGE_CHARS = 200 * 1024

const TAGS = ['p', 'br', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'strong', 'em', 'u', 'code', 'pre', 'blockquote',
  'table', 'thead', 'tbody', 'tr', 'th', 'td', 'img', 'a', 'span', 'div']

/** Attributes allowed per tag; `class` is allowed on every tag. */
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
  FORBID_ATTR: ['style', 'id', 'name', 'srcset', 'xmlns', 'formaction', 'action'],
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

const SAFE_ASSET = /^lesson-assets\/[A-Za-z0-9_.-]{1,200}$/
const DATA_IMAGE = /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/
const SAFE_HREF = /^(?:https?:\/\/|mailto:)[^\u0000-\u001f\u007f]+$/i
const PIXELS = /^\d{1,4}$/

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

export interface SanitizeOptions {
  /** The DOM to parse with. Defaults to the global `window` (browser, or a jsdom test environment). */
  window?: WindowLike
}

export interface SanitizeResult {
  html: string
  /** What was stripped, in readable words, each description once ("<script> element", "onclick attribute"). */
  removed: string[]
}

export function sanitizeLessonHtml(html: string, opts: SanitizeOptions = {}): SanitizeResult {
  // DOMPurify turns an empty string into '<!-->' internally, which would be reported as a comment.
  if (html === '') return { html: '', removed: [] }
  const win = opts.window ?? (globalThis as { window?: WindowLike }).window
  if (!win) throw new Error('sanitizeLessonHtml needs a DOM: pass { window } (for example from jsdom) when running in Node.')
  const purify = createDOMPurify(win)
  if (!purify.isSupported) throw new Error('sanitizeLessonHtml: this DOM is not supported by DOMPurify.')

  // Reasons for attributes our own rules removed, keyed by element and attribute name.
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
    if (tag === 'a' && name === 'href') {
      const href = cleanHref(v)
      if (SAFE_HREF.test(href)) data.attrValue = href
      else { data.keepAttr = false; note(node, name, `link href not allowed: ${short(v)}`) }
    } else if (tag === 'a' && name === 'target') {
      if (v !== '_blank') { data.keepAttr = false; note(node, name, `target attribute not allowed: ${short(v)}`) }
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

  // DOMPurify parses into a document and reports its <html>/<head>/<body> wrapper as removed;
  // only report those when the input really had such a tag.
  const wrapperTyped = new Set((html.match(/<\s*(html|head|body)\b/gi) ?? []).map(t => t.replace(/[<\s]/g, '').toLowerCase()))
  const removed: string[] = []
  for (const r of purify.removed) {
    if ('element' in r) {
      const n = r.element as Node
      const lc = n.nodeName.toLowerCase()
      if ((lc === 'html' || lc === 'head' || lc === 'body') && !wrapperTyped.has(lc)) continue
      if (lc === 'remove' && !/<\s*remove\b/i.test(html)) continue // FORCE_BODY's own marker element
      removed.push(n.nodeType === 1 ? `<${n.nodeName.toLowerCase()}> element`
        : n.nodeType === 8 ? 'comment'
        : n.nodeType === 4 ? 'CDATA section'
        : n.nodeType === 7 ? 'processing instruction'
        : `${n.nodeName.replace(/^#/, '')} node`)
    } else {
      const name = r.attribute?.name.toLowerCase()
      const reason = name ? reasons.get(r.from)?.get(name) : undefined
      removed.push(reason ?? `${name || 'an'} attribute`)
    }
  }
  return { html: out, removed: [...new Set([...removed, ...extra])] }
}
