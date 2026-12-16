import assert from 'node:assert/strict'
import { fixtures, sql, newAccount, otp } from './local.mjs'
import { account } from '../access.mjs'

const { person, report } = await fixtures()
const admin = await person('Jana Stein', 'admin')
const moderator = await person('Max Stern', 'moderator')
const normal = await person('Leo Blum')
const child = await person('Ada Kind', '', 13)
const job = await person('Ali Schwarz', '', 32)
const analyst = await person('Luisa Wolf', 'analyst')
const ticket = await report(normal, job)
const thread = await report(normal, job, 'spam', 'conversation')
const other = await report(admin, job)
const betweenStaff = await report(admin, moderator, 'fraud', 'person')
const againstAdmin = await report(normal, admin, 'other', 'message')
await report(admin, job, 'spam', 'conversation')
await report(admin, job, 'harassment', 'message')
for (const who of [normal, analyst]) {
  const ordinary = newAccount()
  await assert.rejects(ordinary.login(who.email, who.password), /denied/)
  await ordinary.close()
}
const wrong = account({ url: process.env.API_URL, key: process.env.ANON_KEY, gateway: 'missing' })
await assert.rejects(wrong.login(admin.email, admin.password), /denied/)
await wrong.close()
console.log('PASS Unprivileged, analyst, absent gateway')
let enrolled
async function login(who, role) {
  const api = newAccount()
  assert.equal(await api.login(who.email, who.password), 'setup')
  await assert.rejects(api.rpc('access'), /denied/)
  const { secret } = await api.enroll()
  if (role === 'admin') enrolled = secret
  const access = await api.verify(otp(secret))
  assert.equal(access.role, role)
  return api
}
const a = await login(admin, 'admin'),
  b = await login(moderator, 'moderator')
const r = { kind: 'reports', id: ticket }
const e = { kind: 'experts' }
await assert.rejects(b.rpc('list', e), /denied/)
await assert.rejects(a.rpc('detail', { ...r, id: other }), /denied/)
const personal = (await a.rpc('list', r)).items.filter((item) => item.receipt)
assert.equal(personal.length, 4)
assert.equal((await a.rpc('list', { ...r, view: 'receipt', query: 'Einkaufshilfe' })).active, 0)
assert.equal(
  (await a.rpc('list', { ...r, view: 'receipt', query: 'Sicherheit', matches: ['safety'] })).active,
  1,
)
assert.ok(
  (await a.rpc('list', { ...r, view: 'message', query: 'Einkaufshilfe' })).items.every(
    (i) => !i.receipt && i.target === 'message',
  ),
)
await assert.rejects(a.rpc('list', { ...r, query: 'a'.repeat(101) }), /invalid/)
for (const receipt of personal) {
  assert.deepEqual(Object.keys(receipt).sort(), ['created_at', 'reason', 'receipt', 'status', 'target'])
  assert.equal(receipt.status, 'received')
}
assert.ok(personal.some((item) => item.target === 'user' && item.reason === 'fraud'))
assert.ok(personal.some((item) => item.target === 'message'))
assert.ok(personal.some((item) => item.target === 'conversation'))
assert.equal(
  (await a.rpc('list', { ...r, filter: 'mine' })).items.some((item) => item.receipt),
  false,
)
assert.equal(
  (await a.rpc('list', r)).items.some((item) => item.id === againstAdmin),
  false,
)
assert.equal(
  (await b.rpc('list', r)).items.some((item) => item.id === betweenStaff || item.receipt),
  false,
)
assert.equal((await b.rpc('detail', { ...r, id: againstAdmin })).target, 'message')
for (const action of ['detail', 'claim', 'takeover', 'resolved', 'dismissed', 'reopen']) {
  for (const [client, id] of [
    [a, betweenStaff],
    [b, betweenStaff],
    [a, againstAdmin],
  ]) {
    await assert.rejects(
      client.rpc(action, { ...r, id, revision: 0, status: 'open', note: 'Unzulässige Bearbeitung' }),
      /denied/,
    )
  }
}
await b.rpc('claim', { ...r, id: other, revision: 0, status: 'open' })
await b.rpc('dismissed', {
  ...r,
  id: other,
  revision: 1,
  status: 'reviewing',
  note: 'Nur für die Moderation',
})
const archived = (await a.rpc('list', { ...r, filter: 'closed' })).items.find((item) => item.receipt)
assert.equal(archived.status, 'completed')
assert.deepEqual(Object.keys(archived).sort(), ['created_at', 'reason', 'receipt', 'status', 'target'])
assert.equal((await a.rpc('list', r)).items.filter((item) => item.receipt).length, 3)
console.log(
  'PASS Reporter receipts for person, message and conversation, confidential archive, no self-review or target disclosure',
)
assert.ok((await a.rpc('list', r)).items.some((t) => t.id === ticket))
assert.match((await b.rpc('detail', r)).content, /Treffpunkt/)
assert.equal((await a.rpc('detail', { ...r, id: thread })).total, 1)
console.log('PASS GoTrue TOTP, PostgREST, scoped platform report, own case and moderator isolation')
const cmd = { ...r, revision: 0, status: 'open' }
const race = await Promise.allSettled([a.rpc('claim', cmd), b.rpc('claim', cmd)])
assert.equal(race.filter((x) => x.status === 'fulfilled').length, 1)
assert.equal(race.find((x) => x.status === 'rejected').reason.message, 'changed')
const [winner, otherWorker] = race[0].status === 'fulfilled' ? [a, b] : [b, a]
const decision = { ...r, revision: 1, status: 'reviewing', note: 'Fall wurde geprüft.' }
await assert.rejects(otherWorker.rpc('resolved', decision), /changed/)
await assert.rejects(winner.rpc('resolved', { ...decision, note: ' ' }), /invalid/)
assert.equal((await winner.rpc('resolved', decision)).status, 'resolved')
assert.equal((await a.rpc('detail', r)).history.length, 2)
assert.equal(sql(`select status from public.reports where id='${ticket}'`), 'resolved')
assert.equal((await a.rpc('reopen', { ...decision, revision: 2, status: 'resolved' })).status, 'reviewing')
assert.equal((await a.rpc('release', { ...decision, revision: 3 })).status, 'open')
console.log('PASS One winner, stale revision, required note, close and reopen')
const req = { ...e, email: normal.email, subject: 'math' }
for (const who of [job, child, admin])
  await assert.rejects(a.rpc('register', { ...req, email: who.email }), /ineligible/)
