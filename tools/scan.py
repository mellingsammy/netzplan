#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
scan.py – der Netzwerk-Scan des Netzplans.

Läuft als root, normalerweise per Cron über tools/netzplan_scan.sh (das nur noch hierher weiterreicht):
  python3 tools/scan.py              regulärer Lauf, danach Bereitschaft bis kurz vor dem nächsten Lauf
  python3 tools/scan.py --einmal     nur ein Lauf (z. B. „Jetzt scannen“)
  python3 tools/scan.py --zeigen     ein Lauf, Ergebnis in der Konsole ausgeben
  python3 tools/scan.py --auftrag    nur Aufträge aus dem Browser erledigen (systemd startet das sofort)

Ablauf: Netze aus netzplan.json → Ping (fping, sonst ping) und arp-scan (wenn installiert) → MAC-Adressen aus der
ARP-Tabelle → Datenquellen (quellen_abfrage.py) → Namen (Datenquelle, mDNS, NetBIOS, DNS) → Hersteller → gesehene
Geräte und Online-Verlauf (daten/netzplan.db, siehe datenbank.py) → scan.json.
Danach: Plan pflegen, Sicherung, automatische Updates, Server-Befehl, HTTPS, Konsole, Störungen melden (stoerung.py).

Als root läuft nur die Kopie unter /usr/local/lib/netzplan (root_teil.py). Aus dem Web-Ordner als root gestartet, richtet
sich diese Kopie ein und übernimmt. Im Web-Ordner wird nur als Webserver-Benutzer gelesen und geschrieben (gemeinsam.py).
"""
import concurrent.futures as cf
import csv
import fcntl
import io
import ipaddress
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import time
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import datenbank   # noqa: E402  daten/netzplan.db
import gemeinsam as g   # noqa: E402
import root_teil   # noqa: E402
import auto_update   # noqa: E402
import stoerung   # noqa: E402
from gemeinsam import als_web, web_kw, schreibe_atomar, lies_daten, schreibe_daten, gibt_es, weg   # noqa: E402

TOOLS, ZIEL, ZUSTAND = g.TOOLS, g.ORDNER, g.ZUSTAND
SEEN = os.path.join(ZIEL, 'tools', 'seen.tsv')
IDX = os.path.join(ZUSTAND, 'oui.idx')          # monatlich geladen; mitgeliefert ist tools/oui.idx
PY = sys.executable or shutil.which('python3') or 'python3'
MAXHOSTS = 1022          # größere Netze als /22 werden nur bis hierhin gescannt
PARALLEL = 64            # so viele Pings bzw. Namensabfragen gleichzeitig
EIGEN = os.path.isfile('/etc/netzplan/eigener-server')
ARG = sys.argv[1] if len(sys.argv) > 1 else ''


# ---------------------------------------------------------------- Hilfen
def sperre(name, warten=0):
    """Datei-Sperre (wie flock): gibt die offene Datei zurück oder None, wenn sie in der Zeit nicht frei wird"""
    f = open(os.path.join(ZUSTAND, name), 'a')
    ende = time.time() + warten
    while True:
        try:
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
            return f
        except OSError:
            if time.time() >= ende:
                f.close()
                return None
            time.sleep(0.5)


def lauf(befehl, timeout=60, eingabe=None, **kw):
    try:
        r = subprocess.run(befehl, capture_output=True, text=True, timeout=timeout, input=eingabe, **kw)
        return r.stdout
    except Exception:
        return ''


def werkzeug(name):
    return shutil.which(name) or next((p for p in (f'/usr/sbin/{name}', f'/sbin/{name}', f'/usr/bin/{name}') if os.path.exists(p)), None)


def ip_sort(ip):
    try:
        return int(ipaddress.ip_address(ip))
    except ValueError:
        return 0


def sauber(t):
    """Text für scan.json: keine Steuerzeichen, keine Tabs (seen.tsv), keine Anführungszeichen"""
    return re.sub(r'[\x00-\x1f"\\|]', ' ', str(t or '')).strip()


def norm_mac(m):
    m = str(m or '').strip().lower().replace('-', ':')
    return m if re.fullmatch(r'([0-9a-f]{2}:){5}[0-9a-f]{2}', m) else ''


# ---------------------------------------------------------------- 0. Netze und Einstellungen aus dem Plan
def plan_lesen():
    try:
        with als_web(), open(os.path.join(ZIEL, 'netzplan.json'), encoding='utf-8') as f:
            plan = json.load(f)
    except Exception:
        plan = {}
    meta = plan.get('meta') or {}
    def zahl(k, std):
        try:
            return int(float(meta.get(k, std) if meta.get(k) not in (None, '') else std))
        except (TypeError, ValueError):
            return std
    abst = zahl('scanMinuten', 10)
    cfg = {'tage': max(0, zahl('forgetDays', 30)), 'vor': max(0, zahl('forgetBefore', 0)),
           'abstand': abst if abst in (1, 2, 5, 10) else 10, 'gelesen': bool(plan)}
    bek = set()
    for d in plan.get('devices') or []:
        for i in [d] + list(d.get('extra') or []):
            m = norm_mac(i.get('mac'))
            if m:
                bek.add(m)
            if i.get('ip'):
                bek.add('ip:' + str(i['ip']).strip())
    netze, ziele = [], []
    for n in plan.get('nets') or []:
        if not n.get('scan', True):
            continue
        try:
            net = ipaddress.ip_network(str(n.get('subnet', '')).strip(), strict=False)
        except ValueError:
            continue
        if net.version != 4 or net.prefixlen < 8 or net in netze:
            continue
        netze.append(net)
        for k, h in enumerate(net.hosts()):
            if k >= MAXHOSTS:
                break
            ziele.append(str(h))
    if not netze:   # keine Netze im Netzplan: die privaten /24-Netze, in denen der Server selbst eine Adresse hat
        for ip in eigene_adressen():
            a = ipaddress.ip_address(ip)
            if a.is_private and not a.is_loopback:
                net = ipaddress.ip_network(f'{ip}/24', strict=False)
                if net not in netze:
                    netze.append(net)
                    ziele += [str(h) for h in net.hosts()]
    cfg.update(bekannte=bek, netze=netze, ziele=list(dict.fromkeys(ziele)))
    return cfg


def eigene_schnittstellen():
    """[(name, ip, präfix, mac)] des Servers"""
    out = []
    for z in lauf(['ip', '-4', '-o', 'addr', 'show'], 10).splitlines():
        t = z.split()
        if len(t) >= 4 and t[2] == 'inet' and t[1] != 'lo':
            name = t[1].split('@')[0]
            ip, pre = t[3].split('/')
            try:
                mac = open(f'/sys/class/net/{name}/address').read().strip().lower()
            except OSError:
                mac = ''
            out.append((name, ip, int(pre), mac))
    return out


def eigene_adressen():
    return [x[1] for x in eigene_schnittstellen()]


# ---------------------------------------------------------------- 1. Wer ist da? Ping, arp-scan, ARP-Tabelle
def ping_alle(ziele):
    """IPs, die auf Ping antworten. fping ist viel schneller als einzelne pings (falls installiert)."""
    if not ziele:
        return set()
    fp = werkzeug('fping')
    if fp:
        out = lauf([fp, '-a', '-q', '-r', '1', '-t', '400', '-i', '2'], 240, '\n'.join(ziele) + '\n')
        return {z.strip() for z in out.splitlines() if z.strip()}
    pg = werkzeug('ping') or 'ping'
    def eins(ip):
        try:
            return ip if subprocess.run([pg, '-c', '1', '-W', '1', ip], stdout=subprocess.DEVNULL,
                                        stderr=subprocess.DEVNULL, timeout=4).returncode == 0 else None
        except Exception:
            return None
    with cf.ThreadPoolExecutor(PARALLEL) as ex:
        return {ip for ip in ex.map(eins, ziele) if ip}


def arp_scan(netze):
    """arp-scan fragt jede Adresse auf Ebene 2 – findet auch Geräte, die Ping blockieren. Nur in Netzen, in denen der
    Server selbst eine Adresse hat. {ip: mac}"""
    a = werkzeug('arp-scan')
    if not a or os.geteuid() != 0:
        return {}
    gefunden = {}
    for name, ip, pre, _ in eigene_schnittstellen():
        eigen = ipaddress.ip_network(f'{ip}/{pre}', strict=False)
        for net in netze:
            if not (net.overlaps(eigen)):
                continue
            ziel = net if net.num_addresses <= MAXHOSTS + 2 else eigen
            out = lauf([a, '-I', name, '-q', '-x', '-r', '2', '-t', '300', '-g', str(ziel)], 120)
            for z in out.splitlines():
                t = z.split('\t')
                if len(t) >= 2 and norm_mac(t[1]):
                    gefunden[t[0].strip()] = norm_mac(t[1])
    return gefunden


def neigh_lesen(text):
    """Ausgabe von „ip neigh show“ → ({ip: mac} alle bekannten, {ip: mac} gerade bestätigte).
    Nur REACHABLE/PERMANENT/NOARP zählt als „da“: Linux behält Einträge als STALE oft stunden- oder tagelang
    (bei kleinen Netzen wird die Tabelle nie aufgeräumt) – ein ausgeschaltetes Gerät stünde sonst ewig als online da.
    Weil vorher alle Adressen angepingt wurden, hat der Server jedes vorhandene Gerät eben frisch per ARP gefragt –
    auch Geräte, die Ping sperren, stehen deshalb als REACHABLE in der Tabelle."""
    alle, frisch = {}, {}
    for z in text.splitlines():
        t = z.split()
        if 'lladdr' not in t or any(x in t for x in ('FAILED', 'INCOMPLETE')):
            continue
        m = norm_mac(t[t.index('lladdr') + 1])
        if not m:
            continue
        alle[t[0]] = m
        if any(x in t for x in ('REACHABLE', 'PERMANENT', 'NOARP')):
            frisch[t[0]] = m
    return alle, frisch


def arp_tabelle():
    """({ip: mac} alle, {ip: mac} gerade erreichbar) aus der Nachbartabelle des Servers"""
    if werkzeug('ip'):
        return neigh_lesen(lauf(['ip', 'neigh', 'show'], 10))
    out = {}   # ohne „ip“ (selten): kein Zustand bekannt – wie früher alles zählen
    for z in lauf(['arp', '-an'], 10).splitlines():
        mm = re.search(r'\(([\d.]+)\) at ([0-9a-fA-F:]{17})', z)
        if mm:
            out[mm.group(1)] = norm_mac(mm.group(2))
    return out, dict(out)


# ---------------------------------------------------------------- 2. Datenquellen
def datenquellen():
    """quellen_abfrage.py ausführen → (hosts [(ip, mac, name, aktiv, rang)], status, info). Läuft ohne root-Rechte: Dort
    kommen Antworten fremder Geräte an, und Adressen und Zugangsdaten stehen im Web-Ordner."""
    if not gibt_es('netzplan.json'):
        return [], [], []
    try:
        d = json.loads(lauf([PY, os.path.join(TOOLS, 'quellen_abfrage.py'), os.path.join(ZIEL, 'netzplan.json'), os.path.join(ZIEL, 'quellen-geheim.php')], 120, **web_kw()))
        hosts = [(str(h[0]), norm_mac(h[1]), str(h[2]), bool(h[3]), int(h[4])) for h in d['hosts']]
        status, info = list(d['status']), list(d['info'])
    except Exception:
        return [], [], []
    # Rohdaten der Quellen (nur wenn im Netzplan zeitlich begrenzt eingeschaltet) – vom Webserver nicht auslieferbar
    if d.get('roh'):
        with als_web():
            schreibe_atomar(os.path.join(ZIEL, 'quellen-rohdaten.php'), g.KOPF + json.dumps(d['roh'], ensure_ascii=False, indent=1), 0o640)
    else:
        weg('quellen-rohdaten.php')
    hosts.sort(key=lambda h: -h[4])   # verlässlichste Quelle zuerst
    return hosts, status, info


# ---------------------------------------------------------------- 3. Namen
def name_von(ip):
    """mDNS (Handys, Apple, Drucker, Linux, Home Assistant) → NetBIOS (Windows, Samba) → DNS"""
    kw = web_kw()
    n = lauf([PY, os.path.join(TOOLS, 'mdns_name.py'), ip], 3, **kw).strip()
    nmb = werkzeug('nmblookup')
    if not n and nmb:
        for z in lauf([nmb, '-A', ip], 3, **kw).splitlines():
            if '<00>' in z and '<GROUP>' not in z:
                n = z.split()[0]
                break
    if not n:
        try:
            n = socket.gethostbyaddr(ip)[0]
            if n.endswith('in-addr.arpa'):
                n = ''
        except OSError:
            n = ''
    return sauber(n)


def namen(ips):
    with cf.ThreadPoolExecutor(PARALLEL) as ex:
        return dict(zip(ips, ex.map(name_von, ips)))


# ---------------------------------------------------------------- 4. Hersteller
def herstellerliste():
    """IEEE-Liste einmal im Monat laden (nur dafür kurz Internet) und als kompakte oui.idx speichern"""
    if not os.path.isfile(IDX) and os.path.isfile(os.path.join(TOOLS, 'oui.idx')):
        shutil.copy2(os.path.join(TOOLS, 'oui.idx'), IDX)
    alt = os.path.isfile(IDX) and os.path.getsize(IDX) and time.time() - os.path.getmtime(IDX) < 30 * 86400
    if not alt:
        try:
            req = urllib.request.Request('https://standards-oui.ieee.org/oui/oui.csv', headers={'User-Agent': 'Mozilla/5.0 (Netzplan)'})
            daten = urllib.request.urlopen(req, timeout=90).read().decode('utf-8', 'replace')
            if len(daten) > 500000:
                zeilen = []
                for r in csv.reader(io.StringIO(daten)):
                    if len(r) >= 3 and len(r[1]) == 6 and r[0] != 'Registry':
                        zeilen.append(f'{r[1].upper()}\t{r[2].replace(chr(9), " ").strip()}\n')
                if zeilen:
                    schreibe_atomar(IDX, ''.join(zeilen))
        except Exception:
            pass
        if os.path.isfile(IDX):
            os.utime(IDX, None)   # auch bei Fehlschlag erst in 30 Tagen wieder versuchen
    v = {}
    try:
        for z in open(IDX, encoding='utf-8', errors='replace'):
            t = z.rstrip('\n').split('\t', 1)
            if len(t) == 2:
                v[t[0]] = t[1]
    except OSError:
        pass
    return v


def hersteller(mac, liste):
    if not mac:
        return ''
    h = mac.replace(':', '').upper()
    if h[1:2] in ('2', '6', 'A', 'E'):
        return 'zufällige MAC (privat)'   # lokal vergebene Adresse: privates WLAN bei Handys/Tablets
    return liste.get(h[:6], '')


# ---------------------------------------------------------------- 5. Verlauf (seen.tsv)
def seen_datei_laden():
    """Rückfall ohne Datenbank: tools/seen.tsv"""
    s = {}
    try:
        for z in open(SEEN, encoding='utf-8'):
            t = z.rstrip('\n').split('\t')
            if len(t) >= 6:
                s[t[0]] = [t[1], t[2], t[3], int(t[4] or 0), int(t[5] or 0)]
    except (OSError, ValueError):
        return None
    return s


def verlauf(aktuell, cfg, jetzt, s, db):
    """Gesehene Geräte (schlüssel → ip, mac, name, zuerst, zuletzt) aktualisieren, Dubletten und Vergessene entfernen"""
    s = dict(s or {})
    for ip, mac, name, _ in aktuell:
        k = mac or 'ip:' + ip
        e = s.get(k)
        if not e:
            s[k] = [ip, mac, name, jetzt, jetzt]
        else:
            e[0], e[1], e[4] = ip, mac, jetzt
            if name:
                e[2] = name
    # alte Einträge nur per Ping (ohne MAC) fallen weg, wenn es für dieselbe IP inzwischen einen mit MAC gibt
    macz = {}
    for k, e in s.items():
        if not k.startswith('ip:') and e[1]:
            macz[e[0]] = max(macz.get(e[0], 0), e[4])
    s = {k: e for k, e in s.items() if not (k.startswith('ip:') and e[0] in macz and macz[e[0]] >= e[4])}
    # unbekannte Geräte vergessen: nach X Tagen offline bzw. alles, was beim „Jetzt aufräumen“ offline war
    grenze = max(jetzt - cfg['tage'] * 86400 if cfg['tage'] else 0, cfg['vor'])
    if grenze > 0 and cfg['gelesen']:
        bek = cfg['bekannte']
        s = {k: e for k, e in s.items() if e[4] >= grenze or k in bek or 'ip:' + e[0] in bek}
    if db is not None:
        datenbank.gesehen_speichern(db, s)
    else:
        schreibe_atomar(SEEN, ''.join(f'{k}\t{e[0]}\t{e[1]}\t{e[2]}\t{e[3]}\t{e[4]}\n' for k, e in s.items()), 0o600)
    return s


# ---------------------------------------------------------------- 5b. Online-Verlauf und Meldungen
VERLAUF_TAGE = 90


def plan_geraete():
    """eingetragene Geräte: [(name, [schlüssel …], offlineMelden, ip)]"""
    try:
        with als_web(), open(os.path.join(ZIEL, 'netzplan.json'), encoding='utf-8') as f:
            plan = json.load(f)
    except Exception:
        return []
    out = []
    for d in plan.get('devices') or []:
        keys = []
        for i in [d] + list(d.get('extra') or []):
            m = norm_mac(i.get('mac'))
            if m:
                keys.append(m)
            elif i.get('ip'):
                keys.append('ip:' + str(i['ip']).strip())
        if keys:
            out.append((str(d.get('name') or d.get('ip') or ''), keys, bool(d.get('offlineMelden')), str(d.get('ip') or '')))
    return out


def verlauf_und_meldungen(aktuell, jetzt, neu_im_netz, db):
    """Online-Verlauf (Datenbank, sonst daten/verlauf.php): je Gerät die Wechsel online/offline der letzten 90 Tage.
    Offline erst nach zwei verpassten Läufen (ein verschluckter Ping soll keinen Ausfall erzeugen).
    Liefert die Meldungen: neues unbekanntes Gerät im Netz, beobachtetes Gerät länger offline bzw. wieder da."""
    v = datenbank.verlauf_laden(db, ZIEL) if db is not None else lies_daten('verlauf', None)
    vorher = json.loads(json.dumps(v)) if isinstance(v, dict) else {}
    erster = v is None
    if not isinstance(v, dict):
        v = {}
    g = v.setdefault('geraete', {})
    v.setdefault('start', jetzt)
    v['v'], v['letzter'] = 1, jetzt
    da = {}
    for ip, mac, name, _ in aktuell:
        da[mac or 'ip:' + ip] = (ip, name)
    geraete = plan_geraete()
    beobachtet = {k for _, ks, _, _ in geraete for k in ks}
    for k in set(g) | set(da) | beobachtet:
        e = g.setdefault(k, {'w': []})
        w = e['w']
        stand = w[-1][1] if w else None
        if k in da:
            e['z'], e['f'] = jetzt, 0
            e['ip'], e['n'] = da[k][0], da[k][1] or e.get('n', '')
            if stand != 1:
                w.append([jetzt, 1])
        else:
            e['f'] = e.get('f', 0) + 1
            if stand == 1 and e['f'] >= 2:
                w.append([jetzt, 0])
            elif stand is None:
                w.append([jetzt, 0])
        grenze = jetzt - VERLAUF_TAGE * 86400   # Alte Wechsel kürzen, den Stand am Fensteranfang behalten
        alt = [x for x in w if x[0] < grenze]
        e['w'] = ([[grenze, alt[-1][1]]] if alt else []) + [x for x in w if x[0] >= grenze]
    # Unbekannte, die seit 90 Tagen weder da noch eingetragen sind, fallen raus
    for k in [k for k, e in g.items() if k not in da and k not in beobachtet and e.get('z', 0) < jetzt - VERLAUF_TAGE * 86400]:
        del g[k]

    mail = lies_daten('mail', {})
    try:
        minuten = max(1, int(mail.get('offline_minuten') or 10))
    except (TypeError, ValueError):
        minuten = 10
    ereignisse = []
    if neu_im_netz and not erster and mail.get('aktiv') and mail.get('bei_netz_neu'):
        ereignisse.append({'art': 'netz_neu', 'geraete': [{'ip': ip, 'mac': mac, 'name': name} for ip, mac, name in neu_im_netz[:20]], 'anzahl': len(neu_im_netz)})
    for name, keys, beobachten, ip in geraete:
        if not beobachten:
            continue
        zust = [g.get(k, {}) for k in keys]
        online = any(z.get('w') and z['w'][-1][1] == 1 for z in zust)
        seit = max((z['w'][-1][0] for z in zust if z.get('w')), default=jetzt)
        haupt = g.get(keys[0], {})
        if not online and not haupt.get('gm') and jetzt - seit >= minuten * 60 and not erster:
            haupt['gm'], haupt['gs'] = jetzt, seit
            ereignisse.append({'art': 'offline', 'geraet': name, 'ip': ip, 'seit': seit})
        elif online and haupt.get('gm'):
            ereignisse.append({'art': 'online', 'geraet': name, 'ip': ip, 'weg': haupt.get('gs', haupt['gm']), 'zurueck': jetzt})
            haupt.pop('gm', None); haupt.pop('gs', None)
    if db is not None:
        datenbank.verlauf_speichern(db, v, vorher)
    else:
        schreibe_daten('verlauf', v)
    return ereignisse if mail.get('aktiv') else []


def mails_verschicken(ereignisse):
    """Mails verschickt der PHP-Teil (dort liegen Mailserver, Google-Anmeldung und Vorlagen): tools/meldung.php im
    Web-Ordner, ausgeführt als Webserver-Benutzer. Liefert die Schlüssel der verschickten Störungen."""
    php = werkzeug('php')
    if not php:
        return []
    try:
        aus = lauf([php, os.path.join(ZIEL, 'tools', 'meldung.php'), json.dumps(ereignisse, ensure_ascii=False)], 120, **web_kw())
        raus = json.loads(aus.strip().splitlines()[-1])
        return [str(x) for x in raus] if isinstance(raus, list) else []
    except (ValueError, IndexError):
        return []


# ---------------------------------------------------------------- Scan-Abstand (Cron) auf einem eigenen Server
def abstand_anwenden(abst):
    cron = '/etc/cron.d/netzplan'
    if not (EIGEN and os.path.isfile(cron) and os.access(cron, os.W_OK)):
        return 10, False
    zeile = f'{"*" if abst == 1 else "*/" + str(abst)} * * * * root bash {g.SKRIPTE}/netzplan_scan.sh >/dev/null 2>&1\n'
    try:
        if open(cron).read() != zeile:
            open(cron, 'w').write(zeile)
    except OSError:
        pass
    return abst, True


def werkzeuge_nachinstallieren():
    """Eigener Server (Proxmox-Container/VM): fping und arp-scan einmalig nachinstallieren, falls sie fehlen.
    Höchstens einmal am Tag versuchen, damit ein fehlendes Internet den Scan nicht jedes Mal aufhält."""
    if not EIGEN or os.geteuid() != 0 or not werkzeug('apt-get'):
        return
    fehlt = [p for p in ('fping', 'arp-scan', 'traceroute') if not werkzeug(p)]   # traceroute: Werkzeug „Weg“ mit Zeiten je Router
    if werkzeug('php') and 'pdo_sqlite' not in lauf(['php', '-m'], 20):   # Datenbank für die Oberfläche (seit 1.23)
        fehlt.append('php-sqlite3')
    marke = os.path.join(ZUSTAND, '.pakete-versucht')
    if not fehlt or (os.path.exists(marke) and time.time() - os.path.getmtime(marke) < 86400):
        return
    open(marke, 'w').close()
    env = dict(os.environ, DEBIAN_FRONTEND='noninteractive')
    try:
        subprocess.run(['apt-get', 'install', '-y', '-qq'] + fehlt, env=env, timeout=240,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if 'php-sqlite3' in fehlt and werkzeug('systemctl'):
            subprocess.run(['systemctl', 'reload', 'apache2'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=60)
    except Exception:
        pass


def ping_rechte():
    """Eigener Server: ping, fping und traceroute (mit Ping-Paketen) müssen auch für den Webserver laufen (Reiter
    „Werkzeuge“). In Container-Vorlagen gehen die Rechte der Programme oft verloren, dann darf nur root pingen.
    Prüft bei jedem Scan, ändert nur bei Bedarf."""
    kw = web_kw()
    if not EIGEN or not kw:
        return
    def geht(p, tr=False):
        try:
            befehl = [p, '-I', '-n', '-q', '1', '-w', '1', '-m', '1', '127.0.0.1'] if tr else [p, '-c', '1', '127.0.0.1']
            r = subprocess.run(befehl, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=5, **kw)
            return r.returncode == 0 and not re.search(r'not permitted|permission denied|socket', r.stdout + r.stderr, re.I)
        except Exception:
            return False
    for p, tr in ((werkzeug('ping'), False), (werkzeug('fping'), False), (werkzeug('traceroute'), True)):
        if not p:
            continue
        p = os.path.realpath(p)
        if geht(p, tr):
            continue
        if werkzeug('setcap'):
            lauf([werkzeug('setcap'), 'cap_net_raw+ep', p], 10)   # so richtet es auch das Debian-Paket ein
        if not geht(p, tr):
            try:   # sonst: der Gruppe des Webservers Ping ohne Sonderrechte erlauben (gilt bis zum Neustart, dann erneut)
                with open('/proc/sys/net/ipv4/ping_group_range', 'w') as f:
                    f.write(f"{kw['group']} {kw['group']}")
            except OSError as e:
                print(f'Ping für die Werkzeuge nicht erlaubt: {e}', file=sys.stderr)


# ---------------------------------------------------------------- Ein Scan
def scan():
    jetzt = int(time.time())
    cfg = plan_lesen()
    netze = cfg['netze']
    im_netz = lambda ip: any(ipaddress.ip_address(ip) in n for n in netze) if re.fullmatch(r'[\d.]+', ip or '') else False

    werkzeuge_nachinstallieren()
    ping_rechte()
    with cf.ThreadPoolExecutor(2) as ex:   # Ping und arp-scan gleichzeitig
        f_ping, f_arpscan = ex.submit(ping_alle, cfg['ziele']), ex.submit(arp_scan, netze)
        ping, arpscan = f_ping.result(), f_arpscan.result()
    arp_alle, arp_frisch = arp_tabelle()
    arp = {ip: m for ip, m in arp_frisch.items() if im_netz(ip)}   # nur gerade bestätigte Einträge zählen als online
    arp.update({ip: m for ip, m in arpscan.items() if im_netz(ip)})
    for ip in ping:   # per Ping erreichbar: MAC auch aus einem älteren Eintrag übernehmen
        if ip not in arp and ip in arp_alle:
            arp[ip] = arp_alle[ip]
    for _, ip, _, mac in eigene_schnittstellen():   # eigene Adresse (steht nicht in der eigenen ARP-Tabelle)
        if mac and im_netz(ip):
            arp[ip] = mac

    qh, q_status, q_info = datenquellen()
    qh = [h for h in qh if im_netz(h[0])]
    # aktive Geräte aus Datenquellen: MAC ergänzen, wo der Server selbst keine kennt; jede MAC nur einmal –
    # was der Server selbst sieht, hat Vorrang, danach die Quelle mit dem höchsten Rang
    macs = set(arp.values())
    ping_q = set()
    for ip, mac, _, aktiv, _ in qh:
        if not aktiv:   # Quelle kennt das Gerät, weiß aber nicht, ob es gerade da ist: nur die MAC übernehmen, wenn es auf Ping antwortet
            if mac and ip in ping and ip not in arp and mac not in macs:
                arp[ip] = mac
                macs.add(mac)
            continue
        if mac and ip not in arp and mac not in macs:
            arp[ip] = mac
            macs.add(mac)
        elif not mac:
            ping_q.add(ip)
    online = sorted(set(arp) | ping | ping_q, key=ip_sort)

    qname = {}
    for ip, _, name, _, _ in qh:   # Name aus der Datenquelle (dort gepflegt) vor mDNS/NetBIOS/DNS
        if name and ip not in qname:
            qname[ip] = sauber(name)
    nm = namen([ip for ip in online if ip not in qname])
    aktuell = [(ip, arp.get(ip, ''), qname.get(ip) or nm.get(ip, ''), 1 if ip in ping else 0) for ip in online]

    liste = herstellerliste()
    meldungen = []
    with als_web():   # Datenbank und Verlauf im Web-Ordner
        try:
            db = datenbank.oeffnen(ZIEL)
            alt = datenbank.gesehen_laden(db, ZIEL)
            neu_db = db.execute("SELECT v FROM info WHERE k='gesehen_seit'").fetchone() is None
            vorher = None if neu_db and not alt else set(alt)
            if neu_db:
                db.execute("INSERT OR REPLACE INTO info VALUES ('gesehen_seit', ?)", (str(jetzt),))
        except Exception as e:   # ohne Datenbank (kaputt, kein Platz …) weiter wie früher mit Dateien
            print(f'Datenbank nicht nutzbar, weiter mit Dateien: {e}', file=sys.stderr)
            db, alt = None, seen_datei_laden()
            vorher = None if alt is None else set(alt)
        seen = verlauf(aktuell, cfg, jetzt, alt, db)
        neu_im_netz = [] if vorher is None else [(ip, mac, name) for ip, mac, name, _ in aktuell
                                                 if (mac or 'ip:' + ip) not in vorher and (mac or 'ip:' + ip) not in cfg['bekannte'] and 'ip:' + ip not in cfg['bekannte']]
        try:
            meldungen = verlauf_und_meldungen(aktuell, jetzt, neu_im_netz, db)
        except Exception as e:
            print(f'Online-Verlauf: {e}', file=sys.stderr)
        if db is not None:
            db.close()
    if meldungen:
        mails_verschicken(meldungen)
    abst, einstellbar = abstand_anwenden(cfg['abstand'])

    erst = str(netze[0]) if netze else ''
    daten = {'zeit': jetzt, 'abstand': abst, 'abstand_einstellbar': einstellbar, 'dauer': int(time.time()) - jetzt,
             'ordner': ZIEL, 'python': True, 'pflege': os.path.isfile(os.path.join(TOOLS, 'plan_pflege.py')),
             'rootteil': {'pfad': g.FEST, 'version': root_teil.version(), 'fehler': auto_update.abgleich_stand().get('fehler', '')} if g.ROOT_TEIL else None,
             'erkennung': [x for x in ('fping' if werkzeug('fping') else 'ping', 'arp-scan' if werkzeug('arp-scan') else '') if x],
             'subnetz': erst[:-5] if erst.endswith('.0/24') else '', 'netze': [str(n) for n in netze],
             'quellen': q_status, 'geraeteinfo': q_info,
             'online': [{'ip': ip, 'mac': mac, 'name': name, 'hersteller': hersteller(mac, liste), 'ping': p} for ip, mac, name, p in aktuell],
             'bekannt': [{'ip': e[0], 'mac': e[1], 'name': e[2], 'hersteller': hersteller(e[1], liste), 'zuerst': e[3], 'zuletzt': e[4]} for e in seen.values()]}
    with als_web():
        schreibe_atomar(os.path.join(ZIEL, 'scan.json'), json.dumps(daten, ensure_ascii=False, separators=(',', ':')) + '\n')
    return daten, aktuell


# ---------------------------------------------------------------- Danach: Pflege, Sicherung, Updates, Server, Konsole
def sicherung(warten=0):
    if not os.path.isfile(os.path.join(TOOLS, 'backup.py')):
        return
    f = sperre('.backup.lock', warten)
    if not f:
        return
    try:
        lauf([PY, os.path.join(TOOLS, 'backup.py'), ZIEL], 600)
    finally:
        f.close()


def root_teil_abgleichen():
    """Die Oberfläche wurde gerade aktualisiert: root holt seine Skripte dazu selbst von GitHub"""
    weg('daten', 'update-anfrage.php')   # zuerst entfernen – sonst löst der Systemdienst ständig neu aus
    lauf([PY, os.path.join(TOOLS, 'auto_update.py'), ZIEL, '--root'], 300)


def danach():
    def py(skript, *args, timeout=300, **kw):
        if os.path.isfile(os.path.join(TOOLS, skript)):
            lauf([PY, os.path.join(TOOLS, skript)] + list(args), timeout, **kw)
    py('plan_pflege.py', ZIEL, timeout=60, **web_kw())
    py('ha_mqtt.py', ZIEL, timeout=90, **web_kw())   # angehakte Geräte an Home Assistant (wenn eingeschaltet)
    sicherung(0)
    py('auto_update.py', ZIEL)
    if EIGEN and gibt_es('daten', 'server-befehl.php'):
        py('server_befehl.py')
    if EIGEN:
        py('https.py', timeout=1000)
        py('konsole_info.py', '--schreiben', timeout=60)
    try:   # hat davon etwas nicht geklappt?
        stoerung.pruefen(mails_verschicken, auto_update.abgleich_stand().get('fehler', '') if g.ROOT_TEIL else '')
    except Exception as e:
        print(f'Störungen prüfen: {e}', file=sys.stderr)


def bereitschaft(start, abst):
    """Bis 40 s vor dem nächsten regulären Lauf wach bleiben und Aufträge aus dem Browser binnen Sekunden erledigen
    (falls systemd das nicht schon tut). Nur einer wartet zur selben Zeit."""
    f = sperre('.bereit.lock', 0)
    if not f:
        return
    ende = start + abst * 60 - 40
    while time.time() < ende:
        time.sleep(3)
        if gibt_es('daten', 'scan-jetzt'):
            weg('daten', 'scan-jetzt')
            subprocess.run([PY, __file__, '--einmal'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        else:
            if gibt_es('backup-anfrage.json'):
                sicherung(0)
            if gibt_es('daten', 'update-anfrage.php'):
                root_teil_abgleichen()
            if EIGEN and gibt_es('daten', 'server-befehl.php'):
                lauf([PY, os.path.join(TOOLS, 'server_befehl.py')], 60)


def auftrag():
    if gibt_es('daten', 'update-anfrage.php'):
        root_teil_abgleichen()
    if gibt_es('backup-anfrage.json'):
        sicherung(900)
        weg('backup-anfrage.json')   # nie im Kreis auslösen
    if gibt_es('daten', 'https-anfrage.php') and os.path.isfile(os.path.join(TOOLS, 'https.py')):
        lauf([PY, os.path.join(TOOLS, 'https.py')], 1000)
    if gibt_es('daten', 'scan-jetzt'):
        weg('daten', 'scan-jetzt')
        os.environ['NP_SPERRE_WARTEN'] = '1'
        os.execv(PY, [PY, __file__, '--einmal'])


def main():
    if ARG == '--selbsttest':   # vor dem Umschalten auf einen neuen Stand: Lassen sich alle Teile laden?
        for m in ('backup', 'https', 'server_befehl', 'konsole_info', 'plan_pflege', 'quellen_abfrage', 'notfall_zugang'):
            __import__(m)
        print('bereit')
        return 0
    if os.geteuid() == 0 and not g.ROOT_TEIL and root_teil.uebernehmen(ZIEL):
        os.execv(PY, [PY, os.path.join(g.FEST, 'tools', 'scan.py')] + sys.argv[1:])
    if ARG == '--auftrag':
        auftrag()
        return 0
    # nur ein Scan zur selben Zeit; ein angeforderter Scan wartet, bis der laufende fertig ist
    lock = sperre('.scan.lock', 300 if os.environ.get('NP_SPERRE_WARTEN') == '1' else 0)
    if not lock:
        return 0
    start = time.time()
    daten, aktuell = scan()
    danach()
    if ARG == '--zeigen':
        print(f'Online: {len(aktuell)} Geräte  (IP | MAC | Name | Hersteller | Ping) · Erkennung: {", ".join(daten["erkennung"])}')
        liste = herstellerliste()
        for ip, mac, name, p in aktuell:
            print(f'{ip} | {mac} | {name or "-"} | {hersteller(mac, liste)} | Ping {p}')
    lock.close()   # Scan-Sperre freigeben – ein angeforderter Scan muss sie bekommen können
    von_hand = sys.stdin.isatty() and os.environ.get('NP_WARTEN') != '1'
    if ARG not in ('--einmal', '--zeigen') and not von_hand:
        bereitschaft(start, daten['abstand'])
    return 0


if __name__ == '__main__':
    sys.exit(main())
