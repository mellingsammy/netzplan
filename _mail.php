<?php
/**
 * Netzplan – Hinweise per Mail (wie auf der Webseite):
 *   • Anmeldung von einem neuen Gerät
 *   • Sperre nach zu vielen Fehlversuchen (IP oder Konto)
 * Empfänger: die Admin-Adresse aus ⚙ Einstellungen → Benachrichtigungen und zusätzlich das betroffene Konto,
 * wenn es unter „Mein Konto“ eine E-Mail-Adresse hat.
 * Versand per SMTP mit PHPMailer (lib/PHPMailer) – Anmeldung beim Mailserver entweder mit Passwort/App-Passwort oder
 * per Google-Konto (OAuth2, wie auf der Webseite: einmal „Mit Google verbinden“, danach holt der Netzplan sich bei
 * jedem Versand mit dem Refresh Token einen frischen Zugang). Einstellungen in daten/mail.php – Passwort,
 * Client-Secret und Refresh Token verlassen die NAS nie wieder (werden dem Browser nicht zurückgegeben).
 * Die Texte aller Mails sind unter ⚙ Einstellungen → Benachrichtigungen bearbeitbar (daten/mailvorlagen.php);
 * die Tabelle mit den Werten fügt der Netzplan immer selbst ein, damit sie nicht kaputtgehen kann.
 */
declare(strict_types=1);

const NP_GERAET_COOKIE = 'netzplan_geraet';

function np_mail_standard(): array {
    return ['aktiv' => false, 'methode' => 'passwort', 'host' => 'smtp.gmail.com', 'port' => 587, 'sicherheit' => 'starttls', 'benutzer' => '', 'passwort' => '',
        'oauth_client_id' => '', 'oauth_client_secret' => '', 'oauth_refresh_token' => '', 'oauth_email' => '',
        'absender_name' => '', 'absender' => '', 'admin_email' => '', 'bei_neues_geraet' => true, 'bei_sperre' => true,
        'bei_netz_neu' => false, 'bei_offline' => true, 'offline_minuten' => 10, 'bei_stoerung' => true];
}
function np_mail_config(): array { $c = np_lesen('mail', []); return array_merge(np_mail_standard(), is_array($c) ? $c : []); }
/** für den Browser: alles außer dem Passwort */
function np_mail_oeffentlich(): array {
    $c = np_mail_config();
    $c['passwort_gesetzt'] = $c['passwort'] !== ''; $c['secret_gesetzt'] = $c['oauth_client_secret'] !== ''; $c['google_verbunden'] = $c['oauth_refresh_token'] !== '';
    unset($c['passwort'], $c['oauth_client_secret'], $c['oauth_refresh_token']);
    $c['redirect'] = np_oauth_redirect();
    return $c;
}
/** Versand möglich? → '' oder was fehlt */
function np_mail_fehlt(array $c): string {
    if ($c['methode'] === 'oauth2') {
        if ($c['oauth_client_id'] === '' || $c['oauth_client_secret'] === '') return 'Client-ID oder Client-Secret fehlt.';
        if ($c['oauth_refresh_token'] === '' || $c['oauth_email'] === '') return 'Das Google-Konto ist noch nicht verbunden („Mit Google verbinden“).';
        return '';
    }
    return ($c['host'] === '' || $c['benutzer'] === '' || $c['passwort'] === '') ? 'SMTP-Server, Benutzer oder Passwort fehlt.' : '';
}
/** Rücksprung-Adresse für Google: muss HTTPS mit Namen sein (keine IP) – sonst '' */
function np_oauth_redirect(): string {
    $h = trim(explode(',', (string)($_SERVER['HTTP_X_FORWARDED_HOST'] ?? $_SERVER['HTTP_HOST'] ?? ''))[0]);
    if (!preg_match('/^[A-Za-z0-9.\-]+$/', $h) || preg_match('/^(\d+\.){3}\d+$/', $h) || $h === 'localhost') return '';
    return 'https://' . $h . np_pfad() . 'oauth.php';
}
/** Google: Refresh Token gegen kurzlebigen Access Token tauschen */
function np_oauth_post(string $url, array $felder, ?string $bearer = null): array {
    if (!function_exists('curl_init')) {   // PHP ohne cURL-Erweiterung: über Streams
        $ctx = stream_context_create(['http' => ($bearer ? ['method' => 'GET', 'header' => 'Authorization: Bearer ' . $bearer]
            : ['method' => 'POST', 'header' => 'Content-Type: application/x-www-form-urlencoded', 'content' => http_build_query($felder)]) + ['timeout' => 15, 'ignore_errors' => true]]);
        $a = @file_get_contents($url, false, $ctx);
        $code = preg_match('#^HTTP/\S+\s+(\d+)#', (string)($http_response_header[0] ?? ''), $m) ? (int)$m[1] : 0;
        $j = is_string($a) ? json_decode($a, true) : null;
        return [$code, is_array($j) ? $j : [], $a === false ? 'keine Verbindung zu Google' : ''];
    }
    $ch = curl_init($url);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15]
        + ($bearer ? [CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $bearer]] : [CURLOPT_POST => true, CURLOPT_POSTFIELDS => http_build_query($felder)]));
    $a = curl_exec($ch); $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE); $err = curl_error($ch); curl_close($ch);
    $j = is_string($a) ? json_decode($a, true) : null;
    return [$code, is_array($j) ? $j : [], $err];
}

