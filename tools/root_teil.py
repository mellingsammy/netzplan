#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
root_teil.py – legt die Server-Skripte als eigene Kopie für root ab: /usr/local/lib/netzplan (siehe gemeinsam.py).

Einmalig passiert das von selbst: beim ersten Scan nach dem Update auf 1.24 bzw. durch das Proxmox-Skript. Cron und
Systemdienste starten danach nur noch diese Kopie. Neue Stände holt root selbst von GitHub (auto_update.py), nie aus
dem Web-Ordner. Jeder Stand liegt in einem eigenen Ordner; umgeschaltet wird in einem Schritt über einen Verweis.

  sudo python3 tools/root_teil.py --einrichten /var/www/html     einrichten bzw. aus diesem Ordner neu aufbauen (ohne Internet)
"""
import fcntl, json, os, re, shutil, stat, subprocess, sys, tempfile

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import gemeinsam as g   # noqa: E402

CRON = '/etc/cron.d/netzplan'
BEHALTEN = 3


def version():
    """Version des eingerichteten root-Teils ('' = keiner)"""
    try:
        with open(g.FEST + '/version.json', encoding='utf-8') as f:
            return str(json.load(f).get('version') or '')
    except Exception:
        return ''


def installieren(dateien):
    """dateien {relativer Pfad: Inhalt} – nur tools/ und version.json werden übernommen. Erst prüfen, dann umschalten."""
    nehmen = {}
    for rel, inhalt in dateien.items():
        if rel != 'version.json' and not re.fullmatch(r'tools/[A-Za-z0-9_][A-Za-z0-9_.-]*', rel):
            continue
        nehmen[rel] = inhalt
    ver = str(json.loads(nehmen['version.json'])['version'])
    if not re.fullmatch(r'\d+\.\d+\.\d+', ver):
        raise RuntimeError('Versionsangabe nicht lesbar')
    os.makedirs(g.VERSIONEN, mode=0o755, exist_ok=True)
    neu = tempfile.mkdtemp(prefix=ver + '-', dir=g.VERSIONEN)
    try:
        os.mkdir(neu + '/tools')
        for rel, inhalt in nehmen.items():
            with open(os.path.join(neu, rel), 'wb') as f:
                f.write(inhalt)
            os.chmod(os.path.join(neu, rel), 0o644)
        os.chmod(neu + '/tools', 0o755)
        os.chmod(neu, 0o755)
        r = subprocess.run([sys.executable, neu + '/tools/scan.py', '--selbsttest'], capture_output=True, text=True, timeout=60, cwd='/')
        if r.returncode != 0 or 'bereit' not in r.stdout:
            raise RuntimeError('Selbsttest der neuen Skripte fehlgeschlagen: ' + (r.stderr.strip().splitlines() or ['unbekannt'])[-1][:200])
        tmp = f'{g.FEST}.neu-{os.getpid()}'
        if os.path.lexists(tmp):
            os.remove(tmp)
        os.symlink(neu, tmp)
        os.replace(tmp, g.FEST)
    except BaseException:
        shutil.rmtree(neu, ignore_errors=True)
        raise
    alle = sorted((os.path.join(g.VERSIONEN, x) for x in os.listdir(g.VERSIONEN)), key=os.path.getmtime, reverse=True)
    aktuell = os.path.realpath(g.FEST)
    for x in [x for x in alle if x != aktuell][BEHALTEN - 1:]:
        shutil.rmtree(x, ignore_errors=True)
    return ver


def dateien_aus(ordner):
    out = {}
    for rel in ['version.json'] + ['tools/' + x for x in sorted(os.listdir(os.path.join(ordner, 'tools')))]:
        if rel.endswith(('.tsv', '.alt', '.pyc', '.tmp', '.lock')) or os.path.basename(rel).startswith('.'):
            continue
        if not stat.S_ISREG(os.lstat(os.path.join(ordner, rel)).st_mode):   # z. B. __pycache__
            continue
        with os.fdopen(os.open(os.path.join(ordner, rel), os.O_RDONLY | os.O_NOFOLLOW), 'rb') as f:
            out[rel] = f.read()
    return out


def besitz_richten(ordner, uid, gid):
    """Frühere Scans liefen ganz als root und haben Dateien im Web-Ordner hinterlassen, die root gehören: übergeben.
    Arbeitet über geöffnete Ordner und folgt keinen Verweisen."""
    for _, unter, namen, fd in os.fwalk(ordner, follow_symlinks=False):
        for n in unter + namen:
            try:
                st = os.stat(n, dir_fd=fd, follow_symlinks=False)
                if st.st_uid == 0 and (stat.S_ISDIR(st.st_mode) or (stat.S_ISREG(st.st_mode) and st.st_nlink == 1)):
                    os.chown(n, uid, gid, dir_fd=fd, follow_symlinks=False)
            except OSError:
                pass


def cron_umstellen(ordner):
    try:
        with open(CRON, encoding='utf-8') as f:
            alt = f.read()
    except OSError:
        return
    neu = alt.replace(f'{ordner}/tools/netzplan_scan.sh', f'{g.FEST}/tools/netzplan_scan.sh')
    if neu != alt:
        with open(CRON, 'w', encoding='utf-8') as f:
            f.write(neu)


def marke_passt(ordner):
    try:
        with open(g.MARKE, encoding='utf-8') as f:
            return f.read().strip() == ordner
    except OSError:
        return False


def einrichten(ordner):
    ordner = os.path.abspath(ordner)
    if os.geteuid() != 0:
        raise RuntimeError('Bitte mit sudo bzw. als root ausführen.')
    if os.path.isfile('/etc/synoinfo.conf') or os.path.isdir('/etc/pve'):
        raise RuntimeError('Auf einer NAS oder dem Proxmox-Server selbst nicht vorgesehen.')
    if not os.path.isfile(os.path.join(ordner, '_konto.php')):
        raise RuntimeError(f'In {ordner} liegt kein Netzplan.')
    u = g.besitzer_ermitteln(ordner)
    if not u:
        raise RuntimeError(f'Der Ordner {ordner} gehört root – er muss dem Webserver gehören (sudo chown -R www-data:www-data {ordner}).')
    os.makedirs(os.path.dirname(g.CONF), mode=0o755, exist_ok=True)
    os.makedirs('/var/lib/netzplan', mode=0o755, exist_ok=True)
    g.schreibe_atomar(g.CONF, json.dumps({'ordner': ordner, 'uid': u[0], 'gid': u[1]}) + '\n', 0o644)
    ver = installieren(dateien_aus(ordner))
    besitz_richten(ordner, *u)
    cron_umstellen(ordner)
    if marke_passt(ordner):   # Systemdienste und Konsole auf die neue Kopie umstellen
        subprocess.run(['bash', g.FEST + '/tools/eigener_server.sh'], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, timeout=180, cwd='/')
    return ver


def uebernehmen(ordner):
    """Aufgerufen, wenn ein Skript noch aus dem Web-Ordner als root läuft. True: Der root-Teil ist da und soll weitermachen."""
    if os.geteuid() != 0 or os.path.isfile('/etc/synoinfo.conf') or os.path.isdir('/etc/pve'):
        return False
    with open('/run/netzplan-root-teil.lock', 'a') as sperre:
        fcntl.flock(sperre, fcntl.LOCK_EX)
        c = g.conf()
        if c and c['ordner'] == ordner and os.path.isfile(g.FEST + '/tools/scan.py'):
            cron_umstellen(ordner)
            return True
        try:
            with open(CRON, encoding='utf-8') as f:
                im_cron = f'{ordner}/tools/netzplan_scan.sh' in f.read()
        except OSError:
            im_cron = False
        if not im_cron and not marke_passt(ordner):
            return False   # nur von Hand gestartet – nichts umbauen
        try:
            print(f'Server-Skripte {einrichten(ordner)} für root nach {g.FEST} übernommen.')
            return True
        except Exception as e:
            print(f'root-Teil nicht eingerichtet, weiter wie bisher: {e}', file=sys.stderr)
            return False


def main():
    if len(sys.argv) != 3 or sys.argv[1] != '--einrichten':
        print(__doc__)
        return 1
    try:
        print(f'Server-Skripte {einrichten(sys.argv[2])} eingerichtet: {g.FEST}')
        return 0
    except Exception as e:
        print(f'FEHLER: {e}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
