<?php
/**
 * Netzplan – Konten, Anmeldung und Rechte (wird von allen PHP-Seiten eingebunden, nie direkt aufgerufen)
 *
 * Daten liegen in daten/ als .php-Dateien, die mit einem PHP-Abbruch beginnen – ruft man sie im Browser auf,
 * kommt nichts heraus (zusätzlich zur Sperre per .htaccess).
 *   daten/konten.php       Konten: Name, Passwort (bcrypt), Code-App-Schlüssel, Rechte, gemerkte Geräte
 *   daten/netzplan.db      Anmeldeprotokoll, Änderungen am Plan, Online-Verlauf (SQLite, siehe _db.php; ohne SQLite: daten/anmeldungen.php)
 *   daten/sperren.php      Fehlversuche pro IP/Konto (Sperre nach zu vielen Versuchen)
 *   daten/notfall.php      einmaliger Notfall-Code (angelegt von tools/notfall_zugang.py per SSH)
 */
declare(strict_types=1);

if (basename($_SERVER['SCRIPT_FILENAME'] ?? '') === '_konto.php') { http_response_code(404); exit; }

const NP_IDLE        = 1800;          // Abmelden nach 30 Minuten ohne Aktivität
const NP_MERKEN_TAGE = 30;            // „Angemeldet bleiben“
const NP_SPERRE_IP   = 5;             // Fehlversuche pro IP …
const NP_SPERRE_KONTO = 10;           // … bzw. pro Konto, danach Sperre
const NP_SPERRE_MIN  = 15;            // Minuten
const NP_HEAD        = "<?php http_response_code(404); exit; ?>\n";

/** Alle Rechte (Admins haben automatisch alle). Ansehen hat jedes Konto. */
function np_alle_rechte(): array {
    return [
        'bearbeiten'   => 'Bearbeiten – Geräte, Verbindungen, Netze, Bilder',
        'einstellungen'=> 'Einstellungen – Allgemein, Darstellung, Datenquellen, Server-Skript',
        'zugangsdaten' => 'Zugangsdaten der Datenquellen ändern',
        'backup'       => 'Backup – sichern, Ziel ändern, wiederherstellen',
        'werkzeuge'    => 'Werkzeuge – Ping, Ports, DNS, Aufwecken, öffentliche IP',
        'update'       => 'Updates – nach Updates suchen, von GitHub einspielen, automatisch aktualisieren',
    ];
}

/* ---------- Dateien in daten/ ---------- */
function np_daten_dir(): string {
    $d = __DIR__ . '/daten';
    if (!is_dir($d)) {
        @mkdir($d, 0770, true);
        @file_put_contents("$d/.htaccess", "Require all denied\n");
    }
    return $d;
}
function np_lesen(string $name, $std = []) {
    $p = np_daten_dir() . "/$name.php";
    if (!is_file($p)) return $std;
    $s = (string)@file_get_contents($p);
    if (strncmp($s, NP_HEAD, strlen(NP_HEAD)) === 0) $s = substr($s, strlen(NP_HEAD));
    $d = json_decode($s, true);
    return is_array($d) ? $d : $std;
}
/** Einen Scan sofort anfordern: Das Skript wartet nach jedem Lauf bis kurz vor dem nächsten und erledigt das binnen Sekunden */
function np_scan_anfordern(): void { @touch(__DIR__ . '/daten/scan-jetzt'); }
function np_schreiben(string $name, $daten): bool {
    $p = np_daten_dir() . "/$name.php";
    $tmp = "$p.tmp" . bin2hex(random_bytes(3));
    $ok = @file_put_contents($tmp, NP_HEAD . json_encode($daten, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), LOCK_EX) !== false;
    if ($ok) { @chmod($tmp, 0660); $ok = @rename($tmp, $p); }
    if (!$ok) @unlink($tmp);
    return $ok;
}
/** Anfrage mit verständlicher Meldung beenden (JSON für die Oberfläche, sonst eine einfache Seite) */
function np_abbruch(string $text, int $code = 500): never {
    if (PHP_SAPI === 'cli') throw new RuntimeException($text);
    error_log('Netzplan: ' . $text);
    $json = isset($_SERVER['HTTP_X_CSRF_TOKEN']) || (bool)preg_grep('~^content-type:\s*application/json~i', headers_list());
    if (!headers_sent()) {
        http_response_code($code);
        header('Content-Type: ' . ($json ? 'application/json' : 'text/html') . '; charset=utf-8');
        header('Cache-Control: no-store'); header('X-Content-Type-Options: nosniff');
    }
    if ($json) exit(json_encode(['ok' => false, 'error' => $text], JSON_UNESCAPED_UNICODE));
    exit('<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Netzplan</title></head>'
        . '<body style="font:16px/1.5 system-ui,sans-serif;max-width:560px;margin:10vh auto;padding:0 20px"><h1 style="font-size:20px">Netzplan</h1><p>' . htmlspecialchars($text, ENT_QUOTES, 'UTF-8') . '</p></body></html>');
}
const NP_NICHT_GESPEICHERT = 'Nicht gespeichert: Der Server konnte die Datei nicht schreiben (Speicherplatz und Schreibrechte im Ordner „daten“ prüfen).';
/** Wie np_schreiben, bricht aber mit einer Fehlermeldung ab, statt einen Fehlschlag stillschweigend zu übergehen */
function np_speichern(string $name, $daten): void { if (!np_schreiben($name, $daten)) np_abbruch(NP_NICHT_GESPEICHERT); }
/** Kontendatei vorhanden, aber nicht lesbar? Dann darf der Netzplan nie so tun, als gäbe es noch keine Konten. */
function np_konten_beschaedigt(): bool {
    return is_file(np_daten_dir() . '/konten.php') && !is_array(np_lesen('konten', [])['konten'] ?? null);
}
const NP_KONTEN_DEFEKT = 'Die Kontendatei (daten/konten.php) ist beschädigt oder nicht lesbar. Zur Sicherheit ist die Anmeldung gesperrt. Bitte die Datei auf dem Server aus der letzten Sicherung zurückholen.';
/** Diese Dateien ändern sich nebenbei (Zähler, Anwesenheit) – ein Schreibfehler dort soll die Seite nicht anhalten */
const NP_NEBENBEI = ['sperren', 'anwesend', 'qr', 'anmeldungen'];
/** Lesen–Ändern–Schreiben unter Sperre, damit zwei gleichzeitige Anfragen sich nicht überschreiben.
 *  Lässt sich nicht speichern, endet die Anfrage mit einer Fehlermeldung – außer bei Nebensachen ($muss = false). */
