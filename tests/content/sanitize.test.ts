// @vitest-environment jsdom
// The lesson HTML sanitiser (Plan 5 Task 1). Lesson HTML comes from a tool call and is rendered in
// pupils' browsers, so everything outside a small allow-list must go, and what goes is reported.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MAX_DATA_IMAGE_CHARS, SANITIZE_LIMITS, backstopAttributesPerTag, maxAttributesPerTag, sanitizeLessonHtml } from '../../src/content/sanitize'
import { REALISTIC_EXTRAS, REALISTIC_LESSONS } from './realisticLessons'
import type { SanitizeStats } from '../../src/content/sanitize'

const ALLOWED_TAGS = new Set(['p', 'br', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'strong', 'em', 'u', 'code', 'pre', 'blockquote',
  'table', 'thead', 'tbody', 'tr', 'th', 'td', 'img', 'a', 'span', 'div'])
const ATTRS: Record<string, string[]> = { a: ['class', 'href', 'rel', 'target'], img: ['class', 'src', 'alt', 'width', 'height'] }
const SAFE_SRC = /^(lesson-assets\/[A-Za-z0-9][A-Za-z0-9_.-]*\.(png|jpe?g|gif|webp)|data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+)$/i
const SAFE_HREF = /^(https?:|mailto:)/

/** Parses the output the way a browser would and checks every element and attribute against the allow-list. */
function assertSafe(html: string) {
  // String checks on the markup only: text such as "&lt;a href=javascript:…&gt;" is shown, not run.
  const markupTpl = document.createElement('template')
  markupTpl.innerHTML = html
  const walker = document.createTreeWalker(markupTpl.content, NodeFilter.SHOW_TEXT)
  const texts: Node[] = []
  while (walker.nextNode()) texts.push(walker.currentNode)
  for (const t of texts) t.parentNode?.removeChild(t)
  const markup = markupTpl.innerHTML
  expect(markup, html).not.toMatch(/<script/i)
  expect(markup, html).not.toMatch(/javascript:/i)
  expect(markup, html).not.toMatch(/vbscript:/i)
  expect(markup, html).not.toMatch(/data:text/i)
  expect(markup, html).not.toMatch(/<\s*(svg|math|style|iframe|object|embed|form|input|base|meta|link|noscript|template)\b/i)
  // And on the raw output for tags, whatever the parser makes of them.
  expect(html, html).not.toMatch(/<(script|svg|math|style|iframe|object|embed|form|input|base|meta|link|noscript|template)\b/i)
  const tpl = document.createElement('template')
  tpl.innerHTML = html
  for (const el of Array.from(tpl.content.querySelectorAll('*'))) {
    const tag = el.tagName.toLowerCase()
    expect(ALLOWED_TAGS.has(tag), `tag <${tag}> in ${html}`).toBe(true)
    expect(el.namespaceURI).toBe('http://www.w3.org/1999/xhtml')
    for (const a of Array.from(el.attributes)) {
      expect(a.name, `${a.name} on <${tag}> in ${html}`).not.toMatch(/^on/i)
      expect((ATTRS[tag] ?? ['class']).includes(a.name), `${a.name} on <${tag}> in ${html}`).toBe(true)
      if (a.name === 'class') for (const t of a.value.split(' ')) expect(t, `class in ${html}`).toMatch(/^lesson-[a-z0-9-]{1,40}$/)
    }
    if (tag === 'a' && el.hasAttribute('href')) {
      expect(el.getAttribute('href')).toMatch(SAFE_HREF)
      expect(el.getAttribute('rel')).toBe('noopener noreferrer')
    }
    if (tag === 'img') expect(el.getAttribute('src') ?? '').toMatch(SAFE_SRC)
  }
}

const TOO_MANY_TAGS = 'The text is too complicated: it has more than 2000 tags (opening and closing).'
const TOO_DEEP = 'The text is too complicated: it has more than 100 nested or unclosed elements.'
const TOO_MANY_DISALLOWED = 'The text is too complicated: it has more than 200 tags that are removed with their content (script, style, svg, form controls …).'
const TOO_MANY_ATTRIBUTES = 'The text is too complicated: a tag has more than 100 attributes. If you meant a less-than sign, write &lt;.'
/** The backstop's own wording (final review I3): a long run between '<' and '>' that the tokenizer does not see as one tag. */
const LONG_RUN = 'The text is too complicated: it has a very long run of words or attributes between a "<" and the next ">" (more than 200). If you pasted a page with a "<" sign in its text, write &lt; instead; otherwise remove very long attribute lists.'
const TOO_MANY_OUTPUT_TAGS = 'The text is too complicated: it would make more than 2000 tags (each stray </p> or </br> makes a new element).'
const UNCLOSED_FORMATTING = 'The text is too complicated: too many unclosed formatting tags (<em>, <b> …). Close each one, e.g. <em>text</em>.'
const TOO_MUCH_NESTING = 'The text is too complicated: too much of it is inside deeply nested elements. Use fewer levels of nesting (close each element when it ends).'
const TOO_MANY_IMAGES = 'The text has more than 100 images.'
const TOO_COMPLICATED = 'The text is too complicated to be saved safely. Make it simpler.'
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
const SVG_B64 = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>')

