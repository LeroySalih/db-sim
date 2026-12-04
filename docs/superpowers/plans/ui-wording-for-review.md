# UI wording for review

This is every piece of text the simulator shows that was drafted for it rather than copied from
the desktop database it imitates. It also lists the places where the simulator's wording or
behaviour still needs checking against real Access. A reviewer with Access to hand can work
down the list and mark each line as matching, to change, or fine as it is.

Each line gives where the text appears (the screen or the code that produces it, and what
triggers it), then the text itself. "Defensive" means the message guards a case the interface
should never reach.

## Drafted messages

### Object names and the navigation pane

- Checking a task threw an unexpected error (tasks/runTaskChecks): Something went wrong while checking this task. Your work is safe — try Check again.

- Table or query name is blank (workspace/checkObjectName): Enter a name for the object.
- Table or query name has a leading/trailing space (checkObjectName): A name cannot start or end with a space.
- Table or query name over 64 characters (checkObjectName): A name can be no longer than 64 characters.
- Table or query name has a forbidden character (checkObjectName): A name cannot contain a period (.), exclamation mark (!), square brackets ([ ]) or a grave accent (`).
- Duplicate object name (checkObjectName, createTable, renameTable): The object 'X' already exists. Use a different name.
- Delete a table that is in a relationship (deleteTable): To delete this table, you must first delete its relationships to other tables in the Relationships window.
- Delete a table used by a query that other queries depend on (deleteTable): The table 'X' is used by the query 'Y'. Delete the query first.
- Rename or delete a table that does not exist (renameTable, deleteTable; defensive, should not appear in normal use): The table 'X' does not exist.
- Delete a table from the navigation pane (ui/commands deleteQuestion, Yes/No): Do you want to permanently delete the table 'X'?
- Delete a query from the navigation pane (ui/commands deleteQuestion, Yes/No): Do you want to permanently delete the query 'X'?
- Delete a table that one saved query uses (ui/commands deleteQuestion, appended to the delete question): The query 'Q' uses this table and will also be deleted.
- Delete a table that several saved queries use (ui/commands deleteQuestion, appended to the delete question): The queries 'Q1', 'Q2' use this table and will also be deleted.
- Delete a query that another query uses as a source (workspace/deleteQuery): The query 'X' is used by the query 'Y'. Delete that query first.
- Rename or delete a query that does not exist (workspace/renameQuery, deleteQuery; defensive): The query 'X' does not exist.
- Rename a table that is open in a tab or used by an open unsaved query design (ui/commands renameObject): You can't rename the table 'X' while it is open.
- Delete a table that is open in a tab or used by an open unsaved query design (ui/commands deleteObject; shown instead of the delete question): You can't delete the table 'X' while it is open. Close it, and then delete it.
- Rename a query that is open in a tab or used by an open unsaved query design (ui/commands renameObject): You can't rename the query 'X' while it is open.
- Delete a query that is open in a tab or used by an open unsaved query design (ui/commands deleteObject; shown instead of the delete question): You can't delete the query 'X' while it is open. Close it, and then delete it.

### Forms and reports (workspace operations)

- Delete a table that a form uses (workspace/deleteTable): The table 'X' is used by the form 'Y'. Delete the form first.
- Delete a table that a report uses (workspace/deleteTable): The table 'X' is used by the report 'Y'. Delete the report first.
- Delete a query that a form uses, or delete a table whose saved query a form uses (workspace/deleteQuery, deleteTable): The query 'X' is used by the form 'Y'. Delete the form first.
- Delete a query that a report uses, or delete a table whose saved query a report uses (workspace/deleteQuery, deleteTable): The query 'X' is used by the report 'Y'. Delete the report first.
- Rename or delete a form that does not exist (workspace/forms; defensive): The form 'X' does not exist.
- Rename or delete a report that does not exist (workspace/reports; defensive): The report 'X' does not exist.
- Save a form that has two controls with the same id (workspace/saveForm; defensive): Two controls on this form have the same id 'X'.
- Save a report that has two controls with the same id (workspace/saveReport; defensive): Two controls on this report have the same id 'X'.
- A form's control is bound to a field its record source no longer has (workspace/formSourceProblem): The field 'F' used by the control 'C' is not in 'S'.
- A report's control is bound to a field its record source no longer has (workspace/reportSourceProblem): The field 'F' used by the control 'C' is not in 'S'.
- A report groups on a field its record source no longer has (workspace/reportSourceProblem): The field 'F' used for grouping is not in 'S'.
- A report sorts on a field its record source no longer has (workspace/reportSourceProblem): The field 'F' used for sorting is not in 'S'.

- A saved form's stored data is malformed (workspace/formSourceProblem; defensive): The form 'X' is damaged and can't be opened.
- A saved report's stored data is malformed (workspace/reportSourceProblem; defensive): The report 'X' is damaged and can't be opened.
- A form or report control expression names a field its record source does not have (exprs/evaluate; adapted from Access's own message, which says the product name): Can't find the field 'X' referred to in your expression.
- A form or report control expression that does not parse (exprs/evaluate; adapted from Access's own message, which goes on to explain operands and operators): The expression you entered contains invalid syntax.
- A form or report control expression fails while being worked out for any other reason (exprs/evaluate; defensive): The expression could not be worked out.
- An aggregate inside another aggregate in a report or form control, e.g. =Sum(Sum([Price])) (dialect/toSqlite; believed to be Access's own wording, see Check in real Access): Cannot have aggregate function in expression (Sum(Sum(Price))).
- Report preview warning, a section (or a Group Header with its first row) taller than the usable page height (reports/paginate TALL_SECTION): A section is taller than the page.
- Report preview warning, a control reaching past the right margin of the page (reports/paginate WIDER_THAN_PAGE): This report is wider than the page.
- Report control that combines a total with a field the section is not grouped on, e.g. =[Title] & Count(*) in a Genre footer; the control shows #Error (reports/build MIXED_TOTAL): The field 'Title' can't be combined with a total in this section.
- A report fails to build for an unexpected reason (reports/build REPORT_FAILED; defensive): The report could not be built.
- A report's group or sort field is missing from its source when the rows are read (reports/build; defensive, reportSourceProblem normally catches it first): The field 'F' is not in 'S'.
- A report control whose expression fails shows Access's own #Error in the control; the reason (one of the messages above) is listed once in the report's warnings (reports/build).

### Shell

- Title of every message box (ui/Dialog, store errorDialog): Database Practice
- Ribbon, accessible name of the whole ribbon and of its tab list (ui/Ribbon): Ribbon
- File tab save command (ui/Ribbon): Save (group caption: Save)
- Close a query tab with unsaved design changes (ui/commands closeDocument, Yes/No/Cancel; mirrors the exact table wording): Do you want to save changes to the design of query 'Query1'?
- Ctrl+S anywhere in the window (ui/Shell; no visible text): saves the active table or query design, or the record being typed in a table datasheet, as File → Save does; nothing while a message box, the view's own dialog or a menu is open
- Close a tab whose record being typed can't be saved, after the reason has been shown (ui/commands closeDocument, Yes/No; Access's own message names the product): This record can't be saved. Close anyway and lose your changes?
- A document's view fails while showing (ui/ErrorBoundary, in place of the view in its tab): Something went wrong showing this document. Close it, and then open it again.
- The whole app fails while showing (ui/ErrorBoundary, in place of the app): Something went wrong. Reload the page to start again.
- Leaving or reloading the page with unsaved work (app/store beforeunload; no text of ours, the browser shows its own "Leave site?" question): (browser's own wording)

### Forms and reports in the shell (Plan 4 Task 3)

- Delete a form from the navigation pane (ui/commands deleteQuestion, Yes/No): Do you want to permanently delete the form 'X'?
- Delete a report from the navigation pane (ui/commands deleteQuestion, Yes/No): Do you want to permanently delete the report 'X'?
- Rename a form or report that is open in a tab (ui/commands renameObject): You can't rename the form 'X' while it is open. / You can't rename the report 'X' while it is open.
- Delete a form or report that is open in a tab (ui/commands deleteObject; shown instead of the delete question): You can't delete the form 'X' while it is open. Close it, and then delete it. / You can't delete the report 'X' while it is open. Close it, and then delete it.
- Rename or delete a table or query while an open form or report (saved, or an unsaved new design) uses it as its record source (ui/commands inUse): the same "You can't rename/delete the table 'X' while it is open…" wording as above.
- Placeholder shown in a form or report tab until its real view is built (ui/Shell ObjectPlaceholderView, heading and region name; temporary, replaced in Plan 4 Tasks 5, 6, 9, 10): frmX: Form View / frmX: Design View / rptX: Print Preview / rptX: Design View
- Create tab groups and commands (ui/Ribbon; Access's own names): Forms: Form, Form Design, Form Wizard; Reports: Report, Report Design, Report Wizard
- Home → View list for a form / a report (ui/Ribbon; Access's own view names): Form View, Design View / Print Preview, Design View
- Navigation pane groups (ui/NavPane; Access's own names): Tables, Queries, Forms, Reports
- Home → View → Form View on a new form that has not been saved yet (ui/Ribbon, saveFirstMessage in ui/commands; after any save-first question of the designer): Save the form first.
- Home → View → Print Preview on a new report that has not been saved yet (ui/Ribbon, saveFirstMessage in ui/commands): Save the report first.
- Delete a table while an open new form or report (unsaved) uses a saved query that would be deleted with the table (ui/commands inUse): the same "You can't delete the table 'X' while it is open. Close it, and then delete it." wording as above.
- Ctrl+S while a wizard (or any modal) shows (ui/Shell; no visible text): does nothing; the rest of the window cannot be used until the wizard closes.

### Form Wizard and quick form (Plan 4 Task 4)

- Form Wizard dialog title (ui/forms/FormWizard): Form Wizard
- Form Wizard heading above the lists (ui/forms/FormWizard): Which fields do you want on your form?
- Form Wizard source list label and entries (ui/forms/FormWizard): Tables/Queries; entries "Table: tblBooks", "Query: qryX"
- Form Wizard list labels (ui/forms/FormWizard): Available Fields: / Selected Fields:
- Form Wizard move buttons (ui/forms/FormWizard; visible text, then accessible name): > Add field / >> Add all fields / < Remove field / << Remove all fields
- Form Wizard layout question and choices (ui/forms/FormWizard): What layout would you like for your form? Columnar / Tabular
- Form Wizard title question (ui/forms/FormWizard; default answer: the table or query name): What title do you want for your form?
- Form Wizard buttons (ui/forms/FormWizard): Cancel / Finish
- Form Wizard Finish with a title that can't be a name (ui/forms/FormWizard; the existing object-name messages, e.g.): A name cannot contain a period (.), exclamation mark (!), square brackets ([ ]) or a grave accent (`).
- Form Wizard / quick form name taken (no message; ui/forms/FormWizard, forms/generate uniqueObjectName): the name gets the first free number, e.g. frmBooks1
- Create → Form with no table or query selected in the navigation pane and none open as the active datasheet (ui/forms/createForms QUICK_FORM_NO_SOURCE): Select a table or query in the Navigation Pane first, and then click Form.
- Title label of a generated form (forms/generate; control name, Access's own naming): Auto_Header0, caption = the title typed (default the source name)

### Form View (Plan 4 Task 5)

- Form on a saved query (ui/forms/FormView READ_ONLY_QUERY_FORM, note above the form): This form is read-only because it is based on a query.
- Form View of a form that is not saved and has no draft (ui/forms/FormView, in the document area): The form 'frmX' does not exist.
- Record navigation bar (ui/forms/FormView; toolbar name, then visible text): Record navigation; "Record:" [current record box] "of N"
- Record navigation buttons (ui/forms/FormView; accessible name and tooltip; Access's own tooltips except Delete): First record / Previous record / Next record / Last record / New (blank) record / Delete record
- Record number box (ui/forms/FormView; accessible name, Access's own): Current Record
- Each record of the Detail section (ui/forms/FormView; group name, mainly for continuous forms): Record 1, Record 2, …
- Calculated control whose expression can't be worked out (ui/forms/FormView CALC_ERROR; the reason is the control's tooltip): #Error
- AutoNumber control on the new record (ui/forms/FormView, Access's own text): (New)

### Form Design (Plan 4 Task 6)

- Switching to Form View with unsaved changes, or a new form (ui/forms/FormDesign SAVE_FORM_FIRST; Yes/No): You must save the form first. Do you want to save it now?
- Saving a form, or typing a field name as a Control Source, with no Record Source (ui/forms/ControlProps NO_RECORD_SOURCE): Choose a Record Source first.
- Control Source typed as a field the Record Source does not have (ui/forms/ControlProps unknownFieldMessage): The Record Source 'tblBooks' has no field named 'Nope'.
- Control Source typed as an expression that does not parse (ui/forms/ControlProps; reuses exprs/evaluate INVALID_SYNTAX): The expression you entered contains invalid syntax.
- Name of a control already used on the form, any case (ui/forms/ControlProps duplicateControlMessage): There is already a control named 'txtTitle' on this form.
- Name of a control left blank (ui/forms/ControlProps BLANK_CONTROL_NAME): A control must have a name.
- Property sheet warning for a bound control whose field the Record Source lacks (ui/forms/ControlProps; Task 1's formSourceProblem wording): The field 'Author' used by the control 'txtAuthor' is not in 'qryCheap'.
- Field list of a form with no Record Source (ui/forms/FormDesign NO_SOURCE_FIELD_LIST): This form has no Record Source. Choose one in the Property Sheet.
- Field list of a form whose Record Source is missing (ui/forms/FormDesign; Task 1's missingSourceMessage): Cannot find the input table or query 'qryGone'.
- Panes and their names (ui/forms/FormDesign; region names and titles): Field List (its list is named "Fields") / Property Sheet
- Property sheet heading (ui/forms/ControlProps): Selection type: Form / Section / Label / Text Box / Check Box / Combo Box / Multiple selection; then the object's name
- Property names (ui/forms/ControlProps; Access's own except where noted): Record Source, Default View (Single Form / Continuous Forms), Height, Name, Caption, Control Source, Format, Font Bold, Font Italic, Font Size, Text Align (General / Left / Center / Right), Row Source
- Form selector button (ui/forms/ControlCanvas; accessible name of the box above the Form Header): Form selector
- Section bars and section lists (ui/forms/ControlCanvas; Access's own section names): Form Header / Detail / Form Footer
- A text box or combo box with no Control Source on the canvas (ui/forms/ControlCanvas; Access's own text): Unbound
- Ribbon tab (ui/forms/FormDesign): Form Design; groups Views (View), Tools (Add Existing Fields), Controls (Label, Text Box, Check Box, Combo Box), Font (Bold, Italic, Align Left, Center, Align Right), Edit (Delete)

### Report Wizard and quick report (Plan 4 Task 8)

- Report Wizard dialog title (ui/reports/ReportWizard): Report Wizard
- Report Wizard heading above the lists (ui/reports/ReportWizard): Which fields do you want on your report?
- Report Wizard source list, field lists and move buttons (ui/reports/ReportWizard; same as the Form Wizard): Tables/Queries; Available Fields: / Selected Fields:; > Add field / >> Add all fields / < Remove field / << Remove all fields
- Report Wizard grouping box (ui/reports/ReportWizard; legend, list label, then buttons' visible text and accessible names): Do you want to add any grouping levels?; Group by field; Grouping levels:; > Add group / < Remove group / ↑ Move group up / ↓ Move group down
- Report Wizard sort box (ui/reports/ReportWizard; legend, labels, first entry, the order button's text and accessible name): What sort order do you want for the records?; Sort field 1 / Sort field 2; (none); Ascending / Descending, named "Sort order 1" / "Sort order 2"
- Report Wizard summaries (ui/reports/ReportWizard; legend, column heads, check box names, count check box): Summary Options; Field / Sum / Avg / Min / Max; "Sum of Price", "Avg of Price"…; Count rows
- Report Wizard layout and orientation (ui/reports/ReportWizard; legends and choices): Layout: Stepped / Block; Orientation: Portrait / Landscape
- Report Wizard title question (ui/reports/ReportWizard; default answer: the table or query name; left empty, the report's name is used): What title do you want for your report?
- Report Wizard buttons (ui/reports/ReportWizard): Cancel / Finish
- Report Wizard status line when the columns are too wide for portrait (reports/generate LANDSCAPE_NOTE; brief's wording): The report was made landscape so every column fits.
- Report generator note, more than two grouping levels (reports/generate TOO_MANY_GROUPS; the wizard never sends more): Only two grouping levels are used; the others were left out.
- Report generator note, more than two sort fields (reports/generate TOO_MANY_SORTS; the wizard never sends more): Only two sort fields are used; the others were left out.
- Create → Report with no table or query selected in the navigation pane and none open as the active datasheet (ui/reports/createReports QUICK_REPORT_NO_SOURCE): Select a table or query in the Navigation Pane first, and then click Report.
- Generated report controls (reports/generate; captions and names): title label lblReportTitle (caption = the title, default the report name), txtReportDate =Date(), Page Header labels lbl<Field> (caption = field name) and line lnPageHeader, txt<Field>, footer labels Sum / Avg / Min / Max / Count with txtGroup1Sum<Field>, txtReportCount…, Page Footer txtNow =Now() and txtPage ="Page " & [Page] & " of " & [Pages]

### Print Preview (Plan 4 Task 9)

- Print Preview ribbon tab (ui/reports/ReportPreview; tab, then groups and their buttons): Print Preview; Print (Print); Page Layout (Portrait, Landscape); Zoom (Fit Page, 100%, 50%); Navigation (First Page, Previous Page, Next Page, Last Page); Data (Refresh All); Close Preview (Close Print Preview)
- Page navigator above the pages (ui/reports/ReportPreview; visible text, then the buttons' and box's accessible names): Page: [n] of N; First page / Previous page / Next page / Last page; Current Page
- Accessible names (ui/reports/ReportPreview): the pages area "Report pages" (a document); each page "Page 1", "Page 2"…; the warnings line is a status region listing the report's warnings (e.g. "This report is wider than the page.")
- Page navigator toolbar's accessible name (ui/reports/ReportPreview PageNavigator): Page navigation
- Print Preview region label (ui/reports/ReportPreview; the document's accessible name, like "<name>: Form View"): <name>: Print Preview (e.g. "rptBooks: Print Preview")
- Cancel on the Enter Parameter Value box when a report's source query has prompts (ui/reports/ReportPreview PARAMETERS_CANCELLED): No parameter value was entered, so the report can't be shown. Click Refresh All to enter it.
- Print Preview of a report that is not in the database any more (ui/reports/ReportPreview MISSING_REPORT; defensive): The report 'rptName' does not exist.

### Report Design (Plan 4 Task 10)

- Switching an unsaved or changed report design to Print Preview (ui/reports/ReportDesign SAVE_REPORT_FIRST; Yes/No): You must save the report first. Do you want to save it now?
- Saving a report design, or typing a field name in Control Source, with no Record Source (ui/reports/ReportDesign, reused from Form Design NO_RECORD_SOURCE): Choose a Record Source first.
- Field list of a report with no Record Source (ui/reports/ReportDesign NO_SOURCE_FIELD_LIST): This report has no Record Source. Choose one in the Property Sheet.
- Field list of a report whose Record Source is missing or can't be worked out (ui/reports/ReportDesign; the record source's own message, e.g.): Cannot find the input table or query 'qryGone'.
- Save As box for a new report (ui/reports/ReportDesign; label, default name): Report Name; Report1
- Band names on the design canvas (ui/reports/BandCanvas; Access's section names, a group's field in brackets): Report Header, Page Header, Group Header (Genre), Detail, Group Footer (Genre), Page Footer, Report Footer; the selector button "Report selector"; the page edge line's tooltip "Right margin of the page"
- Section right-click menu (ui/reports/ReportDesign sectionMenuItem): Show Report Header/Footer / Hide Report Header/Footer; Show Page Header/Footer / Hide Page Header/Footer
- Hiding the Report or Page Header/Footer when they hold controls (ui/reports/ReportDesign sectionsDeleted; OK/Cancel): The Report Header and Footer sections and the controls in them will be deleted. / The Page Header and Footer sections and the controls in them will be deleted.
- Wide-report warning in Design view (ui/reports/ReportDesign; the engine's WIDER_THAN_PAGE, a status line above the canvas): This report is wider than the page.
- Report Design ribbon (ui/reports/ReportDesign; tab, then groups and buttons): Report Design; Views (View), Grouping & Totals (Group & Sort), Tools (Add Existing Fields), Controls (Label, Text Box, Line), Font (Bold, Italic, Align Left, Center, Align Right), Edit (Delete); tab Page Setup; Page Layout (Portrait, Landscape)
- Report property sheet (ui/reports/ReportProps; selection types, then property names): Selection type: Report / Section / Label / Text Box / Line / Multiple selection; Record Source, Height, Name, Caption, Control Source, Format, Font Bold, Font Italic, Font Size, Text Align
- Duplicate control name on a report (ui/reports/ReportProps duplicateReportControlMessage): There is already a control named 'txtTitle' on this report.
- Control Source naming a field the Record Source lacks (reports/edit unknownFieldMessage; same as Form Design): The Record Source 'tblBooks' has no field named 'Nope'.
- Control Source with [Page] or [Pages] outside the Page Header/Footer (reports/edit PAGE_ONLY): [Page] and [Pages] can only be used in the Page Header or Page Footer.
- Control Source with a total in the Page Header/Footer (reports/edit NO_TOTALS_HERE): Totals such as Sum and Count can only be used in a Group Header or Footer, the Report Header or Footer, or the Detail section.
- Group, Sort, and Total pane (ui/reports/GroupSortPane; title, close button's accessible name): Group, Sort, and Total; Close Group, Sort, and Total
- Group, Sort, and Total rows (ui/reports/GroupSortPane; row names, lead text, drop-down names and choices, buttons' text / accessible names): "Group on Genre", "Sort by Title"; Group on / Sort by; Field, Order (ascending / descending), Header section (with a header section / without a header section), Footer section (with a footer section / without a footer section); Up / Move up, Down / Move down, Delete
- Group, Sort, and Total buttons and field chooser (ui/reports/GroupSortPane): Add a group, Add a sort; the list "Choose a field"
- Add a group / Add a sort when every field is already used at that kind of level (ui/reports/GroupSortPane NO_MORE_FIELDS; shown in place of the list): Every field of the Record Source is already used here.
- A group or sort row whose field the Record Source lacks, e.g. after the Record Source was changed (ui/reports/GroupSortPane; reports/edit unknownFieldMessage, an alert under the row): The Record Source 'tblMembers' has no field named 'Genre'.
- Control Source with a table name in front of a field that is not the Record Source, e.g. =[Nope].[Price] (reports/edit; the expression message): Can't find the field 'Nope.Price' referred to in your expression.
- A third grouping level (ui/reports/GroupSortPane TOO_MANY_GROUPS): A report can have no more than two grouping levels.
- A third sort field (ui/reports/GroupSortPane TOO_MANY_SORTS): A report can have no more than two sort fields.
- Deleting a group whose sections hold controls (ui/reports/GroupSortPane groupSectionsDeleted; OK/Cancel): The Group Header and Footer sections of 'Genre' and the controls in them will be deleted.
- Turning a group's header or footer off when it holds controls (ui/reports/GroupSortPane groupSectionDeleted; OK/Cancel): The Group Header section of 'Genre' and the controls in it will be deleted. / The Group Footer section of 'Genre' and the controls in it will be deleted.
- New report controls (reports/edit; names): unbound Label0, Text0, Line0; a field gives txt<Field> with lbl<Field> (beside it, or in the Page Header above a Detail text box)

### Form and report checks (Plan 4 Task 11)

Task feedback under a check (checks/formReportChecks). Names in quotes are examples; F, S, X are the form, source and field.
- No form on the task's table or query (NO_FORM): There is no form based on tblMembers yet. Create one with the Form Wizard.
- No report on the task's table or query (NO_REPORT): There is no report based on tblBooks yet. Create one with the Report Wizard.
- The task names a form or report that is not saved: There's no saved form called 'frmX'. / There's no saved report called 'rptX'.
- The named form or report is on another source: The form F is based on tblBooks. It should be based on tblMembers. (same for "The report R ...")
- Form, a field has no bound control: The form F has no control for the Year field.
- Form, fields out of order: On the form F the fields should be in this order: FirstName, Surname, Year.
- Form, wrong control kind: On the form F, Genre should be a combo box. (a text box / a check box / a label)
- Form, a label is missing: The Form Header of F has no label saying "Member details". (The Detail / The Form Footer; with no section: The form F has no label saying "...")
- Form, default view: The form F should show one record at a time (Default View: Single Form). Use the Columnar layout. / The form F should show many records at once (Default View: Continuous Forms). Use the Tabular layout.
- Form, formatting: On the form F, "Add a book" should be bold. / On the form F, make "Add a book" at least 20 point: its Font Size is 16. (or "is not set.") / On the form F, Price should be right-aligned. (left-aligned / centred); no such control: The form F has no control for "Add a book".
- Report, no group: The report R has no group on Genre. Add one in Group, Sort, and Total.
- Report, group at the wrong level: In R, Genre should be grouping level 1.
- Report, group direction: The Genre group of R should be sorted Ascending.
- Report, group header or footer off: The Genre group of R should have a Group Header. / The Genre group of R should have a Group Footer.
- Report, sort (grouped report): Inside each group, R should be sorted by Title (Ascending). Add a sort in Group, Sort, and Total.
- Report, sort (no groups): The report R should be sorted by Title (Ascending). Add a sort in Group, Sort, and Total.
- Report, title: The Report Header of R has no title saying "Books by genre".
- Report, a total missing from its band: The Group Footer for Genre should show the Sum of Price. / The Report Footer should show a Count of the records. (the Average / Minimum / Maximum of X; a Count of X)
- Report, label for a calculated text box missing: R has no label saying "Price inc VAT".
- Report, orientation: The report R should be landscape. Choose Landscape on the Page Setup tab. (portrait / Portrait)
- Report, wider than the page: Some controls on R go past the right edge of the page. Make them narrower or move them left so the report fits the page.
- Report result, a wrong group total on the visible data: The total for Genre 'Sci-Fi' should be 49.47 but your report shows 48.47.
- Report result, a wrong Report Footer value on the visible data: The Count in the Report Footer should be 40 but your report shows 36. (other totals: The total in the Report Footer should be ...)
- Report result, a total shows #Error: The Group Footer for Genre shows #Error instead of the Sum of Price. followed by the reason the engine gave
- Report result, a total shows text that is not a number: The Group Footer for Genre shows "abc" instead of the Sum of Price.
- Report result, right on the visible data only (REPORT_WORKS_ONLY_ON_VISIBLE): Your report's totals are right for this data, but not for other data. Check each total is worked out by Access, for example =Sum([Price]), and not typed in. (Only for a typed-in total.)
- Report result, a real =Count([X]) right on the visible data only (COUNT_OF_FIELD_MISSES_NULLS; X is the pupil's own field): =Count([Price]) counts only the records that have a Price, so it gives the wrong number when a Price is missing. To count every record, use =Count(*).
- Report result, any other real total right on the visible data only (TOTAL_WRONG_ON_OTHER_DATA): The Report Footer works out a total, but it gives the wrong answer on other data. Check its Control Source: it should show a Count of the records. (The Group Footer for Genre ...; the Sum of Price ...)
- Report result, calculated text box wrong: The Detail section of R has no text box showing =[Price]*1.2. / (right on the visible data only) The calculated text box on R is right for this data, but not for other data. Check it shows =[Price]*1.2.
- Report result, the checker could not build or compare (unsure, "couldn't check"): Couldn't check this report: <reason> (reasons include: the data has no group 'Sci-Fi'. / the total was not printed. / the expected value 'x' is not a number. / an engine message)
- Report pass messages: The report R is set up correctly. / The totals on R are right. Form pass message: The form F is set up correctly.
- Misconception typed-total: A number typed into a report stays the same when the data changes. Use a calculated text box such as =Sum([Price]) so Access works the total out.
- Misconception total-in-wrong-band: A total works out the rows of the section it is in (in the Detail section, just one record). Put a total for each group in the Group Footer and a total for the whole report in the Report Footer.
- Misconception group-without-header: A group needs a Group Header to show which group the records below it belong to. In Group, Sort, and Total, choose 'with a header section'.
- Misconception no-sort-after-group: Grouping puts the groups in order, but not the records inside each group. Add a sort under the group in Group, Sort, and Total.
- Task 17 record check (failMessage): tblBooks has no record of The Clockwork Garden by Mina Okafor, Sci-Fi, £8.99. Check each value you typed in the form.

### Table Design

- Switch an unsaved table design to Datasheet view (ui/design/TableDesign canSwitchView, Yes/No): You must save the table first. Do you want to save it now?
- Save a table design with no fields (ui/design/TableDesign): You must add at least one field.
- Field name already used in the table, case-insensitive (ui/design/TableDesign): Field names must be unique.
- Field name cleared on a row that had a name (ui/design/TableDesign): You must enter a field name.
- Field name over 64 characters (ui/design/TableDesign): A field name can be no longer than 64 characters.
- Field name with a forbidden character (ui/design/TableDesign): A field name cannot contain a period (.), exclamation mark (!), square brackets ([ ]) or a grave accent (`).
- Save an existing table design that would lose data (ui/design/TableDesign, Yes/No; each planDesign warning on its own bullet line without its own "Some data may be lost." start): Some data may be lost. / • <warning> / Do you want to continue anyway?
- Delete a field that holds data (planDesign warning): You are about to permanently delete the field 'X' and all the data in it.
- Delete a field that is in a relationship (planDesign blocker): The field 'X' is part of a relationship. Delete the relationship first.
- Shrink a field size so values are cut off or removed (planDesign warning): Some data may be lost. The size of the field 'X' is smaller than before, so N value(s) will be cut off or removed.
- Change a field's data type and some values can't be converted (planDesign warning): Some data may be lost. N value(s) in 'X' can't be converted to <type name> and will be deleted.
- Change a field to or from AutoNumber while the table has records (planDesign blocker): The field 'X' can't be changed to or from AutoNumber while the table has records.
- Design change for a table that does not exist (planDesign/applyDesign; defensive): The table 'X' does not exist.
- Save As box for a new table (ui/SaveAsDialog; title, label, buttons): Save As / Table Name: / OK, Cancel
- Table Design contextual ribbon tab (ui/design/TableDesign): tab "Table Design"; group "Views" with "View"; group "Tools" with "Primary Key", "Insert Rows", "Delete Rows"
- Table Design row selector right-click menu (ui/design/TableDesign; accessible name "Field"): Primary Key / Insert Rows / Delete Rows
- Table Design grid (ui/design/TableDesign): accessible name "Fields of <table>"; column headers "Field Name", "Data Type"; data type names Short Text, Long Text, Number, Currency, Date/Time, Yes/No, AutoNumber; screen-reader text "Primary key" on a key row's selector
- Table Design lower pane title, also its accessible name (ui/design/TableDesign; Access's own label): Field Properties
- Table Design keyboard shortcuts, exposed only as aria-keyshortcuts (ui/design/TableDesign): Shift+Space selects the current row; Shift+ArrowUp/Down extends the selection; Shift+F10 or the Menu key opens the row menu; Ctrl+S saves; Tab from a Field Name goes to that row's Data Type

### Datasheet

- Edit an AutoNumber field in a record (records/updateRecord): You can't change this field because it is an AutoNumber.
- Primary key field left blank (records/insertRecord, updateRecord): Index or primary key cannot contain a Null value.
- Record operation on a table that does not exist (records/insertRecord, updateRecord, deleteRecord; defensive): The table 'X' does not exist.
- Record operation on a field that does not exist (records/validateField, updateRecord; defensive): The field 'F' does not exist in 'T'.
- Update or delete a record number that does not exist (records/updateRecord, deleteRecord; defensive): The record N does not exist in 'T'.
- Save a record that was deleted (or replaced, e.g. by a cascade) after editing it began (ui/datasheet/Datasheet; the edit is dropped): The record was changed or deleted after you started editing it.
- Datasheet column header menu button, accessible name (ui/datasheet/Datasheet; the button shows ▾): Sort options for <field>
- Datasheet sort menu, accessible name (ui/datasheet/Datasheet): Sort <field>
- Datasheet column sort menu items (ui/datasheet/Datasheet; wording from the plan): Sort A to Z / Sort Z to A
- Datasheet record selector right-click menu item (ui/datasheet/Datasheet; Access's own label): Delete Record
- Datasheet record selector right-click menu, accessible name (ui/datasheet/Datasheet): Record
- Datasheet keyboard shortcuts, exposed only as aria-keyshortcuts (no visible text; ui/datasheet/Datasheet): Alt+ArrowDown opens the current column's sort menu; Shift+Space selects the current record; Shift+F10 or the Menu key opens the record menu (Delete Record) once a record is selected

### Relationships

- Add a relationship on a field pair that already has one (relationships/addRelationship): A relationship between these fields already exists.
- Relationship on a table or field that does not exist (relationships/addRelationship; defensive): The table 'X' does not exist. / The field 'F' does not exist in 'T'.
- Edit or delete a relationship id that does not exist (relationships/editRelationship, deleteRelationship; defensive): The relationship 'ID' does not exist.
- Relationships contextual ribbon tab (ui/relationships/RelationshipsWindow): tab "Relationship Design"; group "Relationships" with "Show Table", "Edit Relationships"
- Relationship line, accessible name (ui/relationships/RelationshipsWindow): Relationship between <oneTable>.<oneField> and <manyTable>.<manyField>
- Relationships window table box field list, accessible name (ui/relationships/RelationshipsWindow; the box itself is named by the table): <table> fields
- Relationships window key field marker, screen-reader text (ui/relationships/RelationshipsWindow): Primary key
- Relationships window SVG layer, accessible name (ui/relationships/RelationshipsWindow): Relationship lines
- Show Table box (ui/relationships/ShowTableDialog; title, list heading/name, buttons): Show Table / Tables / Add, Close
- Edit Relationships box (ui/relationships/EditRelationshipsDialog): title "Edit Relationships"; column headings "Table/Query:", "Related Table/Query:"; field list names "Table/Query field", "Related Table/Query field" (screen-reader only); "Enforce Referential Integrity", "Cascade Update Related Fields", "Cascade Delete Related Records"; "Relationship Type:" with "One-To-One" / "One-To-Many"; buttons "Create" (new) or "OK" (existing), "Cancel"
- Edit Relationships with the same table chosen on both sides (ui/relationships/EditRelationshipsDialog; shown in the box, Create/OK disabled): Choose two different tables.
- Relationships window keyboard shortcuts, exposed only as aria-keyshortcuts (ui/relationships/RelationshipsWindow): arrow keys move a focused table box (10px, Shift for 1px); Enter on a field opens Edit Relationships with that field and the next shown table; Enter on a line edits it; Delete removes the selected line

### Query Design

- Join fields of different data types in Query Design (ui/query/QueryDesign; drag or Join to Field box; Plan 1 type-mismatch wording): You can't join fields of different data types.
- Delete a join line in Query Design (ui/query/QueryDesign; double-click or Delete on the line, Yes/No): Are you sure you want to delete the join?
- Save a query that uses itself as a source, directly or through another query (workspace/queries saveQuery; defensive, Show Table never offers such a query): Circular reference caused by 'Q'.
- Save a query whose source table or query no longer exists (workspace/queries saveQuery; modelled on Access's compile message, check the exact text): Cannot find the input table or query 'X'.
- Save As box for a new query (ui/query/QueryDesign via ui/SaveAsDialog; title, label, buttons): Save As / Query Name: / OK, Cancel
- Query Design contextual ribbon tab (ui/query/QueryDesign): tab "Query Design"; group "Results" with "View" (menu: Datasheet View, Design View, SQL View) and "Run"; group "Query Setup" with "Show Table", "Insert Columns", "Delete Columns"; group "Show/Hide" with "Totals"
- Show Table box for queries (ui/query/ShowTableDialog; title, tabs, list names, buttons): Show Table / Tables, Queries, Both / Add, Close
- Query design grid (ui/query/QueryGrid): accessible name "Query design grid"; row labels "Field:", "Table:", "Total:", "Sort:", "Show:", "Criteria:", "or:" (further or rows have no label; screen-reader name "or"); column selectors named "Column 1", "Column 2"…; cell names "Field", "Table", "Total", "Sort", "Show", "Criteria", "or"
- Query design grid dropdowns (ui/query/QueryGrid): Sort "(not sorted)", "Ascending", "Descending"; Total "Group By", "Sum", "Avg", "Min", "Max", "Count", "Where"; the Field list's accessible name "Field list" and its ▾ button "Show field list"
- Query design grid column menu (ui/query/QueryDesign; right-click or Shift+F10 on a column selector; accessible name "Column"): Insert Columns / Delete Columns
- Query Design source box field menu (ui/query/QueryDesign; right-click or Shift+F10 on a field; accessible name "<table>.<field>"): Add to Grid / Join to Field…
- Join to Field box (ui/query/JoinDialog; keyboard route to a join): title "Join to Field"; label "Join <table>.<field> to:"; buttons OK, Cancel
- Query Design join line, accessible name (ui/query/QueryDesign; the SVG layer is "Join lines"): Join between <table>.<field> and <table>.<field>
- Query Design keyboard shortcuts, exposed only as aria-keyshortcuts (ui/query/QueryDesign, QueryGrid): Enter on a field adds it to the grid; Shift+F10 on a field opens its menu; Delete on a focused source box removes it; arrow keys move a focused box (10px, Shift for 1px); Delete on a focused join line deletes it; on a column selector Delete deletes the column, Insert inserts one, Ctrl+ArrowLeft/Right moves it, ArrowLeft/Right selects the next one, Shift+F10 opens the column menu; ArrowDown (or Alt+ArrowDown) in a Field cell opens the field list; Ctrl+S saves; Ctrl+Enter runs the query

### Running queries

- A query fails at run time for a reason Plan 1 has no Access wording for (workspace/queryRun executeQuery; an unknown function instead gives Access's "Undefined function 'X' in expression."): The query could not be run.
- Enter Parameter Value box (ui/query/ParameterDialog): all the prompts in one box, each prompt text as the label of its own box, in order of first appearance, buttons OK, Cancel (Access asks one prompt per box, one after another). Check Access.
- Query results datasheet (ui/query/QueryResults): grid accessible name is the query name; record selectors named "Record 1", "Record 2"…; navigator "Record: <n> of <count>" ("Record: 0 of 0" with no rows); a Yes/No column shows read-only check boxes named after the column
- Query results keyboard (ui/query/QueryResults): arrow keys, Home/End, Ctrl+Home/End, PageUp/PageDown (10 rows), Tab/Shift+Tab move the current cell; Ctrl+S saves an unsaved query draft (Save As "Query Name" for a new one)
- Refreshing a parameter query's results (ui/query/QueryResults): when the datasheet is shown again after the data changed, it re-runs with the answers already given instead of asking again (Access asks again on Refresh/Requery). Check Access.
- SQL view (ui/query/SqlView): read-only box, accessible name "SQL"; a query that does not compile shows its message in the box instead of SQL

### Saving and progress files

- Storage failure (storage/idb): Couldn't save your work in this browser's storage (<reason>). Same pattern for "load your saved work", "save your progress", "remove saved work", "open storage".
- Import, not a progress file (storage/exportImport): That file isn't a progress file. It couldn't be read as saved data.
- Import, JSON but not an object (storage/exportImport): That file isn't a progress file from this app.
- Import, another app's file (storage/exportImport): That file is from another app, not from Database Practice, so it was not imported.
- Import, newer version (storage/schema): That progress was saved by a newer version of this app. Update the app, then try again.
- Import, different task set (storage/schema): That progress is for a different set of tasks, so it cannot be used here.
- Import, wrong shape (storage/schema): That file is damaged or incomplete, so it can't be used.

### Task sidebar

- Header (ui/tasks/TaskSidebar): "Task N of 15" and progress "3 of 15 done"; task list items read "Task 2: Set the primary key" (", done" added for screen readers when passed, a ✓ shown).
- Buttons (ui/tasks/TaskSidebar): Check, Hint, Reset task, More; the More menu has Export progress, Import progress…, Reset everything. Collapse toggle: "Hide task sidebar" / "Show task sidebar" (the rail shows "Task N").
- Hint count (ui/tasks/TaskSidebar): Hint 2 of 3
- Loading (ui/tasks/TaskProvider): Loading your work…
- While checking (ui/tasks/TaskSidebar): Checking…
- Check with an unsaved design (ui/tasks/TaskProvider): Save your work first, then press Check.
- Check summary (ui/tasks/CheckResults): All checks passed ✓ / N of M checks passed; with any unsure result also: Some parts couldn't be checked.
- Unsure check (ui/tasks/CheckResults): We couldn't check this part: <reason> (not when the checks could not run at all: "Something went wrong while checking this task. Your work is safe — try Check again." is shown on its own)
- Misconception lines under a failing check (ui/tasks/CheckResults): only those whose text differs from the check's own message (the "only works on the data you can see" message is no longer shown twice)
- Result marks (ui/tasks/CheckResults, read by screen readers): Passed (✓), Not yet (✗), Couldn't check (?)
- Switching task with an unsaved design (ui/tasks/TaskProvider, Yes/No): You have unsaved changes in this task. Switch anyway?
- Reset task (ui/tasks/TaskProvider, Yes/Cancel): Reset this task? Your changes to this task will be lost.
- Reset everything (ui/tasks/TaskProvider, Yes/Cancel): Reset everything? Your work and progress in every task will be lost.
- Import over existing progress (ui/tasks/TaskProvider, Yes/Cancel): Replace your current progress with the progress in this file? Your current work will be lost.
- Import done (ui/tasks/TaskProvider): Progress imported.
- Import refused (ui/tasks/TaskProvider): Progress not imported. <reason from the list above>
- Storage unavailable banner (ui/tasks/TaskProvider): Your progress can't be saved in this browser (private browsing?). Use Export progress to keep your work. Also shown when the saved work can't be read at start-up (nothing is then saved over it).
- Open in another tab banner (ui/tasks/TaskProvider, in the tab that opened second; that tab saves nothing): Database Practice is open in another tab. Changes in this tab won't be saved — use the other tab.
- Collapsed sidebar with a warning (ui/tasks/TaskSidebar): the rail shows a red "!" (hidden from screen readers); the warning text itself is still read out by screen readers.
- Leaving or reloading the page while a change is still being saved (ui/tasks/TaskProvider beforeunload): (browser's own "Leave site?" wording)
- Save failed warning (ui/tasks/TaskProvider): We couldn't save your latest changes.
- Export file name (ui/tasks/TaskProvider): database-practice-progress.json
- Accessible names (ui/Shell, ui/tasks): the sidebar region "Task sidebar"; the task list "Tasks"; the results list "Check results"; the hidden file box behind Import progress… "Import progress file"; the menu button "More" (it says whether its menu is open). Checking…, the save-first message and the results are read out from one results area (a status region). The task layer's questions use the app's message box, titled "Database Practice".
- Check, Reset task and Export progress first finish the cell being typed (ui/tasks/TaskProvider). If that value is refused, the field's own message shows (for example "The value you entered isn't valid for this field.") and nothing else happens: no question, no reset, no file.
- Check feedback (src/checks, the messages under each check): drafted by the checker, not by the sidebar. Every message a prepared wrong answer gets is listed, task by task, in task-content-for-review.md (generated). The row and column counts read "returned 1 row" / "shows 1 column" in the singular.

### Lesson content validation and sanitising (Plan 5 Task 1, shown to the MCP client)

Each validator message comes with the path of the value at fault (for example `exercise.successCriteria[2].text`); `<…>` marks a value filled in.

- Not an object (src/content/validate): Expected an object ({ … }).
- Missing field (src/content/validate): Required field is missing.
- Unknown field (src/content/validate): Unknown field "<key>": remove it. Allowed fields here: <field, field, …>.
- Not text (src/content/validate): Expected text (a string).
- Text length (src/content/validate): Must be <min>–<max> characters after trimming spaces (it has <n>).
- Text too long (src/content/validate, summary and lesson body): Must be at most <max> characters (it has <n>).
- Bad id (src/content/validate): Must be a slug: lowercase letters a–z, digits and hyphens, starting with a letter or digit, at most 64 characters (got "<value>").
- Not a number (src/content/validate): Expected a finite number.
- Bad revision (src/content/validate): Expected a whole number of 0 or more.
- Bad status (src/content/validate): Must be "draft" or "published".
- Not true/false (src/content/validate): Expected true or false.
- Not a list (src/content/validate): Expected a list ([ … ]).
- Too many items (src/content/validate): At most <max> items allowed (it has <n>).
- Duplicate id (src/content/validate): Duplicate id "<id>": every <criterion|check> id in this lesson must be different.
- Criterion without checks (src/content/validate): Add at least one check, or make this a self-check criterion with "selfCheck": true.
- Bad selfCheck (src/content/validate): "selfCheck" must be true; leave it out for a criterion decided by checks.
- Self-check with checks (src/content/validate): A self-check criterion has no checks: remove "checks" or remove "selfCheck".
- Id differs from where the file is stored (src/content/validate): Must be "<expected>" (where this file is stored), got "<value>".
- Removed from lesson HTML (src/content/sanitize, the `removed` list): "<tag> element" (its text is kept, except for script, style, svg, math, iframe, object, embed, form controls and similar, which go with their content); "<b> changed to <strong>" (also <i> to <em>, <h1> to <h2>, <h5>/<h6> to <h4>); "<name> attribute"; "comment"; "CDATA section"; "link href not allowed: <value>"; "link href not allowed: <value> (spaces or control characters inside)"; "link href too long: <value> (at most 2000 characters)"; "target attribute not allowed: <value>"; "img src not allowed: <value>"; "img src too long: <value> (at most 2000 characters)"; "<caption> changed to <p> before the table"; "… and <n> more" (the list stops at 50 entries); "image too large: use add_image (a data: image may have at most 50000 characters; this one has <n>)"; "<width|height> attribute not allowed: <value>"; "<img> element without an allowed src"; "class token not allowed: <token>" (only class names starting "lesson-" are kept); "class token dropped: <token> (at most 8 class names)"; "class attribute too long: <value> (at most 200 characters)". Values are cut to 60 characters (…) and control characters shown as \uXXXX.
- Reserved id (src/content/validate): "<id>" is a reserved word: choose another id.
- Not plain JSON inside checks, start objects or the example (src/content/validate): Expected plain JSON data (text, numbers, true/false, null, lists and objects).
- Reserved key inside checks, start objects or the example (src/content/validate): The key "<key>" is not allowed: rename it.
- Data nested too deep (src/content/validate): Nested more than 64 levels deep.
- Lesson HTML not text (src/content/sanitize, `error`): Lesson text must be text.
- No DOM to clean with (src/content/sanitize, `error`): The lesson text cannot be cleaned here: no DOM is available (in Node, pass { window } from jsdom).
- No usable DOM (src/content/sanitize, `error`): This environment's DOM can't be used for sanitising.
- Lesson HTML too long (src/content/sanitize, `error`): The text is too long: it has <n> characters; the limit is 102400.
- Too many tags (src/content/sanitize, `error`): The text is too complicated: it has more than 2000 tags (opening and closing).
- Too many tags in the result (src/content/sanitize, `error`): The text is too complicated: it would make more than 2000 tags (each stray </p> or </br> makes a new element).
- Unclosed formatting tags re-opened (src/content/sanitize, `error`): The text is too complicated: too many unclosed formatting tags (<em>, <b> …). Close each one, e.g. <em>text</em>.
- Output longer than the input limit (src/content/sanitize, `error`; same wording as the Task 4 tool message): The text is too long after cleaning (<n> characters; the limit is 102,400). Shorten it.
- Deep content (src/content/sanitize, `error`): The text is too complicated: too much of it is inside deeply nested elements. Use fewer levels of nesting (close each element when it ends).
- Nested too deep (src/content/sanitize, `error`): The text is too complicated: it has more than 100 nested or unclosed elements.
- Too many removals (src/content/sanitize, `error`): The text is too complicated: it has more than 200 tags that are removed with their content (script, style, svg, form controls …).
- Too many attributes (src/content/sanitize, `error`; also given when a stray "<" before text looks like a tag with many attributes): The text is too complicated: a tag has more than 100 attributes. If you meant a less-than sign, write &lt;.
- Long run inside '<…>' (src/content/sanitize, `error`; the state-independent backstop found more than 200 words or attributes between a "<" and the next ">" that the tokenizer does not read as one tag): The text is too complicated: it has a very long run of words or attributes between a "<" and the next ">" (more than 200). If you pasted a page with a "<" sign in its text, write &lt; instead; otherwise remove very long attribute lists.
- Too many images (src/content/sanitize, `error`): The text has more than 100 images.
- Nothing left after cleaning, nothing reported (src/content/sanitize, `error`): Nothing could be kept from this text.
- Cleaning does not settle (src/content/sanitize, `error`): The text could not be made safe: it changes each time it is cleaned.
- Too complicated after parsing, output too large, or an internal failure while cleaning (src/content/sanitize, `error`): The text is too complicated to be saved safely. Make it simpler.
- Lesson text limits (guide text for the MCP client, Task 4/6): Lesson text (bodyHtml) may be up to 100 KB (102400 characters), with at most 2000 tags counting opening and closing tags (about 1000 elements; a 6 × 20 table is about 300 tags), at most 100 nested or unclosed elements (close every <p>, <li> and <td>; a table cell counts 4 levels: table, tbody, tr, td), little text deep inside nested elements (nesting work: each tag and entity adds its depth, at most 40000), at most 100 images, at most 200 tags removed with their content (script, style, svg, form controls), at most 100 attributes on a tag, and links of at most 2000 characters with no spaces inside. <b>, <i>, <h1>, <h5> and <h6> become <strong>, <em>, <h2>, <h4> and <h4>; other unusable tags (div-like wrappers, <font>, <center>, Word's <o:p>) are removed but keep their text. Close every formatting tag (<em>text</em>): one left open is re-opened in every later block. Every "<" followed by a letter, "/", "!" or "?" counts as a tag, even inside comments or attribute values: write "&lt;" for a literal "<". Pictures over 50000 characters as data: URIs must be added with add_image. Class names must start "lesson-" (at most 8 per element, 200 characters).

### Lesson checks, scenarios, compiling and validate_lesson (Plan 5 Task 2, shown to the MCP client)

Check and start errors come with a path (for example `exercise.successCriteria[0].checks[1].expect.type`); `validate_lesson` problems and warnings are single sentences (warnings are prefixed with their path). `<…>` marks a value filled in.

- Blank name in a check (src/content/validate): Must not be empty.
- Not one of the allowed values (src/content/validate): Must be one of "<a>", "<b>", … (got <value>).
- Unknown check kind (src/content/validate): Unknown check kind "<kind>". Use one of: <kind, kind, …> (describe_check_kinds explains each).
- Field the compiler fills in (src/content/validate): Remove "<referenceModel|visible|hidden>": it is filled in from the lesson's scenario when the lesson is compiled.
- Empty list (src/content/validate): Give at least one item.
- Bad count (src/content/validate): Expected a whole number of <min> or more.
- Bad size (src/content/validate): Expected a number greater than 0.
- Bad height (src/content/validate): Expected a number of 0 or more.
- Bad match value (src/content/validate): Expected text, a number, true/false or null.
- Bad parameter value (src/content/validate): Expected text or a number.
- Empty match (src/content/validate): Give at least one field to match.
- Validation rule check without samples (src/content/validate): Give at least one value in "shouldPass" or "shouldFail".
- Bad field size (src/content/validate): Expected a whole number of characters from 1 to 255, or one of "Byte", "Integer", "LongInteger", "Single", "Double".
- Bad total band (src/content/validate): Expected "reportFooter" or { "groupFooter": <group level, 0 = outermost> }.
- Group Footer total without its group (src/content/validate): A Group Footer total needs "groupKey": the group's value as the report prints it (for example "Sci-Fi").
- Calculated check without result (src/content/validate): A "calculated" check needs "result" so the report can be built on the data: add "result": { "totals": [] }.
- fitsPage not true (src/content/validate): "fitsPage" can only be true; leave it out otherwise.
- Report bands not matching the groups (src/content/validate): Must have one entry per group (<n>); use null for a group without this band.
- Scenario "library" (src/content/scenarios, list_scenarios): School library. A school library with 40 books (tblBooks), 40 members (tblMembers) and 50 loans (tblLoans). Every table has a primary key and the loans are linked to books and members by relationships that enforce referential integrity.
- Scenario "library-no-keys" (src/content/scenarios, list_scenarios): School library without keys. The same school library (tblBooks, tblMembers, tblLoans and their data) with no primary keys and no relationships, for lessons where pupils set primary keys and create relationships themselves.
- Unknown scenario (src/content/scenarios): Unknown scenario "<id>". Use one of: <id, id, …> (list_scenarios describes them).
- Unknown table in start.tables (src/content/scenarios): The scenario has no table called "<name>". Its tables are: <table, table, …>.
- Duplicate object name in the start (src/content/scenarios): There is already a saved query, form or report called "<name>" in the starting database: give each one a different name.
- Saved query does not compile (src/content/scenarios): The saved query "<name>" does not work in the starting database: <Access's error message>
- Form does not fit its source (src/content/scenarios): The form "<name>" does not fit the starting database: <formSourceProblem message>
- Report does not fit its source (src/content/scenarios): The report "<name>" does not fit the starting database: <reportSourceProblem message>
- Start could not be made (src/content/scenarios): The starting database could not be made: <error>
- Warning, table not in the start (src/content/compile): The table "<table>" is not in the starting database: this is fine only if the pupil creates it.
- Warning, field not in the start (src/content/compile): The table "<table>" in the starting database has no field "<field>": this is fine only if the pupil adds it.
- Warning, form/report source not in the start (src/content/compile): There is no table or saved query called "<name>" in the starting database: this is fine only if the pupil creates it.
- Compiler failure (src/content/compile): The lesson could not be compiled: <error>
- Only self-check criteria (src/content/validateLesson): Add at least one success criterion with checks: with only self-check criteria the exercise can never be marked.
- Criterion passes at the start (src/content/validateLesson): Criterion "<id>" already passes before the pupil does anything: change its checks or the starting database so that it fails at the start.
- Check unsure at the start (src/content/validateLesson): Criterion "<id>", check <n> can't be checked at the start. The pupil would be told: "<check message>"
- Warning, one check of a several-check criterion already passes at the start (src/content/validateLesson): Criterion "<id>", check <n> already passes at the start.
- No model answer (src/content/validateLesson): There is no model answer: add a model answer with set_example_solution so the checks can be tried. A lesson cannot be published without one.
- Model answer not a database (src/content/validateLesson): The model answer is not a database: it needs "model" (with "tables", "relationships" and "queries" lists of objects) and "data" (a list of records for each table).
- Model answer too big (src/content/validateLesson): The model answer has <n> records; the limit is 5000.
- Model answer data for a table it does not have (src/content/validateLesson): The model answer has data for "<name>", which is not a table in its model.
- Model answer's database does not build (src/content/validateLesson): The model answer's database could not be built: <error>
- Criterion fails with the model answer (src/content/validateLesson): Criterion "<id>" fails with the model answer. The pupil would be told: "<check message>"
- Right on the visible data only, hard-coded (src/content/validateLesson; a key-value list in the reference or the model answer's query, or a typed-in report total): Criterion "<id>": the model answer and the reference agree on the visible data but not on the hidden data, so one of them only works for the visible rows (a hard-coded list of IDs or a typed-in total).
- Right on the visible data only, other causes (src/content/validateLesson): Criterion "<id>": the reference or the model answer is wrong on the hidden data (a hidden row such as <row as JSON> is only in <the reference result|the model answer's result>). Without a row to show: … (a hidden row such as one with a missing value, a different case or a boundary value breaks it).
- Check unsure with the model answer (src/content/validateLesson): Criterion "<id>", check <n> can't be checked with the model answer. The pupil would be told: "<check message>"
- Reference uses a table or field the exercise creates (src/content/validateLesson, replaces the SQL errors and the pupil-voiced message): Criterion "<id>", check <n>: <the reference query | the reference SQL of total <k>> uses the <table|field> "<name>", which is not in the starting database. A <query|report> check can only use tables and fields that exist at the start; this lesson's exercise creates <name>. Put the creation in a different lesson or check the table design with tableExists/field/primaryKey checks instead.
- Empty reference on the visible data (src/content/validateLesson, unless "allowEmptyResult": true): Criterion "<id>", check <n>: The reference query returns no rows on the visible data, so a pupil query that finds nothing would pass. Check the criteria in referenceSql.
- Warning, empty reference on the hidden data only (src/content/validateLesson): Criterion "<id>", check <n>: The reference query returns no rows on the hidden data. Check that this is intended (set "allowEmptyResult": true if it is).
- Warning, reference returns every record (src/content/validateLesson, unless "allowAllRows": true): Criterion "<id>", check <n>: the reference query returns every record of <table>, so a query that selects everything would pass. Add criteria, or set "allowAllRows": true if that is intended.
- Reference SQL lint (src/content/validateLesson): Criterion "<id>", check <n>: <the reference SQL | the reference SQL of total <k>> uses <date(|datetime(|strftime(|'now'>; use ACC_DATE() or ACC_NOW() instead (SQLite's own date functions use UTC, not local time). / … uses ROUND(; use ACC_ROUND(x, n) instead (Access rounds halves to even). / … column "<select item>" is a comparison: booleans must be -1/0: write -(Price > 10) or a CASE.
- Warning, relationships true but a key they need is removed (src/content/scenarios): relationships is true, but the relationship <one>.<field> – <many>.<field> needs the primary key of <one>, which this start removes, so the pupil starts without it.
- Warning, relationships true on a scenario without keys (src/content/scenarios): relationships is true, but the scenario "<id>" has no relationships (its tables have no primary keys), so the pupil starts without any.
- Scenario without data (src/content/compile; cannot happen with the built-in scenarios): The scenario "<id>" has no data.
- describe_check_kinds additions (src/content/describe): query and report purposes end "Query and report checks run against the lesson's START database plus the data: they can only use tables and fields that exist at the start. A lesson that makes the pupil create a table cannot also check a query on it."; query fields allowEmptyResult ("Optional, lesson-only. true if the right answer really is no rows (otherwise an empty reference result is a problem).") and allowAllRows ("Optional, lesson-only. true if the right answer really is every record of the table (otherwise validate_lesson warns)."); allowKeyLiterals ("Optional, lesson-only. true if the reference may pick records by ID numbers (BookID IN (5, 6)); otherwise that is a problem, because the hidden data has different IDs.").
- Reference picks records by ID numbers (src/content/validateLesson, unless "allowKeyLiterals": true): Criterion "<id>", check <n>: <The reference query | The reference SQL of total <k>> picks records by their ID numbers (<SQL as written, e.g. BookID IN (5,6,7,8)>), but the hidden data has different IDs, so a correct pupil answer would be marked wrong. Describe the records by their values instead, e.g. Genre = 'Sci-Fi'.
- Model answer's query picks records by ID numbers while the reference does not (src/content/validateLesson, unless "allowKeyLiterals": true): Criterion "<id>", check <n>: The model answer's query picks records by ID numbers (<Field>: <criterion>, …); a pupil who describes the records by their values would be marked wrong when the hidden data has different IDs. Describe the records by their values instead.
- Result depends on the ID numbers, found by moving every ID (src/content/validateLesson, query checks unless "allowKeyLiterals": true): Criterion "<id>", check <n>: The reference query returns different records when the ID numbers are different (it probably picks records by their ID numbers), but the hidden data has different IDs, so a correct pupil answer would be marked wrong. Describe the records by their values instead. If picking by ID number is really what you want, set "allowKeyLiterals": true on this check.
- The same for a report total (report checks have no "allowKeyLiterals"): Criterion "<id>", check <n>: The reference SQL of total <k> gives a different total when the ID numbers are different (it probably picks records by their ID numbers), but the hidden data has different IDs, so a correct pupil answer would be marked wrong. Describe the records by their values instead (for example WHERE Genre = 'Sci-Fi'), or total every record the report shows. A report total cannot pick records by ID number: if that is really what you want, use a query check instead.
- Warning, the same with LIMIT and random() or a sort that can tie (src/content/validateLesson): Criterion "<id>", check <n>: The reference query returns different records when the ID numbers are different; it uses LIMIT with random() or a sort that can tie, so this may only be the order of tied rows. Check it does not pick records by their ID numbers. If picking by ID number is really what you want, set "allowKeyLiterals": true on this check. (For a report total: "… gives a different total when …", ending "A report total cannot pick records by ID number: if that is really what you want, use a query check instead.")
- Model answer's result depends on the ID numbers, found by moving every ID (src/content/validateLesson, unless "allowKeyLiterals": true): Criterion "<id>", check <n>: The model answer's query returns different records when the ID numbers are different (it probably picks records by their ID numbers); a pupil who describes the records by their values would be marked wrong when the hidden data has different IDs. Describe the records by their values instead. If picking by ID number is really what you want, set "allowKeyLiterals": true on this check.
- Warning, the ID-shift test could not run (src/content/validateLesson): Criterion "<id>", check <n>: could not run the ID-shift test: <error>
- Warning, the model answer's query picks records by ID numbers and so does the reference (src/content/validateLesson): Criterion "<id>", check <n>: the model answer's query picks records by their ID numbers (<Field>: <criterion>), but the hidden data has different IDs, so it only works for the visible rows.
- Hint after a reference SQL error naming a table or field the start lacks and no check names (src/content/validateLesson): Criterion "<id>", check <n>: if this lesson's exercise creates "<name>", note that <query|report> checks only see the start database (see describe_check_kinds); otherwise check the spelling.
- Warning, withoutKeys table left out by tables (src/content/scenarios): withoutKeys names "<table>", which is not in the start's tables list, so it has no effect.
- Scenario data would not load (src/content/validateLesson): Criterion "<id>", check <n>: the scenario's <visible|hidden> data could not be loaded: <error>
- Reference SQL error (src/content/validateLesson): Criterion "<id>", check <n>: <the reference SQL | the reference SQL of total <k>> does not run on the <visible|hidden> data: <SQLite error>
- Total's reference SQL gives no rows (src/content/validateLesson): Criterion "<id>", check <n>: the reference SQL of total <k> gives no rows on the <visible|hidden> data; the first column of the first row is the expected total.
- Sort key not in the reference result (src/content/validateLesson): Criterion "<id>", check <n>: the sort key "<key>" is not a column of the reference result (<column, column, …>).
- Validation failure (src/content/validateLesson): The lesson could not be validated: <error>
- describe_check_kinds (src/content/describe): one purpose sentence per kind and one description per field, plus the common fields id ("Required. A short id, unique in the lesson (the compiler renames it <criterionId>/<n>)."), kind ("Required. One of the kinds below.") and failMessage ("Optional. Shown to the pupil instead of the built-in message when the check fails (not when it is unsure)."), and the reference SQL rules ("SQLite SQL run on the scenario's data: Yes/No values are -1/0, round with ACC_ROUND(x, n), today is ACC_DATE(), dates are ISO text ('2018-01-01'), add COLLATE NOCASE to text comparisons."). The full text is in src/content/describe.ts (DOCS), to be reviewed there.

### Content store (Plan 5 Task 3, mcp/store.ts, shown to the MCP client)

Errors are `{ path, message }`; `<…>` marks a value filled in. The slug and reserved-word messages repeat the Task 1 validator wording on purpose.
- Id not text (any store call taking an id): Expected text (a string).
- Id not a slug (getUnit/deleteUnit/deleteLesson): Must be a slug: lowercase letters a–z, digits and hyphens, starting with a letter or digit, at most 64 characters (got "<id>").
- Reserved word id: "<id>" is a reserved word: choose another id.
- Windows device name as an id (con, prn, aux, nul, com0–9, lpt0–9): "<id>" is a reserved device name on Windows: choose another id.
- Revision conflict (expectedRevision is not the stored revision; 0 means "must not exist yet"): "<title>" changed since you read it: the current revision is <n>. Read it again and retry.
- Unit missing (deleteUnit): Unit "<id>" does not exist.
- Lesson's unit missing (putLesson): Unit "<id>" does not exist: create it first or use an existing unit id.
- Lesson missing (deleteLesson): Lesson "<id>" does not exist.
- Lesson id used in another unit: Lesson "<id>" already exists in unit "<unitId>": lesson ids must be unique across all units.
- Lesson HTML the sanitiser changed (the store also sanitises on write): The lesson text has content that is not allowed: <what was removed, separated by "; ">. Remove it and try again.
- A store folder or file is a link (symbolic link): "<content/units/…>" is a link to somewhere outside the content folder: the store will not write there. Remove the link.
- Something else where a folder should be: "<path>" is not a folder: move it away and try again.
- Something else where a content file should be: "<path>" is not a file: move it away and try again.
- Disk error while saving: The file could not be saved (<error code>). Try again.
- Picture not bytes: Expected the picture's bytes.
- Empty picture: The picture is empty.
- Picture too large: The picture is <n.n> MB; pictures can be at most 1 MB. Make it smaller and try again.
- Not a picture (decided by the first bytes, not the name or type): This file is not a PNG, JPEG, GIF or WebP picture (HTML, SVG and other files are not allowed).
- Picture sent with the wrong type: The picture is a <PNG|JPEG|GIF|WebP> image but was sent as "<type>": send it as <image/png|image/jpeg|image/gif|image/webp>.
- Bad picture name: A picture name must be text of 1 to 255 characters without control characters.
- Picture name ending in a dot or space: A picture name cannot end with a dot or a space.
- Picture named like a Windows device: "<name>" is a reserved device name on Windows: choose another name.
- Picture cap: There are already 200 pictures, the most allowed. Delete unused files from public/lesson-assets in your repository first (pictures no lesson uses), then try again.
- Another authoring server holds the write lock for more than 5 s (mcp/store, any write): Another authoring server (for example Claude Desktop and Claude Code open on the same repository) is saving a change right now, so nothing was saved. Try again in a moment.
- Saving a NEW lesson under the id of a deleted lesson (mcp/store; create_lesson retries with a new id): The lesson id "<id>" belonged to a deleted lesson and is never reused (pupils' saved progress is kept by lesson id). Create the lesson again to get a new id.
- Saving a NEW unit under the id of a deleted unit (mcp/store; create_unit retries with a new id): The unit id "<id>" belonged to a deleted unit and is never reused. Create the unit again to get a new id.
- A new lesson id taken by another server at the same moment (mcp/store; create_lesson retries): The lesson id "<id>" was just taken by a lesson in unit "<unit id>".
- delete_lesson done, note: Pupils who worked on this lesson keep their saved progress in their browsers, but it is hidden now. The id "<id>" is retired: a new lesson never gets it (the deleted ids are listed in content/.deleted-ids.json; commit that file too).
- delete_unit done, note (no lessons): The unit id is retired: a new unit never gets it (the deleted ids are listed in content/.deleted-ids.json; commit that file too).
- delete_unit done, note (with lessons): Pupils who worked on <this lesson|these lessons> keep their saved progress in their browsers, but it is hidden now. The unit and lesson ids are retired: a new unit or lesson never gets them (the deleted ids are listed in content/.deleted-ids.json; commit that file too).
- delete_unit preview, other files in the folder (appended to the preview message): It would also delete <n> other file(s) or folder(s) in the unit's folder (listed in "wouldDelete.otherFiles"): move anything you want to keep out of content/units/<id> first.
- Different picture, same stored name (8-hex hash clash, very unlikely): A different picture already has this name. Rename the picture and try again.
- problems(), file not JSON: This file is not valid JSON, so it was skipped.
- problems(), file fails validation: This file has invalid content, so it was skipped: <path: message; … (and <n> more)>
- problems(), stored id differs from the folder or file name: id: Must be "<expected>" (where this file is stored), got "<id>".
- problems(), file over 1 MB: This file is larger than 1 MB, so it was skipped.
- problems(), a link: This is a link to somewhere outside the content folder, so it was skipped.
- problems(), a folder where a file should be: This is not a file, so it was skipped.
- problems(), a file where a folder should be: This is not a folder, so it was skipped.
- problems(), stray file in content/units: This file does not belong in the content folder, so it was ignored.
- problems(), unit folder name not an id: This folder name is not a valid unit id, so it was skipped.
- problems(), lesson file name not an id: This file name is not a valid lesson id, so it was skipped.
- problems(), unit folder without unit.json: This unit folder has no unit.json, so it was skipped.
- problems(), read error: This could not be read (<error code>), so it was skipped.
- problems(), same lesson id in two units: A lesson with this id is also in unit "<unitId>": lesson ids must be unique, so this copy was skipped.

### Authoring MCP tools (Plan 5 Task 4, mcp/tools/*.ts and mcp/guide.ts, shown to the MCP client)

Refusals are `{ errors: [{ path, message }] }` with isError; `<…>` marks a value filled in. Tool descriptions and input-field descriptions are in mcp/tools/*.ts (review them there). Store messages (above) pass through unchanged except the revision conflict.
- Bad id argument: <field>: <store id message> Use <list_units|get_unit> to see the ids.
- Unknown unit: Unit "<id>" does not exist. Use list_units to see the unit ids.
- Unknown lesson: Lesson "<id>" does not exist. Use get_unit (or list_units) to see the lesson ids.
- Revision conflict (path "revision"): "<title>" changed since you read it: the current revision is <n>. Call <get_lesson|get_unit> to read the current version, then make your change to that version (pass its revision as expectedRevision).
- Unexpected server failure: The server could not finish <tool>. It may or may not have saved the change: call <get_lesson|get_unit> to see what is stored before doing anything else.
- Lesson file too large: <The model answer|The lesson text> would make the lesson file <n> KB; a lesson file can be at most 1,024 KB. Make the model answer or the lesson smaller.
- Exercise edit of a published lesson that fails validation: This lesson is published, so its exercise can only be changed to one that still passes validation, and this change gives <n> problem(s) (listed in "report"). Nothing was saved. Fix the problems, or call unpublish_lesson first.
- Publishing a lesson with no text (also a validate_lesson problem): Add the lesson text first.
- Emptying a published lesson's text: A published lesson needs text: write the lesson text, or call unpublish_lesson first.
- New text of a published lesson with a missing or wrong-case picture (update_lesson; one per picture, nothing saved): <the missing-picture or lowercase-folder message> This lesson is published, so its pictures must exist: nothing was saved. Fix the picture (use the html that add_image returned), or call unpublish_lesson first.
- Duplicate unit title: There is already a unit called "<title>" (id "<id>"): use that unit, or choose a different title.
- Duplicate lesson title in a unit: This unit already has a lesson called "<title>" (id "<id>"): use that lesson, or choose a different title.
- Request over 4 MB: The request is too large (<n> characters; the limit is <n>). Send pictures with add_image one at a time and keep model answers small.
- update_unit with nothing to change: Nothing to change: give title and/or summary.
- Reorder, missing ids: <unitIds|lessonIds> must list every id exactly once. Missing: "<id>", ….
- Reorder, unknown ids: <field> lists ids that do not exist here: "<id>", …. Use <list_units|get_unit> to see the ids.
- Reorder, repeated ids: <field> lists "<id>", … more than once: list every id exactly once.
- delete_unit without confirm: Nothing was deleted. Deleting unit "<title>" would also delete its <n> lesson(s) (listed in "wouldDelete"). To delete them, call delete_unit again with confirm: true.
- delete_lesson without confirm: Nothing was deleted. To delete the <draft|published> lesson "<title>", call delete_lesson again with confirm: true.
- publish_unit with no published lesson (warning): This unit has no published lessons yet, so pupils will see nothing in it until you publish one (publish_lesson).
- Already published / already draft (unit): The unit was already published; nothing changed. / The unit was already a draft; nothing changed.
- unpublish_unit note: The unit and its lessons are hidden from pupils once the content files are committed and pushed.
- After publishing (note): Pupils see the change once the teacher commits and pushes the content files (content/units and public/lesson-assets) to the repository; the site is rebuilt from it.
- Lesson text over the limit: bodyHtml is too long: it has <n> characters; the limit is <SANITIZE_LIMITS.maxChars>. Shorten the text, or split the lesson in two.
- Too many hints: hints has <n> hints; a lesson can have at most 20. Merge or remove some.
- update_lesson with nothing to change: Nothing to change: give title, bodyHtml and/or hints.
- Picture too large (checked on the base64 length before decoding): dataBase64 is too large: a picture can be at most 1 MB (1,398,104 base64 characters). Make the picture smaller (crop it, or save it as a JPEG) and try again with the smaller file.
- Not base64: dataBase64 is not valid base64: send the picture's bytes encoded as base64 (A–Z, a–z, 0–9, + and /, with = padding), optionally starting with "data:image/png;base64,".
- Empty base64: dataBase64 is empty: send the picture's bytes encoded as base64.
- No alt text: alt is empty: describe the picture for pupils who cannot see it (for example "The Primary Key button in Design view").
- Alt text too long: alt is too long: keep it under 300 characters and put longer explanations in the lesson text.
- Too many criteria: criteria has <n> items; a lesson can have at most 12. Merge some, or split the lesson.
- Model answer too big: data has <n> records in all; a model answer can have at most 5,000. Use the scenario's data plus only the records the pupil adds.
- Model answer table without name/fields: Each table needs a "name" (text) and a "fields" list.
- set_example_solution next step: Call validate_lesson to try the checks against the start and this model answer.
- publish_lesson refused: The lesson cannot be published: validation found <n> problem(s) (listed in "report"). Fix them, then call publish_lesson again.
- Lesson published in a draft unit (note): Its unit "<title>" is a draft, so pupils will not see this lesson until you call publish_unit.
- Already published / already draft (lesson): The lesson was already published; nothing changed. / The lesson was already a draft; nothing changed.
- unpublish_lesson note: The lesson is hidden from pupils once the content files are committed and pushed. Pupils' saved work for it is kept.
- Unknown tool: Unknown tool "<name>". The tools are: <list>.
- Missing argument: <path> is missing: add it (<text (a string)|a number|a whole number|true or false|a list ([ … ])|an object ({ … })>).
- Wrong argument type: <path> must be <same list>.
- Unknown argument field: Unknown field "<key>"[ in <path>]: remove it.[ The fields are: <list>.]
- Value not allowed: <path> must be one of: <values>.
- Other argument problem: <path|The arguments>: <zod message>.
- Server instructions (initialize): Authoring tools for units and lessons of the database simulator. Read the resource guide://authoring first (workflow, HTML rules, check kinds, publishing), or use the author_lesson prompt.
- describe_check_kinds notes (3, also in the guide): Query and report checks only see the START database (the scenario as set by set_exercise_start) plus the scenario's data: their reference SQL cannot use a table or field that the pupil creates during the exercise. Check created tables and fields with tableExists, field, primaryKey or relationship checks instead. / Every reference SQL is also run on the scenario's HIDDEN data, which has different IDs and awkward values: describe records by their values (Genre = 'Sci-Fi'), never by their ID numbers. / A criterion passes when all its checks pass. Each checked criterion must fail at the start and pass with the model answer (validate_lesson tells you).
- Resource title/description: Authoring guide — How to write units and lessons with these tools: workflow, allowed HTML, pictures, success criteria, check kinds, validation, publishing.
- Prompt author_lesson (title "Author a lesson"; args unitTitle, learningGoal): a 9-step walk-through beginning "Write one lesson for the database simulator, in the unit "<unitTitle>", so that pupils can: <learningGoal>" (full text in mcp/guide.ts, authorLessonPrompt).
- Guide guide://authoring (generated; section titles only): Authoring units and lessons for the database simulator; Workflow; Units; Lessons; Lesson text (HTML); Pictures; The exercise: the start database; Writing success criteria for pupils; Check kinds (one subsection per kind, from describe_check_kinds); The model answer; Validation and publishing; Making it live: commit and push; Errors, revisions and retries; Tool reference (generated from the tool list).
- Guide, review fix round 1: new section "Database shapes" (between Check kinds and The model answer; one generated example each of a table, relationship, saved query, form, report, and a complete set_example_solution call). Workflow and The model answer now name get_scenario and get_start_workspace.
- Check timed out (path "checks"): Checking this lesson took too long (more than <n> s) and was stopped.[ It was running criterion "<id>", check <n>.] A reference query probably never finishes (recursive WITH, a cross join of many tables, randomblob). Simplify the reference SQL.
- Check worker crashed (path "checks"): Checking this lesson stopped unexpectedly (it probably used too much memory).[ It was running …] A reference query probably never finishes (recursive WITH, a cross join of many tables, randomblob). Simplify the reference SQL.
- Check cancelled: The check was cancelled.
- Running step when the model answer is being checked (inside the messages above): the checks on the starting database and the model answer
- get_unit validate:true, a lesson that could not be checked: validation "could not check", with the reason above.
- Unreadable file (get_lesson, get_unit, any tool naming it; create_lesson/create_unit whose id would be it): A file with this name already exists but can't be read: <content/units/…>. Fix or delete it first (it may contain a git merge conflict).
- Contended write (no expectedRevision, still conflicting after 10 retries): Another change was made at the same moment; try again.
- Reorder failed part-way (units / lessons): The new order was only partly saved: "<id>", … now have their new place | nothing was changed (listed in "applied"). Read the list again[ with get_unit] and send the full order again.
- Missing picture (warning on edits; a problem in validate_lesson and publish_lesson): The image <lesson-assets/…> does not exist. Add it with add_image and use the returned html.
- Text cleaned to nothing (warning): The saved text is now empty (everything was removed). Send the text again.
- Accidental wipe refused: This would replace the lesson text with nothing, so nothing was saved. Send the text again, or pass allowEmpty: true to empty it on purpose.
- Text too long after cleaning: The text is too long after cleaning (<n> characters; the limit is 102,400). Shorten it.
- Warnings cap (last item after 50): … and <n> more.
- describe_check_kinds / guide, check id field: Optional in set_success_criteria (c1, c2, … are filled in when left out). A short id, unique in the lesson (the compiler renames it <criterionId>/<n>).
- Model answer shape (set_example_solution, path-bearing): Expected an object with name and type, got <a string|a number|…>. / Unknown field type "<t>": use one of ShortText, LongText, Number, Currency, DateTime, YesNo, AutoNumber. / Expected a list of field names. / "<name>" is not a field of <table>. / There are two tables called "<name>": give each table a different name. / <oneTable|oneField|manyTable|manyField> must be a table or field name (text). / <enforceIntegrity|cascadeUpdate|cascadeDelete> must be true or false. / "<name>" is not a table in the model. / "<name>" has records but is not a table in the model: add the table or remove its records. / Expected <what>, got <kind>.
- Stored model answer that cannot be read (validate_lesson problem): The model answer could not be read: <path>: <message>[ (and <n> more)]. Send it again with set_example_solution. — or, for anything else: The model answer could not be read: it does not have the shape described in guide://authoring (tables with fields and primaryKey, relationships, queries). Send it again with set_example_solution.
- Start that cannot be made (get_start_workspace): The lesson's start database cannot be made: fix it with set_exercise_start first.
- get_start_workspace howToUse: This is the database the pupil starts with. To make the model answer: copy model and data, apply the change the pupil must make, and send the result to set_example_solution.
- New tool descriptions: get_scenario and get_start_workspace (mcp/tools/meta.ts, mcp/tools/exercise.ts); changed: list_units, get_unit, set_exercise_start (savedQueries/forms/reports point at "Database shapes"), set_example_solution, update_lesson (allowEmpty).
- stderr only (stdio): Message larger than the limit (16 MB); stopping. (exit code 2) / Could not read a message: <reason> / This server needs Node 22.15 or newer (you have <version>). (exit code 1)
- Check used too much memory (path "checks", review round 2): Checking this lesson used too much memory (more than <n> MB) and was stopped.[ It was running criterion "<id>", check <n>.] A reference query probably builds a huge result (recursive WITH, a cross join of many tables, randomblob, sorting very large values). Simplify the reference SQL.
- Check worker could not start (path "checks"): The lesson checker could not be started[ (<it stopped while starting, exit code <n>|it stopped while starting, <signal>|it did not start within 60 s|<system error>>)], so the lesson was not checked. Make sure the project's packages are installed (npm install) and Node is 22.15 or newer, then start the server again.
- stderr only, once per server (review round 3): [access-sim-lessons] Measuring the check worker's memory with "ps" failed 3 times in a row, so the server stopped doing it; the worker's own memory watchdog and the time limit still apply.
- stderr only, at start (final review): [access-sim-lessons] LESSON_CHECK_MEMORY_MB=<value> is below 256 MB, so it is ignored and the default of 1024 MB applies.
- Picture path not in lowercase (warning on edits; a problem in validate_lesson and publish_lesson): The image <src> must start with lowercase "lesson-assets/" (web addresses are case-sensitive): use the html that add_image returned.

### Lessons in the app (Plan 5 Task 5, task sidebar and src/content/load.ts)

- Unit headings in the task list (ui/tasks/TaskList): the built-in tasks are under "Guided practice", then each published unit under its own title (the teacher's words). Each unit is a group named by its title (the visible heading is not read twice). With no published lessons there are no headings: one plain list as before. Lessons are numbered on from the built-in tasks ("Task 20: <lesson title>"), and the header counts every task ("Task 20 of 21", "3 of 21 done").
- Lesson text toggle (ui/tasks/LessonPanel): a button "Lesson" with ▾ (open) or ▸ (closed), read as "Lesson, expanded/collapsed". Open by default; a lesson the pupil closes stays closed for the rest of the visit (not saved).
- Success criteria heading (ui/tasks/TaskSidebar): Success criteria
- Criterion status (ui/tasks/TaskSidebar; mark shown, word read by screen readers only): ✓ passed / ✗ not passed / ? couldn't be checked / – not checked yet. Before the first Check, and after switching task, every criterion says "not checked yet".
- Self-check criteria (ui/tasks/TaskSidebar): a tick box labelled with the criterion's text (the teacher's words); the tick is saved with the task and does not count towards passing.
- Development-only banner (ui/tasks/TaskSidebar; only in development builds; region "Lesson files that could not be used"): Development only: these lesson files could not be used, so pupils will not see them. Then one line per file (below).
- Console warning (src/tasks/index.ts, every build): Some lesson files could not be used: <one line per file>
- Lesson text not shown (ui/tasks/LessonPanel, development console only): The text of lesson:<id> was not shown: <sanitiser message>
- Lesson text not shown (ui/tasks/LessonPanel, shown to pupils in place of the text, muted): This lesson's text could not be shown.
- Lesson text not shown (ui/tasks/TaskSidebar development-only banner line): lesson:<id> (<lesson title>): the text could not be shown: <sanitiser message>
- Import refused, file too large (storage/exportImport, after "Progress not imported."; files over 25 MB are refused before reading): That file is too large to be a progress file, so it can't be used.
- Saved work for a hidden lesson too large to keep (storage/schema, development console only; over 2 MB): Saved work for <task id> (a lesson not in this build) was too large to keep (over 2 MB) and was dropped.
- Import with only hidden-lesson work saved: the usual "Replace your current progress with the progress in this file? Your current work will be lost." question is asked; afterwards each hidden lesson keeps whichever saved copy was changed more recently (the file's or this browser's).
- File not valid JSON / not a lesson (src/content/load): <file>: the file is not valid lesson data (is it valid JSON?), so it was skipped.
- Unit file not valid JSON (src/content/load): <file>: the file is not valid unit data (is it valid JSON?), so it was skipped.
- Stray file (src/content/load): <file>: not a unit or lesson file, so it was ignored.
- Invalid unit or lesson (src/content/load): <file>: <path>: <validator message>[; <path>: <message>; <path>: <message>][ (and N more)]
- Unit in the wrong folder (src/content/load): The unit id "<id>" does not match its folder "<folder>".
- Lesson without a unit file (src/content/load): <file>: its unit "<unitId>" has no unit.json, so it was skipped.
- Lesson id used twice (src/content/load): <file>: the lesson id "<id>" is already used by <first file>, so it was skipped.
- Lesson that does not compile (src/content/load): <file>: the lesson could not be used: <path>: <compiler message>[; …][ (and N more)]

### Check in real use (Plan 5 Task 5, lessons)

- Task numbers of lessons are positions in the list and can change when lessons are published or unpublished.
- A lesson that is unpublished or deleted disappears from the list, but the pupil's work, pass, ticks and attempt history for it are kept (saved, exported and imported unchanged) and come back if it is published again. Reset everything clears them too.

### Sample lesson, authoring guide and review document (Plan 5 Task 6)

The sample lesson was written by the builder through the authoring tools (scripts/seed-sample-lesson.ts); its full text, hints and criteria are also in task-content-for-review.md ("Published lessons").

- Sample unit (content/units/sample-primary-keys/unit.json): title "Primary keys (sample)"; summary "A sample unit made with the authoring tools: choosing and setting primary keys." Its id stays sample-primary-keys (made from the first title, "Sample primary keys") if the title is changed.
- Sample lesson title: Choose a primary key
- Sample lesson text, heading: What is a primary key?
- Sample lesson text: A **primary key** is the field that picks out one record in a table. No two records can have the same value in it, and it can never be left empty.
- Sample lesson text: In the picture, **LoanID** is the primary key of **tblLoans**: Design view shows a key symbol next to it. Your copy of tblLoans already has this key, so you can open it and look.
- Sample picture (a screenshot of the simulator, public/lesson-assets/…-primary-key-design-view.png), alt text: tblLoans in Design view: the Primary Key button on the Table Design tab, and a key symbol next to the LoanID field.
- Sample lesson text, heading: Your task; then the steps: 1. Open **tblBooks** in Design view and make **BookID** its primary key. 2. Open **tblMembers** in Design view and make **MemberID** its primary key. 3. Save each table, then press **Check**.
- Sample lesson text: Why not **Surname**? Two members can have the same surname, so a surname cannot pick out one member.
- Sample hints: 1. Right-click the table in the Navigation Pane and choose Design View. / 2. Click the row of the field, then click Primary Key on the Table Design tab. A key symbol appears next to the field. / 3. Save the table (Ctrl+S) before you press Check. Do the same for the other table.
- Sample success criteria: tblBooks has BookID as its primary key. / tblMembers has MemberID as its primary key. / I can explain why a primary key must be unique and never empty. (a tick box)
- Seed script, success (terminal): Seeded unit "<unit>", lesson "<lesson>" and <picture url> under <folder> (<n> tool calls). Commit content/ and public/lesson-assets/ to publish.
- Seed script, refused (terminal): The unit "sample-primary-keys" already exists under <folder>. Run with --replace to delete it and seed it again. / <tool> was refused: <the tool's errors>
- Review document (task-content-for-review.md, "Published lessons"): the intro "Lessons written with the authoring tools (mcp/README.md) and published under content/units. Pupils see them after the built-in tasks, under their unit heading. …"; "No lessons are published yet."; a self-check criterion is followed by "(the pupil ticks this; not marked)"; validation lines "`<criterion>`: at the start fail; with the model answer pass ("<message>")." and "Result: ready to publish (no problems)." or "Result: PROBLEMS: <problems>."
- mcp/README.md (the teacher's setup guide): all of it is drafted; please read it as a teacher setting the server up for the first time.

## Check in real Access

Wording to confirm against UK Access:

- Duplicate field name in Table Design (ui/design/TableDesign): the simulator says "Field names must be unique."; check Access's exact message.
- Deleting a table that is in a relationship (workspace/deleteTable, NavPane): the simulator says "To delete this table, you must first delete its relationships to other tables in the Relationships window."; check Access's exact message. The simulator also shows the refusal straight away without asking "Do you want to permanently delete…?" first; check Access's order.
- Field size reduced on an existing table (ui/design/TableDesign, planDesign): the simulator says "Some data may be lost. The size of the field 'X' is smaller than before, so N value(s) will be cut off or removed." followed by "Do you want to continue anyway?"; check Access's exact warning.
- No destination field (query/compile, when a query has no field to output, for example every column has Show unticked): the simulator says "Query must have at least one destination field."; check the exact text UK Access shows.
- Drag-to-join type mismatch (ui/query/QueryDesign): the simulator says "You can't join fields of different data types."; check Access's wording when fields of different types are joined.
- Enter Parameter Value prompts (ui/query/ParameterDialog): the order in which Access asks the prompts (order of first appearance in the grid, left to right then top to bottom, or the order in the SQL), and that it asks one prompt per box.
- Task criteria (src/tasks/batchC): `Like S*` without quotation marks is a syntax error in the simulator; Access autocorrects it to Like "S*". Task 13's hint therefore tells pupils to use quotation marks.
- Task 10: a bare `Sci-Fi` in the criteria row is quoted by the simulator; Access probably turns it into [Sci]-[Fi] (parameter prompts). Task 10's hints tell pupils to type "Sci-Fi" with the quotation marks.
- `Count(*)` with Total set to Expression gives a syntax error in the simulator; check Access.
- `On` and `Off` as Yes/No criteria come back "unsure" in the simulator; check Access.
- Task 5: input mask `??0000` is accepted only because the simulator's mask matcher treats it as `LL0000`; Access treats ? (optional letter) and L (required letter) differently.
- Task 14: `>"18"` (number in quotes) against a calculated field returns no rows in the simulator and reports the quoted-number misconception; check what Access does.
- Task 6: the genres must be in the stated order and spelt exactly (the check compares the list in order); confirm this is what the teacher wants.
- Task 8: the validation rule on Year never rejects what a correct pupil types, so the pupil never sees the rule at work. Teacher decision: add a start row with an invalid Year for the pupil to correct?
- Task 4: validation text must match exactly (case-sensitive, no full stop); the instruction says so.
- Sample lesson "Choose a primary key": its picture is a screenshot of the simulator, not of Access. Check that UK Access also has the Primary Key button on the Table Design tab (Access 365 calls the contextual tab "Table Design"; older versions "Design"), shows a key symbol in the row selector of the key field, and that the hints' steps (right-click → Design View, Ctrl+S to save the design) are the same in Access.

Behaviour noted while building, with the simulator's choice:

- Renaming a field: does Access rewrite [Field] references inside calculated-field text in queries? design.ts leaves them alone.
- Type change conversions (design.ts): Yes/No to Number is not converted (values become Null); Number to Yes/No turns every value into No (a Yes/No is never Null), counted in the "can't be converted" warning; check what Access does.
- Renaming or deleting an object that is open (ui/commands renameObject, deleteObject): the simulator refuses while the object has an open tab or an open unsaved query design uses it, with "You can't rename the table 'X' while it is open." / "You can't delete the table 'X' while it is open. Close it, and then delete it." (and the query equivalents). Check Access's exact wording, and whether an unsaved query design that uses the table counts as "open".
- Navigation pane order (NavPane): objects are listed alphabetically (case-insensitive) within Tables and Queries; check this matches Access's default "Sort by Name".
- Escape in a Yes/No message box (Dialog): answers No (Cancel when there is one, OK when it is the only button); check Access.
- Datasheet record navigator on the new-record row (ui/datasheet/Datasheet): shows "Record: 11 of 10" on the blank new row of a 10-record table, and "Record: 11 of 11" once typing has started; check Access's numbers.
- Datasheet new-record row, Esc and Tab (ui/datasheet/Datasheet): the first Esc abandons the cell being typed, a second Esc abandons the whole new record; Tab from the last field saves the record and moves to the next new-record row; Tab from the last field of an untouched new-record row goes back to its first field without saving anything. Check Access.
- Datasheet sort labels (ui/datasheet/Datasheet): every column offers "Sort A to Z" / "Sort Z to A"; Access says "Sort Smallest to Largest" for numbers and "Sort Oldest to Newest" for dates. Check whether to match.
- Datasheet new-record row (ui/datasheet/Datasheet): the AutoNumber cell shows "(AutoNumber)" (per the plan) and default values are not shown; Access shows "(New)" and the field defaults. Check.
- Table Design primary-key question (ui/design/TableDesign): asked only on a new table's first save (after Save As), not when saving an existing table that has no key. Yes with no selected rows adds an AutoNumber "ID" at the top (or keys an existing AutoNumber "ID"; if a non-AutoNumber "ID" exists the new field is "ID1"). Check Access.
- Table Design data type change (ui/design/TableDesign): choosing a new type clears the field size so the new type's default applies. Check Access.
- Table Design delete rows (ui/design/TableDesign): the data-loss question is asked at Delete Rows time only; saving afterwards in the same Design session does not warn again about those deleted fields (after the view was remounted the save warns again). Check Access.
- Table Design (ui/design/TableDesign): at least 12 rows are shown, blank ones below the fields; Escape on the primary-key question answers Cancel. Check Access.
- Datasheet keyboard (ui/datasheet/Datasheet): Shift+Space selects the record (Access's key). Alt+Down opening the column sort menu is the simulator's choice; check whether Access has a keyboard route to the column filter/sort menu.
- Property sheet validation rule refused (ui/design/PropertySheet): This validation rule can't be used: <reason>. The reason is the engine's own text (e.g. "Unexpected end of expression") and the rule stays editable, uncommitted. Check Access.
- Property sheet Field Size (ui/design/PropertySheet): an out-of-range size is silently clamped to 1-255 and a non-number reverts; Access shows a message. Check Access.
- Relationships window (ui/relationships): Show Table lists tables only, alphabetically, with nothing pre-selected; a table already shown is not added a second time (Access adds a copy such as tblBooks_1). Unticking Enforce Referential Integrity clears both cascade boxes. Editing an existing relationship fixes its tables and fields (Access lets you change them). When no table in a relationship has a saved position, those tables are placed left to right in the order they first appear in a relationship, and Show Table does not open. Check Access.
- Query Design joins (ui/query/QueryDesign): double-clicking a join line asks "Are you sure you want to delete the join?" and deletes it (per the plan); in Access double-click opens Join Properties and Delete removes a selected line. Joins are inner joins only. Number, AutoNumber and Currency join each other, Short and Long Text join each other, Date/Time and Yes/No only themselves; a calculated column of a saved query joins anything. Check Access.
- Query Design Show Table (ui/query/ShowTableDialog): a source already in the query is not added a second time (Access adds a copy such as tblBooks_1); the Queries tab leaves out the query itself and every query that uses it. Check Access.
- Query Design grid (ui/query/QueryGrid): Sort, Show and Total controls appear only in columns with a field; a column set to Where has Show unticked and disabled (controller ruling); 8 columns are shown at least; the Field list shows bare field names with one source and Table.Field with several. Check Access.
- New table or query close prompt (ui/commands closeDocument): a new table or query that is still empty closes without asking; once anything has been added, closing asks "Do you want to save changes to the design of table 'Table1'?" (or query 'Query1'). Check Access.
- Query results, calculated columns (query/exprType, format/display): a calculated date (date ± days, Min/Max of a date, Date()) shows as dd/mm/yyyy (plus the time when it has one) and a calculated Yes/No shows Yes/No; calculated numbers, including arithmetic on Currency fields and Sum/Avg/Min/Max of Currency, show as plain numbers with no £. Check Access (it may show a calculated Date/Time in General Date form and Currency aggregates with £).

## Behaviours to check in real Access

One line each, from the Plan 2 build notes. Lines marked "(above)" have more detail in the
previous section.

- Navigation pane order: alphabetical within Tables and Queries (above).
- Forms and reports in the shell (Plan 4 Task 3): Forms and Reports are alphabetical too; Open/double-click opens a form in Form View and a report in Print Preview (Access 2007+ opens a report in Report View, which the simulator does not have); the report context menu has no Report View/Layout View/Print.
- A table or query cannot be renamed or deleted while a form or report that uses it is open (saved, or an unsaved new design): the simulator says "You can't rename/delete the table 'X' while it is open…"; Access instead refuses with its own "in use" or lock message. Check the wording.
- A new, empty form or report (Create → Form Design / Report Design) closes without asking; once anything changes (a control, a record source, a section height, grouping or sorting, orientation) closing asks "Do you want to save changes to the design of form 'Form1'?" (or report 'Report1').
- Blank designs: Form Design shows only the Detail section; Report Design shows Page Header, Detail and Page Footer (Form/Report Header and Footer hidden), as Access does.
- Create → Form / Report with nothing selected in the navigation pane: Access greys the button out; the simulator uses the active table or query tab, else (until Plan 4 Tasks 4 and 8) opens a blank design.
- Report/form control with an unknown field name (exprs/evaluate): the simulator gives "Can't find the field 'X' referred to in your expression." In real Access a report control usually shows #Name? or asks for the name as a parameter; check which, and the exact text of "Cannot have aggregate function in expression (…)." for =Sum(Sum([Price])).
- Count(*) in a query grid criteria cell or calculated field (query/compile): still a syntax error in the simulator, as before forms and reports; aggregates in a report/form control are evaluated over the group or whole record source.
- The no-primary-key question is asked only for a new table, never when saving an existing table without a key (above).
- Join field type families: Number/AutoNumber/Currency together, Short/Long Text together; Yes/No does not join Number (above).
- Double-click on a join line deletes it; Access opens Join Properties (above).
- Parameter prompts: one box with every prompt, where Access shows one box per prompt.
- Parameter answers are reused when the results re-run after a data change; Access asks again.
- Shift+Space in a Table Design Field Name cell selects the row instead of typing a space.
- A datasheet sort re-applies after a record is saved, so the edited record can jump to a new place.
- The General Date format shows 00:00:00 for a value at midnight; Access hides a midnight time.
- Show Table never adds a second copy of a table (Access adds tblBooks_1) (above).
- A brand-new, empty table or query closes without asking to be saved (above).
- A record that cannot be saved when its tab is closed: the reason is shown, then "This record can't be saved. Close anyway and lose your changes?" (Yes closes and drops it); leaving for another tab is refused instead.
- Deleting a table also deletes the saved queries that use it (after saying so in the delete question); Access keeps such queries, which then fail when run.
- A Yes/No field is never Null: a blank or untouched box is No, a new Yes/No field fills existing records with No, and text values that won't convert become No when a field is changed to Yes/No.
- A new field's Default Value is filled into the existing records when the design is saved (when the default is valid for the type).
- Deleting a field and then adding a field with the same name in the same design keeps the old field's data.
- Retyping a field (changing its data type) keeps its Default Value and Validation Rule.
- Shrinking a Number field's Field Size (e.g. Double to Long Integer) rounds the values without a warning; only values that fall outside the new range are counted in the data-loss warning.
- Indexed on a primary key: a single-field key shows "Yes (No Duplicates)" and can't be changed; each field of a composite key shows its own Indexed setting.
- Rename or delete while the object is open is refused with drafted wording (above).
- Medium Date / Long Date of a stored value whose month is outside 1–12 or day outside 1–31 shows the stored text as it is; and a number's edit text keeps at most 10 significant digits (editText truncates; known, deferred).
- Ctrl+S in a table datasheet saves the record being typed (as File → Save does).
- Lookup (Combo Box) is offered only for Short Text and Number fields.
- Changing a field's type keeps its default value and validation rule without re-checking them.
- Escape does not cancel a field drag in the Relationships window.
- Renaming a field does not rewrite references to it in queries built on other queries.
- Renaming a field rewrites form and report control sources, group fields and sort fields on that table, but not `[Field]` references inside `=expressions`, nor forms and reports built on a saved query over that table.
- Form Wizard is one screen here (Access pages it: fields, layout, title); Finish saves the form at once and opens it in Form View.
- Create → Form (quick form) saves the form straight away under the source's name plus a number (Access opens it unsaved in Layout view, and allows a form to share a table's name).
- A Form Wizard field added goes to the end of Selected Fields (Access inserts it below the highlighted selected field).
- Generated form sizes are the simulator's own (Columnar: label 120 wide at x 16, control 220 wide at x 144, rows 32px apart; Tabular column widths by type).
- Form View (Plan 4 Task 5): a form on a saved query is always read-only (Access lets you edit an updatable query's records); the navigation bar has a Delete button (Access's has none; you use Home → Delete or the record selector); the bar has no Search box or Filter indicator.
- Form View: deleting the last record shows the new last record (the record number otherwise stays the same); check where Access goes.
- Form View: a calculated control that fails shows #Error for every problem (Access shows #Name? for an unknown name); Sum/Avg/Count/Min/Max in the Form Header/Footer count saved records only, not the record being typed.
- Form View: bound controls in the Form Header/Footer show the current record but can't be edited there (Access lets you edit them).
- Form View: Cancel on a query form's parameter prompts leaves the form open with no records (Access does not open the form).
- Form View: opening a form puts the focus in its first control, already in edit (Access selects the control's text).
- Form Design (Plan 4 Task 6): the toolbox adds a control at once below the last control of the selected section (Access lets you draw it); an unbound text box gets no attached label; the Form Header and Footer bars are always shown (height 0 until something is added or Height is set), where Access toggles them from the right-click menu.
- Form Design: a typed Control Source must be a field of the Record Source or an expression that parses (Access accepts anything and shows #Name? in Form View); the Record Source is chosen from a list of tables and queries only (no SQL statement).
- Form Design: Ctrl+Z undoes only the last design change (Access keeps many levels); a field from the field list gets a label plus a text box, check box (Yes/No) or combo box (a field with a lookup list, the list copied into the control's Row Source).
- Form Design: Tab moves through the controls and on out of the canvas (it does not wrap); arrows move the selected controls 4px and Shift+arrows resize them (Access moves by one grid step, Ctrl+arrows by a pixel); section heights are set in the property sheet, not by dragging the section edge.
- Report totals (Plan 4 Task 7, reports/build): a total in the Detail section runs over the row's innermost group (the whole report when ungrouped); a total in the Page Header/Footer runs over every row (Access shows #Error there). Check both.
- Report values (reports/build): a bound field in a Group/Report Header shows the first row of the group/report, in a Group/Report Footer the last; in the Page Header the first row on the page, in the Page Footer the last. [Page]/[Pages] work only in the Page Header/Footer (elsewhere they are unknown fields).
- Report number display (reports/build): with no Format, a Currency field, [Price]*2, and Sum/Avg/Min/Max of a Currency field show £ with 2 decimals; Count and other numbers show up to 10 significant digits. Check Access (query calculated columns show plain numbers, see above).
- Report pagination (reports/paginate): a Group Header never ends a page (it moves with its first row, nested headers too), except in a summary report with no Detail, where a header followed by another header of the same or an outer level may end a page; a section, or a Group Header with its first row, taller than the page is printed on a page of its own and runs past it, with a warning. Access has Keep Together / Force New Page settings the simulator does not.
- Report Wizard (Plan 4 Task 8, ui/reports/ReportWizard): one screen (Access pages it: fields, grouping, sorting and Summary Options, layout and orientation, title); grouping levels are chosen only from the selected fields and have no Grouping Options (intervals); Summary Options are offered for Number and Currency fields only (not AutoNumber), and "Count rows" adds =Count(*) (Access has no such check box; it adds a count line with each summary); there is no "Detail and Summary / Summary Only" choice and no "Adjust the field width so all fields fit on a page" check box. Finish saves the report at once and opens Print Preview.
- Report layouts (reports/generate): Stepped puts bold column labels in the Page Header above a line, and each group value in its own Group Header; Block leaves the Page Header empty and puts the field name beside every value (Group Headers and Detail). Access's Block layout keeps the column labels in the Page Header and prints group values in the first Detail row; check and adjust.
- Report widths (reports/generate): column widths by type (Short Text 140/160/180 by field size up to 30/60/more, Long Text 180, Number and AutoNumber 70, Currency 80, Date/Time 90, Yes/No 40); columns too wide for portrait make the report landscape (with a note) before anything is narrowed; only when they are too wide for landscape are all widths scaled down, never below 40 (Block's field labels never below 24); more than 13 Block columns cannot fit at those sizes and the preview says the report is wider than the page.
- Report summaries (reports/generate): Group Footers are shown only when a summary is chosen; each kind is one row with a label (Sum, Avg, Min, Max, Count) in the first free place inside the page (the left edge, or just after a total), or on a line of its own above the totals when there is no room, the totals under their columns; the same rows go in the Report Footer. Access also adds a "Summary for 'Genre' = … (n detail records)" line and "Grand Total"; check.
- Create → Report (quick report, ui/reports/createReports): saves the report straight away under the source's name plus a number and opens Print Preview (Access opens it unsaved in Layout view); all fields, Stepped, portrait unless too wide, when a message box (info) says "The report was made landscape so every column fits." once Print Preview is open.
- Object names (forms/generate uniqueObjectName): a taken name that ends in a number counts on from it (Report1 → Report2, not Report11); other taken names get 1, 2… added.
- Print Preview (Plan 4 Task 9, ui/reports/ReportPreview): one page is shown at a time (Access can show two or more); zoom is Fit Page / 100% / 50% only (Access has a zoom box and more steps); PageUp/PageDown change page and Ctrl+P prints (the browser's print box, every page on its own A4 sheet, no margins added). Portrait/Landscape save the change to the report straight away (Access marks the design as changed and asks on close). Refresh All asks a source query's parameters again; a change to the data shows when the preview is next in front, with the same answers. Close Print Preview closes a saved report's tab, or goes back to Design view for an unsaved design (Access goes back to the view it came from). Check each.
- Report Design (Plan 4 Task 10, ui/reports/GroupSortPane): the Group, Sort, and Total rows use plain choices (ascending/descending, with/without a header/footer section, Up/Down/Delete buttons); Access says "with A on top" / "from smallest to largest", hides header/footer under "More ▸", and has totals, intervals and Keep Together there too. At most two groups and two sorts (Access allows ten); a field can be grouped once. A new group gets an empty Group Header and no footer.
- Report Design (ui/reports/ReportDesign): the section right-click menu says "Show/Hide Report Header/Footer" and "Show/Hide Page Header/Footer" (Access has the toggles "Report Header/Footer" and "Page Header/Footer" with a tick); hiding them asks before deleting their controls. Report Header/Footer are shown while either has height or controls.
- Report Design: a field dropped or double-clicked into Detail gets its label in the Page Header above it (the Stepped look); in any other section the label goes beside it. Access puts the attached label beside the text box in the same section. Check which teachers expect.
- Report Design: a typed Control Source must be a field of the Record Source or an expression that parses and uses only its fields (or the source query's prompts); totals are refused in the Page Header/Footer and [Page]/[Pages] outside them (Access accepts anything and shows #Error or #Name? in Print Preview).
- Report Design: controls can be placed up to 1120px from the left (past the right margin of a portrait page, with the "wider than the page" warning shown above the canvas and a dashed line at the margin); there is no report Width property. Arrows move 4px, Shift+arrows resize, Ctrl+Z undoes one step, as Form Design. Orientation is on a Page Setup ribbon tab (Portrait/Landscape) and is undoable.

### Plan 4 wrap-up (Task 12): forms and reports to check in real Access

One line each; "(above)" means the earlier line has more detail.

- Wizard layouts: Form Wizard Columnar/Tabular and Report Wizard Stepped/Block sizes are the simulator's own (above); check the look against Access's wizards (Access also offers Datasheet and Justified for forms, Outline for reports).
- Page size: every report is A4 at 96 dpi (794 × 1123 px portrait, 1123 × 794 landscape) with 48px (½ inch) margins and no Page Setup for margins or paper size; Access uses the printer's paper (Letter or A4) and 0.25 inch margins by default.
- Landscape (Print Preview or Page Setup) turns the page but leaves every control where it was: the Report Header date and the Page Footer page number stay at the portrait right margin. Check whether Access moves them (it does not, as far as we know).
- Pagination: a Group Header keeps with its first row and never ends a page, except in a summary report with no Detail, where headers may end a page (above); no Keep Together, Force New Page or Repeat Section settings.
- Null sort order in reports: a Null group or sort value comes first ascending and last descending, and text ignores case, as in a Totals query; check Access's report order for Nulls.
- Report Header date: the Report Wizard puts =Date() at the top right of the Report Header (dd/mm/yyyy) and =Now() and "Page n of m" in the Page Footer; Access's wizard puts =Now() (Long Date) in the Page Footer and has no date in the Report Header. Check and adjust.
- Group and footer meaning: a total in a Group Footer works over that group, in the Report Footer over the whole report, in a Group Header over its group too, in Detail over the row's innermost group (above). A Group Footer exists only when "with a footer section" is chosen; the Report Wizard turns it on only when a summary is chosen.
- Quick report landscape: Create → Report on a table whose columns are wider than portrait (tblBooks has seven) makes the report landscape and says "The report was made landscape so every column fits." (above); Access keeps portrait and lets the columns run off the page.
- Block layout: field names beside every value, Page Header empty (above); Access's Block keeps the column labels in the Page Header.
- Control Source with a table name: =[tblBooks].[Price] is accepted only when tblBooks is the Record Source; =[Nope].[Price] is refused with "Can't find the field 'Nope.Price' referred to in your expression." Access accepts the typing and shows #Name? or asks for a parameter in Print Preview.
- Form View, new record: New (or Tab/Enter past the last control) on a new record that has been typed in saves it and opens another blank record; on an untouched new record it does nothing. Tab past the last control of a stored record goes to the first control of the next record (Access's "All Records" cycle); Shift+Tab from the first control goes back to the last control of the previous record. Check Access.
- Read-only forms on queries: every control of a form whose Record Source is a saved query is read-only, and its combo boxes are read-only (their list does not open; they can still be reached with Tab); New and Delete are disabled (above).
- Print stylesheet: printing a report relies on CSS :has() (current Chrome and Edge, Safari 15.4+, Firefox 121+). An older browser prints the whole window instead of only the pages. Each preview page is one A4 sheet with no margins added by the simulator; the browser's own print margins should be set to None (the @page rule asks for 0).
- Report Wizard window: it is taller than a 1280×720 screen, so it scrolls with its title and its Cancel/Finish buttons kept in view; Access's wizard is a fixed-size paged window.

### Signing in with DINO (src/auth/messages.ts) — for the teacher to review

Sign-in is optional and only appears when the site is built with DINO settings. UK English; no names or emails are shown.

- Button: "Sign in with DINO"; "Sign out"; "My classes" (teachers and admins only).
- Title bar, signed out: "Not signed in: your work is saved in this browser only." Tooltip on the button: "Work you did before signing in stays in the signed-out workspace. To bring it with you: sign out, choose More → Export progress, sign in again, then choose More → Import progress."
- Title bar, signed in: "Signed in as Leroy Salih" (the name DINO gives, kept in memory only and never saved). Without a name (DINO could not be asked, or has none): just "Signed in". Classes and the role are never in the label (a teacher can have dozens of classes; they have the "My classes" button); hovering shows them as a tooltip, e.g. "Signed in as Leroy Salih / Classes: 10A, 10B / Roles: teacher". A long name is cut with "…" so the title bar stays one line.
- While the page finishes signing in: "Signing you in…"
- Classes panel: "Your classes"; each line "10A · ICT · Year 10 — 24 pupils" (or "1 pupil"); "Loading your classes…"; "You have no classes in DINO yet."; "We couldn't load your classes. Try again later."
- Refused or cancelled: "DINO says you can't sign in to this site with that account. If you think that is wrong, ask your teacher."
- Redirect problems: "Sign-in couldn't start properly. Please try again." / "Sign-in didn't work. Please try again." / "Sign-in didn't work because the page was opened in an unexpected way. Please try again."
- Token not trusted: "DINO's answer could not be trusted, so you are not signed in. Please try again. (reason)" — the reason is a short word such as "audience" or "expired".
- Session over: "Your DINO sign-in has ended. Please sign in again."
- DINO down: "We couldn't reach DINO, so you are working signed out for now. Your work is saved on this computer. Reload the page to try signing in again."
- Import of another account's file (a second question before the usual replace question): "This file was exported by a different DINO account. Import it into this account anyway? Your current work will be replaced."

### Signing in with the school identity service (AUTH_PROVIDER=ums, src/auth/messages.ts) — for the teacher to review

Same places and tone as DINO sign-in; the wording never names Keycloak or UMS. Names come from UMS and are kept in memory only.

- Button: "Sign in" (instead of "Sign in with DINO"); "Sign out"; "My classes" (teachers only, class names without pupil counts); "Switch group" (only for an account in more than one group).
- Picker after sign-in, when the account is in several groups: heading "Which school or group?", then "Your account is in more than one. Choose the one to work in now. You can switch later." Each choice is the group name with its schools ("Al Noor · Al Noor Girls"); the current one ends "(current)". A "Sign out" button under the list.
- Title bar panel from "Switch group": heading "Your groups" and the same list.
- Classes panel, none: "You have no classes in this group yet."
- Tooltip on "Signed in as …": class names from UMS ("Classes: 10A ICT, 9B"), never class ids; no classes line until the names have loaded.
- Refused: "You can't sign in to this site with that account. If you think that is wrong, ask your teacher."
- No UMS account: "Your sign-in worked, but your account isn't set up for this site yet. Ask your teacher."
- No group: "Your sign-in worked, but your account isn't in a school or class yet. Ask your teacher."
- Session over (signed out at Keycloak, or removed from the group): "Your sign-in has ended. Please sign in again."
- Service down: "We couldn't reach the sign-in service, so you are working signed out for now. Your work is saved on this computer. Reload the page to try again."
- Wrong state and other failures reuse the DINO wording ("Sign-in didn't work because the page was opened in an unexpected way. Please try again." / "Sign-in didn't work. Please try again.").

### Walkthrough ("Show me", src/tour/messages.ts and src/tasks/tours.ts) — for the teacher to review

A pupil who wants more than a text hint presses **Show me** (next to Hint in the task sidebar, only on tasks that have a walkthrough). The rest of the screen is dimmed, the thing to use is left bright with a red ring, and a small card says what to press or type. The walkthrough never clicks or types for the pupil and does not count as a hint. UK English.

- Button in the task sidebar: "Show me". Tooltip: "Walk me through this task on the screen".
- Card (region named "Walkthrough"): "Step 2 of 7"; buttons "Back", "Skip step" (on a step that asks for an action), "Next" (on a step that only explains something), "Done" (last explaining step, and the finished card), "Close" (read out as "Close walkthrough"). Under the buttons: "Esc closes this walkthrough."
- Text to type is shown after "Type:" in a box, for example "Type: tblAuthors".
- Target not on screen (shown under the step's instruction when the thing has not appeared for a moment): "This step points at something that is not on the screen at the moment. It may be on another tab or document, or a box may be open. Go there, or use Skip step, Back or Close." Steps usually have their own, more helpful version (below).
- Finished: "That is the walkthrough. When you press Done, the practice changes are undone and your work is back as it was. Then try it yourself and press Check."
- The steps and their "how to get there" messages for every built-in task (1 to 19) are listed in `src/tasks/tours.ts`; the full text of each is under "Walkthrough: task N" at the end of this document (copied from that file).

- Practice copy. Every walkthrough starts with this first screen (step 1, "Next" to go on): "This walkthrough works on a **practice copy** of your work. When it ends, everything done in it is undone and your work is back as it was. Nothing here is saved, counted as a Check or used up as a hint." The walkthrough then counts its own steps from 2.
- When a walkthrough ends, however it ends, a note shows in the task sidebar: "The practice changes have been undone. Your work is back as it was." If the undo itself fails (it should not): "The practice changes couldn't be undone yet. Your own work is safe. Try again." with a "Try again" button.
- During a walkthrough the Hint and Show me buttons are greyed out, Check shows its result but records nothing (no attempt, no progress), and nothing is saved. Anything the pupil does of their own during the walkthrough is undone too.
- Things to check with the teacher: the walkthrough names the Access-style screen parts only by the names the simulator itself shows (ribbon tabs, Navigation Pane, Design View, Field Size); Task 10's step 10 gives the criterion outright ("Sci-Fi" with quotation marks), which the task's own text hints only reveal from the second hint. Decide whether a walkthrough should give the answer that outright.

#### Walkthroughs in lessons (src/tour/validate.ts, set_walkthrough in mcp/tools/lessons.ts, mcp/guide.ts) — for the teacher to review

A lesson can carry its own Show me walkthrough (`walkthrough` in the lesson file), set through the authoring tool `set_walkthrough`. Pupils see exactly the same Show me as on the built-in tasks: the practice-copy screen first, the spotlight and red ring, and everything undone at the end.

- Tool result after saving: "Try it: open the lesson in the simulator and press Show me. Each step must ring the thing it names; follow it to the end and press Check."
- Problems with a step list (shown to the MCP client with the path, e.g. `steps[2].target.role`): "Expected a list of steps ([ … ])." / "A walkthrough can have at most 40 steps (it has N). Split the task, or leave out steps the pupil can see for themselves." / "Must be plain text: no HTML tags and no line breaks (**bold** is allowed)." / "Must be letters a–z or A–Z, digits and hyphens, starting with a letter or digit, at most 64 characters (got "…")." / "Duplicate step id "…": every step id in the walkthrough must be different." / "Unknown role "…". Use one of: …." / "The simulator has no element with data-tour="…". Use a role and name instead, or one of: new-record." / "A target needs "role" (with an optional "name") or "tour", not both." / "Expected a whole number from 0 to 50." / ""within" is nested more than 4 levels deep." / "Expected one of the state words, or { "value": "text" }." / "A step that moves on by "click" needs a "target"." (also the shared "Unknown field", "Required field is missing", "Expected text" and length messages).
- Authoring guide: a new section "Walkthroughs ("Show me")" describing the step fields, the roles, useful targets and the rules (one action per step, save before Check, end with Check, try it yourself in the simulator).

#### Walkthrough: lesson "Choose a primary key" (15 screens)

- "Right-click **tblBooks** in the Navigation Pane on the left."
- "Choose **Design View** from the menu."
- "Click the small grey box to the left of **BookID**, to select that whole row."
- "Click **Primary Key** on the ribbon. A key symbol appears next to the field."
- "Click the **File** tab to find Save."
- "Click **Save**, so that the change to tblBooks is kept. (The keys Ctrl and S do the same.) Check only sees what has been saved."
- The same six for **tblMembers** and **MemberID**, with one more before Primary Key (skipped when it is already chosen): "Click the **Table Design** tab at the top of the ribbon."
- "Both tables now have a key. Press **Check** to see whether the practice copy is right. This Check is not recorded."
- If a target is not on screen: "Open the **Tables** group in the Navigation Pane (click its heading) to see **tblBooks**." / "Right-click **tblBooks** in the Navigation Pane to open its menu." / "The design of **tblBooks** is not open. Right-click **tblBooks** in the Navigation Pane and choose **Design View**." / "Click the **Table Design** tab at the top of the ribbon first." / "Click the **File** tab on the ribbon to find Save." / "Open the task sidebar on the right (the « button), then press **Check**." (and the same for tblMembers)

#### Walkthrough: task 1, Enter new members (13 screens)

- "Double-click **tblMembers** in the Navigation Pane to open it."
- "On the blank row at the bottom, click the **FirstName** box, type Priya's first name, then press Tab." (type: Priya)
- "Type the surname, then press Tab." (type: Nair)
- "Type the year group, then press Tab." (type: 9)
- "Type the email address." (type: priya.nair@stmarks.example)
- "Press **Tab** to save the record. MemberID was filled in for you."
- "On the blank row at the bottom, click the **FirstName** box, type Daniel's first name, then press Tab." (type: Daniel)
- "Type the surname, then press Tab." (type: Reid)
- "Type the year group, then press Tab." (type: 11)
- "Type the email address." (type: daniel.reid@stmarks.example)
- "Press **Tab** to save the record. MemberID was filled in for you."
- "Press **Check** to see whether the practice copy is right. This Check is not recorded."
- If a target is not on screen: "Open its group in the Navigation Pane (click the group heading) to see **tblMembers**." / "Open **tblMembers** in Datasheet view (double-click it in the Navigation Pane)." / "Open the task sidebar on the right (the « button), then press **Check**."

#### Walkthrough: task 2, Set the primary key (8 screens)

- "Right-click **tblLoans** in the Navigation Pane on the left."
- "Choose **Design View** from the menu."
- "Click the small grey box to the left of **LoanID**, to select that whole row."
- "Click **Primary Key** on the ribbon."
- "Click the **File** tab to find Save."
- "Click **Save**, so that the change to tblLoans is kept. (The keys Ctrl and S do the same.) Check only sees what has been saved."
- "A key symbol is saved next to **LoanID**. Press **Check** to see whether the practice copy is right. This Check is not recorded."
- If a target is not on screen: "Open the **Tables** group in the Navigation Pane (click its heading) to see **tblLoans**." / "Right-click **tblLoans** in the Navigation Pane to open its menu." / "The design of **tblLoans** is not open. Right-click **tblLoans** in the Navigation Pane and choose **Design View**." / "Click the **Table Design** tab at the top of the ribbon first." / "Click the **File** tab on the ribbon to find Save." / "Open the task sidebar on the right (the « button), then press **Check**."

#### Walkthrough: task 3, Add an Email field (8 screens)

- "Right-click **tblMembers** in the Navigation Pane on the left."
- "Choose **Design View** from the menu."
- "Click the first empty **Field Name** box, type the name of the new field, then press Tab." (type: Email)
- "Check **Data Type** says Short Text, then set **Field Size**. Leave **Required** as No." (type: 50)
- "Click the **File** tab to find Save."
- "Click **Save**, so that the change to tblMembers is kept. (The keys Ctrl and S do the same.) Check only sees what has been saved."
- "Press **Check** to see whether the practice copy is right. This Check is not recorded."
- If a target is not on screen: "Open its group in the Navigation Pane (click the group heading) to see **tblMembers**." / "Right-click **tblMembers** in the Navigation Pane to open its menu." / "The design of **tblMembers** is not open. Right-click it in the Navigation Pane and choose **Design View**." / "Click in the **Email** row of the grid, so that its properties show below." / "Click the **File** tab on the ribbon to find Save." / "Open the task sidebar on the right (the « button), then press **Check**."

#### Walkthrough: task 4, Validate book prices (9 screens)

- "Right-click **tblBooks** in the Navigation Pane on the left."
- "Choose **Design View** from the menu."
- "Click the **Price** field, so that its properties show in the lower half of the window."
- "In **Validation Rule**, type the rule." (type: Between 0 And 50)
- "In **Validation Text**, type the message exactly as shown, with no full stop." (type: Price must be between £0 and £50)
- "Click the **File** tab to find Save."
- "Click **Save**, so that the change to tblBooks is kept. (The keys Ctrl and S do the same.) Check only sees what has been saved."
- "Press **Check** to see whether the practice copy is right. This Check is not recorded."
- If a target is not on screen: "Open its group in the Navigation Pane (click the group heading) to see **tblBooks**." / "Right-click **tblBooks** in the Navigation Pane to open its menu." / "The design of **tblBooks** is not open. Right-click it in the Navigation Pane and choose **Design View**." / "Click the field in the grid again, so that its properties show below." / "Click the **File** tab on the ribbon to find Save." / "Open the task sidebar on the right (the « button), then press **Check**."

#### Walkthrough: task 5, Input mask for card numbers (8 screens)

- "Right-click **tblMembers** in the Navigation Pane on the left."
- "Choose **Design View** from the menu."
- "Click the **CardNumber** field, so that its properties show in the lower half of the window."
- "In **Input Mask**, type two L characters (letters) and four zeros (digits)." (type: LL0000)
- "Click the **File** tab to find Save."
- "Click **Save**, so that the change to tblMembers is kept. (The keys Ctrl and S do the same.) Check only sees what has been saved."
- "Press **Check** to see whether the practice copy is right. This Check is not recorded."
- If a target is not on screen: "Open its group in the Navigation Pane (click the group heading) to see **tblMembers**." / "Right-click **tblMembers** in the Navigation Pane to open its menu." / "The design of **tblMembers** is not open. Right-click it in the Navigation Pane and choose **Design View**." / "Click the field in the grid again, so that its properties show below." / "Click the **File** tab on the ribbon to find Save." / "Open the task sidebar on the right (the « button), then press **Check**."

#### Walkthrough: task 6, Choose a genre from a list (11 screens)

- "Right-click **tblBooks** in the Navigation Pane on the left."
- "Choose **Design View** from the menu."
- "Click the **Genre** field, so that its properties show in the lower half of the window."
- "Click the **Lookup** tab in the lower half."
- "In **Display Control**, choose **Combo Box**."
- "In **Row Source Type**, choose **Value List**."
- "In **Row Source**, type the ten genres in this order, with semicolons between them." (type: Fantasy;Sci-Fi;Mystery;Biography;History;Cooking;Science;Poetry;Adventure;Romance)
- "Click the **File** tab to find Save."
- "Click **Save**, so that the change to tblBooks is kept. (The keys Ctrl and S do the same.) Check only sees what has been saved."
- "Press **Check** to see whether the practice copy is right. This Check is not recorded."
- If a target is not on screen: "Open its group in the Navigation Pane (click the group heading) to see **tblBooks**." / "Right-click **tblBooks** in the Navigation Pane to open its menu." / "The design of **tblBooks** is not open. Right-click it in the Navigation Pane and choose **Design View**." / "Click the field in the grid again, and the **Lookup** tab below, to see this property." / "Click the field in the grid again, so that its properties show below." / "Click the **File** tab on the ribbon to find Save." / "Open the task sidebar on the right (the « button), then press **Check**."

#### Walkthrough: task 7, Create the authors table (20 screens)

- "Click the **Create** tab on the ribbon."
- "Click **Table Design**. A new table opens in Design view."
- "Click the first **Field Name** box, type the name of the first field, then press Tab." (type: AuthorID)
- "In the **Data Type** box beside it, choose **AutoNumber**."
- "Click the small grey box to the left of **AuthorID**, to select that row."
- "Click **Primary Key** on the ribbon."
- "Click the next empty **Field Name** box, type the name, then press Tab." (type: AuthorName)
- "Make sure **Data Type** says **Short Text** (choose it if it does not)."
- "Set **Field Size** in the lower half of the window." (type: 50)
- "Click the next empty **Field Name** box, type the name, then press Tab." (type: Country)
- "Make sure **Data Type** says **Short Text** (choose it if it does not)."
- "Set **Field Size** in the lower half of the window." (type: 30)
- "Click the next empty **Field Name** box, type the name, then press Tab." (type: Born)
- "Make sure **Data Type** says **Date/Time** (choose it if it does not)."
- "Click the **File** tab to find Save."
- "Click **Save**. (The keys Ctrl and S do the same.)"
- "In the **Table Name** box, type the name." (type: tblAuthors)
- "Click **OK**."
- "Press **Check** to see whether the practice copy is right. This Check is not recorded."
- If a target is not on screen: "Click the **Create** tab on the ribbon first." / "Click **Create**, then **Table Design**, to open a new table." / "Click the **Table Design** tab at the top of the ribbon first." / "Click in the **AuthorName** row of the grid, so that its properties show below." / "Click in the **Country** row of the grid, so that its properties show below." / "Click the **File** tab on the ribbon to find Save." / "Click **Save** (File tab) and a box will ask for the name." / "Open the task sidebar on the right (the « button), then press **Check**."

#### Walkthrough: task 8, Enter valid members (13 screens)

- "Double-click **tblMembers** in the Navigation Pane to open it."
- "On the blank row at the bottom, click the **FirstName** box, type Zainab's first name, then press Tab." (type: Zainab)
- "Type the surname, then press Tab." (type: Malik)
- "Type the year group, then press Tab." (type: 7)
- "Type the email address." (type: zainab.malik@stmarks.example)
- "Press **Tab** to save the record. MemberID was filled in for you."
- "On the blank row at the bottom, click the **FirstName** box, type Oliver's first name, then press Tab." (type: Oliver)
- "Type the surname, then press Tab." (type: Grant)
- "Type the year group, then press Tab." (type: 13)
- "Type the email address." (type: oliver.grant@stmarks.example)
- "Press **Tab** to save the record. MemberID was filled in for you."
- "Press **Check** to see whether the practice copy is right. This Check is not recorded."
- If a target is not on screen: "Open its group in the Navigation Pane (click the group heading) to see **tblMembers**." / "Open **tblMembers** in Datasheet view (double-click it in the Navigation Pane)." / "Open the task sidebar on the right (the « button), then press **Check**."

#### Walkthrough: task 9, Link the tables (14 screens)

- "Click the **Database Tools** tab."
- "Click **Relationships**."
- "Double-click **tblBooks** to add it."
- "Double-click **tblLoans** to add it."
- "Double-click **tblMembers** to add it."
- "Click **Close**."
- "Drag **BookID** from **tblBooks** and drop it on **BookID** in **tblLoans**."
- "Tick **Enforce Referential Integrity**."
- "Click **Create**."
- "Drag **MemberID** from **tblMembers** and drop it on **MemberID** in **tblLoans**."
- "Tick **Enforce Referential Integrity**."
- "Click **Create**."
- "Press **Check** to see whether the practice copy is right. This Check is not recorded."
- If a target is not on screen: "Click the **Database Tools** tab first." / "Click **Show Table** on the ribbon to open the box again." / "Show all three tables in the Relationships window (use **Show Table** on the ribbon)." / "Open the task sidebar on the right (the « button), then press **Check**."

#### Walkthrough: task 10, Find the Sci-Fi books (17 screens)

- "Click the **Create** tab on the ribbon."
- "Click **Query Design**. A new query opens, with a box for choosing tables."
- "In the **Show Table** box, click **tblBooks** in the list."
- "Click **Add**."
- "Click **Close**."
- "Click the **Field** box in column 1 of the grid, and type the field name. Press Tab when you have typed it." (type: Title)
- "Click the **Field** box in column 2 of the grid, and type the field name. Press Tab when you have typed it." (type: Author)
- "Click the **Field** box in column 3 of the grid, and type the field name. Press Tab when you have typed it." (type: Price)
- "Click the **Field** box in column 4 of the grid, and type the field name. Press Tab when you have typed it." (type: Genre)
- "In the **Criteria** row under **Genre**, type the genre you want, with quotation marks round it. Press Enter when you have typed it." (type: "Sci-Fi")
- "**Genre** is only used to choose the books, so untick its **Show** box."
- "Click the **File** tab to find Save."
- "Click **Save**. (The keys Ctrl and S do the same.)"
- "In the **Query Name** box, type the name." (type: qrySciFiBooks)
- "Click **OK**."
- "Press **Check** to see whether the practice copy is right. This Check is not recorded."
- If a target is not on screen: "Click the **Create** tab on the ribbon first." / "On the ribbon, under Query Design, click **Show Table** to open the box again." / "The query is not open. Click **Create**, then **Query Design**." / "Click the **File** tab on the ribbon to find Save." / "Click **Save** (File tab) and a box will ask for the name." / "Open the task sidebar on the right (the « button), then press **Check**."

#### Walkthrough: task 11, In-stock books over £10 (19 screens)

- "Click the **Create** tab on the ribbon."
- "Click **Query Design**. A new query opens, with a box for choosing tables."
- "In the **Show Table** box, click **tblBooks** in the list."
- "Click **Add**."
- "Click **Close**."
- "Click the **Field** box in column 1 of the grid, and type the field name. Press Tab when you have typed it." (type: Title)
- "Click the **Field** box in column 2 of the grid, and type the field name. Press Tab when you have typed it." (type: Genre)
- "Click the **Field** box in column 3 of the grid, and type the field name. Press Tab when you have typed it." (type: Price)
- "Click the **Field** box in column 4 of the grid, and type the field name. Press Tab when you have typed it." (type: InStock)
- "In the **Sort** row under **Title**, choose **Ascending**."
- "In the **Criteria** row under **Price**, type the condition for “over £10”." (type: >10)
- "In the same **Criteria** row under **InStock**, type Yes." (type: Yes)
- "**InStock** is only used to choose the books, so untick its **Show** box."
- "Click the **File** tab to find Save."
- "Click **Save**. (The keys Ctrl and S do the same.)"
- "In the **Query Name** box, type the name." (type: qryInStockOver10)
- "Click **OK**."
- "Press **Check** to see whether the practice copy is right. This Check is not recorded."
- If a target is not on screen: "Click the **Create** tab on the ribbon first." / "On the ribbon, under Query Design, click **Show Table** to open the box again." / "The query is not open. Click **Create**, then **Query Design**." / "Click the **File** tab on the ribbon to find Save." / "Click **Save** (File tab) and a box will ask for the name." / "Open the task sidebar on the right (the « button), then press **Check**."

#### Walkthrough: task 12, Poetry or cheap books (16 screens)

- "Click the **Create** tab on the ribbon."
- "Click **Query Design**. A new query opens, with a box for choosing tables."
- "In the **Show Table** box, click **tblBooks** in the list."
- "Click **Add**."
- "Click **Close**."
- "Click the **Field** box in column 1 of the grid, and type the field name. Press Tab when you have typed it." (type: Title)
- "Click the **Field** box in column 2 of the grid, and type the field name. Press Tab when you have typed it." (type: Genre)
- "Click the **Field** box in column 3 of the grid, and type the field name. Press Tab when you have typed it." (type: Price)
- "In the **Criteria** row under **Genre**, type the genre." (type: Poetry)
- "One row lower, in the **or** row under **Price**, type the condition. Different rows mean OR." (type: <7.50)
- "Click the **File** tab to find Save."
- "Click **Save**. (The keys Ctrl and S do the same.)"
- "In the **Query Name** box, type the name." (type: qryPoetryOrCheap)
- "Click **OK**."
- "Press **Check** to see whether the practice copy is right. This Check is not recorded."
- If a target is not on screen: "Click the **Create** tab on the ribbon first." / "On the ribbon, under Query Design, click **Show Table** to open the box again." / "The query is not open. Click **Create**, then **Query Design**." / "Click the **File** tab on the ribbon to find Save." / "Click **Save** (File tab) and a box will ask for the name." / "Open the task sidebar on the right (the « button), then press **Check**."

#### Walkthrough: task 13, Titles beginning with S from the 2000s (16 screens)

- "Click the **Create** tab on the ribbon."
- "Click **Query Design**. A new query opens, with a box for choosing tables."
- "In the **Show Table** box, click **tblBooks** in the list."
- "Click **Add**."
- "Click **Close**."
- "Click the **Field** box in column 1 of the grid, and type the field name. Press Tab when you have typed it." (type: Title)
- "Click the **Field** box in column 2 of the grid, and type the field name. Press Tab when you have typed it." (type: Author)
- "Click the **Field** box in column 3 of the grid, and type the field name. Press Tab when you have typed it." (type: Published)
- "In the **Criteria** row under **Title**, type the pattern for titles that begin with S." (type: Like "S*")
- "In the same row under **Published**, type the range of dates." (type: Between #01/01/2000# And #31/12/2009#)
- "Click the **File** tab to find Save."
- "Click **Save**. (The keys Ctrl and S do the same.)"
- "In the **Query Name** box, type the name." (type: qryTitlesStartingS)
- "Click **OK**."
- "Press **Check** to see whether the practice copy is right. This Check is not recorded."
- If a target is not on screen: "Click the **Create** tab on the ribbon first." / "On the ribbon, under Query Design, click **Show Table** to open the box again." / "The query is not open. Click **Create**, then **Query Design**." / "Click the **File** tab on the ribbon to find Save." / "Click **Save** (File tab) and a box will ask for the name." / "Open the task sidebar on the right (the « button), then press **Check**."

#### Walkthrough: task 14, Prices including VAT (15 screens)

- "Click the **Create** tab on the ribbon."
- "Click **Query Design**. A new query opens, with a box for choosing tables."
- "In the **Show Table** box, click **tblBooks** in the list."
- "Click **Add**."
- "Click **Close**."
- "Click the **Field** box in column 1 of the grid, and type the field name. Press Tab when you have typed it." (type: Title)
- "Click the **Field** box in column 2 of the grid, and type the field name. Press Tab when you have typed it." (type: Price)
- "In the **Field** box of the third column, type the calculated field: its name, a colon, then the calculation. Press Tab." (type: PriceWithVAT: [Price]*1.2)
- "In the **Criteria** row under the calculated field, type the condition." (type: >18)
- "Click the **File** tab to find Save."
- "Click **Save**. (The keys Ctrl and S do the same.)"
- "In the **Query Name** box, type the name." (type: qryPriceWithVAT)
- "Click **OK**."
- "Press **Check** to see whether the practice copy is right. This Check is not recorded."
- If a target is not on screen: "Click the **Create** tab on the ribbon first." / "On the ribbon, under Query Design, click **Show Table** to open the box again." / "The query is not open. Click **Create**, then **Query Design**." / "Click the **File** tab on the ribbon to find Save." / "Click **Save** (File tab) and a box will ask for the name." / "Open the task sidebar on the right (the « button), then press **Check**."

#### Walkthrough: task 15, Count by genre and search by genre (30 screens)

- "Click the **Create** tab on the ribbon."
- "Click **Query Design**. A new query opens, with a box for choosing tables."
- "In the **Show Table** box, click **tblBooks** in the list."
- "Click **Add**."
- "Click **Close**."
- "Click the **Field** box in column 1 of the grid, and type the field name. Press Tab when you have typed it." (type: Genre)
- "Click the **Field** box in column 2 of the grid, and type the field name. Press Tab when you have typed it." (type: BookID)
- "Click **Totals** on the ribbon. A **Total** row appears in the grid."
- "In the **Total** row under **BookID**, choose **Count**."
- "Click the **File** tab to find Save."
- "Click **Save**. (The keys Ctrl and S do the same.)"
- "In the **Query Name** box, type the name." (type: qryBooksPerGenre)
- "Click **OK**."
- "Click the **Create** tab on the ribbon."
- "Click **Query Design**. A new query opens, with a box for choosing tables."
- "In the **Show Table** box, click **tblBooks** in the list."
- "Click **Add**."
- "Click **Close**."
- "Click the **Field** box in column 1 of the grid, and type the field name. Press Tab when you have typed it." (type: Title)
- "Click the **Field** box in column 2 of the grid, and type the field name. Press Tab when you have typed it." (type: Author)
- "Click the **Field** box in column 3 of the grid, and type the field name. Press Tab when you have typed it." (type: Price)
- "Click the **Field** box in column 4 of the grid, and type the field name. Press Tab when you have typed it." (type: Genre)
- "In the **Criteria** row under **Genre**, type the prompt, with square brackets." (type: [Enter genre])
- "**Genre** is only used to choose the books, so untick its **Show** box."
- "Click the **File** tab to find Save."
- "Click **Save**. (The keys Ctrl and S do the same.)"
- "In the **Query Name** box, type the name." (type: qryGenreSearch)
- "Click **OK**."
- "Press **Check** to see whether the practice copy is right. This Check is not recorded."
- If a target is not on screen: "Click the **Create** tab on the ribbon first." / "On the ribbon, under Query Design, click **Show Table** to open the box again." / "The query is not open. Click **Create**, then **Query Design**." / "Click the **Query Design** tab on the ribbon first." / "Click the **File** tab on the ribbon to find Save." / "Click **Save** (File tab) and a box will ask for the name." / "Open the task sidebar on the right (the « button), then press **Check**."

#### Walkthrough: task 16, A form for new members (11 screens)

- "Click the **Create** tab on the ribbon."
- "Click **Form Wizard**."
- "In **Tables/Queries**, choose **Table: tblMembers**."
- "Double-click **FirstName** to move it to Selected Fields."
- "Double-click **Surname** to move it to Selected Fields."
- "Double-click **Year** to move it to Selected Fields."
- "Make sure **Columnar** is chosen, so the form shows one record at a time."
- "Type the title." (type: Member details)
- "Click **Finish**."
- "Press **Check** to see whether the practice copy is right. This Check is not recorded."
- If a target is not on screen: "Click the **Create** tab on the ribbon first." / "Click **Create** on the ribbon, then **Form Wizard**." / "Open the task sidebar on the right (the « button), then press **Check**."

#### Walkthrough: task 17, A book entry form with a combo box (29 screens)

- "Click the **Create** tab on the ribbon."
- "Click **Form Wizard**."
- "In **Tables/Queries**, choose **Table: tblBooks**."
- "Double-click **Title** to move it to Selected Fields."
- "Double-click **Author** to move it to Selected Fields."
- "Double-click **Genre** to move it to Selected Fields."
- "Double-click **Price** to move it to Selected Fields."
- "Type the title." (type: Add a book)
- "Click **Finish**. The form opens in Form View."
- "Click the **Home** tab."
- "Click **View**."
- "Choose **Design View**."
- "Click the title label in the Form Header."
- "In the Property Sheet, set **Font Size**. The title stays bold." (type: 20)
- "Click the **Price** text box."
- "Click **Align Right** on the ribbon."
- "Click the **File** tab to find Save."
- "Click **Save**, so that the change to the form is kept. (The keys Ctrl and S do the same.)"
- "Click the **Home** tab."
- "Click **View**."
- "Choose **Form View**."
- "Click the **New (blank) record** button at the bottom of the form."
- "Click the **Title** box and type it." (type: The Clockwork Garden)
- "Click the **Author** box and type it." (type: Mina Okafor)
- "Choose **Sci-Fi** from the **Genre** list."
- "Click the **Price** box and type it." (type: 8.99)
- "Click **New (blank) record** again. That saves the book you typed."
- "Press **Check** to see whether the practice copy is right. This Check is not recorded."
- If a target is not on screen: "Click the **Create** tab on the ribbon first." / "Click **Create** on the ribbon, then **Form Wizard**." / "Click the **Home** tab on the ribbon first." / "Click **View** on the Home tab to open the menu." / "Click the control on the design first, so the Property Sheet shows its properties." / "Click the **Form Design** tab on the ribbon first." / "Click the **File** tab on the ribbon to find Save." / "Switch the form to **Form View** (Home tab, View)." / "Open the task sidebar on the right (the « button), then press **Check**."

#### Walkthrough: task 18, Books grouped by genre (16 screens)

- "Click the **Create** tab on the ribbon."
- "Click **Report Wizard**."
- "In **Tables/Queries**, choose **Table: tblBooks**."
- "Double-click **Title** to move it to Selected Fields."
- "Double-click **Author** to move it to Selected Fields."
- "Double-click **Genre** to move it to Selected Fields."
- "Double-click **Price** to move it to Selected Fields."
- "In **Group by field**, choose **Genre**."
- "Click **Add group**."
- "In **Sort field 1**, choose **Title**."
- "Tick **Sum of Price**: a total for each genre."
- "Tick **Count rows**: this counts the books."
- "Type the title." (type: Books by genre)
- "Keep **Portrait**, then click **Finish**."
- "Press **Check** to see whether the practice copy is right. This Check is not recorded."
- If a target is not on screen: "Click the **Create** tab on the ribbon first." / "Click **Create** on the ribbon, then **Report Wizard**." / "Open the task sidebar on the right (the « button), then press **Check**."

#### Walkthrough: task 19, Expensive books with VAT (23 screens)

- "Click the **Create** tab on the ribbon."
- "Click **Report Wizard**."
- "In **Tables/Queries**, choose **Query: qryExpensive**."
- "Double-click **Title** to move it to Selected Fields."
- "Double-click **Author** to move it to Selected Fields."
- "Double-click **Genre** to move it to Selected Fields."
- "Double-click **Price** to move it to Selected Fields."
- "In **Sort field 1**, choose **Title**."
- "Choose **Landscape**."
- "Click **Finish**. The report opens in Print Preview."
- "Click the **Home** tab."
- "Click **View**."
- "Choose **Design View**."
- "Click the **Detail** section bar, so new controls go into Detail."
- "Click **Text Box** on the ribbon."
- "In the Property Sheet, type the calculation in **Control Source**." (type: =[Price]*1.2)
- "Click the **Page Header** section bar, so the label goes above."
- "Click **Label** on the ribbon."
- "In the Property Sheet, type the label’s words in **Caption**." (type: Price inc VAT)
- "Click the **File** tab to find Save."
- "Click **Save**, so that the change to the report is kept. (The keys Ctrl and S do the same.)"
- "Press **Check** to see whether the practice copy is right. This Check is not recorded."
- If a target is not on screen: "Click the **Create** tab on the ribbon first." / "Click **Create** on the ribbon, then **Report Wizard**." / "Click the **Home** tab on the ribbon first." / "Click **View** on the Home tab to open the menu." / "Switch the report to **Design View** (Home tab, View)." / "Click the **Report Design** tab on the ribbon first." / "Click the control on the design first, so the Property Sheet shows its properties." / "Click the **File** tab on the ribbon to find Save." / "Open the task sidebar on the right (the « button), then press **Check**."
