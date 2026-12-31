#!/usr/bin/env python3
"""
Test der Störungsmeldungen (tools/stoerung.py): Wann geht eine Mail raus, wann nicht? Ohne echten Versand, mit gestellter Uhr.
  python3 tests/stoerung_test.py
"""
import json, os, shutil, subprocess, sys, tempfile

QUELLE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FEHLER = []
H, TAG, T0 = 3600, 86400, 1_800_000_000
KOPF = '<?php http_response_code(404); exit; ?>\n'


def ok(bed, text):
    print(('✓ ' if bed else '✗ ') + text)
    if not bed:
        FEHLER.append(text)


t = tempfile.mkdtemp(prefix='np-stoerung-')
O = t + '/np'
os.makedirs(O + '/daten')
for n in os.listdir(QUELLE):
    if n.endswith('.php') or n == 'version.json':
        shutil.copy(os.path.join(QUELLE, n), O)
for n in ('tools', 'lib'):
    shutil.copytree(os.path.join(QUELLE, n), f'{O}/{n}', ignore=shutil.ignore_patterns('__pycache__'))
sys.path.insert(0, O + '/tools')
import gemeinsam as g
import stoerung


def daten(name, d):
    open(f'{O}/daten/{name}.php', 'w').write(KOPF + json.dumps(d))


def datei(name, d):
    json.dump(d, open(f'{O}/{name}', 'w'))


def neu(mail=None, **plan_backup):
    for n in ('stoerungen', 'update', 'update-status', 'https', 'https-status'):
        if os.path.exists(f'{O}/daten/{n}.php'):
            os.remove(f'{O}/daten/{n}.php')
    datei('backup-status.json', {})
    datei('netzplan.json', {'meta': {'title': 'Test', 'backup': plan_backup}})
    daten('mail', {'aktiv': True} if mail is None else mail)


geht = [True]


def lauf(zeit, root_fehler=''):
    """→ was verschickt werden sollte, z. B. ['stoerung sicherung']"""
    def senden(ev):
        return [e['schluessel'] for e in ev] if geht[0] else []
    return [f"{e['art']} {e['schluessel']}" for e in stoerung.pruefen(senden, root_fehler, zeit)]