/** Eine Mail verschicken → [ok, fehlertext] */
function np_mail_senden(array $an, string $betreff, string $html, ?array $c = null): array {
    $c = $c ?? np_mail_config();
    $an = array_values(array_unique(array_filter(array_map('trim', $an), fn($x) => filter_var($x, FILTER_VALIDATE_EMAIL))));
    if (!$an) return [false, 'Keine gültige Empfänger-Adresse.'];
    if ($f = np_mail_fehlt($c)) return [false, $f];
    $pfad = __DIR__ . '/lib/PHPMailer';
    if (!is_file("$pfad/PHPMailer.php")) return [false, 'PHPMailer fehlt (Ordner lib/PHPMailer).'];
    require_once "$pfad/Exception.php"; require_once "$pfad/PHPMailer.php"; require_once "$pfad/SMTP.php"; require_once "$pfad/OAuthTokenProvider.php"; require_once __DIR__ . '/_mail_oauth.php';
    $m = new \PHPMailer\PHPMailer\PHPMailer(true);
    try {
        $m->isSMTP(); $m->SMTPAuth = true;
        if ($c['methode'] === 'oauth2') {   // Google-Konto: immer Gmail-SMTP, Anmeldung mit frischem Access Token
            $m->Host = 'smtp.gmail.com'; $m->Port = 587; $m->SMTPSecure = \PHPMailer\PHPMailer\PHPMailer::ENCRYPTION_STARTTLS;
            $m->AuthType = 'XOAUTH2';
            $m->setOAuth(new NP_Google_OAuth((string)$c['oauth_client_id'], (string)$c['oauth_client_secret'], (string)$c['oauth_refresh_token'], (string)$c['oauth_email']));
            $c['benutzer'] = $c['oauth_email'];
        } else {
            $m->Host = (string)$c['host']; $m->Port = (int)$c['port'] ?: 587;
            $m->SMTPSecure = $c['sicherheit'] === 'ssl' ? \PHPMailer\PHPMailer\PHPMailer::ENCRYPTION_SMTPS : \PHPMailer\PHPMailer\PHPMailer::ENCRYPTION_STARTTLS;
            $m->Username = (string)$c['benutzer']; $m->Password = (string)$c['passwort'];
        }
        $m->Timeout = 12; $m->CharSet = 'UTF-8';
        $von = filter_var($c['absender'], FILTER_VALIDATE_EMAIL) ? $c['absender'] : $c['benutzer'];
        $m->setFrom($von, $c['absender_name'] !== '' ? $c['absender_name'] : np_titel());
        foreach ($an as $x) $m->addAddress($x);
        $m->isHTML(true); $m->Subject = $betreff; $m->Body = $html;
        $m->AltBody = trim(html_entity_decode(strip_tags(str_replace(['<br>', '</tr>', '</p>'], ["\n", "\n", "\n\n"], $html)), ENT_QUOTES, 'UTF-8'));
        $m->send();
        return [true, ''];
    } catch (\Throwable $e) {
        return [false, 'Versand fehlgeschlagen: ' . ($m->ErrorInfo ?: $e->getMessage())];
    }
}

