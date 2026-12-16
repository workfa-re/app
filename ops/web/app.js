import { available, berlinDay, dateRange, sessionLength, shiftDay, timesOn } from './slots.mjs'
const root = document.querySelector('#app')
const sheet = document.querySelector('dialog')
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
  calendar: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM8 3v4m8-4v4M3 10h18m-14 4h2m4 0h3m-9 3h2',
  history: 'M3 4v6h6M3 10a9 9 0 1 1 2 8M12 7v5l3 2',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
  video: 'M5 5h9q2 0 2 2v10q0 2-2 2H5q-2 0-2-2V7q0-2 2-2Zm11 5 6-4v12l-6-4',
  file: 'M14 2H6Q4 2 4 4v16q0 2 2 2h12q2 0 2-2V8Zm0 0v6h6M8 12h8m-8 4h6',
  eye: 'M2 12Q12-4 22 12 12 28 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  filter: 'M3 7h3m4 0h11m-18 10h11m4 0h3M10 7a2 2 0 1 0-4 0 2 2 0 0 0 4 0Zm8 10a2 2 0 1 0-4 0 2 2 0 0 0 4 0Z',
  down: 'm6 9 6 6 6-6',
  desc: 'M12 4v16m-6-6 6 6 6-6',
  asc: 'M12 20V4m-6 6 6-6 6 6',
  sort: 'm8 9 4-4 4 4m-8 6 4 4 4-4',
  external: 'M6 18 18 6M8 6h10v10',
  users:
    'M16 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm4-4q6 4 0 8m1 3q5 1 4 7',
  work: 'M4 7h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V9q0-2 2-2ZM8 7V4q0-1 1-1h6q1 0 1 1v3m-14 5q10 3 20 0m-10 1v2',
  pay: 'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM2 10h20M6 15h3',
  help: 'M4 13v-2a8 8 0 1 1 16 0v5q0 5-7 5M7 12H5a2 2 0 0 0-2 2v2a2 2 0 0 0 2 2h2Zm10 0h2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2h-2Z',

  arrow: 'M4 12h16m-7-7 7 7-7 7',
  close: 'M6 6l12 12M6 18 18 6',
  logout: 'M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5',
  refresh: 'M20 5v6h-6M4 19v-6h6M5 8a8 8 0 0 1 14.5 0L20 11M4 13l.5 3A8 8 0 0 0 19 16',
  reports: 'M5 21V4c4-3 10 3 15 0v10c-5 3-10-3-15 0',
  experts: 'M2 9l10-5 10 5-10 5L2 9Zm4 2v6q6 4 12 0v-6m4-2v7',
  next: 'm9 6 6 6-6 6',
  prev: 'm15 6-6 6 6 6',
  plus: 'M4 12h16m-8-8v16',
  shield: 'M12 2c3 2 6 3 8 3v6q0 7-8 11-8-4-8-11V5c2 0 5-1 8-3Zm-3 10 2 2 4-4',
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
const badge = (item) =>
  el(
    'span',
    { class: 'status ' + item.status + (item.booking === 'confirmed' ? ' confirmed' : '') },
    bookingLabel(item) || states[item.status] || item.status,
  )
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
  const error = (sheet.open ? sheet : root).querySelector('.error')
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
      const area = (sheet.open ? sheet : root).querySelector('.error')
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
        all: 'Alle Meldungen',
        unassigned: 'Nicht zugewiesen',
        safety: 'Sicherheit',
        user: 'Person',
        message: 'Nachricht',
        conversation: 'Gespräch',
        job: 'Job',
        reopen_request: 'Öffnungsanfrage',
        receipt: 'Von dir gemeldet',
      }
    : {
        all: 'Alle Anträge',
        unassigned: 'Nicht zugewiesen',
        proposed: 'Mit Terminwunsch',
        call: 'Videogespräch',
        certificate: 'Zeugnis',
        manual: 'Manuell erfasst',
        receipt: 'Dein Antrag',
      }
const initials = (name) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s.slice(0, 1))
    .join('')
    .toLocaleUpperCase('de')