// Each attack string: the sanitised output must be safe, and must not keep the thing named in `gone`.
const ATTACKS: { name: string; html: string; removed?: RegExp; exact?: string }[] = [
  { name: 'script element', html: '<p>hi</p><script>alert(1)</script>', removed: /<script> element/ },
  { name: 'uppercase script', html: '<SCRIPT SRC=//evil.example/x.js></SCRIPT>', removed: /<script> element/ },
  { name: 'img onerror', html: '<img src=x onerror=alert(1)>', removed: /onerror attribute/ },
  { name: 'img onerror with valid src', html: '<img src="lesson-assets/a.png" onerror="alert(1)">', removed: /onerror attribute/ },
  { name: 'onclick on p', html: '<p onclick="alert(1)">x</p>', removed: /onclick attribute/ },
  { name: 'javascript href', html: '<a href="javascript:alert(1)">x</a>', removed: /href not allowed/ },
  { name: 'uppercase JAVASCRIPT href', html: '<a href="JAVASCRIPT:alert(1)">x</a>', removed: /href not allowed/ },
  { name: 'entity-encoded scheme', html: '<a href="jav&#x61;script:alert(1)">x</a>', removed: /href not allowed/ },
  { name: 'decimal entities scheme', html: '<a href="&#106;&#97;&#118;&#97;&#115;&#99;&#114;&#105;&#112;&#116;&#58;alert(1)">x</a>', removed: /href not allowed/ },
  { name: 'leading space scheme', html: '<a href=" javascript:alert(1)">x</a>', removed: /href not allowed/ },
  { name: 'tab inside scheme', html: '<a href="java\tscript:alert(1)">x</a>', removed: /href not allowed/ },
  { name: 'newline inside scheme', html: '<a href="java\nscript:alert(1)">x</a>', removed: /href not allowed/ },
  { name: 'control char before scheme', html: '<a href="&#1;javascript:alert(1)">x</a>', removed: /href not allowed/ },
  { name: 'entity tab inside scheme', html: '<a href="java&#x09;script:alert(1)">x</a>', removed: /href not allowed/ },
  { name: 'vbscript href', html: '<a href="vbscript:msgbox(1)">x</a>', removed: /href not allowed/ },
  { name: 'data:text/html href', html: '<a href="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==">x</a>', removed: /href not allowed/ },
  { name: 'relative href', html: '<a href="/admin">x</a>', removed: /href not allowed/ },
  { name: 'javascript img src', html: '<img src="javascript:alert(1)">', removed: /img src not allowed/ },
  { name: 'external image', html: '<img src="http://evil.example/track.png">', removed: /img src not allowed: http:\/\/evil/ },
  { name: 'protocol-relative image', html: '<img src="//evil.example/x.png">', removed: /img src not allowed/ },
  { name: 'path traversal image', html: '<img src="lesson-assets/../secret.png">', removed: /img src not allowed/ },
  { name: 'leading slash image', html: '<img src="/lesson-assets/a.png">', removed: /img src not allowed/ },
  { name: 'nested folder image', html: '<img src="lesson-assets/a/b.png">', removed: /img src not allowed/ },
  { name: 'base64 SVG image', html: `<img src="${SVG_B64}">`, removed: /img src not allowed/ },
  { name: 'data:text/html image', html: '<img src="data:text/html;base64,PHNjcmlwdD4=">', removed: /img src not allowed/ },
  { name: 'srcset', html: `<img src="lesson-assets/a.png" srcset="http://evil.example/x.png 2x">`, removed: /srcset attribute/ },
  { name: 'iframe', html: '<iframe src="https://evil.example"></iframe>', removed: /<iframe> element/ },
  { name: 'iframe srcdoc', html: '<iframe srcdoc="<script>alert(1)</script>"></iframe>', removed: /<iframe> element/ },
  { name: 'object', html: '<object data="evil.swf"></object>', removed: /<object> element/ },
  { name: 'embed', html: '<embed src="evil.swf">', removed: /<embed> element/ },
  { name: 'form and input', html: '<form action="https://evil.example"><input name="pw"><button>Go</button></form>', removed: /<form> element/ },
  { name: 'style element', html: '<style>@import "https://evil.example/x.css"; body{display:none}</style><p>x</p>', removed: /<style> element/ },
  { name: 'style attribute', html: '<p style="background:url(javascript:alert(1))">x</p>', removed: /style attribute/ },
  { name: 'id attribute', html: '<p id="app">x</p>', removed: /id attribute/ },
  { name: 'data attribute', html: '<p data-x="1">x</p>', removed: /data-x attribute/ },
  { name: 'svg onload', html: '<svg onload="alert(1)"><circle r="1"/></svg>', removed: /<svg> element/ },
  { name: 'svg with script', html: '<svg><script>alert(1)</script></svg>', removed: /<svg> element/ },
  { name: 'math', html: '<math><mi xlink:href="javascript:alert(1)">x</mi></math>', removed: /<math> element/ },
  { name: 'link stylesheet', html: '<link rel="stylesheet" href="https://evil.example/x.css">', removed: /<link> element/ },
  { name: 'meta refresh', html: '<meta http-equiv="refresh" content="0;url=https://evil.example">', removed: /<meta> element/ },
  { name: 'base href', html: '<base href="https://evil.example/"><img src="lesson-assets/a.png">', removed: /<base> element/ },
  { name: 'mXSS svg p style', html: '<svg></p><style><a id="</style><img src=1 onerror=alert(1)>">', exact: '<p></p>"&gt;' },
  { name: 'mXSS math mtext', html: '<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;/mglyph&gt;&lt;img&Tab;src=1&Tab;onerror=alert(1)&gt;">', exact: '' },
  { name: 'mXSS noscript', html: '<noscript><p title="</noscript><img src=x onerror=alert(1)>">', exact: '' },
  { name: 'mXSS form in math', html: '<form><math><mtext></form><form><mglyph><style></math><img src onerror=alert(1)>', exact: '' },
  { name: 'template', html: '<template><img src=x onerror=alert(1)></template>', exact: '' },
  { name: 'comment script', html: '<!--><script>alert(1)</script>-->', removed: /<script> element/, exact: '--&gt;' },
  { name: 'comment kept out', html: '<p>a<!-- secret --></p>', removed: /comment/ },
  { name: 'CDATA', html: '<![CDATA[<script>alert(1)</script>]]><p>x</p>', exact: 'alert(1)]]&gt;<p>x</p>' },
  { name: 'unclosed tags', html: '<p><a href="javascript:alert(1)"><img src=x onerror=alert(1)' },
  { name: 'unclosed script', html: '<p>x<script>alert(1)' },
  { name: 'attribute breakout', html: '<img src="lesson-assets/a.png" alt="x" /onerror=alert(1)//>' },
  { name: 'event on allowed a', html: '<a href="https://example.com" onmouseover="alert(1)">x</a>', removed: /onmouseover attribute/ },
  { name: 'object in table', html: '<table><tr><td><object data="x"></object></td></tr></table>', removed: /<object> element/ },
  { name: 'button formaction', html: '<button formaction="javascript:alert(1)">x</button>', removed: /<button> element/ },
  { name: 'xlink in svg a', html: '<svg><a xlink:href="javascript:alert(1)"><text>x</text></a></svg>', removed: /<svg> element/ },
  { name: 'img with dangerous width', html: '<img src="lesson-assets/a.png" width="100%" height="1e9">', removed: /width attribute/ },
  { name: 'href on div', html: '<div href="https://example.com">x</div>', removed: /href attribute/ },
  { name: 'src on span', html: '<span src="lesson-assets/a.png">x</span>', removed: /src attribute/ },
  { name: 'target other than _blank', html: '<a href="https://example.com" target="_top">x</a>', removed: /target/ },
]

describe('sanitizeLessonHtml: attacks', () => {
  it('has at least 15 attack strings', () => expect(ATTACKS.length).toBeGreaterThanOrEqual(15))
  for (const a of ATTACKS) {
    it(`sanitize rejects ${a.name}`, () => {
      const r = sanitizeLessonHtml(a.html)
      expect(r.error).toBeUndefined()
      assertSafe(r.html)
      if (a.exact !== undefined) expect(r.html).toBe(a.exact)
      expect(r.removed.length, `nothing reported removed for ${a.html}`).toBeGreaterThan(0)
      if (a.removed) expect(r.removed.join(' | ')).toMatch(a.removed)
      // idempotent, and nothing more to remove the second time
      const again = sanitizeLessonHtml(r.html)
      expect(again.html).toBe(r.html)
      expect(again.removed).toEqual([])
    })
  }
})

const GOOD = [
  '<h2>Sorting</h2><h3>Why</h3><h4>How</h4>',
  '<p>Use <strong>Sort</strong>, <em>then</em> <u>run</u> it.<br>Next line.</p>',
  '<ul><li>one</li><li>two</li></ul><ol><li>first</li></ol>',
  '<table><thead><tr><th>Field</th><th>Type</th></tr></thead><tbody><tr><td>Price</td><td>Currency</td></tr></tbody></table>',
  '<pre><code>SELECT * FROM tblBooks;</code></pre><p>Inline <code>Price &gt; 10</code></p>',
  '<blockquote>Remember: save first.</blockquote>',
  '<div class="lesson-tip"><span class="lesson-key lesson-2">Ctrl</span> + S</div>',
  '<p><a href="https://example.com/help?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">Help</a></p>',
  '<p><a href="mailto:teacher@example.com" rel="noopener noreferrer">Email</a></p>',
  '<p><img src="lesson-assets/3f2a9c-design-view.png" alt="Design View" width="400" height="300"></p>',
  `<p><img src="${PNG}" alt="dot"></p>`,
]

describe('sanitizeLessonHtml: allowed formatting', () => {
  for (const html of GOOD) {
    it(`keeps ${html.slice(0, 50)}`, () => {
      const r = sanitizeLessonHtml(html)
      expect(r.html).toBe(html)
      expect(r.removed).toEqual([])
      assertSafe(r.html)
    })
  }
  it('keeps all formatting together', () => {
    const html = GOOD.join('')
    expect(sanitizeLessonHtml(html)).toEqual({ html, removed: [] })
  })
  // Round 4: common equivalents are renamed instead of removed; other unusable tags keep their text.
  it('renames common equivalents and keeps the text of other unusable tags', () => {
    const r = sanitizeLessonHtml('<h1>Title</h1><p><b>bold</b> <font color="red">red</font></p>')
    expect(r.html).toBe('<h2>Title</h2><p><strong>bold</strong> red</p>')
    expect(r.removed).toEqual(['<h1> changed to <h2>', '<b> changed to <strong>', '<font> element'])
    expect(sanitizeLessonHtml('<i>a</i><h5>b</h5><h6>c</h6><s>d</s><strike>e</strike><center>f</center>')).toEqual({
      html: '<em>a</em><h4>b</h4><h4>c</h4>def',
      removed: ['<i> changed to <em>', '<h5> changed to <h4>', '<h6> changed to <h4>', '<s> element', '<strike> element', '<center> element'],
    })
    expect(sanitizeLessonHtml('<b onclick="x" class="lesson-k">k</b>')).toEqual({ html: '<strong class="lesson-k">k</strong>', removed: ['<b> changed to <strong>', 'onclick attribute'] })
  })
  it('drops the content of dangerous elements', () => {
    const r = sanitizeLessonHtml('<p>a</p><script>alert(1)</script><style>p{}</style><iframe>x</iframe>')
    expect(r.html).toBe('<p>a</p>')
  })
})

describe('sanitizeLessonHtml: links', () => {
  it('forces rel="noopener noreferrer" on links', () => {
    expect(sanitizeLessonHtml('<a href="https://example.com">x</a>').html).toBe('<a href="https://example.com" rel="noopener noreferrer">x</a>')
    expect(sanitizeLessonHtml('<a href="https://example.com" rel="opener" target="_blank">x</a>').html)
      .toBe('<a href="https://example.com" rel="noopener noreferrer" target="_blank">x</a>')
  })
  it('a link without href keeps its text', () => {
    expect(sanitizeLessonHtml('<a>x</a>').html).toBe('<a rel="noopener noreferrer">x</a>')
  })
  it('accepts http and uppercase HTTPS', () => {
    const r = sanitizeLessonHtml('<a href="HTTPS://Example.com/">x</a><a href="http://example.com">y</a>')
    expect(r.removed).toEqual([])
    assertSafe(r.html)
  })
})

