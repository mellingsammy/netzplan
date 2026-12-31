<?php
/**
 * Netzplan – Anmeldung: Passwort + Code-App (Pflicht), erstes Konto beim ersten Start, Notfall-Code, Abmelden
 */
declare(strict_types=1);
require __DIR__ . '/_konto.php';
require __DIR__ . '/_passkey.php';
require __DIR__ . '/_seite.php';

header('X-Frame-Options: DENY');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');
header('Cache-Control: no-store');

np_sitzung();
$fehler = ''; $hinweis = '';
const SCHRITT_MAX = 600;   // 10 Minuten für Code-Eingabe bzw. Einrichtung

function weiter(): void { header('Location: ./'); exit; }
/** Zweiter Faktor geschafft: anmelden – außer das Konto muss erst ein eigenes Passwort festlegen */
function fertig(array $k, bool $merken, string $text): void {
    if (!empty($k['pw_aendern'])) {
        $_SESSION['np_schritt'] = ['art' => 'pwneu', 'id' => $k['id'], 'version' => (int)($k['version'] ?? 0), 'merken' => $merken, 'text' => $text, 'zeit' => time()];
        return;
    }
    $methode = (string)($_SESSION['np_schritt']['methode'] ?? 'Passwort und Code');
    np_protokoll($k['name'], $text . ($merken ? ' (angemeldet bleiben)' : ''), true);
    np_anmelden($k, $merken);
    np_neues_geraet_pruefen($k, $methode);
    weiter();
}
function schritt(): ?array {
    $s = $_SESSION['np_schritt'] ?? null;
    if (!is_array($s) || ($s['zeit'] ?? 0) < time() - SCHRITT_MAX) { unset($_SESSION['np_schritt']); return null; }
    // Hat sich am Konto inzwischen etwas geändert (Passwort, Code-App, abgemeldet)? Dann gilt der angefangene Schritt nicht mehr –
    // sonst könnte eine offen gebliebene Seite z. B. eine schon eingerichtete Code-App ersetzen
    $k = np_konto((string)($s['id'] ?? ''));
    if (!$k || (int)($k['version'] ?? 0) !== (int)($s['version'] ?? -1) || ($s['art'] === 'einrichten' && np_hat_totp($k))) { unset($_SESSION['np_schritt']); return null; }
    return $s;
}

/* Abmelden */
if (isset($_GET['abmelden'])) {
    if (np_csrf_ok($_GET['t'] ?? null)) { $k = np_aktuell(false); np_sitzung_ende(true); if ($k) np_protokoll($k['name'], 'abgemeldet', true); }
    header('Location: anmelden.php'); exit;
}
if (np_aktuell()) weiter();

$ersterStart = !np_konten();
// Neue Installation: Server-Prüfung und „Neu oder Umzug“ kommen im Einrichtungsassistenten vor dem ersten Konto
$einrichtung = np_lesen('einrichtung', []);
if ($ersterStart && !empty($einrichtung['aktiv']) && in_array($einrichtung['schritt'] ?? 'pruefen', ['pruefen', 'start'], true)) { header('Location: einrichten.php'); exit; }
$hinweisText = (string)($_SESSION['np_hinweis'] ?? ''); unset($_SESSION['np_hinweis']);
$aktion = $_POST['aktion'] ?? '';
if ($aktion !== '' && !np_csrf_ok($_POST['t'] ?? null)) { $fehler = 'Die Seite war zu lange offen. Bitte noch einmal versuchen.'; $aktion = ''; }

if (in_array($aktion, ['code', 'einrichten', 'pwneu'], true) && !schritt()) { $fehler = 'Diese Anmeldung gilt nicht mehr. Bitte noch einmal von vorn anmelden.'; $aktion = ''; }
if ($aktion === 'abbrechen') { unset($_SESSION['np_schritt']); header('Location: anmelden.php'); exit; }

