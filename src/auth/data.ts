// The school's data agreement state, from the UMS context token's `data` claim
// (dino-ums docs/integration/03-context-token.md). No imports: the sign-in server uses it too.
export type DataState = 'active' | 'pilot' | 'none' | 'read_only'

/** Missing or unknown (an older UMS) counts as active. */
export const dataStateOf = (x: unknown): DataState => (x === 'pilot' || x === 'none' || x === 'read_only' ? x : 'active')

/** May db-sim save work for this school? Only `read_only` forbids it. */
export const canWrite = (d: DataState) => d !== 'read_only'