describe('sanitizeLessonHtml: images', () => {
  // data: images are limited to 50,000 characters (the body to 200 KB); bigger pictures go through add_image.
  it('removes a data: image over 50,000 characters and says to use add_image', () => {
    expect(MAX_DATA_IMAGE_CHARS).toBe(50_000)
    const big = 'data:image/png;base64,' + 'A'.repeat(MAX_DATA_IMAGE_CHARS - 22 + 1)
    const r = sanitizeLessonHtml(`<p>x<img src="${big}" alt="big"></p>`)
    expect(r).toEqual({ html: '<p>x</p>', removed: [`image too large: use add_image (a data: image may have at most 50000 characters; this one has 50001)`] })
  })
  it('keeps a data: image of exactly 50,000 characters', () => {
    const ok = 'data:image/png;base64,' + 'A'.repeat(MAX_DATA_IMAGE_CHARS - 22)
    expect(ok.length).toBe(50_000)
    expect(sanitizeLessonHtml(`<img src="${ok}">`)).toEqual({ html: `<img src="${ok}">`, removed: [] })
  })
  it('refuses a body over 100 KB even when it is one image', () => {
    const big = 'data:image/png;base64,' + 'A'.repeat(105_000)
    expect(sanitizeLessonHtml(`<img src="${big}">`).error).toBe(`The text is too long: it has ${big.length + 12} characters; the limit is 102400.`)
  })
  it('removes an image without src', () => {
    const r = sanitizeLessonHtml('<p><img alt="nothing"></p>')
    expect(r.html).toBe('<p></p>')
    expect(r.removed).toEqual(['<img> element without an allowed src'])
  })
  it('removes an image whose src is not allowed, with the reason', () => {
    const r = sanitizeLessonHtml('<img src="http://evil.example/x.png" alt="x">')
    expect(r.html).toBe('')
    expect(r.removed).toEqual(['img src not allowed: http://evil.example/x.png'])
  })
  it('accepts every allowed data image type', () => {
    for (const t of ['png', 'jpeg', 'gif', 'webp']) {
      expect(sanitizeLessonHtml(`<img src="data:image/${t};base64,AAAA">`).removed).toEqual([])
    }
  })
})

describe('sanitizeLessonHtml: reporting and isolation', () => {
  it('lists what was removed in readable words', () => {
    const r = sanitizeLessonHtml('<p onclick="x()" style="color:red">a</p><script>1</script><img src="https://x.example/a.png">')
    expect(r.removed).toEqual(expect.arrayContaining(['onclick attribute', 'style attribute', '<script> element', 'img src not allowed: https://x.example/a.png']))
  })
  it('shows control characters in reasons as escapes', () => {
    expect(sanitizeLessonHtml('<a href="java\tscript:x">a</a>').removed).toEqual(['link href not allowed: java\\u0009script:x'])
  })
  it('truncates long values in reasons', () => {
    const r = sanitizeLessonHtml(`<img src="http://evil.example/${'x'.repeat(500)}">`)
    expect(r.removed[0].length).toBeLessThan(120)
  })
  it('lists each kind of removal once', () => {
    const r = sanitizeLessonHtml('<script>1</script><script>2</script><p onclick="a">x</p><p onclick="b">y</p>')
    expect(r.removed).toEqual(['<script> element', 'onclick attribute'])
  })
  it('keeps no state between calls', () => {
    const first = sanitizeLessonHtml('<img src="http://evil.example/a.png"><script>1</script>')
    expect(first.removed.length).toBe(2)
    expect(sanitizeLessonHtml('<p>clean</p>')).toEqual({ html: '<p>clean</p>', removed: [] })
    expect(sanitizeLessonHtml('<a href="https://example.com">x</a>').removed).toEqual([])
  })
  it('handles empty and plain text', () => {
    expect(sanitizeLessonHtml('')).toEqual({ html: '', removed: [] })
    // Text is canonicalised the way the page will serialise it.
    expect(sanitizeLessonHtml('just text & more')).toEqual({ html: 'just text &amp; more', removed: [] })
    expect(sanitizeLessonHtml('a &lt;script&gt; b').html).toBe('a &lt;script&gt; b')
  })
  it('is idempotent on mixed content', () => {
    const html = GOOD.join('') + ATTACKS.map(a => a.html).join('')
    const once = sanitizeLessonHtml(html).html
    expect(sanitizeLessonHtml(once).html).toBe(once)
    assertSafe(once)
  })
  it('does not touch the global DOMPurify', async () => {
    const DOMPurify = (await import('dompurify')).default
    sanitizeLessonHtml('<p>x</p>')
    expect(DOMPurify.sanitize('<h1 id="a">x</h1>')).toBe('<h1 id="a">x</h1>')
  })
  it('accepts an explicit window', () => {
    expect(sanitizeLessonHtml('<p onclick="x">a</p>', { window }).html).toBe('<p>a</p>')
  })
})

describe('sanitizeLessonHtml: class names (review fix 1)', () => {
  const one = (html: string) => sanitizeLessonHtml(html)
  it('keeps lesson-* class tokens', () => {
    expect(one('<div class="lesson-note">x</div>')).toEqual({ html: '<div class="lesson-note">x</div>', removed: [] })
    expect(one('<p class="lesson-a lesson-b-2">x</p>').html).toBe('<p class="lesson-a lesson-b-2">x</p>')
  })
  it('drops app class names that could cover the page', () => {
    expect(one('<div class="dialog-backdrop"><a href="https://evil.example">Session expired - log in</a></div>')).toEqual({
      html: '<div><a href="https://evil.example" rel="noopener noreferrer">Session expired - log in</a></div>',
      removed: ['class token not allowed: dialog-backdrop'],
    })
    for (const c of ['context-menu', 'ts-list', 'shell', 'lesson-', 'LESSON-NOTE', 'lesson-Note', 'lesson_note']) {
      expect(one(`<div class="${c}">x</div>`), c).toEqual({ html: '<div>x</div>', removed: [`class token not allowed: ${c}`] })
    }
  })
  it('keeps the allowed tokens of a mixed class', () => {
    expect(one('<div class="lesson-a b">x</div>')).toEqual({ html: '<div class="lesson-a">x</div>', removed: ['class token not allowed: b'] })
    expect(one('<div class="shell lesson-a  dialog-backdrop lesson-a">x</div>')).toEqual({
      html: '<div class="lesson-a">x</div>', removed: ['class token not allowed: shell', 'class token not allowed: dialog-backdrop'],
    })
  })
  it('drops a huge class string', () => {
    const huge = 'lesson-' + 'a'.repeat(5000)
    const r = one(`<div class="${huge}">x</div>`)
    expect(r.html).toBe('<div>x</div>')
    expect(r.removed).toEqual([`class attribute too long: ${huge.slice(0, 60)}… (at most 200 characters)`])
    expect(one(`<div class="lesson-${'a'.repeat(41)}">x</div>`).removed).toEqual([`class token not allowed: lesson-${'a'.repeat(41)}`])
    expect(one(`<div class="lesson-${'a'.repeat(41)}">x</div>`).html).toBe('<div>x</div>')
    expect(one(`<div class="lesson-${'a'.repeat(40)}">x</div>`).html).toBe(`<div class="lesson-${'a'.repeat(40)}">x</div>`)
  })
  it('keeps at most 8 class names and at most 200 characters', () => {
    const nine = Array.from({ length: 9 }, (_, i) => `lesson-c${i}`)
    expect(one(`<p class="${nine.join(' ')}">x</p>`)).toEqual({
      html: `<p class="${nine.slice(0, 8).join(' ')}">x</p>`, removed: ['class token dropped: lesson-c8 (at most 8 class names)'],
    })
    const exactly200 = ('lesson-' + 'a'.repeat(40) + ' ').repeat(4) + 'lesson-' + 'b'.repeat(200 - 4 * 48 - 7)
    expect(exactly200.length).toBe(200)
    expect(one(`<p class="${exactly200}">x</p>`).removed).toEqual([])
    expect(one(`<p class="${exactly200}a">x</p>`).removed).toEqual([`class attribute too long: ${(exactly200 + 'a').slice(0, 60)}… (at most 200 characters)`])
  })
  it('drops an empty class', () => {
    expect(one('<p class="">x</p>')).toEqual({ html: '<p>x</p>', removed: ['class attribute'] })
  })
})

describe('sanitizeLessonHtml: errors', () => {
  it('refuses non-text input without throwing', () => {
    for (const x of [null, undefined, 3, {}, ['<p>']]) {
      expect(sanitizeLessonHtml(x as unknown as string)).toEqual({ html: '', removed: [], error: 'Lesson text must be text.' })
    }
  })
  it('says when nothing could be kept', () => {
    // The parser drops a stray </p>-less end tag silently; nothing is reported, nothing kept.
    expect(sanitizeLessonHtml('</div>')).toEqual({ html: '', removed: [], error: 'Nothing could be kept from this text.' })
  })
  it('reports a <frameset> the parser drops', () => {
    expect(sanitizeLessonHtml('<frameset><frame src="https://evil.example"></frameset>')).toEqual({
      html: '', removed: ['<frameset> element', '<frame> element'],
    })
  })
  it('reports tags typed for the document wrapper', () => {
    const r = sanitizeLessonHtml('<body onload="alert(1)"><p>x</p></body>')
    expect(r.html).toBe('<p>x</p>')
    expect(r.removed).toEqual(['<body> element']) // the body's own attributes are never copied
  })
  describe('without a DOM', () => {
    afterEach(() => vi.unstubAllGlobals())
    it('returns an error, not a throw', () => {
      vi.stubGlobal('window', undefined)
      expect(sanitizeLessonHtml('<p>x</p>')).toEqual({
        html: '', removed: [], error: 'The lesson text cannot be cleaned here: no DOM is available (in Node, pass { window } from jsdom).',
      })
    })
  })
})

