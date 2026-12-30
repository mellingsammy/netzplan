# Netzplan – Einrichtung (Beispiel: Synology NAS)

## Inhalt
| Datei | Zweck |
|---|---|
| `index.php` | Einstieg: zeigt die Oberfläche nur nach Anmeldung |
| `oberflaeche.html` | Die Seite selbst (lädt Stil und Programmteile) – nie direkt aufrufbar |
| `anmelden.php` | Anmeldung (Passwort + Code-App), erstes Konto, Notfall-Zugang, Abmelden |
| `daten.php`, `bild.php` | Liefern Plan, Scan-Ergebnis, Backup-Status und Bilder – nur nach Anmeldung |
| `konten.php`, `_konto.php` | Konten, Rechte, Sitzungen |
| `passkey.php`, `_passkey.php` | Anmelden mit Passkey (nur HTTPS) |
| `daten/` | Konten, Anmelde-Protokoll, Sperren, Sitzungen – gesperrt für den Browser |
| `css/netzplan.css` | Gestaltung |
| `js/*.js` | Das Programm, aufgeteilt nach Themen (00 Grundlagen … 90 Start) |
| `tools/` | Scan (`netzplan_scan.sh`), Datenquellen (`quellen_abfrage.py`), Backup (`backup.py`) |
| `netzplan.json` | **Alle Daten** – Geräte, Verbindungen, Positionen, Verlauf |
| `save.php` | Speichert Änderungen aus dem Browser und nimmt Bilder an |
| `bilder/` | Hochgeladene Fotos, Grundrisse und Logo – nicht mehr benutzte Bilder werden beim Speichern gelöscht (in den Sicherungen bleiben sie) |
| `backups/` | Bei jedem Speichern wird die alte `netzplan.json` hier gesichert (die letzten 30, als `.php`, damit der Webserver sie nicht ausliefert) – für richtige Sicherungen siehe „Backup“ |
| `.htaccess` | Sperrt den Ordner für alles außer dem Heimnetz (nur bei Apache) |

## Einrichten (Installer-Datei)
Der Netzplan kommt als **eine Datei**: `netzplan-installer-<Version>.php` (im Netzplan unter ⚙ Einstellungen → Daten →
„Netzplan mitnehmen“ herunterladen – sie enthält das Programm, aber keine Daten).
1. Auf dem Server einen leeren Ordner im Web-Ordner anlegen (Synology: z. B. `web/netzplan`) und die Datei hineinlegen.
2. **Schreibrechte:** Der Webserver muss dort schreiben dürfen (Synology: File Station → Rechtsklick → Eigenschaften →
   Berechtigung → Benutzer **http** Lesen + Schreiben, für Unterordner übernehmen).
3. Die Datei im Browser öffnen, z. B. `http://<Server>/netzplan/netzplan-installer-1.0.0.php` → **Installieren**.
   Der Installer entpackt alles, legt den Zugriffsschutz an (zunächst nur private Netze) und löscht sich danach selbst.
4. Der **Einrichtungsassistent** führt weiter: Server prüfen → neu anfangen oder **Sicherung einspielen** (Umzug mit
   Plan, Bildern, Konten) → erstes Konto mit zweitem Faktor → Name und Farbe → eigenes Netz und aus welchen Netzen der
   Netzplan erreichbar ist → Netzwerk-Scan einrichten (Synology-Aufgabenplaner oder cron) → freiwillig: Datenquellen,
   Sicherung, Benachrichtigungen → Übersicht „Fertig“.

**Umziehen:** Im alten Netzplan unter ⚙ Einstellungen → Daten → „Sicherung herunterladen“ (Plan, Bilder, Konten,
Einstellungen, auf Wunsch die Passwörter der Datenquellen). Auf dem neuen Server im Assistenten „Sicherung einspielen“.

Voraussetzungen: PHP ab 8.1 mit json, session, mbstring, openssl; Apache mit `.htaccess` (bei nginx zeigt der
Assistent die nötigen Sperr-Regeln). `zlib` nur zum Einspielen einer `.tar.gz`-Sicherung (Synology: Web Station →
Skript-Spracheinstellungen → PHP-Profil → Erweiterungen). Windows-Server werden nicht unterstützt.

