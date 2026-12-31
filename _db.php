<?php
/**
 * Netzplan – Datenbank daten/netzplan.db (SQLite) für alles, was ständig wächst:
 * Änderungen am Plan, Anmeldeprotokoll, Online-Verlauf, gesehene Geräte. Tabellen: tools/schema.sql.
 * Gegenstück für die Python-Skripte: tools/datenbank.py.
 *
 * Fehlt PHP die SQLite-Erweiterung (php-sqlite3), liefert np_db() null und alles läuft wie früher über Dateien;
 * auf einem eigenen Server installiert der Scan die Erweiterung von selbst nach.
 */
declare(strict_types=1);

if (basename($_SERVER['SCRIPT_FILENAME'] ?? '') === '_db.php') { http_response_code(404); exit; }

const NP_LOG_TAGE = 365;          // Änderungen am Plan
const NP_ANMELDUNG_TAGE = 365;    // Anmeldeprotokoll
const NP_LOG_IM_PLAN = 100;       // so viele Änderungen bekommt der Browser mit dem Plan (für Rückgängig und Zusammenführen)

function np_db(): ?PDO {
    static $db = false;
    if ($db !== false) return $db;
    $db = null;
    if (!extension_loaded('pdo_sqlite')) return null;
    $p = np_daten_dir() . '/netzplan.db';
    try {
        $neu = !is_file($p);
        $d = new PDO('sqlite:' . $p, null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_TIMEOUT => 10]);
        $d->exec('PRAGMA journal_mode=DELETE; PRAGMA busy_timeout=10000;');   // keine dauerhaften -wal/-shm-Dateien (Scan läuft als root)
        $d->exec((string)file_get_contents(__DIR__ . '/tools/schema.sql'));
        if ($neu) @chmod($p, 0660);
        $db = $d;
        np_db_uebernehmen($d);
    } catch (Throwable $e) {
        error_log('Netzplan: Datenbank nicht nutzbar: ' . $e->getMessage());
        $db = null;
    }
    return $db;
}

/** Einmalig: alte Dateien in die Datenbank übernehmen (die Datei bleibt als .alt liegen) */
function np_db_uebernehmen(PDO $d): void {
    $f = np_daten_dir() . '/anmeldungen.php';
    if (is_file($f)) {
        $alt = np_lesen('anmeldungen', []);
        $d->beginTransaction();
        // doppelt übernommen wird nichts (z. B. wenn eine alte Sicherung die Datei zurückbringt)
        $st = $d->prepare('INSERT INTO anmeldungen (zeit, name, kid, ip, geraet, ok, text) SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM anmeldungen WHERE zeit=? AND name=? AND text=? AND ip=?)');
        foreach ((array)$alt as $x) if (is_array($x)) { $z = (int)($x['zeit'] ?? 0); $n = (string)($x['name'] ?? ''); $t = (string)($x['text'] ?? ''); $i = (string)($x['ip'] ?? '');
            $st->execute([$z, $n, (string)($x['kid'] ?? ''), $i, (string)($x['geraet'] ?? ''), !empty($x['ok']) ? 1 : 0, $t, $z, $n, $t, $i]); }
        $d->commit();
        @rename($f, "$f.alt");
    }
}

/* ---------- Änderungen am Plan ---------- */
/** Einträge aus dem Browser: Der Name kommt immer vom angemeldeten Konto; schon gespeicherte Einträge behalten ihren.
 *  (Der Browser schickt die letzten Änderungen mit – vorhandene überspringt „INSERT OR IGNORE“.) */
function np_plan_log_vom_browser(array $eintraege, string $wer, array $gespeichert = []): array {
    $da = [];
    foreach ($gespeichert as $e) if (is_array($e)) $da[($e['t'] ?? '') . '|' . ($e['msg'] ?? '')] = $e;
    $r = [];
    foreach ($eintraege as $e) {
        if (!is_array($e) || !is_string($e['t'] ?? null) || !is_string($e['msg'] ?? null)) continue;
        $r[] = $da[$e['t'] . '|' . $e['msg']] ?? ['t' => $e['t'], 'msg' => $e['msg'], 'user' => $wer];
    }
    return $r;
}
function np_plan_log_eintragen(array $eintraege, string $wer = ''): void {
    $d = np_db(); if (!$d || !$eintraege) return;
    $d->beginTransaction();
    $st = $d->prepare('INSERT OR IGNORE INTO plan_log (t, msg, user) VALUES (?,?,?)');
    foreach ($eintraege as $e) {
        if (!is_array($e)) continue;
        $t = mb_substr((string)($e['t'] ?? ''), 0, 40); $m = mb_substr((string)($e['msg'] ?? ''), 0, 1000);
        if ($t === '' || $m === '') continue;
        $st->execute([$t, $m, mb_substr((string)($e['user'] ?? $wer), 0, 60)]);
    }
    $d->prepare('DELETE FROM plan_log WHERE t < ?')->execute([gmdate('Y-m-d\TH:i:s', time() - NP_LOG_TAGE * 86400)]);
    $d->commit();
}
/** die letzten Änderungen, älteste zuerst */
function np_plan_log_holen(int $max = NP_LOG_IM_PLAN, string $vor = ''): array {
    $d = np_db(); if (!$d) return [];
    $st = $vor !== '' ? $d->prepare('SELECT t, msg, user FROM plan_log WHERE t < ? ORDER BY t DESC, id DESC LIMIT ' . max(1, $max))
                      : $d->prepare('SELECT t, msg, user FROM plan_log ORDER BY t DESC, id DESC LIMIT ' . max(1, $max));
    $st->execute($vor !== '' ? [$vor] : []);
    $r = [];
    foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $x) { $e = ['t' => $x['t'], 'msg' => $x['msg']]; if ($x['user'] !== '') $e['user'] = $x['user']; $r[] = $e; }
    return array_reverse($r);
}
/**
 * Plan für den Browser: Änderungsprotokoll steht in der Datenbank. Liegen noch Einträge in netzplan.json
 * (alter Stand, eingespielte Sicherung, Skripte), werden sie übernommen und aus der Datei entfernt.
 * Liefert den Plan mit den letzten Änderungen – oder null, wenn es keine Datenbank gibt (dann gilt die Datei).
 */