describe('sanitizeLessonHtml: minor review fixes', () => {
  it('accepts _BLANK as _blank', () => {
    expect(sanitizeLessonHtml('<a href="https://example.com" target="_BLANK">x</a>')).toEqual({
      html: '<a href="https://example.com" target="_blank" rel="noopener noreferrer">x</a>', removed: [],
    })
  })
  it('strips is=""', () => {
    for (const html of ['<p is="">x</p>', '<p is="x-evil">x</p>', '<span IS="a-b">x</span>']) {
      const r = sanitizeLessonHtml(html)
      expect(r.html).not.toMatch(/\bis=/i)
      expect(r.removed).toEqual(['is attribute'])
    }
  })
  it('only accepts image file names under lesson-assets', () => {
    for (const ok of ['lesson-assets/3f2a9c1d-design-view.png', 'lesson-assets/a.JPG', 'lesson-assets/a.jpeg', 'lesson-assets/b_c.gif', 'lesson-assets/x.webp']) {
      expect(sanitizeLessonHtml(`<img src="${ok}">`).removed, ok).toEqual([])
    }
    for (const bad of ['lesson-assets/x.html', 'lesson-assets/.', 'lesson-assets/..png', 'lesson-assets/a..png', 'lesson-assets/.a.png',
      'lesson-assets/a.svg', 'lesson-assets/a', 'lesson-assets/-a.png', `lesson-assets/${'a'.repeat(82)}.png`, 'lesson-assets/a.png?x=1']) {
      const r = sanitizeLessonHtml(`<img src="${bad}">`)
      expect(r.html, bad).toBe('')
      expect(r.removed, bad).toEqual([`img src not allowed: ${bad.length > 60 ? bad.slice(0, 60) + '…' : bad}`])
    }
  })
})

describe('sanitizeLessonHtml: fixed point (fuzz)', () => {
  // mulberry32: a small seeded generator, so failures can be reproduced.
  const rng = (seed: number) => () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const FRAGMENTS = ['<p>', '</p>', '<ul>', '</ul>', '<ol>', '<li>', '</li>', '<table>', '<tr>', '<td>', '</td>', '<th>', '<thead>', '<tbody>',
    '</table>', '<div class="lesson-x">', '</div>', '<span>', '<strong>', '</strong>', '<em>', '<u>', '<pre>', '<code>', '<blockquote>',
    '<h2>', '</h2>', '<br>', '<a href="https://x.example">', '<a href="javascript:alert(1)">', '</a>', '<img src="lesson-assets/a.png">',
    '<img src=x onerror=alert(1)>', '<svg>', '</svg>', '<math>', '<mtext>', '<mglyph>', '<style>', '</style>', '<noscript>', '</noscript>',
    '<template>', '<select>', '<option>', '<form>', '</form>', '<textarea>', '<!--', '-->', '<![CDATA[', ']]>', '"', "'", '>', '</', '<',
    'text', ' ', '&amp;', '&lt;', '<b>', '<h1>', '<script>alert(1)</script>', '<p class="dialog-backdrop">', '<a target="_BLANK" href="https://y.example">']
  it('sanitise(sanitise(x)) === sanitise(x) and survives a re-parse, for 6,000 random fragments', async () => {
    const next = rng(20261202)
    const tpl = document.createElement('template')
    for (let i = 0; i < Number(process.env.FUZZ_N ?? 6000); i++) {
      // jsdom keeps WeakRef targets alive until the current job ends: yield so memory (and time) stays flat.
      if (i % 20 === 0) await new Promise(r => setTimeout(r, 0))
      const n = 1 + Math.floor(next() * 10)
      let html = ''
      for (let j = 0; j < n; j++) html += FRAGMENTS[Math.floor(next() * FRAGMENTS.length)]
      const once = sanitizeLessonHtml(html)
      if (once.error) { expect(once.html, html).toBe(''); continue }
      assertSafe(once.html)
      const twice = sanitizeLessonHtml(once.html)
      expect(twice.error, html).toBeUndefined()
      expect(twice.html, html).toBe(once.html)
      tpl.innerHTML = once.html
      expect(tpl.innerHTML, html).toBe(once.html)
    }
  }, 120_000)
  it('canonicalises structure the parser would change', () => {
    for (const html of ['<p><ul><li>a</li></ul>', '<li><li>a', '<table><td>x', '<p><div>x</div>']) {
      const r = sanitizeLessonHtml(html)
      const tpl = document.createElement('template')
      tpl.innerHTML = r.html
      expect(tpl.innerHTML, html).toBe(r.html)
      expect(sanitizeLessonHtml(r.html).html).toBe(r.html)
    }
  })
})