**Automatisch:** unter ⚙ Einstellungen → Version & Update „Automatisch aktualisieren“ einschalten – das Server-Skript
(Netzwerk-Scan) prüft dann einmal am Tag zur gewählten Stunde GitHub und spielt neue Versionen ein (`tools/auto_update.py`).

**Update:** am einfachsten unter ⚙ Einstellungen → Daten → „Update einspielen …“ die neue Installer-Datei auswählen
(der Server prüft sie, zeigt Version und Änderungen, nach Bestätigung wird eingespielt). Oder: die Datei in den Ordner
des bestehenden Netzplans legen, als Admin angemeldet im Browser aufrufen → „Update starten“. Plan, Bilder, Konten und Einstellungen bleiben; das bisherige Programm wird vorher in `backups/`
gesichert, nicht mehr benötigte Programmdateien werden entfernt.

## Sicherheit – wichtig
Der Plan verrät den kompletten Aufbau deines Netzes. Deshalb:
- **Lesen:** Der Ordner sollte nur aus dem LAN/VPN erreichbar sein. Die mitgelieferte `.htaccess` macht das,
  **wenn** die Web Station mit **Apache 2.4** läuft. Bei nginx gilt sie nicht – dann den Pfad im DSM-Reverse-Proxy
  bzw. in der Firewall für den Zugriff von außen sperren (oder nur über VPN aufrufen).
- **Schreiben:** `save.php` akzeptiert nur Anfragen aus den Netzen, die unter ⚙ Einstellungen → Erreichbarkeit →
  „Bearbeiten erlaubt aus“ angehakt sind (Standard: das oberste Netz unter „Netze“). Ein VPN-Netz, aus dem du
  unterwegs bearbeiten willst, als Netz anlegen und dort anhaken – oder fest in `save.php` (`$ALLOWED_NETS`)
  eintragen. Die `.htaccess` (nur Apache) enthält das Netz für den Lesezugriff fest – bei einem anderen
  Einsatzort dort anpassen.
- **Keine Passwörter** in Geräte-Notizen eintragen – dafür gibt es einen Passwort-Manager. (Passwörter der Datenquellen liegen getrennt in `quellen-geheim.php`.)

## Bedienung
- **Bearbeiten** oben rechts schaltet den Bearbeiten-Modus ein: Geräte verschieben, Felder ändern, Bilder hochladen.
- **Verbindung anlegen:** Gerät anklicken → „Verbindung ziehen …“ → Zielgerät anklicken. Danach Art (LAN/WLAN/virtuell/VPN),
  Ports und Kabel eintragen.
- Orange **?** = Verbindung ist noch ungeprüft. Die Startdaten sind teilweise geraten (welche VM auf welchem Host
  läuft, wie Laser/Scanner angebunden sind, Rolle der Fritzbox) – bitte durchgehen und „Geprüft“ anhaken.
- **Was fällt aus?** Gerät anklicken → zeigt alle Geräte, die ohne dieses Gerät nicht mehr erreichbar wären.
- **Grundriss:** Tab Grundriss → Bearbeiten → Bild hochladen (Foto einer Handskizze reicht) → Geräte platzieren.
- **Speichern** (oder Strg+S). Geht das nicht (z. B. Datei per Doppelklick geöffnet), wird `netzplan.json`
  heruntergeladen – die dann einfach in den Ordner legen. Ungespeicherte Änderungen werden außerdem im Browser
  zwischengespeichert und beim nächsten Öffnen angeboten.

## Netzwerk-Scan (Online-Status, unbekannte Geräte, DHCP)
Das Skript `tools/netzplan_scan.sh` pingt alle Adressen der Netze, die im Netzplan unter „Netze“
das Häkchen „Scan“ haben (ohne eingetragene Netze: das Netz des Servers), liest die MAC-Adressen
aus der ARP-Tabelle des Servers und die Hostnamen per DNS vom Router. Ergebnis: `scan.json`.
Der Netzplan zeigt damit grüne/graue Punkte, listet unbekannte Geräte in der IP-Liste und
passt IPs von DHCP-Geräten automatisch an (Wiedererkennung über die MAC-Adresse).
Das Nachziehen macht seit Dezember 2026 das Skript selbst (`tools/plan_pflege.py`, am Ende jedes Scans): IP per MAC,
fehlende MAC per IP, leeres Modell aus einer Datenquelle – auch wenn niemand den Netzplan offen hat. Es schreibt unter
derselben Sperre wie `save.php`, legt vorher eine Sicherung in `backups/` ab und trägt jede Änderung im Verlauf ein.
Offene Fenster übernehmen den neuen Stand automatisch bzw. führen ihn beim Speichern zusammen.

