"""
Zwei Leute arbeiten gleichzeitig am selben Plan, angefangene Anmeldungen, Zurückgehen auf eine frühere Version
(aufgerufen von tests/ui_test.py, gleiche Testumgebung).
"""
import base64
import gzip
import hashlib
import hmac
import json
import os
import struct
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

from schutz_test import KONTEN, O, PLAN, lies, schreib

SITZ = 'netzplan_sitzung'


def anmelden(kid, sid, version=1):
    p = f'{O}/daten/sitzungen/sess_{sid}'
    with open(p, 'w') as f:
        f.write(f'np_konto|s:{len(kid)}:"{kid}";np_aktiv|i:{int(time.time())};np_version|i:{version};csrf|s:6:"abc123";np_bestaetigt|i:{int(time.time())};')
    os.chmod(p, 0o666)
    return sid


async def fenster(b, B, sid):
    c = await b.new_context(viewport={'width': 1300, 'height': 900})
    await c.add_cookies([{'name': SITZ, 'value': sid, 'url': B}])
    pg = await c.new_page()
    pg.fehler = []
    pg.on('pageerror', lambda e: pg.fehler.append(str(e)))
    await pg.goto(B)
    await pg.wait_for_function("typeof data!=='undefined' && !!data && !!scan && !!basis", timeout=20000)
    # nichts im Hintergrund nachladen – geprüft wird das Zusammenführen beim Speichern
    await pg.evaluate("window.anwesenheit=async()=>{}; edit=true;")
    return c, pg


async def gleichzeitig(b, B, ok):
    k = lies(KONTEN)
    k['konten'].append(dict(k['konten'][0], id='k_zwei', name='zwei', admin=False, rechte=['bearbeiten']))
    schreib(KONTEN, k)
    c1, eins = await fenster(b, B, anmelden('k_test', 'einseinseinseins0001'))
    c2, zwei = await fenster(b, B, anmelden('k_zwei', 'zweizweizweizwei0002'))
    dev = "const D=id=>data.devices.find(d=>d.id===id);"

    async def tun(pg, js):
        return await pg.evaluate("(async()=>{" + dev + js + "setDirty(true); const r=await serverSpeichern(false); if(r.ok) setDirty(false); return r;})()")

    async def stand():
        return {d['id']: d for d in lies(PLAN)['devices']}

    # 1. verschiedene Dinge: beides bleibt
    r1 = await tun(eins, "D('nas').notes='von eins'; data.devices.push({id:'neu1',name:'Neu von eins',type:'pc',photos:[],pos:{x:0,y:0}}); logEntry('eins');")
    r2 = await tun(zwei, "D('router').notes='von zwei'; D('nas').model='Modell zwei'; data.links.push({id:'lneu',from:'router',to:'inet',kind:'wlan'}); logEntry('zwei');")
    s = await stand()
    ok(r1['ok'] and r2['ok'] and r2['zusammen'], f'gleichzeitig: zweites Speichern führt zusammen ({r1}, {r2})')
    ok(s['nas']['notes'] == 'von eins' and s['nas']['model'] == 'Modell zwei' and s['router']['notes'] == 'von zwei' and 'neu1' in s
       and any(x['id'] == 'lneu' for x in lies(PLAN)['links']), 'gleichzeitig: Änderungen beider Seiten sind im Plan')
    ok(await zwei.evaluate("data.devices.some(d=>d.id==='neu1')"), 'gleichzeitig: das zweite Fenster zeigt auch die Änderungen des ersten')
    log = {x['msg']: x.get('user') for x in json.loads(await (await eins.request.get(B + 'daten.php?was=log')).text())['log']}
    ok(log.get('eins') == 'test' and log.get('zwei') == 'zwei', f'gleichzeitig: Protokoll nennt die richtige Person ({log.get("eins")}, {log.get("zwei")})')

    # 2. dasselbe Feld: es wird gefragt, und die Antwort gilt
    for haken, soll in ((True, 'zwei'), (False, 'eins')):
        await eins.evaluate("zusammenfuehren(true)")
        await zwei.evaluate("zusammenfuehren(true)")
        await tun(eins, f"D('nas').name='Name eins {haken}'; D('router').room='Keller {haken}';")
        lauf = zwei.evaluate("(async()=>{" + dev + f"D('nas').name='Name zwei {haken}'; setDirty(true); const r=await serverSpeichern(false); if(r.ok) setDirty(false); return r;" + "})()")
        import asyncio
        t = asyncio.ensure_future(lauf)
        await zwei.wait_for_selector('dialog[open] input[name="k0"]', timeout=10000)
        n = await zwei.locator('dialog[open] input[type=checkbox]').count()
        if not haken:
            await zwei.uncheck('dialog[open] input[name="k0"]')
        await zwei.click('dialog[open] button[type=submit]')
        r = await t
        s = await stand()
        ok(r['ok'] and n == 1 and s['nas']['name'] == f'Name {soll} {haken}' and s['router']['room'] == f'Keller {haken}',
           f'gleiches Feld geändert: eine Rückfrage, „{"meine" if haken else "andere"} Fassung“ gilt ({s["nas"]["name"]})')

    # 3. einer löscht, was der andere nicht angefasst hat → gelöscht; abbrechen ändert nichts
    await eins.evaluate("zusammenfuehren(true)")
    await zwei.evaluate("zusammenfuehren(true)")
    await tun(eins, "data.devices=data.devices.filter(d=>d.id!=='neu1');")
    r = await tun(zwei, "D('router').notes='nochmal';")
    s = await stand()
    ok(r['ok'] and 'neu1' not in s and s['router']['notes'] == 'nochmal' and len(s) == 3, 'gelöschtes Gerät kommt durch das Zusammenführen nicht zurück')
    await eins.evaluate("zusammenfuehren(true)")
    await tun(eins, "D('nas').notes='A';")
    vorher = open(PLAN, encoding='utf-8').read()
    t = asyncio.ensure_future(zwei.evaluate("(async()=>{" + dev + "D('nas').notes='B'; setDirty(true); return await serverSpeichern(false);})()"))
    await zwei.wait_for_selector('dialog[open] input[name="k0"]', timeout=10000)
    await zwei.keyboard.press('Escape')
    r = await t
    ok(not r['ok'] and open(PLAN, encoding='utf-8').read() == vorher and await zwei.evaluate("data.devices.find(d=>d.id==='nas').notes") == 'B', 'Rückfrage abgebrochen: Plan unverändert, eigene Änderung noch da')
    ok(not eins.fehler and not zwei.fehler, f'gleichzeitig: keine Fehler im Browser {(eins.fehler + zwei.fehler)[:3] or ""}')
    await c1.close()
    await c2.close()