// Limits (review rounds 2 and 3). The exact limit message is asserted; time bounds are generous
// (2 s, the suite runs in parallel) and a per-test watchdog stops a hang. Real timings come from
// scripts/sanitize-search.ts, not from these tests.
describe('sanitizeLessonHtml: limits', () => {
  const WATCHDOG = 10_000
  const BOUND = 2_000
  const timed = (html: string) => {
    const t0 = performance.now()
    const r = sanitizeLessonHtml(html)
    return { r, ms: performance.now() - t0 }
  }
  const refused = (name: string, html: string, error: string) =>
    it(`refuses ${name}`, () => {
      const { r, ms } = timed(html)
      expect(r).toEqual({ html: '', removed: [], error })
      expect(ms).toBeLessThan(BOUND)
    }, WATCHDOG)
  const accepted = (name: string, html: string, out = html, removed: string[] = []) =>
    it(`accepts ${name}`, () => {
      const { r, ms } = timed(html)
      expect(r).toEqual({ html: out, removed })
      expect(ms).toBeLessThan(BOUND)
      expect(sanitizeLessonHtml(r.html)).toEqual({ html: r.html, removed: [] }) // save and render agree
    }, WATCHDOG)
  const divs = (n: number) => '<div>'.repeat(n)
  const deep = (n: number) => '<div>'.repeat(n) + 'x' + '</div>'.repeat(n)
  const fmt = (n: number) => Array.from({ length: n }, (_, i) => `<b class="lesson-f${i}">`).join('')

  it('has the documented limits', () => {
    expect(SANITIZE_LIMITS).toEqual({ maxChars: 102400, maxTags: 2000, maxElements: 2000, maxDepth: 100,
      maxNestingWork: 40000, maxDisallowedTags: 200, maxAttributes: 100, maxUrlChars: 2000, maxRemovedEntries: 50, maxImages: 100, maxClassTokens: 8, maxClassChars: 200 })
  })

  // Length.
  refused('text over 100 KB', 'x'.repeat(102401), 'The text is too long: it has 102401 characters; the limit is 102400.')
  it('accepts text of exactly 100 KB', () => expect(sanitizeLessonHtml('x'.repeat(102400)).error).toBeUndefined())

  // Depth: nested, unclosed, inside any context, stray or mismatched closers never reduce it.
  accepted('100 nested elements', deep(100))
  refused('101 nested elements', deep(101), TOO_DEEP)
  refused('5,000-deep nesting', deep(5000), TOO_DEEP)
  refused('30,000 open <b> tags', '<b>'.repeat(30000), TOO_DEEP)
  refused('<noscript> + 15,000 <div>', '<noscript>' + divs(15000), TOO_DEEP)
  refused('<noscript> + 5,000 <div>', '<noscript>' + divs(5000), TOO_DEEP)
  refused('<svg><title> + 15,000 <div>', '<svg><title>' + divs(15000), TOO_DEEP)
  refused('<svg><desc> + 3,000 <div>', '<svg><desc>' + divs(3000), TOO_DEEP)
  refused('<math><mtext> + 15,000 <div>', '<math><mtext>' + divs(15000), TOO_DEEP)
  refused('<textarea> + 15,000 <div>', '<textarea>' + divs(15000), TOO_DEEP)
  refused('<div></span> × 2,499', '<div></span>'.repeat(2499), TOO_DEEP)
  refused('<div></span> × 101', '<div></span>'.repeat(101), TOO_DEEP)
  refused('<div><span></div> × 51 (closer not at the top: ignored)', '<div><span></div>'.repeat(51), TOO_DEEP)
  accepted('<div><em></div></em> × 101 (only formatting elements above: closed)', '<div><em></div></em>'.repeat(101), '<div><em></em></div>'.repeat(101))
  it('accepts <strong><em></strong></em> × 300 (the parser closes both, so does the scan)', () => {
    const { r, ms } = timed('<strong><em>x</strong></em>'.repeat(300))
    expect(r.error).toBeUndefined()
    expect(ms).toBeLessThan(BOUND)
    expect(sanitizeLessonHtml(r.html)).toEqual({ html: r.html, removed: [] })
  }, WATCHDOG)
  refused('101 unclosed <li> (implied end tags are not modelled)', '<ul>' + '<li>x'.repeat(101), TOO_DEEP)
  // The reviewer's adoption-agency inputs (round 3): the closer is not at the top, so it is ignored.
  refused('<div><dd><div><h2><li><h2></i><i> × 373', '<div><dd><div><h2><li><h2></i><i>'.repeat(373), TOO_DEEP)
  refused('<h2></nobr><nobr><rt> × 747', '<h2></nobr><nobr><rt>'.repeat(747), TOO_DEEP)
  refused('<br><h2>x</em><em> × 747', '<br><h2>x</em><em>'.repeat(747), TOO_DEEP)
  refused('<h2><li><dd><div><div></i><i> × 427', '<h2><li><dd><div><div></i><i>'.repeat(427), TOO_DEEP)
  refused('<li><div><h2><div><dd></i><i> × 427', '<li><div><h2><div><dd></i><i>'.repeat(427), TOO_DEEP)
  // Formatting elements closed by an outer closer may be re-opened by the parser: they still count.
  refused('formatting elements left open across blocks', '<p>' + fmt(99) + '</p>' + '<p>x</p>'.repeat(10), TOO_DEEP)

  // Tags: opening and closing, in any context.
  refused('2,001 <br>', '<br>'.repeat(2001), TOO_MANY_TAGS)
  accepted('2,000 <br>', '<br>'.repeat(2000))
  refused('</p> × 4,900', '</p>'.repeat(4900), TOO_MANY_OUTPUT_TAGS)
  for (const closer of ['</br>', '</div>']) refused(`${closer} × 4,900`, closer.repeat(4900), TOO_MANY_TAGS)
  refused('</p> × 1,001', '</p>'.repeat(1001), TOO_MANY_OUTPUT_TAGS)
  refused('a mixed closer flood', '</p></br></div></span></td>'.repeat(401), TOO_MANY_TAGS)
  refused('<p>a</p> × 1,000 + <p>', '<p>a</p>'.repeat(1000) + '<p>', TOO_MANY_TAGS)
  accepted('<p>a</p> × 1,000 (2,000 tags)', '<p>a</p>'.repeat(1000))
  // Each stray </p> makes <p></p>: 1,000 of them give 2,000 tags, so the output would be refused on render.
  accepted('</p> × 1,000 (the output has 2,000 tags)', '</p>'.repeat(1000), '<p></p>'.repeat(1000))
  accepted('</br> × 2,000 (each becomes one <br>)', '</br>'.repeat(2000), '<br>'.repeat(2000))
  accepted('<br>x × 1,000', '<br>x'.repeat(1000))
  it('counts tags inside comments, attributes and scripts', () => {
    expect(sanitizeLessonHtml(`<p title="${'</x>'.repeat(2000)}">x</p>`).error).toBe(TOO_MANY_TAGS)
    expect(sanitizeLessonHtml(`<script>${'<b>'.repeat(101)}</script>`).error).toBe(TOO_DEEP)
    // 30 <b> in an attribute count as 30 nested and 30 unclosed formatting elements: 61 ≤ 100.
    expect(sanitizeLessonHtml(`<p title="${'<b>'.repeat(30)}">x</p>`)).toEqual({ html: '<p>x</p>', removed: ['title attribute'] })
    expect(sanitizeLessonHtml(`<p title="${'<b>'.repeat(50)}">x</p>`).error).toBe(TOO_DEEP)
  })

  // Removals are the slow part, so tags lessons can't use, comments and images are limited.
  refused('201 script elements', '<script>x</script>'.repeat(201), TOO_MANY_DISALLOWED)
  // Round 5: comments and <!…> conditionals are left out without copying anything, so they don't count.
  accepted('201 comments', '<p>a</p>' + '<!-- c -->'.repeat(201), '<p>a</p>', ['comment'])
  accepted('200 script elements', '<p>a</p>' + '<script>x</script>'.repeat(200), '<p>a</p>', ['<script> element'])
  // Unwrapped tags (their text is kept) do not count: they are cheap since round 4.
  accepted('<hr>x × 1,500', '<hr>x'.repeat(1500), 'x'.repeat(1500), ['<hr> element'])
  refused('101 images', '<img src="lesson-assets/a.png">'.repeat(101), TOO_MANY_IMAGES)
  accepted('100 images', '<img src="lesson-assets/a.png">'.repeat(100))
  refused('<img src=x> × 1,500', '<img src="x">'.repeat(1500), TOO_MANY_IMAGES)

  // Checked after parsing: the parser makes more than the tags say (tables add <tbody>).
  refused('26 nested tables (104 deep after parsing)', '<table><tr><td>'.repeat(26) + 'x', TOO_COMPLICATED)
  accepted('20 nested tables', '<table><tr><td>'.repeat(20) + 'x', '<table><tbody><tr><td>'.repeat(20) + 'x' + '</td></tr></tbody></table>'.repeat(20))
  // An unclosed <textarea> turns its text into escaped text: the output is limited to 200 KB.
  // Escaping makes the text longer; the output is sanitised again on render, so it must fit in 100 KB too.
  refused('text whose output grows past 100 KB', '<p>' + '< '.repeat(51000), 'The text is too long after cleaning (255,007 characters; the limit is 102,400). Shorten it.')

  it('says when the DOM cannot be used', () => {
    const win = new Proxy(window, { get: (t, k) => (k === 'document' ? undefined : Reflect.get(t, k)) })
    expect(sanitizeLessonHtml('<p>x</p>', { window: win as unknown as Window & typeof globalThis }))
      .toEqual({ html: '', removed: [], error: "This environment's DOM can't be used for sanitising." })
  })
  it('turns internal failures into the "too complicated" message, never the raw error', () => {
    const Bad = class { parseFromString(): never { throw new RangeError('Maximum call stack size exceeded') } }
    const win = new Proxy(window, { get: (t, k) => (k === 'DOMParser' ? Bad : Reflect.get(t, k)) })
    expect(sanitizeLessonHtml('<p>x</p>', { window: win as unknown as Window & typeof globalThis })).toEqual({ html: '', removed: [], error: TOO_COMPLICATED })
  })
})

describe('sanitizeLessonHtml: realistic lessons are untouched by the limits', () => {
  it('has at least 34 realistic lessons, some with a 6 × 20 table', () => {
    expect(REALISTIC_LESSONS.length).toBeGreaterThanOrEqual(34)
    expect(REALISTIC_LESSONS.some(l => l.html.includes('<th>Column 6</th>') && (l.html.match(/<tr>/g) ?? []).length >= 21)).toBe(true)
  })
  for (const { name, html } of REALISTIC_LESSONS) {
    it(`keeps "${name}" byte for byte`, () => {
      expect(sanitizeLessonHtml(html)).toEqual({ html, removed: [] })
    }, 10_000)
  }
})

