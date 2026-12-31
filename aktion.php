<?php
/**
 * Netzplan – Neustarts (nur Admins, jeweils mit Bestätigung per Passkey oder Code)
 *   GET  aktion.php?server              → {moeglich}: läuft der Netzplan auf einem eigenen Server (tools/eigener_server.sh)?
 *   POST aktion.php?server  {art}       → „neustart“ oder „aus“ anfordern; ausgeführt von tools/server_befehl.py (root)
 *   GET  aktion.php?zertifikat              → HTTPS-Einstellungen und -Status (Token nur als „gespeichert ja/nein“)
 *   POST aktion.php?zertifikat {an,domain,email,anbieter,umleiten[,token]} → speichern; {holen:true} → Zertifikat jetzt holen
 *                                         (ausgeführt von tools/https.py als root)
 *   GET  aktion.php?ha                  → Home Assistant (MQTT): Einstellungen und Status (Passwort nur „gespeichert ja/nein“)
 *   POST aktion.php?ha  {an,host,port,benutzer,praefix[,passwort]} → speichern und gleich senden; {test:true}; {senden:true}
 *                                         (ausgeführt von tools/ha_mqtt.py als Webserver-Benutzer)
 *   POST aktion.php?geraet  {quelle,mac} → ein Gerät über seine Datenquelle neu starten:
 *                                         FRITZ!Box (TR-064, nur die Box selbst) oder UniFi-Gerät (über den UniFi-Server)
 * Adresse und Zugangsdaten kommen immer aus der eingerichteten Datenquelle, nie aus der Anfrage.
 */
declare(strict_types=1);
require __DIR__ . '/_konto.php';

$ich = np_api('admin');
if (np_qr_ist_sitzung()) { http_response_code(403); exit('{"ok":false,"error":"Bei einer Anmeldung per QR-Code nicht möglich."}'); }
$post = ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST';
$in = $post ? json_decode((string)file_get_contents('php://input', false, null, 0, 4000), true) : null;
if ($post && !is_array($in)) $in = [];
$aus = function (int $code, array $d) { http_response_code($code); echo json_encode($d, JSON_UNESCAPED_UNICODE); exit; };

/* ---------- Server ---------- */
const NP_EIGENER_SERVER = '/etc/netzplan/eigener-server';
function np_eigener_server(): bool {
    $m = @file_get_contents(NP_EIGENER_SERVER);
    return is_string($m) && trim($m) === __DIR__ && !is_file('/etc/synoinfo.conf') && !is_dir('/etc/pve');   // nie auf einer NAS oder dem Proxmox-Server selbst
}
if (isset($_GET['server'])) {
    if (!$post) $aus(200, ['ok' => true, 'moeglich' => np_eigener_server()]);
    if (!np_eigener_server()) $aus(400, ['ok' => false, 'error' => 'Dieser Server ist nicht als „nur für den Netzplan“ eingerichtet.']);
    $art = (string)($in['art'] ?? '');
    if (!in_array($art, ['neustart', 'aus'], true)) $aus(400, ['ok' => false, 'error' => 'Unbekannte Aktion']);
    np_bestaetigung_noetig();
    np_speichern('server-befehl', ['art' => $art, 'zeit' => time(), 'wer' => $ich['name']]);
    np_protokoll($ich['name'], $art === 'neustart' ? 'Server-Neustart angefordert' : 'Herunterfahren angefordert', true);
    $aus(200, ['ok' => true]);
}

