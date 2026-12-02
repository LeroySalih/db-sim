// Tasks 10-15: select queries, criteria, calculated fields, totals and parameters. Content is a draft for teacher review.
// Every query check runs the pupil's saved query and the reference SQL on fresh databases built from
// `referenceModel` with the visible AND the hidden data (src/checks/types.ts states the SQL contract).
import type { Check, QueryCheck } from '../checks/types'
import { taskHiddenData, taskVisibleData } from './library'
import { baseSnapshot } from './snapshot'
import type { TaskDef } from './types'

/** Query tasks start from the full library with its relationships in place. */
const START = baseSnapshot()

/** A result-equivalence check against the base library on both datasets; unordered unless `sortKeys` is given. */
function queryCheck(id: string, query: string, referenceSql: string, extra: Partial<QueryCheck> = {}): Check {
  return {
    id,
    kind: 'query',
    query,
    referenceSql,
    referenceModel: baseSnapshot().model,
    visible: taskVisibleData,
    hidden: taskHiddenData,
    orderMatters: extra.sortKeys !== undefined,
    columnOrderMatters: false,
    ...extra,
  }
}

const t10: TaskDef = {
  id: 't10',
  number: 10,
  title: 'Find the Sci-Fi books',
  skill: 'Select query with a single criterion',
  instructions: [
    'The librarian wants a list of all the Sci-Fi books. Create a query using **tblBooks** that shows only the **Title**, **Author** and **Price** of every book in the Sci-Fi genre.',
    'Save the query as **qrySciFiBooks**.',
  ],
  hints: [
    'Create a new query in Design view and add **tblBooks**. Add the fields you need to the grid.',
    'Genre is needed to choose the books, but it must not appear in the results. Put the genre in its Criteria row, in quotation marks ("Sci-Fi"), and untick its Show box.',
    'Add Title, Author, Price and Genre to the grid. Type "Sci-Fi" (with the quotation marks) in the Criteria row under Genre and untick Show for Genre. Save as qrySciFiBooks.',
  ],
  start: START,
  checks: [
    queryCheck('t10-query', 'qrySciFiBooks', "SELECT Title, Author, Price FROM tblBooks WHERE Genre = 'Sci-Fi' COLLATE NOCASE"),
    { id: 't10-structure', kind: 'queryStructure', query: 'qrySciFiBooks', showsFields: ['Title', 'Author', 'Price'] },
  ],
  reference:
    'Reference: Title, Author, Price from tblBooks where Genre = "Sci-Fi". Column order and row order are not checked. '
    + 'The hidden data has the genre typed as sci-fi and SCI-FI too; text criteria are case-insensitive, as in Access, so "Sci-Fi" finds all of them. '
    + 'In the visible data the Sci-Fi books are BookIDs 5-8, so a query picking those IDs gets the "only works for this data" message. '
    + 'Showing Genre as well fails ("shows 4 columns"). Adding tblLoans without a join reports the missing-join misconception.',
}

const t11: TaskDef = {
  id: 't11',
  number: 11,
  title: 'In-stock books over £10',
  skill: 'Query with AND criteria and a sort',
  instructions: [
    'Create a query using **tblBooks** to find the books with a price over £10 that are in stock. Show only the **Title**, **Genre** and **Price** fields.',
    'Sort the results into ascending order of **Title**. Save the query as **qryInStockOver10**.',
  ],
  hints: [
    'Both conditions must be true for a book to be listed. Criteria on the same row of the grid are joined with AND.',
    'Add InStock to the grid for its criterion but untick its Show box. "Over £10" means a book costing exactly £10 is not included.',
    'Type >10 in the Criteria row under Price and Yes in the same row under InStock. Choose Ascending in the Sort row under Title. Save as qryInStockOver10.',
  ],
  start: START,
  checks: [
    queryCheck('t11-query', 'qryInStockOver10', 'SELECT Title, Genre, Price FROM tblBooks WHERE Price > 10 AND InStock = -1 ORDER BY Title', {
      sortKeys: ['Title'],
    }),
    { id: 't11-structure', kind: 'queryStructure', query: 'qryInStockOver10', showsFields: ['Title', 'Genre', 'Price'], sortedBy: [{ field: 'Title', dir: 'asc' }] },
  ],
  reference:
    'Reference: Price > 10 AND InStock = Yes, ordered by Title (sortKeys Title; titles in the result are unique). Several books cost exactly £10.00, so >=10 fails with the boundary misconception. '
    + 'Hidden data adds 9.99/10.00/10.01 prices and a null Price (excluded either way). Criteria on separate rows report "criteria split across rows"; '
    + 'a descending sort fails the query check (sort misconception) and the structure check. Column order is not checked, so equivalent designs with fields in another order pass.',
}

