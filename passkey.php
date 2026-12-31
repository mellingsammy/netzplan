<?php
/**
 * Netzplan – Passkeys (JSON, nur POST mit Sicherheits-Token)
 *   login_start / login_ende   Anmelden mit Passkey (statt Passwort + Code; der Passkey prüft Fingerabdruck/PIN selbst)
 *   reg_start / reg_ende       Passkey zum eigenen Konto hinzufügen (angemeldet)
 *   liste / loeschen / umbenennen  eigene Passkeys
 */
declare(strict_types=1);
require __DIR__ . '/_konto.php';
require __DIR__ . '/_passkey.php';

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');
function aus(array $d, int $code = 200): void { http_response_code($code); echo json_encode(['ok' => $code < 400] + $d, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES); exit; }
function fehler(string $m, int $code = 400): void { aus(['error' => $m], $code); }

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') fehler('Nur POST', 405);
np_sitzung();
if (!np_csrf_ok($_SERVER['HTTP_X_CSRF_TOKEN'] ?? null)) fehler('Die Seite war zu lange offen – bitte neu laden.', 403);
if (!pk_moeglich()) fehler('Passkeys gehen nur über die HTTPS-Adresse (z. B. https://netzplan.beispiel.de).');
$in = json_decode((string)file_get_contents('php://input', false, null, 0, 50000), true);
$in = is_array($in) ? $in : [];
$aktion = (string)($_GET['aktion'] ?? '');

/** Antwort des Passkeys (navigator.credentials.get) prüfen → [Konto, Passkey, Authenticator-Daten, Id] oder Exception */
function pk_anmeldung_pruefen(array $in, string $challenge): array {
    $raw = pk_client((string)($in['clientDataJSON'] ?? ''), 'webauthn.get', $challenge);
    $ad = pk_b64d((string)($in['authenticatorData'] ?? ''));
    $a = pk_authdata($ad);
    if (!hash_equals(hash('sha256', pk_host(), true), $a['rpIdHash'])) throw new Exception('Falsche Adresse');
    if (!$a['up'] || !$a['uv']) throw new Exception('Der Passkey hat Fingerabdruck/PIN nicht bestätigt.');
    $id = (string)($in['id'] ?? '');
    $konto = null; $pk = null;
    foreach (np_konten() as $k) foreach ($k['passkeys'] ?? [] as $p) if (hash_equals((string)$p['id'], $id)) { $konto = $k; $pk = $p; }
    if (!$konto) throw new Exception('Diesen Passkey kennt der Netzplan nicht (gelöscht oder zu einem anderen Gerät gehörend).');
    $sig = pk_b64d((string)($in['signature'] ?? ''));
    $key = openssl_pkey_get_public($pk['pem']);
    if (!$key || openssl_verify($ad . hash('sha256', $raw, true), $sig, $key, OPENSSL_ALGO_SHA256) !== 1) throw new Exception('Die Signatur des Passkeys stimmt nicht.');
    if ($a['count'] > 0 && $a['count'] <= (int)($pk['count'] ?? 0)) throw new Exception('Der Passkey meldet einen veralteten Zähler – möglicherweise kopiert.');
    return [$konto, $pk, $a, $id];
}
function pk_zaehler(string $konto_id, string $id, int $cnt): void {
    np_konto_aendern($konto_id, function (&$k) use ($id, $cnt) { foreach ($k['passkeys'] as &$p) if ($p['id'] === $id) { $p['count'] = $cnt; $p['zuletzt'] = time(); } }, false);
}

