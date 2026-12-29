<?php
/**
 * Netzplan – Anmeldung per QR-Code (Ablauf siehe _konto.php, „Anmeldung per QR-Code“)
 *   POST ?aktion=start   (PC, nicht angemeldet)  neuen QR-Code anfordern
 *   POST ?aktion=status  (PC)                    nachfragen; nach Bestätigung am Handy wird hier angemeldet
 *   GET  ?c=CODE         (Handy, angemeldet)     Gerät anzeigen, „Anmelden“ oder „Ablehnen“
 *   POST aktion=bestaetigen|ablehnen|beenden      Formular am Handy
 */
declare(strict_types=1);
require __DIR__ . '/_konto.php';
require __DIR__ . '/_seite.php';

header('X-Frame-Options: DENY');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');
header('Cache-Control: no-store');
if (($_GET['aktion'] ?? '') === '' && ($_SERVER['REQUEST_METHOD'] ?? '') === 'GET' && empty($_GET['r'])) {
    /* Noch bevor die Sitzung angefasst wird (sonst würde ein leerer Sitzungs-Cookie den echten überschreiben):
       die Kamera-App öffnet den Link „von außen“ – dabei schickt der Browser die Anmelde-Cookies (SameSite=Strict)
       nicht mit, man wäre scheinbar abgemeldet. Deshalb einmal von hier aus neu laden: dann sind sie dabei. */
    header('Content-Type: text/html; charset=utf-8');
    $c0 = (string)($_GET['c'] ?? ''); $z = 'qr.php?' . (np_qr_code_ok($c0) ? 'c=' . $c0 . '&' : '') . 'r=1';
    echo '<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">'
       . '<meta http-equiv="refresh" content="0;url=' . htmlspecialchars($z, ENT_QUOTES) . '"><title>Netzplan</title></head>'
       . '<body style="font:15px system-ui,sans-serif;padding:24px">Einen Moment … <a href="' . htmlspecialchars($z, ENT_QUOTES) . '">weiter</a>'
       . '<script>location.replace(' . json_encode($z) . ')</script></body></html>';
    exit;
}
np_sitzung();

/* ---------- PC-Seite (JSON) ---------- */
$api = (string)($_GET['aktion'] ?? '');
if ($api !== '') {
    header('Content-Type: application/json; charset=utf-8');
    $aus = function (array $d, int $code = 200) { http_response_code($code); echo json_encode(['ok' => $code < 400] + $d, JSON_UNESCAPED_UNICODE); exit; };
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') $aus(['error' => 'Nur POST'], 405);
    if (!np_csrf_ok($_SERVER['HTTP_X_CSRF_TOKEN'] ?? null)) $aus(['error' => 'Die Seite war zu lange offen – bitte neu laden.'], 403);
    if (np_aktuell(false)) $aus(['status' => 'angemeldet']);

    if ($api === 'start') {
        if ($rest = np_gesperrt()) $aus(['error' => 'Zu viele Fehlversuche – bitte in ' . max(1, (int)ceil($rest / 60)) . ' Minuten noch einmal versuchen.'], 429);
        $sitz = hash('sha256', session_id()); $alt = (string)($_SESSION['qr_code'] ?? '');
        $code = np_qr_aendern(function (&$d) use ($sitz, $alt) {
            unset($d['anfragen'][$alt]);
            if (count($d['anfragen']) >= 30) return null;   // Schutz vor Massen-Anfragen
            $c = bin2hex(random_bytes(16));
            $d['anfragen'][$c] = ['erstellt' => time(), 'status' => 'offen', 'sitzung' => $sitz, 'geraet' => np_geraet_name(), 'ip' => np_ip(), 'konto' => null];
            return $c;
        });
        if ($code === null) $aus(['error' => 'Gerade sind zu viele QR-Codes offen – bitte kurz warten.'], 429);
        $_SESSION['qr_code'] = $code;
        $aus(['code' => $code, 'gueltig' => NP_QR_GUELTIG]);
    }

    if ($api === 'status') {
        $code = (string)($_SESSION['qr_code'] ?? '');
        $a = $code !== '' ? np_qr_anfrage($code) : null;
        if (!$a || !hash_equals((string)($a['sitzung'] ?? ''), hash('sha256', session_id()))) $aus(['status' => 'abgelaufen']);
        if ($a['status'] !== 'bestaetigt' || empty($a['konto'])) $aus(['status' => $a['status']]);
        $k = np_konto((string)$a['konto']);
        if (!$k || !np_hat_totp($k)) $aus(['status' => 'abgelehnt']);
        // Einlösen: Anfrage verbrauchen, Kurz-Anmeldung anlegen
        $sid = 'q_' . bin2hex(random_bytes(8));
        np_qr_aendern(function (&$d) use ($code, $sid, $k, $a) {
            if (isset($d['anfragen'][$code])) $d['anfragen'][$code]['status'] = 'eingeloest';
            $d['sitzungen'][$sid] = ['konto' => $k['id'], 'geraet' => $a['geraet'] ?? '', 'ip' => $a['ip'] ?? '', 'start' => time(), 'zuletzt' => time(), 'beendet' => false];
        });
        session_regenerate_id(true);
        $_SESSION = ['np_konto' => $k['id'], 'np_version' => (int)($k['version'] ?? 0), 'np_aktiv' => time(), 'csrf' => bin2hex(random_bytes(24)), 'np_qr' => $sid];
        np_erfolg($k['name']);
        np_protokoll($k['name'], 'per QR-Code angemeldet (am Handy bestätigt)', true);
        np_neues_geraet_pruefen($k, 'QR-Code (am Handy bestätigt)');
        $aus(['status' => 'angemeldet']);
    }
    $aus(['error' => 'Unbekannte Aktion'], 400);
}

