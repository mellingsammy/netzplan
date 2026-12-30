# -*- coding: utf-8 -*-
"""
datenbank.py – Zugriff auf daten/netzplan.db für die Python-Skripte (Scan, Sicherung). Gegenstück zu _db.php.

Der Scan läuft als root, die Oberfläche als Webserver-Benutzer – beide schreiben in dieselbe Datei. Deshalb:
  • Journal-Modus DELETE (keine dauerhaften -wal/-shm-Dateien, die root gehören und dem Webserver den Zugriff sperren)
  • die Datenbank gehört demselben Benutzer wie netzplan.json, Rechte 660
  • Wartezeit 10 s, falls gerade die andere Seite schreibt
"""
import json, os, sqlite3, time

TOOLS = os.path.dirname(os.path.abspath(__file__))
LOG_TAGE = 365
ANMELDUNG_TAGE = 365


def pfad(ordner):
    return os.path.join(ordner, 'daten', 'netzplan.db')


def _besitzer(ordner, p):
    try:
        ref = os.stat(os.path.join(ordner, 'netzplan.json'))
        if os.stat(p).st_uid != ref.st_uid or os.stat(p).st_gid != ref.st_gid:
            os.chown(p, ref.st_uid, ref.st_gid)
        os.chmod(p, 0o660)
    except OSError:
        pass


def oeffnen(ordner):
    p = pfad(ordner)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    neu = not os.path.exists(p)
    db = sqlite3.connect(p, timeout=10, isolation_level=None)
    db.execute('PRAGMA journal_mode=DELETE')
    db.execute('PRAGMA busy_timeout=10000')
    db.executescript(open(os.path.join(TOOLS, 'schema.sql'), encoding='utf-8').read())
    if neu or os.geteuid() == 0:
        _besitzer(ordner, p)
    return db


class transaktion:
    """with transaktion(db): … – alles oder nichts, sofort mit Schreibsperre"""
    def __init__(self, db):
        self.db = db

    def __enter__(self):
        self.db.execute('BEGIN IMMEDIATE')
        return self.db

    def __exit__(self, typ, *_):
        self.db.execute('ROLLBACK' if typ else 'COMMIT')
        return False


# ---------- gesehen (früher tools/seen.tsv) ----------
def gesehen_laden(db, ordner):
    """{schlüssel: [ip, mac, name, zuerst, zuletzt]}; übernimmt beim ersten Mal tools/seen.tsv"""
    alt = os.path.join(TOOLS, 'seen.tsv')
    if os.path.isfile(alt):
        with transaktion(db):
            for z in open(alt, encoding='utf-8', errors='replace'):
                t = z.rstrip('\n').split('\t')
                if len(t) >= 6:
                    try:
                        db.execute('INSERT OR IGNORE INTO gesehen VALUES (?,?,?,?,?,?)', (t[0], t[1], t[2], t[3], int(t[4] or 0), int(t[5] or 0)))
                    except ValueError:
                        pass
        os.replace(alt, alt + '.alt')
    return {r[0]: [r[1], r[2], r[3], r[4], r[5]] for r in db.execute('SELECT schluessel, ip, mac, name, zuerst, zuletzt FROM gesehen')}


def gesehen_speichern(db, s):
    with transaktion(db):
        vorhanden = {r[0] for r in db.execute('SELECT schluessel FROM gesehen')}
        for k in vorhanden - set(s):
            db.execute('DELETE FROM gesehen WHERE schluessel=?', (k,))
        db.executemany('INSERT INTO gesehen VALUES (?,?,?,?,?,?) ON CONFLICT(schluessel) DO UPDATE SET ip=excluded.ip, mac=excluded.mac, '
                       'name=excluded.name, zuerst=excluded.zuerst, zuletzt=excluded.zuletzt',
                       [(k, e[0], e[1], e[2], e[3], e[4]) for k, e in s.items()])


