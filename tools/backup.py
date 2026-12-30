#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
backup.py – Sicherung des Netzplans (läuft auf dem Server, wird von netzplan_scan.sh bei jedem Lauf aufgerufen).

Einstellungen kommen aus netzplan.json → meta.backup (im Netzplan unter ⚙ Einstellungen → Daten):
  ziel      Ordner auf dem Server, z. B. /volume1/Backup/Netzplan
  taeglich  true/false – automatisch einmal am Tag
  stunde    ab welcher Stunde die tägliche Sicherung läuft (0–23)
  behalten  wie viele Sicherungen im Ziel bleiben (ältere werden gelöscht)
  geheim    Passwörter der Datenquellen (quellen-geheim.php) mitsichern

Manuell: Der Browser legt backup-anfrage.json an ({"art": "jetzt"}, {"art": "test"} oder
{"art": "wiederherstellen", "datei": "netzplan-backup-….tar.gz", "teile": ["plan", "bilder", "geheim", "programm"]});
dieses Skript erledigt das beim nächsten Lauf und schreibt das Ergebnis nach backup-status.json.
Vor dem Wiederherstellen wird der aktuelle Stand automatisch gesichert.
"""
import json, os, re, sys, tarfile, time, datetime, glob, shutil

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
        return False, f'„{ziel}“ ist ein Pfad auf einem Windows-PC. Gebraucht wird ein Ordner auf dem Server, z. B. /var/backups/netzplan oder auf einer Synology /volume1/Backup/Netzplan.', ''
    if not ziel.startswith('/'):
        return False, 'Der Zielordner muss ein vollständiger Pfad auf dem Server sein, beginnend mit „/“, z. B. /var/backups/netzplan.', ''
    z = os.path.realpath(ziel)
    if z == ORDNER or z.startswith(ORDNER + os.sep):
        return False, 'Der Zielordner darf nicht im Netzplan-Ordner selbst liegen.', ''
    # Die Sicherung enthält Konten und Passwörter und wird als root geschrieben: nie in einen Web-Ordner
    # (dort wäre sie womöglich über den Browser abrufbar) und nie in Systemordner.
    web = os.path.dirname(ORDNER)
    if z == web or z.startswith(web + os.sep) or re.search(r'/(web|www|html|htdocs|public_html)(/|$)', z + '/'):
        return False, 'Der Zielordner liegt in einem Web-Ordner – dort könnten die Sicherungen über den Browser abrufbar sein. Bitte einen Ordner außerhalb wählen, z. B. /volume1/Backup/Netzplan.', ''
    if z == '/' or re.match(r'^/(etc|bin|sbin|usr|lib|lib64|boot|dev|proc|sys|run|root|var/lib|var/spool|var/run|var/log)(/|$)', z):
        return False, f'„{z}“ ist ein Systemordner. Bitte einen eigenen Ordner für Sicherungen wählen, z. B. /volume1/Backup/Netzplan.', ''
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
    ohne = lambda ti: None if ('/daten/sitzungen' in ti.name or ti.name.endswith(('.lock', '.part', '/daten/update-wartet.dat')) or '.tmp' in os.path.basename(ti.name)) else ti
    with tarfile.open(tmp, 'w:gz') as tar:
        for t in teile:
            p = os.path.join(ORDNER, t)
            if os.path.exists(p):
                tar.add(p, arcname='netzplan/' + t, filter=ohne)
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


TEILE = {'plan': 'Plan-Daten', 'bilder': 'Bilder', 'geheim': 'Konten und Passwörter der Datenquellen', 'programm': 'Programmdateien'}


def teil_von(rel):
    if rel == 'netzplan.json':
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
