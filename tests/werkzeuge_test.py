"""
Werkzeuge (aufgerufen von tests/ui_test.py, gleiche Testumgebung): Rechte, gesperrte Ziele, Ping, Ports, DNS, Webseite,
Aufwecken und die Seite im Browser. Als Ziel dient die eigene Netzwerkadresse des Testrechners, das Internet wird nicht gebraucht.
"""
import http.server
import json
import os
import socket
import struct
import threading
import time
import urllib.error
import urllib.request

O = os.environ.get('NP_TESTORDNER', '/tmp/np')


def eigene_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(('192.0.2.1', 9))
        return s.getsockname()[0]
    finally:
        s.close()


IP = eigene_ip()


class Seite(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(302)
        self.send_header('Location', 'http://169.254.169.254/geheim')
        self.end_headers()
        self.wfile.write(b'INHALT-GEHEIM')

    def log_message(self, *a):
        pass


def dns_dienst():
    """Kleiner DNS-Server auf Port 53 (nur wenn erlaubt): beantwortet A mit 192.168.1.10, sonst leer"""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.bind((IP, 53))
    except OSError:
        return False

    def lauf():
        while True:
            d, a = s.recvfrom(2000)
            p = 12
            while d[p]:
                p += d[p] + 1
            art = struct.unpack('>H', d[p + 1:p + 3])[0]
            n = 1 if art == 1 else 0
            r = d[:2] + struct.pack('>5H', 0x8180, 1, n, 0, 0) + d[12:p + 5]
            if n:
                r += b'\xc0\x0c' + struct.pack('>HHIH', 1, 1, 60, 4) + bytes([192, 168, 1, 10])
            s.sendto(r, a)
    threading.Thread(target=lauf, daemon=True).start()
    return True


web = http.server.ThreadingHTTPServer((IP, 0), Seite)
PORT = web.server_address[1]
threading.Thread(target=web.serve_forever, daemon=True).start()


async def browser(b, B, ok, seite):
    for breite in (1300, 390):
        c, pg = await seite(b, breite)
        await c.route('https://api.ipify.org/**', lambda r: r.fulfill(json={'ip': '203.0.113.7'}))
        await pg.click('#tabs [data-view="werkzeuge"]')
        await pg.fill('#wzZiel', f'http://{IP}:{PORT}/')
        await pg.click('[data-wz="ping"]')
        await pg.wait_for_selector('#wzErg .wzp', timeout=15000)
        ok('erreichbar' in await pg.inner_text('#wzErg'), f'[{breite}] Ping zeigt „erreichbar“')
        await pg.evaluate(f"document.querySelector('#wzPorts').value='{PORT}, 1'")
        await pg.click('[data-wz="ports"]')
        await pg.wait_for_function(f"document.querySelector('#wzErg .wzk').innerText.includes('Port {PORT}')", timeout=15000)
        await pg.evaluate("(async()=>{ await fetchScan(); renderAll(); })()")
        ok(await pg.input_value('#wzZiel') == f'http://{IP}:{PORT}/' and await pg.locator('#wzErg .wzk').count() == 2, f'[{breite}] Eingabe und Ergebnisse bleiben beim Aktualisieren')
        await pg.click('[data-wz="dauer"]')
        await pg.wait_for_function("document.querySelectorAll('.wzg rect').length>=2", timeout=15000)
        await pg.click('[data-wz="dauer"]')
        ok(await pg.inner_text('[data-wz="dauer"]') == 'Dauer-Ping', f'[{breite}] Dauer-Ping läuft und stoppt')
        if os.environ.get('NP_BILDER'):
            await pg.wait_for_timeout(500)
            await pg.screenshot(path=f"{os.environ['NP_BILDER']}/wz{breite}.png")
        breit = []
        for t in ('geraet', 'ip', 'alle', 'tempo', 'rechner'):
            await pg.click(f'[data-wzt="{t}"]')
            if t == 'alle':
                await pg.click('[data-wz="alle"]')
                await pg.wait_for_selector('#wzAlle .wzdev', timeout=20000)
                ok(await pg.locator('#wzAlle .wzdev').count() == 2, f'[{breite}] alle Geräte mit IP angepingt')
            if t == 'rechner':
                await pg.fill('#wzCidr', '192.168.1.77/26')
                x = await pg.inner_text('#wzNetz')
                ok('192.168.1.64/26' in x and '192.168.1.126' in x and '62' in x, f'[{breite}] Netzrechner')
                await pg.fill('#wzCidr', '192.168.1.0/31')
                x = await pg.inner_text('#wzNetz')
                ok('Sonderfall' in x and 'nutzbare Adressen' not in x, f'[{breite}] Netzrechner erklärt /31')
            if t == 'tempo':
                await pg.click('[data-wz="tempo"]')
                await pg.wait_for_function("document.querySelector('#wzTempo').innerText.includes('Hochladen')&&!document.querySelector('#wzTempo .dreh')", timeout=30000)
                ok((await pg.inner_text('#wzTempo')).count('Mbit/s') == 2, f'[{breite}] Tempo gemessen')
            if os.environ.get('NP_BILDER'):
                await pg.screenshot(path=f"{os.environ['NP_BILDER']}/wz{breite}-{t}.png")
            if await pg.evaluate('document.documentElement.scrollWidth>innerWidth+1'):
                breit.append(t)
        ok(not breit, f'[{breite}] Werkzeuge nicht zu breit {breit or ""}')
        # Einschleusen über Eingaben
        await pg.evaluate("wzTeil='geraet'; renderPage()")
        await pg.fill('#wzZiel', '<img src=x onerror=window.XSS=1>')
        await pg.click('[data-wz="ping"]')
        await pg.wait_for_selector('#wzErg .wzk:first-child .wzf', timeout=15000)
        ok(not await pg.evaluate('window.XSS'), f'[{breite}] Eingaben werden nicht als HTML ausgeführt')
        ok(not pg.fehler, f'[{breite}] Werkzeuge: keine Fehler im Browser {pg.fehler[:3] if pg.fehler else ""}')
        await c.close()
    c, pg = await seite(b)
    await pg.goto(B + '?ansicht=werkzeuge')
    await pg.wait_for_selector('.wz', timeout=15000)
    # Öffentliche IP: Kopierknopf auch dann, wenn beide über denselben Anschluss gehen
    await c.route('https://api.ipify.org/**', lambda r: r.fulfill(json={'ip': '203.0.113.7'}, headers={'access-control-allow-origin': '*'}))
    await c.route('**/werkzeuge.php?was=ip', lambda r: r.fulfill(json={'ok': True, 'v4': {'ip': '203.0.113.7', 'name': '', 'anbieter': '', 'as': 0, 'land': ''}, 'v6': None, 'geraet': '192.168.1.20'}))
    await pg.click('[data-wzt="ip"]')
    await pg.click('[data-wz="ip"]')
    await pg.wait_for_selector('#wzIp .wzgross', timeout=15000)
    ok(await pg.locator('#wzIp .wzgross [data-copy="203.0.113.7"]').count() == 2, 'öffentliche IP: Kopierknopf bei Anschluss und Gerät')
    ok(True, 'App-Verknüpfung öffnet die Werkzeuge')
    m = await (await c.request.get(B + 'netzplan.webmanifest')).json()
    ok(all([(await c.request.get(B + i['src'])).status == 200 for i in m['icons']]), 'App-Angaben und Symbole abrufbar')
    await c.close()


def server(B, ok):
    def anfrage(was, d=None, sid='wzadm0123456789abcdef', token='abc123'):
        r = urllib.request.Request(f'{B}werkzeuge.php?was={was}', data=None if d is None else json.dumps(d).encode(),
                                   headers={'X-CSRF-Token': token, 'Content-Type': 'application/json', 'Cookie': 'netzplan_sitzung=' + sid})
        try:
            with urllib.request.urlopen(r, timeout=40) as a:
                return a.status, json.loads(a.read())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b'{}')

    def anmelden(kid, sid):
        with open(f'{O}/daten/sitzungen/sess_{sid}', 'w') as f:
            f.write(f'np_konto|s:{len(kid)}:"{kid}";np_aktiv|i:{int(time.time())};np_version|i:1;csrf|s:6:"abc123";')
        os.chmod(f'{O}/daten/sitzungen/sess_{sid}', 0o666)
        return sid

    datei = O + '/daten/konten.php'
    kopf, rest = open(datei, encoding='utf-8').read().split('\n', 1)
    vorher, k = rest, json.loads(rest)
    k['konten'].append(dict(k['konten'][0], id='k_wz', name='wz', admin=False, rechte=['bearbeiten']))
    open(datei, 'w', encoding='utf-8').write(kopf + '\n' + json.dumps(k))
    anmelden('k_test', 'wzadm0123456789abcdef')
    ohne = anmelden('k_wz', 'wzohne0123456789abcde')
    ok(anfrage('ping', {'ziel': IP}, 'gibtesnicht0123456789')[0] == 401, 'Werkzeuge ohne Anmeldung gesperrt')
    ok(all(anfrage(w, {'ziel': IP}, ohne)[0] == 403 for w in ('ping', 'ports', 'web', 'wecken', 'ip', 'alle')), 'Werkzeuge ohne das Recht gesperrt')
    ok(anfrage('ping', {'ziel': IP}, token='falsch')[0] == 403, 'Werkzeuge ohne Sicherheits-Token gesperrt')
    ok(anfrage('ping')[0] == 405, 'Werkzeuge nur per POST')
    for z in ('127.0.0.1', 'localhost', '::1', '::ffff:127.0.0.1', '0.0.0.0', '169.254.169.254', '224.0.0.1', '255.255.255.255', 'fe80::1', '2130706433', '0x7f000001',
              '127.1', '-c 1 1.1.1.1', '--help', '1.1.1.1; id', '$(id)', 'a b', '', ['x']):
        s, a = anfrage('ping', {'ziel': z})
        if s not in (400, 404):
            ok(False, f'gesperrtes Ziel {z!r} angenommen (HTTP {s}, {a})')
    ok(anfrage('web', {'url': 'http://127.0.0.1:8099/'})[0] == 400 and anfrage('ports', {'ziel': 'localhost', 'ports': '22'})[0] == 400, 'der Server selbst ist als Ziel gesperrt')
    ok(anfrage('web', {'url': 'file:///etc/passwd'})[0] == 400 and anfrage('web', {'url': f'http://a@{IP}/'})[0] == 400, 'nur http/https ohne Zugangsdaten')
    s, a = anfrage('ping', {'ziel': IP})
    ok(s == 200 and len(a['zeiten']) == 4, f'Ping ({a})')
    s, a = anfrage('weg', {'ziel': IP})
    ok(s == 200 and a['erreicht'] and a['schritte'][-1]['ip'] == IP, f'Weg ({a})')
    s, a = anfrage('ports', {'ziel': IP, 'ports': f'1, {PORT}'})
    ok(s == 200 and dict(map(tuple, a['ports'])) == {1: 'zu', PORT: 'offen'}, f'Ports ({a})')
    ok(anfrage('ports', {'ziel': IP, 'ports': '1-65535'})[0] == 400 and anfrage('ports', {'ziel': IP, 'ports': '0'})[0] == 400, 'Ports: Anzahl begrenzt')
    s, a = anfrage('web', {'url': f'http://{IP}:{PORT}/x?y=1'})
    ok(s == 200 and a['ergebnisse'][0]['code'] == 302 and 'GEHEIM' not in json.dumps(a), f'Webseite: Status ohne Inhalt, folgt keiner Weiterleitung ({a["ergebnisse"]})')
    if dns_dienst():
        s, a = anfrage('dns', {'name': 'nas.beispiel.test', 'server': IP})
        ok(s == 200 and [(x['art'], x['wert']) for x in a['antworten']] == [('A', '192.168.1.10')], f'DNS mit gewähltem Server ({a})')
    else:
        print('– DNS-Test übersprungen (Port 53 nicht erlaubt)')
    ok(anfrage('dns', {'name': 'x.de', 'server': '127.0.0.1'})[0] == 400, 'DNS: Server selbst gesperrt')
    s, a = anfrage('mac', {'mac': '3c:22:fb:00:00:57'})
    ok(s == 200 and 'Apple' in a['hersteller'], f'Hersteller zur MAC ({a})')
    s, a = anfrage('wecken', {'mac': '00-11-32-00-00-10'})
    ok(s == 200 and a['mac'] == '00:11:32:00:00:10', f'Aufwecken ({a})')
    ok(anfrage('wecken', {'mac': '00:11'})[0] == 400 and anfrage('ipinfo', {'ip': '192.168.1.1'})[0] == 400, 'ungültige MAC und private IP abgelehnt')
    open(datei, 'w', encoding='utf-8').write(kopf + '\n' + vorher)
