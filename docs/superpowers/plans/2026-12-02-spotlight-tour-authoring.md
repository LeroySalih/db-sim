# Walkthroughs ("Show me"): how they work and how to write one

A walkthrough dims the screen, rings the one control to use and says what to press or type. The engine is in `src/tour/` and knows nothing about particular tasks; a walkthrough is a list of plain-data steps.

## The pupil's side

- Task sidebar → **Show me** (only on tasks that have steps). It runs on a **practice copy**: pending edits are committed and the open tabs (with their unsaved drafts), the active tab and the navigation selection are snapshotted; the sidebar adds a first screen saying so. While it runs, workspace changes are not taken into the saved session (so autosave, a closed tab, a crash or a sign-out all leave only the pre-walkthrough work on disk, with no stale marker to clean up), Check shows a result but records no attempt, and hints, reset, import and progress changes are blocked. However it ends (last step, Close, Esc, switching task) the app is remounted from the snapshot; switching task simply drops the copy. This design was chosen over a separate in-memory app because the live app, with all its views, is what the steps point at.
- Pupil work done *during* the walkthrough beyond the steps is undone too (the note says so). View-local state such as scroll position or the highlighted row is not part of the snapshot.
- The mouse is never blocked: the dimming and the ring ignore clicks. A step moves on by itself when the pupil does the action; **Skip step** / **Next** and **Back** always work; **Close** or **Esc** ends it (Esc is ignored when a box in the simulator uses it first, so Esc in the Save As box closes only that box).
- Reduced motion (`prefers-reduced-motion: reduce`): the red ring is still, with no expanding pulse.
- Screen readers: the card is a region named "Walkthrough"; its instruction block is `aria-live="polite"`, so each new step is read out. Focus moves into the card when it opens and returns to **Show me** when it closes. Tab is not trapped: the card's buttons are in the page's normal tab order.
- If the target is not on screen (another ribbon tab, a hidden document tab, a collapsed navigation group, a box that has not opened), the ring and dimming are removed after about 0.4 seconds, the card shows the step's `missing` text (or a general one) and the walkthrough carries on by itself when the target appears.
- Switching task, Reset task or importing progress replaces the app, and so closes the walkthrough.

## A step

Defined in `src/tour/types.ts`. All fields are JSON-safe.

```ts
{
  id: 'primary-key',                              // unique in the walkthrough
  target: { role: 'button', name: 'Primary Key',  // what to ring (see below); leave out for a note
            within: { role: 'region', name: 'Ribbon' } },
  text: 'Click **Primary Key** on the ribbon.',   // **bold** allowed
  typed: 'AuthorID',                              // optional: text to type, shown in a box
  advance: { on: 'click' },                       // see below; default 'click' (or 'next' with no target)
  skipIf: { target: …, is: 'selected' },          // optional: skip when this is already true
  missing: 'Click the **Table Design** tab first.' // optional: how to get to the target
}
```

### Targets

