"""
Schutz vor Datenverlust und fremdem Zugriff (aufgerufen von tests/ui_test.py, gleiche Testumgebung):
Ladefehler, beschädigte Dateien, Ziel gespeicherter Passwörter, Name im Protokoll, Schreibfehler.
"""
import json
import os
import time
import urllib.error
import urllib.request

O = os.environ.get('NP_TESTORDNER', '/tmp/np')
KOPF = '<?php http_response_code(404); exit; ?>\n'
KONTEN = O + '/daten/konten.php'
PLAN = O + '/netzplan.json'


def lies(p):
    t = open(p, encoding='utf-8').read()
    return json.loads(t.split('\n', 1)[1] if t.startswith('<?php') else t)


def schreib(p, d):
    with open(p, 'w', encoding='utf-8') as f:
        f.write((KOPF if p.endswith('.php') else '') + json.dumps(d, ensure_ascii=False))


async def browser(b, B, ok):
    """Plan lässt sich beim Öffnen nicht laden: nichts Falsches zeigen, nichts überschreiben, danach von selbst weiter"""
    vorher = open(PLAN, encoding='utf-8').read()
    c = await b.new_context(viewport={'width': 1300, 'height': 900})
    await c.add_cookies([{'name': 'netzplan_sitzung', 'value': 'testsitzung0123456789', 'url': B}])
    pg = await c.new_page()
    fehler, kaputt = [], [True]
    pg.on('pageerror', lambda e: fehler.append(str(e)))

    async def antwort(r):
        await (r.fulfill(status=503, json={'ok': False}) if kaputt[0] else r.continue_())
    await c.route('**/daten.php?was=plan*', antwort)
    await pg.goto(B)
    await pg.wait_for_function("typeof planFehlt!=='undefined' && planFehlt && !!scan", timeout=20000)
    await pg.wait_for_timeout(500)
    ok('konnte nicht geladen werden' in await pg.inner_text('#banner'), 'Ladefehler: Meldung statt Startdaten')
    ok(await pg.evaluate('data.devices.length') == 0, 'Ladefehler: keine erfundenen Geräte')
    r = await pg.evaluate("""(async()=>{ data.devices.push({id:'x1',name:'X',type:'other',pos:{x:0,y:0},photos:[]}); setDirty(true); await save();
        return [dirty, await saveQuiet(), localStorage.getItem(draftKey)]; })()""")
    ok(r == [False, False, None], f'Ladefehler: Speichern gesperrt, kein Zwischenstand ({r})')
    ok(open(PLAN, encoding='utf-8').read() == vorher, 'Ladefehler: gespeicherter Plan unverändert')
    kaputt[0] = False
    await pg.wait_for_function("typeof planFehlt!=='undefined' && !planFehlt && typeof data!=='undefined' && data && data.devices.length===3", timeout=15000)
    ok(True, 'Ladefehler: lädt von selbst neu, sobald der Plan wieder da ist')
    # ohne gemeinsame Grundlage wird nie zusammengeführt
    r = await pg.evaluate("(async()=>{ basis=null; data.devices=[]; const x=await serverSpeichern(false); return [x.ok, x.error]; })()")
    ok(r[0] is False and 'neu laden' in r[1], f'ohne Grundlage kein Zusammenführen ({r})')
    ok(len(lies(PLAN)['devices']) == 3, 'ohne Grundlage: Geräte noch da')
    ok(not fehler, f'Ladefehler: keine Fehler im Browser {fehler[:3] if fehler else ""}')
    await c.close()


