import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { get } from 'node:http'
import { generateKeyPair, SignJWT } from 'jose'
import { cloudflare, Failure } from '../access.mjs'
import { teamServer } from '../server.mjs'

test('Access accepts a signed application JWT only for the configured team and audience', async () => {
  const keys = await generateKeyPair('RS256')
  const issuer = 'https://team.example',
    audience = 'admin'
  const gate = cloudflare(issuer, audience, keys.publicKey)
  const token = (overrides = {}) =>
    new SignJWT({
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 3600,
      iss: issuer,
      aud: [audience],
      type: 'app',
      sub: 'team-person',
      email: 'team@jobbridge.team',
      ...overrides,
    })
      .setProtectedHeader({ alg: 'RS256' })
      .sign(keys.privateKey)
  const iat = Math.floor(Date.now() / 1000)
  assert.deepEqual(await gate(await token({ iat })), { subject: 'team-person', issuedAt: iat * 1000 })
  for (const email of ['staff@jobbrid.ge', 'team@JOBBRIDGE.TEAM', 'staff@JOBBRID.GE']) {
    assert.equal((await gate(await token({ email }))).subject, 'team-person')
  }
  for (const payload of [
    { iss: 'different' },
    { aud: ['overview'] },
    { aud: ['no'] },
    { exp: 10 },
    { sub: '' },
    { type: 'org' },
    { email: '' },
    { email: 'test@anotherjobbridge.team' },
    { email: 'test@jobbrid.ge.example' },
    { email: 'test@anotherjobbrid.ge' },
    { email: 'test@jobbridge.app' },
    { email: 'test@other@jobbrid.ge' },
    { email: 'test@jobbrid.ge', aud: ['different'] },
    { email: 'test@jobbridge.team.example' },
  ])
    await assert.rejects(gate(await token(payload)), /access/)
  await assert.rejects(gate(undefined), /access/)
  await assert.rejects(gate('bogus'), /access/)
})

async function stub(t, age = 0) {
  let time = Date.now()
  let issuedAt = time - age
  const origin = 'https://team.example'
  const server = teamServer({
    origin,
    now: () => time,
    verifyEdge: async (jwt) => {
      if (!jwt) throw new Failure(403, 'access')
      return { subject: jwt, issuedAt }
    },
    newAccount: () => ({
      login: async () => 'verify',
      close: async () => {},
      verify: async (code) => {
        if (code !== '000000') throw new Failure(422, 'code')
        return { role: 'admin' }
      },
      rpc: async (command) => ({ command }),
    }),
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const { port } = server.address()
  const post = async (action, cookie = '', data = {}, extra = {}) => {
    const http = await import('node:http')
    return new Promise((resolve, reject) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port,
          path: '/api',
          method: 'POST',
          headers: {
            Host: 'team.example',
            Origin: origin,
            Cookie: cookie,
            'cf-access-jwt-assertion': 'alice',
            'Content-Type': 'application/json',
            ...extra,
          },
        },
        (res) => {
          let body = ''
          res.on('data', (d) => (body += d))
          res.on('end', () =>
            resolve({
              status: res.statusCode,
              headers: res.headers,
              body: JSON.parse(body),
              cookie: res.headers['set-cookie']?.[0].split(';')[0],
            }),
          )
        },
      )
      req.on('error', reject)
      req.end(JSON.stringify({ action, ...data }))
    })
  }
  const login = async () => post('login', '', { email: 'alice@example.test', password: 'test' })
  const complete = async () => post('verify', (await login()).cookie, { code: '000000' })
  return {
    post,
    login,
    complete,
    renew: () => {
      issuedAt = time
    },
    advance: (minutes) => {
      time += minutes * 60000
    },
  }
}

async function explain(post, cookie) {
  const reply = await post('purpose', cookie, { purpose: 'Offene Meldungen prüfen' })
  assert.equal(reply.body.step, 'ready')
  assert.doesNotMatch(JSON.stringify(reply), /Offene Meldungen/)
  assert.ok(reply.headers['x-team-page'])
  return { 'X-Team-Page': reply.headers['x-team-page'] }
}