# ---------- Online-Verlauf (früher daten/verlauf.php) ----------
def verlauf_laden(db, ordner):
    """gleiche Form wie früher: {'v':1, 'start', 'letzter', 'geraete': {k: {'w': [[t, 0|1] …], 'z', 'f', 'ip', 'n', 'gm', 'gs'}}}
    oder None, wenn es noch keinen Verlauf gibt. Übernimmt beim ersten Mal daten/verlauf.php."""
    alt = os.path.join(ordner, 'daten', 'verlauf.php')
    if os.path.isfile(alt):
        try:
            v = json.loads(open(alt, encoding='utf-8').read().split('\n', 1)[1])
        except Exception:
            v = None
        schon = db.execute("SELECT 1 FROM info WHERE k='vl_start'").fetchone()
        if isinstance(v, dict) and not schon:   # nur beim ersten Mal – eine alte Sicherung überschreibt den Verlauf nicht
            verlauf_speichern(db, v, {})
        os.replace(alt, alt + '.alt')
    info = dict(db.execute("SELECT k, v FROM info WHERE k IN ('vl_start', 'vl_letzter')").fetchall())
    if 'vl_start' not in info:
        return None
    g = {}
    for k, ip, n, z, f, gm, gs in db.execute('SELECT schluessel, ip, n, z, f, gm, gs FROM vl_geraet'):
        e = {'w': [], 'z': z, 'f': f, 'ip': ip, 'n': n}
        if gm:
            e['gm'], e['gs'] = gm, gs
        g[k] = e
    for k, t, an in db.execute('SELECT schluessel, t, an FROM vl_wechsel ORDER BY schluessel, t'):
        g.setdefault(k, {'w': [], 'z': 0, 'f': 0, 'ip': '', 'n': ''})['w'].append([t, an])
    return {'v': 1, 'start': int(info['vl_start']), 'letzter': int(info.get('vl_letzter') or 0), 'geraete': g}


def verlauf_speichern(db, v, vorher):
    """schreibt nur, was sich gegenüber „vorher“ (Ergebnis von verlauf_laden) geändert hat"""
    vg = (vorher or {}).get('geraete', {}) if isinstance(vorher, dict) else {}
    g = v.get('geraete', {})
    with transaktion(db):
        db.execute("INSERT OR REPLACE INTO info VALUES ('vl_start', ?)", (str(int(v.get('start') or time.time())),))
        db.execute("INSERT OR REPLACE INTO info VALUES ('vl_letzter', ?)", (str(int(v.get('letzter') or 0)),))
        for k in set(vg) - set(g):
            db.execute('DELETE FROM vl_geraet WHERE schluessel=?', (k,))
            db.execute('DELETE FROM vl_wechsel WHERE schluessel=?', (k,))
        for k, e in g.items():
            a = vg.get(k)
            kopf = (e.get('ip', ''), e.get('n', '') or '', int(e.get('z') or 0), int(e.get('f') or 0), e.get('gm'), e.get('gs'))
            if not a or kopf != (a.get('ip', ''), a.get('n', '') or '', int(a.get('z') or 0), int(a.get('f') or 0), a.get('gm'), a.get('gs')):
                db.execute('INSERT OR REPLACE INTO vl_geraet VALUES (?,?,?,?,?,?,?)', (k,) + kopf)
            w = [(int(t), int(an)) for t, an in e.get('w', [])]
            if not a or w != [(int(t), int(an)) for t, an in a.get('w', [])]:
                db.execute('DELETE FROM vl_wechsel WHERE schluessel=?', (k,))
                db.executemany('INSERT OR REPLACE INTO vl_wechsel VALUES (?,?,?)', [(k, t, an) for t, an in w])


# ---------- Änderungen am Plan ----------
def plan_log(db, eintraege):
    """[{'t': ISO-Zeit, 'msg': …, 'user': …}] eintragen (Doppelte werden übergangen), alte entfernen"""
    with transaktion(db):
        db.executemany('INSERT OR IGNORE INTO plan_log (t, msg, user) VALUES (?,?,?)',
                       [(str(e.get('t') or ''), str(e.get('msg') or ''), str(e.get('user') or '')) for e in eintraege if e.get('t') and e.get('msg')])
        grenze = time.strftime('%Y-%m-%dT%H:%M:%S', time.gmtime(time.time() - LOG_TAGE * 86400))
        db.execute('DELETE FROM plan_log WHERE t < ?', (grenze,))


def sicherungskopie(ordner, ziel):
    """einheitlicher Stand der Datenbank als Datei (für die Sicherung) – True, wenn es eine Datenbank gibt"""
    if not os.path.isfile(pfad(ordner)):
        return False
    quelle = sqlite3.connect(pfad(ordner), timeout=30)
    try:
        kopie = sqlite3.connect(ziel)
        with kopie:
            quelle.backup(kopie)
        kopie.close()
    finally:
        quelle.close()
    return True