/* Erstes Konto (nur, solange es noch gar keins gibt, und nur aus den erlaubten Netzen) */
if ($aktion === 'erstes' && $ersterStart) {
    $name = trim((string)($_POST['name'] ?? '')); $pw = (string)($_POST['pw'] ?? ''); $pw2 = (string)($_POST['pw2'] ?? '');
    if (!np_ip_erlaubt()) $fehler = 'Das erste Konto lässt sich nur aus dem Heimnetz anlegen (Einstellung „Bearbeiten erlaubt aus“).';
    elseif ($pw !== $pw2) $fehler = 'Die beiden Passwörter stimmen nicht überein.';
    else {
        [$ok, $r] = np_konto_anlegen($name, $pw, true, []);
        if (!$ok) $fehler = $r;
        else { $_SESSION['np_schritt'] = ['art' => 'einrichten', 'id' => $r, 'version' => 0, 'secret' => np_totp_neu(), 'merken' => false, 'zeit' => time()];
               np_protokoll($name, 'erstes Konto (Admin) angelegt', true); }
    }
}

/* Name + Passwort */
if ($aktion === 'login') {
    $name = trim((string)($_POST['name'] ?? '')); $pw = (string)($_POST['pw'] ?? '');
    if ($rest = np_gesperrt($name)) $fehler = 'Zu viele Fehlversuche. Bitte in ' . max(1, (int)ceil($rest / 60)) . ' Minuten noch einmal versuchen.';
    else {
        $k = np_konto_name($name);
        $ok = password_verify($pw, $k['hash'] ?? '$2y$12$nLizKJi6U.FZLCdxRanD3emJD75GnX2KI4XZGJ3UcALtSsI.R3IHG');   // gleich lange Prüfung, auch wenn es den Namen nicht gibt
        if (!$k || !$ok) { np_fehlversuch($name); np_protokoll($name, 'falscher Name oder falsches Passwort', false); $fehler = 'Name oder Passwort stimmt nicht.'; }
        else {
            $merken = !empty($_POST['merken']);
            $_SESSION['np_schritt'] = !np_hat_totp($k)
                ? ['art' => 'einrichten', 'id' => $k['id'], 'version' => (int)($k['version'] ?? 0), 'secret' => np_totp_neu(), 'merken' => $merken, 'zeit' => time()]
                : ['art' => 'code', 'id' => $k['id'], 'version' => (int)($k['version'] ?? 0), 'merken' => $merken, 'zeit' => time()];
        }
    }
}

/* Code aus der App */
if ($aktion === 'code' && ($s = schritt()) && $s['art'] === 'code') {
    $k = np_konto($s['id']);
    if (!$k || ($rest = np_gesperrt($k['name']))) { $fehler = !$k ? 'Konto nicht gefunden.' : 'Zu viele Fehlversuche. Bitte in ' . max(1, (int)ceil($rest / 60)) . ' Minuten noch einmal versuchen.'; if (!$k) unset($_SESSION['np_schritt']); }
    else {
        $tz = np_totp_konto($k, (string)($_POST['code'] ?? ''));
        if ($tz === null) { np_fehlversuch($k['name']); np_protokoll($k['name'], 'falscher Code', false); $fehler = 'Der Code stimmt nicht (oder wurde schon benutzt). Bitte den aktuellen Code eingeben.'; }
        else {
            [$tid, $z] = $tz;
            np_konto_aendern($k['id'], function (&$x) use ($tid, $z) { $l = np_totps($x); foreach ($l as &$t) if ($t['id'] === $tid) { $t['zaehler'] = $z; $t['zuletzt'] = time(); } np_totps_setzen($x, $l); });
            np_erfolg($k['name']); fertig(np_konto($k['id']), (bool)$s['merken'], 'angemeldet');
        }
    }
}

