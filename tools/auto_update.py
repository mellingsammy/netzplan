#!/usr/bin/env python3
"""
Updates des Netzplans von GitHub.

Läuft mit dem Netzwerk-Scan (als root) und hat zwei Aufgaben:
  1. Automatisch aktualisieren: nur, wenn das unter ⚙ Einstellungen → Version & Update eingeschaltet ist – einmal am Tag
     zur eingestellten Stunde. Bisheriges Programm nach backups/ sichern, neue Dateien schreiben, alte entfernen.
     Daten (Plan, Konten, Einstellungen, Bilder) werden nicht angefasst.
  2. root-Teil nachziehen (root_teil.py): Wurde die Oberfläche über den Browser aktualisiert, holt root seine Skripte
     selbst von GitHub. Was im Web-Ordner liegt, wird dafür nie verwendet – dort könnte es jemand verändert haben.

  python3 tools/auto_update.py <netzplan-ordner> [--jetzt | --root]
     --jetzt: sofort prüfen, Uhrzeit egal      --root: nur den root-Teil abgleichen
"""
import base64, gzip, hashlib, json, os, re, sys, time, urllib.request

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import gemeinsam as g   # noqa: E402
import root_teil        # noqa: E402

QUELLE = 'https://raw.githubusercontent.com/mellingsammy/netzplan/main'
API = 'https://api.github.com/repos/mellingsammy/netzplan/commits/main'
ABGLEICH = os.path.join(g.ZUSTAND, 'root-abgleich.json')


def laden(url, maximal=40_000_000):
    req = urllib.request.Request(url, headers={'User-Agent': 'Netzplan-Auto-Update'})
    with urllib.request.urlopen(req, timeout=60) as r:
        daten = r.read(maximal + 1)
    if len(daten) > maximal:
        raise RuntimeError('Antwort zu groß')
    return daten


def quelle():
    """neuester Stand über die Commit-Kennung – „main“ hält GitHub bis zu 5 Minuten zwischengespeichert"""
    try:
        sha = json.loads(laden(API, 2_000_000)).get('sha', '')
        if re.fullmatch(r'[0-9a-f]{40}', sha or ''):
            return 'https://raw.githubusercontent.com/mellingsammy/netzplan/' + sha
    except Exception:
        pass
    return QUELLE


def vers(v):
    try:
        return tuple(int(x) for x in str(v).split('.'))
    except ValueError:
        return (0,)


def version_auf_github(q):
    neu = str(json.loads(laden(q + '/version.json', 100_000)).get('version', ''))
    if not re.fullmatch(r'\d+\.\d+\.\d+', neu):
        raise RuntimeError('Versionsangabe auf GitHub nicht lesbar')
    return neu


def paket_lesen(roh, neu):
    """Installer-Datei prüfen und auspacken (ohne sie auszuführen) → (Paket-Infos, {Pfad: Inhalt})"""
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
    for pflicht in ('_konto.php', 'index.php', 'version.json', 'tools/scan.py'):
        if pflicht not in dateien:
            raise RuntimeError('Paket unvollständig')
    return paket, dateien


def web_einspielen(ordner, dateien, alt, neu):
    """Programm im Web-Ordner ersetzen (alles als Webserver-Benutzer) → Name der Programm-Sicherung"""
    installiert = g.lies_daten('installiert', {})
    with g.als_web():
        sicher = {}
        for rel in set(dateien) | {x for x in (installiert.get('dateien') or []) if isinstance(x, str) and '..' not in x}:
            f = os.path.join(ordner, rel)
            if os.path.isfile(f):
                sicher[rel] = base64.b64encode(open(f, 'rb').read()).decode()
        b = os.path.join(ordner, 'backups')
        os.makedirs(b, exist_ok=True)
        bname = 'backups/programm-%s-%s.json.gz' % (alt, time.strftime('%Y%m%d-%H%M%S'))
        g.schreibe_atomar(os.path.join(ordner, bname), gzip.compress(json.dumps({'version': alt, 'kodierung': 'roh', 'dateien': sicher}).encode(), 6))
        for x in sorted((os.path.join(b, x) for x in os.listdir(b) if x.startswith('programm-')), key=os.path.getmtime, reverse=True)[5:]:
            try:
                os.remove(x)
            except OSError:
                pass
        # Hilfsdateien (_*.php) zuerst, Einstiegsseiten zuletzt – sonst trifft eine neue Seite kurz auf eine alte Hilfsdatei
        rang = lambda r: (1 if not r.endswith('.php') or '/' in r else 0 if r.startswith('_') else 2, r)
        for rel in sorted(dateien, key=rang):
            p = os.path.join(ordner, rel)
            os.makedirs(os.path.dirname(p), exist_ok=True)
            g.schreibe_atomar(p, dateien[rel])
        for rel in installiert.get('dateien') or []:
            if isinstance(rel, str) and rel not in dateien and '..' not in rel and os.path.isfile(os.path.join(ordner, rel)):
                try:
                    os.remove(os.path.join(ordner, rel))
                except OSError:
                    pass
    g.schreibe_daten('installiert', {'version': neu, 'zeit': int(time.time()), 'dateien': sorted(dateien)})
    return bname


