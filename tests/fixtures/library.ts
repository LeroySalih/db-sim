/**
 * Small library database used by engine tests for hand-computed counts.
 *
 * visibleData (10 rows per table) notable rows:
 * - tblMembers MemberID 4 (Priya Shah) has a null Email.
 * - tblMembers MemberID 7 has the mixed-case surname 'mcDonald' (tests NOCASE).
 * - tblLoans LoanID 5 has LoanDate '2026-01-15 14:30:00' (a time part).
 * - tblLoans: Returned is false for LoanIDs 3, 5, 8, 10.
 *
 * hiddenData (different rows, used to catch hard-coded answers) has boundary values:
 * - tblBooks: Price 0 and 9.99/10.00 either side of £10; Published 1999-12-31 and 2000-01-01.
 * - tblMembers: Year 7 and Year 13 (lowest/highest); an empty-string Email and a null Email.
 * - tblLoans: LoanDate on 2025-12-31 23:59:59 and 2026-01-01; a DueDate equal to its LoanDate.
 */
import type { Dataset, DatabaseModel } from '../../src/model/types'

export const libraryModel: DatabaseModel = {
  tables: [
    {
      name: 'tblBooks',
      fields: [
        { name: 'BookID', type: 'AutoNumber' },
        { name: 'Title', type: 'ShortText', fieldSize: 100 },
        { name: 'Author', type: 'ShortText', fieldSize: 60 },
        { name: 'Genre', type: 'ShortText', fieldSize: 20 },
        { name: 'Price', type: 'Currency' },
        { name: 'Published', type: 'DateTime' },
        { name: 'InStock', type: 'YesNo' },
      ],
      primaryKey: ['BookID'],
    },
    {
      name: 'tblMembers',
      fields: [
        { name: 'MemberID', type: 'AutoNumber' },
        { name: 'FirstName', type: 'ShortText', fieldSize: 30 },
        { name: 'Surname', type: 'ShortText', fieldSize: 30 },
        { name: 'Year', type: 'Number', fieldSize: 'Integer' },
        { name: 'Email', type: 'ShortText', fieldSize: 80 },
      ],
      primaryKey: ['MemberID'],
    },
    {
      name: 'tblLoans',
      fields: [
        { name: 'LoanID', type: 'AutoNumber' },
        { name: 'BookID', type: 'Number', fieldSize: 'LongInteger' },
        { name: 'MemberID', type: 'Number', fieldSize: 'LongInteger' },
        { name: 'LoanDate', type: 'DateTime' },
        { name: 'DueDate', type: 'DateTime' },
        { name: 'Returned', type: 'YesNo' },
      ],
      primaryKey: ['LoanID'],
    },
  ],
  relationships: [
    {
      id: 'books-loans',
      oneTable: 'tblBooks',
      oneField: 'BookID',
      manyTable: 'tblLoans',
      manyField: 'BookID',
      enforceIntegrity: true,
      cascadeUpdate: false,
      cascadeDelete: false,
    },
    {
      id: 'members-loans',
      oneTable: 'tblMembers',
      oneField: 'MemberID',
      manyTable: 'tblLoans',
      manyField: 'MemberID',
      enforceIntegrity: true,
      cascadeUpdate: false,
      cascadeDelete: false,
    },
  ],
  queries: [],
}

const book = (BookID: number, Title: string, Author: string, Genre: string, Price: number, Published: string, InStock: boolean) =>
  ({ BookID, Title, Author, Genre, Price, Published, InStock })
const member = (MemberID: number, FirstName: string, Surname: string, Year: number, Email: string | null) =>
  ({ MemberID, FirstName, Surname, Year, Email })
const loan = (LoanID: number, BookID: number, MemberID: number, LoanDate: string, DueDate: string, Returned: boolean) =>
  ({ LoanID, BookID, MemberID, LoanDate, DueDate, Returned })

