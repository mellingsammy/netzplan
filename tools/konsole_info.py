#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
konsole_info.py – Begrüßung in der Konsole eines Servers „nur für den Netzplan“ (Proxmox-Container/VM, Raspberry Pi).

Schreibt /etc/issue (vor der Anmeldung, z. B. in der Proxmox-Konsole) und /etc/motd (nach der Anmeldung):
Schriftzug, Adresse zum Öffnen im Browser, Version, Netzwerk-Scan, Einrichtung, Updates, Sicherung.
Aufgerufen beim Start (netzplan-konsole.service) und alle 10 Minuten vom Netzwerk-Scan; eingerichtet von
tools/eigener_server.sh. Ohne Argument wird die Übersicht nur ausgegeben (Befehl „netzplan-info“).
"""
import json, os, re, socket, subprocess, sys, time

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


# Farben (ANSI) – zeigt die Proxmox-Konsole, xterm.js, SSH-Programme und die Linux-Konsole an
F = {'logo': '\033[1;36m', 'fett': '\033[1m', 'adr': '\033[1;4;36m', 'ok': '\033[32m', 'offen': '\033[33m',
     'warn': '\033[1;31m', 'grau': '\033[2m', 'aus': '\033[0m'}


def zustand(text, art, farbe):
    zeichen = {'ok': '✓ ', 'offen': '• ', 'warn': '! '}[art]
    return (F[art] + zeichen + text + F['aus']) if farbe else zeichen + text


def zeilen(ip_text, farbe=True):
    c = (lambda k: F[k]) if farbe else (lambda k: '')
    v = lies_json(os.path.join(ORDNER, 'version.json'), {})
    version = v.get('version', '?')
    jetzt = time.time()
    scan = lies_json(os.path.join(ORDNER, 'scan.json'), {})
    sz = float(scan.get('zeit') or 0)
    if not sz:
        scan_t = zustand('noch nicht gelaufen – startet von selbst (alle 10 Minuten)', 'offen', farbe)
    elif jetzt - sz < 1800:
        scan_t = zustand(f'läuft · {len(scan.get("online") or [])} Geräte online · letzter Lauf {vor(jetzt - sz)}', 'ok', farbe)
    else:
        scan_t = zustand(f'seit {vor(jetzt - sz)[4:]} nicht mehr gelaufen', 'warn', farbe)
    konten = lies_daten('konten', {}).get('konten') or []
    einr = zustand(f'erledigt · {len(konten)} Konto' + ('' if len(konten) == 1 else 'en'), 'ok', farbe) if konten \
        else zustand('noch offen – die Adresse oben im Browser öffnen', 'offen', farbe)
    upd = lies_daten('update-status', {})
    auto = lies_daten('update', {}).get('auto')
    neu = upd.get('neueste')
    try:
        neuer = neu and tuple(map(int, neu.split('.'))) > tuple(map(int, version.split('.')))
    except Exception:
        neuer = False
    upd_t = zustand(f'Version {neu} verfügbar – im Netzplan unter Version & Update', 'offen', farbe) if neuer \
        else zustand('aktuell' + (' · automatisch eingeschaltet' if auto else ''), 'ok', farbe)
    bk = lies_json(os.path.join(ORDNER, 'backup-status.json'), {})
    ok = float(bk.get('letzte_ok') or 0)
    bk_t = zustand(f'letzte {vor(jetzt - ok)}', 'ok', farbe) if ok and jetzt - ok < 3 * 86400 else \
        zustand(f'letzte {vor(jetzt - ok)} – bitte prüfen', 'warn', farbe) if ok else \
        zustand('noch keine – im Netzplan unter Einstellungen → Sicherung', 'offen', farbe)
    g = c('grau'); a = c('aus')
    return [''] + [c('logo') + l + a for l in LOGO] + [
        '',
        f'  {c("fett")}Netzplan {version}{a} – läuft.',
        '',
        f'  {g}Im Browser öffnen:{a}  {c("adr")}{ip_text}{a}',
        '',
        f'  {g}Netzwerk-Scan:{a}      {scan_t}',
        f'  {g}Einrichtung:{a}        {einr}',
        f'  {g}Updates:{a}            {upd_t}',
        f'  {g}Sicherung:{a}          {bk_t}',
        '',
        f'  {g}Anmelden: Benutzer „root“ und das Root-Passwort vom Einrichten.{a}',
        '',
    ]


ANZEIGE = """#!/bin/bash
# Netzplan – Anzeige in der Konsole (wie bei Home Assistant): Übersicht bleibt stehen und wird alle 5 Sekunden neu
# gezeichnet – auch wer die Konsole später öffnet, sieht sie sofort. Enter → normale Anmeldung (Benutzer + Passwort).
# Gestartet von agetty (-n -l), ohne Anmeldung: deshalb keine Shell, Strg+C/Strg+Z/Strg+\\ wirken nicht.
trap '' INT TSTP QUIT
printf '\\033[?25l\\033[H\\033[2J'
while :; do
  BILD="$(/usr/bin/python3 @@ORDNER@@/tools/konsole_info.py --bildschirm 2>/dev/null)"
  [ -n "$BILD" ] || BILD="  Netzplan"
  printf '\\033[H%s\\n\\n  \\033[1;36mEnter\\033[0m drücken, um dich anzumelden.\\033[K\\033[J' "$BILD"
  read -r -s -t 5 _; rc=$?
  [ $rc = 0 ] && break
  [ $rc -gt 128 ] || sleep 5   # Konsole getrennt (Dateiende): nicht im Kreis laufen
