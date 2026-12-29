<?php
/*
 ==========================================================================================
   NETZPLAN {{VERSION}}  –  Installer  ({{DATUM}})
 ==========================================================================================

   Du siehst hier Text statt einer Seite? Dann hast du die Datei direkt am PC geöffnet.
   Diese Datei ist ein Programm für einen WEBSERVER – sie funktioniert erst, wenn ein
   Webserver mit PHP sie ausführt. So geht's:

   ---------------------------------------------------------------------------------------
   A) PROXMOX – am einfachsten, alles automatisch (Container oder VM)
   ---------------------------------------------------------------------------------------
      In Proxmox links den Server (Node) anklicken → „>_ Shell“ → diese Zeile einfügen:

        bash -c "$(wget -qLO - https://raw.githubusercontent.com/mellingsammy/netzplan/main/proxmox/netzplan.sh)"

      Das Skript fragt Name, ID, Netz und Root-Passwort ab, richtet alles ein und zeigt
      am Ende die Adresse, die du im Browser öffnest. Diese Datei brauchst du dafür nicht.

   ---------------------------------------------------------------------------------------
   B) SYNOLOGY NAS
   ---------------------------------------------------------------------------------------
      1. Paket-Zentrum: „Web Station“ installieren. Web Station → Überblick: „Apache HTTP Server 2.4“
         und „PHP 8.2“ müssen auf „Normal“ stehen.
      2. File Station: in „web“ → Erstellen → Ordner erstellen (z. B. Netzplan) → Eigenschaften →
         Berechtigung → Erstellen: Gruppe „http“, Lesen + Schreiben → „Auf diesen Ordner, die Unterordner
         und Dateien anwenden“ → Speichern.
      3. Web Station → Skript-Spracheinstellungen → PHP → Profil bearbeiten → Erweiterungen: „curl“.
      4. Web Station → Webdienst → Erstellen: „Website für native Skript-Sprachen“, PHP 8.2 + dieses Profil,
         Dokument-Root web/Netzplan, HTTP-Backend-Server: „Apache HTTP Server 2.4“ (nicht Nginx!).
      5. Web Station → Webportal → Erstellen → „Webdienstportal“: Portbasiert, Haken „HTTP“ + Port z. B. 7777.
         Danach diese Datei in den Ordner kopieren.
      6. Im Browser öffnen:  http://<IP-der-NAS>:<Port>/netzplan-installer-{{VERSION}}.php
         → „Installieren“ → der Einrichtungsassistent führt durch den Rest.

   ---------------------------------------------------------------------------------------
   C) ANDERER LINUX-SERVER (Debian, Ubuntu, Raspberry Pi OS)
   ---------------------------------------------------------------------------------------
        sudo apt install -y apache2 libapache2-mod-php php-curl php-mbstring python3 iputils-ping
        sudo a2enmod headers rewrite && sudo sed -i '/<Directory \/var\/www\/>/,/<\/Directory>/ s/AllowOverride None/AllowOverride All/' /etc/apache2/apache2.conf
        sudo php netzplan-installer-{{VERSION}}.php --ziel /var/www/html
        sudo chown -R www-data:www-data /var/www/html && sudo systemctl restart apache2
        echo '0-59/10 * * * * root bash /var/www/html/tools/netzplan_scan.sh >/dev/null 2>&1' | sudo tee /etc/cron.d/netzplan
      Dann im Browser  http://<IP-des-Servers>/  öffnen.

   ---------------------------------------------------------------------------------------
   UPDATE eines bestehenden Netzplans
   ---------------------------------------------------------------------------------------
      Im Netzplan: ⚙ Einstellungen → Version & Update → „Datei wählen …“ → diese Datei.
      Plan, Konten und Einstellungen bleiben; das alte Programm wird vorher gesichert.

   Hilfe, Anleitung und neueste Version:  https://github.com/mellingsammy/netzplan
 ==========================================================================================
*/
declare(strict_types=1);
error_reporting(E_ALL & ~E_DEPRECATED & ~E_NOTICE);
const NPI_VERSION = '{{VERSION}}';
$cli = PHP_SAPI === 'cli';   // Installation per Konsole: php netzplan-installer.php [--ziel ORDNER]
if (!$cli) header('Content-Type: text/html; charset=utf-8');
if (!$cli) { header('Cache-Control: no-store'); header('X-Frame-Options: DENY'); header('X-Robots-Tag: noindex'); }