def server(B, ok):
    def anfrage(pfad, d=None, sid=None, **kopf):
        h = {'X-CSRF-Token': 'abc123', 'Content-Type': 'application/json', **{k.replace('_', '-'): v for k, v in kopf.items()}}
        if sid:
            h['Cookie'] = 'netzplan_sitzung=' + sid
        try:
            with urllib.request.urlopen(urllib.request.Request(B + pfad, data=None if d is None else json.dumps(d).encode(), headers=h), timeout=20) as r:
                return r.status, r.read().decode()
        except urllib.error.HTTPError as e:
            return e.code, e.read().decode()

    def anmelden(kid, sid):
        with open(f'{O}/daten/sitzungen/sess_{sid}', 'w') as f:
            f.write(f'np_konto|s:{len(kid)}:"{kid}";np_aktiv|i:{int(time.time())};np_version|i:1;csrf|s:6:"abc123";np_bestaetigt|i:{int(time.time())};')
        os.chmod(f'{O}/daten/sitzungen/sess_{sid}', 0o666)
        return sid

    k = lies(KONTEN)
    for kid, rechte in (('k_ein', ['einstellungen', 'backup']), ('k_zug', ['einstellungen', 'backup', 'zugangsdaten'])):
        k['konten'].append(dict(k['konten'][0], id=kid, name=kid, admin=False, rechte=rechte))
    schreib(KONTEN, k)
    ein, zug, adm = anmelden('k_ein', 'einsitzung0123456789a'), anmelden('k_zug', 'zugsitzung0123456789a'), anmelden('k_test', 'admsitzung0123456789a')
    p = lies(PLAN)
    p['meta']['sources'] = [{'id': 'q1', 'type': 'unifi', 'name': 'WLAN', 'host': 'https://192.168.1.2:8443', 'user': 'a'},
                            {'id': 'q2', 'type': 'snmp', 'name': 'Ohne Passwort', 'host': '192.168.1.1'}]
    p['meta']['backup']['kopie'] = {'an': True, 'art': 'smb', 'ziel': '//nas/Backup', 'benutzer': 'b'}
    schreib(PLAN, p)
    schreib(O + '/quellen-geheim.php', {'q1': 'geheim', '_bkkopie': 'geheim'})

    def speichern(sid, aendern):
        d = json.loads(anfrage('daten.php?was=plan', sid=sid)[1])
        aendern(d)
        return anfrage('save.php?action=save', d, sid, X_NP_Basis=d['meta'].get('rev', ''))

    def quelle(i, **w):
        return lambda d: d['meta']['sources'][i].update(w)
    ok(speichern(ein, quelle(0, host='http://192.168.1.99'))[0] == 403, 'Passwort-Ziel: Adresse ändern ohne Recht „Zugangsdaten“ abgelehnt')
    ok(speichern(ein, quelle(0, type='snmp'))[0] == 403, 'Passwort-Ziel: Art ändern abgelehnt')
    ok(speichern(ein, lambda d: d['meta']['sources'].append(dict(d['meta']['sources'][0], host='http://192.168.1.99')))[0] == 403, 'Passwort-Ziel: zweite Quelle mit gleicher Kennung abgelehnt')
    ok(speichern(ein, lambda d: d['meta']['backup']['kopie'].update(ziel='//fremd/Backup'))[0] == 403, 'Passwort-Ziel: anderer Server für die Kopie abgelehnt')
    ok(lies(PLAN)['meta']['sources'][0]['host'] == 'https://192.168.1.2:8443', 'Passwort-Ziel: Adresse unverändert')
    ok(speichern(ein, quelle(0, name='WLAN neu', enabled=False))[0] == 200, 'Quelle umbenennen und abschalten geht weiter')
    ok(speichern(ein, quelle(1, host='192.168.1.3'))[0] == 200, 'Quelle ohne Passwort: Adresse ändern geht weiter')
    ok(speichern(ein, lambda d: d['meta']['backup']['kopie'].update(ziel='//nas/Backup/Ordner'))[0] == 200, 'Kopie: anderer Ordner auf demselben Server geht weiter')
    ok(speichern(zug, quelle(0, host='https://192.168.1.4:8443'))[0] == 200, 'mit Recht „Zugangsdaten“ lässt sich die Adresse ändern')

    r = speichern(ein, lambda d: (d['meta'].update(title='Protokolltest'), d['log'].append({'t': '2026-01-02T03:04:05.000Z', 'msg': 'Namenstest', 'user': 'test'})))
    log = {x['msg']: x.get('user') for x in json.loads(anfrage('daten.php?was=log', sid=ein)[1])['log']}
    ok(r[0] == 200 and log.get('Namenstest') == 'k_ein', f'Protokoll: Name vom Konto, nicht vom Browser ({log.get("Namenstest")})')
    ok(log.get('Titel geändert (Test)') == 'test', 'Protokoll: ältere Einträge behalten ihren Namen')

    gut = open(PLAN, encoding='utf-8').read()
    d = json.loads(anfrage('daten.php?was=plan', sid=adm)[1])
    with open(PLAN, 'w', encoding='utf-8') as f:
        f.write(gut[:len(gut) // 2])
    ok(anfrage('save.php?action=save', d, adm, X_NP_Basis='')[0] == 503 and open(PLAN, encoding='utf-8').read() == gut[:len(gut) // 2], 'beschädigter Plan wird nicht überschrieben')
    with open(PLAN, 'w', encoding='utf-8') as f:
        f.write(gut)

    # beschädigte Kontendatei; danach ein Schreibfehler (ein Ordner an Stelle der Datei lässt das Umbenennen scheitern, auch als root)
    neu = {'name': 'neuer', 'passwort': 'Tr4um#Zebra.Wolke', 'rechte': []}
    gut = open(KONTEN, encoding='utf-8').read()
    for inhalt, name in ((gut[:len(gut) // 2], 'halbe Datei'), ('', 'leere Datei')):
        with open(KONTEN, 'w', encoding='utf-8') as f:
            f.write(inhalt)
        s, t = anfrage('anmelden.php')
        ok(s == 503 and 'beschädigt' in t and 'noch kein Konto' not in t, f'Kontendatei beschädigt ({name}): Anmeldung gesperrt (HTTP {s})')
        ok(anfrage('daten.php?was=plan', sid=adm)[0] == 503 and open(KONTEN, encoding='utf-8').read() == inhalt, f'Kontendatei beschädigt ({name}): nichts lesbar, nichts überschrieben')
    with open(KONTEN, 'w', encoding='utf-8') as f:
        f.write(gut)
    mail = O + '/daten/mail.php'
    if os.path.exists(mail):
        os.remove(mail)
    os.mkdir(mail)
    s, t = anfrage('konten.php?aktion=mail_speichern', {'host': 'mail.example.org'}, adm)
    os.rmdir(mail)
    ok(s == 500 and 'Nicht gespeichert' in t, f'Schreibfehler wird gemeldet (HTTP {s})')
    s, t = anfrage('konten.php?aktion=mail_speichern', {'bei_stoerung': False}, adm)
    ok(s == 200 and lies(mail)['bei_stoerung'] is False, f'Hinweis bei Störungen abschaltbar (HTTP {s})')
    ein_datei, weg = O + '/daten/einrichtung.php', O + '/daten/einrichtung.weg'
    os.rename(ein_datei, weg)
    os.mkdir(ein_datei)
    s, t = anfrage('konten.php?aktion=zugriff_speichern', {'geteilt': ['192.168.1.1']}, adm)
    os.rmdir(ein_datei)
    os.rename(weg, ein_datei)
    ok(s == 500 and 'Nicht gespeichert' in t, f'Schreibfehler beim Ändern wird gemeldet (HTTP {s})')
    s, t = anfrage('konten.php?aktion=anlegen', neu, adm)
    ok(s == 200 and 'neuer' in open(KONTEN, encoding='utf-8').read(), f'Konto anlegen geht weiter (HTTP {s})')
