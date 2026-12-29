#!/bin/bash
# Netzplan – diesen Server als „nur für den Netzplan“ markieren (z. B. ein eigener Proxmox-Container oder eine VM).
# Danach kann man ihn im Netzplan unter ⚙ Version & Update neu starten und herunterfahren (nur Admins).
#
#   sudo bash tools/eigener_server.sh          einschalten
#   sudo bash tools/eigener_server.sh --aus    wieder ausschalten
#
# Nicht auf einer NAS oder einem Server benutzen, der noch andere Aufgaben hat – Herunterfahren schaltet alles ab.
set -e
[ "$(id -u)" = 0 ] || { echo "Bitte mit sudo bzw. als root ausführen."; exit 1; }
ORDNER="$(cd "$(dirname "$0")/.." && pwd)"
if [ "$1" = "--aus" ]; then
  systemctl disable --now netzplan-befehl.path >/dev/null 2>&1 || true
  rm -f /etc/systemd/system/netzplan-befehl.path /etc/systemd/system/netzplan-befehl.service /etc/netzplan/eigener-server
  systemctl daemon-reload 2>/dev/null || true
  echo "Ausgeschaltet – der Netzplan kann diesen Server nicht mehr neu starten oder herunterfahren."; exit 0
fi
[ -f /etc/synoinfo.conf ] && { echo "Das ist eine Synology – dort schaltet Herunterfahren die ganze NAS ab. Abgebrochen."; exit 1; }
[ -d /etc/pve ] && { echo "Das ist der Proxmox-Server selbst – Herunterfahren würde alle VMs und Container mit abschalten. Den Netzplan bitte in einem eigenen Container oder einer VM betreiben (siehe ⚙ Installation). Abgebrochen."; exit 1; }
command -v systemctl >/dev/null || { echo "Ohne systemd geht das nicht."; exit 1; }
mkdir -p /etc/netzplan && echo "$ORDNER" > /etc/netzplan/eigener-server && chmod 644 /etc/netzplan/eigener-server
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
ExecStart=/usr/bin/python3 $ORDNER/tools/server_befehl.py
UNIT
systemctl daemon-reload && systemctl enable -q --now netzplan-befehl.path
echo "Eingeschaltet – im Netzplan unter ⚙ Version & Update gibt es jetzt „Server neu starten“ und „Herunterfahren“."
