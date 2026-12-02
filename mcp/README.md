# Lesson authoring server (MCP)

This folder is a small **MCP server** that lets an AI client such as Claude Desktop or Claude Code
write **units** and **lessons** for Database Practice by conversation: lesson titles, text and
pictures (as HTML), hints, the starting database, the success criteria with the checks that mark
them, and a model answer. It checks every lesson before it can be published.

It runs **on your own computer**, next to your copy of this repository. It has no network
listener, no accounts and no database: it reads and writes files in the repository only.

- `content/units/<unit>/unit.json`: a unit (a heading in the pupils' task list).
- `content/units/<unit>/lessons/<lesson>.json`: a lesson (text, hints, the exercise, the model answer).
- `public/lesson-assets/<hash>-<name>.png|jpg|gif|webp`: pictures used in lesson text.
- `content/.deleted-ids.json`: the ids of deleted units and lessons, which are never given out again
  (commit it with the rest).

**Publishing = commit and push.** `publish_lesson` and `publish_unit` only mark the files as
published. Pupils see the lesson after you commit those files and push them: the site is rebuilt
from the repository. The model answer is used for checking only and is never sent to pupils' browsers.

The sample lesson in `content/units/sample-primary-keys` ("Primary keys (sample)" → "Choose a primary
key") was made through these tools by `scripts/seed-sample-lesson.ts`; read it to see what a
finished lesson file looks like. **Keep it or replace it**: you can unpublish or delete the sample
unit like any other once you have lessons of your own. The tests that look at the sample in
particular are then skipped (they say why); every published lesson is still checked.

## Setting it up

You need:

- **Node.js 22.15 or newer** (`node --version`). Older versions stop at once with
  "This server needs Node 22.15 or newer".
- A clone of this repository with its packages installed: `npm install` in the repository folder.

Check it starts (it waits for a client; press Ctrl+C to stop it):

```sh
npm run mcp
```

It writes one line to the error stream, `[access-sim-lessons] ready on stdio; content root: <folder>`,
and nothing else until a client talks to it.

In the examples below, replace `/Users/you/access-sim` (macOS) or `C:\\Users\\you\\access-sim`
(Windows) with the **full path** of your copy of the repository. Clients start the server from
their own folder, so every path must be absolute, and `--root` tells the server which repository
to write to.

### Claude Desktop

Open Claude Desktop → Settings → Developer → Edit Config. That opens `claude_desktop_config.json`
(macOS: `~/Library/Application Support/Claude/`, Windows: `%APPDATA%\Claude\`). Add the server
under `mcpServers` (keep any servers already there), save, and restart Claude Desktop.

macOS:

```json
{
  "mcpServers": {
    "access-sim-lessons": {
      "command": "/Users/you/access-sim/node_modules/.bin/tsx",
      "args": ["/Users/you/access-sim/mcp/server.ts", "--root", "/Users/you/access-sim"]
    }
  }
}
```

Windows (runs tsx through `node`, which avoids problems starting `.cmd` files):

```json
{
  "mcpServers": {
    "access-sim-lessons": {
      "command": "node",
      "args": [
        "C:\\Users\\you\\access-sim\\node_modules\\tsx\\dist\\cli.mjs",
        "C:\\Users\\you\\access-sim\\mcp\\server.ts",
        "--root",
        "C:\\Users\\you\\access-sim"
      ]
    }
  }
}
```

After the restart the tools appear under the tools (hammer or sliders) button. The server also
offers an **authoring guide** (resource `guide://authoring`) and a prompt, **Author a lesson**
(`author_lesson`), which asks for the unit and the learning goal and walks through the whole workflow.

### Claude Code

From any folder (the paths are absolute; `--scope user` makes it available in every project,
leave it out to add it to the current project only):

```sh
claude mcp add --scope user access-sim-lessons -- /Users/you/access-sim/node_modules/.bin/tsx /Users/you/access-sim/mcp/server.ts --root /Users/you/access-sim
```

Then `claude mcp list` should show `access-sim-lessons: … ✓ Connected`. In a session, `/mcp` shows
its tools, and you can ask, for example, "Use the access-sim-lessons tools to write a lesson on
sorting a query by price".

### Options

- `--root <folder>` (or the environment variable `LESSON_ROOT`): the repository to write to. Without
  either, the server uses the repository it is in.
- `LESSON_CHECK_TIMEOUT_MS` (default 20000): how long one lesson check may run before it is stopped.
- `LESSON_CHECK_MEMORY_MB` (default 1024, at least 256; a smaller value is ignored with one line on
  the error stream): how much memory one lesson check may use before it is stopped.

## The tools

| Tool | What it does |
|---|---|
| `list_scenarios` | Lists the starting databases a lesson can use (the school library, with or without keys). |
| `get_scenario` | One starting database: its tables, fields, types and keys. |
| `describe_check_kinds` | Every kind of check a success criterion can use, with its fields and an example. |
| `list_units` | Every unit, in order, with its status and number of lessons. |
| `get_unit` | One unit and its lessons; `validate: true` also checks every lesson. |
| `create_unit` | Makes a unit (a title, optionally a summary). New units are drafts. |
| `update_unit` | Changes a unit's title or summary. |
| `reorder_units` | Puts the units in a new order (give every unit id). |
| `delete_unit` | Deletes a unit and its lessons (and anything else in its folder). Without `confirm: true` it only says what would be deleted. |
| `publish_unit` / `unpublish_unit` | Shows or hides a unit (and so its lessons) for pupils. |
| `create_lesson` | Makes a lesson in a unit (a title, optionally the text). New lessons are drafts. |
| `get_lesson` | Reads a lesson back: text, hints, exercise and model answer. |
| `update_lesson` | Changes a lesson's title, text (`bodyHtml`) or hints. |
| `reorder_lessons` | Puts a unit's lessons in a new order. |
| `delete_lesson` | Deletes a lesson. Without `confirm: true` it only says what would be deleted. |
| `add_image` | Saves a picture (PNG, JPEG, GIF or WebP, at most 1 MB) and returns the `<img>` tag to put in the text. |
| `set_exercise_start` | Chooses the database the pupil starts with (a scenario, with or without relationships, some keys removed, saved queries, forms or reports added). |
| `set_success_criteria` | Sets the success criteria: each a sentence for the pupil and the checks that decide it, or a tick box the pupil ticks themselves. |
| `get_start_workspace` | Returns the start database, to copy and change into the model answer. |
| `set_example_solution` | Stores the model answer (the database a pupil should end with). |
| `validate_lesson` | Checks the lesson without changing it (see below). |
| `publish_lesson` / `unpublish_lesson` | Marks a lesson as published (only if it validates) or as a draft again. |

Every tool explains its inputs, and a refused call says which field is wrong and how to fix it,
for example `criteria[0].checks[1].kind`.

## How a lesson is written

The client follows these steps (the guide `guide://authoring` has the details):

1. **Unit**: `create_unit` with a title, e.g. "Queries" (or find one with `list_units`).
2. **Lesson**: `create_lesson` in that unit with a title. Its id (e.g. `sort-a-query`) is used from
   then on and never changes, so pupils' saved work stays attached to it.
3. **Text**: `add_image` for each picture, then `update_lesson` with the text as HTML (paste the
   `<img>` tags `add_image` returned) and the hints (up to 20), shown to pupils one at a time.
4. **Exercise start**: `set_exercise_start`, e.g. the library without the key on tblBooks.
5. **Success criteria**: `set_success_criteria`, each a sentence for the pupil ("tblBooks has
   BookID as its primary key.") with the checks that decide it, plus any "I can …" tick boxes.
6. **Model answer**: `get_start_workspace`, make the change the pupil must make, then
   `set_example_solution`.
7. **Validate**: `validate_lesson`. Every checked criterion must **fail** on the start database and
   **pass** with the model answer, and every reference SQL must run on the visible and the hidden
   data. Fix every problem it lists; warnings are worth reading but do not block.
8. **Publish**: `publish_lesson`, then `publish_unit` if the unit is still a draft.
9. **Test, commit and push** the files. Run `npm test` before pushing: it checks every published
   lesson file exactly as `validate_lesson` does (and the rest of the site). For example:

   ```sh
   npm test
   git add content public/lesson-assets
   git commit -m "Add the lesson Sort a query"
   git push
   ```

   To try it first, run `npm run dev` and open http://localhost:5173: the lesson is listed after
   the 19 built-in tasks under its unit heading.

### A worked example

> **Teacher:** Make a unit "Queries" with a lesson where pupils sort tblBooks by price, cheapest
> first. Start from the library database.
>
> **Claude** reads `guide://authoring`, calls `get_scenario` for `library`, then `create_unit`
> ("Queries"), `create_lesson` ("Sort by price"), `update_lesson` with the text and three hints,
> `set_exercise_start` (`library`), and `set_success_criteria` with "qryByPrice lists every book
> with the cheapest first." decided by a `query` check (the pupil's results compared with a
> reference SQL on the visible and hidden data) and a `queryStructure` check (sorted by Price,
> ascending). It builds the model
> answer from `get_start_workspace` by adding the saved query qryByPrice, sends it with
> `set_example_solution`, and runs `validate_lesson`.
>
> **Claude:** Validation passed: the criterion fails at the start and passes with the model answer.
> I've published the lesson and the unit. Commit and push `content/` and `public/lesson-assets/`
> to make it live.

## Safety

- **Lesson HTML is cleaned twice**, when it is saved and again in the pupil's browser: only text
  formatting, lists, tables, links (http, https, mailto) and pictures from `lesson-assets/` (or small
  data pictures) are kept. Anything else (scripts, event handlers such as `onclick` or `onerror`,
  frames, forms, `style`, `javascript:` links …) is removed, the cleaned text is saved, and the
  tool's `warnings` say what was removed, so the client can fix its HTML and send it again. Text
  that cannot be cleaned at all (too long, nested too deeply, too complicated) is refused with the
  reason, and nothing is saved.
- **Limits on lesson text**: at most 100 KB (102,400 characters), 2,000 tags, 2,000 elements and 100
  levels of nesting (and not too much text deep inside nested elements); at most 100 attributes on
  one tag; at most 200 tags that are removed with their content (`<script>`, `<style>`, `<svg>`, form
  controls …); at most 100 pictures; links and picture names of at most 2,000 characters with no
  spaces inside; `class` names starting `lesson-` only (at most 8 names, 200 characters). Pictures
  are at most 1 MB each and 200 in all. A raw `<` before ordinary words looks like a tag: write `&lt;`.
- **Headings**: the lesson title is shown above the text as a heading, so use `<h3>` and `<h4>` for
  headings inside the text.
- **Inputs are ids and bytes, never paths.** Ids must be slugs (`sort-a-query`); the server only
  writes under `content/units/` and `public/lesson-assets/` of the root, and picture types are
  decided by their bytes.
- **Checks run in a separate process** that is stopped if a check takes too long
  (`LESSON_CHECK_TIMEOUT_MS`) or uses too much memory (`LESSON_CHECK_MEMORY_MB`), so a bad reference
  query cannot hang the server. The process ends with the server.
- **Nothing is published that does not validate**, and an edit that would break a published
  lesson's exercise is refused.
- **Concurrent edits**: every unit and lesson has a `revision`; an update sent with an old
  `expectedRevision` is refused instead of overwriting someone else's change. You can run more than
  one server on the same repository (for example Claude Desktop and Claude Code at once): every save
  takes the lock file `content/.authoring.lock` (git-ignored), so saves happen one at a time and none
  is lost, and two new lessons never get the same id. A server that has to wait more than about 5 s
  says "Another authoring server … is saving a change right now": try again. A lock left behind by a
  server that crashed is taken over automatically (its process is gone, or it is older than a minute).
- **Deleted ids are never reused.** Pupils' saved progress is kept in their browsers by lesson id, so
  `delete_lesson` and `delete_unit` record the ids in `content/.deleted-ids.json` and a new lesson with
  the same title gets a new id (`intro-2`). Pupils who worked on a deleted lesson keep their progress,
  but it is hidden.
- **Pictures are public once pushed**: every file in `public/lesson-assets` is copied into the built
  site (`dist/`), including pictures only a draft lesson uses. To make room when the 200-picture limit
  is reached, delete unused files from `public/lesson-assets` in your repository.
- The server needs **Node 22.15 or newer** (for its module hooks) and refuses to start on older versions.

## Troubleshooting

- **Windows**: the server and its checks work, but the memory limit (`LESSON_CHECK_MEMORY_MB`) may
  not apply: it is measured with `ps` and enforced with the `SIGUSR2` signal, which Windows does not
  have. The time limit (`LESSON_CHECK_TIMEOUT_MS`) always applies.

- **The tools do not appear in Claude Desktop.** Check the config file is valid JSON (no trailing
  commas), the paths are absolute and point at your copy, and restart Claude Desktop fully (quit it,
  not just close the window). Claude Desktop's logs (macOS: `~/Library/Logs/Claude/mcp-server-access-sim-lessons.log`,
  Windows: `%APPDATA%\Claude\logs\`) show the server's error stream.
- **"This server needs Node 22.15 or newer".** The client found an older Node. Install a newer Node,
  or on macOS use the full path of the right `node` (`which node` in a terminal) as `command`, with
  `node_modules/tsx/dist/cli.mjs` as the first argument, as in the Windows example.
- **"Cannot find module" or "tsx: not found".** Run `npm install` in the repository folder.
- **The lesson is published but pupils do not see it.** Commit and push `content/` and
  `public/lesson-assets/`, and check the unit is published (`get_unit`). In `npm run dev` a
  "Lesson files that could not be used" box lists files the site could not use, with the reason.
- **"The lesson checker could not be started".** Usually missing packages or an old Node: see above.
- **A check was stopped for time or memory.** The reference SQL is probably too heavy (a cross join of
  many tables, a recursive query). Simplify it.
- **"unreadable" files in `list_units` or `get_unit`.** A content file is not valid JSON, often after
  a git merge conflict. Fix or restore the file with git; the server never overwrites it.
- **Check the server by hand**: `npm run mcp` must print only the "ready" line on the error stream;
  anything printed on standard output would break the client. `npm test -- tests/mcp` runs the
  server's tests, including a smoke test that starts it exactly as a client does.
