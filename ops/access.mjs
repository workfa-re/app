import { createRemoteJWKSet, jwtVerify } from 'jose'
import { createClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import QRCode from 'qrcode'

export class Failure extends Error {
  constructor(status, code) {
    super(code)
    this.status = status
  }
}

export function cloudflare(
  issuer,
  audience,
  keys = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer)),
) {
  // Record only fixed categories. Never log the token, claims, request or person.
  function deny(reason) {
    const failure = new Failure(403, 'access')
    failure.reason = reason
    throw failure
  }
  return async (token) => {
    if (!token) deny('missing')
    let payload
    try {
      const verified = await jwtVerify(token, keys, {
        issuer,
        audience,
        algorithms: ['RS256'],
        requiredClaims: ['exp', 'iat', 'sub', 'email'],
      })
      payload = verified.payload
    } catch (error) {
      const field = ['iss', 'aud', 'exp', 'iat', 'nbf', 'sub', 'email'].includes(error.claim)
        ? error.claim
        : null
      const type = [
        'ERR_JWKS_NO_MATCHING_KEY',
        'ERR_JWKS_TIMEOUT',
        'ERR_JWS_SIGNATURE_VERIFICATION_FAILED',
        'ERR_JWT_EXPIRED',
        'ERR_JWS_INVALID',
        'ERR_JWT_INVALID',
        'ERR_JOSE_ALG_NOT_ALLOWED',
        'ERR_JOSE_GENERIC',
      ].includes(error.code)
        ? error.code
        : 'verification'
      deny(field || type)
    }
    if (payload.type !== 'app') deny('application')
    if (typeof payload.sub !== 'string' || !payload.sub) deny('subject')
    if (
      typeof payload.email !== 'string' ||
      !/^[^@\s]+@(?:jobbridge\.team|jobbrid\.ge)$/i.test(payload.email)
    )
      deny('domain')
    return { subject: payload.sub, issuedAt: payload.iat * 1000 }
  }
}

export function account({ url, key, gateway }) {
  // One non-persisted Auth instance per team session. Never send the gateway key to Auth.
  const { auth } = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: {
      fetch: (input, init) =>
        fetch(input, { ...init, redirect: 'error', signal: AbortSignal.timeout(10000) }),
    },
  })
  let token, pending
  const rpc = async (action, data = {}) => {
    const reply = await fetch(url + '/rest/v1/rpc/staff_inbox', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
      headers: {
        'Content-Type': 'application/json',
        apikey: key,
        Authorization: 'Bearer ' + token,
        'x-jobbridge-ops-key': gateway,
      },
      body: JSON.stringify({ p_action: action, p_payload: data }),
    })
    if ([401, 403].includes(reply.status)) throw new Failure(403, 'denied')
    if (!reply.ok) throw new Failure(503, 'unavailable')
    const body = await reply.json()
    if (!body) throw new Failure(503, 'unavailable')
    if (body.error)
      throw new Failure({ denied: 403, changed: 409, duplicate: 409 }[body.error] || 422, body.error)
    return body
  }
  return {
    rpc,
    async login(email, password) {
      const { data, error } = await auth.signInWithPassword({ email, password })
      if (error || !data.session) {
        if (error?.status === 429) throw new Failure(429, 'limit')
        if (error?.status >= 500) throw new Failure(503, 'unavailable')
        throw new Failure(401, 'login')
      }
      token = data.session.access_token
      if (!(await rpc('preflight')).ok) throw new Failure(403, 'denied')
      const factors = await auth.mfa.listFactors()
      if (factors.error) throw new Failure(503, 'unavailable')
      const existing = factors.data.totp.filter((f) => f.status === 'verified')
      if (!existing.length && factors.data.all.some((f) => f.status === 'verified'))
        throw new Failure(403, 'factor')
      pending = existing[0]?.id
      return pending ? 'verify' : 'setup'
    },
    async enroll() {
      if (pending || !(await rpc('preflight')).ok) throw new Failure(403, 'denied')
      const { data, error } = await auth.mfa.enroll({
        factorType: 'totp',
        issuer: 'JobBridge',
        friendlyName: 'JobBridge Team ' + randomUUID().slice(0, 8),
      })
      if (error || !data?.totp) throw new Failure(503, 'setup')
      pending = data.id
      return {
        qr: await QRCode.toDataURL(data.totp.uri, { width: 240, margin: 3 }),
        secret: data.totp.secret,
      }
    },
    async verify(code) {
      if (!pending || !/^[0-9]{6}$/.test(code)) throw new Failure(422, 'code')
      const { data, error } = await auth.mfa.challengeAndVerify({ factorId: pending, code })
      if (error?.status === 429) throw new Failure(429, 'limit')
      if (error || !data?.access_token) throw new Failure(422, 'code')
      token = data.access_token
      return rpc('access')
    },
    async close() {
      if (token) await auth.signOut({ scope: 'local' })
      token = undefined
    },
  }
}