const t12: TaskDef = {
  id: 't12',
  number: 12,
  title: 'Poetry or cheap books',
  skill: 'Query with OR criteria',
  instructions: [
    'The library is planning a display of poetry and cheap books. Create a query using **tblBooks** to find every book that is in the Poetry genre or that has a price less than £7.50.',
    'Show only the **Title**, **Genre** and **Price** fields. Save the query as **qryPoetryOrCheap**.',
  ],
  hints: [
    'A book should be listed if either condition is true. Criteria on different rows of the grid are joined with OR.',
    'Put the Genre criterion in the Criteria row and the Price criterion in the "or" row below it, so they are on different rows.',
    'Type Poetry in the Criteria row under Genre. Type <7.50 in the "or" row under Price (one row lower). Save as qryPoetryOrCheap.',
  ],
  start: START,
  checks: [
    queryCheck('t12-query', 'qryPoetryOrCheap', "SELECT Title, Genre, Price FROM tblBooks WHERE Genre = 'Poetry' COLLATE NOCASE OR Price < 7.5"),
    { id: 't12-structure', kind: 'queryStructure', query: 'qryPoetryOrCheap', showsFields: ['Title', 'Genre', 'Price'] },
  ],
  reference:
    'Reference: Genre = "Poetry" OR Price < 7.50, unordered. In the visible data one poetry book also costs under £7.50, so it must appear once. '
    + 'Both criteria on the same row (AND) report the "criteria should be OR" misconception. Books cost exactly £7.50 in the data, so <=7.50 fails with the boundary misconception (12 rows against 11). '
    + 'Hidden data includes a £0 book and a null price (not under £7.50).',
}

const t13: TaskDef = {
  id: 't13',
  number: 13,
  title: 'Titles beginning with S from the 2000s',
  skill: 'Wildcards and date ranges',
  instructions: [
    'Create a query using **tblBooks** to find the books whose title begins with the letter S and that were published from 01/01/2000 to 31/12/2009 inclusive.',
    'Show only the **Title**, **Author** and **Published** fields. Save the query as **qryTitlesStartingS**.',
  ],
  hints: [
    'Use the Like operator with the * wildcard to match the start of a title, and put the pattern in quotation marks, for example Like "B*". Use Between ... And ... for a range of dates.',
    'In Access, dates in criteria go between # signs. Between includes both end dates.',
    'Type Like "S*" in the Criteria row under Title and Between #01/01/2000# And #31/12/2009# in the same row under Published. Save as qryTitlesStartingS.',
  ],
  start: START,
  checks: [
    queryCheck(
      't13-query',
      'qryTitlesStartingS',
      "SELECT Title, Author, Published FROM tblBooks WHERE Title LIKE 'S%' AND Published BETWEEN '2000-01-01' AND '2009-12-31'",
    ),
    { id: 't13-structure', kind: 'queryStructure', query: 'qryTitlesStartingS', showsFields: ['Title', 'Author', 'Published'] },
  ],
  reference:
    'Reference: Title Like "S*" AND Published Between 01/01/2000 and 31/12/2009, unordered. Two visible S-titles were published on 01/01/2000, so > instead of >= (or Between) fails with the boundary misconception. '
    + 'Book dates have no time part. Like "S" (no wildcard) and ="S*" (wildcard without Like) each report their misconception. Equivalent forms pass: bare S*, lower-case s*, >= and <= with or without # signs, or < #01/01/2010#. '
    + 'Hidden data has null Published dates (excluded) and a title with leading spaces (does not start with S).',
}

