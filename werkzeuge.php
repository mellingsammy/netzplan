<?php
/**
 * Netzplan – Werkzeuge (Recht „werkzeuge“): Ping, Weg, DNS, Ports, Webseite/Zertifikat, Aufwecken, öffentliche IP, Tempo.
 *   POST werkzeuge.php?was=ping     {ziel, anzahl 1–10}      POST ?was=weg    {ziel}
 *   POST ?was=dns    {name, art, server}                     POST ?was=ports  {ziel, ports}
 *   POST ?was=web    {url}                                   POST ?was=wecken {mac}
 *   POST ?was=alle   {}  alle Geräte aus dem Plan            POST ?was=ip     {}  öffentliche Adresse des Anschlusses
 *   POST ?was=ipinfo {ip}  Name und Anbieter                 POST ?was=mac    {mac}  Hersteller
 *   GET  ?was=tempo | ?was=echo                              POST ?was=tempo  Daten werden nur gezählt
 * Programme laufen immer ohne Shell und nur mit geprüften IP-Adressen; der Server selbst (localhost) ist als Ziel gesperrt.
 */
declare(strict_types=1);
require __DIR__ . '/_konto.php';

$ich = np_api('werkzeuge', empty($_GET['dauer']));   // Dauer-Ping zählt nicht als Aktivität
session_write_close();                                // andere Anfragen dieses Browsers nicht aufhalten
@set_time_limit(60);
$was = (string)($_GET['was'] ?? '');
$post = ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST';

function aus(array $d, int $code = 200): never { http_response_code($code); exit(json_encode($d + ['ok' => $code === 200], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE)); }
function fehler(string $t, int $code = 400): never { aus(['ok' => false, 'error' => $t], $code); }

/* ---------- Tempo zwischen diesem Gerät und dem Netzplan ---------- */
if ($was === 'echo') aus([]);
/* Höchstens vier Werkzeuge gleichzeitig – der Server ist oft klein */
$platz = null;
for ($i = 0; $i < 4 && !$platz; $i++) { $f = @fopen(np_daten_dir() . "/.werkzeug$i.lock", 'c'); if ($f && flock($f, LOCK_EX | LOCK_NB)) $platz = $f; }
if (!$platz) fehler('Gerade laufen schon mehrere Prüfungen – bitte kurz warten.', 429);

if ($was === 'tempo' && !$post) {
    header('Content-Type: application/octet-stream');
    header('X-Accel-Buffering: no');
    if (function_exists('apache_setenv')) @apache_setenv('no-gzip', '1');
    while (ob_get_level() > 0) ob_end_clean();
    $block = random_bytes(262144); $ende = microtime(true) + 8;
    for ($i = 0; $i < 1200 && microtime(true) < $ende && !connection_aborted(); $i++) { echo $block; flush(); }
    exit;
}
if (!$post) fehler('Nur per POST', 405);
if ($was === 'tempo') {
    $n = 0; $h = fopen('php://input', 'rb');
    while (!feof($h) && $n < 16000000) { $s = fread($h, 262144); if ($s === false) break; $n += strlen($s); }
    aus(['bytes' => $n]);
}
$in = json_decode((string)file_get_contents('php://input', false, null, 0, 4000), true);
if (!is_array($in)) $in = [];
$text = fn(string $k): string => is_string($in[$k] ?? null) ? trim($in[$k]) : '';

/* ---------- Ziele prüfen ---------- */
/** Nie an den Server selbst oder an Sonderadressen (localhost, link-local, Multicast) */
function ip_gesperrt(string $ip): bool {
    $b = @inet_pton($ip);
    if ($b === false) return true;
    if (strlen($b) === 16) {
        if (strncmp($b, str_repeat("\0", 12), 12) === 0) return true;                              // ::, ::1, eingebettete IPv4
        if (strncmp($b, str_repeat("\0", 10) . "\xff\xff", 12) === 0) return true;                  // ::ffff:a.b.c.d
        return ord($b[0]) === 0xff || (ord($b[0]) === 0xfe && (ord($b[1]) & 0xc0) === 0x80);        // Multicast, link-local
    }
    $a = ord($b[0]);
    return $a === 0 || $a === 127 || $a >= 224 || ($a === 169 && ord($b[1]) === 254);
}
function name_ok(string $n): bool { return strlen($n) <= 253 && (bool)preg_match('/^(?!-)[A-Za-z0-9_-]{1,63}(\.(?!-)[A-Za-z0-9_-]{1,63})*\.?$/', $n); }
/** → [Eingabe, IP]; die IP wird danach überall fest verwendet (kein zweites Auflösen) */
function ziel(string $z): array {
    if ($z === '') fehler('Bitte eine IP-Adresse oder einen Namen eingeben.');
    $ip = trim($z, '[]');
    if (!filter_var($ip, FILTER_VALIDATE_IP)) {
        if (!name_ok($z) || preg_match('/^[0-9.]+$/', $z)) fehler('Das ist keine gültige IP-Adresse und kein gültiger Name.');
        $l = @gethostbynamel($z) ?: [];
        if (!$l) foreach (@dns_get_record($z, DNS_AAAA) ?: [] as $r) if (!empty($r['ipv6'])) $l[] = $r['ipv6'];
        if (!$l) fehler("„{$z}“ lässt sich nicht auflösen – der DNS-Server kennt den Namen nicht.", 404);
        $ip = $l[0];
    }
    if (ip_gesperrt($ip)) fehler('Diese Adresse ist als Ziel nicht erlaubt.');
    return [$z, $ip];
}

