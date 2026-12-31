#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
stoerung.py – merkt, wenn im Hintergrund etwas dauerhaft schiefgeht, und meldet es per Mail (nach jedem Scan, siehe scan.py):
  sicherung   tägliche Sicherung schlägt fehl oder ist ausgeblieben
  kopie       zusätzliche Kopie der Sicherung schlägt fehl
  update      automatisches Update schlägt fehl
  skripte     Server-Skripte ließen sich nach einem Update nicht nachziehen
  zertifikat  HTTPS-Zertifikat ließ sich nicht holen oder erneuern

Nicht jeder Aussetzer ist eine Mail wert: Gemeldet wird erst, wenn die Störung eine Weile anhält (Karenz). Danach eine
Mail, eine Erinnerung alle 7 Tage und eine Mail, wenn es wieder klappt. Ging die Mail nicht raus (oft fehlt dann gerade
das Internet), wird sie nachgeholt. Der Stand liegt in daten/stoerungen.php.
"""
import os, sys, time

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import gemeinsam as g   # noqa: E402

H, TAG = 3600, 86400
ERINNERN = 7 * TAG
NACHHOLEN = H          # nach einem gescheiterten Versand so lange warten
NAMEN = {'sicherung': 'Sicherung', 'kopie': 'Kopie der Sicherung', 'update': 'Automatisches Update',
         'skripte': 'Server-Skripte', 'zertifikat': 'HTTPS-Zertifikat'}


def zahl(x):
    try:
        return int(float(x or 0))
    except (TypeError, ValueError):
        return 0


def finden(jetzt, merker, root_fehler=''):
    """Aktuelle Störungen {schlüssel: {fehler, karenz, zuletzt (letzter Erfolg), ablauf}}; None als Wert = gerade nicht zu beurteilen"""
    d = {}
    plan = g.lies_json(os.path.join(g.ORDNER, 'netzplan.json'), {})
    bk = (plan.get('meta') or {}).get('backup') or {}
    st = g.lies_json(os.path.join(g.ORDNER, 'backup-status.json'), {})
    if bk.get('taeglich') and bk.get('ziel'):
        merker.setdefault('taeglich_seit', jetzt)
        letzte, gut = st.get('letzte') or {}, zahl(st.get('letzte_ok'))
        if letzte and not letzte.get('ok'):
            d['sicherung'] = {'fehler': letzte.get('fehler') or 'unbekannter Fehler', 'karenz': H, 'zuletzt': gut}
        elif jetzt - max(gut, zahl(merker['taeglich_seit'])) > 30 * H:   # läuft gar nicht (abgebrochen, hängt …): kein Fehler im Status
            d['sicherung'] = {'fehler': 'Die tägliche Sicherung ist ausgeblieben.', 'karenz': TAG, 'zuletzt': gut}
        kopie = st.get('kopie') or {}
        if (bk.get('kopie') or {}).get('an') and kopie and not kopie.get('ok') and letzte.get('ok') and kopie.get('datei') == letzte.get('datei'):
            d['kopie'] = {'fehler': kopie.get('fehler') or 'unbekannter Fehler', 'karenz': H, 'zuletzt': zahl(st.get('kopie_ok'))}
    else:
        merker.pop('taeglich_seit', None)

    if g.lies_daten('update', {}).get('auto'):
        u = g.lies_daten('update-status', {})
        if u.get('meldung') == 'fehler':   # ein Versuch am Tag: erst melden, wenn auch der nächste scheitert
            d['update'] = {'fehler': u.get('fehler') or 'unbekannter Fehler', 'karenz': 25 * H, 'zuletzt': 0}
    if root_fehler:
        d['skripte'] = {'fehler': root_fehler, 'karenz': 3 * H, 'zuletzt': 0}

    if g.lies_daten('https', {}).get('an') and g.eigener_server():
        z = g.lies_daten('https-status', {})
        ablauf = zahl(z.get('ablauf'))
        bald = ablauf and ablauf - jetzt < 14 * TAG
        if z.get('laeuft'):
            d['zertifikat'] = None
        elif z.get('fehler') or bald:   # erneuert wird ab 30 Tagen vorher – solange noch viel Zeit ist, ein paar Versuche abwarten
            d['zertifikat'] = {'fehler': z.get('fehler') or 'Das Zertifikat läuft bald ab und wurde noch nicht erneuert.',
                               'karenz': 3 * TAG if ablauf and not bald else H, 'zuletzt': 0, 'ablauf': ablauf}
    return d


def pruefen(senden, root_fehler='', jetzt=None):
    """senden(ereignisse) → Liste der Schlüssel, deren Mail wirklich rausging"""
    jetzt = int(jetzt or time.time())
    alt = g.lies_daten('stoerungen', {})
    alt = alt if isinstance(alt, dict) else {}
    merker = {k: v for k, v in alt.items() if k == 'taeglich_seit'}
    offen = {k: dict(v) for k, v in (alt.get('offen') or {}).items() if k in NAMEN and isinstance(v, dict)}
    jetzt_kaputt = finden(jetzt, merker, root_fehler)
    c = g.lies_daten('mail', {})
    an = bool(c.get('aktiv')) and c.get('bei_stoerung', True) is not False
    ereignisse = []
    for k in NAMEN:
        s, o = jetzt_kaputt.get(k), offen.get(k)
        if s:
            if o is None or o.get('vorbei'):   # neu – oder wieder da, bevor die Entwarnung rausging
                o = offen[k] = {'seit': jetzt, 'gemeldet': 0, 'versuch': 0} if o is None else {**o, 'vorbei': 0}
            o['fehler'] = str(s['fehler'])[:500]
            faellig = jetzt - zahl(o.get('seit')) >= s['karenz'] and (not o.get('gemeldet') or jetzt - zahl(o['gemeldet']) >= ERINNERN)
            if an and faellig and jetzt - zahl(o.get('versuch')) >= NACHHOLEN:
                ereignisse.append({'art': 'stoerung', 'schluessel': k, 'bereich': NAMEN[k], 'fehler': o['fehler'], 'seit': o['seit'],
                                   'zuletzt': s.get('zuletzt') or 0, 'ablauf': s.get('ablauf') or 0})
        elif o is not None and k not in jetzt_kaputt:
            if not o.get('gemeldet') or not an:
                del offen[k]   # davon weiß niemand – auch keine Entwarnung
                continue
            o['vorbei'] = o.get('vorbei') or jetzt
            if jetzt - zahl(o.get('versuch')) >= NACHHOLEN or zahl(o.get('versuch')) == zahl(o.get('gemeldet')):
                ereignisse.append({'art': 'stoerung_ende', 'schluessel': k, 'bereich': NAMEN[k], 'seit': o['seit'], 'zurueck': o['vorbei']})
    if ereignisse:
        raus = set(senden(ereignisse) or [])
        for e in ereignisse:
            o = offen[e['schluessel']]
            o['versuch'] = jetzt
            if e['schluessel'] in raus:
                if e['art'] == 'stoerung':
                    o['gemeldet'] = jetzt
                else:
                    del offen[e['schluessel']]
    neu = {**merker, 'offen': offen}
    if neu != alt:
        g.schreibe_daten('stoerungen', neu)
    return ereignisse