function np_plan_mit_log(string $datei, array $plan): ?array {
    $d = np_db(); if (!$d) return null;
    if (!empty($plan['log']) && is_array($plan['log'])) {
        $fh = fopen(dirname($datei) . '/.netzplan.lock', 'c'); if ($fh) flock($fh, LOCK_EX);
        try {
            $frisch = json_decode((string)@file_get_contents($datei), true);
            if (is_array($frisch) && !empty($frisch['log']) && is_array($frisch['log'])) {
                np_plan_log_eintragen($frisch['log']);
                $frisch['log'] = [];   // Stand-Kennung (meta.rev) bleibt: am Plan selbst ändert sich nichts
                $tmp = "$datei.tmp" . bin2hex(random_bytes(3));
                if (@file_put_contents($tmp, json_encode($frisch, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)) !== false) @rename($tmp, $datei); else @unlink($tmp);
                $plan = $frisch;
            }
        } finally { if ($fh) { flock($fh, LOCK_UN); fclose($fh); } }
    }
    $plan['log'] = np_plan_log_holen();
    return $plan;
}

/* ---------- Anmeldeprotokoll ---------- */
function np_anmeldung_eintragen(array $x): bool {
    $d = np_db(); if (!$d) return false;
    $d->prepare('INSERT INTO anmeldungen (zeit, name, kid, ip, geraet, ok, text) VALUES (?,?,?,?,?,?,?)')
      ->execute([(int)$x['zeit'], (string)$x['name'], (string)$x['kid'], (string)$x['ip'], (string)$x['geraet'], $x['ok'] ? 1 : 0, (string)$x['text']]);
    if (random_int(1, 50) === 1) $d->prepare('DELETE FROM anmeldungen WHERE zeit < ?')->execute([time() - NP_ANMELDUNG_TAGE * 86400]);
    return true;
}
/** neueste zuerst; null = keine Datenbank */
function np_anmeldungen(int $max = 2000): ?array {
    $d = np_db(); if (!$d) return null;
    $r = [];
    foreach ($d->query('SELECT zeit, name, kid, ip, geraet, ok, text FROM anmeldungen ORDER BY zeit DESC, id DESC LIMIT ' . max(1, $max))->fetchAll(PDO::FETCH_ASSOC) as $x) {
        $x['zeit'] = (int)$x['zeit']; $x['ok'] = (bool)$x['ok']; $r[] = $x;
    }
    return $r;
}

/* ---------- Online-Verlauf (geschrieben von tools/scan.py) ---------- */
function np_verlauf_holen(): ?array {
    $d = np_db(); if (!$d) return null;
    $info = $d->query("SELECT k, v FROM info WHERE k IN ('vl_start','vl_letzter')")->fetchAll(PDO::FETCH_KEY_PAIR);
    if (!isset($info['vl_start'])) return null;
    $g = [];
    foreach ($d->query('SELECT schluessel, ip, n, z, f, gm, gs FROM vl_geraet')->fetchAll(PDO::FETCH_ASSOC) as $x) {
        $e = ['w' => [], 'z' => (int)$x['z'], 'f' => (int)$x['f'], 'ip' => $x['ip'], 'n' => $x['n']];
        if ($x['gm']) { $e['gm'] = (int)$x['gm']; $e['gs'] = (int)$x['gs']; }
        $g[$x['schluessel']] = $e;
    }
    foreach ($d->query('SELECT schluessel, t, an FROM vl_wechsel ORDER BY schluessel, t')->fetchAll(PDO::FETCH_NUM) as [$k, $t, $an]) {
        if (!isset($g[$k])) $g[$k] = ['w' => [], 'z' => 0, 'f' => 0, 'ip' => '', 'n' => ''];
        $g[$k]['w'][] = [(int)$t, (int)$an];
    }
    return ['v' => 1, 'start' => (int)$info['vl_start'], 'letzter' => (int)($info['vl_letzter'] ?? 0), 'geraete' => (object)$g];
}

/** einheitlicher Stand der Datenbank als Bytes (für „Sicherung herunterladen“) – null ohne Datenbank */
function np_db_kopie(): ?string {
    $d = np_db(); if (!$d) return null;
    $tmp = np_daten_dir() . '/.kopie-' . bin2hex(random_bytes(4)) . '.db';
    try {
        $d->exec('VACUUM INTO ' . $d->quote($tmp));
        $b = (string)file_get_contents($tmp);
        return $b;
    } catch (Throwable $e) {
        return null;
    } finally { @unlink($tmp); }
}
