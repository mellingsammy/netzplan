#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
ha_mqtt.py – Geräte an Home Assistant melden (MQTT mit Home-Assistant-Discovery).

Nur Geräte, bei denen im Netzplan „In Home Assistant zeigen“ angehakt ist. Jedes wird in Home Assistant ein eigenes
Gerät mit dem Sensor „Erreichbar“ (online/offline, wie im Online-Verlauf: offline erst nach zwei verpassten Läufen).
Nimmt man das Häkchen wieder heraus, verschwindet das Gerät auch aus Home Assistant.

Läuft am Ende jedes Netzwerk-Scans als Webserver-Benutzer (nie als root) und auf Knopfdruck aus den Einstellungen.
  daten/ha.php          {"an": true, "host": "…", "port": 1883, "benutzer": "…", "praefix": "netzplan"}
  daten/ha-geheim.php   {"passwort": "…"} – geht nie an den Browser
  daten/ha-status.php   Ergebnis, gesendete Geräte (zum Entfernen)

  python3 ha_mqtt.py ORDNER            senden (wenn eingeschaltet)
  python3 ha_mqtt.py ORDNER --test     nur Verbindung und Anmeldung prüfen, Ergebnis als JSON
Ohne Fremdbibliothek: der kleine MQTT-3.1.1-Teil unten reicht für Verbinden, Senden (QoS 1, „retained“) und Trennen.
"""
import json, os, re, socket, struct, sys, time

ORDNER = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 and not sys.argv[1].startswith('--') else \
    os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATEN = os.path.join(ORDNER, 'daten')
KOPF = '<?php http_response_code(404); exit; ?>\n'
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))


def lies(name, std):
    try:
        with open(os.path.join(DATEN, name + '.php'), encoding='utf-8') as f:
            return json.loads(f.read().split('\n', 1)[1])
    except Exception:
        return std


def schreibe(name, d):
    p = os.path.join(DATEN, name + '.php')
    tmp = f'{p}.{os.getpid()}.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        f.write(KOPF + json.dumps(d, ensure_ascii=False, separators=(',', ':')))
    os.chmod(tmp, 0o640)
    os.replace(tmp, p)


# ---------------------------------------------------------------- MQTT 3.1.1 (nur das Nötige)
class MqttFehler(Exception):
    pass


def _laenge(n):
    out = b''
    while True:
        b, n = n % 128, n // 128
        out += bytes([b | (0x80 if n else 0)])
        if not n:
            return out


def _str(s):
    b = s.encode('utf-8')
    return struct.pack('!H', len(b)) + b


class Mqtt:
    def __init__(self, host, port, benutzer='', passwort='', client='netzplan', timeout=8):
        self.s = socket.create_connection((host, port), timeout=timeout)
        self.s.settimeout(timeout)
        self.pid = 0
        flags = 0x02 | (0x80 if benutzer else 0) | (0x40 if benutzer and passwort else 0)   # clean session
        var = _str('MQTT') + bytes([4, flags]) + struct.pack('!H', 30)
        nutz = _str(client) + (_str(benutzer) if benutzer else b'') + (_str(passwort) if benutzer and passwort else b'')
        self._senden(0x10, var + nutz)
        typ, daten = self._lesen()
        if typ != 0x20 or len(daten) < 2:
            raise MqttFehler('unerwartete Antwort vom MQTT-Server')
        rc = daten[1]
        if rc:
            raise MqttFehler({1: 'MQTT-Version nicht unterstützt', 2: 'Client-Kennung abgelehnt', 3: 'MQTT-Server nicht bereit',
                              4: 'Benutzer oder Passwort falsch', 5: 'nicht berechtigt (Benutzer/Passwort prüfen)'}.get(rc, f'abgelehnt ({rc})'))

    def _senden(self, kopf, rest):
        self.s.sendall(bytes([kopf]) + _laenge(len(rest)) + rest)

    def _lesen(self):
        k = self._genau(1)[0]
        n, mult = 0, 1
        while True:
            b = self._genau(1)[0]
            n += (b & 0x7f) * mult
            mult *= 128
            if not b & 0x80:
                break
        return k & 0xf0, self._genau(n) if n else b''

    def _genau(self, n):
        buf = b''
        while len(buf) < n:
            t = self.s.recv(n - len(buf))
            if not t:
                raise MqttFehler('Verbindung vom MQTT-Server getrennt')
            buf += t
        return buf

    def senden(self, thema, nachricht, retained=True):
        self.pid = self.pid % 65535 + 1
        body = nachricht.encode('utf-8') if isinstance(nachricht, str) else nachricht
        self._senden(0x30 | 0x02 | (0x01 if retained else 0), _str(thema) + struct.pack('!H', self.pid) + body)   # QoS 1
        while True:   # auf die Bestätigung warten
            typ, daten = self._lesen()
            if typ == 0x40 and struct.unpack('!H', daten[:2])[0] == self.pid:
                return

    def trennen(self):
        try:
            self._senden(0xE0, b'')
        finally:
            self.s.close()


# ---------------------------------------------------------------- Geräte und Status
def norm_mac(m):
    m = str(m or '').strip().lower().replace('-', ':')
    return m if re.fullmatch(r'[0-9a-f]{2}(:[0-9a-f]{2}){5}', m) else ''


def slug(t):
    t = str(t or '').lower()
    for a, b in (('ä', 'ae'), ('ö', 'oe'), ('ü', 'ue'), ('ß', 'ss')):
        t = t.replace(a, b)
    return re.sub(r'[^a-z0-9]+', '_', t).strip('_')[:40] or 'geraet'


def geraete():
    """angehakte Geräte: [(id, name, [schlüssel], gerät)]"""
    try:
        with open(os.path.join(ORDNER, 'netzplan.json'), encoding='utf-8') as f:
            plan = json.load(f)
    except Exception:
        return None, {}
    out = []
    for d in plan.get('devices') or []:
        if not d.get('haZeigen') or not re.fullmatch(r'[A-Za-z0-9_-]{1,40}', str(d.get('id') or '')):
            continue
        keys = []
        for i in [d] + list(d.get('extra') or []):
            m = norm_mac(i.get('mac'))
            keys.append(m if m else ('ip:' + str(i.get('ip')).strip() if i.get('ip') else ''))
        out.append((d['id'], str(d.get('name') or d.get('ip') or d['id']), [k for k in keys if k], d))
    return out, plan.get('meta') or {}


def zustand():
    """{schlüssel: 1/0} aus dem Online-Verlauf (wie im Netzplan: offline erst nach zwei verpassten Läufen)"""
    try:
        import datenbank
        db = datenbank.oeffnen(ORDNER)
        try:
            v = datenbank.verlauf_laden(db, ORDNER)
        finally:
            db.close()
    except Exception:
        v = lies('verlauf', None)
    out = {}
    for k, e in ((v or {}).get('geraete') or {}).items():
        if e.get('w'):
            out[k] = int(e['w'][-1][1])
    return out


def scan_abstand():
    try:
        with open(os.path.join(ORDNER, 'scan.json'), encoding='utf-8') as f:
            return max(1, int(json.load(f).get('abstand') or 10))
    except Exception:
        return 10


def verbinden(cfg):
    host = str(cfg.get('host') or '').strip()
    if not re.fullmatch(r'[A-Za-z0-9.:-]{1,253}', host):
        raise MqttFehler('Kein gültiger MQTT-Server eingetragen.')
    try:
        port = int(cfg.get('port') or 1883)
    except (TypeError, ValueError):
        port = 1883
    try:
        return Mqtt(host, port, str(cfg.get('benutzer') or ''), str(lies('ha-geheim', {}).get('passwort') or ''))
    except (OSError, socket.timeout) as e:
        raise MqttFehler(f'MQTT-Server {host}:{port} nicht erreichbar ({e.__class__.__name__}: {e})')


def senden():
    cfg = lies('ha', {})
    st = lies('ha-status', {})
    gesendet_vorher = set(st.get('gesendet') or [])
    if not cfg.get('an'):
        if gesendet_vorher:   # ausgeschaltet: bei Home Assistant aufräumen
            cfg_alt = dict(st.get('cfg') or {})
            try:
                m = verbinden(cfg_alt) if cfg_alt else None
                if m:
                    for gid in gesendet_vorher:
                        m.senden(f'homeassistant/binary_sensor/netzplan_{gid}/config', b'')
                    m.trennen()
            except Exception:
                pass
            schreibe('ha-status', {'zeit': int(time.time()), 'ok': True, 'aus': True, 'gesendet': []})
        return 0
    liste, meta = geraete()
    if liste is None:
        return 0
    zu = zustand()
    praefix = re.sub(r'[^A-Za-z0-9_-]', '', str(cfg.get('praefix') or 'netzplan')) or 'netzplan'
    ablauf = max(1800, scan_abstand() * 60 * 3)   # ohne neue Meldung wird der Sensor in HA „nicht verfügbar“
    titel = str(meta.get('title') or 'Netzplan')
    try:
        m = verbinden(cfg)
        jetzt_ids = set()
        for gid, name, keys, d in liste:
            online = any(zu.get(k) == 1 for k in keys)
            bekannt = any(k in zu for k in keys)
            thema = f'{praefix}/{gid}/erreichbar'
            geraet = {'identifiers': [f'netzplan_{gid}'], 'name': name}
            if d.get('model'):
                geraet['model'] = str(d['model'])[:80]
            if d.get('vendor') or d.get('hersteller'):
                geraet['manufacturer'] = str(d.get('vendor') or d.get('hersteller'))[:80]
            mac = norm_mac(d.get('mac'))
            if mac:
                geraet['connections'] = [['mac', mac]]
            konfig = {'name': 'Erreichbar', 'unique_id': f'netzplan_{gid}_erreichbar', 'default_entity_id': f'binary_sensor.netzplan_{slug(name)}',
                      'device_class': 'connectivity', 'state_topic': thema, 'payload_on': 'online', 'payload_off': 'offline',
                      'expire_after': ablauf, 'device': geraet,
                      'origin': {'name': titel, 'sw_version': str(meta.get('version') or ''), 'support_url': 'https://github.com/mellingsammy/netzplan'}}
            if d.get('ip'):
                konfig['json_attributes_topic'] = f'{praefix}/{gid}/info'
            m.senden(f'homeassistant/binary_sensor/netzplan_{gid}/config', json.dumps(konfig, ensure_ascii=False))
            if d.get('ip'):
                m.senden(f'{praefix}/{gid}/info', json.dumps({'ip': str(d.get('ip')), 'mac': mac}, ensure_ascii=False))
            if bekannt:
                m.senden(thema, 'online' if online else 'offline')
            jetzt_ids.add(gid)
        for gid in gesendet_vorher - jetzt_ids:   # Häkchen entfernt oder Gerät gelöscht
            m.senden(f'homeassistant/binary_sensor/netzplan_{gid}/config', b'')
            m.senden(f'{praefix}/{gid}/erreichbar', b'')
            m.senden(f'{praefix}/{gid}/info', b'')
        m.trennen()
        schreibe('ha-status', {'zeit': int(time.time()), 'ok': True, 'fehler': '', 'anzahl': len(jetzt_ids), 'gesendet': sorted(jetzt_ids),
                               'cfg': {k: cfg.get(k) for k in ('host', 'port', 'benutzer')}})
    except Exception as e:
        st.update(zeit=int(time.time()), ok=False, fehler=str(e)[:300])
        schreibe('ha-status', st)
        return 1
    return 0


def test():
    try:
        verbinden(lies('ha', {})).trennen()
        print(json.dumps({'ok': True}))
    except Exception as e:
        print(json.dumps({'ok': False, 'fehler': str(e)[:300]}, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(test() if '--test' in sys.argv else senden())
