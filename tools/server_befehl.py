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
import os, subprocess, sys, time

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import gemeinsam as g   # noqa: E402


def main():
    d = g.lies_daten('server-befehl', None)
    g.weg('daten', 'server-befehl.php')   # immer entfernen – sonst würde der Systemdienst ständig neu auslösen
    if os.path.isfile('/etc/synoinfo.conf') or os.path.isdir('/etc/pve') or not g.eigener_server():   # NAS oder Proxmox-Server selbst: nie
        return 1
    art = d.get('art') if isinstance(d, dict) else None
    if art not in ('neustart', 'aus') or abs(time.time() - int(d.get('zeit') or 0)) > 300:
        return 1
    time.sleep(3)   # der Browser soll die Rückmeldung noch bekommen
    subprocess.run(['systemctl', 'reboot' if art == 'neustart' else 'poweroff'], check=False)
    return 0


if __name__ == '__main__':
    sys.exit(main())
