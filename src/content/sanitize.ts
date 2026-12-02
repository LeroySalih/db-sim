// Sanitiser for lesson HTML. Lesson bodies come from a tool call (the teacher's MCP client) and are
// rendered in pupils' browsers, so only a small allow-list of formatting survives and everything
// removed is reported in readable words. Used on write (MCP server, jsdom window) and again on
// render (browser). Pure: a fresh DOMPurify instance per pass, so no hooks or state leak between calls.
// Never throws: input it cannot handle safely gives `{ html: '', removed: [], error }`. The MCP server (on
// write) and the app (on render) must both call this same function, so they cannot disagree: any output
// it accepts passes its own limits again.
// A synchronous parse cannot be interrupted, so the LIMITS below are the only guard against slow input:
// they are checked before parsing (a scan that over-counts), on the parsed document before DOMPurify
// runs, and on the output. scripts/sanitize-search.ts searches for slow inputs (see the Task 1 report).
// Elements lessons can't use are dealt with by our own linear pre-pass (renamed, unwrapped by moving
// their children, or dropped with their content) before DOMPurify runs with KEEP_CONTENT off:
// DOMPurify's KEEP_CONTENT deep-clones the subtree of every removed element, which costs
// (nesting of removed elements) × (nodes).
// jsdom note for loader/bundle code: jsdom keeps WeakRef targets alive until the current event-loop
// job ends, so calling this in a tight synchronous loop grows the heap by about 1.8 MB per call until
// the loop yields (await a macrotask between calls).

/* oxlint-disable no-control-regex -- URLs are cleaned of control characters on purpose */
import createDOMPurify from 'dompurify'
import type { Config, WindowLike } from 'dompurify'

/** Largest `data:` image URI kept in a lesson body, in characters; bigger pictures go through add_image. */
export const MAX_DATA_IMAGE_CHARS = 50_000

/**
 * Limits on the lesson text (deep or huge markup is slow or crashes the parser). Checked on the raw
 * text (a scan that over-counts), on the parsed document before DOMPurify runs, and on the output,
 * so text accepted when it is saved is accepted again when it is rendered.
 * maxTags counts opening and closing tags (and comments, <!…>, <?…>); maxElements counts parsed elements.
 */
export const SANITIZE_LIMITS = {
  maxChars: 100 * 1024,
  maxTags: 2000,
  maxElements: 2000,
  maxDepth: 100,
  /**
   * Nesting work: every tag, and every entity in the text before it, adds its nesting depth. The DOM
   * (jsdom in particular) walks the ancestors on every insertion, so deep content costs depth × nodes.
   */
  maxNestingWork: 40_000,
  /** Opening tags of elements dropped with their content (script, style, svg, form controls …). Comments and <!…> do not count: the pre-pass leaves them out without copying anything. */
  maxDisallowedTags: 200,
  /** Attributes on one tag (Word and Google Docs pastes use a handful; the DOM handles long lists slowly). */
  maxAttributes: 100,
  /** Length of a link (href) or an image file name (src other than a data: image). */
  maxUrlChars: 2000,
  /** Entries in `removed` (the rest are summarised in one last entry). */
  maxRemovedEntries: 50,
  maxImages: 100,
  maxClassTokens: 8,
  maxClassChars: 200,
} as const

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
  ALLOWED_TAGS: [...TAGS, '#text'], // KEEP_CONTENT off no longer adds text nodes by itself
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
  // Our pre-pass has already unwrapped or dropped everything lessons can't use; anything DOMPurify still
  // removes goes with its content (no deep clones).
  KEEP_CONTENT: false,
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

/** Common equivalents renamed to an allowed tag (reported once as "<b> changed to <strong>"). */
const RENAME: Record<string, string> = { b: 'strong', i: 'em', h1: 'h2', h5: 'h4', h6: 'h4' }
/** Dropped together with their content; every other element lessons can't use is unwrapped (its content kept). */
const DROP = new Set(['script', 'style', 'noscript', 'template', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet',
  'svg', 'math', 'noembed', 'noframes', 'plaintext', 'xmp', 'title', 'textarea', 'select', 'option', 'optgroup', 'datalist',
  'input', 'button', 'audio', 'video', 'canvas', 'map', 'head', 'meta', 'link', 'base', 'param', 'source', 'track', 'portal'])
const FORMATTING = new Set(['a', 'b', 'big', 'code', 'em', 'font', 'i', 'nobr', 's', 'small', 'strike', 'strong', 'tt', 'u'])
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr', 'keygen'])

const thousands = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')

