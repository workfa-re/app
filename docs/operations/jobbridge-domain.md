# JobBridge unter my.jobbridge.app

Die öffentliche Website liegt auf `jobbridge.app`. Die Web-App verwendet
`https://my.jobbridge.app`. Die Kurzlinks auf `jobbrid.ge` bleiben eigenständig.

## Betrieb

- Dokploy setzt `APP_ORIGIN`, `NEXT_PUBLIC_SITE_URL` und `NEXT_PUBLIC_BASE_URL`
  auf `https://my.jobbridge.app`. Änderungen an öffentlichen Variablen erfordern
  einen neuen Build. Die Vorschau behält ihre eigene URL.
- Cloudflare leitet `app.jobbridge.app` und Seitenaufrufe von `app.workfa.re`
  direkt auf `my.jobbridge.app` um. Beide Regeln übernehmen Pfad und
  Abfragezeichenfolge mit Status 308. Die Regel in der Zone `workfa.re`
  gilt ausschließlich für GET und HEAD auf `app.workfa.re`. Sie greift vor
  der Browserprüfung. Bei Änderungen die Ausnahmen für `/api`, `/rtc`,
  `/.well-known`, `/_next` und laufende Anmeldungen mit `src/proxy.ts` abgleichen.
  Der bisherige Host `app.workfa.re` braucht weiterhin DNS, TLS und den Tunnel.
  Der Next.js-Proxy sichert die Weiterleitung zusätzlich am App-Server ab.
  Er setzt kein neues Fragment. So kann der Browser private Elternbelege
  hinter `#receipt=` übernehmen, ohne den Beleg an den Server zu schicken.
- Alte App-Versionen brauchen direkte Antworten für API, Medien, `/rtc`
  und die Apple-Zuordnungsdatei. POSTs bleiben auf ihrem Ursprung. Die
  Prüfungen für Host, Origin und Signatur bleiben aktiv. Alte iOS-Versionen
  erkennen eine Gesprächseinladung am exakten Nachrichtentext aus
  `chat_meeting`. Dieses Datenformat bleibt bis zu deren Ablösung erhalten.
  Die Web-App zeigt einen Beitrittsknopf mit direktem Ziel auf der neuen Domain.
- Neue Gesprächsverbindungen verwenden `JOBBRIDGE_LIVEKIT_URL=wss://my.jobbridge.app`.
  Die Traefik-Vorlage und die aktive Route müssen denselben Host bedienen.
  Siehe [Gesprächsdienst](jobbridge-turn.md).
- Supabase verwendet `https://my.jobbridge.app` als Site URL und WebAuthn-Ursprung,
  `my.jobbridge.app` als RP-ID und `JobBridge` als Anzeigenamen.
  Auth-Ziele sind `/auth/callback` und `/auth/update-password`.
  Ein bereits begonnener PKCE-Austausch mit passendem Browser-Cookie kann auf
  der bisherigen Domain abschließen. Beim Wechsel ist eine erneute Anmeldung
  möglich. Sitzungscookies werden nicht zwischen den Domains übertragen.
  Die iOS-Sprungziele für Familie und Zahlungsmittel bleiben im Browser
  bis zur letzten Navigation nach dem Login erhalten. Der Server erhält
  im Rücksprungparameter nur den Pfad und die Abfragezeichenfolge.
- Die [Kontomails](../../infrastructure/email/README.md), Familienbelege und
  Fachprüfungen verwenden die neue App-Domain. Auch die separate Team-App
  muss nach Änderungen ihrer Links veröffentlicht werden.
- Stripe sendet vier Ereignisströme direkt an die neue App. Bestehende IDs,
  Ereignisse, API-Versionen und Signaturen bleiben erhalten. Im Kundenportal
  gehören Rückkehr, Datenschutz und Vertragsbedingungen zum Wechsel.
  Apple Pay, Google Pay und Link sind für `my.jobbridge.app` aktiv. Die
  Zahlungsfreigabe für `app.workfa.re` ist deaktiviert. Die eigenständige
  Checkout-Domain ist davon unabhängig.

## Prüfung und Rücknahme

Mit `npm test -- appDomain authPublicOrigin paymentRequestHost onboardingEmails
guardianPermissionMail expertMail` die Linkziele und Hostprüfungen testen.
Den alten Familienlink mit einem erfundenen Fragment im Browser öffnen.
Bei einem geschützten Ziel muss nach der Weiterleitung die Anmeldung auf der
neuen Domain das interne Ziel enthalten. Auf beiden Domains muss die
Apple-Zuordnungsdatei ohne Weiterleitung antworten. `/rtc/validate` liefert
ohne Berechtigung 401. Ein unsignierter POST auf die vier Webhooks muss die
Anwendung erreichen und mit einer JSON-Fehlermeldung abgewiesen werden.

Für einen Test der alten Domain auch `Accept: text/html` senden. Bei den
Links `/app-home/profile#linked-accounts-heading` und
`/app-home/settings/payments#payment-method-title` den Abschnitt nach dem
Anmelden prüfen. Bei einem Fehler in der Cloudflare-Regel nur die betroffene
Umleitung deaktivieren. Die Browserprüfung der Zone bleibt dabei aktiv.

Bei einem Problem zuerst den betroffenen Dienst zurücksetzen. Die bisherige
App-Revision kann beide Hosts bedienen. Die Traefik-Route für die neue Domain
beibehalten, solange neue Links ausgegeben wurden. Keinen Gegenredirect
anlegen. Bei Stripe nur die URL am jeweiligen Ziel zurücksetzen. Soll die
alte App wieder Checkout-Seiten ausliefern, zuerst die Zahlungsfreigabe für
`app.workfa.re` wieder aktivieren. Vor einer
Rücknahme der WebAuthn-RP-ID prüfen, ob inzwischen Passkeys angelegt wurden.
