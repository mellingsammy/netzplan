<?php
/**
 * Netzplan – Google-Konto für den Mailversand verbinden (OAuth2, wie auf der Webseite).
 *   oauth.php?start   → weiter zu Google (nur Admin, frisch bestätigt, nicht per QR-Code angemeldet)
 *   oauth.php?code=…  → Rücksprung von Google: Code gegen Refresh Token tauschen und speichern
 * Google verlangt eine HTTPS-Adresse mit Namen – über die IP-Adresse geht das Verbinden nicht.
 */
declare(strict_types=1);
require __DIR__ . '/_konto.php';
header('Cache-Control: no-store');
header('Referrer-Policy: no-referrer');

$zurueck = function (string $meldung, bool $ok) {
    if (!empty(np_lesen('einrichtung', [])['aktiv'])) {   // aus dem Einrichtungsassistenten: dorthin zurück
        np_sitzung(); $_SESSION['np_assi_' . ($ok ? 'ok' : 'fehler')] = $meldung; header('Location: einrichten.php'); exit;
    }
    header('Location: ./?mail' . ($ok ? 'ok' : 'fehler') . '=' . rawurlencode($meldung)); exit;
};
$ich = np_aktuell();
if (!$ich) { header('Location: anmelden.php'); exit; }
if (empty($ich['admin']) || np_qr_ist_sitzung()) $zurueck('Das darf nur ein Admin (und nicht bei einer Anmeldung per QR-Code).', false);
$redirect = np_oauth_redirect();
if ($redirect === '') $zurueck('Google-Konto verbinden geht nur über die HTTPS-Adresse mit Namen (z. B. https://netzplan.beispiel.de), nicht über die IP-Adresse.', false);
$c = np_mail_config();

if (isset($_GET['start'])) {
    if (!np_csrf_ok($_GET['t'] ?? null)) $zurueck('Die Seite war zu lange offen – bitte neu laden und noch einmal versuchen.', false);
    if (!np_bestaetigt()) $zurueck('Bitte zuerst bestätigen, dass du es bist, und dann noch einmal „Mit Google verbinden“.', false);
    if ($c['oauth_client_id'] === '' || $c['oauth_client_secret'] === '') $zurueck('Bitte zuerst Client-ID und Client-Secret eintragen und speichern.', false);
    $_SESSION['np_oauth_state'] = bin2hex(random_bytes(16));
    header('Location: https://accounts.google.com/o/oauth2/v2/auth?' . http_build_query([
        'client_id' => $c['oauth_client_id'], 'redirect_uri' => $redirect, 'response_type' => 'code',
        'scope' => 'https://mail.google.com/ email',   // SMTP braucht den vollen Mail-Scope; „email“ für die Adresse des Kontos
        'access_type' => 'offline', 'prompt' => 'consent', 'state' => $_SESSION['np_oauth_state'],
    ]));
    exit;
}

/* Rücksprung von Google */
$state = (string)($_SESSION['np_oauth_state'] ?? ''); unset($_SESSION['np_oauth_state']);
if (isset($_GET['error'])) $zurueck('Google hat die Verbindung abgelehnt: ' . mb_substr((string)$_GET['error'], 0, 80), false);
if ($state === '' || !hash_equals($state, (string)($_GET['state'] ?? ''))) $zurueck('Sicherheitsprüfung fehlgeschlagen – bitte noch einmal „Mit Google verbinden“.', false);
if (empty($_GET['code'])) $zurueck('Kein Code von Google erhalten.', false);

[$code, $j, $err] = np_oauth_post('https://oauth2.googleapis.com/token', ['code' => (string)$_GET['code'], 'client_id' => $c['oauth_client_id'],
    'client_secret' => $c['oauth_client_secret'], 'redirect_uri' => $redirect, 'grant_type' => 'authorization_code']);
if ($code !== 200) $zurueck('Google-Anmeldung fehlgeschlagen: ' . ($j['error_description'] ?? $j['error'] ?? ($err ?: "HTTP $code")), false);
if (!str_contains((string)($j['scope'] ?? ''), 'https://mail.google.com/'))
    $zurueck('Google hat die Gmail-Berechtigung nicht erteilt. Bitte noch einmal verbinden und auf der Google-Seite das Häkchen bei „E-Mails … senden“ setzen.', false);
if (empty($j['refresh_token']))
    $zurueck('Google hat keinen Refresh Token geschickt. Bitte unter myaccount.google.com/permissions den Zugriff dieser App entfernen und dann noch einmal verbinden.', false);
$mail = '';
if (!empty($j['access_token'])) { [, $u] = np_oauth_post('https://www.googleapis.com/oauth2/v2/userinfo', [], (string)$j['access_token']); $mail = (string)($u['email'] ?? ''); }
if (!filter_var($mail, FILTER_VALIDATE_EMAIL)) $zurueck('Die Adresse des Google-Kontos ließ sich nicht ermitteln – bitte noch einmal verbinden.', false);

$c['oauth_refresh_token'] = (string)$j['refresh_token']; $c['oauth_email'] = $mail; $c['methode'] = 'oauth2';
np_speichern('mail', array_intersect_key($c, np_mail_standard()));
np_protokoll($ich['name'], 'Google-Konto für Mails verbunden: ' . $mail, true);
$zurueck('Mit Google verbunden (' . $mail . ').', true);
