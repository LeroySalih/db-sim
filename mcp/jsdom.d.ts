// Minimal typing for the part of jsdom (a devDependency without bundled types) that the MCP server uses:
// a DOM window for sanitizeLessonHtml in Node.
declare module 'jsdom' {
  export class JSDOM {
    constructor(html?: string)
    readonly window: unknown
  }
}
