<?php
/**
 * Baut die Installer-Datei aus dem Netzplan-Ordner (wie „Installer herunterladen“ im Netzplan).
 *   php tools/installer_bauen.php [ZIELDATEI]      Standard: dist/netzplan-installer.php
 */
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
$d = dirname(__DIR__);
chdir($d);
require $d . '/_konto.php';
require $d . '/_paket.php';
$ziel = $argv[1] ?? "$d/dist/netzplan-installer.php";
$v = np_version();
$vorlage = (string)file_get_contents("$d/tools/installer-vorlage.php");
$dateien = []; $sha = [];
foreach (np_programm_dateien() as $rel) { $i = (string)file_get_contents("$d/$rel"); $dateien[$rel] = base64_encode($i); $sha[$rel] = hash('sha256', $i); }
$kopf = strtr(substr($vorlage, 0, strrpos($vorlage, '__HALT_COMPILER();') + 18), ['{{VERSION}}' => $v['version'], '{{DATUM}}' => $v['datum']]);
@mkdir(dirname($ziel), 0775, true);
file_put_contents($ziel, $kopf . "\n" . json_encode(['version' => $v['version'], 'datum' => $v['datum'], 'aenderungen' => $v['aenderungen'], 'kodierung' => 'roh', 'gebaut' => date('c'), 'dateien' => $dateien, 'sha256' => $sha], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
echo "Installer {$v['version']}: $ziel (" . round(filesize($ziel) / 1048576, 1) . " MB, " . count($dateien) . " Dateien)\n";
