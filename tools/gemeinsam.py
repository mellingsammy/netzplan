#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
gemeinsam.py – Grundlagen für alle Server-Skripte: Wo liegt was, und wer schreibt?

Der Netzplan besteht auf dem Server aus zwei Teilen:
  Web-Ordner   (z. B. /var/www/html)       Oberfläche und Daten – gehört dem Webserver-Benutzer
  root-Teil    /usr/local/lib/netzplan     Kopie von tools/, gehört root – nur diese Kopie läuft als root (root_teil.py)
So kann jemand, der in die Weboberfläche einbricht, keine Datei austauschen, die später als root ausgeführt wird.

Zweite Regel: Im Web-Ordner liest und schreibt root nie mit root-Rechten, sondern innerhalb von „with als_web():“
als Webserver-Benutzer. Untergeschobene Verweise (Symlinks) auf fremde Dateien laufen damit ins Leere.
In als_web() keine Programme starten – dafür gibt es web_kw().

Ohne root-Teil (alte Installationen, NAS, Tests) liegt alles wie früher im Web-Ordner.
  python3 gemeinsam.py --ordner      gibt den Web-Ordner aus (für eigener_server.sh)
"""
import contextlib, json, os, pwd, stat, sys, tempfile

FEST = '/usr/local/lib/netzplan'                       # Verweis auf den aktuellen Stand
VERSIONEN = '/usr/local/lib/netzplan-versionen'
CONF = '/etc/netzplan/root-teil.json'                  # {"ordner": Web-Ordner, "uid", "gid"} – gehört root
MARKE = '/etc/netzplan/eigener-server'
KOPF = '<?php http_response_code(404); exit; ?>\n'

TOOLS = os.path.dirname(os.path.realpath(__file__))
ROOT_TEIL = TOOLS.startswith(VERSIONEN + os.sep)


def conf():
    try:
        with open(CONF, encoding='utf-8') as f:
            c = json.load(f)
        return c if isinstance(c, dict) and c.get('ordner') and int(c.get('uid') or 0) > 0 else None
    except (OSError, ValueError, TypeError):
        return None


_C = conf() if ROOT_TEIL else None
if ROOT_TEIL and not _C:
    raise SystemExit(f'Netzplan: {CONF} fehlt oder ist unlesbar – im Web-Ordner „python3 tools/root_teil.py --einrichten <Web-Ordner>“ ausführen.')
ORDNER = _C['ordner'] if _C else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKRIPTE = FEST + '/tools' if ROOT_TEIL else TOOLS      # Pfad für Cron, Systemdienste und Anleitungen
ZUSTAND = '/var/lib/netzplan' if ROOT_TEIL else TOOLS  # Sperren, Merker, geladene Herstellerliste


def besitzer_ermitteln(ordner):
    """(uid, gid) des Webserver-Benutzers: wem der Plan bzw. der Ordner gehört"""
    for p in (os.path.join(ordner, 'netzplan.json'), ordner, os.path.join(ordner, '_konto.php')):
        try:
            st = os.lstat(p)
        except OSError:
            continue
        if st.st_uid != 0 and not stat.S_ISLNK(st.st_mode):
            gid = st.st_gid
            if gid == 0:   # Gruppe root (z. B. nach „chown www-data“ ohne Gruppe): Hauptgruppe des Benutzers nehmen
                try:
                    gid = pwd.getpwuid(st.st_uid).pw_gid
                except KeyError:
                    gid = st.st_uid
            return st.st_uid, gid
    return None


def web_benutzer():
    return (int(_C['uid']), int(_C['gid'])) if _C else besitzer_ermitteln(ORDNER)


@contextlib.contextmanager
def als_web():
    """Dateizugriffe im Web-Ordner als Webserver-Benutzer; danach wieder root. Verschachteln ist erlaubt."""
    u = web_benutzer() if os.geteuid() == 0 else None
    if not u:
        yield
        return
    gruppen, gid = os.getgroups(), os.getegid()
    os.setgroups([u[1]])
    os.setegid(u[1])
    os.seteuid(u[0])
    try:
        yield
    finally:
        os.seteuid(0)
        os.setegid(gid)
        os.setgroups(gruppen)


def web_kw():
    """Argumente für subprocess, damit ein Programm ganz als Webserver-Benutzer läuft (kein Weg zurück zu root)"""
    u = web_benutzer() if os.geteuid() == 0 else None
    return {'user': u[0], 'group': u[1], 'extra_groups': [u[1]], 'cwd': '/'} if u else {}


def schreibe_atomar(pfad, inhalt, modus=0o644):
    """Neue Datei mit zufälligem Namen im selben Ordner, dann umbenennen – folgt an dieser Stelle keinem Verweis"""
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(pfad), prefix='.tmp-', suffix='.tmp')
    try:
        with os.fdopen(fd, 'wb') as f:
            f.write(inhalt if isinstance(inhalt, bytes) else inhalt.encode('utf-8'))
            os.fchmod(f.fileno(), modus)
        os.replace(tmp, pfad)
    except BaseException:
        with contextlib.suppress(OSError):
            os.remove(tmp)
        raise


def lies_daten(name, std):
    """daten/<name>.php: erste Zeile PHP-Schutz, danach JSON"""
    try:
        with als_web(), open(os.path.join(ORDNER, 'daten', name + '.php'), encoding='utf-8') as f:
            return json.loads(f.read().split('\n', 1)[1])
    except Exception:
        return std


def schreibe_daten(name, d):
    with als_web():
        schreibe_atomar(os.path.join(ORDNER, 'daten', name + '.php'), KOPF + json.dumps(d, ensure_ascii=False, separators=(',', ':')), 0o640)


def lies_json(pfad, std):
    try:
        with als_web(), open(pfad, encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return std


def gibt_es(*teile):
    """Datei im Web-Ordner vorhanden?"""
    with als_web():
        return os.path.lexists(os.path.join(ORDNER, *teile))


def weg(*teile):
    """Datei im Web-Ordner entfernen (z. B. eine erledigte Anforderung aus dem Browser)"""
    with als_web(), contextlib.suppress(OSError):
        os.remove(os.path.join(ORDNER, *teile))


def eigener_server():
    try:
        with open(MARKE, encoding='utf-8') as f:
            return f.read().strip() == ORDNER
    except OSError:
        return False


if __name__ == '__main__' and '--ordner' in sys.argv:
    print(ORDNER)