test('Only the first document receives credit for a fresh Access session, and only after MFA', async (t) => {
  const { post, login, advance, renew } = await stub(t)
  const entry = await post('state')
  const proof = { 'X-Team-Page': entry.headers['x-team-page'] }
  assert.equal(entry.body.step, 'login')
  assert.ok(proof['X-Team-Page'])
  assert.equal((await post('state')).headers['x-team-page'], undefined)
  assert.equal((await post('list', '', {}, proof)).status, 401)
  const first = await login()
  const ready = await post('verify', first.cookie, { code: '000000' }, proof)
  assert.equal(ready.body.step, 'ready')
  const cookie = ready.cookie
  const page = { 'X-Team-Page': ready.headers['x-team-page'] }
  assert.notEqual(page['X-Team-Page'], proof['X-Team-Page'])
  assert.equal((await post('list', cookie, {}, page)).status, 200)
  assert.equal((await post('state', cookie, {}, page)).body.step, 'ready')
  for (const other of [{}, proof, { 'X-Team-Page': 'unknown' }]) {
    assert.deepEqual((await post('state', cookie, {}, other)).body, { step: 'purpose' })
    for (const cmd of ['list', 'detail', 'register', 'approved'])
      assert.equal((await post(cmd, cookie, {}, other)).status, 403)
  }
  const another = await explain(post, cookie)
  assert.notEqual(another['X-Team-Page'], page['X-Team-Page'])
  for (const tab of [page, another]) assert.equal((await post('list', cookie, {}, tab)).status, 200)
  advance(1)
  renew()
  assert.equal((await post('list', cookie, {}, another)).status, 403)
  assert.equal((await post('state', cookie)).body.step, 'ready')
  assert.deepEqual((await post('state', cookie)).body, { step: 'purpose' })
})

test('An existing Access session needs a purpose for each opening, with no case data before admission', async (t) => {
  const { post, login, complete } = await stub(t, 60000)
  assert.equal((await post('state')).headers['x-team-page'], undefined)
  assert.equal((await post('purpose', (await login()).cookie, { purpose: 'Prüfung' })).status, 403)
  const first = await complete()
  assert.deepEqual(first.body, { step: 'purpose' })
  for (const purpose of ['', '         ', 'ok', '.....', 'x'.repeat(241), ['Arbeit'], 'Test\u200btest']) {
    assert.equal((await post('purpose', first.cookie, { purpose })).status, 422)
  }
  assert.equal((await post('list', first.cookie)).status, 403)
  const tab = await explain(post, first.cookie)
  assert.equal((await post('list', first.cookie, {}, tab)).status, 200)
  const other = await complete()
  assert.equal((await post('list', other.cookie, {}, tab)).status, 403)
  assert.equal((await post('list', '', {}, tab)).status, 401)
  await post('logout', first.cookie)
  assert.equal((await post('list', first.cookie, {}, tab)).status, 401)
})

test('Old sessions and late completions never inherit a first-page admission', async (t) => {
  const { post, login, advance } = await stub(t)
  const page = (await post('state')).headers['x-team-page']
  assert.ok(page)
  advance(11)
  const verification = await post(
    'verify',
    (await login()).cookie,
    { code: '000000' },
    { 'X-Team-Page': page },
  )
  assert.deepEqual(verification.body, { step: 'purpose' })
  assert.equal((await post('state', verification.cookie)).headers['x-team-page'], undefined)
  const late = await stub(t)
  late.advance(3)
  assert.equal((await late.post('state')).headers['x-team-page'], undefined)
})

