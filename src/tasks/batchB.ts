// Tasks 6-9: lookups, creating a table, valid data entry and relationships. Content is a draft for teacher review.
import { baseSnapshot, withFieldChanged, withoutRelationships } from './snapshot'
import type { TaskDef } from './types'

const GENRES = ['Fantasy', 'Sci-Fi', 'Mystery', 'Biography', 'History', 'Cooking', 'Science', 'Poetry', 'Adventure', 'Romance']
const START_MEMBERS = baseSnapshot().data.tblMembers.length

const t6: TaskDef = {
  id: 't06',
  number: 6,
  title: 'Choose a genre from a list',
  skill: 'Lookup list (combo box)',
  instructions: [
    'Genres are typed into **tblBooks** by hand, so spellings often differ. Change the **Genre** field so that the user picks a value from a list instead.',
    'Make Genre a combo box whose list holds these 10 genres, in this order: Fantasy, Sci-Fi, Mystery, Biography, History, Cooking, Science, Poetry, Adventure, Romance',
  ],
  hints: [
    'Open **tblBooks** in Design view and select **Genre**. Look at the Lookup properties in the lower half of the window.',
    'Change the control to a Combo Box and set its Row Source Type to a list of values. The values go in the Row Source property, separated by semicolons.',
    'Set Display Control to Combo Box, Row Source Type to Value List, and Row Source to Fantasy;Sci-Fi;Mystery;Biography;History;Cooking;Science;Poetry;Adventure;Romance. Save the table.',
  ],
  start: baseSnapshot(),
  checks: [
    { id: 't06-genre', kind: 'field', table: 'tblBooks', field: 'Genre', expect: { lookupValues: GENRES },
      failMessage: 'The Genre field should be a combo box listing exactly these 10 genres in this order: ' + GENRES.join(', ') + '.' },
  ],
  reference:
    'The `field` check compares lookupValues exactly and in order (it is NOT order-insensitive), so the task states the order to use; spelling and capitals of each value must match. '
    + 'The 10 genres are the visible-data genres. Hidden data has case variants of Sci-Fi, which do not matter here as the list is only a property of the field.',
}

const t7: TaskDef = {
  id: 't07',
  number: 7,
  title: 'Create the authors table',
  skill: 'Create a table from a specification',
  instructions: [
    'The library wants to keep details of authors. Create a new table called **tblAuthors** using the specification below.',
    'AuthorID: AutoNumber, primary key. Name: Short Text, field size 50. Country: Short Text, field size 30. Born: Date/Time.',
    'Save the table. You do not need to enter any records.',
  ],
  hints: [
    'Create a new table in Design view. Each field needs a name and a data type.',
    'Type the four field names in order and choose each data type. Short Text fields have a Field Size property in the lower half of the window. Then select the AuthorID row and set it as the primary key.',
    'Rows: AuthorID (AutoNumber), Name (Short Text, size 50), Country (Short Text, size 30), Born (Date/Time). Select AuthorID and click Primary Key, then save as tblAuthors.',
  ],
  start: baseSnapshot(),
  checks: [
    { id: 't07-table', kind: 'tableExists', table: 'tblAuthors' },
    { id: 't07-authorid', kind: 'field', table: 'tblAuthors', field: 'AuthorID', expect: { type: 'AutoNumber' } },
    { id: 't07-name', kind: 'field', table: 'tblAuthors', field: 'Name', expect: { type: 'ShortText', fieldSize: 50 } },
    { id: 't07-country', kind: 'field', table: 'tblAuthors', field: 'Country', expect: { type: 'ShortText', fieldSize: 30 } },
    { id: 't07-born', kind: 'field', table: 'tblAuthors', field: 'Born', expect: { type: 'DateTime' } },
    { id: 't07-pk', kind: 'primaryKey', table: 'tblAuthors', fields: ['AuthorID'] },
  ],
  reference:
    'The start snapshot is the base library with no tblAuthors. Table and field names match ignoring case; field order is not checked. '
    + 'Born only checks the Date/Time type (no format). When the table is missing, each field check also fails with "no table called" (the first failure is the one to read).',
}

