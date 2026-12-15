import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { generateKeyPair, SignJWT } from 'jose'
import { cloudflare, Failure } from '../access.mjs'
import { teamServer } from '../server.mjs'

test('Access accepts a signed application JWT only for the configured team and audience', async () => {
  const keys = await generateKeyPair('RS256')
  const issuer = 'https://team.example',
    audience = 'overview'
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
  assert.equal(await gate(await token()), 'team-person')
  for (const payload of [
    { iss: 'different' },
    { aud: ['no'] },
    { exp: 10 },
    { sub: '' },
    { type: 'org' },
    { email: '' },
    { email: 'test@anotherjobbridge.team' },
    { email: 'test@jobbridge.team.example' },
  ])
    await assert.rejects(gate(await token(payload)), /access/)
  await assert.rejects(gate(undefined), /access/)
  await assert.rejects(gate('bogus'), /access/)
})

async function stub(t) {
  let time = Date.now()
  const origin = 'https://team.example'
  const server = teamServer({
    origin,
    now: () => time,
    verifyEdge: async (jwt) => {
      if (!jwt) throw new Failure(403, 'access')
      return jwt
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
    advance: (minutes) => {
      time += minutes * 60000
    },
  }
}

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
  assert.equal((await post('list', ready.cookie)).status, 200)
  advance(14)
  assert.equal((await post('list', ready.cookie, { background: true })).status, 200)
  advance(2)
  assert.equal((await post('list', ready.cookie)).status, 401)
  const active = await complete()
  await post('logout', active.cookie)
  assert.equal((await post('list', active.cookie)).status, 401)
  const bound = await complete()
  for (let i = 0; i < 4; i++) {
    advance(10)
    assert.equal((await post('list', bound.cookie)).status, 200)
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