function np_aendern(string $name, callable $fn, $std = [], bool $muss = true) {
    $lock = fopen(np_daten_dir() . "/.$name.lock", 'c');
    if ($lock) flock($lock, LOCK_EX);
    try {
        if ($name === 'konten' && np_konten_beschaedigt()) np_abbruch(NP_KONTEN_DEFEKT, 503);   // nie über eine beschädigte Datei schreiben
        $d = np_lesen($name, $std);
        $r = $fn($d);
        if (!np_schreiben($name, $d) && $muss && !in_array($name, NP_NEBENBEI, true)) np_abbruch(NP_NICHT_GESPEICHERT);
        return $r;
    } finally {
        if ($lock) { flock($lock, LOCK_UN); fclose($lock); }
    }
}

/* ---------- Konten ---------- */
function np_konten(): array {
    $d = np_lesen('konten', []);
    if (is_array($d['konten'] ?? null)) return $d['konten'];
    if (PHP_SAPI !== 'cli' && np_konten_beschaedigt()) np_abbruch(NP_KONTEN_DEFEKT, 503);
    return [];
}
function np_konto(string $id): ?array { foreach (np_konten() as $k) if (($k['id'] ?? '') === $id) return $k; return null; }
function np_konto_name(string $name): ?array {
    foreach (np_konten() as $k) if (mb_strtolower($k['name'] ?? '') === mb_strtolower(trim($name))) return $k;
    return null;
}
/** Konto ändern: $fn bekommt das Konto als Referenz; gibt false zurück, wenn es das Konto nicht gibt */
function np_konto_aendern(string $id, callable $fn, bool $muss = true): bool {
    return (bool)np_aendern('konten', function (&$d) use ($id, $fn) {
        foreach ($d['konten'] as &$k) if (($k['id'] ?? '') === $id) { $fn($k); return true; }
        return false;
    }, ['konten' => []], $muss);
}
function np_admins(): int { $n = 0; foreach (np_konten() as $k) if (!empty($k['admin'])) $n++; return $n; }
function np_name_fehler(string $name): string {
    $name = trim($name);
    if (mb_strlen($name) < 2 || mb_strlen($name) > 40) return 'Der Name muss 2 bis 40 Zeichen lang sein.';
    if (!preg_match('/^[\p{L}0-9_.\- ]+$/u', $name)) return 'Der Name darf nur Buchstaben, Ziffern, Leerzeichen und . _ - enthalten.';
    return '';
}
/* Passwort-Regeln (gleich in js/06-konto.js und anmelden.php für die Anzeige beim Tippen) */
const NP_PW_MIN = 12;
const NP_PW_LEICHT = ['passwort', 'password', 'netzplan', 'qwertz', 'qwerty', 'asdfgh', 'yxcvb', '123456', '234567', '345678', '456789', '987654', '654321', 'abcdef', 'admin', 'willkommen', 'letmein', 'iloveyou'];
/** Fehlende Regeln als Liste (leer = Passwort in Ordnung) */
function np_passwort_luecken(string $pw, string $name = ''): array {
    $l = []; $klein = mb_strtolower($pw);
    if (mb_strlen($pw) < NP_PW_MIN) $l[] = 'mind. ' . NP_PW_MIN . ' Zeichen';
    if (!preg_match('/\p{Lu}/u', $pw)) $l[] = 'Großbuchstabe';
    if (!preg_match('/\p{Ll}/u', $pw)) $l[] = 'Kleinbuchstabe';
    if (!preg_match('/\p{N}/u', $pw)) $l[] = 'Zahl';
    if (!preg_match('/[^\p{L}\p{N}]/u', $pw)) $l[] = 'Sonderzeichen';
    $name = mb_strtolower(trim($name));
    if (mb_strlen($name) >= 3 && str_contains($klein, $name)) $l[] = 'enthält nicht den Namen';
    $leicht = preg_match('/(.)\1\1\1/u', $pw);
    foreach (NP_PW_LEICHT as $w) if (str_contains($klein, $w)) $leicht = true;
    if ($leicht) $l[] = 'nicht leicht zu erraten (kein „passwort“, „123456“, „aaaa“ o. Ä.)';
    return $l;
}
function np_passwort_fehler(string $pw, string $name = ''): string {
    if (mb_strlen($pw) > 200) return 'Das Passwort ist zu lang.';
    $l = np_passwort_luecken($pw, $name);
    return $l ? 'Passwort noch nicht sicher genug – noch offen: ' . implode(', ', $l) . '.' : '';
}
function np_hash(string $pw): string { return password_hash($pw, PASSWORD_BCRYPT, ['cost' => 12]); }