const { id } = await a.rpc('register', req)
await assert.rejects(a.rpc('register', req), /duplicate/)
await a.rpc('register', { ...req, subject: 'english' })
await a.rpc('claim', { ...e, id, revision: 0, status: 'open' })
const approval = {
  ...e,
  id,
  revision: 1,
  status: 'reviewing',
  grade: 2,
  proofDate: sql('select current_date'),
  checked: true,
  schoolYear: 10,
  note: 'Nachweis geprüft.',
}
for (const patch of [{ grade: 3 }, { checked: false }, { proofDate: '2020-05-01' }, { schoolYear: 14 }])
  await assert.rejects(a.rpc('approved', { ...approval, ...patch }), /invalid/)
await assert.rejects(a.rpc('needs_info', approval), /invalid/)
await a.rpc('needs_info', { ...approval, feedback: 'Wurde das Zeugnis dieses Jahr ausgestellt?', note: '' })
await a.rpc('claim', { ...e, id, revision: 2, status: 'needs_info' })
await a.rpc('approved', { ...approval, revision: 3 })
assert.equal((await a.rpc('detail', { ...e, id })).level, 9)
await a.rpc('reopen', { ...approval, revision: 4, status: 'approved' })
const reopened = await a.rpc('detail', { ...e, id })
assert.equal(reopened.history[1].highest_class, 9)
assert.equal(reopened.level, null)
await assert.rejects(
  a.rpc('rejected', { ...approval, revision: 5, feedback: 'Nachweis fehlt.', note: '' }),
  /invalid/,
)
await a.rpc('rejected', { ...approval, revision: 5, feedback: 'Nachweis fehlt.' })
sql(`update public.profiles set account_type='job_provider' where id='${normal.id}'`)
await assert.rejects(a.rpc('register', { ...req, subject: 'german' }), /ineligible/)
console.log('PASS Age, proof, duplicate, different subjects, follow-up, grade / year limits')
const again = newAccount()
assert.equal(await again.login(admin.email, admin.password), 'verify')
await assert.rejects(again.rpc('list', r), /denied/)
// A code used to enrol a device cannot be used again in the same time window.
await new Promise((resolve) => setTimeout(resolve, 31000 - (Date.now() % 30000)))
assert.equal((await again.verify(otp(enrolled))).role, 'admin')
await again.close()
console.log('PASS Existing authenticator after a second password login')
sql(`delete from public.user_system_roles where user_id='${admin.id}'`)
await assert.rejects(a.rpc('list', r), /denied/)
sql(`delete from auth.sessions where user_id='${moderator.id}'`)
await assert.rejects(b.rpc('list', r), /denied/)
console.log('PASS Immediate role and session revocation')
await Promise.all([a.close(), b.close()])
