import { ParseError, type BinOp, type Expr } from './ast'
import { tokenize, type Token } from './lexer'

const KEYWORDS = new Set(['and', 'or', 'not', 'like', 'between', 'in', 'is', 'null', 'true', 'false', 'yes', 'no'])
const COMPARISONS = new Set(['=', '<>', '<', '>', '<=', '>='])
const SUBJECT: Expr = { k: 'subject' }
const LITERALS = new Map<string, Expr>([
  ['null', { k: 'null' }],
  ['true', { k: 'bool', v: true }],
  ['yes', { k: 'bool', v: true }],
  ['false', { k: 'bool', v: false }],
  ['no', { k: 'bool', v: false }],
])

export interface ParseOptions {
  /** Allow `Count(*)` (report and form expressions only); aggregates themselves are checked by the emitter. */
  aggregates?: boolean
}

class Parser {
  private tokens: Token[]
  private i = 0
  private readonly aggregates: boolean

  constructor(text: string, options: ParseOptions = {}) {
    this.tokens = tokenize(text)
    this.aggregates = options.aggregates === true
  }

  private get tok(): Token {
    return this.tokens[this.i]
  }

  private fail(message: string, tok: Token = this.tok): never {
    throw new ParseError(tok.t === 'eof' ? 'Unexpected end of expression' : message, tok.pos)
  }

  private isKw(word: string, tok: Token = this.tok): boolean {
    return tok.t === 'ident' && tok.v.toLowerCase() === word
  }

  private eatKw(word: string): boolean {
    if (!this.isKw(word)) return false
    this.i++
    return true
  }

  private isOp(op: string, tok: Token = this.tok): boolean {
    return tok.t === 'op' && tok.v === op
  }

  private eatOp(op: string): boolean {
    if (!this.isOp(op)) return false
    this.i++
    return true
  }

  private expectOp(op: string): void {
    if (!this.eatOp(op)) this.fail(`Expected '${op}'`)
  }

  private peek(n: number): Token {
    return this.tokens[Math.min(this.i + n, this.tokens.length - 1)]
  }

  end<T>(result: T): T {
    if (this.tok.t !== 'eof') this.fail('Unexpected text after expression')
    return result
  }

  // ---- full expressions ----

  expr(): Expr {
    let l = this.and()
    while (this.eatKw('or')) l = { k: 'bin', op: 'Or', l, r: this.and() }
    return l
  }

  private and(): Expr {
    let l = this.not()
    while (this.eatKw('and')) l = { k: 'bin', op: 'And', l, r: this.not() }
    return l
  }

  private not(): Expr {
    if (this.eatKw('not')) return { k: 'unary', op: 'Not', e: this.not() }
    return this.compare()
  }

  private compare(): Expr {
    let e = this.concat()
    for (;;) {
      const next = this.postfix(e)
      if (next === null) return e
      e = next
    }
  }

  /** Applies one comparison/Like/Between/In/Is to `e`, or returns null if none follows. */
  private postfix(e: Expr): Expr | null {
    const tok = this.tok
    if (tok.t === 'op' && COMPARISONS.has(tok.v)) {
      this.i++
      return { k: 'bin', op: tok.v as BinOp, l: e, r: this.concat() }
    }
    if (this.eatKw('is')) {
      const not = this.eatKw('not')
      if (!this.eatKw('null')) this.fail('Expected Null')
      return { k: 'isnull', e, not }
    }
    let not = false
    if (this.isKw('not') && ['like', 'between', 'in'].some((w) => this.isKw(w, this.peek(1)))) {
      this.i++
      not = true
    }
    if (this.eatKw('like')) return { k: 'like', e, pattern: this.concat(), not }
    if (this.eatKw('between')) {
      const lo = this.concat()
      if (!this.eatKw('and')) this.fail('Expected And')
      return { k: 'between', e, lo, hi: this.concat(), not }
    }
    if (this.eatKw('in')) return { k: 'in', e, list: this.parenList(), not }
    return null
  }

  private parenList(): Expr[] {
    this.expectOp('(')
    const list: Expr[] = []
    if (!this.isOp(')')) {
      do list.push(this.expr())
      while (this.eatOp(','))
    }
    this.expectOp(')')
    return list
  }