/* Code-App einrichten (erstes Anmelden, nach Zurücksetzen oder Notfall) */
if ($aktion === 'einrichten' && ($s = schritt()) && $s['art'] === 'einrichten') {
    $k = np_konto($s['id']);
    $z = $k ? np_totp_pruefen($s['secret'], (string)($_POST['code'] ?? '')) : null;
    if (!$k) { unset($_SESSION['np_schritt']); $fehler = 'Konto nicht gefunden.'; }
    elseif ($z === null) { np_fehlversuch($k['name']); $fehler = 'Der Code stimmt nicht. Bitte die Uhrzeit am Handy prüfen und den aktuellen Code eingeben.'; }
    else {
        $sec = $s['secret'];
        $neu = false;   // unter der Sperre noch einmal prüfen: zwei offene Seiten können gleichzeitig abschicken
        np_konto_aendern($k['id'], function (&$x) use ($sec, $z, &$neu) { if (np_hat_totp($x)) return; np_totps_setzen($x, [np_totp_neu_eintrag($sec, 'Code-App', $z)]); $x['version'] = (int)($x['version'] ?? 0) + 1; $neu = true; });
        if (!$neu) { unset($_SESSION['np_schritt']); $fehler = 'Für dieses Konto ist schon eine Code-App eingerichtet. Bitte noch einmal anmelden.'; }
        else { np_erfolg($k['name']); fertig(np_konto($k['id']), (bool)$s['merken'], 'Code-App eingerichtet, angemeldet'); }
    }
}

/* Eigenes Passwort festlegen (Konto vom Admin angelegt oder Passwort vom Admin gesetzt) */
if ($aktion === 'pwneu' && ($s = schritt()) && $s['art'] === 'pwneu') {
    $k = np_konto($s['id']); $pw = (string)($_POST['pw'] ?? ''); $pw2 = (string)($_POST['pw2'] ?? '');
    if (!$k) { unset($_SESSION['np_schritt']); $fehler = 'Konto nicht gefunden.'; }
    elseif ($pw !== $pw2) $fehler = 'Die beiden Passwörter stimmen nicht überein.';
    elseif ($f = np_passwort_fehler($pw, $k['name'])) $fehler = $f;
    elseif (password_verify($pw, (string)$k['hash'])) $fehler = 'Bitte ein anderes Passwort wählen als das, das du bekommen hast.';
    else {
        $h = np_hash($pw);
        np_konto_aendern($k['id'], function (&$x) use ($h) { $x['hash'] = $h; unset($x['pw_aendern']); $x['version'] = (int)($x['version'] ?? 0) + 1; });
        np_protokoll($k['name'], 'eigenes Passwort festgelegt', true);
        fertig(np_konto($k['id']), (bool)$s['merken'], (string)($s['text'] ?? 'angemeldet'));
    }
}

/* Notfall-Code (angelegt per SSH mit tools/notfall_zugang.py). Ohne gültigen Code gibt es die Seite gar nicht. */
$notfall_offen = (function () { $n = np_lesen('notfall', []); return !empty($n['hash']) && ($n['bis'] ?? 0) >= time(); })();
if ($aktion === 'notfall' && !$notfall_offen) $aktion = '';
if ($aktion === 'notfall') {
    $name = trim((string)($_POST['name'] ?? '')); $code = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', (string)($_POST['code'] ?? '')));
    $pw = (string)($_POST['pw'] ?? ''); $pw2 = (string)($_POST['pw2'] ?? '');
    $n = np_lesen('notfall', []);
    if ($rest = np_gesperrt($name)) $fehler = 'Zu viele Fehlversuche. Bitte in ' . max(1, (int)ceil($rest / 60)) . ' Minuten noch einmal versuchen.';
    elseif (empty($n['hash']) || ($n['bis'] ?? 0) < time() || mb_strtolower($n['name'] ?? '') !== mb_strtolower($name) || !hash_equals((string)$n['hash'], hash('sha256', $code))) {
        np_fehlversuch($name); np_protokoll($name, 'falscher Notfall-Code', false); $fehler = 'Name oder Notfall-Code stimmt nicht (oder der Code ist abgelaufen).';
    } elseif ($pw !== $pw2) $fehler = 'Die beiden Passwörter stimmen nicht überein.';
    elseif ($f = np_passwort_fehler($pw, $name)) $fehler = $f;
    elseif (!($k = np_konto_name($name))) $fehler = 'Konto nicht gefunden.';
    else {
        $h = np_hash($pw);
        np_konto_aendern($k['id'], function (&$x) use ($h) { $x['hash'] = $h; np_totps_setzen($x, []); $x['merken'] = []; $x['passkeys'] = []; $x['version'] = (int)($x['version'] ?? 0) + 1; });
        $k = np_konto($k['id']);   // neuer Stand für den nächsten Schritt
        np_speichern('notfall', []); np_erfolg($name); np_protokoll($name, 'Passwort per Notfall-Code neu gesetzt', true);
        $_SESSION['np_schritt'] = ['art' => 'einrichten', 'id' => $k['id'], 'version' => (int)($k['version'] ?? 0), 'secret' => np_totp_neu(), 'merken' => false, 'zeit' => time()];
        $hinweis = 'Neues Passwort gespeichert. Jetzt noch die Code-App neu einrichten.';
    }
}