/** Konto anlegen → [true, id] oder [false, Fehler] */
function np_konto_anlegen(string $name, string $pw, bool $admin, array $rechte): array {
    $name = trim($name);
    if ($f = np_name_fehler($name)) return [false, $f];
    if ($f = np_passwort_fehler($pw, $name)) return [false, $f];
    $rechte = array_values(array_intersect($rechte, array_keys(np_alle_rechte())));
    $id = 'k_' . bin2hex(random_bytes(6));
    $ok = np_aendern('konten', function (&$d) use ($id, $name, $pw, $admin, $rechte) {
        foreach ($d['konten'] as $k) if (mb_strtolower($k['name']) === mb_strtolower($name)) return false;
        $d['konten'][] = ['id' => $id, 'name' => $name, 'hash' => np_hash($pw), 'admin' => $admin,
            'rechte' => $admin ? [] : $rechte, 'totps' => [], 'erstellt' => time(),
            'letzte_anmeldung' => 0, 'merken' => []];
        return true;
    }, ['konten' => []]);
    return $ok ? [true, $id] : [false, 'Ein Konto mit diesem Namen gibt es schon.'];
}

/* ---------- Code-App (TOTP, RFC 6238) ---------- */
function np_totp_neu(): string {
    $a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; $s = '';
    foreach (str_split(random_bytes(20)) as $c) $s .= $a[ord($c) & 31];
    return $s;
}
function np_b32(string $s): string {
    $a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; $out = ''; $buf = 0; $bits = 0;
    foreach (str_split(strtoupper(rtrim($s, '='))) as $c) {
        $v = strpos($a, $c); if ($v === false) continue;
        $buf = ($buf << 5) | $v; $bits += 5;
        if ($bits >= 8) { $bits -= 8; $out .= chr(($buf >> $bits) & 255); }
    }
    return $out;
}
function np_totp_code(string $secret, int $zaehler): string {
    $h = hash_hmac('sha1', pack('N2', 0, $zaehler), np_b32($secret), true);
    $o = ord($h[19]) & 15;
    $n = ((ord($h[$o]) & 127) << 24) | (ord($h[$o + 1]) << 16) | (ord($h[$o + 2]) << 8) | ord($h[$o + 3]);
    return str_pad((string)($n % 1000000), 6, '0', STR_PAD_LEFT);
}
/** Prüft einen Code (±30 Sekunden). Gibt den Zähler zurück oder null. Ältere/gleiche Zähler als $zuletzt gelten nicht (kein zweites Mal). */
function np_totp_pruefen(string $secret, string $code, int $zuletzt = 0): ?int {
    $code = preg_replace('/\D/', '', $code);
    if ($secret === '' || strlen($code) !== 6) return null;
    $t = intdiv(time(), 30);
    foreach ([0, -1, 1] as $v) if (hash_equals(np_totp_code($secret, $t + $v), $code)) return ($t + $v) > $zuletzt ? $t + $v : null;
    return null;
}
/** Code-Apps eines Kontos (mehrere möglich, z. B. Handy und Passwort-Manager). Alte Konten mit nur einem Schlüssel werden mitgelesen. */
function np_totps(array $k): array {
    $l = is_array($k['totps'] ?? null) ? $k['totps'] : [];
    if (!$l && ($k['totp'] ?? '') !== '') $l[] = ['id' => 't_alt', 'secret' => $k['totp'], 'name' => 'Code-App', 'erstellt' => $k['erstellt'] ?? 0, 'zuletzt' => 0, 'zaehler' => (int)($k['totp_zuletzt'] ?? 0)];
    return $l;
}
function np_hat_totp(array $k): bool { return (bool)np_totps($k); }
/** Code gegen alle Code-Apps des Kontos prüfen → [id, zaehler] oder null */
function np_totp_konto(array $k, string $code): ?array {
    foreach (np_totps($k) as $t) { $z = np_totp_pruefen((string)$t['secret'], $code, (int)($t['zaehler'] ?? 0)); if ($z !== null) return [$t['id'], $z]; }
    return null;
}
/** In einem Konto (Referenz) die Code-Apps setzen – alte Einzelangabe entfernen */
function np_totps_setzen(array &$k, array $liste): void { $k['totps'] = array_values($liste); unset($k['totp'], $k['totp_zuletzt']); }
function np_totp_neu_eintrag(string $secret, string $name, int $zaehler): array {
    return ['id' => 't_' . bin2hex(random_bytes(5)), 'secret' => $secret, 'name' => $name, 'erstellt' => time(), 'zuletzt' => 0, 'zaehler' => $zaehler];
}
function np_totp_uri(string $secret, string $name): string {
    $titel = np_titel();
    return 'otpauth://totp/' . rawurlencode("$titel:$name") . '?secret=' . $secret . '&issuer=' . rawurlencode($titel) . '&algorithm=SHA1&digits=6&period=30';
}
function np_titel(): string {
    $p = json_decode((string)@file_get_contents(__DIR__ . '/netzplan.json'), true);
    $t = is_array($p) ? trim((string)($p['meta']['title'] ?? '')) : '';
    return $t !== '' ? $t : 'Netzplan';
}

