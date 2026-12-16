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
const request = { method: 'certificate', level: 8, subjects: ['math', 'physics'], image }
assert.equal((await mine('submit', { ...request, subjects: ['unknown'] })).error, 'invalid')
assert.equal((await mine('submit', { ...request, image: 'anything' })).error, 'invalid')
const first = await Promise.all([mine('submit', request), mine('submit', request)])
assert.equal(first.filter((x) => x.error === 'duplicate').length, 1)
const { requests } = await mine()
assert.equal(requests.length, 2)
assert.ok(!JSON.stringify(requests).includes(image))
const evidenceCount = () =>
  sql(`select count(*) from ops_private.expert_evidence where applicant='${who.id}'`)
const inspect = async (id) => {
  const base = { kind: 'experts', id }
  assert.ok(!(await staff.rpc('detail', base)).image)
  const r = await staff.rpc('inspect', base)
  if (r.method === 'certificate') assert.equal(r.image, image)
  return { ...base, revision: r.revision, status: r.status, note: 'Nur intern sichtbar', checked: true }
}
const math = await inspect(requests.find((x) => x.subject === 'math').id)
assert.equal((await staff.rpc('detail', math)).requested, 8)
await assert.rejects(
  staff.rpc('approved', {
    ...math,
    level: 10,
    schoolYear: 10,
    grade: 2,
    proofDate: sql('select current_date'),
  }),
  /invalid/,
)
await staff.rpc('approved', {
  ...math,
  level: 9,
  note: '',
  feedback: 'Deine Freigabe ist da.',
  schoolYear: 10,
  grade: 2,
  proofDate: sql('select current_date'),
})
assert.equal(evidenceCount(), '1')
const physics = await inspect(requests.find((x) => x.subject === 'physics').id)
await assert.rejects(
  staff.rpc('rejected', { ...physics, note: '', feedback: 'Bitte reiche ein neues Zeugnis ein.' }),
  /invalid/,
)
await assert.rejects(staff.rpc('rejected', { ...physics, feedback: '' }), /invalid/)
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
const inBerlin = (time) => sql(`select ((current_date+2+time '${time}') at time zone 'Europe/Berlin')`)
const slot = inBerlin('15:00')
const application = { subjects: ['math'], method: 'call', level: 11 }
const mailCount = () => sql(`select count(*) from ops_private.expert_mail where applicant='${who.id}'`)
const beforeMissingTime = mailCount()
for (const missing of [undefined, null]) {
  assert.equal((await mine('submit', { ...application, proposalAt: missing })).error, 'date')
}
assert.equal(
  (await mine()).requests.some((r) => r.method === 'call'),
  false,
)
assert.equal(mailCount(), beforeMissingTime)
const call = await mine('submit', { ...application, proposalAt: inBerlin('16:00') })
const task = await inspect(call.requests.find((r) => r.method === 'call').id)
assert.ok(call.requests.some((r) => r.active))
for (const proposalAt of [inBerlin('14:30'), inBerlin('15:01'), inBerlin('16:30:01')]) {
  assert.equal((await mine('propose', { id: task.id, proposalAt })).error, 'date')
  assert.equal(
    (await mine('submit', { subjects: ['biology'], method: 'call', level: 6, proposalAt })).error,
    'date',
  )
  await assert.rejects(staff.rpc('schedule', { ...task, callAt: proposalAt }), /date/)
}
await assert.rejects(staff.rpc('schedule', { ...task, callAt: slot, acceptProposal: true }), /changed/)

const read = async () => (await mine()).requests.find((r) => r.id === task.id)
const view = (db, id) =>
  db.rpc('expert_interview', { p_meeting: id }).then(({ data, error }) => {
    assert.ifError(error)
    return data
  })
