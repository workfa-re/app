import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:https'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { teamServer } from '../server.mjs'
import { fixtures, newAccount, sql, otp } from './local.mjs'
const { PW, WK } = process.env
const playwright = createRequire(import.meta.url)(PW)
let redirectOnce = false
const team = teamServer({
  origin: 'https://127.0.0.1:57330',
  verifyEdge: async () => 'local-test',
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
  ignoreHTTPSErrors: true,
  locale: 'de-DE',
  viewport: { width: 1366, height: 862 },
})
const page = await context.newPage()
page.setDefaultTimeout(7500)
page.on('pageerror', (err) => console.error(err.message.slice(0, 120)))
const shot = async (label) => {
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ animations: 'disabled', path: WK + '/' + label + '.png' })
}
const btn = (name) => page.getByRole('button', { name, exact: true })
const field = (name) => page.locator('[name="' + name + '"]')
const click = (name) => btn(name).click()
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
  await shot('login')
  await signIn(admin)
  await wait('Keine offenen Meldungen')
  await shot('empty')
  for (const [reason, scope, title] of [
    ['safety', 'message', 'Einkaufshilfe am Samstag'],
    ['spam', 'conversation', 'Hilfe im Garten'],
    ['fraud', 'person', 'Fahrrad reparieren'],
    ['harassment', 'conversation', 'Hund ausführen'],
    ['other', 'message', 'Umzugshilfe am Freitag'],
  ]) {
    const id = await report(learner, customer, reason, scope, title)
    if (reason === 'spam')
      sql(`update public.reports set status='reviewing' where id='${id}';
      insert into ops_private.work(kind,item,assigned,revision) values ('reports','${id}','${worker.id}',1)`)
  }
  await click('Aktualisieren')
  await page.locator('.row').first().waitFor()
  await shot('inbox')
  await mobile(320)
  await mobile()
  await shot('mobile')
  await page.emulateMedia({ colorScheme: 'dark' })
  await shot('dark')
  await page.emulateMedia({ colorScheme: 'light' })
  await desktop()
  await page.locator('.row').first().click()
  await click('Prüfung beginnen')
  await field('decision').waitFor()
  await shot('detail')
  await field('decision').selectOption('resolved')
  await field('note').fill('Rücksprache ist erfolgt.')
  await click('Entscheidung speichern')
  await page.locator('dialog').waitFor({ state: 'hidden' })
  await click('Expertenanträge')
  await click('Antrag erfassen')
  await field('email').fill(learner.email)
  await field('subject').selectOption('math')
  await page.locator('dialog').getByRole('button', { name: 'Antrag erfassen' }).click()
  await click('Prüfung beginnen')
  await field('decision').selectOption('approved')
  await field('schoolYear').fill('10')
  await field('grade').selectOption('2')
  await field('proofDate').fill(sql('select current_date-1'))
  await field('checked').check()
  await field('note').fill('Originalnachweis geprüft.')
  await click('Entscheidung speichern')
  await page.locator('dialog').waitFor({ state: 'hidden' })
  await page.getByText('Keine offenen Anträge', { exact: true }).waitFor()
  await page.getByRole('button', { name: /Archiv/ }).click()
  await page.locator('.row').first().click()
  await page.getByText(/Bis Klasse 9 · Nachweis vom/).waitFor()
  await click('Schließen')
  await click('Abmelden')
  await wait('Teamzugang')
  await mobile()
  await signIn(worker)
  await page.locator('.row').first().waitFor()
  assert.equal(await btn('Expertenanträge').count(), 0)
  redirectOnce = true
  await click('Aktualisieren')
  await wait('Teamzugang erneuern')
  assert.equal(await page.locator('.row').count(), 0)
  assert.equal(await field('password').count(), 0)
  await click('Über Microsoft anmelden')
  await wait('Meldungen')
  console.log('PASS Access redirect clears the inbox and returns via the team entry point')
  await click('Abmelden')
  await wait('Teamzugang')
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