/* ---------- Anmelden mit Passkey ---------- */
if ($aktion === 'login_start') {
    if ($rest = np_gesperrt()) fehler('Zu viele Fehlversuche. Bitte in ' . max(1, (int)ceil($rest / 60)) . ' Minuten noch einmal versuchen.');
    $c = random_bytes(32); $_SESSION['pk'] = ['art' => 'login', 'c' => pk_b64e($c), 'zeit' => time(), 'merken' => !empty($in['merken'])];
    aus(['optionen' => ['challenge' => pk_b64e($c), 'rpId' => pk_host(), 'userVerification' => 'required', 'timeout' => 60000, 'allowCredentials' => []]]);
}
if ($aktion === 'login_ende') {
    $s = $_SESSION['pk'] ?? null; unset($_SESSION['pk']);
    if (!is_array($s) || $s['art'] !== 'login' || $s['zeit'] < time() - 300) fehler('Die Anfrage ist abgelaufen – bitte noch einmal versuchen.');
    if ($rest = np_gesperrt()) fehler('Zu viele Fehlversuche. Bitte später noch einmal versuchen.');
    try {
        [$konto, $pk, $a, $id] = pk_anmeldung_pruefen($in, $s['c']);
        if (!np_hat_totp($konto)) throw new Exception('Für dieses Konto muss zuerst die Code-App eingerichtet werden (mit Passwort anmelden).');
    } catch (Throwable $e) {
        np_fehlversuch(''); np_protokoll(isset($konto['name']) ? $konto['name'] : '?', 'Passkey abgelehnt: ' . $e->getMessage(), false);
        fehler($e->getMessage());
    }
    pk_zaehler($konto['id'], $id, (int)$a['count']);
    np_erfolg($konto['name']);
    $konto = np_konto($konto['id']);
    if (!empty($konto['pw_aendern'])) {   // vom Admin gesetztes Passwort: erst eigenes festlegen (anmelden.php zeigt den Schritt)
        $_SESSION['np_schritt'] = ['art' => 'pwneu', 'id' => $konto['id'], 'version' => (int)($konto['version'] ?? 0), 'merken' => (bool)$s['merken'], 'methode' => 'Passkey', 'text' => 'mit Passkey „' . ($pk['name'] ?? '') . '“ angemeldet', 'zeit' => time()];
        aus([]);
    }
    np_protokoll($konto['name'], 'mit Passkey „' . ($pk['name'] ?? '') . '“ angemeldet' . ($s['merken'] ? ' (angemeldet bleiben)' : ''), true);
    np_anmelden(np_konto($konto['id']), (bool)$s['merken']);
    np_neues_geraet_pruefen(np_konto($konto['id']), 'Passkey');
    aus([]);
}

/* ---------- Eigene Passkeys (angemeldet) ---------- */
$ich = np_aktuell();
if (!$ich) fehler('Nicht angemeldet', 401);

/* Bestätigung vor Sicherheitsänderungen – nur mit einem eigenen Passkey */
if ($aktion === 'bestaetigen_start') {
    $eigene = array_map(fn($p) => ['type' => 'public-key', 'id' => $p['id']], $ich['passkeys'] ?? []);
    if (!$eigene) fehler('Dein Konto hat noch keinen Passkey – bitte mit dem Code bestätigen.');
    $c = random_bytes(32); $_SESSION['pk'] = ['art' => 'bestaetigen', 'c' => pk_b64e($c), 'zeit' => time()];
    aus(['optionen' => ['challenge' => pk_b64e($c), 'rpId' => pk_host(), 'userVerification' => 'required', 'timeout' => 60000, 'allowCredentials' => $eigene]]);
}
if ($aktion === 'bestaetigen_ende') {
    $s = $_SESSION['pk'] ?? null; unset($_SESSION['pk']);
    if (!is_array($s) || $s['art'] !== 'bestaetigen' || $s['zeit'] < time() - 300) fehler('Die Anfrage ist abgelaufen – bitte noch einmal versuchen.');
    try {
        [$konto, $pk, $a, $id] = pk_anmeldung_pruefen($in, $s['c']);
        if ($konto['id'] !== $ich['id']) throw new Exception('Das ist ein Passkey eines anderen Kontos.');
    } catch (Throwable $e) { np_fehlversuch($ich['name']); np_protokoll($ich['name'], 'Bestätigung mit Passkey abgelehnt: ' . $e->getMessage(), false); fehler($e->getMessage()); }
    pk_zaehler($ich['id'], $id, (int)$a['count']);
    np_bestaetigt_setzen();
    aus([]);
}
if ($aktion === 'reg_start' || $aktion === 'loeschen') np_bestaetigung_noetig();