const adminApp = createClient(process.env.API_URL, process.env.ANON_KEY, { auth: { persistSession: false } })
assert.ifError(
  (await adminApp.auth.signInWithPassword({ email: admin.email, password: admin.password })).error,
)
const own = await adminApp.rpc('my_expertise', {
  p_action: 'submit',
  p_data: { subjects: ['chemistry'], method: 'call', level: 8, proposalAt: slot },
})
assert.ifError(own.error)
const ownId = own.data.requests[0].id
const receipt = (await staff.rpc('list', { kind: 'experts' })).items.find(
  (x) => x.receipt && x.reason === 'chemistry',
)
assert.deepEqual(Object.keys(receipt).sort(), ['created_at', 'reason', 'receipt', 'status', 'target'])
assert.equal(receipt.target, 'call')
for (const action of ['inspect', 'history', 'detail', 'host', 'schedule', 'approved'])
  await assert.rejects(staff.rpc(action, { ...task, id: ownId, revision: 0, status: 'open' }), /denied/)
assert.ok((await client.rpc('expert_dispatch', { p_action: 'next' })).error)
await assert.rejects(
  staff.rpc('schedule', { ...task, callAt: slot, callUrl: 'https://example.test/' }),
  /invalid/,
)
await staff.rpc('schedule', { ...task, callAt: slot })
task.status = 'reviewing'
assert.ok(
  (await staff.rpc('list', { kind: 'experts', filter: 'meetings' })).items.some((r) => r.id === task.id),
)
const firstBooking = (await read()).meetingId
assert.ok(firstBooking)
assert.equal(await view(client, firstBooking), null)
await assert.rejects(staff.rpc('host', { ...task, revision: 1 }), /window/)
const side = await mine('submit', {
  subjects: ['german'],
  method: 'call',
  level: 11,
  proposalAt: inBerlin('16:30'),
})
const parallel = await inspect(side.requests.find((r) => r.subject === 'german').id)
await assert.rejects(staff.rpc('schedule', { ...parallel, callAt: slot }), /overlap/)
await staff.rpc('schedule', { ...parallel, callAt: inBerlin('15:30') })
parallel.status = 'reviewing'
const cancelId = (await mine()).requests.find((r) => r.id === parallel.id).meetingId
await mine('cancel_meeting', { id: parallel.id, meetingId: cancelId })
assert.equal((await staff.rpc('detail', parallel)).booking, 'cancelled')
await mine('propose', { id: parallel.id, proposalAt: slot })
await staff.rpc('schedule', { ...parallel, revision: 3, startNow: true })
await staff.rpc('missed', { ...parallel, revision: 4 })
assert.equal((await staff.rpc('detail', parallel)).booking, 'missed')
await mine('withdraw', { id: parallel.id })
assert.equal((await staff.rpc('detail', parallel)).status, 'withdrawn')
await assert.rejects(staff.rpc('reopen', { ...parallel, revision: 6, status: 'rejected' }), /changed/)
await mine('confirm', { id: task.id, meetingId: firstBooking })
assert.equal((await staff.rpc('detail', task)).booking, 'confirmed')
await assert.rejects(staff.rpc('schedule', { ...task, revision: 1, startNow: true }), /changed/)
const proposalAt = inBerlin('23:30')
await mine('reschedule', { id: task.id, meetingId: firstBooking, proposalAt })
assert.equal((await read()).meetingId, null)
assert.equal(Date.parse((await staff.rpc('detail', task)).proposalAt), Date.parse(proposalAt))
await assert.rejects(
  staff.rpc('schedule', { ...task, revision: 3, callAt: slot, acceptProposal: true }),
  /changed/,
)
assert.ok(
  (
    await staff.rpc('list', { kind: 'experts', filter: 'meetings', view: 'proposed', query: 'Mia Sommer' })
  ).items.some((x) => x.id === task.id),
)
await staff.rpc('schedule', {
  ...task,
  revision: 3,
  acceptProposal: true,
  callAt: proposalAt,
  feedback: 'Bis bald!',
})
assert.equal((await read()).booking, 'confirmed')
assert.equal((await read()).proposalAt, null)
assert.equal(
  sql(
    `select count(*) from ops_private.expert_mail where request_id='${task.id}' and event='confirm' and not obsolete`,
  ),
  '1',
)
assert.equal(
  sql(
    `select count(*) from public.notifications where user_id='${who.id}' and title='Gesprächstermin bestätigt'`,
  ),
  '1',
)
const booked = { ...task, revision: 4 }
const lastMail = async () => (await staff.rpc('detail', booked)).mailEvents[0]
assert.equal((await lastMail()).event, 'confirm')
assert.equal((await lastMail()).state, 'pending')
await assert.rejects(staff.rpc('resend_confirmation', booked), /changed/)
sql(
  `update ops_private.expert_mail set attempts=6,available_at=now() where request_id='${task.id}' and event='confirm'`,
)
assert.equal((await lastMail()).state, 'failed')
await staff.rpc('retry_mail', booked)
assert.equal((await lastMail()).state, 'pending')
await assert.rejects(staff.rpc('retry_mail', booked), /changed/)
sql(`update ops_private.expert_mail set sent_at=now() where request_id='${task.id}' and event='confirm'`)
assert.equal((await lastMail()).state, 'sent')
await assert.rejects(staff.rpc('resend_confirmation', booked), /changed/)
sql(
  `update ops_private.expert_mail set sent_at=now()-interval '3 minutes' where request_id='${task.id}' and event='confirm'`,
)
assert.ok((await lastMail()).can_resend)
await staff.rpc('resend_confirmation', booked)
assert.equal((await lastMail()).state, 'pending')
await assert.rejects(staff.rpc('resend_confirmation', booked), /changed/)
assert.equal(
  sql(
    `select count(*) from ops_private.expert_mail where request_id='${task.id}' and event='reminder' and not obsolete`,
  ),
  '1',
)
assert.equal(
  sql(
    `select count(*) from public.notifications where user_id='${who.id}' and title='Gesprächstermin bestätigt'`,
  ),
  '1',
)
await staff.rpc('schedule', { ...task, revision: 4, startNow: true })
const current = (await read()).meetingId
assert.notEqual(firstBooking, current)
assert.equal((await mine('cancel_meeting', { id: task.id, meetingId: firstBooking })).error, 'changed')
assert.equal(await view(client, firstBooking), null)
assert.equal(await view(employer, current), null)
assert.equal(await view(adminApp, current), null)
const applicantRoom = await view(client, current)
assert.ok(applicantRoom.expert && !applicantRoom.canManage && !applicantRoom.canInvite)
assert.equal(
  sql(
    `begin; set local role authenticated; set local request.jwt.claims='{"sub":"${who.id}","role":"authenticated"}'; set local test.can_apply='no'; select public.expert_interview('${current}') is null;rollback;`,
  ),
  't',
)
const decision = { ...task, revision: 5, level: 12 }
const second = await person('Mara Stern', 'admin')
const cover = newAccount()
await cover.login(second.email, second.password)
await cover.verify(otp((await cover.enroll()).secret))
const previous = await cover.rpc('inspect', task)
assert.equal(previous.callAt, (await staff.rpc('detail', task)).callAt)
const hosted = await cover.rpc('host', decision)
assert.equal(hosted.meetingId, current)
assert.equal(hosted.revision, decision.revision + 1)
decision.revision = hosted.revision
await assert.rejects(staff.rpc('host', decision), /changed/)
assert.equal(await view(adminApp, current), null)
const coverApp = createClient(process.env.API_URL, process.env.ANON_KEY, { auth: { persistSession: false } })
assert.ifError(
  (await coverApp.auth.signInWithPassword({ email: second.email, password: second.password })).error,
)
assert.equal((await cover.rpc('detail', task)).history[0].staff_id, second.id)
assert.equal((await view(coverApp, current)).generation, applicantRoom.generation)
await assert.rejects(staff.rpc('approved', decision), /invalid/)
const service = createClient(process.env.API_URL, process.env.SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
})
async function dispatch(p_action, p_id, p_lease) {
  const { data, error } = await service.rpc('expert_dispatch', { p_action, p_id, p_lease })
  assert.ifError(error)
  return data
}
assert.equal(await dispatch('met', current, randomUUID()), false)
assert.equal(await dispatch('met', current, applicantRoom.generation), true)
await assert.rejects(staff.rpc('approved', { ...decision, level: 14 }), /invalid/)
await staff.rpc('approved', decision)
assert.equal((await read()).level, 12)
assert.equal((await read()).requested, 11)
const trace = (await cover.rpc('detail', task)).history
assert.equal(trace[0].staff_id, admin.id)
assert.equal(trace[1].event, 'met')
assert.equal(trace[1].staff_id, second.id)
assert.equal(trace.at(-1).event, 'submit')
assert.equal(trace.at(-1).staff_id, null)
assert.equal(
  Date.parse(trace.find((h) => h.event === 'accept_proposal').appointment_at),
  Date.parse(proposalAt),
)
assert.equal(
  sql(`select assigned is null from ops_private.work where kind='experts' and item='${task.id}'`),
  't',
)
await cover.close()
await coverApp.auth.signOut()
assert.equal(await view(client, current), null)
assert.ok((await dispatch('rooms')).some((r) => r.id === current && r.expired))
const sent = []
for (let n = 0; n < 300; n++) {
  const mail = await dispatch('next')
  if (!mail) break
  if (mail.skipped) continue
  assert.ok(!JSON.stringify(mail).includes(math.note))
  if (mail.email === who.email && mail.event === 'approved' && mail.level === 12 && !sent.includes('retry')) {
    assert.equal(await dispatch('sent', mail.id, randomUUID()), false)
    assert.equal(await dispatch('failed', mail.id, mail.lease), true)
    sql(`update ops_private.expert_mail set available_at=now() where id='${mail.id}'`)
    sent.push('retry')
    continue
  }
  if (mail.email === who.email) {
    if (mail.event === 'approved' && mail.level === 9) assert.equal(mail.feedback, 'Deine Freigabe ist da.')
    if (mail.event === 'rejected') assert.equal(mail.feedback, 'Versuche es im Gespräch.')
    sent.push(mail.event)
  }
  assert.equal(await dispatch('sent', mail.id, mail.lease), true)
  assert.equal(await dispatch('sent', mail.id, mail.lease), false)
}
for (const event of ['approved', 'submitted', 'requested', 'rejected', 'withdraw', 'retry'])
  assert.ok(sent.includes(event), event)