/* ---------- Handy-Seite ---------- */
$code = (string)($_GET['c'] ?? $_POST['c'] ?? '');
$code = np_qr_code_ok($code) ? $code : '';
$ich = np_aktuell();
if (!$ich) {   // erst anmelden, danach geht es hier weiter (index.php leitet zurück)
    if ($code !== '') $_SESSION['qr_nach_login'] = $code;
    header('Location: anmelden.php'); exit;
}
$istQr = np_qr_ist_sitzung();
$e = fn($x) => htmlspecialchars((string)$x, ENT_QUOTES, 'UTF-8');

if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
    if (!np_csrf_ok($_POST['t'] ?? null)) { $_SESSION['qr_meldung'] = 'Die Seite war zu lange offen – bitte noch einmal versuchen.'; header('Location: qr.php'); exit; }
    $aktion = (string)($_POST['aktion'] ?? '');
    if (($aktion === 'bestaetigen' || $aktion === 'ablehnen') && $code !== '' && !$istQr) {
        $a = np_qr_anfrage($code);
        if ($a && in_array($a['status'], ['offen', 'gescannt'], true)) {
            $id = $ich['id'];
            np_qr_aendern(function (&$d) use ($code, $aktion, $id) {
                if (!isset($d['anfragen'][$code])) return;
                $d['anfragen'][$code]['status'] = $aktion === 'bestaetigen' ? 'bestaetigt' : 'abgelehnt';
                if ($aktion === 'bestaetigen') $d['anfragen'][$code]['konto'] = $id;
            });
            np_protokoll($ich['name'], ($aktion === 'bestaetigen' ? 'QR-Anmeldung freigegeben für ' : 'QR-Anmeldung abgelehnt für ') . ($a['geraet'] ?? '') . ' (' . ($a['ip'] ?? '') . ')', $aktion === 'bestaetigen');
            $_SESSION['qr_meldung'] = $aktion === 'bestaetigen' ? '✅ ' . ($a['geraet'] ?? 'Das Gerät') . ' wird jetzt angemeldet.' : 'Anmeldung abgelehnt.';
        } else $_SESSION['qr_meldung'] = 'Der QR-Code ist abgelaufen. Bitte am anderen Gerät einen neuen anzeigen lassen.';
    } elseif ($aktion === 'beenden') {
        if (np_qr_sitzung_beenden((string)($_POST['sitzung'] ?? ''), !empty($ich['admin']) ? null : $ich['id'])) { $_SESSION['qr_meldung'] = 'Abgemeldet.'; np_protokoll($ich['name'], 'QR-Anmeldung beendet', true); }
    }
    header('Location: qr.php'); exit;
}

