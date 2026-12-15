# JobBridge TURN und Meetings

`jobbridge-turn.service` auf `jobbridge-01` stellt den Medien-Relay für WebRTC bereit. Er verwendet `coturn/coturn@sha256:ccdbc51e6f072130b0fc9eebda21f8d026d0a25581746c52557e887818011a3f`. Die Konfiguration und das REST-Secret liegen unter `/etc/jobbridge-turn/`. Das Dienstkonto hat die UID 62170. Coturn beschränkt Bandbreite und parallele Verbindungen und sperrt private Netze und Multicast. Eine zusätzliche Hostregel sperrt ausgehende Relays an andere lokale UDP-Dienste.

| Öffentlicher Eingang auf 195.201.106.99 | Ziel und Verwendung |
| --- | --- |
| UDP 64160 | `protect-host` leitet Pakete von `eno1` per `PREROUTING REDIRECT` an den lokalen TURN-Listener auf UDP 4480 weiter |
| TCP 4480 | TURN-Listener für Clients, die kein UDP verwenden können |
| UDP 64161–64222 | Medienports für authentifizierte TURN-Verbindungen |
| UDP 64223 | Multiplex-Port des JobBridge-Meetingservers für Audio, Video und Bildschirmfreigabe |

Die Robot-Firewall von `workfare-01` erlaubt in der bestehenden IPv4-UDP-Regel Nr. 9 `3478,7882,64160-64223` und in der neuen IPv4-TCP-Regel Nr. 10 `4480`, jeweils an `195.201.106.99/32`. UFW erlaubt auf `eno1` für diese Zieladresse TCP und UDP 4480 sowie UDP 64160–64223. Die UDP-Freigabe auf Host-Port 4480 greift nach der Portumleitung. Der JobBridge-Meetingserver verwendet den letzten Port der bereits freigegebenen UDP-Spanne. Der Konferenzdienst für rezan.me läuft unabhängig davon. Audiodaten und Video werden zwischen den WebRTC-Peers per DTLS-SRTP verschlüsselt. Der TCP-Listener bietet TURN/TCP. TURN/TLS auf Port 443 ist hier nicht eingerichtet.

## Betrieb und Prüfung

1. `systemctl is-active jobbridge-turn` und die Listener mit `ss -lntup` prüfen. `iptables -t nat -nvL PREROUTING` zeigt die Umleitung mit Kommentar `jobbridge-turn-udp`. Die zusätzliche Ausgangssperre trägt den Kommentar `jobbridge-turn-host`.
2. Von einem anderen Netz zwei WebRTC-Peers mit `iceTransportPolicy: "relay"` verbinden. Für UDP und TCP separat prüfen, dass beide ausgewählten Kandidaten den Typ `relay` haben und in beiden Richtungen Audiopakete und dekodierte Videoframes ankommen. Der externe Test am 3. Dezember 2026 bestätigte über UDP 11/10 Audiopakete und 4/3 Videoframes für die beiden Peers, über TCP 12/12 Audiopakete und 4/3 Videoframes.
3. In Vault enthält `jobbridge_rtc_turn_secret` das gemeinsam mit coturn verwendete REST-Secret. `jobbridge_rtc_turn_urls` enthält `turn:195.201.106.99:64160?transport=udp,turn:195.201.106.99:4480?transport=tcp`. `chat_rtc_ice` stellt berechtigten Teilnehmern aktiver Anrufe vorübergehende Zugangsdaten aus. Bei der Rotation den Schlüssel nur im geschützten Prozess verarbeiten und den HMAC-Abgleich zwischen Dienst und Vault wiederholen.

## JobBridge-Meetings auf jobbridge-01

`jobbridge-meet.service` betreibt einen separaten LiveKit-Container (Version 1.13.11) im `dokploy-network`. HTTPS und WebSocket auf `/rtc` und `/rtc/*` laufen über die Traefik-Datei `/etc/dokploy/traefik/dynamic/jobbridge-meet.yml`. Die Signalisierung neuer Gespräche läuft über `wss://my.jobbridge.app`. Die bisherige Route bleibt für bestehende Verbindungen und installierte App-Versionen direkt erreichbar. Die autorisierte Webanwendung verwendet für die Raumverwaltung intern `http://jobbridge-meet:7880`. Die Medienkonfiguration bindet UDP 64223 an das Gateway-Interface `eth1`. Die Docker-Firewallregel trägt den Kommentar `jobbridge-meet-sfu`.

Für den Wiederanlauf auf dem Host:

```sh
sudo systemctl daemon-reload
sudo systemctl start jobbridge-turn jobbridge-meet
sudo systemctl is-active jobbridge-turn jobbridge-meet
sudo docker inspect jobbridge-meet --format '{{.State.Status}}'
sudo iptables -vnL DOCKER-USER | grep jobbridge-meet-sfu
```

Extern liefert `https://my.jobbridge.app/rtc/validate` ohne Teilnehmerberechtigung HTTP 401. Die Dienstdatei, die Traefik-Vorlage und die geschützte Konfiguration liegen unter `/etc/jobbridge-meet/`. Die Hauptanwendung bezieht die vier Werte `JOBBRIDGE_LIVEKIT_URL`, `JOBBRIDGE_LIVEKIT_API_URL`, `JOBBRIDGE_LIVEKIT_API_KEY` und `JOBBRIDGE_LIVEKIT_API_SECRET` aus Dokploy. Bei einer TURN-Schlüsselrotation auch die geschützte Meetingkonfiguration aktualisieren.

Am 3. Dezember 2026 haben zwei synthetische Teilnehmer von außerhalb des Servers jeweils acht Sekunden lang gegenseitig Audio und Video dekodiert. Direkt kamen 73 und 73 Videoframes an, über erzwungenes JobBridge-TURN auf UDP 64160 waren es 80 und 81. Beide Testräume wurden anschließend gelöscht.

## Rücknahme

Solange JobBridge-Meetings laufen, müssen UDP 64223, die bestehende UDP-Freigabe und der verwendete TURN-Dienst verfügbar bleiben. Für eine vollständige Rücknahme zunächst die aktiven Meetingräume und Anrufe auslaufen lassen, die JobBridge-Meetingroute aus Traefik nehmen und `systemctl disable --now jobbridge-meet` ausführen. Die vorige TURN-Konfiguration liegt in `/etc/jobbridge-meet/turn-before.conf`; für einen isolierten Meeting-Rollback nach Freigabe des Ports mit Eigentümer `root:62170` und Modus `0440` wiederherstellen und TURN neu starten.


1. Die Ausgabe neuer Relay-Zugangsdaten durch Leeren von `jobbridge_rtc_turn_urls` in Vault beenden. Bestehende Anrufe vor der Abschaltung auslaufen lassen, sofern betrieblich möglich.
2. `systemctl disable --now jobbridge-turn` stoppt den Dienst. `ExecStopPost` entfernt ausschließlich die zugehörige Portumleitung und die UDP-Ausgangssperre.
3. In Hetzner Robot die IPv4-UDP-Zielports in Regel Nr. 9 wieder auf `3478,7882` setzen und die Regel `JobBridge TURN TCP` entfernen. Die vor dem Eingriff gesicherte Regelliste liegt auf dem Administrations-Mac unter `~/.local/state/jobbridge-turn/robot-3032145-before-turn-20261203.txt`.
4. Auf dem Host die drei UFW-Regeln mit Kommentar `JobBridge TURN listener` bzw. `JobBridge TURN media` für `eno1` und `195.201.106.99` entfernen. Danach die wirksame Liste in Robot und UFW mit dem gesicherten Stand vergleichen.
