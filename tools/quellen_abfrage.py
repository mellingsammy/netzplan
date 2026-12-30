#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
quellen_abfrage.py – fragt die im Netzplan eingetragenen Datenquellen ab
(Einstellungen → Datenquellen): FRITZ!Box per TR-064, UniFi-Controller per API,
SNMP-Geräte (Router, Firewalls wie Sophos, LANCOM, managed Switches) über die ARP-Tabelle.

Neuen Typ ergänzen: Funktion  def typname(q, geheim) -> [(ip, mac, name, aktiv), …]  schreiben und
unten in TYPEN eintragen; die Felder dafür beschreibt SRC_TYPES in js/81-einst-quellen.js.
geheim('') ist das Passwort der Quelle, geheim('-priv') ein zweites (z. B. SNMPv3-Verschlüsselung).

Aufruf (durch netzplan_scan.sh):  python3 quellen_abfrage.py <netzplan.json> <quellen-geheim.php> <ausgabe-ordner>
Schreibt:
  <ordner>/quellen_hosts   ip<TAB>mac<TAB>name<TAB>aktiv(1/0)<TAB>quelle
  <ordner>/quellen_status  JSON-Liste: [{id,name,typ,ok,zeit,anzahl,fehler}]
Passwörter stehen nur in quellen-geheim.php (nicht im Web lesbar) und werden nirgends ausgegeben.
"""
import json
import os, re, socket, ssl, subprocess, shutil, sys, time, http.cookiejar, urllib.request, urllib.error
import xml.etree.ElementTree as ET

TIMEOUT = 10

# Rohdaten: alles, was eine Quelle zusätzlich hergibt (Modell, Firmware, Mesh, Uplinks …), zum Auswerten.
# Landet in quellen-rohdaten.php (über die Freigabe lesbar, vom Webserver nicht auslieferbar).
ROH = {}
_GEHEIM_RE = re.compile(r'^x_|pass|psk|secret|token|key$|_key|authkey|cookie|cert|private', re.I)


def saeubern(o, tiefe=0):
    """Schlüssel, die nach Passwort/Schlüssel aussehen, entfernen; Listen kürzen"""
    if tiefe > 12:
        return None
    if isinstance(o, dict):
        return {k: saeubern(v, tiefe + 1) for k, v in o.items() if not _GEHEIM_RE.search(str(k))}
    if isinstance(o, list):
        return [saeubern(v, tiefe + 1) for v in o[:600]]
    if isinstance(o, str) and len(o) > 2000:
        return o[:2000] + '…'
    return o


def roh(name, fn):
    """Zusatzabfrage: Fehler darin stören die eigentliche Abfrage nicht. Liefert das Ergebnis (oder None)."""
    try:
        v = fn()
        ROH[name] = saeubern(v)
        return v
    except Exception as e:
        ROH[name + '_fehler'] = fehlertext(e)
        return None


# Geräte-Infos (Modell, Firmware, Laufzeit, Update) für Netzwerkgeräte und Controller – landen in scan.json
INFO = []
_QID = ''


def _zahl(v):
    try:
        return int(float(v))
    except (TypeError, ValueError):
        return None


def _hostip(host):
    return re.sub(r'^\w+://', '', str(host or '')).split('/')[0].rsplit(':', 1)[0] if host else ''


def info(art='geraet', **kw):
    e = {'quelle': _QID, 'art': art}
    for k in ('name', 'modell', 'firmware', 'update_auf', 'ip'):
        v = kw.get(k)
        if v not in (None, ''):
            e[k] = re.sub(r'\s+', ' ', str(v)).strip()[:160]
    if kw.get('mac'):
        e['mac'] = norm_mac(kw['mac'])
    if kw.get('laufzeit') is not None:
        e['laufzeit'] = _zahl(kw['laufzeit'])
    if kw.get('update') is not None:
        e['update'] = bool(kw['update'])
    if e.get('mac') or e.get('ip'):
        INFO.append(e)


def lade_geheim(pfad):
    try:
        raw = open(pfad, encoding='utf-8').read()
        return json.loads(raw.split('\n', 1)[1]) if '\n' in raw else {}
    except Exception:
        return {}


def norm_mac(m):
    m = re.sub(r'[^0-9a-fA-F]', '', str(m or '')).lower()
    return ':'.join(m[i:i + 2] for i in range(0, 12, 2)) if len(m) == 12 else ''


def fehlertext(e):
    if isinstance(e, urllib.error.HTTPError):
        if e.code in (401, 403):
            return 'Anmeldung abgelehnt – Benutzer/Passwort prüfen'
        if e.code == 404:
            return 'Schnittstelle nicht gefunden – Adresse/Port prüfen'
        return f'HTTP-Fehler {e.code}'
    if isinstance(e, urllib.error.URLError):
        r = getattr(e, 'reason', e)
        if 'Name or service not known' in str(r) or 'nodename nor servname' in str(r) or 'Errno -2' in str(r) or 'Errno -5' in str(r):
            return 'Adresse nicht gefunden – Tippfehler in der Adresse?'
        if 'Errno -3' in str(r) or 'Temporary failure in name resolution' in str(r):
            return 'Adresse nicht gefunden (Name nicht auflösbar) – Tippfehler oder DNS?'
        if 'Errno 101' in str(r) or 'Network is unreachable' in str(r) or 'No route to host' in str(r) or 'Errno 113' in str(r):
            return 'Netz nicht erreichbar – VPN-Tunnel aktiv? Route vorhanden?'
        if 'Connection refused' in str(r) or 'Errno 111' in str(r):
            return 'Verbindung abgelehnt – Dienst aus oder falscher Port?'
        if 'CERTIFICATE' in str(r).upper() or 'SSL' in str(r):
            return f'Problem mit dem Zertifikat/HTTPS ({r})'
        if 'timed out' in str(r):
            return 'keine Antwort (Zeitüberschreitung) – erreichbar? VPN-Tunnel aktiv?'
        return f'nicht erreichbar ({r})'
    if isinstance(e, socket.gaierror):
        return 'Adresse nicht gefunden – Tippfehler in der Adresse?'
    if isinstance(e, TimeoutError) and str(e):
        return str(e)
    if isinstance(e, TimeoutError) or 'timed out' in str(e):
        return 'keine Antwort (Zeitüberschreitung) – erreichbar? VPN-Tunnel aktiv?'
    return str(e)[:160] or e.__class__.__name__


# ---------------- FRITZ!Box (TR-064) ----------------
def fritz(q, geheim):
    pw = geheim('')
    host = (q.get('host') or '').strip().rstrip('/')
    if not host:
        raise ValueError('keine Adresse eingetragen')
    base = host if host.startswith('http') else (f'http://{host}' if ':' in host else f'http://{host}:49000')
    pm = urllib.request.HTTPPasswordMgrWithDefaultRealm()
    pm.add_password(None, base, q.get('user') or '', pw or '')
    op = urllib.request.build_opener(urllib.request.ProxyHandler({}), urllib.request.HTTPDigestAuthHandler(pm))
    svc = 'urn:dslforum-org:service:Hosts:1'

    def soap(action, args='', service=svc, control='/upnp/control/hosts'):
        body = ('<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" '
                's:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body>'
                f'<u:{action} xmlns:u="{service}">{args}</u:{action}></s:Body></s:Envelope>').encode()
        req = urllib.request.Request(base + control, data=body, headers={
            'Content-Type': 'text/xml; charset="utf-8"', 'SoapAction': f'{service}#{action}'})
        return op.open(req, timeout=TIMEOUT).read().decode('utf-8', 'replace')

    def alle_werte(xml):
        return {m.group(1): m.group(2).strip() for m in re.finditer(r'<(New[\w-]+)>(.*?)</\1>', xml, re.S)}

    def wert(xml, tag):
        m = re.search(rf'<{re.escape(tag)}>(.*?)</{re.escape(tag)}>', xml, re.S)
        return m.group(1).strip() if m else ''

    hosts = []
    try:  # neuere FRITZ!OS: ganze Liste als XML-Datei
        path = wert(soap('X_AVM-DE_GetHostListPath'), 'NewX_AVM-DE_HostListPath')
        if not path:
            raise ValueError('keine Liste')
        xml = op.open(base + path, timeout=TIMEOUT).read()
        alle = []
        for it in ET.fromstring(xml).iter('Item'):
            g = lambda t: (it.findtext(t) or '').strip()
            hosts.append((g('IPAddress'), g('MACAddress'), g('HostName'), g('Active') == '1'))
            alle.append({c.tag: (c.text or '').strip() for c in it})
        ROH['hosts'] = saeubern(alle)
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            raise
        hosts = None
    except Exception:
        hosts = None
    if hosts is None:  # ältere FRITZ!OS: Eintrag für Eintrag
        hosts = []
        n = int(wert(soap('GetHostNumberOfEntries'), 'NewHostNumberOfEntries') or 0)
        for i in range(min(n, 500)):
            x = soap('GetGenericHostEntry', f'<NewIndex>{i}</NewIndex>')
            hosts.append((wert(x, 'NewIPAddress'), wert(x, 'NewMACAddress'), wert(x, 'NewHostName'), wert(x, 'NewActive') == '1'))
    # Zusatzdaten: die Box selbst, Mesh-Übersicht (wer hängt woran), WAN-Status
    box = roh('box', lambda: alle_werte(soap('GetInfo', service='urn:dslforum-org:service:DeviceInfo:1', control='/upnp/control/deviceinfo'))) or {}
    ui = roh('update', lambda: alle_werte(soap('GetInfo', service='urn:dslforum-org:service:UserInterface:1', control='/upnp/control/userif'))) or {}

    def _mesh():
        pfad = wert(soap('X_AVM-DE_GetMeshListPath'), 'NewX_AVM-DE_MeshListPath')
        return json.loads(op.open(base + pfad, timeout=TIMEOUT).read().decode('utf-8', 'replace')) if pfad else None
    nodes = (roh('mesh', _mesh) or {}).get('nodes') or []
    master = next((n for n in nodes if n.get('mesh_role') == 'master'), {})
    if box:
        upd = ui.get('NewUpgradeAvailable') == '1' if ui else None
        info(name=box.get('NewModelName') or 'FRITZ!Box', modell=box.get('NewModelName'), firmware=box.get('NewSoftwareVersion'),
             laufzeit=box.get('NewUpTime'), update=upd, update_auf=ui.get('NewX_AVM-DE_Version') if upd else '',
             mac=master.get('device_mac_address'), ip=_hostip(base))
    for n in nodes:  # Repeater/Mesh-Knoten (außer der Box selbst)
        if n is master or not n.get('is_meshed'):
            continue
        ips = [x if isinstance(x, str) else (x or {}).get('ip', '') for x in (n.get('ip_addresses') or [])]
        info(name=n.get('device_name'), modell=n.get('device_model'), firmware=n.get('device_firmware_version'),
             mac=n.get('device_mac_address'), ip=next((x for x in ips if re.fullmatch(r'\d+\.\d+\.\d+\.\d+', str(x))), ''))
    return hosts


# ---------------- UniFi-Controller ----------------
def unifi(q, geheim):
    pw = geheim('')
    host = (q.get('host') or '').strip().rstrip('/')
    if not host:
        raise ValueError('keine Adresse eingetragen')
    base = host if host.startswith('http') else (f'https://{host}' if ':' in host else f'https://{host}:8443')
    site = (q.get('site') or 'default').strip() or 'default'
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE  # Controller im eigenen Netz hat meist ein selbst ausgestelltes Zertifikat
    cj = http.cookiejar.CookieJar()
    op = urllib.request.build_opener(urllib.request.ProxyHandler({}), urllib.request.HTTPSHandler(context=ctx), urllib.request.HTTPCookieProcessor(cj))
    login = json.dumps({'username': q.get('user') or '', 'password': pw or '', 'remember': False}).encode()

    def post(url, data, hdr=None):
        return op.open(urllib.request.Request(url, data=data, headers={'Content-Type': 'application/json', **(hdr or {})}), timeout=TIMEOUT)

    hdr = {}
    try:  # selbst betriebener Controller
        post(base + '/api/login', login).read()
        prefix = ''
    except urllib.error.HTTPError as e1:
        try:  # UniFi OS (UDM, Cloud Key Gen2 …) hat einen anderen Anmelde-Pfad
            r = post(base + '/api/auth/login', login)
            r.read()
        except urllib.error.HTTPError as e2:
            raise e1 if e2.code == 404 else e2  # kein UniFi OS → ursprünglichen Fehler melden
        tok = r.headers.get('X-CSRF-Token') or r.headers.get('X-Updated-CSRF-Token')
        if tok:
            hdr['X-CSRF-Token'] = tok
        prefix = '/proxy/network'
    req = urllib.request.Request(f'{base}{prefix}/api/s/{site}/stat/sta', headers=hdr)
    d = json.loads(op.open(req, timeout=TIMEOUT).read().decode('utf-8', 'replace'))
    ROH['clients'] = saeubern(d.get('data') or [])
    holen = lambda pfad: json.loads(op.open(urllib.request.Request(f'{base}{prefix}/api/s/{site}/{pfad}', headers=hdr), timeout=TIMEOUT).read().decode('utf-8', 'replace')).get('data')
    devs = roh('devices', lambda: holen('stat/device')) or []
    for dv in devs:   # APs, Switches, Gateways (eigener Name – d sind die Clients!)
        info(name=dv.get('name') or dv.get('model'), modell=dv.get('shortname') or dv.get('model'), firmware=dv.get('version'),
             laufzeit=dv.get('uptime'), update=bool(dv.get('upgradable')), update_auf=dv.get('upgrade_to_firmware') or '',
             mac=dv.get('mac'), ip=dv.get('ip'))
    si = (roh('sysinfo', lambda: holen('stat/sysinfo')) or [{}])[0] or {}
    if si:  # der Controller selbst
        info('controller', name=si.get('name') or 'UniFi Network', modell='UniFi Network Server', firmware=si.get('version'),
             laufzeit=si.get('uptime'), update=bool(si.get('update_available')), ip=_hostip(base))
    hosts = []
    for c in d.get('data') or []:
        hosts.append((c.get('ip') or c.get('last_ip') or '', c.get('mac') or '', c.get('name') or c.get('hostname') or '', True))
    # die vom Controller verwalteten Geräte selbst (APs, Switches) – ihre IP kennt der Controller am genauesten
    for dv in devs:
        hosts.append((dv.get('ip') or '', dv.get('mac') or '', dv.get('name') or dv.get('model') or '', dv.get('state') == 1, 3))
    return hosts


# ---------------- SNMP (ARP-Tabelle) ----------------
# v2c ist direkt in Python umgesetzt (keine Zusatzprogramme nötig).
# v3 braucht Verschlüsselung, die Python ohne Zusatzpakete nicht kann → dafür wird snmpbulkwalk/snmpwalk
# (net-snmp) benutzt, falls auf der NAS vorhanden.
OID_ARP = '1.3.6.1.2.1.4.22.1.2'      # ipNetToMediaPhysAddress   – Index: ifIndex.a.b.c.d
OID_ARP_NEU = '1.3.6.1.2.1.4.35.1.4'  # ipNetToPhysicalPhysAddress – Index: ifIndex.1.4.a.b.c.d (IPv4)
OID_ARP_ZUSTAND = '1.3.6.1.2.1.4.35.1.7'  # ipNetToPhysicalState: 1 reachable, 2 stale, 3 delay, 4 probe, 5 invalid, 6 unknown, 7 incomplete


def _ber_len(n):
    if n < 0x80:
        return bytes([n])
    b = n.to_bytes((n.bit_length() + 7) // 8, 'big')
    return bytes([0x80 | len(b)]) + b


def _tlv(tag, val):
    return bytes([tag]) + _ber_len(len(val)) + val


def _int(n):
    return _tlv(0x02, n.to_bytes(max(1, (n.bit_length() + 8) // 8), 'big', signed=True))


def _oid(o):
    p = [int(x) for x in o.strip('.').split('.')]
    out = bytes([40 * p[0] + p[1]])
    for x in p[2:]:
        enc = [x & 0x7f]
        x >>= 7
        while x:
            enc.insert(0, 0x80 | (x & 0x7f))
            x >>= 7
        out += bytes(enc)
    return _tlv(0x06, out)


def _parse(buf, i=0):
    tag = buf[i]
    ln = buf[i + 1]
    i += 2
    if ln & 0x80:
        k = ln & 0x7f
        ln = int.from_bytes(buf[i:i + k], 'big')
        i += k
    return tag, buf[i:i + ln], i + ln


def _seq(buf):
    out, i = [], 0
    while i < len(buf):
        t, v, i = _parse(buf, i)
        out.append((t, v))
    return out


def _oid_str(v):
    p = [v[0] // 40, v[0] % 40]
    n = 0
    for b in v[1:]:
        n = (n << 7) | (b & 0x7f)
        if not b & 0x80:
            p.append(n)
            n = 0
    return '.'.join(map(str, p))


def _snmp_v2c_walk(host, port, community, base, timeout=3, retries=2, maxrep=25):
    """GETBULK-Walk über einen Teilbaum, liefert [(oid, bytes)]"""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.settimeout(timeout)
    ziel = (socket.gethostbyname(host), port)
    res, cur, rid = [], base, 1
    try:
        for _ in range(2000):
            rid += 1
            pdu = _tlv(0xA5, _int(rid) + _int(0) + _int(maxrep) + _tlv(0x30, _tlv(0x30, _oid(cur) + b'\x05\x00')))
            msg = _tlv(0x30, _int(1) + _tlv(0x04, community.encode()) + pdu)
            data = None
            for _v in range(retries + 1):
                s.sendto(msg, ziel)
                try:
                    while True:
                        d, _a = s.recvfrom(65535)
                        t, body, _ = _parse(d)
                        parts = _seq(body)
                        rpdu = _seq(parts[2][1])
                        if int.from_bytes(rpdu[0][1], 'big', signed=True) == rid:
                            data = (parts, rpdu)
                            break
                    break
                except socket.timeout:
                    continue
            if data is None:
                if not res and cur == base:
                    raise TimeoutError('keine SNMP-Antwort – Adresse, Community, Freigabe für die NAS prüfen')
                break
            rpdu = data[1]
            if int.from_bytes(rpdu[1][1], 'big'):
                raise ValueError(f'SNMP-Fehler {int.from_bytes(rpdu[1][1], "big")}')
            fertig = False
            last = None
            for _t, vb in _seq(rpdu[3][1]):
                (to, ov), (tv, vv) = _seq(vb)
                o = _oid_str(ov)
                if tv in (0x80, 0x81, 0x82) or not (o + '.').startswith(base + '.'):
                    fertig = True
                    break
                res.append((o, vv))
                last = o
            if fertig or not last:
                break
            cur = last
    finally:
        s.close()
    return res


def _snmp_v3_walk(host, port, q, geheim, base):
    prog = shutil.which('snmpbulkwalk') or shutil.which('snmpwalk')
    if not prog:
        raise RuntimeError('SNMPv3 braucht das Programm snmpwalk auf der NAS (net-snmp) – sonst v2c verwenden')
    user = q.get('user') or ''
    auth = (q.get('auth') or 'SHA').upper()
    priv = (q.get('priv') or 'AES').upper()
    # Werte gehen als Argumente an snmpwalk: nur bekannte Verfahren, kein Benutzer mit Steuerzeichen
    if auth not in ('SHA', 'MD5', 'SHA-224', 'SHA-256', 'SHA-384', 'SHA-512'):
        raise ValueError(f'unbekanntes Auth-Verfahren „{auth[:20]}“')
    if priv not in ('AES', 'DES', 'AES-192', 'AES-256', 'KEINE'):
        raise ValueError(f'unbekannte Verschlüsselung „{priv[:20]}“')
    if not user or re.search(r'[\x00-\x1f]', user):
        raise ValueError('kein gültiger SNMPv3-Benutzer eingetragen')
    a, p = geheim(''), geheim('-priv') or geheim('')
    if priv == 'KEINE':
        cmd = [prog, '-v3', '-l', 'authNoPriv', '-u', user, '-a', auth, '-A', a]
    else:
        cmd = [prog, '-v3', '-l', 'authPriv', '-u', user, '-a', auth, '-A', a, '-x', priv, '-X', p]
    cmd += ['-On', '-Ox', '-t', '3', '-r', '2', f'{host}:{port}', base]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
    if r.returncode and not r.stdout:
        raise RuntimeError((r.stderr or 'snmpwalk-Fehler').strip().splitlines()[-1][:160])
    out = []
    for line in r.stdout.splitlines():
        z = re.match(r'^\.?([\d.]+)\s*=\s*INTEGER:\s*(?:\w+\()?(-?\d+)\)?\s*$', line.strip())
        if z:   # Zahlen (z. B. Zustand eines ARP-Eintrags) wie bei v2c als Bytes
            n = int(z.group(2))
            out.append((z.group(1), n.to_bytes(max(1, (n.bit_length() + 8) // 8), 'big', signed=True)))
            continue
        m = re.match(r'^\.?([\d.]+)\s*=\s*(?:Hex-STRING|STRING):\s*(.*)$', line.strip())
        if m:
            hx = re.sub(r'[^0-9A-Fa-f]', '', m.group(2))
            out.append((m.group(1), bytes.fromhex(hx) if len(hx) % 2 == 0 else b''))
    return out


def snmp(q, geheim):
    host = (q.get('host') or '').strip()
    if not host:
        raise ValueError('keine Adresse eingetragen')
    host = re.sub(r'^\w+://', '', host).rstrip('/')
    port = 161
    if ':' in host:
        host, port = host.rsplit(':', 1)
        port = int(port) if port.isdigit() else 0
    # nur Rechnername oder IPv4 – beginnt nie mit „-“, sonst könnte snmpwalk die Adresse als Option lesen
    if not re.fullmatch(r'[A-Za-z0-9](?:[A-Za-z0-9.-]{0,252})', host) or not 0 < port < 65536:
        raise ValueError(f'„{host[:60]}“ ist keine gültige Adresse')
    v3 = str(q.get('version') or '2c') == '3'
    walk = (lambda b: _snmp_v3_walk(host, port, q, geheim, b)) if v3 else \
           (lambda b: _snmp_v2c_walk(host, port, geheim('') or 'public', b))
    hosts = {}
    for base, skip in ((OID_ARP, 1), (OID_ARP_NEU, 3)):
        for o, val in walk(base):
            idx = o[len(base) + 1:].split('.')
            ip = '.'.join(idx[skip:skip + 4]) if len(idx) >= skip + 4 else ''
            if len(val) == 6 and ip and ip not in hosts and not ip.startswith(('127.', '224.', '255.')):
                mac = ':'.join(f'{b:02x}' for b in val)
                if mac not in ('00:00:00:00:00:00', 'ff:ff:ff:ff:ff:ff'):
                    hosts[ip] = mac
        if hosts:
            break
    def _system():  # genormte Systemangaben (SNMPv2-MIB) – bei jedem Hersteller gleich
        out = {}
        for o, val in walk('1.3.6.1.2.1.1'):
            k = o.split('.')[7] if len(o.split('.')) > 7 else ''
            if k == '3':
                out['laufzeit'] = int.from_bytes(val, 'big') // 100      # Hundertstelsekunden
            elif k in ('1', '5', '6'):
                out[{'1': 'beschreibung', '5': 'name', '6': 'standort'}[k]] = val.decode('utf-8', 'replace').strip()
        # sysUpTime zählt nur, seit der SNMP-Dienst läuft – die Laufzeit des Geräts selbst steht in hrSystemUptime
        try:
            for _o, v in walk('1.3.6.1.2.1.25.1.1'):
                if v:
                    out['laufzeit'] = int.from_bytes(v, 'big') // 100
                break
        except Exception:
            pass
        return out
    sy = roh('system', _system) or {}
    if sy:
        info(name=sy.get('name') or host, modell=sy.get('beschreibung'), laufzeit=sy.get('laufzeit'), ip=host)
    # Die ARP-Tabelle eines Routers behält auch ausgeschaltete Geräte noch lange. Als „da“ zählt ein Eintrag deshalb
    # nur, wenn der Router ihn als gerade erreichbar meldet (ipNetToPhysicalState = reachable). Kann er das nicht,
    # liefert die Quelle nur MAC-Adressen; ob ein Gerät da ist, entscheidet dann der Ping des Netzplans.
    zustand = {}
    try:
        for o, val in walk(OID_ARP_ZUSTAND):
            idx = o[len(OID_ARP_ZUSTAND) + 1:].split('.')
            if len(idx) >= 7 and idx[1] == '1' and idx[2] == '4' and val:
                zustand['.'.join(idx[3:7])] = int.from_bytes(val, 'big', signed=True)
    except Exception:
        pass
    return [(ip, mac, '', zustand.get(ip) == 1) for ip, mac in hosts.items()]


TYPEN = {'fritzbox': fritz, 'unifi': unifi, 'snmp': snmp}


def main():
    plan_p, geheim_p, aus = sys.argv[1], sys.argv[2], sys.argv[3]
    try:
        plan = json.load(open(plan_p, encoding='utf-8'))
    except Exception:
        plan = {}
    quellen = (plan.get('meta') or {}).get('sources') or []
    geheim = lade_geheim(geheim_p)
    zeilen, status, rohalle = [], [], {}
    # Vorheriger Stand (aus scan.json), damit „Fehler seit“ und „zuletzt erfolgreich“ erhalten bleiben
    vorher = {}
    try:
        for x in json.load(open(os.path.join(os.path.dirname(plan_p), 'scan.json'), encoding='utf-8')).get('quellen') or []:
            vorher[x.get('id')] = x
    except Exception:
        pass
    geheimwerte = [v for v in geheim.values() if isinstance(v, str) and len(v) >= 3]

    def ohne_geheim(t):
        for v in geheimwerte:
            t = t.replace(v, '***')
        return t
    global ROH, _QID
    for q in quellen:
        if q.get('enabled') is False:
            continue
        typ = q.get('type') or 'fritzbox'
        st = {'id': q.get('id', ''), 'name': q.get('name', ''), 'typ': typ, 'ok': False, 'zeit': int(time.time()), 'anzahl': 0, 'fehler': '',
              'host': str(q.get('host') or '')[:200]}
        t0 = time.time()
        try:
            fn = TYPEN.get(typ)
            if not fn:
                raise ValueError(f'unbekannter Typ {typ}')
            qid = q.get('id', '')
            ROH = {}
            _QID = qid
            rohalle[qid] = {'name': q.get('name', ''), 'typ': typ, 'zeit': int(time.time()), 'daten': ROH}
            hosts = fn(q, lambda suffix='', _q=qid: geheim.get(_q + suffix) or '')
            n = 0
            # Rang, falls dieselbe MAC von mehreren Quellen mit verschiedenen IPs kommt: Controller-eigene Geräte 3,
            # Client-Listen/SNMP 2, FRITZ!Box 1 (ihre Liste hängt nach einem IP-Wechsel eine Weile nach)
            stdrang = {'fritzbox': 1}.get(typ, 2)
            for h in hosts:
                ip, mac, name, aktiv = h[:4]
                rang = h[4] if len(h) > 4 else stdrang
                ip = str(ip).strip()
                if not re.fullmatch(r'\d+\.\d+\.\d+\.\d+', ip):
                    continue
                n += 1
                name = re.sub(r'[\t\r\n"\\|]', ' ', str(name or '')).strip()
                zeilen.append(f'{ip}\t{norm_mac(mac)}\t{name}\t{1 if aktiv else 0}\t{st["id"]}\t{rang}\n')
            st.update(ok=True, anzahl=n)
        except Exception as e:
            st['fehler'] = ohne_geheim(fehlertext(e))
            st['technisch'] = ohne_geheim(f'{e.__class__.__name__}: {e}')[:400]
        st['dauer'] = round(time.time() - t0, 1)
        alt = vorher.get(st['id']) or {}
        if st['ok']:
            st['zuletztOk'] = st['zeit']
        else:
            if alt.get('zuletztOk') or alt.get('ok'):
                st['zuletztOk'] = alt.get('zuletztOk') or alt.get('zeit')
            st['seit'] = alt.get('seit') if (not alt.get('ok') and alt.get('seit')) else (st['zeit'] if alt.get('ok') or not alt else alt.get('zeit', st['zeit']))
        status.append(st)
    open(aus + '/quellen_hosts', 'w', encoding='utf-8').write(''.join(zeilen))
    open(aus + '/quellen_status', 'w', encoding='utf-8').write(json.dumps(status, ensure_ascii=False))
    open(aus + '/quellen_info', 'w', encoding='utf-8').write(json.dumps(INFO, ensure_ascii=False))
    # Rohdaten nur, wenn im Netzplan zeitlich begrenzt eingeschaltet (meta.rohdatenBis = Unix-Zeit) – sonst nichts schreiben
    try:
        bis = float((plan.get('meta') or {}).get('rohdatenBis') or 0)
    except (TypeError, ValueError):
        bis = 0
    if time.time() < bis:
        open(aus + '/quellen_roh', 'w', encoding='utf-8').write(json.dumps(rohalle, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main()