/* ---------- Anfrage-Infos ---------- */
/**
 * Adresse des Geräts. Kommt die Anfrage über einen eingetragenen Reverse Proxy (Einstellungen → Konten & Zugriff,
 * z. B. die NAS vor dem Netzplan), gilt die Adresse, die der Proxy in X-Forwarded-For bzw. X-Real-IP mitschickt –
 * sonst stünde bei allen der Proxy und eine Sperre nach Fehlversuchen träfe jeden, der über ihn kommt.
 * Anderen Absendern wird diese Angabe nie geglaubt (sie ließe sich fälschen).
 */
function np_proxy_ips(): array {
    static $l = null; if ($l !== null) return $l;
    $e = np_lesen('einrichtung', []);
    return $l = array_values(array_filter((array)($e['proxy_ips'] ?? []), fn($x) => is_string($x) && filter_var($x, FILTER_VALIDATE_IP)));
}
function np_ip_direkt(): string { return (string)($_SERVER['REMOTE_ADDR'] ?? ''); }
function np_ip_weitergeleitet(): string {   // was ein Proxy als Absender angibt (rechts der nächste vor uns)
    $kette = array_values(array_filter(array_map('trim', explode(',', (string)($_SERVER['HTTP_X_FORWARDED_FOR'] ?? ''))), fn($x) => filter_var($x, FILTER_VALIDATE_IP)));
    $vertraut = array_merge(['127.0.0.1', '::1'], np_proxy_ips());
    for ($i = count($kette) - 1; $i >= 0; $i--) if (!in_array($kette[$i], $vertraut, true)) return $kette[$i];
    $real = trim((string)($_SERVER['HTTP_X_REAL_IP'] ?? ''));
    return filter_var($real, FILTER_VALIDATE_IP) ? $real : '';
}
function np_ip(): string {
    $ip = np_ip_direkt();
    if (in_array($ip, array_merge(['127.0.0.1', '::1'], np_proxy_ips()), true)) { $w = np_ip_weitergeleitet(); if ($w !== '') return $w; }
    return $ip;
}
/**
 * Adressen, hinter denen mehrere Geräte stecken (z. B. die Firewall, wenn ein Gerät den Namen über das Internet
 * auflöst und die Anfrage über die öffentliche IP zurückkommt). Für sie gilt keine Sperre pro IP – sonst würde
 * ein Vertipper alle aussperren –, nur die Sperre pro Konto.
 */
/** Eingestellt unter Einstellungen → Erreichbarkeit; ohne Einstellung: die Router/Gateways der Netze im Plan */
function np_geteilte_ips(): array {
    static $l = null; if ($l !== null) return $l;
    $e = np_lesen('einrichtung', []);
    if (isset($e['geteilte_ips']) && is_array($e['geteilte_ips'])) return $l = array_values($e['geteilte_ips']);
    $p = json_decode((string)@file_get_contents(__DIR__ . '/netzplan.json'), true);
    $l = [];
    foreach ((array)($p['nets'] ?? []) as $n) if (filter_var($n['gw'] ?? '', FILTER_VALIDATE_IP)) $l[] = $n['gw'];
    return $l = array_values(array_unique($l));
}
function np_ip_geteilt(string $ip = ''): bool { return in_array($ip !== '' ? $ip : np_ip(), np_geteilte_ips(), true); }
function np_ip_schluessel(): string { return np_ip_geteilt() ? '' : 'ip:' . np_ip(); }
/* Cookie-Namen getrennt für https und http: Ein „Secure“-Cookie aus einem https-Aufruf darf der Browser über http
   nicht überschreiben (Chrome probiert Adressen auch von selbst per https). Mit gleichem Namen ginge danach über http
   keine Anmeldung mehr („Seite war zu lange offen“). */
function np_cookie(string $name): string { return np_https() ? $name . '_s' : $name; }
function np_https(): bool { return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || strtolower(trim(explode(',', (string)($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? ''))[0])) === 'https'; }
function np_geraet_name(): string {
    $ua = $_SERVER['HTTP_USER_AGENT'] ?? '';
    $os = preg_match('/Windows/i', $ua) ? 'Windows' : (preg_match('/iPhone|iPad/i', $ua) ? 'iPhone/iPad' : (preg_match('/Android/i', $ua) ? 'Android' : (preg_match('/Mac OS/i', $ua) ? 'Mac' : (preg_match('/Linux/i', $ua) ? 'Linux' : 'Gerät'))));
    $br = preg_match('/Edg\//', $ua) ? 'Edge' : (preg_match('/Firefox\//', $ua) ? 'Firefox' : (preg_match('/Chrome\//', $ua) ? 'Chrome' : (preg_match('/Safari\//', $ua) ? 'Safari' : 'Browser')));
    return "$br auf $os";
}