/* ---------- Programme starten (ohne Shell), mehrere gleichzeitig ---------- */
function programm(string $n): string { foreach (['/usr/bin', '/bin', '/usr/sbin', '/sbin', '/usr/local/bin', '/usr/local/sbin'] as $o) if (@is_executable("$o/$n")) return "$o/$n"; return ''; }
/** @param array<string|int, string[]> $befehle → Schlüssel => Ausgabe (stdout und stderr) */
function starten(array $befehle, float $sek): array {
    if (!function_exists('proc_open')) fehler('PHP auf diesem Server darf keine Programme starten (proc_open ist gesperrt).', 500);
    $p = []; $aus = [];
    foreach ($befehle as $k => $b) {
        $aus[$k] = '';
        $h = @proc_open($b, [0 => ['file', '/dev/null', 'r'], 1 => ['pipe', 'w'], 2 => ['redirect', 1]], $r, '/', ['LC_ALL' => 'C', 'PATH' => '/usr/bin:/bin:/usr/sbin:/sbin']);
        if (is_resource($h)) { stream_set_blocking($r[1], false); $p[$k] = [$h, $r[1]]; }
    }
    $ende = microtime(true) + $sek;
    while ($p) {
        $l = array_map(fn($x) => $x[1], $p); $w = $e = null;
        if (@stream_select($l, $w, $e, 0, 200000) === false) break;
        foreach ($p as $k => [$h, $r]) {
            $s = (string)stream_get_contents($r);
            if (strlen($aus[$k]) < 200000) $aus[$k] .= $s;
            if (feof($r)) { fclose($r); proc_close($h); unset($p[$k]); }
        }
        if (microtime(true) > $ende) break;
    }
    foreach ($p as [$h, $r]) { proc_terminate($h, 9); fclose($r); proc_close($h); }
    return $aus;
}
function ping_programm(): string {
    $p = programm('ping');
    if ($p === '') fehler('Auf dem Server fehlt das Programm „ping“ (apt install iputils-ping).', 500);
    return $p;
}
/** In manchen Containern darf nur root „ping“ benutzen (die Vorlage hat die Rechte des Programms verloren) – dann springt fping ein */
function ping_gesperrt(string $o): bool { return (bool)preg_match('/not permitted|permission denied|^\S*ping: (socket|socktype)|create .*socket/mi', $o); }
const NP_PING_RECHTE = 'Dem Programm „ping“ fehlen auf dem Server die Rechte. Auf einem eigenen Netzplan-Server behebt das der nächste Scan von selbst (spätestens nach 10 Minuten).';
/** Zeiten je IP in ms (null = keine Antwort) */
function ping_viele(array $ips): array {
    $erg = array_fill_keys($ips, null);
    $v4 = array_values(array_filter($ips, fn($i) => (bool)filter_var($i, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)));
    $fp = programm('fping');
    if ($v4 && $fp !== '') {
        $treffer = 0;
        foreach (array_chunk($v4, 250) as $t) {
            $o = starten([array_merge([$fp, '-C', '2', '-q', '-p', '300', '-t', '800', '-i', '5', '--'], $t)], 15)[0];
            if (preg_match_all('/^(\S+)\s*:\s*(.+)$/m', $o, $m, PREG_SET_ORDER)) foreach ($m as $z) {
                if (!array_key_exists($z[1], $erg) || !preg_match('/^(-|[\d.]+)( (-|[\d.]+))*\s*$/', $z[2])) continue;
                $treffer++; preg_match_all('/[\d.]+/', $z[2], $w); if ($w[0]) $erg[$z[1]] = min(array_map('floatval', $w[0]));
            }
        }
        if ($treffer) $ips = array_diff($ips, $v4);   // sonst (fping ohne Rechte) mit ping weiter
    }
    $pg = $ips ? ping_programm() : '';
    foreach (array_chunk(array_values($ips), 25) as $t) {
        $b = []; foreach ($t as $ip) $b[$ip] = [$pg, '-n', '-c', '1', '-W', '1', '--', $ip];
        foreach (starten($b, 3) as $ip => $o) {
            if (ping_gesperrt($o)) fehler(NP_PING_RECHTE, 500);
            if (preg_match('/time[=<]([\d.]+)/', $o, $m)) $erg[$ip] = (float)$m[1];
        }
    }
    return $erg;
}