/* ---------- Vorlagen (Texte bearbeitbar, Wertetabelle fest) ---------- */
function np_mail_vorlagen_standard(): array {
    $warn = 'Warst du das nicht? Dann ändere sofort dein Passwort und melde unter „Mein Konto“ unbekannte Geräte und Anmeldungen ab.';
    return [
        'neues_geraet' => ['name' => 'Anmeldung von neuem Gerät', 'werte' => ['konto', 'methode', 'geraet', 'ip', 'zeitpunkt'],
            'betreff' => '🔓 Neue Anmeldung – {{netzplan}}', 'titel' => 'Anmeldung von einem neuen Gerät',
            'intro' => 'Mit dem Konto „{{konto}}“ hat sich jemand von einem Gerät angemeldet, das dafür noch nicht benutzt wurde.', 'outro' => $warn],
        'sperre_konto' => ['name' => 'Konto gesperrt', 'werte' => ['konto', 'versuche', 'ip', 'geraet', 'zeitpunkt'],
            'betreff' => '⚠️ Konto gesperrt – {{netzplan}}', 'titel' => 'Konto nach Fehlversuchen gesperrt',
            'intro' => 'Für das Konto „{{konto}}“ gab es zu viele falsche Anmeldeversuche. Es ist für {{minuten}} Minuten gesperrt.',
            'outro' => 'Warst du das nicht? Dann versucht vermutlich jemand, das Passwort zu erraten. Ein Admin kann die Sperre unter Konten aufheben.'],
        'sperre_ip' => ['name' => 'IP-Adresse gesperrt', 'werte' => ['ip', 'versuche', 'geraet', 'zeitpunkt'],
            'betreff' => '⚠️ Anmeldung gesperrt – {{netzplan}}', 'titel' => 'IP-Adresse nach Fehlversuchen gesperrt',
            'intro' => 'Von einer IP-Adresse gab es zu viele falsche Anmeldeversuche. Sie ist für {{minuten}} Minuten gesperrt.', 'outro' => ''],
        'netz_neu' => ['name' => 'Neues Gerät im Netz', 'werte' => ['anzahl', 'geraete', 'zeitpunkt'],
            'betreff' => '🆕 Neues Gerät im Netz – {{netzplan}}', 'titel' => 'Neues Gerät im Netz',
            'intro' => 'Der Netzwerk-Scan hat ein Gerät gefunden, das bisher noch nie im Netz war und nicht im Plan eingetragen ist.',
            'outro' => 'Kennst du es nicht? Dann schau in der IP-Liste nach, woher es kommt – im Zweifel das WLAN-Passwort ändern.'],
        'geraet_offline' => ['name' => 'Gerät offline', 'werte' => ['geraet', 'ip', 'seit'],
            'betreff' => '🔴 {{geraet}} ist offline – {{netzplan}}', 'titel' => '{{geraet}} ist offline',
            'intro' => 'Das Gerät antwortet seit {{seit}} nicht mehr.', 'outro' => ''],
        'geraet_online' => ['name' => 'Gerät wieder online', 'werte' => ['geraet', 'ip', 'dauer', 'zeitpunkt'],
            'betreff' => '🟢 {{geraet}} ist wieder da – {{netzplan}}', 'titel' => '{{geraet}} ist wieder online',
            'intro' => 'Das Gerät war {{dauer}} nicht erreichbar und antwortet jetzt wieder.', 'outro' => ''],
        'stoerung' => ['name' => 'Störung', 'werte' => ['bereich', 'fehler', 'beginn', 'zuletzt', 'ablauf'],
            'betreff' => '⚠️ Störung: {{bereich}} – {{netzplan}}', 'titel' => 'Störung: {{bereich}}',
            'intro' => 'Seit {{beginn}} klappt das nicht mehr. Der Netzplan versucht es von selbst weiter und meldet sich, wenn es wieder klappt.', 'outro' => ''],
        'stoerung_ende' => ['name' => 'Störung behoben', 'werte' => ['bereich', 'stoerdauer', 'zeitpunkt'],
            'betreff' => '✅ Behoben: {{bereich}} – {{netzplan}}', 'titel' => 'Behoben: {{bereich}}',
            'intro' => 'Es klappt wieder, du musst nichts tun.', 'outro' => ''],
        'test' => ['name' => 'Test-Mail', 'werte' => ['konto', 'geraet', 'ip', 'zeitpunkt'],
            'betreff' => '✅ Test – {{netzplan}}', 'titel' => 'Test-Mail', 'intro' => 'Der Mailversand des Netzplans funktioniert.', 'outro' => ''],
    ];
}
/** Bezeichnungen der Platzhalter (für Tabelle und Hilfe) */
function np_mail_platzhalter(): array {
    return ['netzplan' => 'Name des Netzplans', 'konto' => 'Konto', 'methode' => 'Anmeldung mit', 'geraet' => 'Gerät', 'ip' => 'IP-Adresse',
        'zeitpunkt' => 'Zeitpunkt', 'versuche' => 'Fehlversuche', 'minuten' => 'Minuten gesperrt',
        'anzahl' => 'Anzahl', 'geraete' => 'Geräte', 'seit' => 'Offline seit', 'dauer' => 'Nicht erreichbar',
        'bereich' => 'Bereich', 'fehler' => 'Fehler', 'beginn' => 'Gestört seit', 'stoerdauer' => 'Dauer der Störung', 'zuletzt' => 'Zuletzt geklappt', 'ablauf' => 'Zertifikat gültig bis'];
}
function np_mail_vorlagen(): array {
    $eig = np_lesen('mailvorlagen', []); $v = np_mail_vorlagen_standard();
    foreach ($v as $k => &$x) foreach (['betreff', 'titel', 'intro', 'outro'] as $f) {
        $t = $eig[$k][$f] ?? null; if (is_string($t) && trim($t) !== '') $x[$f] = $t;
    }
    return $v;
}
function np_mail_ersetzen(string $t, array $w): string {
    return preg_replace_callback('/\{\{\s*([a-z_]+)\s*\}\}/', fn($m) => array_key_exists($m[1], $w) ? (string)$w[$m[1]] : $m[0], $t);
}
/** Betreff + HTML einer Vorlage mit Werten (vorlage = eigene Texte, sonst gespeicherte) */
function np_mail_bauen(string $art, array $w, ?array $vorlage = null): array {
    $v = $vorlage ?? (np_mail_vorlagen()[$art] ?? null);
    if (!$v) return ['', ''];
    $w += ['netzplan' => np_titel(), 'minuten' => (string)NP_SPERRE_MIN];
    $namen = np_mail_platzhalter(); $tab = [];
    foreach (np_mail_vorlagen_standard()[$art]['werte'] as $k) if (isset($w[$k]) && $w[$k] !== '') $tab[$namen[$k]] = $w[$k];
    return [np_mail_ersetzen($v['betreff'], $w), np_mail_html(np_mail_ersetzen($v['titel'], $w), np_mail_ersetzen($v['intro'], $w), $tab, np_mail_ersetzen($v['outro'], $w))];
}
function np_mail_beispiel(string $art): array {
    if (in_array($art, ['geraet_offline', 'geraet_online'], true)) return ['geraet' => 'NAS', 'ip' => '192.168.1.10', 'seit' => np_mail_zeit(), 'dauer' => '25 Minuten', 'zeitpunkt' => np_mail_zeit()];
    if ($art === 'stoerung') return ['bereich' => 'Sicherung', 'fehler' => 'In „/mnt/nas/netzplan“ kann nicht gespeichert werden: keine Schreibrechte.', 'beginn' => np_mail_zeit(), 'zuletzt' => np_mail_zeit()];
    if ($art === 'stoerung_ende') return ['bereich' => 'Sicherung', 'stoerdauer' => '5 Std. 20 Min.', 'zeitpunkt' => np_mail_zeit()];
    if ($art === 'netz_neu') return ['anzahl' => '1', 'geraete' => "Galaxy-S25 – 192.168.1.57 (a4:c3:f0:12:34:56)", 'zeitpunkt' => np_mail_zeit()];
    return ['konto' => 'max', 'methode' => 'Passkey', 'geraet' => 'Edge auf Windows', 'ip' => '192.168.1.23', 'zeitpunkt' => np_mail_zeit(), 'versuche' => $art === 'sperre_ip' ? (string)NP_SPERRE_IP : (string)NP_SPERRE_KONTO];
}