if ($aktion === 'liste') {
    aus(['passkeys' => array_map(fn($p) => ['id' => $p['id'], 'name' => $p['name'] ?? 'Passkey', 'erstellt' => $p['erstellt'] ?? 0, 'zuletzt' => $p['zuletzt'] ?? 0], $ich['passkeys'] ?? [])]);
}
if ($aktion === 'reg_start') {
    $c = random_bytes(32); $_SESSION['pk'] = ['art' => 'reg', 'c' => pk_b64e($c), 'zeit' => time()];
    aus(['optionen' => [
        'challenge' => pk_b64e($c),
        'rp' => ['id' => pk_host(), 'name' => np_titel()],
        'user' => ['id' => pk_b64e($ich['id']), 'name' => $ich['name'], 'displayName' => $ich['name']],
        'pubKeyCredParams' => [['type' => 'public-key', 'alg' => -7], ['type' => 'public-key', 'alg' => -257]],
        'authenticatorSelection' => ['residentKey' => 'required', 'requireResidentKey' => true, 'userVerification' => 'required'],
        'excludeCredentials' => array_map(fn($p) => ['type' => 'public-key', 'id' => $p['id']], $ich['passkeys'] ?? []),
        'attestation' => 'none', 'timeout' => 120000,
    ]]);
}
if ($aktion === 'reg_ende') {
    $s = $_SESSION['pk'] ?? null; unset($_SESSION['pk']);
    if (!is_array($s) || $s['art'] !== 'reg' || $s['zeit'] < time() - 300) fehler('Die Anfrage ist abgelaufen – bitte noch einmal versuchen.');
    try {
        pk_client((string)($in['clientDataJSON'] ?? ''), 'webauthn.create', $s['c']);
        $o = 0; $att = pk_cbor(pk_b64d((string)($in['attestationObject'] ?? '')), $o);
        $a = pk_authdata((string)($att['authData'] ?? ''));
        if (!hash_equals(hash('sha256', pk_host(), true), $a['rpIdHash'])) throw new Exception('Falsche Adresse');
        if (!$a['up'] || !$a['uv'] || empty($a['credId'])) throw new Exception('Der Passkey hat Fingerabdruck/PIN nicht bestätigt.');
        [$pem, $alg] = pk_cose_pem($a['cose']);
        if (!openssl_pkey_get_public($pem)) throw new Exception('Schlüssel unlesbar');
    } catch (Throwable $e) { fehler($e->getMessage()); }
    $id = pk_b64e($a['credId']);
    foreach (np_konten() as $k) foreach ($k['passkeys'] ?? [] as $p) if ($p['id'] === $id) fehler('Dieser Passkey ist schon eingetragen.');
    $name = trim(mb_substr((string)($in['name'] ?? ''), 0, 60)) ?: np_geraet_name();
    $neu = ['id' => $id, 'pem' => $pem, 'alg' => $alg, 'count' => $a['count'], 'name' => $name, 'erstellt' => time(), 'zuletzt' => 0];
    np_konto_aendern($ich['id'], function (&$k) use ($neu) { $k['passkeys'] = array_values($k['passkeys'] ?? []); $k['passkeys'][] = $neu; });
    np_protokoll($ich['name'], "Passkey hinzugefügt: $name", true);
    aus([]);
}
if ($aktion === 'loeschen' || $aktion === 'umbenennen') {
    $id = (string)($in['id'] ?? ''); $name = trim(mb_substr((string)($in['name'] ?? ''), 0, 60));
    $alt = ''; foreach ($ich['passkeys'] ?? [] as $p) if ($p['id'] === $id) $alt = $p['name'] ?? '';
    np_konto_aendern($ich['id'], function (&$k) use ($id, $aktion, $name) {
        if ($aktion === 'loeschen') $k['passkeys'] = array_values(array_filter($k['passkeys'] ?? [], fn($p) => $p['id'] !== $id));
        else foreach ($k['passkeys'] as &$p) if ($p['id'] === $id && $name !== '') $p['name'] = $name;
    });
    np_protokoll($ich['name'], $aktion === 'loeschen' ? "Passkey gelöscht: $alt" : "Passkey umbenannt: $alt → $name", true);
    aus([]);
}
fehler('Unbekannte Aktion');
