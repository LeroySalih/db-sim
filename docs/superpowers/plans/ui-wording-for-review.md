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
