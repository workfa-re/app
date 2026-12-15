# JobBridge Admin

[admin.jobbridge.team](https://admin.jobbridge.team/) öffnet den eigenständigen Teambereich. Im [Teamverzeichnis](https://overview.jobbridge.team/) führt die Kachel **Admin** dorthin. Die Hauptplattform und das öffentliche Expertenprogramm haben einen eigenen Veröffentlichungszyklus.

## Zugang

1. Mit dem Microsoft-Firmenkonto anmelden, das auch für Teams verwendet wird. Cloudflare Access nutzt [Microsoft Entra ID](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/entra-id/) und die bestehende Regel **JobBridge – Mitarbeiter** für `@jobbridge.team`. Nur dieser Identitätsanbieter ist für die Anwendung aktiviert. Die Access-Sitzung gilt bis zu sechs Stunden.
2. Mit der E-Mail und dem Passwort des eigenen JobBridge-Kontos anmelden. Dieses Konto kann eine andere E-Mail-Adresse haben. Der Dienst bindet die Sitzung an die zuvor bestätigte Microsoft-Identität. Es gibt keine automatische Rollenvergabe oder dauerhafte Zuordnung der beiden Konten.
3. Den aktuellen sechsstelligen Authenticator-Code eingeben. Beim ersten Mal auf **Authenticator einrichten** klicken, den QR-Code in der eigenen App scannen und den Code bestätigen. Das richtet [TOTP für das JobBridge-Konto](https://supabase.com/docs/guides/auth/auth-mfa/totp) ein. QR-Code und Einrichtungsschlüssel sind geheim. Bei mehreren bestätigten Geräten verwendet der Dienst den ersten bestätigten TOTP-Faktor.
4. Über das Symbol oben rechts die JobBridge-Sitzung verlassen. Nach 15 Minuten Inaktivität oder spätestens nach 45 Minuten wird die erneute JobBridge-Anmeldung nötig. Für die Einrichtung bleiben fünf Minuten. Hintergrundabfragen verlängern die Sitzung nicht. Auf einem gemeinsam genutzten Gerät auch das Microsoft-Konto abmelden.

| Bestehende Systemrolle | Meldungen | Expertenanträge |
| --- | --- | --- |
| `admin` | Prüfen, entscheiden, übernehmen, wieder öffnen | Erfassen, prüfen, entscheiden, übernehmen, wieder öffnen |
| `moderator` | Prüfen und eigene Bearbeitungen abschließen | Kein Zugriff |
| `analyst` allein oder keine dieser Rollen | Kein Zugriff | Kein Zugriff |

Bei Rollenentzug sperrt die Datenbank die nächste geschützte Anfrage. Für den Entzug des Teamzugangs auch die Sitzung bei Cloudflare widerrufen. Neue Mitarbeitende brauchen beide unabhängig verwalteten Berechtigungen. Die Anwendung bietet keine Benutzerverwaltung. Bei verlorenem Authenticator muss die zuständige Administration zunächst die Identität überprüfen und die betroffene Sitzung widerrufen. Es gibt keinen zweiten, weniger geschützten Einstieg.

## Arbeit mit dem Eingang

**Meldungen** liest direkt aus `public.reports`. Die bestehende Plattformfunktion `report_activity_item_scoped` erfasst Nachricht, Person oder Gespräch. Es gibt keine zu synchronisierende Kopie. Die offene Liste aktualisiert sich bei sichtbarem Tab ungefähr alle 30 Sekunden. Während der Detailansicht wird nur der Zugang erneut geprüft. Sicherheitsfälle stehen oben, danach die ältesten offenen Meldungen. Im Archiv steht der neueste Eingang zuerst. Je Seite werden 25 Einträge gezeigt.

**Prüfung beginnen** weist einen Vorgang zu. Das Team sieht den Bearbeitungsstatus. Eigene Meldungen, gegen das eigene Konto gerichtete Fälle und eigene Anträge sind ausgeschlossen. Zum Abschließen eine Entscheidung wählen und knapp intern begründen. Parallele Änderungen werden anhand von Status und Version erkannt. Ein Abschluss ändert ausschließlich den Meldestatus. Kontosperren, Mitteilungen an Beteiligte und das Löschen von Inhalten sind separate Schritte. Das gilt auch bei dringenden Fällen. Die Oberfläche zeigt den gesicherten Kontext und kennzeichnet gekürzte lange Textbeiträge. Verlauf und Entscheidungen bleiben intern.

**Expertenanträge** erfasst bereits eingegangene Anträge je Fach über die genaue Konto-E-Mail. Ein bestätigtes JobBridge-Konto zur Jobsuche im Alter von 14 bis 20 Jahren ist erforderlich. Freigaben gelten für Mathematik, Deutsch oder Englisch. Vor der Entscheidung Identität, Fach, Klasse, Ausstellungsdatum und Note am vorliegenden Nachweis prüfen. Zulässig sind Note 1 oder 2 in Klasse 2 bis 13. Klasse 10 erlaubt Unterricht bis Klasse 9. Die Gültigkeit endet am Tag vor dem ersten Jahrestag des Nachweises. Keine Zeugnisse, Noten oder sensiblen Details in der Begründung hinterlegen. Die Fachnote dient zur Prüfung und wird nicht in der Falltabelle gespeichert.

**Rückfrage vermerken** gibt den Antrag in den offenen Eingang zurück. Rückfragen separat klären. Der öffentliche Antrag, die Übermittlung von Nachweisen, Benutzerbenachrichtigungen und die Anzeige des Badges folgen mit dem Expertenprogramm. Ein genehmigter Antrag hat noch keine Auswirkung auf Bewerbungen oder Profile. Eine fehlerhafte Entscheidung kann mit Begründung erneut geöffnet werden.

## Betrieb

- Auf `jobbridge-01` führt die veröffentlichte Cloudflare-Tunnelroute für `admin.jobbridge.team` zum lokalen Traefik auf Port 80. Eine eigene DNS-Route und eine eigene Access-Anwendung schützen den gesamten Host. Die Übergangsadresse `overview.jobbridge.team/admin/` leitet per GET zur Admin-Adresse weiter.
- Der Server validiert das [signierte Access-Token](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/) gegen Aussteller, Anwendungskennung, Ablauf, Signatur und Firmendomäne. Er verwendet ausschließlich den öffentlichen Supabase-Schlüssel mit der jeweiligen Benutzersitzung. Passwörter, Codes, Belege und Tokens gehören weder ins Protokoll noch ins Repository.
- Der Browser erhält nur ein zufälliges Secure- und HttpOnly-Sitzungscookie mit SameSite Strict. Die Sitzung liegt im Arbeitsspeicher einer Instanz. Ein Neustart erfordert eine neue Anmeldung. Eine horizontale Skalierung erfordert einen gemeinsamen Sitzungs- und Ratenlimitspeicher.
- [Die Migration](../infrastructure/database/migrations/20261215175358_jobbridge_staff_inbox.sql) legt `ops_private` und den aufrufenden RPC `public.staff_inbox` an. Tabellenzugriffe sind für API-Rollen gesperrt. RLS ohne erlaubende Client-Richtlinien ist beabsichtigt. Der privilegierte Teil im privaten Schema prüft Servergeheimnis, [Sitzungs-ID](https://supabase.com/docs/guides/auth/sessions), Bestätigung der E-Mail, Sperren, aktuelle Rollen, AAL2 und bestätigten TOTP-Faktor. Nur der erste Rollencheck darf vor TOTP stattfinden.
- `/opt/jobbridge/staff/runtime.env` gehört root mit Modus 0600. Sie enthält `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `GATEWAY_KEY`, `CF_ISSUER` und `CF_AUDIENCE`. Die Audience stammt aus **JobBridge Admin**. Für den zufälligen 32-Byte-Schlüssel in Hex ist nur der SHA-256-Hash des Hex-Texts ohne Zeilenumbruch unter `ops_private.gateway` gespeichert. Ohne passenden Eintrag bleiben die Funktionen gesperrt.
- Aus dem Plattformprojekt startet `bash ops/deploy/publish.sh` einen neuen Build und prüft Dienst, Zugangssperre, Schlüsselabruf und Auth-Erreichbarkeit. Die aktive Revision steht in `/opt/jobbridge/staff/active`. Vor dem Austausch die bisherige Revision festhalten. Anschließend den Microsoft-Einstieg und die Abweisung direkter Zugriffe prüfen.
- Zur Rückkehr eine für denselben Host und dieselbe Audience gebaute Revision in `/opt/jobbridge/staff/releases` auswählen. Dort mit `STAFF_REVISION=<Revision> docker compose -f deploy/compose.yml up -d --no-build --wait` aktivieren, die zugehörige Traefik-Datei prüfen und den Stand dokumentieren. Im Notfall den Dienst über Compose stoppen und den Gateway-Eintrag deaktivieren. DNS und Access geschützt lassen. Anträge und Verlauf für die Aufarbeitung erhalten.

## Tests

`npm ci --ignore-scripts` und `npm test` im Ordner `ops` testen die Zugriffskontrollen mit signierten Testtokens. Die weiteren Tests sind ausschließlich für eine leere, isolierte lokale Supabase-Instanz mit API-Port 57321, Datenbank-Port 57322 und aktivierter TOTP-Einrichtung und -Prüfung gedacht. Die Testdatenbank enthält nur synthetische Datensätze. Die Browserläufe ändern deren Bearbeitungsstände. Tests nacheinander ausführen.

1. In der Testinstanz erst `tests/fixture.sql`, dann `20261023230227_scoped_activity_reports.sql` und schließlich `20261215175358_jobbridge_staff_inbox.sql` mit `psql -v ON_ERROR_STOP=1` laden. Beide Migrationen liegen in `infrastructure/database/migrations`.
2. Den lokalen CLI-Status im Env-Format außerhalb des Repositories mit restriktiven Dateirechten speichern. Mit `node --env-file=/pfad/zur/lokalen.env tests/flow.mjs` die bestehenden Meldefunktionen, Rollen, TOTP, Konkurrenzfälle, Fachregeln und Widerrufe prüfen. Die lokalen Testkonten werden nur vom Testprogramm angelegt.
3. Für Browserläufe `PW` auf das installierte Playwright-Modul und `WK` auf ein privates temporäres Verzeichnis mit lokalem TLS-Testzertifikat `cert.pem` und `key.pem` setzen. `node --env-file=/pfad/zur/lokalen.env tests/browser.mjs` mit Chrome und danach mit `ENGINE=webkit` ausführen. Die Testidentität an der Zugangsgrenze existiert allein im Testprozess. Bilder enthalten fiktive Daten.
