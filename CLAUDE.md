# Working on db-sim (Database Practice)

An Access-style database simulator for iGCSE ICT revision: React + TypeScript + Vite in `src/`
(everything runs in the browser with sql.js; pupils' work is kept in their own browser), lessons in
`content/`, a small sign-in server in `server/` for UMS sign-in, and the lesson authoring MCP server
in `mcp/`. See `README.md`.

- `npm test`: unit and component tests (Vitest), content validation and the review-docs check.
- `npm run e2e`, `npm run e2e:dino`, `npm run e2e:ums`: Playwright tests (they start their own servers).
- `scripts/release-test.sh`: everything a release must pass (below).
- `scripts/preview.sh`: the preview on coding; `scripts/deploy.sh`: the live deploy on dino.ksa
  (pull, build, checks; a failed check goes back to the previous images).

## How work moves in this repo (Leroy's rules)

1. **You work on your own branch** `claude/<topic>` (a cloud thread's own `claude/...` branch counts), started from an up-to-date `origin/main`.
2. **Every push to a `claude/*` branch shows on the preview, db-sim-preview.mr-salih.org, within about 2 minutes** (the most recently pushed `claude/*` branch; `scripts/preview.sh`). Commit and push often, and after each push tell Leroy it is on the preview, with the branch name and short commit id.
3. **Leroy releases.** When he is happy with the preview he runs the **Release** workflow (Actions tab) with your branch: he approves first, then it merges the branch into main, runs `scripts/release-test.sh`, and if that passes moves `prod`, which goes live. You never push `main` or `prod`, merge into them, or rebase or force-push anything shared.

- Add or update tests with every change: a fix gets a test that failed before it.
- Work is not finished until it is committed and pushed. Never end a turn with uncommitted changes; if you can't finish, push what you have and say so.
- If your branch falls behind main, merge `origin/main` into it (no rebase) and push, so the preview and the release test what will really ship.
- After changing a task, a fixture or the engine, run `npm run docs:review` and commit the result (`npm test` fails otherwise).
- Keep `scripts/release-test.sh` passing: run it (or at least `npm test` and `npm run e2e`) before you tell Leroy something is ready, and say which you ran.
- Never commit secrets: `.env` files, keys, tokens, passwords. No real pupils' names or data in tests or fixtures.
