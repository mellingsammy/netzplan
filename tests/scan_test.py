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
    # alte Dateien (bis 1.22): müssen in die Datenbank übernommen werden
    open(os.path.join(ziel, 'tools', 'seen.tsv'), 'w').write('aa:bb:cc:dd:ee:01\t127.0.0.5\taa:bb:cc:dd:ee:01\tAltgerät\t100\t%d\n' % int(time.time()))
    open(os.path.join(ziel, 'daten', 'verlauf.php'), 'w').write('<?php http_response_code(404); exit; ?>\n' + json.dumps(
        {'v': 1, 'start': 100, 'letzter': 100, 'geraete': {'aa:bb:cc:dd:ee:01': {'w': [[int(time.time()) - 3600, 1]], 'z': int(time.time()) - 600, 'f': 0, 'ip': '127.0.0.5', 'n': 'Altgerät'}}}))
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

    sys.path.insert(0, os.path.join(ziel, 'tools'))
    import datenbank

    def verlauf():
        db = datenbank.oeffnen(ziel)
        try:
            return datenbank.verlauf_laden(db, ziel)['geraete']
        finally:
            db.close()

    s = lauf(['127.0.0.1', '127.0.0.2'])
    ok(sorted(e['ip'] for e in s['online']) == ['127.0.0.1', '127.0.0.2'], 'zwei Geräte online')
    ok(os.path.isfile(os.path.join(ziel, 'daten', 'netzplan.db')) and not os.path.exists(os.path.join(ziel, 'tools', 'seen.tsv')), 'Verlauf in der Datenbank, keine seen.tsv')
    ok(any(b.get('name') == 'Altgerät' for b in s['bekannt']) and 'aa:bb:cc:dd:ee:01' in verlauf(), 'alte seen.tsv und verlauf.php übernommen')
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

# Nachbartabelle: alte (STALE) Einträge dürfen ein ausgeschaltetes Gerät nicht online halten
sys.path.insert(0, os.path.join(QUELLE, 'tools'))
import importlib.util
spec = importlib.util.spec_from_file_location('scanmod', os.path.join(QUELLE, 'tools', 'scan.py'))
scanmod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scanmod)
alle, frisch = scanmod.neigh_lesen(
    '192.168.1.1 dev eth0 lladdr aa:bb:cc:00:00:01 REACHABLE\n'
    '192.168.1.50 dev eth0 lladdr aa:bb:cc:00:00:50 STALE\n'
    '192.168.1.51 dev eth0 lladdr aa:bb:cc:00:00:51 DELAY\n'
    '192.168.1.52 dev eth0  FAILED\n'
    '192.168.1.53 dev eth0 lladdr aa:bb:cc:00:00:53 PERMANENT\n')
ok(sorted(frisch) == ['192.168.1.1', '192.168.1.53'], f'nur bestätigte Nachbarn zählen als online ({sorted(frisch)})')
ok('192.168.1.50' in alle and '192.168.1.52' not in alle, 'alte Einträge liefern weiter die MAC')

print(f'\n{len(FEHLER)} Fehler' if FEHLER else '\nAlles in Ordnung')
# danach Störungsmeldungen und der root-Teil (Letzterer läuft nur auf GitHub bzw. mit NP_ROOTTEST=1, braucht root)
rc = [subprocess.run([sys.executable, os.path.join(QUELLE, 'tests', x)]).returncode for x in ('stoerung_test.py', 'root_test.py')]
sys.exit(1 if FEHLER or any(rc) else 0)