test('Origin, exact Host, JSON, signed edge, payload bounds and no caching', async (t) => {
  const { post } = await stub(t)
  for (const extra of [
    { Origin: 'https://other.example' },
    { Host: 'other.example' },
    { 'Sec-Fetch-Site': 'cross-site' },
    { 'cf-access-jwt-assertion': '' },
  ])
    assert.equal((await post('state', '', {}, extra)).status, 403)
  assert.equal((await post('state', '', {}, { 'Content-Type': 'text/plain' })).status, 415)
  assert.equal((await post('state', '', { x: 'a'.repeat(14000) })).status, 413)
  const res = await post('state')
  assert.match(res.headers['cache-control'], /no-store/)
  assert.equal(res.headers['cross-origin-embedder-policy'], 'require-corp')
  assert.match(res.headers['content-security-policy'], /frame-ancestors 'none'/)
})

test('Isolated sessions, MFA, rotation, logout and idle deadline despite polling', async (t) => {
  const { login, post, advance, complete } = await stub(t)
  const first = await login()
  assert.equal((await post('list', first.cookie)).status, 403)
  const pre = await login()
  const ready = await post('verify', pre.cookie, { code: '000000' })
  assert.notEqual(ready.cookie, pre.cookie)
  assert.equal((await post('list', pre.cookie)).status, 401)
  assert.equal((await post('list', ready.cookie, {}, { 'cf-access-jwt-assertion': 'bob' })).status, 401)
  const open = await explain(post, ready.cookie)
  assert.equal((await post('list', ready.cookie, {}, open)).status, 200)
  advance(14)
  assert.equal((await post('list', ready.cookie, { background: true }, open)).status, 200)
  advance(2)
  assert.equal((await post('list', ready.cookie)).status, 401)
  const active = await complete()
  await post('logout', active.cookie)
  assert.equal((await post('list', active.cookie)).status, 401)
  const bound = await complete()
  const current = await explain(post, bound.cookie)
  for (let i = 0; i < 4; i++) {
    advance(10)
    assert.equal((await post('list', bound.cookie, {}, current)).status, 200)
  }
  advance(6)
  assert.equal((await post('list', bound.cookie)).status, 401)
})

test('Stops code guessing, expires incomplete logins and limits retries', async (t) => {
  const { login, post, advance } = await stub(t)
  const first = await login()
  for (let i = 0; i < 5; i++)
    assert.equal((await post('verify', first.cookie, { code: '000001' })).status, 422)
  assert.equal((await post('verify', first.cookie, { code: '000000' })).status, 401)
  const next = await login()
  advance(6)
  assert.equal((await post('verify', next.cookie, { code: '000000' })).status, 401)
  for (let i = 0; i < 6; i++) await login()
  assert.equal((await login()).status, 429)
})

test('Browser denial stays private and only a signed assertion opens the JobBridge login', async (t) => {
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  const issuer = 'https://team.example'
  const audience = 'admin'
  const server = teamServer({
    origin: 'https://admin.jobbridge.team',
    verifyEdge: cloudflare(issuer, audience, publicKey),
    newAccount: () => {
      throw new Error('No login during a page request')
    },
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const token = await new SignJWT({ type: 'app', email: 'staff@jobbrid.ge' })
    .setSubject('anonymous-example')
    .setAudience(audience)
    .setIssuer(issuer)
    .setIssuedAt()
    .setExpirationTime('1m')
    .setProtectedHeader({ alg: 'RS256' })
    .sign(privateKey)
  const open = (headers) =>
    new Promise((resolve, reject) => {
      get(
        'http://127.0.0.1:' + server.address().port + '/',
        { headers: { host: 'admin.jobbridge.team', ...headers } },
        (res) => {
          let body = ''
          res.on('data', (d) => (body += d))
          res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }))
        },
      ).on('error', reject)
    })
  const denied = await open({ 'cf-access-jwt-assertion': 'invalid', cookie: 'CF_Authorization=' + token })
  assert.equal(denied.status, 403)
  assert.match(denied.headers['content-type'], /text\/html/)
  assert.match(denied.body, /Zugang prüfen/)
  assert.doesNotMatch(denied.body, /error|staff@|password|app\.js/i)
  const pass = await open({ 'cf-access-jwt-assertion': token })
  assert.equal(pass.status, 200)
  assert.match(pass.body, /app\.js/)
})
