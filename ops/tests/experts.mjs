import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { fixtures, sql, newAccount, otp } from './local.mjs'
import { createClient } from '@supabase/supabase-js'
const { person } = await fixtures()
const admin = await person('Jana Stein', 'admin')
const who = await person('Mia Sommer')
const staff = newAccount()
await staff.login(admin.email, admin.password)
await staff.verify(otp((await staff.enroll()).secret))
const client = createClient(process.env.API_URL, process.env.ANON_KEY, { auth: { persistSession: false } })
assert.equal((await client.auth.signInWithPassword({ email: who.email, password: who.password })).error, null)
async function mine(action = 'list', data = {}) {
  const res = await client.rpc('my_expertise', { p_action: action, p_data: data })
  assert.ifError(res.error)
  return res.data
}
const provider = await person('Lina Winter', '', 38)
sql(`update public.profiles set account_type='job_provider' where id='${provider.id}'`)
const employer = createClient(process.env.API_URL, process.env.ANON_KEY, { auth: { persistSession: false } })
assert.ifError(
  (await employer.auth.signInWithPassword({ email: provider.email, password: provider.password })).error,
)
const tutoring = {
  p_fields: { p_category: 'tutoring', p_title: 'Nachhilfe gesucht', p_status: 'open' },
  p_subject: 'math',
  p_level: 9,
}
const denied = await client.rpc('save_tutoring_job', tutoring)
assert.ifError(denied.error)
assert.equal(denied.data.ok, false)
for (const photos of [[], ['fixture']]) {
  const created = await employer.rpc('save_tutoring_job', { ...tutoring, p_photos: photos })
  assert.ifError(created.error)
  assert.ok(created.data.ok)
  const scope = () =>
    sql(
      `select category||'/'||tutor_subject||'/'||tutor_level from public.jobs where id='${created.data.job_id}'`,
    )
  assert.equal(scope(), 'tutoring/math/9')
  const changed = await employer.rpc('save_tutoring_job', {
    ...tutoring,
    p_fields: { ...tutoring.p_fields, p_job_id: created.data.job_id },
    p_subject: 'latin',
    p_level: 7,
  })
  assert.ifError(changed.error)
  assert.equal(scope(), 'tutoring/latin/7')
}
assert.equal((await employer.rpc('my_expertise', { p_action: 'list' })).data.error, 'ineligible')
assert.equal(
  (await employer.rpc('save_tutoring_job', { ...tutoring, p_level: 14 })).data.error,
  'TUTOR_REQUIREMENTS',
)
assert.equal(
  JSON.parse(
    sql(`begin; set local role authenticated; set local request.jwt.claims='{"sub":"${who.id}","role":"authenticated"}'; set local test.can_apply='no';
 select public.my_expertise('submit','{"method":"call","level":8,"subjects":["math"]}'); rollback;`),
  ).error,
  'guardian',
)
console.log('PASS Job submission, photos, edits, provider role and parental gate')
const image = Buffer.concat([
  Buffer.from('ffd8ff', 'hex'),
  Buffer.alloc(256),
  Buffer.from('ffd9', 'hex'),
]).toString('base64')
const request = { method: 'certificate', subjects: ['math', 'physics'], image }
assert.equal((await mine('submit', { ...request, subjects: ['unknown'] })).error, 'invalid')
assert.equal((await mine('submit', { ...request, image: 'anything' })).error, 'invalid')
const first = await Promise.all([mine('submit', request), mine('submit', request)])
assert.equal(first.filter((x) => x.error === 'duplicate').length, 1)
const { requests } = await mine()
assert.equal(requests.length, 2)
assert.ok(!JSON.stringify(requests).includes(image))
const evidenceCount = () =>
  sql(`select count(*) from ops_private.expert_evidence where applicant='${who.id}'`)
