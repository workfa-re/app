# JobBridge-Anrufe betreiben

Web und iOS signalisieren Anrufe über dieselbe Job- oder Kontaktunterhaltung. Der Aufrufer wählt Audio oder Video. Die Serverfunktion prüft die Beteiligten, Schreibberechtigung, Sperren, Erreichbarkeit und laufende Anrufe. Bei einem Anruf vom iPhone kommen iOS-Installationen als Empfänger infrage. Ein Browser kann eine erreichbare App oder eine geöffnete Websitzung anrufen.

## Medienverbindung

Beide Clients holen die ICE-Konfiguration für den angenommenen Anruf mit `chat_rtc_ice`. Für Netze, die einen Relay benötigen, erwartet der Server in Supabase Vault `jobbridge_rtc_turn_urls` (kommagetrennte TURN-URLs) und `jobbridge_rtc_turn_secret` (das REST-Secret des Relays). Nur die beteiligten Geräte erhalten zeitlich begrenzte Zugangsdaten. Die Prüfung umfasst zwei externe Teilnehmer im Relay-only-Modus, beidseitig empfangene Medien und das Ende der Übertragung nach dem Auflegen.

## Eingehende Anrufe bei geschlossener iOS-App

Die App registriert ihre PushKit-Adresse beim Anmelden und entfernt sie beim Abmelden. Der Webserver braucht die Team-ID in `JOBBRIDGE_APNS_TEAM_ID`. Für jede eingesetzte APNs-Umgebung gehören der passende Schlüssel und seine ID in `JOBBRIDGE_APNS_SANDBOX_PRIVATE_KEY` und `JOBBRIDGE_APNS_SANDBOX_KEY_ID` beziehungsweise `JOBBRIDGE_APNS_PRODUCTION_PRIVATE_KEY` und `JOBBRIDGE_APNS_PRODUCTION_KEY_ID`. Der Topic lautet `me.rezan.jobbridge.voip`.

Der interne Aufruf von `/api/chat/voip` verwendet `JOBBRIDGE_VOIP_DISPATCH_SECRET` auf dem Webserver. Dieselbe Zeichenfolge steht in Vault unter `jobbridge_voip_dispatch_secret`. Dort enthält `jobbridge_voip_dispatch_url` die vollständige HTTPS-Adresse. Für die Zustellung muss die PostgreSQL-Erweiterung `pg_net` aktiviert sein. Die Einrichtung erfolgt in der Reihenfolge Webserver, APNs-Zugang, Vault-Ziel. Dadurch wird der Push-Empfang erst bei eingerichteter Zustellung als erreichbar gemeldet. Die Produktion benötigt einen Test mit gesperrtem iPhone und einem getrennten Anruferkonto.

## Prüfung und Wiederherstellung

Die SQL-Prüfungen `scripts/database/test-native-chat.sql`, `test-rtc-calls.sql` und `test-voip-delivery.sql` laufen in einer isolierten Datenbank. Die Fixtures werden zurückgerollt. Bei einer Störung der Pushzustellung lässt sich der Dispatch über den Vault-Eintrag für die Zieladresse deaktivieren. Die Echtzeit-Signalisierung für angemeldete, erreichbare Clients bleibt verfügbar.
