// Tasks 1-5: data entry and table design. Content is a draft for teacher review.
import { baseSnapshot, withoutField, withoutPrimaryKeys, type Snapshot } from './snapshot'
import type { TaskDef } from './types'

const START_MEMBERS = baseSnapshot().data.tblMembers.length

const t1: TaskDef = {
  id: 't01',
  number: 1,
  title: 'Enter new members',
  skill: 'Entering records',
  instructions: [
    'Two new pupils have joined the library. Open the **tblMembers** table in Datasheet view and add these two records.',
    'Priya Nair, Year 9, email priya.nair@stmarks.example. Daniel Reid, Year 11, email daniel.reid@stmarks.example.',
    'You do not need to type the **MemberID**; it is filled in for you.',
  ],
  hints: [
    'Look for the blank row at the bottom of the datasheet. That is where a new record is typed.',
    'Click in the **FirstName** cell of the blank row, type the first name, then press Tab to move to the next field. Leave **MemberID** alone.',
    'Enter FirstName, Surname, Year and Email for Priya, then do the same on the next blank row for Daniel. Check that each email is typed in full.',
  ],
  start: baseSnapshot(),
  checks: [
    { id: 't01-priya', kind: 'record', table: 'tblMembers', match: { FirstName: 'Priya', Surname: 'Nair', Year: 9, Email: 'priya.nair@stmarks.example' },
      failMessage: 'Priya Nair is not in tblMembers as expected. Check her name, year and email.' },
    { id: 't01-daniel', kind: 'record', table: 'tblMembers', match: { FirstName: 'Daniel', Surname: 'Reid', Year: 11, Email: 'daniel.reid@stmarks.example' },
      failMessage: 'Daniel Reid is not in tblMembers as expected. Check his name, year and email.' },
    { id: 't01-count', kind: 'recordCount', table: 'tblMembers', count: START_MEMBERS + 2,
      failMessage: `tblMembers should have ${START_MEMBERS + 2} records: the original ${START_MEMBERS} and the two new members. Check you have not added or deleted any others.` },
  ],
  reference:
    `Adds two records to tblMembers (start ${START_MEMBERS} members, so ${START_MEMBERS + 2} after). Text matching ignores case and surrounding spaces. `
    + 'The spec\'s "sort by title" task was replaced by this one because a datasheet sort is a view setting the simulator cannot check.',
}

const t2: TaskDef = {
  id: 't02',
  number: 2,
  title: 'Set the primary key',
  skill: 'Primary key',
  instructions: [
    'The **tblLoans** table does not have a primary key. Each loan has its own number in the **LoanID** field.',
    'Set the primary key for **tblLoans** so that each loan can be identified by one unique value.',
  ],
  hints: [
    'A primary key is a field that is different for every record. Open **tblLoans** in Design view.',
    'Which field holds a different number for every loan? Select that field\'s row.',
    'Select the **LoanID** row in Design view, then use the Primary Key button on the toolbar. A key symbol should appear next to the field.',
  ],
  start: withoutPrimaryKeys(baseSnapshot(), ['tblLoans']),
  checks: [
    { id: 't02-pk', kind: 'primaryKey', table: 'tblLoans', fields: ['LoanID'] },
  ],
  reference: 'Only tblLoans loses its key; the relationships from tblBooks and tblMembers are unaffected. Compound keys are rejected because LoanID alone is unique.',
}

const t3: TaskDef = {
  id: 't03',
  number: 3,
  title: 'Add an Email field',
  skill: 'Adding a field',
  instructions: [
    'Members\' email addresses are not stored yet. Add a new field called **Email** to the **tblMembers** table.',
    'The field must store text of up to 50 characters. It must not be a required field.',
  ],
  hints: [
    'Open **tblMembers** in Design view and look for the first empty row under the existing fields.',
    'Type the field name, then choose the data type that stores a short piece of text. The field size is a property shown in the lower half of the window.',
    'Name the field **Email**, set the data type to Short Text, set **Field Size** to 50 and leave **Required** as No. Save the table.',
  ],
  start: withoutField(baseSnapshot(), 'tblMembers', 'Email'),
  checks: [
    { id: 't03-field', kind: 'field', table: 'tblMembers', field: 'Email', expect: { type: 'ShortText', fieldSize: 50, required: false } },
  ],
  reference: 'Email is removed from tblMembers and its values dropped. Field name matching ignores case, field position is not checked. The check covers type, size 50 and Required = No.',
}