/* ---------- DNS: eigene Abfrage, damit sich der DNS-Server wählen lässt; mehrere Fragen gleichzeitig ---------- */
const DNS_ARTEN = ['A' => 1, 'NS' => 2, 'CNAME' => 5, 'SOA' => 6, 'PTR' => 12, 'MX' => 15, 'TXT' => 16, 'AAAA' => 28, 'SRV' => 33, 'CAA' => 257];
const DNS_CODES = [1 => 'Anfrage fehlerhaft', 2 => 'Serverfehler', 3 => 'Name gibt es nicht', 4 => 'nicht unterstützt', 5 => 'Server lehnt ab'];
function dns_server(): string {
    if (preg_match_all('/^\s*nameserver\s+(\S+)/m', (string)@file_get_contents('/etc/resolv.conf'), $m)) foreach ($m[1] as $s) if (filter_var($s, FILTER_VALIDATE_IP)) return $s;
    return '127.0.0.1';
}
function dns_name(string $d, int &$o): string {
    $t = []; $p = $o; $sprung = false;
    for ($i = 0; $i < 130; $i++) {
        $l = ord($d[$p] ?? "\0");
        if ($l === 0) { $p++; break; }
        if (($l & 0xc0) === 0xc0) { $z = (($l & 0x3f) << 8) | ord($d[$p + 1] ?? "\0"); if (!$sprung) $o = $p + 2; $sprung = true; $p = $z; continue; }
        $t[] = substr($d, $p + 1, $l); $p += $l + 1;
    }
    if (!$sprung) $o = $p;
    return implode('.', $t);
}
function dns_lesen(string $d, int $id): ?array {
    if (strlen($d) < 12) return null;
    $k = unpack('nid/nf/nqd/nan', $d);
    if ($k['id'] !== $id || !($k['f'] & 0x8000)) return null;
    $o = 12; $l = []; $namen = array_flip(DNS_ARTEN);
    for ($i = 0; $i < $k['qd']; $i++) { dns_name($d, $o); $o += 4; }
    for ($i = 0; $i < min(100, $k['an']) && $o + 10 < strlen($d); $i++) {
        $n = dns_name($d, $o);
        $r = @unpack('nt/nc/Nttl/nl', substr($d, $o, 10)); if (!$r) break;
        $o += 10; $p = $o; $o += $r['l']; $x = substr($d, $p, $r['l']); $art = $namen[$r['t']] ?? '';
        if ($art === '' || strlen($x) !== $r['l']) continue;
        $u16 = fn(int $a): int => (ord($x[$a] ?? "\0") << 8) | ord($x[$a + 1] ?? "\0");
        switch ($art) {
            case 'A': case 'AAAA': $w = (string)@inet_ntop($x); break;
            case 'NS': case 'CNAME': case 'PTR': $w = dns_name($d, $p); break;
            case 'MX': $prio = $u16(0); $p += 2; $w = $prio . ' ' . dns_name($d, $p); break;
            case 'SRV': $vor = $u16(0) . ' ' . $u16(2) . ' '; $port = $u16(4); $p += 6; $w = $vor . dns_name($d, $p) . ':' . $port; break;
            case 'SOA': $a = dns_name($d, $p); $b = dns_name($d, $p); $s = @unpack('N', substr($d, $p, 4)); $w = "$a $b " . ($s[1] ?? ''); break;
            case 'CAA': $l2 = ord($x[1] ?? "\0"); $w = substr($x, 2, $l2) . ' ' . substr($x, 2 + $l2); break;
            default: $w = ''; for ($q = 0; $q < strlen($x); $q += ord($x[$q]) + 1) $w .= substr($x, $q + 1, ord($x[$q]));
        }
        $l[] = ['name' => $n, 'art' => $art, 'ttl' => $r['ttl'], 'wert' => $w];
    }
    return ['code' => $k['f'] & 15, 'kurz' => (bool)($k['f'] & 0x0200), 'antworten' => $l];
}
/** @param array<string|int, array{0:string,1:string}> $fragen Schlüssel => [Name, Art] → Schlüssel => Antwort oder null (keine Antwort) */
function dns_fragen(array $fragen, string $server, float $sek = 2.5): array {
    $erg = array_fill_keys(array_keys($fragen), null); $offen = []; $adr = str_contains($server, ':') ? "[$server]" : $server;
    foreach ($fragen as $k => [$name, $art]) {
        $id = random_int(1, 65535); $q = '';
        foreach (explode('.', rtrim($name, '.')) as $t) $q .= chr(strlen($t)) . $t;
        $paket = pack('n6', $id, 0x0100, 1, 0, 0, 1) . "$q\0" . pack('n2', DNS_ARTEN[$art], 1) . "\0" . pack('nnNn', 41, 1232, 0, 0);
        $s = @stream_socket_client("udp://$adr:53", $e, $t, 2);
        if ($s) { stream_set_blocking($s, false); @fwrite($s, $paket); $offen[$k] = [$s, $id, $paket]; }
    }
    $ende = microtime(true) + $sek; $nochmal = microtime(true) + $sek / 2;
    while ($offen && microtime(true) < $ende) {
        $l = array_map(fn($x) => $x[0], $offen); $w = $e = null;
        if (@stream_select($l, $w, $e, 0, 100000)) foreach (array_keys($l) as $k) {
            [$s, $id, $paket] = $offen[$k];
            $r = dns_lesen((string)@fread($s, 4096), $id);
            if (!$r) continue;
            if ($r['kurz'] && ($t = @stream_socket_client("tcp://$adr:53", $e2, $t2, 2))) {   // zu lang für UDP
                stream_set_timeout($t, 2); fwrite($t, pack('n', strlen($paket)) . $paket);
                $n = unpack('n', (string)stream_get_contents($t, 2) ?: "\0\0")[1] ?? 0;
                $r = dns_lesen($n ? (string)stream_get_contents($t, $n) : '', $id) ?? $r; fclose($t);
            }
            $erg[$k] = $r; fclose($s); unset($offen[$k]);
        }
        if ($nochmal && microtime(true) > $nochmal) { $nochmal = 0; foreach ($offen as [$s, , $paket]) @fwrite($s, $paket); }
    }
    return $erg;
}
function umgekehrt(string $ip, string $ende4 = 'in-addr.arpa', string $ende6 = 'ip6.arpa'): string {
    if (!str_contains($ip, ':')) return implode('.', array_reverse(explode('.', $ip))) . ".$ende4";
    return implode('.', array_reverse(str_split(bin2hex((string)inet_pton($ip))))) . ".$ende6";
}
$ptr = function (array $ips): array {   // Namen zu mehreren IPs
    $f = []; foreach (array_unique($ips) as $ip) $f[$ip] = [umgekehrt($ip), 'PTR'];
    $n = []; foreach (dns_fragen($f, dns_server(), 1.5) as $ip => $r) foreach ($r['antworten'] ?? [] as $a) if ($a['art'] === 'PTR') { $n[$ip] = $a['wert']; break; }
    return $n;
};
$oeffentlich = fn(string $ip): bool => (bool)filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE);
/** Name und Anbieter einer öffentlichen IP (Zuordnung über DNS bei Team Cymru) */
$ipinfo = function (string $ip) use ($ptr): array {
    $r = dns_fragen(['a' => [umgekehrt($ip, 'origin.asn.cymru.com', 'origin6.asn.cymru.com'), 'TXT']], dns_server())['a'];
    $t = array_map('trim', explode('|', (string)($r['antworten'][0]['wert'] ?? ''))); $as = (int)$t[0]; $anbieter = '';
    if ($as > 0) { $x = dns_fragen(['a' => ["AS$as.asn.cymru.com", 'TXT']], dns_server())['a']; $y = array_map('trim', explode('|', (string)($x['antworten'][0]['wert'] ?? ''))); $anbieter = preg_replace(['/,\s*[A-Z]{2}$/', '/^\S+ - (?=\S)/'], '', $y[4] ?? '') ?? ''; }
    return ['ip' => $ip, 'name' => $ptr([$ip])[$ip] ?? '', 'anbieter' => $anbieter, 'as' => $as, 'land' => $t[2] ?? ''];
};