/* ---------- Home Assistant über MQTT (tools/ha_mqtt.py) ---------- */
if (isset($_GET['ha'])) {
    $ha_py = function (array $args, int $sek = 60): string {   // als Webserver-Benutzer, ohne Shell
        if (!function_exists('proc_open')) return '';
        $py = ''; foreach (['/usr/bin/python3', '/usr/local/bin/python3', '/bin/python3'] as $p) if (@is_executable($p)) { $py = $p; break; }
        if ($py === '') return '';
        $h = @proc_open(array_merge([$py, __DIR__ . '/tools/ha_mqtt.py', __DIR__], $args), [0 => ['file', '/dev/null', 'r'], 1 => ['pipe', 'w'], 2 => ['file', '/dev/null', 'w']], $r, __DIR__, ['LC_ALL' => 'C.UTF-8', 'PATH' => '/usr/bin:/bin']);
        if (!is_resource($h)) return '';
        stream_set_timeout($r[1], $sek); $o = (string)stream_get_contents($r[1]); fclose($r[1]); proc_close($h);
        return $o;
    };
    $ha_cfg = fn() => array_merge(['an' => false, 'host' => '', 'port' => 1883, 'benutzer' => '', 'praefix' => 'netzplan'], np_lesen('ha', []));
    $ha_antwort = function (array $extra = []) use ($aus, $ha_cfg) {
        $st = np_lesen('ha-status', []); unset($st['cfg']);
        $p = json_decode((string)@file_get_contents(__DIR__ . '/netzplan.json'), true);
        $n = 0; foreach ((array)($p['devices'] ?? []) as $d) if (!empty($d['haZeigen'])) $n++;
        $aus(200, ['ok' => true, 'cfg' => $ha_cfg(), 'passwort' => (string)(np_lesen('ha-geheim', [])['passwort'] ?? '') !== '', 'status' => $st, 'angehakt' => $n] + $extra);
    };
    if (!$post) $ha_antwort();
    if (!empty($in['test'])) { $j = json_decode(trim($ha_py(['--test'], 20)), true); $ha_antwort(['test' => is_array($j) ? $j : ['ok' => false, 'fehler' => 'Python 3 fehlt oder darf nicht gestartet werden.']]); }
    if (!empty($in['senden'])) { $ha_py([], 90); $ha_antwort(); }
    $host = trim((string)($in['host'] ?? '')); $an = !empty($in['an']);
    if ($an && !preg_match('/^[A-Za-z0-9.:-]{1,253}$/', $host)) $aus(400, ['ok' => false, 'error' => 'Bitte die Adresse des MQTT-Servers eintragen (z. B. die IP von Home Assistant).', 'feld' => 'host']);
    $port = (int)($in['port'] ?? 1883); if ($port < 1 || $port > 65535) $aus(400, ['ok' => false, 'error' => 'Ungültiger Port', 'feld' => 'port']);
    $benutzer = trim((string)($in['benutzer'] ?? '')); if (strlen($benutzer) > 100 || preg_match('/[\x00-\x1F]/', $benutzer)) $aus(400, ['ok' => false, 'error' => 'Ungültiger Benutzer', 'feld' => 'benutzer']);
    $praefix = preg_replace('/[^A-Za-z0-9_-]/', '', (string)($in['praefix'] ?? 'netzplan')) ?: 'netzplan';
    if (is_string($in['passwort'] ?? null) && $in['passwort'] !== '') {
        np_bestaetigung_noetig();
        if (strlen($in['passwort']) > 300 || preg_match('/[\x00-\x1F]/', $in['passwort'])) $aus(400, ['ok' => false, 'error' => 'Ungültiges Passwort', 'feld' => 'passwort']);
        np_schreiben('ha-geheim', ['passwort' => $in['passwort']]);
    }
    np_schreiben('ha', ['an' => $an, 'host' => $host, 'port' => $port, 'benutzer' => $benutzer, 'praefix' => $praefix]);
    np_protokoll($ich['name'], $an ? "Home Assistant (MQTT) eingestellt: $host:$port" : 'Home Assistant (MQTT) ausgeschaltet', true);
    $ha_py([], 90);   // gleich senden bzw. bei Home Assistant aufräumen
    if (!$an) @unlink(np_daten_dir() . '/ha-geheim.php');   // aus: Passwort nicht liegen lassen
    $ha_antwort();
}

