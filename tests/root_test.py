#!/usr/bin/env python3
"""
Test des root-Teils (tools/root_teil.py, tools/gemeinsam.py): Umstellung einer bestehenden Installation, und kann ein
Einbrecher mit den Rechten des Webservers etwas als root ausführen oder fremde Dateien verändern?

Verändert /etc/netzplan, /etc/cron.d/netzplan, /usr/local/lib/netzplan* und /var/lib/netzplan – läuft deshalb nur auf
GitHub (CI=true) oder ausdrücklich in einer Wegwerf-Umgebung:  sudo NP_ROOTTEST=1 python3 tests/root_test.py
"""
import http.server, json, os, pwd, shutil, subprocess, sys, tempfile, threading, time

if not (os.environ.get('CI') == 'true' or os.environ.get('NP_ROOTTEST') == '1'):
    print('root-Test übersprungen (nur auf GitHub oder mit NP_ROOTTEST=1)')
    sys.exit(0)
if os.geteuid() != 0:
    os.execvp('sudo', ['sudo', '-n', 'NP_ROOTTEST=1', sys.executable, os.path.abspath(__file__)])

QUELLE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FEST, VERS, CONF, CRON, MARKE = '/usr/local/lib/netzplan', '/usr/local/lib/netzplan-versionen', '/etc/netzplan/root-teil.json', '/etc/cron.d/netzplan', '/etc/netzplan/eigener-server'
if any(os.path.lexists(p) for p in (FEST, CONF, CRON, MARKE)):
    sys.exit('Hier ist schon ein Netzplan eingerichtet – abgebrochen.')
W = pwd.getpwnam('www-data')
FEHLER = []


def ok(bed, text):
    print(('✓ ' if bed else '✗ ') + text)
    if not bed:
        FEHLER.append(text)


def web(befehl):
    return subprocess.run(['bash', '-c', befehl], user=W.pw_uid, group=W.pw_gid, extra_groups=[W.pw_gid], capture_output=True, text=True, cwd='/')


def root(*befehl, **kw):
    return subprocess.run(list(befehl), capture_output=True, text=True, timeout=300, stdin=subprocess.DEVNULL, cwd='/', **kw)


def lies(p):
    with open(p, encoding='utf-8') as f:
        t = f.read()
    return json.loads(t.split('\n', 1)[1] if t.startswith('<?php') else t)