/* ---------- Protokoll und Sperre ---------- */
function np_protokoll(string $name, string $ergebnis, bool $ok): void {
    $kid = np_konto_name($name)['id'] ?? '';   // Konto-Kennung, damit „Meine Anmeldungen“ auch nach Umbenennen stimmt
    $x = ['zeit' => time(), 'name' => mb_substr($name, 0, 40), 'kid' => $kid, 'ip' => np_ip(), 'geraet' => np_geraet_name(), 'ok' => $ok, 'text' => mb_substr($ergebnis, 0, 500)];
    if (np_anmeldung_eintragen($x)) return;
    np_aendern('anmeldungen', function (&$d) use ($x) {   // ohne Datenbank: wie früher als Datei, die letzten 300
        $d[] = $x;
        if (count($d) > 300) $d = array_slice($d, -300);
        return true;
    }, []);
}
/** Restliche Sperrzeit in Sekunden (0 = nicht gesperrt) */
function np_gesperrt(string $name = ''): int {
    $s = np_lesen('sperren', []); $jetzt = time(); $rest = 0;
    foreach ([np_ip_schluessel(), $name !== '' ? 'konto:' . mb_strtolower(trim($name)) : ''] as $k) {
        if ($k === '' || empty($s[$k]['bis'])) continue;
        $rest = max($rest, (int)$s[$k]['bis'] - $jetzt);
    }
    return max(0, $rest);
}
function np_fehlversuch(string $name): void {
    $neu = [];   // gerade neu gesperrt → Hinweis-Mail
    np_aendern('sperren', function (&$s) use ($name, &$neu) {
        $jetzt = time();
        foreach ($s as $k => $v) if (($v['bis'] ?? 0) < $jetzt && ($v['zuletzt'] ?? 0) < $jetzt - 3600) unset($s[$k]);
        foreach ([[np_ip_schluessel(), NP_SPERRE_IP], [$name !== '' ? 'konto:' . mb_strtolower(trim($name)) : '', NP_SPERRE_KONTO]] as [$k, $max]) {
            if ($k === '') continue;
            $e = $s[$k] ?? ['n' => 0, 'bis' => 0];
            if (($e['zuletzt'] ?? 0) < $jetzt - 3600) $e['n'] = 0;     // nach einer Stunde Ruhe neu zählen
            $e['n']++; $e['zuletzt'] = $jetzt;
            if ($e['n'] >= $max) { $e['bis'] = $jetzt + NP_SPERRE_MIN * 60; $e['n'] = 0; $neu[$k] = $max; }
            $s[$k] = $e;
        }
        return true;
    }, []);
    foreach ($neu as $k => $n) np_hinweis_sperre($k, $n);
}
function np_erfolg(string $name): void {
    np_aendern('sperren', function (&$s) use ($name) { unset($s['ip:' . np_ip()], $s['konto:' . mb_strtolower(trim($name))]); return true; }, []);
}

