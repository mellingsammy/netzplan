#!/usr/bin/env python3
"""
Netzplan – Plan nach jedem Scan selbst pflegen (läuft am Ende von netzplan_scan.sh, auch wenn niemand den
Netzplan im Browser offen hat):
  * IP per MAC nachziehen (DHCP hat eine neue Adresse vergeben)
  * fehlende MAC per IP ergänzen (wenn sie noch keinem anderen Anschluss gehört)
  * Modell einmalig aus einer Datenquelle eintragen, solange das Feld leer ist
Dieselben Regeln wie früher im Browser (js/20-daten.js). Jede Änderung steht im Verlauf.

Geschrieben wird unter derselben Sperre wie save.php (.netzplan.lock) und mit neuer Stand-Kennung (meta.rev):
Wer gerade im Browser bearbeitet, bekommt die Änderungen beim Speichern automatisch zusammengeführt.

Aufruf: plan_pflege.py ZIEL-ORDNER
"""
import datetime
import fcntl
import glob
import json
import os
import secrets
import sys
import time

BACKUPS_BEHALTEN = 30   # wie $KEEP_BACKUPS in save.php


def nmac(m):
    return str(m or '').strip().lower().replace('-', ':')


def anschluesse(d):
    """wie ifacesOf(): Hauptanschluss + weitere"""
    return [{'id': 'main', 'name': d.get('ifname') or '', 'ip': d.get('ip') or '', 'mac': d.get('mac') or '', '_ref': d}] + \
        [dict(x, _ref=x) for x in (d.get('extra') or []) if isinstance(x, dict)]


def if_name(d, i):
    if i.get('name'):
        return i['name']
    if i.get('id') == 'main':
        return 'Anschluss 1' if d.get('extra') else ''
    return 'Anschluss'


def eigner(pfad, st):
    try:
        os.chown(pfad, st.st_uid, st.st_gid)
    except OSError:
        pass


def jetzt_iso():
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')


def pflegen(plan, scan):
    online = [e for e in (scan.get('online') or []) if isinstance(e, dict)]
    info = [x for x in (scan.get('geraeteinfo') or []) if isinstance(x, dict)]
    quellen = {q.get('id'): q.get('name') for q in ((plan.get('meta') or {}).get('sources') or []) if isinstance(q, dict)}
    geraete = [d for d in (plan.get('devices') or []) if isinstance(d, dict)]
    log = []

    def alle_macs():
        return {nmac(i['mac']) for d in geraete for i in anschluesse(d) if nmac(i['mac'])}

    for d in geraete:
        for i in anschluesse(d):
            ziel = i['_ref']
            lab = f' ({if_name(d, i)})' if if_name(d, i) else ''
            m = nmac(i['mac'])
            if m:
                o = next((e for e in online if nmac(e.get('mac')) == m), None)
                if o and o.get('ip') and o['ip'] != i['ip']:
                    log.append(f"{d.get('name', '')}{lab}: IP {i['ip'] or '—'} → {o['ip']} (Scan/DHCP)")
                    ziel['ip'] = o['ip']
            elif i['ip']:
                o = next((e for e in online if e.get('ip') == i['ip'] and e.get('mac')), None)
                if o and nmac(o['mac']) not in alle_macs():
                    ziel['mac'] = nmac(o['mac'])
                    log.append(f"{d.get('name', '')}{lab}: MAC {nmac(o['mac'])} aus Scan übernommen")
        # Modell einmalig aus der Datenquelle – danach gehört das Feld dir
        if not d.get('model'):
            ifs = anschluesse(d)
            macs = {nmac(i['mac']) for i in ifs if nmac(i['mac'])}
            ips = {i['ip'] for i in ifs if i['ip']}
            treffer = [x for x in info if x.get('mac') and nmac(x['mac']) in macs] or [x for x in info if x.get('ip') and x['ip'] in ips]
            x = next((x for x in treffer if x.get('modell') and x.get('art') != 'controller'), None)
            if x:
                d['model'] = x['modell']
                log.append(f"{d.get('name', '')}: Modell {x['modell']} aus {quellen.get(x.get('quelle')) or 'Datenquelle'} übernommen")
    return log


def main():
    if len(sys.argv) < 2:
        print('Aufruf: plan_pflege.py ZIEL-ORDNER', file=sys.stderr)
        return 2
    ziel = sys.argv[1]
    datei = os.path.join(ziel, 'netzplan.json')
    try:
        scan = json.load(open(os.path.join(ziel, 'scan.json'), encoding='utf-8'))
    except Exception:
        return 0
    if not os.path.isfile(datei) or time.time() - float(scan.get('zeit') or 0) > 1800:
        return 0   # kein Plan oder alter Scan → nichts tun

    with open(os.path.join(ziel, '.netzplan.lock'), 'a') as sperre:
        fcntl.flock(sperre, fcntl.LOCK_EX)   # dieselbe Sperre wie save.php
        roh = open(datei, encoding='utf-8').read()
        try:
            plan = json.loads(roh)
        except Exception:
            return 0
        if not isinstance(plan, dict):
            return 0
        meldungen = pflegen(plan, scan)
        if not meldungen:
            return 0
        t = jetzt_iso()
        plan.setdefault('log', [])
        plan['log'] += [{'t': t, 'msg': m} for m in meldungen]
        plan['log'] = plan['log'][-500:]
        if not isinstance(plan.get('meta'), dict):
            plan['meta'] = {}
        plan['meta']['rev'] = secrets.token_hex(8)   # neuer Stand → Browser führen zusammen

        st = os.stat(datei)
        # Sicherung der bisherigen Version, wie save.php
        bdir = os.path.join(ziel, 'backups')
        os.makedirs(bdir, exist_ok=True)
        bak = os.path.join(bdir, 'netzplan-' + time.strftime('%Y%m%d-%H%M%S') + '.php')
        with open(bak, 'w', encoding='utf-8') as f:
            f.write('<?php http_response_code(404); exit; ?>\n' + roh)
        eigner(bak, st)
        alte = sorted(glob.glob(os.path.join(bdir, 'netzplan-*.json')) + glob.glob(os.path.join(bdir, 'netzplan-*.php')), key=os.path.basename)
        for p in alte[:max(0, len(alte) - BACKUPS_BEHALTEN)]:
            try:
                os.remove(p)
            except OSError:
                pass

        tmp = datei + '.pflege.tmp'
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump(plan, f, ensure_ascii=False, indent=4)
        eigner(tmp, st)       # Webserver muss die Datei weiter schreiben können
        os.chmod(tmp, st.st_mode & 0o7777)
        os.replace(tmp, datei)

    print(f'{len(meldungen)} Änderung(en):')
    for m in meldungen:
        print('  ' + m)
    return 0


if __name__ == '__main__':
    sys.exit(main())