switch ($was) {
case 'ping':
    [$z, $ip] = ziel($text('ziel')); $n = max(1, min(10, (int)($in['anzahl'] ?? 4)));
    $o = starten([[ping_programm(), '-n', '-c', (string)$n, '-i', '0.3', '-W', '1', '-w', (string)($n + 1), '--', $ip]], $n + 3)[0];
    preg_match_all('/time[=<]([\d.]+)/', $o, $m);
    if (ping_gesperrt($o)) {
        $fp = programm('fping'); $o = $fp !== '' ? starten([[$fp, '-C', (string)$n, '-q', '-p', '300', '-t', '1000', '--', $ip]], $n + 3)[0] : '';
        if (!preg_match('/^' . preg_quote($ip, '/') . '\s*:((?: (?:-|[\d.]+))+)\s*$/m', $o, $z1)) fehler(NP_PING_RECHTE, 500);
        preg_match_all('/([\d.]+)/', $z1[1], $m);
    }
    $zeiten = array_map('floatval', $m[1]);
    aus(['ziel' => $z, 'ip' => $ip, 'gesendet' => $n, 'zeiten' => $zeiten,
        'grund' => $zeiten ? '' : (preg_match('/unreachable/i', $o) ? 'nicht erreichbar' : 'keine Antwort')]);

case 'weg':   // Traceroute. Mit dem Programm traceroute misst die Zeit bis zur Antwort jedes Routers – wie tracert unter Windows
    [$z, $ip] = ziel($text('ziel')); $l = []; $da = false;
    if (($tr = programm('traceroute')) !== '') {
        // Zuerst mit Ping-Paketen (ICMP, wie tracert unter Windows) – viele Ziele beantworten nur die. Das geht ohne
        // root-Rechte über Ping-Sockets; ist das gesperrt, mit UDP (dann bleibt manches Ziel stumm). 3 Versuche je Station,
        // nacheinander wie unter Windows (-N 1): viele Router beantworten nur wenige Anfragen pro Sekunde und schwiegen sonst.
        // Mit ?strom=1 kommt jede Station sofort als eigene Zeile (JSON je Zeile), wie bei tracert unter Windows.
        $strom = !empty($_GET['strom']);
        $zeile = function (string $z0) use ($ip): ?array {
            if (!preg_match('/^\s*(\d+)\s+(.*)$/', $z0, $m)) return null;
            $hip = preg_match('/([0-9a-fA-F.:]{3,})\s+[\d.]+\s*ms/', $m[2], $a) && filter_var($a[1], FILTER_VALIDATE_IP) ? $a[1] : (preg_match('/^([0-9a-fA-F.:]{3,})\b/', trim($m[2]), $a) && filter_var($a[1], FILTER_VALIDATE_IP) ? $a[1] : '');
            preg_match_all('/([\d.]+)\s*ms/', $m[2], $zeiten);
            return ['nr' => (int)$m[1], 'ip' => $hip, 'ms' => $zeiten[1] ? min(array_map('floatval', $zeiten[1])) : null];
        };
        $senden = function (array $d) { echo json_encode($d, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE), "\n"; @flush(); };
        /* traceroute starten und Zeile für Zeile lesen; hört auf am Ziel oder nach 6 stummen Stationen hintereinander */
        $lauf = function (array $b) use ($zeile, $ip, $ptr, $strom, $senden): array {
            if (!function_exists('proc_open')) return [[], false, ''];
            $h = @proc_open($b, [0 => ['file', '/dev/null', 'r'], 1 => ['pipe', 'w'], 2 => ['redirect', 1]], $r, '/', ['LC_ALL' => 'C', 'PATH' => '/usr/bin:/bin:/usr/sbin:/sbin']);
            if (!is_resource($h)) return [[], false, ''];
            stream_set_timeout($r[1], 10);
            $l = []; $da = false; $roh = ''; $stumm = 0; $ende = microtime(true) + 90;
            while (!feof($r[1]) && microtime(true) < $ende && !connection_aborted()) {
                $z0 = fgets($r[1]); if ($z0 === false) { if (stream_get_meta_data($r[1])['timed_out']) break; continue; }
                if (strlen($roh) < 4000) $roh .= $z0;
                $s = $zeile($z0); if (!$s) continue;
                if ($s['ip'] !== '') { $s['name'] = $ptr([$s['ip']])[$s['ip']] ?? ''; $stumm = 0; } else { $s['name'] = ''; $stumm++; }
                $l[] = $s; if ($strom) $senden(['schritt' => $s]);
                if ($s['ip'] === $ip) { $da = true; break; }
                if ($stumm >= 6) break;
            }
            fclose($r[1]); @proc_terminate($h, 9); proc_close($h);
            return [$l, $da, $roh];
        };
        if ($strom) {
            header('Content-Type: application/x-ndjson; charset=utf-8'); header('X-Accel-Buffering: no'); header('Cache-Control: no-store');
            if (function_exists('apache_setenv')) @apache_setenv('no-gzip', '1');
            @ini_set('zlib.output_compression', '0'); while (ob_get_level() > 0) ob_end_clean();
            $senden(['start' => ['ziel' => $z, 'ip' => $ip]]);
        }
        [$l, $da, $roh] = $lauf([$tr, '-I', '-n', '-q', '3', '-w', '1', '-m', '30', '-N', '1', '--', $ip]); $verfahren = 'icmp';
        if (!$l && preg_match('/not permitted|permission denied|socket:|you do not have/i', $roh)) {
            [$l, $da] = $lauf([$tr, '-n', '-q', '3', '-w', '1', '-m', '30', '-N', '1', '--', $ip]); $verfahren = 'udp';
        }
        if (!$da) while ($l && end($l)['ip'] === '') array_pop($l);
        if ($strom) { $senden(['ende' => ['ziel' => $z, 'ip' => $ip, 'erreicht' => $da, 'verfahren' => $verfahren, 'anzahl' => count($l)], 'ok' => true]); exit; }
        if ($l) aus(['ziel' => $z, 'ip' => $ip, 'erreicht' => $da, 'schritte' => $l, 'art' => 'traceroute', 'verfahren' => $verfahren]);
    }
    if (!empty($_GET['strom'])) { header('X-NP-Strom: nein'); }   // ohne traceroute: alles auf einmal (unten)
    // ohne traceroute: mit ping – Pakete mit wachsender Reichweite; die Zeit kommt dann von einem direkten Ping an den Router
    $pg = ping_programm(); $fp = '';
    if (ping_gesperrt(starten([[$pg, '-n', '-c', '1', '-W', '1', '--', $ip]], 2)[0]) && ($fp = programm('fping')) === '') fehler(NP_PING_RECHTE, 500);
    for ($a = 1; $a <= 24 && !$da; $a += 6) {
        $b = []; for ($t = $a; $t < $a + 6; $t++) $b[$t] = $fp !== '' ? [$fp, '-c', '2', '-p', '300', '-t', '1000', '-H', (string)$t, '--', $ip] : [$pg, '-n', '-c', '2', '-i', '0.3', '-W', '1', '-w', '2', '-t', (string)$t, '--', $ip];
        foreach (starten($b, 4) as $t => $o) {
            if ($fp !== '' && ping_gesperrt($o)) fehler(NP_PING_RECHTE, 500);
            if (preg_match('/bytes from .*time[=<]([\d.]+)|: \[\d+\], \d+ bytes, ([\d.]+) ms/', $o, $m)) { $l[] = ['nr' => $t, 'ip' => $ip, 'ms' => (float)($m[2] ?? $m[1])]; $da = true; break; }
            $l[] = ['nr' => $t, 'ip' => preg_match('/^(?:From|ICMP Time Exceeded from) ([0-9a-fA-F.:]+?):? (?:icmp_seq=\d+ Time to live|for ICMP)/mi', $o, $m) && filter_var($m[1], FILTER_VALIDATE_IP) ? $m[1] : '', 'ms' => null];
        }
    }
    if (!$da) while ($l && end($l)['ip'] === '') array_pop($l);
    $ips = array_values(array_unique(array_filter(array_column($l, 'ip')))); $ms = $ips ? ping_viele($ips) : []; $n = $ptr($ips);
    foreach ($l as &$h) { $h['ms'] ??= $ms[$h['ip']] ?? null; $h['name'] = $n[$h['ip']] ?? ''; } unset($h);
    aus(['ziel' => $z, 'ip' => $ip, 'erreicht' => $da, 'schritte' => $l]);

case 'dns':
    $name = $text('name'); $art = $text('art') ?: 'alle'; $server = $text('server');
    if ($server !== '' && (!filter_var($server, FILTER_VALIDATE_IP) || ip_gesperrt($server))) fehler('Als DNS-Server bitte eine IP-Adresse eingeben.');
    if ($art !== 'alle' && !isset(DNS_ARTEN[$art])) fehler('Unbekannte Art');
    if (filter_var($name, FILTER_VALIDATE_IP)) { $name = umgekehrt($name); $art = 'PTR'; }
    if (!name_ok($name)) fehler('Bitte einen gültigen Namen oder eine IP-Adresse eingeben.');
    $f = []; foreach ($art === 'alle' ? ['A', 'AAAA', 'CNAME', 'MX', 'NS', 'TXT'] : [$art] as $a) $f[$a] = [$name, $a];
    $s = $server ?: dns_server(); $t0 = microtime(true); $r = dns_fragen($f, $s); $dauer = (int)round((microtime(true) - $t0) * 1000);
    $l = []; $code = 0; $stumm = 0;
    foreach ($r as $x) { if (!$x) { $stumm++; continue; } $code = max($code, $x['code']); foreach ($x['antworten'] as $y) $l[$y['art'] . '|' . $y['name'] . '|' . $y['wert']] = $y; }
    if ($stumm === count($r)) fehler("Der DNS-Server $s antwortet nicht.", 504);
    aus(['name' => $name, 'rueckwaerts' => $art === 'PTR', 'server' => $s, 'dauer' => $dauer, 'antworten' => array_values($l), 'hinweis' => $l ? '' : (DNS_CODES[$code] ?? 'keine Einträge')]);

case 'ports':
    [$z, $ip] = ziel($text('ziel')); $ports = [];
    foreach (preg_split('/[\s,;]+/', $text('ports'), -1, PREG_SPLIT_NO_EMPTY) as $t) {
        if (!preg_match('/^(\d{1,5})(?:-(\d{1,5}))?$/', $t, $m)) fehler('Ports bitte so eingeben: 80, 443, 8000-8010');
        $a = (int)$m[1]; $b = (int)($m[2] ?? $m[1]);
        if ($a < 1 || $b > 65535 || $b < $a) fehler('Ports gehen von 1 bis 65535.');
        if ($b - $a + count($ports) >= 256) fehler('Höchstens 256 Ports auf einmal.');
        for ($i = $a; $i <= $b; $i++) $ports[$i] = $i;
    }
    if (!$ports) fehler('Bitte mindestens einen Port eingeben.');
    ksort($ports); $l = []; $adr = str_contains($ip, ':') ? "[$ip]" : $ip;
    foreach (array_chunk($ports, 64) as $t) {
        $offen = [];
        foreach ($t as $p) { $l[$p] = 'stumm'; $s = @stream_socket_client("tcp://$adr:$p", $e, $x, 2, STREAM_CLIENT_CONNECT | STREAM_CLIENT_ASYNC_CONNECT); if ($s) $offen[$p] = $s; else $l[$p] = 'zu'; }
        $ende = microtime(true) + 1.5;
        while ($offen && microtime(true) < $ende) {
            $w = $offen; $r = $e = null;
            if (!@stream_select($r, $w, $e, 0, 100000)) continue;
            foreach ($w as $p => $s) { $l[$p] = @stream_socket_get_name($s, true) !== false ? 'offen' : 'zu'; fclose($s); unset($offen[$p]); }
        }
        foreach ($offen as $s) fclose($s);
    }
    aus(['ziel' => $z, 'ip' => $ip, 'ports' => array_map(fn($p) => [$p, $l[$p]], array_keys($l))]);

case 'web':
    $u = $text('url'); $schema = preg_match('~^(https?)://~i', $u, $m) ? [strtolower($m[1])] : ['https', 'http'];
    $t = parse_url($m ? $u : "http://$u");
    if (!$t || empty($t['host']) || isset($t['user']) || (!$m && str_contains($u, '://')) || preg_match('/[\x00-\x20\\\\]/', $u)) fehler('Bitte eine Adresse eingeben, z. B. example.org oder https://192.168.1.10:8443');
    if (!function_exists('curl_init')) fehler('PHP auf dem Server hat kein cURL.', 500);
    [$host, $ip] = ziel($t['host']); $l = []; $adr = str_contains($ip, ':') ? "[$ip]" : $ip;
    foreach ($schema as $s) {
        $port = (int)($t['port'] ?? ($s === 'https' ? 443 : 80)); $x = ['schema' => $s, 'port' => $port];
        $c = curl_init("$s://$host:$port" . ($t['path'] ?? '/') . (isset($t['query']) ? "?{$t['query']}" : '')); $kopf = [];
        curl_setopt_array($c, [CURLOPT_CONNECT_TO => ["::$adr:$port"], CURLOPT_PROXY => '', CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS, CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_CONNECTTIMEOUT => 4, CURLOPT_TIMEOUT => 8, CURLOPT_SSL_VERIFYPEER => false, CURLOPT_SSL_VERIFYHOST => 0, CURLOPT_USERAGENT => 'Netzplan',   // nur Status lesen; ob das Zertifikat gültig ist, wird unten geprüft
            CURLOPT_HEADERFUNCTION => function ($c, $z) use (&$kopf) { if (count($kopf) < 100 && preg_match('/^([\w-]+):\s*(.*?)\s*$/', $z, $m)) $kopf[strtolower($m[1])] = substr($m[2], 0, 300); return strlen($z); },
            CURLOPT_WRITEFUNCTION => fn() => 0]);   // Inhalt wird nicht geladen
        curl_exec($c); $code = (int)curl_getinfo($c, CURLINFO_RESPONSE_CODE);
        $x += ['code' => $code, 'ms' => (int)round(curl_getinfo($c, CURLINFO_STARTTRANSFER_TIME) * 1000), 'weiter' => $kopf['location'] ?? '', 'server' => $kopf['server'] ?? ''];
        if (!$code) $x['fehler'] = match (curl_errno($c)) { 7 => 'keine Verbindung', 28 => 'keine Antwort', 35 => 'kein HTTPS an diesem Port', default => 'keine gültige Antwort' };
        if ($s === 'https' && $code && function_exists('openssl_x509_parse')) {
            $ssl = ['peer_name' => $host, 'SNI_enabled' => !filter_var($host, FILTER_VALIDATE_IP), 'capture_peer_cert' => true];
            $v = @stream_socket_client("ssl://$adr:$port", $e, $f, 4, STREAM_CLIENT_CONNECT, stream_context_create(['ssl' => $ssl + ['verify_peer' => true, 'verify_peer_name' => true]]));
            $o = @stream_socket_client("ssl://$adr:$port", $e, $f, 4, STREAM_CLIENT_CONNECT, $ctx = stream_context_create(['ssl' => $ssl + ['verify_peer' => false, 'verify_peer_name' => false]]));
            $z = $o ? @openssl_x509_parse(stream_context_get_params($ctx)['options']['ssl']['peer_certificate'] ?? '') : false;
            if ($z) $x['zertifikat'] = ['gueltig' => (bool)$v, 'von' => (string)(((array)($z['issuer']['O'] ?? $z['issuer']['CN'] ?? ''))[0] ?? ''), 'bis' => (int)$z['validTo_time_t'],
                'namen' => array_slice(array_map(fn($n) => preg_replace('/^\s*(DNS|IP Address):/', '', $n), explode(',', $z['extensions']['subjectAltName'] ?? (string)(((array)($z['subject']['CN'] ?? ''))[0] ?? ''))), 0, 8)];
        }
        $l[] = $x;
    }
    aus(['ziel' => $host, 'ip' => $ip, 'ergebnisse' => $l]);

case 'wecken':
    $mac = strtolower(preg_replace('/[^0-9a-fA-F]/', '', $text('mac')) ?? '');
    if (strlen($mac) !== 12 || $mac === '000000000000' || $mac === 'ffffffffffff') fehler('Bitte eine gültige MAC-Adresse eingeben, z. B. 00:11:22:33:44:55');
    $ziele = ['255.255.255.255' => 1]; $plan = json_decode((string)@file_get_contents(__DIR__ . '/netzplan.json'), true);
    foreach ((array)($plan['nets'] ?? []) as $n) if (preg_match('~^\s*(\d+\.\d+\.\d+\.\d+)\s*/\s*(\d+)\s*$~', (string)($n['subnet'] ?? ''), $m) && ($i = ip2long($m[1])) !== false && $m[2] >= 8 && $m[2] <= 30)
        $ziele[long2ip($i | ((1 << (32 - (int)$m[2])) - 1))] = 1;
    $paket = str_repeat("\xff", 6) . str_repeat((string)hex2bin($mac), 16); $n = 0;
    foreach (array_keys($ziele) as $b) foreach ([9, 7] as $p) {
        $s = @stream_socket_client("udp://$b:$p", $e, $f, 1, STREAM_CLIENT_CONNECT, stream_context_create(['socket' => ['so_broadcast' => true]]));
        if ($s) { if (@fwrite($s, $paket) === 102) $n++; fclose($s); }
    }
    $mac = implode(':', str_split($mac, 2));
    if (!$n) fehler('Das Wecksignal ließ sich nicht senden.', 500);
    np_protokoll($ich['name'], "Wecksignal gesendet an $mac", true);
    aus(['mac' => $mac]);

case 'alle':
    $plan = json_decode((string)@file_get_contents(__DIR__ . '/netzplan.json'), true); $ips = [];
    foreach ((array)($plan['devices'] ?? []) as $d) foreach (array_merge([$d['ip'] ?? ''], array_column((array)($d['extra'] ?? []), 'ip')) as $ip)
        if (is_string($ip) && filter_var($ip = trim($ip), FILTER_VALIDATE_IP) && !ip_gesperrt($ip)) $ips[$ip] = 1;
    $ips = array_slice(array_map('strval', array_keys($ips)), 0, 1000);
    aus(['zeiten' => $ips ? ping_viele($ips) : new stdClass]);

case 'ip':
    if (!function_exists('curl_init')) fehler('PHP auf dem Server hat kein cURL.', 500);
    $erg = ['v4' => null, 'v6' => null, 'geraet' => np_ip(), 'proxy' => !in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1', '::1'], true) && !empty($_SERVER['HTTP_X_FORWARDED_FOR'])];
    foreach (['v4' => [CURL_IPRESOLVE_V4, ['https://api.ipify.org', 'https://ipv4.icanhazip.com']], 'v6' => [CURL_IPRESOLVE_V6, ['https://api6.ipify.org', 'https://ipv6.icanhazip.com']]] as $k => [$art, $urls]) foreach ($urls as $u) {
        $c = curl_init($u);
        curl_setopt_array($c, [CURLOPT_RETURNTRANSFER => true, CURLOPT_IPRESOLVE => $art, CURLOPT_CONNECTTIMEOUT => 3, CURLOPT_TIMEOUT => 5, CURLOPT_PROTOCOLS => CURLPROTO_HTTPS, CURLOPT_USERAGENT => 'Netzplan']);
        $r = trim((string)curl_exec($c)); $nr = curl_errno($c);
        if (filter_var($r, FILTER_VALIDATE_IP, $k === 'v4' ? FILTER_FLAG_IPV4 : FILTER_FLAG_IPV6) && $oeffentlich($r)) { $erg[$k] = $ipinfo($r); break; }
        if ($k === 'v6' && $nr === 7) break;   // kein IPv6 am Anschluss
    }
    if (!$erg['v4'] && !$erg['v6']) fehler('Die öffentliche Adresse ließ sich nicht abfragen – kommt der Server ins Internet?', 504);
    aus($erg);

case 'ipinfo':
    $ip = $text('ip');
    if (!filter_var($ip, FILTER_VALIDATE_IP) || !$oeffentlich($ip)) fehler('Das ist keine öffentliche IP-Adresse.');
    aus($ipinfo($ip));

case 'mac':
    $mac = strtoupper(preg_replace('/[^0-9a-fA-F]/', '', $text('mac')) ?? '');
    if (strlen($mac) < 6) fehler('Bitte mindestens die ersten 6 Stellen der MAC-Adresse eingeben.');
    $h = ''; $f = @fopen(__DIR__ . '/tools/oui.idx', 'r'); $v = substr($mac, 0, 6) . "\t";
    while ($f && ($z = fgets($f)) !== false) if (strncmp($z, $v, 7) === 0) { $h = trim(substr($z, 7)); break; }
    aus(['hersteller' => $h, 'zufaellig' => (bool)(hexdec($mac[1]) & 2)]);
}
fehler('Unbekanntes Werkzeug');