/* ---------- Sitzung ---------- */
function np_sitzung(): void {
    if (session_status() === PHP_SESSION_ACTIVE) return;
    $dir = np_daten_dir() . '/sitzungen';
    if (!is_dir($dir)) @mkdir($dir, 0770, true);
    if (is_dir($dir) && is_writable($dir)) {
        session_save_path($dir);
        ini_set('session.gc_maxlifetime', (string)NP_IDLE);
        ini_set('session.gc_probability', '1'); ini_set('session.gc_divisor', '100');
    }
    session_name(np_cookie('netzplan_sitzung'));
    session_set_cookie_params(['lifetime' => 0, 'path' => np_pfad(), 'secure' => np_https(), 'httponly' => true, 'samesite' => 'Lax']);
    ini_set('session.use_strict_mode', '1');
    session_start();
}
function np_pfad(): string { $d = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/')), '/'); return $d === '' ? '/' : $d . '/'; }

/** Angemeldetes Konto oder null. $aktiv=false: Hintergrund-Abfrage, zählt nicht als Aktivität */
function np_aktuell(bool $aktiv = true): ?array {
    static $cache = null;
    if ($cache !== null) return $cache ?: null;
    np_sitzung();
    $k = null;
    if (!empty($_SESSION['np_konto'])) {
        $alt = (int)($_SESSION['np_aktiv'] ?? 0);
        $qr = (string)($_SESSION['np_qr'] ?? '');
        if (time() - $alt > ($qr !== '' ? NP_QR_IDLE : NP_IDLE)) { if ($qr !== '') np_qr_sitzung_beenden($qr); np_sitzung_ende(false); }
        elseif ($qr !== '' && !np_qr_sitzung_gueltig($qr)) { np_sitzung_ende(false); }
        else {
            $k = np_konto((string)$_SESSION['np_konto']);
            if (!$k || (int)($k['version'] ?? 0) !== (int)($_SESSION['np_version'] ?? 0) || !np_hat_totp($k)) { np_sitzung_ende(false); $k = null; }
        }
    }
    if (!$k) $k = np_merken_einloesen();
    if ($k && $aktiv) $_SESSION['np_aktiv'] = time();
    $cache = $k ?: false;
    return $k;
}
function np_anmelden(array $k, bool $merken): void {
    np_sitzung();
    session_regenerate_id(true);
    // Wer sich gerade frisch angemeldet hat, gilt für ein paar Minuten als bestätigt (nicht bei „angemeldet bleiben“-Wiederkehr)
    $weiter = $_SESSION['qr_nach_login'] ?? null;   // am Handy gescannter QR-Code: nach dem Anmelden dorthin zurück
    $_SESSION = ['np_konto' => $k['id'], 'np_version' => (int)($k['version'] ?? 0), 'np_aktiv' => time(), 'csrf' => bin2hex(random_bytes(24)), 'np_bestaetigt' => time()];
    if (is_string($weiter)) $_SESSION['qr_nach_login'] = $weiter;
    np_konto_aendern($k['id'], function (&$x) { $x['letzte_anmeldung'] = time(); }, false);
    if ($merken) np_merken_setzen($k['id']);
}

/* ---------- Anmeldung per QR-Code (wie auf der Webseite) ----------
 * 1. Fremdes Gerät (PC) zeigt auf der Anmeldeseite einen QR-Code (gilt 2 Minuten, an seine Sitzung gebunden).
 * 2. Das angemeldete Handy scannt ihn → qr.php zeigt Gerät und IP, erst nach „Anmelden“ ist er freigegeben.
 * 3. Der PC fragt alle 2 Sekunden nach und wird dann mit dem Konto des Handys angemeldet – als Kurz-Anmeldung:
 *    nur diese Browser-Sitzung, kein „angemeldet bleiben“, nach 10 Minuten Pause bzw. spätestens nach 1 Stunde
 *    abgemeldet, jederzeit vom Handy aus beendbar. Sicherheitsänderungen sind dabei gesperrt.
 */
const NP_QR_GUELTIG = 120, NP_QR_IDLE = 600, NP_QR_MAX = 3600;
function np_qr_daten(): array { $d = np_lesen('qr', []); return ['anfragen' => $d['anfragen'] ?? [], 'sitzungen' => $d['sitzungen'] ?? []]; }
function np_qr_aendern(callable $fn) {
    $r = null;
    np_aendern('qr', function (&$d) use ($fn, &$r) {
        $d = ['anfragen' => $d['anfragen'] ?? [], 'sitzungen' => $d['sitzungen'] ?? []]; $t = time();
        $d['anfragen'] = array_filter($d['anfragen'], fn($a) => ($a['erstellt'] ?? 0) + NP_QR_GUELTIG + 60 > $t);
        $d['sitzungen'] = array_filter($d['sitzungen'], fn($s) => ($s['start'] ?? 0) + NP_QR_MAX + 86400 > $t);
        $r = $fn($d);
        return true;
    }, []);
    return $r;
}
function np_qr_code_ok(string $c): bool { return (bool)preg_match('/^[a-f0-9]{32}$/', $c); }
function np_qr_anfrage(string $c): ?array {
    if (!np_qr_code_ok($c)) return null;
    $a = np_qr_daten()['anfragen'][$c] ?? null;
    return $a && ($a['erstellt'] ?? 0) + NP_QR_GUELTIG >= time() ? $a : null;
}
function np_qr_ist_sitzung(): bool { return !empty($_SESSION['np_qr']); }
function np_qr_sitzung_gueltig(string $id): bool {
    $s = np_qr_daten()['sitzungen'][$id] ?? null;
    if (!$s || !empty($s['beendet']) || ($s['start'] ?? 0) + NP_QR_MAX < time()) return false;
    if (time() - ($s['zuletzt'] ?? 0) >= 60) np_qr_aendern(function (&$d) use ($id) { if (isset($d['sitzungen'][$id])) $d['sitzungen'][$id]['zuletzt'] = time(); });
    return true;
}
function np_qr_sitzung_beenden(string $id, ?string $nur_konto = null): bool {
    return (bool)np_qr_aendern(function (&$d) use ($id, $nur_konto) {
        if (!isset($d['sitzungen'][$id]) || ($nur_konto !== null && ($d['sitzungen'][$id]['konto'] ?? '') !== $nur_konto)) return false;
        $d['sitzungen'][$id]['beendet'] = true; return true;
    });
}
/** Laufende Kurz-Anmeldungen eines Kontos (null = alle), neueste zuerst */
function np_qr_aktiv(?string $konto): array {
    $t = time(); $l = [];
    foreach (np_qr_daten()['sitzungen'] as $id => $s) {
        if (($konto !== null && ($s['konto'] ?? '') !== $konto) || !empty($s['beendet'])) continue;
        if (($s['start'] ?? 0) + NP_QR_MAX < $t || ($s['zuletzt'] ?? 0) + NP_QR_IDLE < $t) continue;
        $l[] = ['id' => $id] + $s + ['ende' => ($s['start'] ?? 0) + NP_QR_MAX];
    }
    usort($l, fn($a, $b) => ($b['start'] ?? 0) <=> ($a['start'] ?? 0));
    return $l;
}
function np_sitzung_ende(bool $merken_auch = true): void {
    if ($merken_auch) np_merken_entfernen();
    $_SESSION = [];
    if (session_status() === PHP_SESSION_ACTIVE) {
        $p = session_get_cookie_params();
        setcookie(session_name(), '', ['expires' => time() - 3600, 'path' => $p['path'], 'secure' => $p['secure'], 'httponly' => true, 'samesite' => 'Lax']);
        session_destroy();
        np_sitzung_neu();
    }
}
function np_sitzung_neu(): void { session_start(); }
function np_csrf(): string { np_sitzung(); if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(24)); return $_SESSION['csrf']; }
function np_csrf_ok(?string $t): bool {
    np_sitzung();
    $ok = is_string($t) && !empty($_SESSION['csrf']) && hash_equals($_SESSION['csrf'], $t);
    // Kennzeichen für die Oberfläche: Token veraltet (z. B. Sitzung nach langer Pause neu, „angemeldet bleiben“) →
    // die Seite holt sich über token.php ein frisches und wiederholt die Anfrage von selbst
    if (!$ok && !headers_sent()) header('X-NP-Token: neu');
    return $ok;
}

