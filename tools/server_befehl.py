#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
server_befehl.py – Neustart oder Herunterfahren des Servers, angefordert aus dem Netzplan (⚙ Version & Update → Server).

Läuft als root, ausgelöst vom Systemdienst netzplan-befehl.path (sofort) bzw. vom Netzwerk-Scan (spätestens nach
10 Minuten). Tut nur etwas, wenn dieser Server mit tools/eigener_server.sh als „nur für den Netzplan“ markiert ist –
auf einer NAS, die auch anderes erledigt, bleibt der Befehl wirkungslos.

Die Anforderung (daten/server-befehl.php) schreibt der Webserver; hier wird nur „neustart“ oder „aus“ angenommen,
nichts anderes, und nur, wenn sie frisch ist (höchstens 5 Minuten alt).
"""
import json, os, subprocess, sys, time

ORDNER = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATEI = os.path.join(ORDNER, 'daten', 'server-befehl.php')
MARKE = '/etc/netzplan/eigener-server'


def main():
    try:
        fd = os.open(DATEI, os.O_RDONLY | os.O_NOFOLLOW)   # keinem untergeschobenen Verweis folgen
        try:
            raw = os.read(fd, 4096).decode('utf-8', 'replace')
        finally:
            os.close(fd)
    except OSError:
        return 0
    finally:
        try:
            os.remove(DATEI)   # immer entfernen – sonst würde der Systemdienst ständig neu auslösen
        except OSError:
            pass
    if os.path.isfile('/etc/synoinfo.conf') or os.path.isdir('/etc/pve'):   # NAS oder Proxmox-Server selbst: nie
        return 1
    try:
        if open(MARKE, encoding='utf-8').read().strip() != ORDNER:
            return 1
    except OSError:
        return 1
    try:
        d = json.loads(raw.split('\n', 1)[1])
    except Exception:
        return 1
    art = d.get('art') if isinstance(d, dict) else None
    if art not in ('neustart', 'aus') or abs(time.time() - int(d.get('zeit') or 0)) > 300:
        return 1
    time.sleep(3)   # der Browser soll die Rückmeldung noch bekommen
    subprocess.run(['systemctl', 'reboot' if art == 'neustart' else 'poweroff'], check=False)
    return 0


if __name__ == '__main__':
    sys.exit(main())