const claim = async (id) => {
  const base = { kind: 'experts', id }
  assert.ok(!(await staff.rpc('detail', base)).image)
  await staff.rpc('claim', { ...base, revision: 0, status: 'open' })
  const r = await staff.rpc('detail', base)
  if (r.method === 'certificate') assert.equal(r.image, image)
  return { ...base, revision: 1, status: 'reviewing', note: 'Nur intern sichtbar', checked: true }
}
const math = await claim(requests.find((x) => x.subject === 'math').id)
await staff.rpc('approved', { ...math, schoolYear: 10, grade: 2, proofDate: sql('select current_date') })
assert.equal(evidenceCount(), '1')
const physics = await claim(requests.find((x) => x.subject === 'physics').id)
await staff.rpc('rejected', { ...physics, feedback: 'Versuche es im Gespräch.' })
assert.equal(evidenceCount(), '0')
assert.ok(!JSON.stringify(await mine()).includes(math.note))
assert.equal((await mine()).requests.find((x) => x.active).level, 9)
const offer = (topic, level) => {
  const job = randomUUID()
  sql(
    `insert into public.jobs(id,category,tutor_subject,tutor_level) values ('${job}','tutoring','${topic}',${level})`,
  )
  return job
}
const apply = (job) =>
  sql(`insert into public.applications(id,job_id,user_id) values(gen_random_uuid(),'${job}','${who.id}')`)
const ninth = offer('math', 9),
  tenth = offer('math', 10)
apply(ninth)
const engagement = randomUUID()
sql(`insert into public.job_engagements values('${engagement}','${ninth}','${who.id}')`)
const schedule = (days) =>
  sql(
    `insert into public.job_appointments values('${engagement}',now()+interval '${days} days',now()+interval '${days} days 1 hour','scheduled')`,
  )
schedule(1)
assert.throws(() => schedule(370), /EXPERT_REQUIRED/)
assert.throws(() => apply(tenth), /EXPERT_REQUIRED/)
assert.throws(() => apply(offer('physics', 8)), /EXPERT_REQUIRED/)
assert.throws(() => sql(`update public.jobs set tutor_level=12 where id='${ninth}'`), /TUTOR_SCOPE_LOCKED/)
const call = await mine('submit', { subjects: ['math'], method: 'call', level: 11 })
const task = await claim(call.requests.find((r) => r.method === 'call').id)
assert.ok(call.requests.some((r) => r.active))
const link = {
  ...task,
  callAt: new Date(Date.now() + 3600000).toISOString(),
  callUrl: 'https://teams.microsoft.com/meet/123?p=abc',
}
await assert.rejects(staff.rpc('schedule', { ...link, callUrl: 'https://example.test/' }), /invalid/)
await staff.rpc('schedule', link)
assert.ok((await mine()).requests.some((r) => r.callUrl === link.callUrl))
const decision = { ...task, revision: 2, level: 11 }
await assert.rejects(staff.rpc('approved', decision), /invalid/)
sql(`update ops_private.expert_requests set call_at=now()-interval '10 minutes' where id='${task.id}'`)
await assert.rejects(staff.rpc('approved', { ...decision, level: 12 }), /invalid/)
await staff.rpc('approved', decision)
apply(tenth)
const extra = (await mine('submit', { ...request, subjects: ['english'] })).requests.find(
  (r) => r.subject === 'english',
)
await staff.rpc('needs_info', { ...(await claim(extra.id)), feedback: 'Das Bild ist unscharf.' })
assert.equal(
  (await mine('submit', { subjects: ['english'], method: 'call', level: 8 })).requests.find(
    (r) => r.id === extra.id,
  ).status,
  'open',
)
assert.equal(evidenceCount(), '0')
assert.equal(
  (await mine('withdraw', { id: extra.id })).requests.find((r) => r.id === extra.id).status,
  'rejected',
)
sql(
  `update ops_private.expert_requests set valid_until=current_date-1 where applicant='${who.id}' and status='approved'`,
)
assert.throws(
  () => sql(`update public.applications set status='accepted' where job_id='${ninth}'`),
  /EXPERT_REQUIRED/,
)
await staff.close()
console.log(
  'PASS Private evidence, partial decisions, grade limits, appointment, upgrade, follow-up, withdrawal and expiry',
)
