# Netzplan – Einrichtung (Proxmox-Container oder Linux-Server)

## Inhalt
| Datei | Zweck |
|---|---|
| `index.php` | Einstieg: zeigt die Oberfläche nur nach Anmeldung |
| `oberflaeche.html` | Die Seite selbst (lädt Stil und Programmteile) – nie direkt aufrufbar |
| `anmelden.php` | Anmeldung (Passwort + Code-App), erstes Konto, Notfall-Zugang, Abmelden |
| `daten.php`, `bild.php` | Liefern Plan, Scan-Ergebnis, Backup-Status und Bilder – nur nach Anmeldung |
| `konten.php`, `_konto.php` | Konten, Rechte, Sitzungen |
| `passkey.php`, `_passkey.php` | Anmelden mit Passkey (nur HTTPS) |
| `daten/` | Konten, Sperren, Sitzungen und `netzplan.db` (SQLite: Änderungen am Plan und Anmeldungen für ein Jahr, Online-Verlauf für 90 Tage, gesehene Geräte) – gesperrt für den Browser |
| `werkzeuge.php` | Werkzeuge: Ping, Weg (Traceroute), DNS, Ports, Webseite, Aufwecken, öffentliche IP, Tempo (Recht „Werkzeuge“) |
| `netzplan.webmanifest` | Angaben, mit denen das Handy den Netzplan als App installiert |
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
Am einfachsten richtet das Proxmox-Skript alles ein (siehe README). Von Hand auf einem Linux-Server mit Apache und PHP:
1. `sudo php netzplan-installer-<Version>.php --ziel /var/www/html` – oder die Datei in den Web-Ordner legen.
2. **Schreibrechte:** `sudo chown -R www-data:www-data /var/www/html`.
3. Die Seite im Browser öffnen (bzw. `http://<Server>/netzplan-installer-<Version>.php` → **Installieren**).
   Der Installer entpackt alles, legt den Zugriffsschutz an (zunächst nur private Netze) und löscht sich danach selbst.
4. Der **Einrichtungsassistent** führt weiter: Server prüfen → neu anfangen oder **Sicherung einspielen** (Umzug mit
   Plan, Bildern, Konten) → erstes Konto mit zweitem Faktor → Name und Farbe → eigenes Netz und aus welchen Netzen der
   Netzplan erreichbar ist → Netzwerk-Scan einrichten (cron; beim Proxmox-Skript schon erledigt) → freiwillig: Datenquellen,
   Sicherung, Benachrichtigungen → Übersicht „Fertig“.

**Umziehen:** Im alten Netzplan unter ⚙ Einstellungen → Daten → „Sicherung herunterladen“ (Plan, Bilder, Konten,
Einstellungen, auf Wunsch die Passwörter der Datenquellen). Auf dem neuen Server im Assistenten „Sicherung einspielen“.

Voraussetzungen: PHP ab 8.1 mit json, session, mbstring, openssl; Apache mit `.htaccess` (bei nginx zeigt der
Assistent die nötigen Sperr-Regeln). `zlib` zum Einspielen einer `.tar.gz`-Sicherung (bei Debian/Ubuntu in PHP enthalten).
Windows-Server und Synology-NAS werden nicht mehr als Installationsweg unterstützt (bestehende Installationen laufen weiter).

**Automatisch:** unter ⚙ Einstellungen → Version & Update „Automatisch aktualisieren“ einschalten – das Server-Skript
(Netzwerk-Scan) prüft dann einmal am Tag zur gewählten Stunde GitHub und spielt neue Versionen ein (`tools/auto_update.py`)
– aber nur, wenn die automatischen Tests auf GitHub für genau diesen Stand bestanden sind.

**Zurück zu einer früheren Version:** ⚙ System → Version → „Zurückgehen“ (nur Admins; die letzten 5 Programmstände liegen in
`backups/`). Lässt sich die Oberfläche nicht mehr öffnen, als root an der Konsole:
`python3 /usr/local/lib/netzplan/tools/auto_update.py /var/www/html --zurueck`. Daten bleiben unverändert, die verlassene
Version wird nicht automatisch wieder eingespielt.

**Update:** am einfachsten unter ⚙ Einstellungen → Daten → „Update einspielen …“ die neue Installer-Datei auswählen
(der Server prüft sie, zeigt Version und Änderungen, nach Bestätigung wird eingespielt). Oder: die Datei in den Ordner
des bestehenden Netzplans legen, als Admin angemeldet im Browser aufrufen → „Update starten“. Plan, Bilder, Konten und Einstellungen bleiben; das bisherige Programm wird vorher in `backups/`
gesichert, nicht mehr benötigte Programmdateien werden entfernt.

