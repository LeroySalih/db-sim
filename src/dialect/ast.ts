// AST shared by the Access expression/criteria parser and the SQL emitters.

export type BinOp = '+' | '-' | '*' | '/' | '&' | '=' | '<>' | '<' | '>' | '<=' | '>=' | 'And' | 'Or'

export type Expr =
  | { k: 'num'; v: number }
  | { k: 'str'; v: string }
  | { k: 'date'; iso: string }
  | { k: 'bool'; v: boolean }
  | { k: 'null' }
  | { k: 'ref'; table?: string; name: string } // [Field] or [Table].[Field] or bare identifier
  | { k: 'subject' } // the implicit field in a criteria cell
  | { k: 'unary'; op: '-' | 'Not'; e: Expr }
  | { k: 'bin'; op: BinOp; l: Expr; r: Expr }
  | { k: 'like'; e: Expr; pattern: Expr; not: boolean }
  | { k: 'between'; e: Expr; lo: Expr; hi: Expr; not: boolean }
  | { k: 'in'; e: Expr; list: Expr[]; not: boolean }
  | { k: 'isnull'; e: Expr; not: boolean }
  | { k: 'call'; name: string; args: Expr[] }
  | { k: 'star' } // the * in Count(*); parsed only when aggregates are allowed

export class ParseError extends Error {
  pos: number
  constructor(message: string, pos: number) {
    super(message)
    this.name = 'ParseError'
    this.pos = pos
  }
}
