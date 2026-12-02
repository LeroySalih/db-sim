# DINO sign-in (design note)

Goal: pupils may sign in with DINO (OAuth, PKCE, public client `db-sim`); the site works signed out exactly as before.

- **Off switch.** `VITE_DINO_ORIGIN` unset = feature off: no buttons, no network calls.
- **Module** `src/auth/`: `pkce`, `authorize` (URL, callback parsing), `jwt` (WebCrypto RS256 verification), `client` (`DinoAuth`: sign-in, refresh, sign-out, groups; all I/O injected), `react` (provider and `useDinoSession`/`useGroups`), `AccountControl`.
- **Tokens.** Access token in memory only. Refresh token in `localStorage` (`database-practice.dino.refresh`); `code_verifier`/`state` in `sessionStorage` for the redirect. Refreshes rotate the token, so they run under a Web Lock (`database-practice-dino-refresh`) that re-reads the stored token inside the lock; one in-flight refresh per tab.
- **Unreachable DINO.** Network error or 5xx on refresh keeps the refresh token and runs signed out (anonymous workspace) with a notice, retrying later; `invalid_grant` ends the sign-in.
- **Storage.** Signed in: IndexedDB `database-practice-u-<sub>` and writer lock `database-practice-writer-u-<sub>`; signed out: the existing `database-practice` database, untouched. `TaskProvider` is remounted (`key`) when the user changes. No schema bump: attempt events and the export gain optional `userId`/`groupIds` (and `user` on the file), which older readers ignore. Importing a file made by another user asks an extra question first.
- **Groups.** JWT `groups` claim gives the group ids (pupils); teachers/admins also read `GET /oauth/groups` (403 handled quietly).
- **Not built:** server-side storage or checking.