const t4: TaskDef = {
  id: 't04',
  number: 4,
  title: 'Validate book prices',
  skill: 'Validation rule and text',
  instructions: [
    'Add a validation rule to the **Price** field in **tblBooks** so that only prices from £0 to £50 inclusive can be entered.',
    'Add this validation text, exactly as shown, with no full stop: Price must be between £0 and £50. It is the message a user who enters an invalid price will see.',
  ],
  hints: [
    'Open **tblBooks** in Design view and select the **Price** field. The Validation Rule and Validation Text properties are in the lower half of the window.',
    'The rule has to allow 0 and 50 themselves, and reject anything below 0 or above 50. You can use the word Between, or join two comparisons with And.',
    'Type Between 0 And 50 (or >=0 And <=50) in **Validation Rule**. Type the message exactly as shown in **Validation Text**, then save the table.',
  ],
  start: baseSnapshot(),
  checks: [
    { id: 't04-rule', kind: 'validationRule', table: 'tblBooks', field: 'Price',
      shouldPass: ['0', '0.01', '10', '49.99', '50'], shouldFail: ['-1', '-0.01', '50.01', '100'] },
    { id: 't04-text', kind: 'field', table: 'tblBooks', field: 'Price', expect: { validationText: 'Price must be between £0 and £50' },
      failMessage: 'The Validation Text for Price should be exactly: Price must be between £0 and £50' },
  ],
  reference: 'Accepts any rule that allows 0..50 inclusive (Between 0 And 50, >=0 And <=50, ...). The check tries 0, 0.01, 10, 49.99, 50 (allowed) and -1, -0.01, 50.01, 100 (rejected). Validation text must match exactly (case-sensitive) apart from leading/trailing spaces, with a capital P, the pound signs and no full stop; the instruction says so.',
}

const CARD_TASK_START: Snapshot = (() => {
  const s = baseSnapshot()
  s.model.tables.find((t) => t.name === 'tblMembers')!.fields.push({ name: 'CardNumber', type: 'ShortText', fieldSize: 6 })
  for (const r of s.data.tblMembers) r.CardNumber = null
  return s
})()

const t5: TaskDef = {
  id: 't05',
  number: 5,
  title: 'Input mask for card numbers',
  skill: 'Input mask',
  instructions: [
    'Each library card number is made of two letters followed by four digits, for example AB1234. The **CardNumber** field in **tblMembers** has no input mask.',
    'Add an input mask to the **CardNumber** field so that a user must enter two letters followed by four digits.',
  ],
  hints: [
    'Open **tblMembers** in Design view, select **CardNumber** and find the Input Mask property.',
    'In an input mask, one character stands for a required letter and another stands for a required digit. Type one for each position.',
    'Use L for each letter and 0 for each digit. You need two L characters followed by four 0 characters. Save the table.',
  ],
  start: CARD_TASK_START,
  checks: [
    { id: 't05-mask', kind: 'validationRule', table: 'tblMembers', field: 'CardNumber',
      shouldPass: ['AB1234', 'zz0000', 'Qx9876'], shouldFail: ['A1234', 'ABC123', 'AB123', 'AB12345', '123456', 'AB12C4', '1234AB'],
      failMessage: 'The input mask on CardNumber is missing or wrong. It should allow two letters followed by four digits, such as AB1234, and nothing else.' },
  ],
  reference:
    'Verified behaviourally: the check enters each sample value through the field as a pupil would, so any mask that accepts exactly two letters then four digits passes (>LL0000, LL0000, LL0000;0;_). '
    + 'A mask of ??0000 is also accepted, but only because the simulator\'s mask matcher cannot tell ? (optional letter) from L (required letter); real Access would treat them differently. It deliberately does not require capitals (stored case conversion cannot be observed). A validation rule that happens to give the same behaviour (e.g. Like "[A-Z][A-Z]####") would also pass, as the checker cannot tell the two apart.',
}

export const batchA: TaskDef[] = [t1, t2, t3, t4, t5]
