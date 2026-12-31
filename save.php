<?php
/**
 * Netzplan – Speichern & Bild-Upload
 *
 * Speichert netzplan.json (mit automatischem Backup) und nimmt Bilder für den Ordner bilder/ entgegen.
 * Schreibzugriff nur aus den unten erlaubten Netzen.
 */
declare(strict_types=1);
require __DIR__ . '/_konto.php';

// ---- Einstellungen ------------------------------------------------------
$ALLOWED_NETS   = [];                       // optional fest zusätzlich erlaubt, z. B. ['10.8.0.0/24'] (VPN)
// Sonst gilt, was im Netzplan unter ⚙ Einstellungen → Erreichbarkeit → „Bearbeiten erlaubt aus“ angehakt ist
// (Standard: das oberste Netz = Hauptnetz). Gibt es noch gar keine Netze, sind alle privaten Netze erlaubt.
$PRIVATE_NETS   = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '127.0.0.0/8'];
$TRUSTED_PROXIES = ['127.0.0.1', '::1'];    // DSM-Reverse-Proxy: dann zählt die echte Client-IP aus X-Forwarded-For
$MAX_JSON_BYTES = 20 * 1024 * 1024;         // 20 MB (Bilder als Fallback in der JSON brauchen Platz)
$MAX_IMG_BYTES  = 10 * 1024 * 1024;         // 10 MB pro Bild
$KEEP_BACKUPS   = 30;
// -------------------------------------------------------------------------

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

function out(int $code, array $body): void {
    http_response_code($code);
    echo json_encode($body, JSON_UNESCAPED_UNICODE);
    exit;
}

function client_ip(array $trusted): string {
    $ip = $_SERVER['REMOTE_ADDR'] ?? '';
    if (in_array($ip, $trusted, true) && !empty($_SERVER['HTTP_X_FORWARDED_FOR'])) {
        $parts = array_map('trim', explode(',', $_SERVER['HTTP_X_FORWARDED_FOR']));
        $ip = end($parts) ?: $ip;   // letzter Eintrag = vom eigenen Proxy gesetzt
    }
    return $ip;
}

function ip_in_net(string $ip, string $cidr): bool {
    [$net, $bits] = array_pad(explode('/', $cidr), 2, '32');
    $ipL = ip2long($ip); $netL = ip2long($net);
    if ($ipL === false || $netL === false) return false;
    $bits = (int)$bits;
    $mask = $bits === 0 ? 0 : (~0 << (32 - $bits)) & 0xFFFFFFFF;
    return (($ipL & $mask) === ($netL & $mask));
}

/** Netze, aus denen gespeichert werden darf – aus den Netzplan-Daten (meta.editNets = IDs der Netze) */
function allowed_nets($plan, array $fixed, array $private): array {
    $out = $fixed;
    $nets = (is_array($plan) && is_array($plan['nets'] ?? null)) ? $plan['nets'] : [];
    $ids = (is_array($plan) && is_array($plan['meta'] ?? null) && is_array($plan['meta']['editNets'] ?? null)) ? $plan['meta']['editNets'] : null;
    foreach ($nets as $n) {
        if (!is_array($n) || !is_string($n['subnet'] ?? null) || trim($n['subnet']) === '') continue;
        if ($ids === null) { $out[] = trim($n['subnet']); break; }          // Standard: nur das Hauptnetz
        if (in_array($n['id'] ?? '', $ids, true)) $out[] = trim($n['subnet']);
    }
    return count($out) > count($fixed) || $fixed ? $out : $private;
}
function ip_allowed(string $ip, array $nets): bool {
    foreach ($nets as $net) if (is_string($net) && ip_in_net($ip, $net)) return true;
    return false;
}

/** Dateinamen aus bilder/, auf die die Netzplan-Daten verweisen */
function bilder_refs(string $json): array {
    preg_match_all('~bilder(?:\\\\/|/)([A-Za-z0-9][A-Za-z0-9._-]{0,120})~', $json, $m);
    return array_fill_keys($m[1], true);
}
/** Nicht mehr benutzte Bilder löschen: was vorher benutzt war und jetzt nicht mehr – sofort;
 *  Hochgeladenes, das nie gespeichert wurde – wenn älter als ein Tag (könnte sonst in einem anderen Fenster gerade in Arbeit sein).
 *  In den Sicherungen (Einstellungen → Daten) bleiben die Bilder erhalten. */
