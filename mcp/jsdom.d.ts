// Minimal typing for the part of jsdom (a devDependency without bundled types) that the MCP server uses:
// a DOM window for sanitizeLessonHtml in Node, with a virtual console that goes nowhere (stdout is
// reserved for MCP protocol frames).
declare module 'jsdom' {
  export class VirtualConsole {
    constructor()
  }
  export class JSDOM {
    constructor(html?: string, options?: { virtualConsole?: VirtualConsole })
    readonly window: unknown
  }
}