// Round 4: unusable elements are unwrapped by rebuilding the tree (no deep clones, no moves), and the
// scan estimates the output and the nesting work. The stats are a machine-independent cost measure.
describe('sanitizeLessonHtml: work stays linear (review fix round 4)', () => {
  const WATCHDOG = 10_000
  const BOUND = 2_000
  const run = (html: string) => {
    const stats: SanitizeStats = { prepassNodes: 0, createdNodes: 0, purifiedElements: 0, passes: 0 }
    const t0 = performance.now()
    const r = sanitizeLessonHtml(html, { stats })
    return { r, stats, ms: performance.now() - t0 }
  }
  it('unwraps nested unusable ancestors without cloning: <dl> × 3 + <br>x × 1,496', () => {
    const { r, stats, ms } = run('<dl>'.repeat(3) + '<br>x'.repeat(1496))
    expect(r).toEqual({ html: '<br>x'.repeat(1496), removed: ['<dl> element'] })
    // Two passes over about 3,000 nodes: each node is created once per pass, whatever the nesting.
    expect(stats.passes).toBe(2)
    expect(stats.createdNodes).toBeLessThanOrEqual(2 * 2 * 1496)
    expect(stats.purifiedElements).toBeLessThanOrEqual(2 * (1496 + 1))
    expect(ms).toBeLessThan(BOUND)
  }, WATCHDOG)
  it('the same work for 40 nested unusable ancestors as for 3', () => {
    const a = run('<section>'.repeat(3) + '<br>x'.repeat(300))
    const b = run('<section>'.repeat(40) + '<br>x'.repeat(300))
    expect(a.r.error).toBeUndefined()
    expect(b.r.error).toBeUndefined()
    expect(b.stats.createdNodes).toBe(a.stats.createdNodes)
    expect(b.stats.purifiedElements).toBe(a.stats.purifiedElements)
  }, WATCHDOG)
  it('refuses the review-3 repro <dl> × 99 + <br>x × 1,401 before parsing (nesting work)', () => {
    const { r, stats, ms } = run('<dl>'.repeat(99) + '<br>x'.repeat(1401))
    expect(r).toEqual({ html: '', removed: [], error: TOO_MUCH_NESTING })
    expect(stats.passes).toBe(0)
    expect(ms).toBeLessThan(BOUND)
  }, WATCHDOG)
  it('refuses the review-3 repro <b> + x</p> × 1,495 before parsing (each stray </p> makes <p></p>)', () => {
    for (const unit of ['x</p>', 'word &amp;</p>']) {
      const { r, stats, ms } = run('<b>' + unit.repeat(1495))
      expect(r).toEqual({ html: '', removed: [], error: TOO_MANY_OUTPUT_TAGS })
      expect(stats.passes).toBe(0)
      expect(ms).toBeLessThan(BOUND)
    }
  }, WATCHDOG)
  it('says which tags to close when unclosed formatting tags would be re-opened again and again', () => {
    const html = '<p>' + Array.from({ length: 20 }, (_, i) => `<b class="lesson-f${i}">`).join('') + '</p>' + '<p>x</p>'.repeat(200)
    expect(run(html).r).toEqual({ html: '', removed: [], error: UNCLOSED_FORMATTING })
    expect(UNCLOSED_FORMATTING).toBe('The text is too complicated: too many unclosed formatting tags (<em>, <b> …). Close each one, e.g. <em>text</em>.')
  })
  it('refuses deep content with the nesting message', () => {
    expect(run('<div>'.repeat(60) + 'word &amp; '.repeat(800)).r).toEqual({ html: '', removed: [], error: TOO_MUCH_NESTING })
    expect(run('<div>'.repeat(5) + 'word &amp; '.repeat(800) + '</div>'.repeat(5)).r.error).toBeUndefined()
  })
  it('counts <col> and <br> inside <svg> as nesting (no void elements in foreign content)', () => {
    expect(run('<svg>' + '<col>'.repeat(150)).r.error).toBe(TOO_DEEP)
  })
  it('unwraps the Google Docs <b id="docs-internal-guid-…"> wrapper instead of making everything bold', () => {
    expect(run('<b style="font-weight:normal" id="docs-internal-guid-ab12"><p>Keys</p></b>').r).toEqual({ html: '<p>Keys</p>', removed: ['<b> element'] })
  })
  it('accepts a realistic lesson near the tag limit (six 6 × 20 tables and 35 notes, about 1,950 tags)', () => {
    const table = '<table><thead><tr>' + '<th>H</th>'.repeat(6) + '</tr></thead><tbody>' + ('<tr>' + '<td>cell</td>'.repeat(6) + '</tr>').repeat(20) + '</tbody></table>'
    const html = '<h2>Tables</h2>' + table.repeat(6) + Array.from({ length: 35 }, (_, k) => `<p>Note ${k}: the <strong>key</strong> field is unique.</p>`).join('')
    const tags = html.match(/<[a-zA-Z/]/g)!.length
    expect(tags).toBeGreaterThan(1900)
    expect(tags).toBeLessThanOrEqual(2000)
    const { r, ms } = run(html)
    expect(r).toEqual({ html, removed: [] })
    expect(ms).toBeLessThan(BOUND)
  }, WATCHDOG)
})

describe('sanitizeLessonHtml: pasted and legacy content (31 extras)', () => {
  it('has 31 extras', () => expect(REALISTIC_EXTRAS.length).toBe(31))
  for (const { name, html } of REALISTIC_EXTRAS) {
    it(`accepts "${name}" safely and stably`, () => {
      const r = sanitizeLessonHtml(html)
      expect(r.error).toBeUndefined()
      assertSafe(r.html)
      expect(sanitizeLessonHtml(r.html)).toEqual({ html: r.html, removed: [] })
    }, 10_000)
  }
  it('keeps the six 6 × 20 tables and the step-by-step lesson whole', () => {
    for (const name of ['six 6 × 20 tables (about 1,700 tags)', 'step-by-step lesson (about 1,700 tags)']) {
      const { html } = REALISTIC_EXTRAS.find(e => e.name === name)!
      expect(sanitizeLessonHtml(html), name).toEqual({ html, removed: [] })
    }
  })
})

describe('sanitizeLessonHtml: nesting work counts the text after the last tag', () => {
  it('refuses entities after 100 open <div> before parsing', () => {
    const stats: SanitizeStats = { prepassNodes: 0, createdNodes: 0, purifiedElements: 0, passes: 0 }
    const r = sanitizeLessonHtml('<style>p{}</style><div>'.repeat(100) + 'word &amp;'.repeat(5000), { stats })
    expect(r).toEqual({ html: '', removed: [], error: TOO_MUCH_NESTING })
    expect(stats.passes).toBe(0)
  })
})

describe('sanitizeLessonHtml: a bare "&" is not a character reference', () => {
  it('does not count bare "&" as nesting work', () => {
    const r = sanitizeLessonHtml('<p>' + '&'.repeat(15_000) + '</p>')
    expect(r.error).toBeUndefined()
    expect(r.html).toBe('<p>' + '&amp;'.repeat(15_000) + '</p>')
  })
  it('refuses 30,000 bare "&" because the output (150,007 characters) would not fit in 100 KB', () => {
    expect(sanitizeLessonHtml('<p>' + '&'.repeat(30_000) + '</p>')).toEqual({ html: '', removed: [], error: 'The text is too long after cleaning (150,007 characters; the limit is 102,400). Shorten it.' })
  })
})

