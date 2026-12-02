// Known-correct, equivalent and known-wrong saved queries (QueryDef grids) for the query tasks t10-t15.
// Each fixture lists the queries the pupil has saved; the test adds them to the task's start workspace.
import type { GridColumn, QueryDef } from '../../../src/model/types'

export interface WrongQuery {
  name: string
  queries: QueryDef[]
  checkId: string
  /** A misconception id the failing check must report. */
  misconception?: string
  /** A fragment of the failing check's message. */
  fragment?: string
}
export interface QueryFixture {
  correct: QueryDef[]
  equivalent?: { name: string; queries: QueryDef[] }[]
  wrong: WrongQuery[]
}

type ColOpts = Partial<Omit<GridColumn, 'field'>>
/** A tblBooks grid column; shown by default with no criteria. */
const b = (field: string, o: ColOpts = {}): GridColumn => ({ field, table: 'tblBooks', show: true, criteria: [], ...o })
const hidden = (field: string, criteria: string[], o: ColOpts = {}): GridColumn => b(field, { show: false, criteria, ...o })

const q = (name: string, columns: GridColumn[], o: Partial<QueryDef> = {}): QueryDef => ({
  name, sources: ['tblBooks'], joins: [], columns, totals: false, ...o,
})

// ---- t10: single criterion ----
const T10 = 'qrySciFiBooks'
const t10 = (genre: GridColumn, extra: Partial<QueryDef> = {}) => q(T10, [b('Title'), b('Author'), b('Price'), genre], extra)

// ---- t11: AND + sort ----
const T11 = 'qryInStockOver10'
const t11 = (price: string[], inStock: string[], sort: GridColumn['sort'] | null = 'asc') =>
  q(T11, [b('Title', sort ? { sort } : {}), b('Genre'), b('Price', { criteria: price }), hidden('InStock', inStock)])

// ---- t12: OR ----
const T12 = 'qryPoetryOrCheap'
const t12 = (genre: string[], price: string[]) => q(T12, [b('Title'), b('Genre', { criteria: genre }), b('Price', { criteria: price })])

// ---- t13: wildcard + date range ----
const T13 = 'qryTitlesStartingS'
const t13 = (title: string[], published: string[]) => q(T13, [b('Title', { criteria: title }), b('Author'), b('Published', { criteria: published })])

// ---- t14: calculated field ----
const T14 = 'qryPriceWithVAT'
const t14 = (calc: string, criteria: string[], priceCriteria: string[] = []) =>
  q(T14, [b('Title'), b('Price', { criteria: priceCriteria }), { field: calc, show: true, criteria }])

// ---- t15: totals + parameter ----
const T15A = 'qryBooksPerGenre'
const T15B = 'qryGenreSearch'
const totals = (cols: GridColumn[]) => q(T15A, cols, { totals: true })
const goodTotals = totals([b('Genre', { total: 'GroupBy' }), b('BookID', { total: 'Count' })])
const search = (genre: string[], field = 'Genre') => q(T15B, [b('Title'), b('Author'), b('Price'), hidden(field, genre)])
const goodSearch = search(['[Enter genre]'])

