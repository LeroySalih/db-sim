// Three of the built-in tasks rewritten as lesson JSON (Plan 5 Task 2), to prove the lesson format can
// express them: t02 (primary key), t04 (validation rule and text) and t10 (select query). The model
// answers are made by the existing task fixtures (tests/tasks/fixtures) from the lesson's start state.
import type { Lesson } from '../../../src/content/types'

type LessonJson = Omit<Lesson, 'exercise'> & { exercise: { start: Lesson['exercise']['start']; successCriteria: unknown[]; example?: unknown } }

const base = (id: string, title: string, order: number) => ({
  id, unitId: 'guided-again', title, order, status: 'draft' as const, revision: 0,
  bodyHtml: `<p>${title}</p>`,
})

/** t02: tblLoans has no primary key (the other keys and the relationships are kept); the pupil sets LoanID. */
export const pkLesson = (): LessonJson => ({
  ...base('set-the-primary-key', 'Set the primary key', 1),
  hints: [
    'A primary key is a field that is different for every record. Open tblLoans in Design view.',
    'Select the LoanID row, then use the Primary Key button.',
  ],
  exercise: {
    start: { scenario: 'library', relationships: true, withoutKeys: ['tblLoans'] },
    successCriteria: [
      { id: 'loan-key', text: 'tblLoans has LoanID as its primary key.', checks: [
        { id: 't02-pk', kind: 'primaryKey', table: 'tblLoans', fields: ['LoanID'] },
      ] },
      { id: 'explain', text: 'I can explain why LoanID is a good key.', selfCheck: true },
    ],
  },
})

/** t04: a validation rule and validation text on tblBooks.Price. */
export const ruleLesson = (): LessonJson => ({
  ...base('validate-book-prices', 'Validate book prices', 2),
  hints: ['Open tblBooks in Design view and select Price.', 'Type Between 0 And 50 in Validation Rule.'],
  exercise: {
    start: { scenario: 'library', relationships: true },
    successCriteria: [
      { id: 'rule', text: 'Only prices from £0 to £50 can be entered.', checks: [
        { id: 't04-rule', kind: 'validationRule', table: 'tblBooks', field: 'Price',
          shouldPass: ['0', '0.01', '10', '49.99', '50'], shouldFail: ['-1', '-0.01', '50.01', '100'] },
      ] },
      { id: 'text', text: 'The validation text says what is allowed.', checks: [
        { id: 't04-text', kind: 'field', table: 'tblBooks', field: 'Price', expect: { validationText: 'Price must be between £0 and £50' },
          failMessage: 'The Validation Text for Price should be exactly: Price must be between £0 and £50' },
      ] },
    ],
  },
})

/** t10: a select query with a single criterion. */
export const queryLesson = (): LessonJson => ({
  ...base('find-the-sci-fi-books', 'Find the Sci-Fi books', 3),
  hints: ['Put "Sci-Fi" in the Criteria row under Genre and untick its Show box.'],
  exercise: {
    start: { scenario: 'library', relationships: true },
    successCriteria: [
      { id: 'right-books', text: 'qrySciFiBooks lists every Sci-Fi book.', checks: [
        { id: 't10-query', kind: 'query', query: 'qrySciFiBooks',
          referenceSql: "SELECT Title, Author, Price FROM tblBooks WHERE Genre = 'Sci-Fi' COLLATE NOCASE",
          orderMatters: false, columnOrderMatters: false },
      ] },
      { id: 'right-fields', text: 'It shows only Title, Author and Price.', checks: [
        { id: 't10-structure', kind: 'queryStructure', query: 'qrySciFiBooks', showsFields: ['Title', 'Author', 'Price'] },
      ] },
    ],
  },
})
