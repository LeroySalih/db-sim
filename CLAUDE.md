# Working on db-sim (Database Practice)

An Access-style database simulator for iGCSE ICT revision: React + TypeScript + Vite in `src/`
(everything runs in the browser with sql.js; today pupils' work is kept in IndexedDB, which must
change: see "Sign-in through UMS"), lessons in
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

## Sign-in through UMS (school accounts)

**The guide:** the UMS app integration guide, `https://ums.mr-salih.org/docs/integration`, which
points to [`docs/integration/` in LeroySalih/dino-ums](https://github.com/LeroySalih/dino-ums/tree/main/docs/integration)
(checklist, sign-in flow, context token, API, errors, rules, testing). Read it before any sign-in
work. It wins over `docs/UMS-SIGN-IN.md` and any older UMS notice or prompt; where the guide and
UMS's code (`testbed/ums/src/` there) disagree, the code wins and Leroy should be told. Leroy's own
decisions for db-sim are below.

**Fixed values:** UMS `https://ums.mr-salih.org` (also the context token's `iss`, keys at
`/.well-known/jwks.json`); Keycloak `https://auth.mr-salih.org`, realm `mrsalih`; app code, Keycloak
client id and token `aud` all `db-sim`; context token life 900 s. All data hosted in Saudi Arabia.

**How db-sim does it today:** `AUTH_PROVIDER=ums` (the default is still `dino` until UMS sign-in
is tested live). The sign-in server in `server/` (nginx sends `/bff/` to it, callback
`https://db-sim.mr-salih.org/bff/callback`) holds the Keycloak tokens in memory, calls
`GET /v1/me/groups` and `POST /v1/context`, verifies the context token and gives the browser only a
cookie. Work is keyed on `sub` (the UMS person_id). Details: `docs/UMS-SIGN-IN.md`.

**Rules from the guide (short version):**

1. Sign in only: one "Sign in" button (optionally "Sign in with pupil card":
   `pupil_login=pin&prompt=login` on the authorize URL). No sign-up, join-a-class, password or
   account pages or links, not even to UMS's `/signup` or `/join`. Button text never says DINO.
2. Key everything on UMS ids (`sub`, `grp`, school and class ids). No shadow copies: never write
   names, emails, classes, class names, rosters, roles or plans to a database, file or browser
   storage; hold UMS answers in memory for at most 15 minutes.
3. Access follows the school: the school switches db-sim on and picks its classes. Honour
   `licensed` from `GET /v1/me/classes` (`false` = not covered: hide it, refuse new work with
   `403 class_not_covered`; `true` and `null` = covered). Re-read at each renewal.
4. The `data` claim: `active`/`pilot` normal; `none` staff only, pupil features off;
   `read_only` refuse every write server-side (`403 school_read_only`), banner on every page,
   reading and export still work; missing or unknown = `active`.
5. Show `notices` from `POST /v1/context` once, then `POST /v1/me/notices/seen` with their ids.
6. Map every UMS refusal to its message (guide `05-errors.md`), branching on `error`, never on
   `message`. A 403 at renewal ends the session with that message, not just "signed out".
7. Sign-out ends the Keycloak session too (`id_token_hint`, `post_logout_redirect_uri`) and
   clears the person's data from the browser, offering a download first.
8. Logs carry ids and error codes only; tokens never in the browser, URLs or logs.
9. Plan and limits only from `GET /v1/groups/{grp}/entitlements?app=db-sim`; no billing code.
10. Exports (pupil, teacher's classes, school admin) of db-sim's own work, working in
    `read_only`; admin commands that delete everything for a `person_id` and a `group_id`.
11. Tests use a fake UMS (guide `07-testing.md`) with made-up ids (`5eed0000-...`), never live UMS.

**Leroy's decisions for db-sim:** signed-in work is saved on the db-sim server, keyed on
person_id and UMS class id (so rule 10's exports and deletion apply in full). Nothing is stored in
the browser, signed in or not (Dec 9 2026, the guide is right): guests work in memory, open a file
to start and download a file to save, with "Nothing is saved on this computer. Download your work
before you close the page." and a warning before leaving with unsaved work. Only non-personal
settings may stay. When signed-in work moves to the server, switch `loadSavedProgress()` in
`src/site/progress.ts` to read from it, and delete the old IndexedDB stores (`database-practice`,
`database-practice-u-<id>`) on first load.

**Not done yet** (as of Dec 9 2026): server storage and nothing in the browser, the `data` claim, notices, refusal messages, `licensed`
classes, pupil card button, exports and deletion, and retiring DINO sign-in
(only once UMS sign-in works live). Before live sign-in, Leroy checks in Keycloak and UMS that the
`db-sim` client and app exist and that db-sim is switched on at the school.
