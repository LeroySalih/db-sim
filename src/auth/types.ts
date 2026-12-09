/** One of the person's classes, from UMS `GET /v1/me/classes` (names for display only, never stored). */
export interface ClassInfo {
  id: string
  name: string
  subject: string | null
  yearGroup: string | null
}