assert.equal(sent.includes('schedule'), false)
assert.equal((await staff.rpc('detail', task)).mail, 'sent')
assert.equal(
  sql(
    `select count(*) from public.notifications where user_id='${who.id}' and body='Mathematik · bis Klasse 12' and data->>'route'='/app-home/profile/experts'`,
  ),
  '1',
)
console.log(
  'PASS Own receipt, two-person access, overlap, confirmation, cancellation, missed appointment, attendance, mail lease and retry',
)
const intake = await staff.rpc('register', {
  kind: 'experts',
  email: who.email,
  subject: 'history',
  method: 'call',
  level: 7,
  note: math.note,
})
const recorded = await staff.rpc('detail', { kind: 'experts', id: intake.id })
assert.equal(recorded.method, 'call')
assert.equal(recorded.history[0].note, math.note)
assert.ok(!JSON.stringify(await mine()).includes(math.note))
const question = 'In welchem Jahr hast du die Klasse abgeschlossen?'
const record = await inspect(intake.id)
await staff.rpc('needs_info', { ...record, feedback: question, note: '' })
const reply = { id: record.id, question, message: 'Im Juli 2026.' }
assert.equal((await mine('reply', { ...reply, question: 'Alt' })).error, 'changed')
assert.equal((await mine('reply', reply)).requests.find((r) => r.id === record.id).status, 'open')
assert.equal((await mine('reply', reply)).error, 'changed')
const thread = (await staff.rpc('detail', record)).history
assert.equal(thread[0].response, reply.message)
assert.equal(thread[1].response, question)
await mine('withdraw', { id: record.id })
console.log(
  'PASS Private handover, separate feedback, no reason on approval, mandatory refusal, applicant response',
)
apply(tenth)
const extra = (await mine('submit', { ...request, subjects: ['english'] })).requests.find(
  (r) => r.subject === 'english',
)
await staff.rpc('needs_info', { ...(await inspect(extra.id)), feedback: 'Das Bild ist unscharf.' })
const replace = { subjects: ['english'], method: 'call', level: 8 }
assert.equal((await mine('submit', replace)).error, 'date')
assert.equal((await mine()).requests.find((r) => r.id === extra.id).status, 'needs_info')
assert.equal(evidenceCount(), '1')
assert.equal(
  (await mine('submit', { ...replace, proposalAt: slot })).requests.find((r) => r.id === extra.id).status,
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