Einrichten (einmalig): Systemsteuerung → Aufgabenplaner → Erstellen → Geplante Aufgabe →
Benutzerdefiniertes Skript
- Allgemein: Name `Netzplan-Scan`, Benutzer **root**
- Zeitplan: Täglich, erste Ausführung 00:00, **Wiederholung alle 10 Minuten**, letzte 23:50
- Aufgabeneinstellungen → Benutzerdefiniertes Skript:
  `bash /volume1/web/Netzplan/tools/netzplan_scan.sh`

Test per SSH: `sudo bash /volume1/web/Netzplan/tools/netzplan_scan.sh --zeigen`

Nach jedem Lauf bleibt das Skript bis kurz vor dem nächsten wach (braucht `flock`, auf Synology, Debian und Ubuntu
vorhanden) und erledigt Anforderungen aus dem Browser binnen Sekunden: „Ziel testen“, „Jetzt sichern“,
Wiederherstellen, Neustart des Servers und das erste Abfragen einer neuen Datenquelle. Von Hand in der Konsole
gestartet, wartet es nicht.

Mehrere Netze/VLANs: Netze, in denen der Server selbst eine Adresse hat, werden vollständig erfasst
(mit MAC-Adresse). Andere Netze erreicht er nur über den Router bzw. die Firewall – dort muss Ping (ICMP)
vom Server in diese Netze erlaubt sein. Aus solchen Netzen kommen nur IP und Name,
keine MAC-Adressen. Größere Netze als /22 werden nur bis zur 1022. Adresse gescannt.

Datenquellen (⚙ Einstellungen → Datenquellen): FRITZ!Boxen, UniFi-Server und SNMP-Geräte (Router/Firewalls
wie Sophos oder LANCOM, managed Switches – gelesen wird die ARP-Tabelle), die der Scan bei jedem
Lauf nach ihren Geräten fragt (`tools/quellen_abfrage.py`). So kommen MAC-Adressen, Namen und
Online-Status auch aus Netzen hinter einem Router oder VPN-Tunnel (z. B. eines zweiten Standorts). Die Passwörter liegen
in `quellen-geheim.php` (nur für den Webserver-Benutzer lesbar, im Browser nicht abrufbar) – nicht in
netzplan.json. Bei einer Sicherung/einem Umzug diese Datei mitnehmen.
SNMP v2c funktioniert ohne Zusatzprogramme. SNMP v3 braucht `snmpwalk` (net-snmp) auf der NAS.
Neuen Quellentyp ergänzen: Feldbeschreibung in `SRC_TYPES` (js/85-einstellungen.js) + Abfragefunktion in `TYPEN` (tools/quellen_abfrage.py).

Aufräumen: Unbekannte Geräte (nicht eingetragen), die länger als 30 Tage nicht mehr gesehen wurden,
verschwinden aus der IP-Liste und aus `tools/seen.tsv`. Die Zahl der Tage stellst du in der IP-Liste
im Bearbeiten-Modus ein (0 = nie). Eingetragene Geräte werden nie automatisch entfernt.


## In einem anderen Netz einsetzen
Der Ordner lässt sich 1:1 auf einen anderen Webserver mit PHP kopieren (ohne `netzplan.json`,
`quellen-geheim.php`, `scan.json`, `backups/` und `tools/seen.tsv` – die sind nur für dieses Netz).
Beim ersten Öffnen erscheinen neutrale Beispieldaten; nach dem ersten Speichern gibt es die eigene `netzplan.json`.
Anpassen: Netze (Reiter „Netze“), Datenquellen (⚙ Einstellungen), erlaubte Netze (⚙ Einstellungen → Erreichbarkeit),
bei Apache die `.htaccess`, und den Scan als geplante Aufgabe einrichten (siehe oben).

