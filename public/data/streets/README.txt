Straßenverzeichnis für die Entfernungsschätzung in JobBridge

© OpenStreetMap-Mitwirkende, Stand 15. Dezember 2026.
https://www.openstreetmap.org/copyright
Diese separaten Datenbanken stehen unter der Open Database License (ODbL) 1.0.
https://opendatacommons.org/licenses/odbl/1-0/
Die frei abrufbaren Dateien Rheinbach.json und Bonn.json enthalten je Straße
den Namen und einen auf drei Nachkommastellen gerundeten Straßenpunkt (WGS 84).
Keine Hausnummern, Nutzerangaben oder Anschriften aus JobBridge.

Grundlage sind benannte Straßenabschnitte in den Gemeindegrenzen aus Overpass.
Für die Aktualisierung die jeweilige Fläche auswählen, z. B. area(3600062508)->.a
für Bonn oder area[name=Rheinbach][boundary=administrative][admin_level=8]->.a
für Rheinbach. Die folgende Auswahl mit "out tags center" als JSON exportieren.
way(area.a)[highway][name][highway!~"^(motorway|service|path|cycleway|track|footway|steps)$"];
Das Skript scripts/location/build-streets.mjs gruppiert nach Straßennamen und
wählt den Abschnitt nahe dem Median. Die Entfernung ist eine Näherung.
