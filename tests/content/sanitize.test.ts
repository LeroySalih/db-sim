// @vitest-environment jsdom
// The lesson HTML sanitiser (Plan 5 Task 1). Lesson HTML comes from a tool call and is rendered in
// pupils' browsers, so everything outside a small allow-list must go, and what goes is reported.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MAX_DATA_IMAGE_CHARS, SANITIZE_LIMITS, sanitizeLessonHtml } from '../../src/content/sanitize'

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

const TOO_MANY_TAGS = 'The text is too complicated: it has more than 3000 tags (opening and closing).'
const TOO_DEEP = 'The text is too complicated: its tags are nested more than 100 deep.'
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
  it('keeps the text of disallowed formatting tags', () => {
    const r = sanitizeLessonHtml('<h1>Title</h1><p><b>bold</b> <font color="red">red</font></p>')
    expect(r.html).toBe('Title<p>bold red</p>')
    expect(r.removed).toEqual(['<h1> element', '<b> element', '<font> element'])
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
  it('refuses a body over 200 KB even when it is one image', () => {
    const big = 'data:image/png;base64,' + 'A'.repeat(205_000)
    expect(sanitizeLessonHtml(`<img src="${big}">`).error).toBe(`The text is too long: it has ${big.length + 12} characters; the limit is 204800.`)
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

describe('sanitizeLessonHtml: limits and errors (review fix 2)', () => {
  const timed = (html: string) => {
    const t0 = performance.now()
    const r = sanitizeLessonHtml(html)
    return { r, ms: performance.now() - t0 }
  }
  const deep = (n: number) => '<div>'.repeat(n) + 'x' + '</div>'.repeat(n)
  it('refuses 5,000-deep nesting quickly', () => {
    const { r, ms } = timed(deep(5000))
    expect(ms).toBeLessThan(500)
    expect(r).toEqual({ html: '', removed: [], error: 'The text is too complicated: its tags are nested more than 100 deep.' })
  })
  it('refuses 10,000-deep nesting quickly', () => {
    const { r, ms } = timed('<div>'.repeat(10000))
    expect(ms).toBeLessThan(500)
    expect(r.html).toBe('')
    expect(r.error).toBe('The text is too complicated: its tags are nested more than 100 deep.')
  })
  it('refuses 30,000 open <b> tags quickly', () => {
    const { r, ms } = timed('<b>'.repeat(30000))
    expect(ms).toBeLessThan(500)
    expect(r.error).toBe('The text is too complicated: its tags are nested more than 100 deep.')
  })
  it('refuses more than 3,000 tags even when flat', () => {
    const { r, ms } = timed('<br>'.repeat(3001))
    expect(ms).toBeLessThan(500)
    expect(r).toEqual({ html: '', removed: [], error: TOO_MANY_TAGS })
    expect(sanitizeLessonHtml('<br>'.repeat(3000)).error).toBeUndefined()
  })
  it('refuses 3,000 × <table><tr><td> quickly', () => {
    const { r, ms } = timed('<table><tr><td>'.repeat(3000))
    expect(ms).toBeLessThan(500)
    expect(r.error).toMatch(/^The text is too complicated: /)
    expect(r.html).toBe('')
  })
  it('refuses nesting deeper than 100 even with few tags', () => {
    const { r, ms } = timed(deep(101))
    expect(ms).toBeLessThan(500)
    expect(r).toEqual({ html: '', removed: [], error: 'The text is too complicated: its tags are nested more than 100 deep.' })
  })
  it('keeps 90-deep valid HTML', () => {
    const html = deep(90)
    expect(sanitizeLessonHtml(html)).toEqual({ html, removed: [] })
    expect(SANITIZE_LIMITS).toEqual({ maxChars: 204800, maxOutputChars: 409600, maxTags: 3000, maxElements: 3000, maxDepth: 100, maxClassTokens: 8, maxClassChars: 200 })
    expect(sanitizeLessonHtml(deep(100)).error).toBeUndefined()
  })
  it('void tags and closed tags do not count as depth', () => {
    const html = '<p>a<br><img src="lesson-assets/a.png"></p>'.repeat(300)
    expect(sanitizeLessonHtml(html)).toEqual({ html, removed: [] })
  })
  // Round 2: the scan over-counts. Tags in attributes, comments and scripts count too.
  it('counts tags inside quoted attributes, comments and scripts', () => {
    expect(sanitizeLessonHtml(`<!--${'<br>'.repeat(3001)}-->`).error).toBe(TOO_MANY_TAGS)
    expect(sanitizeLessonHtml(`<script>${'<b>'.repeat(200)}</script>`).error).toBe(TOO_DEEP)
    expect(sanitizeLessonHtml(`<p title="${'<b>'.repeat(50)}">x</p>`)).toEqual({ html: '<p>x</p>', removed: ['title attribute', '<b> element'] })
  })
  it('refuses text over 200 KB', () => {
    const r = sanitizeLessonHtml('x'.repeat(204801))
    expect(r).toEqual({ html: '', removed: [], error: 'The text is too long: it has 204801 characters; the limit is 204800.' })
  })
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
    expect(r.removed).toEqual(['onload attribute', '<body> element'])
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
  it('sanitise(sanitise(x)) === sanitise(x) and survives a re-parse, for 2,000 random fragments', () => {
    const next = rng(20261202)
    const tpl = document.createElement('template')
    for (let i = 0; i < 2000; i++) {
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
  }, 60_000)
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

describe('sanitizeLessonHtml: limits that cannot be bypassed (review fix round 2)', () => {
  const WATCHDOG = 5_000 // a hang fails the test instead of blocking the run
  const timed = (html: string) => {
    const t0 = performance.now()
    const r = sanitizeLessonHtml(html)
    return { r, ms: performance.now() - t0 }
  }
  const refused = (name: string, html: string, error: string) =>
    it(`refuses ${name} within 500 ms`, () => {
      const { r, ms } = timed(html)
      expect(ms).toBeLessThan(500)
      expect(r).toEqual({ html: '', removed: [], error })
    }, WATCHDOG)
  const divs = (n: number) => '<div>'.repeat(n)
  const fmt = (n: number) => Array.from({ length: n }, (_, i) => `<b class="lesson-f${i}">`).join('')

  // The reviewer's inputs: content the parser treats as markup must be counted.
  refused('<noscript> + 30,000 <div>', '<noscript>' + divs(30000), TOO_DEEP)
  refused('<noscript> + 10,000 <div>', '<noscript>' + divs(10000), TOO_DEEP)
  refused('<noscript> + 5,000 <div>', '<noscript>' + divs(5000), TOO_DEEP)
  refused('30,000 <span>', '<span>'.repeat(30000), TOO_DEEP)
  refused('<svg><title> + 30,000 <div>', '<svg><title>' + divs(30000), TOO_DEEP)
  refused('<svg><title> + 3,000 <div>', '<svg><title>' + divs(3000), TOO_DEEP)
  refused('<svg><desc> + 30,000 <div>', '<svg><desc>' + divs(30000), TOO_DEEP)
  refused('<math><mtext> + 30,000 <div>', '<math><mtext>' + divs(30000), TOO_DEEP)
  refused('<textarea> + 30,000 <div>', '<textarea>' + divs(30000), TOO_DEEP)
  refused('<style> + 30,000 <div>', '<style>' + divs(30000), TOO_DEEP)
  // Stray closers do not reduce the depth.
  refused('<div></span> × 2,499', '<div></span>'.repeat(2499), TOO_DEEP)
  refused('<div></span> × 101', '<div></span>'.repeat(101), TOO_DEEP)
  refused('<div></p></b></i> × 101', '<div></p></b></i>'.repeat(101), TOO_DEEP)
  // Floods of closers count as tags.
  for (const closer of ['</p>', '</br>', '</div>']) refused(`${closer} × 4,900`, closer.repeat(4900), TOO_MANY_TAGS)
  refused('mixed closer flood × 4,900', '</p></br></div></span></td>'.repeat(980), TOO_MANY_TAGS)
  refused('<p>a</p> × 2,499 + <p>', '<p>a</p>'.repeat(2499) + '<p>', TOO_MANY_TAGS)
  // Each stray </p> makes a <p></p> (two tags in the output): refused because the output would be refused on render.
  refused('</p> × 2,999', '</p>'.repeat(2999), TOO_MANY_TAGS)
  // The parser re-opens formatting elements: a few tags could make a very large document.
  refused('99 formatting elements re-opened by 1,400 paragraphs', '<p>' + fmt(99) + '</p>' + '<p>x</p>'.repeat(1400), TOO_COMPLICATED)
  refused('8 formatting elements re-opened by 1,400 paragraphs', '<p>' + fmt(8) + '</p>' + '<p>x</p>'.repeat(1400), TOO_COMPLICATED)
  // Tables nest four elements per level, so 33 tables are 132 deep after parsing.
  refused('33 nested tables', '<table><tr><td>'.repeat(33) + 'x', TOO_COMPLICATED)
  // Unclosed raw text expands '<' to '&lt;' (4 characters): the output is limited to 400 KB.
  refused('an unclosed <textarea> that expands past 400 KB', '<textarea>' + '< '.repeat(100000), TOO_COMPLICATED)

  it('accepts </br> × 2,999 (each becomes one <br>) within 500 ms', () => {
    const { r, ms } = timed('</br>'.repeat(2999))
    expect(ms).toBeLessThan(500)
    expect(r).toEqual({ html: '<br>'.repeat(2999), removed: [] })
  }, WATCHDOG)
  it('says nothing could be kept for </div> × 2,999 (the parser ignores them)', () => {
    const { r, ms } = timed('</div>'.repeat(2999))
    expect(ms).toBeLessThan(500)
    expect(r).toEqual({ html: '', removed: [], error: 'Nothing could be kept from this text.' })
  }, WATCHDOG)
  it('handles <b><i></b></i> × 750 within 500 ms', () => {
    const { r, ms } = timed('<b><i></b></i>'.repeat(750))
    expect(ms).toBeLessThan(500)
    expect(r).toEqual({ html: '', removed: ['<b> element', '<i> element'] })
  }, WATCHDOG)
  it('accepts <p>a</p> × 1,500 (3,000 tags) within 500 ms', () => {
    const html = '<p>a</p>'.repeat(1500)
    const { r, ms } = timed(html)
    expect(ms).toBeLessThan(500)
    expect(r).toEqual({ html, removed: [] })
  }, WATCHDOG)
  it('accepts a realistic dense 60 KB lesson (about 1,500 tags)', () => {
    const section = (i: number) => `<h3>Step ${i}</h3><p>Open the <strong>${i % 2 ? 'Design' : 'Datasheet'} View</strong> and look at the field called <code>Price${i}</code>. ` +
      `Read the <a href="https://example.com/help/${i}" target="_blank" rel="noopener noreferrer">help page</a> before you change anything at all. ` +
      'A field that holds money should use the Currency data type, so that the values are stored exactly and shown with the right symbol. '.repeat(4) + '</p>' +
      `<ul><li>Check the data type.</li><li>Check the <em>field size</em>.</li></ul><table><thead><tr><th>Field</th><th>Type</th></tr></thead>` +
      `<tbody><tr><td>Price${i}</td><td>Currency</td></tr></tbody></table><div class="lesson-tip"><p>Tip: save often.</p></div>`
    const html = Array.from({ length: 60 }, (_, i) => section(i)).join('') + '<p><img src="lesson-assets/3f2a9c1d-design-view.png" alt="Design View"></p>'
    expect(html.length).toBeGreaterThan(60_000)
    const tags = html.match(/<[a-zA-Z/]/g)!.length
    expect(tags).toBeGreaterThan(1400)
    expect(tags).toBeLessThanOrEqual(3000)
    const { r, ms } = timed(html)
    expect(ms).toBeLessThan(500)
    expect(r).toEqual({ html, removed: [] })
  }, WATCHDOG)
  it('turns internal failures into the "too complicated" message, never the raw error', () => {
    const win = { ...window, DOMParser: class { parseFromString(): never { throw new RangeError('Maximum call stack size exceeded') } } }
    expect(sanitizeLessonHtml('<p>x</p>', { window: win as unknown as Window & typeof globalThis })).toEqual({ html: '', removed: [], error: TOO_COMPLICATED })
  })
  it('anything accepted is accepted again unchanged (save and render agree)', () => {
    const inputs = ['</br>'.repeat(2999), '<p>a</p>'.repeat(1500), deep100(), '<p>' + fmt(3) + '</p>' + '<p>x</p>'.repeat(100), '<table><tr><td>'.repeat(20) + 'x']
    for (const html of inputs) {
      const once = sanitizeLessonHtml(html)
      expect(once.error, html.slice(0, 40)).toBeUndefined()
      expect(sanitizeLessonHtml(once.html)).toEqual({ html: once.html, removed: [] })
    }
  }, WATCHDOG)
})

function deep100() { return '<div>'.repeat(100) + 'x' + '</div>'.repeat(100) }
