# Units and lessons (Plan 5): known issues

Recorded when the final re-review approved the work (no Critical or Important findings). None blocks use.

## From the final re-review
- A lesson with more than about 65 links or pictures whose address ends in `=`, plus a `<style>` or `<title>` tag, is wrongly refused as "very long run of words or attributes" (`src/content/sanitize.ts`).
- Two authoring servers taking over the same stale lock within microseconds could both write (`mcp/fsutil.ts`).
- A deleted lesson or unit id can only be reused by removing it from `content/.deleted-ids.json` by hand; old pupil progress would then reattach.

## Decisions taken without the teacher
- Lesson task numbers are positional.
- Reference-query checks do not catch every way of hard-coding an answer (text keys, `ORDER BY` key with `LIMIT`, several-ID parameters).
- Lesson checking is limited to 1 GB by watching the process, so a very fast allocator can overshoot by about 250 MB before it is stopped.
- The 2 MB cap on hidden-lesson progress counts characters, not bytes, and there is no combined cap.

## Smaller items left
- Pictures used only by drafts are still copied into the built site, and no tool removes pictures.
- The memory limit does not work on Windows.
- A failed `delete_unit` can leave a half-deleted unit.
