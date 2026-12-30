#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
konsole_info.py – Begrüßung in der Konsole eines Servers „nur für den Netzplan“ (Proxmox-Container/VM, Raspberry Pi).

Schreibt /etc/issue (vor der Anmeldung, z. B. in der Proxmox-Konsole) und /etc/motd (nach der Anmeldung):
Schriftzug, Adresse zum Öffnen im Browser, Version, Netzwerk-Scan, Einrichtung, Updates, Sicherung.
Aufgerufen beim Start (netzplan-konsole.service) und alle 10 Minuten vom Netzwerk-Scan; eingerichtet von
tools/eigener_server.sh. Ohne Argument wird die Übersicht nur ausgegeben (Befehl „netzplan-info“).
"""
import json, os, socket, sys, time

ORDNER = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

LOGO = [
    r"      [#]          _   _      _              _              ",
    r"       |          | \ | | ___| |_ _____ __ | | __ _ _ __    ",
    r"   +---+---+      |  \| |/ _ \ __|_  / '_ \| |/ _` | '_ \   ",
    r"   |       |      | |\  |  __/ |_ / /| |_) | | (_| | | | |  ",
    r"  [#]     [#]     |_| \_|\___|\__/___| .__/|_|\__,_|_| |_|  ",
    r"                                     |_|                    ",
]


def lies_json(pfad, std):
    try:
        with open(pfad, encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return std


def lies_daten(name, std):
    """daten/<name>.php: erste Zeile ist der PHP-Schutz, danach JSON"""
    try:
        with open(os.path.join(ORDNER, 'daten', name + '.php'), encoding='utf-8') as f:
            return json.loads(f.read().split('\n', 1)[1])
    except Exception:
        return std


def eigene_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(('192.0.2.1', 9))   # sendet nichts – nur, um die Adresse der Standard-Schnittstelle zu erfahren
        ip = s.getsockname()[0]
        s.close()
        return ip
    except OSError:
        return ''


def vor(sekunden):
    m = int(sekunden // 60)
    if m < 2:
        return 'gerade eben'
    if m < 60:
        return f'vor {m} Min.'
    if m < 1440:
        return f'vor {m // 60} Std.'
    return f'vor {m // 1440} Tagen'


def zeilen(ip_text):
    v = lies_json(os.path.join(ORDNER, 'version.json'), {})
    version = v.get('version', '?')
    jetzt = time.time()
    scan = lies_json(os.path.join(ORDNER, 'scan.json'), {})
    sz = float(scan.get('zeit') or 0)
    if not sz:
        scan_t = 'noch nicht gelaufen (startet alle 10 Minuten)'
    elif jetzt - sz < 1800:
        scan_t = f'läuft · letzter Lauf {vor(jetzt - sz)}'
    else:
        scan_t = f'!! seit {vor(jetzt - sz)[4:]} nicht mehr gelaufen'
    konten = lies_daten('konten', {}).get('konten') or []
    einr = f'erledigt · {len(konten)} Konto' + ('' if len(konten) == 1 else 'en') if konten else 'noch offen – die Adresse oben im Browser öffnen'
    upd = lies_daten('update-status', {})
    auto = lies_daten('update', {}).get('auto')
    neu = upd.get('neueste')
    try:
        neuer = neu and tuple(map(int, neu.split('.'))) > tuple(map(int, version.split('.')))
    except Exception:
        neuer = False
    upd_t = (f'Version {neu} verfügbar – im Netzplan unter Version & Update' if neuer else 'aktuell') + \
            (' · automatisch eingeschaltet' if auto else '')
    bk = lies_json(os.path.join(ORDNER, 'backup-status.json'), {})
    ok = float(bk.get('letzte_ok') or 0)
    bk_t = f'letzte {vor(jetzt - ok)}' if ok else 'noch keine – im Netzplan unter Einstellungen → Sicherung'
    z = [''] + LOGO + [
        '',
        f'  Netzplan {version} – läuft.',
        '',
        f'  Im Browser öffnen:  {ip_text}',
        '',
        f'  Netzwerk-Scan:      {scan_t}',
        f'  Einrichtung:        {einr}',
        f'  Updates:            {upd_t}',
        f'  Sicherung:          {bk_t}',
        '',
        '  Anmelden hier in der Konsole: Benutzer „root“ und das Root-Passwort,',
        '  das du beim Einrichten festgelegt hast. „netzplan-info“ zeigt diese Übersicht.',
        '',
    ]
    return z


def main():
    ip = eigene_ip()
    if len(sys.argv) > 1 and sys.argv[1] == '--schreiben':
        # /etc/issue: agetty setzt für \4 die aktuelle IPv4-Adresse ein – stimmt also auch nach einem IP-Wechsel.
        # Alle anderen Backslashes (im Schriftzug) verdoppeln, sonst liest agetty sie als Platzhalter.
        issue = [l.replace('\\', '\\\\') for l in zeilen('@@IP@@')]
        issue = [l.replace('@@IP@@', 'http://\\4/') for l in issue]
        with open('/etc/issue', 'w', encoding='utf-8') as f:
            f.write('\n'.join(issue) + '\n')
        with open('/etc/motd', 'w', encoding='utf-8') as f:
            f.write('\n'.join(zeilen(f'http://{ip}/' if ip else '(keine Adresse gefunden)')) + '\n')
        return 0
    print('\n'.join(zeilen(f'http://{ip}/' if ip else '(keine Adresse gefunden)')))
    return 0


if __name__ == '__main__':
    sys.exit(main())
