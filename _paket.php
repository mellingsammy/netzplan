<?php
/**
 * Netzplan – was ist Programm, was sind Daten? Grundlage für Installer, Update und Einrichtung.
 *
 * Programm (kommt mit dem Installer, wird beim Update ersetzt): PHP-Dateien, js/, css/, lib/, tools/ (Skripte und
 * Herstellerliste), oberflaeche.html, index.html, LIESMICH.md, version.json.
 * Daten (bleiben immer, gehen nie in den Installer): netzplan.json, scan.json, daten/ (Konten, Sitzungen, Mail …),
 * bilder/, backups/, quellen-geheim.php, quellen-rohdaten.php, tools/seen.tsv, backup-*.json.
 * Die .htaccess im Hauptordner gehört zu keinem von beiden: Sie wird aus den Zugriffsnetzen erzeugt
 * (Einrichtungsassistent bzw. bestehende Freigaben) – nie fest auf ein bestimmtes Netz.
 */
declare(strict_types=1);

function np_version(): array {
    $v = json_decode((string)@file_get_contents(__DIR__ . '/version.json'), true);
    return is_array($v) ? $v + ['version' => '0', 'datum' => '', 'aenderungen' => []] : ['version' => '0', 'datum' => '', 'aenderungen' => []];
}

/** Alle Programmdateien relativ zum Netzplan-Ordner, sortiert */
function np_programm_dateien(string $basis = __DIR__): array {
    $daten_wurzel = ['netzplan.json', 'scan.json', 'quellen-geheim.php', 'quellen-rohdaten.php', 'backup-status.json', 'backup-anfrage.json'];
    $l = [];
    foreach (scandir($basis) ?: [] as $f) {
        if (!is_file("$basis/$f") || in_array($f, $daten_wurzel, true)) continue;
        if (preg_match('/^netzplan-installer-.*\.php$/', $f)) continue;           // liegengebliebener Installer
        if (preg_match('/\.(php|html|md|svg|png|ico|webmanifest)$/', $f) || $f === 'version.json') $l[] = $f;
    }
    foreach (['js', 'css', 'lib', 'tools'] as $ordner) {
        if (!is_dir("$basis/$ordner")) continue;
        $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator("$basis/$ordner", FilesystemIterator::SKIP_DOTS));
        foreach ($it as $d) {
            if (!$d->isFile()) continue;
            $rel = substr($d->getPathname(), strlen($basis) + 1);
            $rel = str_replace('\\', '/', $rel);
            if (str_contains($rel, '__pycache__') || preg_match('#(^|/)(seen\.tsv|.*\.(pyc|tmp|lock|log))$#', $rel)) continue;
            $l[] = $rel;
        }
    }
    $l = array_values(array_unique($l));
    sort($l, SORT_STRING);
    return $l;
}

/* ---------- Zugriffsschutz (.htaccess) ---------- */
const NP_NETZE_PRIVAT = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'];

/** Aus welchen Netzen der Netzplan erreichbar ist: aus der Einrichtung, sonst aus der vorhandenen .htaccess */
function np_zugriff_netze(string $basis = __DIR__): array {
    $e = np_lesen('einrichtung', []);
    if (!empty($e['netze']) && is_array($e['netze'])) return array_values(array_filter($e['netze'], 'np_cidr_ok'));
    $h = (string)@file_get_contents("$basis/.htaccess");
    preg_match_all('/^\s*Require ip ([0-9a-fA-F:.\/]+)\s*$/m', $h, $m);
    $l = array_values(array_filter($m[1] ?? [], fn($x) => !in_array($x, ['127.0.0.1', '::1'], true) && np_cidr_ok($x)));
    return $l ?: NP_NETZE_PRIVAT;
}
function np_cidr_ok($c): bool {
    if (!is_string($c) || !preg_match('#^([0-9.]+)(/(\d{1,2}))?$#', trim($c), $m)) return false;
    return filter_var($m[1], FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) !== false && (!isset($m[3]) || (int)$m[3] <= 32);
}

