<?php
// Eingebauter PHP-Server für die Tests: Anfragen kommen scheinbar aus dem Heimnetz (sonst „nicht erreichbar“)
$_SERVER['REMOTE_ADDR'] = '192.168.1.20';
return false;
