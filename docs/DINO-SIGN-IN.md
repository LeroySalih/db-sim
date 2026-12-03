# Signing in with DINO

This is the sign-in used while `AUTH_PROVIDER` is `dino` (the default). For the school identity service (`AUTH_PROVIDER=ums`), see [UMS-SIGN-IN.md](UMS-SIGN-IN.md).

Pupils can optionally sign in with DINO (https://dino.mr-salih.org). The site works signed out exactly as before.
Pupil work stays in the browser, in a separate store for each DINO user; nothing is sent to a server (that is a later phase).

## 1. Register the client in DINO (`/admin/oauth`)

| Field | Value |
|---|---|
| Client type | Sign-in (public client; PKCE S256, no secret) |
| client_id | `db-sim` |
| Name | Database Practice |
| Redirect URIs (exact) | `https://db-sim.mr-salih.org/auth/callback` and `http://localhost:5173/auth/callback` |
| Roles | pupil, teacher, admin, technician |
| Scopes | `profile`, `groups` (both are requested: `profile` lets `/oauth/userinfo` return the display name, `groups` gives class ids; DINO's `readUserinfo` returns `name` only when the token has `profile`) |
| Audience | `db-sim` |
| Access token lifetime | 900 seconds |
| Refresh token lifetime | 604800 seconds |

Add any other address the site is opened from (for example a school LAN name) as a further exact redirect URI.

## 2. Build settings

Vite bakes these into the site **when it is built**. Copy `.env.example` to `.env` next to `compose.yml`:

```
VITE_DINO_ORIGIN=https://dino.mr-salih.org
VITE_DINO_CLIENT_ID=db-sim
VITE_DINO_AUDIENCE=db-sim
```

Without `VITE_DINO_ORIGIN` sign-in is off: no button and no network calls. Deploy with:

```bash
git pull && docker compose up -d --build
```

For local work, put the same three lines in `.env.local`, run `npm run dev`, and open http://localhost:5173.

## 3. How it behaves

- Authorization code + PKCE; `state` and the code verifier are random (32 bytes) and kept in `sessionStorage` only while the pupil is at DINO, with the same-site path to return to (the simulator, `/app`, when sign-in starts from the landing page). The code is removed from the address bar at once.
- The access token (RS256 JWT) is checked in the browser against `/oauth/jwks` (algorithm, `typ`, `iss`, `aud`, `exp`, `nbf`, `token_use`, `sid`, `client_id`) and kept in memory only. The refresh token is in `localStorage` (`database-practice.dino.refresh`).
- Refresh tokens rotate, so refreshes run one at a time across tabs (Web Locks) and read the stored token inside the lock.
- Work is saved in IndexedDB `database-practice-u-<DINO user id>`; signed-out work stays in `database-practice`.
- Attempt events and exported progress files carry the DINO user id and class ids (no names or emails).
- The display name comes from `/oauth/userinfo` after sign-in, is shown as "Signed in as <name>" (classes and roles only in its tooltip) and is kept in memory only (never in storage, exports or events). A sign-in made before `profile` was requested keeps its old scopes on every refresh, so on load the app sends such a user back through DINO once per tab (no consent page for DINO's own apps) to pick up `profile`. An email, which DINO gives to teachers and admins, is never read.
- `useDinoSession()` and `useGroups()` (`src/auth/react.tsx`) give later features `user`, `roles`, `groupIds`, `isTeacher` and, for teachers and admins, `groups` from `/oauth/groups`.

Tests: `npx vitest run tests/auth`; end to end against a fake DINO: `npm run e2e:dino`.
