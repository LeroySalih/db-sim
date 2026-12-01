import { ParseError } from './ast'
import { parseUkDate } from '../model/dates'

export type Token =
  | { t: 'num'; v: number; pos: number; end: number }
  | { t: 'str'; v: string; pos: number; end: number }
  | { t: 'date'; iso: string; pos: number; end: number }
  | { t: 'field'; v: string; pos: number; end: number } // [bracketed name]
  | { t: 'ident'; v: string; pos: number; end: number } // bare word, including keywords
  | { t: 'op'; v: string; pos: number; end: number } // operators and punctuation
  | { t: 'eof'; pos: number; end: number }

const OPS = ['<>', '<=', '>=', '<', '>', '=', '+', '-', '*', '/', '&', '(', ')', ',', '.']

/** Splits Access expression text into tokens; throws ParseError on bad input. */
export function tokenize(text: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  while (i < text.length) {
    const c = text[i]
    if (/\s/.test(c)) {
      i++
      continue
    }
    const start = i
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(text[i + 1] ?? ''))) {
      const m = /^[0-9]*(?:\.[0-9]+)?/.exec(text.slice(i))!
      i += m[0].length
      tokens.push({ t: 'num', v: Number(m[0]), pos: start, end: i })
    } else if (c === '"' || c === "'") {
      let v = ''
      i++
      for (;;) {
        if (i >= text.length) throw new ParseError('Unterminated string', start)
        if (text[i] === c) {
          if (text[i + 1] === c) {
            v += c
            i += 2
            continue
          }
          i++
          break
        }
        v += text[i++]
      }
      tokens.push({ t: 'str', v, pos: start, end: i })
    } else if (c === '#') {
      const close = text.indexOf('#', i + 1)
      if (close < 0) throw new ParseError('Unterminated date', start)
      const iso = parseUkDate(text.slice(i + 1, close))
      if (iso === null) throw new ParseError('Invalid date', start)
      i = close + 1
      tokens.push({ t: 'date', iso, pos: start, end: i })
    } else if (c === '[') {
      const close = text.indexOf(']', i + 1)
      if (close < 0) throw new ParseError('Missing ]', start)
      i = close + 1
      tokens.push({ t: 'field', v: text.slice(start + 1, close), pos: start, end: i })
    } else if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text.slice(i))!
      i += m[0].length
      tokens.push({ t: 'ident', v: m[0], pos: start, end: i })
    } else {
      const op = OPS.find((o) => text.startsWith(o, i))
      if (!op) throw new ParseError(`Unexpected character '${c}'`, start)
      i += op.length
      tokens.push({ t: 'op', v: op, pos: start, end: i })
    }
  }
  tokens.push({ t: 'eof', pos: text.length, end: text.length })
  return tokens
}