// ----- messages (drafted wording, listed in docs/superpowers/plans/ui-wording-for-review.md) -----
const ERR = {
  notText: 'Lesson text must be text.',
  noWindow: 'The lesson text cannot be cleaned here: no DOM is available (in Node, pass { window } from jsdom).',
  tooLongAfterCleaning: (n: number) => `The text is too long after cleaning (${thousands(n)} characters; the limit is ${thousands(SANITIZE_LIMITS.maxChars)}). Shorten it.`,
  tooLong: (n: number) => `The text is too long: it has ${n} characters; the limit is ${SANITIZE_LIMITS.maxChars}.`,
  tooManyTags: `The text is too complicated: it has more than ${SANITIZE_LIMITS.maxTags} tags (opening and closing).`,
  tooDeep: `The text is too complicated: it has more than ${SANITIZE_LIMITS.maxDepth} nested or unclosed elements.`,
  unsupported: "This environment's DOM can't be used for sanitising.",
  tooManyDisallowed: `The text is too complicated: it has more than ${SANITIZE_LIMITS.maxDisallowedTags} tags that are removed with their content (script, style, svg, form controls …).`,
  tooManyAttributes: `The text is too complicated: a tag has more than ${SANITIZE_LIMITS.maxAttributes} attributes. If you meant a less-than sign, write &lt;.`,
  longRunInTag: `The text is too complicated: it has a very long run of words or attributes between a "<" and the next ">" (more than ${2 * SANITIZE_LIMITS.maxAttributes}). If you pasted a page with a "<" sign in its text, write &lt; instead; otherwise remove very long attribute lists.`,
  tooMuchNesting: 'The text is too complicated: too much of it is inside deeply nested elements. Use fewer levels of nesting (close each element when it ends).',
  unclosedFormatting: 'The text is too complicated: too many unclosed formatting tags (<em>, <b> …). Close each one, e.g. <em>text</em>.',
  tooManyOutputTags: `The text is too complicated: it would make more than ${SANITIZE_LIMITS.maxTags} tags (each stray </p> or </br> makes a new element).`,
  tooManyImages: `The text has more than ${SANITIZE_LIMITS.maxImages} images.`,
  nothingKept: 'Nothing could be kept from this text.',
  unstable: 'The text could not be made safe: it changes each time it is cleaned.',
  tooComplicated: 'The text is too complicated to be saved safely. Make it simpler.',
}

