# UI wording for review

Every piece of user-facing text the interface shows, listed here so it can be reviewed
for accuracy and tone before release. Each entry gives the place it appears and the text.


## Drafted messages

- Table or query name is blank (workspace/checkObjectName): Enter a name for the object.
- Table or query name has a leading/trailing space (checkObjectName): A name cannot start or end with a space.
- Table or query name over 64 characters (checkObjectName): A name can be no longer than 64 characters.
- Table or query name has a forbidden character (checkObjectName): A name cannot contain a period (.), exclamation mark (!), square brackets ([ ]) or a grave accent (`).
- Duplicate object name (checkObjectName, createTable, renameTable): The object 'X' already exists. Use a different name.
- Delete a table that is in a relationship (deleteTable): To delete this table, you must first delete its relationships to other tables in the Relationships window.
- Delete a table used by a query that other queries depend on (deleteTable): The table 'X' is used by the query 'Y'. Delete the query first.
- Rename or delete a table that does not exist (renameTable, deleteTable; defensive, should not appear in normal use): The table 'X' does not exist.
- Delete a field that holds data (planDesign warning): You are about to permanently delete the field 'X' and all the data in it.
- Delete a field that is in a relationship (planDesign blocker): The field 'X' is part of a relationship. Delete the relationship first.
- Shrink a field size so values are cut off or removed (planDesign warning): Some data may be lost. The size of the field 'X' is smaller than before, so N value(s) will be cut off or removed.
- Change a field's data type and some values can't be converted (planDesign warning): Some data may be lost. N value(s) in 'X' can't be converted to <type name> and will be deleted.
- Change a field to or from AutoNumber while the table has records (planDesign blocker): The field 'X' can't be changed to or from AutoNumber while the table has records.
- Design change for a table that does not exist (planDesign/applyDesign; defensive): The table 'X' does not exist.
- Edit an AutoNumber field in a record (records/updateRecord): You can't change this field because it is an AutoNumber.
- Primary key field left blank (records/insertRecord, updateRecord): Index or primary key cannot contain a Null value.
- Record operation on a table that does not exist (records/insertRecord, updateRecord, deleteRecord; defensive): The table 'X' does not exist.
- Record operation on a field that does not exist (records/validateField, updateRecord; defensive): The field 'F' does not exist in 'T'.
- Update or delete a record number that does not exist (records/updateRecord, deleteRecord; defensive): The record N does not exist in 'T'.
- Add a relationship on a field pair that already has one (relationships/addRelationship): A relationship between these fields already exists.
- Relationship on a table or field that does not exist (relationships/addRelationship; defensive): The table 'X' does not exist. / The field 'F' does not exist in 'T'.
- Edit or delete a relationship id that does not exist (relationships/editRelationship, deleteRelationship; defensive): The relationship 'ID' does not exist.
- Delete a table from the navigation pane (ui/commands deleteQuestion, Yes/No): Do you want to permanently delete the table 'X'?
- Delete a query from the navigation pane (ui/commands deleteQuestion, Yes/No): Do you want to permanently delete the query 'X'?
- Delete a table that one saved query uses (ui/commands deleteQuestion, appended to the delete question): The query 'Q' uses this table and will also be deleted.
- Delete a table that several saved queries use (ui/commands deleteQuestion, appended to the delete question): The queries 'Q1', 'Q2' use this table and will also be deleted.
- Delete a query that another query uses as a source (workspace/deleteQuery): The query 'X' is used by the query 'Y'. Delete that query first.
- Rename or delete a query that does not exist (workspace/renameQuery, deleteQuery; defensive): The query 'X' does not exist.
- Title of every message box (ui/Dialog, store errorDialog): Database Practice
- Close a query tab with unsaved design changes (ui/commands closeDocument, Yes/No/Cancel; mirrors the exact table wording): Do you want to save changes to the design of query 'Query1'?
- Datasheet column header menu button, accessible name (ui/datasheet/Datasheet; the button shows ▾): Sort options for <field>
- Datasheet sort menu, accessible name (ui/datasheet/Datasheet): Sort <field>
- Datasheet record selector right-click menu item (ui/datasheet/Datasheet; Access's own label): Delete Record
- Datasheet record selector right-click menu, accessible name (ui/datasheet/Datasheet): Record
- Datasheet column sort menu items (ui/datasheet/Datasheet; wording from the plan): Sort A to Z / Sort Z to A
- Datasheet keyboard shortcuts, exposed only as aria-keyshortcuts (no visible text; ui/datasheet/Datasheet): Alt+ArrowDown opens the current column's sort menu; Shift+Space selects the current record; Shift+F10 or the Menu key opens the record menu (Delete Record) once a record is selected
- Switch an unsaved table design to Datasheet view (ui/design/TableDesign canSwitchView, Yes/No): You must save the table first. Do you want to save it now?
- Save a table design with no fields (ui/design/TableDesign): You must add at least one field.
- Field name already used in the table, case-insensitive (ui/design/TableDesign): Field names must be unique.
- Field name cleared on a row that had a name (ui/design/TableDesign): You must enter a field name.
- Field name over 64 characters (ui/design/TableDesign): A field name can be no longer than 64 characters.
- Field name with a forbidden character (ui/design/TableDesign): A field name cannot contain a period (.), exclamation mark (!), square brackets ([ ]) or a grave accent (`).
- Save an existing table design that would lose data (ui/design/TableDesign, Yes/No; each planDesign warning on its own bullet line without its own "Some data may be lost." start): Some data may be lost. / • <warning> / Do you want to continue anyway?
- Save As box for a new table (ui/SaveAsDialog; title, label, buttons): Save As / Table Name: / OK, Cancel
- File tab save command (ui/Ribbon): Save (group caption: Save)
- Table Design contextual ribbon tab (ui/design/TableDesign): tab "Table Design"; group "Views" with "View"; group "Tools" with "Primary Key", "Insert Rows", "Delete Rows"
- Table Design row selector right-click menu (ui/design/TableDesign; accessible name "Field"): Primary Key / Insert Rows / Delete Rows
- Table Design grid (ui/design/TableDesign): accessible name "Fields of <table>"; column headers "Field Name", "Data Type"; data type names Short Text, Long Text, Number, Currency, Date/Time, Yes/No, AutoNumber; screen-reader text "Primary key" on a key row's selector
- Table Design lower pane title, also its accessible name (ui/design/TableDesign; Access's own label): Field Properties
- Table Design keyboard shortcuts, exposed only as aria-keyshortcuts (ui/design/TableDesign): Shift+Space selects the current row; Shift+ArrowUp/Down extends the selection; Shift+F10 or the Menu key opens the row menu; Ctrl+S saves
- Relationships contextual ribbon tab (ui/relationships/RelationshipsWindow): tab "Relationship Design"; group "Relationships" with "Show Table", "Edit Relationships"
- Relationship line, accessible name (ui/relationships/RelationshipsWindow): Relationship between <oneTable>.<oneField> and <manyTable>.<manyField>
- Relationships window table box field list, accessible name (ui/relationships/RelationshipsWindow; the box itself is named by the table): <table> fields
- Relationships window key field marker, screen-reader text (ui/relationships/RelationshipsWindow): Primary key
- Relationships window SVG layer, accessible name (ui/relationships/RelationshipsWindow): Relationship lines
- Show Table box (ui/relationships/ShowTableDialog; title, list heading/name, buttons): Show Table / Tables / Add, Close
- Edit Relationships box (ui/relationships/EditRelationshipsDialog): title "Edit Relationships"; column headings "Table/Query:", "Related Table/Query:"; field list names "Table/Query field", "Related Table/Query field" (screen-reader only); "Enforce Referential Integrity", "Cascade Update Related Fields", "Cascade Delete Related Records"; "Relationship Type:" with "One-To-One" / "One-To-Many"; buttons "Create" (new) or "OK" (existing), "Cancel"
- Edit Relationships with the same table chosen on both sides (ui/relationships/EditRelationshipsDialog; shown in the box, Create/OK disabled): Choose two different tables.
- Relationships window keyboard shortcuts, exposed only as aria-keyshortcuts (ui/relationships/RelationshipsWindow): arrow keys move a focused table box (10px, Shift for 1px); Enter on a field opens Edit Relationships with that field and the next shown table; Enter on a line edits it; Delete removes the selected line

## Check in real Access

- Renaming a field: does Access rewrite [Field] references inside calculated-field text in queries? design.ts leaves them alone.
- Type change conversions (design.ts): Yes/No to Number and Number to Yes/No are not converted (values become Null); check what Access does.
- Renaming an object that is open in a tab (NavPane): the simulator allows it and renames the tab; Access may refuse to rename an open object. Check.
- Deleting a table that is in a relationship (NavPane): the simulator shows the refusal straight away without asking "Do you want to permanently delete…?" first; check Access's order.
- Navigation pane order (NavPane): objects are listed alphabetically (case-insensitive) within Tables and Queries; check this matches Access's default "Sort by Name".
- Escape in a Yes/No message box (Dialog): answers No (Cancel when there is one, OK when it is the only button); check Access.
- Datasheet record navigator on the new-record row (ui/datasheet/Datasheet): shows "Record: 11 of 10" on the blank new row of a 10-record table, and "Record: 11 of 11" once typing has started; check Access's numbers.
- Datasheet sort labels (ui/datasheet/Datasheet): every column offers "Sort A to Z" / "Sort Z to A"; Access says "Sort Smallest to Largest" for numbers and "Sort Oldest to Newest" for dates. Check whether to match.
- Datasheet new-record row (ui/datasheet/Datasheet): the AutoNumber cell shows "(AutoNumber)" (per the plan) and default values are not shown; Access shows "(New)" and the field defaults. Check.
- Table Design primary-key question (ui/design/TableDesign): asked only on a new table's first save (after Save As), not when saving an existing table that has no key. Yes with no selected rows adds an AutoNumber "ID" at the top (or keys an existing AutoNumber "ID"; if a non-AutoNumber "ID" exists the new field is "ID1"). Check Access.
- Table Design data type change (ui/design/TableDesign): choosing a new type clears the field size so the new type's default applies. Check Access.
- Table Design delete rows (ui/design/TableDesign): the data-loss question is asked at Delete Rows time only; saving afterwards does not warn again about those deleted fields. Check Access.
- Table Design (ui/design/TableDesign): at least 12 rows are shown, blank ones below the fields; Escape on the primary-key question answers Cancel. Check Access.
- Datasheet keyboard (ui/datasheet/Datasheet): Shift+Space selects the record (Access's key). Alt+Down opening the column sort menu is the simulator's choice; check whether Access has a keyboard route to the column filter/sort menu.
- Property sheet validation rule refused (ui/design/PropertySheet): This validation rule can't be used: <reason>. The reason is the engine's own text (e.g. "Unexpected end of expression") and the rule stays editable, uncommitted. Check Access.
- Property sheet Field Size (ui/design/PropertySheet): an out-of-range size is silently clamped to 1-255 and a non-number reverts; Access shows a message. Check Access.
- Relationships window (ui/relationships): Show Table lists tables only, alphabetically, with nothing pre-selected; a table already shown is not added a second time (Access adds a copy such as tblBooks_1). Unticking Enforce Referential Integrity clears both cascade boxes. Editing an existing relationship fixes its tables and fields (Access lets you change them). When no table in a relationship has a saved position, those tables are placed left to right in the order they first appear in a relationship, and Show Table does not open. Check Access.
