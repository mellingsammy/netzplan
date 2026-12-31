<?php
/**
 * Netzplan – Dateien zum Mitnehmen (nur Admin).
 *   paket.php?installer&t=CSRF         → netzplan-installer-VERSION.php (Programm ohne Daten)
 *   POST paket.php?pruefen             → fragt die Bestätigung (Passkey/Code) ab, bevor eine Sicherung geladen wird
 *   paket.php?sicherung&t=CSRF[&geheim=1] → netzplan-backup-DATUM.tar.gz (Plan, Bilder, Konten, Einstellungen [+ Passwörter
 *                                         der Datenquellen]) – zum Einspielen im Einrichtungsassistenten auf einem neuen Server
 * Gebaut wird jedes Mal frisch aus den Dateien, die gerade laufen – so ist der Installer immer aktuell.
 */
declare(strict_types=1);
require __DIR__ . '/_konto.php';
require __DIR__ . '/_paket.php';

$ich = np_aktuell();
$admin = !empty($ich['admin']);
/* Recht „Updates“: suchen, von GitHub einspielen, automatisch aktualisieren. Alles andere hier bleibt Admins vorbehalten –
   eine eigene Installer-Datei einspielen hieße beliebigen Programmcode auf den Server bringen, und Sicherungen enthalten Konten. */
