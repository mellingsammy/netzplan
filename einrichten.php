<?php
/**
 * Netzplan – Einrichtungsassistent beim ersten Start (nach dem Installer).
 *
 * Aktiv nur, solange daten/einrichtung.php „aktiv“ ist – der Installer setzt das bei einer neuen Installation.
 * Eine bestehende Installation (Konten vorhanden, keine Einrichtungs-Datei) sieht den Assistenten nie.
 *
 * Schritte: pruefen → start (neu / Sicherung einspielen) → konto (anmelden.php) → plan → netz → scan
 *           → quellen, backup, mail (freiwillig, überspringbar) → fertig.
 * Ab „plan“ nur für angemeldete Admins. Alles, was hier eingestellt wird, lässt sich später unter Einstellungen ändern –
 * der Assistent setzt nur die Anfangswerte und benutzt dieselben Dateien wie der Rest des Netzplans.
 */
declare(strict_types=1);
require __DIR__ . '/_konto.php';
require __DIR__ . '/_paket.php';
require __DIR__ . '/_seite.php';
require_once __DIR__ . '/_mail.php';

header('X-Frame-Options: DENY');
header('Cache-Control: no-store');
np_sitzung();

const NP_SCHRITTE = ['pruefen' => 'Server prüfen', 'start' => 'Neu oder Umzug', 'konto' => 'Dein Konto', 'plan' => 'Name und Farbe',
    'netz' => 'Netz und Zugriff', 'scan' => 'Netzwerk-Scan', 'quellen' => 'Datenquellen', 'backup' => 'Sicherung', 'mail' => 'Benachrichtigungen', 'fertig' => 'Fertig'];
const NP_FREIWILLIG = ['quellen', 'backup', 'mail'];
const NP_FARBEN = ['#2f6fd6', '#0f8b8d', '#2e9d58', '#7a5af5', '#c2410c', '#db6204', '#b91c1c', '#475569'];

$ein = np_lesen('einrichtung', []);
if (empty($ein['aktiv'])) { header('Location: ./'); exit; }
$ich = np_aktuell();
$hatKonten = (bool)np_konten();
if ($hatKonten && !$ich) { header('Location: anmelden.php'); exit; }
if ($ich && empty($ich['admin'])) { header('Location: ./'); exit; }

$schritt = (string)($ein['schritt'] ?? 'pruefen');
if (!isset(NP_SCHRITTE[$schritt])) $schritt = 'pruefen';
if (!$hatKonten && !in_array($schritt, ['pruefen', 'start', 'konto'], true)) $schritt = 'pruefen';
if ($hatKonten && in_array($schritt, ['pruefen', 'start', 'konto'], true)) $schritt = 'plan';
$e = fn($x) => htmlspecialchars((string)$x, ENT_QUOTES, 'UTF-8');
$fehler = ''; $meldung = '';
$planDatei = __DIR__ . '/netzplan.json';
$plan = json_decode((string)@file_get_contents($planDatei), true);
$plan = is_array($plan) ? $plan : null;

function gehe(string $s): void {
    $k = array_keys(NP_SCHRITTE);
    np_aendern('einrichtung', function (&$d) use ($s, $k) { $d['schritt'] = $s; $d['weit'] = max((int)($d['weit'] ?? 0), (int)array_search($s, $k, true)); return true; }, []);
    header('Location: einrichten.php'); exit;
}
function hinweis_merken(string $t, bool $ok = true): void { $_SESSION['np_assi_' . ($ok ? 'ok' : 'fehler')] = $t; }

/* ---------- Server prüfen ---------- */
function np_pruefungen(): array {
    $l = [];
    $l[] = [version_compare(PHP_VERSION, '8.1', '>=') ? 'ok' : 'nein', 'PHP ' . PHP_VERSION, version_compare(PHP_VERSION, '8.1', '>=') ? '' : 'Mindestens PHP 8.1 nötig – in der Web Station bzw. beim Webserver ein neueres PHP-Profil wählen.'];
    foreach (['json' => 'JSON', 'session' => 'Sitzungen', 'mbstring' => 'mbstring (Umlaute)', 'openssl' => 'OpenSSL (Passkeys)'] as $x => $n)
        $l[] = [extension_loaded($x) ? 'ok' : 'nein', "PHP-Erweiterung $n", extension_loaded($x) ? '' : "Die Erweiterung „$x“ im PHP-Profil einschalten."];
    $l[] = [extension_loaded('zlib') ? 'ok' : 'warn', 'PHP-Erweiterung zlib', extension_loaded('zlib') ? '' : 'Nur nötig, um im nächsten Schritt eine Sicherung (.tar.gz) einzuspielen. Synology: Web Station → Skript-Spracheinstellungen → PHP-Profil bearbeiten → Erweiterungen → „zlib“ anhaken.'];
    $l[] = [extension_loaded('curl') ? 'ok' : 'warn', 'PHP-Erweiterung cURL', extension_loaded('curl') ? '' : 'Für Updates von GitHub und das Neustarten von Geräten nötig. Synology: Web Station → Skript-Spracheinstellungen → PHP → Profil bearbeiten → Erweiterungen → „curl“ anhaken.'];
    $schreib = is_writable(__DIR__) && is_writable(__DIR__ . '/daten');
    $l[] = [$schreib ? 'ok' : 'nein', 'Schreibrechte im Netzplan-Ordner', $schreib ? '' : 'Der Webserver muss im Ordner ' . __DIR__ . ' schreiben dürfen (z. B. Synology: Ordner-Rechte für „http“).'];
    [$s, $t] = np_schutz_pruefen();
    $l[] = [$s, 'Zugriffsschutz (.htaccess)', $t];
    return $l;
}
/** Kommt man von außen an eine gesperrte Datei? (eigene Adresse aufrufen, LIESMICH.md muss gesperrt sein) */
function np_schutz_pruefen(): array {
    $nginx = stripos((string)($_SERVER['SERVER_SOFTWARE'] ?? ''), 'nginx') !== false;
    $host = trim(explode(',', (string)($_SERVER['HTTP_X_FORWARDED_HOST'] ?? $_SERVER['HTTP_HOST'] ?? ''))[0]);
    if (!preg_match('/^[A-Za-z0-9.\-:\[\]]+$/', $host)) return ['warn', 'Konnte nicht geprüft werden.'];
    $url = (np_https() ? 'https://' : 'http://') . $host . np_pfad() . 'LIESMICH.md';
    $ctx = stream_context_create(['http' => ['method' => 'GET', 'timeout' => 4, 'ignore_errors' => true], 'ssl' => ['verify_peer' => false, 'verify_peer_name' => false]]);
    $a = @file_get_contents($url, false, $ctx);
    $code = preg_match('#^HTTP/\S+\s+(\d+)#', (string)($http_response_header[0] ?? ''), $m) ? (int)$m[1] : 0;
    if ($code === 403 || $code === 404) return ['ok', ''];
    if ($code === 200 && is_string($a) && str_contains($a, 'Netzplan')) return ['nein', ($nginx ? 'Der Webserver ist nginx – er beachtet die .htaccess nicht.' : 'Die .htaccess wirkt nicht (beim Apache „AllowOverride All“ für den Ordner einschalten).') . ' Plan-Datei und Bilder wären direkt abrufbar.'];
    return ['warn', 'Konnte nicht geprüft werden' . ($code ? " (Antwort $code)" : '') . ' – bitte nach der Einrichtung selbst testen: ' . np_pfad() . 'LIESMICH.md muss „verboten“ melden.'];
}