function np_htaccess_text(array $netze): string {
    $req = implode("\n", array_map(fn($n) => "    Require ip $n", $netze));
    return <<<HT
# Netzplan – Zugriffsregeln (Apache 2.4). Wird vom Netzplan erzeugt (Einrichtung bzw. Update) – Netze ändern unter
# ⚙ Einstellungen → Erreichbarkeit → „Erreichbar aus“, nicht hier von Hand (wird sonst beim nächsten Update überschrieben).
<RequireAny>
$req
    # Reverse Proxy auf demselben Server (HTTPS) – die echte Adresse prüft der Netzplan zusätzlich selbst (X-Forwarded-For)
    Require ip 127.0.0.1 ::1
</RequireAny>

# Daten und interne Dateien nie direkt ausliefern – nur über daten.php / bild.php nach Anmeldung
<FilesMatch "(\.(json|tsv|md|py|sh|idx|lock|gz|tmp|sql|db|alt)$|^(oberflaeche\.html|_[A-Za-z0-9-]+\.(php|html)|quellen-geheim\.php|quellen-rohdaten\.php)$)">
    Require all denied
</FilesMatch>

<IfModule mod_headers.c>
    Header always set X-Content-Type-Options "nosniff"
    Header always set Referrer-Policy "same-origin"
</IfModule>

HT;
}
/** .htaccess schreiben (nur wenn sich etwas ändert); true = geschrieben */
function np_htaccess_schreiben(array $netze, string $basis = __DIR__): bool {
    $netze = array_values(array_unique(array_filter(array_map('trim', $netze), 'np_cidr_ok'))) ?: NP_NETZE_PRIVAT;
    $neu = np_htaccess_text($netze);
    if ((string)@file_get_contents("$basis/.htaccess") === $neu) return false;
    return np_datei_schreiben("$basis/.htaccess", $neu);
}

/** Unterordner, die nie direkt abrufbar sein dürfen, mit eigener .htaccess sperren (und anlegen) */
function np_ordner_schuetzen(string $basis = __DIR__): void {
    foreach (['daten', 'bilder', 'backups', 'tools', 'lib'] as $o) {
        if (!is_dir("$basis/$o")) @mkdir("$basis/$o", 0775, true);
        if (is_dir("$basis/$o") && !is_file("$basis/$o/.htaccess")) @file_put_contents("$basis/$o/.htaccess", "Require all denied\n");
    }
}

/** Datei sicher ersetzen (erst temporär schreiben, dann umbenennen) */
function np_datei_schreiben(string $pfad, string $inhalt): bool {
    $d = dirname($pfad);
    if (!is_dir($d) && !@mkdir($d, 0775, true)) return false;
    $tmp = $pfad . '.' . bin2hex(random_bytes(4)) . '.tmp';
    if (@file_put_contents($tmp, $inhalt) === false) return false;
    if (!@rename($tmp, $pfad)) { @unlink($tmp); return false; }
    return true;
}

/* ---------- Sicherung (tar.gz von tools/backup.py) ohne Zusatz-Erweiterungen lesen ---------- */
/** → [relativer Pfad unterhalb „netzplan/“ => Inhalt]; wirft Exception bei kaputter Datei */
function np_tar_lesen(string $gz): array {
    $tar = str_starts_with($gz, "\x1f\x8b") ? (function_exists('gzdecode') ? @gzdecode($gz) : false) : $gz;   // auch ungepacktes .tar
    if ($tar === false || strlen($tar) < 512 || substr($tar, 257, 5) !== 'ustar') throw new Exception('Die Datei ist keine gültige Sicherung (.tar.gz).');
    $out = []; $pos = 0; $n = strlen($tar); $langname = null; $pax = [];
    while ($pos + 512 <= $n) {
        $h = substr($tar, $pos, 512);
        if (trim($h, "\0") === '') break;
        $name = rtrim(substr($h, 0, 100), "\0");
        $groesse = octdec(trim(substr($h, 124, 12), "\0 ")) ?: 0;
        $typ = $h[156];
        $prefix = rtrim(substr($h, 345, 155), "\0");
        if (substr($h, 257, 5) === 'ustar' && $prefix !== '') $name = $prefix . '/' . $name;
        $inhalt = substr($tar, $pos + 512, (int)$groesse);
        $pos += 512 + (int)(ceil($groesse / 512) * 512);
        if ($typ === 'L') { $langname = rtrim($inhalt, "\0"); continue; }               // GNU: langer Name
        if ($typ === 'x') {                                                               // PAX: erweiterte Angaben
            foreach (explode("\n", $inhalt) as $z) if (preg_match('/^\d+ path=(.*)$/', $z, $m)) $pax['path'] = $m[1];
            continue;
        }
        if ($typ === 'g') continue;
        if ($langname !== null) { $name = $langname; $langname = null; }
        if (isset($pax['path'])) { $name = $pax['path']; $pax = []; }
        if ($typ !== '0' && $typ !== "\0") continue;                                     // nur normale Dateien
        if (!str_starts_with($name, 'netzplan/')) continue;
        $rel = substr($name, 9);
        if ($rel === '' || str_contains($rel, '..') || str_starts_with($rel, '/')) continue;
        $out[$rel] = $inhalt;
    }
    if (!$out) throw new Exception('In der Datei ist keine Netzplan-Sicherung enthalten.');
    return $out;
}
/** Zu welchem Teil gehört eine Datei der Sicherung (wie teil_von in backup.py) */
function np_sicherung_teil(string $rel): string {
    if ($rel === 'netzplan.json' || $rel === 'daten/netzplan.db') return 'plan';   // Protokolle und Verlauf gehören zum Plan
    if ($rel === 'bilder' || str_starts_with($rel, 'bilder/')) return 'bilder';
    if ($rel === 'quellen-geheim.php' || str_starts_with($rel, 'daten/')) return 'geheim';
    return 'programm';
}