if (!$ich || np_qr_ist_sitzung() || (!$admin && !np_darf($ich, 'update'))) { http_response_code(403); exit('Dafür fehlt dir das Recht.'); }
/* Update über die Einstellungen: Installer-Datei hochladen → prüfen → anzeigen → einspielen (die Datei wird nie ausgeführt) */
$warteDatei = __DIR__ . '/daten/update-wartet.dat';
/* Automatisch aktualisieren: Einstellung und Stand (das Einspielen macht tools/auto_update.py mit dem Scan) */
if (isset($_GET['auto'])) {
    header('Content-Type: application/json; charset=utf-8');
    if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
        if (!np_csrf_ok($_SERVER['HTTP_X_CSRF_TOKEN'] ?? null)) { http_response_code(403); exit('{"ok":false,"error":"Sicherheits-Token fehlt"}'); }
        $in = json_decode((string)file_get_contents('php://input'), true) ?: [];
        $neu = ['auto' => !empty($in['auto']), 'stunde' => max(0, min(23, (int)($in['stunde'] ?? 4)))] + array_intersect_key(np_lesen('update', []), ['uebersprungen' => 1]);
        if ($neu['auto']) np_bestaetigung_noetig();
        np_speichern('update', $neu);
        np_protokoll($ich['name'], 'Automatische Updates ' . ($neu['auto'] ? 'an (täglich ' . $neu['stunde'] . ' Uhr)' : 'aus'), true);
    }
    echo json_encode(['ok' => true, 'cfg' => array_merge(['auto' => false, 'stunde' => 4], np_lesen('update', [])), 'status' => np_lesen('update-status', [])], JSON_UNESCAPED_UNICODE);
    exit;
}
/* Nach Updates suchen (GitHub) und von dort einspielen */
if (isset($_GET['update_suchen'])) {
    header('Content-Type: application/json; charset=utf-8');
    try { $i = np_update_info(); $alt = np_version()['version'];
        $v = version_compare($i['version'], $alt);
        echo json_encode(['ok' => true, 'installiert' => $alt, 'neu' => $i, 'vergleich' => $v, 'tests' => $v > 0 ? np_tests_stand(np_update_quelle()) : ''], JSON_UNESCAPED_UNICODE); }
    catch (Throwable $ex) { http_response_code(502); echo json_encode(['ok' => false, 'error' => $ex->getMessage()], JSON_UNESCAPED_UNICODE); }
    exit;
}
if (isset($_GET['update_github'])) {
    header('Content-Type: application/json; charset=utf-8');
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST' || !np_csrf_ok($_SERVER['HTTP_X_CSRF_TOKEN'] ?? null)) { http_response_code(403); exit('{"ok":false,"error":"Sicherheits-Token fehlt – bitte die Seite neu laden."}'); }
    np_bestaetigung_noetig();
    try {
        [$info, $neu] = np_installer_lesen(np_url_laden(np_update_quelle() . '/dist/netzplan-installer.php'));
        $alt = np_version()['version'];
        if (version_compare($info['version'], $alt) <= 0) throw new Exception("Auf GitHub liegt Version {$info['version']} – installiert ist schon $alt.");
        $sicherung = np_update_einspielen($neu, $info['version']);
        np_protokoll($ich['name'], 'Update auf Version ' . $info['version'] . " (vorher $alt) von GitHub", true);
        echo json_encode(['ok' => true, 'version' => $info['version'], 'sicherung' => $sicherung], JSON_UNESCAPED_UNICODE);
    } catch (Throwable $ex) { http_response_code(400); echo json_encode(['ok' => false, 'error' => $ex->getMessage()], JSON_UNESCAPED_UNICODE); }
    exit;
}
if (!$admin) { http_response_code(403); exit('Nur für Admins.'); }
/* Zurück zu einer früheren Version (Sicherungen des Programms in backups/) */
if (isset($_GET['zurueck'])) {
    header('Content-Type: application/json; charset=utf-8'); header('Cache-Control: no-store');
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') { echo json_encode(['ok' => true, 'versionen' => np_programm_sicherungen()], JSON_UNESCAPED_UNICODE); exit; }
    if (!np_csrf_ok($_SERVER['HTTP_X_CSRF_TOKEN'] ?? null)) { http_response_code(403); exit('{"ok":false,"error":"Sicherheits-Token fehlt – bitte die Seite neu laden."}'); }
    np_bestaetigung_noetig();
    try {
        $in = json_decode((string)file_get_contents('php://input', false, null, 0, 1000), true);
        $datei = is_array($in) ? (string)($in['datei'] ?? '') : '';
        if (!in_array($datei, array_column(np_programm_sicherungen(), 'datei'), true)) throw new Exception('Diese frühere Version gibt es nicht mehr.');
        [$ziel, $neu] = np_programm_sicherung_lesen($datei);
        $alt = np_version()['version'];
        np_aendern('update', function (&$d) use ($alt) { $d['uebersprungen'] = $alt; return true; }, []);
        $sicherung = np_update_einspielen($neu, $ziel);
        np_protokoll($ich['name'], "Zurück auf Version $ziel (vorher $alt)", true);
        echo json_encode(['ok' => true, 'version' => $ziel, 'sicherung' => $sicherung], JSON_UNESCAPED_UNICODE);
    } catch (Throwable $ex) { http_response_code(400); echo json_encode(['ok' => false, 'error' => $ex->getMessage()], JSON_UNESCAPED_UNICODE); }
    exit;
}
if (isset($_GET['update_pruefen']) || isset($_GET['update_ausfuehren'])) {
    header('Content-Type: application/json; charset=utf-8');
    $antwort = function (int $code, array $d) { http_response_code($code); echo json_encode($d, JSON_UNESCAPED_UNICODE); exit; };
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST' || !np_csrf_ok($_SERVER['HTTP_X_CSRF_TOKEN'] ?? null)) $antwort(403, ['ok' => false, 'error' => 'Sicherheits-Token fehlt – bitte die Seite neu laden.']);
    np_bestaetigung_noetig();
    try {
        if (isset($_GET['update_pruefen'])) {
            $f = $_FILES['datei'] ?? null;
            if (!$f || ($f['error'] ?? 1) !== UPLOAD_ERR_OK) throw new Exception(in_array($f['error'] ?? 0, [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true) ? 'Die Datei ist größer, als der Webserver annimmt (' . ini_get('upload_max_filesize') . '). Lege sie stattdessen in den Netzplan-Ordner und rufe sie im Browser auf.' : 'Keine Datei angekommen.');
            [$info, $neu] = np_installer_lesen((string)file_get_contents($f['tmp_name']));
            if (!move_uploaded_file($f['tmp_name'], $warteDatei)) throw new Exception('Die Datei ließ sich auf dem Server nicht ablegen (Schreibrechte im Ordner daten).');
            $alt = np_version()['version'];
            $antwort(200, ['ok' => true, 'version' => $info['version'], 'datum' => (string)($info['datum'] ?? ''), 'aenderungen' => array_values((array)($info['aenderungen'] ?? [])),
                'installiert' => $alt, 'vergleich' => version_compare($info['version'], $alt), 'dateien' => count($neu)]);
        }
        if (!is_file($warteDatei) || time() - filemtime($warteDatei) > 1800) throw new Exception('Bitte die Installer-Datei noch einmal auswählen.');
        [$info, $neu] = np_installer_lesen((string)file_get_contents($warteDatei));
        $alt = np_version()['version'];
        $sicherung = np_update_einspielen($neu, $info['version']);
        @unlink($warteDatei);
        np_protokoll($ich['name'], 'Update auf Version ' . $info['version'] . " (vorher $alt) über die Einstellungen", true);
        $antwort(200, ['ok' => true, 'version' => $info['version'], 'sicherung' => $sicherung]);
    } catch (Throwable $ex) { $antwort(400, ['ok' => false, 'error' => $ex->getMessage()]); }
}

if (isset($_GET['pruefen'])) {   // vorab: Bestätigung holen (der Browser zeigt dafür den üblichen Dialog)
    if (!np_csrf_ok($_SERVER['HTTP_X_CSRF_TOKEN'] ?? null)) { http_response_code(403); exit; }
    np_bestaetigung_noetig();
    header('Content-Type: application/json'); exit('{"ok":true}');
}
if (!np_csrf_ok($_GET['t'] ?? null)) { http_response_code(403); exit('Sicherheits-Token fehlt – bitte die Seite neu laden.'); }

if (isset($_GET['sicherung'])) {
    if (!np_bestaetigt()) { http_response_code(403); exit('Bitte zuerst bestätigen, dass du es bist (im Netzplan auf „Sicherung herunterladen“ klicken).'); }
    $geheim = !empty($_GET['geheim']);
    $tar = np_tar_bauen(np_sicherung_dateien($geheim));
    $gz = function_exists('gzencode');
    np_protokoll($ich['name'], 'Sicherung heruntergeladen' . ($geheim ? ' (mit Passwörtern der Datenquellen)' : ''), true);
    header('Content-Type: application/octet-stream');
    header('Content-Disposition: attachment; filename="netzplan-backup-' . date('Ymd-His') . ($gz ? '.tar.gz' : '.tar') . '"');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo $gz ? gzencode($tar, 6) : $tar;
    exit;
}

$v = np_version();
try { $inst = np_installer_text(); } catch (RuntimeException $e) { http_response_code(500); exit($e->getMessage()); }
$hilfe = isset($_GET['installhilfe']);
if ($hilfe) { try { $inst = np_installhilfe_html($inst); } catch (RuntimeException $e) { http_response_code(500); exit($e->getMessage()); } }
np_protokoll($ich['name'], ($hilfe ? 'Installationshilfe ' : 'Installer ') . $v['version'] . ' heruntergeladen', true);
$vs = preg_replace('/[^0-9A-Za-z.-]/', '', $v['version']);
$name = $hilfe ? "Netzplan-Installation-$vs.html" : "netzplan-installer-$vs.php";
header('Content-Type: application/octet-stream');
header('Content-Disposition: attachment; filename="' . $name . '"');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
echo $inst;
