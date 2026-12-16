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
await assert.rejects(a.rpc('list', { ...r, filter: 'mine' }), /invalid/)
assert.ok((await a.rpc('list', r)).items.every((row) => !('mine' in row) && !('owner' in row)))
assert.equal(
  (await a.rpc('list', r)).items.some((item) => item.id === againstAdmin),
  false,
)
assert.equal(
  (await b.rpc('list', r)).items.some((item) => item.id === betweenStaff || item.receipt),
  false,
)
assert.equal((await b.rpc('detail', { ...r, id: againstAdmin })).target, 'message')
for (const action of ['detail', 'inspect', 'history', 'resolved', 'dismissed', 'reopen']) {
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
await b.rpc('dismissed', {
  ...r,
  id: other,
  revision: 0,
  status: 'open',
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
assert.equal((await a.rpc('detail', { ...r, id: thread })).total, 2)
console.log('PASS GoTrue TOTP, PostgREST, scoped platform report, own case and moderator isolation')
const messageCase = await b.rpc('detail', r)
assert.equal(messageCase.reporterName, 'Leo Blum')
assert.equal(messageCase.reportedName, 'Ali Schwarz')
assert.equal(messageCase.linked, true)
assert.equal(messageCase.messages.filter((x) => x.targeted).length, 1)
assert.ok(messageCase.messages.some((x) => x.kind === 'application' && x.body === 'Hallo!'))
const conversation = { ...r, id: thread }
const chat = (await a.rpc('detail', conversation)).application
const photo = sql(`update public.messages set has_photo=true where application_id='${chat}' returning id`)
sql(`insert into public.chat_photo_files values ('${photo}',decode('ffd8ffd9','hex'));
  update public.messages set content='Bearbeitet',edited_at=now() where id='${messageCase.targetId}';
  insert into public.messages(id,application_id,sender_id,kind,content)
  select gen_random_uuid(),'${chat}','${normal.id}','chat','Beitrag '||i from generate_series(1,27) i;
  insert into public.conversation_reopen_requests(id,application_id,requested_by,recipient_id,message,created_at,status,response_reason)
  values(gen_random_uuid(),'${chat}','${job.id}','${normal.id}','Noch eine Frage',now(),'declined','Keine Zeit');
  insert into public.chat_audio_calls(id,application_id,caller,callee,status,rtc_kind,created_at)
  values(gen_random_uuid(),'${chat}','${job.id}','${normal.id}','ended','video',now());`)
const original = (await a.rpc('detail', r)).messages.find((x) => x.targeted)
assert.equal(original.body, 'Bearbeitet')
assert.match(original.saved.content, /Treffpunkt/)
const fresh = await b.rpc('detail', conversation)
assert.equal(fresh.total, 31)
assert.equal(fresh.messages.length, 25)
sql(`insert into public.messages(id,application_id,sender_id,kind,content)
  values(gen_random_uuid(),'${chat}','${normal.id}','chat','Nach dem Öffnen')`)
const older = await b.rpc('detail', { ...conversation, contextPage: 1, cutoff: fresh.cutoff })
const all = [...fresh.messages, ...older.messages]
assert.equal(new Set(all.map((x) => x.id)).size, 31)
assert.ok(all.some((x) => x.source === 'call'))
assert.ok(all.some((x) => x.response === 'Keine Zeit'))
assert.ok(all.some((x) => x.id === photo && x.photo))
assert.equal((await b.rpc('photo', { ...conversation, messageId: photo })).jpeg, '/9j/2Q==')
await assert.rejects(a.rpc('photo', { ...r, messageId: photo }), /denied/)
await assert.rejects(a.rpc('photo', { ...r, id: other, messageId: photo }), /denied/)
sql(`update public.messages set deleted_at=now() where id='${photo}'`)
await assert.rejects(b.rpc('photo', { ...conversation, messageId: photo }), /denied/)
assert.ok(
  (await a.rpc('detail', { ...conversation, contextPage: 1 })).messages.some(
    (x) => x.deleted && x.saved.content,
  ),
)
console.log('PASS Full conversation, frozen pagination, original message, call, reply and scoped photos')
const cmd = { ...r, revision: 0, status: 'open' }
const reads = await Promise.all([a.rpc('inspect', r), b.rpc('inspect', r)])
assert.ok(reads.every((t) => t.revision === 0 && t.status === 'open' && !('owner' in t)))
await assert.rejects(a.rpc('resolved', { ...cmd, note: ' ' }), /invalid/)
const decision = { ...cmd, note: 'Fall wurde geprüft.' }
const race = await Promise.allSettled([a.rpc('resolved', decision), b.rpc('resolved', decision)])
assert.equal(race.filter((x) => x.status === 'fulfilled').length, 1)
assert.equal(race.find((x) => x.status === 'rejected').reason.message, 'changed')
const log = (await a.rpc('detail', r)).history
assert.equal(log.length, 3)
assert.equal(log[0].staff_id, race[0].status === 'fulfilled' ? admin.id : moderator.id)
assert.equal(log[0].previous_state, 'open')
assert.equal(log[0].next_state, 'resolved')
assert.equal(sql(`select status from public.reports where id='${ticket}'`), 'resolved')
assert.equal((await a.rpc('reopen', { ...decision, revision: 1, status: 'resolved' })).status, 'reviewing')
assert.equal(
  (await b.rpc('dismissed', { ...decision, revision: 2, status: 'reviewing' })).status,
  'dismissed',
)
sql(`update public.profiles set full_name='Neuer Name' where id='${moderator.id}';
 insert into ops_private.history(kind,item,actor,event,next_state,note)
 select 'reports','${ticket}','${admin.id}','inspect','dismissed',i::text from generate_series(1,51) i`)
const firstPage = await a.rpc('detail', r)
assert.equal(firstPage.history.length, 50)
await a.rpc('inspect', r)
const secondPage = await a.rpc('history', { ...r, before: firstPage.before })
assert.equal(secondPage.history.length, 6)
assert.equal(secondPage.history[1].actor, 'Max Stern')
assert.equal(secondPage.history[1].staff_id, moderator.id)
assert.equal(secondPage.before, null)
assert.equal(secondPage.history[0].note, '1')
console.log('PASS Shared queue, one decision per revision, audit before rename, stable history pagination')
const req = { ...e, email: normal.email, subject: 'math' }
for (const who of [job, child, admin])
  await assert.rejects(a.rpc('register', { ...req, email: who.email }), /ineligible/)
const { id } = await a.rpc('register', req)
await assert.rejects(a.rpc('register', req), /duplicate/)
await a.rpc('register', { ...req, subject: 'english' })
await a.rpc('inspect', { ...e, id })
const approval = {
  ...e,
  id,
  revision: 0,
  status: 'open',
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
await a.rpc('resume', { ...e, id, revision: 1, status: 'needs_info' })
await a.rpc('approved', { ...approval, status: 'reviewing', revision: 2 })
assert.equal((await a.rpc('detail', { ...e, id })).level, 9)
await a.rpc('reopen', { ...approval, revision: 3, status: 'approved' })
const reopened = await a.rpc('detail', { ...e, id })
assert.equal(reopened.history[1].highest_class, 9)
assert.equal(reopened.level, null)
await assert.rejects(
  a.rpc('rejected', { ...approval, status: 'reviewing', revision: 4, feedback: 'Nachweis fehlt.', note: '' }),
  /invalid/,
)
await a.rpc('rejected', { ...approval, status: 'reviewing', revision: 4, feedback: 'Nachweis fehlt.' })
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
