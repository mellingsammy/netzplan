#!/usr/bin/env python3
"""
Browser-Tests für den Netzplan (laufen automatisch auf GitHub bei jedem Push, siehe .github/workflows/tests.yml).
Erwartet einen laufenden PHP-Server auf http://127.0.0.1:8099 mit einer Testumgebung aus tests/vorbereiten.php.
  python3 tests/ui_test.py
Jeder Test schreibt „✓ …“ oder „✗ …“; bei einem Fehler endet das Skript mit Code 1.
"""
import asyncio
import json
import os
import sys
from playwright.async_api import async_playwright
import schutz_test
import werkzeuge_test
import zusammen_test

B = 'http://127.0.0.1:8099/'
FEHLER = []


def ok(bed, text):
    print(('✓ ' if bed else '✗ ') + text)
    if not bed:
        FEHLER.append(text)


async def seite(b, breite=1300):
    c = await b.new_context(viewport={'width': breite, 'height': 900}, accept_downloads=True)
    await c.add_cookies([{'name': 'netzplan_sitzung', 'value': 'testsitzung0123456789', 'url': B}])
    pg = await c.new_page()
    pg.fehler = []
    pg.on('pageerror', lambda e: pg.fehler.append(str(e)))
    await pg.goto(B)
    await pg.wait_for_function("typeof data!=='undefined' && !!data && !!scan", timeout=20000)
    await pg.wait_for_timeout(800)
    return c, pg


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        for breite in (1300, 390):
            c, pg = await seite(b, breite)
            ok(await pg.evaluate("data.meta.title") == 'Testnetz', f'[{breite}] Plan geladen')
            ok(await pg.evaluate("scan.online.length") == 2, f'[{breite}] Scan-Daten mit Steuerzeichen im Namen lesbar')
            # alle Einstellungsseiten und Reiter
            seiten = await pg.evaluate("setGruppen()[0][1].map(x=>x[0])")
            ok(len(seiten) >= 7, f'[{breite}] {len(seiten)} Einstellungsseiten')
            breit = []
            for k in seiten:
                await pg.evaluate(f"(()=>{{view='settings'; setSec='{k}'; setListe=false; renderAll();}})()")
                await pg.wait_for_timeout(300)
                n = await pg.locator('.settabs button').count()
                for i in range(max(1, n)):
                    if n:
                        await pg.click(f'.settabs button >> nth={i}')
                        await pg.wait_for_timeout(250)
                    if await pg.evaluate("document.documentElement.scrollWidth>innerWidth+1"):
                        breit.append(f'{k}/{i}')
            ok(not breit, f'[{breite}] keine Einstellungsseite zu breit {breit or ""}')
            ok(not pg.fehler, f'[{breite}] keine Fehler im Browser {pg.fehler[:3] if pg.fehler else ""}')
            await c.close()

        c, pg = await seite(b)
        # Suche → richtiger Reiter
        await pg.evaluate("(()=>{view='settings'; setSec='netzplan'; renderAll();})()")
        await pg.fill('#setSucheFeld', 'fritzbox')
        await pg.wait_for_timeout(300)
        await pg.keyboard.press('Enter')
        await pg.wait_for_timeout(500)
        ok(await pg.evaluate("[setSec, teilVon(setSec)]") == ['scan', 'sources'], 'Suche „fritzbox“ öffnet Scan & Geräte › Datenquellen')
        # Download der Installationshilfe (auch mit veraltetem Sicherheits-Token)
        await pg.evaluate("(()=>{setSec='system'; setTeilWahl.system='version'; renderPage(); KONTO.csrf='veraltet';})()")
        await pg.evaluate("(()=>{setTeilWahl.system='install'; renderPage();})()")
        await pg.wait_for_timeout(300)
        try:
            async with pg.expect_download(timeout=30000) as d:
                await pg.click('a[href*="installhilfe"]')
            name = (await d.value).suggested_filename
            ok(name.startswith('Netzplan-Installation') and name.endswith('.html'), f'Installationshilfe herunterladen ({name})')
        except Exception as e:
            ok(False, f'Installationshilfe herunterladen ({e.__class__.__name__})')
        # veraltetes Token wird erneuert
        r = await pg.evaluate("""(async()=>{KONTO.csrf='veraltet'; const x=await fetch('save.php?action=scanjetzt',{method:'POST'}); return [x.status, KONTO.csrf];})()""")
        ok(r == [200, 'abc123'], f'veraltetes Sicherheits-Token wird selbst erneuert ({r})')
        # Online-Verlauf im Gerätefenster
        await pg.evaluate("(()=>{view='topo'; sel={t:'dev',id:'nas'}; renderAll();})()")
        await pg.wait_for_timeout(500)
        txt = await pg.evaluate("document.querySelector('.vlbox')?.innerText||''")
        ok('Letzte 7 Tage' in txt and 'Ausfall' in txt, f'Online-Verlauf im Gerätefenster ({txt.replace(chr(10), " ")})')
        # Zusätzliche Kopie der Sicherung auf eine Freigabe einrichten
        await pg.evaluate("(()=>{view='settings'; setSec='daten'; setTeilWahl.daten='backup'; renderAll();})()")
        await pg.wait_for_timeout(300)
        ok('aus' in await pg.evaluate("[...document.querySelectorAll('.srow,.sz,div')].find(e=>e.innerText&&e.innerText.startsWith('Zusätzliche Kopie'))?.innerText||''"), 'Kopie ist standardmäßig aus')
        await pg.click('[data-bkx="kopie"]')
        await pg.wait_for_timeout(200)
        await pg.fill('dialog[open] input[name="ziel"]', 'nas/falsch')
        await pg.click('dialog[open] button[type="submit"]')
        await pg.wait_for_timeout(200)
        ok(await pg.evaluate("!!document.querySelector('dialog[open] [data-err=\"ziel\"]')?.textContent"), 'falsches Freigabe-Ziel wird abgelehnt')
        await pg.fill('dialog[open] input[name="ziel"]', '//nas/Backup/Netzplan')
        await pg.click('dialog[open] button[type="submit"]')
        await pg.wait_for_timeout(1000)
        k = await pg.evaluate("data.meta.backup&&data.meta.backup.kopie")
        ok(k == {'an': True, 'art': 'smb', 'ziel': '//nas/Backup/Netzplan', 'benutzer': ''}, f'Kopie auf Freigabe gespeichert ({k})')
        # 30 Tage: ein Kästchen je Tag
        await pg.evaluate("(()=>{view='topo'; sel={t:'dev',id:'nas'}; renderAll();})()")
        await pg.click('[data-vltage="30"]')
        await pg.wait_for_timeout(300)
        n = await pg.evaluate("document.querySelectorAll('.vlbox rect').length")
        ok(28 <= n <= 31, f'Online-Verlauf über 30 Tage ({n} Tage)')
        # Hinweis bei Störungen: standardmäßig an
        await pg.evaluate("(()=>{view='settings'; setSec='mail'; setTeilWahl.mail='mail'; renderAll();})()")
        await pg.wait_for_selector('[data-mx="hinweise"]')
        zeile = "[...document.querySelectorAll('.row')].find(e=>e.innerText.startsWith('Störungen'))?.innerText.trim().split(/\\s+/).pop()"
        ok(await pg.evaluate(zeile) == 'an', 'Hinweis bei Störungen ist standardmäßig an')
        await pg.click('[data-mx="hinweise"]')
        await pg.wait_for_selector('dialog[open] input[name="bei_stoerung"]')
        if os.environ.get('NP_BILDER'):
            await pg.screenshot(path=os.environ['NP_BILDER'] + '/hinweise.png')
        ok(await pg.is_checked('dialog[open] input[name="bei_stoerung"]'), 'Kästchen für Störungen im Fenster')
        await pg.keyboard.press('Escape')
        # Speichern und neu laden
        await pg.evaluate("(async()=>{data.meta.title='Testnetz gespeichert'; logEntry('Titel geändert (Test)'); setDirty(true); await save();})()")
        await pg.wait_for_timeout(800)
        await pg.reload()
        await pg.wait_for_function("typeof data!=='undefined' && !!data", timeout=20000)
        ok(await pg.evaluate("data.meta.title") == 'Testnetz gespeichert', 'Speichern bleibt nach dem Neuladen erhalten')
        # Änderungsprotokoll: steht in der Datenbank, nicht mehr in netzplan.json
        r = await pg.evaluate("(async()=>{const j=await (await fetch('daten.php?was=log')).json(); return [j.db, j.log.map(x=>x.msg+'|'+(x.user||''))];})()")
        ok(r[0] is False or 'Titel geändert (Test)|test' in r[1], f'Protokoll mit Kontoname in der Datenbank ({r[0]}, {r[1][-2:]})')
        if r[0]:
            import json as _j
            plan = _j.load(open(os.environ.get('NP_TESTORDNER', '/tmp/np') + '/netzplan.json'))
            ok(plan.get('log') == [], f'netzplan.json ohne Protokoll ({len(plan.get("log") or [])} Einträge)')
            await pg.evaluate("(()=>{view='settings'; setSec='protokolle'; setTeilWahl.protokolle='log'; renderAll();})()")
            await pg.wait_for_timeout(600)
            ok('Titel geändert (Test)' in await pg.evaluate("document.querySelector('.logkarte')?.innerText||''"), 'Protokoll-Seite zeigt die Änderung')
        ok(not pg.fehler, f'keine Fehler im Browser {pg.fehler[:3] if pg.fehler else ""}')
        await c.close()

        # ohne Anmeldung: nichts lesbar
        c = await b.new_context()
        r = await c.request.get(B + 'daten.php?was=plan')
        ok(r.status == 401, f'ohne Anmeldung kein Plan (HTTP {r.status})')
        await c.close()
        await werkzeuge_test.browser(b, B, ok, seite)
        await schutz_test.browser(b, B, ok)
        await zusammen_test.gleichzeitig(b, B, ok)
        await b.close()
    werkzeuge_test.server(B, ok)
    schutz_test.server(B, ok)
    zusammen_test.anmeldeschritt(B, ok)
    async with async_playwright() as p:   # zuletzt: tauscht Programmdateien der Testumgebung aus
        b = await p.chromium.launch()
        await zusammen_test.zurueck(b, B, ok)
        await b.close()
    print(f'\n{len(FEHLER)} Fehler' if FEHLER else '\nAlles in Ordnung')
    return 1 if FEHLER else 0


if __name__ == '__main__':
    sys.exit(asyncio.run(main()))
