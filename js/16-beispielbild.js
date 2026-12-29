/* Netzplan – Beispielbilder für die Anleitungen (⚙ Installation und die Installationshilfe zum Doppelklicken).
 * Vereinfachte, selbst gezeichnete Darstellungen der Fenster in DSM, Proxmox und im Netzplan – keine Screenshots.
 * Markiert (mark) ist, was man auswählen oder eintragen muss. bspBild('name') liefert fertiges HTML.
 * Diese Datei wird auch in die Installationshilfe eingebettet (tools/installhilfe-vorlage.html) – daher eigenständig. */
"use strict";
var BSP_BILDER = {
  syn_paket: {fenster: 'Paket-Zentrum', zeilen: [{suche: 'Web Station'}, {paket: 'Web Station', knopf: 'Installieren', mark: true}]},
  syn_rechte: {fenster: 'Berechtigungseditor', schritt: 'Ordner „Netzplan“ → Eigenschaften → Berechtigung → Erstellen', zeilen: [
    {feld: 'Benutzer oder Gruppe', wert: 'http', mark: true},
    {haken: 'Lesen', an: true, mark: true}, {haken: 'Schreiben', an: true, mark: true},
    {haken: 'Auf diesen Ordner, Unterordner und Dateien anwenden', an: true}], knopf: 'Fertig'},
  syn_dienst1: {fenster: 'Webdienst erstellen', schritt: 'Einen Diensttyp auswählen', zeilen: [
    {wahl: 'Statische Website'},
    {wahl: 'Website für native Skript-Sprachen', an: true, mark: true},
    {feld: 'Dienst', wert: 'PHP 8.2', wert2: 'Apache', liste: true, mark: true}], knopf: 'Weiter'},
  syn_dienst2: {fenster: 'Webdienst erstellen', schritt: 'Allgemeine Einstellungen konfigurieren', zeilen: [
    {feld: 'Name', wert: 'Netzplan'}, {feld: 'Beschreibung', wert: ''},
    {feld: 'Dokument-Root', wert: '/web/Netzplan', zusatz: 'Durchsuchen', mark: true},
    {feld: 'HTTP-Backend-Server', wert: 'Apache HTTP Server 2.4', liste: true, mark: true, hinweis: 'nicht Nginx'},
    {text: 'Timeouts unverändert lassen'}], knopf: 'Weiter'},
  syn_portaltyp: {fenster: 'Portal-Erstellungsassistent', schritt: 'Portaltyp auswählen', zeilen: [
    {wahl: 'Webdienstportal – für Dienste, die vom Web-Service erstellt wurden', an: true, mark: true},
    {wahl: 'Alternatives Portal des Standardservers'}]},
  syn_portal: {fenster: 'Portal-Erstellungsassistent', schritt: 'Ein Webdienstportal einrichten', zeilen: [
    {feld: 'Dienst', wert: 'Netzplan', liste: true, mark: true}, {feld: 'Status', wert: 'Normal', nurtext: true},
    {feld: 'Portaltyp', wert: 'Portbasiert', liste: true, mark: true},
    {hakenfeld: 'HTTP', label: 'Port', an: true, wert: '7777', mark: true, hinweis: 'Haken setzen'},
    {hakenfeld: 'HTTPS', label: '', an: false, wert: ''},
    {text: 'HSTS, Zugangskontroll- und Fehlerseitenprofil so lassen'}], knopf: 'Erstellen'},
  syn_curl: {fenster: 'PHP-Profil bearbeiten', schritt: 'Web Station → Skript-Spracheinstellungen → PHP → Bearbeiten → Erweiterungen', zeilen: [
    {haken: 'bz2', an: false}, {haken: 'curl', an: true, mark: true}, {haken: 'exif', an: false}], knopf: 'Speichern'},
  syn_browser: {browser: 'http://192.168.1.10:7777/netzplan-installer.php', zeilen: [
    {titel: 'Netzplan installieren'}, {text: 'Version · Zielordner · Prüfung der Voraussetzungen'}, {gross: 'Installieren', mark: true}]},
  syn_aufgabe1: {fenster: 'Aufgabe erstellen – Benutzerdefiniertes Skript', reiter: ['Allgemein', 'Zeitplan', 'Aufgabeneinstellungen'], aktiv: 0, zeilen: [
    {feld: 'Vorgang', wert: 'Netzplan-Scan'}, {feld: 'Benutzer', wert: 'root', liste: true, mark: true}, {haken: 'Aktiviert', an: true}], knopf: 'OK'},
  syn_aufgabe2: {fenster: 'Aufgabe erstellen – Benutzerdefiniertes Skript', reiter: ['Allgemein', 'Zeitplan', 'Aufgabeneinstellungen'], aktiv: 1, zeilen: [
    {wahl: 'An den folgenden Tagen ausführen: Täglich', an: true},
    {feld: 'Erste Ausführungszeit', wert: '00:00', liste: true}, {feld: 'Häufigkeit', wert: 'Alle 10 Minute(n)', liste: true, mark: true},
    {feld: 'Letzte Ausführungszeit', wert: '23:50', liste: true}], knopf: 'OK'},
  syn_aufgabe3: {fenster: 'Aufgabe erstellen – Benutzerdefiniertes Skript', reiter: ['Allgemein', 'Zeitplan', 'Aufgabeneinstellungen'], aktiv: 2, zeilen: [
    {text: 'Befehl ausführen – Benutzerdefiniertes Skript:'}, {code: 'bash /volume1/web/Netzplan/tools/netzplan_scan.sh', mark: true}], knopf: 'OK'},
  syn_proxy: {fenster: 'Reverse-Proxy-Regel', zeilen: [
    {text: 'Quelle'}, {feld: 'Protokoll', wert: 'HTTPS', liste: true}, {feld: 'Hostname', wert: 'netzplan.beispiel.de', mark: true}, {feld: 'Port', wert: '443'},
    {text: 'Ziel'}, {feld: 'Protokoll', wert: 'HTTP', liste: true}, {feld: 'Hostname', wert: 'localhost', mark: true}, {feld: 'Port', wert: '7777', mark: true}], knopf: 'Speichern'},
  px_shell: {proxmox: true, zeilen: [{baum: ['Rechenzentrum', '  pve', '    100 (firewall)', '    101 (paperless)'], an: 1}, {leiste: ['Übersicht', 'Notizen', '>_ Shell', 'System', 'Netzwerk'], mark: 2}]},
  px_befehl: {terminal: ['root@pve:~# bash -c "$(wget -qLO - https://raw.githubusercontent.com/mellingsammy/netzplan/main/proxmox/netzplan.sh)"'], mark: 0},
  px_frage: {dialog: 'Netzplan einrichten', frage: 'Container oder virtuelle Maschine?', optionen: ['Container (LXC) – klein und schnell, empfohlen', 'Virtuelle Maschine (VM)'], an: 0},
  px_fertig: {terminal: ['✓ Container 105 angelegt und gestartet', '✓ Netzplan 1.5 installiert, Netzwerk-Scan alle 10 Minuten', '', 'Netzplan läuft:  http://192.168.1.50/'], mark: 3},
  px_backup: {fenster: 'Backup-Job erstellen', zeilen: [
    {feld: 'Speicher', wert: 'synology-backup', liste: true, mark: true}, {feld: 'Zeitplan', wert: '02:00', liste: true},
    {feld: 'Auswahlmodus', wert: 'Alle', liste: true, mark: true}, {feld: 'Modus', wert: 'Snapshot', liste: true}], knopf: 'Erstellen'},
  lx_browser: {browser: 'http://192.168.1.20/', zeilen: [{titel: 'Willkommen beim Netzplan'}, {text: 'Der Einrichtungsassistent führt durch die ersten Schritte.'}, {gross: 'Los geht’s', mark: true}]},
  np_sicherung: {netzplan: 'Einstellungen → Sicherung', zeilen: [{text: 'Letzte Sicherung: gestern, 03:00'}, {knoepfe: ['Jetzt sichern', 'Ziel testen', 'Herunterladen …'], mark: 2}]},
  np_einspielen: {browser: 'http://192.168.1.50/einrichten.php', zeilen: [{titel: 'Netzplan einrichten'}, {knoepfe: ['Neu einrichten', 'Sicherung einspielen'], mark: 1}]},
  np_update: {netzplan: 'Einstellungen → Version & Update', zeilen: [{text: 'Installiert: Version 1.5'}, {knoepfe: ['Nach Updates suchen'], mark: 0}, {text: 'Automatisch aktualisieren: täglich 03:00'}]}
};