  /** A call's arguments; `Count(*)` gives a single star argument when aggregates are allowed. */
  private callArgs(lowerName: string): Expr[] {
    if (this.aggregates && lowerName === 'count' && this.isOp('*', this.peek(1)) && this.isOp(')', this.peek(2))) {
      this.i += 3
      return [{ k: 'star' }]
    }
    return this.parenList()
  }

  private concat(): Expr {
    let l = this.add()
    while (this.eatOp('&')) l = { k: 'bin', op: '&', l, r: this.add() }
    return l
  }

  private add(): Expr {
    let l = this.mul()
    for (;;) {
      const tok = this.tok
      if (!this.isOp('+') && !this.isOp('-')) return l
      this.i++
      l = { k: 'bin', op: (tok as { v: string }).v as BinOp, l, r: this.mul() }
    }
  }

  private mul(): Expr {
    let l = this.unary()
    for (;;) {
      const tok = this.tok
      if (!this.isOp('*') && !this.isOp('/')) return l
      this.i++
      l = { k: 'bin', op: (tok as { v: string }).v as BinOp, l, r: this.unary() }
    }
  }

  private unary(): Expr {
    if (this.eatOp('-')) return { k: 'unary', op: '-', e: this.unary() }
    return this.primary()
  }

  private primary(): Expr {
    const tok = this.tok
    switch (tok.t) {
      case 'num':
        this.i++
        return { k: 'num', v: tok.v }
      case 'str':
        this.i++
        return { k: 'str', v: tok.v }
      case 'date':
        this.i++
        return { k: 'date', iso: tok.iso }
      case 'field':
        this.i++
        return this.qualified(tok.v)
      case 'ident': {
        const word = tok.v.toLowerCase()
        if (KEYWORDS.has(word) && !LITERALS.has(word)) this.fail(`Unexpected keyword '${tok.v}'`)
        this.i++
        const literal = LITERALS.get(word)
        if (literal) return { ...literal }
        if (this.isOp('(')) return { k: 'call', name: tok.v, args: this.callArgs(word) }
        return this.qualified(tok.v)
      }
      case 'op':
        if (this.eatOp('(')) {
          const e = this.expr()
          this.expectOp(')')
          return e
        }
        return this.fail(`Unexpected '${tok.v}'`)
      case 'eof':
        return this.fail('Unexpected end of expression')
    }
  }

  /** Handles an optional `.Name` / `.[Name]` after a table name. */
  private qualified(name: string): Expr {
    if (!this.eatOp('.')) return { k: 'ref', name }
    const tok = this.tok
    if (tok.t === 'field' || (tok.t === 'ident' && !KEYWORDS.has(tok.v.toLowerCase()))) {
      this.i++
      return { k: 'ref', table: name, name: tok.v }
    }
    return this.fail('Expected a field name after .')
  }

  // ---- criteria cells ----

  criteria(): Expr {
    let l = this.criteriaAnd()
    while (this.eatKw('or')) l = { k: 'bin', op: 'Or', l, r: this.criteriaAnd() }
    return l
  }

  private criteriaAnd(): Expr {
    let l = this.clause()
    while (this.eatKw('and')) l = { k: 'bin', op: 'And', l, r: this.clause() }
    return l
  }

  /** One criteria clause: an operator form applied to the subject, or a value meaning `= value`. */
  private clause(): Expr {
    const applied = this.postfix(SUBJECT)
    if (applied !== null) return applied
    if (this.eatKw('not')) return { k: 'unary', op: 'Not', e: this.clause() }
    return { k: 'bin', op: '=', l: SUBJECT, r: this.compare() }
  }
}

/** Parses a calculated field or validation rule expression (or, with `aggregates`, a report/form control expression). */
export function parseExpression(text: string, options?: ParseOptions): Expr {
  const p = new Parser(text, options)
  return p.end(p.expr())
}

/** Parses a query-design criteria cell; clauses without a left side apply to `{k:'subject'}`. */
export function parseCriteria(text: string): Expr {
  const p = new Parser(text)
  return p.end(p.criteria())
}
