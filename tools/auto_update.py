#!/usr/bin/env python3
"""
Automatische Updates des Netzplans von GitHub.

Läuft mit dem Netzwerk-Scan (tools/netzplan_scan.sh, alle 10 Minuten, als root) und tut nur etwas, wenn
unter ⚙ Einstellungen → Version & Update „Automatisch aktualisieren“ eingeschaltet ist – dann einmal am Tag
zur eingestellten Stunde. Gibt es auf GitHub eine neuere Version, wird sie wie bei „Jetzt aktualisieren“
eingespielt: bisheriges Programm nach backups/ sichern, neue Dateien schreiben, alte entfernen.
Daten (Plan, Konten, Einstellungen, Bilder) werden nicht angefasst.

  python3 tools/auto_update.py <netzplan-ordner> [--jetzt]    --jetzt: sofort prüfen, Uhrzeit egal
"""
import base64, gzip, hashlib, json, os, re, sys, time, urllib.request

QUELLE = 'https://raw.githubusercontent.com/mellingsammy/netzplan/main'
API = 'https://api.github.com/repos/mellingsammy/netzplan/commits/main'


def quelle():
    """neuester Stand über die Commit-Kennung – „main“ hält GitHub bis zu 5 Minuten zwischengespeichert"""
    try:
        sha = json.loads(laden(API, 2_000_000)).get('sha', '')
        if re.fullmatch(r'[0-9a-f]{40}', sha or ''):
            return 'https://raw.githubusercontent.com/mellingsammy/netzplan/' + sha
    except Exception:
        pass
    return QUELLE
PHP_KOPF = '<?php http_response_code(404); exit; ?>\n'


def lies_daten(ordner, name):
    try:
        t = open(os.path.join(ordner, 'daten', name + '.php'), encoding='utf-8').read()
        return json.loads(t.split('\n', 1)[1]) if '\n' in t else {}
    except Exception:
        return {}


def schreibe(pfad, inhalt, besitzer):
    os.makedirs(os.path.dirname(pfad), exist_ok=True)
    tmp = pfad + '.au-%d.tmp' % os.getpid()
    with open(tmp, 'wb') as f:
        f.write(inhalt if isinstance(inhalt, bytes) else inhalt.encode('utf-8'))
    if besitzer:
        try: os.chown(tmp, *besitzer)
        except OSError: pass
    os.chmod(tmp, 0o644)
    os.replace(tmp, pfad)


def schreibe_daten(ordner, name, d, besitzer):
    p = os.path.join(ordner, 'daten', name + '.php')
    schreibe(p, PHP_KOPF + json.dumps(d, ensure_ascii=False, indent=1), besitzer)
    os.chmod(p, 0o640 if name != 'installiert' else 0o644)


def laden(url, maximal=40_000_000):
    req = urllib.request.Request(url, headers={'User-Agent': 'Netzplan-Auto-Update'})
    with urllib.request.urlopen(req, timeout=60) as r:
        daten = r.read(maximal + 1)
    if len(daten) > maximal:
        raise RuntimeError('Antwort zu groß')
    return daten


def vers(v):
    try: return tuple(int(x) for x in str(v).split('.'))
    except ValueError: return (0,)


