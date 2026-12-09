# Signing in with the school identity service (UMS)

With `AUTH_PROVIDER=ums`, pupils and teachers sign in through Keycloak (`https://auth.mr-salih.org`, realm
`mrsalih`) and the school identity service UMS (`https://ums.mr-salih.org`). Design:
[LeroySalih/dino-ums docs/design/02-auth-and-tokens.md and 03-api.md](https://github.com/LeroySalih/dino-ums/tree/main/docs/design).
The rules come from UMS's app integration guide (`https://ums.mr-salih.org/docs/integration`, the
same as `docs/integration/` in dino-ums), which wins over this page. With `AUTH_PROVIDER` unset or
`off` there is no sign-in at all and the site works as a guest only. DINO sign-in has been removed.

## How it works

The site is static, but the Keycloak refresh token and the client secret must stay off the browser, so a
small sign-in server runs next to it (`server/`, Node 22 with no npm packages, container `db-sim-bff`).
nginx sends `/bff/` to it. The browser holds no tokens: it gets a cookie (`dbsim_session`, HttpOnly,
Secure, SameSite=Lax, path `/bff`) and asks `/bff/session` what the verified context token says.

1. **Sign in** (`GET /bff/login`): authorization code + PKCE (S256) against Keycloak, `scope=openid`,
   with `state` and `nonce`. db-sim is a confidential client (`db-sim`, secret `DB_SIM_OIDC_SECRET`).
   **Sign in with pupil card** (`/bff/login?card=1`) adds `pupil_login=pin&prompt=login`, which opens
   Keycloak's pupil card page (school code, pupil ID, PIN). There are no sign-up or join links.
2. **Callback** (`GET /bff/callback`): checks `state`, exchanges the code (with the secret and the PKCE
   verifier), verifies the ID token (signature from Keycloak's JWKS, `iss`, `aud`, `nonce`), and starts a
   new session id. The Keycloak refresh token is kept in the server's memory only.
3. **Groups**: `GET /v1/me/groups` with the Keycloak access token. One group is used straight away;
   several are offered in a picker ("Which school or group?"), and later under **Switch group** in the
   title bar. No groups: the `no_school` message.
4. **Context token**: `POST /v1/context {"group_id": ...}` with the Keycloak access token. The answer is
   verified against `https://ums.mr-salih.org/.well-known/jwks.json`: RS256 only, `typ` `at+jwt`, `iss` =
   the UMS origin, `aud` = `db-sim`, `exp` and `nbf` (30 s clock skew), and `sub`, `grp`, `caps` present.
   Its `data` claim (`active`, `pilot`, `none`, `read_only`; missing or unknown = `active`) is passed to
   the page. The answer's `notices` are shown once in a dialog, then marked seen with
   `POST /v1/me/notices/seen` (the page calls `POST /bff/notices/seen`).
5. **Renewal**: the page asks `/bff/session` 90 s before the token expires; the server then uses the
   refresh token (Keycloak may rotate it) and `POST /v1/context` again, and re-reads the classes. If
   Keycloak says the session is over (or UMS answers 401 or `not_in_group`), db-sim signs the person
   out. Any other UMS refusal (403 with an `error` code: `app_not_enabled`, `account_not_active`,
   `school_agreement_required`, ...) ends the Keycloak session and shows that code's message from the
   guide (`src/auth/messages.ts`, `REFUSAL_TEXT`), branching on `error`, never on `message`. If either
   cannot be reached, the page works as a guest and tries again in 30 s.
6. **Who the user is**: all saved work is keyed on the token's `sub`, the UMS `person_id`. A person in
   two groups is two person ids, so two separate workspaces.
7. **Roles**: from `caps`, one capacity at a time and never merged (`src/auth/caps.ts`):
   `capacityForClass` (teacher of the class, else school_admin of its school), `capacityForPupil` (then
   guardian of that pupil), `pupilClassIds` (the pupil capacity's classes only, stamped on attempt
   events). Class names come from UMS `/v1/me/classes` (class names only): teachers' **My classes**, and the classes listed in the "Signed in as" tooltip (a pupil's own classes). Class ids are never shown.
8. **Names**: the token has none. The server reads the person's own name from UMS `/v1/me/person` to show
   "Signed in as …". It is kept in memory only, never stored, exported or logged.
9. **Sign-out** (`POST /bff/logout`): the server ends the Keycloak session at its `end_session_endpoint`
   (back-channel, with the refresh token), then deletes the app session. If Keycloak cannot confirm, the
   browser is sent to the end-session page on its way out.

POSTs must come from the site's own origin. Return paths after sign-in are same-site paths only.

## Where work is kept

Nothing is kept in the browser, signed in or not (guide rule 7).

- **Signed in**: work is saved on this server in SQLite (`/data/db-sim.sqlite` on the `db-sim-data`
  volume; `server/store.ts`), keyed on `person_id` with the `grp`, school and pupil class ids from the
  token. No names, emails, class names or rosters are stored. The page reads and writes it through
  `GET/DELETE /bff/work`, `PUT /bff/work/meta` and `PUT/DELETE /bff/work/tasks/<id>`.
