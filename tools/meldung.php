<?php
/**
 * Netzplan – Meldungen aus dem Netzwerk-Scan per Mail verschicken (nur Kommandozeile, aufgerufen von tools/scan.py).
 *   php tools/meldung.php '[{"art":"netz_neu",…},{"art":"offline",…},{"art":"online",…}]'
 * Ob überhaupt gemeldet wird, steht unter ⚙ Benachrichtigungen (bei_netz_neu, bei_offline, bei_stoerung); die Texte sind dort bearbeitbar.
 */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require dirname(__DIR__) . '/_konto.php';

$raus = [];   // Störungen, deren Mail wirklich verschickt wurde – der Scan holt die übrigen später nach
$ev = json_decode((string)($argv[1] ?? '[]'), true);
if (!is_array($ev)) exit(1);
$zeit = fn($t) => (new DateTime('@' . (int)$t))->setTimezone(new DateTimeZone(ini_get('date.timezone') ?: 'Europe/Berlin'))->format('d.m.Y H:i');
$dauer = function (int $s): string { $m = intdiv(max(0, $s), 60); return $m < 60 ? "$m Minuten" : ($m < 1440 ? intdiv($m, 60) . ' Std. ' . ($m % 60) . ' Min.' : intdiv($m, 1440) . ' Tage ' . intdiv($m % 1440, 60) . ' Std.'); };
foreach ($ev as $e) {
    if (!is_array($e)) continue;
    $art = (string)($e['art'] ?? '');
    if ($art === 'netz_neu') {
        $l = array_map(fn($g) => trim(($g['name'] ?? '') !== '' ? $g['name'] . ' – ' : '') . ($g['ip'] ?? '') . (($g['mac'] ?? '') !== '' ? ' (' . $g['mac'] . ')' : ''), (array)($e['geraete'] ?? []));
        np_hinweis('bei_netz_neu', 'netz_neu', [], ['anzahl' => (string)(int)($e['anzahl'] ?? count($l)), 'geraete' => implode("\n", $l), 'zeitpunkt' => np_mail_zeit()]);
    } elseif ($art === 'offline') {
        np_hinweis('bei_offline', 'geraet_offline', [], ['geraet' => (string)($e['geraet'] ?? ''), 'ip' => (string)($e['ip'] ?? ''), 'seit' => $zeit($e['seit'] ?? time())]);
    } elseif ($art === 'online') {
        np_hinweis('bei_offline', 'geraet_online', [], ['geraet' => (string)($e['geraet'] ?? ''), 'ip' => (string)($e['ip'] ?? ''),
            'dauer' => $dauer((int)($e['zurueck'] ?? time()) - (int)($e['weg'] ?? time())), 'zeitpunkt' => np_mail_zeit()]);
    } elseif ($art === 'stoerung') {
        $gut = (int)($e['zuletzt'] ?? 0); $ablauf = (int)($e['ablauf'] ?? 0);
        if (np_hinweis('bei_stoerung', 'stoerung', [], ['bereich' => (string)($e['bereich'] ?? ''), 'fehler' => (string)($e['fehler'] ?? ''), 'beginn' => $zeit($e['seit'] ?? time()),
            'zuletzt' => $gut ? $zeit($gut) : '', 'ablauf' => $ablauf ? $zeit($ablauf) : ''])) $raus[] = (string)($e['schluessel'] ?? '');
    } elseif ($art === 'stoerung_ende') {
        if (np_hinweis('bei_stoerung', 'stoerung_ende', [], ['bereich' => (string)($e['bereich'] ?? ''),
            'stoerdauer' => $dauer((int)($e['zurueck'] ?? time()) - (int)($e['seit'] ?? time())), 'zeitpunkt' => $zeit($e['zurueck'] ?? time())])) $raus[] = (string)($e['schluessel'] ?? '');
    }
}
echo json_encode($raus), "\n";
