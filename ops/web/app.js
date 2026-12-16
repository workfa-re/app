import { available, berlinDay, dateRange, sessionLength, shiftDay, timesOn } from './slots.mjs'
const root = document.querySelector('#app')
const sheet = document.querySelector('dialog')
const errorTarget = () =>
  sheet.open
    ? sheet.querySelector('.log:not([hidden]) .error') || sheet.querySelector('.error')
    : root.querySelector('.error')
const notice = document.querySelector('#notice')
const subjects = {
  math: 'Mathematik',
  german: 'Deutsch',
  english: 'Englisch',
  french: 'Französisch',
  spanish: 'Spanisch',
  latin: 'Latein',
  biology: 'Biologie',
  chemistry: 'Chemie',
  physics: 'Physik',
  informatics: 'Informatik',
  history: 'Geschichte',
  geography: 'Erdkunde',
  politics: 'Politik',
  economics: 'Wirtschaft',
  music: 'Musik',
  art: 'Kunst',
}
const reasons = {
  safety: 'Sicherheit',
  fraud: 'Betrugsverdacht',
  harassment: 'Belästigung',
  inappropriate: 'Unangemessener Inhalt',
  spam: 'Spam',
  other: 'Sonstiges',
  ...subjects,
}
const targets = {
  job: 'Job',
  conversation: 'Gespräch',
  user: 'Person',
  message: 'Nachricht',
  reopen_request: 'Öffnungsanfrage',
  school: 'Nachhilfe',
  manual: 'Manuell erfasst',
  certificate: 'Zeugnis',
  call: 'Videogespräch',
}
const states = {
  received: 'Eingegangen',
  completed: 'Abgeschlossen',
  open: 'Neu',
  reviewing: 'In Prüfung',
  needs_info: 'Rückfrage',
  resolved: 'Geklärt',
  dismissed: 'Unbegründet',
  approved: 'Genehmigt',
  rejected: 'Abgelehnt',
  withdrawn: 'Zurückgezogen',
}
const events = {
  ...states,
  claim: 'Prüfung begonnen',
  inspect: 'Geöffnet',
  submit: 'Antrag eingegangen',
  met: 'Gespräch geführt',
  resume: 'Prüfung fortgesetzt',
  host: 'Videoraum geöffnet',
  accept_proposal: 'Terminwunsch bestätigt',
  release: 'Bearbeitung abgegeben',
  takeover: 'Übernommen',
  reopen: 'Erneut geöffnet',
  register: 'Antrag erfasst',
  schedule: 'Termin geplant',
  cancel_meeting: 'Termin abgesagt',
  missed: 'Termin verpasst',
  reschedule: 'Verschiebung angefragt',
  propose: 'Wunschtermin eingereicht',
  confirm: 'Termin bestätigt',
  retry_mail: 'E-Mail erneut angefordert',
  resubmit: 'Neuer Nachweis',
  withdraw: 'Antrag zurückgezogen',
  reply: 'Antwort auf Rückfrage',
}
const errors = {
  date: 'Wähle einen anderen Termin ab 15 Uhr innerhalb der nächsten 90 Tage.',
  expired: 'Deine Sitzung ist abgelaufen. Melde dich erneut an.',
  login: 'Anmeldung fehlgeschlagen. Prüfe deine Zugangsdaten und deine Teamfreigabe.',
  denied: 'Für diesen Vorgang fehlt die Berechtigung. Melde dich erneut an.',
  unavailable: 'Der Dienst ist gerade nicht erreichbar. Bitte versuche es erneut.',
  setup: 'Die Einrichtung ist gerade nicht möglich. Prüfe die Sicherheitseinstellungen deines Kontos.',
  factor: 'Für diesen Zugang wird ein Authenticator benötigt. Bitte wende dich an die Administration.',
  limit: 'Zu viele Versuche. Bitte warte einige Minuten.',
  code: 'Der Code ist ungültig oder abgelaufen. Gib den aktuellen Code ein.',
  overlap: 'Zu dieser Zeit ist bereits ein Gespräch geplant. Wähle einen anderen Termin.',
  window: 'Der Raum ist ab zehn Minuten vor dem Termin für insgesamt 40 Minuten geöffnet.',
  invalid: 'Bitte prüfe deine Eingaben. Ein Nachweis muss aus den letzten zwölf Monaten stammen.',
  ineligible:
    'Bitte prüfe die E-Mail-Adresse. Das Konto muss zur Jobsuche freigeschaltet und bestätigt sein. Zulässig sind andere Personen von 14 bis 20 Jahren.',
  duplicate: 'Für dieses Fach liegt bereits ein laufender oder gültiger Antrag vor.',
  changed: 'Der Vorgang wurde inzwischen geändert. Öffne ihn erneut.',
  busy: 'Ein anderer Vorgang läuft noch. Bitte versuche es gleich erneut.',
  purpose: 'Beschreibe deine Aufgabe in 5 bis 240 Zeichen.',
}
const paths = {
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
  video: 'M5 5h9q2 0 2 2v10q0 2-2 2H5q-2 0-2-2V7q0-2 2-2Zm11 5 6-4v12l-6-4',
  down: 'm6 9 6 6 6-6',
  desc: 'M12 4v16m-6-6 6 6 6-6',
  asc: 'M12 20V4m-6 6 6-6 6 6',
  sort: 'm8 9 4-4 4 4m-8 6 4 4 4-4',
  external: 'M6 18 18 6M8 6h10v10',

  arrow: 'M4 12h16m-7-7 7 7-7 7',
  close: 'M6 6l12 12M6 18 18 6',
  logout: 'M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5',
  refresh: 'M20 5v6h-6M4 19v-6h6M5 8a8 8 0 0 1 14.5 0L20 11M4 13l.5 3A8 8 0 0 0 19 16',
  next: 'm9 6 6 6-6 6',
  prev: 'm15 6-6 6 6 6',
  lock: 'M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5zM12 14v3',
}
// Only this document holds its admission. A new tab or reload starts without it.
let pageKey,
  user,
  kind = 'reports',
  filter = 'active',
  page = 0,
  busy = false,
  logoutRequested = false,
  clearTimer,
  timeout,
  updated
const formatter = new Intl.DateTimeFormat('de-DE', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Berlin',
})
const date = (x) => (x ? formatter.format(new Date(x)) : '–')
const day = (x) => x.split('-').reverse().join('.')
const isAdmin = () => user?.role === 'admin'
const reports = () => kind === 'reports'

