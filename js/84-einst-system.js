/* Netzplan – Einstellungen: Server-Skript, Neustart, Anleitungen zur Installation */
"use strict";
/* ---------- Server-Skript: Status und Anleitung zum Einrichten ---------- */
let srvOrdner=null;
async function loadOrdner(){ if(srvOrdner!==null) return; srvOrdner='';
  try{const r=await fetch('save.php?action=pfad',{method:'POST'}); const j=await r.json(); if(j.ok&&j.ordner){srvOrdner=j.ordner; if(setZeigt('scan')) renderPage();}}catch{} }
/* Ordner der Skripte, die als root laufen: eigene Kopie (scan.rootteil), sonst tools/ im Netzplan-Ordner */
const skriptOrdner=()=>scan&&scan.rootteil?scan.rootteil.pfad+'/tools':((scan&&scan.ordner)||srvOrdner||'/var/www/html')+'/tools';
/* Server-Skripte noch auf einem anderen Stand als die Oberfläche? Kurz nach einem Update normal, danach eine Meldung wert */
function rootTeilZeile(){ const r=scan&&scan.rootteil; if(!r||!r.version||r.version===KONTO.version) return '';
  return sZeile('Server-Skripte',r.fehler?`noch auf Version ${esc(r.version)} – ${esc(r.fehler)}. Der Netzplan versucht es von selbst weiter.`:'werden nach einem Update beim nächsten Scan nachgezogen',`Version ${esc(r.version)}`,''); }
/* ---------- Installation: Anleitungen für alle Wege an einer Stelle ---------- */
const NP_REPO='https://github.com/mellingsammy/netzplan', NP_PROXMOX=`bash -c "$(wget -qLO - https://raw.githubusercontent.com/mellingsammy/netzplan/main/proxmox/netzplan.sh)"`;
/* Server neu starten / herunterfahren – nur auf einem Server „nur für den Netzplan“ (tools/eigener_server.sh), nur Admins */
let srvBefehl=null;
async function ladeSrvBefehl(){ srvBefehl={laedt:true}; try{ const r=await fetch('aktion.php?server'); srvBefehl=await r.json(); }catch{ srvBefehl={ok:false}; } if(view==='settings'&&setSec==='system') renderPage(); }
function serverKarteHTML(){
  if(!KONTO.admin||KONTO.qr) return '';
  if(!srvBefehl){ ladeSrvBefehl(); return ''; }
  if(!srvBefehl.ok||!srvBefehl.moeglich) return '';
  return sKarte([sZeile('Neu starten','der Netzplan ist dabei etwa eine Minute nicht erreichbar','',sKnopf('data-srvbef="neustart"','Neu starten','')),
    sZeile('Herunterfahren','danach ist der Netzplan aus, bis du den Container bzw. die VM in Proxmox wieder startest','',sKnopf('data-srvbef="aus"','Herunterfahren','danger'))],'Server');
}
page.addEventListener('click',async e=>{ const b=e.target.closest('[data-srvbef]'); if(!b) return; const art=b.dataset.srvbef;
  const ok=await uiDialog({title:art==='aus'?'Server herunterfahren?':'Server neu starten?',
    text:art==='aus'?'Der Container bzw. die VM wird ausgeschaltet. Der Netzplan ist danach nicht mehr erreichbar – wieder einschalten geht nur in Proxmox (Start).':'Der Server startet neu. Nach etwa einer Minute ist der Netzplan wieder da – die Seite bitte dann neu laden.',
    ok:art==='aus'?'Herunterfahren':'Neu starten',danger:true});
  if(!ok) return;
  try{ const r=await fetch('aktion.php?server',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({art})}); const j=await r.json(); if(!j.ok) throw new Error(j.error||'Fehler');
    toast(art==='aus'?'Server wird heruntergefahren …':'Server startet neu – in einer Minute die Seite neu laden'); }
  catch(err){ if(err.message) toast(err.message,true); } });
