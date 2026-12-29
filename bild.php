<?php
/**
 * Netzplan – Bilder (Gerätefotos, Grundrisse, Logo) nur nach Anmeldung ausliefern.
 * Der Ordner bilder/ ist per .htaccess gesperrt; die Oberfläche lädt Bilder über bild.php?f=NAME.
 */
declare(strict_types=1);
require __DIR__ . '/_konto.php';

$f = (string)($_GET['f'] ?? '');
if (!np_aktuell(false)) {   // ohne Anmeldung nur das Logo (für die Anmeldeseite)
    $plan = json_decode((string)@file_get_contents(__DIR__ . '/netzplan.json'), true);
    if (!is_array($plan) || ($plan['meta']['logo']['src'] ?? '') !== "bilder/$f") { http_response_code(401); exit; }
}
if (!preg_match('/^[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.(jpe?g|png|webp|gif)$/i', $f, $m) || !is_file(__DIR__ . "/bilder/$f")) { http_response_code(404); exit; }
$typ = ['jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp', 'gif' => 'image/gif'][strtolower($m[1])];
header('Content-Type: ' . $typ);
header('X-Content-Type-Options: nosniff');
header('Cache-Control: private, max-age=86400');   // Dateinamen ändern sich bei jedem neuen Bild – Zwischenspeichern ist unbedenklich
header('Content-Length: ' . filesize(__DIR__ . "/bilder/$f"));
readfile(__DIR__ . "/bilder/$f");
