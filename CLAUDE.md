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

db-sim is on Leroy's release flow. The shared guides are at https://dashboard.mr-salih.org/public/
(`branches.md`, `release-flow.md`); this file wins where they differ.

1. **You work on your own branch** `claude/<topic>`: 2 to 5 lowercase words joined by hyphens
   (`a-z`, `0-9`, `-`), one branch per piece of work, started from an up-to-date `origin/main`
   (`git fetch origin main && git checkout -b claude/<topic> origin/main`). If the cloud thread was
   given a `claude/...` branch, use that name exactly.
2. **Every push to a `claude/*` branch shows on the preview, db-sim-preview.mr-salih.org, within about 2 minutes**
   (one preview per app: the most recently pushed `claude/*` branch wins; `scripts/preview.sh`). Only
   Leroy can sign in to the preview. Commit and push often, and after each push tell Leroy
   "On the preview: `<branch>` at `<short sha>`", what changed and which tests you ran. Once you have
   said a branch is ready, don't push more without telling him the new commit id (he can pin the
   release to it with the workflow's `sha` field).
3. **Leroy releases.** When he is happy with the preview he runs the **Release** workflow (Actions tab) with your branch: he approves first, then it merges the branch into main, runs `scripts/release-test.sh`, and if that passes moves `prod`, which goes live (db-sim.mr-salih.org). If the release test fails nothing changes: fix the branch and push again.

### Never

- Never push `main` or `prod`, merge into them, or open a pull request against them. db-sim is on
  the release flow, so it takes **no pull requests**: the branch and the preview are the review.
- Never rebase, force-push, rewrite pushed history, or delete branches others may use.
- Never run the Release workflow, approve a release, or deploy to a server by hand.
- Never edit `.github/workflows/release.yml`, rulesets or repo settings unless Leroy asks.
- If GitHub, a hook or a ruleset refuses a push, stop and tell Leroy what was refused. Don't work
  around it with another branch name, remote or token.

### Commits

- Small commits that work (every push goes to the preview). Message: a summary of the user-facing
  change in plain words, about 70 characters, no full stop (an area prefix is fine, e.g.
  `Lessons: ...`); a blank line; a body (wrapped at about 72) saying why and which tests you ran;
  then the attribution lines your session gives you.

### Rules for every change

- Add or update tests with every change: a fix gets a test that failed before it.
- Work is not finished until it is committed and pushed. Never end a turn with uncommitted or unpushed changes; if you can't finish, push what you have and say what's left.
- If your branch falls behind main, merge `origin/main` into it (`git merge --no-edit origin/main`, no rebase) and push, so the preview and the release test what will really ship. After your branch is released, merge main again before more work on it.
- After changing a task, a fixture or the engine, run `npm run docs:review` and commit the result (`npm test` fails otherwise).
- Keep `scripts/release-test.sh` passing: run it (or at least `npm test` and `npm run e2e`) before you tell Leroy something is ready, and say which you ran.
- Never commit secrets: `.env` files, keys, tokens, passwords, PINs (and never in `deploy/dino-app.json`, which lists only secret names). No real pupils' names or work in tests or fixtures: use made-up data.
