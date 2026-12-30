<?php
/**
 * Testumgebung für die automatischen Tests (GitHub Actions, tests/ui_test.py): legt in einem KOPIERTEN Netzplan-Ordner
 * ein Test-Konto, eine angemeldete Sitzung, einen Beispielplan und Scan-Daten an. Nie im echten Netzplan ausführen.
 *   php tests/vorbereiten.php <ordner>
 */
declare(strict_types=1);
$o = rtrim($argv[1] ?? '', '/');
if ($o === '' || !is_dir($o) || is_file("$o/daten/konten.php")) { fwrite(STDERR, "Ordner fehlt oder hat schon Konten – abgebrochen.\n"); exit(1); }
$kopf = "<?php http_response_code(404); exit; ?>\n";
@mkdir("$o/daten/sitzungen", 0770, true);
$jetzt = time();
file_put_contents("$o/daten/konten.php", $kopf . json_encode(['konten' => [[
    'id' => 'k_test', 'name' => 'test', 'hash' => password_hash('Test#Netzplan42', PASSWORD_DEFAULT), 'admin' => true, 'rechte' => [],
    'totps' => [['id' => 't1', 'secret' => 'JBSWY3DPEHPK3PXP', 'name' => 'Test', 'erstellt' => $jetzt, 'zuletzt' => 0, 'zaehler' => 0]],
    'erstellt' => $jetzt, 'version' => 1, 'merken' => []]]], JSON_PRETTY_PRINT));
file_put_contents("$o/daten/einrichtung.php", $kopf . json_encode(['aktiv' => false, 'fertig' => $jetzt, 'netze' => ['192.168.1.0/24']]));
// angemeldete Sitzung (Cookie netzplan_sitzung=testsitzung0123456789, Sicherheits-Token abc123)
file_put_contents("$o/daten/sitzungen/sess_testsitzung0123456789",
    'np_konto|' . serialize('k_test') . 'np_aktiv|' . serialize($jetzt) . 'np_version|' . serialize(1) . 'csrf|' . serialize('abc123'));
$plan = ['version' => 1, 'meta' => ['title' => 'Testnetz', 'rev' => 'r1', 'backup' => ['ziel' => '/tmp/np-sicherung', 'taeglich' => true, 'stunde' => 3, 'behalten' => 7]],
    'nets' => [['id' => 'net1', 'name' => 'Heimnetz', 'subnet' => '192.168.1.0/24', 'gw' => '192.168.1.1', 'color' => '#3b82f6']],
    'devices' => [['id' => 'inet', 'name' => 'Internet', 'type' => 'internet', 'pos' => ['x' => 400, 'y' => 60]],
                  ['id' => 'router', 'name' => 'Router', 'type' => 'router', 'ip' => '192.168.1.1', 'mac' => 'aa:00:00:00:00:01', 'pos' => ['x' => 400, 'y' => 180]],
                  ['id' => 'nas', 'name' => 'NAS', 'type' => 'nas', 'ip' => '192.168.1.10', 'mac' => '00:11:32:00:00:10', 'offlineMelden' => true, 'pos' => ['x' => 400, 'y' => 300]]],
    'links' => [['id' => 'l1', 'from' => 'inet', 'to' => 'router', 'kind' => 'lan'], ['id' => 'l2', 'from' => 'router', 'to' => 'nas', 'kind' => 'lan']],
    'floors' => [], 'sites' => [], 'log' => []];
file_put_contents("$o/netzplan.json", json_encode($plan, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
file_put_contents("$o/scan.json", str_replace('\\t', "\t", json_encode(['zeit' => $jetzt - 60, 'abstand' => 10, 'abstand_einstellbar' => true, 'dauer' => 12, 'ordner' => $o,
    'python' => true, 'pflege' => true, 'erkennung' => ['fping', 'arp-scan'], 'netze' => ['192.168.1.0/24'], 'quellen' => [], 'geraeteinfo' => [],
    'online' => [['ip' => '192.168.1.1', 'mac' => 'aa:00:00:00:00:01', 'name' => 'router', 'hersteller' => '', 'ping' => 1],
                 ['ip' => '192.168.1.57', 'mac' => '3c:22:fb:00:00:57', 'name' => "Handy\tmit Tab", 'hersteller' => 'Apple', 'ping' => 0]],
    'bekannt' => [['ip' => '192.168.1.80', 'mac' => '3c:22:fb:00:00:80', 'name' => 'alt', 'hersteller' => '', 'zuerst' => $jetzt - 9000, 'zuletzt' => $jetzt - 7200]]],
    JSON_UNESCAPED_UNICODE)));   // echter Tabulator im Namen: prüft, dass daten.php kaputtes JSON repariert
file_put_contents("$o/daten/verlauf.php", $kopf . json_encode(['v' => 1, 'start' => $jetzt - 8 * 86400, 'letzter' => $jetzt,
    'geraete' => ['00:11:32:00:00:10' => ['w' => [[$jetzt - 8 * 86400, 1], [$jetzt - 2 * 86400, 0], [$jetzt - 2 * 86400 + 3600, 1]], 'z' => $jetzt]]]));
echo "Testumgebung in $o angelegt.\n";
