/* Netzplan – Live-Meldungen (live.php, Server-Sent Events): Änderungen anderer, neue Scan-Ergebnisse, fertige
   Sicherungen und der Online-Verlauf erscheinen sofort. Fällt die Verbindung aus, fragt die Seite wie bisher
   regelmäßig nach (20 bzw. 60 Sekunden). */
"use strict";
let liveQuelle=null, liveAn=false;
function liveStarten(){
  if(!window.NP_KONTO||!window.EventSource||liveQuelle) return;
  const q=liveQuelle=new EventSource('live.php');
  q.onopen=()=>{ liveAn=true; };
  q.onerror=()=>{ liveAn=false; if(q.readyState===EventSource.CLOSED){ liveQuelle=null; setTimeout(liveStarten,15000); } };   // Anmeldung abgelaufen o. Ä.: später neu versuchen
  let zeitScan=null;
  q.addEventListener('aenderung',e=>{
    const was=e.data;
    if(was==='plan'&&typeof planLog!=='undefined'&&planLog){ planLog=null; if(setZeigt('log')) renderPage(); }   // Protokoll neu laden
    if(was==='plan'||was==='anwesend') anwesenheit();
    else if(was==='scan'||was==='verlauf'||was==='backup'){ clearTimeout(zeitScan); zeitScan=setTimeout(()=>{ if(!drag) refreshScan(false); },400); }   // mehrere Dateien kurz nacheinander: einmal nachladen
  });
}
/* Im Hintergrund (Tab nicht sichtbar) Verbindung schließen, beim Zurückkommen wieder öffnen und gleich nachladen */
document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&!edit){ if(liveQuelle){ liveQuelle.close(); liveQuelle=null; liveAn=false; } }
  else if(!document.hidden&&!liveQuelle){ liveStarten(); anwesenheit(); if(!drag) refreshScan(false); }
});
setTimeout(liveStarten,1500);
