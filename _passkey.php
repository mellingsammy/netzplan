<?php
/**
 * Netzplan – Passkeys (WebAuthn): nur über HTTPS. Werkzeuge zum Prüfen der Antworten des Browsers.
 * Unterstützt ES256 (fast alle Passkeys) und RS256 (z. B. Windows Hello mit älteren Geräten).
 */
declare(strict_types=1);
if (basename($_SERVER['SCRIPT_FILENAME'] ?? '') === '_passkey.php') { http_response_code(404); exit; }

function pk_b64e(string $s): string { return rtrim(strtr(base64_encode($s), '+/', '-_'), '='); }
function pk_b64d(string $s): string { $r = base64_decode(strtr($s, '-_', '+/') . str_repeat('=', (4 - strlen($s) % 4) % 4), true); if ($r === false) throw new Exception('Ungültige Daten'); return $r; }

/** Name, unter dem der Netzplan im Browser aufgerufen wird (z. B. netzplan.beispiel.de) */
function pk_host(): string {
    $h = (string)($_SERVER['HTTP_X_FORWARDED_HOST'] ?? '') ?: (string)($_SERVER['HTTP_HOST'] ?? '');
    $h = strtolower(trim(explode(',', $h)[0]));
    return preg_replace('/:\d+$/', '', $h);
}
function pk_origin(): string { return 'https://' . pk_host(); }
/* Passkeys gehen nur mit einem Namen (nicht mit einer IP-Adresse) und nur über HTTPS – Letzteres erzwingt der Browser selbst
   (und die Prüfung der Herkunft unten), daher hier nur der Name */
function pk_moeglich(): bool { return pk_host() !== '' && pk_host() !== 'localhost' && !filter_var(pk_host(), FILTER_VALIDATE_IP); }

/* Kleiner CBOR-Leser (für attestationObject und COSE-Schlüssel) */
function pk_cbor(string $d, int &$o = 0) {
    if (!isset($d[$o])) throw new Exception('CBOR: Ende');
    $b = ord($d[$o++]); $mt = $b >> 5; $ai = $b & 31;
    if ($ai < 24) $v = $ai;
    elseif ($ai === 24) $v = ord($d[$o++]);
    elseif ($ai === 25) { $v = unpack('n', substr($d, $o, 2))[1]; $o += 2; }
    elseif ($ai === 26) { $v = unpack('N', substr($d, $o, 4))[1]; $o += 4; }
    elseif ($ai === 27) { $v = unpack('J', substr($d, $o, 8))[1]; $o += 8; }
    else throw new Exception('CBOR: nicht unterstützt');
    switch ($mt) {
        case 0: return $v;
        case 1: return -1 - $v;
        case 2: case 3: $r = substr($d, $o, $v); $o += $v; return $r;
        case 4: $a = []; for ($i = 0; $i < $v; $i++) $a[] = pk_cbor($d, $o); return $a;
        case 5: $m = []; for ($i = 0; $i < $v; $i++) { $k = pk_cbor($d, $o); $m[$k] = pk_cbor($d, $o); } return $m;
        case 7: return $ai === 20 ? false : ($ai === 21 ? true : null);
        default: throw new Exception('CBOR: Typ nicht unterstützt');
    }
}
function pk_authdata(string $a): array {
    if (strlen($a) < 37) throw new Exception('authData zu kurz');
    $f = ord($a[32]);
    $r = ['rpIdHash' => substr($a, 0, 32), 'up' => (bool)($f & 1), 'uv' => (bool)($f & 4), 'count' => unpack('N', substr($a, 33, 4))[1]];
    if ($f & 64) {
        $p = 53; $len = unpack('n', substr($a, $p, 2))[1]; $p += 2;
        $r['credId'] = substr($a, $p, $len); $p += $len;
        $o = 0; $r['cose'] = pk_cbor(substr($a, $p), $o);
    }
    return $r;
}
function pk_der_len(int $n): string { return $n < 128 ? chr($n) : ($n < 256 ? "\x81" . chr($n) : "\x82" . pack('n', $n)); }
function pk_der(string $tag, string $inhalt): string { return $tag . pk_der_len(strlen($inhalt)) . $inhalt; }
/** COSE-Schlüssel → PEM (öffentlicher Schlüssel) und Algorithmus */
function pk_cose_pem(array $k): array {
    $kty = $k[1] ?? null; $alg = $k[3] ?? null;
    if ($kty === 2 && ($k[-1] ?? null) === 1 && $alg === -7) {        // EC2 P-256, ES256
        $pt = "\x04" . str_pad((string)$k[-2], 32, "\0", STR_PAD_LEFT) . str_pad((string)$k[-3], 32, "\0", STR_PAD_LEFT);
        $alg_id = pk_der("\x30", "\x06\x07\x2a\x86\x48\xce\x3d\x02\x01" . "\x06\x08\x2a\x86\x48\xce\x3d\x03\x01\x07");
        $spki = pk_der("\x30", $alg_id . pk_der("\x03", "\0" . $pt));
    } elseif ($kty === 3 && $alg === -257) {                           // RSA, RS256
        $int = fn($x) => pk_der("\x02", (ord($x[0]) & 0x80 ? "\0" : '') . $x);
        $rsa = pk_der("\x30", $int((string)$k[-1]) . $int((string)$k[-2]));
        $alg_id = pk_der("\x30", "\x06\x09\x2a\x86\x48\x86\xf7\x0d\x01\x01\x01" . "\x05\x00");
        $spki = pk_der("\x30", $alg_id . pk_der("\x03", "\0" . $rsa));
    } else throw new Exception('Dieser Passkey-Typ wird nicht unterstützt.');
    return ["-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode($spki), 64, "\n") . "-----END PUBLIC KEY-----\n", $alg];
}
/** clientDataJSON prüfen (Typ, Challenge, Herkunft) */
function pk_client(string $b64, string $typ, string $challenge): string {
    $raw = pk_b64d($b64); $c = json_decode($raw, true);
    if (!is_array($c) || ($c['type'] ?? '') !== $typ) throw new Exception('Falscher Typ');
    if (!hash_equals($challenge, (string)($c['challenge'] ?? ''))) throw new Exception('Die Anfrage ist abgelaufen – bitte noch einmal versuchen.');
    if (rtrim((string)($c['origin'] ?? ''), '/') !== pk_origin()) throw new Exception('Falsche Adresse: ' . ($c['origin'] ?? ''));
    return $raw;
}
