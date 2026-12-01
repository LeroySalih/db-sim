// Access input masks: 0 9 # L ? A a & C placeholders, > < case conversion,
// \ for a literal and other characters as literals. An optional second
// section `0` stores literals; otherwise (the default) they are not stored.

type Token =
  | { k: 'slot'; test: (c: string) => boolean; required: boolean; caseMode: '' | '>' | '<' }
  | { k: 'literal'; ch: string }

const LETTER = (c: string) => /^\p{L}$/u.test(c)
const DIGIT = (c: string) => /^[0-9]$/.test(c)
const ANY = () => true

const SLOTS: Record<string, [(c: string) => boolean, boolean]> = {
  '0': [DIGIT, true],
  '9': [(c) => DIGIT(c) || c === ' ', false],
  '#': [(c) => DIGIT(c) || c === ' ' || c === '+' || c === '-', false],
  L: [LETTER, true],
  '?': [LETTER, false],
  A: [(c) => LETTER(c) || DIGIT(c), true],
  a: [(c) => LETTER(c) || DIGIT(c), false],
  '&': [ANY, true],
  C: [ANY, false],
}

/** Splits a mask into its sections at `;` not escaped by `\` or inside quotes. */
function sections(mask: string): string[] {
  const out = ['']
  let quoted = false
  for (let i = 0; i < mask.length; i++) {
    const c = mask[i]
    if (c === '\\' && i + 1 < mask.length) {
      out[out.length - 1] += c + mask[++i]
      continue
    }
    if (c === '"') quoted = !quoted
    if (c === ';' && !quoted) out.push('')
    else out[out.length - 1] += c
  }
  return out
}

function tokenize(mask: string): Token[] {
  const tokens: Token[] = []
  let caseMode: '' | '>' | '<' = ''
  for (let i = 0; i < mask.length; i++) {
    const c = mask[i]
    if (c === '>' || c === '<') caseMode = c
    else if (c === '!') continue // fill direction: display only
    else if (c === '\\' && i + 1 < mask.length) tokens.push({ k: 'literal', ch: mask[++i] })
    else if (c === '"') {
      const end = mask.indexOf('"', i + 1)
      const text = end < 0 ? mask.slice(i + 1) : mask.slice(i + 1, end)
      for (const ch of text) tokens.push({ k: 'literal', ch })
      i = end < 0 ? mask.length : end
    } else if (c in SLOTS) tokens.push({ k: 'slot', test: SLOTS[c][0], required: SLOTS[c][1], caseMode })
    else tokens.push({ k: 'literal', ch: c })
  }
  return tokens
}

/** Matches typed input against an Access input mask; literals may be typed or left out. */
export function matchInputMask(mask: string, input: string): { ok: true; stored: string } | { ok: false } {
  const [pattern, storeSection] = sections(mask)
  const storeLiterals = storeSection?.trim() === '0'
  let i = 0
  let stored = ''
  for (const t of tokenize(pattern)) {
    if (t.k === 'literal') {
      if (input[i] === t.ch) i++
      if (storeLiterals) stored += t.ch
      continue
    }
    if (i >= input.length) {
      if (t.required) return { ok: false }
      continue
    }
    const c = input[i]
    if (!t.test(c)) return { ok: false } // optional slots may only be left out at the end
    stored += t.caseMode === '>' ? c.toUpperCase() : t.caseMode === '<' ? c.toLowerCase() : c
    i++
  }
  if (i < input.length) return { ok: false }
  return { ok: true, stored }
}
