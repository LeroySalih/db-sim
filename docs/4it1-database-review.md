# 4IT1 databases: specification and past-paper review

Written 03/12/2026 to plan the regrouped lessons (Tables, Relationships, Queries, Forms, Reports).
Sources are Pearson's published 4IT1 specification (Issue 2, May 2018) and the Paper 2 question
papers, mark schemes and examiner reports listed at the end. Mark points are paraphrased.

## 1. What the specification says

Databases appear only in **Topic 6 Software Skills (6.2 Database management)**, assessed in
**Paper 2**, the 3-hour practical (100 marks, two sections). Paper 1 (written) has no database
points. The theory questions about databases are asked inside Paper 2.

| Ref | Specification point |
|---|---|
| 6.2.1 | Identify data types: alphanumeric/text, numeric/number, date, currency, logical/Boolean. |
| 6.2.2 | Explain the structure of a given database, including: record, field, table, primary key/field, foreign key/field, relationships between tables. |
| 6.2.3 | Explain the need for validation and identify validation checks such as range check, presence check, type check, length check. |
| 6.2.4 | Sort using a single field, multiple fields, ascending/descending order. |
| 6.2.5 | Input information to given tables or forms applying format consistently. |
| 6.2.6 | Use search/query using single criterion, multiple criteria, search within results, relational operators, logical operators. |
| 6.2.7 | Produce outputs: reports, mail merge documents, specified fields, design view (table structure, searches/queries, forms, relationships), data view (table, search/query results, forms). |

Related: 6.1.8 (word processing) "Use mail merge ... from ... database documents"; 5.1.1 "use
database management software effectively"; 5.2.3 "enter, organise, develop, refine and format
information".

Note what the spec does **not** name: input masks, lookup lists, calculated fields, totals and
parameter queries are not listed. Lookup lists and format checks still turn up in the theory
questions (see below), so they stay in the lessons.

## 2. What the past papers ask

Papers read: Nov 2020, Jun 2021, Nov 2021, Jun 2022, Jun 2023, Nov 2023, Nov 2024, Jun 2025
(question papers for Jun 2021, Nov 2021, Nov 2024; mark schemes for six series; examiner reports
for four).

### The input file

Every series supplies **one ready-made database with three tables in a one-to-many chain**, for
example HOTEL / GUEST / BOOKING, CUSTOMERS / PRODUCTS / ORDERS, CANALS / GUESTS / BOOKINGS. The
paper prints each table's field names, data types and descriptions. Data types seen: Text, Number,
Currency, Date/Time, Yes/No, and Text fields with a lookup list. **Pupils never create a table or
import a CSV** in these papers. A logo made earlier in the paper (Task A1, graphics) is reused on
the form and report. Evidence is screenshots pasted into a word-processed EVIDENCE document (older
papers: one document per task, saved as PDF), and theory answers are typed into the same document.

### The shape of the database task (22 to 26 marks, same order every time)

| Part | Marks | What is asked | Typical mark points |
|---|---|---|---|
| a. Data entry form | 3–6 | Form on one table, saved with a given name; design-view screenshot | Logo in a set position; title with dark background and white text; pale (not white) background; field width in cm (e.g. 2 cm, 6 cm); header height 2 cm; heading font size 14; serif font; field-name borders removed or 2pt border; centre-aligned fields; automatic date (and time); Save Record button; tabular layout; no truncation |
| b. New record via the form | 2 | Type a given record (4–7 values) | All values exact (spelling counts in 2024); 1 mark if most are right |
| (c. Sort a table) | 1 | Nov 2020 only | Sorted on one field A to Z |
| c. Query | 5 | Query, often across two or three tables, saved with a given name; design and results screenshots | 2 for the criteria (all three right), 1 for only the named fields, 1 for the field order, 1 for the sort direction |
| d. Query then report | 5–8 | Query on one table, then a report based on it | Suitable title; logo position; serif title or headings; only the named fields in order; correct record count; sorted; no truncation; fits on one page; text in header/footer (company name, or name and candidate number); date and page numbers removed; columnar format; grouping on a field |
| e. Theory | 5–7 | Short answers in the evidence document | See below |

Some series also ask pupils to **create the relationships** between the three tables (Nov 2023:
"few included the one to many symbol") or to enter a record straight into a table (Jun 2022).

### Query criteria seen

- Text equals: "Obergurgl", "Cornwall", "Clare", CANAL ID 1
- Number: =14, =3, >50, <40, cost >10, =6.00 (£)
- Yes/No: ski pass included, deposit paid, loyalty club member, Lawncare **and** Makeover both Yes
- Dates: a whole month or year: Between #01/09/2023# And #30/09/2023#, >=#01/01/2024# And <=#31/12/2024#, born in 1990, "in March"
- OR: "HETT1179" Or "LUND0377" (with >10 on the same rows); started in 2022 **or** 2023
- Not: clients **not** in the UK
- Wildcards: Like "\*pad\*", Like "\*haus\*" (as theory questions)
- Criteria spread across two or three linked tables