// Dynamic values enter the document as text, including all captured messages and staff notes.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v)
    else if (v === true) node.setAttribute(k, '')
    else if (v !== false && v != null) node.setAttribute(k, String(v))
  }
  node.append(
    ...children
      .flat(Infinity)
      .filter((x) => x != null && x !== false)
      .map((x) => (x instanceof Node ? x : String(x))),
  )
  return node
}
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const path = document.createElementNS(svg.namespaceURI, 'path')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  path.setAttribute('d', paths[name])
  svg.append(path)
  return svg
}
const box = (cls, ...content) => el('div', { class: cls }, ...content)
const p = (text, cls = 'muted') => el('p', { class: cls }, text)
const heading = (text) => el('h2', {}, text)
const button = (cls, label, fn, ...children) =>
  el(
    'button',
    { type: 'button', class: cls, title: label, 'aria-label': label, onclick: () => run(fn) },
    ...children,
  )
const submit = (label, arrow = false) =>
  el('button', { class: 'primary', type: 'submit' }, label, arrow && icon('arrow'))
const field = (label, control) => el('label', {}, el('span', {}, label), control)
const input = (name, attrs) => el('input', { name, required: true, ...attrs })
const choose = (name, options, placeholder) =>
  el(
    'select',
    { name, required: true },
    placeholder && el('option', { value: '' }, placeholder),
    Object.entries(options).map(([v, t]) => el('option', { value: v }, t)),
  )
const errorArea = () => el('p', { class: 'error', role: 'alert' })
const brand = () =>
  box(
    'brand',
    el(
      'picture',
      {},
      el('source', { media: '(prefers-color-scheme: dark)', srcset: './glass-dark.png' }),
      el('img', { src: './glass.png', alt: '' }),
    ),
    el('strong', {}, 'JobBridge'),
    el('span', {}, 'Team'),
  )
function bookingLabel(item) {
  if (item.receipt) return item.status === 'open' ? 'Eingegangen' : states[item.status]
  if (item.status === 'needs_info' || !['open', 'reviewing'].includes(item.status)) return
  if (item.proposalAt) return available(item.proposalAt, Date.now()) ? 'Terminwunsch' : 'Neue Zeit nötig'
  if ((item.target === 'call' || item.method === 'call') && !item.callAt && !item.booking)
    return 'Termin offen'
  if (item.attended) return 'Gespräch geführt'
  if (item.callAt && Date.parse(item.callAt) + 1800000 <= Date.now()) return 'Termin vorbei'
  return {
    confirmed: 'Bestätigt',
    scheduled: 'Eingeladen',
    reschedule: 'Neuer Wunsch',
    cancelled: 'Abgesagt',
    missed: 'Verpasst',
  }[item.booking]
}

const form = (onSubmit, ...children) =>
  el(
    'form',
    {
      onsubmit: (event) => {
        event.preventDefault()
        const data = Object.fromEntries(new FormData(event.currentTarget))
        run(() => onSubmit(data))
      },
    },
    ...children,
  )
function toast(text) {
  clearTimeout(clearTimer)
  notice.textContent = text
  clearTimer = setTimeout(() => notice.replaceChildren(), 3400)
}
function arm(ms) {
  clearTimeout(timeout)
  timeout = setTimeout(() => {
    if (!busy) login('expired')
    else arm(2000)
  }, ms + 100)
}
async function api(action, data = {}) {
  const response = await fetch('./api', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(pageKey && { 'X-Team-Page': pageKey }) },
    body: JSON.stringify({ action, ...data }),
    redirect: 'manual',
    signal: AbortSignal.timeout(20000),
  })
  if (
    response.type === 'opaqueredirect' ||
    ([401, 403].includes(response.status) &&
      !response.headers.get('Content-Type')?.includes('application/json'))
  )
    throw Error('access')
  const result = await response.json()
  if (!response.ok) throw Error(result.error || 'unavailable')
  pageKey = response.headers.get('X-Team-Page') ?? pageKey
  const left = response.headers.get('X-Team-Remaining')
  if (left !== null) arm(Number(left))
  return result
}
async function run(fn) {
  if (busy) {
    if (fn === logout) logoutRequested = true
    return
  }
  busy = true
  document.body.setAttribute('aria-busy', 'true')
  const error = errorTarget()
  if (error) error.textContent = ''
  try {
    await fn()
  } catch (err) {
    const code = err.message
    if (code === 'page') {
      login()
      location.reload()
    } else if (['denied', 'expired', 'access'].includes(code)) login(code)
    else if (code === 'changed') {
      sheet.close()
      toast(errors.changed)
      await list().catch(() => login('unavailable'))
    } else {
      const area = errorTarget()
      if (area) {
        area.textContent = errors[code] || errors.unavailable
        area.scrollIntoView({ block: 'nearest' })
      } else login('unavailable')
      if (code === 'code') {
        const c = document.querySelector('[name=code]')
        c.value = ''
        c.focus()
      }
    }
  } finally {
    busy = false
    document.body.removeAttribute('aria-busy')
    if (logoutRequested) {
      logoutRequested = false
      await run(logout)
    }
  }
}
async function logout() {
  await api('logout')
  pageKey = undefined
  login()
}
function welcome(title, intro, ...content) {
  document.title = title + ' · JobBridge Team'
  root.replaceChildren(
    el(
      'main',
      { class: 'entry' },
      box('login', brand(), el('h1', {}, title), intro && p(intro, 'intro'), ...content),
    ),
  )
}
function login(error) {
  clearTimeout(searchTimer)
  user = undefined
  clearTimeout(timeout)
  if (sheet.open) sheet.close()
  sheet.replaceChildren()
  notice.replaceChildren()
  if (error === 'access')
    return welcome(
      'Teamzugang erneuern',
      'Bitte bestätige dein Microsoft-Firmenkonto erneut, um fortzufahren.',
      button(
        'primary',
        'Über Microsoft anmelden',
        () => location.reload(),
        'Über Microsoft anmelden',
        icon('arrow'),
      ),
    )
  const alert = errorArea()
  alert.textContent = errors[error] || ''
  welcome(
    'Teamzugang',
    '',
    form(
      async (data) => route(await api('login', data)),
      field(
        'E-Mail-Adresse',
        input('email', {
          type: 'email',
          autocomplete: 'username',
          maxlength: 254,
        }),
      ),
      field(
        'Passwort',
        input('password', {
          type: 'password',
          autocomplete: 'current-password',
          maxlength: 1024,
        }),
      ),
      alert,
      submit('Weiter', true),
    ),
  )
}
async function route(state) {
  if (state.step === 'login') return login()
  if (state.step === 'purpose')
    return welcome(
      'Zugriff begründen',
      'Wofür öffnest du JobBridge Admin?',
      form(
        async (data) => route(await api('purpose', data)),
        field(
          'Deine Aufgabe',
          el('textarea', {
            name: 'purpose',
            placeholder: 'Zum Beispiel offene Meldungen prüfen',
            rows: 3,
            required: true,
            minlength: 5,
            maxlength: 240,
            autocomplete: 'off',
            'aria-describedby': 'purpose-hint',
          }),
        ),
        el('small', { id: 'purpose-hint' }, 'Bitte keine Namen oder Kontaktdaten angeben.'),
        errorArea(),
        submit('Dashboard öffnen', true),
      ),
      button('plain', 'Abmelden', logout, 'Abmelden'),
    )
  if (state.step === 'ready') {
    user = state.user
    return show('reports')
  }
  const back = button('plain', 'Zurück zur Anmeldung', logout, 'Zurück zur Anmeldung')
  if (state.step === 'setup')
    return welcome(
      'Zugang sichern',
      'Richte einen Authenticator für dein JobBridge-Konto ein. Die Bestätigung gilt für dein gesamtes Konto.',
      errorArea(),
      button(
        'primary',
        'Authenticator einrichten',
        async () => route(await api('enroll')),
        icon('lock'),
        'Authenticator einrichten',
      ),
      back,
    )
  const setup = state.step === 'enrolling'
  welcome(
    setup ? 'Authenticator verbinden' : 'Anmeldung bestätigen',
    setup
      ? 'Scanne den QR-Code mit deiner Authenticator-App und gib den aktuellen Code ein.'
      : 'Gib den sechsstelligen Code aus deiner Authenticator-App ein.',
    setup &&
      box(
        'qr',
        el('img', { src: state.qr, alt: 'QR-Code für den Authenticator' }),
        el('details', {}, el('summary', {}, 'Schlüssel manuell eingeben'), el('code', {}, state.secret)),
      ),
    form(
      async ({ code }) => route(await api('verify', { code })),
      field(
        'Bestätigungscode',
        input('code', {
          inputmode: 'numeric',
          pattern: '[0-9]{6}',
          maxlength: 6,
          autocomplete: 'one-time-code',
          placeholder: '000000',
        }),
      ),
      errorArea(),
      submit('Anmelden', true),
    ),
    back,
  )
}
let roomTimer
let view = 'all',
  sort = 'default',
  query = '',
  searchTimer
