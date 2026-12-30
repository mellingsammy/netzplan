#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
https.py – HTTPS direkt auf dem Netzplan-Server (eigener Container/VM mit Apache), ohne fremden Reverse Proxy.

Läuft als root: bei jedem Netzwerk-Scan (Erneuern, höchstens einmal am Tag ein Versuch) und sofort, wenn im Browser
„Zertifikat holen“ gedrückt wurde (daten/https-anfrage.php, über den Systemdienst netzplan-auftrag.path).

Das Zertifikat kommt von Let's Encrypt über die DNS-Prüfung: Der Netzplan muss dafür NICHT aus dem Internet
erreichbar sein. Ausgeführt wird das Werkzeug „lego“ (Debian/Ubuntu-Paket, wird bei Bedarf nachinstalliert).

  daten/https.php           Einstellungen  {"an": true, "domain": "netzplan.example.org", "email": "…", "anbieter": "dode", "umleiten": false}
  daten/https-geheim.php    Zugangsschlüssel des DNS-Anbieters  {"token": "…"} – geht nie an den Browser
  daten/https-status.php    Ergebnis für die Anzeige
  /etc/netzplan/lego/       Konto bei Let's Encrypt und Zertifikate (nur root)

Apache: eigene Seite netzplan-https.conf (Port 443 für den eingetragenen Namen). Optional leitet ein Port-80-Eintrag
genau diesen Namen auf https um – Aufrufe über die IP-Adresse bleiben unverändert (Rückweg, falls etwas klemmt).
Vor jedem Neuladen von Apache wird die Konfiguration geprüft; ist sie fehlerhaft, wird die HTTPS-Seite wieder entfernt.
"""
import json, os, re, shutil, subprocess, sys, tempfile, time

ORDNER = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATEN = os.path.join(ORDNER, 'daten')
KOPF = '<?php http_response_code(404); exit; ?>\n'
LEGO = '/etc/netzplan/lego'
SEITE = 'netzplan-https'
SEITE_DATEI = f'/etc/apache2/sites-available/{SEITE}.conf'
MARKE = '/etc/netzplan/eigener-server'
DOMAIN = re.compile(r'^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$')
EMAIL = re.compile(r'^[^@\s"\'<>\\]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,63}$')
ANBIETER = {'dode': ('do.de (Domain-Offensive)', 'DODE_TOKEN')}
ERNEUERN_TAGE = 30


def lies(name, std):
    try:
        return json.loads(open(os.path.join(DATEN, name + '.php'), encoding='utf-8').read().split('\n', 1)[1])
    except Exception:
        return std


def schreibe(name, d):
    pfad = os.path.join(DATEN, name + '.php')
    tmp = pfad + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        f.write(KOPF + json.dumps(d, ensure_ascii=False, separators=(',', ':')))
    os.chmod(tmp, 0o640)
    try:
        ref = os.stat(os.path.join(ORDNER, 'netzplan.json'))
        os.chown(tmp, ref.st_uid, ref.st_gid)
    except OSError:
        pass
    os.replace(tmp, pfad)


def lauf(befehl, timeout=60, env=None):
    try:
        r = subprocess.run(befehl, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=timeout, env=env)
        return r.returncode, (r.stdout + r.stderr).strip()
    except FileNotFoundError:
        return 127, f'{befehl[0]} nicht gefunden'
    except subprocess.TimeoutExpired:
        return 124, 'Zeitüberschreitung'


def ablauf(crt):
    """Ablaufzeitpunkt des Zertifikats (Unix-Zeit) oder 0"""
    code, aus = lauf(['openssl', 'x509', '-enddate', '-noout', '-in', crt], 20)
    m = re.search(r'notAfter=(.+)', aus) if code == 0 else None
    if not m:
        return 0
    try:
        import calendar
        return int(calendar.timegm(time.strptime(m.group(1).strip(), '%b %d %H:%M:%S %Y %Z')))
    except ValueError:
        return 0


def lego_holen(erzwingen):
    w = shutil.which('lego')
    if w or not shutil.which('apt-get'):
        return w
    marke = os.path.join(ORDNER, '.lego-versucht')
    try:
        if not erzwingen and time.time() - os.path.getmtime(marke) < 86400:
            return None
    except OSError:
        pass
    open(marke, 'w').close()
    env = dict(os.environ, DEBIAN_FRONTEND='noninteractive')
    lauf(['apt-get', 'install', '-y', '-q', 'lego'], 900, env)
    if not shutil.which('lego'):   # Paketliste veraltet?
        lauf(['apt-get', 'update', '-q'], 600, env)
        lauf(['apt-get', 'install', '-y', '-q', 'lego'], 900, env)
    return shutil.which('lego')


def web_wurzel():
    """DocumentRoot der Standard-Seite (dort liegt der Netzplan bzw. sein Ordner)"""
    try:
        m = re.search(r'^\s*DocumentRoot\s+"?([^"\s]+)', open('/etc/apache2/sites-available/000-default.conf', encoding='utf-8').read(), re.M)
        if m:
            return m.group(1)
    except OSError:
        pass
    return os.path.dirname(ORDNER) if os.path.basename(ORDNER) != 'html' else ORDNER


def apache_seite(domain, crt, key, umleiten):
    teile = []
    if umleiten:
        teile.append(f'# Aufrufe mit diesem Namen über http → https (über die IP-Adresse bleibt http erreichbar)\n'
                     f'<VirtualHost *:80>\n    ServerName {domain}\n    Redirect permanent / https://{domain}/\n</VirtualHost>\n')
    teile.append(f'<VirtualHost *:443>\n    ServerName {domain}\n    DocumentRoot {web_wurzel()}\n'
                 f'    SSLEngine on\n    SSLCertificateFile {crt}\n    SSLCertificateKeyFile {key}\n'
                 f'    Protocols h2 http/1.1\n    ErrorLog ${{APACHE_LOG_DIR}}/error.log\n    CustomLog ${{APACHE_LOG_DIR}}/access.log combined\n</VirtualHost>\n')
    return '# Vom Netzplan angelegt (tools/https.py) – Änderungen werden überschrieben.\n' + '\n'.join(teile)


def apache_einrichten(inhalt):
    """(ok, fehler) – Seite schreiben, prüfen, neu laden; bei Fehler alten Stand wiederherstellen"""
    try:
        alt = open(SEITE_DATEI, encoding='utf-8').read()
    except OSError:
        alt = None
    war_an = os.path.exists(f'/etc/apache2/sites-enabled/{SEITE}.conf')
    if alt == inhalt and war_an:
        return True, ''
    lauf(['a2enmod', '-q', 'ssl'])
    lauf(['a2enmod', '-q', 'http2'])
    with open(SEITE_DATEI, 'w', encoding='utf-8') as f:
        f.write(inhalt)
    lauf(['a2ensite', '-q', SEITE])
    code, aus = lauf(['apachectl', 'configtest'])
    if code != 0:
        if alt is None:
            lauf(['a2dissite', '-q', SEITE])
            os.remove(SEITE_DATEI)
        else:
            with open(SEITE_DATEI, 'w', encoding='utf-8') as f:
                f.write(alt)
            if not war_an:
                lauf(['a2dissite', '-q', SEITE])
        return False, 'Apache lehnt die HTTPS-Einstellung ab: ' + (aus.splitlines()[-1] if aus else 'unbekannt')
    code, aus = lauf(['systemctl', 'reload', 'apache2'])
    if code != 0:
        lauf(['systemctl', 'restart', 'apache2'])
    return True, ''


def apache_entfernen():
    if os.path.exists(f'/etc/apache2/sites-enabled/{SEITE}.conf'):
        lauf(['a2dissite', '-q', SEITE])
        lauf(['systemctl', 'reload', 'apache2'])


def lego_fehler(aus):
    """lesbare Fehlermeldung aus der Ausgabe von lego"""
    a = aus.lower()
    if 'credentials missing' in a or 'invalid token' in a or 'unauthorized' in a or 'forbidden' in a or '401' in a:
        return 'Der DNS-Anbieter lehnt den Zugangsschlüssel ab – bitte den Let\'s-Encrypt-Token prüfen.'
    if 'no such host' in a or 'dial tcp' in a or 'i/o timeout' in a:
        return 'Keine Verbindung ins Internet (Let\'s Encrypt oder DNS-Anbieter nicht erreichbar).'
    if 'ratelimit' in a or 'rate limit' in a or 'too many' in a:
        return 'Let\'s Encrypt meldet zu viele Versuche – bitte in einer Stunde noch einmal.'
    if 'propagation' in a or 'time limit exceeded' in a:
        return 'Der Prüfeintrag beim DNS-Anbieter ist nicht rechtzeitig sichtbar geworden – bitte später noch einmal versuchen.'
    if 'nxdomain' in a or 'could not find zone' in a or 'could not find the start of authority' in a:
        return 'Die Domain wurde im DNS nicht gefunden – Schreibweise prüfen, und liegt sie wirklich bei diesem Anbieter?'
    zeilen = [z for z in aus.splitlines() if z.strip()]
    return 'Zertifikat konnte nicht geholt werden: ' + (zeilen[-1][-300:] if zeilen else 'unbekannter Fehler')


def main():
    anfrage = os.path.join(DATEN, 'https-anfrage.php')
    erzwingen = os.path.exists(anfrage)
    if erzwingen:
        try:
            os.remove(anfrage)   # immer entfernen – sonst löst der Systemdienst ständig neu aus
        except OSError:
            pass
    cfg = lies('https', {})
    st = lies('https-status', {})
    alt = dict(st)
    try:
        eigen = open(MARKE, encoding='utf-8').read().strip() == ORDNER
    except OSError:
        eigen = False
    if os.geteuid() != 0 or not eigen or not os.path.isdir('/etc/apache2'):
        if cfg.get('an') and erzwingen:
            st.update(ok=False, laeuft=False, zeit=int(time.time()), fehler='HTTPS lässt sich nur auf einem eigenen Netzplan-Server mit Apache einrichten (Proxmox-Container oder VM).')
            schreibe('https-status', st)
        return 0
    if not cfg.get('an'):
        apache_entfernen()
        neu = {'an': False}
        if neu != {k: st.get(k) for k in neu} or st.get('aktiv'):
            schreibe('https-status', {'an': False, 'aktiv': False, 'zeit': int(time.time())})
        return 0
    domain = str(cfg.get('domain') or '').strip().lower()
    email = str(cfg.get('email') or '').strip()
    anbieter = cfg.get('anbieter') if cfg.get('anbieter') in ANBIETER else 'dode'
    token = str(lies('https-geheim', {}).get('token') or '')
    crt, key = os.path.join(LEGO, 'certificates', domain + '.crt'), os.path.join(LEGO, 'certificates', domain + '.key')
    st.update(an=True, domain=domain)
    fehler = ''
    if not DOMAIN.match(domain):
        fehler = 'Bitte einen gültigen Namen eintragen, z. B. netzplan.example.org.'
    elif not EMAIL.match(email):
        fehler = 'Bitte eine gültige E-Mail-Adresse eintragen (Let\'s Encrypt verlangt eine).'
    elif not token:
        fehler = 'Der Zugangsschlüssel (Token) des DNS-Anbieters fehlt.'
    if fehler:
        if erzwingen or st.get('fehler') != fehler:
            st.update(ok=False, laeuft=False, zeit=int(time.time()), fehler=fehler)
            schreibe('https-status', st)
        return 0

    bis = ablauf(crt) if os.path.isfile(crt) and os.path.isfile(key) else 0
    faellig = not bis or bis - time.time() < ERNEUERN_TAGE * 86400
    versucht_heute = time.time() - int(st.get('versuch') or 0) < 86400
    lego_meldung = st.get('lego_fehler', '') if faellig else ''
    if faellig and (erzwingen or not versucht_heute):
        st.update(laeuft=True, versuch=int(time.time()), fehler='')
        schreibe('https-status', st)
        exe = lego_holen(erzwingen)
        if not exe:
            lego_meldung = 'Das Werkzeug „lego“ ist nicht installiert und ließ sich nicht nachinstallieren (apt install lego).'
        else:
            os.makedirs(LEGO, mode=0o700, exist_ok=True)
            fd, tokdatei = tempfile.mkstemp(prefix='.np-dns-', dir=LEGO)
            try:
                with os.fdopen(fd, 'w') as f:
                    f.write(token)
                env = dict(os.environ, **{ANBIETER[anbieter][1] + '_FILE': tokdatei})
                befehl = [exe, '--accept-tos', '--email', email, '--dns', anbieter, '--domains', domain, '--path', LEGO,
                          '--dns.resolvers', '9.9.9.9:53', '--dns.resolvers', '1.1.1.1:53']
                befehl += ['renew', '--days', str(ERNEUERN_TAGE)] if bis else ['run']
                code, aus = lauf(befehl, 900, env)
            finally:
                os.remove(tokdatei)
            neu_bis = ablauf(crt) if os.path.isfile(crt) else 0
            if code == 0 and neu_bis > bis:
                bis, lego_meldung = neu_bis, ''
                st['geholt'] = int(time.time())
                os.chmod(key, 0o600)
            else:
                lego_meldung = lego_fehler(aus)
    st['lego_fehler'] = lego_meldung
    st['laeuft'] = False
    if bis:
        ok, apache_meldung = apache_einrichten(apache_seite(domain, crt, key, bool(cfg.get('umleiten'))))
        st.update(aktiv=ok, ablauf=bis, umleiten=bool(cfg.get('umleiten')), ok=ok and bis > time.time(),
                  fehler=apache_meldung or (f'Erneuern hat nicht geklappt (das Zertifikat gilt noch): {lego_meldung}' if lego_meldung else ''))
    else:
        apache_entfernen()
        st.update(aktiv=False, ok=False, ablauf=0, fehler=lego_meldung or 'Noch kein Zertifikat.')
    if st != alt or erzwingen:
        st['zeit'] = int(time.time())
        schreibe('https-status', st)
    return 0


if __name__ == '__main__':
    sys.exit(main())
