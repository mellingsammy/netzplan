<?php
/**
 * Netzplan – Konten (JSON-Schnittstelle, nur POST mit Sicherheits-Token)
 *   Für alle:   ich, passwort, geraete, geraet_abmelden, totp_start, totp_bestaetigen, totp_loeschen, totp_umbenennen
 *   Nur Admin:  liste, anlegen, aendern, loeschen, passwort_setzen, totp_zuruecksetzen, abmelden_alle, protokoll, sperren_aufheben
 */
declare(strict_types=1);
require __DIR__ . '/_konto.php';

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') { http_response_code(405); exit; }
$ich = np_api('ansehen', !in_array($_GET['aktion'] ?? '', ['anwesend', 'pruefen'], true));   // regelmäßige Abfragen zählen nicht als Aktivität
$in = json_decode((string)file_get_contents('php://input', false, null, 0, 20000), true);
$in = is_array($in) ? $in : [];
$aktion = (string)($_GET['aktion'] ?? '');

function aus(array $d, int $code = 200): void { http_response_code($code); echo json_encode(['ok' => $code < 400] + $d, JSON_UNESCAPED_UNICODE); exit; }
function fehler(string $m, int $code = 400): void { aus(['error' => $m], $code); }
function admin(): void { global $ich; if (empty($ich['admin'])) fehler('Das darf nur ein Admin.', 403); }
/** Konto für die Liste – ohne Passwort und Code-Schlüssel */
function oeffentlich(array $k): array {
    return ['id' => $k['id'], 'name' => $k['name'], 'admin' => !empty($k['admin']), 'rechte' => $k['rechte'] ?? [],
        'totp' => count(np_totps($k)), 'erstellt' => $k['erstellt'] ?? 0, 'letzte_anmeldung' => $k['letzte_anmeldung'] ?? 0,
        'geraete' => count(array_filter($k['merken'] ?? [], fn($m) => ($m['bis'] ?? 0) > time())), 'passkeys' => count($k['passkeys'] ?? []), 'gesperrt' => np_gesperrt($k['name']),
        'pw_aendern' => !empty($k['pw_aendern']), 'email' => (string)($k['email'] ?? '')];
}
function zielkonto(): array { global $in; $k = np_konto((string)($in['id'] ?? '')); if (!$k) fehler('Konto nicht gefunden.', 404); return $k; }
/** Nach Passwort-/Code-Änderung: andere Sitzungen dieses Kontos ungültig machen, die eigene behalten */
function version_hoch(string $id, bool $eigene_behalten): void {
    np_konto_aendern($id, function (&$k) { $k['version'] = (int)($k['version'] ?? 0) + 1; });
    if ($eigene_behalten && ($_SESSION['np_konto'] ?? '') === $id) $_SESSION['np_version'] = (int)(np_konto($id)['version'] ?? 0);
}

/* Sicherheitsänderungen nur nach frischer Bestätigung (Passkey oder Code) */
if (in_array($aktion, ['passwort', 'totp_start', 'totp_bestaetigen', 'totp_loeschen', 'anlegen', 'aendern', 'loeschen', 'passwort_setzen', 'totp_zuruecksetzen', 'abmelden_alle', 'email_setzen', 'mail_speichern', 'zugriff_speichern'], true)) np_bestaetigung_noetig();
/** Vorlagentexte aus der Anfrage (leere Felder → Standardtext) */
function vorlage_aus(array $in, array $std): array {
    $v = $std;
    foreach (['betreff' => 200, 'titel' => 200, 'intro' => 4000, 'outro' => 4000] as $f => $max) {
        $t = str_replace("\r", '', (string)($in[$f] ?? ''));
        if (trim($t) !== '') $v[$f] = mb_substr($f === 'betreff' || $f === 'titel' ? trim(preg_replace('/\s+/', ' ', $t)) : trim($t), 0, $max);
    }
    return $v;
}
/** Angaben für Einstellungen → Konten & Zugriff → Erreichbarkeit */
function zugriff_info(bool $frisch = false): array {
    $e = np_lesen('einrichtung', []);
    $proxy = array_values((array)($e['proxy_ips'] ?? []));
    $direkt = np_ip_direkt(); $weiter = np_ip_weitergeleitet();
    return ['netze' => np_zugriff_netze(), 'ip' => $frisch && in_array($direkt, $proxy, true) && $weiter !== '' ? $weiter : np_ip(),
        'apache' => stripos((string)($_SERVER['SERVER_SOFTWARE'] ?? ''), 'nginx') === false,
        'geteilt' => np_geteilte_ips(), 'geteilt_auto' => !is_array($e['geteilte_ips'] ?? null),
        'proxy' => $proxy, 'ueber' => $direkt,
        // Diese Anfrage kam über einen Proxy, der noch nicht eingetragen ist? (er schickt eine Absender-Angabe mit)
        'proxy_vorschlag' => ($weiter !== '' && !in_array($direkt, array_merge(['127.0.0.1', '::1'], $proxy), true)) ? $direkt : ''];
}
function email_pruefen($x): string {
    $x = trim((string)$x);
    if ($x !== '' && (!filter_var($x, FILTER_VALIDATE_EMAIL) || mb_strlen($x) > 120)) fehler('Bitte eine gültige E-Mail-Adresse eingeben (oder leer lassen).');
    return $x;
}

