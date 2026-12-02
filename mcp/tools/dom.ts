// The one jsdom window the MCP server sanitises lesson text with. Its virtual console has no target,
// so nothing jsdom reports can reach stdout (which carries only MCP protocol frames).
// oxlint-disable-next-line triple-slash-reference -- jsdom ships no types; tests type-check this file under tsconfig.app.json too
/// <reference path="../jsdom.d.ts" />
import { JSDOM, VirtualConsole } from 'jsdom'
import type { WindowLike } from 'dompurify'
import { sanitizeLessonHtml, type SanitizeResult } from '../../src/content/sanitize'

export interface LessonDom {
  window: WindowLike
  sanitize(html: string): SanitizeResult
  /** True when the (already sanitised) lesson text shows nothing: no visible text and no picture. */
  isEmpty(html: string): boolean
  /** The src of every <img> in the (already sanitised) text, in order. */
  imageSources(html: string): string[]
}

export function createLessonDom(): LessonDom {
  const window = new JSDOM('', { virtualConsole: new VirtualConsole() }).window as WindowLike & Window
  return {
    window,
    sanitize: (html) => sanitizeLessonHtml(html, { window }),
    isEmpty(html) {
      if (typeof html !== 'string' || html.trim() === '') return true
      const t = window.document.createElement('template')
      t.innerHTML = html
      if (t.content.querySelector('img')) return false
      return (t.content.textContent ?? '').trim() === ''
    },
    imageSources(html) {
      if (typeof html !== 'string' || !html.includes('<img')) return []
      const t = window.document.createElement('template')
      t.innerHTML = html
      return [...t.content.querySelectorAll('img')].map(i => i.getAttribute('src') ?? '').filter(s => s !== '')
    },
  }
}
