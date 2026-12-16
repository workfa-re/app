import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { Failure, account, cloudflare } from './access.mjs'

const prefix = '/'
const cookie = '__Host-jb-team'
const minute = 60000
const randomId = () => randomBytes(32).toString('base64url')
const assets = new Map(
  Object.entries({
    'index.html': 'text/html; charset=utf-8',
    'slots.mjs': 'text/javascript; charset=utf-8',
    'app.js': 'text/javascript; charset=utf-8',
    'app.css': 'text/css; charset=utf-8',
    'Geist-Latin.woff2': 'font/woff2',
    'glass.png': 'image/png',
    'glass-dark.png': 'image/png',
    'auszeichnung.svg': 'image/svg+xml',
    'post.svg': 'image/svg+xml',
    'checkliste.svg': 'image/svg+xml',
    'OFL.txt': 'text/plain; charset=utf-8',
  }).map(([name, type]) => [
    prefix + (name === 'index.html' ? '' : name),
    { type, body: readFileSync(new URL('./web/' + name, import.meta.url)) },
  ]),
)
const commands = new Set([
  'list',
  'detail',
  'inspect',
  'history',
  'resume',
  'resolved',
  'dismissed',
  'register',
  'schedule',
  'cancel_meeting',
  'missed',
  'host',
  'retry_mail',
  'approved',
  'rejected',
  'needs_info',
  'reopen',
])
const headers = {
  'Cache-Control': 'private, no-store',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
}
const setCookie = (res, id = '') =>
  res.setHeader(
    'Set-Cookie',
    `${cookie}=${id}; Path=${prefix}; Secure; HttpOnly; SameSite=Strict; Max-Age=${id ? 2700 : 0}`,
  )

async function bodyOf(req) {
  if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || ''))
    throw new Failure(415, 'invalid')
  let size = 0
  const chunks = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > 12288) throw new Failure(413, 'invalid')
    chunks.push(chunk)
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error()
    return body
  } catch {
    throw new Failure(400, 'invalid')
  }
}