const t8: TaskDef = {
  id: 't08',
  number: 8,
  title: 'Enter valid members',
  skill: 'Validation: entering valid data',
  instructions: [
    'Open **tblMembers** and add two new members. The **Year** field has a validation rule, so only valid year groups are accepted.',
    'Zainab Malik, Year 7, email zainab.malik@stmarks.example. Oliver Grant, Year 13, email oliver.grant@stmarks.example.',
    'You do not need to type the **MemberID**. When both records are entered, all the data in the table must be valid.',
  ],
  hints: [
    'Add each member on the blank row at the bottom of the datasheet. If a value is rejected, read the message.',
    'The message tells you which years are allowed. Both new members are in years that are allowed, so check you typed the year number, not something else.',
    'Enter FirstName, Surname, Year and Email for each member. Zainab is Year 7 and Oliver is Year 13. Press Tab to move between fields.',
  ],
  start: withFieldChanged(baseSnapshot(), 'tblMembers', 'Year', {
    validationRule: 'Between 7 And 13',
    validationText: 'Year must be between 7 and 13',
  }),
  checks: [
    { id: 't08-zainab', kind: 'record', table: 'tblMembers', match: { FirstName: 'Zainab', Surname: 'Malik', Year: 7, Email: 'zainab.malik@stmarks.example' },
      failMessage: 'Zainab Malik is not in tblMembers as expected. Check her name, year and email.' },
    { id: 't08-oliver', kind: 'record', table: 'tblMembers', match: { FirstName: 'Oliver', Surname: 'Grant', Year: 13, Email: 'oliver.grant@stmarks.example' },
      failMessage: 'Oliver Grant is not in tblMembers as expected. Check his name, year and email.' },
    { id: 't08-count', kind: 'recordCount', table: 'tblMembers', count: START_MEMBERS + 2,
      failMessage: `tblMembers should have ${START_MEMBERS + 2} records: the original ${START_MEMBERS} and the two new members. Check you have not added or deleted any others.` },
    { id: 't08-valid', kind: 'noInvalidData', table: 'tblMembers' },
  ],
  reference:
    `Start adds the rule "Between 7 And 13" (text "Year must be between 7 and 13") to tblMembers.Year; every existing member already satisfies it. Both new records sit on the boundaries (7 and 13). Start has ${START_MEMBERS} members, so ${START_MEMBERS + 2} after. `
    + 'The datasheet normally rejects an out-of-range year, so t08-valid is a safety net that also confirms the whole table still obeys its rules.',
}

const t9: TaskDef = {
  id: 't09',
  number: 9,
  title: 'Link the tables',
  skill: 'Relationships and referential integrity',
  instructions: [
    'The library database has no relationships. In the Relationships window, link **tblBooks** to **tblLoans** using BookID, and link **tblMembers** to **tblLoans** using MemberID.',
    'Both relationships must enforce referential integrity, with the "one" side on tblBooks and tblMembers.',
  ],
  hints: [
    'Open the Relationships window and make sure all three tables are shown.',
    'Drag the primary key field from the "one" table onto the matching field in tblLoans. In the dialog that opens, tick the box for referential integrity.',
    'Drag BookID from tblBooks onto BookID in tblLoans and tick Enforce Referential Integrity. Repeat with MemberID from tblMembers onto MemberID in tblLoans.',
  ],
  start: withoutRelationships(baseSnapshot()),
  checks: [
    { id: 't09-books', kind: 'relationship', oneTable: 'tblBooks', oneField: 'BookID', manyTable: 'tblLoans', manyField: 'BookID', enforceIntegrity: true,
      failMessage: 'The relationship between tblBooks and tblLoans (BookID) is missing, the wrong way round, or does not enforce referential integrity.' },
    { id: 't09-members', kind: 'relationship', oneTable: 'tblMembers', oneField: 'MemberID', manyTable: 'tblLoans', manyField: 'MemberID', enforceIntegrity: true,
      failMessage: 'The relationship between tblMembers and tblLoans (MemberID) is missing, the wrong way round, or does not enforce referential integrity.' },
  ],
  reference:
    'Start has all three tables and their data but no relationships. Each check passes only with the correct one/many direction and Enforce Referential Integrity ticked; cascade options are not checked. '
    + 'The two checks are separate so feedback names which relationship is missing.',
}

export const batchB: TaskDef[] = [t6, t7, t8, t9]