switch ($aktion) {

case 'pruefen':   // „Bin ich noch angemeldet?“ – alle paar Sekunden; sonst meldet np_api schon 401
    aus([]);

/* ---------- Hinweise per Mail ---------- */
case 'email_setzen':   // eigene Adresse für Hinweise (neues Gerät, Sperre)
    $m = email_pruefen($in['email'] ?? '');
    np_konto_aendern($ich['id'], function (&$x) use ($m) { if ($m === '') unset($x['email']); else $x['email'] = $m; });
    np_protokoll($ich['name'], $m === '' ? 'E-Mail für Hinweise entfernt' : 'E-Mail für Hinweise geändert', true);
    aus([]);

/* ---------- Erreichbar aus (.htaccess) ---------- */
case 'zugriff_laden':
    admin(); require_once __DIR__ . '/_paket.php';
    aus(zugriff_info());

case 'zugriff_speichern':
    admin(); require_once __DIR__ . '/_paket.php';
    if (array_key_exists('proxy', $in)) {   // Reverse Proxys, deren Absender-Angabe gilt
        $ips = array_values(array_unique(array_filter(array_map(fn($x) => trim((string)$x), (array)$in['proxy']))));
        foreach ($ips as $x) if (!filter_var($x, FILTER_VALIDATE_IP)) fehler("„{$x}“ ist keine gültige IP-Adresse.");
        if (count($ips) > 10) fehler('Höchstens 10 Adressen.');
        np_aendern('einrichtung', function (&$d) use ($ips) { if ($ips) $d['proxy_ips'] = $ips; else unset($d['proxy_ips']); return true; }, []);
        np_protokoll($ich['name'], 'Reverse Proxy geändert: ' . (implode(', ', $ips) ?: 'keiner'), true);
        aus(zugriff_info(true));
    }
    if (array_key_exists('geteilt', $in)) {   // gemeinsame Adressen (Firewall, Reverse Proxy): null = automatisch
        if ($in['geteilt'] === null) np_aendern('einrichtung', function (&$d) { unset($d['geteilte_ips']); return true; }, []);
        else {
            $ips = array_values(array_unique(array_filter(array_map(fn($x) => trim((string)$x), (array)$in['geteilt']))));
            foreach ($ips as $x) if (!filter_var($x, FILTER_VALIDATE_IP)) fehler("„{$x}“ ist keine gültige IP-Adresse.");
            np_aendern('einrichtung', function (&$d) use ($ips) { $d['geteilte_ips'] = $ips; return true; }, []);
        }
        np_protokoll($ich['name'], 'Gemeinsame Adressen geändert: ' . ($in['geteilt'] === null ? 'automatisch' : (implode(', ', (array)$in['geteilt']) ?: 'keine')), true);
        if (!isset($in['netze'])) { $e = np_lesen('einrichtung', []); aus(['ip' => np_ip(), 'apache' => true, 'geteilt' => isset($e['geteilte_ips']) ? $e['geteilte_ips'] : (function () { $p = json_decode((string)@file_get_contents(__DIR__ . '/netzplan.json'), true); $l = []; foreach ((array)($p['nets'] ?? []) as $n) if (filter_var($n['gw'] ?? '', FILTER_VALIDATE_IP)) $l[] = $n['gw']; return array_values(array_unique($l)); })(), 'geteilt_auto' => !isset($e['geteilte_ips'])] + zugriff_info()); }
    }
    $netze = array_values(array_unique(array_filter(array_map(fn($x) => trim((string)$x), (array)($in['netze'] ?? [])))));
    foreach ($netze as $n) if (!np_cidr_ok($n)) fehler("„{$n}“ ist kein gültiges Netz (Form: 192.168.1.0/24).");
    if (!$netze) fehler('Mindestens ein Netz muss den Netzplan erreichen dürfen.');
    // Die Sperre (.htaccess) sieht die Adresse, von der die Verbindung kommt – über einen Reverse Proxy also dessen Adresse
    foreach (array_unique([np_ip(), np_ip_direkt()]) as $a) {
        $drin = in_array($a, ['127.0.0.1', '::1'], true); foreach ($netze as $n) if (np_ip_in_net($a, $n)) $drin = true;
        if (!$drin) fehler('Damit würdest du dich selbst aussperren: Die Adresse ' . $a . ($a === np_ip_direkt() && $a !== np_ip() ? ' (Reverse Proxy)' : '') . ' liegt in keinem der Netze.');
    }
    np_aendern('einrichtung', function (&$d) use ($netze) { $d['netze'] = $netze; return true; }, []);
    if (!np_htaccess_schreiben($netze) && np_zugriff_netze() !== $netze) fehler('Die .htaccess ließ sich nicht schreiben – Schreibrechte des Ordners prüfen.');
    np_protokoll($ich['name'], 'Erreichbar aus geändert: ' . implode(', ', $netze), true);
    aus(zugriff_info());

case 'mail_laden':
    admin(); aus(['mail' => np_mail_oeffentlich()]);

case 'mail_speichern':
    admin();
    $c = np_mail_config(); $s = np_mail_standard();
    foreach (['host', 'benutzer', 'absender_name'] as $f) if (isset($in[$f])) $c[$f] = mb_substr(trim((string)$in[$f]), 0, 200);
    foreach (['absender', 'admin_email'] as $f) if (isset($in[$f])) $c[$f] = email_pruefen($in[$f]);
    if (isset($in['port'])) { $p = (int)$in['port']; if ($p < 1 || $p > 65535) fehler('Ungültiger Port.'); $c['port'] = $p; }
    if (isset($in['sicherheit'])) $c['sicherheit'] = $in['sicherheit'] === 'ssl' ? 'ssl' : 'starttls';
    if (isset($in['methode'])) $c['methode'] = $in['methode'] === 'oauth2' ? 'oauth2' : 'passwort';
    if (isset($in['oauth_client_id'])) { $id = trim((string)$in['oauth_client_id']); if ($id !== $c['oauth_client_id']) { $c['oauth_client_id'] = mb_substr($id, 0, 200); $c['oauth_refresh_token'] = ''; $c['oauth_email'] = ''; } }
    if (isset($in['oauth_client_secret']) && trim((string)$in['oauth_client_secret']) !== '') $c['oauth_client_secret'] = mb_substr(trim((string)$in['oauth_client_secret']), 0, 200);
    if (!empty($in['google_trennen'])) { $c['oauth_refresh_token'] = ''; $c['oauth_email'] = ''; }
    foreach (['aktiv', 'bei_neues_geraet', 'bei_sperre', 'bei_netz_neu', 'bei_offline', 'bei_stoerung'] as $f) if (isset($in[$f])) $c[$f] = !empty($in[$f]);
    if (isset($in['offline_minuten'])) $c['offline_minuten'] = max(1, min(1440, (int)$in['offline_minuten']));
    if (isset($in['passwort']) && (string)$in['passwort'] !== '') $c['passwort'] = str_replace(' ', '', (string)$in['passwort']);   // Google zeigt App-Passwörter mit Leerzeichen
    if (!empty($in['passwort_loeschen'])) $c['passwort'] = '';
    np_speichern('mail', array_intersect_key($c, $s));
    np_protokoll($ich['name'], 'Benachrichtigungen geändert', true);
    aus(['mail' => np_mail_oeffentlich()]);

case 'mail_test':
    admin();
    $c = np_mail_config();
    $an = array_filter([(string)$c['admin_email'], (string)($ich['email'] ?? '')]);
    if (!$an) fehler('Bitte zuerst eine Admin-Adresse (oder unter „Mein Konto“ deine eigene) eintragen.');
    $v = null;
    if (!empty($in['art'])) {   // Test einer (evtl. noch nicht gespeicherten) Vorlage
        $art = (string)$in['art']; $std = np_mail_vorlagen_standard(); if (!isset($std[$art])) fehler('Unbekannte Vorlage.');
        $v = vorlage_aus($in, $std[$art]);
    }
    $art = $v ? (string)$in['art'] : 'test';
    [$betreff, $html] = np_mail_bauen($art, $v ? np_mail_beispiel($art) : ['konto' => $ich['name'], 'geraet' => np_geraet_name(), 'ip' => np_ip(), 'zeitpunkt' => np_mail_zeit()], $v);
    [$ok, $f] = np_mail_senden($an, $betreff, $html, $c);
    if (!$ok) fehler($f);
    aus(['an' => array_values(array_unique($an))]);

case 'mail_vorlagen':
    admin(); aus(['vorlagen' => np_mail_vorlagen(), 'standard' => np_mail_vorlagen_standard(), 'platzhalter' => np_mail_platzhalter()]);

case 'mail_vorschau':
    admin();
    $art = (string)($in['art'] ?? ''); $std = np_mail_vorlagen_standard(); if (!isset($std[$art])) fehler('Unbekannte Vorlage.');
    [$betreff, $html] = np_mail_bauen($art, np_mail_beispiel($art), vorlage_aus($in, $std[$art]));
    aus(['betreff' => $betreff, 'html' => $html]);

case 'mail_vorlage_speichern':   // leer oder wie Standard → Standardtext
    admin();
    $art = (string)($in['art'] ?? ''); $std = np_mail_vorlagen_standard(); if (!isset($std[$art])) fehler('Unbekannte Vorlage.');
    $v = vorlage_aus($in, $std[$art]);
    np_aendern('mailvorlagen', function (&$d) use ($art, $v, $std) {
        $e = [];
        foreach (['betreff', 'titel', 'intro', 'outro'] as $f) if (trim($v[$f]) !== trim($std[$art][$f])) $e[$f] = $v[$f];
        if ($e) $d[$art] = $e; else unset($d[$art]);
        return true;
    }, []);
    np_protokoll($ich['name'], 'Mail-Vorlage geändert: ' . $std[$art]['name'], true);
    aus(['vorlagen' => np_mail_vorlagen()]);

case 'bestaetigen_code':
    if ($rest = np_gesperrt($ich['name'])) fehler('Zu viele Fehlversuche. Bitte in ' . max(1, (int)ceil($rest / 60)) . ' Minuten noch einmal versuchen.');
    $tz = np_totp_konto($ich, (string)($in['code'] ?? ''));
    if ($tz === null) { np_fehlversuch($ich['name']); np_protokoll($ich['name'], 'Bestätigung: falscher Code', false); fehler('Der Code stimmt nicht (oder wurde schon benutzt).'); }
    [$tid, $z] = $tz;
    np_konto_aendern($ich['id'], function (&$x) use ($tid, $z) { $l = np_totps($x); foreach ($l as &$t) if ($t['id'] === $tid) { $t['zaehler'] = $z; $t['zuletzt'] = time(); } np_totps_setzen($x, $l); });
    np_erfolg($ich['name']); np_bestaetigt_setzen();
    aus([]);

/* ---------- eigenes Konto ---------- */
case 'ich':
    $g = array_values(array_map(fn($m) => ['sel' => $m['sel'], 'geraet' => $m['geraet'] ?? '', 'ip' => $m['ip'] ?? '', 'ueber' => np_ip_geteilt((string)($m['ip'] ?? '-')), 'erstellt' => $m['erstellt'] ?? 0,
        'zuletzt' => $m['zuletzt'] ?? 0, 'bis' => $m['bis'] ?? 0, 'dieses' => ($m['sel'] ?? '') === ($_SESSION['np_gemerkt'] ?? '')],
        array_filter($ich['merken'] ?? [], fn($m) => ($m['bis'] ?? 0) > time())));
    $t = array_map(fn($x) => ['id' => $x['id'], 'name' => $x['name'] ?? 'Code-App', 'erstellt' => $x['erstellt'] ?? 0, 'zuletzt' => $x['zuletzt'] ?? 0], np_totps($ich));
    // Eigene Einträge aus dem Anmeldeprotokoll (auch fehlgeschlagene Versuche mit diesem Namen) – die letzten 30
    $nm = mb_strtolower($ich['name']); $a = [];
    foreach (np_anmeldungen(3000) ?? array_reverse(np_lesen('anmeldungen', [])) as $x) {
        if (($x['kid'] ?? '') !== '' ? $x['kid'] !== $ich['id'] : mb_strtolower((string)($x['name'] ?? '')) !== $nm) continue;
        $a[] = ['zeit' => $x['zeit'] ?? 0, 'ok' => !empty($x['ok']), 'text' => $x['text'] ?? '', 'geraet' => $x['geraet'] ?? '', 'ip' => $x['ip'] ?? '', 'ueber' => np_ip_geteilt((string)($x['ip'] ?? '-'))];
        if (count($a) >= 30) break;
    }
    // Laufende Kurz-Anmeldungen per QR-Code (Admin: alle, mit Kontoname)
    $q = array_map(fn($s) => ['id' => $s['id'], 'geraet' => $s['geraet'] ?? '', 'ip' => $s['ip'] ?? '', 'start' => $s['start'] ?? 0, 'ende' => $s['ende'] ?? 0,
        'konto' => np_konto((string)($s['konto'] ?? ''))['name'] ?? '?', 'eigen' => ($s['konto'] ?? '') === $ich['id'], 'dieses' => $s['id'] === ($_SESSION['np_qr'] ?? '')],
        np_qr_aktiv(!empty($ich['admin']) ? null : $ich['id']));
    aus(['konto' => oeffentlich($ich), 'geraete' => $g, 'totps' => $t, 'anmeldungen' => $a, 'qr' => $q]);

case 'qr_beenden':
    if (!np_qr_sitzung_beenden((string)($in['id'] ?? ''), !empty($ich['admin']) ? null : $ich['id'])) fehler('Diese Anmeldung gibt es nicht (mehr).');
    np_protokoll($ich['name'], 'QR-Anmeldung beendet', true);
    aus([]);

case 'passwort':
    if (!password_verify((string)($in['alt'] ?? ''), $ich['hash'])) { np_fehlversuch($ich['name']); fehler('Das bisherige Passwort stimmt nicht.'); }
    if ($f = np_passwort_fehler((string)($in['neu'] ?? ''), $ich['name'])) fehler($f);
    if (password_verify((string)$in['neu'], $ich['hash'])) fehler('Das neue Passwort ist dasselbe wie das bisherige.');
    $h = np_hash((string)$in['neu']);
    $dieses = (string)($_SESSION['np_gemerkt'] ?? '');
    np_konto_aendern($ich['id'], function (&$k) use ($h, $dieses) { $k['hash'] = $h; $k['merken'] = array_values(array_filter($k['merken'] ?? [], fn($m) => ($m['sel'] ?? '') === $dieses)); });
    version_hoch($ich['id'], true);
    np_protokoll($ich['name'], 'eigenes Passwort geändert (andere Geräte abgemeldet)', true);
    aus([]);

case 'geraet_abmelden':
    $sel = (string)($in['sel'] ?? '');
    np_konto_aendern($ich['id'], function (&$k) use ($sel) { $k['merken'] = array_values(array_filter($k['merken'] ?? [], fn($m) => ($m['sel'] ?? '') !== $sel && ($sel !== '*'))); });
    if ($sel === '*' || $sel === ($_SESSION['np_gemerkt'] ?? '')) unset($_SESSION['np_gemerkt']);
    aus([]);

case 'totp_start':
    $sec = np_totp_neu(); $_SESSION['np_totp_neu'] = ['secret' => $sec, 'zeit' => time()];
    aus(['secret' => trim(chunk_split($sec, 4, ' ')), 'uri' => np_totp_uri($sec, $ich['name'])]);

case 'totp_bestaetigen':
    $n = $_SESSION['np_totp_neu'] ?? null;
    if (!is_array($n) || $n['zeit'] < time() - 600) fehler('Die Einrichtung ist abgelaufen – bitte neu starten.');
    $z = np_totp_pruefen($n['secret'], (string)($in['code'] ?? ''));
    if ($z === null) fehler('Der Code stimmt nicht. Bitte den aktuellen Code aus der App eingeben.');
    $sec = $n['secret']; unset($_SESSION['np_totp_neu']);
    $name = trim(mb_substr((string)($in['name'] ?? ''), 0, 60)) ?: 'Code-App';
    np_konto_aendern($ich['id'], function (&$k) use ($sec, $z, $name) { $l = np_totps($k); $l[] = np_totp_neu_eintrag($sec, $name, $z); np_totps_setzen($k, $l); });
    np_protokoll($ich['name'], "Code-App hinzugefügt: $name", true);
    aus([]);

case 'totp_loeschen':
case 'totp_umbenennen':
    $tid = (string)($in['id'] ?? ''); $name = trim(mb_substr((string)($in['name'] ?? ''), 0, 60));
    $l = np_totps($ich); $alt = '';
    foreach ($l as $t) if ($t['id'] === $tid) $alt = $t['name'] ?? '';
    if ($alt === '' && !in_array($tid, array_column($l, 'id'), true)) fehler('Code-App nicht gefunden.', 404);
    if ($aktion === 'totp_loeschen' && count($l) <= 1) fehler('Die letzte Code-App kann nicht gelöscht werden – sie ist der Ersatzweg zum Anmelden. Erst eine neue hinzufügen.');
    if ($aktion === 'totp_umbenennen' && $name === '') fehler('Bitte einen Namen eingeben.');
    np_konto_aendern($ich['id'], function (&$k) use ($tid, $aktion, $name) {
        $l = np_totps($k);
        if ($aktion === 'totp_loeschen') $l = array_filter($l, fn($t) => $t['id'] !== $tid);
        else foreach ($l as &$t) if ($t['id'] === $tid) $t['name'] = $name;
        np_totps_setzen($k, $l);
    });
    if ($aktion === 'totp_loeschen') version_hoch($ich['id'], true);
    np_protokoll($ich['name'], $aktion === 'totp_loeschen' ? "Code-App gelöscht: $alt" : "Code-App umbenannt: $alt → $name", true);
    aus([]);

/* ---------- Wer arbeitet gerade? (meldet jedes offene Fenster alle 20 Sekunden) ---------- */
case 'anwesend':
    $tab = preg_replace('/[^a-z0-9]/i', '', (string)($in['tab'] ?? '')); if ($tab === '') fehler('tab fehlt');
    $edit = !empty($in['edit']) && np_darf($ich, 'bearbeiten');
    $andere = np_aendern('anwesend', function (&$d) use ($ich, $tab, $edit) {
        $jetzt = time();
        foreach ($d as $k => $v) if (($v['zeit'] ?? 0) < $jetzt - 70) unset($d[$k]);
        $d[$tab] = ['konto' => $ich['id'], 'name' => $ich['name'], 'edit' => $edit, 'zeit' => $jetzt];
        $r = [];
        foreach ($d as $k => $v) if ($k !== $tab) $r[] = ['name' => $v['name'], 'ich' => $v['konto'] === $ich['id'], 'edit' => !empty($v['edit'])];
        return $r;
    }, []);
    $plan = json_decode((string)@file_get_contents(__DIR__ . '/netzplan.json'), true);
    aus(['andere' => $andere, 'rev' => is_array($plan) ? (string)($plan['meta']['rev'] ?? '') : '']);

/* ---------- Admin ---------- */
case 'liste':
    admin();
    aus(['konten' => array_map('oeffentlich', np_konten()), 'rechte' => np_alle_rechte()]);

case 'anlegen':
    admin();
    [$ok, $r] = np_konto_anlegen((string)($in['name'] ?? ''), (string)($in['passwort'] ?? ''), !empty($in['admin']), is_array($in['rechte'] ?? null) ? $in['rechte'] : []);
    if (!$ok) fehler($r);
    $muss = !array_key_exists('pw_aendern', $in) || !empty($in['pw_aendern']);   // Standard: beim ersten Anmelden eigenes Passwort festlegen
    if ($muss) np_konto_aendern($r, function (&$x) { $x['pw_aendern'] = true; });
    np_protokoll($ich['name'], 'Konto angelegt: ' . trim((string)$in['name']) . ($muss ? ' (Passwort beim ersten Anmelden ändern)' : ''), true);
    aus(['id' => $r]);

case 'aendern':
    admin(); $k = zielkonto();
    $admin = !empty($in['admin']); $rechte = array_values(array_intersect(is_array($in['rechte'] ?? null) ? $in['rechte'] : [], array_keys(np_alle_rechte())));
    if (!empty($k['admin']) && !$admin && np_admins() <= 1) fehler('Es muss mindestens ein Admin bleiben.');
    $name = isset($in['name']) ? trim((string)$in['name']) : $k['name'];
    if ($name !== $k['name']) {
        if ($f = np_name_fehler($name)) fehler($f);
        $x = np_konto_name($name); if ($x && $x['id'] !== $k['id']) fehler('Ein Konto mit diesem Namen gibt es schon.');
    }
    $mail = array_key_exists('email', $in) ? email_pruefen($in['email']) : (string)($k['email'] ?? '');
    np_konto_aendern($k['id'], function (&$x) use ($admin, $rechte, $name, $mail) { $x['admin'] = $admin; $x['rechte'] = $admin ? [] : $rechte; $x['name'] = $name; if ($mail === '') unset($x['email']); else $x['email'] = $mail; });
    np_protokoll($ich['name'], "Konto geändert: {$k['name']}" . ($name !== $k['name'] ? " → $name" : ''), true);
    aus([]);

case 'loeschen':
    admin(); $k = zielkonto();
    if (!empty($k['admin']) && np_admins() <= 1) fehler('Das letzte Admin-Konto kann nicht gelöscht werden.');
    if ($k['id'] === $ich['id']) fehler('Das eigene Konto kannst du hier nicht löschen.');
    np_aendern('konten', function (&$d) use ($k) { $d['konten'] = array_values(array_filter($d['konten'], fn($x) => $x['id'] !== $k['id'])); return true; }, ['konten' => []]);
    np_protokoll($ich['name'], "Konto gelöscht: {$k['name']}", true);
    aus([]);

case 'passwort_setzen':
    admin(); $k = zielkonto();
    if ($f = np_passwort_fehler((string)($in['passwort'] ?? ''), $k['name'])) fehler($f);
    $h = np_hash((string)$in['passwort']);
    $muss = $k['id'] !== $ich['id'] && (!array_key_exists('pw_aendern', $in) || !empty($in['pw_aendern']));
    np_konto_aendern($k['id'], function (&$x) use ($h, $muss) { $x['hash'] = $h; $x['merken'] = []; if ($muss) $x['pw_aendern'] = true; else unset($x['pw_aendern']); });
    version_hoch($k['id'], true);
    np_protokoll($ich['name'], "Passwort neu gesetzt für {$k['name']}" . ($muss ? ' (beim nächsten Anmelden ändern)' : ''), true);
    aus([]);

case 'totp_zuruecksetzen':
    admin(); $k = zielkonto();
    if ($k['id'] === $ich['id']) fehler('Die eigene Code-App richtest du unter „Mein Konto“ neu ein.');
    np_konto_aendern($k['id'], function (&$x) { np_totps_setzen($x, []); $x['merken'] = []; $x['passkeys'] = []; });
    version_hoch($k['id'], false);
    np_protokoll($ich['name'], "Code-App und Passkeys zurückgesetzt für {$k['name']}", true);
    aus([]);

case 'abmelden_alle':
    admin(); $k = zielkonto();
    np_konto_aendern($k['id'], function (&$x) { $x['merken'] = []; });
    version_hoch($k['id'], $k['id'] === $ich['id']);
    np_protokoll($ich['name'], "Alle Geräte abgemeldet: {$k['name']}", true);
    aus([]);

case 'protokoll':
    admin();
    $s = np_lesen('sperren', []); $jetzt = time(); $gesperrt = [];
    foreach ($s as $key => $v) if (($v['bis'] ?? 0) > $jetzt) $gesperrt[] = ['was' => $key, 'bis' => $v['bis']];
    $e = array_map(function ($x) { $x['ueber'] = np_ip_geteilt((string)($x['ip'] ?? '-')); return $x; }, np_anmeldungen(2000) ?? array_reverse(np_lesen('anmeldungen', [])));
    aus(['eintraege' => $e, 'gesperrt' => $gesperrt]);

case 'sperren_aufheben':
    admin();
    np_speichern('sperren', []);
    np_protokoll($ich['name'], 'alle Sperren aufgehoben', true);
    aus([]);

default:
    fehler('Unbekannte Aktion');
}
