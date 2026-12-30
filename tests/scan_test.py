#!/usr/bin/env python3
"""
Test des Netzwerk-Scans (tools/scan.py) ohne echtes Netz: in einer Kopie des Ordners, mit einem nachgebauten
„ping“, der nur bestimmte Adressen beantwortet. Prüft Verlauf (seen.tsv), Online-Verlauf, Ausfall nach zwei
verpassten Läufen, Aufräumen und gültiges scan.json.
  python3 tests/scan_test.py
"""
import json, os, shutil, subprocess, sys, tempfile, time

QUELLE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FEHLER = []


def ok(bed, text):
    print(('✓ ' if bed else '✗ ') + text)
    if not bed:
        FEHLER.append(text)


with tempfile.TemporaryDirectory() as t:
    ziel = os.path.join(t, 'np')
    shutil.copytree(os.path.join(QUELLE, 'tools'), os.path.join(ziel, 'tools'))
    os.makedirs(os.path.join(ziel, 'daten'))
    for f in ('seen.tsv', 'oui.idx'):
        p = os.path.join(ziel, 'tools', f)
        if os.path.exists(p) and f == 'seen.tsv':
            os.remove(p)
    open(os.path.join(ziel, 'tools', 'oui.idx'), 'w').write('3C22FB\tApple, Inc.\n')   # nicht aus dem Internet laden
    json.dump({'meta': {'forgetDays': 30}, 'nets': [{'id': 'n', 'subnet': '127.0.0.0/29', 'scan': True}],
               'devices': [{'id': 'd', 'name': 'NAS', 'ip': '127.0.0.2'}]}, open(os.path.join(ziel, 'netzplan.json'), 'w'))
    bin_ = os.path.join(t, 'bin'); os.makedirs(bin_)
    liste = os.path.join(t, 'online')
    open(os.path.join(bin_, 'ping'), 'w').write(f'#!/bin/bash\nip="${{@: -1}}"; grep -qx "$ip" {liste}\n')
    os.chmod(os.path.join(bin_, 'ping'), 0o755)
    env = dict(os.environ, PATH=bin_ + ':' + os.environ['PATH'])
    env.pop('NP_SPERRE_WARTEN', None)

    def lauf(online):
        open(liste, 'w').write('\n'.join(online) + '\n')
        r = subprocess.run([sys.executable, os.path.join(ziel, 'tools', 'scan.py'), '--einmal'], env=env, stdin=subprocess.DEVNULL,
                           capture_output=True, text=True, timeout=120)
        ok(r.returncode == 0, f'Lauf mit {online} ohne Fehler {r.stderr[-300:] if r.returncode else ""}')
        return json.load(open(os.path.join(ziel, 'scan.json')))

    def verlauf():
        return json.loads(open(os.path.join(ziel, 'daten', 'verlauf.php')).read().split('\n', 1)[1])['geraete']

    s = lauf(['127.0.0.1', '127.0.0.2'])
    ok(sorted(e['ip'] for e in s['online']) == ['127.0.0.1', '127.0.0.2'], 'zwei Geräte online')
    ok(set(s) >= {'zeit', 'online', 'bekannt', 'netze', 'abstand', 'erkennung'}, 'scan.json hat alle Felder')
    time.sleep(1)
    lauf(['127.0.0.1'])
    ok(verlauf()['ip:127.0.0.2']['w'][-1][1] == 1, 'nach einem verpassten Lauf noch kein Ausfall')
    time.sleep(1)
    lauf(['127.0.0.1'])
    ok(verlauf()['ip:127.0.0.2']['w'][-1][1] == 0, 'nach zwei verpassten Läufen offline')
    time.sleep(1)
    s = lauf(['127.0.0.1', '127.0.0.2'])
    ok([x[1] for x in verlauf()['ip:127.0.0.2']['w']] == [1, 0, 1], 'wieder online: Wechsel 1 → 0 → 1')
    ok(any(b['ip'] == '127.0.0.2' for b in s['bekannt']), 'Verlauf in scan.json (bekannt)')
    # „Jetzt aufräumen“: alles, was offline ist, fällt weg – eingetragene Geräte bleiben
    p = json.load(open(os.path.join(ziel, 'netzplan.json')))
    lauf(['127.0.0.1', '127.0.0.3'])
    lauf(['127.0.0.1'])
    p['meta']['forgetBefore'] = int(time.time()) + 1
    json.dump(p, open(os.path.join(ziel, 'netzplan.json'), 'w'))
    time.sleep(2)
    s = lauf(['127.0.0.1'])
    ips = sorted(b['ip'] for b in s['bekannt'])
    ok('127.0.0.3' not in ips and '127.0.0.2' in ips, f'Aufräumen entfernt Unbekannte, behält Eingetragene ({ips})')

print(f'\n{len(FEHLER)} Fehler' if FEHLER else '\nAlles in Ordnung')
sys.exit(1 if FEHLER else 0)
