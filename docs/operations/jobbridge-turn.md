# JobBridge TURN

`jobbridge-turn.service` auf `jobbridge-01` stellt den Medien-Relay für WebRTC bereit. Er verwendet `coturn/coturn@sha256:ccdbc51e6f072130b0fc9eebda21f8d026d0a25581746c52557e887818011a3f`. Die Konfiguration und das REST-Secret liegen unter `/etc/jobbridge-turn/`. Das Dienstkonto hat die UID 62170. Coturn beschränkt Bandbreite und parallele Verbindungen und sperrt private Netze und Multicast. Eine zusätzliche Hostregel sperrt ausgehende Relays an andere lokale UDP-Dienste.

| Öffentlicher Eingang auf 195.201.106.99 | Ziel und Verwendung |
| --- | --- |
| UDP 64160 | `protect-host` leitet Pakete von `eno1` per `PREROUTING REDIRECT` an den lokalen TURN-Listener auf UDP 4480 weiter |
| TCP 4480 | TURN-Listener für Clients, die kein UDP verwenden können |
| UDP 64161–64223 | Medienports für authentifizierte Relay-Verbindungen |

Die Robot-Firewall von `workfare-01` erlaubt in der bestehenden IPv4-UDP-Regel Nr. 9 `3478,7882,64160-64223` und in der neuen IPv4-TCP-Regel Nr. 10 `4480`, jeweils an `195.201.106.99/32`. UFW erlaubt auf `eno1` für diese Zieladresse TCP und UDP 4480 sowie UDP 64160–64223. Die UDP-Freigabe auf Host-Port 4480 greift nach der Portumleitung. Der separate Konferenzdienst nutzt weiterhin seine eigenen Ports. Audiodaten und Video werden zwischen den WebRTC-Peers per DTLS-SRTP verschlüsselt. Der TCP-Listener bietet TURN/TCP. TURN/TLS auf Port 443 ist hier nicht eingerichtet.

## Betrieb und Prüfung

1. `systemctl is-active jobbridge-turn` und die Listener mit `ss -lntup` prüfen. `iptables -t nat -nvL PREROUTING` zeigt die Umleitung mit Kommentar `jobbridge-turn-udp`. Die zusätzliche Ausgangssperre trägt den Kommentar `jobbridge-turn-host`.
2. Von einem anderen Netz zwei WebRTC-Peers mit `iceTransportPolicy: "relay"` verbinden. Für UDP und TCP separat prüfen, dass beide ausgewählten Kandidaten den Typ `relay` haben und in beiden Richtungen Audiopakete und dekodierte Videoframes ankommen. Der externe Test am 3. Dezember 2026 bestätigte über UDP 11/10 Audiopakete und 4/3 Videoframes für die beiden Peers, über TCP 12/12 Audiopakete und 4/3 Videoframes.
3. In Vault enthält `jobbridge_rtc_turn_secret` das gemeinsam mit coturn verwendete REST-Secret. `jobbridge_rtc_turn_urls` enthält `turn:195.201.106.99:64160?transport=udp,turn:195.201.106.99:4480?transport=tcp`. `chat_rtc_ice` stellt berechtigten Teilnehmern aktiver Anrufe vorübergehende Zugangsdaten aus. Bei der Rotation den Schlüssel nur im geschützten Prozess verarbeiten und den HMAC-Abgleich zwischen Dienst und Vault wiederholen.

## Rücknahme

1. Die Ausgabe neuer Relay-Zugangsdaten durch Leeren von `jobbridge_rtc_turn_urls` in Vault beenden. Bestehende Anrufe vor der Abschaltung auslaufen lassen, sofern betrieblich möglich.
2. `systemctl disable --now jobbridge-turn` stoppt den Dienst. `ExecStopPost` entfernt ausschließlich die zugehörige Portumleitung und die UDP-Ausgangssperre.
3. In Hetzner Robot die IPv4-UDP-Zielports in Regel Nr. 9 wieder auf `3478,7882` setzen und die Regel `JobBridge TURN TCP` entfernen. Die vor dem Eingriff gesicherte Regelliste liegt auf dem Administrations-Mac unter `~/.local/state/jobbridge-turn/robot-3032145-before-turn-20261203.txt`.
4. Auf dem Host die drei UFW-Regeln mit Kommentar `JobBridge TURN listener` bzw. `JobBridge TURN media` für `eno1` und `195.201.106.99` entfernen. Danach die wirksame Liste in Robot und UFW mit dem gesicherten Stand vergleichen.