def anmeldeschritt(B, ok):
    """Eine offen gebliebene Seite „Code-App einrichten“ darf eine inzwischen eingerichtete Code-App nicht ersetzen"""
    def code(sec):
        h = hmac.new(base64.b32decode(sec + '=' * (-len(sec) % 8)), struct.pack('>Q', int(time.time()) // 30), hashlib.sha1).digest()
        o = h[19] & 15
        return '%06d' % ((struct.unpack('>I', h[o:o + 4])[0] & 0x7fffffff) % 1000000)

    def anfrage(sid, **d):
        r = urllib.request.Request(B + 'anmelden.php', data=urllib.parse.urlencode({'t': 'abc123', **d}).encode(), headers={'Cookie': f'{SITZ}={sid}'})
        with urllib.request.urlopen(r, timeout=30) as x:
            return x.read().decode()

    def sitzung(sid):
        p = f'{O}/daten/sitzungen/sess_{sid}'
        open(p, 'w').write('csrf|s:6:"abc123";')
        os.chmod(p, 0o666)

    def secret(html):
        return html.split('class="secret">')[1].split('<')[0].replace(' ', '')

    def konto():
        return next(x for x in lies(KONTEN)['konten'] if x['id'] == 'k_frisch')
    k = lies(KONTEN)
    k['konten'].append(dict(k['konten'][0], id='k_frisch', name='frisch', admin=False, rechte=[], totps=[]))
    schreib(KONTEN, k)
    for s in ('fremdfremdfremd000001', 'echtechtechtecht00002'):
        sitzung(s)
    fremd = secret(anfrage('fremdfremdfremd000001', aktion='login', name='frisch', pw='Test#Netzplan42'))
    echt = secret(anfrage('echtechtechtecht00002', aktion='login', name='frisch', pw='Test#Netzplan42'))
    anfrage('echtechtechtecht00002', aktion='einrichten', code=code(echt))
    ok([t['secret'] for t in konto()['totps']] == [echt], 'Code-App einrichten: klappt beim ersten Anmelden')
    t = anfrage('fremdfremdfremd000001', aktion='einrichten', code=code(fremd))
    ok([x['secret'] for x in konto()['totps']] == [echt] and 'gilt nicht mehr' in t, 'offen gebliebene Einrichtungsseite ersetzt die Code-App nicht')
    # Passwort inzwischen geändert: der angefangene Code-Schritt gilt nicht mehr
    sitzung('fremdfremdfremd000001')
    anfrage('fremdfremdfremd000001', aktion='login', name='frisch', pw='Test#Netzplan42')
    k = lies(KONTEN)
    next(x for x in k['konten'] if x['id'] == 'k_frisch')['version'] += 1
    schreib(KONTEN, k)
    t = anfrage('fremdfremdfremd000001', aktion='code', code='000000')
    ok('gilt nicht mehr' in t, 'nach einer Änderung am Konto beginnt die Anmeldung von vorn')


async def zurueck(b, B, ok):
    jetzt = lies(O + '/version.json')['version']
    os.makedirs(O + '/backups', exist_ok=True)

    def sichern(ver, zusatz):
        d = {}
        for n in os.listdir(O):
            if n.endswith(('.php', '.html')) and n != 'quellen-geheim.php':
                d[n] = open(f'{O}/{n}', 'rb').read()
        for w, _, ns in os.walk(O + '/js'):
            for n in ns:
                d[os.path.relpath(os.path.join(w, n), O)] = open(os.path.join(w, n), 'rb').read()
        d['version.json'] = json.dumps({'version': ver, 'datum': '2026-01-01', 'aenderungen': []}).encode()
        d['js/alt-marke.js'] = zusatz.encode()
        p = f'{O}/backups/programm-{ver}-20260102-030405.json.gz'
        open(p, 'wb').write(gzip.compress(json.dumps({'version': ver, 'kodierung': 'roh', 'dateien': {a: base64.b64encode(i).decode() for a, i in d.items()}}).encode()))
    sichern('1.0.1', '/* 101 */')
    sichern('1.0.2', '/* 102 */')
    open(f'{O}/backups/programm-99.0.0-20260102-030405.json.gz', 'wb').write(b'x')
    plan, konten = open(PLAN).read(), len(lies(KONTEN)['konten'])

    def post(sid, d):
        r = urllib.request.Request(B + 'paket.php?zurueck', data=json.dumps(d).encode(), headers={'Cookie': f'{SITZ}={sid}', 'X-CSRF-Token': 'abc123'})
        try:
            with urllib.request.urlopen(r, timeout=60) as x:
                return x.status
        except urllib.error.HTTPError as e:
            return e.code
    ok(post(anmelden('k_zwei', 'zweizweizweizwei0002'), {'datei': 'programm-1.0.2-20260102-030405.json.gz'}) == 403, 'Zurückgehen: nur für Admins')
    adm = anmelden('k_test', 'einseinseinseins0001')
    ok(post(adm, {'datei': 'programm-99.0.0-20260102-030405.json.gz'}) == 400 and post(adm, {'datei': '../daten/konten.php'}) == 400 and lies(O + '/version.json')['version'] == jetzt, 'Zurückgehen: nur vorhandene frühere Versionen')
    c = await b.new_context(viewport={'width': 1300, 'height': 900})
    await c.add_cookies([{'name': SITZ, 'value': adm, 'url': B}])
    pg = await c.new_page()
    await pg.goto(B)
    await pg.wait_for_function("typeof data!=='undefined' && !!data && !!scan", timeout=20000)
    await pg.evaluate("(()=>{view='settings'; setSec='system'; setTeilWahl.system='version'; setListe=false; renderAll();})()")
    await pg.wait_for_selector('[data-updzurueck]', timeout=10000)
    await pg.click('[data-updzurueck]')
    await pg.wait_for_selector('dialog[open] select[name=datei]')
    n = await pg.locator('dialog[open] select[name=datei] option').all_inner_texts()
    if os.environ.get('NP_BILDER'):
        await pg.screenshot(path=os.environ['NP_BILDER'] + '/zurueck.png')
    ok(len(n) == 2 and n[0].startswith('1.0.2'), f'Zurückgehen: Auswahl zeigt frühere Versionen, neueste zuerst ({n})')
    await pg.click('dialog[open] button[type=submit]')
    await pg.wait_for_function("window.NP_KONTO && NP_KONTO.version==='1.0.2'", timeout=30000)
    ok(open(O + '/js/alt-marke.js').read() == '/* 102 */' and open(PLAN).read() == plan and len(lies(KONTEN)['konten']) == konten, 'Zurückgehen: frühere Version läuft, Plan und Konten unverändert')
    ok(lies(O + '/daten/update.php').get('uebersprungen') == jetzt, 'Zurückgehen: verlassene Version wird nicht von selbst wieder eingespielt')
    await c.close()
    # dasselbe an der Konsole, wenn sich die Oberfläche nicht mehr öffnen lässt
    r = subprocess.run([sys.executable, O + '/tools/auto_update.py', O, '--zurueck'], capture_output=True, text=True, timeout=120)
    ok(r.returncode == 0 and lies(O + '/version.json')['version'] == '1.0.1' and open(O + '/js/alt-marke.js').read() == '/* 101 */', f'Zurückgehen an der Konsole {r.stderr[-200:]}')
    r = subprocess.run([sys.executable, O + '/tools/auto_update.py', O, '--zurueck'], capture_output=True, text=True, timeout=120)
    ok(r.returncode == 1 and lies(O + '/version.json')['version'] == '1.0.1', 'Zurückgehen: ohne ältere Sicherung passiert nichts')