$dir = __DIR__;
if ($cli) {
    $args = array_slice($argv ?? [], 1);
    if (in_array('--hilfe', $args, true) || in_array('-h', $args, true)) { echo "Netzplan-Installer\n  php " . basename(__FILE__) . " [--ziel ORDNER]   installiert oder aktualisiert den Netzplan im Ordner (Standard: hier)\n"; exit(0); }
    $k = array_search('--ziel', $args, true);
    if ($k !== false) { $dir = rtrim((string)($args[$k + 1] ?? ''), '/'); if ($dir === '' || !is_dir($dir)) { fwrite(STDERR, "Ordner nicht gefunden: $dir\n"); exit(1); } $dir = realpath($dir); }
}
$update = false;   // weiter unten: Update nur, wenn es schon Konten gibt (sonst abgebrochene Einrichtung → neu installieren)
$e = fn($x) => htmlspecialchars((string)$x, ENT_QUOTES, 'UTF-8');
$fehler = []; $hinweise = []; $fertig = null;

/* Paket lesen (steht hinter __HALT_COMPILER) */
function npi_paket(): array {
    $raw = (string)file_get_contents(__FILE__);
    $j = json_decode(ltrim(substr($raw, __COMPILER_HALT_OFFSET__)), true);
    if (!is_array($j) || !is_array($j['dateien'] ?? null)) throw new Exception('Die Installer-Datei ist beschädigt (Paket nicht lesbar). Bitte neu herunterladen.');
    return $j;
}
function npi_schreiben(string $pfad, string $inhalt): bool {
    $d = dirname($pfad);
    if (!is_dir($d) && !@mkdir($d, 0775, true)) return false;
    $tmp = $pfad . '.npi-' . bin2hex(random_bytes(4)) . '.tmp';
    if (@file_put_contents($tmp, $inhalt) === false) return false;
    if (!@rename($tmp, $pfad)) { @unlink($tmp); return false; }
    return true;
}
function npi_daten_lesen(string $dir, string $name): array {
    $t = (string)@file_get_contents("$dir/daten/$name.php");
    $p = strpos($t, "\n"); $j = $p === false ? null : json_decode(substr($t, $p + 1), true);
    return is_array($j) ? $j : [];
}
function npi_daten_schreiben(string $dir, string $name, array $d): bool {
    return npi_schreiben("$dir/daten/$name.php", "<?php http_response_code(404); exit; ?>\n" . json_encode($d, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
}

$update = is_file("$dir/_konto.php") && is_dir("$dir/daten") && (bool)npi_daten_lesen($dir, 'konten');

/* Voraussetzungen */
$ok_php = version_compare(PHP_VERSION, '8.1', '>=');
$ok_zlib = true;   // wird nur gebraucht, wenn das Paket gepackt ist (siehe unten)
$ok_schreib = is_writable($dir);
if (!$ok_php) $fehler[] = 'Dieser Server hat PHP ' . PHP_VERSION . ' – der Netzplan braucht mindestens PHP 8.1.';
if (!$ok_schreib) $fehler[] = "Der Webserver darf im Ordner $dir nicht schreiben (Ordner-Rechte prüfen, bei Synology für „http“).";

try { $paket = npi_paket(); } catch (Throwable $ex) { $fehler[] = $ex->getMessage(); $paket = ['dateien' => [], 'version' => NPI_VERSION, 'aenderungen' => []]; }
$gepackt = ($paket['kodierung'] ?? 'deflate') === 'deflate';
if ($gepackt && !function_exists('gzinflate')) { $ok_zlib = false; $fehler[] = 'Diese Installer-Datei ist gepackt, auf dem Server fehlt aber die PHP-Erweiterung „zlib“. Entweder zlib einschalten (Synology: Web Station → Skriptspracheneinstellungen → PHP-Profil → Erweiterungen) oder den Installer von einem Netzplan ohne zlib herunterladen.'; }

/* Update: nur für angemeldete Admins des bestehenden Netzplans */
$ich = null; $alteVersion = '';
if ($update && !$fehler) {
    require "$dir/_konto.php";
    $ich = $cli ? ['name' => 'Konsole', 'admin' => true] : np_aktuell();   // an der Konsole ist man ohnehin Admin des Servers
    $v = json_decode((string)@file_get_contents("$dir/version.json"), true);
    $alteVersion = is_array($v) ? (string)($v['version'] ?? '') : '';
}
$darf = !$update || ($ich && !empty($ich['admin']));
$csrf_ok = fn() => $cli || ($update ? np_csrf_ok($_POST['t'] ?? null) : (($_POST['ok'] ?? '') === 'ja'));
if ($cli) { $_SERVER['REQUEST_METHOD'] = 'POST'; $_POST['aelter'] = '1'; }

/* ---------- Installieren ---------- */
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST' && !$fehler && $darf) {
    if (!$csrf_ok()) $fehler[] = 'Die Seite war zu lange offen – bitte neu laden.';
    elseif ($update && $alteVersion !== '' && version_compare($alteVersion, (string)$paket['version'], '>') && empty($_POST['aelter'])) $fehler[] = "Installiert ist schon die neuere Version $alteVersion. Zum Zurückgehen das Häkchen setzen.";
    else {
        try {
            $neu = [];
            foreach ($paket['dateien'] as $rel => $b64) {
                if (!is_string($rel) || $rel === '' || str_contains($rel, '..') || $rel[0] === '/' || str_contains($rel, '\\')) throw new Exception("Ungültiger Dateiname im Paket: $rel");
                $inhalt = base64_decode((string)$b64, true);
                if ($inhalt !== false && $gepackt) $inhalt = gzinflate($inhalt);
                if ($inhalt === false) throw new Exception("Datei $rel im Paket ist beschädigt.");
                if (isset($paket['sha256'][$rel]) && !hash_equals((string)$paket['sha256'][$rel], hash('sha256', $inhalt))) throw new Exception("Prüfsumme von $rel stimmt nicht – Datei bitte neu herunterladen.");
                $neu[$rel] = $inhalt;
            }
            if (!isset($neu['_konto.php'], $neu['index.php'], $neu['version.json'])) throw new Exception('Das Paket ist unvollständig.');
            $installiert = npi_daten_lesen($dir, 'installiert');
            // Update: bisheriges Programm sichern (gleiches Format wie das Paket, als .json.gz in backups/)
            if ($update) {
                $alt = [];
                foreach (array_unique(array_merge(array_keys($neu), (array)($installiert['dateien'] ?? []))) as $rel)
                    if (is_file("$dir/$rel")) $alt[$rel] = base64_encode((string)file_get_contents("$dir/$rel"));
                @mkdir("$dir/backups", 0775, true);
                $zl = function_exists('gzencode');
                $b = "$dir/backups/programm-" . ($alteVersion ?: 'alt') . '-' . date('Ymd-His') . ($zl ? '.json.gz' : '.json');
                $j = json_encode(['version' => $alteVersion, 'kodierung' => 'roh', 'dateien' => $alt], JSON_UNESCAPED_SLASHES);
                if (!npi_schreiben($b, $zl ? gzencode($j, 6) : $j)) throw new Exception('Die Sicherung des bisherigen Programms ließ sich nicht anlegen – nichts geändert.');
                $hinweise[] = 'Bisheriges Programm gesichert: backups/' . basename($b);
                $alle = glob("$dir/backups/programm-*.json*") ?: []; usort($alle, fn($x, $y) => filemtime($y) <=> filemtime($x));
                foreach (array_slice($alle, 5) as $x) @unlink($x);   // die letzten 5 behalten
            }
            // erst alles schreiben, dann Altlasten entfernen
            $schlecht = [];
            foreach ($neu as $rel => $inhalt) if (!npi_schreiben("$dir/$rel", $inhalt)) $schlecht[] = $rel;
            if ($schlecht) throw new Exception('Diese Dateien ließen sich nicht schreiben: ' . implode(', ', array_slice($schlecht, 0, 8)) . (count($schlecht) > 8 ? ' …' : '') . '. Schreibrechte prüfen und den Installer erneut aufrufen.');
            foreach ((array)($installiert['dateien'] ?? []) as $rel)
                if (is_string($rel) && !isset($neu[$rel]) && !str_contains($rel, '..') && is_file("$dir/$rel")) @unlink("$dir/$rel");
            npi_daten_schreiben($dir, 'installiert', ['version' => $paket['version'], 'zeit' => time(), 'dateien' => array_keys($neu)]);

            // Zugriffsschutz und Ordner (aus dem frisch installierten Programm)
            if (!$update) require "$dir/_konto.php";
            require_once "$dir/_paket.php";
            np_ordner_schuetzen();
            np_htaccess_schreiben($update ? np_zugriff_netze() : NP_NETZE_PRIVAT);
            if (!$update && !np_konten()) np_schreiben('einrichtung', ['aktiv' => true, 'schritt' => 'pruefen', 'installiert' => time()]);
            if ($update) np_protokoll($ich['name'] ?? '', 'Update auf Version ' . $paket['version'] . ($alteVersion ? " (vorher $alteVersion)" : ''), true);

            $fertig = $update ? './' : 'einrichten.php';
            if ($cli && dirname(__FILE__) !== $dir) { /* Datei liegt woanders – nicht löschen */ }
            elseif (!@unlink(__FILE__)) $hinweise[] = 'Bitte diese Installer-Datei noch selbst löschen (' . basename(__FILE__) . ') – sie ließ sich nicht automatisch entfernen.';
        } catch (Throwable $ex) { $fehler[] = $ex->getMessage(); }
    }
}
if ($cli) {
    foreach ($hinweise as $h) echo "  $h\n";
    if ($fehler || !$fertig) { foreach ($fehler ?: ['Nichts installiert.'] as $f) fwrite(STDERR, "FEHLER: $f\n"); exit(1); }
    echo $update ? "Netzplan auf Version {$paket['version']} aktualisiert ($dir).\n" : "Netzplan {$paket['version']} installiert ($dir). Jetzt im Browser öffnen – der Einrichtungsassistent führt weiter.\n";
    exit(0);
}
$t = $update && function_exists('np_csrf') ? np_csrf() : '';
$anzahl = count($paket['dateien']);
?><!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Netzplan <?= $e($paket['version']) ?> – <?= $update ? 'Update' : 'Installation' ?></title>
<style>
:root{--bg:#f5f5f2;--panel:#fff;--line:#e2e1dc;--text:#1f1f1d;--muted:#6b6a65;--accent:#2f6fd6;--danger:#d64545;--ok:#1f9d55;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--bg:#161615;--panel:#1f1f1e;--line:#34342f;--text:#ecebe6;--muted:#9c9b95;color-scheme:dark}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:20px;font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--text)}
.box{width:min(560px,100%);background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:28px;box-shadow:0 10px 40px rgba(0,0,0,.12)}
.kopf{display:flex;align-items:center;gap:10px;margin:0 0 16px}.kopf span{width:5px;height:22px;border-radius:3px;background:var(--accent)}.kopf b{font-size:18px}
h1{font-size:17px;margin:0 0 6px}p{margin:0 0 12px}.sub{color:var(--muted);font-size:13.5px}
.fehler{background:color-mix(in srgb,var(--danger) 14%,transparent);border:1px solid color-mix(in srgb,var(--danger) 50%,transparent);border-radius:8px;padding:8px 11px;margin:0 0 12px;font-size:14px}
.hinweis{background:color-mix(in srgb,var(--ok) 14%,transparent);border:1px solid color-mix(in srgb,var(--ok) 45%,transparent);border-radius:8px;padding:8px 11px;margin:0 0 12px;font-size:14px}
ul{margin:0 0 12px;padding-left:20px;font-size:14px}
button,a.knopf{display:block;width:100%;text-align:center;font:inherit;font-weight:600;cursor:pointer;border-radius:9px;padding:11px 14px;border:1px solid var(--accent);background:var(--accent);color:#fff;text-decoration:none;margin-top:14px}
button:disabled{opacity:.5;cursor:not-allowed}
label{display:flex;gap:8px;align-items:center;font-size:14px;margin-top:10px}
</style></head><body><div class="box">
<div class="kopf"><span></span><b>Netzplan <?= $e($paket['version']) ?></b></div>
<?php foreach ($fehler as $f): ?><div class="fehler"><?= $e($f) ?></div><?php endforeach; ?>
<?php foreach ($hinweise as $h): ?><div class="hinweis"><?= $e($h) ?></div><?php endforeach; ?>

<?php if ($fertig): ?>
  <h1><?= $update ? 'Update fertig' : 'Installiert' ?></h1>
  <p class="sub"><?= $update ? 'Der Netzplan läuft jetzt in Version ' . $e($paket['version']) . '. Bitte im Netzplan einmal mit Strg+F5 neu laden.' : 'Jetzt geht es mit dem Einrichtungsassistenten weiter.' ?></p>
  <a class="knopf" href="<?= $e($fertig) ?>"><?= $update ? 'Zum Netzplan' : 'Einrichtung starten' ?></a>

<?php elseif ($update && !$darf): ?>
  <h1>Update auf Version <?= $e($paket['version']) ?></h1>
  <p>In diesem Ordner läuft schon ein Netzplan<?= $alteVersion ? ' (Version ' . $e($alteVersion) . ')' : '' ?>. Ein Update darf nur ein Admin machen.</p>
  <p class="sub">Melde dich im Netzplan als Admin an und rufe danach diese Seite erneut auf.</p>
  <a class="knopf" href="anmelden.php">Zur Anmeldung</a>

<?php else: ?>
  <h1><?= $update ? 'Update auf Version ' . $e($paket['version']) : 'Netzplan installieren' ?></h1>
  <?php if ($update): ?>
  <p>Installiert ist <?= $alteVersion ? 'Version ' . $e($alteVersion) : 'eine ältere Version' ?>. Ersetzt wird nur das Programm (<?= $anzahl ?> Dateien) – Plan, Bilder, Konten und Einstellungen bleiben, das bisherige Programm wird vorher in <span style="font-family:ui-monospace,monospace">backups/</span> gesichert.</p>
  <?php else: ?>
  <p>Der Netzplan wird in diesen Ordner entpackt (<?= $anzahl ?> Dateien):</p>
  <p class="sub" style="font-family:ui-monospace,monospace;word-break:break-all"><?= $e($dir) ?></p>
  <p class="sub">Danach führt der Einrichtungsassistent durch Server-Prüfung, erstes Konto, dein Netz und den Netzwerk-Scan – oder du spielst eine Sicherung eines bestehenden Netzplans ein.</p>
  <?php endif; ?>
  <?php if (!empty($paket['aenderungen'])): ?><p class="sub" style="margin-bottom:4px">Neu in <?= $e($paket['version']) ?>:</p><ul><?php foreach ($paket['aenderungen'] as $a): ?><li><?= $e($a) ?></li><?php endforeach; ?></ul><?php endif; ?>
  <form method="post">
    <input type="hidden" name="t" value="<?= $e($t) ?>"><input type="hidden" name="ok" value="ja">
    <?php if ($update && $alteVersion !== '' && version_compare($alteVersion, (string)$paket['version'], '>')): ?><label><input type="checkbox" name="aelter" value="1"> Ja, auf die ältere Version <?= $e($paket['version']) ?> zurückgehen</label><?php endif; ?>
    <button<?= !$ok_php || !$ok_zlib || !$ok_schreib || !$anzahl ? ' disabled' : '' ?>><?= $update ? 'Update starten' : 'Installieren' ?></button>
  </form>
<?php endif; ?>
</div></body></html>
<?php __HALT_COMPILER();