/* ---------- HTTPS direkt auf diesem Server (tools/https.py) ---------- */
if (isset($_GET['zertifikat']) || isset($_GET['https'])) {   // „zertifikat“: manche Filter (Firewall-IPS, Werbeblocker) blocken Adressen mit „?https“
    $cfg = array_merge(['an' => false, 'domain' => '', 'email' => '', 'anbieter' => 'dode', 'umleiten' => false], np_lesen('https', []));
    $hatToken = (string)(np_lesen('https-geheim', [])['token'] ?? '') !== '';
    $antwort = function () use (&$cfg, &$hatToken, $aus) {
        $st = np_lesen('https-status', []);
        unset($st['lego_fehler']);
        $aus(200, ['ok' => true, 'moeglich' => np_eigener_server(), 'cfg' => $cfg, 'token' => $hatToken, 'status' => $st,
            'jetzt_https' => (($_SERVER['HTTPS'] ?? '') !== '' && ($_SERVER['HTTPS'] ?? '') !== 'off'),
            'angefordert' => is_file(np_daten_dir() . '/https-anfrage.php')]);
    };
    if (!$post) $antwort();
    if (!np_eigener_server()) $aus(400, ['ok' => false, 'error' => 'HTTPS lässt sich nur auf einem eigenen Netzplan-Server einrichten (Proxmox-Container oder VM).']);
    np_bestaetigung_noetig();
    if (!empty($in['holen'])) {
        if (!$cfg['an']) $aus(400, ['ok' => false, 'error' => 'HTTPS ist ausgeschaltet.']);
        np_speichern('https-anfrage', ['zeit' => time()]);
        np_protokoll($ich['name'], 'HTTPS-Zertifikat angefordert', true);
        $antwort();
    }
    $domain = strtolower(trim((string)($in['domain'] ?? '')));
    $email = trim((string)($in['email'] ?? ''));
    $an = !empty($in['an']);
    if ($an && !preg_match('/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/', $domain)) $aus(400, ['ok' => false, 'error' => 'Bitte einen gültigen Namen eintragen, z. B. netzplan.example.org.', 'feld' => 'domain']);
    if ($an && !preg_match('/^[^@\s"\'<>\\\\]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,63}$/', $email)) $aus(400, ['ok' => false, 'error' => 'Bitte eine gültige E-Mail-Adresse eintragen.', 'feld' => 'email']);
    if (strlen($domain) > 253 || strlen($email) > 254) $aus(400, ['ok' => false, 'error' => 'Zu lang']);
    if (array_key_exists('token', $in) && is_string($in['token']) && $in['token'] !== '') {
        if (strlen($in['token']) > 500 || preg_match('/[\x00-\x1F]/', $in['token'])) $aus(400, ['ok' => false, 'error' => 'Ungültiger Token', 'feld' => 'token']);
        np_speichern('https-geheim', ['token' => $in['token']]);
        $hatToken = true;
    }
    if ($an && !$hatToken) $aus(400, ['ok' => false, 'error' => 'Bitte den Zugangsschlüssel (Token) des DNS-Anbieters eintragen.', 'feld' => 'token']);
    $anbieter = in_array($in['anbieter'] ?? '', ['dode', 'cloudflare', 'hetzner', 'ionos', 'desec', 'duckdns', 'strato'], true) ? $in['anbieter'] : 'dode';
    if ($an && $anbieter !== ($cfg['anbieter'] ?? 'dode') && !(is_string($in['token'] ?? null) && $in['token'] !== '')) $aus(400, ['ok' => false, 'error' => 'Für einen anderen DNS-Anbieter bitte auch dessen Zugangsschlüssel eintragen.', 'feld' => 'token']);
    $neu = ['an' => $an, 'domain' => $domain, 'email' => $email, 'anbieter' => $anbieter, 'umleiten' => $an && !empty($in['umleiten'])];
    $geaendert = $neu !== $cfg;
    np_speichern('https', $neu);
    if (!$an && $hatToken) { @unlink(np_daten_dir() . '/https-geheim.php'); $hatToken = false; }   // aus: Schlüssel nicht liegen lassen
    $cfg = $neu;
    np_speichern('https-anfrage', ['zeit' => time()]);   // gleich umsetzen (Zertifikat holen bzw. HTTPS abschalten)
    np_protokoll($ich['name'], $an ? "HTTPS eingestellt: $domain" . ($neu['umleiten'] ? ', http → https' : '') : 'HTTPS ausgeschaltet', true);
    $antwort();
}

