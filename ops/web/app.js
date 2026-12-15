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
  release: 'Freigegeben',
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
  if (item.attended) return 'Gespräch geführt'
  if (item.callAt && Date.parse(item.callAt) + 1800000 <= Date.now()) return 'Termin vorbei'
  return {
    confirmed: 'Bestätigt',
    scheduled: 'Geplant',
    reschedule: 'Neuer Wunsch',
    cancelled: 'Abgesagt',
    missed: 'Verpasst',
  }[item.booking]
}
const badge = (item) =>
  el('span', { class: 'status ' + item.status }, bookingLabel(item) || states[item.status] || item.status)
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
    el('header', { class: 'entry' }, brand()),
    el('main', { class: 'login' }, el('h1', {}, title), p(intro, 'intro'), ...content),
  )
}
function login(error) {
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
    'Melde dich mit deinem JobBridge-Konto an.',
    form(
      async (data) => route(await api('login', data)),
      field(
        'E-Mail-Adresse',
        input('email', {
          type: 'email',
          autocomplete: 'username',
          placeholder: 'name@beispiel.de',
          maxlength: 254,
        }),
      ),
      field(
        'Passwort',
        input('password', {
          type: 'password',
          autocomplete: 'current-password',
          placeholder: 'Dein Passwort',
          maxlength: 1024,
        }),
      ),
      alert,
      submit('Weiter', true),
    ),
    box('security', icon('shield'), 'Nur für freigeschaltete Teammitglieder'),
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
async function show(next) {
  kind = next
  filter = 'active'
  page = 0
  const title = reports() ? 'Meldungen' : 'Expertenanträge'
  document.title = title + ' · JobBridge Team'
  const tab = (v, name) =>
    el(
      'button',
      { 'aria-current': kind === v ? 'page' : null, onclick: () => run(() => show(v)) },
      icon(v),
      name,
    )
  root.replaceChildren(
    el(
      'header',
      {},
      brand(),
      isAdmin() &&
        el(
          'nav',
          { 'aria-label': 'Teambereich' },
          tab('reports', 'Meldungen'),
          tab('experts', 'Expertenanträge'),
        ),
      box(
        'account',
        box(
          'identity',
          el('strong', {}, user.name),
          el('small', {}, isAdmin() ? 'Administration' : 'Moderation'),
        ),
        button('circle', 'Abmelden', logout, icon('logout')),
      ),
    ),
    el(
      'main',
      { class: 'queue' },
      box(
        'title',
        el('h1', {}, title),
        !reports() &&
          button('primary add', 'Antrag erfassen', register, icon('plus'), el('span', {}, 'Antrag erfassen')),
      ),
      errorArea(),
      el('section', { id: 'entries', 'aria-label': title }, p('Eingang wird geladen …', 'loading')),
    ),
  )
  await list()
}
const filters = { active: 'Offen', mine: 'Mir zugeteilt', closed: 'Archiv' }
function row(item) {
  const reason = reasons[item.reason] || targets[item.target] || 'Meldung'
  const description = item.receipt
    ? [reports() ? 'Von dir gemeldet' : 'Dein Antrag', targets[item.target]].filter(Boolean).join(' · ')
    : [
        targets[item.target],
        item.requested && 'bis Kl. ' + item.requested,
        item.label,
        item.callAt
          ? filter !== 'meetings' && date(item.callAt)
          : item.proposalAt && 'Wunsch ' + date(item.proposalAt),
      ]
        .filter(Boolean)
        .join(' · ')
  return button(
    'row',
    [reason, description, states[item.status]].filter(Boolean).join(' · '),
    () => (item.receipt ? receipt(item) : openCase(item.id)),
    box('subject', el('strong', {}, reason), el('small', {}, description)),
    badge(item),
    el('span', { class: 'owner' }, item.receipt ? 'Nur Ansicht' : item.mine ? 'Du' : item.owner || '–'),
    el('time', {}, filter === 'meetings' ? date(item.callAt) : date(item.created_at)),
    icon('next'),
  )
}
function receipt(item) {
  if (!reports())
    return panel(
      'Dein Antrag',
      box(
        'summary',
        badge(item),
        el('time', {}, date(item.created_at)),
        el('h3', {}, reasons[item.reason]),
        p('Nachhilfe · ' + targets[item.target]),
      ),
      box(
        'block',
        heading(
          ['open', 'reviewing'].includes(item.status) ? 'Dein Antrag ist eingegangen' : states[item.status],
        ),
        p(
          'Für die Prüfung ist ein anderes Teammitglied zuständig. Deinen Nachweis und Termine verwaltest du in deinem Profil.',
        ),
        el(
          'a',
          {
            href: 'https://app.jobbridge.app/?authMode=signin&redirectTo=%2Fapp-home%2Fprofile%2Fexperts',
            rel: 'noopener noreferrer',
            target: '_blank',
          },
          'Zum Expertenbereich ↗',
        ),
      ),
    )

  const closed = item.status === 'completed'
  panel(
    'Deine Meldung',
    box(
      'summary',
      badge(item),
      el('time', { datetime: item.created_at }, date(item.created_at)),
      el('h3', {}, reasons[item.reason] || 'Meldung'),
      p(targets[item.target] || 'Meldung'),
    ),
    box(
      'block',
      heading(closed ? 'Prüfung abgeschlossen' : 'Wie geht es weiter?'),
      p(
        closed
          ? 'Das Team hat deine Meldung bearbeitet. Die Entscheidung bleibt intern.'
          : 'Deine Meldung liegt dem Team vor. Nur unbeteiligte Teammitglieder können sie prüfen und abschließen.',
      ),
    ),
  )
}
async function list(background = false) {
  const result = await api('list', { kind, filter, page, background })
  if (page && !result.items.length) {
    page--
    return list(background)
  }
  const entries = document.querySelector('#entries')
  updated = Date.now()
  const time = () => new Date(updated).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
  const signature = JSON.stringify([kind, filter, page, result])
  if (background && entries.signature === signature) {
    entries.querySelector('time.updated').textContent = 'Stand ' + time()
    return
  }
  entries.signature = signature
  const filterBar = Object.entries(
    reports()
      ? filters
      : { active: filters.active, mine: 'Meine', meetings: 'Termine', closed: filters.closed },
  ).map(([id, text]) =>
    el(
      'button',
      {
        'aria-pressed': String(filter === id),
        onclick: () =>
          run(async () => {
            filter = id
            page = 0
            await list()
          }),
      },
      text,
      el('span', {}, result[id]),
    ),
  )
  const reload = button(
    'circle',
    'Aktualisieren',
    async () => {
      await list()
      toast(reports() ? 'Meldungen aktualisiert' : 'Anträge aktualisiert')
    },
    icon('refresh'),
  )
  const total = result[filter]
  const empty =
    filter === 'meetings'
      ? 'Keine geplanten Gespräche'
      : filter === 'mine'
        ? 'Dir ist gerade nichts zugewiesen'
        : filter === 'closed'
          ? 'Noch keine abgeschlossenen Vorgänge'
          : reports()
            ? 'Keine offenen Meldungen'
            : 'Keine offenen Anträge'
  const description =
    filter === 'mine'
      ? 'Übernimm einen offenen Vorgang, um ihn hier zu bearbeiten.'
      : filter === 'closed'
        ? 'Abgeschlossene Fälle findest du hier.'
        : reports()
          ? 'Neue Meldungen aus der Plattform erscheinen hier automatisch.'
          : 'Hier prüfst du die Nachweise für jedes Schulfach einzeln.'
  entries.replaceChildren(
    box(
      'toolbar',
      box('filters', filterBar),
      box('reload', el('time', { class: 'updated' }, 'Stand ' + time()), reload),
    ),
    total
      ? box(
          'table',
          box(
            'labels',
            reports() ? 'Grund' : 'Schulfach',
            el('span', {}, 'Status'),
            el('span', {}, 'Bearbeitung'),
            el('span', {}, filter === 'meetings' ? 'Termin (Berlin)' : 'Eingang'),
          ),
          result.items.map(row),
        )
      : box(
          'empty',
          el('img', {
            src: filter === 'closed' ? './checkliste.svg' : reports() ? './post.svg' : './auszeichnung.svg',
            alt: '',
          }),
          heading(empty),
          p(description),
        ),
  )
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
    entries.append(box('pages', prev, page + 1 + ' / ' + Math.ceil(total / 25), next))
  }
}
function panel(title, ...content) {
  sheet.classList.toggle('review', title === 'Expertenantrag')
  sheet.replaceChildren(
    box(
      'panel-head',
      el('h2', { id: 'case-title' }, title),
      button('circle', 'Schließen', () => sheet.close(), icon('close')),
    ),
    box('panel-body', content),
  )
  if (!sheet.open) sheet.showModal()
  sheet.scrollTop = 0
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
        page = 0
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
  const context = box('context')
  function populate(data, n) {
    context.replaceChildren(
      heading(data.complete ? 'Gespräch zum Meldezeitpunkt' : 'Gespeicherter Ausschnitt'),
      p('Neueste zuerst · ' + data.total + ' Beiträge'),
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
      el('summary', {}, 'Referenzen'),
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
  const open = starts - 600000 <= Date.now() && starts + 1800000 > Date.now()
  const enter = async () => {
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
        href: 'https://app.jobbridge.app/app-home/meeting/' + meetingId,
        target: '_blank',
        rel: 'noopener noreferrer',
      },
      'Im Browser teilnehmen ↗',
    )
    controls.replaceChildren(
      join,
      p(
        'Öffne den Raum innerhalb von fünf Minuten mit demselben JobBridge-Konto. Danach kannst du hier erneut starten.',
      ),
      button('plain', 'Status aktualisieren', () => openCase(item.id), 'Status aktualisieren'),
    )
    join.focus()
    join.click()
  }
  const controls = box(
    'meeting-actions',
    item.mine && open && button('primary', 'Gespräch öffnen', enter, 'Gespräch öffnen', icon('arrow')),
    item.mine &&
      item.callAt &&
      !item.attended &&
      button('plain', 'Status aktualisieren', () => openCase(item.id), 'Status aktualisieren'),
  )
  return box(
    'meeting-plan',
    el('strong', {}, 'Videogespräch · bis Klasse ' + item.requested),
    item.proposalAt && p('Wunschtermin · ' + date(item.proposalAt) + ' Uhr'),
    item.callAt ? p(date(item.callAt) + ' Uhr · 30 Minuten') : p(bookingLabel(item) || 'Noch kein Termin'),
    item.callAt &&
      p(
        item.attended
          ? 'Beide haben teilgenommen. Du kannst jetzt die fachliche Entscheidung eintragen.'
          : open
            ? 'Der Raum ist geöffnet. Nach gemeinsamer Teilnahme kannst du die Freigabe prüfen.'
            : starts > Date.now()
              ? 'Der Raum öffnet zehn Minuten vor Beginn.'
              : 'Keine gemeinsame Teilnahme erfasst. Plane einen neuen Termin oder vermerke den Ausfall.',
      ),
    controls,
  )
}
function expertInfo(item) {
  return box(
    'block',
    heading(item.label || 'Antragsteller'),
    p(item.email, 'copy'),
    item.mail &&
      p(
        {
          sent: 'E-Mail versendet',
          pending: 'E-Mail im Versand',
          failed: 'E-Mail konnte nicht versendet werden. Bitte Kontakt prüfen.',
        }[item.mail],
        item.mail === 'failed' ? 'error' : 'muted',
      ),
    item.mail === 'failed' &&
      button(
        'plain',
        'E-Mail erneut senden',
        async () => {
          await api('retry_mail', { kind, id: item.id, revision: item.revision, status: item.status })
          await openCase(item.id)
        },
        'E-Mail erneut senden',
      ),
    item.method === 'call' &&
      ['open', 'reviewing', 'needs_info'].includes(item.status) &&
      appointmentInfo(item),
    item.history.find((h) => h.event === 'register' && h.note) &&
      box(
        'team-note',
        el('strong', {}, 'Übergabe ans Team'),
        p(item.history.find((h) => h.event === 'register').note, 'copy'),
      ),
    item.history.find((h) => !['claim', 'release', 'takeover', 'retry_mail'].includes(h.event))?.event ===
      'reply' &&
      box(
        'team-note',
        el('strong', {}, 'Antwort auf die Rückfrage'),
        p(item.history.find((h) => h.event === 'reply').response, 'copy'),
      ),
    item.method === 'certificate' &&
      !item.taken &&
      item.status === 'open' &&
      p('Zeugnis nach Übernahme einsehbar.'),
    item.image &&
      el(
        'details',
        { class: 'evidence', open: true },
        el('summary', {}, 'Zeugnis ansehen'),
        el('img', {
          alt: 'Eingereichter Zeugnisausschnitt',
          tabindex: 0,
          role: 'button',
          onclick: (e) => e.currentTarget.classList.toggle('enlarged'),
          onkeydown: (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              e.currentTarget.click()
            }
          },
          src: 'data:image/jpeg;base64,' + item.image,
        }),
      ),
    item.method === 'certificate' &&
      item.mine &&
      item.status === 'reviewing' &&
      !item.image &&
      p('Kein aktueller Nachweis. Bitte ein neues Zeugnis anfordern.'),
    item.feedback &&
      !['withdrawn'].includes(item.status) &&
      box('team-note', el('strong', {}, 'Rückmeldung im Profil'), p(item.feedback, 'copy')),
    item.until
      ? p(
          'Bis Klasse ' +
            item.level +
            ' · Nachweis vom ' +
            day(item.issued) +
            ' · Gültig bis ' +
            day(item.until),
        )
      : !item.eligible
        ? p('Das Konto erfüllt die Voraussetzungen nicht mehr.', 'error')
        : null,
  )
}
function actions(item) {
  const change = async (action, values = {}) => {
    const data = { kind, id: item.id, revision: item.revision, status: item.status, ...values }
    await api(action, data)
    sheet.close()
    await list()
    if (['claim', 'takeover', 'reopen', 'schedule', 'cancel_meeting', 'missed'].includes(action))
      await openCase(item.id)
    else toast(events[action])
  }
  if (['open', 'needs_info', 'reviewing'].includes(item.status) && !item.taken)
    return box(
      'block',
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
        choose(
          'decision',
          { resolved: 'Als geklärt abschließen', dismissed: 'Als unbegründet schließen' },
          'Entscheidung wählen',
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
  const canApprove = item.eligible && !planning && (item.method !== 'certificate' || item.image)
  const buttons = box('review-tabs')
  const workspace = box('review-work')
  const title = heading(planning ? (item.callAt ? 'Termin verwalten' : 'Gespräch planen') : 'Fach prüfen')
  const feedback = el('textarea', { name: 'feedback', maxlength: 400, rows: 3 })
  const notes = new Map()
  const labels = {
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
      'Erkläre, was fehlt oder wie es beim nächsten Mal klappt.',
    ],
    schedule: [
      item.callAt ? 'Verschieben' : 'Termin wählen',
      'Termin speichern und einladen',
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
  const slot = input('callAt', { type: 'datetime-local' })
  if (Date.parse(item.proposalAt) > Date.now()) {
    const preferred = new Date(item.proposalAt)
    slot.value = new Date(preferred.getTime() - preferred.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16)
  }
  const level = input('level', { type: 'number', min: 1, max: item.requested })
  const school = input('schoolYear', { type: 'number', min: 2, max: 13 })
  const scope = p('Die Freigabe gilt bis zur vorherigen Klassenstufe.')
  school.oninput = () => {
    scope.textContent =
      school.value && school.validity.valid
        ? 'Freigabe bis Klasse ' + (Number(school.value) - 1)
        : 'Die Freigabe gilt bis zur vorherigen Klassenstufe.'
  }
  const grade = choose('grade', { 1: '1', 2: '2' }, 'Note wählen')
  const proofDate = input('proofDate', { type: 'date' })
  const checked = input('checked', { type: 'checkbox' })
  const options = planning
    ? item.callAt
      ? ['schedule', Date.parse(item.callAt) <= Date.now() ? 'missed' : 'cancel_meeting', 'needs_info']
      : ['schedule', 'now', 'needs_info']
    : [...(canApprove ? ['approved'] : []), 'needs_info', 'rejected']
  const extra = planning ? 'rejected' : video ? 'schedule' : null
  const defaultTitle = title.textContent
  const moreLabel = planning ? 'Antrag ablehnen' : 'Weiteres Gespräch planen'
  const more = extra && button('plain', moreLabel, () => select(extra), moreLabel)
  let current
  function select(action) {
    if (more) more.hidden = action === extra
    title.textContent = action === extra ? moreLabel : defaultTitle
    if (current === action) return
    if (current) notes.set(current, feedback.value)
    current = action
    for (const entry of buttons.children)
      entry.setAttribute('aria-pressed', String(entry.dataset.action === action))
    const [, send, publicLabel, placeholder] = labels[action]
    feedback.value = notes.get(action) || ''
    feedback.placeholder = placeholder
    feedback.required = ['needs_info', 'rejected'].includes(action)
    const evidence = action === 'approved' && [
      video
        ? field('Freigabe bis Klasse ' + item.requested + ' möglich', level)
        : [
            box('review-fields', field('Zeugnisklasse', school), field('Fachnote', grade)),
            field('Ausstellungsdatum', proofDate),
            scope,
          ],
      el(
        'label',
        { class: 'checkbox' },
        checked,
        video
          ? 'Ich habe Identität und Fachwissen im Gespräch geprüft.'
          : 'Ich habe Identität, Fach, Note und Datum geprüft.',
      ),
    ]
    const time = action === 'schedule' && [
      field('Beginn in deiner Ortszeit', slot),
      p('30 Minuten im JobBridge-Videoraum. Die Person kann bestätigen, verschieben oder absagen.'),
    ]
    workspace.replaceChildren(
      form(
        (values) =>
          change(action === 'now' ? 'schedule' : action, {
            ...values,
            startNow: action === 'now',
            checked: values.checked === 'on',
            ...(values.callAt && { callAt: new Date(values.callAt).toISOString() }),
          }),
        time,
        evidence,
        action === 'now' && p('Die Einladung geht sofort raus. Öffne anschließend hier den Videoraum.'),
        item.callAt && !item.attended && p('Der bisherige Termin entfällt bei diesem Schritt.'),
        ['cancel_meeting', 'missed'].includes(action) &&
          p('Der Antrag bleibt offen. Ihr könnt einen neuen Termin wählen.'),
        field(publicLabel, feedback),
        p('Diese Nachricht erscheint im Profil und in der E-Mail vom JobBridge-Team.', 'recipient-note'),
        internal(action === 'rejected'),
        errorArea(),
        submit(send),
      ),
    )
  }
  for (const action of options) {
    buttons.append(
      el(
        'button',
        { type: 'button', 'data-action': action, onclick: () => select(action) },
        labels[action][0],
      ),
    )
  }
  select(options[0])
  return box(
    'review-step',
    title,
    buttons,
    workspace,
    box(
      'review-more',
      more,
      button(
        'plain',
        'Bearbeitung abgeben',
        () =>
          (!item.callAt || window.confirm('Der Termin wird abgesagt. Bearbeitung abgeben?')) &&
          change('release'),
        'Bearbeitung abgeben',
      ),
    ),
  )
}

async function openCase(id) {
  const item = await api('detail', { kind, id })
  if (!reports()) {
    const history =
      item.history.length &&
      el(
        'details',
        { class: 'case-history' },
        el('summary', {}, 'Verlauf (' + item.history.length + ')'),
        item.history.map((h) =>
          box(
            'message',
            el('strong', {}, events[h.event]),
            el('small', {}, (h.actor || 'Team') + ' · ' + date(h.happened_at)),
            h.valid_until && p('Bis Klasse ' + h.highest_class + ' · Gültig bis ' + day(h.valid_until)),
            h.response && p((h.event === 'reply' ? 'Antwort · ' : 'Im Profil · ') + h.response, 'copy'),
            h.note && p('Intern · ' + h.note, 'copy'),
          ),
        ),
      )
    return panel(
      'Expertenantrag',
      box(
        'review-context',
        box(
          'review-topic',
          el('img', { src: './auszeichnung.svg', alt: '' }),
          box(
            'subject',
            el('h3', {}, subjects[item.reason]),
            el('small', {}, 'Nachhilfe · ' + targets[item.method]),
          ),
          badge(item),
        ),
        box(
          'review-date',
          el('time', {}, 'Eingang · ' + date(item.created_at)),
          item.taken && el('span', {}, 'Prüfung · ' + (item.mine ? 'Du' : item.owner || 'Team')),
        ),
        expertInfo(item),
        history || null,
      ),
      box('review-task', actions(item)),
    )
  }
  panel(
    'Meldung',
    box(
      'summary',
      badge(item),
      el('time', {}, date(item.created_at)),
      el('h3', {}, reasons[item.reason] || targets[item.target]),
      p([targets[item.target], reports() && item.label].filter(Boolean).join(' · ')),
      item.taken && p('Bearbeitung · ' + (item.mine ? 'Du' : item.owner || 'Team')),
    ),
    reportInfo(item, 0),
    actions(item),
    item.history.length > 0 &&
      box(
        'block',
        heading('Verlauf'),
        item.history.map((h) =>
          box(
            'message',
            el('strong', {}, events[h.event]),
            el('small', {}, (h.actor || 'Team') + ' · ' + date(h.happened_at)),
            h.valid_until && p('Bis Klasse ' + h.highest_class + ' · Gültig bis ' + day(h.valid_until)),
            h.note && p(h.note, 'copy'),
          ),
        ),
      ),
  )
}
function refresh(returned = false) {
  if (!user || document.hidden || busy || (!returned && Date.now() - updated < 8000)) return
  if (!sheet.open) return run(() => list(true))
  run(async () => {
    const state = await api('state')
    if (state.step !== 'ready' || state.user.role !== user.role) login('expired')
    updated = Date.now()
  })
}
sheet.addEventListener('close', () => {
  if (!sheet.open) sheet.replaceChildren()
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
