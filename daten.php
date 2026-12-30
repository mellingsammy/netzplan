<?php
/**
 * Netzplan – liefert die Daten nur nach Anmeldung (die Dateien selbst sind per .htaccess gesperrt).
 *   daten.php?was=plan    netzplan.json
 *   daten.php?was=scan    scan.json (Ergebnis des Netzwerk-Scans)
 *   daten.php?was=backup  backup-status.json
 *   daten.php?was=verlauf Online-Verlauf je Gerät (Datenbank, sonst daten/verlauf.php)
 *   daten.php?was=log[&vor=ZEIT]  Änderungen am Plan, neueste 500 (bzw. die davor)
 * Abfragen mit Kopfzeile „X-NP-Hintergrund: 1“ (regelmäßiges Nachladen) zählen nicht als Aktivität.
 */
declare(strict_types=1);
require __DIR__ . '/_konto.php';

np_api('ansehen', empty($_SERVER['HTTP_X_NP_HINTERGRUND']));
if (($_GET['was'] ?? '') === 'verlauf') {   // Online-Verlauf je Gerät (tools/scan.py), liegt geschützt in daten/
    $v = np_verlauf_holen() ?? np_lesen('verlauf', null);
    if ($v === null) { http_response_code(404); echo json_encode(['ok' => false, 'error' => 'Noch nicht vorhanden']); exit; }
    echo json_encode($v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES); exit;
}
if (($_GET['was'] ?? '') === 'log') {   // Änderungen am Plan (Protokolle → Änderungen am Plan)
    $vor = (string)($_GET['vor'] ?? '');
    if ($vor !== '' && !preg_match('/^[0-9T:.\-Z]{10,30}$/', $vor)) { http_response_code(400); echo '{"ok":false}'; exit; }
    if (!np_db()) { $p = json_decode((string)@file_get_contents(__DIR__ . '/netzplan.json'), true); echo json_encode(['ok' => true, 'db' => false, 'log' => array_values((array)($p['log'] ?? []))], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES); exit; }
    $l = np_plan_log_holen(501, $vor);
    $mehr = count($l) > 500; if ($mehr) array_shift($l);
    echo json_encode(['ok' => true, 'db' => true, 'log' => $l, 'mehr' => $mehr], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES); exit;
}
$datei = ['plan' => 'netzplan.json', 'scan' => 'scan.json', 'backup' => 'backup-status.json'][$_GET['was'] ?? ''] ?? null;
if (!$datei) { http_response_code(400); echo json_encode(['ok' => false, 'error' => 'Unbekannte Daten']); exit; }
$p = __DIR__ . '/' . $datei;
if (!is_file($p)) { http_response_code(404); echo json_encode(['ok' => false, 'error' => 'Noch nicht vorhanden']); exit; }
$roh = (string)@file_get_contents($p);
/* Kaputtes JSON (z. B. Steuerzeichen in einem Gerätenamen) nicht an den Browser geben – sonst zeigt er „Scan läuft nicht“ */
if ($roh !== '' && json_decode($roh) === null && json_last_error() !== JSON_ERROR_NONE) {
    $roh = (string)preg_replace('/[\x00-\x1F]/', ' ', $roh);   // Steuerzeichen (auch Tab/Zeilenumbruch in Texten) → Leerzeichen
    $d = json_decode($roh, true, 512, JSON_INVALID_UTF8_SUBSTITUTE);
    if (!is_array($d)) { http_response_code(503); echo json_encode(['ok' => false, 'error' => 'Datei wird gerade geschrieben']); exit; }
    $roh = json_encode($d, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
}
/* Plan: Änderungsprotokoll kommt aus der Datenbank (die letzten 100; alles unter Protokolle) */
if ($datei === 'netzplan.json' && np_db()) {
    $d = json_decode($roh, true);
    if (is_array($d) && ($m = np_plan_mit_log($p, $d)) !== null) $roh = json_encode($m, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
}
echo $roh;