Either `{ tour: 'value' }` (an element with `data-tour="value"`) or `{ role, name?, match?, nth?, within? }`: the ARIA role (written or implied: button, tab, textbox, combobox, listbox, checkbox, menuitem, rowheader, grid, dialog, listitem…) and accessible name (aria-label, label, or the element's text), case and spacing ignored. `match` is `exact` (default), `prefix` or `contains`. `nth` picks among several on-screen matches (0 = first in page order; the 4th Criteria box is `nth: 3`). `within` narrows the search to another target, so the same name in the Ribbon, a dialog or the sidebar is unambiguous. Only elements the pupil can use count: anything in a `hidden`, `inert` or `display: none` part of the page is ignored, which is how the inactive (mounted but hidden) documents of `src/ui/viewHost.tsx` are skipped. No CSS classes are used.

Prefer a role and name: the simulator already labels everything for screen readers, so no markup needs to change. Add `data-tour` only where nothing else is stable.

### Advance conditions

| `advance` | Moves on when |
|---|---|
| `{ on: 'click' }` (also `'rightClick'`, `'doubleClick'`) | the pupil clicks inside the target |
| `{ on: 'input', equals?: 'text' }` | the target box holds that text (any case); any text when `equals` is left out |
| `{ on: 'when', condition }` | the screen satisfies `condition`: `{ target, is }` with `is` one of `visible`, `hidden`, `enabled`, `selected`, `pressed`, `checked`, `unchecked`, or `{ value: 'text' }` (a box's text, or the words of the chosen option in a list) |
| `{ on: 'next' }` | only the Next button (use for "do all of these, then press Next") |

Prefer a state condition at the moment the app has accepted the change. Example: the Data Type box of a table design only appears once the field name has been entered, so the "type the name" step uses `when` → Data Type box `visible`, not `input`.

A step going *Back* is never re-skipped and a state condition that is already true on going Back does not push the pupil forward again; it moves on once the pupil has undone and redone it, or presses Next.

### Rules of thumb for authors

1. Walk the task yourself in the browser and write each real click. The built-in walkthroughs are followed to the end in `e2e/tour-all.spec.ts`, each finishing with Check passing: that is what showed that task 2 also needs **Save** before Check.
2. One action per step. Say where ("on the ribbon", "in the Navigation Pane") and what the thing is called on screen.
3. Give `missing` text for any step whose target can be hidden by an earlier choice of tab, document or group.
4. End with the Check button (`{ role: 'button', name: 'Check', within: { role: 'complementary', name: 'Task sidebar' } }`).
5. No Microsoft names or screenshots; UK English; add the wording to `ui-wording-for-review.md`.

### Built-in tasks

All 19 built-in tasks have walkthroughs in `src/tasks/tours.ts`, found by task id (`tourFor`). A task that carries its own `tour: TourStep[]` (the optional field of `TaskDef`) wins over the built-in list; lessons have none yet. `e2e/tour-all.spec.ts` follows every one in the browser, acting only on the ringed element, and requires Check to pass at the end, so a new or changed step is checked automatically. The only gestures it needs outside the step data are the relationship drags (task 9) and the Tab that saves a record (tasks 1 and 8).

Two traps found while writing them: a condition can be met by something about to close (a dialog still open from the previous step), so choose one that only the new thing satisfies (task 9 waits for an *unticked* box); and a state condition should be the moment the app has accepted the change, not the first keystroke.

## Later: walkthroughs in lessons (design only, nothing here is built)

Lessons are authored through the MCP server (`mcp/`) and compiled to a `TaskDef` in `src/content/compile.ts`. The step model was kept JSON-only so the same objects can ride along:

1. **Format**: an optional `walkthrough` array in a lesson's JSON (`content/units/<unit>/lessons/<lesson>.json`), each item exactly a `TourStep`. No new concepts: authors reuse roles and names. Compile copies it to `TaskDef.tour`, which the sidebar already prefers.
2. **Validation** (in the lesson validator, with the existing messages style): the shape of each step (`validateTourSteps(steps): string[]`, a pure function to write beside `src/tour/types.ts`, so the app and the MCP server share it); unique ids; `text` not empty and passed through the same sanitising as lesson text; `role` one of the roles the engine knows; length caps (for example 40 steps, 300 characters of text) and no `data-tour` values unless the app has them.
3. **Authoring tools**: an MCP tool `set_walkthrough(lessonId, steps)` and a section in the authoring guide listing the roles and names the simulator uses (it can be generated by scanning the app in a test, so it cannot go stale), the advance table above and the rules of thumb.
4. **Accuracy**: a lesson walkthrough cannot be checked by the app, but an e2e helper could replay any lesson's steps by performing each step's action from its own data (click the resolved target, fill the typed text) and fail when a target cannot be found, the same way `e2e/tour.spec.ts` does by hand. Run it over published lessons in CI.
5. **Risk**: a step list is only instructions. It cannot change the pupil's work, call functions or load anything, so a bad list at worst points at the wrong place or says it cannot find its target.
