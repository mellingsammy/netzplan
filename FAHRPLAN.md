# Fahrplan

Was als Nächstes kommt und was schon erledigt ist. Seit Version 1.15 ist der Netzplan für einen eigenen
Proxmox-Container bzw. eine VM oder einen Linux-Server gedacht (nicht mehr für eine Synology als Installationsweg).

| # | Vorhaben | Stand |
|---|---|---|
| 1 | Scan-Skript von Bash auf Python (`tools/scan.py`) | ✓ erledigt (1.18.0) |
| 2 | Bessere Geräteerkennung: fping, arp-scan (automatisch nachinstalliert) | ✓ erledigt (1.18.0) |
| 2b | Switch-Ports per LLDP | später – erst wenn ein Switch da ist, der LLDP meldet (zum Testen) |
| 3 | Online-Verlauf je Gerät (letzte 7 Tage, Ausfälle) und Meldungen (neues Gerät im Netz, Gerät offline/wieder da) | ✓ erledigt (1.19.0) |
| 5 | Live-Aktualisierung statt regelmäßigem Nachfragen (Scan, Bearbeitungen anderer, Sicherung) | ✓ erledigt (1.20.0) |
| 6 | Sicherung zusätzlich auf eine SMB-Freigabe oder in einen zweiten Ordner (NFS: auf dem Proxmox-Host einbinden) – standardmäßig aus | ✓ erledigt (1.21.0) |
| 7 | Automatische Tests auf GitHub bei jedem Push (`.github/workflows/tests.yml`, `tests/`) | ✓ erledigt (1.21.0) |
| 8 | HTTPS direkt im Container (Let's Encrypt per DNS-Prüfung; `tools/https.py`) | ✓ erledigt (1.22.0); Anbieter wählbar seit 1.24.0: do.de, Cloudflare, Hetzner, IONOS, deSEC, DuckDNS |
| 9 | SQLite für das, was wächst: Plan-Protokoll, Anmeldungen, Online-Verlauf, gesehene Geräte (`daten/netzplan.db`, `_db.php`, `tools/datenbank.py`) – Plan, Konten, Einstellungen bleiben Dateien | ✓ erledigt (1.23.0) |
| 10 | Aufräumen: Synology-Sonderfälle, Einstellungsdatei aufgeteilt (js/81–85), alte Bash-Scan-Fassung entfernt | ✓ erledigt (1.23.1) |
| 11 | Schutz vor Planverlust bei Ladefehlern, beschädigte Kontendatei, Passwort-Ziele | ✓ erledigt (1.23.4) |
| 12 | root-Rechte trennen: eigene Kopie der Server-Skripte, im Web-Ordner nur als Webserver-Benutzer (`tools/gemeinsam.py`, `tools/root_teil.py`) | ✓ erledigt (1.24.0) |
| 13 | Mail bei Störungen: Sicherung, Kopie, Update, Zertifikat (`tools/stoerung.py`) | ✓ erledigt (1.25.0) |
| 14 | Werkzeuge: Ping, Weg, DNS, Ports, Webseite, Aufwecken, öffentliche IP, Tempo (`werkzeuge.php`, `js/89-werkzeuge.js`); am Handy als App installierbar | ✓ erledigt (1.26.0) |
| 15 | Zurück zu einer früheren Version, automatische Updates nur mit bestandenen Tests, Tests für gleichzeitiges Arbeiten | ✓ erledigt (1.27.0) |
| 4 | Anbindung an Home Assistant über MQTT (Mosquitto, Geräte per MQTT-Discovery) – nur Geräte mit Häkchen „In Home Assistant zeigen“ (Standard aus), keine unbekannten Geräte, kein Sammel-Sensor | als Nächstes (nach der HTTPS-Einrichtung) |
