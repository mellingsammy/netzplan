<?php
/**
 * Netzplan – Neustarts (nur Admins, jeweils mit Bestätigung per Passkey oder Code)
 *   GET  aktion.php?server              → {moeglich}: läuft der Netzplan auf einem eigenen Server (tools/eigener_server.sh)?
 *   POST aktion.php?server  {art}       → „neustart“ oder „aus“ anfordern; ausgeführt von tools/server_befehl.py (root)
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
    np_schreiben('server-befehl', ['art' => $art, 'zeit' => time(), 'wer' => $ich['name']]);
    np_protokoll($ich['name'], $art === 'neustart' ? 'Server-Neustart angefordert' : 'Herunterfahren angefordert', true);
    $aus(200, ['ok' => true]);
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