/** tar-Archiv (ustar) aus [Pfad => Inhalt] bauen – Gegenstück zu np_tar_lesen(), ohne Erweiterungen */
function np_tar_bauen(array $dateien, string $praefix = 'netzplan/'): string {
    $out = '';
    foreach ($dateien as $rel => $inhalt) {
        $name = $praefix . $rel; $pre = '';
        if (strlen($name) > 100) {   // ustar: langer Pfad = Präfix (bis 155) + Name (bis 100)
            $cut = strrpos(substr($name, 0, 155), '/');
            if ($cut === false || strlen($name) - $cut - 1 > 100) continue;
            $pre = substr($name, 0, $cut); $name = substr($name, $cut + 1);
        }
        $h = str_pad($name, 100, "\0") . sprintf('%07o', 0644) . "\0" . sprintf('%07o', 0) . "\0" . sprintf('%07o', 0) . "\0"
           . sprintf('%011o', strlen($inhalt)) . "\0" . sprintf('%011o', time()) . "\0" . '        ' . '0' . str_repeat("\0", 100)
           . "ustar\0" . '00' . str_repeat("\0", 32) . str_repeat("\0", 32) . str_repeat("\0", 16) . str_pad($pre, 155, "\0") . str_repeat("\0", 12);
        $sum = 0; for ($i = 0; $i < 512; $i++) $sum += ord($h[$i]);
        $h = substr_replace($h, sprintf('%06o', $sum) . "\0 ", 148, 8);
        $out .= $h . $inhalt . str_repeat("\0", (512 - strlen($inhalt) % 512) % 512);
    }
    return $out . str_repeat("\0", 1024);
}

/** Daten für eine Sicherung zum Herunterladen: Plan, Bilder, Konten/Einstellungen, optional Passwörter der Datenquellen */
function np_sicherung_dateien(bool $geheim): array {
    $d = __DIR__; $l = [];
    if (is_file("$d/netzplan.json")) $l['netzplan.json'] = (string)file_get_contents("$d/netzplan.json");
    foreach (['bilder', 'daten'] as $o) {
        if (!is_dir("$d/$o")) continue;
        $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator("$d/$o", FilesystemIterator::SKIP_DOTS));
        foreach ($it as $f) {
            if (!$f->isFile()) continue;
            $rel = $o . '/' . str_replace('\\', '/', substr($f->getPathname(), strlen("$d/$o/")));
            if (preg_match('#^daten/(netzplan\.db.*|\.kopie-.*)$#', $rel)) continue;   // Datenbank: unten als einheitlicher Stand
            if (str_starts_with($rel, 'daten/sitzungen/') || in_array($rel, ['daten/einrichtung.php', 'daten/installiert.php', 'daten/.htaccess', 'bilder/.htaccess', 'daten/update-wartet.dat'], true) || str_ends_with($rel, '.part') || preg_match('/\.(tmp|lock)$/', $rel)) continue;
            $l[$rel] = (string)file_get_contents($f->getPathname());
        }
    }
    $db = np_db_kopie();
    if ($db === null && is_file("$d/daten/netzplan.db")) $db = (string)file_get_contents("$d/daten/netzplan.db");
    if ($db !== null) $l['daten/netzplan.db'] = $db;
    if ($geheim && is_file("$d/quellen-geheim.php")) $l['quellen-geheim.php'] = (string)file_get_contents("$d/quellen-geheim.php");
    return $l;
}