function installHTML(){
  const box=(t,what)=>`<div class="cmdbox"><code class="mono">${esc(t)}</code><button data-copy="${esc(t)}" data-copywhat="${esc(what||'Befehl')}">Kopieren</button></div>`;
  const inst=`${NP_REPO}/raw/main/dist/netzplan-installer.php`;
  if(srvOrdner===null) loadOrdner();
  const lnx=[['Programme installieren','sudo apt update && sudo apt install -y apache2 libapache2-mod-php php-curl php-mbstring php-sqlite3 python3 iputils-ping fping arp-scan wget cron'],
    ['.htaccess erlauben',"sudo a2enmod headers rewrite && sudo sed -i '/<Directory \\/var\\/www\\/>/,/<\\/Directory>/ s/AllowOverride None/AllowOverride All/' /etc/apache2/apache2.conf"],
    ['Installer laden',`wget -O /tmp/netzplan-installer.php ${inst}`],
    ['Netzplan installieren','sudo rm -f /var/www/html/index.html && sudo php /tmp/netzplan-installer.php --ziel /var/www/html'],
    ['Rechte setzen, Webserver neu starten','sudo chown -R www-data:www-data /var/www/html && sudo systemctl restart apache2'],
    ['Netzwerk-Scan alle 10 Minuten',"echo '0-59/10 * * * * root bash /var/www/html/tools/netzplan_scan.sh >/dev/null 2>&1' | sudo tee /etc/cron.d/netzplan"]];
  const proxmox=`<ol class="steps">
      <li>In Proxmox links den <b>Server (Node)</b> anklicken → oben <b>„&gt;_ Shell“</b>.${bspBild('px_shell')}</li>
      <li>Diese Zeile einfügen und Enter drücken:${box(NP_PROXMOX)}${bspBild('px_befehl')}</li>
      <li>Das Skript fragt nacheinander: <b>Container oder VM</b> (Container reicht, ist kleiner und schneller – 512 MB Arbeitsspeicher und 4 GB Speicherplatz genügen), <b>ID</b> und <b>Name</b> (die Vorschläge passen meist), <b>Root-Passwort</b> (zweimal – damit meldest du dich später an der Konsole an), <b>Bridge</b> (das Netz, dessen Geräte der Netzplan sehen soll), <b>feste IP</b> mit Netzmaske und Gateway (empfohlen) oder DHCP, optional <b>VLAN</b>, dann <b>Speicher</b> und <b>Größe</b>.${bspBild('px_frage')}</li>
      <li>Nach der Zusammenfassung „Ja“: Das Skript legt alles an, installiert den Netzplan, richtet den Netzwerk-Scan ein (alle 10 Minuten) und erlaubt, den Container bzw. die VM aus dem Netzplan neu zu starten und herunterzufahren.</li>
      <li>Am Ende steht die Adresse da, z. B. <span class="mono">http://192.168.1.50/</span> – im Browser öffnen, der Einrichtungsassistent führt durch den Rest. Später zeigt die <b>Konsole</b> des Containers bzw. der VM in Proxmox die Adresse jederzeit wieder an, dazu Version und Zustand.${bspBild('px_fertig')}${bspBild('px_konsole')}</li></ol>
    <p class="sub">Updates kommen danach wie gewohnt über <a href="#" data-setsec="version">Version &amp; Update</a>.</p>`;
  const linux=`<p class="sub" style="margin-top:0">Debian, Ubuntu oder Raspberry Pi OS – per SSH am Server, nacheinander:</p>
      <ol class="steps">${lnx.map(([t,c])=>`<li>${esc(t)}:${box(c)}</li>`).join('')}
      <li>Im Browser <span class="mono">http://&lt;IP-des-Servers&gt;/</span> öffnen → Einrichtungsassistent.</li>
      <li><i>Nur wenn das Gerät allein für den Netzplan da ist</i> (z. B. ein Raspberry Pi nur dafür – nicht, wenn darauf noch Pi-hole, Home Assistant o. Ä. laufen): Neustart und Herunterfahren aus dem Netzplan erlauben, danach unter Version &amp; Update. Rückgängig mit <span class="mono">--aus</span>:${box('sudo bash /var/www/html/tools/eigener_server.sh')}</li></ol>`;
  const pxbak=`<p class="sub" style="margin-top:0">Am sichersten: Proxmox sichert den ganzen Container bzw. die ganze VM – samt Netzplan, Einstellungen und Konten. Läuft bei dir schon eine Sicherung „aller“ Gäste, ist der Netzplan automatisch dabei.</p>
    <ol class="steps">
      <li>Falls noch kein Sicherungsziel da ist: <b>Rechenzentrum → Speicher → Hinzufügen</b> → „SMB/CIFS“ (Freigabe einer NAS) oder „NFS“, bei <b>Inhalt</b> „VZDump-Sicherungsdatei“ auswählen.</li>
      <li><b>Rechenzentrum → Backup → Hinzufügen</b>: Speicher = dieses Ziel, Zeitplan z. B. täglich 02:00, Auswahl „Alle“ oder nur den Netzplan, Modus <b>Snapshot</b> (läuft ohne Unterbrechung).${bspBild('px_backup')}</li>
      <li>Reiter <b>Aufbewahrung</b>: z. B. 7 tägliche und 4 wöchentliche behalten.</li>
      <li>Zurückholen: den Container bzw. die VM anklicken → <b>Backup</b> → Stand auswählen → <b>Wiederherstellen</b>.</li>
      <li>Zusätzlich lohnt die Netzplan-eigene <a href="#" data-setsec="backup">Sicherung</a> (dort „Übernehmen“ drücken): Mit ihr holst du einzelne ältere Stände des Plans zurück, ohne den ganzen Container zurückzusetzen.</li></ol>`;
  const umzug=`<ol class="steps">
      <li>Im alten Netzplan unter <a href="#" data-setsec="backup">Sicherung</a> → „Herunterladen“ (mit den Passwörtern der Datenquellen, wenn du sie mitnehmen willst).${bspBild('np_sicherung')}</li>
      <li>Den neuen Server mit einem der Wege oben einrichten, bis der Einrichtungsassistent erscheint.</li>
      <li>Im Assistenten <b>„Sicherung einspielen“</b> wählen und die Datei hochladen – Plan, Bilder, Konten und Einstellungen sind dann wieder da.${bspBild('np_einspielen')}</li>
      <li>Den alten Netzplan abschalten bzw. seinen Ordner löschen, damit nicht zwei Stände nebeneinander laufen.</li></ol>`;
  const notfall=`<ol class="steps">
      <li>Auf den Server: in Proxmox den Container bzw. die VM → <b>Konsole</b>, als root anmelden – oder per SSH.</li>
      <li>Konten anzeigen:${box(`sudo python3 ${skriptOrdner()}/notfall_zugang.py`)}</li>
      <li>Notfall-Code für dein Konto erzeugen (NAME ersetzen, 1 Stunde gültig):${box(`sudo python3 ${skriptOrdner()}/notfall_zugang.py NAME`)}<span class="sub">Nur gesperrt nach Fehlversuchen? Dann reicht <span class="mono">--entsperren</span> statt NAME.</span></li>
      <li>Im Browser <span class="mono">…/anmelden.php?notfall</span> öffnen, den Code eingeben, neues Passwort setzen und die Code-App neu einrichten.</li></ol>`;
  const hilfe=KONTO.admin&&!KONTO.qr?sKarte([sZeile('Installationshilfe','eine Datei zum Doppelklicken: führt Schritt für Schritt durch die Installation und enthält den Installer – auch ohne Internet','',
      `<a class="btn" href="paket.php?installhilfe&amp;t=${encodeURIComponent(KONTO.csrf)}" download>Herunterladen</a>`)]):'';
  return sKopf('Installation','Anleitungen zum Einrichten (Proxmox oder Linux) und zum Umziehen. Abschnitt antippen zum Aufklappen.')+hilfe+
    sMehr('Proxmox – Container oder VM (am einfachsten)',proxmox)+
    sMehr('Linux-Server oder Raspberry Pi',linux)+
    sMehr('Sicherung bei Proxmox',pxbak)+
    sMehr('Auf einen anderen Server umziehen',umzug)+
    sMehr('Zugang verloren (Notfall)',notfall)+
    `<p class="sub" style="margin-top:14px">Alles auch auf <a href="${NP_REPO}" target="_blank" rel="noopener">GitHub</a> nachzulesen.</p>`;
}
function skriptAnleitungHTML(){
  const ord=(scan&&scan.ordner)||srvOrdner||''; if(!ord) loadOrdner();
  const O=ord||'/var/www/html', cmd=`bash ${skriptOrdner()}/netzplan_scan.sh`;
  const box=(t,what)=>`<div class="cmdbox"><code class="mono">${esc(t)}</code><button data-copy="${esc(t)}" data-copywhat="${esc(what)}">Kopieren</button></div>`;
  return `<p class="sub" style="margin-top:0">Beim Proxmox-Skript ist das schon erledigt. Von Hand auf einem Linux-Server:</p><ol class="steps">
      <li>Als root die Datei <span class="mono">/etc/cron.d/netzplan</span> anlegen:${box(`echo '*/10 * * * * root ${cmd} >/dev/null 2>&1' | sudo tee /etc/cron.d/netzplan`,'Befehl')}</li>
      <li>Einmal von Hand starten zum Testen (zeigt, was gefunden wird):${box(`sudo ${cmd} --zeigen`,'Testbefehl')}</li></ol>
      <p class="sub" style="margin:10px 0 0;font-size:12px">Ordner des Netzplans auf dem Server: <span class="mono">${esc(O)}</span>${ord?'':' <span class="warnt">(Beispiel – der echte Ordner ließ sich nicht ermitteln, bitte anpassen)</span>'}. Das Skript braucht root-Rechte (für Ping und MAC-Adressen), Python 3 und <span class="mono">flock</span>.</p>`; }

/* Wiederherstellen: wer die Plan-Daten zurückholt, braucht auch deren Bilder (sie werden beim Speichern sonst gelöscht) */
document.addEventListener('change',e=>{ const t=e.target; if(!t.matches('.uidlg input[name=plan]')||!t.checked) return;
  const b=t.form&&t.form.elements.bilder; if(b&&!b.disabled) b.checked=true; });
