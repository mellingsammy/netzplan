<?php
/**
 * Netzplan – frisches Sicherheits-Token für die geöffnete Seite (nur angemeldet, nur lesen).
 * Gebraucht, wenn die Sitzung nach einer langen Pause neu angelegt wurde („angemeldet bleiben“) und das Token der
 * Seite dadurch veraltet ist. Andere Webseiten können die Antwort nicht lesen (kein CORS), das Token bleibt geheim.
 */
declare(strict_types=1);
require __DIR__ . '/_konto.php';

np_api('ansehen');
echo json_encode(['ok' => true, 'csrf' => np_csrf()]);
