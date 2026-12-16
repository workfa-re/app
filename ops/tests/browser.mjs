import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:https'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { teamServer } from '../server.mjs'
import { fixtures, newAccount, sql, otp } from './local.mjs'
const { PW, WK } = process.env
const problems = []
const playwright = createRequire(import.meta.url)(PW)
let redirectOnce = false
let issuedAt
const team = teamServer({
  origin: 'https://127.0.0.1:57330',
  verifyEdge: async () => ({ subject: 'local-test', issuedAt: (issuedAt ??= Date.now()) }),
  newAccount,
})
const tls = createServer(
  { key: readFileSync(WK + '/key.pem'), cert: readFileSync(WK + '/cert.pem') },
  (req, res) => {
    if (redirectOnce && req.url === '/api') {
      redirectOnce = false
      res.writeHead(302, { Location: '/access-login' })
      return res.end()
    }
    team.emit('request', req, res)
  },
)
tls.listen(57330, '127.0.0.1')
await once(tls, 'listening')
const { person, report } = await fixtures()
const admin = await person('Mia Berger', 'admin')
const worker = await person('Jonas Fischer', 'moderator')
const learner = await person('Nora Winter', '', 16)
const customer = await person('Noah Rosen', '', 34)
const browser = await playwright[process.env.ENGINE || 'chromium'].launch({
  ...(process.env.ENGINE === 'webkit' ? {} : { channel: 'chrome' }),
})
const context = await browser.newContext({
  reducedMotion: 'reduce',
  ignoreHTTPSErrors: true,
  locale: 'de-DE',
  viewport: { width: 1366, height: 862 },
})
const page = await context.newPage()
page.setDefaultTimeout(7500)
page.on('pageerror', (err) => problems.push(err.message.slice(0, 120)))
page.on('console', (m) => {
  if (['error', 'warning'].includes(m.type()) && !/Failed to load resource/.test(m.text()))
    problems.push(m.text().slice(0, 120))
})
const shot = async (label) => {
  await page.evaluate(() => document.fonts.ready)
  assert.ok(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <= window.innerWidth &&
        [...document.querySelectorAll('dialog[open]')].every((d) => d.scrollWidth <= d.clientWidth + 1),
    ),
    label + ' overflow',
  )
  // WebKit's Playwright screenshot helper injects inline styles blocked by
  // the team CSP. Always assert layout, save visual evidence in Chromium.
  if (process.env.ENGINE !== 'webkit')
    await page.screenshot({ caret: 'initial', path: WK + '/' + label + '.png' })
}
const btn = (name) => page.getByRole('button', { name, exact: true })
const field = (name) => page.locator('[name="' + name + '"]')
const click = (name) =>
  page.locator('body:not([aria-busy])').getByRole('button', { name, exact: true }).click()