/* ---------- „Angemeldet bleiben“ ---------- */
const NP_MERK_COOKIE = 'netzplan_merken';
function np_merken_setzen(string $id): void {
    $sel = bin2hex(random_bytes(9)); $val = bin2hex(random_bytes(24)); $bis = time() + NP_MERKEN_TAGE * 86400;
    np_konto_aendern($id, function (&$k) use ($sel, $val, $bis) {
        $k['merken'] = array_values(array_filter($k['merken'] ?? [], fn($m) => ($m['bis'] ?? 0) > time()));
        $k['merken'][] = ['sel' => $sel, 'hash' => hash('sha256', $val), 'geraet' => np_geraet_name(), 'ip' => np_ip(), 'erstellt' => time(), 'zuletzt' => time(), 'bis' => $bis];
        if (count($k['merken']) > 20) $k['merken'] = array_slice($k['merken'], -20);
    });
    setcookie(np_cookie(NP_MERK_COOKIE), "$sel:$val", ['expires' => $bis, 'path' => np_pfad(), 'secure' => np_https(), 'httponly' => true, 'samesite' => 'Lax']);
}
function np_merken_einloesen(): ?array {
    $c = $_COOKIE[np_cookie(NP_MERK_COOKIE)] ?? '';
    if (!preg_match('/^([0-9a-f]{18}):([0-9a-f]{48})$/', $c, $m)) return null;
    foreach (np_konten() as $k) foreach ($k['merken'] ?? [] as $e) {
        if (($e['sel'] ?? '') !== $m[1]) continue;
        if (($e['bis'] ?? 0) < time() || !hash_equals((string)$e['hash'], hash('sha256', $m[2])) || !np_hat_totp($k)) { np_merken_entfernen(); return null; }
        np_sitzung(); session_regenerate_id(true);
        $_SESSION = ['np_konto' => $k['id'], 'np_version' => (int)($k['version'] ?? 0), 'np_aktiv' => time(), 'csrf' => bin2hex(random_bytes(24)), 'np_gemerkt' => $m[1]];
        np_konto_aendern($k['id'], function (&$x) use ($m) { foreach ($x['merken'] as &$e) if ($e['sel'] === $m[1]) { $e['zuletzt'] = time(); $e['ip'] = np_ip(); } }, false);
        return $k;
    }
    np_merken_entfernen();
    return null;
}
function np_merken_entfernen(): void {
    $c = $_COOKIE[np_cookie(NP_MERK_COOKIE)] ?? '';
    if ($c !== '') {
        $sel = explode(':', $c)[0];
        if (preg_match('/^[0-9a-f]{18}$/', $sel)) np_aendern('konten', function (&$d) use ($sel) {
            foreach ($d['konten'] as &$k) $k['merken'] = array_values(array_filter($k['merken'] ?? [], fn($m) => ($m['sel'] ?? '') !== $sel));
            return true;
        }, ['konten' => []], false);
        if (!headers_sent()) setcookie(np_cookie(NP_MERK_COOKIE), '', ['expires' => time() - 3600, 'path' => np_pfad(), 'secure' => np_https(), 'httponly' => true, 'samesite' => 'Lax']);
    }
}

/* ---------- Rechte ---------- */
function np_darf(?array $k, string $recht): bool {
    if (!$k) return false;
    if ($recht === 'ansehen' || !empty($k['admin'])) return true;
    if ($recht === 'admin') return false;
    return in_array($recht, $k['rechte'] ?? [], true);
}
/** Für den Browser: was das Konto darf (ohne Geheimnisse) */
function np_konto_info(array $k): array {
    $r = ['ansehen'];
    foreach (array_keys(np_alle_rechte()) as $x) if (np_darf($k, $x)) $r[] = $x;
    if (!empty($k['admin'])) $r[] = 'admin';
    return ['id' => $k['id'], 'name' => $k['name'], 'admin' => !empty($k['admin']), 'rechte' => $r];
}
/** Für JSON-Schnittstellen: angemeldet + Recht + (bei POST) CSRF – sonst Abbruch mit Fehlermeldung */
function np_api(string $recht = 'ansehen', bool $aktiv = true): array {
    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: no-store');
    $k = np_aktuell($aktiv);
    if (!$k) { http_response_code(401); echo json_encode(['ok' => false, 'error' => 'Nicht angemeldet', 'anmelden' => true], JSON_UNESCAPED_UNICODE); exit; }
    if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST' && !np_csrf_ok($_SERVER['HTTP_X_CSRF_TOKEN'] ?? null)) {
        http_response_code(403); echo json_encode(['ok' => false, 'error' => 'Sicherheits-Token fehlt oder ist abgelaufen – Seite bitte neu laden'], JSON_UNESCAPED_UNICODE); exit;
    }
    if (!np_darf($k, $recht)) { http_response_code(403); echo json_encode(['ok' => false, 'error' => 'Dafür fehlt deinem Konto das Recht'], JSON_UNESCAPED_UNICODE); exit; }
    return $k;
}