- Every write is checked on the server: `403 school_read_only` when the token's `data` is `read_only`
  (a banner on every page; reading and export still work), `403 class_not_covered` when none of a
  pupil's classes is covered (`licensed: false` from `/v1/me/classes`; such classes are hidden).
- **Guests** work in memory only: they open a file to start and download a file to keep their work,
  and are asked before leaving with work not downloaded.
- Work from earlier versions found in this browser's IndexedDB (`database-practice`,
  `database-practice-u-<id>`) is moved once (to the server when signed in and the server copy is
  empty, into the open tab for a guest) and the browser copy deleted.
- Backups: a copy every day (`/data/backups`, last 7 kept), and one before each deploy.

## Exports and deletion

- `GET /bff/export`: the signed-in person's own work; `?class=<UMS class id>`: a teacher's class
  (covered classes only); `?school=<school id>`: a school admin's school. JSON download, audited.
- Admin commands in the sign-in container (ids only, never names):

  ```bash
  docker exec db-sim-bff node --experimental-strip-types server/admin.ts counts
  docker exec db-sim-bff node --experimental-strip-types server/admin.ts delete-person <person_id>
  docker exec db-sim-bff node --experimental-strip-types server/admin.ts delete-group <group_id>
  docker exec db-sim-bff node --experimental-strip-types server/admin.ts backup
  ```

## Data residency

Tokens and user data go only between the browser, this server, Keycloak and UMS, all in Saudi Arabia.
Nothing is sent to any other service. The sign-in server logs only the method, path and status of
failed requests (never a query string, token or name), and nginx does not log `/bff/` at all, because
the callback's query holds the one-time code.

## Settings (`.env` next to `compose.yml`)

| Variable | Used by | Value |
|---|---|---|
| `AUTH_PROVIDER` | site build and sign-in server | `ums` to switch on; unset or `off` = no sign-in |
| `PUBLIC_ORIGIN` | sign-in server | `https://db-sim.mr-salih.org` (the redirect URI is `<this>/bff/callback`) |
| `OIDC_ISSUER` | sign-in server | `https://auth.mr-salih.org/realms/mrsalih` (default) |
| `OIDC_CLIENT_ID` | sign-in server | `db-sim` (default) |
| `DB_SIM_OIDC_SECRET` | sign-in server | the Keycloak client secret. **Secret: only in `.env` on the server.** |
| `UMS_ORIGIN` | sign-in server | `https://ums.mr-salih.org` (default; also the token `iss`) |
| `UMS_AUDIENCE` | sign-in server | `db-sim` (default; the token `aud`) |
| `DB_SIM_DATA_DIR` | sign-in server | where the work store lives (`/data`, the `db-sim-data` volume) |

The sign-in server refuses to start with `AUTH_PROVIDER=ums`
and no secret or site origin.

## Needed on the identity side (not in this repository)

- Keycloak client `db-sim` in realm `mrsalih`: confidential (client authentication on), standard flow,
  PKCE S256, redirect URI `https://db-sim.mr-salih.org/bff/callback`, post-logout redirect URI
  `https://db-sim.mr-salih.org/*`, web origin `https://db-sim.mr-salih.org`.
- UMS knows db-sim as an app (client `db-sim`, audience `db-sim`). Each school must switch db-sim on,
  otherwise `/v1/context` answers 403 `app_not_enabled` (shown to the person with the guide's message).
- The UMS server must reach Keycloak's logout events for `sid` (already part of UMS's design).

## Local development

Start a sign-in server and the site side by side (the Vite dev server sends `/bff` to `:8090`, or to
`BFF_ORIGIN`):

```bash
AUTH_PROVIDER=ums PUBLIC_ORIGIN=http://localhost:5173 DB_SIM_OIDC_SECRET=... node --experimental-strip-types server/main.ts
VITE_AUTH_PROVIDER=ums npm run dev
```

`http://localhost:5173/bff/callback` must then be a redirect URI of the Keycloak client.

## Tests

- `npx vitest run tests/server tests/auth`: the sign-in server against a fake Keycloak and a fake UMS
  (PKCE, state, nonce, session rotation, renewal with a rotated refresh token, session end, UMS down,
  sign-out order, origin checks, no token ever reaching the browser), context and ID token verification
  (`tests/server/jwt.test.ts`), the work store, exports, `read_only` and `class_not_covered` and the
  admin commands (`tests/server/work.test.ts`), capacity checks (`tests/auth/caps.test.ts`) and the browser side
  (`tests/auth/ums.test.tsx`).
- `npm run e2e:ums`: a real browser through the real sign-in server against a fake Keycloak and UMS:
  work saved on the server and nothing in the browser, the progress page, groups, sign-out, and a guest.
- `scripts/release-test.sh`: the built containers, including the work store on its volume and the
  admin `counts` command.