const filterOptions = () =>
  reports()
    ? {
        all: 'Filtern',
        safety: 'Sicherheit',
        user: 'Person',
        message: 'Nachricht',
        conversation: 'Gespräch',
        job: 'Job',
        reopen_request: 'Öffnungsanfrage',
        receipt: 'Von dir gemeldet',
      }
    : filter === 'meetings'
      ? { all: 'Filtern', proposed: 'Mit Terminwunsch' }
      : {
          all: 'Filtern',
          ...(filter === 'active' ? { proposed: 'Mit Terminwunsch' } : {}),
          call: 'Videogespräch',
          certificate: 'Zeugnis',
          manual: 'Manuell erfasst',
          receipt: 'Dein Antrag',
        }
function navigation() {
  const destinations = [
    [
      'Moderation',
      [
        ['reports', 'active', 'Meldungen'],
        ['reports', 'closed', 'Archiv'],
      ],
    ],
    ...(isAdmin()
      ? [
          [
            'Expertenprogramm',
            [
              ['experts', 'active', 'Expertenanträge'],
              ['experts', 'meetings', 'Termine'],
              ['experts', 'closed', 'Archiv'],
            ],
          ],
        ]
      : []),
  ]
  const current = (section, scope) => kind === section && filter === scope
  const desktop = el('nav', { 'aria-label': 'Teambereich' })
  const mobile = el('select', {
    'aria-label': 'Bereich wechseln',
    onchange: (e) => {
      const [target, scope] = e.target.value.split('/')
      if (busy) {
        e.target.value = kind + '/' + filter
        return
      }
      run(() => show(target, scope))
    },
  })
  for (const [title, entries] of destinations) {
    const group = el('section', {}, el('h2', {}, title))
    const options = el('optgroup', { label: title })
    for (const [section, scope, text] of entries) {
      const label =
        scope === 'closed' ? (section === 'experts' ? 'Archiv der Anträge' : 'Archiv der Meldungen') : text
      const entry = button('nav-link', label, () => !current(section, scope) && show(section, scope), text)
      if (current(section, scope)) entry.setAttribute('aria-current', 'page')
      group.append(entry)
      options.append(el('option', { value: section + '/' + scope, selected: current(section, scope) }, label))
    }
    desktop.append(group)
    mobile.append(options)
  }
  return el(
    'aside',
    { class: 'sidebar' },
    brand(),
    desktop,
    box('mobile-nav', mobile, icon('down')),
    box(
      'account',
      box(
        'identity',
        el('strong', {}, user.name),
        el('small', {}, isAdmin() ? 'Administration' : 'Moderation'),
      ),
      button('circle', 'Abmelden', logout, icon('logout')),
    ),
  )
}

function resetTools() {
  clearTimeout(searchTimer)
  page = 0
  sort = 'default'
  query = ''
  view = 'all'
  const search = document.querySelector('#find')
  if (search) search.value = ''
  const select = document.querySelector('#view')
  if (select) select.value = view
}
async function show(next, scope = 'active') {
  resetTools()
  kind = next
  filter = scope
  const title =
    scope === 'meetings'
      ? 'Termine'
      : scope === 'closed'
        ? reports()
          ? 'Archiv der Meldungen'
          : 'Archiv der Anträge'
        : reports()
          ? 'Meldungen'
          : 'Expertenanträge'
  document.title = title + ' · JobBridge Team'
  const search = input('find', {
    type: 'search',
    id: 'find',
    autocomplete: 'off',
    required: false,
    maxlength: 100,
    'aria-label': reports() ? 'Meldungen durchsuchen' : 'Expertenanträge durchsuchen',
    placeholder: reports() ? 'Meldungen durchsuchen' : 'Anträge durchsuchen',
    oninput: () => {
      clearTimeout(searchTimer)
      const apply = () => {
        if (!search.isConnected || sheet.open) return
        if (busy) {
          searchTimer = setTimeout(apply, 100)
          return
        }
        query = search.value.trim()
        page = 0
        run(list)
      }
      searchTimer = setTimeout(apply, 220)
    },
  })
  const category = choose('view', filterOptions())
  category.id = 'view'
  category.setAttribute('aria-label', 'Filtern')
  category.onchange = () => {
    if (busy) {
      category.value = view
      return
    }
    view = category.value
    page = 0
    run(list)
  }
  const reload = button('circle', 'Aktualisieren', list, icon('refresh'))
  root.replaceChildren(
    box(
      'shell',
      navigation(),
      el(
        'main',
        { class: 'queue' },
        box(
          'title',
          el('h1', {}, title),
          el('span', { class: 'count', 'aria-live': 'polite' }),
          !reports() && filter === 'active' && button('new', 'Antrag erfassen', register, 'Antrag erfassen'),
        ),
        box('tools', box('search', icon('search'), search), box('select', category, icon('down')), reload),
        errorArea(),
        el('section', { id: 'entries', 'aria-label': title }, p('Eingang wird geladen …', 'loading')),
      ),
    ),
  )
  await list()
}

