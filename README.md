# Netzplan

Ein selbst gehosteter, visueller Netzwerkplan für zu Hause und kleine Netze: Topologie, Grundriss, IP-Liste,
Netze/VLANs und Switch-Ports. Ein Skript auf dem Server sucht alle 10 Minuten nach Geräten. FRITZ!Box, UniFi
und SNMP-Geräte (Router, Firewalls, Switches) liefern Namen, MAC-Adressen und Online-Status dazu.

- Eigene Konten mit Rechten, zweiter Faktor Pflicht (Passkey oder Code-App)
- Mehrere Personen können gleichzeitig bearbeiten, Änderungen werden zusammengeführt
- Tägliche Sicherung auf dem Server, Wiederherstellen mit Auswahl
- Mail bei Anmeldung von einem neuen Gerät oder bei Sperren (Google-Konto oder SMTP)
- Einrichtungsassistent beim ersten Start, Updates direkt aus dem Netzplan
- Läuft nur im eigenen Netz – nicht für das offene Internet gedacht

Oberfläche auf Deutsch. Keine Datenbank nötig: PHP 8.1+, Apache, Python 3.

## Installation

### Proxmox VE (empfohlen, alles automatisch)

In Proxmox links den Server (Node) anklicken → **>_ Shell** → einfügen:

```bash
bash -c "$(wget -qLO - https://raw.githubusercontent.com/mellingsammy/netzplan/main/proxmox/netzplan.sh)"
```

Das Skript fragt, ob ein **Container (LXC)** oder eine **VM** angelegt werden soll, dazu ID, Name,
Root-Passwort, Netzwerk (feste IP oder DHCP, VLAN) und Speicher. Danach installiert es Apache, PHP, Python
und den Netzplan, richtet den Netzwerk-Scan ein und zeigt die Adresse, die du im Browser öffnest.
Dort führt der Einrichtungsassistent weiter.

> **Am einfachsten zum Durchklicken:** [`dist/Netzplan-Installation.html`](dist/Netzplan-Installation.html) herunterladen
> (auf der Seite „Download raw file“) und per Doppelklick im Browser öffnen. Sie führt Schritt für Schritt durch
> Synology, Proxmox, Linux und Umzug und enthält die Installer-Datei.

### Synology NAS

1. Paket-Zentrum: **Web Station** installieren. In der Web Station unter **Überblick** prüfen, dass „Apache HTTP Server 2.4“ und „PHP 8.2“ auf „Normal“ stehen.
2. File Station: in `web` → Erstellen → **Ordner erstellen** (z. B. `Netzplan`) → Eigenschaften → Berechtigung → Erstellen: Gruppe **http**, Zulassen, Anwenden auf Alle, **Lesen + Schreiben** → unten „Auf diesen Ordner, die Unterordner und Dateien anwenden“ → Speichern.
3. Web Station → **Skript-Spracheinstellungen** → PHP → Profil (z. B. „Default Profile“) bearbeiten → Erweiterungen: **curl** anhaken.
4. Web Station → **Webdienst** → Erstellen: „Website für native Skript-Sprachen“, PHP 8.2 + dieses PHP-Profil, Dokument-Root `web/Netzplan`, **HTTP-Backend-Server: Apache HTTP Server 2.4** (nicht Nginx). Frage nach der Leseberechtigung der HTTP-Gruppe mit OK bestätigen.
5. Web Station → **Webportal** → Erstellen → **Webdienstportal**: Dienst = der neue Webdienst, **Portbasiert**, Haken bei **HTTP** setzen und Port z. B. 7777 eintragen. Dann [`dist/netzplan-installer.php`](dist/netzplan-installer.php) herunterladen und in den Ordner kopieren.
6. Im Browser `http://<NAS>:<Port>/netzplan-installer.php` öffnen → **Installieren** → Einrichtungsassistent.

Der Assistent zeigt, wie du den Netzwerk-Scan im Aufgabenplaner einträgst.

### Anderer Linux-Server (Debian, Ubuntu, Raspberry Pi OS)

```bash
sudo apt install -y apache2 libapache2-mod-php php-curl php-mbstring python3 iputils-ping wget
sudo a2enmod headers rewrite
sudo sed -i '/<Directory \/var\/www\/>/,/<\/Directory>/ s/AllowOverride None/AllowOverride All/' /etc/apache2/apache2.conf
wget -O /tmp/netzplan-installer.php https://raw.githubusercontent.com/mellingsammy/netzplan/main/dist/netzplan-installer.php
sudo php /tmp/netzplan-installer.php --ziel /var/www/html
sudo chown -R www-data:www-data /var/www/html
echo '*/10 * * * * root bash /var/www/html/tools/netzplan_scan.sh >/dev/null 2>&1' | sudo tee /etc/cron.d/netzplan
sudo systemctl restart apache2
```

Dann `http://<Server>/` im Browser öffnen.

## Updates

Im Netzplan: **⚙ Einstellungen → Version & Update → Nach Updates suchen** – oder dort **Automatisch aktualisieren** einschalten, dann spielt der Server neue Versionen nachts selbst ein. Plan, Konten und Einstellungen
bleiben, das bisherige Programm wird vorher gesichert. Ohne Internet geht es mit „Update aus Datei“ und der
Installer-Datei aus `dist/`.

## Umziehen

Im alten Netzplan unter **Sicherung → Herunterladen** eine Sicherung holen, auf dem neuen Server installieren
und im Einrichtungsassistenten **Sicherung einspielen** wählen.

## Mehr

Ausführliche Beschreibung, Sicherheit und Notfall-Zugang: [LIESMICH.md](LIESMICH.md).

## Lizenz

[GNU AGPL-3.0](LICENSE). Enthält [PHPMailer](https://github.com/PHPMailer/PHPMailer) (LGPL-2.1, `lib/PHPMailer`).