done
printf '\\033[?25h\\033[H\\033[2J'
exec /bin/login
"""
ANZEIGE_PFAD = '/usr/local/bin/netzplan-anzeige'
GETTYS = ['container-getty@.service', 'console-getty.service', 'getty@.service']


def lauf(*befehl):
    try:
        return subprocess.run(list(befehl), capture_output=True, text=True, timeout=20).stdout
    except Exception:
        return ''


def anzeige_einrichten():
    """Konsole auf die stehende Anzeige umstellen (nur auf einem Server „nur für den Netzplan“, als root).
    Läuft bei jedem Scan mit – so bekommen auch schon eingerichtete Container die Anzeige mit dem Update."""
    if os.geteuid() != 0 or not os.path.isfile('/etc/netzplan/eigener-server') or not os.path.isdir('/run/systemd/system'):
        return
    inhalt = ANZEIGE.replace('@@ORDNER@@', ORDNER)
    try:
        alt = open(ANZEIGE_PFAD, encoding='utf-8').read()
    except OSError:
        alt = ''
    if alt != inhalt:
        with open(ANZEIGE_PFAD, 'w', encoding='utf-8') as f:
            f.write(inhalt)
    os.chmod(ANZEIGE_PFAD, 0o755)
    geaendert = False
    for unit in GETTYS:
        # Original-Unit direkt suchen (systemctl show liefert bei Vorlagen wie getty@.service nicht überall den Pfad)
        pfad = next((f'{d}/{unit}' for d in ('/usr/lib/systemd/system', '/lib/systemd/system') if os.path.isfile(f'{d}/{unit}')), '')
        if not pfad:
            continue
        zeilen_ = [l for l in open(pfad, encoding='utf-8').read().splitlines() if l.startswith('ExecStart=') and 'agetty' in l]
        if not zeilen_:
            continue
        ex = zeilen_[-1]
        ex = re.sub(r"\s-o\s+('[^']*'|\"[^\"]*\"|\S+)", '', ex)   # Anmelde-Optionen gehören zu /bin/login, nicht zur Anzeige
        ex = ex.replace('agetty ', f'agetty --noissue -n -l {ANZEIGE_PFAD} ', 1)
        ziel = f'/etc/systemd/system/{unit}.d/netzplan.conf'
        neu = f'# Netzplan: stehende Anzeige statt Anmeldezeile (tools/konsole_info.py)\n[Service]\nExecStart=\n{ex}\n'
        try:
            if open(ziel, encoding='utf-8').read() == neu:
                continue
        except OSError:
            pass
        os.makedirs(os.path.dirname(ziel), exist_ok=True)
        with open(ziel, 'w', encoding='utf-8') as f:
            f.write(neu)
        geaendert = True
    if geaendert:
        lauf('systemctl', 'daemon-reload')
        # sofort umstellen – aber nur, wenn gerade niemand angemeldet ist (sonst beim nächsten Abmelden)
        if not lauf('who').strip():
            for z in lauf('systemctl', 'list-units', '--type=service', '--state=active', '--plain', '--no-legend',
                          'container-getty@*', 'getty@*', 'console-getty.service').splitlines():
                if z.split():
                    lauf('systemctl', 'restart', z.split()[0])


AUFTRAG_PATH = '/etc/systemd/system/netzplan-auftrag.path'
AUFTRAG_SERVICE = '/etc/systemd/system/netzplan-auftrag.service'


def auftraege_einrichten():
    """Aufträge aus dem Browser sofort erledigen (nicht erst beim nächsten Scan): systemd beobachtet die Auftragsdateien"""
    if os.geteuid() != 0 or not os.path.isfile('/etc/netzplan/eigener-server') or not os.path.isdir('/run/systemd/system'):
        return
    pfad = (f'[Unit]\nDescription=Netzplan: Auftraege aus dem Browser sofort erledigen\n[Path]\n'
            f'PathExists={ORDNER}/backup-anfrage.json\nPathExists={ORDNER}/daten/scan-jetzt\nPathExists={ORDNER}/daten/https-anfrage.php\n[Install]\nWantedBy=multi-user.target\n')
    dienst = (f'[Unit]\nDescription=Netzplan: Auftrag aus dem Browser (Sicherung, Scan, HTTPS)\nStartLimitIntervalSec=0\n[Service]\n'
              f'Type=oneshot\nExecStart=/bin/bash {ORDNER}/tools/netzplan_scan.sh --auftrag\n')
    neu = False
    for ziel, inhalt in ((AUFTRAG_PATH, pfad), (AUFTRAG_SERVICE, dienst)):
        try:
            if open(ziel, encoding='utf-8').read() == inhalt:
                continue
        except OSError:
            pass
        with open(ziel, 'w', encoding='utf-8') as f:
            f.write(inhalt)
        neu = True
    if neu:
        lauf('systemctl', 'daemon-reload')
        lauf('systemctl', 'enable', '--now', 'netzplan-auftrag.path')
    elif lauf('systemctl', 'is-active', 'netzplan-auftrag.path').strip() != 'active':
        lauf('systemctl', 'restart', 'netzplan-auftrag.path')


def anzeige_entfernen():
    for unit in GETTYS:
        try:
            os.remove(f'/etc/systemd/system/{unit}.d/netzplan.conf')
        except OSError:
            pass
    try:
        os.remove(ANZEIGE_PFAD)
    except OSError:
        pass
    lauf('systemctl', 'disable', '--now', 'netzplan-auftrag.path')
    for d in (AUFTRAG_PATH, AUFTRAG_SERVICE):
        try:
            os.remove(d)
        except OSError:
            pass
    lauf('systemctl', 'daemon-reload')


def kurz(ip_text):
    """Nach der Anmeldung (/etc/motd): eine Zeile – die ausführliche Übersicht stand schon davor"""
    v = lies_json(os.path.join(ORDNER, 'version.json'), {}).get('version', '?')
    return f"\n  {F['fett']}Netzplan {v}{F['aus']} · {F['adr']}{ip_text}{F['aus']} · {F['grau']}Übersicht: netzplan-info{F['aus']}\n"


def main():
    ip = eigene_ip()
    adr = f'http://{ip}/' if ip else '(keine Adresse gefunden)'
    if len(sys.argv) > 1 and sys.argv[1] == '--bildschirm':
        print('\n'.join(l + '\033[K' for l in zeilen(adr)))
        return 0
    if len(sys.argv) > 1 and sys.argv[1] == '--pruefen':
        try:
            anzeige_einrichten()
        except Exception as e:
            print('Fehler beim Einrichten:', e)
        print('Anzeige-Programm:', 'da' if os.path.isfile(ANZEIGE_PFAD) else 'FEHLT')
        for unit in GETTYS:
            z = f'/etc/systemd/system/{unit}.d/netzplan.conf'
            print(f'{unit}:', 'umgestellt' if os.path.isfile(z) else 'nicht umgestellt')
        print('Laufende Anmeldungen:', ' '.join(l.split()[0] for l in lauf('systemctl', 'list-units', '--type=service', '--state=active',
              '--plain', '--no-legend', 'container-getty@*', 'getty@*', 'console-getty.service').splitlines() if l.split()) or 'keine')
        print('Angemeldet:', lauf('who').strip().replace('\n', ' | ') or 'niemand')
        return 0
    if len(sys.argv) > 1 and sys.argv[1] == '--entfernen':
        anzeige_entfernen()
        return 0
    if len(sys.argv) > 1 and sys.argv[1] == '--schreiben':
        # /etc/issue: agetty setzt für \4 die aktuelle IPv4-Adresse ein – stimmt also auch nach einem IP-Wechsel.
        # Alle anderen Backslashes (im Schriftzug) verdoppeln, sonst liest agetty sie als Platzhalter.
        issue = [l.replace('\\', '\\\\') for l in zeilen('@@IP@@')]
        issue = '\n'.join(l.replace('@@IP@@', 'http://\\4/') for l in issue) + '\n'
        try:
            alt = open('/etc/issue', encoding='utf-8').read()
        except OSError:
            alt = ''
        if issue != alt:
            with open('/etc/issue', 'w', encoding='utf-8') as f:
                f.write(issue)
            # wartende Anmeldungen zeigen den neuen Stand sofort (nicht erst nach dem nächsten Neustart)
            try:
                subprocess.run(['agetty', '--reload'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=5)
            except Exception:
                pass
        with open('/etc/motd', 'w', encoding='utf-8') as f:
            f.write(kurz(adr))
        for schritt in (anzeige_einrichten, auftraege_einrichten):
            try:
                schritt()
            except Exception:
                pass
        return 0
    print('\n'.join(zeilen(adr, sys.stdout.isatty())))
    return 0


if __name__ == '__main__':
    sys.exit(main())