const t14: TaskDef = {
  id: 't14',
  number: 14,
  title: 'Prices including VAT',
  skill: 'Calculated field',
  instructions: [
    'Create a query using **tblBooks** that shows the **Title** and **Price** of each book and a calculated field called **PriceWithVAT**, which is the Price multiplied by 1.2.',
    'Only show the books where PriceWithVAT is more than £18. Save the query as **qryPriceWithVAT**.',
  ],
  hints: [
    'A calculated field is typed in the Field row of an empty column as Name: calculation. Field names in a calculation go in [square brackets].',
    'The calculation is [Price]*1.2. Criteria can go under a calculated field just like under a normal field.',
    'In an empty column type PriceWithVAT: [Price]*1.2 in the Field row and >18 in its Criteria row. Save as qryPriceWithVAT.',
  ],
  start: START,
  checks: [
    queryCheck('t14-query', 'qryPriceWithVAT', 'SELECT Title, Price, Price * 1.2 AS PriceWithVAT FROM tblBooks WHERE Price * 1.2 > 18'),
    { id: 't14-structure', kind: 'queryStructure', query: 'qryPriceWithVAT', showsFields: ['Title', 'Price'], calcAlias: 'PriceWithVAT' },
  ],
  reference:
    'Reference: Title, Price and Price*1.2 AS PriceWithVAT where Price*1.2 > 18, unordered; values compare with a small tolerance, so [Price]+[Price]*0.2 or [Price]*120/100 pass, as does >15 under Price. '
    + 'The £18 boundary is not tested: no book costs exactly £15, and 15*1.2 is not exactly 18 in floating point anyway, so a >= pupil is not caught. The calculated field must be named PriceWithVAT (structure check); a wrong name still passes the result check because columns are matched by their values. '
    + '>"18" (number in quotes) under the calculation returns no rows in the simulator and reports the quoted-number misconception. Real Access behaviour for a quoted number against a calculated field is on the teacher test list. Hidden data has a null Price (no VAT price, excluded).',
}

const t15: TaskDef = {
  id: 't15',
  number: 15,
  title: 'Count by genre and search by genre',
  skill: 'Totals query and parameter query',
  instructions: [
    'Create a totals query using **tblBooks** that shows each **Genre** and the number of books in that genre, by counting the **BookID** field. Save it as **qryBooksPerGenre**.',
    'Create a second query using **tblBooks** that shows the **Title**, **Author** and **Price** of the books in a genre that the user types in when the query runs. The prompt must be exactly [Enter genre]. Save it as **qryGenreSearch**.',
  ],
  hints: [
    'For the first query, click Totals so that a Total row appears in the grid. For the second, a prompt in [square brackets] in the Criteria row makes the query ask for a value.',
    'In the totals query, Genre is grouped and a second field is counted. In the parameter query, Genre is only used for its criterion, so untick its Show box.',
    'Query 1: add Genre (Total: Group By) and BookID (Total: Count). Query 2: add Title, Author, Price and Genre, type [Enter genre] in the Criteria row under Genre and untick Show. Save them as qryBooksPerGenre and qryGenreSearch.',
  ],
  start: START,
  checks: [
    queryCheck('t15-totals', 'qryBooksPerGenre', 'SELECT Genre, COUNT(BookID) AS CountOfBookID FROM tblBooks GROUP BY Genre'),
    { id: 't15-totals-structure', kind: 'queryStructure', query: 'qryBooksPerGenre', showsFields: ['Genre'] },
    queryCheck('t15-search', 'qryGenreSearch', 'SELECT Title, Author, Price FROM tblBooks WHERE Genre = ? COLLATE NOCASE', {
      parameterRuns: [
        { pupil: { 'Enter genre': 'Poetry' }, reference: ['Poetry'] },
        { pupil: { 'Enter genre': 'sci-fi' }, reference: ['sci-fi'] },
      ],
    }),
    { id: 't15-param', kind: 'queryStructure', query: 'qryGenreSearch', showsFields: ['Title', 'Author', 'Price'], hasParameter: true },
  ],
  reference:
    'Totals reference: Genre with COUNT(BookID) grouped by Genre, unordered. The instruction says to count BookID because counting Author or Price gives different answers on the hidden data (nulls) and would get a misleading "only works for this data" message; counting Title gives the same answer (no null titles) and passes. '
    + ' Grouping is case-insensitive, so the hidden sci-fi/SCI-FI/Sci-Fi books form one group, as in Access. '
    + 'Parameter reference: Genre = [Enter genre], run twice (Poetry, then sci-fi in lower case). A prompt worded differently is reported as "expects a different prompt" (unsure, not fail); '
    + 'typing a genre instead of a prompt fails the result check on the second run and the parameter structure check.',
}

export const batchC: TaskDef[] = [t10, t11, t12, t13, t14, t15]