const shortDate = new Intl.DateTimeFormat('de-DE', {
  timeZone: 'Europe/Berlin',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})
const shortTime = new Intl.DateTimeFormat('de-DE', {
  timeZone: 'Europe/Berlin',
  hour: '2-digit',
  minute: '2-digit',
})
const fullSlot = new Intl.DateTimeFormat('de-DE', {
  timeZone: 'Europe/Berlin',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
})
function moment(at) {
  const instant = new Date(at)
  const d = berlinDay(+instant),
    today = berlinDay(Date.now())
  const label =
    d === today
      ? 'Heute'
      : d === shiftDay(today, -1)
        ? 'Gestern'
        : d === shiftDay(today, 1)
          ? 'Morgen'
          : shortDate.format(instant)
  return el(
    'time',
    { datetime: at, title: date(at) + ' Uhr (Berlin)' },
    label,
    el('small', {}, shortTime.format(instant) + ' Uhr'),
  )
}
function row(item) {
  const report = reports()
  const topic = reasons[item.reason] || targets[item.target] || 'Meldung'
  const person = item.receipt ? (report ? 'Von dir gemeldet' : 'Dein Antrag') : item.label
  const type = targets[item.target] || 'Weitere'
  const time = filter === 'meetings' ? item.callAt || item.proposalAt : item.created_at
  const title = [topic, person, type, date(time)].filter(Boolean).join(', ')
  const open = button(
    'open-row',
    title,
    () => {
      document.querySelector('.open-row[data-last]')?.removeAttribute('data-last')
      document.querySelector('.own-message')?.remove()
      open.dataset.last = ''
      if (!item.receipt) return openCase(item.id)
      const reason = report
        ? 'Du hast diese Meldung selbst eingereicht und kannst sie deshalb nicht bearbeiten.'
        : 'Du hast diesen Antrag selbst eingereicht und kannst ihn deshalb nicht prüfen.'
      const message = el(
        'tr',
        { class: 'own-message' },
        el('td', { colspan: 4 }, el('p', { role: 'status' }, reason)),
      )
      open.closest('tr').after(message)
      message.scrollIntoView({ block: 'nearest' })
    },
    topic,
  )
  const appointment = item.callAt || item.proposalAt
  const detail =
    filter === 'meetings'
      ? bookingLabel(item)
      : appointment
        ? (item.proposalAt ? 'Wunsch für ' : '') + date(appointment) + ' Uhr'
        : item.requested
          ? 'Bis Klasse ' + item.requested
          : ''
  return el(
    'tr',
    {
      class: 'row',
      onclick: (e) => {
        if (!e.target.closest('button')) open.click()
      },
    },
    el('th', { scope: 'row', class: item.reason === 'safety' ? 'urgent' : '' }, open),
    el('td', { class: 'person' }, person || el('span', { class: 'faint' }, '–')),
    el('td', { class: 'type' }, type, detail && el('small', {}, detail)),
    el('td', { class: 'time' }, moment(time)),
  )
}
function table(items) {
  const label = filter === 'meetings' ? 'Termin (Berlin)' : 'Eingang'
  const order = sort === 'asc' ? 'ascending' : sort === 'desc' ? 'descending' : 'none'
  const changeSort = () => {
    sort = sort === 'default' ? 'desc' : sort === 'desc' ? 'asc' : 'default'
    page = 0
    return list()
  }
  return el(
    'table',
    { 'aria-label': reports() ? 'Meldungen' : 'Expertenanträge' },
    el(
      'thead',
      {},
      el(
        'tr',
        {},
        (reports() ? ['Meldegrund', 'Kontext', 'Bezug'] : ['Fach', 'Person', 'Nachweis']).map((x) =>
          el('th', { scope: 'col' }, x),
        ),
        el(
          'th',
          { scope: 'col', 'aria-sort': order },
          button(
            'sort',
            label + ' sortieren',
            changeSort,
            el('span', {}, label),
            icon(sort === 'default' ? 'sort' : sort === 'desc' ? 'desc' : 'asc'),
          ),
        ),
      ),
    ),
    el('tbody', {}, items.map(row)),
  )
}