/** A value for a reason: control characters shown as \uXXXX, at most 60 characters. */
const short = (v: string) => {
  const t = v.length > 60 ? v.slice(0, 60) + '…' : v
  return t.replace(/[\u0000-\u001f\u007f]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
}

/**
 * The URL a browser would see: tabs and newlines removed, leading/trailing controls and spaces
 * trimmed (with an index loop: a regex such as /[\u0000- ]+$/ backtracks quadratically on a long
 * run of spaces in the middle), scheme lowercased.
 */
function cleanHref(v: string): string {
  const s = v.replace(/[\t\n\r]/g, '')
  let a = 0
  let b = s.length
  while (a < b && s.charCodeAt(a) <= 0x20) a++
  while (b > a && s.charCodeAt(b - 1) <= 0x20) b--
  return s.slice(a, b).replace(/^[a-z][a-z0-9+.-]*:/i, m => m.toLowerCase())
}

/** Why a link is refused, or null when it is allowed (then `cleanHref(v)` is the value to keep). */
function hrefProblem(v: string): string | null {
  if (v.length > SANITIZE_LIMITS.maxUrlChars) return `link href too long: ${short(v)} (at most ${SANITIZE_LIMITS.maxUrlChars} characters)`
  const href = cleanHref(v)
  for (let k = 0; k < href.length; k++) {
    const c = href.charCodeAt(k)
    if (c <= 0x20 || c === 0x7f) return `link href not allowed: ${short(v)} (spaces or control characters inside)`
  }
  return SAFE_HREF.test(href) ? null : `link href not allowed: ${short(v)}`
}

/** Why an img src is refused, or null when it is allowed. */
function srcProblem(v: string): string | null {
  if (v.startsWith('data:')) {
    if (!DATA_IMAGE.test(v)) return `img src not allowed: ${short(v)}`
    if (v.length > MAX_DATA_IMAGE_CHARS) return `image too large: use add_image (a data: image may have at most ${MAX_DATA_IMAGE_CHARS} characters; this one has ${v.length})`
    return null
  }
  if (v.length > SANITIZE_LIMITS.maxUrlChars) return `img src too long: ${short(v)} (at most ${SANITIZE_LIMITS.maxUrlChars} characters)`
  if (!SAFE_ASSET.test(v) || v.includes('..')) return `img src not allowed: ${short(v)}`
  return null
}

/** "<name> element", with a long name cut short. */
const elementNote = (name: string) => `<${short(name)}> element`

/** Raw text and RCDATA elements: their content is text up to the matching end tag (not inside <svg>/<math>). */
const RAW_TEXT_ELEMENTS = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes'])

const isSpaceCode = (c: number) => c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0c || c === 0x0d
const isAsciiLetter = (c: number) => (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a)

/**
 * A small HTML tokenizer (the states of the HTML spec that matter for cost), linear in the text:
 * data; tag open; end tag open; tag name; before / after attribute name ('=' where a name should
 * start begins a name); attribute name; before attribute value; double / single quoted and
 * unquoted values; self-closing start tag; comments (`<!--` … `-->` or `--!>`, with `<!-->` and
 * `<!--->`); bogus comments (`<!…>`, `<?…>`, `</` + non-letter); raw text / RCDATA elements
 * (script, style, textarea, title, xmp, iframe, noembed, noframes) whose content ends only at the
 * matching `</name` followed by whitespace, '/' or '>' (not inside <svg>/<math>); plaintext.
 * <noscript> is markup here, as in DOMParser (scripting off). Where this differs from the real
 * tokenizer (script escapes, CDATA in foreign content, leaving foreign content) it reads MORE text
 * as markup, so attribute counts are over-counts, never under-counts.
 * Returns the largest number of attributes on one tag (start or end; duplicates counted; stops
 * once above `limit`) and which characters are inside tags (for nesting work).
 */
function tokenize(s: string, limit: number): { maxAttributes: number; inTag: Uint8Array } {
  const n = s.length
  const inTag = new Uint8Array(n)
  const lower = s.toLowerCase()
  let maxAttributes = 0
  let svg = 0
  let math = 0
  let i = 0
  while (i < n) {
    const lt = s.indexOf('<', i)
    if (lt < 0) break
    const c = s.charCodeAt(lt + 1)
    if (Number.isNaN(c)) break
    if (c === 0x21 /* ! */) {
      if (s.startsWith('--', lt + 2)) {
        const k = lt + 4
        if (s[k] === '>') { i = k + 1; continue }
        if (s[k] === '-' && s[k + 1] === '>') { i = k + 2; continue }
        const e1 = s.indexOf('-->', k)
        const e2 = s.indexOf('--!>', k)
        const ends = [e1 < 0 ? n : e1 + 3, e2 < 0 ? n : e2 + 4]
        i = Math.min(...ends)
        continue
      }
      const e = s.indexOf('>', lt + 2)
      i = e < 0 ? n : e + 1
      continue
    }
    if (c === 0x3f /* ? */) { const e = s.indexOf('>', lt + 2); i = e < 0 ? n : e + 1; continue }
    let k: number
    let close = false
    if (c === 0x2f /* / */) {
      const d = s.charCodeAt(lt + 2)
      if (d === 0x3e /* > */) { i = lt + 3; continue }
      if (Number.isNaN(d)) break
      if (!isAsciiLetter(d)) { const e = s.indexOf('>', lt + 2); i = e < 0 ? n : e + 1; continue }
      close = true
      k = lt + 2
    } else if (isAsciiLetter(c)) k = lt + 1
    else { i = lt + 1; continue } // '<' as text
    // Tag name.
    const nameStart = k
    while (k < n) {
      const d = s.charCodeAt(k)
      if (isSpaceCode(d) || d === 0x2f || d === 0x3e) break
      k++
    }
    const name = lower.slice(nameStart, k)
    // Attributes: a state machine over the rest of the tag.
    let count = 0
    let selfClosing = false
    let state = 0 // 0 before name, 1 name, 2 after name, 3 before value, 4 "value", 5 'value', 6 unquoted, 7 after quoted, 8 self-closing
    let end = n
    while (k < n) {
      const d = s.charCodeAt(k)
      if (state === 0) {
        if (isSpaceCode(d)) { k++; continue }
        if (d === 0x2f || d === 0x3e) { state = 2; continue } // reconsume in after attribute name
        count++; state = 1; k++ // '=' here starts a name too
        continue
      }
      if (state === 1) {
        if (isSpaceCode(d) || d === 0x2f || d === 0x3e) { state = 2; continue }
        if (d === 0x3d /* = */) { state = 3; k++; continue }
        k++; continue
      }
      if (state === 2) {
        if (isSpaceCode(d)) { k++; continue }
        if (d === 0x2f) { state = 8; k++; continue }
        if (d === 0x3d) { state = 3; k++; continue }
        if (d === 0x3e) { end = k + 1; break }
        count++; state = 1; k++; continue
      }
      if (state === 3) {
        if (isSpaceCode(d)) { k++; continue }
        if (d === 0x22) { state = 4; k++; continue }
        if (d === 0x27) { state = 5; k++; continue }
        if (d === 0x3e) { end = k + 1; break }
        state = 6; continue
      }
      if (state === 4 || state === 5) {
        const e = s.indexOf(state === 4 ? '"' : "'", k)
        if (e < 0) { k = n; break }
        k = e + 1; state = 7; continue
      }
      if (state === 6) {
        if (isSpaceCode(d)) { state = 0; k++; continue }
        if (d === 0x3e) { end = k + 1; break }
        k++; continue
      }
      if (state === 7) {
        if (isSpaceCode(d)) { state = 0; k++; continue }
        if (d === 0x2f) { state = 8; k++; continue }
        if (d === 0x3e) { end = k + 1; break }
        state = 0; continue
      }
      // state 8: self-closing start tag
      if (d === 0x3e) { selfClosing = true; end = k + 1; break }
      state = 0
    }
    if (count > maxAttributes) maxAttributes = count
    if (maxAttributes > limit) return { maxAttributes, inTag }
    const stop = Math.min(end, n)
    inTag.fill(1, lt, stop)
    if (k >= n && end === n) break // the tag runs to the end of the text
    i = stop
    if (close) {
      if (name === 'svg' && svg > 0) svg--
      if (name === 'math' && math > 0) math--
      continue
    }
    if (name === 'svg' && !selfClosing) svg++
    else if (name === 'math' && !selfClosing) math++
    if (svg + math > 0) continue
    if (name === 'plaintext') break
    if (RAW_TEXT_ELEMENTS.has(name)) {
      // Text up to the first matching end tag: '</name' followed by whitespace, '/' or '>' (or the end).
      let from = i
      for (;;) {
        const e = lower.indexOf('</' + name, from)
        if (e < 0) { i = n; break }
        const after = s.charCodeAt(e + 2 + name.length)
        if (Number.isNaN(after) || isSpaceCode(after) || after === 0x2f || after === 0x3e) { i = e; break }
        from = e + 2
      }
    }
  }
  return { maxAttributes, inTag }
}

/**
 * Tags after which the HTML tokenizer leaves its plain states (raw text, RCDATA, script data,
 * plaintext, foreign content with CDATA). Without them `tokenize` follows the tokenizer exactly; with
 * them it may be fooled, so the backstop also keeps a window open across '>' inside quoted values.
 */
const TOKENIZER_SWITCH = /<(?:script|style|textarea|title|xmp|iframe|noembed|noframes|plaintext|svg|math)/i

/** The backstop's limit: twice maxAttributes, because it also allows for attributes packed after quotes (`a="1"b="2"`). */
const BACKSTOP_ATTRIBUTES = 2 * SANITIZE_LIMITS.maxAttributes

/**
 * A backstop that does not depend on any tokenizer state, so it cannot under-count a real tag that a
 * mis-modelled state (comment, raw text, CDATA, foreign content) hides from `tokenize`. Every '<'
 * followed by an ASCII letter, wherever it is, opens a window (or continues the open one) that ends
 * at the next '>' character, whatever quotes say. In each window it counts the tokens separated by
 * whitespace or '/' and the quote characters. A real start tag's attribute names cannot contain
 * whitespace, '/' or '>', and two attributes without whitespace between them need a closing quote,
 * so a real tag whose attribute values contain no '>' has at most
 * (tokens - 1) + quotes / 2 attributes in its window. Text between a '>' and the next '<letter' is in
 * no window. Linear: each character is in at most one window.
 * Windows do not open at '</letter': an end tag's attributes create no element (parse5 also drops
 * duplicates after the first 64 names), so they cost nothing later; `tokenize` still counts them.
 */
function backstopAttributes(s: string, valueAware = TOKENIZER_SWITCH.test(s)): number {
  const n = s.length
  let max = 0
  // Value-aware windows (only when the text has a tag that switches the tokenizer's state): a quote
  // right after '=' (spaces allowed between) opens a possible quoted value; the next quote of that kind
  // not after '=' closes it; a '>' ends the window only when no value is open. Every real quoted value
  // is open here at least as long as in the tokenizer, so a '>' inside a real value never ends the window.
  // A quote right after '=' while a value of that kind is already open is ambiguous: either it closes
  // the open value (the value ended with '=', as in href="…?a=" or a data: image ending in "=="), or
  // the open value was not real and this quote starts a real value, which can only end at the NEXT
  // quote of that kind. Both are followed: the window takes the first reading (the value is closed),
  // and the count so far is carried to that next quote ("pending"), where it continues (merged with
  // the window open there, if any, by taking the larger counts). With no next quote such a value runs
  // to the end of the text, so its tag adds no more attributes. Still linear: each character is read
  // by at most one window, and each lookahead for the next quote ends where the next one could start.
  let nextLt = -2 // the next '<letter' at or after the scan position (-1: none left)
  const pending = { dq: -1, dqTokens: 0, dqQuotes: 0, sq: -1, sqTokens: 0, sqQuotes: 0 }
  let k = 0
  while (k < n) {
    if (nextLt !== -1 && nextLt < k) {
      let j = s.indexOf('<', k)
      while (j >= 0 && !isAsciiLetter(s.charCodeAt(j + 1))) j = s.indexOf('<', j + 1)
      nextLt = j
    }
    let start = nextLt < 0 ? n : nextLt
    if (pending.dq >= 0 && pending.dq < start) start = pending.dq
    if (pending.sq >= 0 && pending.sq < start) start = pending.sq
    if (start >= n) break
    k = start
    let tokens = 0
    let quotes = 0
    let inToken = false
    let openDq = false
    let openSq = false
    let lastNonSpace = 0
    for (; k < n; k++) {
      if (k === pending.dq) { tokens = Math.max(tokens, pending.dqTokens); quotes = Math.max(quotes, pending.dqQuotes); pending.dq = -1 }
      if (k === pending.sq) { tokens = Math.max(tokens, pending.sqTokens); quotes = Math.max(quotes, pending.sqQuotes); pending.sq = -1 }
      const c = s.charCodeAt(k)
      if (c === 0x3e && !(valueAware && (openDq || openSq))) break
      if (isSpaceCode(c) || c === 0x2f) { inToken = false; if (c === 0x2f) lastNonSpace = c; continue }
      if (!inToken) { tokens++; inToken = true }
      if (c === 0x22 || c === 0x27) {
        quotes++
        const afterEquals = lastNonSpace === 0x3d
        const dq = c === 0x22
        if (valueAware && afterEquals && (dq ? openDq : openSq)) {
          const q = s.indexOf(dq ? '"' : "'", k + 1)
          if (q >= 0) {
            if (dq) { pending.dq = q; pending.dqTokens = tokens; pending.dqQuotes = quotes } else { pending.sq = q; pending.sqTokens = tokens; pending.sqQuotes = quotes }
          }
          if (dq) openDq = false
          else openSq = false
        } else if (dq) openDq = afterEquals
        else openSq = afterEquals
      }
      lastNonSpace = c
    }
    const bound = tokens - 1 + Math.floor(quotes / 2)
    if (bound > max) max = bound
    k++
  }
  return max
}

/** The backstop's count (exported for the differential test). */
export const backstopAttributesPerTag = (s: string): number => backstopAttributes(s)

/** The largest number of attributes the tokenizer reads on one tag (exported for the differential test). */
export const maxAttributesPerTag = (s: string): number => tokenize(s, Infinity).maxAttributes

/**
 * One linear pass over the raw text that OVER-counts, never under-counts: every '<' followed by a
 * letter, '/', '!' or '?' is a tag, whatever its context (inside a comment, an attribute value,
 * <textarea>, <noscript>, <svg><title> …). Depth uses a stack of names: a non-void opening tag
 * (also `<div/>`) pushes; a closing tag pops only when its name is at the top of the stack, or when
 * everything above the matching element is a formatting element (which the parser closes too, but
 * may re-open: so unclosed formatting elements also count towards the depth). Any other closer is
 * ignored for the depth (the parser's adoption agency may keep nesting). Implied end tags are not
 * modelled: an unclosed <li>, <td> or <p> stays counted. Collects tag names.
 */
/** A character reference ("&amp;", "&#60;"): the parser inserts its text separately. A bare "&" does not split the text. */
const isCharRef = (s: string, at: number) => /[#a-zA-Z]/.test(s[at + 1] ?? '')

function scan(s: string): { error?: string; names: Set<string> } {
  const names = new Set<string>()
  const stack: string[] = []
  const nameRe = /([a-zA-Z][^\s/><]*)/y // not '<': a run of '<a<a<a' must not be re-scanned for every tag
  let tags = 0
  // The parser re-opens formatting elements (<b>, <em>, …) that were closed by an outer closer but not
  // by their own ("off the stack" here) before the next start tag or text: so every later opening tag
  // and every later closer that closes something may re-open each of them (an over-estimate).
  const openFormatting = new Map<string, number>()
  let unclosedFormatting = 0
  let offStack = 0
  let reopened = 0
  // Tags the output may have: a kept (or renamed) element gives two, <br> and <img> one; a stray </p>
  // makes <p></p> and a stray </br> makes <br>. Unwrapped and dropped elements give none.
  let outTags = 0
  let disallowed = 0
  let images = 0
  let work = 0
  let lastTagEnd = 0
  // Attributes are counted by a real (small) tokenizer, which also tells which characters are inside
  // tags: character references there are attribute values, not text insertions (no nesting work).
  // Then the state-independent backstop: it cannot be fooled by a mis-modelled comment or raw text.
  // Its own wording: what it found is a long run between '<' and '>', not necessarily one tag.
  const tokens = tokenize(s, SANITIZE_LIMITS.maxAttributes)
  if (tokens.maxAttributes > SANITIZE_LIMITS.maxAttributes) return { error: ERR.tooManyAttributes, names }
  if (backstopAttributes(s) > BACKSTOP_ATTRIBUTES) return { error: ERR.longRunInTag, names }
  const inTag = tokens.inTag
  for (let j = s.indexOf('<'); j >= 0; j = s.indexOf('<', j + 1)) {
    const c = s[j + 1]
    if (c === undefined) break
    const close = c === '/'
    if (!(close || c === '!' || c === '?' || /[a-zA-Z]/.test(c))) continue
    // Nesting work for this tag and for the text (each entity is a separate insertion) before it.
    const depth = 1 + stack.length + unclosedFormatting
    for (let e = s.indexOf('&', lastTagEnd); e >= 0 && e < j; e = s.indexOf('&', e + 1)) if (!inTag[e] && isCharRef(s, e)) work += depth
    work += depth
    lastTagEnd = j + 1
    if (work > SANITIZE_LIMITS.maxNestingWork) return { error: ERR.tooMuchNesting, names }
    if (++tags > SANITIZE_LIMITS.maxTags) return { error: ERR.tooManyTags, names }
    if (c === '!' || c === '?') continue
    nameRe.lastIndex = close ? j + 2 : j + 1
    const m = nameRe.exec(s)
    if (!m) continue
    const name = m[1].toLowerCase()
    names.add(name)
    if (!close && DROP.has(name) && ++disallowed > SANITIZE_LIMITS.maxDisallowedTags) return { error: ERR.tooManyDisallowed, names }
    if (!close && name === 'img' && ++images > SANITIZE_LIMITS.maxImages) return { error: ERR.tooManyImages, names }
    const at = close ? stack.lastIndexOf(name) : -1
    let closesOffStack = false
    if (FORMATTING.has(name)) {
      const open = openFormatting.get(name) ?? 0
      if (!close) { openFormatting.set(name, open + 1); unclosedFormatting++ }
      else if (open > 0) {
        openFormatting.set(name, open - 1); unclosedFormatting--
        if (at < 0 && offStack > 0) { offStack--; closesOffStack = true }
      }
    }
    if (!close || (at >= 0 && !closesOffStack) || name === 'p' || name === 'br') reopened += 2 * offStack
    if (close) {
      if (at >= 0) {
        let k = at + 1
        while (k < stack.length && FORMATTING.has(stack[k])) k++
        if (k === stack.length) {
          offStack += stack.length - at - 1 // formatting elements closed by an outer closer
          stack.length = at
        }
      } else if (name === 'p') outTags += 2
      else if (name === 'br') outTags += 1
    } else {
      const kept = TAG_SET.has(name) || RENAME[name] !== undefined
      // Inside <svg>/<math> (foreign content) no element is void: <col> or <br> there nests.
      const foreign = stack.includes('svg') || stack.includes('math')
      if (!VOID.has(name) || foreign) { stack.push(name); if (kept) outTags += 2 } else if (kept) outTags += 1
    }
    if (stack.length + unclosedFormatting > SANITIZE_LIMITS.maxDepth) return { error: ERR.tooDeep, names }
    if (outTags + reopened > SANITIZE_LIMITS.maxTags) {
      return { error: reopened >= outTags / 2 ? ERR.unclosedFormatting : ERR.tooManyOutputTags, names }
    }
  }
  // The text after the last tag.
  const depth = 1 + stack.length + unclosedFormatting
  for (let e = s.indexOf('&', lastTagEnd); e >= 0; e = s.indexOf('&', e + 1)) {
    if (inTag[e] || !isCharRef(s, e)) continue
    work += depth
    if (work > SANITIZE_LIMITS.maxNestingWork) return { error: ERR.tooMuchNesting, names }
  }
  return { names }
}

/**
 * Elements and deepest nesting under `root`, counted without recursion (template contents included);
 * stops early once a limit is passed. Returns true when within the limits.
 */
function withinLimits(root: Node, startDepth: number, startCount: number): boolean {
  // depth = number of element ancestors inside <body>; 100 nested elements give 0 … 99.
  let elements = startCount
  const stack: [Node, number][] = [[root, startDepth]]
  while (stack.length) {
    const [node, depth] = stack.pop()!
    if (node.nodeType === 1) {
      if (++elements > SANITIZE_LIMITS.maxElements || depth >= SANITIZE_LIMITS.maxDepth) return false
    }
    const content = (node as { content?: Node }).content
    if (content && content.nodeType === 11) stack.push([content, depth])
    for (let ch = node.firstChild; ch; ch = ch.nextSibling) stack.push([ch, node.nodeType === 1 ? depth + 1 : depth])
  }
  return true
}

/** Parses `html` the way DOMPurify does with FORCE_BODY: a whole document, scripting off, all of it in <body>. */
function parse(html: string, win: WindowLike): Document {
  return new win.DOMParser().parseFromString('<!DOCTYPE html><html><head></head><body>' + html, 'text/html')
}

/** Counters for tests: a deterministic proxy for the work done (independent of machine speed). */
export interface SanitizeStats {
  /** Parsed nodes the pre-pass visited, over all passes. */
  prepassNodes: number
  /** Nodes the pre-pass created in the rebuilt tree, over all passes. */
  createdNodes: number
  /** Elements DOMPurify examined, over all passes. */
  purifiedElements: number
  /** DOMPurify passes run. */
  passes: number
}

const HTML_NS = 'http://www.w3.org/1999/xhtml'

/**
 * Linear pre-pass (no recursion). Copies the parsed body into a fresh, detached <div>: allowed
 * elements are re-created with their attributes, common equivalents are renamed (<b> to <strong>),
 * script-like elements are left out with their content, comments are left out, and every other
 * element lessons can't use is unwrapped (its children are copied into its parent's copy). Building
 * a new detached tree top-down never moves or removes a node with children, which in jsdom costs the
 * size of the moved subtree each time (so unwrapping nested elements by moving would cost
 * nesting × nodes). Re-creating elements also drops any parse-time "is" value.
 */
function prepass(body: Element, notes: string[], stats?: SanitizeStats): Element {
  const doc = body.ownerDocument
  const holder = doc.createElement('div')
  const stack: [Node, Node][] = []
  for (let ch = body.lastChild; ch; ch = ch.previousSibling) stack.push([ch, holder])
  while (stack.length) {
    const [node, parent] = stack.pop()!
    if (stats) stats.prepassNodes++
    if (node.nodeType === 3) {
      parent.appendChild(doc.createTextNode(node.nodeValue ?? ''))
      if (stats) stats.createdNodes++
      continue
    }
    if (node.nodeType === 8 || node.nodeType === 4 || node.nodeType === 7) {
      notes.push(node.nodeType === 8 ? 'comment' : node.nodeType === 4 ? 'CDATA section' : 'processing instruction')
      continue
    }
    if (node.nodeType !== 1) continue
    const el = node as Element
    const name = el.localName.toLowerCase()
    let target: Node = parent
    if (el.namespaceURI !== HTML_NS || DROP.has(name)) { notes.push(elementNote(name)); continue }
    // A table's <caption> would end up after the table once unwrapped: keep it before it, as a paragraph.
    if (name === 'caption' && parent.nodeType === 1 && (parent as Element).localName === 'table' && parent.parentNode) {
      const p = doc.createElement('p')
      parent.parentNode.insertBefore(p, parent)
      notes.push('<caption> changed to <p> before the table')
      if (stats) stats.createdNodes++
      for (let ch = el.lastChild; ch; ch = ch.previousSibling) stack.push([ch, p])
      continue
    }
    // Google Docs wraps a whole paste in <b style="font-weight:normal" id="docs-internal-guid-…">: unwrap it, not bold it.
    const docsWrapper = name === 'b' && (el.getAttribute('id') ?? '').startsWith('docs-internal-guid')
    if (!docsWrapper && (TAG_SET.has(name) || RENAME[name])) {
      const fresh = doc.createElement(RENAME[name] ?? name)
      for (const a of Array.from(el.attributes)) {
        try { fresh.setAttribute(a.name, a.value) } catch { notes.push(`${short(a.name.toLowerCase())} attribute`) }
      }
      if (RENAME[name]) notes.push(`<${name}> changed to <${RENAME[name]}>`)
      parent.appendChild(fresh)
      if (stats) stats.createdNodes++
      target = fresh
    } else {
      notes.push(elementNote(name)) // unwrapped: its children go into the parent's copy
    }
    for (let ch = el.lastChild; ch; ch = ch.previousSibling) stack.push([ch, target])
  }
  return holder
}

/** One pass: parse, pre-pass, then DOMPurify (fresh instance, our hooks) in place on the rebuilt, detached <div>. */
function purifyOnce(html: string, win: WindowLike, stats?: SanitizeStats, parsed?: Document): { html: string; removed: string[] } {
  // DOMPurify turns an empty string into '<!-->' internally, which would be reported as a comment.
  if (html === '') return { html: '', removed: [] }
  const purify = createDOMPurify(win)
  if (!purify.isSupported) throw new Error('this DOM is not supported by DOMPurify')
  const doc = parsed ?? parse(html, win)
  const notes: string[] = []
  const holder = prepass(doc.body, notes, stats)
  if (stats) stats.passes++

  // Reasons for attributes our own rules removed, keyed by element and attribute name ('' = already reported).
  const reasons = new WeakMap<Node, Map<string, string>>()
  const note = (el: Node, attr: string, reason: string) => {
    const m = reasons.get(el) ?? new Map<string, string>()
    m.set(attr, reason)
    reasons.set(el, m)
  }
  const extra: string[] = []

  if (stats) purify.addHook('uponSanitizeElement', node => { if (node.nodeType === 1) stats.purifiedElements++ })
  purify.addHook('uponSanitizeAttribute', (node, data) => {
    const tag = node.nodeName.toLowerCase()
    const name = data.attrName
    if (name !== 'class' && !(ATTRS_BY_TAG[tag] ?? []).includes(name)) { data.keepAttr = false; return }
    const v = data.attrValue
    if (name === 'class') {
      if (v.length > SANITIZE_LIMITS.maxClassChars) {
        data.keepAttr = false
        note(node, name, `class attribute too long: ${short(v)} (at most ${SANITIZE_LIMITS.maxClassChars} characters)`)
        return
      }
      const tokens = [...new Set(v.split(/[\t\n\f\r ]+/).filter(Boolean))]
      const valid = tokens.filter(t => CLASS_TOKEN.test(t))
      const kept = valid.slice(0, SANITIZE_LIMITS.maxClassTokens)
      for (const t of tokens) if (!CLASS_TOKEN.test(t)) extra.push(`class token not allowed: ${short(t)}`)
      for (const t of valid.slice(SANITIZE_LIMITS.maxClassTokens)) extra.push(`class token dropped: ${short(t)} (at most ${SANITIZE_LIMITS.maxClassTokens} class names)`)
      if (kept.length) data.attrValue = kept.join(' ')
      else { data.keepAttr = false; if (tokens.length) note(node, name, '') }
    } else if (tag === 'a' && name === 'href') {
      const problem = hrefProblem(v)
      if (problem === null) data.attrValue = cleanHref(v)
      else { data.keepAttr = false; note(node, name, problem) }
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

  purify.sanitize(holder, { ...CONFIG, IN_PLACE: true })
  const out = holder.innerHTML

  const removed: string[] = [...notes]
  for (const r of purify.removed) {
    if ('element' in r) {
      const node = r.element as Node
      const lc = node.nodeName.toLowerCase()
      // The parser's document wrapper and FORCE_BODY's marker: reported from the scan if the input had them.
      if (lc === 'html' || lc === 'head' || lc === 'body' || lc === 'remove') continue
      removed.push(node.nodeType === 1 ? elementNote(lc)
        : node.nodeType === 8 ? 'comment'
        : node.nodeType === 4 ? 'CDATA section'
        : node.nodeType === 7 ? 'processing instruction'
        : `${lc.replace(/^#/, '')} node`)
    } else {
      const name = r.attribute?.name.toLowerCase()
      const reason = name ? reasons.get(r.from)?.get(name) : undefined
      if (reason === '') continue
      removed.push(reason ?? `${name ? short(name) : 'an'} attribute`)
    }
  }
  return { html: out, removed: [...removed, ...extra] }
}

/**
 * Parse and serialise once, the way the page will when it renders the HTML (a document parse, as
 * DOMPurify does; jsdom's <template> fragment parser is many times slower). An element parsed with
 * an `is` attribute keeps its "is value" after DOMPurify removes the attribute, and the serialiser
 * writes it back (`<p is="x">`); such elements are rebuilt without it.
 */
function reserialise(html: string, win: WindowLike): { html: string; withinLimits: boolean } {
  const doc = new win.DOMParser().parseFromString('<!DOCTYPE html><html><head></head><body>' + html, 'text/html')
  const body = doc.body
  // Not querySelectorAll: jsdom's selector engine adds window event listeners for every new document,
  // which makes each later call slower.
  for (const el of Array.from(body.getElementsByTagName('*')).filter(e => e.hasAttribute('is'))) {
    const fresh = doc.createElement(el.localName)
    for (const a of Array.from(el.attributes)) if (a.name !== 'is') fresh.setAttribute(a.name, a.value)
    while (el.firstChild) fresh.appendChild(el.firstChild)
    el.replaceWith(fresh)
  }
  // <body> is not counted; its children are at depth 0.
  return { html: body.innerHTML, withinLimits: withinLimits(body, -1, -1) && doc.head.childNodes.length === 0 }
}

export interface SanitizeOptions {
  /** The DOM to parse with. Defaults to the global `window` (browser, or a jsdom test environment). */
  window?: WindowLike
  /** Filled with work counters (tests use them as a machine-independent cost measure). */
  stats?: SanitizeStats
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
    if (!createDOMPurify(win).isSupported) return fail(ERR.unsupported)
    const scanned = scan(html)
    if (scanned.error) return fail(scanned.error)
    // The parser can make more elements than there are tags (tables add <tbody>, formatting elements
    // are re-opened), so the parsed document is checked too, before the slow part.
    const doc = parse(html, win)
    if (!withinLimits(doc.body, -1, -1)) return fail(ERR.tooComplicated)

    const stats = opts.stats
    const first = purifyOnce(html, win, stats, doc)
    const removed = [...first.removed]
    // The output must pass the same checks, so text accepted when saved is accepted when rendered
    // (checked before the confirming passes, which are as slow as the first).
    const outputProblem = (out: { html: string; withinLimits: boolean }): string | undefined => {
      // The output is sanitised again on render, so it must fit the input limit (escaping can make text longer).
      if (out.html.length > SANITIZE_LIMITS.maxChars) return ERR.tooLongAfterCleaning(out.html.length)
      if (!out.withinLimits) return ERR.tooComplicated
      return scan(out.html).error
    }
    // Reach a fixed point: what the page will parse must sanitise to itself.
    let parsed = reserialise(first.html, win)
    const problem = outputProblem(parsed)
    let current = parsed.html
    if (problem) return fail(problem)
    let stable = false
    for (let pass = 0; pass < 3; pass++) {
      const next = purifyOnce(current, win, stats)
      removed.push(...next.removed)
      if (next.html === current) { stable = true; break }
      parsed = reserialise(next.html, win)
      const later = outputProblem(parsed)
      if (later) return fail(later)
      current = parsed.html
    }
    if (!stable) return fail(ERR.unstable)

    // Tags the parser dropped before DOMPurify saw them (<frameset>, a second <body>, …) or that sat
    // inside a removed element (<circle> in <svg>): report each disallowed tag name the input used.
    const mentioned = new Set(removed.map(e => /^<([^>]+)>/.exec(e)?.[1]).filter(Boolean))
    for (const name of scanned.names) {
      if (!TAG_SET.has(name) && !RENAME[name] && /^[a-z][a-z0-9-]*$/.test(name) && !mentioned.has(short(name))) removed.push(elementNote(name))
    }
    let unique = [...new Set(removed)]
    const cap = SANITIZE_LIMITS.maxRemovedEntries
    if (unique.length > cap) unique = [...unique.slice(0, cap - 1), `… and ${unique.length - cap + 1} more`]
    if (current === '' && unique.length === 0 && html.trim() !== '') return fail(ERR.nothingKept)
    return { html: current, removed: unique }
  } catch {
    // e.g. "Maximum call stack size exceeded" or "a node selected for removal could not be detached"
    return fail(ERR.tooComplicated)
  }
}