$meldung = (string)($_SESSION['qr_meldung'] ?? ''); unset($_SESSION['qr_meldung']);
$a = null;
if ($code !== '' && !$istQr) {
    $a = np_qr_anfrage($code);
    if ($a && $a['status'] === 'offen') { np_qr_aendern(function (&$d) use ($code) { if (isset($d['anfragen'][$code])) $d['anfragen'][$code]['status'] = 'gescannt'; }); $a['status'] = 'gescannt'; }
}
$aktive = np_qr_aktiv($ich['id']);
$t = np_csrf();

np_seite_anfang('Anmeldung per QR-Code');
?>
<style>
dl.qrinfo{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;margin:4px 0 6px;font-size:14px}dl.qrinfo dt{color:var(--muted)}dl.qrinfo dd{margin:0;font-weight:600;word-break:break-word}
.zwei{display:flex;gap:10px}.zwei button{flex:1;margin-top:16px}
ul.qrl{list-style:none;padding:0;margin:8px 0 0}ul.qrl li{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 0;border-top:1px solid var(--line)}ul.qrl span{display:block;color:var(--muted);font-size:12.5px}
h2{font-size:14px;margin:20px 0 0;color:var(--muted);font-weight:600}
</style>
<?php if ($istQr && $code !== ''): ?>
  <h1>Nicht möglich</h1>
  <p class="sub">Dieses Gerät ist selbst nur per QR-Code angemeldet und kann deshalb keine weiteren Geräte freigeben.</p>
<?php elseif ($code !== '' && !$a): ?>
  <h1>QR-Code abgelaufen</h1>
  <p class="sub">Bitte am anderen Gerät einen neuen QR-Code anzeigen lassen und noch einmal scannen.</p>
<?php elseif ($a && $a['status'] === 'gescannt'): ?>
  <h1>Gerät anmelden?</h1>
  <p class="sub">Nur bestätigen, wenn du selbst gerade vor diesem Gerät sitzt.</p>
  <dl class="qrinfo">
    <dt>Gerät</dt><dd><?= $e($a['geraet'] ?? '') ?></dd>
    <dt>IP-Adresse</dt><dd><?= $e($a['ip'] ?? '') ?><?= np_ip_geteilt((string)($a['ip'] ?? '')) ? ' · über die Firewall' : '' ?></dd>
    <dt>Konto</dt><dd><?= $e($ich['name']) ?></dd>
    <dt>Dauer</dt><dd>höchstens <?= NP_QR_MAX / 60 ?> Min., nach <?= NP_QR_IDLE / 60 ?> Min. Pause abgemeldet</dd>
  </dl>
  <form method="post" class="zwei">
    <input type="hidden" name="t" value="<?= $e($t) ?>"><input type="hidden" name="c" value="<?= $e($code) ?>">
    <button class="primary" name="aktion" value="bestaetigen">Anmelden</button>
    <button name="aktion" value="ablehnen">Ablehnen</button>
  </form>
<?php else: ?>
  <h1>Anmeldung per QR-Code</h1>
  <?php if ($meldung): ?><div class="hinweis"><?= $e($meldung) ?></div><?php else: ?>
  <p class="sub">Auf einem anderen Gerät bei der Anmeldung „Mit dem Handy anmelden (QR-Code)“ aufklappen und den QR-Code mit diesem Handy scannen.</p><?php endif; ?>
<?php endif; ?>
<?php if (!($a && $a['status'] === 'gescannt')): ?>
  <h2>Per QR-Code mit deinem Konto angemeldet</h2>
  <?php if (!$aktive): ?><p class="sub" style="margin-top:6px">Zurzeit keine Geräte.</p><?php else: ?>
  <ul class="qrl">
    <?php foreach ($aktive as $s): ?>
    <li><div><b><?= $e($s['geraet']) ?></b><span><?= $e($s['ip']) ?> · seit <?= date('H:i', (int)$s['start']) ?> Uhr</span></div>
      <form method="post"><input type="hidden" name="t" value="<?= $e($t) ?>"><input type="hidden" name="sitzung" value="<?= $e($s['id']) ?>"><button name="aktion" value="beenden">Abmelden</button></form></li>
    <?php endforeach; ?>
  </ul><?php endif; ?>
  <div class="fuss"><a href="./" style="color:var(--muted);font-size:13px">Zum Netzplan</a></div>
<?php endif; ?>
<?php np_seite_ende();