// Round 5: a quadratic trim regex on links (C1), unbounded attribute lists (I1), and minor fixes.
describe('sanitizeLessonHtml: review fix round 5', () => {
  const WATCHDOG = 10_000
  const timed = (html: string) => {
    const t0 = performance.now()
    const r = sanitizeLessonHtml(html)
    return { r, ms: performance.now() - t0 }
  }
  describe('links with long runs of spaces or control characters (C1)', () => {
    const pads = [' ', '\u0001', ' \u0009', '\u000b']
    for (const pad of pads) {
      // Measured 2 ms idle (scripts/sanitize-search.ts; it was 28 s). The bound here is generous because the
      // full suite runs in parallel; a quadratic regex would still take seconds.
      it(`refuses a link padded with ${JSON.stringify(pad)} × 100,000 quickly`, () => {
        const { r, ms } = timed(`<a href="https://e.x/a${pad.repeat(Math.floor(100_000 / pad.length))}b">x</a>`)
        expect(ms).toBeLessThan(1_000)
        expect(r.error).toBeUndefined()
        expect(r.html).toBe('<a rel="noopener noreferrer">x</a>')
        expect(r.removed[0]).toMatch(/^link href too long: https:\/\/e\.x\/a/)
      }, WATCHDOG)
    }
    it('refuses spaces or control characters inside a short link', () => {
      expect(sanitizeLessonHtml('<a href="https://e.x/a b">x</a>')).toEqual({
        html: '<a rel="noopener noreferrer">x</a>', removed: ['link href not allowed: https://e.x/a b (spaces or control characters inside)'],
      })
      expect(sanitizeLessonHtml('<a href="https://e.x/a&#1;b">x</a>').removed).toEqual(['link href not allowed: https://e.x/a\\u0001b (spaces or control characters inside)'])
      // Tabs and newlines inside are removed (as a browser does) and leading/trailing spaces trimmed.
      expect(sanitizeLessonHtml('<a href="  https://e.x/a\tb  ">x</a>').html).toBe('<a href="https://e.x/ab" rel="noopener noreferrer">x</a>')
    })
    it('limits links to 2,000 characters', () => {
      const ok = 'https://e.x/' + 'a'.repeat(2000 - 12)
      expect(sanitizeLessonHtml(`<a href="${ok}">x</a>`).removed).toEqual([])
      expect(sanitizeLessonHtml(`<a href="${ok}a">x</a>`).removed).toEqual([`link href too long: ${(ok + 'a').slice(0, 60)}… (at most 2000 characters)`])
    })
    it('refuses a long image file name', () => {
      const r = sanitizeLessonHtml(`<img src="lesson-assets/${'a'.repeat(3000)}.png">`)
      expect(r.html).toBe('')
      expect(r.removed[0]).toMatch(/^img src too long: lesson-assets\/a+… \(at most 2000 characters\)$/)
    })
  })

  describe('attribute lists (I1)', () => {
    const attrs = (n: number) => Array.from({ length: n }, (_, i) => `a${i}`).join(' ')
    it('refuses 14,000 attributes on one tag before parsing', () => {
      for (const tag of ['p', 'a', 'img', 'font', 'script']) {
        const { r, ms } = timed(`<${tag} ${attrs(14_000)}>x</${tag}>`)
        expect(r, tag).toEqual({ html: '', removed: [], error: TOO_MANY_ATTRIBUTES })
        expect(ms).toBeLessThan(2_000)
      }
    }, WATCHDOG)
    it('refuses 101 attributes and accepts 100, counting quoted values with spaces and ">" as one', () => {
      expect(sanitizeLessonHtml(`<p ${attrs(101)}>x</p>`).error).toBe(TOO_MANY_ATTRIBUTES)
      const r = sanitizeLessonHtml(`<p ${attrs(99)} title="a > b c d e f">x</p>`)
      expect(r.error).toBeUndefined()
      expect(r.html).toBe('<p>x</p>')
    })
    it('counts attributes on closing tags too', () => {
      expect(sanitizeLessonHtml(`<p>x</p ${attrs(101)}>`).error).toBe(TOO_MANY_ATTRIBUTES)
    })
    it('a "<" inside a quoted value is not a new tag for attribute counting (the scan stays linear)', () => {
      const { r, ms } = timed('<p title="' + '<a '.repeat(30_000) + '">x</p>')
      expect(ms).toBeLessThan(2_000)
      expect(r.error).toMatch(/^The text is too complicated: /)
    })
    it('a run of "<a<a<a" is scanned once', () => {
      const { r, ms } = timed('<a' + '<a'.repeat(1990) + 'x'.repeat(90_000))
      expect(ms).toBeLessThan(2_000)
      expect(r.error).toBeDefined()
    })
  })

  describe('minor fixes', () => {
    it('accepts a Word bullet list of 150 items with <![if]> conditionals (M1)', () => {
      const item = (k: number) => `<p class="MsoListParagraph"><![if !supportLists]>·&nbsp;<![endif]>Item ${k}<o:p></o:p></p>`
      const r = sanitizeLessonHtml(Array.from({ length: 150 }, (_, k) => item(k)).join(''))
      expect(r.error).toBeUndefined()
      expect(r.html).toContain('<p>· Item 149</p>'.replace(' ', '&nbsp;'))
    })
    it('cuts long names in removed and caps the list (M2)', () => {
      const r = sanitizeLessonHtml('<x' + 'y'.repeat(96_000) + '>z')
      expect(r.removed.every(e => e.length < 120)).toBe(true)
      const many = sanitizeLessonHtml(Array.from({ length: 80 }, (_, k) => `<tag${k}>t</tag${k}>`).join(''))
      expect(many.removed).toHaveLength(50)
      expect(many.removed[49]).toBe('… and 31 more')
    })
    it('keeps a table caption before the table, as a paragraph (M3)', () => {
      const r = sanitizeLessonHtml('<table><caption>Books</caption><tbody><tr><td>A</td></tr></tbody></table>')
      expect(r).toEqual({ html: '<p>Books</p><table><tbody><tr><td>A</td></tr></tbody></table>', removed: ['<caption> changed to <p> before the table'] })
      expect(sanitizeLessonHtml(r.html)).toEqual({ html: r.html, removed: [] })
    })
    it('does not count entities in attribute values as nesting work (M5)', () => {
      const r = sanitizeLessonHtml('<div>'.repeat(50) + `<p title="${'&amp;'.repeat(5_000)}">x</p>` + '</div>'.repeat(50))
      expect(r.error).toBeUndefined()
    })
  })
})

// Round 6: attributes are counted by a small tokenizer (the HTML spec's states), never under the
// parser's count, and valueless attributes before '>' no longer swallow the following text.
describe('sanitizeLessonHtml: attribute tokenizer (review fix round 6)', () => {
  const names = (n: number, from = 0) => Array.from({ length: n }, (_, i) => `a${i + from}`).join(' ')
  it('counts valueless attributes and stops at the ">" after them', () => {
    expect(maxAttributesPerTag('<p a0 a1>x</p>')).toBe(2)
    expect(maxAttributesPerTag('<td nowrap>A</td><p>' + 'word '.repeat(200) + '</p>')).toBe(1)
    expect(maxAttributesPerTag('<input type=checkbox checked> step one two three')).toBe(2)
    expect(maxAttributesPerTag('<a href="x" download>d</a>')).toBe(2)
    expect(maxAttributesPerTag('<td class=xl65 x:num>12</td>')).toBe(2)
    expect(sanitizeLessonHtml('<p ' + names(99) + '>x</p>')).toEqual({ html: '<p>x</p>', removed: expect.any(Array) })
    expect(sanitizeLessonHtml('<p ' + names(100) + '>x</p>').error).toBeUndefined()
    expect(sanitizeLessonHtml('<p ' + names(101) + '>x</p>').error).toBe(TOO_MANY_ATTRIBUTES)
  })
  it('a "=" where a name should start begins a name (no hiding names in a fake value)', () => {
    expect(maxAttributesPerTag('<p ="' + names(300) + '">x</p>')).toBe(300) // '="a0', a1 … a299
    expect(sanitizeLessonHtml('<p ="' + 'abc '.repeat(25_000) + '">x</p>').error).toBe(TOO_MANY_ATTRIBUTES)
    expect(sanitizeLessonHtml('<a href="https://e.x" ="' + 'abc '.repeat(20_000) + '">x</a>').error).toBe(TOO_MANY_ATTRIBUTES)
  })
  it('a fake tag in a comment or raw text does not hide the real tag', () => {
    expect(sanitizeLessonHtml("<!-- <p a='--><p " + 'abc '.repeat(20_000) + " x='>'>x</p>").error).toBe(TOO_MANY_ATTRIBUTES)
    expect(sanitizeLessonHtml("<script><p a='</script><p " + 'abc '.repeat(14_000) + " x='>'>x</p>").error).toBe(TOO_MANY_ATTRIBUTES)
    expect(sanitizeLessonHtml("<style><p a='</style><p " + 'abc '.repeat(14_000) + " x='>'>x</p>").error).toBe(TOO_MANY_ATTRIBUTES)
    // Inside <svg>, <style> is not raw text: its markup is counted.
    expect(maxAttributesPerTag('<svg><style><p ' + names(150) + '>')).toBe(150)
    // <noscript> is markup for DOMParser (scripting off).
    expect(maxAttributesPerTag('<noscript><p ' + names(150) + '>')).toBe(150)
    // Raw text ends only at '</name' followed by whitespace, '/' or '>'.
    expect(maxAttributesPerTag('<script></scriptx><p ' + names(150) + '></script>')).toBe(0)
  })
  it('the tokenizer and the backstop together never count fewer attributes than the parser gives an element (differential, 4,000 inputs)', async () => {
    const FRAGS = ['<p', '<a', '<td', '<svg', '<math', '<style', '<script', '<textarea', '<title', '<noscript', '<template', '<SCRIPT', '<P',
      '<!--<script>', '<mi>', '<mo>', '<foreignObject>', '<desc>', '<annotation-xml encoding=text/html>', '<![CDATA[', ']]>', '<p>', '<b>', '<div>',
      '</svg>', '</math>', '<textarea>', '</textarea>', '<title>', '<plaintext>', '<template>', '<xmp>', '</xmp>', '<noembed>', '<style>',
      '</script>', '</style>', '</svg>', '</p>', '</', '<!--', '-->', '--!>', '<!', '<?', '>', '/>', ' ', ' ', ' ', '=', '="', "='", '"', "'", '`',
      'a', 'b', 'c=1', 'd', 'x:num', 'nowrap', 'checked', '\u0000', '<', 'q', 'href=x', '/', '\t', '\n', 'ab=cd', 'e="f g"', "h='<p z y'"]
    let seed = 6
    const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }
    const parser = new DOMParser()
    for (let t = 0; t < 4000; t++) {
      if (t % 100 === 0) await new Promise(r => setTimeout(r, 0))
      let html = ''
      const len = 1 + Math.floor(rand() * 25)
      for (let k = 0; k < len; k++) html += FRAGS[Math.floor(rand() * FRAGS.length)]
      const doc = parser.parseFromString('<!DOCTYPE html><html><head></head><body>' + html, 'text/html')
      let actual = 0
      // An iterative walk (not querySelectorAll: jsdom's selector engine slows down with every new document).
      const nodes: Node[] = [doc]
      while (nodes.length) {
        const node = nodes.pop()!
        if (node instanceof Element) {
          const tag = node.localName.toLowerCase()
          if (tag !== 'html' && tag !== 'head' && tag !== 'body') actual = Math.max(actual, node.attributes.length)
          if (node instanceof HTMLTemplateElement) nodes.push(node.content)
        }
        for (let c = node.firstChild; c; c = c.nextSibling) nodes.push(c)
      }
      expect(Math.max(maxAttributesPerTag(html), backstopAttributesPerTag(html)), JSON.stringify(html)).toBeGreaterThanOrEqual(actual)
    }
  }, 60_000)
  it('is linear: 100 KB of tags with quotes, "=" and "<" in values is counted quickly', () => {
    const t0 = performance.now()
    maxAttributesPerTag(('<p a="<p b=\'" c=\'"\' =d e>').repeat(3000))
    expect(performance.now() - t0).toBeLessThan(1_000)
  })
})

