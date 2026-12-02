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

## Check in real Access

- Renaming a field: does Access rewrite [Field] references inside calculated-field text in queries? design.ts leaves them alone.
- Type change conversions (design.ts): Yes/No to Number and Number to Yes/No are not converted (values become Null); check what Access does.