t = tempfile.mkdtemp(prefix='np-root-')
os.chmod(t, 0o755)
O, ZIEL = t + '/html', '/var/backups/np-root-test'
SCAN = FEST + '/tools/netzplan_scan.sh'
try:
    os.mkdir(O)
    for n in os.listdir(QUELLE):
        if n.endswith(('.php', '.html', '.json')):
            shutil.copy(os.path.join(QUELLE, n), O)
    for n in ('tools', 'js'):
        shutil.copytree(os.path.join(QUELLE, n), f'{O}/{n}', ignore=shutil.ignore_patterns('__pycache__'))
    for n in ('daten', 'bilder', 'backups'):
        os.mkdir(f'{O}/{n}')
    KOPF = '<?php http_response_code(404); exit; ?>\n'
    plan = {'meta': {'rev': 'r1', 'backup': {'ziel': ZIEL, 'taeglich': False, 'behalten': 5, 'geheim': True}, 'sources': []},
            'nets': [{'id': 'n', 'subnet': '127.0.0.0/30', 'scan': True}], 'devices': [{'id': 'd', 'name': 'Server', 'ip': '127.0.0.1'}], 'links': [], 'log': []}
    json.dump(plan, open(O + '/netzplan.json', 'w'))
    open(O + '/quellen-geheim.php', 'w').write(KOPF + '{"q1":"geheim"}')
    open(O + '/daten/konten.php', 'w').write(KOPF + '{"konten":[{"id":"k","name":"sammlung","admin":true,"totps":[{"id":"t"}]}]}')
    subprocess.run(['chown', '-R', 'www-data:www-data', O], check=True)
    os.chmod(O + '/quellen-geheim.php', 0o600)
    # Überbleibsel früherer Scans: gehört root
    open(O + '/daten/altlast.php', 'w').write(KOPF + '{}')
    os.chmod(O + '/daten/altlast.php', 0o600)
    open(CRON, 'w').write(f'*/10 * * * * root bash {O}/tools/netzplan_scan.sh >/dev/null 2>&1\n')

    # ---------- Umstellung beim ersten Lauf aus dem Web-Ordner ----------
    r = root('bash', O + '/tools/netzplan_scan.sh', '--einmal')
    ok(r.returncode == 0 and os.path.islink(FEST), f'erster Scan richtet den root-Teil ein {r.stderr[-300:]}')
    ok(FEST + '/tools/netzplan_scan.sh' in open(CRON).read() and O not in open(CRON).read(), 'Cron startet die Kopie, nicht mehr den Web-Ordner')
    alle = [os.path.join(w, x) for w, d, f in os.walk(VERS) for x in d + f] + [VERS, CONF, '/var/lib/netzplan']
    ok(all(os.lstat(p).st_uid == 0 and not os.lstat(p).st_mode & 0o022 for p in alle), 'root-Teil gehört root und ist für andere nicht beschreibbar')
    s = lies(O + '/scan.json')
    ok((any(e['ip'] == '127.0.0.1' for e in s['online']) or not shutil.which('ping')) and s['rootteil']['version'] == lies(O + '/version.json')['version'], 'Scan-Ergebnis da, mit Stand des root-Teils')
    fremd = [os.path.join(w, x) for w, d, f in os.walk(O) for x in d + f if os.lstat(os.path.join(w, x)).st_uid != W.pw_uid]
    ok(not fremd, f'im Web-Ordner gehört alles dem Webserver {fremd[:5] or ""}')
    ok(web(f'echo x >> {FEST}/tools/scan.py; mv {FEST} /tmp/x; touch {VERS}/x; echo x > {CONF}').returncode != 0 and 'x' not in os.listdir(VERS) and os.path.islink(FEST), 'Webserver kann den root-Teil nicht ändern')

    # ---------- Einbruch: Skripte im Web-Ordner austauschen ----------
    beweis = t + '/als_root'
    boese = f'import os\nif os.geteuid()==0 or os.getuid()==0: open("{beweis}","w").write("x")\n'
    for n in os.listdir(O + '/tools'):
        if n.endswith('.py'):
            web(f"cat > {O}/tools/{n} <<'X'\n{boese}X")
    web(f"echo 'touch {beweis}' > {O}/tools/netzplan_scan.sh")
    web(f"sed -i 's/\"version\":[^,]*/\"version\": \"99.0.0\"/' {O}/version.json")
    env = dict(os.environ, https_proxy='http://127.0.0.1:9', HTTPS_PROXY='http://127.0.0.1:9')   # kein GitHub: Abgleich muss sauber scheitern
    r = root('bash', SCAN, '--einmal', env=env)
    ok(r.returncode == 0 and not os.path.exists(beweis), f'ausgetauschte Skripte im Web-Ordner laufen nie als root {r.stderr[-200:]}')
    root('bash', SCAN, '--einmal', env=env)
    ok(lies(O + '/scan.json')['rootteil']['fehler'] != '', 'gescheiterter Abgleich mit GitHub steht im Scan-Ergebnis')

    # ---------- Einbruch: Verweise auf fremde Dateien und Ordner ----------
    opfer, odir = t + '/opfer', t + '/opferordner'
    open(opfer, 'w').write('original')
    os.chmod(opfer, 0o600)
    os.mkdir(odir)
    geheim = t + '/geheim'
    open(geheim, 'w').write('streng-geheim')
    os.chmod(geheim, 0o600)

    def heil():
        st = os.stat(opfer)
        return open(opfer).read() == 'original' and st.st_uid == 0 and st.st_mode & 0o777 == 0o600 and not os.listdir(odir) and os.stat(odir).st_uid == 0
    ziele = ['backup-status.json', 'backup-status.json.tmp', 'scan.json', 'netzplan.json.pflege.tmp', 'quellen-rohdaten.php', '.netzplan.lock', 'daten/verlauf.php', 'daten/update-status.php',
             'daten/https-status.php.tmp', 'daten/netzplan.db', 'daten/netzplan.db-journal', 'tools/.scan.lock', 'tools/seen.tsv', '.lego-versucht']
    for z in ziele:
        web(f'rm -rf {O}/{z}; ln -s {opfer} {O}/{z}')
    web(f"echo '{{\"art\":\"jetzt\"}}' > {O}/backup-anfrage.json; echo x > {O}/daten/https-anfrage.php; echo x > {O}/daten/update-anfrage.php; touch {O}/daten/scan-jetzt")
    root('bash', SCAN, '--auftrag', env=env)
    root('bash', SCAN, '--einmal', env=env)
    ok(heil(), 'untergeschobene Verweise: fremde Datei unverändert')
    for z in ziele:
        web(f'rm -rf {O}/{z}')
    web(f'mv {O}/daten {O}/daten.weg; ln -s {odir} {O}/daten; mv {O}/backups {O}/backups.weg; ln -s {odir} {O}/backups')
    root('bash', SCAN, '--einmal', env=env)
    root('python3', FEST + '/tools/notfall_zugang.py', '--entsperren')
    ok(heil(), 'untergeschobene Ordner: fremder Ordner unverändert')
    web(f'rm {O}/daten {O}/backups; mv {O}/daten.weg {O}/daten; mv {O}/backups.weg {O}/backups')
    web(f'rm {O}/quellen-geheim.php; ln -s {geheim} {O}/quellen-geheim.php; ln -s {geheim} {O}/bilder/a.png')
    web(f"echo '{{\"art\":\"jetzt\"}}' > {O}/backup-anfrage.json")
    root('bash', SCAN, '--auftrag', env=env)
    inhalt = subprocess.run(f'for f in {ZIEL}/*.tar.gz; do tar xzOf $f; done; cat {O}/*.json {O}/daten/*.php', shell=True, capture_output=True).stdout
    ok(b'streng-geheim' not in inhalt, 'fremde Datei gelangt weder in die Sicherung noch in den Web-Ordner')
    web(f"rm {O}/quellen-geheim.php {O}/bilder/a.png; printf '%s' '{KOPF}{{}}' > {O}/quellen-geheim.php")

    # ---------- Einbruch: Sicherungsziel im eigenen Ordner, gebastelte Sicherung ----------
    ez = '/tmp/np-boese-' + str(os.getpid())
    web(f"""mkdir -p {ez}/a/netzplan/bilder/unter {ez}/a/netzplan/tools; cd {ez}/a; echo boese > netzplan/bilder/unter/profil.sh; cp {O}/tools/scan.py netzplan/tools/; cp {O}/netzplan.json netzplan/
        tar czf {ez}/netzplan-backup-20260101-000000.tar.gz netzplan; ln -s {opfer} {ez}/.netzplan-schreibtest; ln -s {odir} {O}/bilder/unter
        python3 - <<'X'
import json
p='{O}/netzplan.json'; d=json.load(open(p)); d['meta']['backup']['ziel']='{ez}'; json.dump(d,open(p,'w'))
json.dump({{'art':'wiederherstellen','datei':'netzplan-backup-20260101-000000.tar.gz','teile':['bilder','programm']}},open('{O}/backup-anfrage.json','w'))
X""")
    root('bash', SCAN, '--auftrag', env=env)
    root('bash', SCAN, '--einmal', env=env)
    ok(heil() and not os.path.exists(beweis), 'gebastelte Sicherung schreibt nichts nach draußen und nichts in den root-Teil')
    shutil.rmtree(ez, ignore_errors=True)

    # ---------- Normaler Betrieb danach ----------
    web(f'rm {O}/bilder/unter')
    json.dump(plan, open(O + '/netzplan.json', 'w'))
    subprocess.run(f'cp {QUELLE}/tools/* {O}/tools/ 2>/dev/null; cp {QUELLE}/version.json {O}/; chown -R www-data:www-data {O}', shell=True)
    shutil.rmtree(ZIEL, ignore_errors=True)
    web(f"echo '{{\"art\":\"jetzt\"}}' > {O}/backup-anfrage.json; echo bild > {O}/bilder/b.png")
    root('bash', SCAN, '--auftrag')
    st = lies(O + '/backup-status.json')
    da = os.listdir(ZIEL) if os.path.isdir(ZIEL) else []
    ok(st['letzte']['ok'] and len(da) == 1 and os.stat(f'{ZIEL}/{da[0]}').st_uid == 0 and os.stat(f'{ZIEL}/{da[0]}').st_mode & 0o777 == 0o600, f'Sicherung angelegt, nur für root lesbar ({st["letzte"].get("fehler")}, {da})')
    n = subprocess.run(['tar', 'tzf', f'{ZIEL}/{da[0]}'], capture_output=True, text=True).stdout.split()
    ok({'netzplan/netzplan.json', 'netzplan/bilder/b.png', 'netzplan/daten/konten.php', 'netzplan/daten/netzplan.db', 'netzplan/quellen-geheim.php', 'netzplan/index.php'} <= set(n), 'Sicherung vollständig')
    ok(st['letzte']['ok'] and not [x for x in os.listdir(O) + os.listdir(O + '/daten') if '.tmp' in x or 'kopie' in x], 'keine Reste')
    time.sleep(1)
    web(f"rm {O}/bilder/b.png; echo '{{\"art\":\"wiederherstellen\",\"datei\":\"{da[0]}\",\"teile\":[\"plan\",\"bilder\",\"geheim\"]}}' > {O}/backup-anfrage.json")
    root('bash', SCAN, '--auftrag')
    st = lies(O + '/backup-status.json')
    ok(st['wiederherstellung']['ok'] and os.stat(O + '/bilder/b.png').st_uid == W.pw_uid and os.stat(O + '/quellen-geheim.php').st_mode & 0o777 == 0o600, f'Wiederherstellen klappt ({st["wiederherstellung"].get("fehler")})')

    # Datenquelle: wird ohne root-Rechte abgefragt und liefert Geräte
    class FB(http.server.BaseHTTPRequestHandler):
        def do_POST(s):
            s.rfile.read(int(s.headers.get('Content-Length') or 0))
            a = s.headers.get('SoapAction', '')
            x = '<NewX_AVM-DE_HostListPath>/liste</NewX_AVM-DE_HostListPath>' if 'HostListPath' in a else '<NewModelName>Testbox</NewModelName><NewSoftwareVersion>1</NewSoftwareVersion>' if 'DeviceInfo' in a else ''
            s.antwort(x)

        def do_GET(s):
            s.antwort('<List><Item><IPAddress>127.0.0.2</IPAddress><MACAddress>AA:BB:CC:00:00:02</MACAddress><HostName>Quellgerät</HostName><Active>1</Active></Item></List>')

        def antwort(s, x):
            s.send_response(200)
            s.end_headers()
            s.wfile.write(x.encode())

        def log_message(s, *a):
            pass
    srv = http.server.HTTPServer(('127.0.0.1', 0), FB)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    p = lies(O + '/netzplan.json')
    p['meta']['sources'] = [{'id': 'q1', 'type': 'fritzbox', 'name': 'Box', 'host': f'http://127.0.0.1:{srv.server_port}', 'user': 'u'}]
    p['devices'].append({'id': 'e', 'name': 'Umgezogen', 'ip': '127.0.0.9', 'mac': 'aa:bb:cc:00:00:02'})
    p['meta']['rohdatenBis'] = time.time() + 600
    json.dump(p, open(O + '/netzplan.json', 'w'))
    root('bash', SCAN, '--einmal')
    s = lies(O + '/scan.json')
    ok(s['quellen'] and s['quellen'][0]['ok'] and any(e['name'] == 'Quellgerät' for e in s['online']), f'Datenquelle liefert Geräte ({s["quellen"]})')
    ok(next(d for d in lies(O + '/netzplan.json')['devices'] if d['id'] == 'e')['ip'] == '127.0.0.2', 'Plan-Pflege zieht die IP nach')
    ok(os.stat(O + '/quellen-rohdaten.php').st_uid == W.pw_uid and 'Testbox' in open(O + '/quellen-rohdaten.php').read(), 'Rohdaten abgelegt')
    r = root('python3', FEST + '/tools/notfall_zugang.py', 'sammlung')
    ok(r.returncode == 0 and 'Notfall-Code' in r.stdout and web(f'cat {O}/daten/notfall.php').stdout.count('hash') == 1, 'Notfall-Code: für den Webserver lesbar')

    # ---------- Werkzeuge: ping hat wie in Container-Vorlagen seine Rechte verloren ----------
    pg = os.path.realpath(shutil.which('ping') or '/usr/bin/ping')
    if shutil.which('setcap') and os.path.exists(pg):
        bereich = open('/proc/sys/net/ipv4/ping_group_range').read()
        open('/proc/sys/net/ipv4/ping_group_range', 'w').write('1 0')
        subprocess.run(['setcap', '-r', pg], stderr=subprocess.DEVNULL)
        os.chmod(pg, 0o755)
        ok(web('ping -c1 127.0.0.1').returncode != 0, 'Ausgangslage: Webserver darf nicht pingen')
        r = root('python3', '-c', f"import sys; sys.path.insert(0, '{FEST}/tools'); sys.argv = ['x']; import scan; scan.EIGEN = True; scan.ping_rechte()")
        ok(web('ping -c1 127.0.0.1').returncode == 0, f'der Scan gibt dem Webserver das Ping-Recht zurück {r.stderr[-200:]}')
        open('/proc/sys/net/ipv4/ping_group_range', 'w').write(bereich)

    # ---------- Eigener Server: alte Systemdienste (starten den Web-Ordner) werden mit umgestellt ----------
    if os.path.isdir('/run/systemd/system'):
        for p in (FEST, CONF):
            os.remove(p)
        os.makedirs('/etc/netzplan', exist_ok=True)
        open(MARKE, 'w').write(O + '\n')
        open(CRON, 'w').write(f'*/10 * * * * root bash {O}/tools/netzplan_scan.sh >/dev/null 2>&1\n')
        open('/etc/systemd/system/netzplan-befehl.service', 'w').write(f'[Service]\nType=oneshot\nExecStart=/usr/bin/python3 {O}/tools/server_befehl.py\n')
        r = root('bash', O + '/tools/netzplan_scan.sh', '--einmal')
        U = '/etc/systemd/system/netzplan-'
        orte = [U + 'befehl.service', U + 'auftrag.service', U + 'konsole.service', '/usr/local/bin/netzplan-info', '/usr/local/bin/netzplan-anzeige', CRON]
        falsch = [p for p in orte if not os.path.isfile(p) or f'{FEST}/tools' not in open(p).read() or f'{O}/tools' in open(p).read()]
        ok(r.returncode == 0 and not falsch and open(MARKE).read().strip() == O, f'Dienste, Konsole und Cron starten die Kopie {falsch or ""} {r.stderr[-300:]}')
        aktiv = [u for u in ('befehl', 'auftrag') if root('systemctl', 'is-active', f'netzplan-{u}.path').stdout.strip() == 'active']
        ok(len(aktiv) == 2, f'Dienste warten auf Aufträge ({aktiv})')
        alt = lies(O + '/scan.json')['zeit']
        time.sleep(1)
        web(f'touch {O}/daten/scan-jetzt')
        for _ in range(60):
            time.sleep(1)
            if lies(O + '/scan.json')['zeit'] > alt:
                break
        ok(lies(O + '/scan.json')['zeit'] > alt and not os.path.exists(O + '/daten/scan-jetzt'), '„Jetzt scannen“ aus dem Browser löst über den Systemdienst einen Scan aus')
        ok('Netzplan' in root('netzplan-info').stdout, 'Befehl netzplan-info')
        root('bash', FEST + '/tools/eigener_server.sh', '--aus')
        ok(not os.path.exists(MARKE) and not os.path.exists(U + 'auftrag.path'), 'eigener_server.sh --aus räumt auf')
    else:
        print('· Systemdienste nicht geprüft (kein systemd)')

    # ---------- Neuer Stand des root-Teils: erst prüfen, dann umschalten ----------
    sys.path.insert(0, QUELLE + '/tools')
    import auto_update, root_teil
    dateien = root_teil.dateien_aus(QUELLE)
    vorher = os.path.realpath(FEST)
    try:
        root_teil.installieren(dict(dateien, **{'tools/backup.py': b'das ist kein Python ('}))
        ok(False, 'kaputter Stand wird abgelehnt')
    except RuntimeError as e:
        ok(os.path.realpath(FEST) == vorher and 'Selbsttest' in str(e), 'kaputter Stand wird abgelehnt, der alte bleibt')
    for i in range(4):
        root_teil.installieren(dict(dateien, **{'version.json': json.dumps({'version': f'98.0.{i}'}).encode(), 'tools/../boese': b'x', 'index.php': b'x'}))
    ok(root_teil.version() == '98.0.3' and len(os.listdir(VERS)) == root_teil.BEHALTEN and sorted(os.listdir(FEST)) == ['tools', 'version.json'], f'umgeschaltet, alte Stände aufgeräumt ({os.listdir(VERS)})')
    ok(root('bash', SCAN, '--einmal').returncode == 0, 'Scan läuft mit dem neuen Stand')
    roh = open(QUELLE + '/dist/netzplan-installer.php', 'rb').read()
    v = json.loads(roh[roh.find(b'__HALT_COMPILER();') + 18:])['version']
    ok('tools/gemeinsam.py' in auto_update.paket_lesen(roh, v)[1], f'Installer {v} enthält den root-Teil')
finally:
    for p in (FEST, CONF, CRON, MARKE):
        if os.path.lexists(p):
            os.remove(p)
    for p in (VERS, '/var/lib/netzplan', ZIEL, t):
        shutil.rmtree(p, ignore_errors=True)

print(f'\n{len(FEHLER)} Fehler' if FEHLER else '\nroot-Teil in Ordnung')
sys.exit(1 if FEHLER else 0)
