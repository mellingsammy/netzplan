# Fahrplan

Was als Nächstes kommt und was schon erledigt ist. Seit Version 1.15 ist der Netzplan für einen eigenen
Proxmox-Container bzw. eine VM oder einen Linux-Server gedacht (nicht mehr für eine Synology als Installationsweg).

| # | Vorhaben | Stand |
|---|---|---|
| 1 | Scan-Skript von Bash auf Python (`tools/scan.py`) | ✓ erledigt (1.18.0) |
| 2 | Bessere Geräteerkennung: fping, arp-scan (automatisch nachinstalliert) | ✓ erledigt (1.18.0) |
| 2b | Switch-Ports per LLDP | offen – braucht Switches, die LLDP melden |
| 3 | Online-Verlauf je Gerät (letzte 7 Tage, Ausfälle) und Meldungen (neues Gerät im Netz, Gerät offline/wieder da) | ✓ erledigt (1.19.0) |
| 5 | Live-Aktualisierung statt regelmäßigem Nachfragen (Scan, Bearbeitungen anderer, Sicherung) | ✓ erledigt (1.20.0) |
| 6 | Sicherung zusätzlich auf eine Freigabe (SMB/NFS) – als Möglichkeit, standardmäßig aus | als Nächstes |
| 7 | Automatische Browser-Tests auf GitHub bei jedem Push | offen |
| 8 | HTTPS direkt im Container (ohne fremden Reverse Proxy) | offen |
| 9 | Daten in SQLite (zusammen mit dem Verlauf aus 3) | offen |
| 10 | Aufräumen: restliche Synology-Sonderfälle, große Einstellungsdatei aufteilen | offen |
| 4 | Anbindung an Home Assistant (Online-Status als Sensoren) | später |