## Sicherheit – wichtig
Der Plan verrät den kompletten Aufbau deines Netzes. Deshalb:
- **Lesen:** Der Ordner sollte nur aus dem LAN/VPN erreichbar sein. Die mitgelieferte `.htaccess` macht das,
  **wenn** Apache 2.4 läuft. Bei nginx gilt sie nicht – dann den Zugriff von außen in der Firewall sperren (oder nur
  über VPN aufrufen).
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

Einrichten (einmalig, beim Proxmox-Skript schon erledigt):
`echo '*/10 * * * * root bash /var/www/html/tools/netzplan_scan.sh >/dev/null 2>&1' | sudo tee /etc/cron.d/netzplan`

Test: `sudo bash /usr/local/lib/netzplan/tools/netzplan_scan.sh --zeigen`

### Zwei Teile: Oberfläche und root-Teil (seit 1.24)
Der Scan braucht root-Rechte. Damit jemand, der in die Weboberfläche einbricht, keine Datei austauschen kann, die danach
als root läuft, liegen die Server-Skripte als eigene Kopie außerhalb des Web-Ordners:

| Ort | Inhalt | gehört |
|---|---|---|
| Netzplan-Ordner (z. B. `/var/www/html`) | Oberfläche und alle Daten | Webserver |
| `/usr/local/lib/netzplan` (Verweis auf `…/netzplan-versionen/…`) | Kopie von `tools/`, nur diese läuft als root | root |
| `/etc/netzplan/root-teil.json`, `/var/lib/netzplan` | Ordner und Benutzer des Netzplans; Sperren und Merker | root |

- **Einrichtung** von selbst: durch das Proxmox-Skript bzw. beim ersten Scan (auch eine Cron-Zeile auf `tools/` im
  Web-Ordner wird dabei umgestellt). Auf einer NAS bleibt alles wie bisher.
- **Updates:** Die Oberfläche wird über den Browser aktualisiert, den root-Teil holt root danach selbst von GitHub
  (`auto_update.py --root`), nie aus dem Web-Ordner. Klappt das nicht, steht es unter ⚙ System → Version.
- **Ohne Internet** oder zum Reparieren, als root an der Konsole:
  `python3 /var/www/html/tools/root_teil.py --einrichten /var/www/html` (übernimmt die Skripte einmalig aus dem Web-Ordner).
- Datenquellen, Gerätenamen, Plan-Pflege und Mails laufen ohne root-Rechte; im Web-Ordner liest und schreibt root nur als
  Webserver-Benutzer (`gemeinsam.py`, `als_web`). **Neue Skripte müssen das genauso machen.**

„↻ Jetzt scannen“ (Seitenleiste, IP-Liste, ⚙ Scan & Geräte) startet sofort einen Lauf. Auf einem Server nur für den
Netzplan lässt sich unter ⚙ Scan & Geräte → „Wie oft“ jede Minute, alle 2, 5 oder 10 Minuten einstellen.

Nach jedem Lauf bleibt das Skript bis kurz vor dem nächsten wach (braucht `flock`, auf Debian und Ubuntu vorhanden) und erledigt Anforderungen aus dem Browser binnen Sekunden: „Ziel testen“, „Jetzt sichern“,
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
SNMP v2c funktioniert ohne Zusatzprogramme. SNMP v3 braucht `snmpwalk` (net-snmp) auf dem Server.
Neuen Quellentyp ergänzen: Feldbeschreibung in `SRC_TYPES` (js/81-einst-quellen.js) + Abfragefunktion in `TYPEN` (tools/quellen_abfrage.py).

Aufräumen: Unbekannte Geräte (nicht eingetragen), die länger als 30 Tage nicht mehr gesehen wurden,
verschwinden aus der IP-Liste und aus `tools/seen.tsv`. Die Zahl der Tage stellst du unter ⚙ Scan & Geräte
ein (0 = nie); „Jetzt aufräumen“ entfernt sofort alle, die gerade offline sind. Eingetragene Geräte werden nie automatisch entfernt.


Online-Verlauf: Der Scan merkt sich für jedes Gerät die Wechsel online/offline der letzten 14 Tage
(`daten/verlauf.php`). Das Gerätefenster zeigt die letzten 7 Tage als Raster (eine Zeile je Tag, ein Kästchen je
Stunde). Offline zählt erst nach zwei verpassten Läufen. Meldungen per Mail (⚙ Benachrichtigungen → Hinweise):
neues unbekanntes Gerät im Netz (standardmäßig aus) und – für Geräte mit „Mail, wenn offline“ (Gerätefenster,
Bearbeiten-Modus) – ausgefallen bzw. wieder da. Dazu Störungen im Hintergrund (`tools/stoerung.py`): Sicherung, Kopie
der Sicherung, automatisches Update, Server-Skripte, HTTPS-Zertifikat – erst wenn es eine Weile anhält, mit Erinnerung
alle 7 Tage und einer Mail, wenn es wieder klappt. Verschickt werden sie über `tools/meldung.php` (Kommandozeile).