export const fixtures: Record<string, QueryFixture> = {
  t10: {
    correct: [t10(hidden('Genre', ['Sci-Fi']))],
    equivalent: [
      { name: 'quoted, lower-case genre with = and Genre placed first', queries: [q(T10, [hidden('Genre', ['="sci-fi"']), b('Price'), b('Title'), b('Author')])] },
    ],
    wrong: [
      { name: 'hard-coded BookIDs of the visible Sci-Fi books', queries: [t10(hidden('BookID', ['Between 5 And 8']))], checkId: 't10-query', misconception: 'works-only-on-visible-data' },
      { name: 'tblLoans added with no join line', queries: [t10(hidden('Genre', ['Sci-Fi']), { sources: ['tblBooks', 'tblLoans'] })], checkId: 't10-query', misconception: 'missing-join' },
      { name: 'Genre shown as an extra column', queries: [t10(b('Genre', { criteria: ['Sci-Fi'] }))], checkId: 't10-query', misconception: 'show-wrong', fragment: 'shows 4 columns' },
      { name: 'genre misspelt', queries: [t10(hidden('Genre', ['SciFi']))], checkId: 't10-query', fragment: 'returned 0 rows' },
      { name: 'saved under another name', queries: [{ ...t10(hidden('Genre', ['Sci-Fi'])), name: 'Query1' }], checkId: 't10-query', fragment: "no saved query called 'qrySciFiBooks'" },
    ],
  },
  t11: {
    correct: [t11(['>10'], ['Yes'])],
    equivalent: [
      {
        name: 'criteria written differently (True, Not <=10) and columns in another order',
        queries: [q(T11, [hidden('InStock', ['True']), b('Price', { criteria: ['Not <=10'] }), b('Genre'), b('Title', { sort: 'asc' })])],
      },
    ],
    wrong: [
      { name: 'AND criteria on separate rows', queries: [t11(['>10'], ['', 'Yes'])], checkId: 't11-query', misconception: 'criteria-split-across-rows' },
      { name: '>= instead of >', queries: [t11(['>=10'], ['Yes'])], checkId: 't11-query', misconception: 'boundary' },
      { name: 'sorted Z to A', queries: [t11(['>10'], ['Yes'], 'desc')], checkId: 't11-query', misconception: 'sort-wrong' },
      { name: 'sorted Z to A (structure)', queries: [t11(['>10'], ['Yes'], 'desc')], checkId: 't11-structure', fragment: 'Title (Ascending)' },
      { name: 'no sort', queries: [t11(['>10'], ['Yes'], null)], checkId: 't11-query', misconception: 'sort-wrong' },
      { name: 'no sort (structure)', queries: [t11(['>10'], ['Yes'], null)], checkId: 't11-structure', fragment: 'sorted by Title' },
    ],
  },
  t12: {
    correct: [t12(['Poetry'], ['', '<7.50'])],
    equivalent: [
      { name: 'lower-case genre, Price row first', queries: [t12(['', '"poetry"'], ['<7.50'])] },
      { name: 'price written <7.5', queries: [t12(['Poetry'], ['', '<7.5'])] },
    ],
    wrong: [
      { name: 'OR criteria on the same row', queries: [t12(['Poetry'], ['<7.50'])], checkId: 't12-query', misconception: 'criteria-should-be-or' },
      { name: '<= instead of < (boundary at £7.50)', queries: [t12(['Poetry'], ['', '<=7.50'])], checkId: 't12-query', misconception: 'boundary', fragment: '12' },
      { name: 'only the Poetry criterion', queries: [t12(['Poetry'], [])], checkId: 't12-query', fragment: 'Check your criteria' },
      { name: 'Price hidden', queries: [q(T12, [b('Title'), b('Genre', { criteria: ['Poetry'] }), hidden('Price', ['', '<7.50'])])], checkId: 't12-structure', fragment: "doesn't show the Price field" },
    ],
  },
  t13: {
    correct: [t13(['Like "S*"'], ['Between #01/01/2000# And #31/12/2009#'])],
    equivalent: [
      { name: 'bare S* and >=/<= dates typed without #', queries: [t13(['S*'], ['>=01/01/2000 And <=31/12/2009'])] },
      { name: 'lower-case pattern, Published first', queries: [q(T13, [b('Published', { criteria: ['>=#01/01/2000# And <#01/01/2010#'] }), b('Title', { criteria: ['Like "s*"'] }), b('Author')])] },
    ],
    wrong: [
      { name: 'Like with no wildcard', queries: [t13(['Like "S"'], ['Between #01/01/2000# And #31/12/2009#'])], checkId: 't13-query', misconception: 'like-without-wildcard' },
      { name: '= with a wildcard', queries: [t13(['="S*"'], ['Between #01/01/2000# And #31/12/2009#'])], checkId: 't13-query', misconception: 'wildcard-without-like' },
      { name: '> and < leave out the boundary dates', queries: [t13(['Like "S*"'], ['>#01/01/2000# And <#31/12/2009#'])], checkId: 't13-query', misconception: 'boundary' },
      { name: 'Like "*S*" (contains S)', queries: [t13(['Like "*S*"'], ['Between #01/01/2000# And #31/12/2009#'])], checkId: 't13-query', fragment: 'Check your criteria' },
    ],
  },
  t14: {
    correct: [t14('PriceWithVAT: [Price]*1.2', ['>18'])],
    equivalent: [
      { name: 'calculation written as Price + 20%', queries: [t14('PriceWithVAT: [Price]+[Price]*0.2', ['>18'])] },
      { name: 'criterion on Price instead of the calculation', queries: [t14('PriceWithVAT: [Price]*120/100', [], ['>15'])] },
    ],
    wrong: [
      { name: 'number in quotes', queries: [t14('PriceWithVAT: [Price]*1.2', ['>"18"'])], checkId: 't14-query', misconception: 'quoted-number' },
      { name: 'alias misnamed', queries: [t14('VATPrice: [Price]*1.2', ['>18'])], checkId: 't14-structure', fragment: 'no calculated field called PriceWithVAT' },
      { name: 'adds 1.2 instead of multiplying', queries: [t14('PriceWithVAT: [Price]+1.2', ['>18'])], checkId: 't14-query', fragment: 'Check your criteria' },
      { name: 'criterion left out', queries: [t14('PriceWithVAT: [Price]*1.2', [])], checkId: 't14-query', fragment: 'Check your criteria' },
    ],
  },
  t15: {
    correct: [goodTotals, goodSearch],
    equivalent: [
      {
        name: 'counts Title, prompt typed with = and other case',
        queries: [totals([b('Title', { total: 'Count' }), b('Genre', { total: 'GroupBy' })]), search(['=[enter GENRE]'])],
      },
      { name: 'counts BookID, grouped column sorted', queries: [totals([b('Genre', { total: 'GroupBy', sort: 'asc' }), b('BookID', { total: 'Count' })]), goodSearch] },
    ],
    wrong: [
      { name: 'totals: Sum of Price instead of a count', queries: [totals([b('Genre', { total: 'GroupBy' }), b('Price', { total: 'Sum' })]), goodSearch], checkId: 't15-totals', fragment: "columns don't match" },
      { name: 'totals: grouped by Title as well', queries: [totals([b('Genre', { total: 'GroupBy' }), b('Title', { total: 'GroupBy', show: false }), b('BookID', { total: 'Count' })]), goodSearch], checkId: 't15-totals', fragment: 'Check your criteria' },
      { name: 'parameter: genre typed in instead of a prompt', queries: [goodTotals, search(['Poetry'])], checkId: 't15-search', fragment: 'Check your criteria' },
      { name: 'parameter: no prompt (structure)', queries: [goodTotals, search(['Poetry'])], checkId: 't15-param', fragment: "doesn't ask for a value" },
      { name: 'parameter: prompt on the Author field', queries: [goodTotals, search(['[Enter genre]'], 'Author')], checkId: 't15-search', fragment: 'Check your criteria' },
    ],
  },
}