/* ---------- Bestätigung vor Sicherheitsänderungen ----------
 * Passkeys/Code-Apps hinzufügen oder löschen, Passwort ändern, Konten verwalten, Zugangsdaten der Datenquellen,
 * Backup wiederherstellen: vorher noch einmal mit Passkey oder Code bestätigen. Gilt danach 5 Minuten. So kann jemand
 * an einer offenen Sitzung (z. B. „angemeldet bleiben“) sich nicht unbemerkt einen eigenen dauerhaften Zugang eintragen.
 */
const NP_BESTAETIGT_SEK = 300;
function np_bestaetigt(): bool { return (int)($_SESSION['np_bestaetigt'] ?? 0) >= time() - NP_BESTAETIGT_SEK; }
function np_bestaetigt_setzen(): void { $_SESSION['np_bestaetigt'] = time(); }
function np_bestaetigung_noetig(): void {
    if (np_qr_ist_sitzung()) {   // Kurz-Anmeldung per QR-Code: an Zugängen und Konten darf nichts geändert werden
        http_response_code(403); header('Content-Type: application/json; charset=utf-8');
        echo json_encode(['ok' => false, 'error' => 'Bei einer Anmeldung per QR-Code nicht möglich – dafür bitte richtig anmelden.'], JSON_UNESCAPED_UNICODE); exit;
    }
    if (np_bestaetigt()) return;
    http_response_code(403);
    header('Content-Type: application/json; charset=utf-8');
    header('X-NP-Bestaetigen: 1');
    echo json_encode(['ok' => false, 'error' => 'Bitte zuerst bestätigen, dass du es bist.', 'bestaetigen' => true], JSON_UNESCAPED_UNICODE);
    exit;
}

/* ---------- Aus welchen Netzen darf geändert werden („Bearbeiten erlaubt aus“, wie in save.php) ---------- */
function np_ip_in_net(string $ip, string $cidr): bool {
    [$net, $bits] = array_pad(explode('/', $cidr), 2, '32');
    $ipL = ip2long($ip); $netL = ip2long($net);
    if ($ipL === false || $netL === false) return false;
    $bits = (int)$bits; $mask = $bits === 0 ? 0 : (~0 << (32 - $bits)) & 0xFFFFFFFF;
    return ($ipL & $mask) === ($netL & $mask);
}
function np_ip_erlaubt(): bool {
    $plan = json_decode((string)@file_get_contents(__DIR__ . '/netzplan.json'), true);
    $nets = (is_array($plan) && is_array($plan['nets'] ?? null)) ? $plan['nets'] : [];
    $ids = is_array($plan['meta']['editNets'] ?? null) ? $plan['meta']['editNets'] : null;
    $erlaubt = [];
    foreach ($nets as $n) {
        if (!is_array($n) || !is_string($n['subnet'] ?? null) || trim($n['subnet']) === '') continue;
        if ($ids === null) { $erlaubt[] = trim($n['subnet']); break; }
        if (in_array($n['id'] ?? '', $ids, true)) $erlaubt[] = trim($n['subnet']);
    }
    if (!$erlaubt) $erlaubt = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '127.0.0.0/8'];
    foreach ($erlaubt as $c) if (np_ip_in_net(np_ip(), $c)) return true;
    return false;
}

/* ---------- Logo als Tab-Symbol (auch vor der Anmeldung) ---------- */
function np_favicon(): string {
    $p = json_decode((string)@file_get_contents(__DIR__ . '/netzplan.json'), true);
    $L = is_array($p['meta']['logo'] ?? null) ? $p['meta']['logo'] : null;
    if ($L && ($L['tab'] ?? true) !== false && preg_match('~^bilder/([A-Za-z0-9][A-Za-z0-9._-]*)$~', (string)($L['src'] ?? ''), $m)) return 'bild.php?f=' . rawurlencode($m[1]);
    return '';
}

require_once __DIR__ . '/_mail.php';
require_once __DIR__ . '/_db.php';

/* ---------- „Erreichbar aus“ auch hinter einem Reverse-Proxy durchsetzen ----------
 * Die .htaccess lässt 127.0.0.1/::1 immer durch – sonst gingen Skripte auf dem Server nicht. Läuft davor ein
 * Reverse-Proxy auf demselben Rechner (z. B. der von DSM), käme dadurch jede weitergeleitete Anfrage durch, auch
 * aus dem Internet. Deshalb hier die echte Adresse aus X-Forwarded-For gegen die erlaubten Netze prüfen. */
function np_erreichbar_pruefen(): void {
    $direkt = $_SERVER['REMOTE_ADDR'] ?? '';
    if (PHP_SAPI === 'cli' || !in_array($direkt, ['127.0.0.1', '::1'], true) || empty($_SERVER['HTTP_X_FORWARDED_FOR'])) return;
    $ip = np_ip();
    if (in_array($ip, ['127.0.0.1', '::1'], true)) return;
    $e = np_lesen('einrichtung', []);
    $netze = (!empty($e['netze']) && is_array($e['netze'])) ? $e['netze'] : ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'];
    foreach ($netze as $n) if (is_string($n) && np_ip_in_net($ip, $n)) return;
    http_response_code(403);
    header('Content-Type: text/plain; charset=utf-8');
    header('Cache-Control: no-store');
    exit('Der Netzplan ist von hier aus nicht erreichbar.');
}
np_erreichbar_pruefen();