function navigation() {
  const tab = (v, name) =>
    el(
      'button',
      {
        type: 'button',
        'aria-current': kind === v ? 'page' : null,
        onclick: () => kind !== v && run(() => show(v)),
      },
      icon(v),
      name,
    )
  const future = [
    ['help', 'Support'],
    ['users', 'Konten'],
    ['work', 'Jobangebote'],
    ['pay', 'JobBridge Pay'],
  ]
  return el(
    'aside',
    { class: 'sidebar' },
    brand(),
    el(
      'nav',
      { 'aria-label': 'Teambereich' },
      tab('reports', 'Meldungen'),
      isAdmin() && tab('experts', 'Expertenanträge'),
    ),
    isAdmin() &&
      box(
        'future',
        el('h2', {}, 'In Planung'),
        future.map(([id, text]) => box('later', icon(id), text)),
      ),
    box(
      'account',
      box('avatar', initials(user.name)),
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
async function show(next) {
  resetTools()
  kind = next
  filter = 'active'
  const title = reports() ? 'Meldungen' : 'Expertenanträge'
  document.title = title + ' · JobBridge Team'
  const search = input('find', {
    type: 'search',
    id: 'find',
    autocomplete: 'off',
    required: false,
    maxlength: 100,
    'aria-label': reports() ? 'Meldungen durchsuchen' : 'Expertenanträge durchsuchen',
    placeholder: reports() ? 'Job oder Meldegrund' : 'Name oder Schulfach',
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
          !reports() &&
            button(
              'primary add',
              'Antrag erfassen',
              register,
              icon('plus'),
              el('span', {}, 'Antrag erfassen'),
            ),
        ),
        box('filters'),
        box(
          'tools',
          box('search', icon('search'), search),
          box('select', icon('filter'), category, icon('down')),
          box('reload', el('time', { class: 'updated' }), reload),
        ),
        errorArea(),
        el('section', { id: 'entries', 'aria-label': title }, p('Eingang wird geladen …', 'loading')),
      ),
    ),
  )
  await list()
}
const filters = { active: 'Offen', mine: 'Mir zugeteilt', closed: 'Archiv' }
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
  const reason = reasons[item.reason] || targets[item.target] || 'Meldung'
  const label = item.receipt ? (reports() ? 'Von dir gemeldet' : 'Dein Antrag') : item.label
  const type = targets[item.target] || 'Weitere'
  const marker = reports()
    ? item.reason === 'safety'
      ? 'shield'
      : 'reports'
    : item.target === 'call'
      ? 'video'
      : 'file'
  const action = () => {
    document.querySelector('.open-row[data-last]')?.removeAttribute('data-last')
    open.dataset.last = ''
    return item.receipt ? receipt(item) : openCase(item.id)
  }
  const target = filter === 'meetings' ? item.callAt || item.proposalAt : item.created_at
  const name = [reason, label, type, bookingLabel(item) || states[item.status], date(target)]
    .filter(Boolean)
    .join(' · ')
  const open = button(
    'open-row',
    name,
    action,
    box('symbol ' + marker, icon(marker)),
    box('subject', el('strong', {}, reason), label && el('small', {}, label)),
  )
  const extra = !reports() && filter !== 'meetings' && (item.callAt || item.proposalAt)
  return el(
    'tr',
    {
      class: 'row',
      onclick: (e) => {
        if (!e.target.closest('button')) open.click()
      },
    },
    el('th', { scope: 'row' }, open),
    el('td', { class: 'type' }, type, item.requested && el('small', {}, 'bis Klasse ' + item.requested)),
    el('td', { class: 'state' }, badge(item), extra && el('small', {}, date(extra) + ' Uhr')),
    el(
      'td',
      { class: 'owner' },
      item.receipt
        ? el('span', { class: 'faint' }, icon('eye'), 'Nur Ansicht')
        : item.mine
          ? 'Du'
          : item.owner || el('span', { class: 'faint' }, 'Nicht zugeteilt'),
    ),
    el('td', { class: 'time' }, moment(target)),
    el('td', { class: 'go', 'aria-hidden': 'true' }, icon('next')),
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
        ...[
          reports() ? 'Meldegrund' : 'Fach & Person',
          reports() ? 'Bezug' : 'Nachweis',
          'Status',
          'Zuständig',
        ].map((x) => el('th', { scope: 'col' }, x)),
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
        el('th', { scope: 'col', 'aria-label': 'Öffnen' }),
      ),
    ),
    el('tbody', {}, items.map(row)),
  )
}
function receipt(item) {
  const own = reports()
  const done = own ? item.status === 'completed' : !['open', 'reviewing', 'needs_info'].includes(item.status)
  const expl = own
    ? done
      ? 'Das Team hat deine Meldung bearbeitet. Die Entscheidung bleibt intern.'
      : 'Ein anderes Teammitglied prüft deine Meldung. Du musst nichts weiter tun.'
    : item.status === 'needs_info'
      ? 'Im Expertenbereich wartet eine Frage auf dich. Dort kannst du direkt antworten.'
      : done
        ? 'Den Stand und die Rückmeldung findest du in deinem Profil.'
        : 'Ein anderes Teammitglied prüft deinen Antrag. Deinen Termin und Nachweis verwaltest du im Profil.'
  panel(
    own ? 'Deine Meldung' : 'Dein Antrag',
    box(
      'receipt',
      box('receipt-head', el('h3', {}, reasons[item.reason] || 'Meldung'), badge(item)),
      facts([
        [own ? 'Bezug' : 'Nachweis', targets[item.target]],
        ['Eingang', date(item.created_at) + ' Uhr'],
      ]),
      p(expl),
    ),
    !own &&
      el(
        'a',
        {
          class: 'link-out',
          href: 'https://my.jobbridge.app/?authMode=signin&redirectTo=%2Fapp-home%2Fprofile%2Fexperts',
          rel: 'noopener noreferrer',
          target: '_blank',
        },
        'Zum Expertenbereich',
        icon('external'),
      ),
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
  const time = new Date(updated).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
  document.querySelector('.updated').textContent = 'Stand ' + time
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
  const focusKey = document.activeElement?.dataset.scope
  const focusSort = document.activeElement?.classList.contains('sort')
  const tabs = reports()
    ? filters
    : { active: filters.active, mine: 'Meine', meetings: 'Termine', closed: filters.closed }
  document.querySelector('.filters').replaceChildren(
    ...Object.entries(tabs).map(([id, text]) =>
      el(
        'button',
        {
          type: 'button',
          'data-scope': id,
          'aria-pressed': String(filter === id),
          onclick: () =>
            run(async () => {
              filter = id
              page = 0
              sort = 'default'
              await list()
            }),
        },
        text,
        el('span', {}, result[id]),
      ),
    ),
  )
  if (focusKey) document.querySelector('[data-scope="' + focusKey + '"]')?.focus({ preventScroll: true })
  const total = result[filter]
  const constrained = query || view !== 'all'
  const empty = constrained
    ? 'Keine Treffer'
    : filter === 'meetings'
      ? 'Keine anstehenden Gespräche'
      : filter === 'mine'
        ? 'Dir ist gerade nichts zugewiesen'
        : filter === 'closed'
          ? 'Noch keine abgeschlossenen Vorgänge'
          : reports()
            ? 'Keine offenen Meldungen'
            : 'Keine offenen Anträge'
  const description =
    filter === 'mine'
      ? 'Beginne eine Prüfung im offenen Eingang.'
      : filter === 'closed'
        ? 'Hier findest du abgeschlossene Fälle.'
        : filter === 'meetings'
          ? 'Hier erscheinen Terminwünsche und vereinbarte Gespräche.'
          : reports()
            ? 'Neue Meldungen erscheinen automatisch.'
            : 'Neue Anträge erscheinen automatisch.'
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
            : p(description),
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
    p(
      'Erfasse einen eingegangenen Antrag pro Schulfach. Die E-Mail muss zu einem bestätigten JobBridge-Konto gehören.',
    ),
    form(
      async (data) => {
        const result = await api('register', { kind, ...data })
        filter = 'active'
        resetTools()
        sheet.close()
        await list()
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
          placeholder: 'Was muss die nächste Person für die Prüfung wissen?',
        }),
      ),
      p('Die Person erhält eine Eingangsbestätigung. Die Übergabe bleibt im Team.'),
      errorArea(),
      submit('Antrag erfassen'),
    ),
  )
}
function reportInfo(item, contextPage) {
  const context = el('details', { class: 'context' })
  function populate(data, n) {
    context.replaceChildren(
      el(
        'summary',
        {},
        data.complete ? 'Gespräch zum Meldezeitpunkt' : 'Gespeicherter Ausschnitt',
        el('small', {}, data.total),
        icon('down'),
      ),
      p('Neueste Beiträge zuerst'),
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
    box('block', heading('Beschreibung'), p(item.details || 'Keine weiteren Angaben.', 'copy')),
    item.content && box('block', heading('Gemeldeter Inhalt'), p(item.content, 'quote')),
    item.total > 0 && context,
    el(
      'details',
      {},
      el('summary', {}, 'Referenzen', icon('down')),
      p('Vorgang · ' + item.id),
      p('Ziel · ' + item.targetId),
      item.application && p('Bewerbung · ' + item.application),
      item.reportedUser && p('Gemeldetes Konto · ' + item.reportedUser),
      item.captured && p('Gesichert am ' + date(item.captured)),
    ),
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
        ? 'Vorgeschlagener Termin'
        : 'Bitte neuen Termin wählen'
      : item.callAt
        ? open
          ? 'Der Raum ist geöffnet'
          : item.booking === 'confirmed'
            ? 'Termin bestätigt'
            : 'Einladung versendet'
        : 'Noch kein Termin'
  const controls = box('meeting-actions')
  async function enter() {
    const { meetingId } = await api('host', {
      kind,
      id: item.id,
      status: item.status,
      revision: item.revision,
    })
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
  if (item.mine && open)
    controls.append(button('primary', 'Gespräch öffnen', enter, icon('video'), 'Gespräch öffnen'))
  if (item.mine && item.callAt && !item.attended) controls.append(refreshButton())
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
    box('caption', icon('calendar'), headingText),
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
    at && el('small', {}, 'Berliner Zeit · 30 Minuten'),
    (item.mine || !at || (proposed && !valid)) && p(info),
    controls,
  )
}
function expertInfo(item) {
  const handover = item.history.find((h) => h.event === 'register' && h.note)
  const last = item.history.find((h) => !['claim', 'release', 'takeover', 'retry_mail'].includes(h.event))
  const active = ['open', 'reviewing', 'needs_info'].includes(item.status)
  return [
    item.method === 'call' && active && appointmentInfo(item),
    handover && box('note', el('strong', {}, 'Übergabe ans Team'), p(handover.note, 'copy')),
    last?.event === 'reply' &&
      box('note', el('strong', {}, 'Antwort auf die Rückfrage'), p(last.response, 'copy')),
    item.method === 'certificate' &&
      !item.taken &&
      item.status === 'open' &&
      p('Das Zeugnis wird sichtbar, sobald du die Prüfung beginnst.'),
    item.image &&
      box(
        'proof',
        box('caption', icon('file'), 'Zeugnis', el('small', {}, 'Zum Vergrößern anklicken')),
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
      item.mine &&
      item.status === 'reviewing' &&
      !item.image &&
      p('Kein aktueller Nachweis. Bitte ein neues Zeugnis anfordern.', 'warning'),
    item.feedback &&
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
  const history = el('ol', { class: 'timeline' })
  const event = (what, when, actor, ...rest) =>
    history.append(
      el(
        'li',
        {},
        box('timeline-title', el('strong', {}, what), el('time', { datetime: when }, date(when))),
        actor && el('small', {}, actor),
        ...rest,
      ),
    )
  for (const h of item.history) {
    event(
      events[h.event] || 'Bearbeitung aktualisiert',
      h.happened_at,
      h.actor || 'JobBridge-Team',
      h.valid_until && p('Bis Klasse ' + h.highest_class + ' · Gültig bis ' + day(h.valid_until)),
      h.response &&
        box(
          'response',
          el('small', {}, h.event === 'reply' ? 'Antwort' : 'Nachricht an die Person'),
          p(h.response, 'copy'),
        ),
      h.note &&
        box(
          'response',
          el('small', {}, h.event === 'schedule' ? 'Termin' : 'Interne Notiz'),
          p(h.note, 'copy'),
        ),
    )
  }
  if (!item.history.some((h) => h.event === 'register') && item.history.length < 50)
    event(reports() ? 'Meldung eingegangen' : 'Antrag eingegangen', item.created_at)
  return history
}
function caseHead(item) {
  const video = item.method === 'call'
  const topic = reports() ? reasons[item.reason] || 'Meldung' : subjects[item.reason]
  const subtitle = reports()
    ? [targets[item.target], item.label]
    : [item.label, targets[item.method], video && 'bis Klasse ' + item.requested]
  return box(
    'case-heading',
    box('caption', icon(reports() ? 'reports' : 'experts'), reports() ? 'Meldung' : 'Expertenantrag'),
    box('topic', el('h2', { id: 'case-title' }, topic), badge(item)),
    p(subtitle.filter(Boolean).join(' · '), 'subtitle'),
  )
}
async function openCase(id) {
  const item = await api('detail', { kind, id })
  const owner = item.mine && item.status === 'reviewing'
  const subject = reports() ? item.target : item.method
  const meta = box(
    'case-meta',
    facts([
      ['Eingang', date(item.created_at) + ' Uhr'],
      ['Zuständig', item.mine ? 'Du' : item.owner || 'Nicht zugewiesen'],
      ['E-Mail', item.email],
      [
        'Versand',
        item.mail && { sent: 'Versendet', pending: 'In Bearbeitung', failed: 'Fehlgeschlagen' }[item.mail],
      ],
    ]),
  )
  const context = box(
    'case-context',
    !owner && reports() && meta,
    reports() ? reportInfo(item, 0) : expertInfo(item),
    subject === 'call'
      ? el(
          'details',
          { class: 'contact', open: !owner },
          el('summary', {}, 'Antragsdetails', icon('down')),
          meta,
        )
      : (owner || !reports()) && meta,
  )
  const content = box('case-content', context, box('case-task', actions(item)))
  const log = activity(item)
  log.hidden = true
  const tabs = box('case-tabs')
  const toggle = (past) => {
    log.hidden = !past
    content.hidden = past
    tabs.children[0].setAttribute('aria-pressed', String(!past))
    tabs.children[1].setAttribute('aria-pressed', String(past))
    sheet.scrollTop = 0
  }
  for (const [label, past] of [
    ['Übersicht', false],
    ['Verlauf', true],
  ]) {
    tabs.append(
      el(
        'button',
        { type: 'button', onclick: () => toggle(past), 'aria-pressed': String(!past) },
        past && icon('history'),
        label,
      ),
    )
  }
  sheet.className = 'case' + (owner ? ' split assigned' : '') + (subject === 'call' ? ' video' : '')
  sheet.replaceChildren(
    box(
      'case-top',
      caseHead(item),
      button('circle', 'Schließen', () => sheet.close(), icon('close')),
      tabs,
    ),
    content,
    log,
  )
  reveal()
  sheet.resumeMeeting =
    owner && item.callAt && !item.attended
      ? async () => {
          if (content.hidden || content.querySelector('.review-work form')) return
          const update = await api('detail', { kind, id })
          if (update.attended || update.revision !== item.revision) await openCase(id)
          else context.querySelector('.meeting-plan')?.replaceWith(appointmentInfo(update))
        }
      : null
  // Keep the room entrance current while leaving the operator's draft intact.
  if (owner && item.callAt && !item.attended) {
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
    p('Ab 15 Uhr · Berliner Zeit · 30 Minuten'),
  )
}
function actions(item) {
  const change = async (action, values = {}) => {
    const data = { kind, id: item.id, revision: item.revision, status: item.status, ...values }
    await api(action, data)
    const proceed = ['claim', 'takeover', 'reopen', 'schedule', 'cancel_meeting', 'missed'].includes(action)
    if (!proceed) sheet.close()
    await list()
    if (proceed) await openCase(item.id)
    else toast(events[action])
  }
  if (['open', 'needs_info', 'reviewing'].includes(item.status) && !item.taken)
    return box(
      'start',
      p(
        item.status === 'needs_info'
          ? 'Die Person kann noch auf die Frage antworten. Eine Übernahme beendet die Wartezeit.'
          : 'Mit Beginn der Prüfung übernimmst du diesen Vorgang.',
      ),
      errorArea(),
      button('primary', 'Prüfung beginnen', () => change('claim'), 'Prüfung beginnen', icon('arrow')),
    )
  const owner = item.mine && item.status === 'reviewing'
  const override = isAdmin() && !item.mine && item.status === 'reviewing'
  const reopen = isAdmin() && ['resolved', 'dismissed', 'rejected', 'approved'].includes(item.status)
  if (!owner && !reopen && !override) return errorArea()
  if (!reports()) return expertActions(item, change, owner, override, reopen)
  const saveLabel = reopen ? 'Erneut öffnen' : override ? 'Bearbeitung übernehmen' : 'Entscheidung speichern'
  return box(
    'block',
    heading(owner ? 'Entscheidung' : saveLabel),
    form(
      ({ decision, note }) => change(reopen ? 'reopen' : override ? 'takeover' : decision, { note }),
      owner &&
        field(
          'Ergebnis',
          choose(
            'decision',
            { resolved: 'Als geklärt abschließen', dismissed: 'Als unbegründet schließen' },
            'Entscheidung wählen',
          ),
        ),
      field(
        'Interne Begründung',
        el('textarea', {
          name: 'note',
          minlength: 5,
          maxlength: 1200,
          required: true,
          rows: 3,
          placeholder: 'Kurz begründen, ohne sensible Daten zu kopieren.',
        }),
      ),
      owner && p('Der Abschluss ändert nur den Meldestatus.'),
      errorArea(),
      submit(saveLabel),
    ),
    owner && button('plain', 'Bearbeitung abgeben', () => change('release'), 'Bearbeitung abgeben'),
  )
}
function expertActions(item, change, owner, override, reopen) {
  const internal = (required = false) => {
    const note = field(
      required ? 'Interne Begründung' : 'Notiz fürs Team',
      el('textarea', {
        name: 'note',
        rows: 2,
        required,
        minlength: required ? 5 : 1,
        maxlength: 1200,
        placeholder: required ? 'Halte kurz fest, warum du ablehnst.' : 'Nur für die nächste Person im Team.',
      }),
    )
    return required
      ? note
      : el('details', { class: 'internal' }, el('summary', {}, 'Interne Notiz (optional)'), note)
  }
  if (!owner) {
    const label = reopen ? 'Erneut öffnen' : 'Bearbeitung übernehmen'
    return box(
      'review-step',
      heading(label),
      item.callAt &&
        override &&
        p('Der Termin entfällt bei der Übernahme. Wir informieren die Person per E-Mail.'),
      reopen &&
        item.status === 'approved' &&
        p('Die Freigabe aus diesem Antrag pausiert während der erneuten Prüfung.'),
      form(
        (values) => change(reopen ? 'reopen' : 'takeover', values),
        internal(),
        errorArea(),
        submit(label),
      ),
    )
  }
  const video = item.method === 'call'
  const planning = video && !item.attended
  const proposed = !!item.proposalAt && available(item.proposalAt, Date.now())
  const booked = planning && !!item.callAt
  const missed = booked && Date.parse(item.callAt) + sessionLength <= Date.now()
  const canApprove = item.eligible && !planning && (item.method !== 'certificate' || !!item.image)
  const tabs = box('review-tabs')
  const workspace = box('review-work')
  const title = heading('')
  const fields = {
    approved: [
      'Freigeben',
      'Freigabe erteilen',
      'Nachricht zur Freigabe (optional)',
      'Was ist dir positiv aufgefallen?',
    ],
    needs_info: [
      'Rückfrage',
      'Frage senden',
      'Frage an die Person',
      'Welche Angabe oder welcher Nachweis fehlt?',
    ],
    rejected: [
      'Ablehnen',
      'Ablehnung senden',
      'Grund für die Ablehnung',
      'Was fehlt und wie kann es beim nächsten Mal klappen?',
    ],
    accept: [
      'Annehmen',
      'Termin annehmen',
      'Hinweis zum Termin (optional)',
      'Was soll die Person vorbereiten?',
    ],
    schedule: [
      booked ? 'Verschieben' : proposed ? 'Andere Zeit' : 'Termin wählen',
      proposed || booked ? 'Neue Zeit vorschlagen' : 'Termin speichern und einladen',
      'Hinweis zum Termin (optional)',
      'Was soll die Person vorbereiten?',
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
        ? ['accept', 'schedule', 'needs_info']
        : ['schedule', 'now', 'needs_info']
    : [...(canApprove ? ['approved'] : []), 'needs_info', 'rejected']
  const extra = planning ? ['rejected', ...(proposed && !booked ? ['now'] : [])] : video ? ['schedule'] : []
  const drafts = new Map()
  const more = el(
    'details',
    { class: 'overflow-actions' },
    el('summary', {}, 'Weitere Aktionen', icon('down')),
  )
  const option = (action, label) =>
    el(
      'button',
      {
        type: 'button',
        'data-action': action,
        onclick: () => {
          select(action)
          more.open = false
        },
      },
      label,
    )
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
          ? 'Ich habe Identität und Fachwissen im Gespräch geprüft.'
          : 'Ich habe Identität, Fach, Note und Datum geprüft.',
      ),
    ]
    const note = appointment
      ? el(
          'details',
          { class: 'internal' },
          el('summary', {}, 'Nachricht zur Einladung (optional)'),
          feedback,
        )
      : feedback
    const hint = approved
      ? 'Deine Nachricht wird per E-Mail verschickt. Im Profil steht die Auszeichnung.'
      : appointment
        ? action === 'accept'
          ? 'Wir bestätigen den Termin per E-Mail. Eine weitere Zusage ist nicht nötig.'
          : action === 'now'
            ? 'Die Person erhält sofort eine Einladung. Öffne anschließend den Videoraum.'
            : 'Die Person kann per Einladung zusagen oder eine andere Zeit vorschlagen.'
        : 'Die Person sieht diese Nachricht im Profil und erhält sie per E-Mail.'
    const content = form(
      ({ date, ...values }) => {
        const payload = { ...values, checked: values.checked === 'on' }
        if (action === 'accept') Object.assign(payload, { callAt: item.proposalAt, acceptProposal: true })
        if (action === 'now') payload.startNow = true
        return change(appointment ? 'schedule' : action, payload)
      },
      action === 'schedule' && schedulePicker(item),
      evidence,
      booked &&
        action !== 'missed' &&
        p(
          action === 'schedule'
            ? 'Beim Versand entfällt der bisherige Termin.'
            : 'Der bisherige Termin entfällt.',
          'warning',
        ),
      ['cancel_meeting', 'missed'].includes(action) &&
        p('Der Antrag bleibt offen. Ihr könnt einen neuen Termin wählen.'),
      note,
      p(hint, 'recipient-note'),
      internal(action === 'rejected'),
      errorArea(),
      submit(send),
    )
    if (action === 'rejected' || action === 'cancel_meeting') content.className = 'destructive'
    return content
  }
  function select(action) {
    for (const entry of tabs.children)
      entry.setAttribute('aria-pressed', String(entry.dataset.action === action))
    title.textContent =
      action === 'rejected'
        ? 'Antrag ablehnen'
        : action === 'needs_info'
          ? 'Rückfrage stellen'
          : action === 'now'
            ? 'Sofort einladen'
            : action === 'accept'
              ? 'Termin bestätigen'
              : action === 'missed'
                ? 'Ausfall vermerken'
                : action === 'cancel_meeting'
                  ? 'Termin absagen'
                  : action === 'schedule'
                    ? booked || proposed
                      ? 'Andere Zeit vorschlagen'
                      : 'Gespräch planen'
                    : 'Fach prüfen'
    if (!drafts.has(action)) drafts.set(action, formFor(action))
    workspace.replaceChildren(drafts.get(action))
  }
  for (const action of main) tabs.append(option(action, fields[action][0]))
  for (const action of extra)
    more.append(
      option(
        action,
        action === 'schedule'
          ? 'Weiteres Gespräch planen'
          : action === 'rejected'
            ? 'Antrag ablehnen'
            : fields[action][0],
      ),
    )
  more.append(
    button(
      'plain',
      'Bearbeitung abgeben',
      () =>
        (!item.callAt || window.confirm('Der Termin wird abgesagt. Bearbeitung abgeben?')) &&
        change('release'),
      'Bearbeitung abgeben',
    ),
  )
  if (booked && !missed) {
    title.textContent = item.booking === 'confirmed' ? 'Termin vereinbart' : 'Antwort ausstehend'
    workspace.append(
      p(
        item.booking === 'confirmed'
          ? 'Ihr habt beide zugesagt.'
          : 'Die Person kann den Termin im Profil bestätigen oder verschieben.',
      ),
      errorArea(),
    )
    for (const tab of tabs.children) tab.setAttribute('aria-pressed', 'false')
  } else select(main[0])
  return box('review-step', title, tabs, workspace, more)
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