$s = schritt();
$t = np_csrf();
$titel = np_titel();
$e = fn($x) => htmlspecialchars((string)$x, ENT_QUOTES, 'UTF-8');
$notfall = isset($_GET['notfall']) && !$s && $notfall_offen;
np_seite_anfang('Anmelden');
?>
<?php if ($fehler): ?><div class="fehler"><?= $e($fehler) ?></div><?php endif; ?>
<?php if ($hinweisText): ?><div class="hinweis"><?= $e($hinweisText) ?></div><?php endif; ?>
<?php if ($hinweis): ?><div class="hinweis"><?= $e($hinweis) ?></div><?php endif; ?>

<?php if ($s && $s['art'] === 'code'): ?>
  <h1>Code aus der App</h1>
  <p class="sub">Den 6-stelligen Code aus deiner Code-App eingeben (z. B. Google Authenticator, Microsoft Authenticator, Bitwarden).</p>
  <form method="post" autocomplete="off">
    <input type="hidden" name="t" value="<?= $e($t) ?>"><input type="hidden" name="aktion" value="code">
    <input class="code" type="text" name="code" inputmode="numeric" pattern="[0-9 ]*" maxlength="7" autocomplete="one-time-code" autofocus required aria-label="Code">
    <button class="primary" type="submit">Anmelden</button>
  </form>
  <form method="post" class="fuss"><input type="hidden" name="t" value="<?= $e($t) ?>"><button class="link" name="aktion" value="abbrechen">Abbrechen</button></form>

<?php elseif ($s && $s['art'] === 'pwneu'): ?>
  <h1>Eigenes Passwort festlegen</h1>
  <p class="sub">Dein Passwort hat dir ein Admin gegeben. Leg jetzt dein eigenes fest – dann kennt es nur noch du.</p>
  <form method="post" autocomplete="off">
    <input type="hidden" name="t" value="<?= $e($t) ?>"><input type="hidden" name="aktion" value="pwneu">
    <input type="text" name="u" value="<?= $e(np_konto($s['id'])['name'] ?? '') ?>" autocomplete="username" hidden>
    <label for="p">Neues Passwort</label><input id="p" type="password" name="pw" required minlength="12" autofocus autocomplete="new-password" data-regeln>
    <label for="p2">Neues Passwort wiederholen</label><input id="p2" type="password" name="pw2" required minlength="12" autocomplete="new-password">
    <button class="primary" type="submit">Speichern und anmelden</button>
  </form>
  <form method="post" class="fuss"><input type="hidden" name="t" value="<?= $e($t) ?>"><button class="link" name="aktion" value="abbrechen">Abbrechen</button></form>

<?php elseif ($s && $s['art'] === 'einrichten'): $k = np_konto($s['id']); $uri = np_totp_uri($s['secret'], $k['name'] ?? ''); ?>
  <h1>Code-App einrichten</h1>
  <p class="sub">Für die Anmeldung braucht jedes Konto zusätzlich einen Code vom Handy. Das ist nur einmal einzurichten.</p>
  <ol><li>Code-App öffnen und ein neues Konto hinzufügen.</li><li>Diesen QR-Code scannen – oder den Schlüssel darunter eintippen.</li><li>Den angezeigten 6-stelligen Code hier eingeben.</li></ol>
  <div class="qr"><div id="qr" data-uri="<?= $e($uri) ?>"></div></div>
  <div class="secret"><?= $e(trim(chunk_split($s['secret'], 4, ' '))) ?></div>
  <form method="post" autocomplete="off">
    <input type="hidden" name="t" value="<?= $e($t) ?>"><input type="hidden" name="aktion" value="einrichten">
    <label for="c">Code aus der App</label>
    <input id="c" class="code" type="text" name="code" inputmode="numeric" pattern="[0-9 ]*" maxlength="7" autocomplete="one-time-code" required>
    <button class="primary" type="submit">Bestätigen und anmelden</button>
  </form>
  <form method="post" class="fuss"><input type="hidden" name="t" value="<?= $e($t) ?>"><button class="link" name="aktion" value="abbrechen">Abbrechen</button></form>
  <script src="js/qrcode.min.js"></script>
  <script>(function(){var d=document.getElementById('qr');try{new QRCode(d,{text:d.dataset.uri,width:180,height:180,correctLevel:QRCode.CorrectLevel.M});}catch(e){d.parentNode.style.display='none';}})();</script>