## In einem anderen Netz einsetzen
Der Ordner lässt sich 1:1 auf einen anderen Webserver mit PHP kopieren (ohne `netzplan.json`,
`quellen-geheim.php`, `scan.json`, `backups/` und `tools/seen.tsv` – die sind nur für dieses Netz).
Beim ersten Öffnen erscheinen neutrale Beispieldaten; nach dem ersten Speichern gibt es die eigene `netzplan.json`.
Anpassen: Netze (Reiter „Netze“), Datenquellen (⚙ Einstellungen), erlaubte Netze (⚙ Einstellungen → Erreichbarkeit),
bei Apache die `.htaccess`, und den Scan als geplante Aufgabe einrichten (siehe oben).

## Backup
⚙ Einstellungen → Daten: Zielordner **auf dem Server** (z. B. `/var/backups/netzplan`, nicht im Web-Ordner),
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

## Home Assistant
⚙ Benachrichtigungen → Home Assistant (nur Admins): MQTT-Server (App „Mosquitto broker“ in Home Assistant), eigener
Home-Assistant-Benutzer für den Netzplan. Im Gerätefenster „In Home Assistant zeigen“ anhaken – das Gerät erscheint als
`binary_sensor.netzplan_…` („Erreichbar“). Gesendet wird nach jedem Scan von `tools/ha_mqtt.py` als Webserver-Benutzer
(Einstellungen `daten/ha.php`, Passwort `daten/ha-geheim.php`, Ergebnis `daten/ha-status.php`).

## Werkzeuge und App
- Reiter **Werkzeuge** (Admins und Konten mit dem Recht „Werkzeuge“). Ping, Weg (Traceroute), DNS, Ports, Webseite und Aufwecken laufen
  **auf dem Server**, zeigen also, was der Netzplan-Server erreicht. „Tempo“ misst zwischen dem eigenen Gerät und dem Server.
- **Öffentliche IP** fragt api.ipify.org (Ersatz: icanhazip.com), der Anbieter kommt per DNS von Team Cymru – erst beim Antippen.
- Aufwecken (Wake-on-LAN) erreicht nur Geräte im selben Netz wie der Server.
- **Als App am Handy:** den Netzplan über HTTPS in Chrome öffnen → Menü ⋮ → „Zum Startbildschirm hinzufügen“ → „Installieren“.
  Langes Drücken auf das Symbol bietet „Werkzeuge“ direkt an. Ohne HTTPS entsteht nur eine Verknüpfung.

## Konten und Anmeldung
Der Netzplan ist nur nach Anmeldung zu sehen. Jedes Konto braucht **Passwort und Code-App** (z. B. Google
Authenticator, Microsoft Authenticator, Bitwarden). Beim allerersten Aufruf legt man das erste Konto an – es ist Admin.
Weitere Konten und Rechte: ⚙ Einstellungen → **Konten** (nur Admin). Rechte: Ansehen (hat jedes Konto), Bearbeiten,
Einstellungen, Zugangsdaten der Datenquellen, Backup, Werkzeuge, Admin. Der Server prüft bei jedem Speichern, ob das Konto die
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
- **Zugang verloren?** Als root auf dem Server `python3 /usr/local/lib/netzplan/tools/notfall_zugang.py NAME` ausführen und mit dem
  Code unter `anmelden.php?notfall` ein neues Passwort setzen (die Seite gibt es nur, solange ein Code gültig ist; ein
  Link dorthin wird nirgends angezeigt). Andere Admins können ein Konto auch unter Konten zurücksetzen. `--entsperren` hebt Sperren auf.
- **Meldung „Die Kontendatei ist beschädigt“?** Dann sperrt der Netzplan die Anmeldung, statt ein neues erstes Konto
  anzubieten. `daten/konten.php` auf dem Server aus der letzten Sicherung (`netzplan-backup-….tar.gz`) zurückholen; sie
  muss dem Webserver gehören (meist `www-data`).
- Ist für eine Datenquelle oder die zusätzliche Kopie ein Passwort gespeichert, darf ihre Adresse nur ändern, wer das
  Recht „Zugangsdaten“ hat – das Passwort ginge sonst an die neue Adresse.
- Dateien wie `netzplan.json`, `scan.json` und die Ordner `daten/`, `bilder/`, `backups/`, `tools/` sind per `.htaccess`
  für den Browser gesperrt (Apache). Die Konten liegen zusätzlich in `.php`-Dateien mit Abbruch am Anfang.
- **HTTPS:** über einen Reverse Proxy (z. B. der NAS, Nginx Proxy Manager, Caddy), z. B. `https://netzplan.beispiel.de` →
  `http://<IP des Containers>/`, nur aus dem Heimnetz, mit internem DNS-Eintrag. Der Netzplan prüft die echte Absender-IP.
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
  als root aus (`tools/server_befehl.py`, nur „neustart“ oder „aus“). Auf einer NAS bewusst nicht möglich.
