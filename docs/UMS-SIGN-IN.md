# Signing in with the school identity service (UMS)

With `AUTH_PROVIDER=ums`, pupils and teachers sign in through Keycloak (`https://auth.mr-salih.org`, realm
`mrsalih`) and the school identity service UMS (`https://ums.mr-salih.org`). Design:
[LeroySalih/dino-ums docs/design/02-auth-and-tokens.md and 03-api.md](https://github.com/LeroySalih/dino-ums/tree/main/docs/design).
With `AUTH_PROVIDER=dino` (the default until UMS sign-in is tested) everything works as in
[DINO-SIGN-IN.md](DINO-SIGN-IN.md). The site still works signed out either way.

## How it works

The site is static, but the Keycloak refresh token and the client secret must stay off the browser, so a
small sign-in server runs next to it (`server/`, Node 22 with no npm packages, container `db-sim-bff`).
nginx sends `/bff/` to it. The browser holds no tokens: it gets a cookie (`dbsim_session`, HttpOnly,
Secure, SameSite=Lax, path `/bff`) and asks `/bff/session` what the verified context token says.

1. **Sign in** (`GET /bff/login`): authorization code + PKCE (S256) against Keycloak, `scope=openid`,
   with `state` and `nonce`. db-sim is a confidential client (`db-sim`, secret `DB_SIM_OIDC_SECRET`).
   Keycloak's own "pupil card" page (school code, pupil ID, PIN) needs nothing here.
2. **Callback** (`GET /bff/callback`): checks `state`, exchanges the code (with the secret and the PKCE
   verifier), verifies the ID token (signature from Keycloak's JWKS, `iss`, `aud`, `nonce`), and starts a
   new session id. The Keycloak refresh token is kept in the server's memory only.
3. **Groups**: `GET /v1/me/groups` with the Keycloak access token. One group is used straight away;
   several are offered in a picker ("Which school or group?"), and later under **Switch group** in the
   title bar. No groups, or no UMS account: the person is told to ask their teacher.
4. **Context token**: `POST /v1/context {"group_id": ...}` with the Keycloak access token. The answer is
   verified against `https://ums.mr-salih.org/.well-known/jwks.json`: RS256 only, `typ` `at+jwt`, `iss` =
   the UMS origin, `aud` = `db-sim`, `exp` and `nbf` (30 s clock skew), and `sub`, `grp`, `caps` present.
5. **Renewal**: the page asks `/bff/session` 90 s before the token expires; the server then uses the
   refresh token (Keycloak may rotate it) and `POST /v1/context` again. If Keycloak says the session is
   over, or UMS refuses (account suspended, removed from the group), db-sim signs the person out. If
   either cannot be reached, the page works signed out and tries again in 30 s.
6. **Who the user is**: all saved work is keyed on the token's `sub`, the UMS `person_id`. DINO user ids
   became person_ids in the migration, so work saved under a DINO sign-in (`database-practice-u-<id>` in
   IndexedDB) opens unchanged. A person in two groups is two person ids, so two separate workspaces.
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

## Data residency

Tokens and user data go only between the browser, this server, Keycloak and UMS, all in Saudi Arabia.
Nothing is sent to any other service. The sign-in server logs only the method, path and status of
failed requests (never a query string, token or name), and nginx does not log `/bff/` at all, because
the callback's query holds the one-time code.

## Settings (`.env` next to `compose.yml`)

| Variable | Used by | Value |
|---|---|---|
| `AUTH_PROVIDER` | site build and sign-in server | `ums` to switch on; `dino` (default) keeps DINO sign-in |
| `PUBLIC_ORIGIN` | sign-in server | `https://db-sim.mr-salih.org` (the redirect URI is `<this>/bff/callback`) |
| `OIDC_ISSUER` | sign-in server | `https://auth.mr-salih.org/realms/mrsalih` (default) |
| `OIDC_CLIENT_ID` | sign-in server | `db-sim` (default) |
| `DB_SIM_OIDC_SECRET` | sign-in server | the Keycloak client secret. **Secret: only in `.env` on the server.** |
| `UMS_ORIGIN` | sign-in server | `https://ums.mr-salih.org` (default; also the token `iss`) |
| `UMS_AUDIENCE` | sign-in server | `db-sim` (default; the token `aud`) |

The `VITE_DINO_*` settings are only for `AUTH_PROVIDER=dino`. Deploy with
`git pull && docker compose up -d --build`. The sign-in server refuses to start with `AUTH_PROVIDER=ums`
and no secret or site origin.

## Needed on the identity side (not in this repository)

- Keycloak client `db-sim` in realm `mrsalih`: confidential (client authentication on), standard flow,
  PKCE S256, redirect URI `https://db-sim.mr-salih.org/bff/callback`, post-logout redirect URI
  `https://db-sim.mr-salih.org/*`, web origin `https://db-sim.mr-salih.org`.
- UMS must know the client: `UMS_APPS` needs `db-sim=db-sim` (for example `dino=dino,db-sim=db-sim`),
  otherwise `/v1/me/groups` and `/v1/context` answer 403 `unknown_client`.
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
  (`tests/server/jwt.test.ts`), capacity checks (`tests/auth/caps.test.ts`) and the browser side
  (`tests/auth/ums.test.tsx`).
- `npm run e2e:ums`: a real browser through the real sign-in server against a fake Keycloak and UMS.