async function list(background = false) {
  const keys = Object.entries({ ...targets, ...reasons })
    .filter(([, label]) => query && label.toLocaleLowerCase('de').includes(query.toLocaleLowerCase('de')))
    .map(([v]) => v)
  const result = await api('list', { kind, filter, page, background, query, view, sort, matches: keys })
  if (page && !result.items.length) {
    page = Math.max(0, Math.ceil(result[filter] / 25) - 1)
    return list(background)
  }
  const entries = document.querySelector('#entries')
  entries.dataset.count = result[filter] === 1 ? '1 Eintrag' : result[filter] + ' Einträge'
  updated = Date.now()
  document.querySelector('.count').textContent = result[filter]
  document.querySelector('.count').setAttribute('aria-label', entries.dataset.count)
  const category = document.querySelector('#view')
  category.parentNode.classList.toggle('constrained', view !== 'all')

  const signature = JSON.stringify([
    kind,
    filter,
    page,
    view,
    query,
    sort,
    result,
    result.items.map(bookingLabel),
    berlinDay(updated),
  ])
  if (entries.signature === signature) return
  entries.signature = signature
  const focusSort = document.activeElement?.classList.contains('sort')
  const total = result[filter]
  const constrained = query || view !== 'all'
  const empty = constrained
    ? 'Keine Treffer'
    : filter === 'meetings'
      ? 'Keine anstehenden Gespräche'
      : filter === 'closed'
        ? 'Noch keine abgeschlossenen Vorgänge'
        : reports()
          ? 'Keine offenen Meldungen'
          : 'Keine offenen Anträge'

  entries.replaceChildren(
    total
      ? table(result.items)
      : box(
          'empty',
          el('img', {
            src: filter === 'closed' ? './checkliste.svg' : reports() ? './post.svg' : './auszeichnung.svg',
            alt: '',
          }),
          heading(empty),
          constrained
            ? button(
                'plain',
                'Filter zurücksetzen',
                () => {
                  resetTools()
                  return list()
                },
                'Filter zurücksetzen',
              )
            : null,
        ),
  )
  if (focusSort) entries.querySelector('.sort')?.focus({ preventScroll: true })
  if (total > 25) {
    const prev = button(
      'circle',
      'Vorherige Seite',
      () => {
        page--
        return list()
      },
      icon('prev'),
    )
    const next = button(
      'circle',
      'Nächste Seite',
      () => {
        page++
        return list()
      },
      icon('next'),
    )
    prev.disabled = !page
    next.disabled = (page + 1) * 25 >= total
    entries.append(
      box('pages', prev, page * 25 + 1 + '–' + Math.min(total, (page + 1) * 25) + ' von ' + total, next),
    )
  }
}
function panel(title, ...content) {
  sheet.className = 'compact'
  sheet.resumeMeeting = null
  sheet.replaceChildren(
    box(
      'panel-head',
      el('h2', { id: 'case-title' }, title),
      button('circle', 'Schließen', () => sheet.close(), icon('close')),
    ),
    box('panel-body', content),
  )
  reveal()
}
function reveal() {
  notice.replaceChildren()
  clearTimeout(roomTimer)
  if (!sheet.open) sheet.showModal()
  sheet.scrollTop = 0
  const title = sheet.querySelector('#case-title')
  title.tabIndex = -1
  title.focus({ preventScroll: true })
}
function facts(pairs) {
  return el(
    'dl',
    { class: 'facts' },
    pairs.filter(([, v]) => v).map(([k, v]) => box('fact', el('dt', {}, k), el('dd', {}, v))),
  )
}
function register() {
  const method = choose('method', { manual: 'Nachweis liegt dem Team vor', call: 'Videogespräch angefragt' })
  const level = input('level', { type: 'number', min: 1, max: 13, disabled: true })
  const ceiling = field('Gewünschte Höchstklasse', level)
  ceiling.hidden = true
  method.onchange = () => {
    ceiling.hidden = level.disabled = method.value !== 'call'
  }
  panel(
    'Antrag erfassen',

    form(
      async (data) => {
        const result = await api('register', { kind, ...data })
        sheet.close()
        await show('experts')
        await openCase(result.id)
      },
      field(
        'E-Mail des Antragstellers',
        input('email', { type: 'email', autocomplete: 'off', maxlength: 254 }),
      ),
      field('Schulfach', choose('subject', subjects, 'Fach auswählen')),
      field('Nachweisart', method),
      ceiling,
      field(
        'Übergabe ans Team (optional)',
        el('textarea', {
          name: 'note',
          maxlength: 1200,
          rows: 3,
          placeholder: 'Was ist für die Prüfung wichtig?',
        }),
      ),
      p('Die Person erhält eine Eingangsbestätigung. Die Übergabe bleibt im Team.'),
      errorArea(),
      submit('Antrag erfassen'),
    ),
  )
}
function reportInfo(item, contextPage) {
  const context = box('context')
  function populate(data, n) {
    context.replaceChildren(
      heading(data.complete ? 'Gespräch zum Meldezeitpunkt' : 'Gespeicherter Ausschnitt'),
      ...data.messages.map((m) =>
        box(
          'message',
          el(
            'small',
            {},
            [
              m.reported ? 'Gemeldete Person' : 'Meldende Person',
              m.source === 'reopen' ? 'Öffnungsanfrage' : '',
              date(m.ts),
            ]
              .filter(Boolean)
              .join(' · '),
          ),
          p(m.body || 'Kein Text vorhanden', 'copy'),
        ),
      ),
    )
    const pageButton = (target, label) =>
      button(
        'plain',
        label,
        async () => {
          populate(await api('detail', { kind, id: item.id, contextPage: target }), target)
          context.scrollIntoView({ block: 'start' })
        },
        label,
      )
    context.append(
      box(
        'pages',
        n > 0 && pageButton(n - 1, 'Neuere Beiträge'),
        (n + 1) * 25 < data.total && pageButton(n + 1, 'Ältere Beiträge'),
      ),
    )
  }
  if (item.total) populate(item, contextPage)
  return [
    item.content &&
      box(
        'block',
        heading(item.target === 'message' ? 'Gemeldete Nachricht' : 'Gemeldeter Inhalt'),
        p(item.content, 'quote'),
      ),
    item.details && box('block', heading('Begründung'), p(item.details, 'copy')),
    !item.details && !item.content && p('Keine weiteren Angaben.'),
    item.total > 0 && context,
  ]
}