## Backup
⚙ Einstellungen → Daten: Zielordner **auf dem Server** (z. B. `/volume1/Backup/Netzplan`, nicht im Web-Ordner),
„täglich ab … Uhr“, Anzahl der Versionen, „Passwörter der Datenquellen mitsichern“. Die Sicherung macht
`tools/backup.py`, das der Scan bei jedem Lauf aufruft – also auch, wenn kein PC an ist. „Jetzt sichern“ und
„Ziel testen“ werden beim nächsten Lauf (spätestens nach 10 Minuten) erledigt; das Ergebnis steht in den
Einstellungen und – bei Fehlern – unter „Zu erledigen“ in der Übersicht.
Wiederherstellen: ebenfalls unter ⚙ Einstellungen → Daten. Sicherung wählen, Teile ankreuzen (Plan-Daten, Bilder,
Passwörter, Programmdateien). Das Skript erledigt es beim nächsten Lauf und sichert vorher den aktuellen Stand.
Von Hand geht es auch: `netzplan-backup-….tar.gz` entpacken und den Inhalt des Ordners `netzplan` zurückkopieren.

## Nach Updates
Die Seite lädt Stil und Programmteile mit einer Versionsnummer (`?v=…` in `oberflaeche.html`). Wird etwas am Programm
geändert, diese Nummer erhöhen – sonst zeigt der Browser eventuell noch die alte Fassung (notfalls Strg+F5).
Bei jeder Änderung auch `version.json` hochzählen (Version, Datum, Änderungen) – daraus entsteht der Installer.

## Darstellung
⚙ Einstellungen → Darstellung: Hell/Dunkel/Automatisch (gilt pro Gerät/Browser), Hauptfarbe und Logo
(Kopfzeile, Browser-Tab, Ausdruck – gilt für alle). Die Anleitung zum Einrichten des Skripts steht unter
⚙ Einstellungen → Server-Skript.

## Konten und Anmeldung
Der Netzplan ist nur nach Anmeldung zu sehen. Jedes Konto braucht **Passwort und Code-App** (z. B. Google
Authenticator, Microsoft Authenticator, Bitwarden). Beim allerersten Aufruf legt man das erste Konto an – es ist Admin.
Weitere Konten und Rechte: ⚙ Einstellungen → **Konten** (nur Admin). Rechte: Ansehen (hat jedes Konto), Bearbeiten,
Einstellungen, Zugangsdaten der Datenquellen, Backup, Admin. Der Server prüft bei jedem Speichern, ob das Konto die
Änderung machen darf. „Bearbeiten erlaubt aus“ (welche Netze) gilt zusätzlich.

- Nach 30 Minuten ohne Aktivität wird man abgemeldet; „Angemeldet bleiben“ hält 30 Tage (Geräte unter „Mein Konto“).
- 5 Fehlversuche von einer IP bzw. 10 für ein Konto → 15 Minuten gesperrt. Protokoll unter Einstellungen → Konten.
  Für die Firewall-Adresse (`NP_GETEILTE_IPS` in `_konto.php`, z. B. wenn ein Gerät den Namen über das Internet auflöst)
  gilt nur die Sperre pro Konto, sonst würde ein Vertipper alle aussperren.
- Passwörter: mind. 12 Zeichen, Groß- und Kleinbuchstabe, Zahl, Sonderzeichen, nicht der Kontoname, nichts leicht zu
  Erratendes. Mehrere Code-Apps und Passkeys pro Konto möglich.
- **Anmeldung per QR-Code** (wie auf der Webseite): auf der Anmeldeseite „Mit dem Handy anmelden (QR-Code)“ aufklappen,
  mit dem angemeldeten Handy scannen (`qr.php`) und dort bestätigen. Kurz-Anmeldung: nur diese Browser-Sitzung, nach
  10 Minuten Pause bzw. spätestens nach 1 Stunde abgemeldet, unter „Mein Konto“ bzw. auf `qr.php` beendbar. Passwort,
  Passkeys, Code-Apps, Konten, Zugangsdaten und Wiederherstellen sind dabei gesperrt. Daten: `daten/qr.php`.