const wait = (name) => page.getByRole('heading', { name, exact: true }).waitFor()
const mobile = async (width = 390) => {
  await page.setViewportSize({ width, height: 844 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true)
}
const desktop = () => page.setViewportSize({ width: 1366, height: 862 })
async function signIn(who) {
  await field('email').fill(who.email)
  await field('password').fill(who.password)
  await click('Weiter')
  await click('Authenticator einrichten')
  await field('code').waitFor()
  const secret = await page.locator('code').textContent()
  const before = (await context.cookies()).find((c) => c.name.includes('jb-team'))
  assert.ok(before?.secure && before.httpOnly && before.sameSite === 'Strict')
  await field('code').fill(otp(secret))
  await click('Anmelden')
  await wait('Meldungen')
  assert.notEqual(before.value, (await context.cookies()).find((c) => c.name.includes('jb-team')).value)
}
try {
  sql(
    "update ops_private.expert_requests set status='rejected' where status in ('open','reviewing','needs_info'); update public.reports set status='resolved' where status in ('open','reviewing');",
  )
  await page.goto('https://127.0.0.1:57330/')
  await wait('Teamzugang')
  assert.equal(page.url(), 'https://127.0.0.1:57330/')
  assert.equal(await page.title(), 'Teamzugang · JobBridge Team')
  assert.equal(await page.getByText('Nur für freigeschaltete Teammitglieder').count(), 0)
  await shot('login')
  await signIn(admin)
  await wait('Keine offenen Meldungen')
  await shot('empty')
  // Same setup as a staff account reporting another staff member in the web app.
  await report(admin, worker, 'other', 'person', 'Nicht im Beleg anzeigen')
  const receipt = page.getByRole('button', { name: /Von dir gemeldet/ })
  await receipt.waitFor({ timeout: 21000 })
  assert.equal(await page.locator('.row').count(), 1)
  await shot('receipt-list')
  await mobile(320)
  await shot('receipt-mobile')
  await receipt.click()
  await page.getByText(/Du hast diese Meldung selbst/).waitFor()
  assert.equal(await page.locator('dialog[open]').count(), 0)
  assert.equal(await btn('Prüfung beginnen').count(), 0)
  assert.equal(await page.getByText('Nicht im Beleg anzeigen').count(), 0)
  await shot('receipt-detail')
  await desktop()
  await report(learner, admin, 'other', 'message', 'Vertraulicher Vorgang')
  console.log('PASS Own report appeared automatically, read-only receipt and mobile layout')
  for (const [reason, scope, title] of [
    ['safety', 'message', 'Einkaufshilfe am Samstag'],
    ['spam', 'conversation', 'Hilfe im Garten'],
    ['fraud', 'person', 'Fahrrad reparieren'],
    ['harassment', 'conversation', 'Hund ausführen'],
    ['other', 'message', 'Umzugshilfe am Freitag'],
  ]) {
    const id = await report(learner, customer, reason, scope, title)
    if (reason === 'fraud') {
      const app = sql(`select application_id from public.reports where id='${id}'`)
      const sample = await context.newPage()
      await sample.setViewportSize({ width: 260, height: 120 })
      await sample.setContent('<p>Beispielfoto für den Chat</p>')
      const jpeg = (await sample.screenshot({ type: 'jpeg' })).toString('base64')
      await sample.close()
      sql(`update public.messages set has_photo=true where application_id='${app}';
        insert into public.chat_photo_files select id,decode('${jpeg}','base64') from public.messages where application_id='${app}';
        insert into public.chat_audio_calls(id,application_id,caller,callee,status,rtc_kind,created_at)
          select gen_random_uuid(),'${app}','${learner.id}','${customer.id}','ended','audio',now() from generate_series(1,26);
        insert into public.messages(id,application_id,sender_id,kind,content,created_at)
          values(gen_random_uuid(),'${app}','${learner.id}','chat','Morgen um vier am Bahnhof?',clock_timestamp())`)
    }
    if (reason === 'spam')
      sql(`update public.reports set status='reviewing' where id='${id}';
      insert into ops_private.work(kind,item,assigned,revision) values ('reports','${id}','${worker.id}',1)`)
  }
  await click('Aktualisieren')
  await page.locator('body:not([aria-busy]) .row').nth(5).waitFor()
  assert.equal(await page.locator('.row').count(), 6)
  assert.equal(await page.getByText(/Vertraulicher Vorgang/).count(), 0)
  await shot('inbox')
  await field('find').fill('Fahrrad')
  await page.waitForFunction(
    () =>
      document.querySelectorAll('.row').length === 1 &&
      document.querySelector('.row').textContent.includes('Betrugsverdacht'),
  )
  await shot('search')
  await field('find').fill('')
  await page.locator('.row').nth(5).waitFor()
  await field('view').selectOption('safety')
  await page.locator('.row').nth(1).waitFor({ state: 'detached' })
  assert.equal(await page.locator('.row').count(), 1)
  await field('view').selectOption('all')
  await page.locator('.row').nth(5).waitFor()
  await click('Eingang sortieren')
  await page.locator('th[aria-sort="descending"]').waitFor()

  await page.reload()
  await wait('Meldungen')
  await page.locator('.row').first().waitFor()
  assert.equal(await field('purpose').count(), 0)
  const second = await context.newPage()
  await second.goto('https://127.0.0.1:57330/')
  await second.locator('.row').first().waitFor({ timeout: 5000 })
  assert.equal(await second.locator('[name=purpose]').count(), 0)
  await second.close()
  await page.bringToFront()
  await click('Aktualisieren')
  await page.locator('body:not([aria-busy]) .row').first().waitFor()
  console.log('PASS Direct access after MFA, reload and new tab, first tab remains usable')
  await mobile(320)
  await mobile()
  await shot('mobile')
  await page.emulateMedia({ colorScheme: 'dark' })
  await shot('dark')
  await page.emulateMedia({ colorScheme: 'light' })
  await desktop()
  await page.locator('body:not([aria-busy]) .row').first().click()
  await field('decision').waitFor()
  await wait('Nachricht gemeldet')
  assert.equal(await page.locator('.chat-entry').count(), 2)
  await page
    .locator('.is-target')
    .getByText(/Treffpunkt noch/)
    .waitFor()
  await page.getByText('Noah Rosen', { exact: true }).first().waitFor()
  await shot('detail')
  await mobile(390)
  await shot('detail-small')
  await desktop()
  await field('decision').selectOption('resolved')
  await field('note').fill('Rücksprache ist erfolgt.')
  await click('Meldung abschließen')
  await page.locator('dialog').waitFor({ state: 'hidden' })
  await page.locator('.row').filter({ hasText: 'Fahrrad reparieren' }).click()
  await wait('Person gemeldet')
  await wait('Chatverlauf')
  await click('Anrufe ausblenden')
  assert.equal(await page.locator('.chat-entry').count(), 1)
  await shot('person')
  await click('Ältere Beiträge')
  await click('Foto anzeigen')
  await page.locator('.chat-entry img').evaluate((img) => img.decode())
  await click('Anrufe einblenden')
  assert.equal(await page.locator('.chat-entry').count(), 4)
  await click('Neuere Beiträge')
  await btn('Ältere Beiträge').waitFor()
  await click('Schließen')
  await page.locator('.row').filter({ hasText: 'Hilfe im Garten' }).click()
  await wait('Chat gemeldet')
  await wait('Chatverlauf')
  await shot('chat')
  await click('Schließen')
  await click('Expertenanträge')
  await click('Antrag erfassen')
  await field('subject').waitFor()
  await shot('intake')
  await field('email').fill(learner.email)
  await field('subject').selectOption('math')
  await field('note').fill('Der Nachweis liegt zur Prüfung bereit.')
  await page.locator('dialog').getByRole('button', { name: 'Antrag erfassen' }).click()
  await page.getByText('Übergabe ans Team', { exact: true }).waitFor()
  assert.ok(await field('level').isDisabled())
  await field('schoolYear').fill('10')
  assert.equal(await field('level').inputValue(), '9')
  assert.equal(await field('level').locator('option[value="10"]').count(), 0)
  await field('grade').selectOption('2')
  await field('proofDate').fill(sql('select current_date-1'))
  await field('checked').check()
  await field('feedback').fill('Du hast den Rechenweg sehr verständlich erklärt.')
  await shot('expert-approval')
  await click('Verlauf')
  await shot('timeline')
  await click('Übersicht')
  assert.equal(await field('schoolYear').inputValue(), '10')
  await click('Freigabe erteilen')
  await page.locator('dialog').waitFor({ state: 'hidden' })
  await page.getByText('Keine offenen Anträge', { exact: true }).waitFor()
  await click('Archiv der Anträge')
  await page.locator('.row').first().click()
  await wait('Freigegeben bis Klasse 9')
  await shot('archive')
  await click('Verlauf')
  await page
    .locator('.timeline li')
    .filter({ hasText: 'Genehmigt' })
    .filter({ hasText: 'Mia Berger' })
    .waitFor()
  await shot('approval-log')
  await click('Schließen')
  sql(`begin; set local role authenticated; set local request.jwt.claims='{"sub":"${admin.id}","role":"authenticated"}';
   select public.my_expertise('submit',jsonb_build_object('method','call','level',9,'subjects',jsonb_build_array('chemistry'),'proposalAt',(current_date+3+time '17:00') at time zone 'Europe/Berlin'));commit;`)
  await click('Expertenanträge')
  await page.getByRole('button', { name: /Chemie.*Dein Antrag/ }).click()
  await page.getByText(/Du hast diesen Antrag selbst/).waitFor()
  assert.equal(await page.locator('dialog[open]').count(), 0)
  assert.equal(await btn('Prüfung beginnen').count(), 0)
  assert.equal(await field('decision').count(), 0)
  await shot('expert-receipt')
  // The team can still record a request without a time and send the first invitation.
  await page.getByRole('button', { name: 'Antrag erfassen' }).click()
  await field('email').fill(learner.email)
  await field('subject').selectOption('biology')
  await field('method').selectOption('call')
  await field('level').fill('11')
  await page.locator('dialog').getByRole('button', { name: 'Antrag erfassen' }).click()
  await field('callAt').waitFor()
  assert.equal(await btn('Freigabe erteilen').count(), 0)
  assert.equal(await btn('Meldung abschließen').count(), 0)
  await shot('expert-schedule')
  const next = sql('select current_date+2')
  await field('date').fill(next)
  assert.equal(await field('callAt').locator('option').nth(1).textContent(), '15:00 Uhr')
  await field('callAt').selectOption({ label: '15:30 Uhr' })
  await click('Einladung senden')
  await page.getByText(/Der Raum öffnet zehn Minuten/).waitFor()
  await shot('expert-plan')
  await click('Schließen')
  await page
    .getByRole('button', { name: /Termine/ })
    .first()
    .click()
  await page.getByText('Termin (Berlin)', { exact: true }).waitFor({ state: 'attached' })
  await shot('expert-list')
  assert.equal(await page.locator('.row').count(), 1)
  await mobile(320)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 320))
  await shot('expert-calendar')
  await page.locator('.row').first().click()
  await click('Absagen')
  await click('Termin absagen')
  await page.getByText('Abgesagt', { exact: true }).last().waitFor()
  await click('Schließen')
  await desktop()
  await click('Expertenanträge')
  sql(`begin; set local role authenticated; set local request.jwt.claims='{"sub":"${learner.id}","role":"authenticated"}';
   select public.my_expertise('submit',jsonb_build_object('method','call','level',9,'subjects',jsonb_build_array('history'),'proposalAt',(current_date+2+time '15:00') at time zone 'Europe/Berlin'));commit;`)
  await click('Aktualisieren')
  await page.locator('.row').filter({ hasText: 'Geschichte' }).waitFor()
  const sample = await context.newPage()
  await sample.setViewportSize({ width: 540, height: 325 })
  await sample.setContent(`<!doctype html><meta charset=utf-8><style>body{font:20px/1.65 Georgia;margin:34px;color:#303030}small{font:14px Arial;letter-spacing:2px}h2{font-weight:500;line-height:1.2;margin:16px 0 7px}b{float:right}p{border-top:1px solid #bbb;padding-top:12px}</style>
    <small>BEISPIEL · FIKTIVE TESTDATEN</small><h2>Nora Winter</h2>Jahrgangsstufe 10<p>Englisch <b>gut (2)</b><br>Deutsch <b>gut (2)</b></p>${sql("select to_char(current_date-2,'DD.MM.YYYY')")}`)
  const jpeg = (await sample.screenshot({ type: 'jpeg' })).toString('base64')
  await sample.close()
  sql(`begin; set local role authenticated; set local request.jwt.claims='{"sub":"${learner.id}","role":"authenticated"}';
   select public.my_expertise('submit','{"method":"certificate","level":8,"subjects":["english","german"],"image":"${jpeg}"}');commit;`)
  await click('Aktualisieren')
  await page.locator('.row').filter({ hasText: 'Englisch' }).waitFor()
  assert.equal(await page.locator('thead th').count(), 4)
  assert.equal(await page.getByText(/Zuständig|Meine|Nicht zugeteilt|Weitere Aktionen/).count(), 0)
  assert.equal(await page.locator('tbody svg').count(), 0)
  await shot('expert-inbox')
  await page.setViewportSize({ width: 980, height: 720 })
  await shot('laptop')
  await desktop()
  await page.locator('.row').filter({ hasText: 'Englisch' }).click()
  await btn('Zeugnis vergrößern').waitFor()
  await page.locator('.photo img').evaluate((img) => img.decode())
  assert.equal(await page.locator('dialog details').count(), 0)
  await field('schoolYear').fill('10')
  assert.equal(await field('level').inputValue(), '8')
  await field('level').selectOption('9')
  await field('grade').selectOption('2')
  await field('proofDate').fill(sql('select current_date-2'))
  await field('proofDate').blur()
  await shot('certificate')
  await mobile(320)
  await shot('tiny-proof')
  await desktop()
  await click('Zeugnis vergrößern')
  await click('Zeugnis verkleinern')
  await click('Rückfrage')
  await field('feedback').fill('Kannst du noch die Seite mit dem Schuljahr ergänzen?')
  await shot('question')
  await click('Ablehnen')
  assert.equal(await field('feedback').inputValue(), '')
  assert.ok(await field('note').evaluate((node) => node.required))
  await click('Rückfrage')
  assert.match(await field('feedback').inputValue(), /Schuljahr/)
  await click('Frage senden')
  await page.locator('dialog').waitFor({ state: 'hidden' })
  await page.locator('.row').filter({ hasText: 'Geschichte' }).first().click()
  await btn('Termin annehmen').waitFor()
  await shot('proposal')
  await page.emulateMedia({ colorScheme: 'dark' })
  await shot('proposal-dark')
  await page.emulateMedia({ colorScheme: 'light' })
  const acceptRect = await btn('Termin annehmen').boundingBox()
  assert.ok(acceptRect.y + acceptRect.height < 862)
  await mobile()
  await shot('mobile-proposal')
  await desktop()
  await click('Andere Zeit')
  await field('callAt').waitFor()
  await click('Annehmen')
  await click('Termin annehmen')
  await wait('Termin bestätigt')
  await shot('accepted')
  await click('Verlauf')
  await page.locator('.mail-info').getByText('Terminbestätigung').waitFor()
  // Simulate provider acceptance locally. No real messages are sent in these tests.
  sql(`update ops_private.expert_mail set sent_at=now()-interval '3 minutes' where applicant='${learner.id}'
     and 'history'=any(topics) and event in ('confirm','requested')`)
  await btn('Bestätigung erneut senden').waitFor({ timeout: 20000 })
  await shot('mail-log')
  await click('Bestätigung erneut senden')
  await page.locator('.mail-info').getByText('Versand ausstehend').waitFor()
  assert.equal(await btn('Bestätigung erneut senden').count(), 0)

  await click('Übersicht')
  await click('Verschieben')
  await click('Abbrechen')
  assert.equal(await field('callAt').count(), 0)
  await click('Verschieben')
  await field('callAt').selectOption({ label: '16:00 Uhr' })
  await click('Neue Zeit vorschlagen')
  await wait('Termin vorgeschlagen')
  await click('Schließen')
  await mobile()
  await shot('expert-mobile')
  await page.getByLabel('Bereich wechseln').selectOption('experts/meetings')
  await wait('Termine')
  // Only after both participants have joined is the actual scope editable.
  sql(`update ops_private.expert_requests set call_at=now()-interval '20 minutes'
       where applicant='${learner.id}' and subject='history';
       update ops_private.expert_rooms set met_at=now(),starts_at=now()-interval '20 minutes'
       where id=(select meeting_id from ops_private.expert_requests where applicant='${learner.id}' and subject='history')`)
  await desktop()
  await click('Expertenanträge')
  await page.locator('.row').filter({ hasText: 'Geschichte' }).click()
  await wait('Gespräch geführt')
  assert.equal(await field('level').inputValue(), '9')
  await field('level').selectOption('10')
  await field('checked').check()
  await shot('video-review')
  await click('Freigabe erteilen')
  await page.locator('dialog').waitFor({ state: 'hidden' })
  assert.equal(
    sql(
      `select requested_level||'/'||approved_level from ops_private.expert_requests where applicant='${learner.id}' and subject='history'`,
    ),
    '9/10',
  )
  await click('Abmelden')
  await wait('Teamzugang')
  await mobile()
  await signIn(worker)
  await page.locator('.row').first().waitFor()
  assert.equal(await btn('Expertenanträge').count(), 0)
  assert.equal(await page.getByText(/Nicht im Beleg anzeigen/).count(), 0)
  assert.equal(await receipt.count(), 0)
  assert.equal(await page.getByText(/Vertraulicher Vorgang/).count(), 1)
  redirectOnce = true
  await click('Aktualisieren')
  await wait('Teamzugang erneuern')
  assert.equal(await page.locator('.row').count(), 0)
  assert.equal(await field('password').count(), 0)
  issuedAt = Date.now()
  await click('Über Microsoft anmelden')
  await wait('Meldungen')
  console.log('PASS Access redirect clears the inbox and returns via the team entry point')
  await btn('Abmelden').click()
  await wait('Teamzugang')
  assert.deepEqual(problems, [])
  console.log(
    'PASS Search, sort, filter, draft preserved on history, proposal accepted, counterproposal, console',
  )
  console.log(
    'PASS Authenticator, cookie rotation, mobile, desktop, reports, decision, experts, archive, moderator, logout',
  )
} catch (err) {
  console.error(err.message.slice(0, 330))
  console.error('visible error', (await page.locator('.error').allTextContents()).join(' ').slice(0, 220))
  await shot('failed')
  process.exitCode = 1
} finally {
  await browser.close()
  tls.close()
  team.emit('close')
}