/** Installer-Datei lesen (ohne sie auszuführen): Paket prüfen und alle Dateien entpacken → [Paket-Infos, [Pfad => Inhalt]] */
/** Die Installer-Datei (PHP) aus dem laufenden Programm bauen – ohne Daten, ungepackt (läuft auch ohne zlib) */
function np_installer_text(): string {
    $d = __DIR__; $v = np_version();
    $vorlage = (string)@file_get_contents("$d/tools/installer-vorlage.php");
    if ($vorlage === '' || !str_contains($vorlage, '__HALT_COMPILER();')) throw new RuntimeException('tools/installer-vorlage.php fehlt.');
    $dateien = []; $sha = [];
    foreach (np_programm_dateien() as $rel) { $i = (string)file_get_contents("$d/$rel"); $dateien[$rel] = base64_encode($i); $sha[$rel] = hash('sha256', $i); }
    $kopf = strtr(substr($vorlage, 0, strrpos($vorlage, '__HALT_COMPILER();') + 18), ['{{VERSION}}' => $v['version'], '{{DATUM}}' => $v['datum']]);
    return $kopf . "\n" . json_encode(['version' => $v['version'], 'datum' => $v['datum'], 'aenderungen' => $v['aenderungen'], 'kodierung' => 'roh', 'gebaut' => date('c'), 'dateien' => $dateien, 'sha256' => $sha], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
}
/** Installationshilfe: eine HTML-Datei, die man per Doppelklick im Browser öffnet – führt Schritt für Schritt durch
 *  die Installation und enthält die Installer-Datei zum Speichern (tools/installhilfe-vorlage.html) */
function np_installhilfe_html(string $installer): string {
    $v = np_version();
    $vorlage = (string)@file_get_contents(__DIR__ . '/tools/installhilfe-vorlage.html');
    if ($vorlage === '') throw new RuntimeException('tools/installhilfe-vorlage.html fehlt.');
    return strtr($vorlage, ['{{VERSION}}' => htmlspecialchars($v['version']), '{{DATUM}}' => htmlspecialchars(date('d.m.Y', strtotime($v['datum']) ?: time())),
        '{{INSTALLER_B64}}' => base64_encode($installer), '{{BEISPIELBILD_JS}}' => (string)@file_get_contents(__DIR__ . '/js/16-beispielbild.js')]);
}
function np_installer_lesen(string $raw): array {
    /* Installationshilfe (HTML) statt Installer? Der Installer steckt darin als Base64 */
    $marke = '<script type="text/plain" id="installer">';
    if (!str_starts_with($raw, '<?php') && ($a = strpos($raw, $marke)) !== false && ($b = strpos($raw, '</script>', $a)) !== false) {
        $raw = (string)base64_decode(trim(substr($raw, $a + strlen($marke), $b - $a - strlen($marke))), true);   // strikt: nur gültiges Base64
    }
    $p = strpos($raw, '__HALT_COMPILER();');
    if (!str_starts_with($raw, '<?php') || $p === false) throw new Exception('Das ist keine Netzplan-Installer-Datei.');
    $j = json_decode(ltrim(substr($raw, $p + 18)), true);
    if (!is_array($j) || !is_array($j['dateien'] ?? null) || !is_string($j['version'] ?? null)) throw new Exception('Die Installer-Datei ist beschädigt – bitte neu herunterladen.');
    $gepackt = ($j['kodierung'] ?? 'deflate') === 'deflate';
    if ($gepackt && !function_exists('gzinflate')) throw new Exception('Diese Installer-Datei ist gepackt, auf dem Server fehlt aber die PHP-Erweiterung „zlib“.');
    $neu = [];
    foreach ($j['dateien'] as $rel => $b64) {
        if (!is_string($rel) || $rel === '' || str_contains($rel, '..') || $rel[0] === '/' || str_contains($rel, '\\') || str_contains($rel, "\0")) throw new Exception('Ungültiger Dateiname im Paket.');
        $inhalt = base64_decode((string)$b64, true);
        if ($inhalt !== false && $gepackt) $inhalt = @gzinflate($inhalt);
        if ($inhalt === false) throw new Exception("Datei $rel im Paket ist beschädigt.");
        if (isset($j['sha256'][$rel]) && !hash_equals((string)$j['sha256'][$rel], hash('sha256', $inhalt))) throw new Exception("Prüfsumme von $rel stimmt nicht – Datei bitte neu herunterladen.");
        $neu[$rel] = $inhalt;
    }
    if (!isset($neu['_konto.php'], $neu['index.php'], $neu['version.json'])) throw new Exception('Das Paket ist unvollständig.');
    unset($j['dateien'], $j['sha256']);
    return [$j, $neu];
}

/** Programm aus einem Paket einspielen (wie der Installer beim Update): altes Programm sichern, schreiben, Altlasten entfernen */
/** Reihenfolge beim Schreiben: Hilfsdateien (_*.php) zuerst, Einstiegsseiten (*.php im Hauptordner) zuletzt */
function np_update_rang(string $rel): int {
    if (!str_ends_with($rel, '.php') || str_contains($rel, '/')) return 1;
    return str_starts_with($rel, '_') ? 0 : 2;
}
/** PHP-Zwischenspeicher (OPcache) für die neuen Dateien verwerfen, damit sofort überall der neue Stand gilt */
function np_opcache_leeren(string $d, array $dateien): void {
    if (!function_exists('opcache_invalidate')) return;
    foreach ($dateien as $rel) if (str_ends_with($rel, '.php')) @opcache_invalidate("$d/$rel", true);
}
function np_update_einspielen(array $neu, string $version): string {
    $d = __DIR__;
    $installiert = np_lesen('installiert', []);
    $alteVersion = np_version()['version'];
    $alt = [];
    foreach (array_unique(array_merge(array_keys($neu), (array)($installiert['dateien'] ?? []), np_programm_dateien())) as $rel)
        if (is_file("$d/$rel")) $alt[$rel] = base64_encode((string)file_get_contents("$d/$rel"));
    @mkdir("$d/backups", 0775, true);
    $zl = function_exists('gzencode');
    $b = "backups/programm-$alteVersion-" . date('Ymd-His') . ($zl ? '.json.gz' : '.json');
    $js = json_encode(['version' => $alteVersion, 'kodierung' => 'roh', 'dateien' => $alt], JSON_UNESCAPED_SLASHES);
    if (!np_datei_schreiben("$d/$b", $zl ? gzencode($js, 6) : $js)) throw new Exception('Die Sicherung des bisherigen Programms ließ sich nicht anlegen – nichts geändert.');
    $schlecht = [];
    // Einstiegsseiten zuletzt schreiben: sonst kann kurz eine neue Seite auf eine noch alte Hilfsdatei treffen
    uksort($neu, fn($x, $y) => [np_update_rang($x), $x] <=> [np_update_rang($y), $y]);
    foreach ($neu as $rel => $inhalt) if (!np_datei_schreiben("$d/$rel", $inhalt)) $schlecht[] = $rel;
    np_opcache_leeren($d, array_keys($neu));
    if ($schlecht) throw new Exception('Diese Dateien ließen sich nicht schreiben: ' . implode(', ', array_slice($schlecht, 0, 8)) . '. Das bisherige Programm liegt in ' . $b . '.');
    foreach ((array)($installiert['dateien'] ?? []) as $rel)
        if (is_string($rel) && !isset($neu[$rel]) && !str_contains($rel, '..') && is_file("$d/$rel")) @unlink("$d/$rel");
    np_schreiben('installiert', ['version' => $version, 'zeit' => time(), 'dateien' => array_keys($neu)]);
    $alle = glob("$d/backups/programm-*.json*") ?: []; usort($alle, fn($x, $y) => filemtime($y) <=> filemtime($x));
    foreach (array_slice($alle, 5) as $x) @unlink($x);   // die letzten 5 Programm-Sicherungen behalten
    np_ordner_schuetzen();
    np_htaccess_schreiben(np_zugriff_netze());
    np_aendern('einrichtung', function (&$d) use ($version) { $d['schutz_fuer'] = $version; return true; }, []);
    // Die Skripte, die als root laufen, liegen außerhalb (tools/root_teil.py) – root holt sie jetzt selbst von GitHub
    if (is_file('/etc/netzplan/root-teil.json')) np_schreiben('update-anfrage', ['zeit' => time()]);
    return $b;
}

/* ---------- Zurück zu einer früheren Version ----------
 * Vor jedem Update landet das bisherige Programm in backups/programm-VERSION-ZEIT.json[.gz]. Zurückgeholt wird nur die
 * Oberfläche; Daten bleiben, wie sie sind, und der root-Teil bleibt auf dem neueren Stand (er kommt mit älteren
 * Oberflächen zurecht). Die übersprungene Version spielt das automatische Update nicht noch einmal ein. */
const NP_PROGRAMM_RE = '/^programm-(\d+\.\d+\.\d+)-(\d{8}-\d{6})\.json(\.gz)?$/';
/** Frühere Versionen, je Version die neueste Sicherung: [['datei', 'version', 'zeit'], …], neueste Version zuerst */
function np_programm_sicherungen(): array {
    $jetzt = np_version()['version']; $l = [];
    foreach (@scandir(__DIR__ . '/backups') ?: [] as $f) {
        if (!preg_match(NP_PROGRAMM_RE, $f, $m) || version_compare($m[1], $jetzt) >= 0) continue;
        if (!isset($l[$m[1]]) || $m[2] > $l[$m[1]]['stand']) $l[$m[1]] = ['datei' => $f, 'version' => $m[1], 'stand' => $m[2], 'zeit' => (int)filemtime(__DIR__ . "/backups/$f")];
    }
    uksort($l, fn($a, $b) => version_compare($b, $a));
    return array_values(array_map(function ($x) { unset($x['stand']); return $x; }, $l));
}
/** Programm-Sicherung lesen und prüfen → [Version, [Pfad => Inhalt]] */
function np_programm_sicherung_lesen(string $datei): array {
    if (!preg_match(NP_PROGRAMM_RE, $datei, $m) || !is_file(__DIR__ . "/backups/$datei")) throw new Exception('Diese frühere Version gibt es nicht mehr.');
    $roh = (string)file_get_contents(__DIR__ . "/backups/$datei");
    if (!empty($m[3])) $roh = function_exists('gzdecode') ? (string)@gzdecode($roh) : '';
    $j = json_decode($roh, true);
    if (!is_array($j) || !is_array($j['dateien'] ?? null)) throw new Exception('Die Sicherung dieser Version ist beschädigt.');
    $neu = [];
    foreach ($j['dateien'] as $rel => $b64) {
        if (!is_string($rel) || $rel === '' || str_contains($rel, '..') || $rel[0] === '/' || str_contains($rel, '\\') || str_contains($rel, "\0")) throw new Exception('Ungültiger Dateiname in der Sicherung.');
        $i = base64_decode((string)$b64, true);
        if ($i === false) throw new Exception("Datei $rel in der Sicherung ist beschädigt.");
        $neu[$rel] = $i;
    }
    if (!isset($neu['_konto.php'], $neu['index.php'], $neu['version.json']) || (json_decode($neu['version.json'], true)['version'] ?? '') !== $m[1]) throw new Exception('Die Sicherung dieser Version ist unvollständig.');
    return [$m[1], $neu];
}

/* ---------- Updates von GitHub ---------- */
const NP_UPDATE_QUELLE = 'https://raw.githubusercontent.com/mellingsammy/netzplan/main';
const NP_UPDATE_API = 'https://api.github.com/repos/mellingsammy/netzplan/commits/main';
/** Adresse des neuesten Stands: über die Commit-Kennung statt über „main“ – die wird von GitHub bis zu 5 Minuten
 *  zwischengespeichert, sodass ein gerade hochgeladenes Update noch nicht zu sehen wäre. Klappt die Abfrage nicht, „main“. */
function np_update_quelle(): string {
    static $q = null; if ($q !== null) return $q;
    try { $j = json_decode(np_url_laden(NP_UPDATE_API, 2000000), true); $sha = is_array($j) ? (string)($j['sha'] ?? '') : ''; }
    catch (Throwable $e) { $sha = ''; }
    return $q = preg_match('/^[0-9a-f]{40}$/', $sha) ? 'https://raw.githubusercontent.com/mellingsammy/netzplan/' . $sha : NP_UPDATE_QUELLE;
}
function np_url_laden(string $url, int $max = 20000000): string {
    if (function_exists('curl_init')) {
        $c = curl_init($url);
        curl_setopt_array($c, [CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => true, CURLOPT_MAXREDIRS => 3, CURLOPT_TIMEOUT => 60, CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_USERAGENT => 'Netzplan/' . np_version()['version'], CURLOPT_PROTOCOLS => CURLPROTO_HTTPS, CURLOPT_REDIR_PROTOCOLS => CURLPROTO_HTTPS]);
        $r = curl_exec($c); $code = (int)curl_getinfo($c, CURLINFO_RESPONSE_CODE); $err = curl_error($c); curl_close($c);
        if ($r === false) throw new Exception('GitHub nicht erreichbar: ' . $err);
        if ($code === 404) throw new Exception("Auf GitHub gibt es dazu noch nichts (Repository leer oder nicht öffentlich).");
        if ($code !== 200) throw new Exception("GitHub antwortet mit Fehler $code.");
    } else {
        if (!ini_get('allow_url_fopen')) throw new Exception('Der Server kann keine Dateien aus dem Internet laden (weder curl noch allow_url_fopen).');
        $r = @file_get_contents($url, false, stream_context_create(['http' => ['timeout' => 60, 'user_agent' => 'Netzplan']]));
        if ($r === false) throw new Exception('GitHub nicht erreichbar.');
    }
    if (strlen($r) > $max) throw new Exception('Antwort zu groß.');
    return $r;
}
/** Haben die automatischen Tests auf GitHub diesen Stand bestanden? → 'ok', 'laeuft', 'fehler' oder 'unbekannt' (wie tests_stand() in auto_update.py) */
function np_tests_stand(string $quelle): string {
    if (!preg_match('~/([0-9a-f]{40})$~', $quelle, $m)) return 'unbekannt';
    try { $j = json_decode(np_url_laden("https://api.github.com/repos/mellingsammy/netzplan/commits/{$m[1]}/check-runs", 2000000), true); }
    catch (Throwable $e) { return 'unbekannt'; }
    $l = array_filter((array)($j['check_runs'] ?? []), fn($r) => is_array($r) && ($r['app']['slug'] ?? '') === 'github-actions');
    foreach ($l as $r) if (($r['status'] ?? '') === 'completed' && !in_array($r['conclusion'] ?? '', ['success', 'neutral', 'skipped'], true)) return 'fehler';
    foreach ($l as $r) if (($r['conclusion'] ?? '') === 'success') return 'ok';
    return 'laeuft';
}
/** neueste Version laut GitHub: ['version','datum','aenderungen'] */
function np_update_info(): array {
    $j = json_decode(np_url_laden(np_update_quelle() . '/version.json', 100000), true);
    if (!is_array($j) || !is_string($j['version'] ?? null) || !preg_match('/^\d+\.\d+\.\d+$/', $j['version'])) throw new Exception('Die Versionsangabe auf GitHub ist nicht lesbar.');
    return ['version' => $j['version'], 'datum' => (string)($j['datum'] ?? ''), 'aenderungen' => array_values(array_filter((array)($j['aenderungen'] ?? []), 'is_string'))];
}

/** Nach einem automatischen Update (vom Server-Skript eingespielt): Zugriffsregeln und Ordnerschutz einmal neu schreiben */
function np_nach_update(): void {
    $v = (string)(np_lesen('installiert', [])['version'] ?? '');
    if ($v === '' || (np_lesen('einrichtung', [])['schutz_fuer'] ?? '') === $v) return;
    np_ordner_schuetzen();
    np_htaccess_schreiben(np_zugriff_netze());
    np_aendern('einrichtung', function (&$d) use ($v) { $d['schutz_fuer'] = $v; return true; }, []);
}