# ---------------------------------------------------------------- root-Teil
def abgleich_stand():
    try:
        with open(ABGLEICH, encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return {}


def root_abgleichen(ordner, sofort=False):
    """Ist die Oberfläche neuer als der root-Teil? Dann den neuesten Stand von GitHub holen (nie zurück auf einen älteren)"""
    if not g.ROOT_TEIL or os.geteuid() != 0:
        return 0
    hier = root_teil.version()
    web = str(g.lies_json(os.path.join(ordner, 'version.json'), {}).get('version') or '')
    st = abgleich_stand()
    if vers(web) <= vers(hier):
        if st.get('fehler'):
            g.schreibe_atomar(ABGLEICH, '{}')
        return 0
    if not sofort and time.time() - float(st.get('geprueft') or 0) < 600:
        return 0
    st = {'geprueft': time.time(), 'fehler': ''}
    g.schreibe_atomar(ABGLEICH, json.dumps(st))   # vor dem Versuch: hält auch bei einem Absturz die Pause ein
    try:
        q = quelle()
        neu = version_auf_github(q)
        if vers(neu) <= vers(hier):
            raise RuntimeError(f'Auf GitHub liegt keine neuere Version als {hier}')
        root_teil.installieren(paket_lesen(laden(q + '/dist/netzplan-installer.php'), neu)[1])
        print(f'Server-Skripte von {hier} auf {neu} aktualisiert.')
        return 0
    except Exception as e:
        st['fehler'] = str(e)[:300]
        print('Server-Skripte nicht aktualisiert:', e, file=sys.stderr)
        return 1
    finally:
        g.schreibe_atomar(ABGLEICH, json.dumps(st))


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return 1
    ordner = os.path.abspath(sys.argv[1])
    jetzt = '--jetzt' in sys.argv
    if ordner != g.ORDNER:
        print(f'Dieses Skript gehört zum Netzplan in {g.ORDNER}, nicht zu {ordner}.', file=sys.stderr)
        return 1
    if '--root' in sys.argv:
        return root_abgleichen(ordner, True)
    root_abgleichen(ordner)
    cfg = g.lies_daten('update', {})
    if not cfg.get('auto') and not jetzt:
        return 0
    status = g.lies_daten('update-status', {})
    t = time.localtime()
    if not jetzt and (t.tm_hour != int(cfg.get('stunde', 4)) or time.time() - float(status.get('geprueft', 0)) < 20 * 3600):
        return 0
    alt = str(g.lies_json(os.path.join(ordner, 'version.json'), {}).get('version') or '0')
    alt = alt if re.fullmatch(r'\d+(\.\d+)*', alt) else '0'
    status.update({'geprueft': time.time(), 'installiert': alt})
    try:
        q = quelle()
        neu = version_auf_github(q)
        status['neueste'] = neu
        if vers(neu) <= vers(alt):
            status.update({'ok': True, 'meldung': 'aktuell'})
            g.schreibe_daten('update-status', status)
            return 0
        paket, dateien = paket_lesen(laden(q + '/dist/netzplan-installer.php'), neu)
        if g.ROOT_TEIL and vers(neu) > vers(root_teil.version()):   # zuerst: klappt das nicht, bleibt alles beim alten Stand
            root_teil.installieren(dateien)
        bname = web_einspielen(ordner, dateien, alt, neu)
        status.update({'ok': True, 'meldung': 'aktualisiert', 'von': alt, 'nach': neu, 'zeit': time.time(), 'installiert': neu,
                       'aenderungen': [a for a in (paket.get('aenderungen') or []) if isinstance(a, str)][:8], 'sicherung': bname})
        g.schreibe_daten('update-status', status)
        print('Netzplan von %s auf %s aktualisiert.' % (alt, neu))
        return 0
    except Exception as e:
        status.update({'ok': False, 'meldung': 'fehler', 'fehler': str(e)[:300]})
        try:
            g.schreibe_daten('update-status', status)
        except Exception:
            pass
        print('Auto-Update fehlgeschlagen:', e, file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
