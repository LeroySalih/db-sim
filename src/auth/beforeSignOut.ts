// Work still on its way to the server must arrive before sign-out ends the session (after that the
// server refuses it). The task workspace registers its save here; sign-out waits for each one.
const hooks = new Set<() => Promise<unknown>>()

/** Runs `fn` (and waits for it) before each sign-out; returns the function that removes it. */
export function beforeSignOut(fn: () => Promise<unknown>): () => void {
  hooks.add(fn)
  return () => void hooks.delete(fn)
}

/** Waits for every registered save (a failed one does not stop the sign-out), at most `limitMs`. */
export async function runBeforeSignOut(limitMs = 5000): Promise<void> {
  const all = Promise.allSettled([...hooks].map((f) => f()))
  await Promise.race([all, new Promise((r) => setTimeout(r, limitMs))])
}