/* ---------- Gerät über seine Datenquelle ---------- */
if (isset($_GET['geraet'])) {
    if (!$post) $aus(405, ['ok' => false, 'error' => 'Nur per POST']);
    $qid = (string)($in['quelle'] ?? ''); $mac = strtolower((string)($in['mac'] ?? '')); $ip = (string)($in['ip'] ?? '');
    if (!preg_match('/^[A-Za-z0-9_-]{1,40}$/', $qid)) $aus(400, ['ok' => false, 'error' => 'Ungültige Datenquelle']);
    $plan = json_decode((string)@file_get_contents(__DIR__ . '/netzplan.json'), true);
    $q = null; foreach ((array)($plan['meta']['sources'] ?? []) as $x) if (is_array($x) && ($x['id'] ?? '') === $qid) $q = $x;
    if (!$q || ($q['enabled'] ?? true) === false) $aus(404, ['ok' => false, 'error' => 'Datenquelle nicht gefunden']);
    $typ = (string)($q['type'] ?? 'fritzbox');
    if (!in_array($typ, ['fritzbox', 'unifi'], true)) $aus(400, ['ok' => false, 'error' => 'Über diese Datenquelle lässt sich nichts neu starten.']);
    np_bestaetigung_noetig();
    $roh = (string)@file_get_contents(__DIR__ . '/quellen-geheim.php'); $p = strpos($roh, "\n");
    $geheim = $p === false ? [] : (json_decode(substr($roh, $p + 1), true) ?: []);
    $pw = (string)($geheim[$qid] ?? '');
    $host = rtrim(trim((string)($q['host'] ?? '')), '/');
    if ($host === '') $aus(400, ['ok' => false, 'error' => 'In der Datenquelle ist keine Adresse eingetragen.']);
    if (!function_exists('curl_init')) $aus(500, ['ok' => false, 'error' => 'PHP auf dem Server hat kein cURL – Neustart nicht möglich.']);
    $name = (string)($in['name'] ?? 'Gerät');
    try {
        if ($typ === 'fritzbox') {
            /* nur die Box selbst: ihre Adresse muss die der Datenquelle sein */
            $hostIp = preg_replace('~^\w+://~', '', $host); $hostIp = explode('/', $hostIp)[0]; $hostIp = preg_replace('/:\d+$/', '', $hostIp);
            if ($ip === '' || $ip !== $hostIp) $aus(400, ['ok' => false, 'error' => 'Neu starten geht nur für die FRITZ!Box selbst, nicht für Repeater.']);
            $base = str_starts_with($host, 'http') ? $host : (str_contains($host, ':') ? "http://$host" : "http://$host:49000");
            $svc = 'urn:dslforum-org:service:DeviceConfig:1';
            $body = '<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:Reboot xmlns:u="' . $svc . '"></u:Reboot></s:Body></s:Envelope>';
            $c = curl_init($base . '/upnp/control/deviceconfig');
            curl_setopt_array($c, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => $body, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15, CURLOPT_CONNECTTIMEOUT => 5,
                CURLOPT_HTTPAUTH => CURLAUTH_DIGEST, CURLOPT_USERPWD => ((string)($q['user'] ?? '')) . ':' . $pw, CURLOPT_PROXY => '',
                CURLOPT_HTTPHEADER => ['Content-Type: text/xml; charset="utf-8"', 'SoapAction: ' . $svc . '#Reboot']]);
            $r = curl_exec($c); $code = (int)curl_getinfo($c, CURLINFO_RESPONSE_CODE); $err = curl_error($c); curl_close($c);
            if ($r === false) throw new Exception('FRITZ!Box nicht erreichbar: ' . $err);
            if ($code === 401) throw new Exception('Die FRITZ!Box lehnt die Anmeldung ab – Benutzer/Passwort der Datenquelle prüfen.');
            if ($code !== 200) throw new Exception("Die FRITZ!Box antwortet mit Fehler $code (fehlt dem Benutzer das Recht „FRITZ!Box Einstellungen“?).");
        } else {
            if (!preg_match('/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/', $mac)) $aus(400, ['ok' => false, 'error' => 'Ungültige MAC-Adresse']);
            $base = str_starts_with($host, 'http') ? $host : (str_contains($host, ':') ? "https://$host" : "https://$host:8443");
            $site = preg_replace('/[^A-Za-z0-9_-]/', '', (string)($q['site'] ?? 'default')) ?: 'default';
            $jar = ''; $kopf = [];
            $hole = function (string $url, ?string $daten, array $hdr = []) use (&$jar) {
                $c = curl_init($url);
                curl_setopt_array($c, [CURLOPT_RETURNTRANSFER => true, CURLOPT_HEADER => true, CURLOPT_TIMEOUT => 15, CURLOPT_CONNECTTIMEOUT => 5,
                    CURLOPT_SSL_VERIFYPEER => false, CURLOPT_SSL_VERIFYHOST => 0,   // UniFi im eigenen Netz: meist selbst ausgestelltes Zertifikat
                    CURLOPT_PROXY => '', CURLOPT_COOKIE => $jar, CURLOPT_HTTPHEADER => array_merge(['Content-Type: application/json'], $hdr)]);
                if ($daten !== null) { curl_setopt($c, CURLOPT_POST, true); curl_setopt($c, CURLOPT_POSTFIELDS, $daten); }
                $r = curl_exec($c); $code = (int)curl_getinfo($c, CURLINFO_RESPONSE_CODE); $hs = (int)curl_getinfo($c, CURLINFO_HEADER_SIZE); $err = curl_error($c); curl_close($c);
                if ($r === false) throw new Exception('UniFi-Server nicht erreichbar: ' . $err);
                $h = substr($r, 0, $hs);
                preg_match_all('/^set-cookie:\s*([^;]+)/mi', $h, $m); if ($m[1]) $jar = trim($jar . '; ' . implode('; ', $m[1]), '; ');
                return [$code, $h];
            };
            $login = json_encode(['username' => (string)($q['user'] ?? ''), 'password' => $pw, 'remember' => false]);
            [$code1] = $hole("$base/api/login", $login); $prefix = '';
            if ($code1 !== 200) {   // UniFi OS (UDM, Cloud Key Gen2 …) meldet sich unter einem anderen Pfad an
                [$code, $h] = $hole("$base/api/auth/login", $login);
                if ($code === 404) $code = $code1;   // kein UniFi OS: Antwort des ersten Versuchs zählt
                if ($code !== 200) throw new Exception(in_array($code, [400, 401, 403], true) ? 'Der UniFi-Server lehnt die Anmeldung ab – Benutzer/Passwort der Datenquelle prüfen.' : "Der UniFi-Server antwortet mit Fehler $code.");
                if (preg_match('/^x-(?:updated-)?csrf-token:\s*(\S+)/mi', $h, $t)) $kopf[] = 'X-CSRF-Token: ' . $t[1];
                $prefix = '/proxy/network';
            }
            [$code] = $hole("$base$prefix/api/s/$site/cmd/devmgr", json_encode(['cmd' => 'restart', 'mac' => $mac]), $kopf);
            if ($code !== 200) throw new Exception("Der UniFi-Server hat den Neustart abgelehnt (Fehler $code) – ist das Gerät dort eingebunden, und darf der Benutzer Geräte verwalten?");
        }
    } catch (Exception $e) {
        np_protokoll($ich['name'], "Neustart von $name fehlgeschlagen", false);
        $aus(502, ['ok' => false, 'error' => $e->getMessage()]);
    }
    np_protokoll($ich['name'], "$name neu gestartet (über Datenquelle „" . (string)($q['name'] ?? $typ) . '“)', true);
    $aus(200, ['ok' => true]);
}
$aus(400, ['ok' => false, 'error' => 'Unbekannte Aktion']);