function bspBild(name) {
  var b = BSP_BILDER[name]; if (!b) return '';
  var e = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]; }); };
  if (typeof document !== 'undefined' && !document.getElementById('bsp-stil')) {
    var st = document.createElement('style'); st.id = 'bsp-stil';
    st.textContent = '.bsp{margin:12px 0 4px;max-width:560px}.bsp figcaption{font-size:11.5px;color:var(--muted);margin-top:4px}' +
      '.bsp-f{border:1px solid var(--line);border-radius:10px;overflow:hidden;background:var(--panel);font-size:12.5px;box-shadow:0 2px 10px rgba(0,0,0,.06)}' +
      '.bsp-k{background:color-mix(in srgb,var(--accent) 85%,#000 0%);color:#fff;padding:7px 12px;font-weight:600;font-size:12.5px}' +
      '.bsp-s{padding:6px 12px;font-weight:600;border-bottom:1px solid var(--line);background:color-mix(in srgb,var(--accent) 10%,transparent)}' +
      '.bsp-i{padding:10px 12px;display:flex;flex-direction:column;gap:7px}.bsp-z{display:flex;align-items:center;gap:8px;min-height:24px;border-radius:6px;padding:1px 4px}' +
      '.bsp-z.m{outline:2px solid var(--accent);outline-offset:1px;background:color-mix(in srgb,var(--accent) 8%,transparent)}' +
      '.bsp-l{width:42%;flex:none;color:var(--muted)}.bsp-w{flex:1;border:1px solid var(--line);border-radius:5px;padding:3px 7px;background:var(--bg);min-height:22px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.bsp-w.li::after{content:"▾";float:right;color:var(--muted);margin-left:6px}.bsp-zu{border:1px solid var(--line);border-radius:5px;padding:3px 8px;background:var(--chip)}' +
      '.bsp-r{width:13px;height:13px;border-radius:50%;border:1.5px solid var(--muted);flex:none;display:inline-block}.bsp-r.an{border:4px solid var(--accent)}' +
      '.bsp-h{width:13px;height:13px;border-radius:3px;border:1.5px solid var(--muted);flex:none;display:inline-grid;place-items:center;font-size:10px;line-height:1}.bsp-h.an{background:var(--accent);border-color:var(--accent);color:#fff}' +
      '.bsp-fu{display:flex;justify-content:flex-end;gap:6px;padding:7px 12px;border-top:1px solid var(--line)}.bsp-b{border-radius:12px;padding:3px 12px;background:var(--accent);color:#fff;font-weight:600}' +
      '.bsp-t{background:#1d1f21;color:#d7dae0;font-family:ui-monospace,Consolas,monospace;font-size:11.5px;padding:10px 12px;line-height:1.6;white-space:pre-wrap;word-break:break-all}.bsp-t .m{outline:2px solid var(--accent);border-radius:3px;background:rgba(110,160,255,.12)}' +
      '.bsp-u{display:flex;gap:6px;align-items:center;padding:6px 10px;border-bottom:1px solid var(--line);background:var(--chip)}.bsp-u span{flex:1;background:var(--bg);border-radius:12px;padding:2px 10px;font-family:ui-monospace,Consolas,monospace;font-size:11px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}' +
      '.bsp-g{align-self:flex-start;border-radius:8px;padding:6px 16px;background:var(--accent);color:#fff;font-weight:600}.bsp-ti{font-size:15px;font-weight:700}' +
      '.bsp-re{display:flex;border-bottom:1px solid var(--line)}.bsp-re span{padding:6px 10px;color:var(--muted)}.bsp-re span.an{color:var(--accent);box-shadow:inset 0 -2px var(--accent);font-weight:600}' +
      '.bsp-px{display:grid;grid-template-columns:42% 1fr;min-height:120px}.bsp-ba{border-right:1px solid var(--line);padding:8px;font-family:ui-monospace,Consolas,monospace;font-size:11px;white-space:pre;line-height:1.7}.bsp-ba .an{background:color-mix(in srgb,var(--accent) 18%,transparent);border-radius:3px}' +
      '.bsp-le{display:flex;flex-direction:column;gap:2px;padding:8px}.bsp-le span{padding:3px 8px;border-radius:5px}.bsp-le span.m{outline:2px solid var(--accent);background:color-mix(in srgb,var(--accent) 10%,transparent);font-weight:600}' +
      '.bsp-wt{background:#2b4f8a;padding:14px;display:grid;place-items:center}.bsp-wd{background:#c8c8c8;color:#000;font-family:ui-monospace,Consolas,monospace;font-size:11.5px;padding:10px 14px;min-width:70%;box-shadow:4px 4px 0 #111}.bsp-wd .an{background:#b22;color:#fff}' +
      '.bsp-hi{color:var(--accent);font-weight:600;font-size:11.5px;white-space:nowrap}';
    document.head.appendChild(st);
  }
  var z = function (r) {
    var m = r.mark ? ' m' : '', hi = r.hinweis ? '<span class="bsp-hi">← ' + e(r.hinweis) + '</span>' : '';
    if (r.feld != null) return '<div class="bsp-z' + m + '"><span class="bsp-l">' + e(r.feld) + ':</span><span class="bsp-w' + (r.liste ? ' li' : '') + '"' + (r.nurtext ? ' style="border:0;background:none;color:var(--ok)"' : '') + '>' + e(r.wert) + '</span>' + (r.wert2 ? '<span class="bsp-w li">' + e(r.wert2) + '</span>' : '') + (r.zusatz ? '<span class="bsp-zu">' + e(r.zusatz) + '</span>' : '') + hi + '</div>';
    if (r.hakenfeld != null) return '<div class="bsp-z' + m + '"><span class="bsp-l">' + (r.label ? e(r.label) + ':' : '') + '</span><span class="bsp-h' + (r.an ? ' an' : '') + '">' + (r.an ? '✓' : '') + '</span><span style="width:44px">' + e(r.hakenfeld) + '</span><span class="bsp-w" style="flex:none;width:70px">' + e(r.wert) + '</span>' + hi + '</div>';
    if (r.wahl != null) return '<div class="bsp-z' + m + '"><span class="bsp-r' + (r.an ? ' an' : '') + '"></span>' + e(r.wahl) + hi + '</div>';
    if (r.haken != null) return '<div class="bsp-z' + m + '"><span class="bsp-h' + (r.an ? ' an' : '') + '">' + (r.an ? '✓' : '') + '</span>' + e(r.haken) + hi + '</div>';
    if (r.code != null) return '<div class="bsp-z' + m + '"><span class="bsp-w" style="font-family:ui-monospace,Consolas,monospace;font-size:11px">' + e(r.code) + '</span></div>';
    if (r.suche != null) return '<div class="bsp-z"><span class="bsp-w">🔍 ' + e(r.suche) + '</span></div>';
    if (r.paket != null) return '<div class="bsp-z' + m + '"><b style="flex:1">' + e(r.paket) + '</b><span class="bsp-b">' + e(r.knopf) + '</span></div>';
    if (r.titel != null) return '<div class="bsp-ti">' + e(r.titel) + '</div>';
    if (r.gross != null) return '<div class="bsp-z' + m + '" style="align-self:flex-start"><span class="bsp-g">' + e(r.gross) + '</span></div>';
    if (r.knoepfe) return '<div style="display:flex;gap:6px;flex-wrap:wrap">' + r.knoepfe.map(function (k, i) { return '<span class="bsp-zu' + (i === r.mark ? ' bsp-z m' : '') + '" style="' + (i === r.mark ? 'font-weight:600' : '') + '">' + e(k) + '</span>'; }).join('') + '</div>';
    return '<div class="bsp-z" style="color:var(--muted)">' + e(r.text) + '</div>';
  };
  var h;
  if (b.terminal) h = '<div class="bsp-f"><div class="bsp-t">' + b.terminal.map(function (l, i) { return i === b.mark ? '<span class="m">' + e(l) + '</span>' : e(l); }).join('\n') + '</div></div>';
  else if (b.dialog) h = '<div class="bsp-f"><div class="bsp-wt"><div class="bsp-wd"><b>' + e(b.dialog) + '</b><br><br>' + e(b.frage) + '<br><br>' + b.optionen.map(function (o, i) { return (i === b.an ? '<span class="an">(*) ' : '( ) ') + e(o) + (i === b.an ? '</span>' : ''); }).join('<br>') + '<br><br>      &lt;OK&gt;        &lt;Abbrechen&gt;</div></div></div>';
  else if (b.proxmox) { var bm = b.zeilen[0], le = b.zeilen[1];
    h = '<div class="bsp-f"><div class="bsp-k">Proxmox VE</div><div class="bsp-px"><div class="bsp-ba">' + bm.baum.map(function (t, i) { return i === bm.an ? '<span class="an">' + e(t) + '</span>' : e(t); }).join('\n') + '</div><div class="bsp-le">' + le.leiste.map(function (t, i) { return '<span' + (i === le.mark ? ' class="m"' : '') + '>' + e(t) + '</span>'; }).join('') + '</div></div></div>'; }
  else {
    var kopf = b.browser ? '<div class="bsp-u">◀ ▶ ⟳<span>' + e(b.browser) + '</span></div>' : '<div class="bsp-k">' + e(b.fenster || b.netzplan) + '</div>';
    h = '<div class="bsp-f">' + kopf + (b.schritt ? '<div class="bsp-s">' + e(b.schritt) + '</div>' : '') +
      (b.reiter ? '<div class="bsp-re">' + b.reiter.map(function (t, i) { return '<span' + (i === b.aktiv ? ' class="an"' : '') + '>' + e(t) + '</span>'; }).join('') + '</div>' : '') +
      '<div class="bsp-i">' + b.zeilen.map(z).join('') + '</div>' + (b.knopf ? '<div class="bsp-fu"><span class="bsp-zu">Abbrechen</span><span class="bsp-b">' + e(b.knopf) + '</span></div>' : '') + '</div>';
  }
  return '<figure class="bsp">' + h + '<figcaption>Beispielbild (vereinfacht) – markiert ist, worauf es ankommt</figcaption></figure>';
}
