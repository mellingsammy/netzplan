#!/bin/bash
# netzplan_scan.sh – startet den Netzwerk-Scan (tools/scan.py).
#
# Läuft per Cron alle 10 Minuten als root (vom Proxmox-Skript eingerichtet) und als systemd-Auftrag
# („Jetzt scannen“, Sicherung, HTTPS – siehe tools/konsole_info.py):
#   bash /usr/local/lib/netzplan/tools/netzplan_scan.sh            regulärer Lauf
#   bash /usr/local/lib/netzplan/tools/netzplan_scan.sh --zeigen   einmal scannen und das Ergebnis anzeigen
#   bash /usr/local/lib/netzplan/tools/netzplan_scan.sh --auftrag  Aufträge aus dem Browser erledigen
# Dort liegt die Kopie für root (root_teil.py). Eine Cron-Zeile auf tools/ im Web-Ordner stellt sich beim ersten Lauf um.
#
# Diese Datei bleibt, damit vorhandene Cron-Zeilen und Dienste unverändert weiterlaufen. Die alte Bash-Fassung
# des Scans (bis 1.22) ist entfernt – der Scan braucht Python 3.
export PATH="/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH"
TOOLS="$(cd "$(dirname "$0")" && pwd)"
PY3="$(command -v python3)"
if [ -z "$PY3" ]; then
    echo "Netzplan: python3 fehlt – bitte installieren (apt install python3)." >&2
    exit 1
fi
exec "$PY3" "$TOOLS/scan.py" "$@"