// Round 7: a backstop that ignores tokenizer states, so a mis-modelled comment, raw text, CDATA or
// foreign content cannot hide a tag with many attributes from the scan.
describe('sanitizeLessonHtml: attribute backstop (review fix round 7)', () => {
  const A = (n: number) => Array.from({ length: n }, (_, i) => `n${i.toString(36)}`).join(' ')
  const refusedFast = (html: string) => {
    const stats: SanitizeStats = { prepassNodes: 0, createdNodes: 0, purifiedElements: 0, passes: 0 }
    const t0 = performance.now()
    const r = sanitizeLessonHtml(html, { stats })
    const ms = performance.now() - t0
    expect(r.html, html.slice(0, 80)).toBe('')
    expect(r.removed).toEqual([])
    expect([TOO_MANY_ATTRIBUTES, LONG_RUN], html.slice(0, 80)).toContain(r.error) // the tokenizer's or the backstop's wording
    expect(stats.passes).toBe(0) // refused before parsing
    expect(ms).toBeLessThan(500) // measured 1–9 ms; the bound is generous for a loaded machine
  }
  it('refuses the seven review-6 repros before parsing', () => {
    refusedFast(`<script><!--<script></script><!--</script><p ${A(20_000)}>-->`)
    refusedFast(`<script><!--<script></script><textarea></script><p ${A(12_000)}></textarea>`)
    refusedFast(`<svg><p><textarea></svg><style></textarea><p ${A(12_000)}></style>`)
    refusedFast(`<svg><p><style><!--</style><p ${A(12_000)}>-->`)
    refusedFast(`<math><mi><textarea></math><style></textarea><p ${A(12_000)}></style>`)
    refusedFast(`<svg><foreignObject><textarea></svg><style></textarea><p ${A(12_000)}></style>`)
    refusedFast(`<svg><![CDATA[ > <!-- ]]><p ${A(20_000)}>-->`)
  })
  it('refuses the three round-5 bypasses before parsing', () => {
    refusedFast('<p ="' + 'abc '.repeat(25_000) + '">x</p>')
    refusedFast("<!-- <p a='--><p " + 'abc '.repeat(20_000) + " x='>'>x</p>")
    refusedFast("<script><p a='</script><p " + 'abc '.repeat(14_000) + " x='>'>x</p>")
  })
  it('refuses tags whose quoted values contain ">" (the residual), also when hidden from the tokenizer', () => {
    const vals = (n: number, q = '"') => Array.from({ length: n }, (_, i) => `a${i}=${q}>${q}`).join(' ')
    refusedFast('<p ' + vals(9_000) + '>x</p>')
    refusedFast('<p ' + vals(9_000, "'") + '>x</p>')
    refusedFast(('<p ' + vals(900) + '>x</p>').repeat(10))
    refusedFast(`<script><!--<script></script><!--</script><p a=">" ${A(15_000)}>-->`)
    refusedFast(`<svg><p><textarea></svg><style></textarea><p a=">" ${A(15_000)}></style>`)
    refusedFast(`<script><!--<script></script><!--</script><p a=">"${'/x'.repeat(30_000)}>-->`)
  })
  it('packed attributes after quotes count too', () => {
    expect(backstopAttributesPerTag('<p ' + Array.from({ length: 150 }, (_, i) => `a${i}="1"`).join('') + '>')).toBeGreaterThanOrEqual(150)
  })
  it('a stray "<" before text gets the less-than hint', () => {
    expect(sanitizeLessonHtml('<p>for (i=0;i<n;i++) total += x; ' + 'word '.repeat(250) + '</p>').error).toBe(TOO_MANY_ATTRIBUTES)
    expect(TOO_MANY_ATTRIBUTES).toContain('If you meant a less-than sign, write &lt;.')
  })
  it('text between ">" and the next "<letter" is in no window (long text with &lt; is fine)', () => {
    const html = '<p>' + 'Price &lt; 10 and words and more words '.repeat(400) + '</p><p>' + 'x &lt; y '.repeat(500) + '</p>'
    expect(backstopAttributesPerTag(html)).toBe(0)
    expect(sanitizeLessonHtml(html)).toEqual({ html, removed: [] })
  })
  it('100 quoted attributes on one tag are within both limits; values with spaces count towards the backstop', () => {
    expect(sanitizeLessonHtml('<p ' + Array.from({ length: 100 }, (_, i) => `data-a${i}="v${i}"`).join(' ') + '>x</p>').error).toBeUndefined()
    // A Word-style long style value: 60 tokens inside one value plus 10 attributes.
    const style = 'style="' + Array.from({ length: 30 }, (_, i) => `mso-x${i}: 1pt;`).join(' ') + '"'
    expect(sanitizeLessonHtml(`<p ${style} ` + Array.from({ length: 10 }, (_, i) => `a${i}="v"`).join(' ') + '>x</p>').error).toBeUndefined()
    // The backstop's slack is 200: values full of spaces on a tag with many attributes go over it.
    expect(sanitizeLessonHtml('<p ' + Array.from({ length: 100 }, (_, i) => `data-a${i}="v ${i}"`).join(' ') + '>x</p>').error).toBe(LONG_RUN)
  })
})

// Final review (I3): a value ending in '=' (`href="…?a="`, `title="a="`, a data: image ending in "==")
// after a <style>/<title>/<textarea> no longer keeps the backstop's window open over the rest of the text.
describe('sanitizeLessonHtml: backstop false refusals (final review I3)', () => {
  const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ')
  const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
  const accepted = (html: string) => {
    const r = sanitizeLessonHtml(html)
    expect(r.error, html.slice(0, 120)).toBeUndefined()
    return r
  }
  for (const raw of ['<style>p{}</style>', '<title>Notes</title>', '<textarea>x</textarea>']) {
    it(`accepts ${raw} + a link ending in "=" + 200 words`, () => {
      accepted(`${raw}<p><a href="https://x.org/?a=">link</a> ${words(200)}</p>`)
    })
    it(`accepts ${raw} + a link ending in "=" + the words across 30 paragraphs`, () => {
      accepted(`${raw}<p><a href="https://x.org/?a=">link</a></p>` + Array.from({ length: 30 }, (_, i) => `<p>${words(200).split(' ').slice(i * 7, i * 7 + 7).join(' ')}</p>`).join(''))
    })
    it(`accepts ${raw} + <p title="a="> + 200 words`, () => {
      accepted(`${raw}<p title="a=">${words(200)}</p>`)
    })
  }
  it('accepts a whole LLM-style HTML file with a data: image ending in "=="', () => {
    const html = `<!DOCTYPE html><html><head><title>Primary keys</title><meta charset="utf-8"></head><body><h1>Primary keys</h1>`
      + `<img src="data:image/png;base64,${PNG}"><p>${words(90)}</p><p>${words(90)}</p><p>${words(90)}</p></body></html>`
    const r = accepted(html)
    expect(r.html).toContain('<img src="data:image/png;base64,')
  })
  it('a Google Docs style paste (<style> plus styled spans and a link ending in "=") is accepted', () => {
    const span = (t: string) => `<span style="font-size:11pt;font-family:Arial;color:#000000">${t}</span>`
    accepted('<meta charset="utf-8"><style type="text/css">.c1{color:#000}</style><p class="c1">' + span(words(60)) + '<a href="https://docs.example/?q=">a</a>' + span(words(150)) + '</p>' + `<p dir="ltr">${span(words(120))}</p>`)
  })
  it('still refuses a real tag hidden behind an ambiguous `="` (the value can only end at the next quote)', () => {
    const A = (n: number) => Array.from({ length: n }, (_, i) => `n${i.toString(36)}`).join(' ')
    for (const html of [
      `<script><!--<script></script><!--</script><p a='="' b=">" ${A(15_000)}>-->`,
      `<svg><p><textarea></svg><style></textarea><p a='="' b=">" ${A(15_000)}></style>`,
      `<script><!--<script></script><!--</script><p a="=" b='>' ${A(15_000)}>-->`,
      `<style></style><script><!--<script></script><!--</script><p a='="' b="> <q " ${A(15_000)}>-->`,
    ]) {
      expect(backstopAttributesPerTag(html), html.slice(0, 80)).toBeGreaterThan(2 * SANITIZE_LIMITS.maxAttributes)
      expect(sanitizeLessonHtml(html).error, html.slice(0, 80)).toBeDefined()
    }
  })
  it('stays linear with many ambiguous `="` values', () => {
    const t0 = performance.now()
    backstopAttributesPerTag('<style></style>' + '<p a="=" b=\'=\' c="x=">t '.repeat(4000))
    expect(performance.now() - t0).toBeLessThan(1_000)
  })
})
