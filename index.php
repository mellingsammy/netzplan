<?php
/**
 * Netzplan – Einstieg: nur nach Anmeldung. Liefert die Oberfläche (oberflaeche.html) mit den Angaben zum
 * angemeldeten Konto (Name, Rechte, Sicherheits-Token für Änderungen).
 */
declare(strict_types=1);
require __DIR__ . '/_konto.php';
require __DIR__ . '/_passkey.php';
require __DIR__ . '/_paket.php';
if (function_exists('np_nach_update')) np_nach_update();   // fehlt nur, wenn PHP kurz nach einem Update noch die alte Datei zwischengespeichert hat

$k = np_aktuell();
$einrichtung = np_lesen('einrichtung', []);
if (!$k && ($_GET['ansicht'] ?? '') === 'werkzeuge') setcookie('np_ansicht', 'werkzeuge', ['expires' => time() + 300, 'path' => np_pfad(), 'secure' => np_https(), 'samesite' => 'Lax']);   // App-Verknüpfung: nach dem Anmelden dorthin
if (!$k) { header('Location: ' . (!empty($einrichtung['aktiv']) && !np_konten() ? 'einrichten.php' : 'anmelden.php')); exit; }
// Neue Installation: erst den Einrichtungsassistenten zu Ende führen (nur Admins)
if (!empty($einrichtung['aktiv']) && !empty($k['admin'])) { header('Location: einrichten.php'); exit; }
// Am Handy einen QR-Code gescannt und dafür erst angemeldet → zurück zur Bestätigung
if (is_string($_SESSION['qr_nach_login'] ?? null)) { $c = $_SESSION['qr_nach_login']; unset($_SESSION['qr_nach_login']); if (np_qr_code_ok($c)) { header('Location: qr.php?c=' . $c); exit; } }

if (function_exists('np_adresse_merken')) np_adresse_merken();   // für Mails aus dem Netzwerk-Scan
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
header('X-Frame-Options: DENY');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');

$info = np_konto_info($k) + ['csrf' => np_csrf(), 'gemerkt' => $_SESSION['np_gemerkt'] ?? '', 'idle' => np_qr_ist_sitzung() ? NP_QR_IDLE : NP_IDLE, 'passkey' => pk_moeglich(), 'host' => pk_host(), 'pkAnzahl' => count($k['passkeys'] ?? []), 'version' => np_version()['version'], 'qr' => np_qr_ist_sitzung() ? (int)(np_qr_daten()['sitzungen'][$_SESSION['np_qr']]['start'] ?? time()) + NP_QR_MAX : 0];
$html = (string)file_get_contents(__DIR__ . '/oberflaeche.html');
$js = '<script>window.NP_KONTO=' . json_encode($info, JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT) . ';</script>';
// Tab-Symbol gleich richtig setzen (sonst blitzt kurz das Standard-Symbol auf)
if ($fav = np_favicon()) $html = preg_replace_callback('~<link rel="icon" type="([^"]+)"( sizes="[^"]*")? href="([^"]+)">~', fn($m) =>
    '<link rel="icon"' . $m[2] . ' href="' . htmlspecialchars($fav, ENT_QUOTES) . '" data-orig="' . htmlspecialchars($m[3] . '|' . $m[1], ENT_QUOTES) . '">', $html) ?? $html;
$pos = strpos($html, '<script src=');
echo $pos === false ? str_replace('</body>', $js . '</body>', $html) : substr($html, 0, $pos) . $js . "\n" . substr($html, $pos);