<?php elseif ($ersterStart): ?>
  <?php if (!empty($einrichtung['aktiv'])): ?><div style="font-size:12px;color:var(--muted);margin:-8px 0 10px">Einrichtung · Schritt 3 von 10 · Dein Konto</div><?php endif; ?>
  <h1>Willkommen</h1>
  <p class="sub">Es gibt noch kein Konto. Lege jetzt das erste an – es bekommt alle Rechte (Admin) und kann später weitere Konten anlegen.</p>
  <form method="post" autocomplete="off">
    <input type="hidden" name="t" value="<?= $e($t) ?>"><input type="hidden" name="aktion" value="erstes">
    <label for="n">Name</label><input id="n" type="text" name="name" required autofocus autocomplete="username" value="<?= $e($_POST['name'] ?? '') ?>">
    <label for="p">Passwort</label><input id="p" type="password" name="pw" required minlength="12" autocomplete="new-password" data-regeln>
    <label for="p2">Passwort wiederholen</label><input id="p2" type="password" name="pw2" required minlength="12" autocomplete="new-password">
    <button class="primary" type="submit">Konto anlegen</button>
  </form>

<?php elseif ($notfall): ?>
  <h1>Notfall-Zugang</h1>
  <p class="sub">Gib den Notfall-Code aus dem Skript ein und setze ein neues Passwort. Danach richtest du die Code-App neu ein; Passkeys und gespeicherte Geräte des Kontos werden entfernt.</p>
  <form method="post" autocomplete="off">
    <input type="hidden" name="t" value="<?= $e($t) ?>"><input type="hidden" name="aktion" value="notfall">
    <label for="n">Name</label><input id="n" type="text" name="name" required autofocus value="<?= $e($_POST['name'] ?? '') ?>">
    <label for="nc">Notfall-Code</label><input id="nc" type="text" name="code" required autocomplete="off" style="font-family:ui-monospace,monospace;letter-spacing:2px">
    <label for="p">Neues Passwort</label><input id="p" type="password" name="pw" required minlength="12" autocomplete="new-password" data-regeln>
    <label for="p2">Neues Passwort wiederholen</label><input id="p2" type="password" name="pw2" required minlength="12" autocomplete="new-password">
    <button class="primary" type="submit">Passwort setzen</button>
  </form>
  <div class="fuss"><a href="anmelden.php" class="link" style="color:var(--muted);font-size:13px">Zurück zur Anmeldung</a></div>

<?php else: ?>
  <h1>Anmelden</h1>
<?php if (pk_moeglich()): ?>
  <div id="pkBox" hidden>
    <p class="sub">Am schnellsten und sichersten mit deinem Passkey – Fingerabdruck, Gesicht oder PIN genügt.</p>
    <button type="button" id="pkLogin" class="primary pkhaupt">🔑 Mit Passkey anmelden</button>
    <div class="fehler" id="pkFehler" hidden></div>
    <label class="check"><input type="checkbox" name="merken" value="1" form="lf" id="merken"> Auf diesem Gerät angemeldet bleiben (<?= NP_MERKEN_TAGE ?> Tage)</label>
    <details class="pwweg"><summary>Ohne Passkey: mit Passwort und Code anmelden</summary><div id="pwPlatz"></div></details>
  </div>
