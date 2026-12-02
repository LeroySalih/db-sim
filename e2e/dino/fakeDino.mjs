// A fake DINO for the end-to-end test: authorize (redirects straight back with a code), token (checks
// PKCE S256 for real, rotates refresh tokens), jwks, groups, revoke. Signs real RS256 JWTs.
// Test control: POST /__set {sub, roles, groups, pupils} chooses who signs in next. Never the real DINO.
import { createHash, createSign, generateKeyPairSync, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'

const PORT = Number(process.env.FAKE_DINO_PORT ?? 5199)
const ORIGIN = `http://localhost:${PORT}`
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const jwk = { ...publicKey.export({ format: 'jwk' }), use: 'sig', alg: 'RS256', kid: 'e2e' }
const b64u = (b) => Buffer.from(b).toString('base64url')

let who = { sub: "pupil-1", roles: ["pupil"], groups: ["10A"], pupils: [], name: "Pupil One" }
const codes = new Map() // code -> { challenge, who }
const refresh = new Map() // token -> who
const log = []

function jwt(w) {
  const iat = Math.floor(Date.now() / 1000)
  const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'at+jwt', kid: 'e2e' }))
  const body = b64u(JSON.stringify({
    token_use: 'user', iss: ORIGIN, sub: w.sub, aud: 'db-sim', iat, nbf: iat, exp: iat + 900, jti: randomBytes(8).toString('hex'),
    sid: 'sid-' + w.sub, client_id: 'db-sim', scope: 'profile groups', roles: w.roles, groups: w.groups.map((id) => ({ id })),
  }))
  const sig = createSign('RSA-SHA256').update(`${head}.${body}`).sign(privateKey)
  return `${head}.${body}.${b64u(sig)}`
}

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
const send = (res, status, body, extra = {}) => {
  res.writeHead(status, { 'content-type': 'application/json', ...cors, ...extra })
  res.end(typeof body === 'string' ? body : JSON.stringify(body))
}
const readBody = (req) => new Promise((r) => { let s = ''; req.on('data', (c) => (s += c)); req.on('end', () => r(s)) })

createServer(async (req, res) => {
  const url = new URL(req.url, ORIGIN)
  if (req.method === 'OPTIONS') return send(res, 204, '')
  if (url.pathname === '/oauth/authorize') {
    const q = url.searchParams
    if (q.get('client_id') !== 'db-sim' || q.get('code_challenge_method') !== 'S256' || !q.get('state') || !q.get('code_challenge')) return send(res, 400, { error: 'invalid_request' })
    const code = randomBytes(16).toString('hex')
    codes.set(code, { challenge: q.get('code_challenge'), who })
    const back = new URL(q.get('redirect_uri'))
    back.search = new URLSearchParams({ code, state: q.get('state') }).toString()
    res.writeHead(302, { location: back.toString() })
    return res.end()
  }
  if (url.pathname === '/oauth/token' && req.method === 'POST') {
    const p = new URLSearchParams(await readBody(req))
    let w
    if (p.get('grant_type') === 'authorization_code') {
      const c = codes.get(p.get('code'))
      codes.delete(p.get('code'))
      const ok = c && createHash('sha256').update(p.get('code_verifier') ?? '').digest('base64url') === c.challenge
      if (!ok) return send(res, 400, { error: 'invalid_grant' })
      w = c.who
    } else if (p.get('grant_type') === 'refresh_token') {
      w = refresh.get(p.get('refresh_token'))
      refresh.delete(p.get('refresh_token'))
      if (!w) return send(res, 400, { error: 'invalid_grant' })
    } else return send(res, 400, { error: 'unsupported_grant_type' })
    const rt = randomBytes(24).toString('hex')
    refresh.set(rt, w)
    return send(res, 200, { access_token: jwt(w), token_type: 'Bearer', expires_in: 900, refresh_token: rt, scope: 'profile groups' })
  }
  if (url.pathname === '/oauth/userinfo') {
    const bearer = req.headers.authorization ?? ''
    if (!bearer.startsWith('Bearer ')) return send(res, 401, { error: 'invalid_token' })
    const claims = JSON.parse(Buffer.from(bearer.split('.')[1], 'base64url').toString())
    return send(res, 200, { sub: claims.sub, roles: claims.roles, name: who.name ?? 'Test Person', email: 'secret@school.test' })
  }
  if (url.pathname === '/oauth/jwks') return send(res, 200, { keys: [jwk] })
  if (url.pathname === '/oauth/revoke' && req.method === 'POST') {
    const p = new URLSearchParams(await readBody(req))
    refresh.delete(p.get('token'))
    log.push('revoke')
    return send(res, 200, {})
  }
  if (url.pathname === '/oauth/groups') {
    const bearer = req.headers.authorization ?? ''
    if (!bearer.startsWith('Bearer ')) return send(res, 401, { error: 'invalid_token' })
    const claims = JSON.parse(Buffer.from(bearer.split('.')[1], 'base64url').toString())
    if (!claims.roles.some((r) => r === 'teacher' || r === 'admin')) return send(res, 403, { error: 'forbidden' })
    return send(res, 200, who.groups.map((id) => ({ id, name: id, subject: 'ICT', year_group: '10', pupils: who.pupils })))
  }
  if (url.pathname === '/__set' && req.method === 'POST') { who = JSON.parse(await readBody(req)); return send(res, 200, {}) }
  if (url.pathname === '/__log') return send(res, 200, log)
  send(res, 404, {})
}).listen(PORT, () => console.log(`fake DINO on ${ORIGIN}`))