export const visibleData: Dataset = {
  tblBooks: [
    book(1, 'The Silent Harbour', 'Ellis Grant', 'Mystery', 7.99, '2015-03-12', true),
    book(2, 'Stars Over Leeds', 'Mira Patel', 'Sci-Fi', 8.5, '2019-07-01', true),
    book(3, 'A Year of Baking', 'Tom Hughes', 'Cookery', 14.99, '2021-10-20', false),
    book(4, 'River of Glass', 'Ellis Grant', 'Mystery', 6.99, '2012-05-05', true),
    book(5, 'Coding for Beginners', 'Sam Okafor', 'Computing', 12, '2023-01-09', true),
    book(6, 'The Last Orbit', 'Mira Patel', 'Sci-Fi', 9.25, '2022-02-14', false),
    book(7, 'Highland Walks', 'Fiona Reid', 'Travel', 11.5, '2018-06-30', true),
    book(8, 'Midnight Library Cat', 'Jo Bright', 'Children', 5.99, '2020-11-11', true),
    book(9, 'Fossils and Bones', 'Amir Khan', 'Science', 13.75, '2017-09-02', true),
    book(10, 'The Quiet Detective', 'Ellis Grant', 'Mystery', 7.5, '2024-04-18', false),
  ],
  tblMembers: [
    member(1, 'Ava', 'Jones', 7, 'ava.jones@school.example'),
    member(2, 'Ben', 'Smith', 8, 'ben.smith@school.example'),
    member(3, 'Chloe', 'Brown', 9, 'chloe.brown@school.example'),
    member(4, 'Priya', 'Shah', 10, null),
    member(5, 'Dan', 'Wilson', 11, 'dan.wilson@school.example'),
    member(6, 'Ella', 'Taylor', 9, 'ella.taylor@school.example'),
    member(7, 'Finn', 'mcDonald', 10, 'finn.mcdonald@school.example'),
    member(8, 'Grace', 'Evans', 8, 'grace.evans@school.example'),
    member(9, 'Harry', 'Thomas', 11, 'harry.thomas@school.example'),
    member(10, 'Isla', 'Roberts', 7, 'isla.roberts@school.example'),
  ],
  tblLoans: [
    loan(1, 1, 2, '2026-01-05', '2026-01-19', true),
    loan(2, 2, 3, '2026-01-06', '2026-01-20', true),
    loan(3, 4, 1, '2026-01-10', '2026-01-24', false),
    loan(4, 5, 5, '2026-01-12', '2026-01-26', true),
    loan(5, 1, 7, '2026-01-15 14:30:00', '2026-01-29', false),
    loan(6, 7, 4, '2026-01-20', '2026-02-03', true),
    loan(7, 9, 6, '2026-02-01', '2026-02-15', true),
    loan(8, 2, 9, '2026-02-02', '2026-02-16', false),
    loan(9, 8, 10, '2026-02-10', '2026-02-24', true),
    loan(10, 5, 2, '2026-02-13', '2026-02-27', false),
  ],
}

export const hiddenData: Dataset = {
  tblBooks: [
    book(1, 'Free Pamphlet', 'Library Staff', 'Reference', 0, '1999-12-31', true),
    book(2, 'Just Under Ten', 'Kim Lowe', 'Mystery', 9.99, '2000-01-01', true),
    book(3, 'Exactly Ten', 'Kim Lowe', 'Mystery', 10, '2026-01-01', false),
    book(4, 'Deep Space Atlas', 'Ravi Nair', 'Sci-Fi', 25, '2010-08-08', true),
    book(5, 'Pasta Every Day', 'Lucia Rossi', 'Cookery', 10.01, '2016-04-04', false),
  ],
  tblMembers: [
    member(1, 'Zara', 'Ali', 7, 'zara.ali@school.example'),
    member(2, 'Yusuf', 'Begum', 13, ''),
    member(3, 'Xander', 'SMITH', 12, null),
    member(4, 'Willa', "O'Neill", 10, 'willa.oneill@school.example'),
  ],
  tblLoans: [
    loan(1, 2, 1, '2025-12-31 23:59:59', '2026-01-14', false),
    loan(2, 3, 2, '2026-01-01', '2026-01-01', true),
    loan(3, 1, 3, '2026-02-28', '2026-03-14', false),
    loan(4, 4, 4, '2026-03-01', '2026-03-15', true),
  ],
}
