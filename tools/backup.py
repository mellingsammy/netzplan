#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
backup.py – Sicherung des Netzplans (läuft auf dem Server, wird von netzplan_scan.sh bei jedem Lauf aufgerufen).

Einstellungen kommen aus netzplan.json → meta.backup (im Netzplan unter ⚙ Einstellungen → Daten):
  ziel      Ordner auf dem Server, z. B. /var/backups/netzplan
  taeglich  true/false – automatisch einmal am Tag
  stunde    ab welcher Stunde die tägliche Sicherung läuft (0–23)
  behalten  wie viele Sicherungen im Ziel bleiben (ältere werden gelöscht)
  geheim    Passwörter der Datenquellen (quellen-geheim.php) mitsichern
  kopie     freiwillig, standardmäßig aus: jede Sicherung zusätzlich kopieren
            {"an": true, "art": "smb", "ziel": "//server/freigabe/ordner", "benutzer": "name"}  (über smbclient, kein Mount nötig)
            {"an": true, "art": "ordner", "ziel": "/mnt/nas/netzplan"}  (z. B. ein vom Proxmox-Host eingebundener Ordner)
            Das SMB-Passwort steht in quellen-geheim.php unter „_bkkopie“, nie in netzplan.json.

Manuell: Der Browser legt backup-anfrage.json an ({"art": "jetzt"}, {"art": "test"} oder
{"art": "wiederherstellen", "datei": "netzplan-backup-….tar.gz", "teile": ["plan", "bilder", "geheim", "programm"]});
dieses Skript erledigt das beim nächsten Lauf und schreibt das Ergebnis nach backup-status.json.
Vor dem Wiederherstellen wird der aktuelle Stand automatisch gesichert.
"""
import json, os, re, sys, tarfile, time, datetime, glob, shutil, subprocess, tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import datenbank   # noqa: E402

ORDNER = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..'))
STATUS = os.path.join(ORDNER, 'backup-status.json')
ANFRAGE = os.path.join(ORDNER, 'backup-anfrage.json')
PREFIX = 'netzplan-backup-'


def lade(p, std):
    try:
        with open(p, encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return std


def schreibe_status(st):
    tmp = STATUS + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(st, f, ensure_ascii=False, indent=1)
    os.replace(tmp, STATUS)
    try:
        os.chmod(STATUS, 0o644)
        ref = os.stat(os.path.join(ORDNER, 'netzplan.json'))
        os.chown(STATUS, ref.st_uid, ref.st_gid)
    except Exception:
        pass


def ziel_pruefen(ziel):
    """liefert (ok, fehlertext, hinweis)"""
    if not ziel:
        return False, 'Kein Zielordner eingetragen.', ''
    if re.match(r'^[A-Za-z]:|\\\\', ziel) or '\\' in ziel:
        return False, f'„{ziel}“ ist ein Pfad auf einem Windows-PC. Gebraucht wird ein Ordner auf dem Server, z. B. /var/backups/netzplan.', ''
    if not ziel.startswith('/'):
        return False, 'Der Zielordner muss ein vollständiger Pfad auf dem Server sein, beginnend mit „/“, z. B. /var/backups/netzplan.', ''
    z = os.path.realpath(ziel)
    if z == ORDNER or z.startswith(ORDNER + os.sep):
        return False, 'Der Zielordner darf nicht im Netzplan-Ordner selbst liegen.', ''
    # Die Sicherung enthält Konten und Passwörter und wird als root geschrieben: nie in einen Web-Ordner
    # (dort wäre sie womöglich über den Browser abrufbar) und nie in Systemordner.
    web = os.path.dirname(ORDNER)
    if z == web or z.startswith(web + os.sep) or re.search(r'/(web|www|html|htdocs|public_html)(/|$)', z + '/'):
        return False, 'Der Zielordner liegt in einem Web-Ordner – dort könnten die Sicherungen über den Browser abrufbar sein. Bitte einen Ordner außerhalb wählen, z. B. /var/backups/netzplan.', ''
    if z == '/' or re.match(r'^/(etc|bin|sbin|usr|lib|lib64|boot|dev|proc|sys|run|root|var/lib|var/spool|var/run|var/log)(/|$)', z):
        return False, f'„{z}“ ist ein Systemordner. Bitte einen eigenen Ordner für Sicherungen wählen, z. B. /var/backups/netzplan.', ''
    hinweis = ''
    try:
        os.makedirs(z, exist_ok=True)
        probe = os.path.join(z, '.netzplan-schreibtest')
        with open(probe, 'w') as f:
            f.write('ok')
        os.remove(probe)
    except Exception as e:
        import errno
        grund = {errno.ENOENT: 'den Ordner gibt es nicht, und er lässt sich auch nicht anlegen (Freigabe/Volume vorhanden?)',
                 errno.EACCES: 'keine Schreibrechte', errno.EPERM: 'keine Schreibrechte', errno.EROFS: 'das Laufwerk ist nur lesbar',
                 errno.ENOSPC: 'kein Platz mehr frei', errno.ENOTDIR: 'ein Teil des Pfads ist eine Datei, kein Ordner'}.get(getattr(e, 'errno', None), str(e))
        return False, f'In „{ziel}“ kann nicht gespeichert werden: {grund}.', hinweis
    frei = shutil.disk_usage(z).free
    if frei < 50 * 1024 * 1024:
        return False, f'Im Ziel ist kaum noch Platz frei ({frei // (1024 * 1024)} MB).', hinweis
    return True, '', hinweis


def umgebung(ziel):
    """Wo läuft der Netzplan, welcher Sicherungsordner passt (Vorschlag zum Übernehmen), liegt das Ziel auf der Systemplatte?"""
    if os.path.isfile('/etc/synoinfo.conf'):
        art = 'synology'
        vol = (re.match(r'^(/volume\d+)/', ORDNER + '/') or [None, '/volume1'])[1]
        vorschlag, freigabe = f'{vol}/Netzplan-Sicherung', False
        for v in [vol] + sorted(glob.glob('/volume[0-9]*')):   # vorhandener Freigabe-Ordner für Sicherungen?
            for n in ('Backup', 'backup', 'Backups', 'Sicherung', 'Sicherungen', 'NetBackup'):
                if os.path.isdir(f'{v}/{n}'):
                    vorschlag, freigabe = f'{v}/{n}/Netzplan', True
                    break
            if freigabe:
                break
    else:
        art = 'linux'
        try:
            c = open('/run/systemd/container', encoding='utf-8').read().strip()
            if c:
                art = 'container'
        except OSError:
            if os.path.exists('/.dockerenv'):
                art = 'container'
        if art == 'linux':
            try:
                if re.search(r'QEMU|KVM|Proxmox', open('/sys/class/dmi/id/sys_vendor', encoding='utf-8').read() + open('/sys/class/dmi/id/product_name', encoding='utf-8').read(), re.I):
                    art = 'vm'
            except OSError:
                pass
        vorschlag, freigabe = '/var/backups/netzplan', False
    lokal = None
    if ziel and art != 'synology':
        try:   # gleiches Dateisystem wie das System → geht mit dem Container/der VM verloren
            p = os.path.realpath(ziel)
            while not os.path.exists(p) and p != '/':
                p = os.path.dirname(p)
            lokal = os.stat(p).st_dev == os.stat('/').st_dev
        except OSError:
            pass
    return {'art': art, 'vorschlag': vorschlag, 'freigabe': freigabe, 'lokal': lokal}


def programm_dateien():
    """alle Programmdateien – gleiche Regeln wie np_programm_dateien() in _paket.php"""
    daten = {'netzplan.json', 'scan.json', 'quellen-geheim.php', 'quellen-rohdaten.php', 'backup-status.json', 'backup-anfrage.json'}
    out = []
    for f in sorted(os.listdir(ORDNER)):
        p = os.path.join(ORDNER, f)
        if not os.path.isfile(p) or f in daten or re.match(r'netzplan-installer-.*\.php$', f):
            continue
        if re.search(r'\.(php|html|md|svg|png|ico|webmanifest)$', f) or f == 'version.json':
            out.append(f)
    for o in ('js', 'css', 'lib', 'tools'):
        for wurzel, ordner, dateien in os.walk(os.path.join(ORDNER, o)):
            ordner[:] = [d for d in ordner if d != '__pycache__']
            for f in dateien:
                rel = os.path.relpath(os.path.join(wurzel, f), ORDNER).replace(os.sep, '/')
                if f == 'seen.tsv' or re.search(r'\.(pyc|tmp|lock|log)$', f):
                    continue
                out.append(rel)
    return sorted(set(out))


def sichern(cfg, art):
    ziel = os.path.realpath(cfg['ziel'])
    name = PREFIX + datetime.datetime.now().strftime('%Y%m%d-%H%M%S') + '.tar.gz'
    tmp = os.path.join(ziel, '.' + name + '.tmp')
    teile = ['netzplan.json', 'bilder', 'backups/.htaccess', 'bilder/.htaccess', '.htaccess'] + programm_dateien()
    if cfg.get('geheim', True):
        teile += ['quellen-geheim.php', 'daten']   # Passwörter der Datenquellen, Konten (Passwörter verschlüsselt, Code-App-Schlüssel)
    # Sitzungen und Sperrdateien gehören nicht in die Sicherung
    ohne = lambda ti: None if ('/daten/sitzungen' in ti.name or re.search(r'/daten/(netzplan\.db|\.kopie-)', ti.name) or ti.name.endswith(('.lock', '.part', '/daten/update-wartet.dat')) or '.tmp' in os.path.basename(ti.name)) else ti
    with tarfile.open(tmp, 'w:gz') as tar:
        for t in teile:
            p = os.path.join(ORDNER, t)
            if os.path.exists(p):
                tar.add(p, arcname='netzplan/' + t, filter=ohne)
        # Datenbank (Protokolle, Online-Verlauf) immer – als einheitlicher Stand, auch während der Scan schreibt
        kopie = os.path.join(ziel, '.' + name + '.db.tmp')
        try:
            if datenbank.sicherungskopie(ORDNER, kopie):
                tar.add(kopie, arcname='netzplan/daten/netzplan.db')
        finally:
            if os.path.exists(kopie):
                os.remove(kopie)
    os.replace(tmp, os.path.join(ziel, name))
    os.chmod(os.path.join(ziel, name), 0o600)
    # alte Sicherungen löschen
    behalten = max(1, int(cfg.get('behalten') or 14))
    alle = sorted(glob.glob(os.path.join(ziel, PREFIX + '*.tar.gz')))
    for alt in alle[:-behalten]:
        try:
            os.remove(alt)
        except Exception:
            pass
    return {'zeit': int(time.time()), 'ok': True, 'art': art, 'datei': name,
            'groesse': os.path.getsize(os.path.join(ziel, name)), 'anzahl': min(len(alle), behalten), 'fehler': ''}


# ---------- Zusätzliche Kopie (freiwillig): SMB-Freigabe oder zweiter Ordner ----------
KOPIE_GEHEIM = '_bkkopie'
SMB_ZIEL = re.compile(r'^//([A-Za-z0-9._-]{1,253})/([^/\\"*?<>|:;]{1,80})((?:/[^/\\"*?<>|:;]{1,120}){0,8})/?$')


def kopie_cfg(cfg):
    k = cfg.get('kopie') if isinstance(cfg.get('kopie'), dict) else {}
    return {'an': bool(k.get('an')), 'art': k.get('art') if k.get('art') in ('smb', 'ordner') else 'smb',
            'ziel': str(k.get('ziel') or '').strip(), 'benutzer': str(k.get('benutzer') or '').strip()}


def geheim_lesen(key):
    try:
        raw = open(os.path.join(ORDNER, 'quellen-geheim.php'), encoding='utf-8').read()
        return str((json.loads(raw.split('\n', 1)[1]) or {}).get(key) or '')
    except Exception:
        return ''


def smbclient_holen():
    """smbclient ist nicht überall installiert – auf Debian/Ubuntu einmal am Tag nachinstallieren versuchen"""
    w = shutil.which('smbclient')
    if w or os.geteuid() != 0 or not shutil.which('apt-get'):
        return w
    marke = os.path.join(ORDNER, '.smbclient-versucht')
    try:
        if time.time() - os.path.getmtime(marke) < 86400:
            return None
    except OSError:
        pass
    open(marke, 'w').close()
    try:
        subprocess.run(['apt-get', 'install', '-y', '-q', 'smbclient'], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL, timeout=600, env=dict(os.environ, DEBIAN_FRONTEND='noninteractive'))
    except Exception:
        pass
    return shutil.which('smbclient')


def smb(k, befehle, ordner=None):
    """führt smbclient-Befehle aus; Passwort über eine Datei mit Rechten 600 (nicht in der Prozessliste). Liefert (ok, ausgabe)."""
    m = SMB_ZIEL.match(k['ziel'])
    if not m:
        return False, 'Die Freigabe bitte so angeben: //server/freigabe oder //server/freigabe/ordner'
    exe = smbclient_holen()
    if not exe:
        return False, 'smbclient ist auf dem Server nicht installiert (apt install smbclient).'
    benutzer, domain, pw = k['benutzer'], '', geheim_lesen(KOPIE_GEHEIM)
    if re.search(r'[\r\n]', benutzer + pw):
        return False, 'Benutzer oder Passwort enthält einen Zeilenumbruch.'
    if '\\' in benutzer:
        domain, benutzer = benutzer.split('\\', 1)
    fd, auth = tempfile.mkstemp(prefix='.np-smb-')
    try:
        with os.fdopen(fd, 'w') as f:
            f.write(f'username = {benutzer or "guest"}\npassword = {pw}\n' + (f'domain = {domain}\n' if domain else ''))
        os.chmod(auth, 0o600)
        cmd = [exe, f'//{m.group(1)}/{m.group(2)}', '-A', auth, '-m', 'SMB3', '-t', '120']
        if ordner:
            cmd += ['-D', ordner]
        r = subprocess.run(cmd + ['-c', '; '.join(befehle)], stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=600)
        aus = (r.stdout + r.stderr).strip()
        fehler = re.search(r'NT_STATUS_[A-Z_]+', aus)
        if r.returncode != 0 or (fehler and fehler.group(0) not in ('NT_STATUS_OBJECT_NAME_COLLISION', 'NT_STATUS_NO_SUCH_FILE')):
            code = fehler.group(0) if fehler else f'Fehlercode {r.returncode}'
            text = {'NT_STATUS_LOGON_FAILURE': 'Anmeldung abgelehnt – Benutzer oder Passwort falsch',
                    'NT_STATUS_BAD_NETWORK_NAME': 'die Freigabe gibt es auf dem Server nicht',
                    'NT_STATUS_ACCESS_DENIED': 'keine Schreibrechte in der Freigabe',
                    'NT_STATUS_OBJECT_PATH_NOT_FOUND': 'der Ordner in der Freigabe fehlt',
                    'NT_STATUS_IO_TIMEOUT': 'der Server antwortet nicht',
                    'NT_STATUS_HOST_UNREACHABLE': 'der Server ist nicht erreichbar',
                    'NT_STATUS_CONNECTION_REFUSED': 'der Server lehnt die Verbindung ab (SMB aus?)',
                    'NT_STATUS_DISK_FULL': 'kein Platz mehr frei'}.get(code, code)
            return False, text
        return True, aus
    except subprocess.TimeoutExpired:
        return False, 'Zeitüberschreitung beim Kopieren auf die Freigabe'
    finally:
        try:
            os.remove(auth)
        except OSError:
            pass


def smb_ordner(k):
    """Unterordner in der Freigabe anlegen (Schritt für Schritt; vorhandene sind kein Fehler), liefert den Pfad"""
    teile = [t for t in (SMB_ZIEL.match(k['ziel']).group(3) or '').split('/') if t]
    for i in range(len(teile)):
        smb(k, [f'mkdir "{"/".join(teile[:i + 1])}"'])
    return '/'.join(teile) or None


def kopie_pruefen(k):
    """(ok, fehler) – Test des zweiten Ziels: hinschreiben und wieder löschen"""
    if not k['ziel']:
        return False, 'Kein Ziel für die Kopie eingetragen.'
    if k['art'] == 'ordner':
        ok, fehler, _ = ziel_pruefen(k['ziel'])
        return ok, fehler
    if not SMB_ZIEL.match(k['ziel']):
        return False, 'Die Freigabe bitte so angeben: //server/freigabe oder //server/freigabe/ordner'
    fd, probe = tempfile.mkstemp(prefix='.np-probe-')
    os.write(fd, b'ok')
    os.close(fd)
    try:
        ordner = smb_ordner(k)
        ok, aus = smb(k, [f'put "{probe}" ".netzplan-schreibtest"', 'del ".netzplan-schreibtest"'], ordner)
        return ok, ('' if ok else f'Freigabe {k["ziel"]}: {aus}')
    finally:
        os.remove(probe)


def kopieren(cfg, datei):
    """legt die eben erstellte Sicherung zusätzlich im zweiten Ziel ab und löscht dort alte Versionen"""
    k = kopie_cfg(cfg)
    quelle = os.path.join(os.path.realpath(cfg['ziel']), datei)
    behalten = max(1, int(cfg.get('behalten') or 14))
    erg = {'zeit': int(time.time()), 'ok': False, 'datei': datei, 'ziel': k['ziel'], 'art': k['art'], 'fehler': ''}
    if k['art'] == 'ordner':
        ok, fehler, _ = ziel_pruefen(k['ziel'])
        if not ok:
            erg['fehler'] = fehler
            return erg
        z = os.path.realpath(k['ziel'])
        if z == os.path.realpath(cfg['ziel']):
            erg['fehler'] = 'Die Kopie geht in denselben Ordner wie die Sicherung – bitte einen anderen wählen.'
            return erg
        tmp = os.path.join(z, '.' + datei + '.tmp')
        shutil.copyfile(quelle, tmp)
        os.replace(tmp, os.path.join(z, datei))
        os.chmod(os.path.join(z, datei), 0o600)
        for alt in sorted(glob.glob(os.path.join(z, PREFIX + '*.tar.gz')))[:-behalten]:
            try:
                os.remove(alt)
            except OSError:
                pass
        erg['ok'] = True
        return erg
    if not SMB_ZIEL.match(k['ziel']):
        erg['fehler'] = 'Die Freigabe bitte so angeben: //server/freigabe oder //server/freigabe/ordner'
        return erg
    ordner = smb_ordner(k)
    ok, aus = smb(k, [f'put "{quelle}" ".{datei}.tmp"', f'rename ".{datei}.tmp" "{datei}"'], ordner)
    if not ok:
        erg['fehler'] = aus
        return erg
    ok, aus = smb(k, [f'ls {PREFIX}*.tar.gz'], ordner)
    if ok:
        alle = sorted(set(re.findall(re.escape(PREFIX) + r'\d{8}-\d{6}\.tar\.gz', aus)))
        alt = alle[:-behalten]
        if alt:
            smb(k, [f'del "{n}"' for n in alt], ordner)
    erg['ok'] = True
    return erg


TEILE = {'plan': 'Plan-Daten', 'bilder': 'Bilder', 'geheim': 'Konten und Passwörter der Datenquellen', 'programm': 'Programmdateien'}


def teil_von(rel):
    if rel in ('netzplan.json', 'daten/netzplan.db'):   # Protokolle und Verlauf gehören zum Plan
        return 'plan'
    if rel == 'bilder' or rel.startswith('bilder/'):
        return 'bilder'
    if rel == 'quellen-geheim.php' or rel == 'daten' or rel.startswith('daten/'):
        return 'geheim'
    return 'programm'


def inhalt(pfad):
    with tarfile.open(pfad, 'r:gz') as tar:
        return sorted({teil_von(m.name[len('netzplan/'):]) for m in tar.getmembers() if m.name.startswith('netzplan/') and m.isfile()})


def liste(cfg, st):
    """Sicherungen im Zielordner mit Datum, Größe und was drin ist (Inhalt wird pro Datei einmal ermittelt)"""
    ziel = cfg.get('ziel') or ''
    if not ziel.startswith('/') or not os.path.isdir(ziel):
        return []
    cache = st.get('inhalt_cache') or {}
    out, neu = [], {}
    for p in sorted(glob.glob(os.path.join(os.path.realpath(ziel), PREFIX + '*.tar.gz')), reverse=True):
        n = os.path.basename(p)
        m = re.match(re.escape(PREFIX) + r'(\d{8})-(\d{6})\.tar\.gz$', n)
        if not m:
            continue
        try:
            inh = cache.get(n) or inhalt(p)
        except Exception:
            continue
        neu[n] = inh
        zeit = int(time.mktime(time.strptime(m.group(1) + m.group(2), '%Y%m%d%H%M%S')))
        out.append({'datei': n, 'zeit': zeit, 'groesse': os.path.getsize(p), 'inhalt': inh})
    st['inhalt_cache'] = neu
    return out


def ersetze(quelle, ziel_datei):
    """Datei austauschen, ohne die laufende zu zerstören (neue Datei + os.replace); Rechte/Besitzer wie vorher"""
    ref = ziel_datei if os.path.exists(ziel_datei) else os.path.join(ORDNER, 'netzplan.json')
    os.makedirs(os.path.dirname(ziel_datei), exist_ok=True)
    tmp = ziel_datei + '.wiederherstellen-tmp'
    shutil.copyfile(quelle, tmp)
    try:
        r = os.stat(ref)
        os.chmod(tmp, r.st_mode & 0o7777 if os.path.exists(ziel_datei) else 0o644 if not ziel_datei.endswith('geheim.php') else 0o600)
        os.chown(tmp, r.st_uid, r.st_gid)
    except Exception:
        pass
    os.replace(tmp, ziel_datei)


def wiederherstellen(cfg, anfrage):
    datei = str(anfrage.get('datei') or '')
    teile = [t for t in (anfrage.get('teile') or []) if t in TEILE]
    if not re.fullmatch(re.escape(PREFIX) + r'\d{8}-\d{6}\.tar\.gz', datei):
        raise ValueError('ungültiger Dateiname')
    if not teile:
        raise ValueError('nichts zum Wiederherstellen ausgewählt')
    ok, fehler, _ = ziel_pruefen(cfg.get('ziel') or '')
    if not ok:
        raise ValueError(fehler)
    pfad = os.path.join(os.path.realpath(cfg.get('ziel') or '/nicht-da'), datei)
    if not os.path.isfile(pfad):
        raise ValueError(f'Die Sicherung {datei} gibt es im Zielordner nicht mehr')
    tmpdir = os.path.join(ORDNER, '.wiederherstellen-' + str(os.getpid()))
    shutil.rmtree(tmpdir, ignore_errors=True)
    os.makedirs(tmpdir)
    try:
        dateien = []
        with tarfile.open(pfad, 'r:gz') as tar:
            for m in tar.getmembers():
                if not m.isfile() or not m.name.startswith('netzplan/'):
                    continue
                rel = os.path.normpath(m.name[len('netzplan/'):])
                if rel.startswith('..') or os.path.isabs(rel) or teil_von(rel) not in teile:
                    continue
                q = os.path.join(tmpdir, rel)
                os.makedirs(os.path.dirname(q), exist_ok=True)
                with tar.extractfile(m) as fi, open(q, 'wb') as fo:
                    shutil.copyfileobj(fi, fo)
                dateien.append(rel)
        if not dateien:
            raise ValueError('In dieser Sicherung ist davon nichts enthalten')
        if 'plan' in teile:
            json.load(open(os.path.join(tmpdir, 'netzplan.json'), encoding='utf-8'))   # muss gültiges JSON sein
        vorher = sichern(dict(cfg, geheim=True), 'vor Wiederherstellung')   # aktuellen Stand zuerst sichern
        for rel in dateien:
            ersetze(os.path.join(tmpdir, rel), os.path.join(ORDNER, rel))
        return {'zeit': int(time.time()), 'ok': True, 'datei': datei, 'teile': teile, 'anzahl': len(dateien),
                'sicherung_vorher': vorher['datei'], 'fehler': ''}
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)


def aufraeumen():
    """Netzplan-Ordner backups/: Versionen gegen Abruf im Browser schützen, alte Programm-Sicherungen entfernen"""
    b = os.path.join(ORDNER, 'backups')
    if not os.path.isdir(b):
        return
    kopf = '<?php http_response_code(404); exit; ?>\n'
    for p in glob.glob(os.path.join(b, 'netzplan-*.json')):          # alte Form → geschützte Form
        try:
            with open(p, encoding='utf-8') as f:
                inhalt = f.read()
            with open(p[:-5] + '.php', 'w', encoding='utf-8') as f:
                f.write(kopf + inhalt)
            st = os.stat(p)
            os.utime(p[:-5] + '.php', (st.st_atime, st.st_mtime))
            os.remove(p)
        except Exception:
            pass
    grenze = time.time() - 30 * 86400                                   # Programm-Sicherungen älter als 30 Tage
    for p in glob.glob(os.path.join(b, '*-vor-*')) + glob.glob(os.path.join(b, 'vor-*')):
        try:
            if os.path.getmtime(p) < grenze:
                shutil.rmtree(p) if os.path.isdir(p) else os.remove(p)
        except Exception:
            pass


def main():
    plan = lade(os.path.join(ORDNER, 'netzplan.json'), {})
    cfg = {'ziel': '', 'taeglich': False, 'stunde': 3, 'behalten': 14, 'geheim': True}
    cfg.update((plan.get('meta') or {}).get('backup') or {})
    st = lade(STATUS, {})
    anfrage = lade(ANFRAGE, None)
    if anfrage is not None:
        try:
            os.remove(ANFRAGE)
        except Exception:
            pass
    art = (anfrage or {}).get('art')
    jetzt = datetime.datetime.now()
    heute = jetzt.strftime('%Y-%m-%d')
    faellig = bool(cfg.get('taeglich')) and jetzt.hour >= int(cfg.get('stunde') or 0) and st.get('auto_datum') != heute
    st['ziel'] = cfg.get('ziel', '')
    alt_umg = st.get('umgebung')
    st['umgebung'] = umgebung(cfg.get('ziel', ''))
    if art == 'test':
        ok, fehler, hinweis = ziel_pruefen(cfg.get('ziel', ''))
        st['test'] = {'zeit': int(time.time()), 'ok': ok, 'fehler': fehler, 'hinweis': hinweis, 'ziel': cfg.get('ziel', '')}
        k = kopie_cfg(cfg)
        if k['an']:
            kok, kfehler = kopie_pruefen(k)
            st['kopie_test'] = {'zeit': int(time.time()), 'ok': kok, 'fehler': kfehler, 'ziel': k['ziel']}
    if art == 'wiederherstellen':
        try:
            st['wiederherstellung'] = wiederherstellen(cfg, anfrage)
        except Exception as e:
            st['wiederherstellung'] = {'zeit': int(time.time()), 'ok': False, 'datei': str(anfrage.get('datei') or ''),
                                       'teile': anfrage.get('teile') or [], 'fehler': str(e)}
    if art == 'jetzt' or faellig:
        ok, fehler, hinweis = ziel_pruefen(cfg.get('ziel', ''))
        if ok:
            try:
                st['letzte'] = sichern(cfg, 'manuell' if art == 'jetzt' else 'automatisch')
                st['letzte']['hinweis'] = hinweis
                st['letzte_ok'] = st['letzte']['zeit']
                if kopie_cfg(cfg)['an']:
                    try:
                        st['kopie'] = kopieren(cfg, st['letzte']['datei'])
                    except Exception as e:
                        st['kopie'] = {'zeit': int(time.time()), 'ok': False, 'datei': st['letzte']['datei'], 'fehler': f'Kopie fehlgeschlagen: {e}'}
                    if st['kopie'].get('ok'):
                        st['kopie_ok'] = st['kopie']['zeit']
            except Exception as e:
                st['letzte'] = {'zeit': int(time.time()), 'ok': False, 'art': 'manuell' if art == 'jetzt' else 'automatisch', 'fehler': f'Sicherung fehlgeschlagen: {e}'}
        else:
            st['letzte'] = {'zeit': int(time.time()), 'ok': False, 'art': 'manuell' if art == 'jetzt' else 'automatisch', 'fehler': fehler}
        if faellig and art != 'jetzt':
            st['auto_datum'] = heute if st['letzte'].get('ok') else st.get('auto_datum')
    alt_liste = st.get('liste')
    try:
        st['liste'] = liste(cfg, st)
    except Exception:
        st['liste'] = []
    if st['umgebung'] != alt_umg or anfrage is not None or faellig or not os.path.exists(STATUS) or st.get('ziel') != lade(STATUS, {}).get('ziel') or st['liste'] != alt_liste:
        schreibe_status(st)
    aufraeumen()


if __name__ == '__main__':
    main()
