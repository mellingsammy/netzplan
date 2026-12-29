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
$inst = np_installer_text();
@mkdir(dirname($ziel), 0775, true);
file_put_contents($ziel, $inst);
echo "Installer {$v['version']}: $ziel (" . round(filesize($ziel) / 1048576, 1) . " MB, " . count(np_programm_dateien()) . " Dateien)\n";
/* dazu die Installationshilfe zum Doppelklicken (enthält denselben Installer) */
$hilfe = dirname($ziel) . '/Netzplan-Installation.html';
file_put_contents($hilfe, np_installhilfe_html($inst));
echo "Installationshilfe: $hilfe (" . round(filesize($hilfe) / 1048576, 1) . " MB)\n";