<?php endif; ?>
  <div id="pwBlock">
  <p class="sub">Danach fragt der Netzplan noch nach dem Code aus deiner Code-App.</p>
  <form method="post" id="lf">
    <input type="hidden" name="t" value="<?= $e($t) ?>"><input type="hidden" name="aktion" value="login">
    <label for="n">Name</label><input id="n" type="text" name="name" required autofocus autocomplete="username" value="<?= $e($_POST['name'] ?? '') ?>">
    <label for="p">Passwort</label><input id="p" type="password" name="pw" required autocomplete="current-password">
    <label class="check" id="merkenPw"><input type="checkbox" name="merken" value="1"> Auf diesem Gerät angemeldet bleiben (<?= NP_MERKEN_TAGE ?> Tage)</label>
    <button class="primary" type="submit">Weiter</button>
  </form>
  </div>
<?php if (pk_moeglich()): ?>
  <script>
  (function(){
    /* Passkey ist der Hauptweg; Passwort + Code nur noch aufklappbar. Passkeys gibt es nur über HTTPS. */
    if(location.protocol!=='https:'||!window.PublicKeyCredential) return;
    var box=document.getElementById('pkBox'), pw=document.getElementById('pwBlock');
    box.hidden=false; document.getElementById('merkenPw').remove();
    var fehlerDa=<?= $fehler ? 'true' : 'false' ?>, det=box.querySelector('details');
    document.getElementById('pwPlatz').appendChild(pw); if(fehlerDa) det.open=true;
    pw.querySelector('button[type=submit]').classList.remove('primary');
    document.getElementById('n').removeAttribute('autofocus'); if(!fehlerDa) document.getElementById('pkLogin').focus();
    var T=<?= json_encode($t) ?>;
    function b64d(s){s=s.replace(/-/g,'+').replace(/_/g,'/');while(s.length%4)s+='=';return Uint8Array.from(atob(s),function(c){return c.charCodeAt(0);});}
    function b64e(b){var a=new Uint8Array(b),s='';for(var i=0;i<a.length;i++)s+=String.fromCharCode(a[i]);return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
    function zeig(m){var f=document.getElementById('pkFehler');f.textContent=m;f.hidden=false;}
    function post(a,d){return fetch('passkey.php?aktion='+a,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':T},body:JSON.stringify(d)}).then(function(r){return r.json();});}
    document.getElementById('pkLogin').onclick=async function(){
      var j=await post('login_start',{merken:document.getElementById('merken').checked});
      if(!j.ok){zeig(j.error);return;}
      var o=j.optionen; o.challenge=b64d(o.challenge); var c;
      try{c=await navigator.credentials.get({publicKey:o});}catch(e){zeig('Abgebrochen – oder für diese Seite ist auf diesem Gerät kein Passkey gespeichert. Dann unten mit Passwort und Code anmelden.');det.open=true;return;}
      j=await post('login_ende',{id:c.id,clientDataJSON:b64e(c.response.clientDataJSON),authenticatorData:b64e(c.response.authenticatorData),signature:b64e(c.response.signature)});
      if(j.ok) location.href='./'; else zeig(j.error);
    };
  })();
  </script>
<?php endif; ?>
  <details class="pwweg" id="qrLogin"><summary>Mit dem Handy anmelden (QR-Code)</summary>
    <p class="sub" style="margin:8px 0 6px">QR-Code mit dem Handy scannen, auf dem du im Netzplan angemeldet bist, und dort bestätigen. Gilt nur für diese Sitzung – höchstens <?= NP_QR_MAX / 60 ?> Minuten, nach <?= NP_QR_IDLE / 60 ?> Minuten Pause wirst du abgemeldet.</p>
    <div class="qr"><div id="qrCode"></div></div>
    <p class="sub" id="qrStatus" style="text-align:center;margin:0"></p>
  </details>
  <script src="js/qrcode.min.js"></script>
  <script>
  (function(){
    /* Anmeldung per QR-Code: beim Aufklappen Code holen, alle 2 Sekunden nachfragen, abgelaufene Codes erneuern */
    var box=document.getElementById('qrLogin'), el=document.getElementById('qrCode'), st=document.getElementById('qrStatus'), T=<?= json_encode($t) ?>, abfrage=null, ablauf=null, laeuft=false;
    function status(x){ st.textContent=x; }
    function stopp(){ clearInterval(abfrage); clearTimeout(ablauf); abfrage=ablauf=null; laeuft=false; }
    function post(a){ return fetch('qr.php?aktion='+a,{method:'POST',headers:{'X-CSRF-Token':T},credentials:'same-origin'}).then(function(r){return r.json();}); }
    function start(){ stopp(); laeuft=true; el.innerHTML=''; status('QR-Code wird erstellt …');
      post('start').then(function(d){
        if(d.status==='angemeldet'){ location.href='./'; return; }
        if(!d.ok){ status(d.error||'Fehler.'); laeuft=false; return; }
        try{ new QRCode(el,{text:new URL('qr.php?c='+d.code,location.href).href,width:200,height:200,correctLevel:QRCode.CorrectLevel.M}); }catch(e){ status('QR-Code konnte nicht angezeigt werden.'); return; }
        status('Warte auf Scan …'); abfrage=setInterval(pruefen,2000);
        ablauf=setTimeout(function(){ if(box.open) start(); else stopp(); },(d.gueltig-5)*1000);
      }).catch(function(){ status('Keine Verbindung.'); laeuft=false; }); }
    function pruefen(){ post('status').then(function(d){
      if(d.status==='gescannt') status('Gescannt – bitte am Handy bestätigen.');
      else if(d.status==='bestaetigt') status('Bestätigt – wird angemeldet …');
      else if(d.status==='angemeldet'){ stopp(); status('Angemeldet.'); location.href='./'; }
      else if(d.status==='abgelehnt'){ stopp(); el.innerHTML=''; status('Am Handy abgelehnt. Zum erneuten Versuch zu- und wieder aufklappen.'); }
      else if(d.status==='abgelaufen') start();
    }).catch(function(){}); }
    box.addEventListener('toggle',function(){ if(box.open&&!laeuft) start(); else if(!box.open) stopp(); });
  })();
  </script>
<?php endif; ?>
</div>
<script>
/* Auge zum Anzeigen des Passworts */
document.querySelectorAll('input[type=password]').forEach(function(inp){
  var box=document.createElement('div'); box.className='pwbox'; inp.parentNode.insertBefore(box,inp); box.appendChild(inp);
  var b=document.createElement('button'); b.type='button'; b.className='pweye'; b.textContent='👁'; b.title=b.ariaLabel='Passwort anzeigen'; box.appendChild(b);
  b.addEventListener('click',function(){ var z=inp.type==='password'; inp.type=z?'text':'password'; b.classList.toggle('an',z); b.title=b.ariaLabel=z?'Passwort verbergen':'Passwort anzeigen'; inp.focus(); });
});
/* Passwort-Regeln beim Tippen anzeigen (gleiche Regeln wie np_passwort_luecken in _konto.php) */
(function(){
  var LEICHT=<?= json_encode(NP_PW_LEICHT) ?>, MIN=<?= NP_PW_MIN ?>;
  document.querySelectorAll('input[data-regeln]').forEach(function(inp){
    var ul=document.createElement('ul'); ul.className='regeln'; (inp.closest('.pwbox')||inp).after(ul);
    var nameFeld=inp.form.querySelector('[name=name],[name=u]');
    function pr(){ var p=inp.value, k=p.toLowerCase(), n=nameFeld?nameFeld.value.trim().toLowerCase():'';
      var leicht=/(.)\1\1\1/u.test(p)||LEICHT.some(function(w){return k.indexOf(w)>=0;});
      var R=[[p.length>=MIN,'mind. '+MIN+' Zeichen'],[/\p{Lu}/u.test(p),'Großbuchstabe'],[/\p{Ll}/u.test(p),'Kleinbuchstabe'],[/\p{N}/u.test(p),'Zahl'],[/[^\p{L}\p{N}]/u.test(p),'Sonderzeichen'],[!(n.length>=3&&k.indexOf(n)>=0),'enthält nicht den Namen'],[p!==''&&!leicht,'nicht leicht zu erraten',1]];
      ul.innerHTML=R.map(function(r){return '<li class="'+(r[0]?'ok':'')+(r[2]?' breit':'')+'">'+r[1]+'</li>';}).join(''); }
    inp.addEventListener('input',pr); if(nameFeld) nameFeld.addEventListener('input',pr); pr();
  });
})();
</script>
</body>
</html>