/* ---------- Hilfen ---------- */
/** Plan unter derselben Sperre wie save.php schreiben, mit neuer Stand-Kennung */
function plan_schreiben(array $p): void {
    $p['meta']['rev'] = bin2hex(random_bytes(8)); $p['meta']['updated'] = gmdate('Y-m-d\TH:i:s.000\Z');
    $fh = fopen(__DIR__ . '/.netzplan.lock', 'c'); if ($fh) flock($fh, LOCK_EX);
    np_datei_schreiben(__DIR__ . '/netzplan.json', json_encode($p, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    if ($fh) { flock($fh, LOCK_UN); fclose($fh); }
}
/** Plan lesen, ändern, schreiben (unter Sperre, damit nichts verloren geht) */
function plan_aendern(callable $f): bool {
    $fh = fopen(__DIR__ . '/.netzplan.lock', 'c'); if ($fh) flock($fh, LOCK_EX);
    $p = json_decode((string)@file_get_contents(__DIR__ . '/netzplan.json'), true);
    $ok = false;
    if (is_array($p)) {
        $f($p);
        $p['meta']['rev'] = bin2hex(random_bytes(8)); $p['meta']['updated'] = gmdate('Y-m-d\TH:i:s.000\Z');
        $ok = np_datei_schreiben(__DIR__ . '/netzplan.json', json_encode($p, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    }
    if ($fh) { flock($fh, LOCK_UN); fclose($fh); }
    return $ok;
}
function plan_log(array &$p, string $msg, string $wer): void { $p['log'][] = ['t' => gmdate('Y-m-d\TH:i:s.000\Z'), 'msg' => $msg, 'user' => $wer]; }
function ip_zu_long(string $ip): int { return (int)sprintf('%u', ip2long($ip)); }
function cidr_aus(string $ip, int $bits = 24): string { $m = $bits ? (~0 << (32 - $bits)) & 0xFFFFFFFF : 0; return long2ip(ip_zu_long($ip) & $m) . "/$bits"; }
/** Passwort einer Datenquelle – gleiche Datei und gleiches Format wie save.php (quellen-geheim.php) */
function geheim_setzen(string $id, string $pw): bool {
    $f = __DIR__ . '/quellen-geheim.php';
    $raw = (string)@file_get_contents($f); $p = strpos($raw, "\n");
    $sec = json_decode($p === false ? '' : substr($raw, $p + 1), true); $sec = is_array($sec) ? $sec : [];
    if ($pw === '') unset($sec[$id]); else $sec[$id] = $pw;
    $old = umask(0077);
    $ok = file_put_contents("$f.tmp", "<?php http_response_code(404); exit; ?>\n" . json_encode((object)$sec, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), LOCK_EX) !== false && rename("$f.tmp", $f);
    umask($old); @chmod($f, 0600);
    return $ok;
}
function host_ok(string $h, bool $url = false): bool {
    if ($url) return (bool)preg_match('#^https?://[A-Za-z0-9.\-\[\]:]+(:\d{1,5})?/?$#', $h);
    return (bool)preg_match('/^[A-Za-z0-9.\-]+(:\d{1,5})?$/', $h);
}
function scan_status(): ?array {
    $s = json_decode((string)@file_get_contents(__DIR__ . '/scan.json'), true);
    return is_array($s) ? $s : null;
}
/** Wo läuft der Netzplan? Für die Art des Geräts „Netzplan-Server“ im neuen Plan */
function server_art(): string {
    if (preg_match('#^/volume\d+/#', __DIR__) || is_file('/etc/synoinfo.conf')) return 'nas';
    $env = (string)@file_get_contents('/proc/1/environ');
    if (is_file('/run/systemd/container') || str_contains($env, 'container=') || is_file('/.dockerenv')) return 'container';
    $dmi = strtolower((string)@file_get_contents('/sys/class/dmi/id/sys_vendor') . (string)@file_get_contents('/sys/class/dmi/id/product_name'));
    if (preg_match('/qemu|kvm|vmware|virtualbox|innotek|microsoft corporation|xen|bochs|proxmox/', $dmi)) return 'vm';
    if (stripos((string)@file_get_contents('/proc/device-tree/model'), 'raspberry') !== false) return 'sbc';
    if (preg_match('/^flags\s*:.*\bhypervisor\b/m', (string)@file_get_contents('/proc/cpuinfo'))) return 'vm';
    return 'server';
}
function scan_laeuft(): bool { $s = scan_status(); return $s && time() - (int)($s['zeit'] ?? 0) < 1800; }

/* ---------- Aktionen ---------- */
$aktion = (string)($_POST['aktion'] ?? '');
if ($aktion !== '' && !np_csrf_ok($_POST['t'] ?? null)) { $fehler = 'Die Seite war zu lange offen. Bitte noch einmal versuchen.'; $aktion = ''; }
$wer = (string)($ich['name'] ?? '');
$bestaetigenZeigen = false;

/* Bestätigung mit Code (für Passwörter von Datenquellen und Mail – wie überall im Netzplan, 5 Minuten gültig) */
if ($ich && $aktion === 'bestaetigen') {
    if ($rest = np_gesperrt($ich['name'])) $fehler = 'Zu viele Fehlversuche. Bitte in ' . max(1, (int)ceil($rest / 60)) . ' Minuten noch einmal versuchen.';
    elseif (!($tz = np_totp_konto($ich, preg_replace('/\s/', '', (string)($_POST['code'] ?? ''))))) { np_fehlversuch($ich['name']); $fehler = 'Der Code stimmt nicht (oder wurde schon benutzt).'; $bestaetigenZeigen = true; }
    else {
        [$tid, $z] = $tz;
        np_konto_aendern($ich['id'], function (&$x) use ($tid, $z) { $l = np_totps($x); foreach ($l as &$t) if ($t['id'] === $tid) { $t['zaehler'] = $z; $t['zuletzt'] = time(); } np_totps_setzen($x, $l); });
        np_erfolg($ich['name']); np_bestaetigt_setzen();
        hinweis_merken('Bestätigt – du kannst jetzt speichern.'); header('Location: einrichten.php'); exit;
    }
}

if ($schritt === 'pruefen' && $aktion === 'weiter') gehe('start');

if ($schritt === 'start' && $aktion === 'neu') gehe('konto');
/** Sicherung (Inhalt der .tar.gz) einspielen – aus dem normalen Hochladen oder aus den Stücken (große Dateien) */
function sicherung_einspielen(string $roh): void {
    @ini_set('memory_limit', '1024M'); @set_time_limit(300);
    if (str_starts_with($roh, "\x1f\x8b") && !function_exists('gzdecode')) throw new Exception('Zum Einspielen einer .tar.gz-Sicherung fehlt auf diesem Server die PHP-Erweiterung „zlib“. Synology: Web Station → Skript-Spracheinstellungen → PHP-Profil bearbeiten → Erweiterungen → zlib anhaken.');
    $alle = np_tar_lesen($roh); unset($roh);
    if (!isset($alle['netzplan.json']) || !is_array(json_decode($alle['netzplan.json'], true))) throw new Exception('In der Sicherung fehlt der Plan (netzplan.json).');
    $n = 0;
    foreach ($alle as $rel => $inhalt) {
        $teil = np_sicherung_teil($rel);
        if ($teil === 'programm' || str_starts_with($rel, 'daten/sitzungen') || $rel === 'daten/einrichtung.php' || $rel === 'daten/installiert.php' || preg_match('#(^|/)\.htaccess$#', $rel)) continue;   // Programm kommt vom Installer
        if (!np_datei_schreiben(__DIR__ . '/' . $rel, $inhalt)) throw new Exception("„$rel“ ließ sich nicht schreiben – Schreibrechte prüfen.");
        $n++;
    }
    np_ordner_schuetzen();
    np_aendern('einrichtung', function (&$d) { $d['aktiv'] = true; $d['umzug'] = true; $d['schritt'] = 'netz'; $d['weit'] = 4; return true; }, []);
    $_SESSION['np_hinweis'] = "Sicherung eingespielt ($n Dateien). Melde dich jetzt mit deinem bisherigen Konto an.";
}
if ($schritt === 'start' && $aktion === 'sicherung') {
    try {
        $f = $_FILES['datei'] ?? null;
        if (!$f || ($f['error'] ?? 1) !== UPLOAD_ERR_OK) throw new Exception(in_array($f['error'] ?? 0, [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true) ? 'Die Datei ist größer, als der Webserver auf einmal annimmt (' . ini_get('upload_max_filesize') . ').' : 'Bitte eine Sicherung auswählen.');
        sicherung_einspielen((string)file_get_contents($f['tmp_name']));
        header('Location: anmelden.php'); exit;
    } catch (Throwable $ex) { $fehler = $ex->getMessage(); }
}
/* Große Sicherung in Stücken (je 1 MB): jede Größe, egal was der Webserver auf einmal annimmt.
   Nur im Schritt „Neu oder Umzug“ (noch kein Konto), mit dem Sicherheits-Token der Seite. */
if (isset($_GET['stueck']) && ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
    header('Content-Type: application/json; charset=utf-8'); header('Cache-Control: no-store');
    $antwort = function (int $c, array $d) { http_response_code($c); echo json_encode($d, JSON_UNESCAPED_UNICODE); exit; };
    if ($schritt !== 'start' || $hatKonten) $antwort(403, ['ok' => false, 'fehler' => 'Eine Sicherung lässt sich nur am Anfang der Einrichtung einspielen.']);
    if (!np_csrf_ok($_GET['t'] ?? null)) $antwort(403, ['ok' => false, 'fehler' => 'Die Seite war zu lange offen. Bitte neu laden und noch einmal versuchen.']);
    $nr = (int)($_GET['nr'] ?? -1); $anzahl = (int)($_GET['anzahl'] ?? 0); $groesse = (int)($_GET['groesse'] ?? 0);
    if ($nr < 0 || $anzahl < 1 || $nr >= $anzahl || $groesse < 1 || $groesse > 1024 * 1024 * 1024) $antwort(400, ['ok' => false, 'fehler' => 'Ungültige Angaben.']);
    $teil = np_daten_dir() . '/umzug-' . hash('sha256', session_id()) . '.part';
    $stueck = (string)file_get_contents('php://input', false, null, 0, 2 * 1024 * 1024 + 1);
    if ($stueck === '' || strlen($stueck) > 2 * 1024 * 1024) $antwort(400, ['ok' => false, 'fehler' => 'Ungültiges Stück.']);
    if ($nr === 0) @unlink($teil);
    $bisher = is_file($teil) ? (int)filesize($teil) : 0;
    if (($nr === 0) !== ($bisher === 0) || $bisher + strlen($stueck) > $groesse) $antwort(409, ['ok' => false, 'fehler' => 'Die Stücke kamen durcheinander – bitte noch einmal einspielen.']);
    if (file_put_contents($teil, $stueck, FILE_APPEND | LOCK_EX) === false) $antwort(500, ['ok' => false, 'fehler' => 'Konnte nicht zwischenspeichern – Schreibrechte im Ordner „daten“ prüfen.']);
    @chmod($teil, 0600);
    if ($nr < $anzahl - 1) $antwort(200, ['ok' => true]);
    try {
        clearstatcache(true, $teil);   // Größe nach dem Anhängen frisch lesen, nicht aus dem Zwischenspeicher von PHP
        if ((int)filesize($teil) !== $groesse) throw new Exception('Die Datei kam nicht vollständig an – bitte noch einmal einspielen.');
        $roh = (string)file_get_contents($teil); @unlink($teil);
        sicherung_einspielen($roh);
        $antwort(200, ['ok' => true, 'weiter' => 'anmelden.php']);
    } catch (Throwable $ex) { @unlink($teil); $antwort(400, ['ok' => false, 'fehler' => $ex->getMessage()]); }
}

/* Farbe sofort merken (wird beim Anklicken gespeichert, nicht erst bei „Weiter“) */
if ($schritt === 'plan' && $aktion === 'farbe') {
    $farbe = strtolower((string)($_POST['farbe'] ?? ''));
    if (preg_match('/^#[0-9a-f]{6}$/', $farbe)) {
        np_aendern('einrichtung', function (&$d) use ($farbe) { $d['farbe'] = $farbe; return true; }, []);
        if ($plan) plan_aendern(function (&$p) use ($farbe) { $p['meta']['accent'] = $farbe; });
    }
    http_response_code(204); exit;
}
if ($schritt === 'plan' && $aktion === 'speichern') {
    $titel = trim(preg_replace('/\s+/', ' ', (string)($_POST['titel'] ?? '')));
    $farbe = strtolower((string)($_POST['farbe'] ?? ''));
    if ($titel === '' || mb_strlen($titel) > 60) $fehler = 'Bitte einen Namen mit höchstens 60 Zeichen eingeben.';
    elseif (!preg_match('/^#[0-9a-f]{6}$/', $farbe)) $fehler = 'Bitte eine Farbe wählen.';
    else {
        np_aendern('einrichtung', function (&$d) use ($titel, $farbe) { $d['titel'] = $titel; $d['farbe'] = $farbe; return true; }, []);
        if ($plan) plan_aendern(function (&$p) use ($titel, $farbe) { $p['meta']['title'] = $titel; $p['meta']['accent'] = $farbe; });
        gehe('netz');
    }
}

if ($schritt === 'netz' && $aktion === 'speichern') {
    $umzug = !empty($ein['umzug']) && $plan;
    $netze = array_values(array_filter(array_map('trim', preg_split('/[\s,;]+/', (string)($_POST['zugriff'] ?? '')))));
    $subnet = trim((string)($_POST['subnet'] ?? '')); $gw = trim((string)($_POST['gw'] ?? ''));
    if (!$umzug) {
        if (!np_cidr_ok($subnet) || !str_contains($subnet, '/')) $fehler = 'Bitte das Netz in der Form 192.168.1.0/24 eingeben.';
        elseif ($gw !== '' && (!filter_var($gw, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) || !np_ip_in_net($gw, $subnet))) $fehler = 'Die Router-Adresse muss im Netz liegen.';
        if (!$fehler && !empty($_POST['eigenes']) && !in_array($subnet, $netze, true)) array_unshift($netze, $subnet);
    } elseif (!empty($_POST['eigenes'])) {
        foreach ($plan['nets'] ?? [] as $n) if (!empty($n['subnet']) && np_cidr_ok($n['subnet'])) { array_unshift($netze, $n['subnet']); break; }
    }
    $schlecht = array_filter($netze, fn($n) => !np_cidr_ok($n));
    if (!$fehler && $schlecht) $fehler = '„' . reset($schlecht) . '“ ist kein gültiges Netz (Form: 10.8.0.0/24).';
    if (!$fehler && !$netze) $fehler = 'Mindestens ein Netz muss den Netzplan erreichen dürfen.';
    if (!$fehler) {   // nicht selbst aussperren
        $ip = np_ip(); $drin = in_array($ip, ['127.0.0.1', '::1'], true);
        foreach ($netze as $n) if (np_ip_in_net($ip, $n)) $drin = true;
        if (!$drin) $fehler = "Damit würdest du dich selbst aussperren: Deine Adresse $ip liegt in keinem der Netze.";
    }
    if (!$fehler) {
        if (!$umzug) {
            $typ = in_array($_POST['typ'] ?? '', ['router', 'firewall', 'modem'], true) ? $_POST['typ'] : 'router';
            $rname = trim((string)($_POST['rname'] ?? '')) ?: 'Router';
            $nname = trim((string)($_POST['nname'] ?? '')) ?: 'Heimnetz';
            $dhcp = preg_match('/^\d{1,3}-\d{1,3}$/', trim((string)($_POST['dhcp'] ?? ''))) ? trim($_POST['dhcp']) : '';
            $p = $plan ?: ['version' => 1, 'meta' => [], 'devices' => [], 'links' => [], 'log' => [], 'sites' => [], 'floors' => [], 'customTypes' => [], 'nets' => []];
            $p['meta']['title'] = $ein['titel'] ?? ($p['meta']['title'] ?? 'Netzplan');
            if (!empty($ein['farbe'])) $p['meta']['accent'] = $ein['farbe'];
            $p['meta']['subnet'] = $subnet;
            $p['nets'] = [['id' => 'net1', 'name' => mb_substr($nname, 0, 40), 'vlan' => '', 'subnet' => $subnet, 'gw' => $gw, 'dhcp' => $dhcp, 'color' => '#2f6fd6', 'site' => 'home', 'scan' => true, 'notes' => '']];
            $p['devices'] = [['id' => 'inet', 'name' => 'Internet', 'type' => 'internet', 'ip' => '', 'notes' => 'Anschluss / Anbieter hier eintragen', 'pos' => ['x' => 400, 'y' => 40]]];
            $p['links'] = [];
            if ($gw !== '') {
                $p['devices'][] = ['id' => 'router', 'name' => mb_substr($rname, 0, 60), 'type' => $typ, 'ip' => $gw, 'url' => 'http://' . $gw, 'pos' => ['x' => 400, 'y' => 170]];
                $p['links'][] = ['id' => 'l1', 'from' => 'inet', 'to' => 'router', 'kind' => 'lan', 'checked' => true];
            }
            $srv = (string)($_SERVER['SERVER_ADDR'] ?? '');
            if (filter_var($srv, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) && np_ip_in_net($srv, $subnet) && $srv !== $gw) {
                $p['devices'][] = ['id' => 'server', 'name' => 'Netzplan-Server', 'type' => server_art(), 'ip' => $srv, 'notes' => 'Hier läuft der Netzplan', 'pos' => ['x' => 400, 'y' => 300]];
                if ($gw !== '') $p['links'][] = ['id' => 'l2', 'from' => 'router', 'to' => 'server', 'kind' => 'lan', 'checked' => false];
            }
            plan_log($p, 'Netzplan eingerichtet (Assistent)', $wer);
            plan_schreiben($p);
        }
        np_aendern('einrichtung', function (&$d) use ($netze) { $d['netze'] = array_values(array_unique($netze)); return true; }, []);
        np_htaccess_schreiben($netze);
        np_ordner_schuetzen();
        np_protokoll($wer, 'Einrichtung: Netz und Zugriff (' . implode(', ', $netze) . ')', true);
        gehe('scan');
    }
}
if ($schritt === 'scan' && $aktion === 'weiter') gehe('quellen');

/* ---------- Datenquellen ---------- */
$qTypen = ['fritzbox' => 'FRITZ!Box', 'unifi' => 'UniFi-Server', 'snmp' => 'SNMP-Gerät'];
if ($schritt === 'quellen' && $aktion === 'quelle_neu') {
    $typ = isset($qTypen[$_POST['typ'] ?? '']) ? $_POST['typ'] : 'fritzbox';
    $name = mb_substr(trim((string)($_POST['qname'] ?? '')), 0, 60) ?: $qTypen[$typ];
    $host = trim((string)($_POST['host'] ?? '')); $user = mb_substr(trim((string)($_POST['user'] ?? '')), 0, 80);
    $pw = (string)($_POST['pw'] ?? ''); $site = trim((string)($_POST['site'] ?? '')) ?: 'default';
    if ($host === '') $fehler = 'Bitte die Adresse eintragen.';
    elseif (!host_ok($host, $typ === 'unifi')) $fehler = $typ === 'unifi' ? 'Die Adresse bitte mit https:// und ggf. Port eingeben, z. B. https://192.168.1.2:8443' : 'Die Adresse bitte als IP oder Name eingeben, z. B. 192.168.178.1';
    elseif ($typ === 'unifi' && ($user === '' || $pw === '')) $fehler = 'Für UniFi bitte Benutzer und Passwort eingeben.';
    elseif ($typ === 'snmp' && $pw === '') $fehler = 'Bitte die Community eingeben.';
    elseif (strlen($pw) > 500) $fehler = 'Das Passwort ist zu lang.';
    elseif ($typ === 'unifi' && !preg_match('/^[A-Za-z0-9_-]{1,40}$/', $site)) $fehler = 'Ungültiger Site-Name.';
    elseif ($pw !== '' && !np_bestaetigt()) { $fehler = 'Zur Sicherheit vor dem Speichern eines Passworts: Bitte kurz bestätigen, dass du es bist.'; $bestaetigenZeigen = true; }
    if (!$fehler) {
        $id = 'q' . bin2hex(random_bytes(5));
        if ($pw !== '' && !geheim_setzen($id, $pw)) $fehler = 'Das Passwort ließ sich nicht speichern (Schreibrechte).';
        else {
            $q = ['id' => $id, 'type' => $typ, 'name' => $name, 'host' => $host];
            if ($typ !== 'snmp') $q['user'] = $user;
            if ($typ === 'unifi') $q['site'] = $site;
            if ($typ === 'snmp') $q['version'] = '2c';
            plan_aendern(function (&$p) use ($q, $wer, $qTypen) { $p['meta']['sources'][] = $q; plan_log($p, "Datenquelle angelegt: {$q['name']} ({$qTypen[$q['type']]}, {$q['host']})", $wer); });
            np_scan_anfordern();
            hinweis_merken("„{$name}“ hinzugefügt. Sie wird gleich abgefragt – das Ergebnis erscheint in der Liste.");
            header('Location: einrichten.php'); exit;
        }
    }
}
if ($schritt === 'quellen' && $aktion === 'quelle_weg') {
    $id = (string)($_POST['id'] ?? '');
    if (preg_match('/^[A-Za-z0-9_-]{1,40}$/', $id)) {
        plan_aendern(function (&$p) use ($id, $wer) {
            foreach ($p['meta']['sources'] ?? [] as $i => $q) if (($q['id'] ?? '') === $id) { array_splice($p['meta']['sources'], $i, 1); plan_log($p, 'Datenquelle entfernt: ' . ($q['name'] ?? $id), $wer); break; }
        });
        geheim_setzen($id, ''); geheim_setzen($id . '-priv', '');
        hinweis_merken('Datenquelle entfernt.'); header('Location: einrichten.php'); exit;
    }
}
if ($schritt === 'quellen' && $aktion === 'weiter') gehe('backup');

/* ---------- Sicherung ---------- */
$bk = array_merge(['ziel' => '', 'taeglich' => false, 'stunde' => 3, 'behalten' => 14, 'geheim' => true], (array)($plan['meta']['backup'] ?? []));
if ($schritt === 'backup' && in_array($aktion, ['bk_speichern', 'bk_test'], true)) {
    $ziel = rtrim(trim((string)($_POST['ziel'] ?? '')), '/');
    $neu = ['ziel' => $ziel, 'taeglich' => !empty($_POST['taeglich']), 'stunde' => max(0, min(23, (int)($_POST['stunde'] ?? 3))),
        'behalten' => max(1, min(365, (int)($_POST['behalten'] ?? 14))), 'geheim' => !empty($_POST['geheim'])];
    if ($ziel !== '' && (!str_starts_with($ziel, '/') || str_contains($ziel, '..'))) $fehler = 'Bitte einen Ordner auf dem Server angeben, z. B. ' . (preg_match('#^/volume\d+/#', __DIR__) ? '/volume1/Backup/Netzplan' : '/var/backups/netzplan') . ' (kein Windows-Pfad wie N:\\).';
    elseif ($ziel !== '' && (str_starts_with($ziel . '/', __DIR__ . '/') || str_starts_with($ziel . '/', dirname(__DIR__) . '/'))) $fehler = 'Der Zielordner darf nicht im Web-Ordner liegen – sonst wären die Sicherungen über den Browser abrufbar.';
    elseif ($neu['taeglich'] && $ziel === '') $fehler = 'Für die tägliche Sicherung bitte einen Zielordner angeben.';
    elseif ($aktion === 'bk_test' && $ziel === '') $fehler = 'Bitte zuerst einen Zielordner angeben.';
    $bk = $neu;
    if (!$fehler) {
        plan_aendern(function (&$p) use ($neu, $wer) { $p['meta']['backup'] = $neu; plan_log($p, 'Sicherung eingestellt: ' . ($neu['ziel'] ?: 'kein Ziel') . ($neu['taeglich'] ? ', täglich ' . $neu['stunde'] . ' Uhr' : ''), $wer); });
        if ($aktion === 'bk_test') {
            @file_put_contents(__DIR__ . '/backup-anfrage.json', json_encode(['art' => 'test', 'zeit' => time()]));
            $_SESSION['np_bk_test'] = time();
            header('Location: einrichten.php'); exit;
        }
        gehe('mail');
    }
}
if ($schritt === 'backup' && $aktion === 'weiter') gehe('mail');
if (isset($_GET['bkstatus'])) {
    header('Content-Type: application/json; charset=utf-8');
    $s = json_decode((string)@file_get_contents(__DIR__ . '/backup-status.json'), true);
    $t = is_array($s['test'] ?? null) ? $s['test'] : null; $seit = (int)($_SESSION['np_bk_test'] ?? 0);
    echo json_encode(($t && (int)($t['zeit'] ?? 0) >= $seit - 5) ? ['fertig' => true, 'ok' => !empty($t['ok']), 'fehler' => (string)($t['fehler'] ?? ''), 'hinweis' => (string)($t['hinweis'] ?? '')] : ['fertig' => false], JSON_UNESCAPED_UNICODE);
    exit;
}

/* ---------- Benachrichtigungen ---------- */
$mc = np_mail_config();
if ($schritt === 'mail' && in_array($aktion, ['mail_speichern', 'mail_google', 'mail_test'], true)) {
    $neu = $mc;
    $adr = trim((string)($_POST['admin_email'] ?? ''));
    if ($adr !== '' && !filter_var($adr, FILTER_VALIDATE_EMAIL)) $fehler = 'Die Empfänger-Adresse sieht nicht wie eine E-Mail-Adresse aus.';
    $neu['admin_email'] = $adr;
    $neu['bei_neues_geraet'] = !empty($_POST['bei_neues_geraet']); $neu['bei_sperre'] = !empty($_POST['bei_sperre']);
    $methode = ($_POST['methode'] ?? $mc['methode']) === 'passwort' ? 'passwort' : 'oauth2';
    $geheimNeu = false;
    if ($methode === 'oauth2') {
        $cid = trim((string)($_POST['oauth_client_id'] ?? $mc['oauth_client_id']));
        if ($cid !== $mc['oauth_client_id']) { $neu['oauth_client_id'] = mb_substr($cid, 0, 200); $neu['oauth_refresh_token'] = ''; $neu['oauth_email'] = ''; }
        $sec = trim((string)($_POST['oauth_client_secret'] ?? ''));
        if ($sec !== '') { $neu['oauth_client_secret'] = mb_substr($sec, 0, 200); $geheimNeu = true; }
        $neu['methode'] = $neu['oauth_refresh_token'] !== '' || $aktion === 'mail_google' ? 'oauth2' : $mc['methode'];
        if ($neu['oauth_refresh_token'] !== '') $neu['methode'] = 'oauth2';
    } else {
        foreach (['host' => 'smtp_host', 'benutzer' => 'smtp_benutzer'] as $k => $f) if (isset($_POST[$f])) $neu[$k] = mb_substr(trim((string)$_POST[$f]), 0, 200);
        $port = (int)($_POST['smtp_port'] ?? 587); if ($port < 1 || $port > 65535) $fehler = 'Ungültiger Port.'; else $neu['port'] = $port;
        $neu['sicherheit'] = $port === 465 ? 'ssl' : 'starttls';
        $pw = str_replace(' ', '', (string)($_POST['smtp_passwort'] ?? ''));
        if ($pw !== '') { $neu['passwort'] = $pw; $geheimNeu = true; }
        $neu['methode'] = 'passwort';
        $abs = trim((string)($_POST['smtp_absender'] ?? ''));
        if ($abs !== '' && !filter_var($abs, FILTER_VALIDATE_EMAIL)) $fehler = 'Die Absender-Adresse sieht nicht wie eine E-Mail-Adresse aus.'; else $neu['absender'] = $abs;
    }
    $versandOk = $neu['methode'] === 'oauth2' ? $neu['oauth_refresh_token'] !== '' : ($neu['host'] !== '' && $neu['benutzer'] !== '' && $neu['passwort'] !== '');
    $neu['aktiv'] = $versandOk && $neu['admin_email'] !== '';
    if (!$fehler && $geheimNeu && !np_bestaetigt()) { $fehler = 'Zur Sicherheit vor dem Speichern: Bitte kurz bestätigen, dass du es bist.'; $bestaetigenZeigen = true; }
    if (!$fehler && $aktion === 'mail_google' && ($neu['oauth_client_id'] === '' || $neu['oauth_client_secret'] === '')) $fehler = 'Bitte Client-ID und Client-Secret eintragen.';
    if (!$fehler && $aktion === 'mail_google' && !np_bestaetigt()) { $fehler = 'Zur Sicherheit vor dem Verbinden: Bitte kurz bestätigen, dass du es bist.'; $bestaetigenZeigen = true; }
    if (!$fehler) {
        np_schreiben('mail', array_intersect_key($neu, np_mail_standard()));
        $mc = np_mail_config();
        np_protokoll($wer, 'Einrichtung: Benachrichtigungen gespeichert', true);
        if ($aktion === 'mail_google') { header('Location: oauth.php?start&t=' . rawurlencode(np_csrf())); exit; }
        if ($aktion === 'mail_test') {
            $an = array_values(array_unique(array_filter([(string)$mc['admin_email'], (string)($ich['email'] ?? '')])));
            if (!$an) $fehler = 'Bitte zuerst eine Empfänger-Adresse eintragen.';
            elseif (!$versandOk) $fehler = 'Der Versand ist noch nicht eingerichtet.';
            else {
                [$betreff, $html] = np_mail_bauen('test', ['konto' => $wer, 'geraet' => np_geraet_name(), 'ip' => np_ip(), 'zeitpunkt' => np_mail_zeit()]);
                [$ok, $f] = np_mail_senden($an, $betreff, $html, $mc);
                if ($ok) { hinweis_merken('Test-Mail an ' . implode(', ', $an) . ' verschickt – schau mal ins Postfach.'); header('Location: einrichten.php'); exit; }
                $fehler = 'Test-Mail ging nicht raus: ' . $f;
            }
        } else gehe('fertig');
    }
    $mc = array_merge($mc, array_diff_key($neu, ['passwort' => 1, 'oauth_client_secret' => 1, 'oauth_refresh_token' => 1]));
}
if ($schritt === 'mail' && $aktion === 'weiter') gehe('fertig');

if ($schritt === 'fertig' && $aktion === 'abschliessen') {
    np_aendern('einrichtung', function (&$d) { $d['aktiv'] = false; $d['fertig'] = time(); unset($d['schritt']); return true; }, []);
    np_protokoll($wer, 'Einrichtung abgeschlossen', true);
    header('Location: ./'); exit;
}
if ($aktion === 'zurueck' || $aktion === 'springen') {
    $k = array_keys(NP_SCHRITTE); $i = (int)array_search($schritt, $k, true);
    if ($aktion === 'springen') { $j = array_search((string)($_POST['ziel'] ?? ''), $k, true); $ziel = $j !== false && $j <= (int)($ein['weit'] ?? $i) ? $k[$j] : $schritt; }
    else $ziel = $k[max(0, $i - 1)];
    if ($hatKonten && in_array($ziel, ['pruefen', 'start', 'konto'], true)) $ziel = 'plan';
    if (!empty($ein['umzug']) && $ziel === 'plan' && $aktion === 'zurueck') $ziel = 'netz';
    gehe($ziel);
}

/* Scan-Status für die Anzeige (JS fragt alle paar Sekunden) */
if (isset($_GET['scanstatus'])) {
    header('Content-Type: application/json; charset=utf-8');
    $s = scan_status(); $ok = $s && time() - (int)($s['zeit'] ?? 0) < 1800;
    echo json_encode(['ok' => $ok, 'vor' => $ok ? time() - (int)$s['zeit'] : null, 'online' => $ok ? count($s['online'] ?? []) : 0]);
    exit;
}

if ($schritt === 'konto') { header('Location: anmelden.php'); exit; }

/* ---------- Anzeige ---------- */
$t = np_csrf();
$liste = array_keys(NP_SCHRITTE); $nr = (int)array_search($schritt, $liste, true);
$weit = max($nr, (int)($ein['weit'] ?? 0));
$synology = (bool)preg_match('#^/volume\d+/#', __DIR__);
$skript = __DIR__ . '/tools/netzplan_scan.sh';
$meldung = (string)($_SESSION['np_assi_ok'] ?? ''); unset($_SESSION['np_assi_ok']);
if ($f2 = (string)($_SESSION['np_assi_fehler'] ?? '')) { $fehler = $fehler ?: $f2; unset($_SESSION['np_assi_fehler']); }
$plan = json_decode((string)@file_get_contents($planDatei), true); $plan = is_array($plan) ? $plan : null;
$https = np_https();
$pkGeht = $ich && $https && !empty($ich['passkeys']);
$hatCode = $ich && np_totps($ich);
np_seite_anfang('Einrichtung', 'assi');
?>
<nav class="schrittliste" aria-label="Schritte der Einrichtung">
  <div class="kopf"><?php $lg = np_logo_url(); echo $lg ? '<img src="' . $e($lg) . '" alt="">' : '<span class="strich"></span>'; ?><b id="kopfTitel"><?= $e(np_titel()) ?></b></div>
  <form method="post"><input type="hidden" name="t" value="<?= $e($t) ?>"><input type="hidden" name="aktion" value="springen">
  <ol>
  <?php foreach ($liste as $i => $s):
      $zustand = $i < $nr ? 'fertig' : ($i === $nr ? 'jetzt' : 'offen');
      $springbar = $i !== $nr && $i <= $weit && !($hatKonten && $i < 3) && !(!$hatKonten && $i > 2) && $s !== 'konto';
      $inhalt = '<span class="nr">' . ($i < $nr ? '✓' : $i + 1) . '</span><span class="nm">' . $e(NP_SCHRITTE[$s]) . (in_array($s, NP_FREIWILLIG, true) ? '<small>freiwillig</small>' : '') . '</span>'; ?>
    <li class="<?= $zustand ?>"><?= $springbar ? '<button name="ziel" value="' . $e($s) . '">' . $inhalt . '</button>' : '<span class="ohne">' . $inhalt . '</span>' ?></li>
  <?php endforeach; ?>
  </ol></form>
</nav>
<main class="seite">
  <div class="kopf nurklein"><?php echo $lg ? '<img src="' . $e($lg) . '" alt="">' : '<span class="strich"></span>'; ?><b><?= $e(np_titel()) ?></b></div>
  <div class="schritte nurklein"><?php foreach ($liste as $i => $s) echo '<span class="' . ($i <= $nr ? 'ja' : '') . '"></span>'; ?></div>
  <div class="schrittname">Schritt <?= $nr + 1 ?> von <?= count($liste) ?><?= in_array($schritt, NP_FREIWILLIG, true) ? ' · freiwillig' : '' ?></div>
  <?php if ($meldung): ?><div class="hinweis"><?= $e($meldung) ?></div><?php endif; ?>
  <?php if ($fehler): ?><div class="fehler"><?= $e($fehler) ?></div><?php endif; ?>
  <?php if ($bestaetigenZeigen && $ich): ?>
  <div class="karte bestaetigen">
    <b>Bitte bestätige, dass du es bist</b>
    <p class="sub">Danach kannst du 5 Minuten lang Passwörter speichern, ohne erneut gefragt zu werden. Deine Eingaben oben musst du danach noch einmal abschicken.</p>
    <?php if ($pkGeht): ?><button type="button" class="primary" id="pkBest">🔑 Mit Passkey bestätigen</button><?php endif; ?>
    <?php if ($hatCode): ?>
    <form method="post" class="codezeile"><input type="hidden" name="t" value="<?= $e($t) ?>">
      <input type="text" name="code" inputmode="numeric" autocomplete="one-time-code" placeholder="Code aus der Code-App" maxlength="7" required>
      <button name="aktion" value="bestaetigen">Bestätigen</button>
    </form>
    <?php elseif (!$pkGeht): ?><p class="sub">Mit Passkey geht das nur über die HTTPS-Adresse. Öffne den Assistenten darüber oder richte diesen Punkt später unter ⚙ Einstellungen ein.</p><?php endif; ?>
  </div>
  <?php endif; ?>

<?php if ($schritt === 'pruefen'): $pr = np_pruefungen();
    $stop = (bool)array_filter($pr, fn($x) => $x[0] === 'nein' && !str_starts_with($x[1], 'Zugriffsschutz'));
    $nurSchutz = !$stop && in_array('nein', array_column($pr, 0), true);
    $okAnz = count(array_filter($pr, fn($x) => $x[0] === 'ok')); ?>
  <h1>Willkommen beim Netzplan <?= $e(np_version()['version']) ?></h1>
  <p class="sub">In ein paar Minuten ist dein Netzplan eingerichtet. Alles lässt sich später unter ⚙ Einstellungen ändern. Zuerst ein kurzer Blick auf den Server:</p>
  <div class="karte">
    <div class="kartekopf"><b>Server-Prüfung</b><span class="tag <?= $stop ? 'nein' : ($okAnz === count($pr) ? 'ok' : 'warn') ?>"><?= $okAnz ?> von <?= count($pr) ?> in Ordnung</span></div>
    <ul class="pruef"><?php foreach ($pr as [$z, $n, $h]): ?><li class="<?= $z ?>"><span class="z"><?= $z === 'ok' ? '✓' : ($z === 'warn' ? '!' : '✗') ?></span><div><?= $e($n) ?><?= $h ? '<small>' . $e($h) . '</small>' : '' ?></div></li><?php endforeach; ?></ul>
  </div>
  <?php if ($nurSchutz && stripos((string)($_SERVER['SERVER_SOFTWARE'] ?? ''), 'nginx') !== false): ?>
  <details class="tipp" open><summary>Abschnitt für die nginx-Konfiguration</summary>
  <pre class="befehl">location ~ ^<?= $e(np_pfad()) ?>(daten|bilder|backups|tools|lib)/ { deny all; }
location ~ ^<?= $e(np_pfad()) ?>(.*\.(json|tsv|md|py|sh|idx|lock|gz|tmp)|oberflaeche\.html|_[A-Za-z0-9-]+\.(php|html)|quellen-geheim\.php|quellen-rohdaten\.php)$ { deny all; }</pre>
  Zusätzlich den Zugriff auf das eigene Netz beschränken (allow 192.168.1.0/24; deny all;).</details>
  <?php endif; ?>
  <form method="post"><input type="hidden" name="t" value="<?= $e($t) ?>">
    <div class="knoepfe"><button type="button" onclick="location.reload()">Erneut prüfen</button><button class="primary" name="aktion" value="weiter"<?= $stop ? ' disabled' : '' ?>><?= $nurSchutz ? 'Trotzdem weiter' : 'Weiter' ?></button></div>
  </form>

<?php elseif ($schritt === 'start'): ?>
  <h1>Neu anfangen oder umziehen?</h1>
  <p class="sub">Beides geht jetzt – später nicht mehr so einfach.</p>
  <div class="zwei">
    <form method="post" class="karte wahlkarte"><input type="hidden" name="t" value="<?= $e($t) ?>">
      <div class="ico">✦</div><b>Neu anfangen</b>
      <p class="sub">Leerer Plan. Du legst gleich dein Konto an und trägst dein Netz ein.</p>
      <button class="primary" name="aktion" value="neu">Neu anfangen</button>
    </form>
    <form method="post" enctype="multipart/form-data" class="karte wahlkarte" id="umzugForm"><input type="hidden" name="t" value="<?= $e($t) ?>"><input type="hidden" name="aktion" value="sicherung">
      <div class="ico">⇪</div><b>Sicherung einspielen</b>
      <p class="sub">Umzug eines bestehenden Netzplans: Plan, Bilder, Konten und Zugangsdaten kommen mit.</p>
      <label class="ablage" id="ablage">
        <input type="file" name="datei" id="datei" accept=".gz,.tgz,.tar,application/gzip,application/x-tar">
        <span class="ab1" id="ablageText">Sicherung hierher ziehen<br><u>oder auswählen</u></span>
        <span class="ab2">netzplan-backup-….tar.gz</span>
      </label>
      <button class="primary" id="umzugKnopf" disabled>Einspielen</button>
    </form>
  </div>
  <form method="post"><input type="hidden" name="t" value="<?= $e($t) ?>"><div class="knoepfe links"><button name="aktion" value="zurueck">Zurück</button></div></form>
  <script>
  (function(){ var d=document.getElementById('datei'), a=document.getElementById('ablage'), tx=document.getElementById('ablageText'), k=document.getElementById('umzugKnopf');
    function zeig(){ var f=d.files&&d.files[0]; if(f){ tx.innerHTML=''; var b=document.createElement('b'); b.textContent=f.name; tx.appendChild(b); tx.appendChild(document.createElement('br')); var s=document.createElement('u'); s.textContent='andere Datei wählen'; tx.appendChild(s); a.classList.add('voll'); k.disabled=false; } }
    d.addEventListener('change',zeig);
    ['dragenter','dragover'].forEach(function(n){ a.addEventListener(n,function(ev){ev.preventDefault(); a.classList.add('ueber');}); });
    ['dragleave','drop'].forEach(function(n){ a.addEventListener(n,function(ev){ev.preventDefault(); a.classList.remove('ueber');}); });
    a.addEventListener('drop',function(ev){ if(ev.dataTransfer.files.length){ d.files=ev.dataTransfer.files; zeig(); } });
    var fo=document.getElementById('umzugForm');
    // in Stücken zu 1 MB hochladen – so spielt keine Größengrenze des Webservers eine Rolle
    fo.addEventListener('submit',function(ev){ var f=d.files&&d.files[0]; if(!f||!window.fetch||!f.slice) { k.disabled=true; k.textContent='Wird eingespielt …'; return; }
      ev.preventDefault(); k.disabled=true; var T=fo.elements.t.value, G=1024*1024, n=Math.max(1,Math.ceil(f.size/G)), i=0;
      function fehler(t){ k.disabled=false; k.textContent='Einspielen'; var b=document.querySelector('.fehler')||document.createElement('div'); b.className='fehler'; b.textContent=t; var h=document.querySelector('h1'); if(!b.parentNode) h.parentNode.insertBefore(b,h); window.scrollTo(0,0); }
      function naechstes(){ k.textContent=n>1?'Wird hochgeladen … '+Math.round(i/n*100)+' %':'Wird eingespielt …'; if(i===n-1&&n>1) k.textContent='Wird eingespielt …';
        fetch('einrichten.php?stueck=1&t='+encodeURIComponent(T)+'&nr='+i+'&anzahl='+n+'&groesse='+f.size,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/octet-stream'},body:f.slice(i*G,Math.min(f.size,(i+1)*G))})
          .then(function(r){ return r.json().catch(function(){ return {ok:false,fehler:'Der Server hat nicht wie erwartet geantwortet ('+r.status+').'}; }); })
          .then(function(j){ if(!j.ok) return fehler(j.fehler||'Einspielen fehlgeschlagen.'); i++; if(i<n) naechstes(); else location.href=j.weiter||'anmelden.php'; })
          .catch(function(){ fehler('Keine Verbindung zum Server – bitte noch einmal versuchen.'); }); }
      naechstes(); });
  })();
  </script>

<?php elseif ($schritt === 'plan'): $tt = $ein['titel'] ?? ($plan['meta']['title'] ?? 'Netzplan'); $ff = strtolower($ein['farbe'] ?? ($plan['meta']['accent'] ?? '#2f6fd6')); ?>
  <?php if (empty($ein['umzug']) && !$plan && !$meldung): ?><div class="hinweis">✓ Dein Konto ist angelegt. Weitere Konten (Familie, Kollegen) legst du nach der Einrichtung unter ⚙ Einstellungen → Konten an – jeder mit eigenem Passwort und zweitem Faktor.</div><?php endif; ?>
  <h1>Name und Farbe</h1>
  <p class="sub">So heißt dein Netzplan oben links und in Mails. Die Farbe siehst du sofort – auch hier im Assistenten.</p>
  <form method="post" id="planForm"><input type="hidden" name="t" value="<?= $e($t) ?>">
    <label for="ti">Name</label><input id="ti" type="text" name="titel" maxlength="60" required value="<?= $e($tt) ?>" placeholder="z. B. Netzplan Familie Muster">
    <label>Hauptfarbe</label>
    <p class="sub" style="margin:0 0 6px">Eine Farbe antippen – oder unter <b>Eigene Farbe</b> jede beliebige wählen, z. B. die deiner Firma.</p>
    <div class="farben">
      <?php foreach (NP_FARBEN as $c): ?><label style="background:<?= $c ?>" title="<?= $c ?>"><input type="radio" name="farbe" value="<?= $c ?>"<?= $ff === $c ? ' checked' : '' ?>></label><?php endforeach; ?>
      <label class="eigene" id="eigenKnopf" title="Jede beliebige Farbe wählen"><input type="radio" name="farbe" id="eigenRadio" value="<?= $e(in_array($ff, NP_FARBEN, true) ? '#888888' : $ff) ?>"<?= in_array($ff, NP_FARBEN, true) ? '' : ' checked' ?>><span class="ekpunkt" id="eigenPunkt"<?= in_array($ff, NP_FARBEN, true) ? '' : ' style="background:' . $e($ff) . '"' ?>></span><span id="eigenText"><?= in_array($ff, NP_FARBEN, true) ? 'Eigene Farbe wählen …' : 'Eigene Farbe ' . $e(strtoupper($ff)) ?></span></label>
    </div>
    <div class="vorschau"><span class="vk"></span><div><b id="vorTitel"><?= $e($tt) ?></b><small>So sieht der Kopf aus</small></div><span class="vb">Speichern</span></div>
    <div class="knoepfe"><button class="primary" name="aktion" value="speichern">Weiter</button></div>
  </form>
  <script>
  (function(){ var f=document.getElementById('planForm'), t=f.elements.t.value, ti=document.getElementById('ti'), er=document.getElementById('eigenRadio'), ek=document.getElementById('eigenKnopf');
    function setze(c,speichern){ document.documentElement.style.setProperty('--accent',c);
      if(speichern){ var b=new FormData(); b.append('t',t); b.append('aktion','farbe'); b.append('farbe',c); fetch('einrichten.php',{method:'POST',body:b,credentials:'same-origin'}).catch(function(){}); } }
    function eigen(c){ er.value=c; er.checked=true; document.getElementById('eigenPunkt').style.background=c; document.getElementById('eigenText').textContent='Eigene Farbe '+c.toUpperCase(); }
    f.addEventListener('change',function(ev){ if(ev.target.name==='farbe'&&ev.target!==er) setze(ev.target.value,true); });
    // eigener Farbwähler (wie im Netzplan) statt des Farbfelds des Browsers
    ek.addEventListener('click',function(ev){ ev.preventDefault(); if(typeof openColorPop!=='function') return;
      var vorher=(f.querySelector('input[name=farbe]:checked')||er).value;
      openColorPop(ek, er.checked?er.value:vorher, function(c){ eigen(c); setze(c,true); }, function(c){ setze(c,false); }); });
    ti.addEventListener('input',function(){ var v=ti.value||'Netzplan'; document.getElementById('vorTitel').textContent=v; document.getElementById('kopfTitel').textContent=v; });
  })();
  </script>

<?php elseif ($schritt === 'netz'): $umzug = !empty($ein['umzug']) && $plan;
    $ip = np_ip(); $vorschlag = filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) && !in_array($ip, ['127.0.0.1'], true) ? cidr_aus($ip) : '192.168.1.0/24';
    $gwv = preg_replace('#\.\d+/\d+$#', '.1', $vorschlag);
    $netze = $ein['netze'] ?? []; $extra = implode("\n", array_filter($netze, fn($n) => $n !== ($plan['nets'][0]['subnet'] ?? $vorschlag))); ?>
  <h1><?= $umzug ? 'Zugriff auf dem neuen Server' : 'Dein Netz' ?></h1>
  <?php if ($umzug): ?>
  <p class="sub">Der Plan aus der Sicherung ist da. Lege noch fest, aus welchen Netzen der Netzplan hier erreichbar sein soll.</p>
  <form method="post"><input type="hidden" name="t" value="<?= $e($t) ?>">
    <div class="karte">
      <label class="check" style="margin-top:0"><input type="checkbox" name="eigenes" value="1" checked> Aus dem ersten Netz des Plans (<?= $e($plan['nets'][0]['subnet'] ?? '–') ?>)</label>
  <?php else: ?>
  <p class="sub">Vorschlag aus deiner Adresse <?= $e($ip) ?>. Weitere Netze, VLANs und Standorte legst du später im Reiter „Netze“ an.</p>
  <form method="post"><input type="hidden" name="t" value="<?= $e($t) ?>">
    <div class="karte">
      <div class="kartekopf"><b>Netz</b></div>
      <div class="zeile"><div><label for="nn">Name</label><input id="nn" type="text" name="nname" value="<?= $e($_POST['nname'] ?? 'Heimnetz') ?>"></div>
        <div><label for="sn">Adressbereich</label><input id="sn" class="mono" type="text" name="subnet" required value="<?= $e($_POST['subnet'] ?? $vorschlag) ?>"></div></div>
      <div class="zeile"><div><label for="gw">Router / Gateway</label><input id="gw" class="mono" type="text" name="gw" value="<?= $e($_POST['gw'] ?? $gwv) ?>"></div>
        <div><label for="dh">DHCP-Bereich <span class="opt">freiwillig</span></label><input id="dh" class="mono" type="text" name="dhcp" value="<?= $e($_POST['dhcp'] ?? '') ?>" placeholder="z. B. 100-200"></div></div>
    </div>
    <div class="karte">
      <div class="kartekopf"><b>Router</b></div>
      <div class="zeile"><div><label for="rn">Name</label><input id="rn" type="text" name="rname" value="<?= $e($_POST['rname'] ?? 'Router') ?>" placeholder="z. B. FRITZ!Box"></div>
        <div><label for="ty">Art</label><select id="ty" name="typ"><option value="router">Router (z. B. FRITZ!Box)</option><option value="firewall">Firewall (z. B. Sophos, OPNsense)</option><option value="modem">Modem</option></select></div></div>
    </div>
    <div class="karte">
      <div class="kartekopf"><b>Wer darf den Netzplan öffnen?</b></div>
      <label class="check" style="margin-top:0"><input type="checkbox" name="eigenes" value="1" checked> Alle Geräte in diesem Netz</label>
  <?php endif; ?>
      <label for="zg">Weitere Netze <span class="opt">freiwillig, eins pro Zeile – z. B. ein VPN wie 10.8.0.0/24</span></label>
      <textarea id="zg" class="mono" name="zugriff" rows="2" placeholder="10.8.0.0/24"><?= $e($_POST['zugriff'] ?? $extra) ?></textarea>
      <p class="sub klein">Alle anderen bekommen „Zugriff verweigert“. Aus dem Internet ist der Netzplan nie erreichbar, solange du ihn nicht selbst freigibst.</p>
    </div>
    <div class="knoepfe"><?php if (!$umzug): ?><button name="aktion" value="zurueck" formnovalidate>Zurück</button><?php endif; ?><button class="primary" name="aktion" value="speichern">Weiter</button></div>
  </form>

<?php elseif ($schritt === 'scan'): $laeuft = scan_laeuft();
    // schon eingetragen (z. B. vom Proxmox-Skript), aber noch kein Lauf: nicht noch einmal zum Eintragen auffordern
    $eingetragen = is_file('/etc/cron.d/netzplan') || is_file('/etc/netzplan/eigener-server');
    $vorTxt = function (int $sek): string { $m = intdiv($sek, 60); return $m < 1 ? 'gerade eben' : ($m < 60 ? "vor $m Min." : 'vor ' . intdiv($m, 60) . ' Std.'); };
    $ss = scan_status(); if (!$laeuft && $eingetragen) np_scan_anfordern(); ?>
  <h1><?= $laeuft ? 'Netzwerk-Scan läuft' : 'Netzwerk-Scan einrichten' ?></h1>
  <?php if ($laeuft || $eingetragen): ?>
  <p class="sub">Ein kleines Skript schaut alle 10 Minuten, welche Geräte online sind, und zieht IPs nach. <?= $laeuft ? 'Es ist schon eingerichtet – hier gibt es nichts mehr zu tun.' : 'Es ist schon eingetragen – der erste Lauf kommt gleich.' ?></p>
  <?php else: ?>
  <p class="sub">Ein kleines Skript schaut alle 10 Minuten, welche Geräte online sind, und zieht IPs nach. Es läuft auf dem Server, nicht im Browser – deshalb trägst du es einmal selbst ein.</p>
  <?php endif; ?>
  <div class="status<?= $laeuft ? ' ok' : ' warte' ?>" id="scanStatus"><?= $laeuft ? $e('✓ Der Scan läuft – zuletzt ' . $vorTxt(time() - (int)$ss['zeit']) . ', ' . count($ss['online'] ?? []) . ' Geräte online.') : ($eingetragen ? 'Warte auf den ersten Lauf …' : 'Warte auf den ersten Scan …') ?></div>
  <?php $synoHtml = function () use ($e, $skript) { ?>
    <ol class="anleitung">
      <li>DSM → <b>Systemsteuerung</b> → <b>Aufgabenplaner</b> → <b>Erstellen</b> → <b>Geplante Aufgabe</b> → <b>Benutzerdefiniertes Skript</b></li>
      <li><b>Allgemein:</b> Vorgang „Netzplan-Scan“, Benutzer <b>root</b></li>
      <li><b>Zeitplan:</b> Täglich · Start 00:00 · <b>„Weiterhin innerhalb desselben Tages ausführen“</b> anhaken · <b>Alle 10 Minuten</b> · <b>Letzte Ausführungszeit 23:50</b>
        <div class="hinweisbox">⚠ <b>Letzte Ausführungszeit unbedingt auf 23:50 stellen</b> – bleibt sie auf 00:00, läuft der Scan nur einmal am Tag.</div></li>
      <li><b>Aufgabeneinstellungen</b> → Feld „Benutzerdefiniertes Skript“: <b>diesen Befehl kopieren und einfügen</b> (der Ordner stimmt schon):<div class="befehlzeile"><code><?= $e('bash ' . $skript) ?></code><button type="button" class="kopieren">Kopieren</button></div></li>
      <li><b>OK</b>, die Warnung zur Root-Berechtigung mit <b>OK</b> bestätigen, dann die Aufgabe markieren und einmal <b>Ausführen</b> – hier oben erscheint dann ein grüner Haken.</li>
    </ol>
  <?php };
  $linuxHtml = function () use ($e, $skript) { ?>
    <p class="sub klein">In einer Konsole (Debian, Ubuntu, Raspberry Pi OS, Proxmox-Container):</p>
    <div class="befehlzeile mehrzeilig"><code>sudo apt install -y python3 iputils-ping curl samba-common-bin
echo '*/10 * * * * root bash <?= $e($skript) ?> >/dev/null 2>&1' | sudo tee /etc/cron.d/netzplan
sudo bash <?= $e($skript) ?></code><button type="button" class="kopieren">Kopieren</button></div>
    <p class="sub klein">Die letzte Zeile startet den ersten Scan sofort. <code>samba-common-bin</code> ist freiwillig (Namen von Windows-PCs).</p>
  <?php }; ?>
  <?php if ($laeuft || $eingetragen): ?><details class="tipp" id="scanAnleitung"><summary>Anleitung trotzdem anzeigen (z. B. für einen anderen Server)</summary><div style="margin-top:8px"><?php endif; ?>
  <div class="karte" id="scanKarte">
    <div class="kartekopf"><b><?= $synology ? 'Synology' : 'Linux-Server' ?></b></div>
    <?php $synology ? $synoHtml() : $linuxHtml(); ?>
  </div>
  <details class="tipp"><summary><?= $synology ? 'Anderer Linux-Server statt Synology' : 'Synology statt Linux-Server' ?></summary><div class="karte" style="margin-top:8px"><?php $synology ? $linuxHtml() : $synoHtml(); ?></div></details>
  <?php if ($laeuft || $eingetragen): ?></div></details><?php endif; ?>
  <form method="post"><input type="hidden" name="t" value="<?= $e($t) ?>">
    <div class="knoepfe"><button name="aktion" value="zurueck">Zurück</button><button class="primary" name="aktion" value="weiter" id="scanWeiter"><?= ($laeuft || $eingetragen) ? 'Weiter' : 'Später erledigen' ?></button></div>
  </form>
  <script>
  (function(){ var st=document.getElementById('scanStatus'), w=document.getElementById('scanWeiter');
    function frag(){ fetch('einrichten.php?scanstatus=1',{credentials:'same-origin'}).then(function(r){return r.json();}).then(function(d){
      if(d.ok){ var m=Math.floor(d.vor/60); st.className='status ok'; st.textContent='✓ Der Scan läuft – zuletzt '+(m<1?'gerade eben':m<60?'vor '+m+' Min.':'vor '+Math.floor(m/60)+' Std.')+', '+d.online+' Geräte online.'; w.textContent='Weiter';
        var h=document.querySelector('h1'); if(h) h.textContent='Netzwerk-Scan läuft';
        var k=document.getElementById('scanKarte'); if(k&&!document.getElementById('scanAnleitung')){ var dt=document.createElement('details'); dt.className='tipp'; dt.id='scanAnleitung'; dt.innerHTML='<summary>Anleitung trotzdem anzeigen</summary>'; k.parentNode.insertBefore(dt,k); var nx=k.nextElementSibling; dt.appendChild(k); if(nx&&nx.tagName==='DETAILS') dt.appendChild(nx); } }
    }).catch(function(){}); }
    frag(); setInterval(frag,5000); })();
  </script>

<?php elseif ($schritt === 'quellen'):
    $Q = (array)($plan['meta']['sources'] ?? []); $sst = []; foreach ((array)(scan_status()['quellen'] ?? []) as $x) if (isset($x['id'])) $sst[$x['id']] = $x;
    $typ = isset($qTypen[$_POST['typ'] ?? '']) ? $_POST['typ'] : 'fritzbox'; ?>
  <h1>Datenquellen</h1>
  <p class="sub">Router und Controller wissen mehr über deine Geräte als ein Scan: Namen, Hersteller, MAC-Adressen, WLAN oder Kabel. Binde sie an, wenn du magst – der Scan fragt sie dann alle 10 Minuten mit ab.</p>
  <?php if ($Q): ?>
  <div class="karte"><div class="kartekopf"><b>Angebunden</b><span class="tag"><?= count($Q) ?></span></div>
    <ul class="quellen"><?php foreach ($Q as $q): $s = $sst[$q['id'] ?? ''] ?? null; ?>
      <li><div><b><?= $e($q['name'] ?? '') ?></b><small><?= $e($qTypen[$q['type'] ?? ''] ?? ($q['type'] ?? '')) ?> · <?= $e($q['host'] ?? '') ?></small></div>
        <span class="tag <?= $s ? (!empty($s['ok']) ? 'ok' : 'nein') : '' ?>" title="<?= $e($s['fehler'] ?? '') ?>"><?= $s ? (!empty($s['ok']) ? '✓ ' . (int)($s['anzahl'] ?? 0) . ' Geräte' : '✗ Fehler') : 'wartet auf Scan' ?></span>
        <form method="post"><input type="hidden" name="t" value="<?= $e($t) ?>"><input type="hidden" name="id" value="<?= $e($q['id'] ?? '') ?>"><button class="klein" name="aktion" value="quelle_weg" title="Entfernen">Entfernen</button></form></li>
    <?php endforeach; ?></ul>
    <?php if (!scan_laeuft()): ?><p class="sub klein">Abgefragt wird erst, wenn der Netzwerk-Scan läuft (vorheriger Schritt).</p><?php endif; ?>
  </div>
  <?php endif; ?>
  <form method="post" id="qForm" class="karte"><input type="hidden" name="t" value="<?= $e($t) ?>">
    <div class="kartekopf"><b><?= $Q ? 'Noch eine hinzufügen' : 'Datenquelle hinzufügen' ?></b></div>
    <div class="wahl drei">
      <label><input type="radio" name="typ" value="fritzbox"<?= $typ === 'fritzbox' ? ' checked' : '' ?>><b>FRITZ!Box</b><small>Geräteliste über TR-064</small></label>
      <label><input type="radio" name="typ" value="unifi"<?= $typ === 'unifi' ? ' checked' : '' ?>><b>UniFi</b><small>Controller oder UniFi OS</small></label>
      <label><input type="radio" name="typ" value="snmp"<?= $typ === 'snmp' ? ' checked' : '' ?>><b>SNMP</b><small>Firewall, Router, Switch</small></label>
    </div>
    <div class="zeile"><div><label for="qn">Name <span class="opt">freiwillig</span></label><input id="qn" type="text" name="qname" value="<?= $e($_POST['qname'] ?? '') ?>" placeholder="z. B. FRITZ!Box Keller"></div>
      <div><label for="qh">Adresse</label><input id="qh" class="mono" type="text" name="host" value="<?= $e($_POST['host'] ?? '') ?>" data-ph-fritzbox="192.168.178.1" data-ph-unifi="https://192.168.1.2:8443" data-ph-snmp="192.168.1.1"></div></div>
    <div class="zeile">
      <div data-nur="fritzbox unifi"><label for="qu">Benutzer</label><input id="qu" class="mono" type="text" name="user" value="<?= $e($_POST['user'] ?? '') ?>" placeholder="netzplan" autocomplete="off"></div>
      <div><label for="qp" data-txt-fritzbox="Passwort" data-txt-unifi="Passwort" data-txt-snmp="Community">Passwort</label><input id="qp" type="password" name="pw" autocomplete="new-password"></div>
      <div data-nur="unifi"><label for="qs">Site</label><input id="qs" class="mono" type="text" name="site" value="<?= $e($_POST['site'] ?? 'default') ?>"></div>
    </div>
    <details class="tipp" data-nur="fritzbox"><summary>So bereitest du die FRITZ!Box vor</summary><ol><li><b>Heimnetz → Netzwerk → Netzwerkeinstellungen</b> → „Zugriff für Anwendungen zulassen“ anhaken.</li><li><b>System → FRITZ!Box-Benutzer</b> → Benutzer z. B. „netzplan“ mit Passwort anlegen, nur Recht „FRITZ!Box-Einstellungen“, ohne Internetzugang.</li></ol></details>
    <details class="tipp" data-nur="unifi"><summary>So bereitest du UniFi vor</summary><ol><li><b>Admins &amp; Benutzer → neue Person</b>: Rolle „View Only“, <b>Local Account Only</b>, Benutzer + Passwort.</li><li>Adresse mit https:// – selbst betrieben meist Port 8443, UniFi-OS-Geräte ohne Port.</li></ol></details>
    <details class="tipp" data-nur="snmp"><summary>So bereitest du SNMP vor</summary><ol><li>Im Gerät SNMP v2c einschalten und eine Community anlegen (nicht „public“). Als erlaubte Adresse nur den Server mit dem Netzplan eintragen.</li><li>SNMPv3 stellst du später unter ⚙ Einstellungen → Datenquellen ein.</li></ol></details>
    <div class="knoepfe links"><button name="aktion" value="quelle_neu">Hinzufügen</button></div>
  </form>
  <form method="post"><input type="hidden" name="t" value="<?= $e($t) ?>">
    <div class="knoepfe"><button name="aktion" value="zurueck">Zurück</button><button class="primary" name="aktion" value="weiter"><?= $Q ? 'Weiter' : 'Überspringen' ?></button></div>
  </form>
  <script>
  (function(){ var f=document.getElementById('qForm');
    function typ(){ var t=f.querySelector('input[name=typ]:checked').value;
      f.querySelectorAll('[data-nur]').forEach(function(el){ el.hidden=el.dataset.nur.split(' ').indexOf(t)<0; });
      var h=document.getElementById('qh'); h.placeholder=h.dataset['ph'+t.charAt(0).toUpperCase()+t.slice(1)]||'';
      var l=f.querySelector('label[for=qp]'); l.textContent=l.dataset['txt'+t.charAt(0).toUpperCase()+t.slice(1)]; }
    f.addEventListener('change',function(ev){ if(ev.target.name==='typ') typ(); }); typ(); })();
  </script>

<?php elseif ($schritt === 'backup'): $bs = json_decode((string)@file_get_contents(__DIR__ . '/backup-status.json'), true); $testLaeuft = !empty($_SESSION['np_bk_test']) && time() - (int)$_SESSION['np_bk_test'] < 1200; ?>
  <h1>Sicherung</h1>
  <p class="sub">Plan, Bilder, Konten und Programm – jeden Tag automatisch in einen Ordner auf dem Server. Das erledigt dasselbe Skript wie der Scan, auch wenn kein PC an ist.</p>
  <form method="post"><input type="hidden" name="t" value="<?= $e($t) ?>">
    <div class="karte">
      <label for="bz" style="margin-top:0">Zielordner auf dem Server</label>
      <?php /* Vorschlag: was tools/backup.py (root) ermittelt hat, sonst eine Schätzung aus dem Ordner */
        $bkVor = (string)($bs['umgebung']['vorschlag'] ?? '');
        if ($bkVor === '') $bkVor = $synology ? (preg_match('#^(/volume\d+)/#', __DIR__, $vm) ? $vm[1] : '/volume1') . '/Netzplan-Sicherung' : '/var/backups/netzplan'; ?>
      <input id="bz" class="mono" type="text" name="ziel" value="<?= $e($bk['ziel']) ?>" placeholder="<?= $e($bkVor) ?>">
      <p class="sub klein" style="margin:6px 0 0">Vorschlag: <span class="mono"><?= $e($bkVor) ?></span> <button type="button" class="klein" id="bzvor" data-vor="<?= $e($bkVor) ?>">Übernehmen</button></p>
      <p class="sub klein"><?= $synology ? 'Am besten ein freigegebener Ordner, z. B. „Backup“ – nicht im Web-Ordner. Fehlende Unterordner werden angelegt.' : 'Ein Ordner außerhalb des Web-Ordners – fehlende Ordner werden angelegt. In einem Proxmox-Container sichert ihn das Proxmox-Backup mit.' ?></p>
      <div class="zeile mitte">
        <label class="check"><input type="checkbox" name="taeglich" value="1"<?= $bk['taeglich'] || $bk['ziel'] === '' ? ' checked' : '' ?>> Täglich um</label>
        <select name="stunde" style="width:auto"><?php for ($h = 0; $h < 24; $h++) echo '<option value="' . $h . '"' . ((int)$bk['stunde'] === $h ? ' selected' : '') . '>' . sprintf('%02d:00', $h) . '</option>'; ?></select>
        <span class="sub" style="margin:0">Uhr, die letzten</span>
        <input type="text" inputmode="numeric" name="behalten" value="<?= (int)$bk['behalten'] ?>" style="width:64px;text-align:center">
        <span class="sub" style="margin:0">behalten</span>
      </div>
      <label class="check"><input type="checkbox" name="geheim" value="1"<?= $bk['geheim'] ? ' checked' : '' ?>> Passwörter der Datenquellen mitsichern <span class="opt">nötig für einen vollständigen Umzug</span></label>
      <?php if ($testLaeuft): ?><div class="status warte" id="bkStatus">Test angefordert – das Skript prüft den Ordner gleich …</div><?php endif; ?>
      <div class="knoepfe links"><button name="aktion" value="bk_test">Ziel testen</button></div>
      <?php if (!scan_laeuft()): ?><p class="sub klein">Test und Sicherung laufen erst, wenn der Netzwerk-Scan eingerichtet ist.</p><?php endif; ?>
    </div>
    <div class="knoepfe"><button name="aktion" value="zurueck" formnovalidate>Zurück</button><button class="primary" name="aktion" value="bk_speichern" id="bkWeiter">Speichern und weiter</button></div>
  </form>
  <form method="post"><input type="hidden" name="t" value="<?= $e($t) ?>"><div class="knoepfe links"><button class="link" name="aktion" value="weiter">Überspringen</button></div></form>
  <script>(function(){ var b=document.getElementById('bzvor'); if(b) b.addEventListener('click',function(){ var i=document.getElementById('bz'); i.value=b.dataset.vor; i.focus(); }); })();</script>
  <?php if ($testLaeuft): ?>
  <script>
  (function(){ var st=document.getElementById('bkStatus'), n=0;
    var iv=setInterval(function(){ if(++n>240){clearInterval(iv);return;} fetch('einrichten.php?bkstatus=1',{credentials:'same-origin'}).then(function(r){return r.json();}).then(function(d){
      if(!d.fertig) return; clearInterval(iv);
      if(d.ok){ st.className='status ok'; st.textContent='✓ Der Ordner ist beschreibbar – die Sicherung klappt.'; }
      else { st.className='status nein'; st.textContent='✗ '+(d.fehler||'Ordner nicht beschreibbar')+(d.hinweis?' – '+d.hinweis:''); }
    }).catch(function(){}); },5000); })();
  </script>
  <?php endif; ?>

<?php elseif ($schritt === 'mail'): $redirect = np_oauth_redirect(); $verbunden = $mc['oauth_refresh_token'] !== '' || !empty($mc['google_verbunden']);
    $pwWeg = $mc['methode'] === 'passwort' && $mc['passwort'] !== '' && !$verbunden; ?>
  <h1>Benachrichtigungen</h1>
  <p class="sub">Eine Mail, wenn sich jemand von einem neuen Gerät anmeldet oder ein Konto wegen Fehlversuchen gesperrt wird.</p>
  <form method="post" id="mailForm"><input type="hidden" name="t" value="<?= $e($t) ?>">
    <div class="karte">
      <div class="kartekopf"><b>Wer bekommt die Mails?</b></div>
      <label for="ma" style="margin-top:0">Empfänger (Admin)</label>
      <input id="ma" type="text" inputmode="email" name="admin_email" value="<?= $e($mc['admin_email'] ?: ($ich['email'] ?? '')) ?>" placeholder="du@beispiel.de">
      <label class="check"><input type="checkbox" name="bei_neues_geraet" value="1"<?= $mc['bei_neues_geraet'] ? ' checked' : '' ?>> Bei Anmeldung von einem neuen Gerät</label>
      <label class="check"><input type="checkbox" name="bei_sperre" value="1"<?= $mc['bei_sperre'] ? ' checked' : '' ?>> Bei Sperre nach Fehlversuchen</label>
    </div>
    <div class="karte">
      <div class="kartekopf"><b>Versand</b><?php if ($verbunden): ?><span class="tag ok">✓ Google verbunden</span><?php elseif ($pwWeg): ?><span class="tag ok">✓ Mailserver eingetragen</span><?php endif; ?></div>
      <div class="wahl">
        <label><input type="radio" name="methode" value="oauth2"<?= !$pwWeg ? ' checked' : '' ?>><b>Google-Konto</b><small>Empfohlen – ohne Passwort, per Anmeldung bei Google</small></label>
        <label><input type="radio" name="methode" value="passwort"<?= $pwWeg ? ' checked' : '' ?>><b>Anderer Mailserver</b><small>Benutzer und (App-)Passwort</small></label>
      </div>
      <div data-m="oauth2">
        <?php if ($verbunden): ?>
          <p style="margin:12px 0 0">Mails gehen über <b><?= $e($mc['oauth_email']) ?></b> raus.</p>
        <?php elseif ($redirect === ''): ?>
          <div class="infobox">Google erlaubt das Verbinden nur über eine <b>HTTPS-Adresse mit Namen</b> (z. B. https://netzplan.beispiel.de), nicht über die IP-Adresse. Öffne den Assistenten über diese Adresse – oder überspring den Schritt und richte es später unter ⚙ Einstellungen → Benachrichtigungen ein.</div>
        <?php else: ?>
          <details class="tipp"><summary>So bekommst du Client-ID und Client-Secret (einmalig, ca. 5 Minuten)</summary>
            <ol><li><b>console.cloud.google.com</b> → Projekt anlegen → <b>APIs &amp; Dienste → OAuth-Zustimmungsbildschirm</b>: Extern, App-Name „Netzplan“, deine Adresse als Testnutzer.</li>
              <li><b>Anmeldedaten → Anmeldedaten erstellen → OAuth-Client-ID</b>, Typ „Webanwendung“.</li>
              <li>Bei <b>Autorisierte Weiterleitungs-URIs</b> genau das eintragen:<div class="befehlzeile"><code><?= $e($redirect) ?></code><button type="button" class="kopieren">Kopieren</button></div></li>
              <li>Client-ID und Client-Secret hier einfügen und auf „Mit Google verbinden“ klicken.</li></ol></details>
          <div class="zeile"><div><label for="oc">Client-ID</label><input id="oc" class="mono" type="text" name="oauth_client_id" value="<?= $e($mc['oauth_client_id']) ?>" autocomplete="off"></div>
            <div><label for="os">Client-Secret</label><input id="os" type="password" name="oauth_client_secret" placeholder="<?= !empty($mc['secret_gesetzt']) || ($mc['oauth_client_secret'] ?? '') !== '' ? 'gespeichert – leer lassen' : '' ?>" autocomplete="new-password"></div></div>
          <div class="knoepfe links"><button name="aktion" value="mail_google" class="google">Mit Google verbinden</button></div>
        <?php endif; ?>
      </div>
      <div data-m="passwort">
        <div class="zeile"><div style="flex:2"><label for="sh">Server</label><input id="sh" class="mono" type="text" name="smtp_host" value="<?= $e($mc['host']) ?>"></div><div><label for="sp">Port</label><input id="sp" class="mono" type="text" inputmode="numeric" name="smtp_port" value="<?= (int)$mc['port'] ?>"></div></div>
        <div class="zeile"><div><label for="sb">Benutzer</label><input id="sb" class="mono" type="text" name="smtp_benutzer" value="<?= $e($mc['benutzer']) ?>" autocomplete="off"></div>
          <div><label for="spw">Passwort</label><input id="spw" type="password" name="smtp_passwort" placeholder="<?= $mc['passwort'] !== '' ? 'gespeichert – leer lassen' : 'bei Gmail: App-Passwort' ?>" autocomplete="new-password"></div></div>
        <label for="sa">Absender <span class="opt">freiwillig, sonst der Benutzer</span></label><input id="sa" type="text" inputmode="email" name="smtp_absender" value="<?= $e($mc['absender']) ?>">
      </div>
      <?php if ($verbunden || $pwWeg): ?><div class="knoepfe links"><button name="aktion" value="mail_test">Test-Mail senden</button></div><?php endif; ?>
    </div>
    <div class="knoepfe"><button name="aktion" value="zurueck" formnovalidate>Zurück</button><button class="primary" name="aktion" value="mail_speichern">Speichern und weiter</button></div>
  </form>
  <form method="post"><input type="hidden" name="t" value="<?= $e($t) ?>"><div class="knoepfe links"><button class="link" name="aktion" value="weiter">Überspringen</button></div></form>
  <script>
  (function(){ var f=document.getElementById('mailForm');
    function m(){ var v=f.querySelector('input[name=methode]:checked').value; f.querySelectorAll('[data-m]').forEach(function(el){ el.hidden=el.dataset.m!==v; }); }
    f.addEventListener('change',function(ev){ if(ev.target.name==='methode') m(); }); m(); })();
  </script>

<?php elseif ($schritt === 'fertig'):
    $Q = (array)($plan['meta']['sources'] ?? []); $b = (array)($plan['meta']['backup'] ?? []); $mm = np_mail_config();
    $pkt = [
        ['ok', 'Konto und Anmeldung', 'mit zweitem Faktor'],
        [$plan ? 'ok' : 'offen', 'Plan „' . ($plan['meta']['title'] ?? np_titel()) . '“', count($plan['nets'] ?? []) . ' Netz' . (count($plan['nets'] ?? []) === 1 ? '' : 'e') . ', ' . count($plan['devices'] ?? []) . ' Geräte'],
        ['ok', 'Erreichbar aus', implode(', ', np_zugriff_netze())],
        [scan_laeuft() ? 'ok' : 'offen', 'Netzwerk-Scan', scan_laeuft() ? 'läuft' : 'noch nicht eingerichtet – Anleitung unter ⚙ Einstellungen → Server-Skript'],
        [$Q ? 'ok' : 'leer', 'Datenquellen', $Q ? count($Q) . ' angebunden' : 'keine – geht auch ohne'],
        [!empty($b['ziel']) ? 'ok' : 'leer', 'Sicherung', !empty($b['ziel']) ? ($b['taeglich'] ? 'täglich ' . sprintf('%02d:00', (int)$b['stunde']) . ' Uhr' : 'nur von Hand') . ' nach ' . $b['ziel'] : 'nicht eingerichtet'],
        [!empty($mm['aktiv']) ? 'ok' : 'leer', 'Benachrichtigungen', !empty($mm['aktiv']) ? 'an ' . $mm['admin_email'] : 'aus'],
    ]; ?>
  <div class="fertigkopf"><div class="haken">✓</div><h1>Fertig – dein Netzplan ist bereit</h1><p class="sub">Alles, was hier „offen“ oder „aus“ ist, kannst du jederzeit unter ⚙ Einstellungen nachholen.</p></div>
  <div class="karte"><ul class="pruef zusammen"><?php foreach ($pkt as [$z, $n, $h]): ?><li class="<?= $z === 'ok' ? 'ok' : ($z === 'offen' ? 'warn' : 'leer') ?>"><span class="z"><?= $z === 'ok' ? '✓' : ($z === 'offen' ? '!' : '–') ?></span><div><?= $e($n) ?><small><?= $e($h) ?></small></div></li><?php endforeach; ?></ul></div>
  <div class="karte tipps">
    <div><b>Weitere Konten</b><small>Familie oder Kollegen bekommen unter ⚙ Einstellungen → Konten ein eigenes Konto mit eigenen Rechten.</small></div>
    <div><b>Passkey</b><small>Über die HTTPS-Adresse unter Mein Konto einen Passkey anlegen – die bequemste und sicherste Anmeldung.</small></div>
  </div>
  <form method="post"><input type="hidden" name="t" value="<?= $e($t) ?>">
    <div class="knoepfe"><button name="aktion" value="zurueck">Zurück</button><button class="primary gross" name="aktion" value="abschliessen">Zum Netzplan</button></div>
  </form>
<?php endif; ?>
</main>
<?php $npv = rawurlencode((string)(json_decode((string)@file_get_contents(__DIR__ . '/version.json'), true)['version'] ?? '')); ?>
<link rel="stylesheet" href="css/bausteine.css?v=<?= $npv ?>">
<script>var esc=function(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}; window.CP_FARBEN=<?= json_encode(array_values(NP_FARBEN)) ?>;</script>
<script src="js/07-auswahl.js?v=<?= $npv ?>"></script>
<script src="js/08-farbwahl.js?v=<?= $npv ?>"></script>
<script>
document.querySelectorAll('.kopieren').forEach(function(b){ b.addEventListener('click',function(){ var c=b.parentNode.querySelector('code').textContent;
  (navigator.clipboard&&window.isSecureContext?navigator.clipboard.writeText(c):Promise.reject()).catch(function(){ var r=document.createRange(); r.selectNodeContents(b.parentNode.querySelector('code')); var s=getSelection(); s.removeAllRanges(); s.addRange(r); document.execCommand('copy'); })
  .finally(function(){ b.textContent='Kopiert ✓'; setTimeout(function(){ b.textContent='Kopieren'; },1500); }); }); });
<?php if ($bestaetigenZeigen && $pkGeht): ?>
(function(){ var b=document.getElementById('pkBest'); if(!b) return; var T=<?= json_encode($t) ?>;
  var d=function(s){s=s.replace(/-/g,'+').replace(/_/g,'/'); while(s.length%4) s+='='; return Uint8Array.from(atob(s),function(c){return c.charCodeAt(0);});};
  var en=function(x){var a=new Uint8Array(x),s=''; for(var i=0;i<a.length;i++) s+=String.fromCharCode(a[i]); return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');};
  var api=function(a,body){ return fetch('passkey.php?aktion='+a,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-CSRF-Token':T},body:JSON.stringify(body||{})}).then(function(r){return r.json().then(function(j){ if(!r.ok||j.ok===false) throw new Error(j.error||'Fehler'); return j; });}); };
  b.addEventListener('click',function(){ api('bestaetigen_start').then(function(j){ var o=j.optionen; o.challenge=d(o.challenge); o.allowCredentials=o.allowCredentials.map(function(c){c.id=d(c.id); return c;});
      return navigator.credentials.get({publicKey:o}); }).then(function(c){ return api('bestaetigen_ende',{id:c.id,clientDataJSON:en(c.response.clientDataJSON),authenticatorData:en(c.response.authenticatorData),signature:en(c.response.signature)}); })
    .then(function(){ location.reload(); }).catch(function(e){ alert(e.name==='NotAllowedError'?'Abgebrochen – du kannst auch den Code eingeben.':e.message); }); }); })();
<?php endif; ?>
</script>
<?php np_seite_ende();
