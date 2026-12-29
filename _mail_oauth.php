<?php
/**
 * Netzplan – Google-OAuth2 für den Mailversand (wird erst geladen, wenn PHPMailer da ist).
 * Holt bei jedem Versand mit dem gespeicherten Refresh Token einen frischen, kurzlebigen Access Token.
 */
declare(strict_types=1);

class NP_Google_OAuth implements \PHPMailer\PHPMailer\OAuthTokenProvider {
    public function __construct(private string $id, private string $secret, private string $refresh, private string $email) {}
    public function getOauth64(): string {
        [$code, $j, $err] = np_oauth_post('https://oauth2.googleapis.com/token',
            ['client_id' => $this->id, 'client_secret' => $this->secret, 'refresh_token' => $this->refresh, 'grant_type' => 'refresh_token']);
        if ($code !== 200 || empty($j['access_token'])) {
            throw new \Exception('Kein Zugang von Google erhalten (' . ($j['error_description'] ?? $j['error'] ?? ($err ?: "HTTP $code"))
                . ') – bitte unter Benachrichtigungen erneut „Mit Google verbinden“.');
        }
        return base64_encode('user=' . $this->email . "\1auth=Bearer " . $j['access_token'] . "\1\1");
    }
}