BK = dict(ziel='/x', taeglich=True)
kaputt = {'letzte': {'ok': False, 'fehler': 'keine Schreibrechte'}, 'letzte_ok': T0 - TAG}
heil = {'letzte': {'ok': True, 'datei': 'a'}, 'letzte_ok': T0}
try:
    neu(**BK); datei('backup-status.json', kaputt)
    ok(lauf(T0) == [] and lauf(T0 + 50 * 60) == [], 'kurzer Aussetzer: keine Mail')
    datei('backup-status.json', heil)
    ok(lauf(T0 + 55 * 60) == [], 'von selbst erledigt: auch keine Entwarnung')
    datei('backup-status.json', kaputt)
    ok(lauf(T0 + H) == [] and lauf(T0 + 2 * H) == ['stoerung sicherung'], 'Sicherung klappt eine Stunde lang nicht: Mail')
    ok(lauf(T0 + 3 * H) == [] and lauf(T0 + 3 * TAG) == [], 'danach nicht bei jedem Scan')
    ok(lauf(T0 + 7 * TAG + 2 * H) == ['stoerung sicherung'], 'Erinnerung nach 7 Tagen')
    datei('backup-status.json', dict(heil, letzte_ok=T0 + 7 * TAG + 3 * H))
    ok(lauf(T0 + 7 * TAG + 3 * H) == ['stoerung_ende sicherung'] and lauf(T0 + 7 * TAG + 4 * H) == [], 'klappt wieder: eine Mail')

    neu(**BK); datei('backup-status.json', kaputt); lauf(T0); geht[0] = False
    ok(lauf(T0 + H) == ['stoerung sicherung'] and lauf(T0 + H + 600) == [], 'Versand gescheitert: nicht bei jedem Scan neu versuchen')
    geht[0] = True
    ok(lauf(T0 + 2 * H) == ['stoerung sicherung'] and lauf(T0 + 3 * H) == [], 'Mail nach einer Stunde nachgeholt')
    geht[0] = False; datei('backup-status.json', heil)
    ok(lauf(T0 + 4 * H) == ['stoerung_ende sicherung'] and lauf(T0 + 4 * H + 600) == [], 'Entwarnung gescheitert')
    geht[0] = True
    ok(lauf(T0 + 5 * H) == ['stoerung_ende sicherung'] and lauf(T0 + 6 * H) == [], 'Entwarnung nachgeholt')

    neu(**BK); lauf(T0)
    ok(lauf(T0 + 29 * H) == [] and lauf(T0 + 31 * H) == [] and lauf(T0 + 56 * H) == ['stoerung sicherung'], 'tägliche Sicherung läuft gar nicht: Mail')
    neu(ziel='/x', taeglich=False); datei('backup-status.json', kaputt)
    ok(lauf(T0) == [] and lauf(T0 + 9 * TAG) == [], 'tägliche Sicherung aus: keine Mail')
    neu(ziel='/x', taeglich=True, kopie={'an': True}); datei('backup-status.json', dict(heil, letzte_ok=T0 + H, kopie={'ok': False, 'datei': 'a', 'fehler': 'NAS aus'}))
    ok(lauf(T0) == [] and lauf(T0 + H) == ['stoerung kopie'], 'zusätzliche Kopie klappt nicht: Mail')

    neu({'aktiv': False}, **BK); datei('backup-status.json', kaputt)
    ok(lauf(T0) == [] and lauf(T0 + 2 * H) == [], 'Mailversand aus: nichts')
    daten('mail', {'aktiv': True, 'bei_stoerung': False})
    ok(lauf(T0 + 3 * H) == [], 'Hinweis abgeschaltet: nichts')
    daten('mail', {'aktiv': True, 'bei_stoerung': True})
    ok(lauf(T0 + 4 * H) == ['stoerung sicherung'], 'später eingeschaltet: laufende Störung wird gemeldet')

    neu(); daten('update', {'auto': True}); daten('update-status', {'meldung': 'fehler', 'fehler': 'kein Internet'})
    ok(lauf(T0) == [] and lauf(T0 + 24 * H) == [] and lauf(T0 + 26 * H) == ['stoerung update'], 'automatisches Update: erst beim zweiten Fehlschlag')
    daten('update', {'auto': False})
    neu(); daten('update-status', {'meldung': 'fehler'})
    ok(lauf(T0) == [] and lauf(T0 + 3 * TAG) == [], 'Update von Hand: keine Mail')
    neu()
    ok(lauf(T0, 'GitHub nicht erreichbar') == [] and lauf(T0 + 4 * H, 'GitHub nicht erreichbar') == ['stoerung skripte'], 'Server-Skripte nicht nachgezogen: Mail')

    g.eigener_server = lambda: True
    neu(); daten('https', {'an': True}); daten('https-status', {'ablauf': T0 + 29 * TAG, 'fehler': 'Erneuern hat nicht geklappt'})
    ok(lauf(T0) == [] and lauf(T0 + 2 * TAG) == [] and lauf(T0 + 3 * TAG) == ['stoerung zertifikat'], 'Zertifikat lange gültig: erst nach 3 Tagen')
    daten('https-status', {'ablauf': T0 + 29 * TAG, 'fehler': 'x', 'laeuft': True})
    ok(lauf(T0 + 4 * TAG) == [], 'Zertifikat wird gerade geholt: keine voreilige Entwarnung')
    neu(); daten('https', {'an': True}); daten('https-status', {'ablauf': T0 + 10 * TAG, 'fehler': ''})
    ok(lauf(T0) == [] and lauf(T0 + H) == ['stoerung zertifikat'], 'Zertifikat läuft bald ab: Mail auch ohne Fehlermeldung')

    # ---------- automatisches Update: nur mit bestandenen Tests, übersprungene Version nicht noch einmal ----------
    import auto_update as au
    sha, laeufe, eingespielt = 'a' * 40, [], []

    def laden(url, *_):
        if url == au.API:
            return json.dumps({'sha': sha}).encode()
        if url.endswith(sha + '/check-runs'):
            if laeufe == ['weg']:
                raise OSError('nicht erreichbar')
            return json.dumps({'check_runs': laeufe}).encode()
        if url.endswith(sha + '/version.json'):
            return b'{"version":"99.0.0"}'
        return b'paket'
    au.laden, au.paket_lesen = laden, lambda roh, neu_: ({}, {'x': b''})
    au.web_einspielen = lambda *a: eingespielt.append(a[3]) or 'b'

    def lauf_update(l, *arg):
        laeufe[:] = l
        eingespielt.clear()
        sys.argv = ['x', O, *arg]
        au.main()
        return g.lies_daten('update-status', {}).get('meldung'), list(eingespielt)
    lauf_ok = {'status': 'completed', 'conclusion': 'success', 'app': {'slug': 'github-actions'}}
    neu(); daten('update', {'auto': True, 'stunde': __import__('time').localtime().tm_hour})
    ok(lauf_update([]) == ('wartet', []), 'Update: noch keine Tests – warten')
    ok(lauf_update([dict(lauf_ok, status='in_progress', conclusion=None)]) == ('wartet', []), 'Update: Tests laufen – warten')
    ok(lauf_update(['weg']) == ('wartet', []), 'Update: Stand der Tests nicht abrufbar – nicht einspielen')
    ok(lauf_update([dict(lauf_ok, app={'slug': 'fremd'})]) == ('wartet', []), 'Update: nur die eigenen Tests zählen')
    ok(lauf_update([lauf_ok]) == ('aktualisiert', ['99.0.0']), 'Update: Tests bestanden – einspielen (beim nächsten Scan derselben Stunde)')
    daten('update-status', {})
    ok(lauf_update([lauf_ok, dict(lauf_ok, conclusion='failure')]) == ('tests', []), 'Update: Tests fehlgeschlagen – nicht einspielen')
    ok(lauf_update([lauf_ok]) == ('tests', []), 'Update: danach erst am nächsten Tag wieder')
    daten('update-status', {}); daten('update', dict(g.lies_daten('update', {}), uebersprungen='99.0.0'))
    ok(lauf_update([lauf_ok]) == ('uebersprungen', []), 'Update: Version, von der zurückgegangen wurde, kommt nicht von selbst wieder')

    # der PHP-Teil: ohne erreichbaren Mailserver gilt nichts als verschickt, und die Texte sind vollständig
    daten('mail', {'aktiv': True, 'host': '127.0.0.1', 'port': 9, 'benutzer': 'a@example.org', 'passwort': 'x', 'admin_email': 'b@example.org'})
    ev = [{'art': 'stoerung', 'schluessel': 'sicherung', 'bereich': 'Sicherung', 'fehler': 'x', 'seit': T0}]
    r = subprocess.run(['php', O + '/tools/meldung.php', json.dumps(ev)], capture_output=True, text=True, timeout=60)
    ok(r.stdout.strip().splitlines()[-1:] == ['[]'], f'Mailserver nicht erreichbar: gilt nicht als verschickt ({r.stdout[-100:]}{r.stderr[-100:]})')
    code = 'require $argv[1]."/_konto.php"; foreach (["stoerung","stoerung_ende"] as $a) { [$b,$h]=np_mail_bauen($a, np_mail_beispiel($a)); echo $b,"\n",$h,"\n"; } [,$h]=np_mail_bauen("stoerung",["bereich"=>"S","fehler"=>"<script>x</script>","beginn"=>"1"]); echo $h;'
    r = subprocess.run(['php', '-r', code, O], capture_output=True, text=True, timeout=60).stdout
    ok('Störung: Sicherung' in r and 'Behoben: Sicherung' in r and '{{' not in r and 'keine Schreibrechte' in r and '<script>' not in r, 'Mailtexte vollständig, Fehlertext entschärft')
finally:
    shutil.rmtree(t, ignore_errors=True)

print(f'\n{len(FEHLER)} Fehler' if FEHLER else '\nStörungsmeldungen in Ordnung')
sys.exit(1 if FEHLER else 0)