export function teamServer({ origin, verifyEdge, newAccount, now = Date.now }) {
  const host = new URL(origin).host
  const startedAt = now()
  const sessions = new Map(),
    buckets = new Map(),
    firstPages = new Map()
  function remove(id) {
    const s = sessions.get(id)
    sessions.delete(id)
    if (s) void s.api.close().catch(() => {})
  }
  function limit(key, max, interval) {
    if (!buckets.has(key) || buckets.get(key).end <= now())
      buckets.set(key, { end: now() + interval, count: 0 })
    if (++buckets.get(key).count > max) throw new Failure(429, 'limit')
  }
  const remaining = (s) =>
    Math.min(s.start + 45 * minute, s.touched + (s.step === 'ready' ? 15 : 5) * minute) - now()
  const expired = (s) => remaining(s) <= 0
  const clean = setInterval(() => {
    for (const [id, s] of sessions) if (expired(s)) remove(id)
    for (const [k, b] of buckets) if (b.end <= now()) buckets.delete(k)
    for (const [key, page] of firstPages) if (page.until <= now()) firstPages.delete(key)
  }, 30000).unref()
  const server = createServer({ requestTimeout: 15000, headersTimeout: 12000 }, async (req, res) => {
    for (const [k, v] of Object.entries(headers)) res.setHeader(k, v)
    function json(status, data) {
      if (s && sessions.has(id) && status === 200)
        res.setHeader('X-Team-Remaining', String(Math.max(0, remaining(s))))
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(data))
    }
    let id,
      s,
      locked = false
    try {
      if (req.url === '/healthz' && req.method === 'GET' && req.socket.remoteAddress === '127.0.0.1')
        return json(200, { ok: true })
      if (req.headers.host !== host) throw new Failure(403, 'access')
      const { subject: edge, issuedAt } = await verifyEdge(req.headers['cf-access-jwt-assertion'])
      const path = req.url.split('?')[0]
      if (req.method === 'GET' || req.method === 'HEAD') {
        if (path === '/admin' || path === '/admin/') {
          res.writeHead(308, { Location: prefix })
          return res.end()
        }
        const entry = assets.get(path)
        if (!entry) throw new Failure(404, 'missing')
        res.writeHead(200, { 'Content-Type': entry.type })
        return res.end(entry.body)
      }
      if (req.method !== 'POST' || req.url !== prefix + 'api') throw new Failure(404, 'missing')
      if (req.headers.origin !== origin || (req.headers['sec-fetch-site'] || 'same-origin') !== 'same-origin')
        throw new Failure(403, 'origin')
      limit('api:' + edge, 120, minute)
      const { action, ...data } = await bodyOf(req)
      id = req.headers.cookie
        ?.split(/;\s*/)
        .find((x) => x.startsWith(cookie + '='))
        ?.slice(cookie.length + 1)
      s = sessions.get(id)
      if (s && s.edge !== edge) {
        s = undefined
        id = undefined
      }
      if (s && expired(s)) {
        remove(id)
        s = undefined
      }
      if (s?.busy) throw new Failure(409, 'busy')
      if (s) {
        s.busy = locked = true
      }
      // Access asks once per application session. Its signed issuance time is not a
      // claim about the text. Credit only the first page of a new Admin session.
      // A restart, older assertion or unknown page requires an in-app purpose.
      const accessKey = edge + ':' + issuedAt
      let page = req.headers['x-team-page']
      if (
        action === 'state' &&
        !page &&
        issuedAt >= startedAt &&
        issuedAt <= now() &&
        now() - issuedAt < 2 * minute &&
        !firstPages.has(accessKey)
      ) {
        page = randomId()
        firstPages.set(accessKey, { page, until: now() + 10 * minute })
        res.setHeader('X-Team-Page', page)
      }
      const authorizedPage = () => s.pages.has(page) && s.pages.get(page).issuedAt === issuedAt
      function grantPage(user, purpose) {
        if (!sessions.has(id) || expired(s)) throw new Failure(401, 'expired')
        // Never log the text, put it in a cookie, or pass it to the case APIs.
        if (s.pages.size >= 16) s.pages.delete(s.pages.keys().next().value)
        const key = randomId()
        s.pages.set(key, { issuedAt, purpose })
        res.setHeader('X-Team-Page', key)
        return json(200, { step: 'ready', user })
      }
      function enter(user) {
        if (!sessions.has(id) || expired(s)) throw new Failure(401, 'expired')
        if (authorizedPage()) return json(200, { step: 'ready', user })
        const first = firstPages.get(accessKey)
        if (page && first?.page === page && now() < first.until) {
          first.page = null
          return grantPage(user, null)
        }
        return json(200, { step: 'purpose' })
      }
      if (action === 'logout') {
        remove(id)
        setCookie(res)
        return json(200, { step: 'login' })
      }
      if (action === 'login') {
        limit('login:' + edge, 8, 10 * minute)
        if (
          typeof data.email !== 'string' ||
          typeof data.password !== 'string' ||
          data.email.length > 254 ||
          !data.password ||
          data.password.length > 1024
        )
          throw new Failure(400, 'invalid')
        remove(id)
        s = { api: newAccount(), edge, start: now(), touched: now(), attempts: 0 }
        try {
          s.step = await s.api.login(data.email.trim(), data.password)
        } catch (err) {
          void s.api.close().catch(() => {})
          if (err.message === 'denied') throw new Failure(401, 'login')
          throw err
        }
        id = randomId()
        sessions.set(id, s)
        setCookie(res, id)
        return json(200, { step: s.step })
      }
      if (!s) {
        if (action === 'state') return json(200, { step: 'login' })
        throw new Failure(401, 'expired')
      }
      if (action === 'state') {
        if (s.step === 'ready') return enter(await s.api.rpc('access'))
        if (s.step === 'enrolling') {
          remove(id)
          setCookie(res)
          return json(200, { step: 'login' })
        }
        return json(200, { step: s.step })
      }
      if (action === 'enroll' && s.step === 'setup') {
        limit('enroll:' + edge, 3, 15 * minute)
        const setup = await s.api.enroll()
        s.step = 'enrolling'
        return json(200, { step: s.step, ...setup })
      }
      if (action === 'verify' && ['verify', 'enrolling'].includes(s.step)) {
        if (++s.attempts > 5) {
          remove(id)
          setCookie(res)
          throw new Failure(401, 'expired')
        }
        const user = await s.api.verify(data.code)
        if (!sessions.has(id) || expired(s)) throw new Failure(401, 'expired')
        sessions.delete(id)
        id = randomId()
        s.step = 'ready'
        s.pages = new Map()
        s.touched = now()
        sessions.set(id, s)
        setCookie(res, id)
        return enter(user)
      }
      if (s.step !== 'ready') throw new Failure(403, 'denied')
      if (action === 'purpose') {
        const purpose = typeof data.purpose === 'string' ? data.purpose.trim().replace(/\s+/gu, ' ') : ''
        if (purpose.length < 5 || purpose.length > 240 || !/\p{L}/u.test(purpose) || /\p{C}/u.test(purpose))
          throw new Failure(422, 'purpose')
        return grantPage(await s.api.rpc('access'), purpose)
      }
      if (!authorizedPage()) throw new Failure(403, 'page')
      if (!commands.has(action)) throw new Failure(400, 'invalid')
      if (action === 'register') limit('intake:' + edge, 30, 10 * minute)
      const reply = await s.api.rpc(action, data)
      if (!sessions.has(id) || expired(s)) throw new Failure(401, 'expired')
      if (action !== 'list' || data.background !== true) s.touched = now()
      return json(200, reply)
    } catch (err) {
      const error = err instanceof Failure ? err : new Failure(503, 'unavailable')
      if (['expired', 'denied'].includes(error.message)) {
        remove(id)
        setCookie(res)
      }
      if (error.message === 'access') {
        if (error.reason && error.reason !== 'missing') console.warn('access rejected', error.reason)
        if (req.method === 'GET' && req.url?.split('?')[0] === '/') {
          if (error.reason === 'missing') console.warn('access rejected', 'missing')
          const nonce = randomBytes(16).toString('base64')
          res.setHeader(
            'Content-Security-Policy',
            `default-src 'none'; style-src 'nonce-${nonce}'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
          )
          res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8' })
          return res.end(`<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Zugang prüfen · JobBridge</title>
          <style nonce="${nonce}">:root{color-scheme:light dark}body{margin:0 auto;max-width:390px;padding:15vh 6vw;font:16px/1.5 system-ui}h1{font-size:32px;line-height:1.15;letter-spacing:-.04em}p{opacity:.8}a{display:inline-block;text-decoration:none;padding:12px 22px;background:#1748cb;color:white;border-radius:48px;margin-top:8px}</style>
          </head><body><strong>JobBridge Team</strong><h1>Zugang prüfen</h1><p>Wir konnten deinen Microsoft-Zugang nicht bestätigen. Verwende dein JobBridge-Firmenkonto und versuche es erneut.</p><a href="/">Erneut versuchen</a></body></html>`)
        }
      }
      if (error.status >= 500) console.error('team request unavailable', error.message)
      json(error.status, { error: error.message })
    } finally {
      if (locked && s) s.busy = false
    }
  })
  server.on('close', () => {
    clearInterval(clean)
    for (const id of sessions.keys()) remove(id)
  })
  return server
}

if (import.meta.main) {
  const {
    SUPABASE_URL: url,
    SUPABASE_ANON_KEY: key,
    GATEWAY_KEY: gateway,
    CF_ISSUER: issuer,
    CF_AUDIENCE: audience,
  } = process.env
  if (
    !/^https:\/\/[a-z]{20}\.supabase\.co$/.test(url || '') ||
    !/^[a-f0-9]{64}$/.test(gateway || '') ||
    !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer || '') ||
    !/^[a-f0-9]{64}$/.test(audience || '') ||
    !(
      key?.startsWith('sb_publishable_') ||
      (key?.startsWith('eyJ') && JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role === 'anon')
    )
  )
    throw new Error('Invalid production settings')
  teamServer({
    origin: 'https://admin.jobbridge.team',
    verifyEdge: cloudflare(issuer, audience),
    newAccount: () => account({ url, key, gateway }),
  }).listen(3000, '0.0.0.0')
}
