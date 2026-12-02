// add_image: the client sends a picture as base64; the store keeps it under public/lesson-assets with a
// name it derives itself (hash + safe name) and the tool returns the <img> tag to put in the lesson text.
// The size is checked on the base64 text BEFORE it is decoded.
import { z } from 'zod'
import { IMAGE_TYPES, sniffImage } from '../fsutil'
import { STORE_LIMITS } from '../store'
import { Refusal, done, storeErrors, type ToolDef } from './common'

/** Base64 characters for STORE_LIMITS.assetBytes bytes. */
export const MAX_IMAGE_BASE64 = Math.ceil(STORE_LIMITS.assetBytes / 3) * 4
/** Room for a `data:image/…;base64,` prefix and line breaks. */
const SLACK = 1024
const MAX_ALT = 300

const IMSG = {
  tooLarge: `dataBase64 is too large: a picture can be at most 1 MB (${MAX_IMAGE_BASE64.toLocaleString('en-GB')} base64 characters). Make the picture smaller (crop it, or save it as a JPEG) and try again with the smaller file.`,
  notBase64: 'dataBase64 is not valid base64: send the picture\'s bytes encoded as base64 (A–Z, a–z, 0–9, + and /, with = padding), optionally starting with "data:image/png;base64,".',
  empty: 'dataBase64 is empty: send the picture\'s bytes encoded as base64.',
  noAlt: 'alt is empty: describe the picture for pupils who cannot see it (for example "The Primary Key button in Design view").',
  longAlt: `alt is too long: keep it under ${MAX_ALT} characters and put longer explanations in the lesson text.`,
}

const escapeAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export const imageTools: ToolDef[] = [
  {
    name: 'add_image',
    title: 'Add a picture',
    description: 'Saves a PNG, JPEG, GIF or WebP picture (at most 1 MB) for lesson text and returns its url ("lesson-assets/…") and a ready <img> tag with the alt text: put that tag in bodyHtml with update_lesson. The type is decided by the picture\'s bytes; identical pictures are stored once.',
    input: {
      filename: z.string().describe('The picture\'s file name, e.g. "design-view.png". Only used to make a readable stored name.'),
      dataBase64: z.string().describe('The picture\'s bytes as base64 (a "data:image/…;base64," prefix is allowed). At most 1 MB of picture.'),
      alt: z.string().describe('What the picture shows, for pupils who cannot see it (1 to 300 characters).'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(args, ctx) {
      const raw = args.dataBase64 as string
      if (raw.length > MAX_IMAGE_BASE64 + SLACK) throw new Refusal([{ path: 'dataBase64', message: IMSG.tooLarge }])
      const alt = (args.alt as string).trim()
      if (alt === '') throw new Refusal([{ path: 'alt', message: IMSG.noAlt }])
      if (alt.length > MAX_ALT) throw new Refusal([{ path: 'alt', message: IMSG.longAlt }])
      const b64 = raw.replace(/^\s*data:image\/[a-z0-9.+-]+;base64,/i, '').replace(/\s+/g, '')
      if (b64 === '') throw new Refusal([{ path: 'dataBase64', message: IMSG.empty }])
      if (b64.length > MAX_IMAGE_BASE64) throw new Refusal([{ path: 'dataBase64', message: IMSG.tooLarge }])
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64) || b64.length % 4 === 1) throw new Refusal([{ path: 'dataBase64', message: IMSG.notBase64 }])
      const bytes = new Uint8Array(Buffer.from(b64, 'base64'))
      if (bytes.length > STORE_LIMITS.assetBytes) throw new Refusal([{ path: 'dataBase64', message: IMSG.tooLarge }])
      const kind = sniffImage(bytes)
      const mime = kind ? IMAGE_TYPES.get(kind)!.mime : 'application/octet-stream'
      const r = await ctx.store.putAsset(bytes, args.filename as string, mime)
      if (!r.ok) {
        throw new Refusal(storeErrors(r.errors, 'filename', 'get_lesson').map(e => ({ ...e, path: e.path === 'name' ? 'filename' : e.path === 'bytes' || e.path === 'mime' ? 'dataBase64' : e.path })))
      }
      // The tag as the sanitiser will store it, so the lesson text round-trips unchanged.
      const html = ctx.dom.sanitize(`<img src="${r.value.url}" alt="${escapeAttr(alt)}">`).html
      return done({ url: r.value.url, html, alt })
    },
  },
]

export const IMAGE_MESSAGES = IMSG