function bilder_aufraeumen(string $idir, string $oldJson, string $newJson): void {
    if (!is_dir($idir)) return;
    $alt = bilder_refs($oldJson); $neu = bilder_refs($newJson);
    foreach (scandir($idir) ?: [] as $f) {
        if ($f === '.' || $f === '..' || isset($neu[$f])) continue;
        if (!preg_match('/^[A-Za-z0-9][A-Za-z0-9._-]*\.(jpe?g|png|webp|gif)$/i', $f)) continue;
        $p = "$idir/$f";
        if (!is_file($p)) continue;
        if (isset($alt[$f]) || filemtime($p) < time() - 86400) @unlink($p);
    }
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') out(405, ['ok' => false, 'error' => 'Nur POST erlaubt']);

$dir = __DIR__;
$ip = client_ip($TRUSTED_PROXIES);
$current = json_decode((string)@file_get_contents("$dir/netzplan.json"), true);
if (!ip_allowed($ip, allowed_nets($current, $ALLOWED_NETS, $PRIVATE_NETS))) {
    out(403, ['ok' => false, 'error' => "Speichern von $ip aus ist nicht erlaubt (Einstellungen → Erreichbarkeit → „Bearbeiten erlaubt aus“)"]);
}
$action = $_GET['action'] ?? '';

// Anmeldung, Sicherheits-Token und Rechte (siehe _konto.php)
$konto = np_api('ansehen');
function recht(string ...$r): void { global $konto; foreach ($r as $x) if (np_darf($konto, $x)) return;
    out(403, ['ok' => false, 'error' => 'Dafür fehlt deinem Konto das Recht']); }
/** Gleiche Inhalte gleich darstellen (Reihenfolge der Schlüssel egal) */
function kanon($v) { if (!is_array($v)) return $v; if (array_is_list($v)) return array_map('kanon', $v); ksort($v); return array_map('kanon', $v); }
/** Welche Rechte braucht diese Änderung? Geräte/Verbindungen/Netze → bearbeiten, Backup-Einstellungen → backup, sonstige Einstellungen → einstellungen */
function noetige_rechte($alt, array $neu): array {
    $alt = is_array($alt) ? $alt : []; $r = [];
    $gleich = fn($a, $b) => json_encode(kanon($a)) === json_encode(kanon($b));
    foreach (['devices', 'links', 'nets', 'floors', 'sites', 'customTypes'] as $k) if (!$gleich($alt[$k] ?? null, $neu[$k] ?? null)) $r['bearbeiten'] = 1;
    $am = is_array($alt['meta'] ?? null) ? $alt['meta'] : []; $nm = is_array($neu['meta'] ?? null) ? $neu['meta'] : [];
    foreach (array_unique(array_merge(array_keys($am), array_keys($nm))) as $k) {
        if ($k === 'updated' || $k === 'rev' || $gleich($am[$k] ?? null, $nm[$k] ?? null)) continue;
        if (in_array($k, ['switchOrder', 'dhcp', 'subnet', 'ignoredMacs'], true)) $r['bearbeiten'] = 1;
        elseif ($k === 'backup') $r['backup'] = 1;
        else $r['einstellungen'] = 1;
    }
    foreach (array_keys($neu) as $k) if (!in_array($k, ['devices', 'links', 'nets', 'floors', 'sites', 'customTypes', 'meta', 'log', 'version'], true) && !$gleich($alt[$k] ?? null, $neu[$k])) $r['einstellungen'] = 1;
    return array_keys($r);
}

/** Passwörter der Datenquellen (Schlüssel = Kennung der Quelle), siehe unten „secret“ */
$SECRET_FILE = "$dir/quellen-geheim.php";
function secrets_load(string $f): array {
    if (!is_file($f)) return [];
    $raw = (string)@file_get_contents($f);
    $p = strpos($raw, "\n");
    $d = json_decode($p === false ? '' : substr($raw, $p + 1), true);
    return is_array($d) ? $d : [];
}
/** Bekäme durch diese Änderung ein anderes Ziel ein gespeichertes Passwort? → Name der Datenquelle bzw. der Kopie, sonst '' */
function ziel_geaendert(array $alt, array $neu, array $geheim): string {
    $txt = fn($v) => is_scalar($v) ? trim((string)$v) : '';
    $ziel = fn($q) => is_array($q) ? [$txt($q['type'] ?? 'fritzbox'), $txt($q['host'] ?? ''), $txt($q['version'] ?? '2c')] : null;
    $vorher = [];
    foreach ((array)($alt['meta']['sources'] ?? []) as $q) if (is_array($q)) $vorher[$txt($q['id'] ?? '')] = $ziel($q);
    foreach ((array)($neu['meta']['sources'] ?? []) as $q) {
        if (!is_array($q)) continue;
        $id = $txt($q['id'] ?? '');
        if (!array_intersect([$id, "$id-priv"], array_map('strval', $geheim))) continue;
        if (($vorher[$id] ?? null) !== $ziel($q)) return $txt($q['name'] ?? '') ?: $id;
    }
    // zusätzliche Kopie der Sicherung auf eine Freigabe: gleicher Server
    if (in_array('_bkkopie', $geheim, true)) {
        $server = fn($p) => preg_match('~^//([^/]+)~', $txt($p['meta']['backup']['kopie']['ziel'] ?? ''), $m) ? strtolower($m[1]) : '';
        if ($server($neu) !== '' && $server($neu) !== $server($alt)) return 'Zusätzliche Kopie';
    }
    return '';
}

// Ordner des Netzplans auf dem Server – für die Anleitung zum Einrichten des Scan-Skripts (Befehl zum Kopieren)
if ($action === 'pfad') { recht('einstellungen'); out(200, ['ok' => true, 'ordner' => $dir]); }

if ($action === 'save') {
    $raw = file_get_contents('php://input', false, null, 0, $MAX_JSON_BYTES + 1);
    if ($raw === false || strlen($raw) > $MAX_JSON_BYTES) out(413, ['ok' => false, 'error' => 'Daten zu groß']);
    $data = json_decode($raw, true);
    if (!is_array($data) || !isset($data['devices'], $data['links']) || !is_array($data['devices']) || !is_array($data['links'])) {
        out(400, ['ok' => false, 'error' => 'Ungültige Netzplan-Daten']);
    }
    if (!np_darf($konto, 'bearbeiten') && !np_darf($konto, 'einstellungen') && !np_darf($konto, 'backup')) out(403, ['ok' => false, 'error' => 'Dein Konto darf nur ansehen.']);
    // Nur einer zur Zeit schreibt; prüfen, ob der Browser auf dem aktuellen Stand aufbaut
    $sperre = fopen("$dir/.netzplan.lock", 'c'); if ($sperre) flock($sperre, LOCK_EX);
    $bisher = json_decode((string)@file_get_contents("$dir/netzplan.json"), true);
    if (!is_array($bisher) && is_file("$dir/netzplan.json") && filesize("$dir/netzplan.json") > 0) {
        out(503, ['ok' => false, 'error' => 'Nicht gespeichert: Der gespeicherte Plan ist gerade nicht lesbar und wird deshalb nicht überschrieben. Bleibt es dabei, unter Sicherung einen früheren Stand wiederherstellen.']);
    }
    $aktuell = is_array($bisher) ? (string)($bisher['meta']['rev'] ?? '') : '';
    $basis = (string)($_SERVER['HTTP_X_NP_BASIS'] ?? '');
    if (is_array($bisher) && $basis !== $aktuell) {
        // Inzwischen hat jemand anderes (oder ein anderes Fenster) gespeichert – der Browser holt den neuen Stand und führt zusammen
        out(409, ['ok' => false, 'konflikt' => true, 'rev' => $aktuell, 'error' => 'In der Zwischenzeit wurde ein neuerer Stand gespeichert.']);
    }
    // Rechte: je nachdem, was sich gegenüber dem gespeicherten Stand geändert hat
    foreach (noetige_rechte($bisher, $data) as $r) if (!np_darf($konto, $r)) {
        out(403, ['ok' => false, 'error' => 'Nicht gespeichert: Für diese Änderung fehlt deinem Konto das Recht „' . ['bearbeiten' => 'Bearbeiten', 'einstellungen' => 'Einstellungen', 'backup' => 'Backup'][$r] . '“']);
    }
    // Gespeicherte Passwörter gehen nur an das Ziel, für das sie eingetragen wurden: Ziel ändern = Recht „Zugangsdaten“
    if (!np_darf($konto, 'zugangsdaten') && ($was = ziel_geaendert(is_array($bisher) ? $bisher : [], $data, array_keys(secrets_load($SECRET_FILE)))) !== '') {
        out(403, ['ok' => false, 'error' => "Nicht gespeichert: Für „{$was}“ ist ein Passwort gespeichert. Adresse und Art darf nur ändern, wer das Recht „Zugangsdaten“ hat."]);
    }
    // nicht selbst aussperren: die neue Einstellung muss das eigene Netz weiter erlauben
    if (!ip_allowed($ip, allowed_nets($data, $ALLOWED_NETS, $PRIVATE_NETS))) {
        out(400, ['ok' => false, 'error' => "Nicht gespeichert: Damit dürftest du ($ip) selbst nicht mehr speichern. Bitte unter „Bearbeiten erlaubt aus“ dein Netz mit anhaken."]);
    }

    // Backup der bisherigen Version
    $file = "$dir/netzplan.json";
    $oldJson = is_file($file) ? (string)@file_get_contents($file) : '';
    $bdir = "$dir/backups";
    if (!is_dir($bdir)) @mkdir($bdir, 0775, true);
    if (is_file($file)) {
        // als .php mit Abbruch am Anfang – so liefert der Webserver alte Stände nicht aus
        @file_put_contents("$bdir/netzplan-" . date('Ymd-His') . '.php', "<?php http_response_code(404); exit; ?>\n" . (string)@file_get_contents($file));
        $old = array_merge(glob("$bdir/netzplan-*.json") ?: [], glob("$bdir/netzplan-*.php") ?: []);
        usort($old, function ($a, $b) { return strcmp(basename($a), basename($b)); });
        while (count($old) > $KEEP_BACKUPS) @unlink(array_shift($old));
    }

    // Atomar schreiben: erst Temp-Datei, dann umbenennen
    if (!is_array($data['meta'] ?? null)) $data['meta'] = [];
    $data['meta']['rev'] = bin2hex(random_bytes(8));     // Kennung dieses Stands
    // Änderungsprotokoll in die Datenbank (neue Einträge mit dem Namen des Kontos); netzplan.json bleibt klein
    $data['log'] = np_plan_log_vom_browser(is_array($data['log'] ?? null) ? $data['log'] : [], (string)($konto['name'] ?? ''), is_array($bisher['log'] ?? null) ? $bisher['log'] : []);
    if (np_db()) {
        try { np_plan_log_eintragen($data['log']); $data['log'] = []; }
        catch (Throwable $e) { error_log('Netzplan: Protokoll nicht in der Datenbank: ' . $e->getMessage()); }
    }
    $json = json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $tmp = "$file.tmp";
    if (file_put_contents($tmp, $json, LOCK_EX) === false || !rename($tmp, $file)) {
        out(500, ['ok' => false, 'error' => 'Keine Schreibrechte im Netzplan-Ordner (Benutzer "http" braucht Schreibzugriff)']);
    }
    bilder_aufraeumen("$dir/bilder", $oldJson, $json);
    out(200, ['ok' => true, 'saved' => date('c'), 'rev' => $data['meta']['rev']]);
}

if ($action === 'upload') {
    recht('bearbeiten', 'einstellungen');
    $f = $_FILES['file'] ?? null;
    if (!$f || ($f['error'] ?? 1) !== UPLOAD_ERR_OK) out(400, ['ok' => false, 'error' => 'Kein Bild empfangen']);
    if ($f['size'] > $MAX_IMG_BYTES) out(413, ['ok' => false, 'error' => 'Bild zu groß']);
    $mime = (new finfo(FILEINFO_MIME_TYPE))->file($f['tmp_name']);
    $ext = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp', 'image/gif' => 'gif'][$mime] ?? null;
    if (!$ext) out(415, ['ok' => false, 'error' => 'Nur JPG, PNG, WebP oder GIF']);
    $idir = "$dir/bilder";
    if (!is_dir($idir)) @mkdir($idir, 0775, true);
    $name = date('Ymd-His') . '-' . bin2hex(random_bytes(4)) . ".$ext";
    if (!move_uploaded_file($f['tmp_name'], "$idir/$name")) {
        out(500, ['ok' => false, 'error' => 'Bild konnte nicht gespeichert werden (Schreibrechte für bilder/ prüfen)']);
    }
    out(200, ['ok' => true, 'path' => "bilder/$name"]);
}

// ---- Passwörter der Datenquellen (Fritzbox, UniFi …) ----------------------
// Liegen NICHT in netzplan.json, sondern in quellen-geheim.php. Die Datei beginnt mit einem PHP-Abbruch,
// wird sie im Browser aufgerufen, kommt also nichts heraus. Das Scan-Skript (root) liest sie direkt.
// Der Browser bekommt Passwörter nie zurück – nur, für welche Quellen eines gespeichert ist.
$SECRET_HEAD = "<?php http_response_code(404); exit; ?>\n";
// ---- Scan sofort anfordern (nach dem Anlegen oder Ändern einer Datenquelle) ----
if ($action === 'scanjetzt') {
    recht('bearbeiten', 'einstellungen');
    np_scan_anfordern();
    out(200, ['ok' => true]);
}
if ($action === 'secretlist') {
    recht('einstellungen', 'zugangsdaten');
    out(200, ['ok' => true, 'ids' => array_keys(secrets_load($SECRET_FILE))]);
}
if ($action === 'secret') {
    recht('zugangsdaten');
    np_bestaetigung_noetig();
    $in = json_decode((string)file_get_contents('php://input', false, null, 0, 10000), true);
    $id = is_array($in) ? (string)($in['id'] ?? '') : '';
    if (!preg_match('/^[A-Za-z0-9_-]{1,40}$/', $id)) out(400, ['ok' => false, 'error' => 'Ungültige Quelle']);
    $sec = secrets_load($SECRET_FILE);
    if (array_key_exists('password', $in) && is_string($in['password']) && $in['password'] !== '') {
        if (strlen($in['password']) > 500) out(400, ['ok' => false, 'error' => 'Passwort zu lang']);
        $sec[$id] = $in['password'];
    } else {
        unset($sec[$id]);
    }
    $tmp = "$SECRET_FILE.tmp";
    $old = umask(0077);
    $okw = file_put_contents($tmp, $SECRET_HEAD . json_encode((object)$sec, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), LOCK_EX) !== false && rename($tmp, $SECRET_FILE);
    umask($old);
    if (!$okw) out(500, ['ok' => false, 'error' => 'Passwort konnte nicht gespeichert werden (Schreibrechte)']);
    @chmod($SECRET_FILE, 0600);
    np_scan_anfordern();   // neue Zugangsdaten gleich ausprobieren
    out(200, ['ok' => true, 'ids' => array_keys($sec)]);
}

// ---- Backup anfordern: das Skript auf dem Server erledigt es beim nächsten Lauf ----
if ($action === 'backup') {
    recht('backup');
    $in = json_decode((string)file_get_contents('php://input', false, null, 0, 1000), true);
    $art = is_array($in) ? (string)($in['art'] ?? '') : '';
    if (!in_array($art, ['jetzt', 'test', 'wiederherstellen'], true)) out(400, ['ok' => false, 'error' => 'Unbekannte Backup-Aktion']);
    $anfrage = ['art' => $art, 'zeit' => time()];
    if ($art === 'wiederherstellen') {
        np_bestaetigung_noetig();
        $datei = (string)($in['datei'] ?? '');
        $teile = array_values(array_intersect(['plan', 'bilder', 'geheim', 'programm'], is_array($in['teile'] ?? null) ? $in['teile'] : []));
        if (!preg_match('/^netzplan-backup-\d{8}-\d{6}\.tar\.gz$/', $datei)) out(400, ['ok' => false, 'error' => 'Ungültige Sicherung']);
        if (!$teile) out(400, ['ok' => false, 'error' => 'Nichts zum Wiederherstellen ausgewählt']);
        // Konten/Zugangsdaten und Programm zurückholen kann Rechte verschaffen (alte Konten, alte Programmstände) – nur Admins
        if (array_intersect($teile, ['geheim', 'programm']) && empty($konto['admin'])) out(403, ['ok' => false, 'error' => 'Konten, Zugangsdaten und Programm darf nur ein Admin wiederherstellen.']);
        $anfrage['datei'] = $datei; $anfrage['teile'] = $teile;
    }
    if (file_put_contents("$dir/backup-anfrage.json", json_encode($anfrage)) === false) {
        out(500, ['ok' => false, 'error' => 'Anforderung konnte nicht gespeichert werden (Schreibrechte)']);
    }
    out(200, ['ok' => true]);
}

out(400, ['ok' => false, 'error' => 'Unbekannte Aktion']);
