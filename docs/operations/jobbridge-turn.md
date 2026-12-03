# JobBridge TURN

Der eigene Relay läuft als `jobbridge-turn.service` auf `jobbridge-01`. Der Container verwendet das offizielle Image `coturn/coturn@sha256:ccdbc51e6f072130b0fc9eebda21f8d026d0a25581746c52557e887818011a3f`. Konfiguration und REST-Secret liegen unter `/etc/jobbridge-turn/`. Das Dienstkonto hat die UID 62170. Externe Peers können ausschließlich UDP-Medien weiterleiten. Private Netze, Multicast und andere UDP-Dienste auf der eigenen Adresse sind gesperrt. Der Relay begrenzt parallele Allocations und Bandbreite.

| Ziel auf 195.201.106.99 | Protokoll und Port |
| --- | --- |
| ICE-Listener | UDP 4480 und TCP 4480 |
| Relay-Medien | UDP 64160–64223 |

Die Host-Firewall enthält genau diese Eingangsregeln auf `eno1`. Zusätzlich muss die separate Hetzner-Robot-Firewall des Servers `workfare-01` dieselben drei Eingänge zulassen. Bestehende Regeln vor jeder Bearbeitung sichern und beibehalten. Die Ports 3478, 5349, 7881 und 7882 gehören zum separaten Konferenzdienst.

## Freigabe und Kontrolle

1. `systemctl is-active jobbridge-turn` und die Listener mit `ss -lntup` prüfen.
2. Von einem anderen Netz zwei WebRTC-Peers mit `iceTransportPolicy: "relay"` verbinden. Für UDP und TCP separat prüfen, dass beide ausgewählten Kandidaten den Typ `relay` haben und in beiden Richtungen Audiopakete sowie dekodierte Videoframes ankommen.
3. Erst danach dieselbe Authentifizierungszeichenfolge als `jobbridge_rtc_turn_secret` und die beiden mit Komma getrennten TURN-URLs als `jobbridge_rtc_turn_urls` in Supabase Vault setzen. Das Backend stellt berechtigten Anrufteilnehmern zeitlich begrenzte Zugangsdaten aus. Dauerhafte Zugangsdaten gehören ausschließlich in die geschützte Dienstkonfiguration und Vault.
4. Eine Prüfung über VPN, SSH-Portweiterleitung oder das interne Containernetz belegt nur den jeweils getesteten Pfad. TCP 4480 ist TURN über TCP. Für TURN über TLS braucht der Dienst einen passenden öffentlichen Hostnamen und ein gültiges Zertifikat.

Zum Abkoppeln zuerst die Relay-URLs in Vault deaktivieren. Danach ausschließlich `jobbridge-turn.service` stoppen und die drei benannten JobBridge-Regeln auf Server und bei Hetzner entfernen.