/** Einheitliches Aussehen: Titel, Einleitung, Tabelle mit Werten, Hinweis, Knopf zum Netzplan */
function np_mail_html(string $titel, string $einleitung, array $werte, string $hinweis = ''): string {
    $e = fn($x) => htmlspecialchars((string)$x, ENT_QUOTES, 'UTF-8');
    $abs = fn($x) => implode('', array_map(fn($p) => '<p style="margin:0 0 12px">' . nl2br($e(trim($p))) . '</p>', array_filter(preg_split('/\n\s*\n/', trim($x)), fn($p) => trim($p) !== '')));
    $plan = json_decode((string)@file_get_contents(__DIR__ . '/netzplan.json'), true);
    $farbe = preg_match('/^#[0-9a-f]{6}$/i', (string)($plan['meta']['accent'] ?? '')) ? $plan['meta']['accent'] : '#2563eb';
    $zeilen = '';
    foreach ($werte as $k => $v) $zeilen .= '<tr><td style="padding:6px 14px 6px 0;color:#6b7280;white-space:nowrap;vertical-align:top">' . $e($k) . '</td><td style="padding:6px 0;font-weight:600">' . nl2br($e($v)) . '</td></tr>';
    $link = np_mail_link();
    return '<!DOCTYPE html><html lang="de"><body style="margin:0;background:#f3f4f6;font:15px/1.5 -apple-system,Segoe UI,Roboto,sans-serif;color:#111827">'
        . '<div style="max-width:560px;margin:0 auto;padding:24px 14px"><div style="background:#fff;border-radius:14px;padding:24px 26px;border:1px solid #e5e7eb">'
        . '<div style="font-size:13px;color:#6b7280;margin-bottom:6px">' . $e(np_titel()) . '</div>'
        . '<h1 style="font-size:20px;margin:0 0 12px">' . $e($titel) . '</h1>'
        . $abs($einleitung)
        . ($zeilen !== '' ? '<table style="border-collapse:collapse;font-size:14px;margin:2px 0 16px">' . $zeilen . '</table>' : '')
        . (trim($hinweis) !== '' ? '<div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:10px;padding:10px 14px 0;font-size:14px;margin:0 0 16px">' . $abs($hinweis) . '</div>' : '')
        . ($link ? '<a href="' . $e($link) . '" style="display:inline-block;background:' . $e($farbe) . ';color:#fff;text-decoration:none;padding:10px 18px;border-radius:9px;font-weight:600">Netzplan öffnen</a>' : '')
        . '</div><p style="font-size:12px;color:#9ca3af;text-align:center;margin:12px 0 0">Automatischer Hinweis des Netzplans. Einstellen unter ⚙ Einstellungen → Benachrichtigungen.</p></div></body></html>';
}
function np_mail_zeit(): string {
    $tz = ini_get('date.timezone') ?: 'Europe/Berlin';
    try { return (new DateTime('now', new DateTimeZone($tz)))->format('d.m.Y H:i:s'); } catch (\Throwable $e) { return date('d.m.Y H:i:s'); }
}
/** Adresse des Netzplans merken (für Mails aus dem Netzwerk-Scan, die ohne Browser-Anfrage verschickt werden) */
function np_adresse_merken(): void {
    $l = np_mail_link_aus_anfrage();
    if ($l !== '' && (np_lesen('adresse', [])['url'] ?? '') !== $l) np_schreiben('adresse', ['url' => $l]);
}
function np_mail_link(): string {
    $l = np_mail_link_aus_anfrage();
    return $l !== '' ? $l : (string)(np_lesen('adresse', [])['url'] ?? '');
}
function np_mail_link_aus_anfrage(): string {
    $h = (string)($_SERVER['HTTP_X_FORWARDED_HOST'] ?? $_SERVER['HTTP_HOST'] ?? '');
    $h = trim(explode(',', $h)[0]);
    if (!preg_match('/^[A-Za-z0-9.\-]+(:\d+)?$/', $h)) return '';
    $name = !preg_match('/^(\d+\.){3}\d+(:\d+)?$/', $h) && !str_starts_with($h, 'localhost');
    return ($name ? 'https://' : 'http://') . $h . np_pfad();
}