function appointmentInfo(item) {
  const starts = Date.parse(item.callAt)
  const open = starts - 600000 <= Date.now() && starts + sessionLength > Date.now()
  const at = item.callAt || item.proposalAt
  const proposed = !item.callAt && item.proposalAt
  const valid = available(proposed, Date.now())
  const headingText = item.attended
    ? 'Gespräch geführt'
    : proposed
      ? valid
        ? 'Terminwunsch'
        : 'Bitte neuen Termin wählen'
      : item.callAt
        ? open
          ? 'Der Raum ist geöffnet'
          : starts + sessionLength <= Date.now()
            ? 'Termin vorbei'
            : item.booking === 'confirmed'
              ? 'Termin bestätigt'
              : 'Einladung versendet'
        : item.booking === 'cancelled'
          ? 'Abgesagt'
          : item.booking === 'missed'
            ? 'Termin verpasst'
            : 'Videogespräch'
  const controls = box('meeting-actions')
  async function enter() {
    const { meetingId, revision } = await api('host', {
      kind,
      id: item.id,
      status: item.status,
      revision: item.revision,
    })
    item.revision = revision
    if (!/^[a-f0-9-]{36}$/.test(meetingId)) throw Error('unavailable')
    const join = el(
      'a',
      {
        href: 'https://my.jobbridge.app/app-home/meeting/' + meetingId,
        target: '_blank',
        rel: 'noopener noreferrer',
      },
      'Im Browser teilnehmen',
      icon('external'),
    )
    controls.replaceChildren(
      join,
      p('Der Zugang gilt fünf Minuten. Melde dich mit demselben JobBridge-Konto an.'),
      refreshButton(),
    )
    join.focus()
    join.click()
  }
  const refreshButton = () =>
    button('plain', 'Status aktualisieren', () => openCase(item.id), icon('refresh'), 'Status aktualisieren')
  if (open && !item.hostBusy)
    controls.append(button('primary', 'Gespräch öffnen', enter, icon('video'), 'Gespräch öffnen'))
  if (item.callAt && !item.attended && starts - 600000 <= Date.now()) controls.append(refreshButton())
  const info = item.attended
    ? 'Beide haben teilgenommen. Jetzt kannst du das Fach beurteilen.'
    : proposed
      ? valid
        ? 'Der Termin ist noch nicht gebucht.'
        : 'Der Wunsch liegt außerhalb der verfügbaren Zeiten.'
      : !item.callAt
        ? 'Plane 30 Minuten im JobBridge-Videoraum ein.'
        : open
          ? 'Nach gemeinsamer Teilnahme kannst du das Fach freigeben.'
          : starts > Date.now()
            ? 'Der Raum öffnet zehn Minuten vor Beginn.'
            : 'Keine gemeinsame Teilnahme erfasst. Plane einen neuen Termin oder vermerke den Ausfall.'
  return box(
    'meeting-plan',
    heading(headingText),
    at &&
      el(
        'strong',
        {},
        fullSlot.format(new Date(at)),
        el('br'),
        shortTime.format(new Date(at)) +
          ' – ' +
          shortTime.format(new Date(Date.parse(at) + sessionLength)) +
          ' Uhr',
      ),

    item.hostBusy && open
      ? p('Ein Teammitglied führt dieses Gespräch.')
      : !valid && !item.attended && p(info),
    controls,
  )
}
function expertInfo(item) {
  const active = ['open', 'reviewing', 'needs_info'].includes(item.status)
  return [
    item.method === 'call' && active && item.status !== 'needs_info' && appointmentInfo(item),
    item.handover && box('note', heading('Übergabe ans Team'), p(item.handover, 'copy')),
    item.lastReply && box('note', heading('Antwort auf die Rückfrage'), p(item.lastReply, 'copy')),
    item.method === 'manual' && !item.handover && active && p('Der Nachweis liegt dem Team vor.'),

    item.image &&
      box(
        'proof',

        el(
          'button',
          {
            class: 'photo',
            type: 'button',
            'aria-label': 'Zeugnis vergrößern',
            'aria-pressed': 'false',
            onclick: (e) => {
              const target = e.currentTarget
              const large = target.getAttribute('aria-pressed') === 'false'
              target.setAttribute('aria-pressed', String(large))
              target.setAttribute('aria-label', large ? 'Zeugnis verkleinern' : 'Zeugnis vergrößern')
              target.closest('.case-content').classList.toggle('zoom', large)
            },
          },
          el('img', { alt: 'Eingereichter Zeugnisausschnitt', src: 'data:image/jpeg;base64,' + item.image }),
        ),
      ),
    item.method === 'certificate' &&
      ['open', 'reviewing'].includes(item.status) &&
      !item.image &&
      p('Kein aktueller Nachweis. Bitte ein neues Zeugnis anfordern.', 'warning'),
    item.feedback &&
      !item.lastReply &&
      item.status !== 'withdrawn' &&
      box(
        'note',
        el(
          'strong',
          {},
          item.status === 'needs_info'
            ? 'Offene Frage'
            : item.status === 'approved'
              ? 'Nachricht zur Freigabe'
              : 'Nachricht an die Person',
        ),
        p(item.feedback, 'copy'),
      ),
    item.until
      ? p(
          'Bis Klasse ' +
            item.level +
            ' · Nachweis vom ' +
            day(item.issued) +
            ' · Gültig bis ' +
            day(item.until),
          'copy',
        )
      : !item.eligible && active && p('Das Konto erfüllt die Voraussetzungen nicht mehr.', 'warning'),
    item.mail === 'failed' &&
      box(
        'note',
        p('E-Mail konnte nicht versendet werden. Bitte Kontakt prüfen.', 'warning'),
        button(
          'plain',
          'E-Mail erneut senden',
          async () => {
            await api('retry_mail', { kind, id: item.id, revision: item.revision, status: item.status })
            await openCase(item.id)
          },
          'E-Mail erneut senden',
        ),
      ),
  ]
}
function activity(item) {
  const eventsList = el('ol', { class: 'timeline' })
  const log = box('log', eventsList, errorArea())
  const event = (what, when, actor, rest = []) =>
    eventsList.append(
      el(
        'li',
        {},
        box('timeline-title', el('strong', {}, what), el('time', { datetime: when }, date(when))),
        actor,
        ...rest,
      ),
    )
  function append(page) {
    for (const h of page.history) {
      const who = el(
        'span',
        { class: 'actor', title: h.staff_id ? 'Teamkonto ' + h.staff_id : null },
        h.actor,
      )
      event(events[h.event] || 'Bearbeitung aktualisiert', h.happened_at, who, [
        h.appointment_at && p(date(h.appointment_at) + ' Uhr (Berlin)'),
        h.valid_until && p('Bis Klasse ' + h.highest_class + ' · Gültig bis ' + day(h.valid_until)),
        h.response &&
          box(
            'response',
            el('small', {}, h.event === 'reply' ? 'Antwort' : 'Nachricht an die Person'),
            p(h.response, 'copy'),
          ),
        h.note && box('response', el('small', {}, 'Interne Notiz'), p(h.note, 'copy')),
      ])
    }
    if (page.before) {
      const older = button(
        'plain',
        'Ältere Einträge',
        async () => {
          const next = await api('history', { kind, id: item.id, before: page.before })
          older.remove()
          append(next)
        },
        'Ältere Einträge',
      )
      log.append(older)
    } else if (!page.history.some((h) => ['register', 'submit'].includes(h.event))) {
      event(reports() ? 'Meldung eingegangen' : 'Antrag eingegangen', item.created_at)
    }
  }
  append(item)
  return log
}
async function openCase(id) {
  const item = await api('inspect', { kind, id })
  const subject = reports() ? item.target : item.method
  const headingText = reports()
    ? reasons[item.reason] || 'Meldung'
    : subjects[item.reason] + (item.requested ? ' bis Klasse ' + item.requested : '')
  const person = item.label || (reports() ? targets[item.target] : '')
  const context = box('case-context', reports() ? reportInfo(item, 0) : expertInfo(item))
  const task = actions(item)
  const content = box('case-content', context, task && box('case-task', task))
  const log = activity(item)
  log.hidden = true
  const reference = reports()
    ? [
        ['Bezug', targets[item.target]],
        ['Vorgang', item.id],
        ['Ziel', item.targetId],
        ['Bewerbung', item.application],
        ['Gemeldetes Konto', item.reportedUser],
        ['Gesichert am', date(item.captured)],
      ]
    : [
        ['E-Mail', item.email],
        ['Nachweis', targets[subject]],
        [
          'Letzte E-Mail',
          item.mail && { sent: 'Versendet', pending: 'In Bearbeitung', failed: 'Fehlgeschlagen' }[item.mail],
        ],
      ]
  log.prepend(facts([['Eingang', date(item.created_at) + ' Uhr'], ...reference]))
  const history = button(
    'history',
    'Verlauf',
    () => {
      const showLog = log.hidden
      log.hidden = !showLog
      content.hidden = showLog
      const text = showLog ? 'Übersicht' : 'Verlauf'
      history.replaceChildren(text)
      history.setAttribute('aria-label', text)
      history.title = text
      sheet.scrollTop = 0
    },
    'Verlauf',
  )
  sheet.className = 'case ' + (subject === 'call' ? 'video' : subject)
  sheet.replaceChildren(
    box(
      'case-top',
      box('identity', el('h2', { id: 'case-title' }, headingText), person && p(person)),
      history,
      button('circle', 'Schließen', () => sheet.close(), icon('close')),
    ),
    content,
    log,
  )
  reveal()
  sheet.resumeMeeting =
    item.callAt && !item.attended
      ? async () => {
          if (content.hidden || content.querySelector('.review-work form')) return
          const update = await api('detail', { kind, id })
          if (!sheet.open || !context.isConnected) return
          if (update.attended || update.revision !== item.revision) await openCase(id)
          else context.querySelector('.meeting-plan')?.replaceWith(appointmentInfo(update))
        }
      : null

  // Keep the room entrance current while leaving the operator's draft intact.
  if (item.callAt && !item.attended) {
    const time = Date.parse(item.callAt),
      phase = () => (Date.now() < time - 600000 ? 0 : Date.now() < time + sessionLength ? 1 : 2)
    let current = phase()
    const sync = () => {
      if (!sheet.open || !context.isConnected || sheet.hidden) return
      if (phase() !== current) {
        current = phase()
        context.querySelector('.meeting-plan')?.replaceWith(appointmentInfo(item))
      }
      if (current !== 2) roomTimer = setTimeout(sync, 5000)
    }
    sync()
  }
}
function schedulePicker(item) {
  const { min, max } = dateRange(Date.now())
  const base = item.callAt || item.proposalAt
  const initial = base && available(base, Date.now()) ? berlinDay(Date.parse(base)) : min
  const dayField = input('date', { type: 'date', min, max, value: initial })
  const times = choose('callAt', {}, 'Uhrzeit')
  const updateTimes = () => {
    times.replaceChildren(el('option', { value: '' }, 'Uhrzeit'))
    for (const slot of timesOn(dayField.value, Date.now())) {
      if (slot.start !== Date.parse(base))
        times.append(el('option', { value: slot.value }, slot.label + ' Uhr'))
    }
    times.disabled = !dayField.value
  }
  dayField.onchange = updateTimes
  updateTimes()
  return box(
    'picker',
    box('review-fields', field('Datum', dayField), field('Beginn', times)),
    p('30 Minuten, ab 15 Uhr Berliner Zeit'),
  )
}
function actions(item) {
  const change = async (action, values = {}) => {
    const data = { kind, id: item.id, revision: item.revision, status: item.status, ...values }
    await api(action, data)
    const proceed = ['resume', 'reopen', 'schedule', 'cancel_meeting', 'missed'].includes(action)
    if (!proceed) sheet.close()
    await list()
    if (proceed) await openCase(item.id)
    else toast(events[action])
  }
  const note = (required = false) =>
    field(
      required ? 'Interne Begründung' : 'Interne Notiz (optional)',
      el('textarea', { name: 'note', rows: 2, required, minlength: required ? 5 : 1, maxlength: 1200 }),
    )
  if (item.status === 'needs_info')
    return box(
      'waiting',
      p('Die Antwort steht noch aus. Wenn du die Prüfung fortsetzt, kannst du direkt entscheiden.'),
      button('secondary', 'Prüfung fortsetzen', () => change('resume'), 'Prüfung fortsetzen'),
      errorArea(),
    )
  if (!['open', 'reviewing'].includes(item.status)) {
    const reopen = isAdmin() && item.status !== 'withdrawn'
    return box(
      'review-step',
      heading(states[item.status]),
      reopen && item.status === 'approved' && p('Beim erneuten Öffnen pausiert die Freigabe.'),
      reopen &&
        form((values) => change('reopen', values), note(reports()), errorArea(), submit('Erneut öffnen')),
    )
  }
  if (!reports()) return expertActions(item, change, note)
  return form(
    ({ decision, note }) => change(decision, { note }),
    field(
      'Ergebnis',
      choose('decision', { resolved: 'Geklärt', dismissed: 'Unbegründet' }, 'Ergebnis auswählen'),
    ),
    note(true),
    errorArea(),
    submit('Meldung abschließen'),
  )
}
function expertActions(item, change, internal) {
  const video = item.method === 'call'
  const planning = video && !item.attended
  const proposed = !!item.proposalAt && available(item.proposalAt, Date.now())
  const booked = planning && !!item.callAt
  const missed = booked && Date.parse(item.callAt) + sessionLength <= Date.now()
  const canApprove = item.eligible && !planning && (item.method !== 'certificate' || !!item.image)
  const choices = el('div', {
    class: planning ? 'booking-actions' : 'action-list',
    role: 'group',
    'aria-label': planning ? 'Termin bearbeiten' : 'Entscheidung',
  })
  const workspace = box('review-work')

  const fields = {
    approved: ['Freigeben', 'Freigabe erteilen', 'Nachricht per E-Mail (optional)', ''],
    needs_info: [
      'Rückfrage',
      'Frage senden',
      'Frage an die Person',
      'Welche Angabe oder welcher Nachweis fehlt?',
    ],
    rejected: [
      'Ablehnen',
      'Ablehnung senden',
      'Ablehnungsgrund für die Person',
      'Was fehlt und wie kann es beim nächsten Mal klappen?',
    ],
    accept: ['Annehmen', 'Termin annehmen', 'Hinweis zum Termin (optional)', ''],
    schedule: [
      booked ? 'Verschieben' : proposed ? 'Andere Zeit' : 'Termin wählen',
      proposed || booked ? 'Neue Zeit vorschlagen' : 'Einladung senden',
      'Hinweis zum Termin (optional)',
      '',
    ],
    now: [
      'Sofort starten',
      'Jetzt einladen',
      'Hinweis zum Gespräch (optional)',
      'Was soll die Person bereithalten?',
    ],
    cancel_meeting: [
      'Absagen',
      'Termin absagen',
      'Nachricht zur Absage (optional)',
      'Wann ist ein neuer Termin möglich?',
    ],
    missed: ['Verpasst', 'Als verpasst markieren', 'Nachricht zum Termin (optional)', 'Wie geht es weiter?'],
  }
  const main = planning
    ? booked
      ? ['schedule', missed ? 'missed' : 'cancel_meeting', 'needs_info']
      : proposed
        ? ['accept', 'schedule', 'now', 'needs_info']
        : ['schedule', 'now', 'needs_info']
    : [...(canApprove ? ['approved'] : []), 'needs_info', 'rejected']
  const extra = planning ? ['rejected'] : video ? ['schedule'] : []
  const drafts = new Map()

  const formFor = (action) => {
    const [, send, publicLabel, placeholder] = fields[action]
    const feedback = field(
      publicLabel,
      el('textarea', {
        name: 'feedback',
        maxlength: 400,
        rows: 2,
        placeholder,
        required: ['needs_info', 'rejected'].includes(action),
      }),
    )
    const school = input('schoolYear', { type: 'number', min: 2, max: 13 })
    const grade = choose('grade', { 1: '1', 2: '2' }, 'Note wählen')
    const scope = p('Die Freigabe gilt bis zur vorherigen Klassenstufe.')
    school.oninput = () => {
      scope.textContent =
        school.value && school.validity.valid
          ? 'Freigabe bis Klasse ' + (Number(school.value) - 1)
          : 'Die Freigabe gilt bis zur vorherigen Klassenstufe.'
    }
    const approved = action === 'approved'
    const appointment = ['accept', 'schedule', 'now'].includes(action)
    const evidence = approved && [
      video
        ? field(
            'Freigabe bis Klasse (max. ' + item.requested + ')',
            input('level', { type: 'number', min: 1, max: item.requested }),
          )
        : [
            box('review-fields', field('Zeugnisklasse', school), field('Fachnote', grade)),
            field('Ausstellungsdatum', input('proofDate', { type: 'date', max: berlinDay(Date.now()) })),
            scope,
          ],
      el(
        'label',
        { class: 'checkbox' },
        input('checked', { type: 'checkbox' }),
        video
          ? 'Identität und Fachwissen wurden im Gespräch geprüft.'
          : 'Ich habe Identität, Fach, Note und Datum geprüft.',
      ),
    ]

    const content = form(
      ({ date, ...values }) => {
        const payload = { ...values, checked: values.checked === 'on' }
        if (action === 'accept') Object.assign(payload, { callAt: item.proposalAt, acceptProposal: true })
        if (action === 'now') payload.startNow = true
        return change(appointment ? 'schedule' : action, payload)
      },
      action === 'schedule' && schedulePicker(item),
      evidence,
      (booked || (item.attended && action === 'schedule')) &&
        action !== 'missed' &&
        p(
          item.attended
            ? 'Für die Freigabe zählt dann nur das neue Gespräch.'
            : action === 'schedule'
              ? 'Beim Versand entfällt der bisherige Termin.'
              : 'Der bisherige Termin entfällt.',
          'warning',
        ),
      ['cancel_meeting', 'missed'].includes(action) &&
        p('Der Antrag bleibt offen. Ihr könnt einen neuen Termin wählen.'),
      feedback,
      internal(action === 'rejected'),
      errorArea(),
      submit(send),
      booked &&
        !missed &&
        button(
          'plain',
          'Abbrechen',
          () => {
            workspace.replaceChildren(errorArea())
            for (const entry of choices.children) entry.hidden = false
            choices.querySelector('[data-action="' + action + '"]')?.focus()
          },
          'Abbrechen',
        ),
    )
    if (action === 'rejected' || action === 'cancel_meeting') content.className = 'destructive'
    return content
  }
  // The main action is ready on open. Alternatives replace just the form and
  // retain their own drafts, so a private note can never turn into public feedback.
  function select(action, focus = false) {
    for (const entry of choices.children) {
      const current = entry.dataset.action === action
      if (planning) entry.hidden = current
      else entry.setAttribute('aria-pressed', String(current))
    }
    if (!drafts.has(action)) drafts.set(action, formFor(action))
    const current = drafts.get(action)
    workspace.replaceChildren(current)
    if (focus && planning) {
      const first = current.querySelector('input,textarea,select')
      first.focus({ preventScroll: true })
      workspace.scrollIntoView({ block: 'nearest' })
    }
  }
  for (const action of [...main, ...extra]) {
    const label = planning
      ? {
          schedule: booked ? 'Verschieben' : proposed ? 'Andere Zeit' : 'Termin wählen',
          accept: 'Annehmen',
          now: 'Sofort starten',
          cancel_meeting: 'Absagen',
          needs_info: 'Rückfrage stellen',
          rejected: 'Antrag ablehnen',
        }[action] || fields[action][0]
      : fields[action][0]
    const entry = el(
      'button',
      { type: 'button', 'data-action': action, onclick: () => select(action, true) },
      label,
    )
    choices.append(entry)
  }
  if (booked && !missed) workspace.append(errorArea())
  else select(main[0])
  return box('review-step', ...(planning ? [workspace, choices] : [choices, workspace]))
}

function refresh(returned = false) {
  if (!user || document.hidden || busy || (!returned && Date.now() - updated < 8000)) return
  if (!sheet.open) return run(() => list(true))
  run(async () => {
    const state = await api('state')
    if (state.step !== 'ready' || state.user.role !== user.role) login('expired')
    else if (returned && sheet.open && sheet.resumeMeeting) await sheet.resumeMeeting()
    updated = Date.now()
  })
}
sheet.addEventListener('close', () => {
  if (!sheet.open) {
    clearTimeout(roomTimer)
    sheet.resumeMeeting = null
    sheet.replaceChildren()
    if (user) document.querySelector('.open-row[data-last]')?.focus({ preventScroll: true })
  }
})
sheet.addEventListener('cancel', (e) => {
  if (busy) e.preventDefault()
})
document.addEventListener('visibilitychange', () => refresh(true))
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload()
})
setInterval(refresh, 10000)
run(async () => route(await api('state')))
