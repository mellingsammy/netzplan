#!/bin/bash
# Netzplan – diesen Server als „nur für den Netzplan“ markieren (z. B. ein eigener Proxmox-Container oder eine VM).
# Danach kann man ihn im Netzplan unter ⚙ Version & Update neu starten und herunterfahren (nur Admins), und die
# Konsole zeigt beim Öffnen eine Begrüßung mit Adresse, Version und Zustand (wie bei Home Assistant).
#
#   sudo bash tools/eigener_server.sh          einschalten
#   sudo bash tools/eigener_server.sh --aus    wieder ausschalten
#
# Nicht auf einer NAS oder einem Server benutzen, der noch andere Aufgaben hat – Herunterfahren schaltet alles ab.
set -e
[ "$(id -u)" = 0 ] || { echo "Bitte mit sudo bzw. als root ausführen."; exit 1; }
HIER="$(cd "$(dirname "$0")" && pwd -P)"
case "$HIER" in
  /usr/local/lib/netzplan-versionen/*) ORDNER="$(python3 "$HIER/gemeinsam.py" --ordner)"; SKRIPTE=/usr/local/lib/netzplan/tools ;;
  *) ORDNER="$(cd "$HIER/.." && pwd)"; SKRIPTE="$ORDNER/tools" ;;
esac
[ -n "$ORDNER" ] || { echo "Netzplan-Ordner nicht gefunden."; exit 1; }
if [ "$1" = "--aus" ]; then
  systemctl disable --now netzplan-befehl.path >/dev/null 2>&1 || true
  python3 "$SKRIPTE/konsole_info.py" --entfernen 2>/dev/null || true   # Konsole wieder mit normaler Anmeldezeile
  systemctl disable netzplan-konsole.service >/dev/null 2>&1 || true
  rm -f /etc/systemd/system/netzplan-befehl.path /etc/systemd/system/netzplan-befehl.service /etc/netzplan/eigener-server \
        /etc/systemd/system/netzplan-konsole.service /usr/local/bin/netzplan-info
  printf 'Debian GNU/Linux \\n \\l\n\n' > /etc/issue; : > /etc/motd   # Begrüßung zurück auf Standard
  systemctl daemon-reload 2>/dev/null || true
  echo "Ausgeschaltet – der Netzplan kann diesen Server nicht mehr neu starten oder herunterfahren."; exit 0
fi
[ -f /etc/synoinfo.conf ] && { echo "Das ist eine Synology – dort schaltet Herunterfahren die ganze NAS ab. Abgebrochen."; exit 1; }
[ -d /etc/pve ] && { echo "Das ist der Proxmox-Server selbst – Herunterfahren würde alle VMs und Container mit abschalten. Den Netzplan bitte in einem eigenen Container oder einer VM betreiben (siehe ⚙ Installation). Abgebrochen."; exit 1; }
command -v systemctl >/dev/null || { echo "Ohne systemd geht das nicht."; exit 1; }
mkdir -p /etc/netzplan && echo "$ORDNER" > /etc/netzplan/eigener-server && chmod 644 /etc/netzplan/eigener-server
# Aus dem Web-Ordner gestartet: zuerst die eigene Kopie der Skripte für root anlegen – sie ruft dieses Skript dann selbst auf
if [ "$SKRIPTE" = "$ORDNER/tools" ] && python3 "$HIER/root_teil.py" --einrichten "$ORDNER"; then
  echo "Eingeschaltet – im Netzplan unter ⚙ System gibt es jetzt „Neu starten“ und „Herunterfahren“."; exit 0
fi
cat > /etc/systemd/system/netzplan-befehl.path <<UNIT
[Unit]
Description=Netzplan: Neustart/Herunterfahren auf Anforderung aus dem Browser
[Path]
PathExists=$ORDNER/daten/server-befehl.php
[Install]
WantedBy=multi-user.target
UNIT
cat > /etc/systemd/system/netzplan-befehl.service <<UNIT
[Unit]
Description=Netzplan: Server-Befehl ausführen
[Service]
Type=oneshot
ExecStart=/usr/bin/python3 $SKRIPTE/server_befehl.py
UNIT
# Begrüßung in der Konsole (wie bei Home Assistant): Adresse, Version, Scan, Einrichtung, Updates, Sicherung
cat > /etc/systemd/system/netzplan-konsole.service <<UNIT
[Unit]
Description=Netzplan: Begrüßung in der Konsole aktualisieren
After=network-online.target
Wants=network-online.target
[Service]
Type=oneshot
ExecStart=/usr/bin/python3 $SKRIPTE/konsole_info.py --schreiben
[Install]
WantedBy=multi-user.target
UNIT
printf '#!/bin/sh\nexec /usr/bin/python3 %s/konsole_info.py "$@"\n' "$SKRIPTE" > /usr/local/bin/netzplan-info && chmod 755 /usr/local/bin/netzplan-info
chmod -x /etc/update-motd.d/10-uname 2>/dev/null || true   # Debians Standardtext nach der Anmeldung weglassen
systemctl daemon-reload && systemctl enable -q --now netzplan-befehl.path && systemctl enable -q netzplan-konsole.service
python3 "$SKRIPTE/konsole_info.py" --schreiben || true
echo "Eingeschaltet – im Netzplan unter ⚙ Version & Update gibt es jetzt „Server neu starten“ und „Herunterfahren“; die Konsole zeigt eine Begrüßung mit der Adresse (netzplan-info)."
