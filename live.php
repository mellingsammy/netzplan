<?php
/**
 * Netzplan – Live-Meldungen an offene Fenster (Server-Sent Events): sagt Bescheid, sobald sich etwas geändert hat,
 * statt dass die Seite alle 20–60 Sekunden nachfragt.
 *   plan      jemand hat gespeichert (netzplan.json)
 *   scan      neues Scan-Ergebnis (scan.json)
 *   backup    Sicherung, Test oder Wiederherstellen fertig (backup-status.json)
 *   verlauf   Online-Verlauf aktualisiert (nur noch ohne Datenbank: daten/verlauf.php; sonst kommt er mit „scan“)
 *   anwesend  jemand hat das Bearbeiten begonnen oder beendet (daten/anwesend.php)
 * Eine Verbindung läuft knapp eine Minute, dann verbindet sich der Browser von selbst neu (EventSource).
 */
declare(strict_types=1);
require __DIR__ . '/_konto.php';

np_api('ansehen', false);          // angemeldet? (zählt nicht als Aktivität)
session_write_close();             // Sitzung freigeben – sonst warten alle anderen Anfragen dieses Browsers
@set_time_limit(70);
ignore_user_abort(false);
header('Content-Type: text/event-stream; charset=utf-8');
header('Cache-Control: no-store');
header('X-Accel-Buffering: no');   // Reverse Proxy (nginx): nicht zwischenspeichern
if (function_exists('apache_setenv')) @apache_setenv('no-gzip', '1');
while (ob_get_level() > 0) ob_end_flush();

$d = np_daten_dir();
$dateien = ['plan' => __DIR__ . '/netzplan.json', 'scan' => __DIR__ . '/scan.json', 'backup' => __DIR__ . '/backup-status.json',
            'verlauf' => "$d/verlauf.php", 'anwesend' => "$d/anwesend.php"];
$stand = function () use ($dateien) { clearstatcache(); $s = []; foreach ($dateien as $k => $p) $s[$k] = @filemtime($p) ?: 0; return $s; };
$alt = $stand();
echo "retry: 2000\n\n"; flush();
$ende = time() + 55; $ping = time();
while (time() < $ende && !connection_aborted()) {
    usleep(700000);
    $neu = $stand();
    foreach ($neu as $k => $t) if ($t !== $alt[$k]) { echo "event: aenderung\ndata: $k\n\n"; }
    $alt = $neu;
    if (time() - $ping >= 15) { echo ": ping\n\n"; $ping = time(); }   // Verbindung offen halten
    flush();
}
