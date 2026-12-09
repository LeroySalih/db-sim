// A fake Keycloak realm and a fake UMS on one port, for the UMS sign-in end-to-end test (never the
// real ones). Keycloak: discovery, authorize (redirects straight back with a code), token (checks the
// client secret and PKCE S256 for real, rotates refresh tokens), certs, logout. UMS: /v1/me/groups,
// /v1/context (real RS256 context tokens), jwks, /v1/me/person, /v1/me/classes.
// Test control: POST /__set {persons:[...]} chooses who signs in next; GET /__log lists what happened.
import { createHash, createSign, generateKeyPairSync, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'

const PORT = Number(process.env.FAKE_IDP_PORT ?? 5299)
const ORIGIN = `http://localhost:${PORT}`
const ISSUER = `${ORIGIN}/realms/mrsalih`
const OIDC = `${ISSUER}/protocol/openid-connect`
const SECRET = 'e2e-secret'
const b64u = (b) => Buffer.from(b).toString('base64url')
const key = (kid) => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  return { privateKey, jwk: { ...publicKey.export({ format: 'jwk' }), use: 'sig', alg: 'RS256', kid } }
}
const kc = key('kc')
const ums = key('ums')
const jwt = (k, header, claims) => {
  const input = `${b64u(JSON.stringify({ alg: 'RS256', kid: k.jwk.kid, ...header }))}.${b64u(JSON.stringify(claims))}`
  return `${input}.${b64u(createSign('RSA-SHA256').update(input).sign(k.privateKey))}`
}

const pupil = { personId: 'person-sara-7', groupId: 'grp-1', groupName: 'Westfield School', caps: [{ r: 'pupil', school: 'sch-1', classes: ['cls-10A'] }], given: 'Sara', family: 'Ahmed' }
let persons = [pupil]
const codes = new Map() // code -> { challenge, nonce, persons }
const refresh = new Map() // token -> { sid, persons }
const access = new Map() // token -> { sid, persons }
const contexts = new Map() // context token -> person
const ended = new Set() // ended Keycloak sids
const log = []

const send = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'content-type': 'application/json', ...headers })
  res.end(status === 204 ? undefined : JSON.stringify(body))
}
const readBody = (req) => new Promise((r) => { let s = ''; req.on('data', (c) => (s += c)); req.on('end', () => r(s)) })
const issue = (who) => {
  const a = `kc-access-${randomBytes(8).toString('hex')}`
  const r = `kc-refresh-${randomBytes(8).toString('hex')}`
  access.set(a, who)
  refresh.set(r, who)
  return { access_token: a, refresh_token: r, expires_in: 300 }
}