/** Hinweis verschicken; Ergebnis landet im Anmeldeprotokoll (damit ein Fehler nicht unbemerkt bleibt) */
function np_hinweis(string $schalter, string $art, array $konto_mails, array $werte): bool {
    $c = np_mail_config();
    if (empty($c['aktiv']) || empty($c[$schalter])) return false;
    [$betreff, $html] = np_mail_bauen($art, $werte);
    [$ok, $f] = np_mail_senden(array_merge([(string)$c['admin_email']], $konto_mails), $betreff, $html, $c);
    if (!$ok) np_protokoll('', 'Hinweis-Mail nicht verschickt: ' . $f, false);
    return $ok;
}

/**
 * Nach einer erfolgreichen Anmeldung: Ist dieses Gerät für dieses Konto neu? (langlebiger Cookie wie auf der Webseite,
 * zusätzlich pro Konto gemerkt – ein Gerät, das nur ein anderes Konto kennt, gilt für dieses Konto als neu)
 */
function np_neues_geraet_pruefen(array $k, string $methode): void {
    $t = (string)($_COOKIE[np_cookie(NP_GERAET_COOKIE)] ?? '');
    if (!preg_match('/^[a-f0-9]{32}$/', $t)) $t = bin2hex(random_bytes(16));
    if (!headers_sent()) setcookie(np_cookie(NP_GERAET_COOKIE), $t, ['expires' => time() + 365 * 86400, 'path' => np_pfad(), 'secure' => np_https(), 'httponly' => true, 'samesite' => 'Lax']);
    $h = hash('sha256', $t); $neu = false;
    np_konto_aendern($k['id'], function (&$x) use ($h, &$neu) {
        $l = is_array($x['geraete_bekannt'] ?? null) ? $x['geraete_bekannt'] : [];
        if (in_array($h, $l, true)) { $l = array_values(array_diff($l, [$h])); }   // nach hinten (zuletzt benutzt)
        else $neu = true;
        $l[] = $h; $x['geraete_bekannt'] = array_slice($l, -50);
    }, false);
    if (!$neu) return;
    np_protokoll($k['name'], 'neues Gerät: ' . np_geraet_name(), true);
    $ip = np_ip() . (np_ip_geteilt() ? ' (über die Firewall)' : '');
    np_hinweis('bei_neues_geraet', 'neues_geraet', [(string)($k['email'] ?? '')],
        ['konto' => $k['name'], 'methode' => $methode, 'geraet' => np_geraet_name(), 'ip' => $ip, 'zeitpunkt' => np_mail_zeit()]);
}

/** Nach einer neuen Sperre (aus np_fehlversuch) */
function np_hinweis_sperre(string $schluessel, int $n): void {
    $ip = np_ip() . (np_ip_geteilt() ? ' (über die Firewall)' : '');
    if (str_starts_with($schluessel, 'konto:')) {
        $name = substr($schluessel, 6); $k = np_konto_name($name);
        np_hinweis('bei_sperre', 'sperre_konto', [(string)($k['email'] ?? '')],
            ['konto' => $k['name'] ?? $name, 'versuche' => (string)$n, 'ip' => $ip, 'geraet' => np_geraet_name(), 'zeitpunkt' => np_mail_zeit()]);
    } else {
        np_hinweis('bei_sperre', 'sperre_ip', [], ['ip' => $ip, 'versuche' => (string)$n, 'geraet' => np_geraet_name(), 'zeitpunkt' => np_mail_zeit()]);
    }
}