- **Hinweise per Mail** (wie auf der Webseite, ⚙ Einstellungen → Benachrichtigungen, nur Admin): bei Anmeldung von
  einem neuen Gerät (langlebiger Cookie `netzplan_geraet`, pro Konto gemerkt) und bei Sperre nach Fehlversuchen. Geht
  an die Admin-Adresse und an das betroffene Konto, wenn es unter „Mein Konto“ eine Adresse hat. Versand per SMTP mit
  PHPMailer (`lib/PHPMailer`, LGPL) – Anmeldung beim Mailserver per **Google-Konto (OAuth2)** wie auf der Webseite
  (`oauth.php`, Rücksprung-Adresse `https://<Name>/oauth.php` beim OAuth-Client in der Google Cloud Console eintragen;
  geht nur über die HTTPS-Adresse mit Namen) oder per Passwort/App-Passwort. Einstellungen samt Passwort, Client-Secret
  und Refresh Token in `daten/mail.php`; davon geht nichts an den Browser zurück. Die **Texte aller Mails** (Betreff,
  Überschrift, Einleitung, Hinweis, mit Platzhaltern wie `{{konto}}`) sind unter Benachrichtigungen bearbeitbar
  (`daten/mailvorlagen.php`, nur Abweichungen vom Standard). Klappt der Versand nicht, steht das im Anmeldeprotokoll.
- Vor Sicherheitsänderungen (Passkeys, Code-Apps, Passwort, Konten, Zugangsdaten, Backup wiederherstellen) fragt der
  Netzplan noch einmal nach Passkey oder Code; das gilt dann 5 Minuten.
- Vom Admin angelegte Konten (bzw. vom Admin gesetzte Passwörter) müssen beim ersten Anmelden ein eigenes Passwort
  festlegen – abschaltbar per Häkchen.
- **Zugang verloren?** Per SSH im Netzplan-Ordner `sudo python3 tools/notfall_zugang.py NAME` ausführen und mit dem
  Code unter `anmelden.php?notfall` ein neues Passwort setzen (die Seite gibt es nur, solange ein Code gültig ist; ein
  Link dorthin wird nirgends angezeigt). Andere Admins können ein Konto auch unter Konten zurücksetzen. `--entsperren` hebt Sperren auf.
- Dateien wie `netzplan.json`, `scan.json` und die Ordner `daten/`, `bilder/`, `backups/`, `tools/` sind per `.htaccess`
  für den Browser gesperrt (Web Station mit Apache). Die Konten liegen zusätzlich in `.php`-Dateien mit Abbruch am Anfang.
- **HTTPS:** über den Reverse Proxy der Synology, z. B. `https://netzplan.beispiel.de` → `http://localhost:7777`, mit
  Zugangskontrollprofil „nur Heimnetz“ und internem DNS-Eintrag auf die NAS. `.htaccess` lässt dafür auch 127.0.0.1 herein.
- **Passkeys** (nur über HTTPS): unter „Mein Konto“ hinzufügen; auf der Anmeldeseite „Mit Passkey anmelden“ ersetzt
  Passwort + Code. Admin-„Code-App zurücksetzen“ und der Notfall-Zugang entfernen auch die Passkeys des Kontos.

## Gleichzeitig arbeiten
Mehrere Personen (oder Fenster) können gleichzeitig bearbeiten. Jeder gespeicherte Stand bekommt eine Kennung
(`meta.rev`). Speichert jemand auf einem veralteten Stand, lehnt `save.php` ab (409), der Browser holt den neuen Stand
und führt beide zusammen – Gerät für Gerät, Feld für Feld. Nur wenn beide dasselbe Feld unterschiedlich geändert haben,
fragt er nach. Offene Fenster melden sich alle 20 Sekunden (`konten.php?aktion=anwesend`); im Bearbeiten-Modus steht
dann „✎ … bearbeitet gerade auch“. Ist hier nichts ungespeichert, wird ein neuerer Stand automatisch übernommen.

## Neu starten

- **Geräte** (nur Admins, mit Bestätigung): im Gerätefenster „Neu starten“ – für die FRITZ!Box selbst (über ihre
  Datenquelle, TR-064; der Benutzer braucht das Recht „FRITZ!Box Einstellungen“) und für Geräte, die ein UniFi-Server
  verwaltet (Access Points, Switches). Adresse und Zugangsdaten kommen immer aus der Datenquelle (`aktion.php`).
- **Server** (nur Admins): unter ⚙ Version & Update „Neu starten“ und „Herunterfahren“ – nur, wenn der Server allein für
  den Netzplan da ist. Das Proxmox-Skript richtet das ein; auf einem eigenen Linux-Server einmalig
  `sudo bash tools/eigener_server.sh` (rückgängig mit `--aus`). Ein kleiner Systemdienst führt die Anforderung sofort
  als root aus (`tools/server_befehl.py`, nur „neustart“ oder „aus“). Auf einer Synology bewusst nicht möglich.