createServer(async (req, res) => {
  const url = new URL(req.url, ORIGIN)
  const body = req.method === 'POST' ? await readBody(req) : ''
  if (url.pathname === '/__set') { persons = JSON.parse(body).persons; return send(res, 200, {}) }
  if (url.pathname === '/__log') return send(res, 200, log)

  // ---- Keycloak ----
  if (url.pathname === '/realms/mrsalih/.well-known/openid-configuration')
    return send(res, 200, { issuer: ISSUER, authorization_endpoint: `${OIDC}/auth`, token_endpoint: `${OIDC}/token`, jwks_uri: `${OIDC}/certs`, end_session_endpoint: `${OIDC}/logout` })
  if (url.pathname === '/realms/mrsalih/protocol/openid-connect/certs') return send(res, 200, { keys: [kc.jwk] })
  if (url.pathname === '/realms/mrsalih/protocol/openid-connect/auth') {
    const q = url.searchParams
    if (q.get('client_id') !== 'db-sim' || q.get('scope') !== 'openid' || q.get('code_challenge_method') !== 'S256' || !q.get('state') || !q.get('nonce')) return send(res, 400, { error: 'invalid_request' })
    log.push('authorize')
    const code = randomBytes(16).toString('hex')
    codes.set(code, { challenge: q.get('code_challenge'), nonce: q.get('nonce'), persons, redirect: q.get('redirect_uri') })
    const back = new URL(q.get('redirect_uri'))
    back.search = new URLSearchParams({ code, state: q.get('state'), session_state: 'x' }).toString()
    res.writeHead(302, { location: back.toString() })
    return res.end()
  }
  if (url.pathname === '/realms/mrsalih/protocol/openid-connect/token' && req.method === 'POST') {
    const p = new URLSearchParams(body)
    if (p.get('client_id') !== 'db-sim' || p.get('client_secret') !== SECRET) return send(res, 401, { error: 'unauthorized_client' })
    if (p.get('grant_type') === 'authorization_code') {
      const c = codes.get(p.get('code'))
      codes.delete(p.get('code'))
      if (!c || createHash('sha256').update(p.get('code_verifier') ?? '').digest('base64url') !== c.challenge || p.get('redirect_uri') !== c.redirect) return send(res, 400, { error: 'invalid_grant' })
      const who = { sid: `sid-${randomBytes(4).toString('hex')}`, persons: c.persons }
      const iat = Math.floor(Date.now() / 1000)
      log.push('code')
      return send(res, 200, { ...issue(who), id_token: jwt(kc, { typ: 'JWT' }, { iss: ISSUER, aud: 'db-sim', sub: 'kc-sub', iat, exp: iat + 300, nonce: c.nonce, sid: who.sid }) })
    }
    if (p.get('grant_type') === 'refresh_token') {
      const who = refresh.get(p.get('refresh_token'))
      refresh.delete(p.get('refresh_token'))
      if (!who || ended.has(who.sid)) return send(res, 400, { error: 'invalid_grant' })
      log.push('refresh')
      return send(res, 200, issue(who))
    }
    return send(res, 400, { error: 'unsupported_grant_type' })
  }
  if (url.pathname === '/realms/mrsalih/protocol/openid-connect/logout' && req.method === 'POST') {
    const p = new URLSearchParams(body)
    const who = refresh.get(p.get('refresh_token'))
    if (p.get('client_secret') !== SECRET || !who) return send(res, 400, { error: 'invalid_grant' })
    ended.add(who.sid)
    log.push('logout')
    return send(res, 204)
  }

  // ---- UMS ----
  if (url.pathname === '/.well-known/jwks.json') return send(res, 200, { keys: [ums.jwk] })
  const bearer = (req.headers.authorization ?? '').replace(/^Bearer /, '')
  if (url.pathname === '/v1/me/groups' || url.pathname === '/v1/context') {
    const who = access.get(bearer)
    if (!who || ended.has(who.sid)) return send(res, 401, { error: 'bad_token' })
    if (url.pathname === '/v1/me/groups') {
      log.push('groups')
      return send(res, 200, { groups: who.persons.map((p) => ({ group_id: p.groupId, name: p.groupName, kind: 'school', person_id: p.personId, schools: [{ id: 's', name: p.groupName, short_code: 'w' }], caps: p.caps })) })
    }
    const gid = JSON.parse(body).group_id
    const p = who.persons.find((x) => x.groupId === gid)
    if (!p) return send(res, 403, { error: 'not_in_group' })
    const iat = Math.floor(Date.now() / 1000)
    const t = jwt(ums, { typ: 'at+jwt' }, { iss: ORIGIN, aud: 'db-sim', sub: p.personId, acct: 'acct-1', grp: p.groupId, caps: p.caps, sid: who.sid, iat, nbf: iat, exp: iat + 900, jti: randomBytes(6).toString('hex') })
    contexts.set(t, p)
    log.push(`context:${gid}`)
    return send(res, 200, { context_token: t, token_type: 'Bearer', expires_in: 900 })
  }
  const me = contexts.get(bearer)
  if (!me) return send(res, 401, { error: 'bad_token' })
  if (url.pathname === '/v1/me/person') return send(res, 200, { id: me.personId, given_name: me.given, family_name: me.family, group_name: me.groupName })
  if (url.pathname === '/v1/me/classes')
    return send(res, 200, {
      classes: [
        ...(me.caps.some((c) => c.r === 'teacher') ? [{ id: 'cls-7A', code: '7A', name: '7A Computing', subject: 'Computing', year_group: 7, role: 'teacher' }] : []),
        ...(me.caps.some((c) => c.r === 'pupil') ? [{ id: 'cls-10A', code: '10A', name: '10A ICT', subject: 'ICT', year_group: 10, role: 'pupil' }] : []),
      ],
    })
  send(res, 404, { error: 'not_found' })
}).listen(PORT, () => console.log(`fake Keycloak + UMS on ${ORIGIN}`))