def main():
    if len(sys.argv) < 2:
        print(__doc__); return 1
    ordner = os.path.abspath(sys.argv[1]); jetzt = '--jetzt' in sys.argv
    cfg = lies_daten(ordner, 'update')
    if not cfg.get('auto') and not jetzt:
        return 0
    status = lies_daten(ordner, 'update-status')
    stunde = int(cfg.get('stunde', 4))
    t = time.localtime()
    if not jetzt and (t.tm_hour != stunde or time.time() - float(status.get('geprueft', 0)) < 20 * 3600):
        return 0
    st = os.stat(ordner); besitzer = (st.st_uid, st.st_gid)
    try:
        besitzer = (os.stat(os.path.join(ordner, 'netzplan.json')).st_uid, os.stat(os.path.join(ordner, 'netzplan.json')).st_gid)
    except OSError:
        pass
    try:
        alt = json.load(open(os.path.join(ordner, 'version.json'), encoding='utf-8')).get('version', '0')
    except Exception:
        alt = '0'
    status.update({'geprueft': time.time(), 'installiert': alt})
    try:
        q = quelle()
        neu_info = json.loads(laden(q + '/version.json', 100_000))
        neu = str(neu_info.get('version', ''))
        if not re.fullmatch(r'\d+\.\d+\.\d+', neu):
            raise RuntimeError('Versionsangabe auf GitHub nicht lesbar')
        status['neueste'] = neu
        if vers(neu) <= vers(alt):
            status.update({'ok': True, 'meldung': 'aktuell'})
            schreibe_daten(ordner, 'update-status', status, besitzer); return 0
        roh = laden(q + '/dist/netzplan-installer.php')
        p = roh.find(b'__HALT_COMPILER();')
        if not roh.startswith(b'<?php') or p < 0:
            raise RuntimeError('Installer-Datei auf GitHub ist nicht lesbar')
        paket = json.loads(roh[p + 18:].lstrip())
        if str(paket.get('version')) != neu:
            raise RuntimeError('Installer und Versionsangabe passen nicht zusammen (%s / %s)' % (paket.get('version'), neu))
        gepackt = paket.get('kodierung', 'deflate') == 'deflate'
        dateien = {}
        for rel, b64 in (paket.get('dateien') or {}).items():
            if not rel or '..' in rel or rel.startswith('/') or '\\' in rel or '\0' in rel:
                raise RuntimeError('Ungültiger Dateiname im Paket: %s' % rel)
            inhalt = base64.b64decode(b64)
            if gepackt:
                import zlib
                inhalt = zlib.decompress(inhalt, -15)
            soll = (paket.get('sha256') or {}).get(rel)
            if soll and hashlib.sha256(inhalt).hexdigest() != soll:
                raise RuntimeError('Prüfsumme von %s stimmt nicht' % rel)
            dateien[rel] = inhalt
        for pflicht in ('_konto.php', 'index.php', 'version.json'):
            if pflicht not in dateien:
                raise RuntimeError('Paket unvollständig')
        # bisheriges Programm sichern
        installiert = lies_daten(ordner, 'installiert')
        sicher = {}
        for rel in set(dateien) | set(installiert.get('dateien') or []):
            f = os.path.join(ordner, rel)
            if os.path.isfile(f):
                sicher[rel] = base64.b64encode(open(f, 'rb').read()).decode()
        os.makedirs(os.path.join(ordner, 'backups'), exist_ok=True)
        bname = 'backups/programm-%s-%s.json.gz' % (alt, time.strftime('%Y%m%d-%H%M%S'))
        schreibe(os.path.join(ordner, bname), gzip.compress(json.dumps({'version': alt, 'kodierung': 'roh', 'dateien': sicher}).encode(), 6), besitzer)
        alle = sorted((os.path.join(ordner, 'backups', x) for x in os.listdir(os.path.join(ordner, 'backups')) if x.startswith('programm-')), key=os.path.getmtime, reverse=True)
        for x in alle[5:]:
            try: os.remove(x)
            except OSError: pass
        # schreiben, dann Altlasten entfernen
        # Hilfsdateien (_*.php) zuerst, Einstiegsseiten zuletzt – sonst trifft eine neue Seite kurz auf eine alte Hilfsdatei
        rang = lambda r: (1 if not r.endswith('.php') or '/' in r else 0 if r.startswith('_') else 2, r)
        for rel in sorted(dateien, key=rang):
            schreibe(os.path.join(ordner, rel), dateien[rel], besitzer)
        for rel in installiert.get('dateien') or []:
            if rel not in dateien and '..' not in rel and os.path.isfile(os.path.join(ordner, rel)):
                try: os.remove(os.path.join(ordner, rel))
                except OSError: pass
        schreibe_daten(ordner, 'installiert', {'version': neu, 'zeit': int(time.time()), 'dateien': sorted(dateien)}, besitzer)
        status.update({'ok': True, 'meldung': 'aktualisiert', 'von': alt, 'nach': neu, 'zeit': time.time(), 'installiert': neu,
                       'aenderungen': [a for a in (paket.get('aenderungen') or []) if isinstance(a, str)][:8], 'sicherung': bname})
        schreibe_daten(ordner, 'update-status', status, besitzer)
        print('Netzplan von %s auf %s aktualisiert.' % (alt, neu))
        return 0
    except Exception as e:
        status.update({'ok': False, 'meldung': 'fehler', 'fehler': str(e)[:300]})
        try: schreibe_daten(ordner, 'update-status', status, besitzer)
        except Exception: pass
        print('Auto-Update fehlgeschlagen:', e, file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