### Theory questions seen (asked every series, answered poorly every series)

- Data types: the data type of a Yes/No field (Boolean/logical); why a phone number is Text not Number (leading 0, never calculated, + symbol); field size for a phone number
- Keys: why a primary key is used (unique, so no duplicates); identify a foreign key
- Relationships: the relationship type (one to many); why tables are related (less redundancy, fewer errors); why referential integrity is enforced; which table's data is entered last
- Validation: name the check that stops a blank (presence); a check for a postcode (format); a check for a date (type, presence, range, format); why a lookup list / Limit to List is used (fewer errors, choose rather than type)
- Queries: why Like "\*pad\*" is used; why a query needs a logical operator

### What examiners say loses marks

- **Truncation**: field names or values cut off in screenshots (NUMBER OF LOCKS, CUSTOMER ID, YEAR STARTED). The single most repeated comment.
- **Evidence missing**: the property sheet not shown, so width, height, border or font size cannot be credited.
- **Date criteria** wrong or only part of a month; **OR** used wrongly; one of two years left out.
- **Wrong record count** in reports; titles that do not describe the content; date and page numbers left in.
- **Grouping** not shown; the one-to-many symbol missing on relationships.
- **Theory**: "few learners achieved marks"; pupils repeat the question back.

## 3. Coverage: what the simulator and current lessons do now

The simulator already covers table design, data types, field properties, validation, lookups,
relationships with integrity, the query grid (criteria, or row, sort, Like, Between, dates,
calculated fields, totals, parameters), forms (wizard, design, combo boxes, check boxes) and reports
(wizard, grouping, sorting, design view, print preview). The 19 guided tasks touch each area once.

### Gaps against the papers

**Content gaps** (the simulator can do it, but no lesson practises it):

1. Queries across two or three linked tables (every series).
2. Yes/No criteria, NOT criteria, and whole-month / whole-year date ranges.
3. Field order in the grid and unticking Show (a mark every series).
4. Sorting on multiple fields, and sorting a table in datasheet view.
5. Reports from a query with exact fields, record count, title, header and footer text, and
   removing the date and page numbers.
6. Entering a record through a form exactly as given.
7. Theory: no lesson asks the theory questions above.
8. A "given database" scenario: the exam always hands pupils three finished tables; our tasks
   use one library database throughout.

**Simulator gaps** (the exam asks for it and the simulator cannot do it yet):

1. **Colours**: back colour of sections and labels, fore colour (white text on dark), a pale form background.
2. **Fonts**: choosing a font (serif), not just size, bold and italic.
3. **Borders**: removing label borders, setting a border width (2pt); special effect (shadowed).
4. **Sizes in cm**: the property sheet shows pixels; the papers ask for 2 cm widths and a 2 cm header height.
5. **Images**: inserting a logo into a form or report header at a set position.
6. **Buttons**: a Save Record command button on a form.
7. **Mail merge** (6.2.7) is a word-processing task; out of scope for this simulator.

Of these, 1 to 6 decide 4 to 6 form marks and 1 to 2 report marks every series, so they are worth
building before the Forms and Reports lessons.

## 4. Proposed structure

See the `/lessons` page ("Proposed structure"), drawn from `src/site/curriculum.ts`. Five units,
each lesson in two parts: a walkthrough ("Show me") on one scenario, then a do-it-on-your-own task
on a different three-table scenario in the style of the exam, ending with one exam-style theory
question where one fits.

## Sources

- Specification: qualifications.pearson.com, International GCSE ICT 2017, `international-gcse-in-ict-spec.pdf`
- Question papers: `4it1-02-que-20241116.pdf`; `4it1-02-june-2021-past-paper-redraft-with-new-2022-instructions.pdf`; `4it1-02-november-2021-past-paper-redraft-with-new-2022-instructions.pdf`
- Mark schemes: `4IT1_02_msc_20210211.pdf` (Nov 2020), `4IT1_02_rms_20210604.pdf` (Jun 2021), `4it1-02-rms-20220224.pdf` (Nov 2021), `4it1-02-rms-20220825.pdf` (Jun 2022), `4it1-02-rms-20230824.pdf` (Jun 2023), `4it1-02-rms-20250123.pdf` (Nov 2024)
- Examiner reports: `4it1-02-pef-20230824.pdf`, `4it1-02-pef-20240125.pdf`, `4it1-02-pef-20250123.pdf`, `4it1-02-pef-20250821.pdf`
